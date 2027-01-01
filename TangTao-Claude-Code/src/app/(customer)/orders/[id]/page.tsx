import { Phone, Truck } from 'lucide-react'
import { notFound } from 'next/navigation'
import type { ReactNode } from 'react'
import { ActionButton } from '@/components/action'
import { EvidenceList, loadOrder, Timeline } from '@/components/order-parts'
import { MapPreview } from '@/components/map'
import { AutoRefresh } from '@/components/shell'
import { Bill, buttonStyle, Card, Money, Notice, Row, StatusBadge } from '@/components/ui'
import { carrierTh } from '@/domain/carriers'
import { mapsLink, pinOf } from '@/domain/geo'
import { HOLD_STATUS_TH, ORDER_STATUS_TH, PAYMENT_STATUS_TH } from '@/domain/labels'
import { dateTimeTh, dayTh, timeTh } from '@/domain/time'
import { cn } from '@/lib/cn'
import { methodsFor } from '@/domain/pricing'
import { config } from '@/server/config'
import { now, pageActor, readAs, uuidOr404 } from '@/server/page'
import { IssueForm, PayButton, ScheduleReturn } from './client'

export const metadata = { title: 'ติดตามออเดอร์' }
/** When it comes, how far along it is, and what happens next: the three things a customer opens this page for. */
function Progress({ status, slotAt, delivery, at, children }: { status: string; slotAt: Date; delivery: boolean; at: Date; children: ReactNode }) {
  const steps = ['ร้านรับ', 'กำลังทำ', delivery ? 'พร้อมส่ง' : 'มารับได้', delivery ? 'ส่งแล้ว' : 'รับแล้ว']
  const done = ['awaiting_store', 'accepted', 'preparing', 'ready'].indexOf(status)
  const next = { awaiting_store: 'ร้านมีเวลา 10 นาทีในการรับออเดอร์ ถ้าเกินเวลาผู้ดูแลจะเข้ามาช่วย', accepted: 'ถ้าต้องการเปลี่ยนอะไร โทรหาร้านได้เลย', preparing: 'ร้านกำลังทำอาหารของคุณ', ready: delivery ? 'อาหารเสร็จแล้ว กำลังจะส่งถึงคุณ' : 'อาหารเสร็จแล้ว ไปรับที่ร้านได้เลย' }[status]
  return (
    <Card className="space-y-4">
      <p><span className="text-label text-muted">{delivery ? 'ส่งที่บ้าน' : 'ไปรับที่ร้าน'}</span><b className="block text-[1.5rem] font-semibold leading-9">{dayTh(slotAt, at)} {timeTh(slotAt)}</b></p>
      <ol aria-label="ความคืบหน้า" className="grid grid-cols-4 gap-1.5">{steps.map((name, i) => <li key={name} aria-current={i === done - 1 ? 'step' : undefined} className={cn('border-t-4 pt-1.5 text-center text-label', i < done ? 'border-herb' : 'border-line text-muted', i === done - 1 && 'font-semibold text-herb')}>{name}{i < done && <span className="sr-only"> เรียบร้อย</span>}</li>)}</ol>
      {next && <p>{next}</p>}
      {children}
    </Card>
  )
}
export default async function OrderPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const id = uuidOr404((await params).id)
  const actor = await pageActor(null, `/orders/${id}`)
  const b = await readAs(actor, tx => loadOrder(tx, id))
  if (!b || b.o.customer_id !== actor.id) notFound()
  const { o, payment: p, hold, ret, contact } = b
  const pin = pinOf(contact)
  const checking = (await searchParams).from === 'payment' && o.status === 'awaiting_payment' && p.status === 'pending'
  const at = await now(), methods = methodsFor(config().payments.methods, o.total_satang)
  const refunded = b.refunds.reduce((n, r) => n + (r.status === 'succeeded' ? r.total_satang : 0), 0)
  const live = !['cancelled'].includes(o.status) && !(o.status === 'delivered' && o.closed_at)
  return (
    <main id="main" className="mx-auto max-w-[530px] space-y-4 p-4 pb-10">
      {live && <AutoRefresh seconds={checking ? 3 : 10} />}
      <header><p className="text-muted">#{o.code} · {o.snapshot.branchName}</p><h1 className="text-heading font-semibold" aria-live="polite">{ORDER_STATUS_TH[o.status as keyof typeof ORDER_STATUS_TH]}</h1><div className="mt-2 flex flex-wrap gap-2"><StatusBadge status={p.status} labels={PAYMENT_STATUS_TH} />{hold?.equipment_id && !['released', 'expired'].includes(hold.status) && <StatusBadge status={hold.status} labels={Object.fromEntries(Object.entries(HOLD_STATUS_TH).map(([k, v]) => [k, `เตา: ${v}`]))} />}</div></header>

      {['awaiting_store', 'accepted', 'preparing', 'ready'].includes(o.status) && <Progress status={o.status} slotAt={new Date(o.slot_at)} delivery={o.fulfillment === 'delivery'} at={at}>{o.status === 'awaiting_store' && <ActionButton tone="plain" full url={`/api/orders/${o.id}/transition`} body={{ version: o.version, action: 'cancel' }}>ยกเลิกและขอคืนเงิน</ActionButton>}</Progress>}
      {refunded > 0 && <Notice tone="good" title="คืนเงินสำเร็จ">คืนแล้ว <Money satang={refunded} /> เข้าช่องทางที่ใช้จ่าย</Notice>}
      {o.status === 'awaiting_payment' && <Card className="space-y-3">
        {checking ? <Notice tone="warn" title="กำลังรอผู้รับชำระเงินยืนยัน">ยังไม่ต้องจ่ายซ้ำ หน้านี้จะอัปเดตเอง</Notice> : p.status === 'failed' ? <Notice tone="bad" title="ชำระไม่สำเร็จ">ยังไม่มีการตัดเงิน ลองใหม่ได้จนถึง {timeTh(o.hold_until)}</Notice> : <Notice tone="warn">ล็อกคิวและเตาไว้ถึง {timeTh(o.hold_until)}</Notice>}
        <PayButton orderId={o.id} amount={o.total_satang} qr={methods.includes('promptpay')} card={methods.includes('card')} disabled={new Date(o.hold_until) <= at} />
        <ActionButton tone="plain" full url={`/api/orders/${o.id}/transition`} body={{ version: o.version, action: 'cancel' }}>ยกเลิกรายการ</ActionButton>
      </Card>}
      {o.status === 'cancelled' && <Notice tone={p.review_state === 'held' ? 'warn' : 'info'} title={o.cancel_reason}>{p.status === 'refunded' ? 'คืนเงินครบแล้ว' : p.paid_at ? 'รับเงินไว้แล้วและกำลังตรวจเพื่อคืนให้ ไม่ต้องจ่ายซ้ำ' : 'ยังไม่มีการตัดเงิน เลือกรอบใหม่ได้เลย'}</Notice>}

      {contact?.carrier && ['accepted', 'preparing', 'ready'].includes(o.status) && <Card className="space-y-3"><h2 className="flex items-center gap-2 text-[1.1875rem] font-semibold"><Truck aria-hidden className="size-5 text-herb" />{contact.carrier === 'own' ? 'ร้านส่งให้เอง' : `ส่งโดย ${carrierTh(contact.carrier)}`}</h2>
        {contact.tracking_url ? <a className={buttonStyle({ tone: 'herb', full: true })} href={contact.tracking_url} target="_blank" rel="noopener noreferrer">ติดตามไรเดอร์</a> : <p className="text-muted">ถ้ามีปัญหาเรื่องการส่ง โทรหาร้านได้เลย</p>}</Card>}
      {ret && <Card className="space-y-2"><h2 className="text-[1.1875rem] font-semibold">การคืนเตา</h2>
        {ret.status === 'out' && <><p>คืนภายใน <b>{dateTimeTh(ret.scheduled_at ?? ret.due_at)}</b>{ret.scheduled_at ? ' (นัดแล้ว)' : ''}</p>{new Date(ret.scheduled_at ?? ret.due_at) < at && <Notice tone="bad">เลยเวลาคืนแล้ว โทรหาร้านเพื่อนัดคืน</Notice>}<ScheduleReturn orderId={o.id} due={new Date(ret.due_at).toISOString()} /></>}
        {ret.status === 'inspecting' && <p>ร้านรับเตาแล้ว กำลังตรวจสภาพ</p>}
        {ret.status === 'approved' && <p>ตรวจผ่านแล้ว มัดจำ <Money satang={o.deposit_satang} /> {p.refunded_deposit_satang ? 'คืนให้แล้ว' : b.refunds.some(r => r.status === 'processing') ? 'กำลังคืน' : 'รอผู้ดูแลอนุมัติคืน'}</p>}
        {ret.status === 'disputed' && <Notice tone="warn" title="ร้านแจ้งว่าเตาชำรุด">มัดจำ <Money satang={o.deposit_satang} /> พักไว้จนกว่าผู้ดูแลจะตรวจ ร้านหักเงินเองไม่ได้<span className="block">ร้านระบุว่า: {ret.notes}</span></Notice>}
        {ret.status === 'resolved' && <p>ตัดสินแล้ว คืนมัดจำ <Money satang={p.refunded_deposit_satang} />{p.forfeited_deposit_satang > 0 && <> ให้ร้าน <Money satang={p.forfeited_deposit_satang} /></>}</p>}
        <EvidenceList items={b.evidence as { id: string }[]} />
      </Card>}

      <Card><h2 className="mb-1 text-[1.1875rem] font-semibold">รายการ</h2>
        <Bill b={o.snapshot.breakdown} stove={o.snapshot.stove} lines={o.snapshot.lines} />
        <dl className="mt-3 border-t border-dashed border-line pt-2"><Row label={o.fulfillment === 'delivery' ? 'ส่งที่บ้าน' : 'รับเอง'}>{dateTimeTh(o.slot_at)}</Row>{contact?.address && <Row label="จุดสังเกต">{contact.address}</Row>}
          {b.refunds.filter(r => r.status !== 'rejected').map(r => <Row key={r.id} label={r.status === 'succeeded' ? 'คืนแล้ว' : 'กำลังดำเนินการคืน'}><Money satang={r.total_satang} /></Row>)}</dl>
        {pin && <div className="mt-3 space-y-2"><MapPreview pin={pin} label="จุดส่งของออเดอร์นี้" /><a className={buttonStyle({ full: true })} href={mapsLink(pin)} target="_blank" rel="noopener noreferrer">เปิดจุดส่งใน Google Maps</a></div>}
      </Card>
      <a className={buttonStyle({ full: true })} href={`tel:${o.snapshot.branchPhone}`}><Phone aria-hidden className="size-5" />โทรหาร้าน {o.snapshot.branchPhone}</a>
      {o.paid_at && <IssueForm orderId={o.id} />}
      <details><summary className="flex min-h-12 items-center justify-center font-semibold text-herb underline underline-offset-4">ดูประวัติออเดอร์</summary><Card className="mt-2"><Timeline events={b.events} /></Card></details>
    </main>
  )
}
