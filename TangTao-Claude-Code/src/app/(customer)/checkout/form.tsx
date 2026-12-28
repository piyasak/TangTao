'use client'
import { Minus, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type ApiError, api, Busy, ErrorNote } from '@/components/action'
import { Bill, Button, Card, Field, inputStyle, Money, Notice } from '@/components/ui'
import { formatBaht } from '@/domain/money'
import type { Breakdown } from '@/domain/pricing'
import { dateTimeTh, timeTh } from '@/domain/time'
import { cn } from '@/lib/cn'

interface Quote { quoteId: string; breakdown: Breakdown; expiresAt: string; snapshot: { returnDue: string | null; terms: string } }
interface Alternative { slotId: string; at: string; label: string }
const DRAFT = 'tt-checkout-contact'

export function CheckoutForm({ initial, menuName, modes, addons, slots, customerName }: {
  initial: { branchId: string; menuId: string; slotId: string; people: number; stove: boolean; mode: 'delivery' | 'pickup' }; menuName: string; modes: { delivery: boolean; pickup: boolean }
  addons: { id: string; name: string; price: number }[]; slots: { id: string; label: string; full: boolean }[]; customerName: string
}) {
  const router = useRouter()
  const [c, setC] = useState(initial)
  const [extra, setExtra] = useState<Record<string, number>>({})
  const [contact, setContact] = useState({ name: customerName, phone: '', address: '', note: '' })
  const [quote, setQuote] = useState<Quote | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [change, setChange] = useState<number | null>(null)
  const [pending, setPending] = useState(false)
  const seq = useRef(0)
  const submitting = useRef(false)

  // The draft stays in this tab only, so a failed request or refresh does not lose what was typed.
  useEffect(() => { const t = setTimeout(() => { try { const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null'); if (d) setContact(x => ({ ...x, ...d })) } catch { /* nothing saved */ } }); return () => clearTimeout(t) }, [])
  const edit = (patch: Partial<typeof contact>) => { const n = { ...contact, ...patch }; setContact(n); try { sessionStorage.setItem(DRAFT, JSON.stringify(n)) } catch { /* private mode */ } }

  const load = useCallback(async () => {
    const id = ++seq.current
    setQuote(null); setError(null)
    const r = await api<Quote>('/api/quotes', { branchId: c.branchId, slotId: c.slotId, stove: c.stove, fulfillment: c.mode, items: [{ menuId: c.menuId, qty: c.people }, ...Object.entries(extra).filter(([, q]) => q > 0).map(([menuId, qty]) => ({ menuId, qty }))] })
    if (id !== seq.current) return
    if (r.ok) setQuote(r.data); else setError(r.error)
  }, [c, extra])
  useEffect(() => { const t = setTimeout(() => void load(), 150); return () => clearTimeout(t) }, [load])

  const submit = async () => {
    if (!quote || submitting.current) return
    submitting.current = true; setPending(true); setError(null)
    // The key belongs to the quote: retrying after a lost connection returns the same order.
    const r = await api<{ orderId: string }>('/api/orders', { quoteId: quote.quoteId, contact: { name: contact.name, phone: contact.phone.replace(/\D/g, ''), ...(c.mode === 'delivery' ? { address: contact.address } : {}), ...(contact.note ? { note: contact.note } : {}) } }, { 'idempotency-key': `order-${quote.quoteId}` })
    if (r.ok) {
      const pay = await api<{ url: string }>(`/api/orders/${r.data.orderId}/pay`)
      if (pay.ok && !pay.data.url.startsWith('/')) window.location.assign(pay.data.url); else router.push(pay.ok ? pay.data.url : `/orders/${r.data.orderId}`)
      return
    }
    submitting.current = false; setPending(false)
    if (r.error.code === 'PRICE_CHANGED') { await load(); setChange((r.error.detail as { differenceSatang: number }).differenceSatang) }
    else if (r.error.code === 'QUOTE_EXPIRED') { await load(); setError({ code: 'QUOTE_EXPIRED', message: 'คำนวณยอดใหม่ให้แล้ว ตรวจอีกครั้งก่อนยืนยัน' }) }
    else setError(r.error)
  }
  const alternatives = (error?.detail as { alternatives?: Alternative[] } | undefined)?.alternatives ?? []
  return (
    <form className="space-y-4" onSubmit={e => { e.preventDefault(); void submit() }}>
      <Card className="space-y-4">
        <Field label="รอบเวลา"><select className={inputStyle} value={slots.some(s => s.id === c.slotId) ? c.slotId : ''} onChange={e => setC({ ...c, slotId: e.target.value })}>{!slots.some(s => s.id === c.slotId) && <option value="">รอบเดิมปิดแล้ว เลือกใหม่</option>}{slots.map(s => <option key={s.id} value={s.id} disabled={s.full}>{s.label}</option>)}</select></Field>
        <fieldset><legend className="mb-1 text-label font-medium">วิธีรับอาหาร</legend><div className="flex gap-2">{(['delivery', 'pickup'] as const).map(m => <label key={m} className={cn('flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-xl border px-3 has-focus-visible:outline-3 has-focus-visible:outline-herb', c.mode === m ? 'border-chili bg-chili-soft font-semibold text-[#8a2710]' : 'border-line', !modes[m] && 'opacity-50')}><input type="radio" className="sr-only" name="mode" disabled={!modes[m]} checked={c.mode === m} onChange={() => setC({ ...c, mode: m })} />{m === 'delivery' ? 'ส่งที่บ้าน' : 'รับเอง'}</label>)}</div></fieldset>
        <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-6 accent-chili" checked={c.stove} onChange={e => setC({ ...c, stove: e.target.checked })} />ยืมเตา 1 ชุด</label>
        {addons.map(a => { const q = extra[a.id] ?? 0; return <div key={a.id} className="flex items-center justify-between gap-2"><span>{a.name}<span className="block text-label text-muted"><Money satang={a.price} /></span></span><div className="flex items-center gap-2"><Button aria-label={`ลด ${a.name}`} disabled={!q} onClick={() => setExtra({ ...extra, [a.id]: q - 1 })}><Minus aria-hidden className="size-5" /></Button><output className="tnum min-w-6 text-center">{q}</output><Button aria-label={`เพิ่ม ${a.name}`} disabled={q >= 20} onClick={() => setExtra({ ...extra, [a.id]: q + 1 })}><Plus aria-hidden className="size-5" /></Button></div></div> })}
      </Card>

      <Card className="space-y-3">
        <h2 className="text-[1.1875rem] font-semibold">{c.mode === 'delivery' ? 'ส่งให้ใคร' : 'ใครมารับ'}</h2>
        <Field label="ชื่อผู้รับ"><input className={inputStyle} autoComplete="name" required maxLength={80} value={contact.name} onChange={e => edit({ name: e.target.value })} /></Field>
        <Field label="เบอร์โทร" hint="ใช้ติดต่อเรื่องออเดอร์นี้เท่านั้น"><input className={inputStyle} type="tel" autoComplete="tel" inputMode="tel" required pattern="0[\d\-\s]{8,12}" value={contact.phone} onChange={e => edit({ phone: e.target.value })} /></Field>
        {c.mode === 'delivery' && <Field label="ที่อยู่จัดส่ง" hint="ไม่ต้องเปิด GPS พิมพ์บ้านเลขที่ ซอย และจุดสังเกต"><textarea className={inputStyle} rows={3} autoComplete="street-address" required maxLength={400} value={contact.address} onChange={e => edit({ address: e.target.value })} /></Field>}
        <Field label="หมายเหตุถึงร้าน (ไม่บังคับ)"><input className={inputStyle} maxLength={300} value={contact.note} onChange={e => edit({ note: e.target.value })} /></Field>
      </Card>

      <Card>
        <h2 className="text-[1.1875rem] font-semibold">ยอดที่ต้องจ่าย</h2>
        {quote ? <><Bill b={quote.breakdown} stove={c.stove} setName={menuName} />
          <ul className="mt-3 space-y-1 text-label text-muted">{quote.snapshot.returnDue && <li>คืนเตาภายใน {dateTimeTh(quote.snapshot.returnDue)}</li>}<li>{quote.snapshot.terms}</li><li>ราคานี้ใช้ได้ถึง {timeTh(quote.expiresAt)}</li></ul></>
          : !error && <div role="status" aria-label="กำลังคำนวณยอด" className="mt-3 h-40 animate-pulse rounded-xl bg-black/6" />}
        {change !== null && quote && <Notice tone="warn" className="mt-3" title="ราคาเปลี่ยนจากที่เห็น">ยอดใหม่{change >= 0 ? 'เพิ่ม' : 'ลด'} {formatBaht(Math.abs(change))} ตรวจแล้วกดยืนยันอีกครั้งถ้ารับได้</Notice>}
        <ErrorNote error={error} />
        {alternatives.length > 0 && <div className="space-y-2"><p className="font-semibold">รอบที่ยังว่าง</p>{alternatives.map(a => <Button key={a.slotId} full onClick={() => setC({ ...c, slotId: a.slotId })}>{a.label}</Button>)}{c.stove && <Button full onClick={() => setC({ ...c, stove: false })}>ใช้เตาของตัวเองในรอบเดิม</Button>}</div>}
        {error && !alternatives.length && !quote && <Button full onClick={() => void load()}>คำนวณยอดอีกครั้ง</Button>}
      </Card>
      <div className="safe-bottom sticky bottom-0 -mx-4 border-t border-line bg-cream px-4 pt-3"><Button type="submit" tone="chili" full disabled={!quote || pending}><Busy on={pending}>{quote ? `ยืนยันและไปชำระ ${formatBaht(quote.breakdown.totalSatang)}` : 'กำลังตรวจยอด'}</Busy></Button></div>
    </form>
  )
}
