import { type APIRequestContext, expect, type Page, test as base } from '@playwright/test'
import { B, LINE_FOUNDER, M, MENU, P } from '../src/server/demo/fixtures'
import { ORIGIN } from './ports'
export { B, LINE_FOUNDER, M, MENU, P }
export { ORIGIN }
/** A blank map, so tests never depend on, or load, the public map service. */
const BLANK_MAP = { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#e8efe4' } }] }
export const test = base.extend({
  baseURL: async ({}, provide) => { await provide(ORIGIN) },
  context: async ({ context }, provide) => { if (!process.env.SHOTS) await context.route('https://tiles.openfreemap.org/**', r => r.fulfill({ json: BLANK_MAP })); await provide(context) },
})
export { expect }
export const WIDTHS = [360, 390, 768, 1440] as const
const post = (r: APIRequestContext, data: unknown) => r.post('/api/demo', { data, headers: { origin: ORIGIN }, timeout: 30_000 })
export async function login(page: Page, persona: string) { const r = await post(page.request, { action: 'login', persona }); expect(r.status(), await r.text()).toBe(200) }
export async function reset(page: Page) { expect((await post(page.request, { action: 'reset' })).status()).toBe(200) }
/** Moves the demo clock, which also runs whatever was scheduled in between. */
export async function advance(page: Page, minutes: number) { expect((await post(page.request, { action: 'advance', minutes })).status()).toBe(200) }
/** A real, tiny PNG for stove evidence. */
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
export const PAGES: Record<string, string[]> = {
  customer: ['/shop', '/orders', '/table'], merchant: ['/merchant', '/merchant/setup', '/merchant/money'], agency: ['/agency'], affiliate: ['/affiliate'],
  founder: ['/admin', '/admin/approvals', '/admin/grok', '/admin/orders', '/admin/stores', '/admin/finance', '/admin/jobs', '/admin/audit'],
}
export async function stepUp(page: Page) {
  const box = page.getByRole('dialog', { name: 'ยืนยันตัวตนอีกครั้ง' })
  await box.getByLabel('รหัสยืนยัน').fill('246810')
  await box.getByRole('button', { name: 'ยืนยัน', exact: true }).click()
  await expect(box).toBeHidden()
}
/** Orders one set through the real screens and pays with the simulated provider. Returns the order URL. */
export async function buy(page: Page, set: string, opts: { people?: number; pickup?: boolean; stove?: boolean } = {}) {
  const u = new URLSearchParams({ people: String(opts.people ?? 4), mode: opts.pickup ? 'pickup' : 'delivery', stove: opts.stove === false ? '0' : '1' })
  await page.goto(`/shop?${u}`)
  await page.locator('article, li, section').filter({ has: page.getByRole('heading', { name: set, exact: true }) }).last().getByRole('link', { name: 'เลือกชุดนี้' }).click()
  await page.waitForURL('**/checkout?*')
  // Both demo customers have ordered before, so their phone and pin are already filled in.
  await expect(page.getByText('0800000000')).toBeVisible()
  if (!opts.pickup) await expect(page.getByRole('button', { name: 'เปลี่ยนจุดส่ง' })).toBeVisible()
}
export async function pay(page: Page) {
  await page.waitForURL('**/pay/demo/*')
  await page.getByRole('button', { name: 'จำลองว่าจ่ายสำเร็จ' }).click()
  await page.waitForURL('**/orders/*')
  await expect(page.locator('main').getByText(/TT\d+/).first()).toBeVisible() // the address changes before the page has loaded
}
