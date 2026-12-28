import 'server-only'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'
import { type Actor, hasRole, type Role } from './core'
import { clock, getDb, type Tx } from './db'
import { getActor } from './session'

export const now = cache(async () => (await getDb()).tx(clock))
/** Page reads run under the viewer's own database identity, so row level security applies to every query. */
export async function readAs<T>(actor: Actor, fn: (tx: Tx) => Promise<T>): Promise<T> { return (await getDb()).asUser(actor.id, fn) }
export async function pageActor(role: Role | null, path: string): Promise<Actor> {
  const a = await getActor()
  if (!a) redirect(`/login?next=${encodeURIComponent(path)}`)
  if (role && !hasRole(a, role)) redirect('/forbidden')
  return a
}
export const uuidOr404 = (id: string) => { if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) notFound(); return id }
/** Only same-site paths are allowed as a return target. */
export const safeNext = (n: string | undefined) => (n && /^\/(?![/\\])[\w\-./?=&%:+]*$/.test(n) ? n : '/')
