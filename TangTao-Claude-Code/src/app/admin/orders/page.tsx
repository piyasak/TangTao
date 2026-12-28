import Link from 'next/link'
import { Button, Empty, inputStyle, Money, PageTitle, StatusBadge } from '@/components/ui'
import { CHANNEL_TH, ORDER_STATUS_TH, PAYMENT_STATUS_TH } from '@/domain/labels'
import { dateTimeTh } from '@/domain/time'
import { pageActor, readAs } from '@/server/page'
export const metadata = { title: 'ออเดอร์' }
export default async function AdminOrders({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const actor = await pageActor('founder', '/admin/orders')
  const q = ((await searchParams).q ?? '').trim().toUpperCase().slice(0, 12)
  const rows = await readAs(actor, tx => tx.q(`select o.id, o.code, o.status, o.channel, o.total_satang, o.slot_at, b.name, p.status as pay from orders o join branches b on b.id = o.branch_id join payments p on p.order_id = o.id where $1 = '' or o.code = $1 or o.code = 'TT' || $1 order by o.created_at desc limit 50`, [q]))
  return <><PageTitle title="ออเดอร์">50 รายการล่าสุด</PageTitle><form className="mb-4 flex max-w-md gap-2" role="search"><input name="q" defaultValue={q} aria-label="ค้นด้วยเลขออเดอร์" placeholder="เช่น TT105" className={inputStyle} /><Button type="submit" tone="herb">ค้นหา</Button></form>
    {rows.length ? <ul className="divide-y divide-line rounded-xl border border-line bg-white">{rows.map(o => <li key={o.id}><Link href={`/admin/orders/${o.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 hover:bg-cream"><span className="min-w-0 flex-1 basis-52"><b className="font-semibold">#{o.code}</b> {o.name}<span className="block text-label text-muted">รอบ {dateTimeTh(o.slot_at)} · {CHANNEL_TH[o.channel]}</span></span><Money satang={o.total_satang} /><StatusBadge status={o.pay} labels={PAYMENT_STATUS_TH} /><StatusBadge status={o.status} labels={ORDER_STATUS_TH} /></Link></li>)}</ul> : <Empty title="ไม่พบออเดอร์นี้" />}</>
}
