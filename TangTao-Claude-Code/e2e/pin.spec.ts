import { devices, type Page } from '@playwright/test'
import { expect, test, login, reset } from './helpers'
const { viewport, userAgent, deviceScaleFactor, isMobile, hasTouch } = devices['Pixel 5']
test.use({ viewport, userAgent, deviceScaleFactor, isMobile, hasTouch })
test.beforeEach(async ({ page, context }) => { await context.route('https://tiles.openfreemap.org/**', r => r.fulfill({ json: { version: 8, sources: {}, layers: [] } })); await reset(page) })
/** A real finger, not a mouse. */
async function finger(page: Page, from: [number, number], to: [number, number]) {
  const cdp = await page.context().newCDPSession(page)
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: [number, number]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [{ x: p[0], y: p[1] }] : [] })
  await send('touchStart', from)
  for (let i = 1; i <= 8; i++) await send('touchMove', [from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8])
  return () => send('touchEnd')
}
/** Opens the picker, makes one gesture, confirms, and returns the place that was sent. */
async function choose(page: Page, gesture: (centre: [number, number], pin: () => Promise<[number, number]>) => Promise<void>) {
  await page.goto('/shop'); await page.getByRole('button', { name: /^(เลือกบน)?แผนที่$/ }).tap()
  const canvas = page.locator('.maplibregl-canvas').last(); await expect(canvas).toBeVisible(); await expect(page.getByRole('button', { name: 'แตะแผนที่เพื่อเลือกจุด' })).toBeDisabled()
  const b = (await canvas.boundingBox())!
  const pin = async (): Promise<[number, number]> => { const p = (await page.getByTestId('pin').boundingBox())!; return [p.x + p.width / 2, p.y + p.height] }
  await gesture([b.x + b.width / 2, b.y + b.height / 2], pin)
  const sent = page.waitForRequest('**/api/near')
  await page.getByRole('button', { name: 'ดูร้านใกล้ตรงนี้' }).tap()
  return (await sent).postDataJSON().pin as { lat: number; lng: number }
}
const START = { lat: 13.989, lng: 100.6177 }
const PX = 360 / (512 * 2 ** 14) // degrees of longitude in one pixel at the picker's first zoom
test('tapping the map puts the pin on that spot', async ({ page }) => {
  const p = await choose(page, ([x, y]) => page.touchscreen.tap(x + 80, y + 60))
  expect(p.lng).toBeCloseTo(START.lng + 80 * PX, 4); expect(p.lat).toBeLessThan(START.lat)
})
test('dragging the pin follows the finger and lands where it is dropped', async ({ page }) => {
  const p = await choose(page, async ([x, y], pin) => {
    const lift = await finger(page, [x, y - 20], [x - 90, y - 100])
    await expect.poll(async () => (await pin())[0]).toBeCloseTo(x - 90, 0)
    await lift(); await expect.poll(async () => (await pin())[0]).toBeCloseTo(x, 0) // the map settles under it
  })
  expect(p.lng).toBeCloseTo(START.lng - 90 * PX, 4); expect(p.lat).toBeGreaterThan(START.lat)
})
test('moving the map still works, and moves the place the other way', async ({ page }) => {
  const p = await choose(page, async ([x, y]) => { const lift = await finger(page, [x - 60, y + 80], [x - 130, y + 80]); await lift(); await expect(page.getByRole('button', { name: 'ดูร้านใกล้ตรงนี้' })).toBeEnabled(); await page.waitForTimeout(800) })
  expect(p.lng).toBeGreaterThan(START.lng + 30 * PX)
})
test('a store moves its pin from the small map, and is told to save', async ({ page }) => {
  await login(page, 'merchant'); await page.goto('/merchant/setup')
  const form = page.locator('form').filter({ has: page.getByLabel('ชื่อร้าน') })
  if (!await form.isVisible()) await page.locator('details').filter({ has: page.getByLabel('ชื่อร้าน') }).locator('summary').first().tap()
  await page.getByTestId('move-pin').tap()
  const b = (await page.getByRole('dialog').locator('.maplibregl-canvas').boundingBox())!
  await page.touchscreen.tap(b.x + b.width / 2 + 50, b.y + b.height / 2 + 50)
  await page.getByRole('button', { name: 'ร้านอยู่ตรงนี้' }).tap()
  await expect(page.getByText(/ย้ายหมุดแล้ว กดบันทึก/)).toBeVisible()
  await form.getByRole('button', { name: 'บันทึก' }).click(); await expect(page.getByText(/ย้ายหมุดแล้ว กดบันทึก/)).toBeHidden()
})
