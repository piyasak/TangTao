'use client'
import { MessageCircle, UserPlus } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { ActionButton, api, Busy, ErrorNote, useAction } from '@/components/action'
import { Button, buttonStyle } from '@/components/ui'

interface Link { text: string; minutes: number; account: string | null; addUrl: string | null; sendUrl: string | null }
export function LineAlerts({ url, phones, demo }: { url: string; phones: { id: string; since: string }[]; demo: boolean }) {
  const router = useRouter()
  const { run, pending, error } = useAction()
  const [link, setLink] = useState<(Link & { had: string }) | null>(null)
  const [tested, setTested] = useState(false)
  const now = phones.map(p => p.id + p.since).join()
  const waiting = link !== null && link.had === now
  // The answer comes from LINE, not from this page, so look for it while a code is open.
  useEffect(() => {
    if (!waiting) return
    const poll = setInterval(() => router.refresh(), 4000), stop = setTimeout(() => setLink(null), link.minutes * 60_000)
    return () => { clearInterval(poll); clearTimeout(stop) }
  }, [waiting, link, router])
  return (
    <div className="space-y-3">
      {phones.length ? <ul className="divide-y divide-line">{phones.map((p, i) => <li key={p.id} className="flex items-center justify-between gap-2 py-2"><span>LINE เครื่องที่ {i + 1}<span className="block text-label text-muted">เชื่อมเมื่อ {p.since}</span></span><ActionButton tone="plain" url={url} body={{ action: 'remove', id: p.id }}><span className="sr-only">เครื่องที่ {i + 1} </span>เอาออก</ActionButton></li>)}</ul>
        : <p>ออเดอร์เข้าเมื่อไร LINE จะเตือนทันที แม้ไม่ได้เปิดหน้านี้</p>}
      {waiting ? (
        <div className="space-y-2 rounded-xl bg-yolk-soft p-3">
          {link.sendUrl && link.addUrl ? <>
            <p>ทำบนมือถือที่จะรับแจ้งเตือน</p>
            <a className={buttonStyle({ full: true })} href={link.addUrl} target="_blank" rel="noreferrer"><UserPlus aria-hidden className="size-5" />1. เพิ่มเพื่อนใน LINE</a>
            <a className={buttonStyle({ tone: 'herb', full: true })} href={link.sendUrl} target="_blank" rel="noreferrer"><MessageCircle aria-hidden className="size-5" />2. เปิดแชตแล้วกดส่ง</a>
          </> : demo && <Button tone="herb" full onClick={() => void api('/api/demo', { action: 'line', text: link.text }).then(() => router.refresh())}>จำลองการส่งใน LINE</Button>}
          <p className="text-label">หรือส่งข้อความนี้{link.account && ` ไปที่ ${link.account}`} ภายใน {link.minutes} นาที<b className="mt-1 block select-all break-words text-body">{link.text}</b></p>
          <p role="status" className="text-label text-muted">รอข้อความจาก LINE…</p>
        </div>
      ) : <Button tone={phones.length ? 'plain' : 'herb'} full disabled={pending} onClick={() => void run<Link>(url, { action: 'start' }, { onOk: r => setLink({ ...r, had: now }) })}><Busy on={pending}>{phones.length ? 'เชื่อมอีกเครื่อง' : 'รับแจ้งเตือนทาง LINE'}</Busy></Button>}
      {phones.length > 0 && !waiting && <Button full disabled={pending} onClick={() => { setTested(false); void run(url, { action: 'test' }, { onOk: () => setTested(true) }) }}>ลองส่งข้อความทดสอบ</Button>}
      {tested && <p role="status" className="text-herb">ส่งแล้ว ดูใน LINE ได้เลย</p>}
      <ErrorNote error={error} />
    </div>
  )
}
