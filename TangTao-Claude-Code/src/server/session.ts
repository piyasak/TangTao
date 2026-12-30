import 'server-only'
import { randomBytes, randomUUID } from 'node:crypto'
import { cookies } from 'next/headers'
import { cache } from 'react'
import { AppError } from '@/domain/errors'
import { type Pin, pinInput } from '@/domain/geo'
import { sha256 } from '@/domain/hash'
import { config, DEMO_PIN, isDemo } from './config'
import { type Actor, audit, loadActor } from './core'
import { clock, getDb } from './db'
import { verifyPassword } from './adapters/identity'

const COOKIE = 'tt_session'
const VISITOR = 'tt_visitor'
const HOURS = 12
const STEP_UP_MINUTES = 5
const MAX_STEP_UP_FAILURES = 5
const cookieOptions = { httpOnly: true, sameSite: 'lax' as const, path: '/', secure: !isDemo() }

/** Sessions use wall-clock time even in the demo, so moving the demo clock never logs anyone in or out. */
export async function startSession(profileId: string, demo: boolean) {
  const token = randomBytes(32).toString('base64url')
  const db = await getDb()
  await db.tx(tx => tx.q('insert into app_sessions (token_hash, profile_id, is_demo, created_at, expires_at) values ($1,$2,$3,$4,$5)', [sha256(token), profileId, demo, new Date(), new Date(Date.now() + HOURS * 3_600_000)]))
  ;(await cookies()).set(COOKIE, token, { ...cookieOptions, maxAge: HOURS * 3600 })
}
export async function endSession() {
  const jar = await cookies()
  const token = jar.get(COOKIE)?.value
  if (token) await (await getDb()).tx(tx => tx.q('update app_sessions set revoked_at = $2 where token_hash = $1', [sha256(token), new Date()]))
  jar.delete(COOKIE)
}
export const getActor = cache(async (): Promise<Actor | null> => {
  const token = (await cookies()).get(COOKIE)?.value
  if (!token) return null
  return (await getDb()).tx(async tx => {
    const s = await tx.maybe('select * from app_sessions where token_hash = $1 and revoked_at is null and expires_at > $2', [sha256(token), new Date()])
    if (!s || s.is_demo !== isDemo()) return null
    return { ...(await loadActor(tx, s.profile_id)), sessionId: s.id, stepUpUntil: s.step_up_until ? new Date(s.step_up_until) : null }
  })
})
export async function requireActor(): Promise<Actor> {
  const a = await getActor()
  if (!a) throw new AppError('UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบ')
  return a
}

/** Fresh proof of identity, valid for five minutes in this session only. */
export async function stepUp(actor: Actor, body: { email?: string; secret: string }) {
  const db = await getDb()
  // Counted before checking, so parallel guesses cannot slip past the limit.
  const allowed = await db.tx(tx => tx.maybe('update app_sessions set step_up_failures = step_up_failures + 1 where id = $1 and step_up_failures < $2 returning id', [actor.sessionId, MAX_STEP_UP_FAILURES]))
  if (!allowed) throw new AppError('RATE_LIMITED', 'ยืนยันผิดหลายครั้ง กรุณาออกจากระบบแล้วเข้าใหม่')
  let ok = false
  if (config().mode === 'demo') ok = body.secret === DEMO_PIN
  else {
    const { subject } = await verifyPassword(body.email ?? '', body.secret)
    ok = !!(await db.tx(tx => tx.maybe(`select 1 from auth_identities where provider = 'supabase' and subject = $1 and profile_id = $2`, [subject, actor.id])))
  }
  if (!ok) throw new AppError('FORBIDDEN', 'รหัสยืนยันไม่ถูกต้อง')
  const until = new Date(Date.now() + STEP_UP_MINUTES * 60_000)
  await db.tx(async tx => {
    await tx.q('update app_sessions set step_up_until = $2, step_up_failures = 0 where id = $1', [actor.sessionId, until])
    await audit(tx, { actorId: actor.id, actorType: 'user', action: 'auth.step_up', targetType: 'session', targetId: actor.sessionId!, at: await clock(tx) })
  })
  return { until: until.toISOString() }
}

export async function readVisitor(): Promise<string | null> {
  const v = (await cookies()).get(VISITOR)?.value
  return v && /^[0-9a-f-]{36}$/.test(v) ? v : null
}
export async function ensureVisitor(): Promise<string> {
  const v = await readVisitor()
  if (v) return v
  const id = randomUUID()
  ;(await cookies()).set(VISITOR, id, { ...cookieOptions, maxAge: 30 * 86_400 })
  return id
}

const NEAR = 'tt_near'
/** Where to measure distance from. Rounded to about 100 m: enough to sort stores, not enough to find a door. */
export async function saveNear(pin: Pin) { (await cookies()).set(NEAR, `${pin.lat.toFixed(3)},${pin.lng.toFixed(3)}`, { ...cookieOptions, maxAge: 7 * 86_400 }) }
export async function readNear(): Promise<Pin | null> {
  const [lat, lng] = ((await cookies()).get(NEAR)?.value ?? '').split(',')
  const p = lat && lng ? pinInput.safeParse({ lat: Number(lat), lng: Number(lng) }) : null
  return p?.success ? p.data : null
}
/** Signing out on a shared phone must not leave the last person's place behind. */
export async function clearNear() { (await cookies()).delete(NEAR) }
