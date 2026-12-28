// Regenerates docs/screenshots from the demo data: `npm run shots`. Not part of the test run.
import { buy, expect, login, PNG, reset, test } from './helpers'
const SIZE = { phone: { width: 390, height: 844 }, desk: { width: 1440, height: 900 } }
for (const [name, viewport] of Object.entries(SIZE)) test.describe(name, () => {
  test.use({ viewport, deviceScaleFactor: 2, reducedMotion: 'reduce' })
  test(`all roles on ${name}`, async ({ page }) => {
    test.setTimeout(120_000)
    await reset(page)
    const shot = async (f: string, full = true) => { await page.evaluate(() => document.fonts.ready); await page.screenshot({ path: `docs/screenshots/${name}-${f}.png`, fullPage: full, animations: 'disabled' }) }
    await page.goto('/demo'); await shot('00-roles')
    await login(page, 'customer'); await page.goto('/shop'); await shot('01-customer-shop', name === 'desk')
    await buy(page, 'หมูกระทะชุดพร้อมล้อมวง'); await expect(page.getByText('฿1,026').first()).toBeVisible(); await shot('02-customer-checkout')
    await page.goto('/orders'); await page.getByRole('link', { name: /TT105/ }).click(); await page.waitForURL('**/orders/*'); await expect(page.getByText('#TT105', { exact: false }).first()).toBeVisible(); await shot('03-customer-order')
    await login(page, 'merchant'); await page.goto('/merchant'); await shot('04-merchant-queue')
    await page.locator('[data-order=TT107]').getByRole('button', { name: 'ตรวจสภาพเตา' }).click(); await page.getByLabel('รูปหลักฐาน').setInputFiles({ name: 's.png', mimeType: 'image/png', buffer: PNG }); await expect(page.getByText(/แนบแล้ว/)).toBeVisible(); await shot('05-merchant-inspect', false)
    await page.goto('/merchant/setup'); await shot('06-merchant-setup')
    await login(page, 'agency'); await page.goto('/agency'); await shot('07-agency')
    await login(page, 'affiliate'); await page.goto('/affiliate'); await shot('08-affiliate')
    await login(page, 'founder'); await page.goto('/admin'); await shot('09-founder-inbox')
    await page.getByRole('link', { name: /TT108/ }).click(); await expect(page.getByText('ส่วนต่างเท่ามัดจำพอดี')).toBeVisible(); await shot('10-founder-case')
    await page.goto('/admin/grok'); await page.getByRole('textbox', { name: 'ข้อความ', exact: true }).fill('คืนเงิน TT105 ค่าอาหาร 50'); await page.getByRole('button', { name: 'ส่งข้อความ' }).click()
    const link = page.getByRole('link', { name: 'เปิดข้อเสนอเพื่อตรวจ' }); await expect(link).toBeVisible(); await shot('11-founder-grok')
    await link.click(); await expect(page.getByRole('button', { name: 'อนุมัติข้อเสนอนี้' })).toBeVisible(); await shot('12-founder-approval')
    await page.goto('/admin/finance'); await shot('13-founder-finance'); await page.goto('/admin/jobs'); await shot('14-founder-jobs')
  })
})
