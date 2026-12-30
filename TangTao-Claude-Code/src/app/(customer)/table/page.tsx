import { z } from 'zod'
import { Empty, PageTitle } from '@/components/ui'
import { config } from '@/server/config'
import { getDb } from '@/server/db'
import { searchCatalog, storePage } from '@/server/services/catalog'
import { readNear } from '@/server/session'
import { TableBuilder } from './builder'

// A trial page: nothing links here yet, and search engines are asked to stay away.
export const metadata = { title: 'จัดโต๊ะ 3 มิติ', robots: { index: false } }
const params = z.object({ set: z.uuid().optional().catch(undefined), people: z.coerce.number().int().min(1).max(12).catch(4) })
export default async function TablePage({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const p = params.parse(await searchParams), stove = config().payments.depositEnabled, near = await readNear()
  const { options, items } = await (await getDb()).tx(async tx => {
    const { options } = await searchCatalog(tx, { people: p.people, fulfillment: 'delivery', stove, near })
    const o = options.find(x => x.menuId === p.set) ?? options[0]
    return { options, items: o ? (await storePage(tx, o.branchSlug))?.items ?? [] : [] }
  })
  const now = options.find(x => x.menuId === p.set) ?? options[0]
  return (
    <main id="main" className="mx-auto max-w-[1080px] p-4 pb-10">
      <PageTitle title="จัดโต๊ะของคุณ">ดูว่าได้อะไรบ้าง ก่อนสั่งจริง</PageTitle>
      {now ? <TableBuilder people={p.people} stove={stove} sets={options.map(o => ({ id: o.menuId, name: o.menuName, store: o.branchName }))}
        set={{ id: now.menuId, name: now.menuName, store: now.branchName, slug: now.branchSlug, branchId: now.branchId, category: now.category, gramsPerPerson: now.gramsPerPerson, unitSatang: now.unitSatang, slotId: now.unavailable ? null : now.slotId }}
        items={items.map(i => ({ id: i.id, name: i.name, priceSatang: i.priceSatang, section: i.section }))} /> : <Empty title="ยังไม่มีร้านเปิดตอนนี้" />}
    </main>
  )
}
