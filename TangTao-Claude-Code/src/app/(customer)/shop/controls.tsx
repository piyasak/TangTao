'use client'
import { Minus, Plus, Share2 } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Button, Card, Field, inputStyle } from '@/components/ui'
import { cn } from '@/lib/cn'

interface Value { area: string; cat: string; people: number; budget: string; mode: 'delivery' | 'pickup'; stove: boolean; slot: string; set: string; store: string }
/** Every choice lives in the URL, so back, refresh and sharing keep it. The URL never holds an address. */
export function ShopControls({ value, areas, times }: { value: Value; areas: { slug: string; name_th: string }[]; times: { value: string; label: string }[] }) {
  const router = useRouter()
  const path = usePathname()
  const [v, setV] = useState(value)
  const [shared, setShared] = useState('')
  const [pending, start] = useTransition()
  const query = (n: Value) => new URLSearchParams(Object.entries({ area: n.area, cat: n.cat, people: String(n.people), budget: n.budget, mode: n.mode, stove: n.stove ? '1' : '0', slot: n.slot, set: n.set, store: n.store }).filter(([, x]) => x)).toString()
  const set = (patch: Partial<Value>) => { const n = { ...v, ...patch }; setV(n); start(() => router.replace(`${path}?${query(n)}`, { scroll: false })) }
  const share = async () => {
    const url = `${window.location.origin}${path}?${query(v)}`
    try { if (navigator.share) await navigator.share({ title: 'ตั้งเตากันไหม', url }); else { await navigator.clipboard.writeText(url); setShared('คัดลอกลิงก์แล้ว') } } catch { setShared(url) }
  }
  return (
    <Card aria-label="ตัวเลือกมื้อนี้" aria-busy={pending} className="space-y-4">
      <div className="flex items-center justify-between gap-2"><span id="people-label" className="font-semibold">จำนวนคน</span>
        <div role="group" aria-labelledby="people-label" className="flex items-center gap-2"><Button aria-label="ลดจำนวนคน" disabled={v.people <= 1} onClick={() => set({ people: v.people - 1 })}><Minus aria-hidden className="size-5" /></Button><output className="tnum min-w-14 text-center font-semibold" aria-live="polite">{v.people} คน</output><Button aria-label="เพิ่มจำนวนคน" disabled={v.people >= 12} onClick={() => set({ people: v.people + 1 })}><Plus aria-hidden className="size-5" /></Button></div>
      </div>
      <Choice legend="ประเภทอาหาร" name="cat" value={v.cat} onChange={cat => set({ cat })} options={[['', 'ทั้งหมด'], ['grill', 'หมูกระทะ'], ['shabu', 'ชาบู'], ['jaew', 'แจ่วฮ้อน']]} />
      <Choice legend="วิธีรับอาหาร" name="mode" value={v.mode} onChange={m => set({ mode: m as Value['mode'] })} options={[['delivery', 'ส่งที่บ้าน'], ['pickup', 'รับเอง']]} />
      <Field label="รอบเวลา"><select className={inputStyle} value={v.slot} onChange={e => set({ slot: e.target.value })}>{times.length ? times.map(t => <option key={t.value} value={t.value}>{t.label}</option>) : <option value="">ยังไม่มีรอบ</option>}</select></Field>
      <div className="grid gap-4 min-[360px]:grid-cols-2">
        <Field label="พื้นที่"><select className={inputStyle} value={v.area} onChange={e => set({ area: e.target.value, slot: '' })}>{areas.map(a => <option key={a.slug} value={a.slug}>{a.name_th}</option>)}</select></Field>
        <Field label="งบอาหารรวมส่ง (บาท)"><input className={inputStyle} inputMode="numeric" placeholder="ไม่จำกัด" value={v.budget} onChange={e => setV({ ...v, budget: e.target.value.replace(/\D/g, '').slice(0, 6) })} onBlur={() => v.budget !== value.budget && set({})} onKeyDown={e => { if (e.key === 'Enter') set({}) }} /></Field>
      </div>
      <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-6 accent-chili" checked={v.stove} onChange={e => set({ stove: e.target.checked })} />ยืมเตา 1 ชุด (มีมัดจำคืนได้)</label>
      <Button full onClick={share}><Share2 aria-hidden className="size-5" />แชร์ตัวเลือกนี้ให้เพื่อน</Button>
      {shared && <p role="status" className="select-all break-all text-label text-muted">{shared}</p>}
    </Card>
  )
}
function Choice({ legend, name, value, onChange, options }: { legend: string; name: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <fieldset><legend className="mb-1 text-label font-medium">{legend}</legend>
      <div className="flex flex-wrap gap-2">{options.map(([k, label]) => <label key={k} className={cn('flex min-h-12 flex-1 cursor-pointer items-center justify-center whitespace-nowrap rounded-xl border px-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-herb', value === k ? 'border-chili bg-chili-soft font-semibold text-[#8a2710]' : 'border-line bg-white')}><input type="radio" className="sr-only" name={name} checked={value === k} onChange={() => onChange(k)} />{label}</label>)}</div>
    </fieldset>
  )
}
