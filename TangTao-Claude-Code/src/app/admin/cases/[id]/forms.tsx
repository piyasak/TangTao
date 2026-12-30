'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { ActionButton, Busy, ErrorNote, useAction } from '@/components/action'
import { Button, Field, inputStyle, Money, Row } from '@/components/ui'
import { formatBaht } from '@/domain/money'
const satang = (s: string) => { const [a, b = ''] = s.split('.'); return Number(a || 0) * 100 + Number(b.padEnd(2, '0').slice(0, 2)) }
const MONEY = { className: inputStyle, inputMode: 'decimal' as const, pattern: '\\d+(\\.\\d{1,2})?', required: true }

export function RefundForm({ orderId, ticketId, request, max }: { orderId: string; ticketId: string; request: { id: string; food: number; delivery: number; deposit: number } | null; max: { food: number; deposit: number } }) {
  const router = useRouter()
  const [food, setFood] = useState('0')
  const [reason, setReason] = useState('')
  const { run, pending, error } = useAction()
  const payload = request ? { orderId, refundId: request.id, foodSatang: request.food, deliverySatang: request.delivery, depositSatang: request.deposit } : { orderId, foodSatang: satang(food), deliverySatang: 0, depositSatang: 0 }
  return (
    <form className="space-y-3 rounded-xl border border-line p-3" onSubmit={e => { e.preventDefault(); void run<{ proposalId: string }>('/api/admin/proposals', { action: 'refund', payload, reason, ticketId }, { refresh: false, onOk: d => router.push(`/admin/approvals/${d.proposalId}`) }) }}>
      <h3 className="font-semibold">เสนอคืนเงิน</h3>
      {request ? <p>คำขอที่รอ: <Money satang={request.food + request.delivery + request.deposit} className="font-semibold" /> (อาหาร <Money satang={request.food} /> ส่ง <Money satang={request.delivery} /> มัดจำ <Money satang={request.deposit} />)</p> : <Field label="คืนค่าอาหาร (บาท)" hint={`คืนได้ไม่เกิน ${max.food / 100} บาท`}><input {...MONEY} value={food} onChange={e => setFood(e.target.value)} /></Field>}
      <Field label="เหตุผล"><input className={inputStyle} required minLength={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></Field>
      <ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending}><Busy on={pending}>สร้างข้อเสนอเพื่อตรวจ</Busy></Button>
    </form>
  )
}
/** A refund the app worked out itself after a cancellation: check the amount, then one approval. */
export function QuickRefund({ request, paymentVersion, reason }: { request: { id: string; food: number; delivery: number; deposit: number }; paymentVersion: number; reason: string }) {
  const total = request.food + request.delivery + request.deposit
  return (
    <section className="space-y-2 rounded-xl border border-herb p-3"><h3 className="font-semibold">คืนเงินให้ลูกค้า</h3>
      <p className="text-label text-muted">ยกเลิกเพราะ: {reason}</p>
      <dl><Row label="ค่าอาหาร"><Money satang={request.food} /></Row>{request.delivery > 0 && <Row label="ค่าส่ง"><Money satang={request.delivery} /></Row>}{request.deposit > 0 && <Row label="มัดจำ"><Money satang={request.deposit} /></Row>}<Row label="คืนทั้งหมด" strong><Money satang={total} /></Row></dl>
      <ActionButton full url={`/api/admin/refunds/${request.id}`} body={{ totalSatang: total, paymentVersion }}>อนุมัติคืน {formatBaht(total)}</ActionButton>
      <p className="text-label text-muted">กดแล้วส่งคำสั่งคืนเงินทันที และถอนกลับไม่ได้</p></section>
  )
}
export function DisputeForm({ orderId, ticketId, held }: { orderId: string; ticketId: string; held: number }) {
  const router = useRouter()
  const [back, setBack] = useState(String(held / 100))
  const [reason, setReason] = useState('')
  const { run, pending, error } = useAction()
  const refund = satang(back)
  return (
    <form className="space-y-3 rounded-xl border border-line p-3" onSubmit={e => { e.preventDefault(); void run<{ proposalId: string }>('/api/admin/proposals', { action: 'resolve_dispute', payload: { orderId, refundSatang: refund, toMerchantSatang: held - refund }, reason, ticketId }, { refresh: false, onOk: d => router.push(`/admin/approvals/${d.proposalId}`) }) }}>
      <h3 className="font-semibold">ตัดสินมัดจำ <Money satang={held} /></h3>
      <Field label="คืนลูกค้า (บาท)"><input {...MONEY} value={back} onChange={e => setBack(e.target.value)} /></Field><p>ให้ร้าน <Money satang={Math.max(0, held - refund)} className="font-semibold" /></p>
      <Field label="เหตุผล"><input className={inputStyle} required minLength={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></Field>
      <ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending || refund > held}><Busy on={pending}>สร้างข้อเสนอเพื่อตรวจ</Busy></Button>
    </form>
  )
}
