'use client'
import { MapPin, Minus, Plus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState } from 'react'
import { type ApiError, api, Busy, ErrorNote } from '@/components/action'
import { Choice, PhraseChips, type SlotChoice, SlotPicker } from '@/components/choose'
import { MapPreview, PinPicker } from '@/components/map'
import { MenuPhoto, type Photo } from '@/components/menu-photo'
import { Bill, Button, Card, Field, inputStyle, Money, Notice } from '@/components/ui'
import { kmTh, metresBetween, type Pin } from '@/domain/geo'
import { SECTION_TH, SECTIONS, type Section } from '@/domain/labels'
import { formatBaht } from '@/domain/money'
import type { Breakdown, PriceLine } from '@/domain/pricing'
import { dateTimeTh, timeTh } from '@/domain/time'

interface Quote { quoteId: string; breakdown: Breakdown; expiresAt: string; snapshot: { returnDue: string | null; terms: string; lines: PriceLine[] } }
interface Extra { id: string; name: string; price: number; section: Section; photo: Photo | null }
interface Alternative { slotId: string; at: string; label: string }
interface Contact { name: string; phone: string; address: string; note: string; pin: Pin | null }

export function CheckoutForm({ initial, extras, modes, addons, slots, saved, draftKey, shop, lendStove }: {
  initial: { branchId: string; menuId: string; slotId: string; people: number; stove: boolean; mode: 'delivery' | 'pickup' }; extras: Record<string, number>; modes: { delivery: boolean; pickup: boolean }
  addons: Extra[]; slots: SlotChoice[]; saved: { name: string; phone: string; address: string; pin: Pin | null }; draftKey: string; shop: { pin: Pin | null; center: Pin; radiusM: number }; lendStove: boolean
}) {
  const router = useRouter()
  const [c, setC] = useState(initial)
  const [extra, setExtra] = useState(extras)
  const [contact, setContact] = useState<Contact>({ ...saved, note: '' })
  const [typing, setTyping] = useState({ who: !saved.name || !saved.phone, address: false, note: false })
  const [picking, setPicking] = useState(false)
  const [noMap, setNoMap] = useState(false)
  const DRAFT = `tt-contact:${draftKey}`
  const tooFar = c.mode === 'delivery' && !!contact.pin && !!shop.pin && metresBetween(contact.pin, shop.pin) > shop.radiusM
  const [quote, setQuote] = useState<Quote | null>(null)
  const [error, setError] = useState<ApiError | null>(null)
  const [change, setChange] = useState<number | null>(null)
  const [pending, setPending] = useState(false)
  const seq = useRef(0)
  const submitting = useRef(false)

  // The draft stays in this tab only, so a failed request or refresh does not lose what was typed.
  useEffect(() => { const t = setTimeout(() => { try { const d = JSON.parse(sessionStorage.getItem(DRAFT) ?? 'null'); if (d) { setContact(x => ({ ...x, ...d })); if (!d.phone || !d.name) setTyping(t => ({ ...t, who: true })) } } catch { /* nothing saved */ } }); return () => clearTimeout(t) }, [DRAFT])
  const edit = (patch: Partial<Contact>) => { const n = { ...contact, ...patch }; setContact(n); try { sessionStorage.setItem(DRAFT, JSON.stringify(n)) } catch { /* private mode */ } }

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
    if (c.mode === 'delivery' && !contact.pin && !contact.address) { setPicking(true); return }
    submitting.current = true; setPending(true); setError(null)
    // The key belongs to the quote: retrying after a lost connection returns the same order.
    const r = await api<{ orderId: string }>('/api/orders', { quoteId: quote.quoteId, contact: { name: contact.name, phone: contact.phone.replace(/\D/g, ''), ...(c.mode === 'delivery' ? { ...(contact.address ? { address: contact.address } : {}), ...(contact.pin ? { pin: contact.pin } : {}) } : {}), ...(contact.note ? { note: contact.note } : {}) } }, { 'idempotency-key': `order-${quote.quoteId}` })
    if (r.ok) {
      try { sessionStorage.removeItem(DRAFT) } catch { /* private mode */ }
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
        <SlotPicker slots={slots} value={c.slotId} onChange={slotId => setC({ ...c, slotId })} />
        {!slots.some(x => x.value === c.slotId) && <Notice tone="warn">รอบเดิมปิดแล้ว เลือกวันใหม่ได้เลย</Notice>}
        <Choice legend="วิธีรับอาหาร" name="mode" value={c.mode} onChange={m => setC({ ...c, mode: m as typeof c.mode })} options={[['delivery', 'ส่งที่บ้าน', !modes.delivery], ['pickup', 'รับเอง', !modes.pickup]]} />
        {lendStove && <label className="flex min-h-12 items-center gap-3"><input type="checkbox" className="size-6 accent-chili" checked={c.stove} onChange={e => setC({ ...c, stove: e.target.checked })} />ยืมเตา 1 ชุด</label>}
      </Card>
      {addons.length > 0 && <ALaCarte items={addons} value={extra} onChange={setExtra} />}

      {c.mode === 'delivery' && <Card className="space-y-3">
        <h2 className="text-[1.1875rem] font-semibold">ส่งที่ไหน</h2>
        {contact.pin && <MapPreview pin={contact.pin} label="จุดส่งที่เลือก" onMove={() => setPicking(true)}><Notice tone="good" title="เลือกจุดส่งแล้ว">แผนที่โหลดไม่ขึ้น แต่จุดส่งยังอยู่</Notice></MapPreview>}
        {noMap && !contact.pin ? <Notice tone="warn" title="แผนที่โหลดไม่ขึ้น">พิมพ์ที่อยู่แทนได้ในช่องด้านล่าง</Notice>
          : <Button tone={contact.pin ? 'plain' : 'herb'} full onClick={() => setPicking(true)}><MapPin aria-hidden className="size-5" />{contact.pin ? 'เปลี่ยนจุดส่ง' : 'ปักหมุดจุดส่งบนแผนที่'}</Button>}
        {tooFar && <Notice tone="bad" title="จุดส่งไกลเกินไป">ร้านนี้ส่งไม่เกิน {kmTh(shop.radiusM)} เลือกจุดใหม่หรือรับเอง</Notice>}
        <PhraseChips legend="ให้ไรเดอร์วางหรือรอตรงไหน (ไม่บังคับ)" phrases={['หน้าบ้าน', 'ป้อมยาม', 'ล็อบบี้คอนโด', 'ปากซอย']} value={contact.address} onChange={address => edit({ address })} />
        {typing.address || (noMap && !contact.pin) ? <Field label="ที่อยู่หรือจุดสังเกต"><textarea className={inputStyle} rows={2} autoComplete="street-address" required={!contact.pin} maxLength={400} value={contact.address} onChange={e => edit({ address: e.target.value })} /></Field>
          : <Button tone="quiet" className="-ml-4 underline underline-offset-4" onClick={() => setTyping({ ...typing, address: true })}>{contact.address ? 'แก้ข้อความที่อยู่' : 'เพิ่มบ้านเลขที่หรือเลขห้อง'}</Button>}
        {contact.address && !typing.address && <p className="text-label text-muted">{contact.address}</p>}
      </Card>}
      <Card className="space-y-3">
        <h2 className="text-[1.1875rem] font-semibold">{c.mode === 'delivery' ? 'ส่งให้ใคร' : 'ใครมารับ'}</h2>
        {typing.who ? <>
          <Field label="ชื่อผู้รับ"><input className={inputStyle} autoComplete="name" required maxLength={80} value={contact.name} onChange={e => edit({ name: e.target.value })} /></Field>
          <Field label="เบอร์โทร" hint="กรอกครั้งเดียว ครั้งหน้าจำให้ ใช้ติดต่อเรื่องออเดอร์เท่านั้น"><input className={inputStyle} type="tel" autoComplete="tel" inputMode="tel" required pattern="0[\d\-\s]{8,12}" value={contact.phone} onChange={e => edit({ phone: e.target.value })} /></Field>
        </> : <div className="flex items-center justify-between gap-3"><p><b className="block font-semibold">{contact.name}</b><span className="tnum text-muted">{contact.phone}</span></p><Button onClick={() => setTyping({ ...typing, who: true })}>แก้ไข</Button></div>}
        <PhraseChips legend="บอกร้านเพิ่ม (ไม่บังคับ)" phrases={['โทรเมื่อถึง', 'ไม่ต้องกดกริ่ง', 'ขอตะเกียบเพิ่ม']} value={contact.note} onChange={note => edit({ note })} />
        {typing.note ? <Field label="ข้อความถึงร้าน"><input className={inputStyle} maxLength={300} value={contact.note} onChange={e => edit({ note: e.target.value })} /></Field> : <Button tone="quiet" className="-ml-4 underline underline-offset-4" onClick={() => setTyping({ ...typing, note: true })}>พิมพ์ข้อความเอง</Button>}
      </Card>
      <PinPicker open={picking} onOpenChange={setPicking} value={contact.pin} start={shop.pin ?? shop.center} shop={shop.pin} radiusM={shop.radiusM} title="ปักหมุดจุดส่ง" confirm="ส่งตรงนี้" onPick={pin => edit({ pin })} onFail={() => setNoMap(true)} />

      <Card>
        <h2 className="text-[1.1875rem] font-semibold">ยอดที่ต้องจ่าย</h2>
        {quote ? <><Bill b={quote.breakdown} stove={c.stove} lines={quote.snapshot.lines} />
          <ul className="mt-3 space-y-1 text-label text-muted">{quote.snapshot.returnDue && <li>คืนเตาภายใน {dateTimeTh(quote.snapshot.returnDue)}</li>}<li>{quote.snapshot.terms}</li><li>ราคานี้ใช้ได้ถึง {timeTh(quote.expiresAt)}</li></ul></>
          : !error && <div role="status" aria-label="กำลังคำนวณยอด" className="mt-3 h-40 animate-pulse rounded-xl bg-black/6" />}
        {change !== null && quote && <Notice tone="warn" className="mt-3" title="ราคาเปลี่ยนจากที่เห็น">ยอดใหม่{change >= 0 ? 'เพิ่ม' : 'ลด'} {formatBaht(Math.abs(change))} ตรวจแล้วกดยืนยันอีกครั้งถ้ารับได้</Notice>}
        <ErrorNote error={error} />
        {alternatives.length > 0 && <div className="space-y-2"><p className="font-semibold">รอบที่ยังว่าง</p>{alternatives.map(a => <Button key={a.slotId} full onClick={() => setC({ ...c, slotId: a.slotId })}>{a.label}</Button>)}{c.stove && <Button full onClick={() => setC({ ...c, stove: false })}>ใช้เตาของตัวเองในรอบเดิม</Button>}</div>}
        {error && !alternatives.length && !quote && <Button full onClick={() => void load()}>คำนวณยอดอีกครั้ง</Button>}
      </Card>
      <div className="safe-bottom sticky bottom-0 -mx-4 border-t border-line bg-cream px-4 pt-3"><Button type="submit" tone="chili" full disabled={!quote || pending || tooFar}><Busy on={pending}>{quote && c.mode === 'delivery' && !contact.pin && !contact.address ? 'เลือกจุดส่งก่อน' : quote ? `ยืนยันและไปชำระ ${formatBaht(quote.breakdown.totalSatang)}` : 'กำลังตรวจยอด'}</Busy></Button></div>
    </form>
  )
}
/** Items sold one by one. A long menu folds into its sections; a section with something chosen stays open. */
function ALaCarte({ items, value, onChange }: { items: Extra[]; value: Record<string, number>; onChange: (v: Record<string, number>) => void }) {
  const long = items.length > 8
  const row = (a: Extra) => { const q = value[a.id] ?? 0; return <li key={a.id} className="flex items-center justify-between gap-2 py-1.5"><span className="flex min-w-0 items-center gap-3">{a.photo && <MenuPhoto small photo={a.photo} name={a.name} />}<span className="min-w-0">{a.name}<span className="block text-label text-muted"><Money satang={a.price} /></span></span></span><div className="flex shrink-0 items-center gap-2">{q > 0 && <><Button aria-label={`ลด ${a.name}`} onClick={() => onChange({ ...value, [a.id]: q - 1 })}><Minus aria-hidden className="size-5" /></Button><output className="tnum min-w-6 text-center font-semibold">{q}</output></>}<Button aria-label={`เพิ่ม ${a.name}`} disabled={q >= 20} onClick={() => onChange({ ...value, [a.id]: q + 1 })}><Plus aria-hidden className="size-5" /></Button></div></li> }
  return (
    <Card>
      <h2 className="text-[1.1875rem] font-semibold">สั่งแยกเพิ่ม (à la carte)</h2><p className="text-label text-muted">ไม่บังคับ คิดราคาต่อชิ้น</p>
      {SECTIONS.map(k => {
        const mine = items.filter(a => a.section === k), n = mine.reduce((t, a) => t + (value[a.id] ?? 0), 0)
        if (!mine.length) return null
        const list = <ul>{mine.map(row)}</ul>
        return long ? <details key={k} open={n > 0 || undefined} className="border-t border-line first-of-type:mt-2"><summary className="flex min-h-12 items-center justify-between font-semibold">{SECTION_TH[k]}<span className="text-label text-muted">{n ? `เลือก ${n}` : `${mine.length} อย่าง`}</span></summary>{list}</details>
          : <section key={k} className="mt-3"><h3 className="text-label font-semibold text-muted">{SECTION_TH[k]}</h3>{list}</section>
      })}
    </Card>
  )
}
