'use client'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { type ApiError, api, Busy, ErrorNote } from '@/components/action'
import { Button, Card, Field, inputStyle, Notice } from '@/components/ui'
import { type Liff, lineSignIn } from '@/lib/line-sign-in'

declare global { interface Window { liff?: Liff } }
const BACK = 'tt-line-back'
const loadLiff = () => new Promise<Liff>((ok, no) => {
  if (window.liff) return ok(window.liff)
  const s = document.createElement('script'); s.src = 'https://static.line-scdn.net/liff/edge/2/sdk.js'; s.onload = () => (window.liff ? ok(window.liff) : no(new Error())); s.onerror = () => no(new Error()); document.head.append(s)
})
export function LoginForms({ next, liffId, operators }: { next: string; liffId: string | null; operators: boolean }) {
  const router = useRouter()
  const [error, setError] = useState<ApiError | null>(null)
  const [pending, setPending] = useState(false)
  const done = () => { router.push(next); router.refresh() }
  const line = async (returning: boolean) => {
    setPending(true); setError(null)
    try {
      const liff = await loadLiff(); await liff.init({ liffId: liffId! })
      const r = await lineSignIn(liff, {
        returning, now: Date.now(), here: `${window.location.origin}/login?${new URLSearchParams({ next })}`, send: idToken => api('/api/auth/line', { idToken }),
        leave: () => sessionStorage.setItem(BACK, '1'), reload: () => window.location.reload(),
      })
      if (r.state === 'done') done(); else if (r.state === 'error') setError(r.error)
    } catch { setError({ code: 'OFFLINE', message: 'เปิด LINE Login ไม่สำเร็จ ลองใหม่อีกครั้ง' }) } finally { setPending(false) }
  }
  // Coming back from LINE finishes by itself; nobody should have to press the same button twice.
  const latest = useRef(line)
  useEffect(() => { latest.current = line })
  useEffect(() => {
    if (!liffId || !sessionStorage.getItem(BACK)) return
    sessionStorage.removeItem(BACK); const t = setTimeout(() => void latest.current(true), 0)
    return () => clearTimeout(t)
  }, [liffId])
  return (
    <>
      <ErrorNote error={error} />
      {liffId ? <Button tone="chili" full disabled={pending} onClick={() => void line(false)}><Busy on={pending}>เข้าสู่ระบบด้วย LINE</Busy></Button> : <Notice tone="warn">ยังไม่เปิดเข้าสู่ระบบด้วย LINE</Notice>}
      {operators && <Card><h2 className="mb-3 text-[1.1875rem] font-semibold">ร้าน คู่ค้า และผู้ดูแล</h2>
        <form className="space-y-3" onSubmit={async e => { e.preventDefault(); setPending(true); setError(null); const f = new FormData(e.currentTarget); const r = await api('/api/auth/operator', { email: f.get('email'), password: f.get('password') }); setPending(false); if (r.ok) done(); else setError(r.error) }}>
          <Field label="อีเมล"><input className={inputStyle} name="email" type="email" autoComplete="username" required /></Field><Field label="รหัสผ่าน"><input className={inputStyle} name="password" type="password" autoComplete="current-password" required /></Field>
          <Button type="submit" tone="herb" full disabled={pending}>เข้าสู่ระบบ</Button>
        </form></Card>}
    </>
  )
}
