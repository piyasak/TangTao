'use client'
import { Minus, Plus, Share2 } from 'lucide-react'
import { usePathname, useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Choice, type SlotChoice, SlotPicker } from '@/components/choose'
import { Button, Card } from '@/components/ui'

interface Value { area: string; cat: string; people: number; budget: string; mode: 'delivery' | 'pickup'; stove: boolean; slot: string; set: string; store: string }
/** Every choice lives in the URL, so back, refresh and sharing keep it. The URL never holds an address. */
export function ShopControls({ value, areas, times, lendStove }: { value: Value; areas: { slug: string; name_th: string }[]; times: SlotChoice[]; lendStove: boolean }) {
  const router = useRouter()
  const path = usePathname()
  const [v, setV] = useState(value)
  const [shared, setShared] = useState('')
  const [pending, start] = useTransition()
  const query = (n: Value) => new URLSearchParams(Object.entries({ area: n.area, cat: n.cat, people: String(n.people), budget: n.budget, mode: n.mode, stove: n.stove ? '1' : '0', slot: n.slot, set: n.set, store: n.store }).filter(([, x]) => x)).toString()
  const set = (patch: Partial<Value>) => { const n = { ...v, ...patch }; setV(n); start(() => router.replace(`${path}?${query(n)}`, { scroll: false })) }
  const budgets: [string, string][] = [['', 'ไม่จำกัด'], ...[...new Set(['500', '1000', '2000', ...(value.budget ? [value.budget] : [])])].sort((a, b) => Number(a) - Number(b)).map((b): [string, string] => [b, `฿${Number(b).toLocaleString('en-US')}`])]
  const share = async () => {
    const url = `${window.location.origin}${path}?${query(v)}`
    try { if (navigator.share) await navigator.share({ title: 'ตั้งเตากันไหม', url }); else { await navigator.clipboard.writeText(url); setShared('คัดลอกลิงก์แล้ว') } } catch { setShared(url) }
  }
  return (
    <Card aria-label="ตัวเลือกมื้อนี้" aria-busy={pending} className="space-y-4">
      <div className="flex items-center justify-between gap-2"><span id="people-label" className="font-semibold">จำนวนคน</span>
        <div role="group" aria-labelledby="people-label" className="flex items-center gap-2"><Button aria-label="ลดจำนวนคน" disabled={v.people <= 1} onClick={() => set({ people: v.people - 1 })}><Minus aria-hidden className="size-5" /></Button><output className="tnum min-w-14 text-center font-semibold" aria-live="polite">{v.people} คน</output><Button aria-label="เพิ่มจำนวนคน" disabled={v.people >= 12} onClick={() => set({ people: v.people + 1 })}><Plus aria-hidden className="size-5" /></Button></div>
      </div>
      <Choice legend="วิธีรับอาหาร" name="mode" value={v.mode} onChange={m => set({ mode: m as Value['mode'] })} options={[['delivery', 'ส่งที่บ้าน'], ['pickup', 'รับเอง']]} />
      <SlotPicker slots={times} value={v.slot} onChange={slot => set({ slot })} />
      {lendStove && <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-6 accent-chili" checked={v.stove} onChange={e => set({ stove: e.target.checked })} />ยืมเตา 1 ชุด (มีมัดจำคืนได้)</label>}
      <details open={!!(v.cat || v.budget) || undefined} className="space-y-4"><summary className="flex min-h-12 items-center font-semibold text-herb underline underline-offset-4">เลือกประเภทอาหารหรืองบ</summary>
        <div className="space-y-4">
          <Choice legend="ประเภทอาหาร" name="cat" value={v.cat} onChange={cat => set({ cat })} options={[['', 'ทั้งหมด'], ['grill', 'หมูกระทะ'], ['shabu', 'ชาบู'], ['jaew', 'แจ่วฮ้อน']]} />
          <Choice legend="งบอาหารรวมส่ง" name="budget" value={v.budget} onChange={budget => set({ budget })} options={budgets} />
          {areas.length > 1 && <Choice legend="พื้นที่" name="area" value={v.area} onChange={area => set({ area, slot: '' })} options={areas.map(a => [a.slug, a.name_th])} />}
        </div>
      </details>
      <Button full onClick={share}><Share2 aria-hidden className="size-5" />แชร์ตัวเลือกนี้ให้เพื่อน</Button>
      {shared && <p role="status" className="select-all break-all text-label text-muted">{shared}</p>}
    </Card>
  )
}
