'use client'
import { Menu, WifiOff } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { type ReactNode, useEffect, useState, useSyncExternalStore } from 'react'
import { cn } from '@/lib/cn'
import { api } from './action'
import { Button, buttonStyle } from './ui'

const subscribe = (f: () => void) => { window.addEventListener('online', f); window.addEventListener('offline', f); return () => { window.removeEventListener('online', f); window.removeEventListener('offline', f) } }
export function OfflineBar() {
  const online = useSyncExternalStore(subscribe, () => navigator.onLine, () => true)
  if (online) return null
  return <div role="alert" className="flex items-center justify-center gap-2 bg-ink px-4 py-2 text-center text-white"><WifiOff aria-hidden className="size-5 shrink-0" />ออฟไลน์อยู่ ข้อมูลอาจไม่ล่าสุด สิ่งที่กรอกไว้ยังอยู่</div>
}

export function DemoBar({ now, name }: { now: string; name: string | null }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const advance = async (minutes: number) => { setBusy(true); await api('/api/demo', { action: 'advance', minutes }); setBusy(false); router.refresh() }
  return (
    <div className="border-b border-line bg-yolk-soft px-4 py-1.5 text-label">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <span><b>โหมดทดลอง</b> · ข้อมูลสมมติ ไม่มีเงินจริง · {now}</span>
        <details className="relative">
          <summary className="flex min-h-12 items-center underline underline-offset-4">{name ? `ใช้งานเป็น ${name}` : 'เครื่องมือทดลอง'}</summary>
          <div className="absolute left-0 z-30 sm:left-auto sm:right-0 mt-1 grid w-64 gap-2 rounded-xl border border-line bg-white p-3 shadow-lg">
            <Link prefetch={false} className={buttonStyle({ tone: 'herb' })} href="/demo">เปลี่ยนบทบาท</Link>
            <Button disabled={busy} onClick={() => advance(1)}>เลื่อนเวลา 1 นาที</Button>
            <Button disabled={busy} onClick={() => advance(11)}>เลื่อนเวลา 11 นาที</Button>
            <Button disabled={busy} onClick={() => advance(1440)}>เลื่อนเวลา 1 วัน</Button>
          </div>
        </details>
      </div>
    </div>
  )
}

/** Refetches server data while something can still change, and when the tab comes back. `behind` keeps going while another tab is in front. */
export function AutoRefresh({ seconds = 10, behind = false }: { seconds?: number; behind?: boolean }) {
  const router = useRouter()
  useEffect(() => {
    const go = () => { if ((behind || document.visibilityState === 'visible') && navigator.onLine) router.refresh() }
    const t = setInterval(go, seconds * 1000)
    document.addEventListener('visibilitychange', go)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', go) }
  }, [router, seconds, behind])
  return null
}
export function LogoutButton() {
  const router = useRouter()
  return <Button tone="quiet" className="text-label lg:-ml-4" onClick={async () => { await api('/api/auth/logout'); router.push('/'); router.refresh() }}>ออกจากระบบ</Button>
}
export interface OpsItem { href: string; label: string; short?: string; icon: ReactNode; count?: number }
const Count = ({ n, on }: { n: number; on?: boolean }) => <span className={cn('tnum rounded-lg px-2 text-label', on ? 'bg-white text-herb' : 'bg-chili text-white')}>{n}<span className="sr-only"> รายการ</span></span>
const TAB = 'relative flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-label leading-5'
const Dot = ({ n }: { n: number }) => <span className="tnum absolute left-1/2 top-0.5 ml-2 min-w-5 rounded-full bg-chili px-1 text-center text-[0.75rem] font-semibold leading-5 text-white">{n}<span className="sr-only"> รายการ</span></span>
/** A sidebar from 1024px. Below that the same links are tabs at the bottom, within reach of a thumb: at most five, the rest behind "เพิ่มเติม". */
export function OpsNav({ items }: { items: OpsItem[] }) {
  const path = usePathname()
  const isOn = (i: OpsItem) => path === i.href || (i.href.split('/').length > 2 && path.startsWith(`${i.href}/`))
  const link = (i: OpsItem) => <Link key={i.href} href={i.href} aria-current={isOn(i) ? 'page' : undefined} className={cn('flex min-h-12 items-center gap-3 rounded-xl px-3', isOn(i) ? 'bg-herb text-white' : 'hover:bg-black/5')}>{i.icon}<span className="flex-1">{i.label}</span>{!!i.count && <Count n={i.count} on={isOn(i)} />}</Link>
  const [tabs, rest] = items.length > 5 ? [items.slice(0, 4), items.slice(4)] : [items, []]
  const waiting = rest.reduce((n, i) => n + (i.count ?? 0), 0), inRest = rest.some(isOn)
  return (
    <>
      <nav aria-label="เมนูงาน" className="hidden flex-col gap-1 lg:flex">{items.map(link)}</nav>
      {items.length > 1 && <nav aria-label="เมนูงาน" data-tabs className="tabs-bottom fixed inset-x-0 bottom-0 z-20 border-t border-line bg-white lg:hidden">
        <ul className="mx-auto flex max-w-xl">
          {tabs.map(i => <li key={i.href} className="min-w-0 flex-1"><Link href={i.href} aria-current={isOn(i) ? 'page' : undefined} className={cn(TAB, isOn(i) ? 'font-semibold text-herb' : 'text-muted')}>{isOn(i) && <span aria-hidden className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-herb" />}{i.icon}<span>{i.short ?? i.label}</span>{!!i.count && <Dot n={i.count} />}</Link></li>)}
          {rest.length > 0 && <li className="min-w-0 flex-1"><details key={path} onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false }} onKeyDown={e => { if (e.key === 'Escape') { e.currentTarget.open = false; e.currentTarget.querySelector('summary')?.focus() } }}>
            <summary className={cn(TAB, 'cursor-pointer list-none [&::-webkit-details-marker]:hidden', inRest ? 'font-semibold text-herb' : 'text-muted')}>{inRest && <span aria-hidden className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-herb" />}<Menu aria-hidden className="size-5" /><span>เพิ่มเติม</span>{waiting > 0 && <Dot n={waiting} />}</summary>
            <div className="absolute bottom-full right-2 mb-2 grid w-64 gap-1 rounded-xl border border-line bg-white p-2 shadow-lg">{rest.map(link)}</div>
          </details></li>}
        </ul>
      </nav>}
    </>
  )
}
