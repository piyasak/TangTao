import Link from 'next/link'
import { z } from 'zod'
import { buttonStyle, Empty, PageTitle } from '@/components/ui'
import { BANGKOK, pinOf } from '@/domain/geo'
import { type Section } from '@/domain/labels'
import { dayTh, timeTh } from '@/domain/time'
import { config } from '@/server/config'
import { getDb } from '@/server/db'
import { now, pageActor, readAs } from '@/server/page'
import { upcomingSlots } from '@/server/services/catalog'
import { lastContact } from '@/server/services/orders'
import { readNear } from '@/server/session'
import { CheckoutForm } from './form'

export const metadata = { title: 'ตรวจสอบรายการ' }
const params = z.object({ branch: z.uuid(), menu: z.uuid(), slot: z.uuid(), people: z.coerce.number().int().min(1).max(12), sets: z.coerce.number().int().min(1).max(12).catch(1), mode: z.enum(['delivery', 'pickup']), stove: z.enum(['0', '1']), extra: z.string().max(2000).optional().catch(undefined) })
export default async function Checkout({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const raw = await searchParams
  const actor = await pageActor(null, `/checkout?${new URLSearchParams(raw)}`)
  const p = params.safeParse(raw)
  const at = await now()
  const data = p.success ? await (await getDb()).tx(async tx => {
    const menu = await tx.maybe('select m.name, m.price_per, b.name as branch, b.phone, b.delivery_enabled, b.pickup_enabled, b.lat, b.lng, b.delivery_radius_m, a.lat as area_lat, a.lng as area_lng from menus m join branches b on b.id = m.branch_id join areas a on a.id = b.area_id where m.id = $1 and b.id = $2 and m.active and m.kind = \'set\'', [p.data.menu, p.data.branch])
    if (!menu) return null
    const addons = await tx.q<{ id: string; name: string; price_satang: number; section: Section; photo_id: string | null; photo_ai: 'made' | 'improved' | null }>(`select m.id, m.name, m.price_satang, m.section, m.photo_id, p.ai as photo_ai from menus m left join menu_photos p on p.id = m.photo_id where m.branch_id = $1 and m.kind = 'addon' and m.active order by price_satang, name`, [p.data.branch])
    return { menu, addons, slots: await upcomingSlots(tx, [p.data.branch], at) }
  }) : null
  if (!p.success || !data) return <main id="main" className="mx-auto max-w-[530px] space-y-4 p-4"><Empty title="ไม่พบชุดที่เลือก">ร้านอาจปิดขายชุดนี้แล้ว</Empty><Link href="/shop" className={buttonStyle({ tone: 'chili', full: true })}>เลือกชุดใหม่</Link></main>
  const saved = await readAs(actor, tx => lastContact(tx, actor.id))
  const lendStove = config().payments.depositEnabled
  // Only items this store still sells; anything else in the link is dropped.
  const extras = Object.fromEntries((p.data.extra ?? '').split(',').map(x => x.split(':')).flatMap(([id, n]) => { const q = Number(n); return data.addons.some(a => a.id === id) && Number.isInteger(q) && q >= 1 ? [[id!, Math.min(q, 20)]] : [] }))
  const back = `/shop?${new URLSearchParams({ people: String(p.data.people), mode: p.data.mode, stove: p.data.stove })}`
  return (
    <main id="main" className="mx-auto max-w-[530px] p-4 pb-10">
      <Link href={back} className="inline-flex min-h-12 items-center underline underline-offset-4">← แก้ไขชุดอาหาร</Link>
      <PageTitle title="ตรวจสอบรายการ">{data.menu.branch} · โทร {data.menu.phone}</PageTitle>
      <CheckoutForm menuName={data.menu.name} unit={data.menu.price_per === 'set' ? 'ชุด' : 'คน'} near={await readNear()} initial={{ branchId: p.data.branch, menuId: p.data.menu, slotId: p.data.slot, count: data.menu.price_per === 'set' ? p.data.sets : p.data.people, stove: lendStove && p.data.stove === '1', mode: p.data.mode }} extras={extras} modes={{ delivery: data.menu.delivery_enabled, pickup: data.menu.pickup_enabled }}
        addons={data.addons.map(a => ({ id: a.id, name: a.name, price: a.price_satang, section: a.section, photo: a.photo_id ? { id: a.photo_id, ai: a.photo_ai } : null }))} slots={data.slots.map(s => ({ value: s.id, day: dayTh(s.starts_at, at), time: timeTh(s.starts_at), full: s.left < 1 }))}
        saved={{ ...saved, name: saved.name ?? actor.name }} draftKey={actor.id} lendStove={lendStove} methods={config().payments.methods}
        shop={{ pin: pinOf(data.menu), center: pinOf({ lat: data.menu.area_lat, lng: data.menu.area_lng }) ?? BANGKOK, radiusM: data.menu.delivery_radius_m }} />
    </main>
  )
}
