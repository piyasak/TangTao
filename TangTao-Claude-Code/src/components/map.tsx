'use client'
import 'maplibre-gl/dist/maplibre-gl.css'
import { Crosshair, MapPin, Minus, Plus } from 'lucide-react'
import type { Map as MapLibre } from 'maplibre-gl'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { cn } from '@/lib/cn'
import { type Pin, kmTh, metresBetween } from '@/domain/geo'
import { Sheet } from './action'
import { Button, Notice } from './ui'

const STYLE = 'https://tiles.openfreemap.org/styles/liberty'
const GIVE_UP_MS = 12_000

/** OpenFreeMap needs no key and takes no cookies. It only ever sees which part of the map is on screen. */
function MapCanvas({ center, zoom = 15, marker, interactive, onCenter, onReady, onFail, className, label }: { center: Pin; zoom?: number; marker?: Pin | null; interactive?: boolean; onCenter?: (p: Pin) => void; onReady?: (m: MapLibre) => void; onFail: () => void; className?: string; label: string }) {
  const box = useRef<HTMLDivElement>(null)
  const start = useRef({ center, zoom, marker })
  const ready = useEffectEvent((m: MapLibre) => onReady?.(m))
  const moved = useEffectEvent((p: Pin) => onCenter?.(p))
  const fail = useEffectEvent(() => onFail())
  useEffect(() => {
    let map: MapLibre | undefined, gone = false, loaded = false
    const timer = setTimeout(() => { if (!loaded && !gone) fail() }, GIVE_UP_MS)
    void import('maplibre-gl').then(lib => {
      if (gone || !box.current) return
      lib.setWorkerUrl(`${window.location.origin}/maplibre/maplibre-gl-worker.mjs?v=${lib.getVersion()}`)
      const { center: c, zoom: z, marker: m } = start.current
      map = new lib.Map({ container: box.current, style: STYLE, center: [c.lng, c.lat], zoom: z, interactive: !!interactive, attributionControl: { compact: false }, dragRotate: false, pitchWithRotate: false, touchPitch: false, maxZoom: 19, locale: { 'Map.Title': label } })
      map.touchZoomRotate.disableRotation()
      if (m) new lib.Marker({ color: '#b93419' }).setLngLat([m.lng, m.lat]).addTo(map)
      // One drawn tile proves the service, the worker and the phone all work. A slow phone may need much longer for the rest.
      map.on('load', () => { loaded = true }); map.on('sourcedata', e => { if (e.tile) loaded = true })
      // "moveend" also fires for our own jumps, so the pin always matches what is under the marker.
      map.on('moveend', () => { const p = map!.getCenter(); moved({ lat: p.lat, lng: p.lng }) })
      ready(map)
    }).catch(() => { if (!gone) fail() })
    return () => { gone = true; clearTimeout(timer); map?.remove() }
  }, [interactive, label])
  return <div ref={box} className={cn('bg-[#eef0ea] [&_.maplibregl-ctrl-attrib]:text-[0.625rem]', className)} />
}

/** A still map with one pin. When it cannot load, whatever is passed as children takes its place. */
export function MapPreview({ pin, label, className, children }: { pin: Pin; label: string; className?: string; children?: React.ReactNode }) {
  const [failed, setFailed] = useState(false)
  if (failed) return <>{children}</>
  return <MapCanvas key={`${pin.lat},${pin.lng}`} center={pin} marker={pin} label={label} onFail={() => setFailed(true)} className={cn('h-44 w-full overflow-hidden rounded-xl border border-line', className)} />
}

/** The map moves under a fixed pin, which is easier with a thumb than dragging a marker. */
export function PinPicker({ open, onOpenChange, value, start, shop, radiusM, title, confirm, onPick, onFail }: { open: boolean; onOpenChange: (o: boolean) => void; value: Pin | null; start: Pin; shop?: Pin | null; radiusM?: number; title: string; confirm: string; onPick: (p: Pin) => void; onFail: () => void }) {
  return <Sheet open={open} onOpenChange={onOpenChange} title={title} description="เลื่อนแผนที่ให้หมุดอยู่ตรงจุดที่ต้องการ">
    {open && <Picker value={value} start={start} shop={shop} radiusM={radiusM} confirm={confirm} title={title} onPick={p => { onPick(p); onOpenChange(false) }} onFail={() => { onFail(); onOpenChange(false) }} />}
  </Sheet>
}
function Picker({ value, start, shop, radiusM, confirm, title, onPick, onFail }: { value: Pin | null; start: Pin; shop?: Pin | null; radiusM?: number; confirm: string; title: string; onPick: (p: Pin) => void; onFail: () => void }) {
  const map = useRef<MapLibre | null>(null)
  // Until the map has moved, the pin is only our guess, and a guess must not become someone's address.
  const [at, setAt] = useState<Pin | null>(value)
  const found = useRef<Pin | null>(null)
  const [locating, setLocating] = useState(false)
  const [note, setNote] = useState('')
  // The position can arrive before the map has; then the map opens on it instead.
  const show = () => { if (found.current) map.current?.jumpTo({ center: [found.current.lng, found.current.lat], zoom: 17 }) }
  const locate = () => {
    if (!navigator.geolocation) { setNote('เครื่องนี้หาตำแหน่งให้ไม่ได้ เลื่อนแผนที่เองได้เลย'); return }
    setLocating(true); setNote('')
    navigator.geolocation.getCurrentPosition(
      p => { setLocating(false); found.current = { lat: p.coords.latitude, lng: p.coords.longitude }; setAt(found.current); show(); if (p.coords.accuracy > 100) setNote('ตำแหน่งยังไม่แม่น ช่วยเลื่อนหมุดให้ตรงบ้านอีกนิด') },
      () => { setLocating(false); setNote('ยังไม่ได้รับอนุญาตให้ใช้ตำแหน่ง เลื่อนแผนที่เองได้เลย') }, { enableHighAccuracy: true, timeout: 10_000, maximumAge: 60_000 })
  }
  const far = at && shop && radiusM ? metresBetween(at, shop) : null
  const tooFar = far !== null && far > radiusM!
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <Button tone="herb" full disabled={locating} onClick={locate}><Crosshair aria-hidden className="size-5" />{locating ? 'กำลังหาตำแหน่ง' : 'ใช้ตำแหน่งของฉันตอนนี้'}</Button>
      <div className="relative min-h-72 flex-1 overflow-hidden rounded-xl border border-line">
        <MapCanvas center={value ?? start} zoom={value ? 17 : 14} interactive label={title} onReady={m => { map.current = m; show() }} onCenter={p => { setAt(p) }} onFail={onFail} className="absolute! inset-0" />
        <MapPin aria-hidden className="pointer-events-none absolute left-1/2 top-1/2 size-11 -translate-x-1/2 -translate-y-full fill-chili stroke-white drop-shadow" />
        <div className="absolute right-2 top-2 flex flex-col gap-2"><Button aria-label="ขยายแผนที่" onClick={() => map.current?.zoomIn()}><Plus aria-hidden className="size-5" /></Button><Button aria-label="ย่อแผนที่" onClick={() => map.current?.zoomOut()}><Minus aria-hidden className="size-5" /></Button></div>
      </div>
      {note && <p role="status" className="text-label text-muted">{note}</p>}
      {tooFar ? <Notice tone="warn">ห่างจากร้าน {kmTh(far)} ร้านส่งไม่เกิน {kmTh(radiusM!)}</Notice> : far !== null && <p role="status" className="text-label text-muted">ห่างจากร้านประมาณ {kmTh(far)}</p>}
      <Button tone="chili" full disabled={!at || tooFar} onClick={() => at && onPick(at)}>{at ? confirm : 'เลื่อนแผนที่เพื่อเลือกจุด'}</Button>
    </div>
  )
}
