'use client'
import { Dialog as D } from 'radix-ui'
import { Loader2, X } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { type ReactNode, useCallback, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import { Button, buttonStyle, Field, inputStyle, Notice } from './ui'

export interface ApiError { code: string; message: string; detail?: unknown }
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError }
export async function api<T = unknown>(url: string, body: unknown = {}, headers: Record<string, string> = {}): Promise<ApiResult<T>> {
  try {
    const raw = body instanceof Blob
    const res = await fetch(url, { method: 'POST', headers: { ...(raw ? {} : { 'content-type': 'application/json' }), ...headers }, body: raw ? body : JSON.stringify(body) })
    const json = await res.json().catch(() => null)
    if (res.ok) return { ok: true, data: json as T }
    return { ok: false, error: json?.error ?? { code: 'INTERNAL', message: 'ระบบขัดข้อง ลองใหม่ได้' } }
  } catch { return { ok: false, error: { code: 'OFFLINE', message: 'เชื่อมต่อไม่ได้ ข้อมูลที่กรอกยังอยู่ ตรวจอินเทอร์เน็ตแล้วลองใหม่' } } }
}

/**
 * Runs one server action at a time and refreshes the page data afterwards.
 * If the server asks for step-up, it opens the confirmation dialog and then repeats the same request.
 */
export function useAction() {
  const router = useRouter()
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const [stepUp, setStepUp] = useState<null | (() => Promise<void>)>(null)
  const run = useCallback(async function attempt<T>(url: string, body: unknown = {}, opts: { onOk?: (d: T) => void; refresh?: boolean; headers?: Record<string, string> } = {}): Promise<ApiResult<T> | null> {
    if (busy.current) return null
    busy.current = true; setPending(true); setError(null)
    const r = await api<T>(url, body, opts.headers)
    busy.current = false; setPending(false)
    if (r.ok) { opts.onOk?.(r.data); if (opts.refresh !== false) router.refresh() }
    else if (r.error.code === 'STEP_UP_REQUIRED') setStepUp(() => async () => { await attempt(url, body, opts) })
    else { setError(r.error); if (r.error.code === 'STALE_VERSION') router.refresh() }
    return r
  }, [router])
  const dialog = <StepUp open={!!stepUp} onClose={() => setStepUp(null)} onDone={async () => { const again = stepUp; setStepUp(null); await again?.() }} />
  return { run, pending, error, clear: () => setError(null), dialog }
}
export const ErrorNote = ({ error }: { error: ApiError | null }) => error ? <Notice tone="bad" className="my-3">{error.message}</Notice> : null

export function Sheet({ open, onOpenChange, title, description, children, side = 'right' }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; side?: 'right' | 'center' }) {
  const opener = useRef<HTMLElement | null>(null)
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-40 bg-ink/50" />
        <D.Content onOpenAutoFocus={() => { opener.current = document.activeElement as HTMLElement | null }} onCloseAutoFocus={e => { e.preventDefault(); opener.current?.focus() }} className={cn('fixed z-50 flex flex-col overflow-y-auto bg-white p-4 shadow-xl', side === 'right' ? 'inset-0 md:left-auto md:w-[400px]' : 'left-1/2 top-1/2 max-h-[90dvh] w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-[20px]')} {...(description ? {} : { 'aria-describedby': undefined })}>
          <div className="mb-3 flex items-start justify-between gap-3"><div className="min-w-0"><D.Title className="text-heading font-semibold">{title}</D.Title>{description && <D.Description className="text-muted">{description}</D.Description>}</div><D.Close className={cn(buttonStyle({ tone: 'quiet' }), '-mr-2 -mt-1 px-0')} aria-label="ปิด"><X aria-hidden className="size-5" /></D.Close></div>
          {children}
        </D.Content>
      </D.Portal>
    </D.Root>
  )
}
export const Busy = ({ on, children }: { on: boolean; children: ReactNode }) => <>{on && <Loader2 aria-hidden className="size-5 animate-spin" />}{children}</>

function StepUp({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  const [secret, setSecret] = useState('')
  const [email, setEmail] = useState('')
  const [error, setError] = useState<ApiError | null>(null)
  const [pending, setPending] = useState(false)
  const demo = typeof document !== 'undefined' && document.documentElement.dataset.mode === 'demo'
  return (
    <Sheet open={open} onOpenChange={o => { if (!o) { setSecret(''); setError(null); onClose() } }} title="ยืนยันตัวตนอีกครั้ง" description="รายการนี้มีผลกับเงินหรือสิทธิ์ การยืนยันใช้ได้ 5 นาที" side="center">
      <form className="space-y-3" onSubmit={async e => {
        e.preventDefault(); setPending(true); setError(null)
        const r = await api('/api/auth/step-up', demo ? { secret } : { email, secret })
        setPending(false); setSecret('')
        if (r.ok) await onDone(); else setError(r.error)
      }}>
        {!demo && <Field label="อีเมล"><input className={inputStyle} type="email" autoComplete="username" required value={email} onChange={e => setEmail(e.target.value)} /></Field>}
        <Field label={demo ? 'รหัสยืนยัน' : 'รหัสผ่าน'} hint={demo ? 'รหัสทดลองคือ 246810' : undefined}><input className={inputStyle} type="password" autoComplete={demo ? 'one-time-code' : 'current-password'} inputMode={demo ? 'numeric' : undefined} required value={secret} onChange={e => setSecret(e.target.value)} /></Field>
        <ErrorNote error={error} />
        <Button type="submit" tone="herb" full disabled={pending}><Busy on={pending}>ยืนยัน</Busy></Button>
      </form>
    </Sheet>
  )
}

/** A button that asks for a reason (and optional extra fields) before it acts. */
export function ReasonButton({ label, title, description, url, body, tone = 'plain', confirm, extra, presets, className, disabled }: { label: ReactNode; title: string; description?: string; url: string; body: Record<string, unknown>; tone?: 'chili' | 'herb' | 'plain' | 'danger'; confirm?: string; extra?: { name: string; label: string; hint?: string }; presets?: string[]; className?: string; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [more, setMore] = useState('')
  const { run, pending, error, dialog } = useAction()
  return (
    <>
      <Button tone={tone} className={className} disabled={disabled} onClick={() => setOpen(true)}>{label}</Button>
      <Sheet open={open} onOpenChange={setOpen} title={title} description={description} side="center">
        <form className="space-y-3" onSubmit={e => { e.preventDefault(); void run(url, { ...body, reason, ...(extra ? { [extra.name]: more } : {}) }, { onOk: () => { setOpen(false); setReason(''); setMore('') } }) }}>
          {extra && <Field label={extra.label} hint={extra.hint}><input className={inputStyle} required value={more} onChange={e => setMore(e.target.value)} /></Field>}
          {presets && <div className="flex flex-wrap gap-2">{presets.map(p => <Button key={p} aria-pressed={reason === p} className={reason === p ? 'border-chili bg-chili-soft' : undefined} onClick={() => setReason(p)}>{p}</Button>)}</div>}
          <Field label="เหตุผล"><textarea className={inputStyle} rows={3} required minLength={3} maxLength={300} value={reason} onChange={e => setReason(e.target.value)} /></Field>
          <ErrorNote error={error} />
          <Button type="submit" tone={tone === 'plain' ? 'herb' : tone} full disabled={pending}><Busy on={pending}>{confirm ?? title}</Busy></Button>
        </form>
      </Sheet>
      {dialog}
    </>
  )
}
export function ActionButton({ url, body, children, tone = 'herb', full, className, onOk }: { url: string; body?: unknown; children: ReactNode; tone?: 'chili' | 'herb' | 'plain' | 'danger'; full?: boolean; className?: string; onOk?: (d: unknown) => void }) {
  const { run, pending, error, dialog } = useAction()
  return <div className={full ? 'w-full' : undefined}><Button tone={tone} full={full} className={className} disabled={pending} onClick={() => void run(url, body ?? {}, { onOk })}><Busy on={pending}>{children}</Busy></Button><ErrorNote error={error} />{dialog}</div>
}
