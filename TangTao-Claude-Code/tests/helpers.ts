import { createPgDb, createPgliteDb, type Db, migrateLocal } from '@/server/db'
import { loadActor } from '@/server/core'
import { seedBase, seedDemo, setClock } from '@/server/demo/seed'

/** TEST_DATABASE_URL switches the same tests to a real Postgres server; each file gets its own database. */
export async function testDb(full = false): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL
  let db: Db
  let asApp: string | null = null
  if (url) {
    const name = `tt_${process.pid}_${Math.random().toString(36).slice(2, 8)}`
    const admin = await createPgDb(url, 1)
    await admin.exec(`create database ${name}`)
    await admin.close()
    const u = new URL(url); u.pathname = `/${name}`
    db = await createPgDb(u.toString(), 20)
    u.username = 'tangtao_app'; asApp = u.toString()
  } else db = await createPgliteDb()
  await migrateLocal(db)
  await (full ? seedDemo(db) : seedBase(db))
  if (!asApp) return db
  // From here on, use the restricted login the app has on Supabase, so a missing grant fails a test.
  await db.exec(`do $$ begin if not (select rolcanlogin from pg_roles where rolname = 'tangtao_app') then alter role tangtao_app login; end if; exception when others then null; end $$`)
  const [owner, app] = [db, await createPgDb(asApp, 20)]
  // Raw scripts (emptying the demo tables between tests) still need the owner.
  return { ...app, exec: owner.exec, close: async () => { await app.close(); await owner.close() } }
}
export const actorOf = (db: Db, id: string) => db.tx(tx => loadActor(tx, id))
export const steppedUp = async (db: Db, id: string) => ({ ...(await actorOf(db, id)), stepUpUntil: new Date(Date.now() + 60_000) })
export const at = (db: Db, iso: string) => setClock(db, new Date(iso))
