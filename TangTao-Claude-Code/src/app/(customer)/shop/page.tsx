import { Flame, MapPin, RotateCcw, Scale } from 'lucide-react'
import Link from 'next/link'
import { z } from 'zod'
import { MenuPhoto } from '@/components/menu-photo'
import { Badge, Bowl, buttonStyle, Card, Empty, Money, Notice, Row } from '@/components/ui'
import { CATEGORY_TH } from '@/domain/labels'
import { formatBaht } from '@/domain/money'
import { dateTimeTh, dayTh, timeTh } from '@/domain/time'
import { cn } from '@/lib/cn'
import { config } from '@/server/config'
import { getDb } from '@/server/db'
import { now, readAs } from '@/server/page'
import { lastMeal } from '@/server/services/orders'
import { getActor } from '@/server/session'
import { searchCatalog, type SetOption } from '@/server/services/catalog'
import { ShopControls } from './controls'

export const metadata = { title: 'เลือกชุดอาหาร' }
const params = z.object({
  area: z.string().max(40).optional().catch(undefined), cat: z.enum(['grill', 'shabu', 'jaew']).optional().catch(undefined), people: z.coerce.number().int().min(1).max(12).catch(4),
  budget: z.coerce.number().int().min(1).max(100_000).optional().catch(undefined), mode: z.enum(['delivery', 'pickup']).catch('delivery'), stove: z.enum(['1', '0']).catch('1'),
  slot: z.iso.datetime().optional().catch(undefined), set: z.uuid().optional().catch(undefined), store: z.string().regex(/^[a-z0-9-]+$/).optional().catch(undefined), link: z.string().optional().catch(undefined),
})
const WHY = { sold_out: 'รอบนี้เต็ม', no_stove: 'เตารอบนี้หมด', no_slot: 'ร้านไม่เปิดรอบนี้', no_delivery: 'ร้านนี้รับเองเท่านั้น', no_pickup: 'ร้านนี้ส่งเท่านั้น' }

export default async function Shop({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const raw = params.parse(await searchParams)
  // Never offer a stove the checkout would refuse.
  const lendStove = config().payments.depositEnabled
  const p = { ...raw, stove: lendStove ? raw.stove : '0' as const }
  const db = await getDb()
  const c = await db.tx(tx => searchCatalog(tx, { area: p.area, category: p.cat, people: p.people, budgetSatang: p.budget ? p.budget * 100 : null, fulfillment: p.mode, stove: p.stove === '1', slotAt: p.slot, menuId: p.set, branchSlug: p.store }))
  const url = (o: SetOption, slotId: string) => `/checkout?${new URLSearchParams({ branch: o.branchId, menu: o.menuId, slot: slotId, people: String(p.people), mode: p.mode, stove: p.stove })}`
  const [actor, at] = [await getActor(), await now()]
  const meal = actor && !p.set && !p.store ? await readAs(actor, tx => lastMeal(tx, actor.id)) : null
  const mealStove = lendStove && !!meal?.stove
  const same = meal ? (await db.tx(tx => searchCatalog(tx, { area: meal.area, people: meal.diners, budgetSatang: null, fulfillment: meal.fulfillment, stove: mealStove, menuId: meal.menu_id }))).options[0] : undefined
  const next = same && (same.unavailable ? same.nextSlot : { id: same.slotId!, at: same.slotAt! })
  const within = c.options.filter(o => !o.unavailable && !o.overBudget)
  const again = meal?.extras as { id: string; qty: number; price: number }[] | null | undefined ?? []
  const [best, ...rest] = c.options
  return (
    <main id="main" className="mx-auto grid max-w-[1080px] gap-4 p-4 pb-10 lg:grid-cols-[400px_1fr] lg:items-start lg:gap-8">
      <div className="min-w-0 space-y-4 lg:sticky lg:top-4">
        <section className="relative overflow-hidden rounded-[20px] bg-chili px-4 py-6 text-white">
          <Bowl className="absolute -right-3 top-1/2 w-[38%] max-w-44 -translate-y-1/2" />
          <p className="flex items-center gap-1 text-label text-[#fff1c7]"><MapPin aria-hidden className="size-4" />{c.area?.name_th ?? 'ยังไม่มีพื้นที่ให้บริการ'}</p>
          <h1 className="mt-1 max-w-[62%] text-[1.75rem] font-bold leading-[2.6rem]">วันนี้ตั้งเตากันกี่คนดี?</h1>
        </section>
        {meal && same && next && <Card className="border-herb"><h2 className="flex items-center gap-2 text-[1.1875rem] font-semibold"><RotateCcw aria-hidden className="size-5 text-herb" />สั่งเหมือนครั้งก่อน</h2>
          <p>{same.menuName} · {meal.diners} คน · {meal.fulfillment === 'delivery' ? 'ส่งที่เดิม' : 'รับเอง'}{mealStove && ' · ยืมเตา'}{again.length > 0 && ` · สั่งแยก ${again.length} อย่าง`}</p><p className="text-muted">รอบ {dayTh(next.at, at)} {timeTh(next.at)}</p>
          <Link className={cn(buttonStyle({ tone: 'herb', full: true }), 'mt-3')} href={`/checkout?${new URLSearchParams({ branch: same.branchId, menu: same.menuId, slot: next.id, people: String(meal.diners), mode: meal.fulfillment, stove: mealStove ? '1' : '0', ...(again.length ? { extra: again.map(x => `${x.id}:${x.qty}`).join(',') } : {}) })}`}>สั่งเหมือนเดิม <Money satang={same.totalSatang + again.reduce((n, x) => n + x.qty * x.price, 0)} /></Link></Card>}
        <ShopControls key={JSON.stringify(p)} lendStove={lendStove} value={{ area: c.area?.slug ?? '', cat: p.cat ?? '', people: p.people, budget: p.budget ? String(p.budget) : '', mode: p.mode, stove: p.stove === '1', slot: c.slotAt ?? '', set: p.set ?? '', store: p.store ?? '' }} areas={c.areas} times={c.times.map(t => ({ value: t, day: dayTh(t, at), time: timeTh(t) }))} />
      </div>
      <div className="min-w-0 space-y-4">
        {p.link === 'expired' && <Notice tone="warn">ลิงก์แนะนำนี้ใช้ไม่ได้แล้ว เลือกชุดจากรายการได้เลย</Notice>}
        {(p.set || p.store) && <p className="flex flex-wrap items-center justify-between gap-2">กำลังดูเฉพาะชุดที่แชร์มา<Link className={buttonStyle({})} href="/shop">ดูทุกร้าน</Link></p>}
        {c.options.length > 0 && !within.length && <Notice tone="warn" title={p.budget ? `ยังไม่มีชุดที่ว่างในงบ ${formatBaht(p.budget * 100)}` : 'ยังไม่มีชุดที่ว่างในรอบนี้'}>ลองลดจำนวนคน รับเอง หรือเลือกรอบถัดไป</Notice>}
        {!c.options.length && <Empty title="ยังไม่มีร้านเปิดในตัวเลือกนี้">ลองเปลี่ยนประเภทอาหารหรือพื้นที่</Empty>}
        {best && <Option o={best} first people={p.people} stove={p.stove === '1'} url={url} />}
        {rest.map(o => <Option key={o.menuId} o={o} people={p.people} stove={p.stove === '1'} url={url} />)}
      </div>
    </main>
  )
}

function Option({ o, first, people, stove, url }: { o: SetOption; first?: boolean; people: number; stove: boolean; url: (o: SetOption, slotId: string) => string }) {
  return (
    <Card data-menu={o.menuId} className={cn(first && !o.unavailable && 'border-chili')}>
      {o.photo && <MenuPhoto photo={o.photo} name={o.menuName} className="mb-3" />}
      <div className="flex flex-wrap items-center gap-2">
        {o.unavailable ? <Badge tone="bad">{WHY[o.unavailable]}</Badge> : <Badge tone="good">ว่าง {o.slotsLeft} คิว</Badge>}
        {o.overBudget && <Badge tone="warn">เกินงบที่ตั้งไว้</Badge>}
        {stove && !o.unavailable && <Badge tone="info" icon={Flame}>เตาว่าง {o.freeStoves}</Badge>}
      </div>
      <h2 className="mt-2 text-[1.1875rem] font-semibold">{o.menuName}</h2>
      <p className="text-muted">{o.branchName} · {CATEGORY_TH[o.category]}</p>
      <p className="mt-1 text-label">{o.description}</p>
      <p className="mt-1 flex items-center gap-1.5 text-label text-muted"><Scale aria-hidden className="size-4" />เนื้อรวม {(o.gramsPerPerson * people).toLocaleString('en-US')} กรัม ({o.gramsPerPerson} ต่อคน)</p>
      {o.extras > 0 && <p className="text-label text-muted">สั่งแยกเพิ่มได้อีก {o.extras} อย่าง</p>}
      <div className="mt-3 flex items-end justify-between gap-3 border-t border-dashed border-line pt-3"><span>เฉลี่ยต่อคน<span className="block text-label text-muted">รวมค่าส่ง ไม่รวมมัดจำ</span></span><Money satang={o.perPersonSatang} className="text-total font-semibold text-chili" /></div>
      <dl className="text-label"><Row label={`อาหาร ${people} คน รวมค่าส่ง`}><Money satang={o.mealSatang} /></Row><Row label={stove ? 'มัดจำเตา ได้คืน' : 'ไม่ยืมเตา'}><Money satang={o.depositSatang} /></Row><Row label="ยอดชำระ" strong><Money satang={o.totalSatang} /></Row></dl>
      {stove && o.returnDue && <p className="text-label text-muted">คืนเตาภายใน {dateTimeTh(o.returnDue)}</p>}
      {o.unavailable
        ? o.nextSlot ? <Link className={cn(buttonStyle({ full: true }), 'mt-3')} href={url(o, o.nextSlot.id)}>เลือกรอบ {dateTimeTh(o.nextSlot.at)}</Link> : <button type="button" disabled className={cn(buttonStyle({ full: true }), 'mt-3')}>ยังไม่มีรอบว่าง</button>
        : <Link className={cn(buttonStyle({ tone: first ? 'chili' : 'plain', full: true }), 'mt-3')} href={url(o, o.slotId!)} aria-label={`เลือกชุดนี้ ${o.menuName} ${o.branchName}`}>เลือกชุดนี้</Link>}
    </Card>
  )
}
