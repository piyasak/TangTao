import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { Db } from '@/server/db'
import { B, DEMO_START, MENU, P } from '@/server/demo/fixtures'
import { bangkokDate, shiftDate } from '@/domain/time'
import { createQuote } from '@/server/services/orders'
import { merchantConfig, merchantConfigInput } from '@/server/services/partners'
import { actorOf, testDb } from './helpers'

describe('running a store', () => {
  let db: Db
  beforeAll(async () => { db = await testDb() })
  afterAll(async () => { await db.close() })
  const save = async (who: string, body: object) => { const a = await actorOf(db, who); return db.tx(tx => merchantConfig(tx, a, B.lomwong, merchantConfigInput.parse(body))) }
  it('opens many rounds at once, skips the ones it has, and only for its own store', async () => {
    const day = shiftDate(bangkokDate(new Date(DEMO_START)), 20)
    const body = { action: 'slots', dates: [day, shiftDate(day, 1), shiftDate(day, 90)], times: ['16:00', '17:00'], capacity: 9 }
    expect(await save(P.somchai, body)).toMatchObject({ added: 4 })
    expect(await save(P.somchai, { ...body, times: ['17:00', '18:00'] })).toMatchObject({ added: 2 })
    await expect(save(P.somchai, body)).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(save(P.somchai, { ...body, dates: ['2020-01-01'] })).rejects.toMatchObject({ code: 'CONFLICT' })
    await expect(save(P.malee, body)).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })
  it('sells à la carte beside a set, at the price in the database, and never another store’s item', async () => {
    const { id } = await save(P.somchai, { action: 'menu', category: 'grill', kind: 'addon', section: 'meat', name: 'หมูหมัก', priceSatang: 5900, gramsPerPerson: 0, active: true })
    expect(() => merchantConfigInput.parse({ action: 'menu', category: 'grill', kind: 'addon', section: 'cars', name: 'x', priceSatang: 5900, gramsPerPerson: 0, active: true })).toThrow()
    const ploy = await actorOf(db, P.ploy)
    const quote = async (items: { menuId: string; qty: number }[]) => { const s = await db.tx(tx => tx.one<{ id: string }>('select id from slots where branch_id = $1 and cutoff_at > $2 order by starts_at limit 1', [B.lomwong, new Date(DEMO_START)])); return db.tx(tx => createQuote(tx, ploy, { branchId: B.lomwong, slotId: s.id, stove: false, fulfillment: 'delivery', items })) }
    const set = { menuId: MENU.grill, qty: 4 }
    expect((await quote([set, { menuId: id, qty: 2 }])).breakdown).toMatchObject({ foodSatang: 79400, totalSatang: 84400, diners: 4 })
    await expect(quote([{ menuId: id, qty: 2 }])).rejects.toMatchObject({ code: 'INVALID' })
    const other = await db.tx(tx => tx.one<{ id: string }>(`insert into menus (branch_id, category, kind, name, price_satang, section) values ($1, 'shabu', 'addon', 'ของร้านอื่น', 100, 'other') returning id`, [B.suan]))
    await expect(quote([set, { menuId: other.id, qty: 1 }])).rejects.toMatchObject({ code: 'INVALID' })
  })
})
