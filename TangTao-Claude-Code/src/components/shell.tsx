'use client'
import { WifiOff } from 'lucide-react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useState, useSyncExternalStore } from 'react'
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
export function OpsNav({ items }: { items: { href: string; label: string; count?: number }[] }) {
  const path = usePathname()
  return (
    <nav aria-label="เมนูงาน" className="flex flex-wrap gap-1 lg:flex-col">
      {items.map(i => {
        const on = path === i.href || (i.href.split('/').length > 2 && path.startsWith(`${i.href}/`))
        return <Link key={i.href} href={i.href} aria-current={on ? 'page' : undefined} className={cn('flex min-h-12 items-center justify-between gap-2 rounded-xl px-3', on ? 'bg-herb text-white' : 'hover:bg-black/5')}>{i.label}{!!i.count && <span className={cn('tnum rounded-lg px-2 text-label', on ? 'bg-white text-herb' : 'bg-chili text-white')}>{i.count}<span className="sr-only"> รายการ</span></span>}</Link>
      })}
    </nav>
  )
}
