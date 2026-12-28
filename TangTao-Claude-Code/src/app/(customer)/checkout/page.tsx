import Link from 'next/link'
import { z } from 'zod'
import { buttonStyle, Empty, PageTitle } from '@/components/ui'
import { dateTimeTh } from '@/domain/time'
import { getDb } from '@/server/db'
import { now, pageActor } from '@/server/page'
import { upcomingSlots } from '@/server/services/catalog'
import { CheckoutForm } from './form'

export const metadata = { title: 'ตรวจสอบรายการ' }
const params = z.object({ branch: z.uuid(), menu: z.uuid(), slot: z.uuid(), people: z.coerce.number().int().min(1).max(12), mode: z.enum(['delivery', 'pickup']), stove: z.enum(['0', '1']) })
export default async function Checkout({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const raw = await searchParams
  const actor = await pageActor(null, `/checkout?${new URLSearchParams(raw)}`)
  const p = params.safeParse(raw)
  const at = await now()
  const data = p.success ? await (await getDb()).tx(async tx => {
    const menu = await tx.maybe('select m.name, b.name as branch, b.phone, b.delivery_enabled, b.pickup_enabled from menus m join branches b on b.id = m.branch_id where m.id = $1 and b.id = $2 and m.active and m.kind = \'set\'', [p.data.menu, p.data.branch])
    if (!menu) return null
    const addons = await tx.q<{ id: string; name: string; price_satang: number }>(`select id, name, price_satang from menus where branch_id = $1 and kind = 'addon' and active order by name`, [p.data.branch])
    return { menu, addons, slots: await upcomingSlots(tx, [p.data.branch], at) }
  }) : null
  if (!p.success || !data) return <main id="main" className="mx-auto max-w-[530px] space-y-4 p-4"><Empty title="ไม่พบชุดที่เลือก">ร้านอาจปิดขายชุดนี้แล้ว</Empty><Link href="/shop" className={buttonStyle({ tone: 'chili', full: true })}>เลือกชุดใหม่</Link></main>
  const back = `/shop?${new URLSearchParams({ people: String(p.data.people), mode: p.data.mode, stove: p.data.stove })}`
  return (
    <main id="main" className="mx-auto max-w-[530px] p-4 pb-10">
      <Link href={back} className="inline-flex min-h-12 items-center underline underline-offset-4">← แก้ไขชุดอาหาร</Link>
      <PageTitle title="ตรวจสอบรายการ">{data.menu.branch} · โทร {data.menu.phone}</PageTitle>
      <CheckoutForm initial={{ branchId: p.data.branch, menuId: p.data.menu, slotId: p.data.slot, people: p.data.people, stove: p.data.stove === '1', mode: p.data.mode }} menuName={data.menu.name} modes={{ delivery: data.menu.delivery_enabled, pickup: data.menu.pickup_enabled }}
        addons={data.addons.map(a => ({ id: a.id, name: a.name, price: a.price_satang }))} slots={data.slots.map(s => ({ id: s.id, label: `${dateTimeTh(s.starts_at)}${s.left < 1 ? ' (เต็ม)' : ''}`, full: s.left < 1 }))} customerName={actor.name} />
    </main>
  )
}
