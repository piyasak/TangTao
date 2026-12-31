'use client'
import { useState } from 'react'
import { MapPin, Minus, Plus } from 'lucide-react'
import { ActionButton, Busy, ErrorNote, Sheet, useAction } from '@/components/action'
import { Choice, PickMany } from '@/components/choose'
import { MapPreview, PinPicker } from '@/components/map'
import type { Photo } from '@/components/menu-photo'
import { Button, Field, inputStyle, Notice } from '@/components/ui'
import { kmTh, type Pin } from '@/domain/geo'
import { SECTION_TH, SECTIONS, type Section } from '@/domain/labels'
import { type AiHelp, PhotoField } from './photo'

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
      <div className="space-y-2"><p className="text-label font-medium">ตำแหน่งร้านบนแผนที่</p>{pin && <MapPreview pin={pin} label="ตำแหน่งร้าน" onMove={() => setPicking(true)} />}{pin && (pin.lat !== b.pin?.lat || pin.lng !== b.pin.lng) && !saved && <Notice tone="warn">ย้ายหมุดแล้ว กดบันทึกด้านล่างเพื่อใช้ตำแหน่งใหม่</Notice>}{noMap && <Notice tone="warn">แผนที่โหลดไม่ขึ้น บันทึกข้อมูลอื่นก่อนได้</Notice>}<Button full tone={pin ? 'plain' : 'herb'} onClick={() => setPicking(true)}><MapPin aria-hidden className="size-5" />{pin ? 'ย้ายหมุดร้าน' : 'ปักหมุดร้าน'}</Button></div>
      <PinPicker open={picking} onOpenChange={setPicking} value={pin} start={b.center} title="ปักหมุดร้าน" confirm="ร้านอยู่ตรงนี้" onPick={p => { setPin(p); setSaved(false) }} onFail={() => setNoMap(true)} />
      <Field label="ส่งไกลสุด" hint="ใช้เมื่อปักหมุดร้านแล้ว ลูกค้าที่อยู่ไกลกว่านี้จะเลือกส่งไม่ได้"><select name="radius" className={inputStyle} defaultValue={b.radiusM}>{[...new Set([3000, 5000, 10_000, 15_000, 20_000, b.radiusM])].sort((x, y) => x - y).map(m => <option key={m} value={m}>{kmTh(m)}</option>)}</select></Field>
      <div className="grid gap-3 sm:grid-cols-3"><Field label="ค่าส่ง (บาท)"><input name="fee" {...MONEY} defaultValue={toBaht(b.fee)} /></Field><Field label="มัดจำเตา (บาท)"><input name="deposit" {...MONEY} defaultValue={toBaht(b.deposit)} /></Field><Field label="คืนเตาวันถัดไป"><input name="returnTime" type="time" className={inputStyle} required defaultValue={b.returnTime} /></Field></div>
      <div className="flex flex-wrap gap-x-6"><Check name="delivery" label="ส่งที่บ้าน" defaultChecked={b.delivery} /><Check name="pickup" label="รับเอง" defaultChecked={b.pickup} /></div>
      <ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending}><Busy on={pending}>{saved ? 'บันทึกแล้ว' : 'บันทึกข้อมูลร้าน'}</Busy></Button>
    </form>
  )
}
interface MenuRow { id: string; version: number; category: string; kind: string; name: string; description: string; price: number; per: string; grams: number; active: boolean; section: Section | null; photo: Photo | null }
const branchUrl = (configUrl: string) => configUrl.replace(/\/config$/, '')
export function MenuForm({ url, m, ai }: { url: string; m?: MenuRow; ai: AiHelp }) {
  const [photo, setPhoto] = useState(m?.photo ?? null)
  const [name, setName] = useState(m?.name ?? '')
  const [description, setDescription] = useState(m?.description ?? '')
  const [category, setCategory] = useState(m?.category ?? 'grill')
  const [open, setOpen] = useState(false)
  const [section, setSection] = useState<Section>(m?.section ?? 'other')
  const [per, setPer] = useState(m?.per ?? 'person')
  const kind = m?.kind ?? 'set', whole = kind === 'set' && per === 'set'
  const { run, pending, error } = useAction()
  return (
    <>
      <Button tone={m ? 'plain' : 'herb'} aria-label={m ? `แก้ไข ${m.name}` : undefined} onClick={() => setOpen(true)}>{m ? 'แก้ไข' : 'เพิ่มชุด'}</Button>
      <Sheet open={open} onOpenChange={setOpen} title={m ? 'แก้ไขเมนู' : 'เพิ่มชุดอาหาร'} description="ราคาใหม่มีผลกับออเดอร์ถัดไป ลูกค้าที่กำลังสั่งจะเห็นส่วนต่างก่อนยืนยัน">
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); const f = new FormData(e.currentTarget); void run(url, { action: 'menu', ...(m ? { id: m.id, version: m.version } : {}), category, kind, ...(kind === 'addon' ? { section } : {}), name, description, ...(photo ? { photoId: photo.id } : {}), priceSatang: toSatang(String(f.get('price'))), pricePer: whole ? 'set' : 'person', gramsPerPerson: Number(f.get('grams') ?? 0), active: f.has('active') }, { onOk: () => { setOpen(false); if (!m) { setPhoto(null); setName(''); setDescription('') } } }) }}>
          <Field label="ชื่อเมนู"><input name="name" className={inputStyle} required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></Field>
          <PhotoField branchUrl={branchUrl(url)} ai={ai} dish={{ name, description, kind }} value={photo} onChange={setPhoto} onSuggest={x => { setName(x.name); setDescription(x.description); setSection(x.section as Section); setCategory(x.category) }} />
          {kind === 'addon' ? <Choice legend="หมวด" name="section" value={section} onChange={v => setSection(v as Section)} options={SECTIONS.map(k => [k, SECTION_TH[k]])} />
          : <Choice legend="ประเภท" name="category" value={category} onChange={setCategory} options={[['grill', 'หมูกระทะ'], ['shabu', 'ชาบู'], ['jaew', 'แจ่วฮ้อน']]} />}
          {kind === 'set' && <Choice legend="คิดราคา" name="per" value={per} onChange={setPer} options={[['person', 'ต่อคน'], ['set', 'ต่อชุด ราคาเดียว']]} />}
          <Field label={whole ? 'ราคาต่อชุด (บาท)' : kind === 'set' ? 'ราคาต่อคน (บาท)' : 'ราคา (บาท)'} hint={whole ? 'กินกี่คนก็ราคาเท่ากัน บอกในรายละเอียดได้ว่าเหมาะกับกี่คน' : undefined}><input name="price" {...MONEY} defaultValue={m ? toBaht(m.price) : ''} /></Field>
          {kind === 'set' && <Field label={whole ? 'น้ำหนักเนื้อทั้งชุด (กรัม)' : 'น้ำหนักเนื้อต่อคน (กรัม)'}><input key={per} name="grams" type="number" min={0} max={20000} className={inputStyle} required defaultValue={m && per === m.per ? m.grams : whole ? '' : 250} /></Field>}
          <Field label="รายละเอียด (ไม่บังคับ)"><textarea name="description" className={inputStyle} rows={3} maxLength={300} value={description} onChange={e => setDescription(e.target.value)} /></Field>
          <Check name="active" label="เปิดขาย" defaultChecked={m?.active ?? true} />
          <ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending || (!m && !photo)}><Busy on={pending}>{m || photo ? 'บันทึกเมนู' : 'ใส่รูปก่อนบันทึก'}</Busy></Button>
        </form>
      </Sheet>
    </>
  )
}
const IDEAS: Record<Section, string[]> = {
  pork: ['สามชั้นสไลซ์', 'หมูหมัก', 'สันคอหมู', 'หมูเด้ง', 'ตับหมู', 'เบคอน'], beef: ['เนื้อสไลซ์', 'เนื้อใบพาย', 'เนื้อหมัก', 'เสือร้องไห้', 'ลิ้นวัว', 'ผ้าขี้ริ้ว'], meat: ['ไก่หมัก', 'ไก่สไลซ์', 'ไส้กรอก'], seafood: ['กุ้งสด', 'ปลาหมึก', 'หอยแมลงภู่', 'ปลาดอลลี่', 'ลูกชิ้นปลา', 'ปูอัด'],
  vegetable: ['ผักรวม', 'ผักบุ้ง', 'กะหล่ำปลี', 'ข้าวโพดอ่อน', 'เห็ดเข็มทอง', 'เห็ดออรินจิ'], noodle: ['วุ้นเส้น', 'บะหมี่', 'มาม่า', 'อุด้ง', 'ข้าวสวย', 'ไข่ไก่'],
  sauce: ['น้ำจิ้มสุกี้', 'น้ำจิ้มซีฟู้ด', 'น้ำจิ้มแจ่ว', 'น้ำซุปเพิ่ม', 'กระเทียมพริก'], drink: ['น้ำเปล่า', 'น้ำแข็ง', 'โค้ก', 'ชามะนาว'], other: ['ถ่านเพิ่ม', 'ชุดจานชาม', 'มันหมู'],
}
/** À la carte: tap a section, a name and a price, and it is on sale. The sheet stays open for the next one. */
export function ALaCarteForm({ url, have, ai }: { url: string; have: string[]; ai: AiHelp }) {
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [open, setOpen] = useState(false)
  const [section, setSection] = useState<Section>('pork')
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [added, setAdded] = useState('')
  const { run, pending, error, clear } = useAction()
  const ideas = IDEAS[section].filter(n => !have.includes(n))
  return (
    <>
      <Button tone="herb" onClick={() => { setAdded(''); clear(); setOpen(true) }}>เพิ่มรายการ</Button>
      <Sheet open={open} onOpenChange={setOpen} title="เพิ่มเมนูสั่งแยก" description="à la carte ลูกค้าเลือกเพิ่มจากชุด คิดราคาต่อชิ้น">
        <form className="space-y-4" onSubmit={e => { e.preventDefault(); const n = name.trim(); void run(url, { action: 'menu', category: 'grill', kind: 'addon', section, name: n, ...(photo ? { photoId: photo.id } : {}), priceSatang: toSatang(price), gramsPerPerson: 0, active: true }, { onOk: () => { setAdded(`เพิ่ม “${n}” แล้ว เพิ่มรายการต่อไปได้เลย`); setName(''); setPrice(''); setPhoto(null) } }) }}>
          {added && <Notice tone="good">{added}</Notice>}
          <Choice legend="หมวด" name="section" value={section} onChange={v => { setSection(v as Section); setName('') }} options={SECTIONS.map(k => [k, SECTION_TH[k]])} />
          {ideas.length > 0 && <Choice legend="เลือกชื่อ" name="idea" value={name} onChange={setName} options={ideas.map(n => [n, n])} />}
          <Field label="ชื่อเมนู" hint="แตะเลือกด้านบน หรือพิมพ์เอง"><input className={inputStyle} required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></Field>
          <PhotoField key={added} branchUrl={branchUrl(url)} ai={ai} dish={{ name, description: '', kind: 'addon' }} value={photo} onChange={setPhoto} onSuggest={x => { setName(x.name); setSection(x.section as Section) }} />
          <Choice legend="เลือกราคา" name="price" value={price} onChange={setPrice} options={['10', '20', '29', '39', '49', '59', '79', '99', '129'].map(n => [n, `฿${n}`])} />
          <Field label="ราคา (บาท)"><input {...MONEY} value={price} onChange={e => setPrice(e.target.value)} /></Field>
          {have.includes(name.trim()) && <Notice tone="warn">มีเมนูชื่อนี้แล้ว</Notice>}
          <ErrorNote error={error} /><Button type="submit" tone="herb" full disabled={pending || !name.trim() || !price || !photo || have.includes(name.trim())}><Busy on={pending}>{photo ? 'เพิ่มและเปิดขาย' : 'ใส่รูปก่อนเพิ่ม'}</Busy></Button>
        </form>
      </Sheet>
    </>
  )
}
/** Sold out is one tap, in the middle of service. */
export function MenuSwitch({ url, m }: { url: string; m: MenuRow }) {
  return <ActionButton tone="plain" url={url} body={{ action: 'menu', id: m.id, version: m.version, category: m.category, kind: m.kind, ...(m.section ? { section: m.section } : {}), name: m.name, description: m.description, priceSatang: m.price, pricePer: m.per, gramsPerPerson: m.grams, active: !m.active }}><span className="sr-only">{m.name} </span>{m.active ? 'ของหมด' : 'ขายต่อ'}</ActionButton>
}
const TIMES = ['16:00', '17:00', '18:00', '19:00', '19:30', '20:00']
const Count = ({ label, value, onChange, min = 0 }: { label: string; value: number; onChange: (n: number) => void; min?: number }) => <div role="group" aria-label={label} className="flex items-center gap-1"><Button aria-label={`ลด ${label}`} disabled={value <= min} onClick={() => onChange(value - 1)}><Minus aria-hidden className="size-5" /></Button><output aria-live="polite" className="tnum min-w-9 text-center font-semibold">{value}</output><Button aria-label={`เพิ่ม ${label}`} disabled={value >= 500} onClick={() => onChange(value + 1)}><Plus aria-hidden className="size-5" /></Button></div>
/** Several days and times at once, so a week of rounds takes a few taps. */
export function SlotForm({ url, days }: { url: string; days: [string, string][] }) {
  const { run, pending, error } = useAction()
  const [dates, setDates] = useState([days[1]![0]])
  const [times, setTimes] = useState(['18:00'])
  const [own, setOwn] = useState<string[]>([])
  const [other, setOther] = useState('')
  const [cap, setCap] = useState(8)
  const [done, setDone] = useState('')
  const week = days.slice(0, 7).map(d => d[0])
  const n = dates.length * times.length
  return <form className="space-y-3" onSubmit={e => { e.preventDefault(); setDone(''); void run<{ added: number }>(url, { action: 'slots', dates, times, capacity: cap }, { onOk: r => setDone(`เพิ่มแล้ว ${r.added} รอบ${r.added < n ? ' ที่เหลือมีอยู่แล้วหรือใกล้เวลาเกินไป' : ''}`) }) }}>
    <PickMany legend="วันไหนบ้าง" options={days} value={dates} onChange={setDates} />
    <Button onClick={() => setDates(week)}>เลือกทั้ง 7 วัน</Button>
    <PickMany legend="กี่โมงบ้าง" options={[...new Set([...TIMES, ...own])].sort().map(t => [t, t.replace(':', '.')])} value={times} onChange={setTimes} />
    <details><summary className="flex min-h-12 items-center underline underline-offset-4">เวลาอื่น</summary><div className="flex items-end gap-2"><div className="flex-1"><Field label="เวลาที่ต้องการ"><input type="time" className={inputStyle} value={other} onChange={e => setOther(e.target.value)} /></Field></div><Button disabled={!other} onClick={() => { setOwn([...own, other]); setTimes([...new Set([...times, other])]); setOther('') }}>ใช้เวลานี้</Button></div></details>
    <div className="flex items-center justify-between gap-2"><span className="font-medium">รับรอบละกี่ออเดอร์</span><Count label="จำนวนต่อรอบ" min={1} value={cap} onChange={setCap} /></div>
    <Button type="submit" tone="herb" full disabled={pending || !n}><Busy on={pending}>เพิ่มรอบ{n > 1 && ` (${n} รอบ)`}</Busy></Button>
    <ErrorNote error={error} />{done && <p role="status" className="text-herb">{done}</p>}
  </form>
}
export function SlotRow({ url, s }: { url: string; s: { id: string; day: string; time: string; capacity: number; active: boolean; left: number | null } }) {
  const [cap, setCap] = useState(s.capacity)
  const { run, pending, error } = useAction()
  const save = (active: boolean) => run(url, { action: 'slot', id: s.id, capacity: cap, active })
  const booked = s.left === null ? 0 : s.capacity - s.left
  return <li className="py-2"><div className="flex items-center justify-between gap-2"><span className="min-w-0">{s.time}<span className="block text-label text-muted">{!s.active ? 'ปิดรอบ' : s.left === null ? 'ปิดรับแล้ว' : `จอง ${booked}`}</span></span><Count label={`จำนวน ${s.day} ${s.time}`} min={booked} value={cap} onChange={setCap} />
    {cap !== s.capacity ? <Button tone="herb" disabled={pending} onClick={() => save(s.active)}>บันทึก</Button> : <Button disabled={pending} onClick={() => save(!s.active)}>{s.active ? 'ปิดรอบ' : 'เปิดรอบ'}</Button>}</div><ErrorNote error={error} /></li>
}
export function StoveForm({ url, next }: { url: string; next: string }) {
  const { run, pending, error } = useAction()
  return <form className="flex items-end gap-2" onSubmit={e => { e.preventDefault(); void run(url, { action: 'stove', code: new FormData(e.currentTarget).get('code'), retired: false }) }}><div className="flex-1"><Field label="เตาใหม่"><input name="code" className={inputStyle} required maxLength={30} defaultValue={next} /></Field><ErrorNote error={error} /></div><Button type="submit" tone="herb" disabled={pending}>เพิ่มเตา</Button></form>
}
