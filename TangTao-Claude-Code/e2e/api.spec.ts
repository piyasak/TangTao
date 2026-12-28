import { createHmac, randomUUID } from 'node:crypto'
import { type APIRequestContext } from '@playwright/test'
import { DEMO_CRON_SECRET, DEMO_LINE_SECRET } from '../src/server/config'
import { expect, test, B, LINE_FOUNDER, login, ORIGIN, reset } from './helpers'
test.beforeEach(async ({ page }) => reset(page))
const send = (r: APIRequestContext, url: string, data: unknown, headers: Record<string, string> = {}) => r.post(url, { data, headers: { origin: ORIGIN, ...headers } })

test('T06 pages and APIs refuse the wrong role and hide other people’s orders', async ({ page }) => {
  await login(page, 'customer'); await page.goto('/orders')
  const mine = (await page.getByRole('link', { name: /TT105/ }).getAttribute('href'))!
  await login(page, 'customer2')
  // The shell streams first, so a missing page may answer 200; what matters is that nothing of the order is in it.
  const other = await (await page.request.get(mine)).text(); expect(other).not.toContain('TT105'); expect(other).toContain('noindex')
  expect((await send(page.request, `/api${mine}/transition`, { version: 1, action: 'cancel' })).status()).toBe(404)
  for (const p of ['/admin', '/merchant', '/agency', '/affiliate']) { await page.goto(p); await page.waitForURL('**/forbidden') }
  for (const [u, b] of [['/api/admin/settings', { action: 'stop', reason: 'ลอง' }], ['/api/ops/chat', { text: 'สรุปเมื่อวาน' }], ['/api/admin/reconcile', {}], [`/api/merchant/${B.lomwong}/config`, { action: 'submit' }]] as const) expect([403, 404]).toContain((await send(page.request, u, b)).status())
  await login(page, 'merchant2')
  expect([403, 404]).toContain((await send(page.request, `/api/merchant/${B.lomwong}/config`, { action: 'submit' })).status())
  expect([403, 404]).toContain((await send(page.request, `/api${mine}/return`, { action: 'receive' })).status())
})
test('signed out requests and cross-site posts are refused', async ({ page, request }) => {
  expect((await send(request, '/api/ops/chat', { text: 'สรุป' })).status()).toBe(401)
  await login(page, 'founder')
  expect((await page.request.post('/api/admin/settings', { data: { action: 'stop', reason: 'ข้ามเว็บ' }, headers: { origin: 'https://evil.example' } })).status()).toBe(403)
  expect((await page.request.post('/api/admin/settings', { data: { action: 'stop', reason: 'ไม่มีต้นทาง' } })).status()).toBe(403)
})
test('demo role switching is only served on this machine', async ({ request }) => {
  expect((await request.post('/api/demo', { data: { action: 'login', persona: 'founder' }, headers: { host: 'tangtao.example', origin: 'http://tangtao.example' } })).status()).toBe(404)
})
test('webhooks and scheduled endpoints need their secret', async ({ request }) => {
  const body = JSON.stringify({ destination: 'x', events: [{ type: 'message', timestamp: 1, webhookEventId: randomUUID(), source: { type: 'user', userId: LINE_FOUNDER }, message: { type: 'text', id: '1', text: 'สรุปเมื่อวาน' } }] })
  const line = (sig: string) => request.post('/api/webhooks/line', { data: body, headers: { 'content-type': 'application/json', 'x-line-signature': sig } })
  expect((await line('bad')).ok()).toBe(false)
  const good = createHmac('sha256', DEMO_LINE_SECRET).update(body).digest('base64')
  expect(await (await line(good)).json()).toEqual({ received: 1, accepted: 1 })
  expect(await (await line(good)).json()).toEqual({ received: 1, accepted: 0 })
  expect((await request.post('/api/webhooks/stripe', { data: '{}', headers: { 'stripe-signature': 't=1,v1=bad' } })).status()).toBe(400)
  for (const u of ['/api/jobs/tick', '/api/reports/daily']) {
    const call = (h: Record<string, string>) => u.endsWith('tick') ? request.post(u, { headers: h }) : request.get(u, { headers: h })
    expect((await call({})).status(), u).toBe(401)
    expect((await call({ authorization: `Bearer ${DEMO_CRON_SECRET}` })).status(), u).toBe(200)
  }
})
test('POST /api/quotes and /api/orders follow the contract and never trust a client price', async ({ page }) => {
  await login(page, 'customer'); await page.goto('/shop')
  const slotId = await page.getByLabel('รอบเวลา').inputValue()
  const href = new URL((await page.getByRole('link', { name: 'เลือกชุดนี้' }).first().getAttribute('href'))!, ORIGIN)
  const slot = href.searchParams.get('slot') ?? slotId
  const quote = { branchId: href.searchParams.get('branch'), slotId: slot, items: [{ menuId: href.searchParams.get('menu'), qty: 4 }], stove: false, fulfillment: 'delivery' }
  const ok = await send(page.request, '/api/quotes', quote); expect(ok.status(), await ok.text()).toBe(201)
  const q = await ok.json(); expect(Object.keys(q)).toEqual(expect.arrayContaining(['quoteId', 'breakdown', 'expiresAt', 'snapshot']))
  expect((await send(page.request, '/api/quotes', { ...quote, totalSatang: 1 })).status()).toBe(400)
  const order = { quoteId: q.quoteId, contact: { name: 'ทดลอง', phone: '0800000000', address: '99/9' } }
  expect((await send(page.request, '/api/orders', order)).status(), 'idempotency key is required').toBe(400)
  const key = randomUUID()
  const [a, b] = await Promise.all([1, 2].map(() => send(page.request, '/api/orders', order, { 'idempotency-key': key })))
  const [x, y] = [await a!.json(), await b!.json()]
  expect(x.orderId).toBeTruthy(); expect(y.orderId).toBe(x.orderId); expect(x.holdUntil).toBeTruthy()
})
