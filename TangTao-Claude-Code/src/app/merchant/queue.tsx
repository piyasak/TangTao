'use client'
import { Bike, Camera, Copy, Flame, MapPin, Navigation, Phone, Store } from 'lucide-react'
import { useState } from 'react'
import { ActionButton, type ApiError, api, Busy, ErrorNote, ReasonButton, Sheet, useAction } from '@/components/action'
import { PhraseChips } from '@/components/choose'
import { MapPreview } from '@/components/map'
import { Badge, Button, buttonStyle, Field, inputStyle, Money, Notice, Row, StatusBadge } from '@/components/ui'
import { bookingLink, type Carrier, CARRIER_KEYS, CARRIERS, carrierTh } from '@/domain/carriers'
import { mapsLink, navigateLink, pinOf } from '@/domain/geo'
import { HOLD_STATUS_TH, ORDER_STATUS_TH } from '@/domain/labels'
import { cn } from '@/lib/cn'
import { smallerPhoto } from '@/lib/photo'

export interface QueueOrder {
  id: string; code: string; status: 'awaiting_store' | 'accepted' | 'preparing' | 'ready' | 'delivered'; version: number; diners: number | null; sets: number | null; fulfillment: string; slotLabel: string; total_satang: number; food_satang: number; delivery_satang: number; deposit_satang: number
  recipient_name: string; phone: string; address: string | null; note: string | null; stove: string | null; hold_status: string; return_status: string | null; dueLabel: string | null; due: boolean; acceptBy: string | null; acceptLeft: number; late: boolean; notes: string | null
  lat: number | null; lng: number | null; carrier: Carrier | null; tracking_url: string | null
  lines: { name: string; qty: number }[]; evidence: { id: string }[]
}
const NEXT = { awaiting_store: ['accept', 'รับออเดอร์'], accepted: ['prepare', 'เริ่มเตรียม'], preparing: ['ready', 'เตรียมเสร็จแล้ว'], ready: ['deliver', 'ยืนยันส่งมอบ'] } as const

export function OpenSwitch({ branchId, open, version }: { branchId: string; open: boolean; version: number }) {
  return <ActionButton tone={open ? 'danger' : 'herb'} url={`/api/merchant/${branchId}/config`} body={{ action: 'open', open: !open, version }}>{open ? 'ปิดรับออเดอร์' : 'เปิดรับออเดอร์'}</ActionButton>
}
export function OrderCard({ o, shopAddress }: { o: QueueOrder; shopAddress: string }) {
  const [open, setOpen] = useState(false)
  const pin = pinOf(o)
  const ships = o.fulfillment === 'delivery' && ['accepted', 'preparing', 'ready'].includes(o.status)
  const primary = o.status === 'delivered' || (ships && o.status === 'ready' && !o.carrier) ? null : <ActionButton full url={`/api/orders/${o.id}/transition`} body={{ version: o.version, action: NEXT[o.status][0] }}>{NEXT[o.status][1]}</ActionButton>
  return (
    <li data-order={o.code} className={cn('rounded-xl border bg-white p-4', o.late || o.due ? 'border-chili' : 'border-line')}>
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">#{o.code}</h3>{o.status === 'delivered' ? <StatusBadge status={o.hold_status} labels={HOLD_STATUS_TH} /> : <StatusBadge status={o.status} labels={ORDER_STATUS_TH} />}</div>
      {o.status !== 'delivered' && <p className="text-[1.1875rem] font-semibold">{o.slotLabel} · {o.sets ? `${o.sets} ชุด` : `${o.diners} คน`}</p>}
      {o.status === 'awaiting_store' && <p className={o.late || o.acceptLeft <= 3 ? 'font-semibold text-chili' : 'text-muted'}>{o.late ? `เลยเวลารับ ${o.acceptBy} แล้ว` : `เหลือเวลารับ ${o.acceptLeft} นาที`}</p>}
      {o.status !== 'delivered' && <ul className="my-2 space-y-0.5 border-y border-line py-2">{o.lines.map(l => <li key={l.name} className="flex justify-between gap-3 font-medium"><span>{l.name}</span><b className="tnum">× {l.qty}</b></li>)}</ul>}
      {o.status !== 'delivered' && o.note && <p className="mb-2 rounded-lg bg-yolk-soft px-3 py-2"><span className="sr-only">หมายเหตุจากลูกค้า: </span>{o.note}</p>}
      {o.status === 'delivered' && o.dueLabel && o.return_status === 'out' && <p className={cn(o.due && 'font-semibold text-chili')}>{o.due ? 'เลยกำหนดคืน' : 'กำหนดคืน'} {o.dueLabel}</p>}
      <p className="mt-1 flex flex-wrap gap-2 text-label text-muted"><span className="inline-flex items-center gap-1">{o.fulfillment === 'delivery' ? <MapPin aria-hidden className="size-4" /> : <Store aria-hidden className="size-4" />}{o.fulfillment === 'delivery' ? 'ส่งที่บ้าน' : 'ลูกค้ามารับ'}</span>{o.stove && <span className="inline-flex items-center gap-1"><Flame aria-hidden className="size-4" />{o.stove}</span>}{ships && o.carrier && <span className="inline-flex items-center gap-1"><Bike aria-hidden className="size-4" />{carrierTh(o.carrier)}</span>}</p>
      <div className="mt-3 space-y-2">{primary}{ships && <Dispatch o={o} shopAddress={shopAddress} />}{ships && o.status === 'ready' && o.carrier === 'own' && pin && <a href={navigateLink(pin)} target="_blank" rel="noopener noreferrer" className={buttonStyle({ full: true })}><Navigation aria-hidden className="size-5" />นำทางไปส่ง</a>}{o.status === 'delivered' && <StoveStep o={o} />}{o.due && <a href={`tel:${o.phone}`} className={buttonStyle({ full: true })}><Phone aria-hidden className="size-5" />โทรตามเตา</a>}
        <div className="flex gap-2"><Button className="flex-1" onClick={() => setOpen(true)}>ดูรายละเอียด</Button>{o.status === 'awaiting_store' && <Reject o={o} />}</div></div>
      <Sheet open={open} onOpenChange={setOpen} title={`#${o.code}`} description={o.slotLabel}>
        <div className="space-y-4">
          <ul className="space-y-1">{o.lines.map(l => <li key={l.name} className="flex justify-between gap-3"><span>{l.name}</span><b className="tnum">× {l.qty}</b></li>)}</ul>
          {o.note && <Notice tone="warn" title="หมายเหตุจากลูกค้า">{o.note}</Notice>}
          <dl className="border-t border-line pt-3"><Row label="ค่าอาหาร"><Money satang={o.food_satang} /></Row><Row label="ค่าส่ง"><Money satang={o.delivery_satang} /></Row><Row label="มัดจำ (พักไว้ ไม่ใช่รายได้)"><Money satang={o.deposit_satang} /></Row><Row label="ลูกค้าจ่ายแล้ว" strong><Money satang={o.total_satang} /></Row></dl>
          <dl className="border-t border-line pt-3"><Row label="ผู้รับ">{o.recipient_name}</Row>{o.address && <Row label="จุดสังเกต">{o.address}</Row>}{o.stove && <Row label="เตา">{o.stove}</Row>}{o.dueLabel && <Row label="คืนเตา">{o.dueLabel}</Row>}</dl>
          {pin && <><MapPreview pin={pin} label={`จุดส่งของ #${o.code}`} /><a href={navigateLink(pin)} target="_blank" rel="noopener noreferrer" className={buttonStyle({ full: true })}><Navigation aria-hidden className="size-5" />นำทางด้วย Google Maps</a></>}
          <a href={`tel:${o.phone}`} className={buttonStyle({ full: true })}><Phone aria-hidden className="size-5" />โทรหาลูกค้า</a>
          {o.status !== 'delivered' && o.status !== 'awaiting_store' && <Reject o={o} />}
        </div>
      </Sheet>
    </li>
  )
}

const Reject = ({ o }: { o: QueueOrder }) => <ReasonButton tone="danger" className="flex-1" presets={['วัตถุดิบหมด', 'คิวเต็ม', 'ส่งไม่ถึงจุดนี้', 'ร้านปิดกะทันหัน']} label="ปฏิเสธออเดอร์" title="ปฏิเสธออเดอร์" description="ลูกค้าจะเห็นเหตุผลนี้ และระบบจะเปิดคำขอคืนเงินเต็มจำนวน" confirm="ปฏิเสธและเปิดคำขอคืนเงิน" url={`/api/orders/${o.id}/transition`} body={{ version: o.version, action: 'reject' }} />

/** The store picks who carries this order. Outside riders are booked and paid in their own app. */
function Dispatch({ o, shopAddress }: { o: QueueOrder; shopAddress: string }) {
  const [open, setOpen] = useState(false)
  const [carrier, setCarrier] = useState<Carrier>(o.carrier ?? 'own')
  const [link, setLink] = useState(o.tracking_url ?? '')
  const [copied, setCopied] = useState('')
  const { run, pending, error } = useAction()
  const pin = pinOf(o)
  const dropoff = o.address && !pin ? o.address : pin ? `${pin.lat},${pin.lng}` : ''
  const brief = [`#${o.code} ${o.recipient_name} ${o.phone}`, o.address, pin && mapsLink(pin), o.note].filter(Boolean).join('\n')
  const book = bookingLink(carrier, { pickup: shopAddress, dropoff })
  const tracked = CARRIERS[carrier].tracking.length > 0
  const copy = async () => { try { await navigator.clipboard.writeText(brief); setCopied('คัดลอกแล้ว วางในแอปไรเดอร์ได้เลย') } catch { setCopied(brief) } }
  return (
    <>
      <Button tone={o.status === 'ready' && !o.carrier ? 'herb' : 'plain'} full onClick={() => { setCarrier(o.carrier ?? 'own'); setLink(o.tracking_url ?? ''); setCopied(''); setOpen(true) }}><Bike aria-hidden className="size-5" />{o.carrier ? 'เปลี่ยนวิธีส่ง' : 'เลือกวิธีส่ง'}</Button>
      <Sheet open={open} onOpenChange={setOpen} title={`ส่ง #${o.code}`} description={`รอบ ${o.slotLabel}`}>
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); void run(`/api/orders/${o.id}/dispatch`, { carrier, ...(tracked && link.trim() ? { trackingUrl: link.trim() } : {}) }, { onOk: () => setOpen(false) }) }}>
          {pin ? <MapPreview pin={pin} label={`จุดส่งของ #${o.code}`} /> : <Notice tone="warn" title="ลูกค้าไม่ได้ปักหมุด">{o.address}</Notice>}
          <fieldset className="grid grid-cols-2 gap-2"><legend className="mb-1 text-label font-medium">ใครเป็นคนส่ง</legend>{CARRIER_KEYS.map(k => <label key={k} className={cn('flex min-h-14 cursor-pointer items-center justify-center rounded-xl border px-2 text-center has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-herb', carrier === k ? 'border-herb bg-herb-soft font-semibold' : 'border-line')}><input type="radio" className="sr-only" name="carrier" checked={carrier === k} onChange={() => { setCarrier(k); setLink(k === o.carrier ? o.tracking_url ?? '' : '') }} />{CARRIERS[k].label}</label>)}</fieldset>
          {carrier === 'own' ? pin && <a href={navigateLink(pin)} target="_blank" rel="noopener noreferrer" className={buttonStyle({ full: true })}><Navigation aria-hidden className="size-5" />นำทางด้วย Google Maps</a>
            : <div className="space-y-2">
              <p className="text-label text-muted">ลูกค้าจ่ายค่าส่งให้ร้านแล้ว <Money satang={o.delivery_satang} /> ค่าไรเดอร์จริงร้านจ่ายในแอปนั้น</p>
              <Button full onClick={() => void copy()}><Copy aria-hidden className="size-5" />คัดลอกข้อมูลให้ไรเดอร์</Button>{copied && <p role="status" className="whitespace-pre-line break-all text-label text-muted">{copied}</p>}
              {book && <a href={book} target="_blank" rel="noopener noreferrer" className={buttonStyle({ full: true })}>เปิด {CARRIERS[carrier].label}</a>}
              {carrier === 'lalamove' && <p className="text-label text-muted">ลิงก์นี้ส่งต้นทางและปลายทางไปให้ ตรวจหมุด ราคา และชนิดรถก่อนกดจอง ถ้าช่องว่างอยู่ ให้วางข้อมูลที่คัดลอกไว้</p>}
            </div>}
          {tracked && <Field label="ลิงก์ติดตาม (ไม่บังคับ)" hint="ลูกค้าจะกดดูตำแหน่งไรเดอร์ได้"><input className={inputStyle} type="url" inputMode="url" maxLength={500} placeholder="https://" value={link} onChange={e => setLink(e.target.value)} /></Field>}
          <ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending}><Busy on={pending}>{carrier === 'own' ? 'ร้านส่งเอง' : `บันทึกว่าส่งกับ ${CARRIERS[carrier].label}`}</Busy></Button>
        </form>
      </Sheet>
    </>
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
    const r = await api(`/api/orders/${o.id}/evidence`, await smallerPhoto(f))
    setUploading(false)
    if (r.ok) setCount(c => c + 1); else setUpError(r.error)
  }
  return (
    <>
      <Button tone="herb" full onClick={() => setOpen(true)}>ตรวจสภาพเตา</Button>
      <Sheet open={open} onOpenChange={setOpen} title={`ตรวจ ${o.stove}`} description={`ออเดอร์ #${o.code}`}>
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); void run(url, { action: 'inspect', condition, notes }, { onOk: () => setOpen(false) }) }}>
          <div><label className={cn(buttonStyle({ tone: count ? 'plain' : 'herb', full: true }), 'relative min-h-16 cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-herb')}><Camera aria-hidden className="size-6" />{count ? 'เพิ่มอีกรูป' : 'ถ่ายรูปเตา'}<input type="file" aria-label="รูปหลักฐาน" accept="image/jpeg,image/png,image/webp" disabled={uploading} className="sr-only" onChange={e => { void upload(e.target.files?.[0]); e.target.value = '' }} /></label><p className="mt-1 text-label text-muted">ดูได้เฉพาะลูกค้ารายนี้ ร้าน และผู้ดูแล</p></div>
          <p role="status">{uploading ? 'กำลังส่งรูป' : count ? <Badge tone="good">แนบแล้ว {count} รูป</Badge> : <Badge tone="warn">ยังไม่มีรูป</Badge>}</p><ErrorNote error={upError} />
          <fieldset className="space-y-2"><legend className="mb-1 text-label font-medium">ผลการตรวจ</legend>
            {([['ok', 'สภาพดี ครบทุกชิ้น', <>ส่งให้ผู้ดูแลอนุมัติคืนมัดจำ <Money satang={o.deposit_satang} /></>], ['damaged', 'ชำรุดหรือของหาย', <>พักมัดจำไว้ แล้วให้ผู้ดูแลตัดสิน</>]] as const).map(([k, t, d]) => <label key={k} className={cn('flex min-h-12 gap-3 rounded-xl border p-3', condition === k ? 'border-herb bg-herb-soft' : 'border-line')}><input type="radio" name="condition" className="mt-0.5 size-5 accent-herb" checked={condition === k} onChange={() => setCondition(k)} /><span><b className="block font-semibold">{t}</b>{d}</span></label>)}</fieldset>
          {condition === 'damaged' && <PhraseChips legend="เสียหายตรงไหน" phrases={['ขาเตาหัก', 'กระทะบุบหรือเป็นรอย', 'เตาไม่ติด', 'ของไม่ครบ', 'หายทั้งชุด']} value={notes} onChange={setNotes} />}
          <Field label={condition === 'damaged' ? 'อธิบายความเสียหาย' : 'บันทึก (ไม่บังคับ)'}><textarea className={inputStyle} rows={3} maxLength={500} required={condition === 'damaged'} value={notes} onChange={e => setNotes(e.target.value)} /></Field>
          <ErrorNote error={error} /><Button type="submit" tone={condition === 'ok' ? 'herb' : 'danger'} full disabled={pending || uploading || !count}><Busy on={pending}>{condition === 'ok' ? 'ผ่านการตรวจ ส่งขอคืนมัดจำ' : 'เปิดข้อพิพาท'}</Busy></Button>
        </form>
      </Sheet>
    </>
  )
}
