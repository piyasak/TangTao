'use client'
import { Flame, MapPin, Phone, Store } from 'lucide-react'
import { useState } from 'react'
import { ActionButton, type ApiError, api, Busy, ErrorNote, ReasonButton, Sheet, useAction } from '@/components/action'
import { Badge, Button, buttonStyle, Field, inputStyle, Money, Notice, Row, StatusBadge } from '@/components/ui'
import { HOLD_STATUS_TH, ORDER_STATUS_TH } from '@/domain/labels'
import { cn } from '@/lib/cn'

export interface QueueOrder {
  id: string; code: string; status: 'awaiting_store' | 'accepted' | 'preparing' | 'ready' | 'delivered'; version: number; diners: number; fulfillment: string; slotLabel: string; total_satang: number; food_satang: number; delivery_satang: number; deposit_satang: number
  recipient_name: string; phone: string; address: string | null; note: string | null; stove: string | null; hold_status: string; return_status: string | null; dueLabel: string | null; due: boolean; acceptBy: string | null; late: boolean; notes: string | null
  lines: { name: string; qty: number }[]; evidence: { id: string }[]
}
const NEXT = { awaiting_store: ['accept', 'รับออเดอร์'], accepted: ['prepare', 'เริ่มเตรียม'], preparing: ['ready', 'เตรียมเสร็จแล้ว'], ready: ['deliver', 'ยืนยันส่งมอบ'] } as const

export function OpenSwitch({ branchId, open, version }: { branchId: string; open: boolean; version: number }) {
  return <ActionButton tone={open ? 'danger' : 'herb'} url={`/api/merchant/${branchId}/config`} body={{ action: 'open', open: !open, version }}>{open ? 'ปิดรับออเดอร์' : 'เปิดรับออเดอร์'}</ActionButton>
}
export function OrderCard({ o }: { o: QueueOrder }) {
  const [open, setOpen] = useState(false)
  const primary = o.status === 'delivered' ? null : <ActionButton full url={`/api/orders/${o.id}/transition`} body={{ version: o.version, action: NEXT[o.status][0] }}>{NEXT[o.status][1]}</ActionButton>
  return (
    <li data-order={o.code} className={cn('rounded-xl border bg-white p-4', o.late || o.due ? 'border-chili' : 'border-line')}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">#{o.code}</h3>{o.status === 'delivered' ? <StatusBadge status={o.hold_status} labels={HOLD_STATUS_TH} /> : <StatusBadge status={o.status} labels={ORDER_STATUS_TH} />}</div>
      {o.status !== 'delivered' && <p>รอบ {o.slotLabel} · {o.diners} คน</p>}
      {o.status === 'awaiting_store' && <p className={cn('text-label', o.late ? 'font-semibold text-chili' : 'text-muted')}>{o.late ? `เลยเวลารับ ${o.acceptBy} แล้ว` : `รับภายใน ${o.acceptBy}`}</p>}
      {o.status === 'delivered' && o.dueLabel && o.return_status === 'out' && <p className={cn(o.due && 'font-semibold text-chili')}>{o.due ? 'เลยกำหนดคืน' : 'กำหนดคืน'} {o.dueLabel}</p>}
      <p className="mt-1 flex flex-wrap gap-2 text-label text-muted"><span className="inline-flex items-center gap-1">{o.fulfillment === 'delivery' ? <MapPin aria-hidden className="size-4" /> : <Store aria-hidden className="size-4" />}{o.fulfillment === 'delivery' ? 'ส่งที่บ้าน' : 'ลูกค้ามารับ'}</span>{o.stove && <span className="inline-flex items-center gap-1"><Flame aria-hidden className="size-4" />{o.stove}</span>}</p>
      <div className="mt-3 space-y-2">{primary}{o.status === 'delivered' && <StoveStep o={o} />}<Button full onClick={() => setOpen(true)}>ดูรายละเอียด</Button></div>
      <Sheet open={open} onOpenChange={setOpen} title={`#${o.code}`} description={o.slotLabel}>
        <div className="space-y-4">
          <ul className="space-y-1">{o.lines.map(l => <li key={l.name} className="flex justify-between gap-3"><span>{l.name}</span><b className="tnum">× {l.qty}</b></li>)}</ul>
          {o.note && <Notice tone="warn" title="หมายเหตุจากลูกค้า">{o.note}</Notice>}
          <dl className="border-t border-line pt-3"><Row label="ค่าอาหาร"><Money satang={o.food_satang} /></Row><Row label="ค่าส่ง"><Money satang={o.delivery_satang} /></Row><Row label="มัดจำ (พักไว้ ไม่ใช่รายได้)"><Money satang={o.deposit_satang} /></Row><Row label="ลูกค้าจ่ายแล้ว" strong><Money satang={o.total_satang} /></Row></dl>
          <dl className="border-t border-line pt-3"><Row label="ผู้รับ">{o.recipient_name}</Row>{o.address && <Row label="ที่อยู่">{o.address}</Row>}{o.stove && <Row label="เตา">{o.stove}</Row>}{o.dueLabel && <Row label="คืนเตา">{o.dueLabel}</Row>}</dl>
          <a href={`tel:${o.phone}`} className={buttonStyle({ full: true })}><Phone aria-hidden className="size-5" />โทรหาลูกค้า</a>
          {o.status !== 'delivered' && <ReasonButton tone="danger" className="w-full" label="ปฏิเสธออเดอร์" title="ปฏิเสธออเดอร์" description="ลูกค้าจะเห็นเหตุผลนี้ และระบบจะเปิดคำขอคืนเงินเต็มจำนวน" confirm="ปฏิเสธและเปิดคำขอคืนเงิน" url={`/api/orders/${o.id}/transition`} body={{ version: o.version, action: 'reject' }} />}
        </div>
      </Sheet>
    </li>
  )
}

function StoveStep({ o }: { o: QueueOrder }) {
  const url = `/api/orders/${o.id}/return`
  if (o.hold_status === 'out') return <ActionButton full url={url} body={{ action: 'receive' }}>บันทึกว่ารับเตาคืนแล้ว</ActionButton>
  if (o.hold_status === 'cleaning') return <ActionButton full url={url} body={{ action: 'clean' }}>ทำความสะอาดเสร็จ พร้อมใช้</ActionButton>
  if (o.hold_status === 'disputed') return <Notice tone="warn">พักมัดจำไว้ รอผู้ดูแลตัดสิน</Notice>
  return <Inspect o={o} url={url} />
}
function Inspect({ o, url }: { o: QueueOrder; url: string }) {
  const [open, setOpen] = useState(false)
  const [condition, setCondition] = useState<'ok' | 'damaged'>('ok')
  const [notes, setNotes] = useState('')
  const [uploading, setUploading] = useState(false)
  const [upError, setUpError] = useState<ApiError | null>(null)
  const [count, setCount] = useState(o.evidence.length)
  const { run, pending, error } = useAction()
  const upload = async (f: File | undefined) => {
    if (!f) return
    setUploading(true); setUpError(null)
    const r = await api(`/api/orders/${o.id}/evidence`, f)
    setUploading(false)
    if (r.ok) setCount(c => c + 1); else setUpError(r.error)
  }
  return (
    <>
      <Button tone="herb" full onClick={() => setOpen(true)}>ตรวจสภาพเตา</Button>
      <Sheet open={open} onOpenChange={setOpen} title={`ตรวจ ${o.stove}`} description={`ออเดอร์ #${o.code}`}>
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); void run(url, { action: 'inspect', condition, notes }, { onOk: () => setOpen(false) }) }}>
          <Field label="รูปหลักฐาน" hint="JPEG, PNG หรือ WebP ไม่เกิน 5 MB ดูได้เฉพาะลูกค้ารายนี้ ร้าน และผู้ดูแล"><input type="file" accept="image/jpeg,image/png,image/webp" disabled={uploading} className={inputStyle} onChange={e => { void upload(e.target.files?.[0]); e.target.value = '' }} /></Field>
          <p role="status">{uploading ? 'กำลังส่งรูป' : count ? <Badge tone="good">แนบแล้ว {count} รูป</Badge> : <Badge tone="warn">ยังไม่มีรูป</Badge>}</p><ErrorNote error={upError} />
          <fieldset className="space-y-2"><legend className="mb-1 text-label font-medium">ผลการตรวจ</legend>
            {([['ok', 'สภาพดี ครบทุกชิ้น', <>ส่งให้ผู้ดูแลอนุมัติคืนมัดจำ <Money satang={o.deposit_satang} /></>], ['damaged', 'ชำรุดหรือของหาย', <>พักมัดจำไว้ แล้วให้ผู้ดูแลตัดสิน</>]] as const).map(([k, t, d]) => <label key={k} className={cn('flex min-h-12 gap-3 rounded-xl border p-3', condition === k ? 'border-herb bg-herb-soft' : 'border-line')}><input type="radio" name="condition" className="mt-0.5 size-5 accent-herb" checked={condition === k} onChange={() => setCondition(k)} /><span><b className="block font-semibold">{t}</b>{d}</span></label>)}</fieldset>
          <Field label={condition === 'damaged' ? 'อธิบายความเสียหาย' : 'บันทึก (ไม่บังคับ)'}><textarea className={inputStyle} rows={3} maxLength={500} required={condition === 'damaged'} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
          <ErrorNote error={error} /><Button type="submit" tone={condition === 'ok' ? 'herb' : 'danger'} full disabled={pending || uploading || !count}><Busy on={pending}>{condition === 'ok' ? 'ผ่านการตรวจ ส่งขอคืนมัดจำ' : 'เปิดข้อพิพาท'}</Busy></Button>
        </form>
      </Sheet>
    </>
  )
}
