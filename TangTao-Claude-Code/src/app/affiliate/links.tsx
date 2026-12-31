'use client'
import { Copy, Share2 } from 'lucide-react'
import { useRef, useState, useSyncExternalStore } from 'react'
import { Busy, ErrorNote, useAction } from '@/components/action'
import { Button, Card, Money, Row } from '@/components/ui'
import { cn } from '@/lib/cn'
interface Item { id: string; name: string; branch: string; price: number; whole: boolean; share: number; code: string | null }
export function LinkMaker({ sets }: { sets: Item[] }) {
  const [id, setId] = useState(sets[0]!.id)
  const [note, setNote] = useState('')
  const box = useRef<HTMLInputElement>(null)
  const { run, pending, error } = useAction()
  const s = sets.find(x => x.id === id) ?? sets[0]!
  const origin = useSyncExternalStore(() => () => {}, () => window.location.origin, () => '')
  const link = s.code ? `${origin}/r/${s.code}` : ''
  const select = () => { box.current?.focus(); box.current?.select(); setNote('คัดลอกอัตโนมัติไม่ได้ เลือกข้อความไว้ให้แล้ว') }
  return (
    <Card ops className="space-y-4">
      <fieldset><legend className="mb-2 text-[1.1875rem] font-semibold">ชุดที่จะแชร์</legend><div className="grid gap-2 sm:grid-cols-2">{sets.map(x => <label key={x.id} className={cn('flex min-h-12 cursor-pointer gap-3 rounded-xl border p-3 has-focus-visible:outline-3 has-focus-visible:outline-herb', x.id === s.id ? 'border-herb bg-herb-soft' : 'border-line')}><input type="radio" name="set" className="mt-1 size-5 accent-herb" checked={x.id === s.id} onChange={() => { setId(x.id); setNote('') }} /><span className="min-w-0"><b className="block font-semibold">{x.name}</b><span className="text-label text-muted">{x.branch}</span></span></label>)}</div></fieldset>
      <dl><Row label={s.whole ? 'ราคาต่อชุด' : 'ราคาต่อคน'}><Money satang={s.price} /></Row><Row label={`ค่าตอบแทนโดยประมาณ เมื่อสั่ง ${s.whole ? '1 ชุด' : '4 คน'}`} strong><Money satang={s.share} /></Row></dl>
      {link ? <div className="space-y-2"><label className="block"><span className="mb-1 block text-label font-medium">ลิงก์ของคุณ</span><input ref={box} data-testid="link" readOnly value={link} onFocus={e => e.currentTarget.select()} className="min-h-12 w-full rounded-xl border border-line bg-cream px-3" /></label>
        <div className="flex flex-wrap gap-2"><Button tone="herb" className="flex-1" onClick={async () => { try { await navigator.clipboard.writeText(link); setNote('คัดลอกแล้ว') } catch { select() } }}><Copy aria-hidden className="size-5" />คัดลอกลิงก์</Button><Button className="flex-1" onClick={async () => { if (!navigator.share) return select(); try { await navigator.share({ title: s.name, url: link }) } catch { /* closed by the user */ } }}><Share2 aria-hidden className="size-5" />แชร์</Button></div><p role="status" className="min-h-6 text-label">{note}</p></div>
        : <Button tone="herb" full disabled={pending} onClick={() => run('/api/affiliate/links', { menuId: s.id })}><Busy on={pending}>สร้างลิงก์ชุดนี้</Busy></Button>}
      <ErrorNote error={error} />
    </Card>
  )
}
