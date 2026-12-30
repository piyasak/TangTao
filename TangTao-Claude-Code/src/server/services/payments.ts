import { AppError } from '@/domain/errors'
import { paymentLines, refundLines, splitFood, type Rates } from '@/domain/ledger'
import { applyBp } from '@/domain/money'
import { dateTimeTh } from '@/domain/time'
import { paymentProvider, type PaymentEvent, verifyPaymentEvent } from '../adapters/payments'
import { config } from '../config'
import { type Actor, audit, enqueueJob, enqueueMessage, openTicket, tellFounderRefund } from '../core'
import { alertNewOrder } from './store-alerts'
import { clock, type Db, type Row, type Tx } from '../db'
import { lockOrder, orderEvent, requestRefund } from './orders'
import { partners, postEntry } from './ledger'

export const ratesOf = (o: Row): Rates => ({ feeBp: o.fee_bp, affiliateShareBp: o.affiliate_share_bp, agencyShareBp: o.agency_share_bp })

export async function startPayment(db: Db, actor: Actor, orderId: string, origin: string) {
  const prep = await db.tx(async tx => {
    const o = await lockOrder(tx, orderId)
    if (o.customer_id !== actor.id) throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
    const p = await tx.one('select * from payments where order_id = $1', [orderId])
    if (o.status !== 'awaiting_payment' || !['pending', 'failed'].includes(p.status)) throw new AppError('CONFLICT', 'ออเดอร์นี้ไม่ได้รอชำระเงินแล้ว')
    if (new Date(o.hold_until) <= await clock(tx)) throw new AppError('EXPIRED', 'หมดเวลาจองแล้ว กรุณาสั่งใหม่')
    const a = await tx.one('select external_account_id from merchant_payment_accounts where merchant_id = $1', [o.merchant_id])
    return { o, p, account: a.external_account_id as string }
  })
  const { url, ref } = await paymentProvider().createCheckout({
    paymentId: prep.p.id, orderId, orderCode: prep.o.code, amountSatang: prep.p.amount_satang, applicationFeeSatang: splitFood(prep.o.food_satang, ratesOf(prep.o)).fee,
    accountId: prep.account, returnUrl: `${origin}/orders/${orderId}`, attempt: 1,
  })
  await db.tx(tx => tx.q('update payments set provider_ref = $2 where id = $1 and provider_ref is distinct from $2', [prep.p.id, ref]))
  return { url }
}

/** Verify, store and queue in one transaction, then acknowledge. The work happens in the job. */
export async function ingestPaymentWebhook(db: Db, rawBody: string, signature: string | null) {
  const event = verifyPaymentEvent(rawBody, signature)
  if (event.livemode) throw new AppError('DISABLED', 'live events are not accepted')
  return db.tx(async tx => {
    const now = await clock(tx)
    const row = await tx.maybe<{ id: string }>(`insert into payment_events (provider, event_id, type, payload, received_at) values ('stripe',$1,$2,$3::jsonb,$4) on conflict (provider, event_id) do nothing returning id`, [event.id, event.type, JSON.stringify(event), now])
    if (!row) return { received: true, duplicate: true }
    await enqueueJob(tx, { kind: 'payment_event', payload: { id: row.id }, dedupeKey: `payment-event:${row.id}`, runAt: now, at: now })
    return { received: true, duplicate: false }
  })
}

export async function processPaymentEvent(tx: Tx, rowId: string): Promise<string> {
  const row = await tx.one('select * from payment_events where id = $1 for update', [rowId])
  if (row.processed_at) return row.outcome
  const now = await clock(tx)
  const outcome = await applyEvent(tx, row.payload as PaymentEvent, now)
  await tx.q('update payment_events set processed_at = $2, outcome = $3 where id = $1', [rowId, now, outcome])
  return outcome
}

async function applyEvent(tx: Tx, e: PaymentEvent, now: Date): Promise<string> {
  const paid = (e.type === 'checkout.session.completed' && e.object.paymentStatus === 'paid') || e.type === 'checkout.session.async_payment_succeeded'
  const failed = e.type === 'payment_intent.payment_failed' || e.type === 'checkout.session.async_payment_failed'
  if (e.type.startsWith('refund.')) return applyRefundEvent(tx, e, now)
  if (!paid && !failed) return 'ignored'

  const ref = e.object.paymentId ? await tx.maybe<{ order_id: string }>('select order_id from payments where id::text = $1', [e.object.paymentId]) : null
  if (!ref) {
    if (failed) return 'ignored_unmatched' // no money arrived, so there is nothing to look for
    await openTicket(tx, { kind: 'unmatched_payment', severity: 1, title: 'มีเงินเข้าที่ไม่ตรงกับออเดอร์ใด', dedupeKey: `unmatched:${e.id}`, detail: { eventId: e.id, amount: e.object.amount }, at: now })
    return 'unmatched'
  }
  // Orders are always locked before payments.
  const o = await lockOrder(tx, ref.order_id)
  const p = await tx.one('select * from payments where order_id = $1 for update', [o.id])
  const acct = await tx.one('select external_account_id from merchant_payment_accounts where merchant_id = $1', [o.merchant_id])
  if (e.object.amount !== p.amount_satang || e.object.currency !== 'thb' || e.account !== acct.external_account_id) {
    if (failed) return 'ignored_mismatch'
    await openTicket(tx, { kind: 'payment_mismatch', severity: 1, title: `${o.code} ยอดหรือบัญชีรับเงินไม่ตรง`, dedupeKey: `mismatch:${e.id}`, orderId: o.id, merchantId: o.merchant_id, branchId: o.branch_id, detail: { expected: p.amount_satang, received: e.object.amount }, at: now })
    return 'mismatch'
  }
  if (failed) {
    if (p.status !== 'pending') return 'ignored_out_of_order' // a late failure never undoes a confirmed payment
    await tx.q(`update payments set status = 'failed', version = version + 1 where id = $1`, [p.id])
    await orderEvent(tx, o.id, 'payment', p.status, 'failed', null, 'provider', null, now)
    return 'failed'
  }
  if (!['pending', 'failed'].includes(p.status)) return 'already_paid'
  const late = o.status !== 'awaiting_payment' || new Date(o.hold_until) <= now
  await tx.q(`update payments set status = 'paid', paid_at = $2, provider_charge_ref = $3, review_state = $4, version = version + 1 where id = $1`, [p.id, now, e.object.paymentIntent, late ? 'held' : 'none'])
  await orderEvent(tx, o.id, 'payment', p.status, 'paid', null, 'provider', late ? 'เงินเข้าหลังหมดเวลา พักไว้ตรวจ' : null, now)
  if (late) {
    if (o.status === 'awaiting_payment') {
      await tx.q(`update orders set status = 'cancelled', version = version + 1, cancelled_at = $2, closed_at = $2, cancel_reason = 'หมดเวลาชำระเงิน' where id = $1`, [o.id, now])
      await tx.q(`update holds set status = 'expired', consumes_slot = false where order_id = $1`, [o.id])
      await orderEvent(tx, o.id, 'status', 'awaiting_payment', 'cancelled', null, 'system', 'หมดเวลาชำระเงิน', now)
    }
    await postEntry(tx, { order: o, kind: 'late_payment', key: `payment:${p.id}`, at: now, lines: [{ account: 'processor_clearing', component: 'cash', amount: p.amount_satang }, { account: 'suspense', component: 'late_payment', amount: -p.amount_satang }] })
    const refundId = await requestRefund(tx, { orderId: o.id, food: o.food_satang, delivery: o.delivery_satang, deposit: o.deposit_satang, reason: 'เงินเข้าหลังหมดเวลาจอง', key: `late:${p.id}`, requestedBy: null, at: now })
    const t = await openTicket(tx, { kind: 'late_payment', severity: 2, title: `${o.code} เงินเข้าหลังหมดเวลาจอง`, dedupeKey: `refund:${o.id}`, orderId: o.id, merchantId: o.merchant_id, branchId: o.branch_id, detail: { amount: p.amount_satang, refundId }, at: now })
    if (t.created) await tellFounderRefund(tx, { ticketId: t.id, code: o.code, satang: p.amount_satang, reason: 'เงินเข้าหลังหมดเวลาจอง', at: now })
    return 'late_held'
  }
  await confirmPaid(tx, o, p, now)
  return 'paid'
}

async function confirmPaid(tx: Tx, o: Row, p: Row, now: Date) {
  await tx.q(`update orders set status = 'awaiting_store', version = version + 1, paid_at = $2 where id = $1`, [o.id, now])
  await tx.q(`update holds set status = 'reserved' where order_id = $1`, [o.id])
  await orderEvent(tx, o.id, 'status', 'awaiting_payment', 'awaiting_store', null, 'system', null, now)
  const referral = o.affiliate_share_bp > 0 ? await tx.maybe<{ affiliate_id: string }>('select affiliate_id from referrals where order_id = $1', [o.id]) : null
  const agency = o.agency_share_bp > 0 ? await tx.maybe<{ agency_id: string }>('select agency_id from agency_assignments where merchant_id = $1 and active and has_contract', [o.merchant_id]) : null
  // If a partner has gone since checkout, the platform keeps the share rather than owing it to nobody.
  const rates = { feeBp: o.fee_bp, affiliateShareBp: referral ? o.affiliate_share_bp : 0, agencyShareBp: agency ? o.agency_share_bp : 0 }
  const s = splitFood(o.food_satang, rates)
  for (const c of [{ kind: 'affiliate', id: referral?.affiliate_id, bp: rates.affiliateShareBp, amt: s.affiliate }, { kind: 'agency', id: agency?.agency_id, bp: rates.agencyShareBp, amt: s.agency }])
    if (c.id) await tx.q('insert into commissions (order_id, beneficiary_id, kind, rate_bp, original_satang, amount_satang, created_at, updated_at) values ($1,$2,$3,$4,$5,$5,$6,$6)', [o.id, c.id, c.kind, c.bp, c.amt, now])
  await postEntry(tx, { order: o, kind: 'payment', key: `payment:${p.id}`, at: now, affiliateId: referral?.affiliate_id, agencyId: agency?.agency_id, lines: paymentLines({ food: o.food_satang, delivery: o.delivery_satang, deposit: o.deposit_satang }, rates) })
  await enqueueMessage(tx, { channel: 'in_app', branchId: o.branch_id, template: 'new_order', body: `ออเดอร์ใหม่ ${o.code} รอบ ${dateTimeTh(o.slot_at)}`, dedupeKey: `new-order:${o.id}`, at: now })
  await alertNewOrder(tx, o, now)
}

export interface RefundRow extends Row { id: string; order_id: string; status: string; food_satang: number; delivery_satang: number; deposit_satang: number; total_satang: number; failed_refs: string[] }

export async function assertRefundable(tx: Tx, orderId: string, r: { food: number; delivery: number; deposit: number }, exceptRefundId?: string) {
  const p = await tx.one('select * from payments where order_id = $1 for update', [orderId])
  const o = await tx.one('select * from orders where id = $1', [orderId])
  if (!['paid', 'partially_refunded'].includes(p.status)) throw new AppError('CONFLICT', 'รายการนี้ไม่มียอดให้คืน')
  const pending = await tx.one<{ food: number; delivery: number; deposit: number }>(
    `select coalesce(sum(food_satang),0)::bigint as food, coalesce(sum(delivery_satang),0)::bigint as delivery, coalesce(sum(deposit_satang),0)::bigint as deposit from refunds where order_id = $1 and status = 'processing' and id is distinct from $2`, [orderId, exceptRefundId ?? null])
  const left = { food: o.food_satang - p.refunded_food_satang - pending.food, delivery: o.delivery_satang - p.refunded_delivery_satang - pending.delivery, deposit: o.deposit_satang - p.refunded_deposit_satang - p.forfeited_deposit_satang - pending.deposit }
  if (r.food > left.food || r.delivery > left.delivery || r.deposit > left.deposit) throw new AppError('CONFLICT', 'ยอดคืนเกินยอดคงเหลือ', left)
  return { payment: p, order: o, left }
}

/** Runs outside any single transaction because it calls the provider; the refund id is the provider idempotency key. */
export async function processRefund(db: Db, refundId: string): Promise<string> {
  const c = await db.tx(async tx => {
    const r0 = await tx.one<RefundRow>('select * from refunds where id = $1', [refundId])
    await lockOrder(tx, r0.order_id)
    const r = await tx.one<RefundRow>('select * from refunds where id = $1 for update', [refundId])
    if (r.status === 'succeeded' || r.status === 'rejected') return { done: r.status }
    const { payment, order } = await assertRefundable(tx, r.order_id, { food: r.food_satang, delivery: r.delivery_satang, deposit: r.deposit_satang }, r.id)
    await tx.q(`update refunds set status = 'processing' where id = $1`, [r.id])
    const a = await tx.one('select external_account_id from merchant_payment_accounts where merchant_id = $1', [order.merchant_id])
    return { r, payment, account: a.external_account_id as string }
  })
  if ('done' in c) return c.done!
  const out = await paymentProvider().refund({ refundId, providerRef: c.payment.provider_charge_ref, accountId: c.account, amountSatang: c.r.total_satang, attempt: c.r.failed_refs.length + 1 })
  return db.tx(async tx => {
    const now = await clock(tx)
    if (out.status === 'succeeded') return finalizeRefund(tx, refundId, out.ref, now)
    if (out.status === 'failed') return failRefund(tx, refundId, out.ref, now)
    await tx.q('update refunds set provider_ref = $2 where id = $1', [refundId, out.ref])
    return 'pending'
  })
}

/** Posts the reversal exactly once, however many times the provider tells us about it. */
export async function finalizeRefund(tx: Tx, refundId: string, providerRef: string, now: Date): Promise<string> {
  const r0 = await tx.one<RefundRow>('select * from refunds where id = $1', [refundId])
  const o = await lockOrder(tx, r0.order_id)
  const p = await tx.one('select * from payments where order_id = $1 for update', [o.id])
  const r = await tx.one<RefundRow>('select * from refunds where id = $1 for update', [refundId])
  if (r.status === 'succeeded') return 'already_succeeded'
  const held = p.review_state === 'held'
  const foodBefore = o.food_satang - p.refunded_food_satang
  const who = await partners(tx, o.id)
  const rates = { feeBp: o.fee_bp, affiliateShareBp: who.affiliateId ? o.affiliate_share_bp : 0, agencyShareBp: who.agencyId ? o.agency_share_bp : 0 }
  await postEntry(tx, {
    order: o, kind: 'refund', key: `refund:${r.id}`, memo: r.reason, at: now, ...who,
    lines: held ? [{ account: 'processor_clearing', component: 'cash', amount: -r.total_satang }, { account: 'suspense', component: 'late_payment', amount: r.total_satang }]
      : refundLines({ food: r.food_satang, delivery: r.delivery_satang, deposit: r.deposit_satang }, foodBefore, rates),
  })
  const total = p.refunded_food_satang + p.refunded_delivery_satang + p.refunded_deposit_satang + r.total_satang
  await tx.q(`update payments set refunded_food_satang = refunded_food_satang + $2, refunded_delivery_satang = refunded_delivery_satang + $3, refunded_deposit_satang = refunded_deposit_satang + $4,
    status = $5, review_state = case when review_state = 'held' and $5 = 'refunded' then 'resolved' else review_state end, version = version + 1 where id = $1`,
    [p.id, r.food_satang, r.delivery_satang, r.deposit_satang, total === p.amount_satang ? 'refunded' : 'partially_refunded'])
  await tx.q(`update refunds set status = 'succeeded', provider_ref = $2, completed_at = $3 where id = $1`, [r.id, providerRef, now])
  if (r.food_satang > 0 && !held) {
    const net = foodBefore - r.food_satang
    for (const c of await tx.q('select * from commissions where order_id = $1 and not is_adjustment for update', [o.id])) {
      if (c.status === 'reversed') continue
      if (c.status === 'recorded_paid') {
        const delta = applyBp(net, c.rate_bp) - applyBp(foodBefore, c.rate_bp)
        if (delta) await tx.q(`insert into commissions (order_id, beneficiary_id, kind, is_adjustment, rate_bp, original_satang, amount_satang, status, payable_at, source_refund_id, created_at, updated_at) values ($1,$2,$3,true,$4,$5,$5,'payable',$6,$7,$6,$6)`, [o.id, c.beneficiary_id, c.kind, c.rate_bp, delta, now, r.id])
      } else {
        await tx.q(`update commissions set amount_satang = $2, status = case when $3 then 'reversed' else status end, updated_at = $4 where id = $1`, [c.id, applyBp(net, c.rate_bp), net === 0, now])
      }
    }
  }
  const feeBack = splitFood(foodBefore, rates).fee - splitFood(foodBefore - r.food_satang, rates).fee
  if (feeBack > 0) await enqueueJob(tx, { kind: 'refund_fee', payload: { refundId: r.id, amountSatang: feeBack }, dedupeKey: `refund-fee:${r.id}`, runAt: now, at: now })
  await orderEvent(tx, o.id, 'refund', null, 'succeeded', null, 'system', r.reason, now)
  await enqueueMessage(tx, { channel: 'in_app', recipientId: o.customer_id, template: 'refund_done', body: `คืนเงิน ${o.code} แล้ว`, dedupeKey: `refund-done:${r.id}`, at: now })
  await audit(tx, { actorId: null, actorType: 'system', action: 'refund.succeeded', targetType: 'order', targetId: o.id, reason: r.reason, before: { refunded: total - r.total_satang }, after: { refunded: total, refundId: r.id }, at: now })
  return 'succeeded'
}

export async function processFeeRefund(db: Db, p: { refundId: string; amountSatang: number }) {
  const x = await db.tx(tx => tx.one(`select p.provider_charge_ref, a.external_account_id from refunds r join payments p on p.id = r.payment_id join orders o on o.id = r.order_id join merchant_payment_accounts a on a.merchant_id = o.merchant_id where r.id = $1`, [p.refundId]))
  await paymentProvider().refundFee({ refundId: p.refundId, providerRef: x.provider_charge_ref, accountId: x.external_account_id, amountSatang: p.amountSatang })
}

async function failRefund(tx: Tx, refundId: string, providerRef: string, now: Date) {
  const r = await tx.maybe<RefundRow>(`update refunds set status = 'failed', provider_ref = null, failed_refs = array_append(failed_refs, $2) where id = $1 and status = 'processing' and not ($2 = any(failed_refs)) returning *`, [refundId, providerRef])
  if (!r) return 'ignored'
  await openTicket(tx, { kind: 'refund_failed', severity: 1, title: 'ผู้ให้บริการคืนเงินไม่สำเร็จ', dedupeKey: `refund-failed:${r.id}:${r.failed_refs.length}`, orderId: r.order_id, detail: { refundId }, at: now })
  return 'failed'
}

async function applyRefundEvent(tx: Tx, e: PaymentEvent, now: Date): Promise<string> {
  const r = e.object.refundId ? await tx.maybe<RefundRow>('select * from refunds where id::text = $1', [e.object.refundId]) : null
  if (!r) {
    await openTicket(tx, { kind: 'external_refund', severity: 1, title: 'พบการคืนเงินที่ไม่ได้สั่งจากระบบ', dedupeKey: `ext-refund:${e.object.id}`, detail: { providerRefund: e.object.id, amount: e.object.amount }, at: now })
    return 'unmatched_refund'
  }
  if (e.object.amount !== r.total_satang) {
    await openTicket(tx, { kind: 'payment_mismatch', severity: 1, title: 'ยอดคืนเงินไม่ตรงกับที่อนุมัติ', dedupeKey: `mismatch:${e.id}`, orderId: r.order_id, detail: { expected: r.total_satang, received: e.object.amount }, at: now })
    return 'mismatch'
  }
  const failed = e.object.status === 'failed' || e.object.status === 'canceled'
  // Old attempt speaking up again: a repeat of its failure is nothing new, but a success would mean money left twice.
  if (r.failed_refs.includes(e.object.id) && failed) return 'ignored'
  if ((failed && r.status === 'succeeded') || (e.object.status === 'succeeded' && r.failed_refs.includes(e.object.id))) {
    await openTicket(tx, { kind: 'payment_mismatch', severity: 1, title: 'สถานะคืนเงินเปลี่ยนหลังบันทึกแล้ว ตรวจกับผู้ให้บริการ', dedupeKey: `refund-reversed:${e.object.id}`, orderId: r.order_id, detail: { refundId: r.id, providerRefund: e.object.id, amount: r.total_satang }, at: now })
    return 'needs_review'
  }
  if (e.object.status === 'succeeded') return finalizeRefund(tx, r.id, e.object.id, now)
  if (failed) return failRefund(tx, r.id, e.object.id, now)
  return 'ignored'
}

export async function expireCheckout(db: Db, orderId: string) {
  if (config().payments.provider === 'disabled') return 'skipped'
  const p = await db.tx(tx => tx.one('select p.provider_ref, p.status, a.external_account_id from payments p join orders o on o.id = p.order_id join merchant_payment_accounts a on a.merchant_id = o.merchant_id where o.id = $1', [orderId]))
  if (!p.provider_ref || p.status === 'paid') return 'nothing_to_expire'
  await paymentProvider().expireCheckout(p.provider_ref, p.external_account_id)
  return 'expired'
}
