import { z } from 'zod'
import { CARRIER_KEYS, trackingAllowed } from '@/domain/carriers'
import { AppError } from '@/domain/errors'
import { kmTh, metresBetween, pinInput, pinOf } from '@/domain/geo'
import { canonical } from '@/domain/hash'
import { nextStatus, type OrderAction, type OrderActor, type OrderStatus } from '@/domain/order-machine'
import { priceOrder, type Breakdown, type PriceLine } from '@/domain/pricing'
import { attribute, commissionPayableAt, type Touch } from '@/domain/referral'
import { addMinutes, bangkokDate, dateTimeTh } from '@/domain/time'
import { config } from '../config'
import { alertStore } from './store-alerts'
import { type Actor, audit, checkVersion, enqueueJob, enqueueMessage, managesBranch, openTicket, tellFounderRefund } from '../core'
import { clock, type Row, type Tx } from '../db'
import { upcomingSlots } from './catalog'

export const HOLD_MINUTES = 10

export const quoteInput = z.object({
  branchId: z.uuid(), slotId: z.uuid(), items: z.array(z.object({ menuId: z.uuid(), qty: z.number().int().min(1).max(50) })).min(1).max(40),
  stove: z.boolean(), fulfillment: z.enum(['delivery', 'pickup']),
}).strict()
export type QuoteInput = z.infer<typeof quoteInput>
export interface Snapshot { branchId: string; branchName: string; branchPhone: string; slotId: string; slotAt: string; returnDue: string | null; fulfillment: 'delivery' | 'pickup'; stove: boolean; lines: PriceLine[]; breakdown: Breakdown; terms: string }
export interface Quote { quoteId: string; snapshot: Snapshot; breakdown: Breakdown; expiresAt: string }

const TERMS = 'มัดจำเตาคืนหลังร้านตรวจรับ ร้านไม่หักเงินเอง หากชำรุดจะเปิดเคสให้ผู้ดูแลตรวจ ยกเลิกได้ก่อนร้านรับออเดอร์'

async function alternatives(tx: Tx, branchId: string, slotId: string, stove: boolean, now: Date) {
  return (await upcomingSlots(tx, [branchId], now)).filter(s => s.id !== slotId && s.left > 0 && (!stove || s.stoves > 0)).slice(0, 3)
    .map(s => ({ slotId: s.id, at: new Date(s.starts_at).toISOString(), label: dateTimeTh(s.starts_at) }))
}

/** Reads current prices and availability. Nothing from the client is trusted except ids and quantities. */
async function buildSnapshot(tx: Tx, input: QuoteInput, now: Date): Promise<Snapshot> {
  const b = await tx.maybe(
    `select b.*, m.status as merchant_status, pa.status as account_status, app.return_due(s.starts_at, b.return_time) as return_due, s.starts_at, s.cutoff_at, s.active as slot_active
     from branches b join merchants m on m.id = b.merchant_id left join merchant_payment_accounts pa on pa.merchant_id = m.id
       left join slots s on s.id = $2 and s.branch_id = b.id where b.id = $1`, [input.branchId, input.slotId])
  if (!b) throw new AppError('NOT_FOUND', 'ไม่พบร้านนี้')
  if (!b.is_open || b.paused_by_ops || b.merchant_status !== 'approved' || b.account_status !== 'ready') throw new AppError('STORE_CLOSED', 'ร้านนี้ปิดรับออเดอร์ชั่วคราว')
  if (!b.starts_at || !b.slot_active || new Date(b.cutoff_at) <= now) throw new AppError('SLOT_CLOSED', 'รอบนี้ปิดรับแล้ว เลือกรอบถัดไปได้เลย', { alternatives: await alternatives(tx, input.branchId, input.slotId, input.stove, now) })
  if (input.fulfillment === 'delivery' ? !b.delivery_enabled : !b.pickup_enabled) throw new AppError('INVALID', 'ร้านไม่เปิดวิธีรับอาหารนี้')
  if (input.stove && b.deposit_satang > 0 && !config().payments.depositEnabled) throw new AppError('INVALID', 'ยังไม่เปิดยืมเตา เพราะการคืนมัดจำยังไม่ผ่านการทดสอบกับผู้ให้บริการรับเงิน')
  const ids = input.items.map(i => i.menuId)
  if (new Set(ids).size !== ids.length) throw new AppError('INVALID', 'รายการอาหารซ้ำกัน')
  const menus = await tx.q('select * from menus where branch_id = $1 and active and id = any($2::uuid[])', [input.branchId, ids])
  const lines: PriceLine[] = input.items.map(i => {
    const m = menus.find(x => x.id === i.menuId)
    if (!m) throw new AppError('INVALID', 'มีเมนูที่ร้านปิดขายแล้ว กรุณาเลือกใหม่')
    return { menuId: m.id, menuVersion: m.version, name: m.name, kind: m.kind, ...(m.price_per === 'set' ? { per: 'set' as const } : {}), qty: i.qty, unitSatang: m.price_satang }
  }).sort((x, y) => x.menuId.localeCompare(y.menuId))
  const breakdown = priceOrder({ lines, fulfillment: input.fulfillment, deliveryFeeSatang: b.delivery_fee_satang, stove: input.stove, depositSatang: b.deposit_satang })
  return {
    branchId: b.id, branchName: b.name, branchPhone: b.phone, slotId: input.slotId, slotAt: new Date(b.starts_at).toISOString(),
    returnDue: input.stove ? new Date(b.return_due).toISOString() : null, fulfillment: input.fulfillment, stove: input.stove, lines, breakdown, terms: TERMS,
  }
}

export async function createQuote(tx: Tx, actor: Actor, input: QuoteInput): Promise<Quote> {
  const now = await clock(tx)
  const snapshot = await buildSnapshot(tx, input, now)
  const a = await tx.one<{ left: number; stoves: number }>(
    `select app.slots_left(s.id, $2) as left, (select count(*)::int from app.free_equipment(b.id, tstzrange(s.starts_at, app.return_due(s.starts_at, b.return_time) + make_interval(mins => b.cleaning_minutes)), $2)) as stoves
     from slots s join branches b on b.id = s.branch_id where s.id = $1`, [input.slotId, now])
  if (a.left < 1) throw new AppError('SOLD_OUT', 'รอบนี้เต็มแล้ว', { alternatives: await alternatives(tx, input.branchId, input.slotId, input.stove, now) })
  if (input.stove && a.stoves < 1) throw new AppError('NO_STOVE', 'เตารอบนี้ถูกจองหมดแล้ว', { alternatives: await alternatives(tx, input.branchId, input.slotId, true, now) })
  const expires = addMinutes(now, HOLD_MINUTES)
  const row = await tx.one<{ id: string }>(
    `insert into quotes (customer_id, branch_id, slot_id, request, snapshot, total_satang, created_at, expires_at) values ($1,$2,$3,$4::jsonb,$5::jsonb,$6,$7,$8) returning id`,
    [actor.id, input.branchId, input.slotId, JSON.stringify(input), JSON.stringify(snapshot), snapshot.breakdown.totalSatang, now, expires])
  return { quoteId: row.id, snapshot, breakdown: snapshot.breakdown, expiresAt: expires.toISOString() }
}

export const orderInput = z.object({
  quoteId: z.uuid(),
  contact: z.object({ name: z.string().trim().min(1).max(80), phone: z.string().trim().regex(/^0\d{8,9}$/, 'เบอร์โทรไม่ถูกต้อง'), address: z.string().trim().max(400).optional(), pin: pinInput.optional(), note: z.string().trim().max(300).optional() }).strict(),
}).strict()

export interface CreatedOrder { orderId: string; code: string; holdUntil: string; totalSatang: number; replayed: boolean }

export async function createOrder(tx: Tx, actor: Actor, body: z.infer<typeof orderInput>, key: string, visitorId: string | null): Promise<CreatedOrder> {
  if (!/^[\w-]{8,100}$/.test(key)) throw new AppError('INVALID', 'ต้องระบุ Idempotency-Key')
  const now = await clock(tx)
  const quote = await tx.maybe('select * from quotes where id = $1 and customer_id = $2', [body.quoteId, actor.id])
  if (!quote) throw new AppError('NOT_FOUND', 'ไม่พบใบเสนอราคา')
  // One lock per branch: capacity and stove assignment are decided strictly one order at a time.
  const branch = await tx.one('select * from branches where id = $1 for update', [quote.branch_id])

  const prior = await tx.maybe('select id, code, quote_id, hold_until, total_satang from orders where customer_id = $1 and idempotency_key = $2', [actor.id, key])
  if (prior) {
    if (prior.quote_id !== body.quoteId) throw new AppError('CONFLICT', 'Idempotency-Key นี้ถูกใช้กับรายการอื่นแล้ว')
    return { orderId: prior.id, code: prior.code, holdUntil: new Date(prior.hold_until).toISOString(), totalSatang: prior.total_satang, replayed: true }
  }
  if (await tx.maybe('select 1 from orders where quote_id = $1', [quote.id])) throw new AppError('CONFLICT', 'ใบเสนอราคานี้ถูกใช้แล้ว')

  await expireHolds(tx, now, quote.branch_id)
  const input = quoteInput.parse(quote.request)
  const old = quote.snapshot as Snapshot
  const fresh = await buildSnapshot(tx, input, now)
  if (canonical(fresh.breakdown) !== canonical(old.breakdown) || canonical(fresh.lines.map(l => [l.menuId, l.unitSatang, l.name])) !== canonical(old.lines.map(l => [l.menuId, l.unitSatang, l.name])))
    throw new AppError('PRICE_CHANGED', 'ราคาเปลี่ยนจากที่เห็น กรุณาตรวจยอดใหม่ก่อนยืนยัน', { differenceSatang: fresh.breakdown.totalSatang - old.breakdown.totalSatang, previousTotalSatang: old.breakdown.totalSatang, totalSatang: fresh.breakdown.totalSatang })
  if (new Date(quote.expires_at) <= now) throw new AppError('QUOTE_EXPIRED', 'ราคานี้หมดเวลาแล้ว กรุณาตรวจยอดอีกครั้ง')
  const pin = input.fulfillment === 'delivery' ? body.contact.pin ?? null : null
  // The written address is the way through when the map cannot load on someone's phone.
  if (input.fulfillment === 'delivery' && !pin && !body.contact.address) throw new AppError('INVALID', 'กรุณาปักหมุดจุดส่ง')
  const shop = pinOf(branch)
  if (pin && shop && metresBetween(pin, shop) > branch.delivery_radius_m) throw new AppError('INVALID', `จุดส่งไกลเกินระยะที่ร้านส่ง (${kmTh(branch.delivery_radius_m)}) เลือกจุดใหม่หรือรับเอง`)

  const { left } = await tx.one<{ left: number }>('select app.slots_left($1, $2) as left', [quote.slot_id, now])
  if (left < 1) throw new AppError('SOLD_OUT', 'รอบนี้เพิ่งเต็ม เลือกรอบอื่นได้เลย', { alternatives: await alternatives(tx, branch.id, quote.slot_id, input.stove, now) })
  const window = [new Date(fresh.slotAt), addMinutes(fresh.returnDue ? new Date(fresh.returnDue) : new Date(fresh.slotAt), fresh.returnDue ? branch.cleaning_minutes : 1)]
  let equipmentId: string | null = null
  if (input.stove) {
    equipmentId = (await tx.maybe<{ id: string }>('select f as id from app.free_equipment($1, tstzrange($2,$3), $4) f limit 1', [branch.id, window[0], window[1], now]))?.id ?? null
    if (!equipmentId) throw new AppError('NO_STOVE', 'เตาตัวสุดท้ายเพิ่งถูกจอง เลือกรอบอื่นหรือใช้เตาของตัวเองได้', { alternatives: await alternatives(tx, branch.id, quote.slot_id, true, now) })
  }

  const rates = await tx.one('select * from rate_versions where effective_from <= $1 order by effective_from desc limit 1', [now])
  const touches: Touch[] = visitorId ? (await tx.q(
    `select c.id, c.kind, c.clicked_at, c.link_id, l.affiliate_id, coalesce(l.active, true) as active,
       exists (select 1 from memberships m join branches mb on mb.id = m.branch_id where m.profile_id = l.affiliate_id and mb.merchant_id = $3) as insider
     from referral_clicks c left join affiliate_links l on l.id = c.link_id where c.visitor_id = $1 and c.branch_id = $2 order by c.clicked_at desc limit 50`,
    [visitorId, branch.id, branch.merchant_id])).map(r => ({ clickId: r.id, kind: r.kind, clickedAt: new Date(r.clicked_at), linkId: r.link_id, affiliateId: r.affiliate_id, linkActive: r.active, affiliateWorksForMerchant: r.insider })) : []
  const { channel, touch } = attribute(touches, actor.id, now)
  const agency = await tx.maybe<{ agency_id: string }>('select agency_id from agency_assignments where merchant_id = $1 and active and has_contract', [branch.merchant_id])
  const feeBp = rates[`${channel}_bp`] as number
  const affiliateBp = channel === 'affiliate' ? rates.affiliate_share_bp as number : 0
  const agencyBp = agency ? rates.agency_share_bp as number : 0
  const b = fresh.breakdown
  const holdUntil = addMinutes(now, HOLD_MINUTES)
  const order = await tx.one<{ id: string; code: string }>(
    `insert into orders (code, customer_id, merchant_id, branch_id, slot_id, quote_id, idempotency_key, diners, sets, fulfillment, food_satang, delivery_satang, deposit_satang, total_satang,
       channel, fee_bp, affiliate_share_bp, agency_share_bp, snapshot, hold_until, slot_at, created_at)
     values ('TT' || nextval('order_code_seq'), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18::jsonb,$19,$20,$21) returning id, code`,
    [actor.id, branch.merchant_id, branch.id, quote.slot_id, quote.id, key, b.diners, b.sets ?? null, input.fulfillment, b.foodSatang, b.deliverySatang, b.depositSatang, b.totalSatang, channel, feeBp, affiliateBp, agencyBp, JSON.stringify(fresh), holdUntil, new Date(fresh.slotAt), now])
  await tx.q('insert into order_contacts (order_id, recipient_name, phone, address, note, lat, lng) values ($1,$2,$3,$4,$5,$6,$7)', [order.id, body.contact.name, body.contact.phone, input.fulfillment === 'delivery' ? body.contact.address || null : null, body.contact.note || null, pin?.lat ?? null, pin?.lng ?? null])
  for (const l of fresh.lines) await tx.q('insert into order_lines (order_id, menu_id, menu_version, name, qty, unit_satang, line_satang) values ($1,$2,$3,$4,$5,$6,$7)', [order.id, l.menuId, l.menuVersion, l.name, l.qty, l.unitSatang, l.qty * l.unitSatang])
  await tx.q(`insert into holds (order_id, branch_id, slot_id, equipment_id, during, status, expires_at) values ($1,$2,$3,$4,tstzrange($5,$6),'held',$7)`, [order.id, branch.id, quote.slot_id, equipmentId, window[0], window[1], holdUntil])
  await tx.q(`insert into payments (order_id, provider, amount_satang, created_at) values ($1,$2,$3,$4)`, [order.id, config().payments.provider, b.totalSatang, now])
  if (touch?.kind === 'affiliate') await tx.q('insert into referrals (order_id, click_id, link_id, affiliate_id, attributed_at) values ($1,$2,$3,$4,$5)', [order.id, touch.clickId, touch.linkId, touch.affiliateId, now])
  await orderEvent(tx, order.id, 'status', null, 'awaiting_payment', actor.id, 'customer', null, now)
  return { orderId: order.id, code: order.code, holdUntil: holdUntil.toISOString(), totalSatang: b.totalSatang, replayed: false }
}

export async function orderEvent(tx: Tx, orderId: string, kind: string, from: string | null, to: string | null, actorId: string | null, role: string, reason: string | null, at: Date) {
  await tx.q('insert into order_events (order_id, kind, from_status, to_status, actor_id, actor_role, reason, at) values ($1,$2,$3,$4,$5,$6,$7,$8)', [orderId, kind, from, to, actorId, role, reason, at])
}

export async function lockOrder(tx: Tx, id: string): Promise<Row> {
  const o = await tx.maybe('select * from orders where id = $1 for update', [id])
  if (!o) throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
  return o
}

/** Releases capacity and stoves whose 10 minutes are up. Safe to run any number of times. */
export async function expireHolds(tx: Tx, now: Date, branchId?: string): Promise<number> {
  const rows = await tx.q(`select * from orders where status = 'awaiting_payment' and hold_until <= $1 and ($2::uuid is null or branch_id = $2) order by id for update skip locked`, [now, branchId ?? null])
  for (const o of rows) await cancelOrder(tx, o, 'system', null, 'หมดเวลาชำระเงิน', now)
  return rows.length
}

async function cancelOrder(tx: Tx, o: Row, by: OrderActor, actorId: string | null, reason: string, now: Date) {
  const action: OrderAction = by === 'merchant' ? 'reject' : 'cancel'
  const to = nextStatus(o.status, action, by, reason)
  await tx.q('update orders set status = $2, version = version + 1, cancelled_at = $3, cancel_reason = $4, closed_at = $3 where id = $1', [o.id, to, now, reason])
  await tx.q(`update holds set status = $2, consumes_slot = false where order_id = $1`, [o.id, by === 'system' ? 'expired' : 'released'])
  await orderEvent(tx, o.id, 'status', o.status, to, actorId, by, reason, now)
  if (o.status === 'awaiting_payment') {
    await enqueueJob(tx, { kind: 'expire_checkout', payload: { orderId: o.id }, dedupeKey: `expire-checkout:${o.id}`, runAt: now, at: now })
    return
  }
  await tx.q(`update commissions set status = 'reversed', amount_satang = 0, updated_at = $2 where order_id = $1 and status in ('pending','eligible','payable')`, [o.id, now])
  const p = await tx.one('select * from payments where order_id = $1', [o.id])
  const left = { food: o.food_satang - p.refunded_food_satang, delivery: o.delivery_satang - p.refunded_delivery_satang, deposit: o.deposit_satang - p.refunded_deposit_satang }
  if (left.food + left.delivery + left.deposit === 0) return
  const refundId = await requestRefund(tx, { orderId: o.id, ...left, reason, key: `cancel:${o.id}`, requestedBy: actorId, at: now })
  const t = await openTicket(tx, { kind: 'refund_required', severity: 2, title: `${o.code} ยกเลิกหลังชำระ รอคืนเงิน`, dedupeKey: `refund:${o.id}`, orderId: o.id, branchId: o.branch_id, merchantId: o.merchant_id, detail: { reason, by, refundId }, at: now })
  if (t.created) await tellFounderRefund(tx, { ticketId: t.id, code: o.code, satang: left.food + left.delivery + left.deposit, reason, at: now })
}

export async function requestRefund(tx: Tx, r: { orderId: string; food: number; delivery: number; deposit: number; reason: string; key: string; requestedBy: string | null; at: Date }): Promise<string> {
  const p = await tx.one('select id from payments where order_id = $1', [r.orderId])
  const row = await tx.maybe<{ id: string }>(
    `insert into refunds (order_id, payment_id, food_satang, delivery_satang, deposit_satang, reason, idempotency_key, requested_by, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
     on conflict (idempotency_key) do nothing returning id`, [r.orderId, p.id, r.food, r.delivery, r.deposit, r.reason, r.key, r.requestedBy, r.at])
  return row?.id ?? (await tx.one<{ id: string }>('select id from refunds where idempotency_key = $1', [r.key])).id
}

export const transitionInput = z.object({ version: z.number().int(), action: z.enum(['accept', 'prepare', 'ready', 'deliver', 'reject', 'cancel']), reason: z.string().trim().max(300).optional() }).strict()

export async function transitionOrder(tx: Tx, actor: Actor, orderId: string, body: z.infer<typeof transitionInput>) {
  const o = await lockOrder(tx, orderId)
  const by: OrderActor | null = body.action === 'cancel' ? (o.customer_id === actor.id ? 'customer' : null) : managesBranch(actor, o.branch_id) ? 'merchant' : null
  if (!by) {
    if (o.customer_id === actor.id || managesBranch(actor, o.branch_id)) throw new AppError('FORBIDDEN', 'บัญชีนี้ทำรายการนี้ไม่ได้')
    throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
  }
  checkVersion(o.version, body.version)
  const now = await clock(tx)
  const reason = body.reason?.trim() || (body.action === 'cancel' ? 'ลูกค้ายกเลิก' : null)
  const to = nextStatus(o.status as OrderStatus, body.action, by, reason)
  if (to === 'cancelled') {
    await cancelOrder(tx, o, by, actor.id, reason!, now)
  } else {
    await tx.q(`update orders set status = $2, version = version + 1, accepted_at = case when $2 = 'accepted' then $3 else accepted_at end,
      delivered_at = case when $2 = 'delivered' then $3 else delivered_at end where id = $1`, [o.id, to, now])
    await orderEvent(tx, o.id, 'status', o.status, to, actor.id, by, reason, now)
    if (to === 'accepted') await tx.q(`update tickets set status = 'resolved', resolved_at = $2, resolution = 'ร้านรับออเดอร์แล้ว', version = version + 1 where dedupe_key = $1 and status <> 'resolved'`, [`late-accept:${o.id}`, now])
    if (to === 'delivered') await onDelivered(tx, o, now)
  }
  if (by === 'merchant') await tx.q('update merchants set last_active_at = $2 where id = $1', [o.merchant_id, now])
  await audit(tx, { actorId: actor.id, actorType: 'user', action: `order.${body.action}`, targetType: 'order', targetId: o.id, reason, before: { status: o.status }, after: { status: to }, at: now })
  return { orderId: o.id, status: to, version: o.version + 1 }
}

export const dispatchInput = z.object({ carrier: z.enum(CARRIER_KEYS), trackingUrl: z.string().trim().max(500).optional() }).strict()

/** The store says who carries the food. This records the choice; booking and paying a rider happens in the rider company's app. */
export async function dispatchOrder(tx: Tx, actor: Actor, orderId: string, body: z.infer<typeof dispatchInput>) {
  const o = await lockOrder(tx, orderId)
  if (!managesBranch(actor, o.branch_id)) throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
  if (o.fulfillment !== 'delivery') throw new AppError('INVALID', 'ออเดอร์นี้ลูกค้ามารับเอง')
  if (!['accepted', 'preparing', 'ready'].includes(o.status)) throw new AppError('CONFLICT', 'เลือกวิธีส่งได้หลังรับออเดอร์และก่อนส่งมอบ')
  if (body.trackingUrl && !trackingAllowed(body.carrier, body.trackingUrl)) throw new AppError('INVALID', 'ลิงก์ติดตามต้องเป็นลิงก์จากบริษัทส่งที่เลือก')
  const now = await clock(tx)
  const old = await tx.one('select carrier from order_contacts where order_id = $1', [orderId])
  await tx.q('update order_contacts set carrier = $2, tracking_url = $3, dispatched_at = $4 where order_id = $1', [orderId, body.carrier, body.trackingUrl || null, now])
  // The link shows where the customer lives, so only the company's name goes into the history and the audit log.
  if (old.carrier !== body.carrier) await orderEvent(tx, orderId, 'dispatch', old.carrier, body.carrier, actor.id, 'merchant', null, now)
  await audit(tx, { actorId: actor.id, actorType: 'user', action: 'order.dispatch', targetType: 'order', targetId: orderId, reason: null, before: { carrier: old.carrier }, after: { carrier: body.carrier, tracked: !!body.trackingUrl }, at: now })
  return { orderId, carrier: body.carrier }
}

/** What this customer used last time, so nobody types it twice. Reads only their own orders. */
export async function lastContact(tx: Tx, customerId: string) {
  const from = 'from order_contacts c join orders o on o.id = c.order_id where o.customer_id = $1'
  const who = await tx.maybe(`select c.recipient_name, c.phone ${from} order by o.created_at desc, o.id limit 1`, [customerId])
  const where = await tx.maybe(`select c.address, c.lat, c.lng ${from} and o.fulfillment = 'delivery' order by (c.lat is not null) desc, o.created_at desc, o.id limit 1`, [customerId])
  return { name: (who?.recipient_name ?? null) as string | null, phone: (who?.phone ?? '') as string, address: (where?.address ?? '') as string, pin: pinOf(where) }
}
/** The last meal this customer actually received or is waiting for. */
export const lastMeal = (tx: Tx, customerId: string) => tx.maybe(
  `select o.diners, o.sets, o.fulfillment, o.snapshot->>'stove' = 'true' as stove, m.id as menu_id, a.slug as area,
     (select json_agg(json_build_object('id', x.id, 'qty', k.qty, 'price', x.price_satang)) from order_lines k join menus x on x.id = k.menu_id and x.kind = 'addon' and x.active where k.order_id = o.id) as extras from orders o join branches b on b.id = o.branch_id join areas a on a.id = b.area_id join order_lines l on l.order_id = o.id join menus m on m.id = l.menu_id and m.kind = 'set' and m.active
   where o.customer_id = $1 and o.status not in ('cancelled','awaiting_payment') order by o.created_at desc, l.unit_satang desc limit 1`, [customerId])

async function onDelivered(tx: Tx, o: Row, now: Date) {
  const h = await tx.one('select * from holds where order_id = $1 for update', [o.id])
  if (h.equipment_id) {
    await tx.q(`update holds set status = 'out' where id = $1`, [h.id])
    await tx.q('insert into returns (order_id, due_at, handed_over_at) values ($1,$2,$3)', [o.id, new Date(o.snapshot.returnDue), now])
    await orderEvent(tx, o.id, 'equipment', 'reserved', 'out', null, 'merchant', null, now)
  } else {
    await tx.q(`update holds set status = 'released' where id = $1`, [h.id])
    await tx.q('update orders set closed_at = $2 where id = $1', [o.id, now])
  }
  await tx.q(`update commissions set status = 'eligible', payable_at = $2, updated_at = $3 where order_id = $1 and status = 'pending'`, [o.id, commissionPayableAt(now), now])
}

/** Fixed reminder ladder at 3 and 5 minutes, then a founder case at 10. Dedupe keys make each step once-only. */
export async function runAcceptanceSla(tx: Tx, now: Date) {
  const late = await tx.q(`select id, code, branch_id, merchant_id, paid_at from orders where status = 'awaiting_store' and paid_at <= $1 order by paid_at`, [addMinutes(now, -3)])
  let queued = 0
  for (const o of late) {
    const waited = (now.getTime() - new Date(o.paid_at).getTime()) / 60_000
    const stage = waited >= 5 ? 5 : 3
    if (await enqueueMessage(tx, slaMessage(o, stage, now))) queued++
    if (stage === 5) await alertStore(tx, { branchId: o.branch_id, template: 'sla_reminder', button: 'เปิดเพื่อรับออเดอร์', card: { tone: 'warn', label: 'ยังไม่ได้กดรับ', title: `ออเดอร์ ${o.code}`, note: 'ลูกค้ารอเกิน 5 นาทีแล้ว' }, body: `⏰ ออเดอร์ ${o.code} ยังไม่ได้กดรับ รอเกิน 5 นาทีแล้ว`, key: `sla:5:${o.id}`, at: now })
    if (waited >= 10) await openTicket(tx, { kind: 'late_accept', severity: 2, title: `${o.code} ร้านยังไม่รับออเดอร์เกิน 10 นาที`, dedupeKey: `late-accept:${o.id}`, orderId: o.id, branchId: o.branch_id, merchantId: o.merchant_id, detail: { paidAt: o.paid_at }, at: now })
  }
  return { late: late.length, queued }
}
export const slaMessage = (o: Row, stage: 3 | 5, now: Date) => ({
  channel: 'in_app' as const, branchId: o.branch_id as string, template: 'sla_reminder', body: `ออเดอร์ ${o.code} รอร้านรับเกิน ${stage} นาทีแล้ว`, dedupeKey: `sla:${stage}:${o.id}`, at: now,
})

export async function runOverdueReturns(tx: Tx, now: Date) {
  const rows = await tx.q(`select r.due_at, o.id, o.code, o.branch_id, o.merchant_id, o.customer_id from returns r join orders o on o.id = r.order_id where r.status = 'out' and coalesce(r.scheduled_at, r.due_at) < $1`, [now])
  for (const o of rows) {
    await enqueueMessage(tx, { channel: 'in_app', recipientId: o.customer_id, template: 'return_overdue', body: `เลยเวลาคืนเตาของ ${o.code} แล้ว กรุณานัดคืนกับร้าน`, dedupeKey: `return-overdue:${o.id}:${bangkokDate(now)}`, at: now })
    await openTicket(tx, { kind: 'overdue_return', severity: 3, title: `${o.code} เตายังไม่คืนตามนัด`, dedupeKey: `overdue-return:${o.id}`, orderId: o.id, branchId: o.branch_id, merchantId: o.merchant_id, needsFounder: false, detail: { dueAt: o.due_at }, at: now })
  }
  return rows.length
}

export const issueInput = z.object({ kind: z.enum(['food_unsafe', 'missing_item', 'late', 'stove', 'other']), message: z.string().trim().min(3).max(1000) }).strict()
const ISSUE_TH = { food_unsafe: 'แจ้งอาหารไม่ปลอดภัย', missing_item: 'แจ้งของไม่ครบ', late: 'แจ้งอาหารล่าช้า', stove: 'แจ้งปัญหาเตา', other: 'แจ้งปัญหา' }

export async function reportIssue(tx: Tx, actor: Actor, orderId: string, body: z.infer<typeof issueInput>) {
  const o = await lockOrder(tx, orderId)
  if (o.customer_id !== actor.id) throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
  const now = await clock(tx)
  const { n } = await tx.one<{ n: number }>(`select count(*)::int as n from tickets where order_id = $1 and dedupe_key like 'issue:%'`, [o.id])
  if (n >= 5) throw new AppError('RATE_LIMITED', 'แจ้งปัญหาครบจำนวนแล้ว กรุณาโทรหาร้าน')
  const t = await openTicket(tx, { kind: `customer_${body.kind}`, severity: body.kind === 'food_unsafe' ? 1 : 2, title: `${o.code} ${ISSUE_TH[body.kind]}`, dedupeKey: `issue:${o.id}:${n + 1}`, orderId: o.id, branchId: o.branch_id, merchantId: o.merchant_id, detail: { message: body.message }, at: now })
  await orderEvent(tx, o.id, 'issue', null, null, actor.id, 'customer', ISSUE_TH[body.kind], now)
  return { ticketId: t.id }
}
