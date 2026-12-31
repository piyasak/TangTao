import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Db } from '@/server/db'
import { B, DEMO_START, M, MENU, P } from '@/server/demo/fixtures'
import { bangkokDate, shiftDate } from '@/domain/time'
import { payOrder, placeOrder } from '@/server/demo/seed'
import { searchCatalog } from '@/server/services/catalog'
import { createQuote, lastMeal } from '@/server/services/orders'
import { merchantConfig, merchantConfigInput } from '@/server/services/partners'
import { creditsLeft, DAILY, menuAi, menuAiInput, parseSuggestion } from '@/server/ai/menu'
import { getFile } from '@/server/adapters/storage'
import { reviewMerchant } from '@/server/services/admin'
import { saveMenuPhoto } from '@/server/services/menu-photos'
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
  const jpeg = (w = 1600, h = 1000) => sharp({ create: { width: w, height: h, channels: 3, background: '#b93419' } }).withExif({ IFD0: { Make: 'SecretPhone' } }).jpeg().toBuffer()
  const photo = async (who = P.somchai, branch: string = B.lomwong) => saveMenuPhoto(db, await actorOf(db, who), branch, await jpeg(), null)
  const item = { action: 'menu', category: 'grill', kind: 'addon', section: 'meat', name: 'หมูหมัก', priceSatang: 5900, gramsPerPerson: 0, active: true }
  it('needs one photo of its own for a new item, redraws it, and shows it only while the item is on sale', async () => {
    await expect(save(P.somchai, item)).rejects.toMatchObject({ code: 'INVALID' })
    const foreign = await photo(P.malee, B.suan)
    await expect(save(P.somchai, { ...item, photoId: foreign.id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(photo(P.malee)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(saveMenuPhoto(db, await actorOf(db, P.somchai), B.lomwong, Buffer.from('<svg/>'), null)).rejects.toMatchObject({ code: 'INVALID' })
    const p = await photo()
    const stored = await db.tx(tx => tx.one<{ object_path: string }>('select object_path from menu_photos where id = $1', [p.id]))
    const file = await getFile('menu-photos', stored.object_path)
    expect(await sharp(file).metadata()).toMatchObject({ format: 'webp', width: 1200, height: 900 }); expect(Buffer.from(file).includes('SecretPhone')).toBe(false)
    const seen = (who: string | null) => db.asUser(who, tx => tx.q('select id from menu_photos where id = $1', [p.id])).then(r => r.length)
    expect([await seen(null), await seen(P.ploy), await seen(P.somchai)]).toEqual([0, 0, 1])
    const { id } = await save(P.somchai, { ...item, name: 'มีรูป', photoId: p.id })
    expect([await seen(null), await seen(P.ploy)]).toEqual([1, 1])
    const v = await db.tx(tx => tx.one<{ version: number }>('select version from menus where id = $1', [id]))
    await save(P.somchai, { ...item, id, version: v.version, name: 'มีรูป', active: false }) // sold out keeps the photo
    expect(await db.tx(tx => tx.one('select photo_id, active from menus where id = $1', [id]))).toEqual({ photo_id: p.id, active: false }); expect(await seen(null)).toBe(0)
  })
  const topUp = (key: string) => db.tx(tx => tx.q(`insert into ai_credits (merchant_id, delta, reason, key) values ($1, 1000, 'returned', $2)`, [M.lomwong, key]))
  it('lets AI suggest without saving a menu, within the store’s own daily limit', async () => {
    const [somchai, malee] = await Promise.all([actorOf(db, P.somchai), actorOf(db, P.malee)])
    const ask = (body: object, a = somchai) => menuAi(db, a, B.lomwong, menuAiInput.parse({ kind: 'addon', ...body }))
    const count = () => db.tx(tx => tx.one<{ n: number }>('select count(*)::int as n from menus')).then(r => r.n)
    const n = await count(); await topUp('daily limit, not credits')
    expect(await ask({ action: 'text', name: 'กุ้งสด' })).toMatchObject({ suggestion: { name: 'กุ้งสด', section: 'seafood' } })
    expect(await ask({ action: 'photo', name: 'กุ้งสด' })).toMatchObject({ photo: { ai: 'made' } })
    expect(await ask({ action: 'photo', photoId: (await photo()).id })).toMatchObject({ photo: { ai: 'improved' } })
    expect(await count()).toBe(n)
    await expect(ask({ action: 'photo' })).rejects.toMatchObject({ code: 'INVALID' })
    await expect(ask({ action: 'text', name: 'x' }, malee)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await db.tx(tx => tx.q('update app_settings set automation_enabled = false')); await expect(ask({ action: 'photo', name: 'x' })).rejects.toMatchObject({ code: 'DISABLED' }); await db.tx(tx => tx.q('update app_settings set automation_enabled = true'))
    for (let i = 2; i < DAILY.menu_photo; i++) await ask({ action: 'photo', name: 'x' })
    await expect(ask({ action: 'photo', name: 'x' })).rejects.toMatchObject({ code: 'RATE_LIMITED' })
    await db.tx(tx => tx.q(`update ai_usage set cost_microusd = 0`)); await db.tx(tx => tx.q(`update ai_usage set cost_microusd = 495000 where id = (select id from ai_usage where branch_id is not null limit 1)`))
    await expect(ask({ action: 'text', name: 'x' })).rejects.toMatchObject({ code: 'RATE_LIMITED' }) // half the day's budget is the stores' ceiling
    await db.tx(tx => tx.q('update ai_usage set cost_microusd = 0, business_date = business_date - 1'))
  })
  it('gives 100 AI credits once when a store is approved, spends them, and never goes below zero', async () => {
    const left = (m: string) => db.tx(tx => creditsLeft(tx, m))
    expect(await left(M.khrua)).toBe(0)
    const nok = await actorOf(db, P.new1), founder = await actorOf(db, P.founder)
    const ask = () => db.tx(tx => tx.q('update ai_usage set business_date = business_date - 1')).then(() => menuAi(db, nok, B.khrua, menuAiInput.parse({ action: 'photo', kind: 'set', name: 'x' })))
    await expect(ask()).rejects.toMatchObject({ code: 'RATE_LIMITED' })
    const review = async (decision: 'approve' | 'request_changes') => { const m = await db.tx(tx => tx.one<{ version: number }>('select version from merchants where id = $1', [M.khrua])); return db.tx(tx => reviewMerchant(tx, founder, M.khrua, { decision, version: m.version, reason: 'ข้อมูลครบ' })) }
    await review('approve'); expect(await left(M.khrua)).toBe(100)
    await db.tx(tx => tx.q(`update merchants set status = 'submitted' where id = $1`, [M.khrua])); await review('approve'); expect(await left(M.khrua)).toBe(100)
    await menuAi(db, nok, B.khrua, menuAiInput.parse({ action: 'text', kind: 'set', name: 'x' })); expect(await left(M.khrua)).toBe(100)
    for (let i = 4; i >= 0; i--) { await ask(); expect(await left(M.khrua)).toBe(i * 20) }
    expect(await db.asUser(P.somchai, tx => tx.q('select 1 from ai_credits where merchant_id = $1', [M.khrua]))).toEqual([])
    await expect(db.tx(tx => tx.q('update ai_credits set delta = 999'))).rejects.toThrow(/append-only/)
    await expect(ask()).rejects.toMatchObject({ code: 'RATE_LIMITED' }); expect(await left(M.khrua)).toBe(0)
  })
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
  it('asks xAI the documented way, charges the price, and stays off without one', async () => {
    const somchai = await actorOf(db, P.somchai), own = await photo()
    const env: Record<string, string> = { APP_MODE: 'pilot', DATABASE_URL: 'postgres://x', GROK_PROVIDER: 'xai', XAI_API_KEY: 'k', GROK_MODEL: 'm', XAI_INPUT_USD_PER_MTOK: '2', XAI_OUTPUT_USD_PER_MTOK: '6', GROK_IMAGE_MODEL: 'img', SUPABASE_URL: 'https://s.test', SUPABASE_SERVICE_ROLE_KEY: 'svc' }
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
    const sent: { url: string; body: Record<string, unknown> }[] = []; const pic = await jpeg(800, 600)
    vi.stubGlobal('fetch', async (u: string, init?: RequestInit) => {
      if (String(u).startsWith('https://s.test')) return new Response(init?.method === 'POST' ? '{}' : new Uint8Array(pic))
      sent.push({ url: String(u), body: JSON.parse(String(init!.body)) })
      return Response.json(String(u).includes('/images/') ? { data: [{ b64_json: pic.toString('base64') }] } : { output: [{ type: 'message', content: [{ type: 'output_text', text: '```json\n{"name":"อื่น","description":"หมูหมักงา","section":"meat","category":"grill"}\n```' }] }], usage: { input_tokens: 500, output_tokens: 50 } })
    })
    const ask = (body: object) => menuAi(db, somchai, B.lomwong, menuAiInput.parse({ kind: 'addon', name: 'หมูหมัก 0812345678', ...body }))
    await expect(ask({ action: 'photo' })).rejects.toMatchObject({ code: 'DISABLED' }) // no price, no pictures
    expect(sent).toEqual([])
    vi.stubEnv('XAI_IMAGE_USD', '0.04')
    expect(await ask({ action: 'photo' })).toMatchObject({ photo: { ai: 'made' } })
    expect(await ask({ action: 'photo', photoId: own.id })).toMatchObject({ photo: { ai: 'improved' } })
    expect(await ask({ action: 'text', photoId: own.id })).toMatchObject({ suggestion: { description: 'หมูหมักงา', section: 'meat' } })
    expect(sent.map(s => s.url)).toEqual(['generations', 'edits'].map(x => `https://api.grok.com/v1/images/${x}`).concat('https://api.grok.com/v1/responses'))
    expect(sent[0]!.body).toMatchObject({ model: 'img', n: 1, response_format: 'b64_json' }); expect(sent[1]!.body.image).toMatchObject({ type: 'image_url', url: expect.stringMatching(/^data:image\/jpeg;base64,/) })
    expect(JSON.stringify(sent)).not.toContain('0812345678')
    const costs = await db.tx(tx => tx.q<{ purpose: string; cost_microusd: number }>(`select purpose, cost_microusd from ai_usage where provider = 'xai' and branch_id is not null order by cost_microusd`))
    expect(costs).toEqual([{ purpose: 'menu_text', cost_microusd: 1300 }, { purpose: 'menu_photo', cost_microusd: 40000 }, { purpose: 'menu_photo', cost_microusd: 80000 }])
    expect(() => parseSuggestion('sorry', '')).toThrow()
    const credits = () => db.tx(tx => creditsLeft(tx, M.lomwong)); const before = await credits()
    vi.stubGlobal('fetch', async () => new Response('', { status: 500 })); vi.spyOn(console, 'error').mockImplementationOnce(() => {})
    await expect(ask({ action: 'photo' })).rejects.toMatchObject({ code: 'DISABLED' }); expect(await credits()).toBe(before) // no answer, no charge
  })
  it('sells à la carte beside a set, at the price in the database, and never another store’s item', async () => {
    const { id } = await save(P.somchai, { ...item, photoId: (await photo()).id })
    expect(() => merchantConfigInput.parse({ action: 'menu', category: 'grill', kind: 'addon', section: 'cars', name: 'x', priceSatang: 5900, gramsPerPerson: 0, active: true })).toThrow()
    const ploy = await actorOf(db, P.ploy)
    const quote = async (items: { menuId: string; qty: number }[]) => { const s = await db.tx(tx => tx.one<{ id: string }>('select id from slots where branch_id = $1 and cutoff_at > $2 order by starts_at limit 1', [B.lomwong, new Date(DEMO_START)])); return db.tx(tx => createQuote(tx, ploy, { branchId: B.lomwong, slotId: s.id, stove: false, fulfillment: 'delivery', items })) }
    const set = { menuId: MENU.grill, qty: 4 }
    expect((await quote([set, { menuId: id, qty: 2 }])).breakdown).toMatchObject({ foodSatang: 79400, totalSatang: 84400, diners: 4 })
    await expect(quote([{ menuId: id, qty: 2 }])).rejects.toMatchObject({ code: 'INVALID' })
    const other = await db.tx(tx => tx.one<{ id: string }>(`insert into menus (branch_id, category, kind, name, price_satang, section) values ($1, 'shabu', 'addon', 'ของร้านอื่น', 100, 'other') returning id`, [B.suan]))
    await expect(quote([set, { menuId: other.id, qty: 1 }])).rejects.toMatchObject({ code: 'INVALID' })
  })
  it('sells a whole set at one price: the order counts sets, not people, and an older page cannot turn it back', async () => {
    const whole = { action: 'menu', category: 'grill', kind: 'set', name: 'ชุดเหมา', priceSatang: 59900, gramsPerPerson: 1000, active: true }
    const { id } = await save(P.somchai, { ...whole, pricePer: 'set', photoId: (await photo()).id })
    const read = () => db.tx(tx => tx.one('select price_per, version from menus where id = $1', [id]))
    await save(P.somchai, { ...whole, id, version: (await read()).version }); expect((await read()).price_per).toBe('set')
    const at = (people: number) => db.tx(async tx => (await searchCatalog(tx, { people, fulfillment: 'delivery', stove: false })).options.find(o => o.menuId === id)!)
    expect((await at(1)).totalSatang).toBe(64900); expect(await at(12)).toMatchObject({ per: 'set', totalSatang: 64900, perPersonSatang: null })
    const { orderId } = await placeOrder(db, { menu: id, people: 2, stove: false })
    expect(await db.tx(tx => tx.one('select diners, sets, food_satang from orders where id = $1', [orderId]))).toEqual({ diners: null, sets: 2, food_satang: 119800 })
    await payOrder(db, orderId)
    expect(await db.tx(tx => lastMeal(tx, P.ploy))).toMatchObject({ diners: null, sets: 2, menu_id: id })
  })
})
