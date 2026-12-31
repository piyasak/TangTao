'use client'
import { Minus, Plus, RotateCcw, RotateCw } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Choice } from '@/components/choose'
import { DishArt } from '@/components/dish'
import type { TableScene } from '@/components/table-scene'
import { Button, buttonStyle, Card, Money, Row } from '@/components/ui'
import { SECTION_TH, SECTIONS, type Section } from '@/domain/labels'
import { layTable, MAX_DISHES, SLICE_GRAMS, type TableState } from '@/domain/table'

interface Item { id: string; name: string; priceSatang: number; section: Section }
/** `keep` is what was chosen in the shop (delivery or pickup, stove, time) and goes on to checkout untouched. */
interface Props { people: number; count: number; keep: { mode: string; stove: string; slot?: string }; oneStore: boolean; sets: { id: string; name: string }[]; set: { id: string; name: string; store: string; slug: string; branchId: string; category: string; per: 'person' | 'set'; grams: number; unitSatang: number; slotId: string | null; round: string | null }; items: Item[] }

function Stepper({ name, value, min, max, unit, onChange }: { name: string; value: number; min: number; max: number; unit: string; onChange: (n: number) => void }) {
  return <div role="group" aria-label={name} className="flex shrink-0 items-center gap-1"><Button aria-label={`ลด ${name}`} disabled={value <= min} onClick={() => onChange(value - 1)}><Minus aria-hidden className="size-5" /></Button><output aria-live="polite" className="tnum min-w-12 text-center font-semibold">{value} {unit}</output><Button aria-label={`เพิ่ม ${name}`} disabled={value >= max} onClick={() => onChange(value + 1)}><Plus aria-hidden className="size-5" /></Button></div>
}
export function TableBuilder({ set, sets: menu, items, keep, oneStore, ...p }: Props) {
  const router = useRouter()
  const [people, setPeople] = useState(p.people), [sets, setSets] = useState(p.count), [qty, setQty] = useState<Record<string, number>>({}), [view, setView] = useState<'loading' | 'ready' | 'none'>('loading'), [pending, start] = useTransition()
  // A whole set has one price: the bowls follow the people, the meat and the price follow the sets.
  const whole = set.per === 'set', count = whole ? sets : people, unit = whole ? 'ชุด' : 'คน'
  const host = useRef<HTMLDivElement>(null), scene = useRef<TableScene | null>(null)
  const state = useMemo<TableState>(() => ({ category: set.category, people, meatGrams: count * set.grams, extras: items.flatMap(i => qty[i.id] ? [{ id: i.id, section: i.section, qty: qty[i.id]! }] : []) }), [set.category, set.grams, people, count, items, qty])
  const latest = useRef(state)
  useEffect(() => { latest.current = state; scene.current?.update(state) }, [state])
  useEffect(() => {
    let gone = false
    // Only people who open this page download the 3D part.
    void import('@/components/table-scene').then(({ createTable }) => {
      if (gone || !host.current) return
      scene.current = createTable(host.current, window.matchMedia('(prefers-reduced-motion: reduce)').matches); scene.current.update(latest.current); setView('ready')
    }).catch(() => { if (!gone) setView('none') })
    return () => { gone = true; scene.current?.dispose(); scene.current = null }
  }, [])
  const chosen = items.filter(i => qty[i.id]), t = layTable(state)
  const food = count * set.unitSatang + chosen.reduce((n, i) => n + i.priceSatang * qty[i.id]!, 0)
  const shop = `/shop?${new URLSearchParams({ store: set.slug, people: String(people), ...keep })}`
  const order = set.slotId ? `/checkout?${new URLSearchParams({ branch: set.branchId, menu: set.id, slot: set.slotId, people: String(people), ...(whole ? { sets: String(sets) } : {}), mode: keep.mode, stove: keep.stove, ...(chosen.length ? { extra: chosen.map(i => `${i.id}:${qty[i.id]}`).join(',') } : {}) })}` : shop
  return (
    <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr] lg:items-start">
      <Card aria-label="โต๊ะของคุณ" aria-busy={view === 'loading'} className="overflow-hidden p-0 lg:sticky lg:top-4">
        <div className="relative bg-yolk-soft">
          <div ref={host} data-view={view} className="h-[min(78vw,26rem)] w-full lg:h-[30rem]" />
          {view !== 'ready' && <div className="absolute inset-0 grid place-content-center justify-items-center gap-2 p-4 text-center"><DishArt category={set.category} className="w-40 bg-transparent" /><p role="status">{view === 'loading' ? 'กำลังจัดโต๊ะ…' : 'เครื่องนี้แสดงภาพ 3 มิติไม่ได้ เลือกและสั่งได้ตามปกติ'}</p></div>}
          <span className="pointer-events-none absolute left-3 top-3 rounded-lg bg-ink/75 px-2 py-0.5 text-label text-white">ภาพจำลอง</span>
          {view === 'ready' && <div className="absolute bottom-2 right-2 flex gap-1"><Button aria-label="หมุนโต๊ะไปทางซ้าย" className="px-0" onClick={() => scene.current?.turn(-0.7)}><RotateCcw aria-hidden className="size-5" /></Button><Button aria-label="หมุนโต๊ะไปทางขวา" className="px-0" onClick={() => scene.current?.turn(0.7)}><RotateCw aria-hidden className="size-5" /></Button></div>}
        </div>
        <div className="space-y-1 p-4"><p className="text-[1.1875rem] font-semibold" aria-live="polite">{count} {unit} · เนื้อ {t.grams.toLocaleString('en-US')} กรัม{chosen.length > 0 && ` · เพิ่ม ${chosen.reduce((n, i) => n + qty[i.id]!, 0)} จาน`}</p>
          <p className="text-label text-muted">เนื้อหนึ่งชิ้นในภาพแทน {SLICE_GRAMS} กรัม ผัก ถ้วย และเตาเป็นภาพประกอบ ของจริงจัดตามร้าน{t.hidden > 0 && ` · ภาพแสดงของเพิ่ม ${MAX_DISHES} จานแรก`}</p></div>
      </Card>
      <div className="min-w-0 space-y-4">
        <Card className="flex items-center justify-between gap-2 py-2"><span className="font-semibold">จำนวน{unit}{whole && <span className="block text-label font-normal text-muted">กินกี่คนก็ราคาเดียว</span>}</span><Stepper name={`จำนวน${unit}`} unit={unit} value={count} min={1} max={12} onChange={whole ? setSets : setPeople} /></Card>
        <Card aria-busy={pending}><Choice legend="ชุดอาหาร" name="set" value={set.id} onChange={id => start(() => router.replace(`/table?${new URLSearchParams({ ...(oneStore ? { store: set.slug } : {}), set: id, people: String(people), ...keep })}`, { scroll: false }))} options={menu.map((s): [string, string] => [s.id, s.name])} /><Link className="mt-1 inline-flex min-h-12 items-center text-label underline underline-offset-4" href={shop}>← กลับไป {set.store}</Link></Card>
        {items.length > 0 && <Card aria-labelledby="more"><h2 id="more" className="text-[1.1875rem] font-semibold">เพิ่มลงโต๊ะ</h2>{SECTIONS.map(k => [k, items.filter(i => i.section === k)] as const).filter(([, l]) => l.length).map(([k, l]) => <div key={k} className="mt-3"><h3 className="text-label font-medium text-muted">{SECTION_TH[k]}</h3><ul className="divide-y divide-line">{l.map(i => <li key={i.id} className="flex items-center justify-between gap-2 py-2"><span className="min-w-0">{i.name}<span className="block text-label text-muted"><Money satang={i.priceSatang} /></span></span><Stepper name={i.name} unit="จาน" value={qty[i.id] ?? 0} min={0} max={9} onChange={n => setQty({ ...qty, [i.id]: n })} /></li>)}</ul></div>)}</Card>}
        <Card><dl><Row label={`${set.name} · ${count} ${unit}`}><Money satang={count * set.unitSatang} /></Row>{chosen.map(i => <Row key={i.id} label={`${i.name} × ${qty[i.id]}`}><Money satang={i.priceSatang * qty[i.id]!} /></Row>)}<Row label="ค่าอาหาร" strong><Money satang={food} /></Row></dl><p className="text-label text-muted">{[keep.mode === 'pickup' ? 'รับเองที่ร้าน' : 'ส่งถึงบ้าน ยังไม่รวมค่าส่ง', keep.stove === '1' && 'ยังไม่รวมมัดจำเตา', set.round && `รอบ ${set.round}`].filter(Boolean).join(' · ')}</p>
          <Link className={`${buttonStyle({ tone: 'chili', full: true })} mt-3`} href={order}>{set.slotId ? 'สั่งโต๊ะนี้' : 'ดูรอบที่ว่างของร้านนี้'}</Link></Card>
      </div>
    </div>
  )
}
