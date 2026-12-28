import { createHash } from 'node:crypto'

/** Stable JSON: object keys sorted, so the same payload always has the same hash. */
export function canonical(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v ?? null)
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`
  return `{${Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => `${JSON.stringify(k)}:${canonical(x)}`).join(',')}}`
}
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const payloadHash = (v: unknown) => sha256(canonical(v))
