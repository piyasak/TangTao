'use client'
import { BellRing, Volume2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui'

/** Rings until every waiting order is answered. Browsers allow sound only after a tap, so the store turns it on once per visit. */
export function OrderAlarm({ waiting }: { waiting: number }) {
  const audio = useRef<AudioContext | null>(null)
  const [on, setOn] = useState(false)
  const [failed, setFailed] = useState(false)
  const start = async () => {
    try {
      const c = audio.current ??= new AudioContext()
      c.onstatechange = () => setOn(c.state === 'running')
      await c.resume(); setOn(c.state === 'running'); ring(c)
    } catch { setFailed(true) }
  }
  useEffect(() => () => { void audio.current?.close().catch(() => {}); audio.current = null }, [])
  useEffect(() => {
    if (!on || !waiting) return
    const go = () => { if (audio.current) ring(audio.current) }
    go(); const t = setInterval(go, 6000)
    return () => clearInterval(t)
  }, [on, waiting])
  useEffect(() => {
    if (!waiting) return
    const before = document.title
    document.title = `(${waiting}) ออเดอร์ใหม่`
    return () => { document.title = before }
  }, [waiting])
  // Keeps the screen awake where the phone allows it; a sleeping phone cannot ring.
  useEffect(() => {
    if (!on || !('wakeLock' in navigator)) return
    let lock: WakeLockSentinel | null = null, stopped = false
    const hold = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then(l => { if (stopped) void l.release(); else lock = l }).catch(() => {}) }
    hold(); document.addEventListener('visibilitychange', hold)
    return () => { stopped = true; document.removeEventListener('visibilitychange', hold); void lock?.release().catch(() => {}) }
  }, [on])
  if (on) return <p role="status" className="mt-3 flex items-center gap-2 text-label text-herb"><Volume2 aria-hidden className="size-5 shrink-0" />เสียงเตือนเปิดอยู่ เปิดหน้านี้ค้างไว้เพื่อให้ได้ยิน</p>
  return (
    <div className="mt-3 rounded-xl bg-yolk-soft p-3">
      <Button tone="herb" full onClick={() => void start()}><BellRing aria-hidden className="size-5" />เปิดเสียงเตือนออเดอร์ใหม่</Button>
      <p className="mt-2 text-label">{failed ? 'เครื่องนี้เล่นเสียงไม่ได้ เปิดหน้านี้ไว้แล้วคอยดูออเดอร์' : 'ตอนนี้ออเดอร์เข้าแบบไม่มีเสียง'}</p>
    </div>
  )
}
function ring(c: AudioContext) {
  for (const [at, hz] of [[0, 880], [0.22, 1175], [0.5, 880], [0.72, 1175]] as const) {
    const o = c.createOscillator(), g = c.createGain(), t = c.currentTime + at
    o.frequency.value = hz; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2)
    o.connect(g).connect(c.destination); o.start(t); o.stop(t + 0.21)
  }
}
