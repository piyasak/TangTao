import { z } from 'zod'
export interface Pin { lat: number; lng: number }
/** Six decimals is about 10 cm. The box is Thailand, so swapped or empty coordinates are refused. */
const degrees = (min: number, max: number) => z.number().min(min, 'จุดบนแผนที่ต้องอยู่ในประเทศไทย').max(max, 'จุดบนแผนที่ต้องอยู่ในประเทศไทย').transform(n => Math.round(n * 1e6) / 1e6)
export const pinInput = z.object({ lat: degrees(5.5, 20.6), lng: degrees(97.2, 105.8) }).strict()
/** Used only when an area has no centre of its own. */
export const BANGKOK: Pin = { lat: 13.7563, lng: 100.5018 }
export const pinOf = (r: { lat?: unknown; lng?: unknown } | null | undefined): Pin | null => (typeof r?.lat === 'number' && typeof r.lng === 'number' ? { lat: r.lat, lng: r.lng } : null)

/** Straight-line metres. Roads are longer, so this decides "too far", never a price. */
export function metresBetween(a: Pin, b: Pin): number {
  const rad = Math.PI / 180
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2
  return Math.round(2 * 6_371_000 * Math.asin(Math.sqrt(h)))
}
export const kmTh = (m: number) => `${(m / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })} กม.`
/** How far a store is, in the groups a customer thinks in. */
export const RANGES = [{ key: 'r1', upTo: 1000, label: 'ไม่เกิน 1 กม.' }, { key: 'r2', upTo: 2000, label: '1–2 กม.' }, { key: 'r5', upTo: 5000, label: '2–5 กม.' }, { key: 'far', upTo: Infinity, label: 'เกิน 5 กม.' }] as const
export function byRange<T extends { distanceM: number | null }>(items: T[]): { key: string; label: string; items: T[] }[] {
  const known = RANGES.map((r, i) => ({ key: r.key as string, label: r.label as string, items: items.filter(o => o.distanceM !== null && o.distanceM <= r.upTo && o.distanceM > (RANGES[i - 1]?.upTo ?? -1)) }))
  const unknown = items.filter(o => o.distanceM === null)
  return unknown.length ? [...known, { key: 'unknown', label: 'ยังไม่ทราบระยะ', items: unknown }] : known
}
export const mapsLink = (p: Pin) => `https://www.google.com/maps/search/?api=1&query=${p.lat}%2C${p.lng}`
export const navigateLink = (p: Pin) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat}%2C${p.lng}`
