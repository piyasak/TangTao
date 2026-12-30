'use client'
import { cn } from '@/lib/cn'
const chip = (on: boolean, off?: boolean) => cn('relative flex min-h-12 cursor-pointer items-center justify-center whitespace-nowrap rounded-xl border px-3 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-herb', on ? 'border-chili bg-chili-soft font-semibold text-[#8a2710]' : 'border-line bg-white', off && 'cursor-not-allowed bg-[#f4f2ec] text-muted')

export interface SlotChoice { value: string; day: string; time: string; full?: boolean }
/** A day, then a time. Two taps, and nothing hides inside a dropdown. */
export function SlotPicker({ slots, value, onChange }: { slots: SlotChoice[]; value: string; onChange: (v: string) => void }) {
  const days = [...new Set(slots.map(s => s.day))]
  const current = slots.find(s => s.value === value)
  const day = current?.day ?? days[0]
  if (!slots.length) return <p className="text-muted">ยังไม่มีรอบ</p>
  const row = '-mx-4 flex gap-2 overflow-x-auto px-4 py-1'
  return (
    <div className="space-y-1">
      <fieldset className="min-w-0"><legend className="mb-1 text-label font-medium">วันไหน</legend><div className={row}>{days.map(d => <label key={d} className={cn(chip(!!current && d === day), 'shrink-0')}><input type="radio" className="sr-only" name="day" checked={!!current && d === day} onChange={() => { const n = slots.find(s => s.day === d && s.time === current?.time && !s.full) ?? slots.find(s => s.day === d && !s.full) ?? slots.find(s => s.day === d); if (n) onChange(n.value) }} />{d}</label>)}</div></fieldset>
      <fieldset className="min-w-0"><legend className="mb-1 text-label font-medium">กี่โมง</legend><div className={row}>{slots.filter(s => s.day === day).map(s => <label key={s.value} className={cn(chip(s.value === value, s.full), 'shrink-0')}><input type="radio" className="sr-only" name="time" disabled={s.full} checked={s.value === value} onChange={() => onChange(s.value)} />{s.time}{s.full && ' (เต็ม)'}</label>)}</div></fieldset>
    </div>
  )
}
/** Any number of choices from one row that slides sideways. */
export function PickMany({ legend, options, value, onChange }: { legend: string; options: [string, string][]; value: string[]; onChange: (v: string[]) => void }) {
  return <fieldset className="min-w-0"><legend className="mb-1 text-label font-medium">{legend}</legend><div className="-mx-4 flex gap-2 overflow-x-auto px-4 py-1">{options.map(([k, label]) => { const on = value.includes(k); return <label key={k} className={cn(chip(on), 'shrink-0')}><input type="checkbox" className="sr-only" checked={on} onChange={() => onChange(on ? value.filter(x => x !== k) : [...value, k])} />{label}</label> })}</div></fieldset>
}
/** Tap to add or remove a ready-made phrase in a piece of text. */
export function PhraseChips({ legend, phrases, value, onChange }: { legend: string; phrases: string[]; value: string; onChange: (v: string) => void }) {
  const parts = value.split(' · ').filter(Boolean)
  return <fieldset><legend className="mb-1 text-label font-medium">{legend}</legend><div className="flex flex-wrap gap-2">{phrases.map(p => { const on = parts.includes(p); return <label key={p} className={chip(on)}><input type="checkbox" className="sr-only" checked={on} onChange={() => onChange((on ? parts.filter(x => x !== p) : [...parts, p]).join(' · '))} />{p}</label> })}</div></fieldset>
}
export function Choice({ legend, name, value, onChange, options, row }: { /** One line that slides sideways, for many short choices. */ row?: boolean; legend: string; name: string; value: string; onChange: (v: string) => void; options: [string, string, boolean?][] }) {
  return <fieldset className="min-w-0"><legend className="mb-1 text-label font-medium">{legend}</legend><div className={row ? '-mx-4 flex gap-2 overflow-x-auto px-4 py-1' : 'flex flex-wrap gap-2'}>{options.map(([k, label, off]) => <label key={k} className={cn(chip(value === k, off), row ? 'shrink-0' : 'flex-1')}><input type="radio" className="sr-only" name={name} disabled={off} checked={value === k} onChange={() => onChange(k)} />{label}</label>)}</div></fieldset>
}
