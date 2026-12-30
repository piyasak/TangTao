import { AppError } from '@/domain/errors'
import { formatBaht } from '@/domain/money'
import type { LineCard } from '@/domain/line-card'
import { config } from './config'
import type { Tx } from './db'

export type Role = 'merchant' | 'agency' | 'affiliate' | 'founder'
export interface Actor { id: string; name: string; roles: { role: Role; branchId: string | null }[]; sessionId: string | null; stepUpUntil: Date | null }

export const hasRole = (a: Actor | null, role: Role) => !!a?.roles.some(r => r.role === role)
export const managesBranch = (a: Actor | null, branchId: string) => !!a?.roles.some(r => r.role === 'merchant' && r.branchId === branchId)
export function requireRole(a: Actor, role: Role) {
  if (!hasRole(a, role)) throw new AppError('FORBIDDEN', 'บัญชีนี้ไม่มีสิทธิ์เข้าถึงส่วนนี้')
}
/** Same answer for "missing" and "not yours", so ids cannot be probed. */
export function requireBranch(a: Actor, branchId: string) {
  if (!managesBranch(a, branchId)) throw new AppError('NOT_FOUND', 'ไม่พบข้อมูล')
}
export function requireStepUp(a: Actor) {
  if (!a.stepUpUntil || a.stepUpUntil.getTime() < Date.now()) throw new AppError('STEP_UP_REQUIRED', 'กรุณายืนยันตัวตนอีกครั้งก่อนทำรายการนี้')
}
export function checkVersion(actual: number, expected: number) {
  if (actual !== expected) throw new AppError('STALE_VERSION', 'ข้อมูลเปลี่ยนไปแล้ว กรุณาโหลดล่าสุดแล้วลองใหม่', { version: actual })
}

export async function loadActor(tx: Tx, profileId: string): Promise<Actor> {
  const p = await tx.maybe<{ display_name: string }>('select display_name from profiles where id = $1', [profileId])
  if (!p) throw new AppError('UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบ')
  const roles = await tx.q<{ role: Role; branch_id: string | null }>('select role, branch_id from memberships where profile_id = $1 order by role', [profileId])
  return { id: profileId, name: p.display_name, roles: roles.map(r => ({ role: r.role, branchId: r.branch_id })), sessionId: null, stepUpUntil: null }
}
export async function founderId(tx: Tx): Promise<string> {
  const r = await tx.maybe<{ profile_id: string }>(`select profile_id from memberships where role = 'founder' order by created_at, id limit 1`)
  if (!r) throw new AppError('DISABLED', 'ยังไม่ได้กำหนดผู้ดูแลแพลตฟอร์ม')
  return r.profile_id
}

export interface AuditInput { actorId: string | null; actorType: 'user' | 'system' | 'ai'; action: string; targetType: string; targetId: string; reason?: string | null; before?: unknown; after?: unknown; at: Date }
export async function audit(tx: Tx, a: AuditInput): Promise<number> {
  const r = await tx.one<{ id: number }>(
    `insert into audit_log (actor_id, actor_type, action, target_type, target_id, reason, before_state, after_state, at)
     values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9) returning id`,
    [a.actorId, a.actorType, a.action, a.targetType, a.targetId, a.reason ?? null, a.before === undefined ? null : JSON.stringify(a.before), a.after === undefined ? null : JSON.stringify(a.after), a.at])
  return r.id
}

export interface TicketInput {
  kind: string; severity: 1 | 2 | 3 | 4; title: string; dedupeKey: string; at: Date; detail?: unknown; orderId?: string | null; branchId?: string | null; merchantId?: string | null; needsFounder?: boolean
}
/** Opens a case once per dedupe key. Severity 1 also queues a founder alert in the same transaction. */
export async function openTicket(tx: Tx, t: TicketInput): Promise<{ id: string; created: boolean }> {
  const row = await tx.maybe<{ id: string }>(
    `insert into tickets (kind, severity, title, detail, dedupe_key, order_id, branch_id, merchant_id, needs_founder, opened_at)
     values ($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10) on conflict (dedupe_key) do nothing returning id`,
    [t.kind, t.severity, t.title, JSON.stringify(t.detail ?? {}), t.dedupeKey, t.orderId ?? null, t.branchId ?? null, t.merchantId ?? null, t.needsFounder ?? true, t.at])
  if (!row) return { id: (await tx.one<{ id: string }>('select id from tickets where dedupe_key = $1', [t.dedupeKey])).id, created: false }
  if (t.severity === 1) await enqueueMessage(tx, { channel: 'line_founder', recipientId: await founderId(tx), template: 'critical_case', body: `ด่วนที่สุด: ${t.title}`, card: { tone: 'urgent', label: 'ด่วนที่สุด', title: t.title, note: 'เปิดดูหลักฐานก่อนตัดสินใจ', open: { label: 'เปิดเคส', path: `/admin/cases/${row.id}` } }, dedupeKey: `alert:${row.id}`, at: t.at, automated: false })
  return { id: row.id, created: true }
}

/** A customer is waiting for money and only the founder can release it. The message carries no approval of its own, only the way to the page. */
export async function tellFounderRefund(tx: Tx, r: { ticketId: string; code: string; satang: number; reason: string; at: Date }) {
  const url = config().origin
  const card: LineCard = { tone: 'warn', label: 'รอคุณอนุมัติคืนเงิน', title: `ออเดอร์ ${r.code}`, big: formatBaht(r.satang), bigNote: 'คืนให้ลูกค้าทั้งหมด', rows: [['เหตุผล', r.reason]], open: { label: 'ตรวจและอนุมัติ', path: `/admin/cases/${r.ticketId}` } }
  await enqueueMessage(tx, { card, channel: 'line_founder', recipientId: await founderId(tx), template: 'refund_waiting', dedupeKey: `refund-waiting:${r.ticketId}`, at: r.at,
    body: [`💸 รอคุณอนุมัติคืนเงิน ${r.code} ${formatBaht(r.satang)}`, `เหตุผล: ${r.reason}`, ...(url ? [`${url}/admin/cases/${r.ticketId}`] : [])].join('\n') })
}

export async function enqueueJob(tx: Tx, j: { kind: string; payload?: unknown; dedupeKey: string; runAt: Date; at: Date }): Promise<string | null> {
  const r = await tx.maybe<{ id: string }>(
    `insert into jobs (kind, payload, dedupe_key, run_at, created_at) values ($1,$2::jsonb,$3,$4,$5) on conflict (dedupe_key) do nothing returning id`,
    [j.kind, JSON.stringify(j.payload ?? {}), j.dedupeKey, j.runAt, j.at])
  return r?.id ?? null
}
export async function enqueueMessage(tx: Tx, m: { channel: 'in_app' | 'line_founder'; recipientId?: string | null; branchId?: string | null; template: string; body: string; card?: LineCard; dedupeKey: string; at: Date; automated?: boolean }): Promise<string | null> {
  const r = await tx.maybe<{ id: string }>(
    `insert into outbox (channel, recipient_id, branch_id, template, body, automated, dedupe_key, run_at, created_at, card)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$8,$9::jsonb) on conflict (dedupe_key) do nothing returning id`,
    [m.channel, m.recipientId ?? null, m.branchId ?? null, m.template, m.body, m.automated ?? true, m.dedupeKey, m.at, m.card ? JSON.stringify(m.card) : null])
  return r?.id ?? null
}
