import { z } from 'zod'
import { Empty, PageTitle } from '@/components/ui'
import { dateTimeTh } from '@/domain/time'
import { config } from '@/server/config'
import { getDb } from '@/server/db'
import { readAs } from '@/server/page'
import { searchCatalog, storePage } from '@/server/services/catalog'
import { lastContact } from '@/server/services/orders'
import { getActor, readNear } from '@/server/session'
import { TableBuilder } from './builder'

export const metadata = { title: 'จัดโต๊ะ 3 มิติ', robots: { index: false } }
const params = z.object({
  set: z.uuid().optional().catch(undefined), store: z.string().regex(/^[a-z0-9-]+$/).optional().catch(undefined), people: z.coerce.number().int().min(1).max(12).catch(4), sets: z.coerce.number().int().min(1).max(12).catch(1),
  mode: z.enum(['delivery', 'pickup']).catch('delivery'), stove: z.enum(['1', '0']).catch('1'), slot: z.iso.datetime().optional().catch(undefined),
})
export default async function TablePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const p = params.parse(await searchParams), stove = config().payments.depositEnabled && p.stove === '1', actor = await getActor()
  // Measured from the same point as the shop, so both agree on what is too far.
  const near = await readNear() ?? (actor ? (await readAs(actor, tx => lastContact(tx, actor.id))).pin : null)
  const { now, options, items } = await (await getDb()).tx(async tx => {
    const { options } = await searchCatalog(tx, { people: p.people, fulfillment: p.mode, stove, near, slotAt: p.slot, branchSlug: p.store })
    const now = options.find(x => x.menuId === p.set) ?? options[0]
    return { now, options, items: now ? (await storePage(tx, now.branchSlug))?.items ?? [] : [] }
  })
  // The same rule as the shop: this round if it is free, else the next one, and nothing for a store that is too far.
  const slot = !now || now.unavailable === 'too_far' ? null : now.unavailable ? now.nextSlot : { id: now.slotId!, at: now.slotAt! }
  return (
    <main id="main" className="mx-auto max-w-[1080px] p-4 pb-10">
      <PageTitle title="จัดโต๊ะของคุณ">ดูว่าได้อะไรบ้าง ก่อนสั่งจริง</PageTitle>
      {now ? <TableBuilder people={p.people} count={p.sets} keep={{ mode: p.mode, stove: stove ? '1' : '0', ...(p.slot ? { slot: p.slot } : {}) }} oneStore={!!p.store} sets={options.map(o => ({ id: o.menuId, name: o.menuName }))}
        set={{ id: now.menuId, name: now.menuName, store: now.branchName, slug: now.branchSlug, branchId: now.branchId, category: now.category, per: now.per, grams: now.grams, unitSatang: now.unitSatang, slotId: slot?.id ?? null, round: slot ? dateTimeTh(slot.at) : null }}
        items={items.map(i => ({ id: i.id, name: i.name, priceSatang: i.priceSatang, section: i.section }))} /> : <Empty title="ยังไม่มีร้านเปิดตอนนี้" />}
    </main>
  )
}
