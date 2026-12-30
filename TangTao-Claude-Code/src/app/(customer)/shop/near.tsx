'use client'
import { Crosshair, MapPin } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { api, Busy } from '@/components/action'
import { PinPicker } from '@/components/map'
import { Button, Card } from '@/components/ui'
import type { Pin } from '@/domain/geo'

/** Where distances are measured from. The phone's position is asked for only after a tap. */
export function Near({ from, start }: { from: 'chosen' | 'last' | null; start: Pin }) {
  const router = useRouter()
  const [map, setMap] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [pending, begin] = useTransition()
  const save = async (pin: Pin) => { const r = await api('/api/near', { pin }); setBusy(false); if (r.ok) begin(() => router.refresh()); else setNote(r.error.message) }
  const locate = () => {
    if (!navigator.geolocation) { setNote('เครื่องนี้หาตำแหน่งให้ไม่ได้ เลือกบนแผนที่แทนได้'); return }
    setBusy(true); setNote('')
    navigator.geolocation.getCurrentPosition(p => void save({ lat: p.coords.latitude, lng: p.coords.longitude }), () => { setBusy(false); setNote('ยังไม่ได้รับอนุญาตให้ใช้ตำแหน่ง เลือกบนแผนที่แทนได้') }, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 })
  }
  const picker = <PinPicker open={map} onOpenChange={setMap} value={null} start={start} title="เลือกจุดของคุณ" confirm="ดูร้านใกล้ตรงนี้" onPick={p => void save(p)} onFail={() => setNote('แผนที่เปิดไม่ได้ตอนนี้ ดูร้านทั้งหมดได้ด้านล่าง')} />
  const status = note && <p role="status" className="text-label text-muted">{note}</p>
  if (from) return (
    <div><div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"><span className="flex min-w-0 items-center gap-1.5"><MapPin aria-hidden className="size-5 shrink-0 text-chili" />{from === 'chosen' ? 'วัดจากจุดที่คุณเลือก' : 'วัดจากที่ส่งครั้งก่อน'}</span>
      <span className="flex gap-2"><Button disabled={busy || pending} onClick={locate}><Crosshair aria-hidden className="size-5" /><Busy on={busy || pending}>ตรงนี้</Busy></Button><Button onClick={() => setMap(true)}>แผนที่</Button></span></div>{status}{picker}</div>
  )
  return (
    <Card aria-label="ร้านใกล้คุณ" className="space-y-2 border-herb"><h2 className="text-[1.1875rem] font-semibold">ร้านไหนใกล้คุณ?</h2><p className="text-label text-muted">บอกจุดของคุณ แล้วเราจะเรียงร้านตามระยะทาง</p>
      <Button tone="herb" full disabled={busy || pending} onClick={locate}><Crosshair aria-hidden className="size-5" /><Busy on={busy || pending}>ใช้ตำแหน่งของฉัน</Busy></Button><Button full onClick={() => setMap(true)}><MapPin aria-hidden className="size-5" />เลือกบนแผนที่</Button>{status}{picker}</Card>
  )
}
