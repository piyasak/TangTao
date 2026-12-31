import { Box, ChevronRight, Flame, MapPin, RotateCcw, Scale } from 'lucide-react'
import Link from 'next/link'
import { z } from 'zod'
import { MapPreview } from '@/components/map'
import { MenuPhoto } from '@/components/menu-photo'
import { DishArt, Grill } from '@/components/dish'
import { Badge, buttonStyle, Card, Empty, Money, Notice, Row } from '@/components/ui'
import { BANGKOK, byRange, kmTh, mapsLink, metresBetween, pinOf } from '@/domain/geo'
import { CATEGORY_TH, SECTION_TH, SECTIONS } from '@/domain/labels'
import { formatBaht } from '@/domain/money'
import { dateTimeTh, dayTh, timeTh } from '@/domain/time'
import { cn } from '@/lib/cn'
import { config } from '@/server/config'
import { getDb } from '@/server/db'
import { now, readAs } from '@/server/page'
import { lastContact, lastMeal } from '@/server/services/orders'
import { getActor, readNear } from '@/server/session'
import { searchCatalog, type SetOption, storePage } from '@/server/services/catalog'
import { ShopControls } from './controls'
import { Near } from './near'

export const metadata = { title: 'เลือกชุดอาหาร' }
const params = z.object({
  area: z.string().max(40).optional().catch(undefined), cat: z.enum(['grill', 'shabu', 'jaew']).optional().catch(undefined), people: z.coerce.number().int().min(1).max(12).catch(4),
  budget: z.coerce.number().int().min(1).max(100_000).optional().catch(undefined), mode: z.enum(['delivery', 'pickup']).catch('delivery'), stove: z.enum(['1', '0']).catch('1'),
  slot: z.iso.datetime().optional().catch(undefined), set: z.uuid().optional().catch(undefined), store: z.string().regex(/^[a-z0-9-]+$/).optional().catch(undefined), link: z.string().optional().catch(undefined),
})
const WHY = { sold_out: 'รอบนี้เต็ม', no_stove: 'เตารอบนี้หมด', no_slot: 'ร้านไม่เปิดรอบนี้', no_delivery: 'ร้านนี้รับเองเท่านั้น', no_pickup: 'ร้านนี้ส่งเท่านั้น', too_far: 'ไกลเกินระยะส่งของร้าน' }

export default async function Shop({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const raw = params.parse(await searchParams)
  // Never offer a stove the checkout would refuse.
  const lendStove = config().payments.depositEnabled
  const p = { ...raw, stove: lendStove ? raw.stove : '0' as const }
  const db = await getDb()
  const [actor, at, chosen] = [await getActor(), await now(), await readNear()]
  const near = chosen ?? (actor ? (await readAs(actor, tx => lastContact(tx, actor.id))).pin : null)
  const c = await db.tx(tx => searchCatalog(tx, { area: p.area, category: p.cat, people: p.people, budgetSatang: p.budget ? p.budget * 100 : null, fulfillment: p.mode, stove: p.stove === '1', slotAt: p.slot, menuId: p.set, branchSlug: p.store, near }))
  const url = (o: SetOption, slotId: string) => `/checkout?${new URLSearchParams({ branch: o.branchId, menu: o.menuId, slot: slotId, people: String(p.people), mode: p.mode, stove: p.stove })}`
  // The table keeps everything chosen here, so ordering from it is the same order.
  const table = (o: SetOption) => `/table?${new URLSearchParams({ store: o.branchSlug, set: o.menuId, people: String(p.people), mode: p.mode, stove: p.stove, ...(p.slot ? { slot: p.slot } : {}) })}`
  const meal = actor && !p.set && !p.store ? await readAs(actor, tx => lastMeal(tx, actor.id)) : null
  const mealStove = lendStove && !!meal?.stove
  const same = meal ? (await db.tx(tx => searchCatalog(tx, { area: meal.area, people: meal.diners ?? p.people, budgetSatang: null, fulfillment: meal.fulfillment, stove: mealStove, menuId: meal.menu_id }))).options[0] : undefined
  const next = same && (same.unavailable ? same.nextSlot : { id: same.slotId!, at: same.slotAt! })
  const within = c.options.filter(o => !o.unavailable && !o.overBudget)
  const again = meal?.extras as { id: string; qty: number; price: number }[] | null | undefined ?? []
  // A shared link shows what was shared; everything else is grouped by distance as soon as we know where to measure from.
  const groups = near && !p.set && !p.store ? byRange(c.options) : null
  const best = (groups ? groups.flatMap(g => g.items) : c.options).find(o => !o.unavailable && !o.overBudget)
  const query = (more: Record<string, string>) => `/shop?${new URLSearchParams({ people: String(p.people), mode: p.mode, stove: p.stove, ...(p.slot ? { slot: p.slot } : {}), ...(p.budget ? { budget: String(p.budget) } : {}), ...more })}`
  const perHead = within.flatMap(o => o.perPersonSatang ?? [])
  const from = perHead.length ? { by: 'คน', satang: Math.min(...perHead) } : within.length ? { by: 'ชุด', satang: Math.min(...within.map(o => o.unitSatang)) } : null
  const store = p.store ? await db.tx(tx => storePage(tx, p.store!)) : null
  // One card per restaurant, in the order its best set earned.
  const stores = (items: SetOption[]) => [...new Set(items.map(o => o.branchId))].map(id => { const sets = items.filter(o => o.branchId === id); return <Store key={id} sets={sets} best={best} stove={p.stove === '1'} url={url} table={table} page={query({ store: sets[0]!.branchSlug })} pickup={query({ mode: 'pickup' })} /> })
  const card = (o: SetOption) => <Option key={o.menuId} o={o} first={o === best} people={p.people} stove={p.stove === '1'} url={url} table={table} pickup={query({ mode: 'pickup', ...(p.store ? { store: p.store } : {}) })} />
  const hero = !store && (
    <div className="flex items-center gap-1">
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-1 text-label text-[#fff1c7]"><MapPin aria-hidden className="size-4" />{!c.area ? 'ยังไม่มีพื้นที่ให้บริการ' : groups && !p.area ? 'ร้านใกล้คุณ' : c.area.name_th}</p>
        <h1 className="mt-1 text-[1.75rem] font-bold leading-[2.6rem]">วันนี้ตั้งเตากันกี่คนดี?</h1>
        <p className="mt-1 text-[#fff1c7]">{p.mode === 'delivery' ? 'ส่งถึงบ้าน' : 'ไปรับที่ร้าน'}{lendStove && ' มีเตาให้ยืม'}{from !== null && <> <span className="whitespace-nowrap">เริ่ม{from.by}ละ <Money satang={from.satang} className="font-semibold text-white" /></span></>}</p>
      </div>
      <Grill className="-mr-2 w-[42%] max-w-48 shrink-0" />
    </div>
  )
  return (
    <main id="main" className="mx-auto grid max-w-[1080px] gap-4 p-4 pb-10 lg:grid-cols-[400px_1fr] lg:items-start lg:gap-8">
      <div className="min-w-0 space-y-4 lg:sticky lg:top-4">
        {store && <StoreHead store={store} distanceM={near && store.pin ? metresBetween(near, store.pin) : null} back={query({})} />}
        <ShopControls hero={hero} near={!!near} lendStove={lendStove} value={{ area: near ? p.area ?? '' : c.area?.slug ?? '', cat: p.cat ?? '', people: p.people, budget: p.budget ? String(p.budget) : '', mode: p.mode, stove: p.stove === '1', slot: c.slotAt ?? '', set: p.set ?? '', store: p.store ?? '' }} areas={c.areas} times={c.times.map(t => ({ value: t, day: dayTh(t, at), time: timeTh(t) }))} />
        {meal && same && next && <Card className="border-herb"><h2 className="flex items-center gap-2 text-[1.1875rem] font-semibold"><RotateCcw aria-hidden className="size-5 text-herb" />สั่งเหมือนครั้งก่อน</h2>
          <p>{same.menuName} · {meal.sets ? `${meal.sets} ชุด` : `${meal.diners} คน`} · {meal.fulfillment === 'delivery' ? 'ส่งที่เดิม' : 'รับเอง'}{mealStove && ' · ยืมเตา'}{again.length > 0 && ` · สั่งแยก ${again.length} อย่าง`}</p><p className="text-muted">รอบ {dayTh(next.at, at)} {timeTh(next.at)}</p>
          <Link className={cn(buttonStyle({ tone: 'herb', full: true }), 'mt-3')} href={`/checkout?${new URLSearchParams({ branch: same.branchId, menu: same.menuId, slot: next.id, people: String(meal.diners ?? p.people), ...(meal.sets ? { sets: String(meal.sets) } : {}), mode: meal.fulfillment, stove: mealStove ? '1' : '0', ...(again.length ? { extra: again.map(x => `${x.id}:${x.qty}`).join(',') } : {}) })}`}>สั่งเหมือนเดิม <Money satang={same.totalSatang + (Math.max(1, meal.sets ?? 1) - 1) * same.unitSatang + again.reduce((n, x) => n + x.qty * x.price, 0)} /></Link></Card>}
      </div>
      <div className="min-w-0 space-y-4">
        {!p.set && !p.store && c.options.length > 0 && <Near from={chosen ? 'chosen' : near ? 'last' : null} start={pinOf(c.area) ?? BANGKOK} />}
        {groups && c.options.length > 0 && <nav aria-label="ระยะจากคุณ" className="grid grid-cols-4 gap-2">{groups.filter(g => g.key !== 'unknown').map(g => g.items.length ? <a key={g.key} href={`#${g.key}`} className="flex min-h-14 flex-col items-center justify-center rounded-xl border border-herb bg-white px-1 text-center text-label font-semibold leading-5 text-herb">{g.label}<span className="font-normal">{new Set(g.items.map(o => o.branchId)).size} ร้าน</span></a> : <span key={g.key} className="flex min-h-14 flex-col items-center justify-center rounded-xl border border-line px-1 text-center text-label leading-5 text-muted">{g.label}<span>ไม่มี</span></span>)}</nav>}
        {p.link === 'expired' && <Notice tone="warn">ลิงก์แนะนำนี้ใช้ไม่ได้แล้ว เลือกชุดจากรายการได้เลย</Notice>}
        {(p.set || (p.store && !store)) && <p className="flex flex-wrap items-center justify-between gap-2">กำลังดูเฉพาะชุดที่แชร์มา<Link className={buttonStyle({})} href="/shop">ดูทุกร้าน</Link></p>}
        {c.options.length > 0 && !within.length && <Notice tone="warn" title={p.budget ? `ยังไม่มีชุดที่ว่างในงบ ${formatBaht(p.budget * 100)}` : 'ยังไม่มีชุดที่ว่างในรอบนี้'}>ลองลดจำนวนคน รับเอง หรือเลือกรอบถัดไป</Notice>}
        {!c.options.length && <Empty title="ยังไม่มีร้านเปิดในตัวเลือกนี้">ลองเปลี่ยนประเภทอาหารหรือพื้นที่</Empty>}
        {groups ? groups.filter(g => g.items.length).map(g => <div key={g.key} role="group" aria-labelledby={g.key} className="space-y-4"><h2 id={g.key} className="flex scroll-mt-4 items-center gap-2 pt-2 text-[1.1875rem] font-semibold"><MapPin aria-hidden className="size-5 text-chili" />{g.label}<span className="text-label font-normal text-muted">{new Set(g.items.map(o => o.branchId)).size} ร้าน</span></h2>{stores(g.items)}</div>) : p.set || p.store ? c.options.map(card) : stores(c.options)}
        {store && store.items.length > 0 && <Card aria-labelledby="extras"><h2 id="extras" className="text-[1.1875rem] font-semibold">สั่งแยกเพิ่มได้</h2><p className="text-label text-muted">เลือกชุดก่อน แล้วเพิ่มจำนวนในหน้าถัดไป</p>
          {SECTIONS.map(s => [s, store.items.filter(i => i.section === s)] as const).filter(([, l]) => l.length).map(([s, l]) => <div key={s} className="mt-3"><h3 className="text-label font-medium text-muted">{SECTION_TH[s]}</h3><ul>{l.map(i => <li key={i.id} className="flex items-center gap-3 py-1.5">{i.photo && <MenuPhoto photo={i.photo} name={i.name} small />}<span className="min-w-0 flex-1">{i.name}</span><Money satang={i.priceSatang} /></li>)}</ul></div>)}</Card>}
      </div>
    </main>
  )
}

const away = (m: number | null) => m === null ? '' : ` · ห่าง ${kmTh(Math.max(m, 100))}`
function StoreHead({ store, distanceM, back }: { store: NonNullable<Awaited<ReturnType<typeof storePage>>>; distanceM: number | null; back: string }) {
  return (
    <Card className="space-y-2"><Link href={back} className="inline-flex min-h-12 items-center underline underline-offset-4">← ดูทุกร้าน</Link>
      <h1 className="text-[1.5rem] font-bold">{store.name}</h1>
      <p className="text-muted">{[store.delivery && `ส่งถึงบ้าน ${store.feeSatang ? formatBaht(store.feeSatang) : 'ฟรี'} ไม่เกิน ${kmTh(store.radiusM)}`, store.pickup && 'รับเองได้'].filter(Boolean).join(' · ')}{away(distanceM)}</p>
      {store.pin && <><MapPreview pin={store.pin} label={`ที่ตั้ง ${store.name}`} className="h-36" /><a className={buttonStyle({ full: true })} href={mapsLink(store.pin)} target="_blank" rel="noopener noreferrer">เปิดใน Google Maps</a></>}</Card>
  )
}
/** One restaurant with its sets as short rows. Why it cannot be ordered is always about the restaurant's round, so it is said once. */
function Store({ sets, best, stove, url, table, page, pickup }: { sets: SetOption[]; best?: SetOption; stove: boolean; url: (o: SetOption, slotId: string) => string; table: (o: SetOption) => string; page: string; pickup: string }) {
  const b = sets[0]!, shown = sets.slice(0, 3), more = sets.length - shown.length
  return (
    <Card className={cn(sets.includes(best!) && 'border-chili')}>
      <h3 className="text-[1.1875rem] font-semibold"><Link href={page} className="flex min-h-12 items-center justify-between gap-2">{b.branchName}<ChevronRight aria-hidden className="size-5 shrink-0 text-muted" /></Link></h3>
      <p className="text-muted">{[...new Set(sets.map(o => CATEGORY_TH[o.category]))].join(' · ')}{away(b.distanceM)}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">{b.unavailable ? <Badge tone="bad">{WHY[b.unavailable]}</Badge> : <><Badge tone="good">ว่าง {b.slotsLeft} คิว</Badge>{stove && <Badge tone="info" icon={Flame}>เตาว่าง {b.freeStoves}</Badge>}</>}</div>
      <ul className="mt-2 divide-y divide-dashed divide-line">{shown.map(o => { const slot = o.unavailable ? o.nextSlot?.id : o.slotId; return (
        <li key={o.menuId} data-menu={o.menuId} className="py-3">
          <div className="flex items-center gap-3">{o.photo ? <MenuPhoto photo={o.photo} name={o.menuName} small className="size-24" /> : <DishArt category={o.category} className="size-24 shrink-0" />}<div className="min-w-0 flex-1"><h4 className="font-semibold">{o.menuName}</h4><p className="text-label text-muted">เนื้อ {o.grams.toLocaleString('en-US')} กรัม{o.per === 'set' ? 'ทั้งชุด' : 'ต่อคน'}</p><p><Money satang={o.perPersonSatang ?? o.unitSatang} className="text-[1.1875rem] font-semibold text-chili" /> {o.per === 'set' ? 'ต่อชุด' : 'ต่อคน'}</p>{o.overBudget && <Badge tone="warn">เกินงบที่ตั้งไว้</Badge>}</div></div>
          <p className="mt-2 text-label text-muted">ยอดชำระ <Money satang={o.totalSatang} />{o.depositSatang > 0 && <> รวมมัดจำ <Money satang={o.depositSatang} /></>}</p>
          {slot && <div className="mt-2 grid grid-cols-2 gap-2"><SeeTable o={o} href={table(o)} />
            <Link className={buttonStyle({ tone: o === best ? 'chili' : 'plain' })} href={url(o, slot)} aria-label={o.unavailable ? undefined : `เลือกชุดนี้ ${o.menuName} ${o.branchName}`}>{o.unavailable ? `เลือกรอบ ${dateTimeTh(o.nextSlot!.at)}` : 'เลือกชุดนี้'}</Link></div>}
        </li>) })}</ul>
      {b.unavailable === 'too_far' && b.pickup && <Link className={cn(buttonStyle({ full: true }), 'mb-2')} href={pickup}>ไปรับเองที่ร้าน</Link>}
      {b.unavailable && b.unavailable !== 'too_far' && !b.nextSlot && <p className="mb-2 text-muted">ยังไม่มีรอบว่าง</p>}
      <Link href={page} className="flex min-h-12 items-center justify-center font-semibold text-herb underline underline-offset-4">{['ดูร้านนี้', more > 0 && `อีก ${more} ชุด`, b.extras > 0 && `สั่งแยกได้ ${b.extras} อย่าง`].filter(Boolean).join(' · ')}</Link>
    </Card>
  )
}
const SeeTable = ({ o, href, className }: { o: SetOption; href: string; className?: string }) => <Link prefetch={false} className={cn(buttonStyle({}), 'px-2', className)} href={href} aria-label={`ดูโต๊ะ 3 มิติ ${o.menuName} ${o.branchName}`}><Box aria-hidden className="size-5 shrink-0" />ดูโต๊ะ 3 มิติ</Link>
function Option({ o, first, people, stove, url, table, pickup }: { pickup: string; table: (o: SetOption) => string; o: SetOption; first?: boolean; people: number; stove: boolean; url: (o: SetOption, slotId: string) => string }) {
  return (
    <Card data-menu={o.menuId} className={cn(first && !o.unavailable && 'border-chili')}>
      {o.photo && <MenuPhoto photo={o.photo} name={o.menuName} className="mb-3" />}
      <div className="flex flex-wrap items-center gap-2">
        {o.unavailable ? <Badge tone="bad">{WHY[o.unavailable]}</Badge> : <Badge tone="good">ว่าง {o.slotsLeft} คิว</Badge>}
        {o.overBudget && <Badge tone="warn">เกินงบที่ตั้งไว้</Badge>}
        {stove && !o.unavailable && <Badge tone="info" icon={Flame}>เตาว่าง {o.freeStoves}</Badge>}
      </div>
      <h3 className="mt-2 text-[1.1875rem] font-semibold">{o.menuName}</h3>
      <p className="text-muted">{o.branchName} · {CATEGORY_TH[o.category]}{away(o.distanceM)}</p>
      <p className="mt-1 text-label">{o.description}</p>
      <p className="mt-1 flex items-center gap-1.5 text-label text-muted"><Scale aria-hidden className="size-4" />{o.per === 'set' ? <>เนื้อทั้งชุด {o.grams.toLocaleString('en-US')} กรัม</> : <>เนื้อรวม {(o.grams * people).toLocaleString('en-US')} กรัม ({o.grams} ต่อคน)</>}</p>
      {o.extras > 0 && <p className="text-label text-muted">สั่งแยกเพิ่มได้อีก {o.extras} อย่าง</p>}
      <div className="mt-3 flex items-end justify-between gap-3 border-t border-dashed border-line pt-3">{o.per === 'set' ? <span>ราคาต่อชุด<span className="block text-label text-muted">กินกี่คนก็ราคาเดียว</span></span> : <span>เฉลี่ยต่อคน<span className="block text-label text-muted">รวมค่าส่ง ไม่รวมมัดจำ</span></span>}<Money satang={o.perPersonSatang ?? o.unitSatang} className="text-total font-semibold text-chili" /></div>
      <dl className="text-label"><Row label={`อาหาร ${o.per === 'set' ? '1 ชุด' : `${people} คน`} รวมค่าส่ง`}><Money satang={o.mealSatang} /></Row><Row label={stove ? 'มัดจำเตา ได้คืน' : 'ไม่ยืมเตา'}><Money satang={o.depositSatang} /></Row><Row label="ยอดชำระ" strong><Money satang={o.totalSatang} /></Row></dl>
      {stove && o.returnDue && <p className="text-label text-muted">คืนเตาภายใน {dateTimeTh(o.returnDue)}</p>}
      {o.unavailable
        ? o.unavailable === 'too_far' ? o.pickup && <Link className={cn(buttonStyle({ full: true }), 'mt-3')} href={pickup}>ไปรับเองที่ร้าน</Link> : o.nextSlot ? <Link className={cn(buttonStyle({ full: true }), 'mt-3')} href={url(o, o.nextSlot.id)}>เลือกรอบ {dateTimeTh(o.nextSlot.at)}</Link> : <button type="button" disabled className={cn(buttonStyle({ full: true }), 'mt-3')}>ยังไม่มีรอบว่าง</button>
        : <Link className={cn(buttonStyle({ tone: first ? 'chili' : 'plain', full: true }), 'mt-3')} href={url(o, o.slotId!)} aria-label={`เลือกชุดนี้ ${o.menuName} ${o.branchName}`}>เลือกชุดนี้</Link>}
      {(!o.unavailable || (o.unavailable !== 'too_far' && o.nextSlot)) && <SeeTable o={o} href={table(o)} className="mt-2 w-full" />}
    </Card>
  )
}
