import { expect, test, buy, login, pay, reset } from './helpers'
test.beforeEach(async ({ page }) => reset(page))
test.use({ viewport: { width: 390, height: 844 } })

test('a new order rings, shows what to cook on the card, and goes quiet once accepted', async ({ page, context }) => {
  await login(page, 'customer'); await buy(page, 'หมูกระทะชุดพร้อมล้อมวง', { stove: false })
  await page.getByText('โทรเมื่อถึง', { exact: true }).click()
  await page.locator('form').getByRole('button', { name: /ยืนยันและไปชำระ/ }).click(); await pay(page)
  await expect(page.getByText('รอร้านรับออเดอร์').first()).toBeVisible()
  const code = (await page.locator('main').innerText()).match(/TT\d+/)![0]
  await context.addInitScript(() => { const w = window as unknown as { rings: number }; w.rings = 0; const start = OscillatorNode.prototype.start; OscillatorNode.prototype.start = function (t) { w.rings++; return start.call(this, t) } })
  await login(page, 'merchant'); await page.goto('/merchant')
  const rings = () => page.evaluate(() => (window as unknown as { rings: number }).rings)
  const card = page.locator(`[data-order=${code}]`)
  await expect(card.getByText('หมูกระทะชุดพร้อมล้อมวง')).toBeVisible(); await expect(card.getByText('โทรเมื่อถึง')).toBeVisible(); await expect(card.getByText(/เหลือเวลารับ/)).toBeVisible()
  await expect.poll(() => page.title()).toBe('(1) ออเดอร์ใหม่')
  expect(await rings()).toBe(0)
  await page.getByRole('button', { name: 'เปิดเสียงเตือนออเดอร์ใหม่' }).click()
  await expect(page.getByText(/เสียงเตือนเปิดอยู่/)).toBeVisible()
  const first = await rings(); expect(first).toBeGreaterThan(0)
  await expect.poll(rings, { timeout: 9000 }).toBeGreaterThan(first) // keeps ringing until answered
  await card.getByRole('button', { name: 'รับออเดอร์', exact: true }).click()
  await expect(card.getByRole('button', { name: 'เริ่มเตรียม' })).toBeVisible()
  const quiet = await rings(); await page.waitForTimeout(6500); expect(await rings()).toBe(quiet)
})
test('sold out is one tap: the set leaves the shop and comes back', async ({ page }) => {
  const shows = async (n: number) => { await login(page, 'customer'); await page.goto('/shop'); await expect(page.getByRole('heading', { name: 'หมูกระทะซีฟู้ด' })).toHaveCount(n) }
  await shows(1)
  await login(page, 'merchant'); await page.goto('/merchant/setup')
  await page.getByRole('button', { name: 'หมูกระทะซีฟู้ด ของหมด' }).click(); await expect(page.getByRole('button', { name: 'หมูกระทะซีฟู้ด ขายต่อ' })).toBeVisible()
  await shows(0)
  await login(page, 'merchant'); await page.goto('/merchant/setup')
  await page.getByRole('button', { name: 'หมูกระทะซีฟู้ด ขายต่อ' }).click(); await expect(page.getByRole('button', { name: 'หมูกระทะซีฟู้ด ของหมด' })).toBeVisible()
  await shows(1)
})
test('a week of rounds is opened by tapping only', async ({ page }) => {
  await login(page, 'merchant3'); await page.goto('/merchant/setup')
  await page.getByRole('button', { name: 'เลือกทั้ง 7 วัน' }).click()
  await page.getByText('17.00', { exact: true }).click()
  await page.getByRole('button', { name: 'เพิ่ม จำนวนต่อรอบ' }).click()
  await page.getByRole('button', { name: /^เพิ่มรอบ \(14 รอบ\)/ }).click()
  await expect(page.getByText(/เพิ่มแล้ว 1[234] รอบ/)).toBeVisible()
  await expect(page.getByText('9', { exact: true }).first()).toBeVisible()
})
test('a large phone photo is made smaller and accepted; damage is described by tapping', async ({ page }) => {
  await login(page, 'merchant'); await page.goto('/merchant')
  await page.locator('[data-order=TT107]').getByRole('button', { name: 'ตรวจสภาพเตา' }).click()
  const big = Buffer.from(await page.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 1900; c.height = 1400; const x = c.getContext('2d')!, d = x.createImageData(1900, 1400)
    for (let i = 0; i < d.data.length; i++) d.data[i] = i % 4 === 3 ? 255 : Math.random() * 256
    x.putImageData(d, 0, 0); return c.toDataURL('image/png').split(',')[1]!
  }), 'base64')
  expect(big.length).toBeGreaterThan(5 * 1024 * 1024)
  await page.getByLabel('รูปหลักฐาน').setInputFiles({ name: 'stove.png', mimeType: 'image/png', buffer: big })
  await expect(page.getByText(/แนบแล้ว/)).toBeVisible()
  await page.getByRole('radio', { name: /ชำรุด/ }).check(); await page.getByText('ขาเตาหัก', { exact: true }).click()
  await page.getByRole('button', { name: 'เปิดข้อพิพาท' }).click()
  await expect(page.getByText('พักมัดจำไว้ รอผู้ดูแลตัดสิน')).toBeVisible()
})
test('à la carte: the store adds an item by tapping, a customer orders it with a set, and it repeats next time', async ({ page }) => {
  await login(page, 'merchant'); await page.goto('/merchant/setup')
  await page.getByRole('button', { name: 'เพิ่มรายการ' }).click()
  const box = page.getByRole('dialog')
  await expect(box.getByText('สามชั้นสไลซ์', { exact: true })).toHaveCount(0) // already on the menu
  await box.getByText('หมูหมัก', { exact: true }).click(); await box.getByText('฿59', { exact: true }).click()
  await expect(box.getByRole('button', { name: 'ใส่รูปก่อนเพิ่ม' })).toBeDisabled()
  await box.getByRole('button', { name: 'ให้ AI สร้างรูป' }).click(); await expect(box.getByRole('img', { name: /ภาพจาก AI/ })).toBeVisible()
  await box.getByRole('button', { name: 'เพิ่มและเปิดขาย' }).click()
  await expect(box.getByText(/เพิ่ม “หมูหมัก” แล้ว/)).toBeVisible()
  await page.keyboard.press('Escape'); await expect(page.getByRole('button', { name: 'แก้ไข หมูหมัก' })).toBeVisible()

  await login(page, 'customer'); await buy(page, 'หมูกระทะชุดพร้อมล้อมวง', { stove: false })
  await expect(page.getByRole('img', { name: /หมูหมัก.*ภาพจาก AI/ })).toBeVisible() // customers are told
  await page.getByRole('button', { name: 'เพิ่ม หมูหมัก' }).click(); await page.getByRole('button', { name: 'เพิ่ม หมูหมัก' }).click()
  await expect(page.getByText('หมูหมัก × 2')).toBeVisible(); await expect(page.getByText('฿844').first()).toBeVisible()
  await page.locator('form').getByRole('button', { name: /ยืนยันและไปชำระ ฿844/ }).click(); await pay(page)
  await expect(page.getByText('หมูหมัก × 2')).toBeVisible()
  await page.goto('/shop'); await page.getByRole('link', { name: /สั่งเหมือนเดิม.*844/ }).click()
  await expect(page.getByText('หมูหมัก × 2')).toBeVisible()
  await login(page, 'merchant'); await page.goto('/merchant'); await expect(page.getByText('หมูหมัก', { exact: true })).toBeVisible()
})
test('AI helper: it writes from a name, improves the store’s own photo, and the old photo can come back', async ({ page }) => {
  await login(page, 'merchant'); await page.goto('/merchant/setup'); await page.getByRole('button', { name: 'เพิ่มชุด' }).click()
  const box = page.getByRole('dialog')
  await expect(box.getByRole('button', { name: 'ให้ AI ช่วยเขียนเมนู' })).toBeDisabled()
  await box.getByLabel('ชื่อเมนู').fill('ชาบูหมูล้วน'); await box.getByRole('button', { name: 'ให้ AI ช่วยเขียนเมนู' }).click()
  await expect(box.getByLabel(/รายละเอียด/)).not.toHaveValue(''); await expect(box.getByRole('radio', { name: 'ชาบู', exact: true })).toBeChecked()
  const shot = Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; return c.toDataURL('image/png').split(',')[1]! }), 'base64')
  await box.getByLabel('รูปเมนู').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: shot })
  await box.getByRole('button', { name: 'ให้ AI ปรับรูปให้สวย' }).click(); await expect(box.getByRole('img', { name: /ปรับภาพด้วย AI/ })).toBeVisible()
  await box.getByRole('button', { name: 'กลับไปใช้รูปก่อนหน้า' }).click(); await expect(box.getByRole('img', { name: 'ชาบูหมูล้วน', exact: true })).toBeVisible()
  await page.keyboard.press('Escape'); await expect(page.getByText('ชาบูหมูล้วน')).toHaveCount(0) // nothing is saved until the store saves
})
