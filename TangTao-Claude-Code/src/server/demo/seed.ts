import { randomUUID } from 'node:crypto'
import { AppError } from '@/domain/errors'
import { DAY, addMinutes, bangkokAt, bangkokDate, shiftDate } from '@/domain/time'
import { checkoutFixture, signFixture } from '../adapters/payments'
import { loadActor } from '../core'
import type { Db } from '../db'
import { reconcile } from '../services/finance'
import { runTick, runWorker } from '../services/jobs'
import { createOrder, createQuote, orderEvent, transitionOrder } from '../services/orders'
import { ingestPaymentWebhook } from '../services/payments'
import { createProposal, decideProposal } from '../services/proposals'
import { returnAction } from '../services/returns'
import { B, DEMO_START, LINE_FOUNDER, LINK, M, MENU, P } from './fixtures'

const start = new Date(DEMO_START)
export const setClock = (db: Db, at: Date) => db.tx(tx => tx.q('update demo_state set clock = $1', [at]))

export async function seedIfEmpty(db: Db) {
  if (!(await db.tx(tx => tx.maybe('select seeded_at from demo_state where seeded_at is not null')))) await seedDemo(db)
}
export async function resetDemo(db: Db) {
  const tables = await db.tx(tx => tx.q<{ t: string }>(`select tablename as t from pg_tables where schemaname = 'public'`))
  await db.exec(`truncate ${tables.map(r => `public."${r.t}"`).join(', ')} restart identity cascade; alter sequence order_code_seq restart with 101;
    insert into app_settings default values; insert into demo_state default values;`)
  await seedDemo(db)
}

/** Different distances from the demo customers' saved pin: about 0.6 and 3.4 km. The rest are 1.4 km away. */
const PLACE: Record<string, [number, number]> = { 'shabu-baansuan': [13.9800, 100.6200], 'jaewhon-lungnuad': [14.0080, 100.6300] }
/** Stores, people and menus only: enough for isolated tests. */
export async function seedBase(db: Db) {
  await setClock(db, start)
  await db.tx(async tx => {
    const area = (await tx.one<{ id: string }>(`insert into areas (slug, name_th, lat, lng) values ('rangsit', 'รังสิต ปทุมธานี', 13.9890, 100.6177) returning id`)).id
    await tx.q(`insert into areas (slug, name_th) values ('lamlukka', 'ลำลูกกา ปทุมธานี')`)
    const people: [string, string][] = [[P.ploy, 'พลอย'], [P.nan, 'น่าน'], [P.somchai, 'สมชาย'], [P.malee, 'มาลี'], [P.beam, 'บีม'], [P.jane, 'เจน'], [P.founder, 'ผู้ดูแลแพลตฟอร์ม'], [P.lek, 'เล็ก'], [P.new1, 'นก']]
    for (const [i, n] of people) await tx.q('insert into profiles (id, display_name, created_at) values ($1,$2,$3)', [i, n, start])
    const stores = [
      { m: M.lomwong, b: B.lomwong, slug: 'krua-lomwong', name: 'ครัวล้อมวง', phone: '020000001', status: 'approved', open: true, fee: 5000, stoves: 3, pay: true, active: 0 },
      { m: M.suan, b: B.suan, slug: 'shabu-baansuan', name: 'ชาบูบ้านสวน', phone: '020000002', status: 'approved', open: true, fee: 4000, stoves: 1, pay: true, active: 0 },
      { m: M.jaew, b: B.jaew, slug: 'jaewhon-lungnuad', name: 'แจ่วฮ้อนลุงหนวด', phone: '020000003', status: 'approved', open: true, fee: 4500, stoves: 2, pay: true, active: 4 },
      { m: M.lek, b: B.lek, slug: 'taolek', name: 'ร้านเตาเล็ก', phone: '020000004', status: 'draft', open: false, fee: 5000, stoves: 1, pay: true, active: 3 },
      { m: M.khrua, b: B.khrua, slug: 'moo-krata-nok', name: 'หมูกระทะพี่นก', phone: '020000005', status: 'submitted', open: false, fee: 5000, stoves: 2, pay: true, active: 1 },
    ]
    for (const s of stores) {
      await tx.q('insert into merchants (id, name, contact_phone, status, last_active_at, created_at) values ($1,$2,$3,$4,$5,$6)', [s.m, s.name, s.phone, s.status, new Date(start.getTime() - s.active * DAY), new Date(start.getTime() - 20 * DAY)])
      await tx.q(`insert into merchant_payment_accounts (merchant_id, external_account_id, status) values ($1,$2,$3)`, [s.m, `acct_mock_${s.slug}`, s.pay ? 'ready' : 'not_ready'])
      await tx.q('insert into branches (id, merchant_id, area_id, slug, name, phone, address, is_open, delivery_fee_satang, lat, lng) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)', [s.b, s.m, area, s.slug, s.name, s.phone, 'รังสิต ปทุมธานี (ที่อยู่สมมติ)', s.open, s.fee, ...(PLACE[s.slug] ?? [13.9890, 100.6177])])
      for (let i = 1; i <= s.stoves; i++) await tx.q('insert into equipment (branch_id, code) values ($1,$2)', [s.b, `เตา ${String(i).padStart(2, '0')}`])
      if (s.m !== M.lek) for (let d = -11; d <= 14; d++) for (const t of ['18:00', '19:30']) {
        const at = bangkokAt(shiftDate(bangkokDate(start), d), t)
        await tx.q('insert into slots (branch_id, starts_at, cutoff_at, capacity) values ($1,$2,$3,$4)', [s.b, at, addMinutes(at, -60), s.m === M.suan ? 4 : 8])
      }
    }
    const menus: [string, string, string, string, string, string, number, number][] = [
      [MENU.grill, B.lomwong, 'grill', 'set', 'หมูกระทะชุดพร้อมล้อมวง', 'หมูหมัก สามชั้น ผักรวม น้ำซุป และน้ำจิ้มสองแบบ', 16900, 250],
      [MENU.grillXl, B.lomwong, 'grill', 'set', 'หมูกระทะซีฟู้ด', 'เพิ่มกุ้งและปลาหมึก พร้อมผักและน้ำซุป', 24900, 320],
      [MENU.sauce, B.lomwong, 'grill', 'addon', 'น้ำจิ้มสูตรร้าน ขวดเล็ก', '', 3500, 0],
      [MENU.shabu, B.suan, 'shabu', 'set', 'ชาบูน้ำดำบ้านสวน', 'หมูสไลซ์ เห็ด ผักสด น้ำซุปเข้มข้น', 18900, 280],
      [MENU.jaew, B.jaew, 'jaew', 'set', 'แจ่วฮ้อนเครื่องแน่น', 'เนื้อหรือหมู ผักพื้นบ้าน น้ำซุปสมุนไพร', 15900, 260],
      [MENU.khrua, B.khrua, 'grill', 'set', 'หมูกระทะพี่นก', 'ชุดหมูล้วน พร้อมผัก', 14900, 230],
    ]
    for (const m of menus) await tx.q('insert into menus (id, branch_id, category, kind, name, description, price_satang, grams_per_person, section) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)', [...m, m[3] === 'addon' ? 'sauce' : null])
    for (const [name, section, price] of [['สามชั้นสไลซ์', 'pork', 7900], ['สันคอหมู', 'pork', 6900], ['หมูหมัก', 'pork', 5900], ['เนื้อสไลซ์', 'beef', 9900], ['เนื้อใบพาย', 'beef', 14900], ['กุ้งสด', 'seafood', 12900], ['ผักรวม', 'vegetable', 3900], ['วุ้นเส้น', 'noodle', 2000]] as const) await tx.q(`insert into menus (branch_id, category, kind, name, price_satang, section) values ($1, 'grill', 'addon', $2, $3, $4)`, [B.lomwong, name, price, section])
    await tx.q(`insert into menus (branch_id, category, kind, name, description, price_satang, price_per, grams_per_person) values ($1, 'grill', 'set', 'ชุดเหมาครอบครัว', 'หมูสามชั้น สันคอหมู เนื้อสไลซ์ ผักรวม และน้ำจิ้ม เหมาะกับ 3–4 คน', 59900, 'set', 1000)`, [B.lomwong])
    const members: [string, string, string | null][] = [[P.somchai, 'merchant', B.lomwong], [P.malee, 'merchant', B.suan], [P.lek, 'merchant', B.lek], [P.new1, 'merchant', B.khrua], [P.beam, 'agency', null], [P.jane, 'affiliate', null], [P.founder, 'founder', null]]
    for (const m of members) await tx.q('insert into memberships (profile_id, role, branch_id) values ($1,$2,$3)', m)
    for (const m of [M.lomwong, M.jaew, M.lek]) await tx.q('insert into agency_assignments (agency_id, merchant_id, has_contract) values ($1,$2,$3)', [P.beam, m, m === M.lomwong])
    await tx.q(`insert into rate_versions (effective_from, direct_bp, marketplace_bp, affiliate_bp, affiliate_share_bp, agency_share_bp) values ('2026-01-01T00:00:00Z', 300, 1000, 1500, 400, 100)`)
    await tx.q('insert into affiliate_links (id, code, affiliate_id, menu_id, branch_id, created_at) values ($1,$2,$3,$4,$5,$6)', [LINK.grill, 'jane-grill', P.jane, MENU.grill, B.lomwong, new Date(start.getTime() - 15 * DAY)])
    await tx.q(`insert into auth_identities (provider, subject, profile_id) values ('line_founder', $1, $2)`, [LINE_FOUNDER, P.founder])
  })
}

export interface PlaceOptions { customer?: string; branch?: string; menu?: string; people?: number; date?: string; time?: string; stove?: boolean; delivery?: boolean; visitor?: string | null; key?: string; quoteOnly?: boolean }
export async function placeOrder(db: Db, o: PlaceOptions = {}) {
  const branch = o.branch ?? B.lomwong
  const at = bangkokAt(o.date ?? bangkokDate(start), o.time ?? '18:00')
  const actor = await db.tx(tx => loadActor(tx, o.customer ?? P.ploy))
  const slot = await db.tx(tx => tx.one<{ id: string }>('select id from slots where branch_id = $1 and starts_at = $2', [branch, at]))
  const quote = await db.tx(tx => createQuote(tx, actor, { branchId: branch, slotId: slot.id, items: [{ menuId: o.menu ?? MENU.grill, qty: o.people ?? 4 }], stove: o.stove ?? true, fulfillment: o.delivery === false ? 'pickup' : 'delivery' }))
  const order = await db.tx(tx => createOrder(tx, actor, { quoteId: quote.quoteId, contact: { name: actor.name, phone: '0800000000', address: 'บ้านเลขที่สมมติ 99 รังสิต', pin: { lat: 13.9782, lng: 100.6251 } } }, o.key ?? randomUUID(), o.visitor ?? null))
  return { ...order, quote, actor }
}
/** Pays (or fails) through the real signed-webhook path. */
export async function payOrder(db: Db, orderId: string, outcome: 'success' | 'fail' = 'success', eventId = `evt_${randomUUID()}`, amountDelta = 0) {
  const p = await db.tx(tx => tx.maybe('select p.id, p.amount_satang, a.external_account_id from payments p join orders o on o.id = p.order_id join merchant_payment_accounts a on a.merchant_id = o.merchant_id where o.id = $1', [orderId]))
  if (!p) throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
  const { body, signature } = signFixture(checkoutFixture({ paymentId: p.id, amount: p.amount_satang + amountDelta, account: p.external_account_id, eventId, type: outcome === 'success' ? 'checkout.session.completed' : 'payment_intent.payment_failed' }))
  const r = await ingestPaymentWebhook(db, body, signature)
  await runWorker(db)
  return { ...r, eventId }
}
export async function advance(db: Db, orderId: string, actions: ('accept' | 'prepare' | 'ready' | 'deliver')[], merchant: string = P.somchai) {
  const actor = await db.tx(tx => loadActor(tx, merchant))
  for (const action of actions) await db.tx(async tx => {
    const { version } = await tx.one<{ version: number }>('select version from orders where id = $1', [orderId])
    return transitionOrder(tx, actor, orderId, { version, action })
  })
}
export async function finishReturn(db: Db, orderId: string, merchant: string = P.somchai) {
  const actor = await db.tx(tx => loadActor(tx, merchant))
  await db.tx(tx => returnAction(tx, actor, orderId, { action: 'receive' }))
  await db.tx(async tx => tx.q(`insert into evidence (order_id, uploaded_by, object_path, mime, size_bytes, created_at) select $1,$2,$3,'image/png',68, clock from demo_state`, [orderId, merchant, `${orderId}/${randomUUID()}`]))
  await db.tx(tx => returnAction(tx, actor, orderId, { action: 'inspect', condition: 'ok', notes: 'สภาพดี ครบทุกชิ้น' }))
  await db.tx(tx => returnAction(tx, actor, orderId, { action: 'clean' }))
  await runWorker(db)
}
/** The founder's half of a return: the same proposal and approval the Dashboard uses. */
export async function approveDeposit(db: Db, orderId: string) {
  await db.tx(async tx => {
    const founder = { ...(await loadActor(tx, P.founder)), stepUpUntil: new Date(Date.now() + 60_000) }
    const t = await tx.one(`select t.id, r.id as refund_id, r.deposit_satang from tickets t join refunds r on r.id::text = t.detail->>'refundId' where t.kind = 'deposit_return' and t.order_id = $1`, [orderId])
    const { proposalId } = await createProposal(tx, founder, { action: 'refund', reason: 'ตรวจรูปเตาแล้ว', ticketId: t.id, payload: { orderId, refundId: t.refund_id, foodSatang: 0, deliverySatang: 0, depositSatang: t.deposit_satang } }, 'founder')
    const p = await tx.one('select version, payload_hash from proposals where id = $1', [proposalId])
    await decideProposal(tx, founder, proposalId, { decision: 'approve', version: p.version, payloadHash: p.payload_hash, reason: 'รูปครบ สภาพดี' })
  })
  await runWorker(db)
}

/** History is produced by the real services with the clock moved back, so ledger and states always agree. */
export async function seedDemo(db: Db) {
  await seedBase(db)
  const today = bangkokDate(start)
  const visitor = randomUUID()
  const click = (at: Date) => db.tx(tx => tx.q(`insert into referral_clicks (kind, link_id, branch_id, visitor_id, clicked_at) values ('affiliate', $1, $2, $3, $4)`, [LINK.grill, B.lomwong, visitor, at]))
  for (let i = 0; i < 34; i++) await db.tx(tx => tx.q(`insert into referral_clicks (kind, link_id, branch_id, visitor_id, clicked_at) values ('affiliate', $1, $2, $3, $4)`, [LINK.grill, B.lomwong, randomUUID(), addMinutes(start, -60 * (5 + i * 4))]))

  const complete = async (daysAgo: number, o: PlaceOptions, merchant: string, returned: boolean) => {
    const date = shiftDate(today, -daysAgo)
    await setClock(db, bangkokAt(date, '12:00'))
    if (o.visitor) await click(bangkokAt(date, '11:30'))
    const { orderId } = await placeOrder(db, { ...o, date })
    await payOrder(db, orderId)
    await setClock(db, bangkokAt(date, '12:02'))
    await advance(db, orderId, ['accept', 'prepare'], merchant)
    await setClock(db, bangkokAt(date, '17:50'))
    await advance(db, orderId, ['ready', 'deliver'], merchant)
    if (returned) { await setClock(db, bangkokAt(shiftDate(date, 1), '10:05')); await finishReturn(db, orderId, merchant); await approveDeposit(db, orderId) }
    return orderId
  }
  await complete(9, { visitor, people: 6 }, P.somchai, true)                       // affiliate share now payable
  await complete(8, { customer: P.nan, branch: B.suan, menu: MENU.shabu, people: 3 }, P.malee, true)
  await complete(2, { customer: P.nan, people: 5, stove: false }, P.somchai, false)
  await complete(2, { branch: B.suan, menu: MENU.shabu, people: 4, stove: false }, P.malee, false)
  await complete(1, { visitor, people: 4 }, P.somchai, false)                       // eligible share, stove overdue since 10:00
  await complete(1, { customer: P.nan, branch: B.suan, menu: MENU.shabu, people: 5, delivery: false, stove: false }, P.malee, false)
  await complete(1, { customer: P.nan, people: 8, time: '19:30' }, P.somchai, false) // stove back, waiting for inspection

  // A payment whose deposit never reached the ledger (the prototype's ฿300 case).
  await setClock(db, bangkokAt(shiftDate(today, -1), '13:00'))
  const gap = await placeOrder(db, { customer: P.nan, branch: B.suan, menu: MENU.shabu, people: 4, date: shiftDate(today, 1) })
  await db.tx(async tx => {
    const o = await tx.one('select * from orders where id = $1', [gap.orderId])
    await tx.q(`update payments set status = 'paid', paid_at = $2, version = 2, provider_charge_ref = 'pi_mock_gap' where order_id = $1`, [o.id, bangkokAt(shiftDate(today, -1), '13:01')])
    await tx.q(`update orders set status = 'awaiting_store', version = 2, paid_at = $2 where id = $1`, [o.id, bangkokAt(shiftDate(today, -1), '13:01')])
    await tx.q(`update holds set status = 'reserved' where order_id = $1`, [o.id])
    await orderEvent(tx, o.id, 'payment', 'pending', 'paid', null, 'provider', null, bangkokAt(shiftDate(today, -1), '13:01'))
    await orderEvent(tx, o.id, 'status', 'awaiting_payment', 'awaiting_store', null, 'system', null, bangkokAt(shiftDate(today, -1), '13:01'))
    const e = await tx.one<{ id: string }>(`insert into journal_entries (order_id, kind, idempotency_key, memo, occurred_at) values ($1,'payment',$2,'นำเข้าย้อนหลัง ไม่มีรายการมัดจำ (ข้อมูลทดลอง)',$3) returning id`, [o.id, `import:${o.id}`, bangkokAt(shiftDate(today, -1), '13:01')])
    const fee = Math.round(o.food_satang / 10)
    for (const [a, c, v] of [['processor_clearing', 'cash', o.food_satang + o.delivery_satang], ['merchant_payable', 'food', -o.food_satang], ['merchant_payable', 'fee', fee], ['merchant_payable', 'delivery', -o.delivery_satang], ['platform_revenue', 'fee', -fee]] as const)
      await tx.q('insert into journal_lines (entry_id, account, component, merchant_id, amount_satang) values ($1,$2,$3,$4,$5)', [e.id, a, c, o.merchant_id, v])
  })
  await setClock(db, bangkokAt(shiftDate(today, -1), '13:03'))
  await advance(db, gap.orderId, ['accept'], P.malee)

  // Replay the daily schedule so each report and statement was closed on its own day.
  for (let d = -10; d <= -1; d++) for (const t of ['07:01', '22:31']) { await setClock(db, bangkokAt(shiftDate(today, d), t)); await runTick(db); await runWorker(db) }
  await setClock(db, bangkokAt(today, '07:01')); await runTick(db); await runWorker(db)
  await setClock(db, bangkokAt(today, '11:00'))
  const back = await db.tx(tx => tx.one<{ id: string }>(`select r.order_id as id from returns r join orders o on o.id = r.order_id where o.diners = 8`))
  const somchai = await db.tx(tx => loadActor(tx, P.somchai))
  await db.tx(tx => returnAction(tx, somchai, back.id, { action: 'receive' }))

  await setClock(db, addMinutes(start, -13))
  const late = await placeOrder(db, { branch: B.jaew, menu: MENU.jaew, people: 3, stove: false, time: '19:30' })      // paid, store has not answered
  await payOrder(db, late.orderId)
  await setClock(db, addMinutes(start, -8)); await runTick(db); await runWorker(db)
  await click(addMinutes(start, -6))
  await setClock(db, addMinutes(start, -5))
  const queue = await placeOrder(db, { visitor, customer: P.nan, people: 4, stove: false, time: '19:30' })              // pending affiliate + agency shares
  await payOrder(db, queue.orderId)
  await advance(db, queue.orderId, ['accept'])
  await setClock(db, addMinutes(start, -2))
  const failed = await placeOrder(db, { customer: P.nan, people: 2, stove: false, date: shiftDate(today, 1) })           // card declined, hold still running
  await payOrder(db, failed.orderId, 'fail')
  await db.tx(tx => tx.q(`insert into jobs (kind, payload, dedupe_key, status, attempts, run_at, created_at, last_error) values ('morning_report', $1::jsonb, 'fixture:dead-report', 'dead', 4, $2, $2, 'TimeoutError: ตัวอย่างงานที่ล้มเหลวครบ 3 ครั้ง')`, [JSON.stringify({ date: shiftDate(today, -1) }), addMinutes(start, -500)]))
  await setClock(db, start)
  await reconcile(db)
  await runTick(db)
  await runWorker(db)
  await db.tx(tx => tx.q('update demo_state set seeded_at = $1', [start]))
}
