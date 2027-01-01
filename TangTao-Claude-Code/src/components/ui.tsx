import { cva, type VariantProps } from 'class-variance-authority'
import { AlertTriangle, CheckCircle2, CircleDashed, Clock, Info, type LucideIcon, XCircle } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '@/lib/cn'
import { formatBaht } from '@/domain/money'

export const buttonStyle = cva('inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-xl px-4 py-2 text-center font-semibold transition-colors disabled:opacity-55', {
  variants: {
    tone: {
      chili: 'bg-chili text-white hover:bg-chili-dark', herb: 'bg-herb text-white hover:bg-herb-dark', plain: 'border border-line bg-white hover:bg-cream',
      danger: 'border border-chili bg-white text-chili hover:bg-chili-soft', quiet: 'hover:bg-black/5',
    },
    full: { true: 'w-full' },
  }, defaultVariants: { tone: 'plain' },
})
export function Button({ tone, full, className, ...p }: ComponentProps<'button'> & VariantProps<typeof buttonStyle>) {
  return <button type="button" {...p} className={cn(buttonStyle({ tone, full }), className)} />
}
export const Card = ({ className, ops, ...p }: ComponentProps<'section'> & { ops?: boolean }) => <section {...p} className={cn('min-w-0 border border-line bg-white p-4', ops ? 'rounded-xl' : 'rounded-[20px]', className)} />

type Tone = 'good' | 'warn' | 'bad' | 'info' | 'idle'
const ICON: Record<Tone, LucideIcon> = { good: CheckCircle2, warn: Clock, bad: AlertTriangle, info: Info, idle: CircleDashed }
const TONE: Record<Tone, string> = { good: 'bg-herb-soft text-herb', warn: 'bg-yolk-soft text-[#6b4a00]', bad: 'bg-chili-soft text-[#8a2710]', info: 'bg-[#e7eef5] text-[#23415e]', idle: 'bg-[#efede6] text-[#4c5048]' }
/** Status is always an icon plus words, never colour alone. */
export function Badge({ tone = 'idle', icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) {
  const I = icon ?? ICON[tone]
  return <span className={cn('inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-label font-medium', TONE[tone])}><I aria-hidden className="size-4 shrink-0" />{children}</span>
}
const STATUS: Record<string, Tone> = {
  awaiting_payment: 'warn', awaiting_store: 'warn', accepted: 'info', preparing: 'info', ready: 'info', delivered: 'good', cancelled: 'bad',
  pending: 'warn', failed: 'bad', paid: 'good', partially_refunded: 'info', refunded: 'info', held: 'warn', reserved: 'info', out: 'info', inspecting: 'warn', cleaning: 'info', disputed: 'bad', released: 'good', expired: 'idle',
  eligible: 'info', payable: 'good', recorded_paid: 'good', reversed: 'bad', draft: 'idle', submitted: 'warn', approved: 'good', changes_requested: 'bad', proposed: 'warn', executing: 'info', succeeded: 'good', rejected: 'bad',
  queued: 'warn', running: 'info', sending: 'info', sent: 'good', dead: 'bad', open: 'bad', rechecking: 'warn', resolved: 'good', blocked: 'bad',
}
export const StatusBadge = ({ status, labels }: { status: string; labels: Record<string, string> }) => <Badge tone={STATUS[status] ?? 'idle'}>{labels[status] ?? status}</Badge>
export const Money = ({ satang, className }: { satang: number; className?: string }) => <span className={cn('tnum whitespace-nowrap', className)}>{formatBaht(satang)}</span>

export function Row({ label, children, strong }: { label: ReactNode; children: ReactNode; strong?: boolean }) {
  return <div className={cn('flex items-baseline justify-between gap-4 py-1', strong && 'font-semibold')}><dt className={strong ? '' : 'text-muted'}>{label}</dt><dd className="text-right">{children}</dd></div>
}
export function Bill({ b, stove, lines }: { b: { diners: number | null; sets?: number; foodSatang: number; discountSatang?: number; deliverySatang: number; depositSatang: number; mealSatang: number; perPersonSatang: number | null; totalSatang: number }; stove: boolean; lines?: { name: string; kind: string; per?: string; qty: number; unitSatang: number }[] }) {
  return (
    <dl>
      {lines && !b.discountSatang ? [...lines].sort((x, y) => Number(y.kind === 'set') - Number(x.kind === 'set')).map(l => <Row key={l.name} label={l.kind === 'set' ? `${l.name} · ${l.qty} ${l.per === 'set' ? 'ชุด' : 'คน'}` : `${l.name} × ${l.qty}`}><Money satang={l.qty * l.unitSatang} /></Row>) : <Row label={`ค่าอาหาร ${b.sets ? `${b.sets} ชุด` : `${b.diners} คน`}`}><Money satang={b.foodSatang} /></Row>}
      <Row label="ค่าส่ง"><Money satang={b.deliverySatang} /></Row>
      {b.perPersonSatang !== null && <Row label="เฉลี่ยต่อคน (ไม่รวมมัดจำ)"><Money satang={b.perPersonSatang} /></Row>}
      <Row label={stove ? 'มัดจำเตา · ได้คืนหลังตรวจรับ' : 'ใช้เตาของตัวเอง'}><Money satang={b.depositSatang} /></Row>
      <div className="mt-2 flex items-end justify-between border-t border-dashed border-line pt-3 font-semibold"><dt>ยอดชำระ</dt><dd className="text-total" aria-live="polite"><Money satang={b.totalSatang} /></dd></div>
    </dl>
  )
}
export function Notice({ tone = 'info', title, children, className }: { tone?: Tone; title?: string; children?: ReactNode; className?: string }) {
  const I = tone === 'bad' ? XCircle : ICON[tone]
  return <div role={tone === 'bad' ? 'alert' : 'status'} className={cn('flex gap-3 rounded-xl p-3', TONE[tone], className)}><I aria-hidden className="mt-0.5 size-5 shrink-0" /><div className="min-w-0">{title && <p className="font-semibold">{title}</p>}{children}</div></div>
}
export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-field px-4 py-8 text-center"><p className="font-semibold">{title}</p>{children && <div className="mt-1 text-muted">{children}</div>}</div>
}
export const inputStyle = 'block min-h-12 w-full rounded-xl border border-field bg-white px-3 py-2 text-body'
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <label className="block"><span className="mb-1 block text-label font-medium">{label}</span>{children}{hint && <span className="mt-1 block text-label text-muted">{hint}</span>}</label>
}
export function Stat({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) {
  return <div className="min-w-0 rounded-xl border border-line bg-white p-4"><p className="text-label text-muted">{label}</p><p className="tnum mt-1 text-heading font-semibold">{value}</p>{note && <p className="mt-1 text-label text-muted">{note}</p>}</div>
}
export function PageTitle({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <header className="mb-4 flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h1 className="text-heading font-semibold">{title}</h1>{children && <div className="mt-1 max-w-[65ch] text-muted">{children}</div>}</div>{action}</header>
}
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return <div role="status" aria-label="กำลังโหลด" className="space-y-4">{Array.from({ length: rows }, (_, i) => <div key={i} className="h-32 animate-pulse rounded-xl bg-black/6" />)}</div>
}
