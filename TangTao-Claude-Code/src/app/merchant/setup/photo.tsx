'use client'
import { Camera, Sparkles } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { type ApiError, api, Busy, ErrorNote } from '@/components/action'
import { MenuPhoto, type Photo } from '@/components/menu-photo'
import { Button, buttonStyle } from '@/components/ui'
import { AI_CREDITS } from '@/domain/labels'
import { cn } from '@/lib/cn'
import { smallerPhoto } from '@/lib/photo'

export interface AiHelp { text: boolean; photo: boolean; credits: number; approved: boolean }
export interface Suggestion { name: string; description: string; section: string; category: string }
interface Dish { name: string; description: string; kind: string }
/** One photo: take it, let AI improve it, or let AI make one. The previous photo can always be put back. */
export function PhotoField({ branchUrl, dish, value, onChange, onSuggest, ai }: { branchUrl: string; dish: Dish; value: Photo | null; onChange: (p: Photo) => void; onSuggest: (s: Suggestion) => void; ai: AiHelp }) {
  const router = useRouter()
  const [busy, setBusy] = useState<'' | 'upload' | 'photo' | 'text'>('')
  const [error, setError] = useState<ApiError | null>(null)
  const [before, setBefore] = useState<Photo | null>(null)
  const work = async <T,>(kind: typeof busy, call: () => ReturnType<typeof api<T>>, done: (d: T) => void) => {
    if (busy) return
    setBusy(kind); setError(null)
    const r = await call()
    setBusy('')
    if (r.ok) done(r.data); else setError(r.error)
    if (kind !== 'upload') router.refresh() // the credits left
  }
  const swap = (p: Photo) => { setBefore(value); onChange(p) }
  const ask = { ...dish, name: dish.name.trim(), description: dish.description.trim(), ...(value ? { photoId: value.id } : {}) }
  const upload = (f?: File) => { if (f) void work<Photo>('upload', async () => api<Photo>(`${branchUrl}/photos`, await smallerPhoto(f)), swap) }
  const makes = !value || value.ai === 'made'
  return (
    <div className="space-y-2">
      <p className="text-label font-medium">รูปเมนู</p>
      {value && <MenuPhoto photo={value} name={dish.name || 'รูปเมนู'} />}
      <label className={cn(buttonStyle({ tone: value ? 'plain' : 'herb', full: true }), 'relative cursor-pointer has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-herb', busy && 'opacity-55')}><Camera aria-hidden className="size-5" /><Busy on={busy === 'upload'}>{value ? 'เปลี่ยนรูป' : 'ถ่ายรูปหรือเลือกรูป'}</Busy><input type="file" aria-label="รูปเมนู" accept="image/jpeg,image/png,image/webp" disabled={!!busy} className="sr-only" onChange={e => { upload(e.target.files?.[0]); e.target.value = '' }} /></label>
      {ai.photo && <Button full disabled={!!busy || !ai.approved || ai.credits < AI_CREDITS.photo || (makes && !ask.name)} onClick={() => void work<{ photo: Photo }>('photo', () => api(`${branchUrl}/ai`, { action: 'photo', ...ask }), d => swap(d.photo))}><Sparkles aria-hidden className="size-5" /><Busy on={busy === 'photo'}>{!value ? 'ให้ AI สร้างรูป' : makes ? 'ให้ AI สร้างรูปใหม่' : 'ให้ AI ปรับรูปให้สวย'}</Busy></Button>}
      {ai.photo && !value && <p className="text-label text-muted">รูปถ่ายจริงขายดีกว่า ถ้าใช้รูปจาก AI ลูกค้าจะเห็นป้ายบอก{!ask.name && ' ใส่ชื่อเมนูก่อนให้ AI สร้างรูป'}</p>}
      {before && <Button full disabled={!!busy} onClick={() => { onChange(before); setBefore(value) }}>กลับไปใช้รูปก่อนหน้า</Button>}
      {ai.text && <Button full disabled={!!busy || !ai.approved || (!ask.name && !value)} onClick={() => void work<{ suggestion: Suggestion }>('text', () => api(`${branchUrl}/ai`, { action: 'text', ...ask }), d => onSuggest(d.suggestion))}><Sparkles aria-hidden className="size-5" /><Busy on={busy === 'text'}>{dish.kind === 'set' ? 'ให้ AI ช่วยเขียนเมนู' : 'ให้ AI เติมชื่อและหมวด'}</Busy></Button>}
      {(ai.text || ai.photo) && <p className="text-label text-muted">{ai.approved ? `เครดิต AI เหลือ ${ai.credits} ทำได้อีก ${Math.floor(ai.credits / AI_CREDITS.photo)} รูป · ช่วยเขียนไม่ใช้เครดิต` : 'เมื่อร้านผ่านการอนุมัติ จะได้เครดิต AI 100 อัตโนมัติ ตอนนี้ใช้รูปถ่ายได้เลย'}</p>}
      {busy === 'photo' && <p role="status" className="text-label text-muted">AI กำลังทำรูป อาจใช้เวลาถึง 1 นาที</p>}
      <ErrorNote error={error} />
    </div>
  )
}
