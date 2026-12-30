import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Db } from '@/server/db'
import { advance, approveDeposit, finishReturn, payOrder, placeOrder, resetDemo } from '@/server/demo/seed'
import { B, LINK, M, MENU, P } from '@/server/demo/fixtures'
import { runTick, runWorker } from '@/server/services/jobs'
import { createOrder, createQuote, transitionOrder } from '@/server/services/orders'
import { closeStatements, recordCommissionPaid } from '@/server/services/finance'
import { approveRefund, createProposal, decideProposal } from '@/server/services/proposals'
import { ticketAction } from '@/server/services/admin'
import { returnAction } from '@/server/services/returns'
import { ingestPaymentWebhook } from '@/server/services/payments'
import { checkoutFixture, paymentProvider, signFixture } from '@/server/adapters/payments'
import { byRange } from '@/domain/geo'
import { searchCatalog, storePage } from '@/server/services/catalog'
import { merchantConfig } from '@/server/services/partners'
import { actorOf, at, steppedUp, testDb } from './helpers'

let db: Db
beforeAll(async () => { db = await testDb() })
afterAll(() => db.close())
const one = (sql: string, p: unknown[] = []) => db.tx(tx => tx.one(sql, p))
const count = async (sql: string, p: unknown[] = []) => (await one(`select count(*)::int as n from ${sql}`, p)).n as number
const accounts = async (orderId: string) => Object.fromEntries((await db.tx(tx => tx.q('select account, sum(amount_satang)::bigint as s from journal_lines l join journal_entries e on e.id = l.entry_id where order_id = $1 group by account', [orderId]))).map(r => [r.account, r.s]))
async function refund(orderId: string, p: { food?: number; deposit?: number }) {
  const f = await steppedUp(db, P.founder)
  const prop = await db.tx(tx => createProposal(tx, f, { action: 'refund', reason: 'ทดสอบคืนบางส่วน', payload: { orderId, foodSatang: p.food ?? 0, deliverySatang: 0, depositSatang: p.deposit ?? 0 } }, 'founder'))
  const row = await one('select * from proposals where id = $1', [prop.proposalId])
  await db.tx(tx => decideProposal(tx, f, prop.proposalId, { decision: 'approve', version: row.version, payloadHash: row.payload_hash, reason: 'ตรวจแล้ว' }))
  await runWorker(db)
  return prop.proposalId
}

describe('T01/T02 server-side quotes', () => {
  it('prices grill and shabu from the database', async () => {
    const ploy = await actorOf(db, P.ploy)
    const slot = (b: string) => one(`select id from slots where branch_id = $1 and starts_at = '2026-12-28T18:00:00+07:00'`, [b])
    const g = await db.tx(async tx => createQuote(tx, ploy, { branchId: B.lomwong, slotId: (await tx.one('select id from slots where branch_id=$1 and starts_at=$2', [B.lomwong, new Date('2026-12-28T18:00:00+07:00')])).id, items: [{ menuId: MENU.grill, qty: 4 }], stove: true, fulfillment: 'delivery' }))
    expect(g.breakdown).toMatchObject({ totalSatang: 102600, perPersonSatang: 18150 })
    const s = (await slot(B.suan)).id
    const q = (stove: boolean) => db.tx(tx => createQuote(tx, ploy, { branchId: B.suan, slotId: s, items: [{ menuId: MENU.shabu, qty: 5 }], stove, fulfillment: 'pickup' }))
    expect((await q(true)).breakdown.totalSatang).toBe(124500)
    expect((await q(false)).breakdown.totalSatang).toBe(94500)
  })
  it('returns the same order for the same idempotency key and refuses to reuse it', async () => {
    const a = await placeOrder(db, { stove: false, key: 'key-idem-0001' })
    const again = await db.tx(tx => createOrder(tx, a.actor, { quoteId: a.quote.quoteId, contact: { name: 'พลอย', phone: '0800000000', address: 'x' } }, 'key-idem-0001', null))
    expect(again).toMatchObject({ orderId: a.orderId, replayed: true })
    await expect(placeOrder(db, { stove: false, key: 'key-idem-0001' })).rejects.toMatchObject({ code: 'CONFLICT' })
  })
  it('stops when the price changed after the quote, and reports the difference', async () => {
    const ploy = await actorOf(db, P.ploy); const somchai = await actorOf(db, P.somchai)
    const slot = await one(`select id from slots where branch_id = $1 and starts_at = '2026-12-29T18:00:00+07:00'`, [B.lomwong])
    const quote = await db.tx(tx => createQuote(tx, ploy, { branchId: B.lomwong, slotId: slot.id, items: [{ menuId: MENU.grillXl, qty: 2 }], stove: false, fulfillment: 'pickup' }))
    const m = await one('select version from menus where id = $1', [MENU.grillXl])
    await db.tx(tx => merchantConfig(tx, somchai, B.lomwong, { action: 'menu', id: MENU.grillXl, version: m.version, category: 'grill', kind: 'set', name: 'หมูกระทะซีฟู้ด', description: '', priceSatang: 25900, gramsPerPerson: 320, active: true }))
    await expect(db.tx(tx => createOrder(tx, ploy, { quoteId: quote.quoteId, contact: { name: 'พ', phone: '0800000000' } }, 'key-price-0001', null))).rejects.toMatchObject({ code: 'PRICE_CHANGED', detail: { differenceSatang: 2000 } })
  })
})

describe('T03 last stove', () => {
  it('gives the last stove to exactly one of two simultaneous buyers and offers another round', async () => {
    const [p1, p2] = [await actorOf(db, P.ploy), await actorOf(db, P.nan)]
    const slot = await one(`select id from slots where branch_id = $1 and starts_at = '2026-12-30T18:00:00+07:00'`, [B.suan])
    const input = { branchId: B.suan, slotId: slot.id as string, items: [{ menuId: MENU.shabu, qty: 2 }], stove: true, fulfillment: 'pickup' as const }
    const quotes = [await db.tx(tx => createQuote(tx, p1, input)), await db.tx(tx => createQuote(tx, p2, input))]
    const res = await Promise.allSettled([p1, p2].map((a, i) => db.tx(tx => createOrder(tx, a, { quoteId: quotes[i]!.quoteId, contact: { name: 'x', phone: '0800000000' } }, `key-race-000${i}`, null))))
    expect(res.filter(r => r.status === 'fulfilled')).toHaveLength(1)
    const lost = res.find(r => r.status === 'rejected') as PromiseRejectedResult
    expect(lost.reason.code).toBe('NO_STOVE')
    expect(lost.reason.detail.alternatives.length).toBeGreaterThan(0)
    // 19:30 the same evening overlaps the first booking, so it must not be offered.
    expect(lost.reason.detail.alternatives.map((a: { at: string }) => a.at)).not.toContain('2026-12-30T12:30:00.000Z')
  })
  it('survives twenty simultaneous buyers for slots and stoves', async () => {
    const buyers = [await actorOf(db, P.ploy), await actorOf(db, P.nan)]
    const slot = await one(`select id from slots where branch_id = $1 and starts_at = '2026-12-31T18:00:00+07:00'`, [B.lomwong])
    const quotes = await Promise.all(Array.from({ length: 20 }, (_, i) => db.tx(tx => createQuote(tx, buyers[i % 2]!, { branchId: B.lomwong, slotId: slot.id, items: [{ menuId: MENU.grill, qty: 1 }], stove: i % 4 < 2, fulfillment: 'pickup' }))))
    const res = await Promise.allSettled(quotes.map((q, i) => db.tx(tx => createOrder(tx, buyers[i % 2]!, { quoteId: q.quoteId, contact: { name: 'x', phone: '0800000000' } }, `key-crowd-${String(i).padStart(3, '0')}`, null))))
    expect(res.filter(r => r.status === 'fulfilled')).toHaveLength(8) // slot capacity
    expect(await count(`holds where slot_id = $1 and consumes_slot`, [slot.id])).toBe(8)
    expect(await count(`holds where slot_id = $1 and consumes_slot and equipment_id is not null`, [slot.id])).toBeLessThanOrEqual(3)
  })
  it('the database itself refuses a double-booked stove', async () => {
    const h = await one(`select * from holds where equipment_id is not null and status = 'held' limit 1`)
    const other = await one(`select id from orders where id not in (select order_id from holds where equipment_id is not null) limit 1`)
    await expect(db.tx(async tx => tx.q('update holds set equipment_id = $1, during = (select during from holds where id = $2) where order_id = $3', [h.equipment_id, h.id, other.id]))).rejects.toMatchObject({ code: '23P01' })
  })
  it('releases the stove when the hold expires', async () => {
    await at(db, '2026-12-28T16:11:00+07:00')
    await runTick(db)
    expect(await count(`orders where status = 'awaiting_payment'`)).toBe(0)
    expect(await count(`holds where consumes_slot`)).toBe(0)
    await at(db, '2026-12-28T16:00:00+07:00')
  })
})

describe('T04 payment webhooks', () => {
  beforeEach(() => at(db, '2026-12-28T16:00:00+07:00'))
  it('rejects a bad signature and stores nothing', async () => {
    const n = await count('payment_events')
    await expect(ingestPaymentWebhook(db, '{"id":"evt_x"}', 't=1,v1=bad')).rejects.toMatchObject({ code: 'INVALID' })
    const { body, signature } = signFixture({ id: 'evt_y', object: 'event', type: 'x', data: { object: {} } })
    await expect(ingestPaymentWebhook(db, body.replace('evt_y', 'evt_z'), signature)).rejects.toMatchObject({ code: 'INVALID' })
    expect(await count('payment_events')).toBe(n)
  })
  it('applies duplicates and out-of-order events once, and never downgrades a paid order', async () => {
    const o = await placeOrder(db, { stove: false })
    await payOrder(db, o.orderId, 'fail')
    expect((await one('select status from payments where order_id = $1', [o.orderId])).status).toBe('failed')
    await payOrder(db, o.orderId, 'success', 'evt_dup_1')
    expect(await payOrder(db, o.orderId, 'success', 'evt_dup_1')).toMatchObject({ duplicate: true })
    await payOrder(db, o.orderId, 'success', 'evt_other_id')
    await payOrder(db, o.orderId, 'fail')
    expect(await one('select o.status, p.status as pay from orders o join payments p on p.order_id = o.id where o.id = $1', [o.orderId])).toEqual({ status: 'awaiting_store', pay: 'paid' })
    expect(await count('journal_entries where order_id = $1', [o.orderId])).toBe(1)
  })
  it('a failed payment that belongs to no order opens no case; money that does, opens one', async () => {
    const send = async (type: 'payment_intent.payment_failed' | 'checkout.session.completed', n: string) => { const { body, signature } = signFixture(checkoutFixture({ paymentId: 'nobody', amount: 2000, account: 'acct_mock_krua-lomwong', eventId: `evt_stray_${n}`, type })); await ingestPaymentWebhook(db, body, signature); await runWorker(db); return count('tickets where dedupe_key = $1', [`unmatched:evt_stray_${n}`]) }
    expect(await send('payment_intent.payment_failed', 'a')).toBe(0); expect(await send('checkout.session.completed', 'b')).toBe(1)
  })
  it('two workers processing the same event at once still post one entry', async () => {
    const o = await placeOrder(db, { stove: false })
    const p = await one('select p.id, amount_satang from payments p where order_id = $1', [o.orderId])
    const f = [1, 2, 3].map(i => signFixture(checkoutFixture({ paymentId: p.id, amount: p.amount_satang, account: 'acct_mock_krua-lomwong', eventId: `evt_par_${i}`, type: 'checkout.session.completed' })))
    await Promise.all(f.map(x => ingestPaymentWebhook(db, x.body, x.signature)))
    await Promise.all([runWorker(db), runWorker(db), runWorker(db)])
    expect(await count('journal_entries where order_id = $1', [o.orderId])).toBe(1)
  })
  it('parks money that arrives after the hold, without taking the stove back', async () => {
    const o = await placeOrder(db, { branch: B.suan, menu: MENU.shabu, date: '2027-01-02' })
    await at(db, '2026-12-28T16:10:00+07:00')
    const next = await placeOrder(db, { customer: P.nan, branch: B.suan, menu: MENU.shabu, date: '2027-01-02' })
    await payOrder(db, o.orderId)
    expect(await one('select o.status, p.review_state from orders o join payments p on p.order_id = o.id where o.id = $1', [o.orderId])).toEqual({ status: 'cancelled', review_state: 'held' })
    expect((await one('select status from holds where order_id = $1', [next.orderId])).status).toBe('held')
    expect(await accounts(o.orderId)).toEqual({ processor_clearing: o.totalSatang, suspense: -o.totalSatang })
    expect(await count(`tickets where kind = 'late_payment' and order_id = $1`, [o.orderId])).toBe(1)
  })
  it('does not accept a wrong amount', async () => {
    const o = await placeOrder(db, { stove: false })
    await payOrder(db, o.orderId, 'success', undefined, -100)
    expect((await one('select status from orders where id = $1', [o.orderId])).status).toBe('awaiting_payment')
    expect(await count(`tickets where kind = 'payment_mismatch' and order_id = $1`, [o.orderId])).toBe(1)
  })
})

describe('T05 refunds, shares and statement', () => {
  it('refunds food and deposit exactly once and the statement agrees', async () => {
    await resetDemo(db)
    // ฿1,000 of food through an affiliate and an agency, as in PRD section 4.
    const visitor = '00000000-0000-4000-8000-00000000abcd'
    await db.tx(tx => tx.q(`update menus set price_satang = 25000, version = version + 1 where id = $1`, [MENU.grill]))
    await db.tx(tx => tx.q(`insert into referral_clicks (kind, link_id, branch_id, visitor_id, clicked_at) values ('affiliate',$1,$2,$3,'2026-12-28T15:00:00+07:00')`, [LINK.grill, B.lomwong, visitor]))
    const o = await placeOrder(db, { people: 4, visitor, date: '2026-12-29' })
    await payOrder(db, o.orderId)
    expect(await accounts(o.orderId)).toEqual({ processor_clearing: 135000, merchant_payable: -90000, platform_revenue: -10000, affiliate_payable: -4000, agency_payable: -1000, deposit_liability: -30000 })
    await advance(db, o.orderId, ['accept', 'prepare', 'ready', 'deliver'])
    await refund(o.orderId, { food: 20000 })
    expect(await accounts(o.orderId)).toMatchObject({ affiliate_payable: -3200, agency_payable: -800, platform_revenue: -8000, merchant_payable: -73000 })
    expect((await db.tx(tx => tx.q('select amount_satang from commissions where order_id = $1 order by kind', [o.orderId]))).map(r => r.amount_satang)).toEqual([3200, 800])
    const before = await accounts(o.orderId)
    await finishReturn(db, o.orderId)
    // The store passing the stove moves nothing: the deposit waits for the founder.
    expect(await accounts(o.orderId)).toEqual(before)
    expect(await one('select status, deposit_satang from refunds where order_id = $1 and deposit_satang > 0', [o.orderId])).toEqual({ status: 'requested', deposit_satang: 30000 })
    const ticket = await one(`select id, version, status from tickets where kind = 'deposit_return' and order_id = $1`, [o.orderId])
    expect(ticket.status).toBe('open')
    await expect(ticketAction(db, await actorOf(db, P.founder), ticket.id, { action: 'resolve', version: ticket.version, reason: 'ปิดโดยไม่คืน' })).rejects.toMatchObject({ code: 'CONFLICT' })
    await approveDeposit(db, o.orderId)
    expect((await one('select status from tickets where id = $1', [ticket.id])).status).toBe('resolved')
    const after = await accounts(o.orderId)
    expect({ ...after, processor_clearing: 0, deposit_liability: 0 }).toEqual({ ...before, processor_clearing: 0, deposit_liability: 0 })
    expect(after.deposit_liability).toBe(0)
    await expect(refund(o.orderId, { deposit: 30000 })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(refund(o.orderId, { food: 80001 })).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await count(`refunds where order_id = $1 and deposit_satang > 0`, [o.orderId])).toBe(1)

    await at(db, '2026-12-28T22:31:00+07:00')
    await db.tx(async tx => closeStatements(tx, '2026-12-28', new Date('2026-12-28T22:31:00+07:00')))
    const s = await one(`select * from statements where merchant_id = $1 and business_date = '2026-12-28'`, [M.lomwong])
    const ledger = await one(`select -sum(l.amount_satang)::bigint as s from journal_lines l join statement_items i on i.entry_id = l.entry_id where i.statement_id = $1 and l.account = 'merchant_payable'`, [s.id])
    expect(s.net_satang).toBe(ledger.s)
    expect(s.food_satang + s.delivery_satang + s.fee_satang + s.other_satang).toBe(s.net_satang)
  })
  it('keeps history: journal rows cannot be edited or deleted, and unbalanced entries cannot commit', async () => {
    await expect(db.tx(tx => tx.q('update journal_lines set amount_satang = 1'))).rejects.toThrow(/append-only/)
    await expect(db.exec('delete from audit_log')).rejects.toThrow(/append-only/)
    await expect(db.tx(async tx => {
      const e = await tx.one(`insert into journal_entries (kind, idempotency_key, occurred_at) values ('x','bad-1',now()) returning id`)
      await tx.q(`insert into journal_lines (entry_id, account, component, amount_satang) values ($1,'suspense','x',5),($1,'suspense','x',-4)`, [e.id])
    })).rejects.toThrow(/not balanced/)
  })
  it('holds shares for seven days, pays only what is payable, and claws back later refunds', async () => {
    await resetDemo(db)
    const f = await steppedUp(db, P.founder)
    const paid = await db.tx(tx => recordCommissionPaid(tx, f, { beneficiaryId: P.jane, expectedSatang: 4056, externalRef: 'KBANK-0001', reason: 'โอนรอบเดือน' }))
    expect(paid).toEqual({ total: 4056, count: 1 })
    await expect(db.tx(tx => recordCommissionPaid(tx, f, { beneficiaryId: P.jane, expectedSatang: 4056, externalRef: 'KBANK-0001', reason: 'ซ้ำ ซ้ำ' }))).rejects.toMatchObject({ code: 'CONFLICT' })
    const o = await one(`select id from orders where code = 'TT101'`)
    await refund(o.id, { food: 101400 - 50000 })
    const adj = await one(`select amount_satang, status from commissions where order_id = $1 and is_adjustment and kind = 'affiliate'`, [o.id])
    expect(adj).toEqual({ amount_satang: 2000 - 4056, status: 'payable' })
  })
  it('waits for the provider, retries a failed refund as a new request, and never pays twice', async () => {
    const o = await placeOrder(db, { stove: false }); await payOrder(db, o.orderId)
    const provider = vi.spyOn(paymentProvider(), 'refund').mockImplementation(async r => ({ ref: `re_${r.attempt}`, status: 'pending' }))
    const fee = vi.spyOn(paymentProvider(), 'refundFee')
    try {
      await refund(o.orderId, { food: 10000 })
      const r = () => one('select id, status, total_satang from refunds where order_id = $1', [o.orderId])
      const { id } = await r()
      expect((await r()).status).toBe('processing')
      let n = 0
      const tell = async (ref: string, status: string) => {
        const s = signFixture({ id: `evt_refund_${id}_${n++}`, object: 'event', type: 'refund.updated', livemode: false, created: 0, data: { object: { id: ref, object: 'refund', amount: 10000, currency: 'thb', status, metadata: { refund_id: id } } } })
        await ingestPaymentWebhook(db, s.body, s.signature); await runWorker(db)
      }
      await tell('re_1', 'requires_action'); expect((await r()).status).toBe('processing')
      await tell('re_1', 'canceled'); expect((await r()).status).toBe('failed')
      expect(await count(`journal_entries where kind = 'refund' and order_id = $1`, [o.orderId])).toBe(0); expect(fee).not.toHaveBeenCalled()

      const f = await steppedUp(db, P.founder)
      const prop = await db.tx(tx => createProposal(tx, f, { action: 'refund', reason: 'ลองคืนอีกครั้ง', payload: { orderId: o.orderId, refundId: id, foodSatang: 10000, deliverySatang: 0, depositSatang: 0 } }, 'founder'))
      const row = await one('select * from proposals where id = $1', [prop.proposalId])
      await db.tx(tx => decideProposal(tx, f, prop.proposalId, { decision: 'approve', version: row.version, payloadHash: row.payload_hash, reason: 'บัญชีถูกต้องแล้ว' })); await runWorker(db)
      expect(provider.mock.calls.map(c => c[0].attempt)).toEqual([1, 2])
      await tell('re_1', 'failed'); expect((await r()).status).toBe('processing') // late news about the old attempt
      await tell('re_2', 'succeeded'); await tell('re_2', 'succeeded')
      expect((await r()).status).toBe('succeeded')
      expect(await count(`journal_entries where kind = 'refund' and order_id = $1`, [o.orderId])).toBe(1)
      expect(fee).toHaveBeenCalledTimes(1); expect(fee.mock.calls[0]![0]).toMatchObject({ amountSatang: 1000 })
      await tell('re_2', 'failed'); expect(await count(`tickets where dedupe_key = 'refund-reversed:re_2' and severity = 1`)).toBe(1)
    } finally { vi.restoreAllMocks() }
  })
  it('a rejected paid order opens a full refund request and reverses shares', async () => {
    await resetDemo(db)
    const o = await one(`select id, version from orders where code = 'TT110'`)
    const s = await actorOf(db, P.somchai)
    await expect(db.tx(tx => transitionOrder(tx, s, o.id, { version: o.version, action: 'reject' }))).rejects.toMatchObject({ code: 'INVALID' })
    await db.tx(tx => transitionOrder(tx, s, o.id, { version: o.version, action: 'reject', reason: 'แก๊สหมด' }))
    expect(await one('select status, total_satang from refunds where order_id = $1', [o.id])).toEqual({ status: 'requested', total_satang: 72600 })
    expect(await count(`commissions where order_id = $1 and status <> 'reversed'`, [o.id])).toBe(0)
    await expect(db.tx(tx => transitionOrder(tx, s, o.id, { version: o.version, action: 'accept' }))).rejects.toMatchObject({ code: 'STALE_VERSION' })
  })
})

describe('T10 delivery to closed case', () => {
  it('requires evidence, disputes damage without deducting, and settles through approval', async () => {
    await resetDemo(db)
    const s = await actorOf(db, P.somchai)
    const o = await placeOrder(db, { date: '2026-12-29', stove: true })
    await payOrder(db, o.orderId); await advance(db, o.orderId, ['accept', 'prepare', 'ready', 'deliver'])
    const act = (b: Parameters<typeof returnAction>[3]) => db.tx(tx => returnAction(tx, s, o.orderId, b))
    await expect(act({ action: 'inspect', condition: 'ok', notes: '' })).rejects.toMatchObject({ code: 'ILLEGAL_TRANSITION' })
    await act({ action: 'receive' })
    await expect(act({ action: 'inspect', condition: 'ok', notes: '' })).rejects.toThrow('แนบรูป')
    await db.tx(tx => tx.q(`insert into evidence (order_id, uploaded_by, object_path, mime, size_bytes, created_at) values ($1,$2,'a/b','image/png',10,'2026-12-28T16:00:01+07:00')`, [o.orderId, P.somchai]))
    await act({ action: 'inspect', condition: 'damaged', notes: 'ขาเตาหัก' })
    expect(await count(`refunds where order_id = $1`, [o.orderId])).toBe(0)
    const f = await steppedUp(db, P.founder)
    const t = await one(`select id from tickets where kind = 'stove_dispute' and order_id = $1`, [o.orderId])
    await expect(db.tx(tx => createProposal(tx, f, { action: 'resolve_dispute', reason: 'ตรวจรูปแล้ว', payload: { orderId: o.orderId, refundSatang: 10000, toMerchantSatang: 10000 } }, 'founder'))).rejects.toMatchObject({ code: 'INVALID' })
    const p = await db.tx(tx => createProposal(tx, f, { action: 'resolve_dispute', ticketId: t.id, reason: 'ตรวจรูปแล้ว', payload: { orderId: o.orderId, refundSatang: 20000, toMerchantSatang: 10000 } }, 'founder'))
    const row = await one('select * from proposals where id = $1', [p.proposalId])
    await db.tx(tx => decideProposal(tx, f, row.id, { decision: 'approve', version: 1, payloadHash: row.payload_hash, reason: 'เห็นด้วย' }))
    await runWorker(db)
    expect((await one('select status from proposals where id = $1', [row.id])).status).toBe('succeeded')
    expect((await accounts(o.orderId)).deposit_liability).toBe(0)
    expect((await one('select status from tickets where id = $1', [t.id])).status).toBe('resolved')
    await act({ action: 'clean' })
    expect(await one('select e.condition, h.status from holds h join equipment e on e.id = h.equipment_id where h.order_id = $1', [o.orderId])).toEqual({ condition: 'ready', status: 'released' })
    expect(await count('order_events where order_id = $1', [o.orderId])).toBeGreaterThan(8)
  })
})

describe('refund after a cancellation', () => {
  it('tells the founder once, and one approval with step-up returns the exact amount once', async () => {
    const o = await placeOrder(db, { stove: false, date: '2027-01-03' }); await payOrder(db, o.orderId)
    const store = await actorOf(db, P.somchai); const row = await one('select id, code, version from orders where id = $1', [o.orderId])
    await db.tx(tx => transitionOrder(tx, store, row.id, { version: row.version, action: 'reject', reason: 'วัตถุดิบหมด' }))
    const r = await one('select id, total_satang, status from refunds where order_id = $1', [o.orderId]); expect(r.status).toBe('requested')
    const t = await one(`select id from tickets where order_id = $1 and kind = 'refund_required'`, [o.orderId])
    const msg = await one('select channel, body from outbox where dedupe_key = $1', [`refund-waiting:${t.id}`])
    expect(msg.channel).toBe('line_founder'); expect(msg.body).toContain(row.code); expect(msg.body).toContain('วัตถุดิบหมด'); expect(msg.body).not.toContain('0800000000')
    const version = async () => (await one('select version from payments where order_id = $1', [o.orderId])).version as number
    const body = { totalSatang: r.total_satang as number, paymentVersion: await version() }
    const go = (who: Awaited<ReturnType<typeof actorOf>>, b = body) => db.tx(tx => approveRefund(tx, who, r.id, b))
    await expect(go(await actorOf(db, P.founder))).rejects.toMatchObject({ code: 'STEP_UP_REQUIRED' })
    await expect(go(await steppedUp(db, P.somchai))).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const f = await steppedUp(db, P.founder)
    await expect(go(f, { ...body, totalSatang: body.totalSatang - 100 })).rejects.toMatchObject({ code: 'STALE_VERSION' })
    expect((await Promise.allSettled([go(f), go(f)])).map(x => x.status).sort()).toEqual(['fulfilled', 'rejected'])
    await runWorker(db)
    expect(await one('select p.status, r.status as refund from payments p join refunds r on r.payment_id = p.id where p.order_id = $1', [o.orderId])).toEqual({ status: 'refunded', refund: 'succeeded' })
    expect((await one('select status from tickets where id = $1', [t.id])).status).toBe('resolved')
    expect(await count(`proposals where payload->>'refundId' = $1`, [r.id])).toBe(1); expect(Object.values(await accounts(o.orderId)).every(v => v === 0)).toBe(true)
    await expect(go(f)).rejects.toMatchObject({ code: 'CONFLICT' })
  })
  it('does not take the short way for a returned deposit, which needs the photos checked', async () => {
    const r = await db.tx(tx => tx.maybe(`select r.id, r.total_satang, p.version from refunds r join payments p on p.id = r.payment_id join orders o on o.id = r.order_id where o.status <> 'cancelled' limit 1`))
    const f = await steppedUp(db, P.founder)
    if (!r) throw new Error('expected an earlier test to leave one')
    await expect(db.tx(tx => approveRefund(tx, f, r.id, { totalSatang: r.total_satang, paymentVersion: r.version }))).rejects.toMatchObject({ code: 'CONFLICT' })
  })
})

describe('catalog', () => {
  it('shows a store’s own page only while the shop would list it', async () => {
    const page = () => db.tx(tx => storePage(tx, 'krua-lomwong'))
    const p = (await page())!; expect(p.items.length).toBeGreaterThan(0); expect(Object.keys(p).sort()).toEqual(['delivery', 'feeSatang', 'items', 'name', 'pickup', 'pin', 'radiusM'])
    expect(await db.tx(tx => storePage(tx, 'taolek'))).toBeNull() // not approved
    await db.tx(tx => tx.q(`update branches set is_open = false where slug = 'krua-lomwong'`)); expect(await page()).toBeNull()
    await db.tx(tx => tx.q(`update branches set is_open = true where slug = 'krua-lomwong'`))
  })
  it('groups stores by distance and refuses only deliveries beyond the store’s range', async () => {
    const at = (m: number | null) => ({ distanceM: m })
    expect(byRange([1000, 1001, 2000, 2001, 5000, 5001, 0].map(at)).map(g => g.items.map(o => o.distanceM))).toEqual([[1000, 0], [1001, 2000], [2001, 5000], [5001]])
    expect(byRange([at(null)]).at(-1)).toMatchObject({ key: 'unknown' })
    const find = (fulfillment: 'delivery' | 'pickup', near: { lat: number; lng: number } | null) => db.tx(tx => searchCatalog(tx, { people: 2, fulfillment, stove: false, near })).then(r => r.options)
    expect((await find('delivery', null)).every(o => o.distanceM === null && o.unavailable !== 'too_far')).toBe(true)
    const bangkok = { lat: 13.7563, lng: 100.5018 }
    expect((await find('delivery', bangkok)).map(o => o.unavailable)).toContain('too_far'); expect((await find('pickup', bangkok)).map(o => o.unavailable)).not.toContain('too_far')
    const near = (await find('pickup', { lat: 13.98, lng: 100.62 })).filter(o => !o.unavailable).map(o => o.distanceM!); expect(near).toEqual([...near].sort((a, b) => a - b))
  })
  it('ranks by per-person price, flags budget, and suggests the next usable round', async () => {
    await resetDemo(db)
    const q = { people: 4, fulfillment: 'delivery' as const, stove: true }
    const c = await db.tx(tx => searchCatalog(tx, { ...q, budgetSatang: 70000 }))
    expect(c.options.map(o => o.branchId)).not.toContain(B.lek)
    expect(c.options[0]!.overBudget).toBe(false)
    expect(c.options.find(o => o.menuId === MENU.grill)).toMatchObject({ perPersonSatang: 18150, overBudget: true })
    // The only shabu stove is booked for tomorrow's order in the seed data.
    const d = await db.tx(tx => searchCatalog(tx, { ...q, category: 'shabu', slotAt: '2026-12-29T18:00:00+07:00' }))
    expect(d.options[0]).toMatchObject({ unavailable: 'no_stove' })
    expect(d.options[0]!.nextSlot?.at).toBe('2026-12-30T11:00:00.000Z')
  })
})
