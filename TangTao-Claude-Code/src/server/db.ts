import { mkdirSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type { PGlite, Transaction } from '@electric-sql/pglite'
import type { Pool, PoolClient } from 'pg'
import { config } from './config'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Row = Record<string, any>
export interface Tx {
  q<T = Row>(sql: string, params?: unknown[]): Promise<T[]>
  one<T = Row>(sql: string, params?: unknown[]): Promise<T>
  maybe<T = Row>(sql: string, params?: unknown[]): Promise<T | null>
}
/**
 * `tx` runs as the trusted server role: callers must authorise first.
 * `asUser` runs with the caller's identity, so row level security decides what is visible.
 */
export interface Db {
  kind: 'pglite' | 'pg'
  tx<T>(fn: (tx: Tx) => Promise<T>): Promise<T>
  asUser<T>(profileId: string | null, fn: (tx: Tx) => Promise<T>): Promise<T>
  exec(sql: string): Promise<void>
  close(): Promise<void>
}

type Raw = (sql: string, params: unknown[]) => Promise<{ rows: unknown[] }>
function wrap(raw: Raw): Tx {
  const q = async <T,>(sql: string, params: unknown[] = []) => (await raw(sql, params)).rows as T[]
  return {
    q,
    maybe: async <T,>(sql: string, params?: unknown[]) => (await q<T>(sql, params))[0] ?? null,
    one: async <T,>(sql: string, params?: unknown[]) => {
      const rows = await q<T>(sql, params)
      if (rows.length !== 1) throw new Error(`expected exactly one row, got ${rows.length}`)
      return rows[0]!
    },
  }
}
async function impersonate(tx: Tx, profileId: string | null) {
  const claims = JSON.stringify(profileId ? { sub: profileId, role: 'authenticated' } : { role: 'anon' })
  await tx.q(`select set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`, [claims, profileId ?? ''])
  await tx.q(profileId ? 'set local role authenticated' : 'set local role anon')
}

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const [{ PGlite }, { btree_gist }] = await Promise.all([import('@electric-sql/pglite'), import('@electric-sql/pglite/contrib/btree_gist')])
  if (dataDir) mkdirSync(dataDir, { recursive: true })
  const pg: PGlite = await PGlite.create({ dataDir, extensions: { btree_gist } })
  const run = <T,>(fn: (tx: Tx) => Promise<T>, before?: (tx: Tx) => Promise<void>) =>
    pg.transaction(async (t: Transaction) => {
      const tx = wrap((sql, params) => t.query(sql, params))
      if (before) await before(tx)
      return fn(tx)
    }) as Promise<T>
  return { kind: 'pglite', tx: fn => run(fn), asUser: (id, fn) => run(fn, tx => impersonate(tx, id)), exec: async sql => void (await pg.exec(sql)), close: () => pg.close() }
}

export async function createPgDb(url: string, max = 10): Promise<Db> {
  const { default: pg } = await import('pg')
  const local = ['localhost', '127.0.0.1'].includes(new URL(url).hostname)
  const pool: Pool = new pg.Pool({
    connectionString: url, max,
    ssl: local ? undefined : { rejectUnauthorized: true, ca: process.env.DATABASE_CA_CERT || undefined },
    types: { getTypeParser: ((oid: number, format?: 'text' | 'binary') => {
      if (oid === 20) return (v: string) => { const n = Number(v); if (!Number.isSafeInteger(n)) throw new RangeError('bigint overflow'); return n }
      return pg.types.getTypeParser(oid, format as 'text')
    }) as never },
  })
  const run = async <T,>(fn: (tx: Tx) => Promise<T>, before?: (tx: Tx) => Promise<void>): Promise<T> => {
    for (let attempt = 0; ; attempt++) {
      const client: PoolClient = await pool.connect()
      try {
        await client.query('begin')
        const tx = wrap((sql, params) => client.query(sql, params))
        if (before) await before(tx)
        const out = await fn(tx)
        await client.query('commit')
        return out
      } catch (e) {
        await client.query('rollback').catch(() => {})
        // Deadlocks and serialization failures left nothing behind, so they are safe to run again.
        if (attempt < 3 && ['40001', '40P01'].includes((e as { code?: string }).code ?? '')) continue
        throw e
      } finally { client.release() }
    }
  }
  return { kind: 'pg', tx: fn => run(fn), asUser: (id, fn) => run(fn, tx => impersonate(tx, id)), exec: async sql => void (await pool.query(sql)), close: () => pool.end() }
}

/** Local databases only. A Supabase project is migrated with the Supabase CLI. */
export async function migrateLocal(db: Db, root = process.cwd()) {
  const dir = path.join(/* turbopackIgnore: true */ root, 'supabase')
  await db.exec(readFileSync(path.join(dir, 'local/shim.sql'), 'utf8'))
  await db.exec('create schema if not exists local_meta; create table if not exists local_meta.migrations (name text primary key)')
  const done = new Set((await db.tx(tx => tx.q<{ name: string }>('select name from local_meta.migrations'))).map(r => r.name))
  for (const name of readdirSync(path.join(dir, 'migrations')).filter(f => f.endsWith('.sql')).sort()) {
    if (done.has(name)) continue
    await db.exec(`begin;\n${readFileSync(path.join(dir, 'migrations', name), 'utf8')}\ninsert into local_meta.migrations values ('${name}');\ncommit;`)
  }
}

const g = globalThis as { __tangtaoDb?: Promise<Db> }
export function setDbForTests(db: Db | null) { g.__tangtaoDb = db ? Promise.resolve(db) : undefined }
export function getDb(): Promise<Db> {
  return (g.__tangtaoDb ??= (async () => {
    const c = config()
    if (c.databaseUrl) return createPgDb(c.databaseUrl)
    const db = await createPgliteDb(path.join(/* turbopackIgnore: true */ process.cwd(), c.dataDir, 'pglite'))
    await migrateLocal(db)
    const { seedIfEmpty } = await import('./demo/seed')
    await seedIfEmpty(db)
    return db
  })().catch(e => { g.__tangtaoDb = undefined; throw e }))
}

/** Wall clock everywhere except the demo, which reads a fixed clock it can move forward by hand. */
export async function clock(tx: Tx): Promise<Date> {
  if (!isDemoClock()) return new Date()
  const row = await tx.maybe<{ clock: Date | null }>('select clock from public.demo_state')
  return row?.clock ? new Date(row.clock) : new Date()
}
const isDemoClock = () => process.env.APP_MODE === 'demo'
