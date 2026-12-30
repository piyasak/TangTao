import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { altText, cardInput, flexCard, type LineCard } from '@/domain/line-card'
import { pushLine, signLine } from '@/server/adapters/line'
import { DEMO_LINE_SECRET } from '@/server/config'
import { openTicket } from '@/server/core'
import { clock, type Db } from '@/server/db'
import { B, P } from '@/server/demo/fixtures'
import { payOrder, placeOrder } from '@/server/demo/seed'
import { runTick, runWorker } from '@/server/services/jobs'
import { ingestLineWebhook } from '@/server/services/line'
import { runAcceptanceSla, transitionOrder } from '@/server/services/orders'
import { alertAction } from '@/server/services/store-alerts'
import { actorOf, at, testDb } from './helpers'

let db: Db
beforeAll(async () => { db = await testDb() })
afterAll(() => db.close())
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
const strings = (x: unknown): string[] => typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : []
const CARD: LineCard = { tone: 'warn', label: 'รอคุณอนุมัติคืนเงิน', title: 'ออเดอร์ TT1', big: '฿880', open: { label: 'ตรวจและอนุมัติ', path: '/admin/cases/1' } }

describe('LINE cards', () => {
  it('gives every alert a complete card, with no customer details and only links into the app', async () => {
    const somchai = await actorOf(db, P.somchai)
    const { text } = await alertAction(db, somchai, B.lomwong, { action: 'start' }) as { text: string }
    const raw = JSON.stringify({ events: [{ type: 'message', webhookEventId: 'card-1', source: { type: 'user', userId: 'U-card' }, message: { type: 'text', text } }] })
    await ingestLineWebhook(db, raw, signLine(raw, DEMO_LINE_SECRET))
    await alertAction(db, somchai, B.lomwong, { action: 'test' })
    const { orderId } = await placeOrder(db, {}); await payOrder(db, orderId)
    await db.tx(tx => tx.q(`update orders set paid_at = paid_at - interval '6 minutes' where id = $1`, [orderId]))
    await db.tx(async tx => runAcceptanceSla(tx, await clock(tx)))
    const o = await db.tx(tx => tx.one('select version from orders where id = $1', [orderId]))
    await db.tx(tx => transitionOrder(tx, somchai, orderId, { version: o.version, action: 'reject', reason: 'วัตถุดิบหมด' }))
    await db.tx(async tx => openTicket(tx, { kind: 'unmatched_payment', severity: 1, title: 'เงินเข้าแต่ไม่พบออเดอร์', dedupeKey: 'card-critical', detail: {}, at: await clock(tx) }))
    for (const t of ['2026-12-29T07:00:30+07:00', '2026-12-29T10:00:30+07:00', '2026-12-29T22:30:30+07:00']) { await at(db, t); await runTick(db); await runWorker(db) }

    const rows = await db.tx(tx => tx.q<{ template: string; channel: string; body: string; card: LineCard | null }>(`select template, channel, body, card from outbox where channel <> 'in_app' order by created_at, id`))
    expect([...new Set(rows.map(r => r.template))].sort()).toEqual(['close_report', 'critical_case', 'deposit_reminder', 'morning_report', 'new_order', 'refund_waiting', 'sla_reminder', 'store_linked', 'store_test'])
    const c = await db.tx(tx => tx.one('select recipient_name, phone, address from order_contacts where order_id = $1', [orderId]))
    for (const r of rows) {
      const card = cardInput.parse(r.card), all = strings(flexCard(card, 'https://shop.example'))
      expect(card.open, r.template).toBeDefined()
      expect(all.filter(s => /^https?:/.test(s))).toEqual([`https://shop.example${card.open!.path}`])
      expect(card.open!.path.startsWith(r.channel === 'line_store' ? '/merchant?branch=' : '/admin')).toBe(true)
      for (const secret of [c.phone, c.address, c.recipient_name]) if (secret) expect(all.join('\n')).not.toContain(secret)
      expect(altText(r.body)).not.toContain('http')
    }
    const fresh = rows.find(r => r.template === 'new_order')!
    expect(strings(fresh.card)).toEqual(expect.arrayContaining(['ออเดอร์ใหม่', 'เปิดเพื่อรับออเดอร์', 'ยืมเตา 1 ชุด']))
    expect(rows.find(r => r.template === 'refund_waiting')!.card).toMatchObject({ rows: [['เหตุผล', 'วัตถุดิบหมด']], open: { label: 'ตรวจและอนุมัติ' } })
  })

  it('sends a card, and the plain text instead only when LINE refuses the card', async () => {
    for (const [k, v] of Object.entries({ APP_MODE: 'pilot', APP_ORIGIN: 'https://shop.example', DATABASE_URL: 'postgres://u@localhost/x', LINE_PROVIDER: 'line', LINE_MINIAPP_CHANNEL_ID: '1', NEXT_PUBLIC_LIFF_ID: '1-a', LINE_OPS_CHANNEL_SECRET: 's', LINE_OPS_ACCESS_TOKEN: 't', LINE_PUSH_ENABLED: 'true' })) vi.stubEnv(k, v)
    const go = async (status: number[], card: unknown = CARD) => {
      const calls: { type: string; key: string }[] = []
      vi.stubGlobal('fetch', async (_: string, i: RequestInit) => { calls.push({ type: JSON.parse(String(i.body)).messages[0].type, key: (i.headers as Record<string, string>)['x-line-retry-key']! }); return new Response('{}', { status: status[calls.length - 1] }) })
      return { result: await pushLine('U', 'ข้อความ', 'k1', card).catch(() => 'failed'), calls }
    }
    const [flex, text] = [{ type: 'flex', key: 'k1' }, { type: 'text', key: 'k1' }]
    expect(await go([200])).toEqual({ result: 'sent', calls: [flex] })
    expect(await go([400, 200])).toEqual({ result: 'sent', calls: [flex, text] })
    expect(await go([500])).toEqual({ result: 'failed', calls: [flex] }) // may have arrived: retried later with the same key
    expect(await go([200], null)).toEqual({ result: 'sent', calls: [text] })
    expect(await go([200], { tone: 'warn', label: '', title: '' })).toEqual({ result: 'sent', calls: [text] })
  })

  it('refuses links that leave the app, and shows no button without a site address', () => {
    for (const path of ['https://evil.example', '//evil.example', 'admin']) expect(cardInput.safeParse({ ...CARD, open: { label: 'x', path } }).success).toBe(false)
    expect(flexCard(CARD, null)).not.toHaveProperty('footer')
  })
})
