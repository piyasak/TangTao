import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { type Actor, audit, checkVersion, requireRole, requireStepUp } from '../core'
import { clock, type Db, type Tx } from '../db'
import { paymentDifference, postMissingDeposit, reconcile } from './finance'

const reason = z.string().trim().min(3, 'กรุณาระบุเหตุผล').max(300)
export const ticketInput = z.object({ action: z.enum(['recheck', 'resolve', 'post_missing_deposit']), version: z.number().int(), reason }).strict()

/** A recheck only re-reads and records. It never releases, moves or pays anything. */
export async function ticketAction(db: Db, actor: Actor, id: string, body: z.infer<typeof ticketInput>) {
  requireRole(actor, 'founder')
  const t = await db.tx(async tx => {
    const t = await tx.maybe('select * from tickets where id = $1 for update', [id])
    if (!t) throw new AppError('NOT_FOUND', 'ไม่พบเคส')
    checkVersion(t.version, body.version)
    if (t.status === 'resolved') throw new AppError('CONFLICT', 'เคสนี้ปิดแล้ว')
    const now = await clock(tx)
    const before = t.order_id ? await paymentDifference(tx, t.order_id) : null
    let status = 'rechecking'
    if (body.action === 'resolve') {
      if (t.kind === 'reconciliation' && before?.difference) throw new AppError('CONFLICT', 'ยอดยังไม่ตรงกัน ปิดเคสไม่ได้')
      if (['refund_required', 'late_payment'].includes(t.kind) && await tx.maybe(`select 1 from refunds where order_id = $1 and status in ('requested','processing')`, [t.order_id])) throw new AppError('CONFLICT', 'ยังมีคำขอคืนเงินที่ไม่ได้ดำเนินการ')
      if (t.kind === 'deposit_return' && await tx.maybe(`select 1 from payments p join orders o on o.id = p.order_id where o.id = $1 and p.refunded_deposit_satang + p.forfeited_deposit_satang < o.deposit_satang`, [t.order_id])) throw new AppError('CONFLICT', 'ยังไม่ได้คืนมัดจำ อนุมัติคำขอคืนเงินก่อนปิดเคส')
      if (t.kind === 'stove_dispute' && await tx.maybe(`select 1 from returns where order_id = $1 and status = 'disputed'`, [t.order_id])) throw new AppError('CONFLICT', 'ต้องตัดสินมัดจำก่อนปิดข้อพิพาท')
      status = 'resolved'
    }
    if (body.action === 'post_missing_deposit') { if (!t.order_id) throw new AppError('INVALID', 'เคสนี้ไม่มีออเดอร์'); await postMissingDeposit(tx, actor, t.order_id, body.reason); status = 'resolved' }
    await tx.q(`update tickets set status = $2, version = version + 1, resolved_at = $3, resolution = $4 where id = $1`, [id, status, status === 'resolved' ? now : null, status === 'resolved' ? body.reason : null])
    const auditId = await audit(tx, { actorId: actor.id, actorType: 'user', action: `ticket.${body.action}`, targetType: 'ticket', targetId: id, reason: body.reason, before: { status: t.status, difference: before?.difference ?? null }, after: { status, fundsReleased: false }, at: now })
    return { status, auditId }
  })
  if (body.action !== 'resolve') await reconcile(db)
  return t
}

export const merchantReviewInput = z.object({ decision: z.enum(['approve', 'request_changes']), version: z.number().int(), reason }).strict()
export async function reviewMerchant(tx: Tx, actor: Actor, id: string, body: z.infer<typeof merchantReviewInput>) {
  requireRole(actor, 'founder')
  const m = await tx.maybe('select * from merchants where id = $1 for update', [id])
  if (!m) throw new AppError('NOT_FOUND', 'ไม่พบร้าน')
  checkVersion(m.version, body.version)
  if (m.status !== 'submitted') throw new AppError('ILLEGAL_TRANSITION', 'ร้านนี้ไม่ได้รอตรวจ')
  const to = body.decision === 'approve' ? 'approved' : 'changes_requested'
  await tx.q('update merchants set status = $2, review_reason = $3, version = version + 1 where id = $1', [id, to, body.reason])
  await audit(tx, { actorId: actor.id, actorType: 'user', action: `merchant.${body.decision}`, targetType: 'merchant', targetId: id, reason: body.reason, before: { status: m.status }, after: { status: to }, at: await clock(tx) })
  return { status: to }
}

export const settingsInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('stop'), reason }).strict(),
  z.object({ action: z.literal('resume'), reason }).strict(),
  z.object({ action: z.literal('ai_budget'), microUsd: z.number().int().min(0).max(50_000_000), reason }).strict(),
  z.object({ action: z.literal('unpause_store'), branchId: z.uuid(), reason }).strict(),
])
/** Stopping is always one step. Anything that turns power back on needs a fresh identity check. */
export async function changeSettings(tx: Tx, actor: Actor, body: z.infer<typeof settingsInput>) {
  requireRole(actor, 'founder')
  if (body.action !== 'stop') requireStepUp(actor)
  const now = await clock(tx)
  const before = await tx.one('select automation_enabled, ai_daily_budget_microusd from app_settings for update')
  if (body.action === 'unpause_store') {
    const r = await tx.q('update branches set paused_by_ops = false, pause_reason = null, version = version + 1 where id = $1 and paused_by_ops returning id', [body.branchId])
    if (!r.length) throw new AppError('CONFLICT', 'ร้านนี้ไม่ได้ถูกพัก')
  } else if (body.action === 'ai_budget') await tx.q('update app_settings set ai_daily_budget_microusd = $1, version = version + 1, updated_at = $2', [body.microUsd, now])
  else {
    await tx.q('update app_settings set automation_enabled = $1, stop_reason = $2, version = version + 1, updated_at = $3', [body.action === 'resume', body.action === 'stop' ? body.reason : null, now])
    // Queued automatic messages are dropped, not saved up to burst out on resume.
    if (body.action === 'stop') await tx.q(`update outbox set status = 'cancelled', last_error = 'หยุดระบบอัตโนมัติ' where automated and status = 'queued'`)
  }
  await audit(tx, { actorId: actor.id, actorType: 'user', action: `settings.${body.action}`, targetType: 'settings', targetId: 'branchId' in body ? body.branchId : 'global', reason: body.reason, before, after: body, at: now })
  return { ok: true }
}
