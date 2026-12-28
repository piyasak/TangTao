import Link from 'next/link'
import { notFound } from 'next/navigation'
import { EvidenceList, loadOrder, Timeline } from '@/components/order-parts'
import { Bill, Card, Money, PageTitle, Row, StatusBadge } from '@/components/ui'
import { CHANNEL_TH, HOLD_STATUS_TH, LEDGER_TH, ORDER_STATUS_TH, PAYMENT_STATUS_TH } from '@/domain/labels'
import { dateTimeTh } from '@/domain/time'
import { pageActor, readAs, uuidOr404 } from '@/server/page'
export const metadata = { title: 'รายละเอียดออเดอร์' }
export default async function AdminOrder({ params }: { params: Promise<{ id: string }> }) {
  const id = uuidOr404((await params).id)
  const actor = await pageActor('founder', `/admin/orders/${id}`)
  const d = await readAs(actor, async tx => { const b = await loadOrder(tx, id); return b && { ...b, tickets: await tx.q('select id, title, status from tickets where order_id = $1 order by opened_at', [id]), journal: await tx.q('select e.id, e.kind, e.memo, e.occurred_at, json_agg(json_build_object(\'account\', l.account, \'amount\', l.amount_satang) order by l.id) as lines from journal_entries e join journal_lines l on l.entry_id = e.id where e.order_id = $1 group by e.id order by e.occurred_at', [id]) } })
  if (!d) notFound()
  const { o } = d
  return (
    <>
      <Link href="/admin/orders" className="inline-flex min-h-12 items-center underline underline-offset-4">← ออเดอร์ทั้งหมด</Link>
      <PageTitle title={`#${o.code} · ${o.snapshot.branchName}`}><span className="flex flex-wrap gap-2"><StatusBadge status={o.status} labels={ORDER_STATUS_TH} /><StatusBadge status={d.payment.status} labels={PAYMENT_STATUS_TH} />{d.hold?.equipment_id && <StatusBadge status={d.hold.status} labels={HOLD_STATUS_TH} />}</span></PageTitle>
      <div className="grid gap-4 xl:grid-cols-2 xl:items-start">
        <div className="space-y-4"><Card ops><Bill b={o.snapshot.breakdown} stove={o.snapshot.stove} /><dl className="mt-3 border-t border-line pt-2"><Row label="รอบ">{dateTimeTh(o.slot_at)}</Row><Row label="ช่องทาง">{CHANNEL_TH[o.channel]} ({o.fee_bp / 100}%)</Row>{d.refunds.map(r => <Row key={r.id} label={`คืนเงิน (${r.status}) ${r.reason}`}><Money satang={r.total_satang} /></Row>)}</dl></Card>
          {d.tickets.length > 0 && <Card ops><h2 className="mb-2 font-semibold">เคส</h2><ul>{d.tickets.map(t => <li key={t.id}><Link className="flex min-h-12 items-center underline underline-offset-4" href={`/admin/cases/${t.id}`}>{t.title}</Link></li>)}</ul></Card>}
          <Card ops><h2 className="mb-2 font-semibold">สมุดรายการ</h2><ul className="space-y-4">{d.journal.map(e => <li key={e.id}><p className="font-medium">{e.kind} · {dateTimeTh(e.occurred_at)}</p>{e.memo && <p className="text-label text-muted">{e.memo}</p>}<dl className="text-label">{(e.lines as { account: string; amount: number }[]).map((l, i) => <Row key={i} label={`${LEDGER_TH[l.account]} (${l.amount > 0 ? 'เดบิต' : 'เครดิต'})`}><Money satang={Math.abs(l.amount)} /></Row>)}</dl></li>)}</ul></Card></div>
        <div className="space-y-4">{d.evidence.length > 0 && <Card ops><h2 className="mb-2 font-semibold">หลักฐานการตรวจเตา</h2><EvidenceList items={d.evidence as { id: string }[]} /></Card>}<Card ops><h2 className="mb-3 font-semibold">ประวัติ</h2><Timeline events={d.events} /></Card></div>
      </div>
    </>
  )
}
