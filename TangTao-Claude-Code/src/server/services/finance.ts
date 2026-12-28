import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { splitFood } from '@/domain/ledger'
import { bangkokAt, bangkokDate, shiftDate } from '@/domain/time'
import { type Actor, audit, checkVersion, openTicket, requireRole, requireStepUp } from '../core'
import { paymentProvider } from '../adapters/payments'
import { clock, type Db, type Row, type Tx } from '../db'
import { postEntry } from './ledger'
import { ratesOf } from './payments'

const CHECK = `select p.id as payment_id, o.id as order_id, o.code, o.merchant_id, o.branch_id, o.deposit_satang, p.provider_charge_ref, pa.external_account_id,
    p.amount_satang as received, p.refunded_food_satang + p.refunded_delivery_satang + p.refunded_deposit_satang as refunded,
    coalesce((select sum(l.amount_satang) from journal_lines l join journal_entries e on e.id = l.entry_id where e.order_id = o.id and l.account = 'processor_clearing'), 0)::bigint as ledger
  from payments p join orders o on o.id = p.order_id join merchant_payment_accounts pa on pa.merchant_id = o.merchant_id where p.paid_at is not null`
const diffOf = (r: Row) => (r.received - r.refunded) - r.ledger

/** Compares every confirmed payment, net of refunds, with the ledger (and with Stripe when connected). */
export async function reconcile(db: Db) {
  const { now, rows } = await db.tx(async tx => ({ now: await clock(tx), rows: await tx.q(`${CHECK} and p.paid_at <= $1 order by p.paid_at`, [await clock(tx)]) }))
  const recent = rows.filter(r => r.provider_charge_ref).slice(-200)
  const provider = new Map<string, { receivedSatang: number; refundedSatang: number }>()
  for (const r of recent) {
    const l = await paymentProvider().lookup(r.provider_charge_ref, r.external_account_id)
    if (l) provider.set(r.payment_id, l)
  }
  return db.tx(async tx => {
    const bad: { code: string; difference: number; source: string }[] = []
    for (const r of rows) {
      const p = provider.get(r.payment_id)
      const internal = diffOf(r)
      const external = p ? (p.receivedSatang - p.refundedSatang) - (r.received - r.refunded) : 0
      if (!internal && !external) continue
      bad.push({ code: r.code, difference: internal || external, source: internal ? 'ledger' : 'provider' })
      const t = await openTicket(tx, { kind: 'reconciliation', severity: 1, title: `${r.code} ยอดไม่ตรงกัน`, dedupeKey: `recon:${r.payment_id}`, orderId: r.order_id, merchantId: r.merchant_id, branchId: r.branch_id, detail: { received: r.received, refunded: r.refunded, ledger: r.ledger, provider: p ?? null, difference: internal || external }, at: now })
      if (!t.created) await tx.q(`update tickets set status = 'open', resolved_at = null, resolution = null, version = version + 1 where id = $1 and status = 'resolved'`, [t.id])
    }
    // A report closed before the mismatch was found is held too, and released once every payment agrees.
    await tx.q(`update statements s set status = case when x.held then 'blocked' else 'draft' end, version = s.version + 1 from (select s2.id, exists(select 1 from tickets t where t.merchant_id = s2.merchant_id and t.status <> 'resolved' and t.kind in ('reconciliation','payment_mismatch')) as held from statements s2 where s2.status in ('draft','blocked')) x where x.id = s.id and s.status <> case when x.held then 'blocked' else 'draft' end`)
    const total = bad.reduce((s, b) => s + Math.abs(b.difference), 0)
    await tx.q('insert into reconciliations (business_date, ran_at, payments_checked, mismatches, difference_satang, detail) values ($1::date,$2,$3,$4,$5,$6::jsonb)', [bangkokDate(now), now, rows.length, bad.length, total, JSON.stringify(bad)])
    return { checked: rows.length, mismatches: bad.length }
  })
}
export async function paymentDifference(tx: Tx, orderId: string) {
  const r = await tx.maybe(`${CHECK} and o.id = $1`, [orderId])
  return r ? { ...r, difference: diffOf(r) } as Row : null
}

export async function closeStatements(tx: Tx, date: string, now: Date) {
  const merchants = await tx.q(`select distinct l.merchant_id as id from journal_lines l join journal_entries e on e.id = l.entry_id left join statement_items i on i.entry_id = e.id where i.entry_id is null and e.occurred_at <= $1`, [now])
  for (const m of merchants) {
    const s = await tx.one<{ food: number; delivery: number; fee: number; other: number }>(
      `select ${['food', 'delivery', 'fee', 'other'].map(c => `coalesce(-sum(l.amount_satang) filter (where ${c === 'other' ? `l.component not in ('food','delivery','fee')` : `l.component = '${c}'`}), 0)::bigint as ${c}`).join(', ')}
       from journal_lines l join journal_entries e on e.id = l.entry_id left join statement_items i on i.entry_id = e.id where l.merchant_id = $1 and l.account = 'merchant_payable' and i.entry_id is null and e.occurred_at <= $2`, [m.id, now])
    if (!s.food && !s.delivery && !s.fee && !s.other) continue // e.g. only a deposit moved; nothing to approve
    const { held } = await tx.one<{ held: number }>(`select coalesce(-sum(amount_satang), 0)::bigint as held from journal_lines where merchant_id = $1 and account = 'deposit_liability'`, [m.id])
    const blocked = await openMismatch(tx, m.id)
    const row = await tx.maybe<{ id: string }>(
      `insert into statements (merchant_id, business_date, food_satang, delivery_satang, fee_satang, other_satang, net_satang, deposits_held_satang, status, closed_at)
       values ($1,$2::date,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (merchant_id, business_date) do nothing returning id`,
      [m.id, date, s.food, s.delivery, s.fee, s.other, s.food + s.delivery + s.fee + s.other, held, blocked ? 'blocked' : 'draft', now])
    if (row) await tx.q(`insert into statement_items (statement_id, entry_id) select $1, e.id from journal_entries e left join statement_items i on i.entry_id = e.id
      where i.entry_id is null and e.occurred_at <= $3 and exists (select 1 from journal_lines l where l.entry_id = e.id and l.merchant_id = $2)`, [row.id, m.id, now])
  }
  return merchants.length
}
const openMismatch = async (tx: Tx, merchantId: string) => !!(await tx.maybe(`select 1 from tickets where merchant_id = $1 and status <> 'resolved' and kind in ('reconciliation','payment_mismatch') limit 1`, [merchantId]))

export const statementInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('approve'), version: z.number().int(), reason: z.string().trim().min(3).max(300) }).strict(),
  z.object({ action: z.literal('record_paid'), version: z.number().int(), externalRef: z.string().trim().min(4).max(80), reason: z.string().trim().min(3).max(300) }).strict(),
])
/** Records a transfer the founder already made at the bank. Nothing here can move money. */
export async function statementAction(tx: Tx, actor: Actor, id: string, body: z.infer<typeof statementInput>) {
  requireRole(actor, 'founder'); requireStepUp(actor)
  const s = await tx.maybe('select * from statements where id = $1 for update', [id])
  if (!s) throw new AppError('NOT_FOUND', 'ไม่พบรายงาน')
  checkVersion(s.version, body.version)
  const now = await clock(tx)
  if (await openMismatch(tx, s.merchant_id)) throw new AppError('CONFLICT', 'ร้านนี้มียอดไม่ตรงค้างอยู่ ต้องแก้ก่อนปิดรอบ')
  const ok = body.action === 'approve' ? ['draft', 'blocked'].includes(s.status) : s.status === 'approved'
  if (!ok) throw new AppError('ILLEGAL_TRANSITION', 'สถานะรายงานไม่ถูกต้อง')
  const to = body.action === 'approve' ? 'approved' : 'recorded_paid'
  await tx.q('update statements set status = $2, external_ref = $3, version = version + 1 where id = $1', [id, to, body.action === 'record_paid' ? body.externalRef : null])
  await audit(tx, { actorId: actor.id, actorType: 'user', action: `statement.${body.action}`, targetType: 'statement', targetId: id, reason: body.reason, before: { status: s.status }, after: { status: to, externalRef: 'externalRef' in body ? body.externalRef : undefined }, at: now })
  return { status: to }
}

export async function matureCommissions(tx: Tx, now: Date) {
  await tx.q(`update commissions c set status = 'payable', updated_at = $1 where status = 'eligible' and payable_at <= $1
    and not exists (select 1 from returns r where r.order_id = c.order_id and r.status = 'disputed')
    and not exists (select 1 from tickets t where t.order_id = c.order_id and t.status <> 'resolved' and (t.kind like 'customer_%' or t.kind in ('refund_required','reconciliation','stove_dispute')))
    and not exists (select 1 from refunds f where f.order_id = c.order_id and f.food_satang > 0 and f.status in ('requested','processing'))`, [now])
}
export const commissionPaidInput = z.object({ beneficiaryId: z.uuid(), expectedSatang: z.number().int(), externalRef: z.string().trim().min(4).max(80), reason: z.string().trim().min(3).max(300) }).strict()
export async function recordCommissionPaid(tx: Tx, actor: Actor, body: z.infer<typeof commissionPaidInput>) {
  requireRole(actor, 'founder'); requireStepUp(actor)
  const rows = await tx.q(`select * from commissions where beneficiary_id = $1 and status = 'payable' for update`, [body.beneficiaryId])
  const total = rows.reduce((s, r) => s + r.amount_satang, 0)
  if (total <= 0 || total !== body.expectedSatang) throw new AppError('CONFLICT', 'ยอดพร้อมจ่ายเปลี่ยนไปแล้ว กรุณาตรวจใหม่', { total })
  const now = await clock(tx)
  await tx.q(`update commissions set status = 'recorded_paid', external_ref = $2, updated_at = $3 where id = any($1::uuid[])`, [rows.map(r => r.id), body.externalRef, now])
  await audit(tx, { actorId: actor.id, actorType: 'user', action: 'commission.recorded_paid', targetType: 'profile', targetId: body.beneficiaryId, reason: body.reason, after: { total, count: rows.length, externalRef: body.externalRef }, at: now })
  return { total, count: rows.length }
}

/** The one correction supported in-app: a deposit that was received but never journalled. */
export async function postMissingDeposit(tx: Tx, actor: Actor, orderId: string, reason: string) {
  requireRole(actor, 'founder'); requireStepUp(actor)
  const o = await tx.one('select * from orders where id = $1 for update', [orderId])
  const d = await paymentDifference(tx, orderId)
  const dep = await tx.one<{ n: number }>(`select count(*)::int as n from journal_lines l join journal_entries e on e.id = l.entry_id where e.order_id = $1 and l.account = 'deposit_liability'`, [orderId])
  if (!d || d.difference !== o.deposit_satang || o.deposit_satang === 0 || dep.n > 0) throw new AppError('CONFLICT', 'ส่วนต่างไม่ใช่มัดจำที่ตกหล่น ต้องตรวจกับผู้ทำบัญชี')
  const now = await clock(tx)
  await postEntry(tx, { order: o, kind: 'correction', key: `missing-deposit:${orderId}`, memo: reason, at: now, lines: [{ account: 'processor_clearing', component: 'cash', amount: o.deposit_satang }, { account: 'deposit_liability', component: 'deposit', amount: -o.deposit_satang }] })
  return { posted: o.deposit_satang }
}

export interface Summary { date: string; gmvSatang: number; orders: number; feeSatang: number; affiliateSatang: number; agencySatang: number; platformNetSatang: number }
async function daySummary(tx: Tx, date: string): Promise<Summary> {
  const rows = await tx.q('select o.*, p.refunded_food_satang from orders o join payments p on p.order_id = o.id where o.delivered_at >= $1 and o.delivered_at < $2', [bangkokAt(date), bangkokAt(shiftDate(date, 1))])
  const t: Summary = { date, gmvSatang: 0, orders: rows.length, feeSatang: 0, affiliateSatang: 0, agencySatang: 0, platformNetSatang: 0 }
  for (const o of rows) {
    const net = o.food_satang - o.refunded_food_satang
    const s = splitFood(net, ratesOf(o))
    t.gmvSatang += net; t.feeSatang += s.fee; t.affiliateSatang += s.affiliate; t.agencySatang += s.agency; t.platformNetSatang += s.platformNet
  }
  return t
}
/** GMV here means delivered food, after refunds, excluding delivery and deposits. */
export async function businessSummary(tx: Tx, date: string) {
  const now = await clock(tx)
  const today = bangkokDate(now)
  const [day, previous] = [await daySummary(tx, date), await daySummary(tx, shiftDate(date, -1))]
  const { open, mismatched } = await tx.one<{ open: number; mismatched: number }>(`select count(*)::int as open, count(*) filter (where kind in ('reconciliation','payment_mismatch','unmatched_payment'))::int as mismatched from tickets where status <> 'resolved' and needs_founder`)
  const last = await tx.maybe('select ran_at from reconciliations order by ran_at desc limit 1')
  const gaps: string[] = []
  if (date >= today) gaps.push('วันยังไม่จบ')
  if (mismatched) gaps.push(`มียอดไม่ตรง ${mismatched} รายการ`)
  if (!last || new Date(last.ran_at) < bangkokAt(shiftDate(date, 1))) gaps.push('ยังไม่ได้กระทบยอดหลังปิดวัน')
  return { ...day, previous, openCases: open, complete: gaps.length === 0, gaps, sourceAt: now.toISOString() }
}
export type BusinessSummary = Awaited<ReturnType<typeof businessSummary>>

/** Pilot targets, always with numerator, denominator and period. */
export async function operationsMetrics(tx: Tx, days = 30) {
  const now = await clock(tx)
  const from = bangkokAt(shiftDate(bangkokDate(now), -(days - 1)))
  const r = await tx.one(
    `select (select count(*)::int from orders where paid_at >= $1) as orders,
       (select count(distinct t.order_id)::int from tickets t join orders o on o.id = t.order_id where o.paid_at >= $1 and t.needs_founder) as intervened,
       (select count(*)::int from jobs where status in ('succeeded','dead') and created_at >= $1) + (select count(*)::int from outbox where automated and status in ('sent','dead') and created_at >= $1) as automated,
       (select count(*)::int from jobs where status = 'succeeded' and replays = 0 and created_at >= $1) + (select count(*)::int from outbox where automated and status = 'sent' and replays = 0 and created_at >= $1) as automated_ok,
       (select count(*)::int * 5 from (select distinct floor(extract(epoch from at) / 300) from audit_log a where a.actor_type = 'user' and a.at >= $2
          and exists (select 1 from memberships m where m.profile_id = a.actor_id and m.role = 'founder')) x) as founder_minutes_today`, [from, bangkokAt(bangkokDate(now))])
  return { ...r, days, from: from.toISOString() } as { orders: number; intervened: number; automated: number; automated_ok: number; founder_minutes_today: number; days: number; from: string }
}
