import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ReasonButton } from '@/components/action'
import { EvidenceList, loadOrder, Timeline } from '@/components/order-parts'
import { AutoRefresh } from '@/components/shell'
import { Badge, buttonStyle, Card, Money, Notice, PageTitle, Row, StatusBadge } from '@/components/ui'
import { auditTh, LEDGER_TH, ORDER_STATUS_TH, PAYMENT_STATUS_TH, PROPOSAL_ACTION_TH, PROPOSAL_STATUS_TH, SEVERITY_TH, TICKET_STATUS } from '@/domain/labels'
import { dateTimeTh } from '@/domain/time'
import { cn } from '@/lib/cn'
import { pageActor, readAs, uuidOr404 } from '@/server/page'
import { DisputeForm, QuickRefund, RefundForm } from './forms'

export const metadata = { title: 'ตรวจเคส' }
export default async function Case({ params }: { params: Promise<{ id: string }> }) {
  const id = uuidOr404((await params).id)
  const actor = await pageActor('founder', `/admin/cases/${id}`)
  const d = await readAs(actor, async tx => {
    const t = await tx.maybe('select t.*, b.name as store, b.phone from tickets t left join branches b on b.id = t.branch_id where t.id = $1', [id])
    if (!t) return null
    return {
      t, order: t.order_id ? await loadOrder(tx, t.order_id) : null,
      ledger: t.order_id ? await tx.q<{ account: string; amount: number }>('select account, sum(amount_satang)::bigint as amount from journal_lines l join journal_entries e on e.id = l.entry_id where e.order_id = $1 group by account order by account', [t.order_id]) : [],
      audits: await tx.q(`select a.id, a.action, a.reason, a.at, a.before_state, a.after_state, p.display_name from audit_log a left join profiles p on p.id = a.actor_id where (target_type = 'ticket' and target_id = $1) or (target_type = 'order' and target_id = $2) order by a.id desc limit 30`, [id, t.order_id ?? '']),
      proposals: await tx.q(`select id, action, status from proposals where ticket_id = $1 or payload->>'orderId' = $2 order by created_at desc limit 5`, [id, t.order_id ?? '']),
    }
  })
  if (!d) notFound()
  const { t, order } = d
  const p = order?.payment
  const refunded = p ? p.refunded_food_satang + p.refunded_delivery_satang + p.refunded_deposit_satang : 0
  const clearing = d.ledger.find(l => l.account === 'processor_clearing')?.amount ?? 0
  const diff = p?.paid_at ? p.amount_satang - refunded - clearing : 0
  const depositMissing = !!order && diff > 0 && diff === order.o.deposit_satang && !d.ledger.some(l => l.account === 'deposit_liability')
  const open = t.status !== 'resolved'
  // A deposit waiting for approval has its own case, so it does not get in the way of a food refund on another one.
  const waiting = order?.refunds.filter(r => ['requested', 'failed'].includes(r.status)) ?? []
  const wanted = waiting.find(r => r.id === t.detail?.refundId) ?? (t.kind === 'deposit_return' ? undefined : waiting.find(r => t.kind === 'refund_required' || r.food_satang + r.delivery_satang > 0))
  const sending = d.proposals.some(x => ['approved', 'executing'].includes(x.status))
  const quick = ['refund_required', 'late_payment'].includes(t.kind) && order?.o.status === 'cancelled' && wanted?.status === 'requested'
  const url = `/api/admin/tickets/${t.id}`
  return (
    <>
      {sending && <AutoRefresh seconds={3} />}
      <Link href="/admin" className="inline-flex min-h-12 items-center underline underline-offset-4">← กลับไปรายการ</Link>
      <PageTitle title={t.title}><span className="flex flex-wrap items-center gap-2"><Badge tone={t.severity === 1 ? 'bad' : 'warn'}>{SEVERITY_TH[t.severity]}</Badge><StatusBadge status={t.status} labels={TICKET_STATUS} /><span>เปิดเมื่อ {dateTimeTh(t.opened_at)}</span></span></PageTitle>
      {t.resolution && <Notice tone="good" title="ปิดเคสแล้ว" className="mb-4">{t.resolution}</Notice>}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_400px] xl:items-start">
        <div className="space-y-4">
          {t.detail?.message && <Card ops><h2 className="font-semibold">ลูกค้าแจ้งว่า</h2><p className="whitespace-pre-wrap">{t.detail.message}</p></Card>}
          {t.detail?.error && <Card ops><h2 className="font-semibold">ข้อผิดพลาด</h2><p>{t.detail.error}</p><Link href="/admin/jobs" className="underline">ไปหน้างานอัตโนมัติ</Link></Card>}
          {order && p && <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">เทียบหลักฐานการเงิน</h2>
            <dl><Row label="สถานะการชำระ"><StatusBadge status={p.status} labels={PAYMENT_STATUS_TH} /></Row><Row label="ยอดรับชำระ"><Money satang={p.paid_at ? p.amount_satang : 0} /></Row><Row label="คืนไปแล้ว"><Money satang={refunded} /></Row><Row label="ยอดในบัญชีรายการ"><Money satang={clearing} /></Row><Row label="ส่วนต่าง" strong><span className={diff ? 'text-chili' : undefined}><Money satang={diff} /></span></Row><Row label="มัดจำเตาตามใบสั่ง"><Money satang={order.o.deposit_satang} /></Row></dl>
            <h3 className="mb-1 mt-3 font-semibold">บัญชีรายการ</h3><dl>{d.ledger.map(l => <Row key={l.account} label={LEDGER_TH[l.account]}><Money satang={Math.abs(l.amount)} /></Row>)}</dl>
            {depositMissing && <Notice tone="warn" title="ส่วนต่างเท่ามัดจำพอดี" className="mt-3">ไม่พบรายการมัดจำในบัญชี ถ้าตรวจแล้วว่าเงินนี้คือมัดจำ บันทึกรายการแก้ไขได้ ระบบไม่โอนเงิน</Notice>}
          </Card>}
          {order?.ret && <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">การคืนเตา</h2><p>{order.ret.notes ? `ร้านบันทึกว่า: ${order.ret.notes}` : `กำหนดคืน ${dateTimeTh(order.ret.scheduled_at ?? order.ret.due_at)}`}</p><div className="mt-2"><EvidenceList items={order.evidence as { id: string }[]} /></div></Card>}
          {order && <Card ops><h2 className="mb-3 text-[1.1875rem] font-semibold">ลำดับเหตุการณ์ #{order.o.code}</h2><Timeline events={order.events} /></Card>}
        </div>
        <div className={cn('space-y-4', (quick || sending) && 'order-first xl:order-none')}>
          {open && <Card ops className="space-y-3"><h2 className="text-[1.1875rem] font-semibold">ตัดสินใจ</h2>
            {d.proposals.map(x => <Link key={x.id} href={`/admin/approvals/${x.id}`} className="flex min-h-12 items-center justify-between gap-2 rounded-xl border border-line px-3 hover:bg-cream">{PROPOSAL_ACTION_TH[x.action]}<StatusBadge status={x.status} labels={PROPOSAL_STATUS_TH} /></Link>)}
            {t.kind === 'stove_dispute' && order ? <DisputeForm orderId={order.o.id} ticketId={t.id} held={order.o.deposit_satang - p!.refunded_deposit_satang - p!.forfeited_deposit_satang} />
              : sending ? <Notice tone="info" title="อนุมัติแล้ว">กำลังส่งคำสั่งคืนเงิน หน้านี้จะอัปเดตเอง</Notice>
              : quick && wanted && p ? <QuickRefund request={{ id: wanted.id, food: wanted.food_satang, delivery: wanted.delivery_satang, deposit: wanted.deposit_satang }} paymentVersion={p.version} reason={wanted.reason} />
              : order && p?.paid_at && p.status !== 'refunded' && t.kind !== 'reconciliation' ? <RefundForm orderId={order.o.id} ticketId={t.id} request={wanted ? { id: wanted.id, food: wanted.food_satang, delivery: wanted.delivery_satang, deposit: wanted.deposit_satang } : null} max={{ food: order.o.food_satang - p.refunded_food_satang, deposit: order.o.deposit_satang - p.refunded_deposit_satang }} /> : null}
            {depositMissing && <ReasonButton tone="herb" className="w-full" label="บันทึกมัดจำที่ตกหล่น" title="บันทึกรายการแก้ไข" description="เพิ่มรายการมัดจำในบัญชี ไม่แก้ประวัติเดิม และไม่โอนเงิน" confirm="บันทึกรายการแก้ไข" url={url} body={{ action: 'post_missing_deposit', version: t.version }} />}
            <ReasonButton className="w-full" label="ส่งตรวจซ้ำและคงพักยอด" title="ส่งตรวจซ้ำ" description="ระบบอ่านยอดใหม่และคงพักเงินไว้ ไม่มีการโอนหรือปล่อยยอด" confirm="ส่งตรวจซ้ำ" url={url} body={{ action: 'recheck', version: t.version }} />
            <ReasonButton className="w-full" label="ปิดเคส" title="ปิดเคส" description="ปิดได้เมื่อยอดตรงและไม่มีคำขอเงินค้าง" confirm="ปิดเคส" url={url} body={{ action: 'resolve', version: t.version }} />
          </Card>}
          {t.phone && <a href={`tel:${t.phone}`} className={buttonStyle({ full: true })}>โทรหา {t.store} {t.phone}</a>}
          <Card ops><h2 className="mb-2 text-[1.1875rem] font-semibold">ประวัติการตัดสินใจ</h2>{d.audits.length ? <ul className="space-y-3">{d.audits.map(a => <li key={a.id}><p className="font-medium">{a.display_name ?? 'ระบบ'} · {auditTh(a.action)}</p><p className="text-label text-muted">{dateTimeTh(a.at)}{a.reason ? ` · ${a.reason}` : ''}{a.before_state?.status ? ` · เดิม ${ORDER_STATUS_TH[a.before_state.status as keyof typeof ORDER_STATUS_TH] ?? TICKET_STATUS[a.before_state.status] ?? a.before_state.status}` : ''}</p></li>)}</ul> : <p className="text-muted">ยังไม่มีการตัดสินใจ</p>}</Card>
        </div>
      </div>
    </>
  )
}
