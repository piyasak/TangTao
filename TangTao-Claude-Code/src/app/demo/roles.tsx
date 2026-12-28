'use client'
import { useRouter } from 'next/navigation'
import { useState } from 'react'
import { type ApiError, api, ErrorNote } from '@/components/action'
import { Button } from '@/components/ui'
export function DemoRoles({ people }: { people: { key: string; label: string; name: string; about: string }[] }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const login = async (persona: string) => { setBusy(true); const r = await api<{ home: string }>('/api/demo', { action: 'login', persona }); setBusy(false); if (r.ok) { router.push(r.data.home); router.refresh() } else setError(r.error) }
  return (
    <>
      <ErrorNote error={error} />
      <ul className="grid gap-3 sm:grid-cols-2">{people.map(p => <li key={p.key}><button type="button" disabled={busy} onClick={() => login(p.key)} data-persona={p.key} className="h-full w-full rounded-[20px] border border-line bg-white p-4 text-left hover:border-herb"><span className="block font-semibold">{p.label}</span><span className="block text-label text-muted">{p.name} · {p.about}</span></button></li>)}</ul>
      <div className="mt-6 border-t border-line pt-4"><Button tone="danger" disabled={busy} onClick={async () => { setBusy(true); const r = await api('/api/demo', { action: 'reset' }); setBusy(false); setDone(r.ok); if (!r.ok) setError(r.error); router.refresh() }}>รีเซ็ตข้อมูลทดลอง</Button><p className="mt-2 text-label text-muted" role="status">{done ? 'รีเซ็ตแล้ว เลือกบทบาทเพื่อเริ่มใหม่' : 'ลบรายการที่ทดลองทำ แล้วกลับไปเวลา 28 ธ.ค. 16.00 น.'}</p></div>
    </>
  )
}
