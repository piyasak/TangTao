import { randomUUID } from 'node:crypto'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import * as line from '@/server/adapters/line'
import { DEMO_LINE_SECRET, loadConfig } from '@/server/config'
import { type Db } from '@/server/db'
import { B, LINE_FOUNDER, P } from '@/server/demo/fixtures'
import { advance, payOrder, placeOrder } from '@/server/demo/seed'
import { runWorker } from '@/server/services/jobs'
import { ingestLineWebhook } from '@/server/services/line'
import { runAcceptanceSla } from '@/server/services/orders'
import { alertAction, alertsInput } from '@/server/services/store-alerts'
import { actorOf, testDb } from './helpers'

let db: Db
beforeAll(async () => { db = await testDb() })
afterAll(() => db.close())
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); vi.unstubAllGlobals() })
const event = async (userId: string, e: object, secret = DEMO_LINE_SECRET) => { const raw = JSON.stringify({ events: [{ webhookEventId: randomUUID(), source: { type: 'user', userId }, ...e }] }); return ingestLineWebhook(db, raw, line.signLine(raw, secret)) }
const say = (userId: string, text: string) => event(userId, { type: 'message', message: { type: 'text', text } })
const act = async (who: string, body: object, branch: string = B.lomwong) => alertAction(db, await actorOf(db, who), branch, alertsInput.parse(body))
const code = async (who: string = P.somchai) => (await act(who, { action: 'start' }) as { text: string }).text
const phones = (branch: string = B.lomwong) => db.tx(tx => tx.q<{ id: string; line_user_id: string }>('select id, line_user_id from store_line_alerts where branch_id = $1 and active order by line_user_id', [branch]))
const sent = (template: string) => db.tx(tx => tx.q<{ body: string; status: string }>(`select body, status from outbox where channel = 'line_store' and template = $1 order by created_at, id`, [template]))
const order = async () => { const { orderId: id } = await placeOrder(db, { customer: P.ploy, stove: false }); await payOrder(db, id); return id }

describe('LINE order alerts for stores', () => {
  it('connects a phone with a code that works once, for a short time, and only from a private chat', async () => {
    await expect(act(P.malee, { action: 'start' })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    const text = await code()
    await say('U-guess', 'เชื่อมร้าน AAAAAAAAAA'); expect(await phones()).toEqual([])
    const raw = JSON.stringify({ events: [{ type: 'message', webhookEventId: 'grp', source: { type: 'group', userId: 'U-a' }, message: { type: 'text', text } }] })
    await ingestLineWebhook(db, raw, line.signLine(raw, DEMO_LINE_SECRET)); expect(await phones()).toEqual([])
    await say('U-a', text); await say('U-b', text)
    expect((await phones()).map(p => p.line_user_id)).toEqual(['U-a'])
    const old = await code(); await db.tx(tx => tx.q(`update line_link_codes set expires_at = created_at where used_at is null`)); await say('U-b', old)
    expect(await phones()).toHaveLength(1)
    // The founder's own phone can connect to a store too, and the code never reaches Grok.
    expect(await say(LINE_FOUNDER, await code())).toMatchObject({ accepted: 0 }); expect(await phones()).toHaveLength(2)
    await runWorker(db); expect((await sent('store_linked')).map(m => m.status)).toEqual(['sent', 'sent'])
    expect(await db.tx(tx => tx.q(`select 1 from jobs where kind = 'founder_chat'`))).toEqual([])
  })
  it('tells each phone of that store once about a paid order, without the customer’s details', async () => {
    const id = await order(); await runWorker(db)
    const got = await sent('new_order'); expect(got.map(m => m.status)).toEqual(['sent', 'sent'])
    expect(got[0]!.body).toMatch(/ออเดอร์ใหม่ TT\d+/); expect(got[0]!.body).toMatch(/• .+ × \d/); expect(got[0]!.body).toContain('กดรับภายใน')
    const c = await db.tx(tx => tx.one('select recipient_name, phone, address from order_contacts where order_id = $1', [id]))
    for (const secret of [c.phone, c.address, c.recipient_name]) if (secret) expect(got[0]!.body).not.toContain(secret)
    await db.tx(tx => tx.q(`update orders set paid_at = paid_at - interval '6 minutes' where id = $1`, [id]))
    for (let i = 0; i < 2; i++) await db.tx(async tx => runAcceptanceSla(tx, (await tx.one<{ clock: Date }>('select clock from demo_state')).clock))
    await runWorker(db); expect(await sent('sla_reminder')).toHaveLength(2)
  })
  it('sends nothing stale, nothing to a removed or blocked phone, and nothing for someone who left the store', async () => {
    const before = (await sent('new_order')).length
    const queued = vi.spyOn(line, 'pushLine').mockResolvedValue('sent')
    const late = await db.tx(tx => tx.q(`select id from outbox where status = 'queued'`)); expect(late).toEqual([])
    const { orderId: id } = await placeOrder(db, { customer: P.nan, stove: false })
    await payOrder(db, id); await db.tx(tx => tx.q(`update outbox set status = 'queued' where channel = 'line_store' and dedupe_key like '%' || $1`, [id]))
    await advance(db, id, ['accept'], P.somchai); queued.mockClear(); await runWorker(db)
    expect((await sent('new_order')).slice(before).every(m => m.status === 'cancelled')).toBe(true); expect(queued).not.toHaveBeenCalled()
    await event('U-a', { type: 'unfollow' }); expect((await phones()).map(p => p.line_user_id)).toEqual([LINE_FOUNDER])
    await expect(act(P.malee, { action: 'remove', id: (await phones())[0]!.id }, B.suan)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await act(P.somchai, { action: 'test' }); await expect(act(P.somchai, { action: 'test' })).rejects.toMatchObject({ code: 'RATE_LIMITED' })
    const link = (await phones())[0]!
    await db.tx(tx => tx.q(`update store_line_alerts set linked_by = $2 where id = $1`, [link.id, P.malee])); await runWorker(db)
    expect((await sent('store_test')).map(m => m.status)).toEqual(['cancelled'])
    await act(P.somchai, { action: 'remove', id: link.id }); await expect(act(P.somchai, { action: 'test' })).rejects.toMatchObject({ code: 'CONFLICT' })
  })
  it('hides LINE ids and codes, and caps phones', async () => {
    for (let i = 0; i < 5; i++) await say(`U-${i}`, await code())
    await expect(code()).rejects.toMatchObject({ code: 'CONFLICT' })
    expect(await db.asUser(P.somchai, tx => tx.q('select id from store_line_alerts'))).not.toHaveLength(0)
    expect(await db.asUser(P.malee, tx => tx.q('select id from store_line_alerts'))).toEqual([])
    for (const sql of ['select line_user_id from store_line_alerts', 'select 1 from line_link_codes']) await expect(db.asUser(P.somchai, tx => tx.q(sql))).rejects.toThrow(/permission denied/)
  })
  it('stays off until its own switch is on, and opens LINE the documented way', async () => {
    const env = { APP_MODE: 'pilot', DATABASE_URL: 'postgres://u@localhost/x', LINE_PROVIDER: 'line', LINE_MINIAPP_CHANNEL_ID: '1', NEXT_PUBLIC_LIFF_ID: '1-a', LINE_OPS_CHANNEL_SECRET: 's', LINE_OPS_ACCESS_TOKEN: 't', LINE_PUSH_ENABLED: 'true' }
    expect(loadConfig(env).line).toMatchObject({ provider: 'line', storeAlerts: false }); expect(loadConfig({ ...env, LINE_STORE_ALERTS_ENABLED: 'true' }).line.storeAlerts).toBe(true)
    expect(loadConfig({ ...env, LINE_PUSH_ENABLED: 'false', LINE_STORE_ALERTS_ENABLED: 'true' }).line.storeAlerts).toBe(false)
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v)
    await expect(act(P.malee, { action: 'start' }, B.suan)).rejects.toMatchObject({ code: 'DISABLED' })
    vi.stubEnv('LINE_STORE_ALERTS_ENABLED', 'true'); vi.stubGlobal('fetch', async () => Response.json({ basicId: '@abc' }))
    const r = await act(P.malee, { action: 'start' }, B.suan) as { text: string; sendUrl: string; addUrl: string }
    expect(r.sendUrl).toBe(`https://line.me/R/oaMessage/%40abc/?${encodeURIComponent(r.text)}`); expect(r.addUrl).toBe('https://line.me/R/ti/p/%40abc')
  })
})
