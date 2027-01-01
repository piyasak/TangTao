'use client'
import { QrHelp } from '@/components/qr-help'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { Busy, ErrorNote, Sheet, useAction } from '@/components/action'
import { Choice } from '@/components/choose'
import { Button, Field, inputStyle, Notice } from '@/components/ui'
import { formatBaht } from '@/domain/money'

export function PayButton({ orderId, amount, qr, card, disabled }: { orderId: string; amount: number; qr: boolean; card: boolean; disabled: boolean }) {
  const router = useRouter()
  const { run, pending, error } = useAction()
  return <>{qr && !disabled && <QrHelp card={card} />}<Button tone="chili" full disabled={disabled || pending} onClick={() => run<{ url: string }>(`/api/orders/${orderId}/pay`, {}, { refresh: false, onOk: d => (d.url.startsWith('/') ? router.push(d.url) : window.location.assign(d.url)) })}><Busy on={pending}>{disabled ? 'หมดเวลาชำระแล้ว' : `ชำระ ${formatBaht(amount)}`}</Busy></Button><ErrorNote error={error} /></>
}
const ISSUES: Record<string, string> = { missing_item: 'ของไม่ครบ', food_unsafe: 'อาหารไม่ปลอดภัย', late: 'มาช้า', stove: 'ปัญหาเตา', other: 'อื่น ๆ' }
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
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); void run(`/api/orders/${orderId}/issues`, { kind, message: message.trim().length >= 3 ? message : ISSUES[kind] }, { onOk: () => { setOpen(false); setMessage(''); setSent(true) } }) }}>
          <Choice legend="เรื่องอะไร" name="kind" value={kind} onChange={setKind} options={Object.entries(ISSUES).map(([k, t]) => [k, t])} />
          <Field label={kind === 'other' ? 'รายละเอียด' : 'รายละเอียด (ไม่บังคับ)'}><textarea className={inputStyle} rows={3} required={kind === 'other'} minLength={3} maxLength={1000} value={message} onChange={e => setMessage(e.target.value)} /></Field>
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
