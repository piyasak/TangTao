import AxeBuilder from '@axe-core/playwright'
import type { Page } from '@playwright/test'
import { expect, test, login, PAGES, reset, WIDTHS } from './helpers'

test.beforeEach(async ({ page }) => reset(page))
test.slow()
async function check(page: Page, path: string) {
  const errors: string[] = []
  page.removeAllListeners('pageerror'); page.on('pageerror', e => errors.push(e.message))
  const r = await page.goto(path)
  expect(r!.status(), path).toBe(200)
  await expect(page.locator('main h1, main h2').first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${path} scrolls sideways`).toBeLessThanOrEqual(0)
  // Controls must be at least 48px tall; checkboxes and radios count their label. Inline links in text are exempt.
  const small = await page.evaluate(() => [...document.querySelectorAll('button, select, input, textarea, nav a, main a')].flatMap(el => {
    const t = el.matches('[type=checkbox],[type=radio]') ? el.closest('label') ?? el : el
    const b = t.getBoundingClientRect()
    if (!b.width || !b.height || getComputedStyle(t).display === 'inline') return []
    return b.height < 47.5 || b.width < 40 ? [`${el.tagName} "${(el.textContent || el.getAttribute('aria-label') || el.getAttribute('name') || '').slice(0, 40)}" ${Math.round(b.width)}x${Math.round(b.height)}`] : []
  }))
  expect(small, `${path} has small targets`).toEqual([])
  const axe = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(axe.violations.map(v => `${v.id}: ${v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' | ')}`), path).toEqual([])
  expect(errors, path).toEqual([])
}
for (const width of WIDTHS) for (const [role, paths] of Object.entries(PAGES)) {
  test(`T09 ${role} at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 700 ? 800 : 900 })
    await login(page, role)
    for (const p of paths) await check(page, p)
    if (role === 'founder') {
      const href = await page.goto('/admin').then(() => page.locator('main ul a').first().getAttribute('href'))
      await check(page, href!)
      await page.goto('/admin/orders'); await check(page, (await page.locator('main ul a').first().getAttribute('href'))!)
    }
    if (role === 'customer') { await page.goto('/orders'); await check(page, (await page.locator('main ul a').first().getAttribute('href'))!); await page.goto('/shop'); await page.getByRole('link', { name: 'เลือกชุดนี้' }).first().click(); await page.waitForURL('**/checkout?*'); await check(page, page.url()) }
  })
}
for (const width of WIDTHS) test(`T09 entry pages at ${width}px`, async ({ page }) => { await page.setViewportSize({ width, height: 800 }); for (const p of ['/demo', '/shop', '/shop?store=krua-lomwong', '/login']) await check(page, p) })
