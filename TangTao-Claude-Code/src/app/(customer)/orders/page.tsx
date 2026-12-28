import Link from 'next/link'
import { buttonStyle, Empty, Money, PageTitle, StatusBadge } from '@/components/ui'
import { ORDER_STATUS_TH } from '@/domain/labels'
import { dateTimeTh } from '@/domain/time'
import { pageActor, readAs } from '@/server/page'
export const metadata = { title: 'ออเดอร์ของฉัน' }
export default async function Orders() {
  const actor = await pageActor(null, '/orders')
  const rows = await readAs(actor, tx => tx.q(`select id, code, status, total_satang, slot_at, snapshot->>'branchName' as branch from orders where customer_id = $1 order by created_at desc limit 50`, [actor.id]))
  return (
    <main id="main" className="mx-auto max-w-[530px] p-4 pb-10"><PageTitle title="ออเดอร์ของฉัน" />
      {rows.length ? <ul className="space-y-3">{rows.map(o => <li key={o.id}><Link href={`/orders/${o.id}`} className="block rounded-[20px] border border-line bg-white p-4 hover:border-chili"><div className="flex flex-wrap items-center justify-between gap-2"><b>#{o.code} · {o.branch}</b><StatusBadge status={o.status} labels={ORDER_STATUS_TH} /></div><div className="mt-1 flex justify-between gap-2 text-muted"><span>รอบ {dateTimeTh(o.slot_at)}</span><Money satang={o.total_satang} /></div></Link></li>)}</ul>
        : <div className="space-y-4"><Empty title="ยังไม่มีออเดอร์">เลือกชุดแรกแล้วติดตามสถานะได้ที่นี่</Empty><Link href="/shop" className={buttonStyle({ tone: 'chili', full: true })}>เลือกชุดอาหาร</Link></div>}
    </main>
  )
}
