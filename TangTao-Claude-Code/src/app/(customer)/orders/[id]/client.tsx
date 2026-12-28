'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Busy, ErrorNote, Sheet, useAction } from '@/components/action'
import { Button, Field, inputStyle, Notice } from '@/components/ui'
import { formatBaht } from '@/domain/money'

export function PayButton({ orderId, amount, disabled }: { orderId: string; amount: number; disabled: boolean }) {
  const router = useRouter()
  const { run, pending, error } = useAction()
  return <><Button tone="chili" full disabled={disabled || pending} onClick={() => run<{ url: string }>(`/api/orders/${orderId}/pay`, {}, { refresh: false, onOk: d => (d.url.startsWith('/') ? router.push(d.url) : window.location.assign(d.url)) })}><Busy on={pending}>{disabled ? 'หมดเวลาชำระแล้ว' : `ชำระ ${formatBaht(amount)}`}</Busy></Button><ErrorNote error={error} /></>
}
export function IssueForm({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState('missing_item')
  const [message, setMessage] = useState('')
  const [sent, setSent] = useState(false)
  const { run, pending, error } = useAction()
  return (
    <>
      {sent && <Notice tone="good">รับเรื่องแล้ว ผู้ดูแลจะตรวจพร้อมประวัติออเดอร์นี้</Notice>}
      <Button full onClick={() => setOpen(true)}>แจ้งปัญหา</Button>
      <Sheet open={open} onOpenChange={setOpen} title="แจ้งปัญหา" description="ถ้าอาหารไม่ปลอดภัย หยุดกินและแจ้งทันที" side="center">
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); void run(`/api/orders/${orderId}/issues`, { kind, message }, { onOk: () => { setOpen(false); setMessage(''); setSent(true) } }) }}>
          <Field label="เรื่อง"><select className={inputStyle} value={kind} onChange={e => setKind(e.target.value)}><option value="missing_item">ของไม่ครบ</option><option value="food_unsafe">อาหารไม่ปลอดภัย</option><option value="late">มาช้า</option><option value="stove">ปัญหาเตา</option><option value="other">อื่น ๆ</option></select></Field>
          <Field label="รายละเอียด"><textarea className={inputStyle} rows={4} required minLength={3} maxLength={1000} value={message} onChange={e => setMessage(e.target.value)} /></Field>
          <ErrorNote error={error} /><Button type="submit" tone="chili" full disabled={pending}><Busy on={pending}>ส่งเรื่อง</Busy></Button>
        </form>
      </Sheet>
    </>
  )
}
export function ScheduleReturn({ orderId, due }: { orderId: string; due: string }) {
  const [at, setAt] = useState(() => new Date(Date.parse(due) + 7 * 3_600_000).toISOString().slice(0, 16))
  const { run, pending, error } = useAction()
  return <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); void run(`/api/orders/${orderId}/return`, { action: 'schedule', at: `${at}:00+07:00` }) }}><div className="min-w-0 flex-1"><Field label="นัดเวลาคืน"><input type="datetime-local" className={inputStyle} required value={at} onChange={e => setAt(e.target.value)} /></Field></div><Button type="submit" disabled={pending}>นัดคืน</Button><div className="w-full"><ErrorNote error={error} /></div></form>
}
