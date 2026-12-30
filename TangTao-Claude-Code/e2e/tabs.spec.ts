import { expect, test, login, reset } from './helpers'

test.beforeEach(({ page }) => reset(page))
test('on a phone the founder’s menu is at the bottom, reaches every page and never covers a button', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await login(page, 'founder'); await page.goto('/admin')
  const nav = page.getByRole('navigation', { name: 'เมนูงาน' }) // one menu at a time, never both
  await expect(nav).toHaveCount(1); await expect(nav.getByRole('link', { name: /^งาน/ })).toHaveAttribute('aria-current', 'page')
  await nav.getByRole('link', { name: 'อนุมัติ' }).click(); await page.waitForURL('**/admin/approvals')
  const more = nav.getByText('เพิ่มเติม')
  await more.click(); await page.keyboard.press('Escape'); await expect(nav.getByRole('link', { name: 'การเงิน' })).toBeHidden()
  await more.click(); await nav.getByRole('link', { name: 'การเงิน' }).click(); await page.waitForURL('**/admin/finance')
  await expect(nav.getByRole('link', { name: 'ประวัติ' })).toBeHidden()
  await page.goto('/admin'); const last = page.locator('main button').last(); await expect(last).toBeVisible()
  await expect.poll(async () => { // the end of the page can always be scrolled clear of the bar
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    const [b, bar] = [await last.boundingBox(), await nav.boundingBox()]
    return b!.y + b!.height <= bar!.y
  }).toBe(true)
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(nav).toHaveCount(1); await expect(nav.getByRole('link')).toHaveCount(8)
})
