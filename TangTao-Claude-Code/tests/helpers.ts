import { createPgDb, createPgliteDb, type Db, migrateLocal } from '@/server/db'
import { loadActor } from '@/server/core'
import { seedBase, seedDemo, setClock } from '@/server/demo/seed'

/** TEST_DATABASE_URL switches the same tests to a real Postgres server; each file gets its own database. */
export async function testDb(full = false): Promise<Db> {
  const url = process.env.TEST_DATABASE_URL
  let db: Db
  if (url) {
    const name = `tt_${process.pid}_${Math.random().toString(36).slice(2, 8)}`
    const admin = await createPgDb(url, 1)
    await admin.exec(`create database ${name}`)
    await admin.close()
    const u = new URL(url); u.pathname = `/${name}`
    db = await createPgDb(u.toString(), 20)
  } else db = await createPgliteDb()
  await migrateLocal(db)
  await (full ? seedDemo(db) : seedBase(db))
  return db
}
export const actorOf = (db: Db, id: string) => db.tx(tx => loadActor(tx, id))
export const steppedUp = async (db: Db, id: string) => ({ ...(await actorOf(db, id)), stepUpUntil: new Date(Date.now() + 60_000) })
export const at = (db: Db, iso: string) => setClock(db, new Date(iso))
