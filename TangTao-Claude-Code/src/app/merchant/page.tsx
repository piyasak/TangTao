import { MessageCircle } from 'lucide-react'
import Link from 'next/link'
import { AutoRefresh } from '@/components/shell'
import { Badge, Empty, Notice, PageTitle } from '@/components/ui'
import { addMinutes, dateTimeTh, dayTh, MINUTE, timeTh } from '@/domain/time'
import { config } from '@/server/config'
import { now, pageActor, readAs } from '@/server/page'
import { OrderAlarm } from './alarm'
import { BranchPicker, myBranch } from './branch'
import { OpenSwitch, OrderCard, type QueueOrder } from './queue'

export default async function Merchant({ searchParams }: { searchParams: Promise<{ branch?: string }> }) {
  const actor = await pageActor('merchant', '/merchant')
  const at = await now()
  const q = (await searchParams).branch
  const { branch, all, orders, messages, linked } = await readAs(actor, async tx => {
    const { branch, all } = await myBranch(tx, actor, q)
    const orders = await tx.q(
      `select o.id, o.code, o.status, o.version, o.diners, o.sets, o.fulfillment, o.slot_at, o.paid_at, o.total_satang, o.food_satang, o.delivery_satang, o.deposit_satang, c.recipient_name, c.phone, c.address, c.note, c.lat, c.lng, c.carrier, c.tracking_url, e.code as stove, h.status as hold_status, r.status as return_status, r.due_at, r.scheduled_at, r.notes,
         (select json_agg(json_build_object('name', l.name, 'qty', l.qty) order by l.unit_satang desc) from order_lines l where l.order_id = o.id) as lines, coalesce((select json_agg(json_build_object('id', ev.id) order by ev.created_at) from evidence ev where ev.order_id = o.id), '[]') as evidence
       from orders o join order_contacts c on c.order_id = o.id join holds h on h.order_id = o.id left join equipment e on e.id = h.equipment_id left join returns r on r.order_id = o.id
       where o.branch_id = $1 and (o.status in ('awaiting_store','accepted','preparing','ready') or (o.status = 'delivered' and h.status in ('out','inspecting','cleaning','disputed'))) order by o.slot_at, o.paid_at`, [branch.id])
    const messages = await tx.q(`select id, body, sent_at from outbox where branch_id = $1 and channel = 'in_app' and status = 'sent' order by sent_at desc, created_at desc limit 5`, [branch.id])
    const linked = !config().line.storeAlerts || !!(await tx.maybe('select id from store_line_alerts where branch_id = $1 and active limit 1', [branch.id]))
    return { branch, all, orders, messages, linked }
  })
  const plain: QueueOrder[] = JSON.parse(JSON.stringify(orders.map(o => ({ ...o, slotLabel: `${dayTh(o.slot_at, at)} ${timeTh(o.slot_at)}`, due: new Date(o.scheduled_at ?? o.due_at ?? 0) < at && o.return_status === 'out', dueLabel: o.due_at ? dateTimeTh(o.scheduled_at ?? o.due_at) : null, acceptBy: o.paid_at ? timeTh(addMinutes(new Date(o.paid_at), 10)) : null, acceptLeft: o.paid_at ? Math.max(0, Math.ceil((addMinutes(new Date(o.paid_at), 10).getTime() - at.getTime()) / MINUTE)) : 0, late: o.status === 'awaiting_store' && addMinutes(new Date(o.paid_at), 10) <= at }))))
  const groups: [string, QueueOrder[], string][] = [
    ['ต้องรับตอนนี้', plain.filter(o => o.status === 'awaiting_store'), 'ไม่มีออเดอร์รอรับ'], ['กำลังทำ', plain.filter(o => ['accepted', 'preparing', 'ready'].includes(o.status)), 'ไม่มีออเดอร์ที่ต้องเตรียม'],
    ['เตาที่ต้องจัดการ', plain.filter(o => o.status === 'delivered'), 'เตาอยู่ที่ร้านครบ'],
  ]
  return (
    <>
      <AutoRefresh behind />
      <BranchPicker all={all as never} current={branch.id} path="/merchant" />
      <PageTitle title={branch.name} action={branch.merchant_status === 'approved' ? <OpenSwitch branchId={branch.id} open={branch.is_open} version={branch.version} /> : undefined}>
        {branch.paused_by_ops ? <Badge tone="bad">ผู้ดูแลพักรับออเดอร์ใหม่</Badge> : branch.is_open ? <Badge tone="good">เปิดรับออเดอร์</Badge> : <Badge>ปิดรับออเดอร์</Badge>}
      </PageTitle>
      {branch.merchant_status !== 'approved' && <Notice tone="warn" title="ร้านยังไม่ผ่านการอนุมัติ">ไปที่ “ตั้งร้านและเมนู” เพื่อทำรายการที่เหลือ{branch.review_reason ? ` · ผู้ดูแลแจ้งว่า: ${branch.review_reason}` : ''}</Notice>}
      {branch.merchant_status === 'approved' && <OrderAlarm waiting={groups[0]![1].length} />}
      {branch.merchant_status === 'approved' && !linked && <Link className="mt-2 flex min-h-12 items-center gap-2 font-semibold underline underline-offset-4" href={`/merchant/setup?branch=${branch.id}#line`}><MessageCircle aria-hidden className="size-5" />รับแจ้งเตือนทาง LINE แม้ปิดหน้านี้</Link>}
      <div className="mt-5 grid gap-6 xl:grid-cols-3">{groups.map(([title, list, none]) => <section key={title} aria-label={title}><h2 className="mb-2 text-[1.1875rem] font-semibold">{title}{list.length > 0 && <span className="tnum ml-2 inline-block min-w-7 rounded-lg bg-herb px-2 text-center text-label text-white">{list.length}</span>}</h2>{list.length ? <ul className="space-y-3">{list.map(o => <OrderCard key={o.id} o={o} shopAddress={branch.address} />)}</ul> : <Empty title={none} />}</section>)}</div>
      {messages.length > 0 && <details className="mt-6"><summary className="flex min-h-12 items-center font-semibold underline underline-offset-4">แจ้งเตือนย้อนหลัง</summary><ul className="divide-y divide-line rounded-xl border border-line bg-white px-4">{messages.map(m => <li key={m.id} className="flex flex-wrap justify-between gap-x-4 py-3"><span>{m.body}</span><span className="text-label text-muted">{dateTimeTh(m.sent_at)}</span></li>)}</ul></details>}
    </>
  )
}
