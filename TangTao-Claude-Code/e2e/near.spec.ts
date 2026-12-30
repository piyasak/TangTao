import { expect, test, login, reset } from './helpers'
test.beforeEach(async ({ page }) => reset(page))
const HOME = { latitude: 13.98, longitude: 100.62 }
test.describe('with location', () => {
  test.use({ viewport: { width: 390, height: 844 }, geolocation: HOME, permissions: ['geolocation'] })
  test('a visitor taps once and sees stores in groups by distance, nearest first', async ({ page, context }) => {
    await page.goto('/shop'); await expect(page.getByRole('heading', { name: 'ร้านไหนใกล้คุณ?' })).toBeVisible()
    await page.getByRole('button', { name: 'ใช้ตำแหน่งของฉัน' }).click()
    await expect(page.getByRole('group', { name: /ไม่เกิน 1 กม\./ }).getByText(/^ชาบู · ห่าง 0\.1 กม\./)).toBeVisible()
    await expect(page.getByRole('group', { name: /1–2 กม\./ }).getByText(/^หมูกระทะ · ห่าง 1 กม\./)).toBeVisible()
    await expect(page.getByRole('group', { name: /2–5 กม\./ }).getByRole('heading', { name: 'แจ่วฮ้อนลุงหนวด' })).toBeVisible()
    await expect(page.getByRole('navigation', { name: 'ระยะจากคุณ' }).getByText('เกิน 5 กม.')).toContainText('ไม่มี')
    expect(page.url()).not.toMatch(/13\.98|100\.62/) // a shared link never says where someone is
    expect((await context.cookies()).find(c => c.name === 'tt_near')).toMatchObject({ httpOnly: true })
    await page.reload(); await expect(page.getByText('วัดจากจุดที่คุณเลือก')).toBeVisible()
    await page.getByRole('button', { name: 'เปลี่ยน' }).click(); await page.getByText('รับเอง', { exact: true }).click(); await page.waitForURL(/mode=pickup/)
    await expect(page.getByRole('button', { name: 'ย่อ' })).toBeVisible() // the panel stays open while choosing
  })
  test('far away: grouped as over 5 km, and pickup is offered instead of a refused delivery', async ({ page, context }) => {
    await context.setGeolocation({ latitude: 13.7563, longitude: 100.5018 })
    await page.goto('/shop'); await page.getByRole('button', { name: 'ใช้ตำแหน่งของฉัน' }).click()
    const far = page.getByRole('group', { name: /เกิน 5 กม\./ }); await expect(far.getByText('ไกลเกินระยะส่งของร้าน').first()).toBeVisible()
    await far.getByRole('link', { name: 'ไปรับเองที่ร้าน' }).first().click(); await page.waitForURL(/mode=pickup/)
    await expect(page.getByRole('link', { name: /เลือกชุดนี้/ }).first()).toBeVisible()
  })
})
test('a returning customer is grouped from the last delivery without a tap; signing out forgets a chosen place', async ({ page, context }) => {
  await login(page, 'customer'); await page.goto('/shop'); await expect(page.getByText('วัดจากที่ส่งครั้งก่อน')).toBeVisible()
  await expect(page.getByRole('group', { name: /1–2 กม\./ })).toBeVisible()
  await page.getByRole('button', { name: 'ตรงนี้' }).click(); await expect(page.getByText(/เลือกบนแผนที่แทนได้/)).toBeVisible() // refused
  await page.getByRole('button', { name: 'แผนที่' }).click(); await page.locator('.maplibregl-canvas').last().focus(); await page.keyboard.press('ArrowUp')
  await page.getByRole('button', { name: 'ดูร้านใกล้ตรงนี้' }).click(); await expect(page.getByText('วัดจากจุดที่คุณเลือก')).toBeVisible()
  await page.getByRole('button', { name: 'ออกจากระบบ' }).click(); await expect(page.getByRole('heading', { name: 'ร้านไหนใกล้คุณ?' })).toBeVisible()
  await expect.poll(async () => (await context.cookies()).some(c => c.name === 'tt_near')).toBe(false)
})
test('one card per restaurant leads to its page, and a set there keeps the choices already made', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await login(page, 'customer'); await page.goto('/shop?people=3&stove=0')
  await expect(page.getByRole('heading', { name: 'ครัวล้อมวง' })).toHaveCount(1); await expect(page.getByRole('heading', { name: 'หมูกระทะซีฟู้ด' })).toBeVisible()
  await page.getByRole('link', { name: 'ครัวล้อมวง', exact: true }).click(); await page.waitForURL(/store=krua-lomwong/)
  await expect(page.getByRole('heading', { level: 1, name: 'ครัวล้อมวง' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'เปิดใน Google Maps' })).toHaveAttribute('href', /13\.989/)
  await expect(page.getByRole('heading', { name: 'สั่งแยกเพิ่มได้' })).toBeVisible(); await expect(page.getByRole('heading', { name: 'แจ่วฮ้อนเครื่องแน่น' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'เลือกชุดนี้' }).first()).toHaveAttribute('href', /people=3/)
  await page.getByRole('link', { name: '← ดูทุกร้าน' }).click(); await expect(page.getByRole('heading', { name: 'แจ่วฮ้อนลุงหนวด' })).toBeVisible(); expect(page.url()).toContain('people=3')
})

test('first screen: a new visitor sees the food, a real starting price and the first restaurant without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/shop')
  const h1 = page.getByRole('heading', { level: 1, name: 'วันนี้ตั้งเตากันกี่คนดี?' }); await expect(h1).toBeInViewport()
  const from = async () => Number((await page.getByText(/^เริ่มคนละ/).innerText()).replace(/[^\d.]/g, ''))
  const cheapest = async () => Math.min(...(await page.locator('[data-menu]').getByText(/ต่อคน$/).allInnerTexts()).filter(t => t.includes('฿')).map(t => Number(t.replace(/[^\d.]/g, ''))))
  expect(await from()).toBe(await cheapest())
  await expect(page.getByRole('heading', { level: 3 }).first()).toBeInViewport()
  await page.getByRole('button', { name: 'ลดจำนวนคน' }).click(); await page.waitForURL(/people=3/)
  await expect.poll(async () => (await from()) === (await cheapest())).toBe(true)
})
