'use client'
import { useState } from 'react'
import { MapPin } from 'lucide-react'
import { Busy, ErrorNote, Sheet, useAction } from '@/components/action'
import { MapPreview, PinPicker } from '@/components/map'
import { Button, Field, inputStyle, Notice } from '@/components/ui'
import { kmTh, type Pin } from '@/domain/geo'

/** Baht text to integer satang without floating point. */
const toSatang = (s: string) => { const [a, b = ''] = s.trim().split('.'); return Number(a || 0) * 100 + Number(b.padEnd(2, '0').slice(0, 2)) }
const toBaht = (n: number) => (n % 100 ? `${Math.floor(n / 100)}.${String(n % 100).padStart(2, '0')}` : String(n / 100))
const MONEY = { inputMode: 'decimal' as const, pattern: '\\d+(\\.\\d{1,2})?', required: true, className: inputStyle }
const Check = ({ label, ...p }: { label: string } & React.ComponentProps<'input'>) => <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-6 accent-herb" {...p} />{label}</label>

export function ProfileForm({ url, b }: { url: string; b: { version: number; name: string; phone: string; address: string; fee: number; deposit: number; delivery: boolean; pickup: boolean; returnTime: string; pin: Pin | null; radiusM: number; center: Pin } }) {
  const [pin, setPin] = useState(b.pin)
  const [picking, setPicking] = useState(false)
  const [noMap, setNoMap] = useState(false)
  const { run, pending, error } = useAction()
  const [saved, setSaved] = useState(false)
  return (
    <form className="space-y-3" onChange={() => setSaved(false)} onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); const s = (k: string) => String(f.get(k)); void run(url, { action: 'profile', version: b.version, name: s('name'), phone: s('phone').replace(/\D/g, ''), address: s('address'), deliveryFeeSatang: toSatang(s('fee')), depositSatang: toSatang(s('deposit')), deliveryEnabled: f.has('delivery'), pickupEnabled: f.has('pickup'), returnTime: s('returnTime'), deliveryRadiusM: Number(s('radius')), ...(pin ? { pin } : {}) }, { onOk: () => setSaved(true) }) }}>
      <Field label="ชื่อร้าน"><input name="name" className={inputStyle} required maxLength={80} defaultValue={b.name} /></Field>
      <Field label="เบอร์ที่ลูกค้าโทรหา"><input name="phone" type="tel" className={inputStyle} required defaultValue={b.phone} /></Field>
      <Field label="ที่อยู่ร้าน"><textarea name="address" className={inputStyle} rows={2} required maxLength={300} defaultValue={b.address} /></Field>
      <div className="space-y-2"><p className="text-label font-medium">ตำแหน่งร้านบนแผนที่</p>{pin && <MapPreview pin={pin} label="ตำแหน่งร้าน" />}{noMap && <Notice tone="warn">แผนที่โหลดไม่ขึ้น บันทึกข้อมูลอื่นก่อนได้</Notice>}<Button full tone={pin ? 'plain' : 'herb'} onClick={() => setPicking(true)}><MapPin aria-hidden className="size-5" />{pin ? 'ย้ายหมุดร้าน' : 'ปักหมุดร้าน'}</Button></div>
      <PinPicker open={picking} onOpenChange={setPicking} value={pin} start={b.center} title="ปักหมุดร้าน" confirm="ร้านอยู่ตรงนี้" onPick={p => { setPin(p); setSaved(false) }} onFail={() => setNoMap(true)} />
      <Field label="ส่งไกลสุด" hint="ใช้เมื่อปักหมุดร้านแล้ว ลูกค้าที่อยู่ไกลกว่านี้จะเลือกส่งไม่ได้"><select name="radius" className={inputStyle} defaultValue={b.radiusM}>{[...new Set([3000, 5000, 10_000, 15_000, 20_000, b.radiusM])].sort((x, y) => x - y).map(m => <option key={m} value={m}>{kmTh(m)}</option>)}</select></Field>
      <div className="grid gap-3 sm:grid-cols-3"><Field label="ค่าส่ง (บาท)"><input name="fee" {...MONEY} defaultValue={toBaht(b.fee)} /></Field><Field label="มัดจำเตา (บาท)"><input name="deposit" {...MONEY} defaultValue={toBaht(b.deposit)} /></Field><Field label="คืนเตาวันถัดไป"><input name="returnTime" type="time" className={inputStyle} required defaultValue={b.returnTime} /></Field></div>
      <div className="flex flex-wrap gap-x-6"><Check name="delivery" label="ส่งที่บ้าน" defaultChecked={b.delivery} /><Check name="pickup" label="รับเอง" defaultChecked={b.pickup} /></div>
      <ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending}><Busy on={pending}>{saved ? 'บันทึกแล้ว' : 'บันทึกข้อมูลร้าน'}</Busy></Button>
    </form>
  )
}
export function MenuForm({ url, m }: { url: string; m?: { id: string; version: number; category: string; kind: string; name: string; description: string; price: number; grams: number; active: boolean } }) {
  const [open, setOpen] = useState(false)
  const [kind, setKind] = useState(m?.kind ?? 'set')
  const { run, pending, error } = useAction()
  return (
    <>
      <Button tone={m ? 'plain' : 'herb'} aria-label={m ? `แก้ไข ${m.name}` : undefined} onClick={() => setOpen(true)}>{m ? 'แก้ไข' : 'เพิ่มเมนู'}</Button>
      <Sheet open={open} onOpenChange={setOpen} title={m ? 'แก้ไขเมนู' : 'เพิ่มเมนู'} description="ราคาใหม่มีผลกับออเดอร์ถัดไป ลูกค้าที่กำลังสั่งจะเห็นส่วนต่างก่อนยืนยัน">
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(url, { action: 'menu', ...(m ? { id: m.id, version: m.version } : {}), category: f.get('category'), kind, name: f.get('name'), description: f.get('description'), priceSatang: toSatang(String(f.get('price'))), gramsPerPerson: Number(f.get('grams') ?? 0), active: f.has('active') }, { onOk: () => setOpen(false) }) }}>
          <Field label="ชื่อเมนู"><input name="name" className={inputStyle} required maxLength={120} defaultValue={m?.name} /></Field>
          <Field label="ชนิดรายการ"><select className={inputStyle} value={kind} onChange={e => setKind(e.target.value)}><option value="set">ชุดอาหาร คิดต่อคน</option><option value="addon">ของเพิ่ม คิดต่อชิ้น</option></select></Field>
          <Field label="ประเภท"><select name="category" className={inputStyle} defaultValue={m?.category ?? 'grill'}><option value="grill">หมูกระทะ</option><option value="shabu">ชาบู</option><option value="jaew">แจ่วฮ้อน</option></select></Field>
          <Field label="ราคา (บาท)"><input name="price" {...MONEY} defaultValue={m ? toBaht(m.price) : ''} /></Field>
          {kind === 'set' && <Field label="น้ำหนักเนื้อต่อคน (กรัม)"><input name="grams" type="number" min={0} max={3000} className={inputStyle} required defaultValue={m?.grams ?? 250} /></Field>}
          <Field label="รายละเอียด"><textarea name="description" className={inputStyle} rows={3} maxLength={300} defaultValue={m?.description} /></Field>
          <Check name="active" label="เปิดขาย" defaultChecked={m?.active ?? true} />
          <ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending}><Busy on={pending}>บันทึกเมนู</Busy></Button>
        </form>
      </Sheet>
    </>
  )
}
export function SlotForm({ url, today, tomorrow }: { url: string; today: string; tomorrow: string }) {
  const { run, pending, error } = useAction()
  return <form className="flex flex-wrap items-end gap-2" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(url, { action: 'slot', date: f.get('date'), time: f.get('time'), capacity: Number(f.get('capacity')), active: true }) }}>
    <div className="min-w-36 flex-1"><Field label="วันที่"><input name="date" type="date" min={today} defaultValue={tomorrow} required className={inputStyle} /></Field></div><div className="min-w-28 flex-1"><Field label="เวลา"><input name="time" type="time" defaultValue="17:00" required className={inputStyle} /></Field></div><div className="w-24"><Field label="รับกี่คิว"><input name="capacity" type="number" min={1} max={500} defaultValue={8} required className={inputStyle} /></Field></div>
    <Button type="submit" tone="herb" disabled={pending}>เพิ่มรอบ</Button><div className="w-full"><ErrorNote error={error} /></div>
  </form>
}
export function SlotRow({ url, s }: { url: string; s: { id: string; label: string; capacity: number; active: boolean; left: number | null } }) {
  const [cap, setCap] = useState(String(s.capacity))
  const { run, pending, error } = useAction()
  const save = (active: boolean) => run(url, { action: 'slot', id: s.id, capacity: Number(cap), active })
  return <li className="py-2"><div className="flex flex-wrap items-center gap-2"><span className="min-w-0 flex-1">{s.label}<span className="block text-label text-muted">{!s.active ? 'ปิดรอบ' : s.left === null ? 'เลยเวลาปิดรับ' : `ว่าง ${s.left} คิว`}</span></span><input aria-label={`ความจุ ${s.label}`} type="number" min={0} max={500} className={`${inputStyle} w-20!`} value={cap} onChange={e => setCap(e.target.value)} /><Button disabled={pending || cap === String(s.capacity) || cap === ''} onClick={() => save(s.active)}>บันทึก</Button><Button disabled={pending} onClick={() => save(!s.active)}>{s.active ? 'ปิดรอบ' : 'เปิดรอบ'}</Button></div><ErrorNote error={error} /></li>
}
export function StoveForm({ url }: { url: string }) {
  const { run, pending, error } = useAction()
  return <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); const form = e.currentTarget; void run(url, { action: 'stove', code: new FormData(form).get('code'), retired: false }, { onOk: () => form.reset() }) }}><div className="flex-1"><Field label="รหัสเตาใหม่"><input name="code" className={inputStyle} required maxLength={30} placeholder="เช่น เตา 04" /></Field><ErrorNote error={error} /></div><Button type="submit" tone="herb" disabled={pending}>เพิ่มเตา</Button></form>
}
