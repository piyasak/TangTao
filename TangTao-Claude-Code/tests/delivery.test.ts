import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { bookingLink, trackingAllowed } from '@/domain/carriers'
import { metresBetween, pinInput } from '@/domain/geo'
import type { Db } from '@/server/db'
import { B, DEMO_START, MENU, P } from '@/server/demo/fixtures'
import { advance, payOrder, placeOrder } from '@/server/demo/seed'
import { createOrder, createQuote, dispatchOrder, lastContact } from '@/server/services/orders'
import { actorOf, testDb } from './helpers'

describe('pins and carriers', () => {
  it('measures distance and refuses points outside Thailand', () => {
    expect(metresBetween({ lat: 13.989, lng: 100.6177 }, { lat: 13.989, lng: 100.6177 })).toBe(0)
    expect(metresBetween({ lat: 13, lng: 100 }, { lat: 14, lng: 100 })).toBeCloseTo(111_195, -1)
    for (const p of [{ lat: 0, lng: 0 }, { lat: 100.6, lng: 13.9 }, { lat: NaN, lng: 100 }]) expect(pinInput.safeParse(p).success).toBe(false)
  })
  it('accepts a tracking link only from the chosen company', () => {
    expect(trackingAllowed('lalamove', 'https://share.lalamove.com/x')).toBe(true)
    for (const u of ['http://share.lalamove.com/x', 'https://lalamove.com.evil.example/', 'https://evillalamove.com/', 'https://a@lalamove.com/', 'https://www.grab.com/x', 'javascript:alert(1)', '']) expect(trackingAllowed('lalamove', u), u).toBe(false)
    expect(trackingAllowed('own', 'https://share.lalamove.com/x')).toBe(false)
  })
  it('encodes addresses into the Lalamove link', () => {
    const u = new URL(bookingLink('lalamove', { pickup: 'ร้าน A & B', dropoff: '13.9,100.6' })!)
    expect([u.origin, u.searchParams.get('location'), u.searchParams.get('pickup'), u.searchParams.get('dropoff')]).toEqual(['https://web.lalamove.com', 'TH', 'ร้าน A & B', '13.9,100.6'])
  })
})
describe('delivery on an order', () => {
  let db: Db
  beforeAll(async () => { db = await testDb() })
  afterAll(async () => { await db.close() })
  const order = async (contact: object, key: string) => {
    const actor = await actorOf(db, P.jane)
    const slot = await db.tx(tx => tx.one<{ id: string }>('select id from slots where branch_id = $1 and cutoff_at > $2 order by starts_at limit 1', [B.lomwong, new Date(DEMO_START)]))
    const quote = await db.tx(tx => createQuote(tx, actor, { branchId: B.lomwong, slotId: slot.id, items: [{ menuId: MENU.grill, qty: 2 }], stove: false, fulfillment: 'delivery' }))
    return db.tx(tx => createOrder(tx, actor, { quoteId: quote.quoteId, contact: { name: 'ก', phone: '0800000000', ...contact } }, key, null))
  }
  it('needs a pin or an address, and keeps the pin inside the store’s range', async () => {
    await expect(order({}, 'pin-none-1')).rejects.toMatchObject({ code: 'INVALID' })
    await expect(order({ pin: { lat: 13.7563, lng: 100.5018 } }, 'pin-far-1')).rejects.toMatchObject({ code: 'INVALID' })
    const o = await order({ pin: { lat: 13.98, lng: 100.62 } }, 'pin-near-1')
    expect(await db.tx(tx => tx.one('select lat, lng, address from order_contacts where order_id = $1', [o.orderId]))).toEqual({ lat: 13.98, lng: 100.62, address: null })
    const jane = await db.asUser(P.jane, tx => lastContact(tx, P.jane))
    expect(jane).toMatchObject({ phone: '0800000000', pin: { lat: 13.98, lng: 100.62 } })
    expect(await db.asUser(P.nan, tx => lastContact(tx, P.jane))).toMatchObject({ phone: '', pin: null })
  })
  it('only the store can choose the carrier, only while it has the order, and the link stays out of the history', async () => {
    const { orderId } = await placeOrder(db, { stove: false })
    const [store, other, customer] = await Promise.all([actorOf(db, P.somchai), actorOf(db, P.malee), actorOf(db, P.ploy)])
    const go = (a: typeof store, trackingUrl?: string) => db.tx(tx => dispatchOrder(tx, a, orderId, { carrier: 'lalamove', trackingUrl }))
    await payOrder(db, orderId)
    await expect(go(store)).rejects.toMatchObject({ code: 'CONFLICT' })
    await advance(db, orderId, ['accept'], P.somchai)
    for (const a of [other, customer]) await expect(go(a)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(go(store, 'https://evil.example/')).rejects.toMatchObject({ code: 'INVALID' })
    await go(store); await go(store, 'https://share.lalamove.com/secret')
    const log = await db.tx(async tx => JSON.stringify([await tx.q('select * from order_events where order_id = $1', [orderId]), await tx.q('select * from audit_log where target_id = $1', [orderId])]))
    expect(log).not.toContain('secret'); expect(log.match(/"dispatch"/g)).toHaveLength(1)
    expect(await db.asUser(P.beam, tx => tx.q('select * from order_contacts where order_id = $1', [orderId]))).toEqual([])
    await advance(db, orderId, ['prepare', 'ready', 'deliver'], P.somchai)
    await expect(go(store)).rejects.toMatchObject({ code: 'CONFLICT' })
  })
  it('a pickup order has nothing to dispatch', async () => {
    const { orderId } = await placeOrder(db, { stove: false, delivery: false })
    await payOrder(db, orderId); await advance(db, orderId, ['accept'], P.somchai)
    const store = await actorOf(db, P.somchai)
    await expect(db.tx(tx => dispatchOrder(tx, store, orderId, { carrier: 'own' }))).rejects.toMatchObject({ code: 'INVALID' })
  })
})
