import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { payloadHash } from '@/domain/hash'
import { splitFood } from '@/domain/ledger'
import { formatBaht } from '@/domain/money'
import { addMinutes, dateTimeTh } from '@/domain/time'
import { type Actor, audit, checkVersion, enqueueJob, requireRole, requireStepUp } from '../core'
import { clock, type Db, type Row, type Tx } from '../db'
import { lockOrder, orderEvent, requestRefund } from './orders'
import { assertRefundable, processRefund, ratesOf } from './payments'
import { postEntry } from './ledger'

export const PROPOSAL_MINUTES = 15
export const MAX_CAMPAIGN_SATANG = 1_000_000
const satang = z.number().int().min(0).max(100_000_000)

export const proposalPayloads = {
  refund: z.object({ orderId: z.uuid(), refundId: z.uuid().optional(), foodSatang: satang, deliverySatang: satang, depositSatang: satang }).strict(),
  campaign: z.object({ draftId: z.uuid(), budgetSatang: satang }).strict(),
  store_pause: z.object({ branchId: z.uuid(), pause: z.literal(true) }).strict(),
  resolve_dispute: z.object({ orderId: z.uuid(), refundSatang: satang, toMerchantSatang: satang }).strict(),
}
export type ProposalAction = keyof typeof proposalPayloads
export const proposalInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('refund'), payload: proposalPayloads.refund, reason: z.string().trim().min(3).max(300), ticketId: z.uuid().optional() }).strict(),
  z.object({ action: z.literal('campaign'), payload: proposalPayloads.campaign, reason: z.string().trim().min(3).max(300), ticketId: z.uuid().optional() }).strict(),
  z.object({ action: z.literal('store_pause'), payload: proposalPayloads.store_pause, reason: z.string().trim().min(3).max(300), ticketId: z.uuid().optional() }).strict(),
  z.object({ action: z.literal('resolve_dispute'), payload: proposalPayloads.resolve_dispute, reason: z.string().trim().min(3).max(300), ticketId: z.uuid().optional() }).strict(),
])
type ProposalInput = z.infer<typeof proposalInput>
interface Target { type: string; id: string; version: number; impact: Row; budget: number; evidence: string[] }

/** Validates the action against current data and returns the exact version the approval will be bound to. */
async function inspectTarget(tx: Tx, p: Pick<ProposalInput, 'action' | 'payload'>): Promise<Target> {
  if (p.action === 'refund') {
    const x = proposalPayloads.refund.parse(p.payload)
    const total = x.foodSatang + x.deliverySatang + x.depositSatang
    if (!total) throw new AppError('INVALID', 'ยอดคืนต้องมากกว่า 0')
    const { payment, order } = await assertRefundable(tx, x.orderId, { food: x.foodSatang, delivery: x.deliverySatang, deposit: x.depositSatang })
    if (x.refundId) {
      const r = await tx.maybe('select * from refunds where id = $1 and order_id = $2', [x.refundId, x.orderId])
      if (!r || !['requested', 'failed'].includes(r.status) || r.food_satang !== x.foodSatang || r.delivery_satang !== x.deliverySatang || r.deposit_satang !== x.depositSatang) throw new AppError('CONFLICT', 'คำขอคืนเงินเปลี่ยนไปแล้ว')
    }
    const before = order.food_satang - payment.refunded_food_satang
    const [a, b] = [splitFood(before, ratesOf(order)), splitFood(before - x.foodSatang, ratesOf(order))]
    const held = payment.review_state === 'held'
    return { type: 'payment', id: payment.id, version: payment.version, budget: total, evidence: [`order:${order.code}`, `payment:v${payment.version}`], impact: { order: order.code, refundTotal: total, food: x.foodSatang, delivery: x.deliverySatang, deposit: x.depositSatang, platformFeeChange: held ? 0 : b.fee - a.fee, affiliateChange: held ? 0 : b.affiliate - a.affiliate, agencyChange: held ? 0 : b.agency - a.agency } }
  }
  if (p.action === 'resolve_dispute') {
    const x = proposalPayloads.resolve_dispute.parse(p.payload)
    const { payment, order, left } = await assertRefundable(tx, x.orderId, { food: 0, delivery: 0, deposit: x.refundSatang + x.toMerchantSatang })
    const r = await tx.maybe('select status from returns where order_id = $1', [x.orderId])
    if (r?.status !== 'disputed') throw new AppError('CONFLICT', 'ไม่มีข้อพิพาทเตาที่เปิดอยู่')
    if (x.refundSatang + x.toMerchantSatang !== left.deposit) throw new AppError('INVALID', 'ยอดคืนลูกค้าและยอดให้ร้านต้องรวมเท่ามัดจำที่พักไว้', left)
    return { type: 'payment', id: payment.id, version: payment.version, budget: x.refundSatang, evidence: [`order:${order.code}`, 'inspection'], impact: { order: order.code, depositHeld: left.deposit, refundTotal: x.refundSatang, toMerchant: x.toMerchantSatang } }
  }
  if (p.action === 'campaign') {
    const x = proposalPayloads.campaign.parse(p.payload)
    const d = await tx.maybe('select c.*, a.name_th from campaign_drafts c join areas a on a.id = c.area_id where c.id = $1', [x.draftId])
    if (!d || d.status !== 'draft') throw new AppError('NOT_FOUND', 'ไม่พบร่างแคมเปญ')
    if (d.budget_satang !== x.budgetSatang || x.budgetSatang > MAX_CAMPAIGN_SATANG) throw new AppError('INVALID', 'งบแคมเปญไม่ตรงหรือเกินเพดาน')
    return { type: 'campaign_draft', id: d.id, version: d.version, budget: d.budget_satang, evidence: [`campaign:${d.name}`], impact: { name: d.name, area: d.name_th, startsAt: d.starts_at, endsAt: d.ends_at, budget: d.budget_satang, note: 'อนุมัติร่างเท่านั้น ยังไม่เผยแพร่หรือส่งข้อความจริง' } }
  }
  const x = proposalPayloads.store_pause.parse(p.payload)
  const b = await tx.maybe('select * from branches where id = $1', [x.branchId])
  if (!b) throw new AppError('NOT_FOUND', 'ไม่พบร้าน')
  if (b.paused_by_ops) throw new AppError('CONFLICT', 'ร้านนี้ถูกพักอยู่แล้ว')
  const open = await tx.one<{ n: number }>(`select count(*)::int as n from orders where branch_id = $1 and status in ('awaiting_store','accepted','preparing','ready')`, [b.id])
  return { type: 'branch', id: b.id, version: b.version, budget: 0, evidence: [`branch:${b.slug}`], impact: { store: b.name, openOrders: open.n, note: 'หยุดรับออเดอร์ใหม่ ออเดอร์ที่รับแล้วทำต่อ' } }
}

export async function createProposal(tx: Tx, founder: Actor, input: ProposalInput, proposedBy: 'ai' | 'founder') {
  requireRole(founder, 'founder')
  const now = await clock(tx)
  const t = await inspectTarget(tx, input)
  const hash = payloadHash({ action: input.action, target: t.id, version: t.version, payload: input.payload })
  const same = await tx.maybe(`select id, expires_at from proposals where payload_hash = $1 and status = 'proposed' and expires_at > $2 and approver_id = $3`, [hash, now, founder.id])
  if (same) return { proposalId: same.id as string, expiresAt: new Date(same.expires_at).toISOString(), impact: t.impact }
  const expires = addMinutes(now, PROPOSAL_MINUTES)
  const row = await tx.one<{ id: string }>(
    `insert into proposals (action, target_type, target_id, target_version, payload, payload_hash, reason, impact, evidence_refs, budget_satang, proposed_by, approver_id, ticket_id, created_at, expires_at)
     values ($1,$2,$3,$4,$5::jsonb,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13,$14,$15) returning id`,
    [input.action, t.type, t.id, t.version, JSON.stringify(input.payload), hash, input.reason, JSON.stringify(t.impact), JSON.stringify(t.evidence), t.budget, proposedBy, founder.id, input.ticketId ?? null, now, expires])
  await audit(tx, { actorId: proposedBy === 'ai' ? null : founder.id, actorType: proposedBy === 'ai' ? 'ai' : 'user', action: `proposal.${input.action}.created`, targetType: 'proposal', targetId: row.id, reason: input.reason, after: { hash, expires, impact: t.impact }, at: now })
  return { proposalId: row.id, expiresAt: expires.toISOString(), impact: t.impact }
}

export const decisionInput = z.object({ decision: z.enum(['approve', 'reject']), version: z.number().int(), payloadHash: z.string().length(64), reason: z.string().trim().min(3, 'กรุณาระบุเหตุผล').max(300) }).strict()

export type DecisionResult = { auditId: number; jobId: string | null } | { refused: 'expired' | 'stale' }
/** Expiry and staleness are committed as a final state, so the caller turns `refused` into a 409 afterwards. */
export async function decideProposal(tx: Tx, actor: Actor, id: string, body: z.infer<typeof decisionInput>): Promise<DecisionResult> {
  requireRole(actor, 'founder')
  if (body.decision === 'approve') requireStepUp(actor)
  const p = await tx.maybe('select * from proposals where id = $1 for update', [id])
  if (!p || p.approver_id !== actor.id) throw new AppError('NOT_FOUND', 'ไม่พบข้อเสนอ')
  const now = await clock(tx)
  if (p.status !== 'proposed') throw new AppError('CONFLICT', 'ข้อเสนอนี้ถูกตัดสินหรือหมดอายุไปแล้ว')
  checkVersion(p.version, body.version)
  if (p.payload_hash !== body.payloadHash) throw new AppError('CONFLICT', 'รายละเอียดข้อเสนอไม่ตรงกับที่แสดง')
  const close = async (status: string, why: string) => {
    await tx.q('update proposals set status = $2, version = version + 1, decided_at = $3, decision_reason = $4 where id = $1', [id, status, now, why])
    return audit(tx, { actorId: actor.id, actorType: 'user', action: `proposal.${status}`, targetType: 'proposal', targetId: id, reason: why, before: { status: 'proposed' }, after: { status, hash: p.payload_hash }, at: now })
  }
  if (new Date(p.expires_at) <= now) { await close('expired', 'หมดอายุ 15 นาที'); return { refused: 'expired' } }
  if (body.decision === 'reject') return { auditId: await close('rejected', body.reason), jobId: null }
  if (!(await stillCurrent(tx, p))) { await close('expired', 'ข้อมูลเปลี่ยนหลังเสนอ'); return { refused: 'stale' } }
  const auditId = await close('approved', body.reason)
  const jobId = await enqueueJob(tx, { kind: 'execute_proposal', payload: { proposalId: id }, dedupeKey: `execute-proposal:${id}`, runAt: now, at: now })
  return { auditId, jobId }
}

export const approveRefundInput = z.object({ totalSatang: satang, paymentVersion: z.number().int() }).strict()
/**
 * One approval for a refund the app itself worked out when an order was cancelled. It writes the same proposal and
 * decision as the two-page route, with the same step-up and checks, bound to the amount shown on the page.
 */
export async function approveRefund(tx: Tx, founder: Actor, refundId: string, body: z.infer<typeof approveRefundInput>) {
  requireRole(founder, 'founder'); requireStepUp(founder)
  const ref = z.uuid().safeParse(refundId).success ? await tx.maybe<{ order_id: string }>('select order_id from refunds where id = $1', [refundId]) : null
  if (!ref) throw new AppError('NOT_FOUND', 'ไม่พบคำขอคืนเงิน')
  const o = await lockOrder(tx, ref.order_id) // two taps, or two tabs, are decided one after the other
  const r = await tx.one('select * from refunds where id = $1', [refundId])
  const pay = await tx.one<{ version: number }>('select version from payments where id = $1', [r.payment_id])
  if (o.status !== 'cancelled' || r.status !== 'requested' || await tx.maybe(`select 1 from proposals where action = 'refund' and payload->>'refundId' = $1 and status in ('approved', 'executing')`, [refundId])) throw new AppError('CONFLICT', 'คำขอนี้ถูกตัดสินไปแล้ว')
  if (r.total_satang !== body.totalSatang || pay.version !== body.paymentVersion) throw new AppError('STALE_VERSION', 'ยอดเปลี่ยนไปแล้ว ตรวจอีกครั้ง')
  const t = await tx.maybe<{ id: string }>(`select id from tickets where order_id = $1 and detail->>'refundId' = $2 and status <> 'resolved' limit 1`, [o.id, refundId])
  const reason = `คืนหลังยกเลิก: ${r.reason}`.slice(0, 300)
  const { proposalId } = await createProposal(tx, founder, { action: 'refund', reason, ...(t ? { ticketId: t.id } : {}), payload: { orderId: o.id, refundId, foodSatang: r.food_satang, deliverySatang: r.delivery_satang, depositSatang: r.deposit_satang } }, 'founder')
  const p = await tx.one('select version, payload_hash from proposals where id = $1', [proposalId])
  const d = await decideProposal(tx, founder, proposalId, { decision: 'approve', version: p.version, payloadHash: p.payload_hash, reason })
  if ('refused' in d) throw new AppError('CONFLICT', 'ยอดหรือข้อมูลเปลี่ยนไป ตรวจอีกครั้ง')
  return { proposalId, ...d }
}

async function stillCurrent(tx: Tx, p: Row): Promise<boolean> {
  try {
    const t = await inspectTarget(tx, { action: p.action, payload: p.payload })
    return t.id === p.target_id && t.version === p.target_version && payloadHash({ action: p.action, target: t.id, version: t.version, payload: p.payload }) === p.payload_hash
  } catch (e) { if (e instanceof AppError) return false; throw e }
}

/** Worker side. Everything is rechecked, and a retry after a crash resumes instead of repeating. */
export async function executeProposal(db: Db, id: string): Promise<string> {
  const step = await db.tx(async tx => {
    const p = await tx.one('select * from proposals where id = $1 for update', [id])
    if (!['approved', 'executing'].includes(p.status)) return { p, skip: true }
    const now = await clock(tx)
    if (p.status === 'approved') {
      const founder = await tx.maybe(`select 1 from memberships where profile_id = $1 and role = 'founder'`, [p.approver_id])
      if (!founder || !(await stillCurrent(tx, p))) {
        await finish(tx, p, 'failed', { error: founder ? 'STALE' : 'APPROVER_REVOKED' }, now)
        return { p, skip: true }
      }
      await tx.q(`update proposals set status = 'executing', version = version + 1 where id = $1`, [id])
      const refundId = await applyLocal(tx, p, now)
      if (refundId === undefined) { await finish(tx, p, 'succeeded', { applied: true }, now); return { p, skip: true } }
      return { p, refundId }
    }
    const r = await tx.maybe<{ id: string }>('select id from refunds where idempotency_key = $1 or id::text = $2', [`proposal:${id}`, p.payload.refundId ?? ''])
    return { p, refundId: r?.id }
  })
  if ('skip' in step) return 'done'
  // A business refusal (for example the balance moved) ends the proposal; anything else is retried by the job.
  const outcome = await processRefund(db, step.refundId!).catch(e => { if (e instanceof AppError && e.code === 'CONFLICT') return 'failed'; throw e })
  await db.tx(async tx => finish(tx, step.p, outcome === 'failed' ? 'failed' : 'succeeded', { refundId: step.refundId, refund: outcome }, await clock(tx)))
  return outcome
}

/** Applies database-only effects. Returns a refund id when the provider still has to be called. */
async function applyLocal(tx: Tx, p: Row, now: Date): Promise<string | undefined> {
  if (p.action === 'store_pause') {
    await tx.q('update branches set paused_by_ops = true, pause_reason = $2, version = version + 1 where id = $1', [p.target_id, p.reason])
    return undefined
  }
  if (p.action === 'campaign') {
    await tx.q(`update campaign_drafts set status = 'approved_unpublished', version = version + 1 where id = $1`, [p.target_id])
    return undefined
  }
  const x = p.payload
  const o = await lockOrder(tx, x.orderId)
  if (p.action === 'refund') return x.refundId ?? requestRefund(tx, { orderId: o.id, food: x.foodSatang, delivery: x.deliverySatang, deposit: x.depositSatang, reason: p.reason, key: `proposal:${p.id}`, requestedBy: p.approver_id, at: now })
  if (x.toMerchantSatang > 0) {
    await tx.q('update payments set forfeited_deposit_satang = forfeited_deposit_satang + $2, version = version + 1 where order_id = $1', [o.id, x.toMerchantSatang])
    await postEntry(tx, { order: o, kind: 'deposit_to_merchant', key: `proposal:${p.id}`, memo: p.reason, at: now, lines: [{ account: 'deposit_liability', component: 'deposit', amount: x.toMerchantSatang }, { account: 'merchant_payable', component: 'deposit', amount: -x.toMerchantSatang }] })
  }
  await tx.q(`update returns set status = 'resolved' where order_id = $1`, [o.id])
  await tx.q(`update holds set status = 'cleaning' where order_id = $1`, [o.id])
  await tx.q('update orders set closed_at = coalesce(closed_at, $2) where id = $1', [o.id, now])
  await orderEvent(tx, o.id, 'equipment', 'disputed', 'cleaning', p.approver_id, 'founder', `คืนลูกค้า ${formatBaht(x.refundSatang)} ให้ร้าน ${formatBaht(x.toMerchantSatang)}`, now)
  await tx.q(`update tickets set status = 'resolved', resolved_at = $2, resolution = $3, version = version + 1 where dedupe_key = $1 and status <> 'resolved'`, [`dispute:${o.id}`, now, p.reason])
  if (x.refundSatang === 0) return undefined
  return requestRefund(tx, { orderId: o.id, food: 0, delivery: 0, deposit: x.refundSatang, reason: p.reason, key: `proposal:${p.id}`, requestedBy: p.approver_id, at: now })
}

async function finish(tx: Tx, p: Row, status: 'succeeded' | 'failed', outcome: Row, now: Date) {
  await tx.q('update proposals set status = $2, version = version + 1, outcome = $3::jsonb where id = $1', [p.id, status, JSON.stringify(outcome)])
  if (status === 'succeeded') {
    await tx.q(`update tickets set status = 'resolved', resolved_at = $2, resolution = $3, version = version + 1 where status <> 'resolved' and (id = $1 or ($4 = 'refund' and kind in ('refund_required','late_payment') and order_id::text = $5
      and exists (select 1 from payments where order_id = tickets.order_id and status = 'refunded')))`, [p.ticket_id, now, `ดำเนินการตามข้อเสนอ: ${p.reason}`, p.action, p.payload.orderId ?? ''])
  }
  await audit(tx, { actorId: null, actorType: 'system', action: `proposal.${status}`, targetType: 'proposal', targetId: p.id, reason: p.reason, after: outcome, at: now })
}

export async function expireProposals(tx: Tx, now: Date) {
  await tx.q(`update proposals set status = 'expired', version = version + 1, decision_reason = 'หมดอายุ 15 นาที' where status = 'proposed' and expires_at <= $1`, [now])
}
export const describeImpact = (i: Row): string => [
  i.order && `ออเดอร์ ${i.order}`, i.store && `ร้าน ${i.store}`, i.name && `แคมเปญ ${i.name}`, i.refundTotal !== undefined && `คืนลูกค้า ${formatBaht(i.refundTotal)}`,
  i.toMerchant !== undefined && `ให้ร้าน ${formatBaht(i.toMerchant)}`, i.budget && `งบไม่เกิน ${formatBaht(i.budget)}`, i.startsAt && `${dateTimeTh(i.startsAt)} – ${dateTimeTh(i.endsAt)}`,
].filter(Boolean).join(' · ')
