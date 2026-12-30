import type { Browser, Page } from '@playwright/test'
import { expect, test, buy, login, pay, reset } from './helpers'
test.beforeEach(async ({ page }) => reset(page))
test.use({ viewport: { width: 390, height: 844 } })
const SET = 'หมูกระทะชุดพร้อมล้อมวง'
const submit = (p: Page) => p.locator('form').getByRole('button', { name: /ยืนยันและไปชำระ|เลือกจุดส่งก่อน/ })
async function openCheckout(page: Page) {
  await page.goto('/shop?stove=0')
  await page.locator('section').filter({ has: page.getByRole('heading', { name: SET, exact: true }) }).last().getByRole('link', { name: 'เลือกชุดนี้' }).click()
  await page.waitForURL('**/checkout?*')
}
const at = async (browser: Browser, latitude: number, longitude: number) => { const c = await browser.newContext({ viewport: { width: 390, height: 844 }, geolocation: { latitude, longitude }, permissions: ['geolocation'] }); await c.route('https://tiles.openfreemap.org/**', r => r.fulfill({ json: { version: 8, sources: {}, layers: [] } })); return c }

test('first order: the phone number is the only thing typed; second order: nothing is', async ({ browser }) => {
  const c = await at(browser, 13.98, 100.62); const page = await c.newPage()
  await login(page, 'affiliate') // has never ordered
  await openCheckout(page)
  await page.getByLabel('เบอร์โทร').fill('0811112222')
  await submit(page).click() // no pin yet, so the map opens instead of an error
  const map = page.getByRole('dialog', { name: 'ปักหมุดจุดส่ง' })
  await expect(map.getByRole('button', { name: 'เลื่อนแผนที่เพื่อเลือกจุด' })).toBeDisabled()
  await map.getByRole('button', { name: 'ใช้ตำแหน่งของฉันตอนนี้' }).click()
  await map.getByRole('button', { name: 'ส่งตรงนี้' }).click()
  await expect(map).toBeHidden()
  await page.getByText('ป้อมยาม', { exact: true }).click()
  await submit(page).click(); await pay(page)
  await expect(page.getByText('ป้อมยาม')).toBeVisible()
  await expect(page.getByRole('link', { name: 'เปิดจุดส่งใน Google Maps' })).toHaveAttribute('href', /13\.98%2C100\.62/)

  await page.goto('/shop')
  await page.getByRole('link', { name: /สั่งเหมือนเดิม/ }).click(); await page.waitForURL('**/checkout?*')
  await expect(page.getByText('0811112222')).toBeVisible()
  await expect(page.locator('form input:not([type=radio]):not([type=checkbox]), form textarea')).toHaveCount(0)
  await submit(page).click(); await pay(page)
  await expect(page.getByText('รอร้านรับออเดอร์').first()).toBeVisible()
  await c.close()
})
test('a pin beyond the store’s range cannot be chosen', async ({ browser }) => {
  const c = await at(browser, 13.7563, 100.5018); const page = await c.newPage()
  await login(page, 'affiliate'); await openCheckout(page)
  await page.getByRole('button', { name: 'ปักหมุดจุดส่งบนแผนที่' }).click()
  await page.getByRole('button', { name: 'ใช้ตำแหน่งของฉันตอนนี้' }).click()
  await expect(page.getByText(/ร้านส่งไม่เกิน 10 กม\./)).toBeVisible()
  await expect(page.getByRole('button', { name: 'ส่งตรงนี้' })).toBeDisabled()
  await c.close()
})
test('location refused: the map still works by hand, with the keyboard too', async ({ page }) => {
  await login(page, 'affiliate'); await openCheckout(page)
  await page.getByRole('button', { name: 'ปักหมุดจุดส่งบนแผนที่' }).click()
  await page.getByRole('button', { name: 'ใช้ตำแหน่งของฉันตอนนี้' }).click()
  await expect(page.getByText(/เลื่อนแผนที่เองได้เลย/)).toBeVisible()
  await page.locator('.maplibregl-canvas').last().focus(); await page.keyboard.press('ArrowUp')
  await page.getByRole('button', { name: 'ส่งตรงนี้' }).click()
  await expect(page.getByRole('button', { name: 'เปลี่ยนจุดส่ง' })).toBeVisible()
})
test('the map’s worker really starts: only the worker asks for street tiles', async ({ page, context }) => {
  let tiles = 0
  await context.route('https://tiles.openfreemap.org/**', r => {
    if (r.request().url().endsWith('.pbf')) { tiles++; return r.fulfill({ status: 204 }) }
    return r.fulfill({ json: { version: 8, sources: { s: { type: 'vector', tiles: ['https://tiles.openfreemap.org/t/{z}/{x}/{y}.pbf'], maxzoom: 14 } }, layers: [{ id: 'roads', type: 'line', source: 's', 'source-layer': 'transportation' }] } })
  })
  await login(page, 'customer'); await buy(page, SET)
  await expect.poll(() => tiles).toBeGreaterThan(0)
})
test('no map at all: a written address gets the order through', async ({ page }) => {
  await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null })
  await login(page, 'affiliate'); await openCheckout(page)
  await page.getByLabel('เบอร์โทร').fill('0811112222')
  await page.getByRole('button', { name: 'ปักหมุดจุดส่งบนแผนที่' }).click()
  await page.getByLabel('ที่อยู่หรือจุดสังเกต').fill('99/9 หมู่บ้านสมมติ', { timeout: 15_000 })
  await submit(page).click(); await pay(page)
  await expect(page.getByText('99/9 หมู่บ้านสมมติ')).toBeVisible()
})
test('the store hands an order to an outside rider and the customer can follow it', async ({ page }) => {
  await login(page, 'customer'); await buy(page, SET, { stove: false }); await submit(page).click(); await pay(page)
  const url = new URL(page.url()).pathname, code = (await page.locator('main').innerText()).match(/TT\d+/)![0]
  await login(page, 'merchant'); await page.goto('/merchant')
  const card = page.locator(`[data-order=${code}]`)
  await card.getByRole('button', { name: 'รับออเดอร์' }).click()
  await card.getByRole('button', { name: 'เลือกวิธีส่ง' }).click()
  const box = page.getByRole('dialog')
  await box.getByText('Lalamove', { exact: true }).click()
  await expect(box.getByRole('link', { name: 'เปิด Lalamove' })).toHaveAttribute('href', /^https:\/\/web\.lalamove\.com\/\?location=TH&pickup=.+&dropoff=13\.9782%2C100\.6251$/)
  await box.getByLabel(/ลิงก์ติดตาม/).fill('https://lalamove.com.evil.example/x')
  await box.getByRole('button', { name: 'บันทึกว่าส่งกับ Lalamove' }).click()
  await expect(box.getByRole('alert')).toContainText('ลิงก์ติดตามต้องเป็นลิงก์จากบริษัทส่งที่เลือก')
  await box.getByLabel(/ลิงก์ติดตาม/).fill('https://share.lalamove.com/abc')
  await box.getByRole('button', { name: 'บันทึกว่าส่งกับ Lalamove' }).click()
  await expect(box).toBeHidden(); await expect(card.getByText('Lalamove')).toBeVisible()
  await login(page, 'customer'); await page.goto(url)
  await expect(page.getByRole('heading', { name: 'ส่งโดย Lalamove' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'ติดตามไรเดอร์' })).toHaveAttribute('href', 'https://share.lalamove.com/abc')
})
