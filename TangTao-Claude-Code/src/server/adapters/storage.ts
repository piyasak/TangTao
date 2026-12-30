import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { AppError } from '@/domain/errors'
import { config } from '../config'

/** Recognises images by content; the browser's declared type is not trusted. */
export function sniffImage(b: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x)
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp'
  return null
}
type Bucket = 'evidence' | 'menu-photos'
const localPath = (bucket: Bucket, p: string) => {
  if (!/^[0-9a-f-]+\/[0-9a-f-]+$/.test(p)) throw new Error('bad object path')
  return path.join(/* turbopackIgnore: true */ process.cwd(), config().dataDir, bucket, p)
}
function remote(bucket: Bucket, p: string) {
  const { url, serviceKey } = config().supabase
  if (!url || !serviceKey) throw new AppError('DISABLED', 'ยังไม่ได้ตั้งค่าที่เก็บรูป')
  return { url: `${url}/storage/v1/object/${bucket}/${p}`, headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` } }
}
export async function putFile(bucket: Bucket, p: string, data: Uint8Array, mime: string) {
  if (config().mode === 'demo') { const f = localPath(bucket, p); await mkdir(path.dirname(f), { recursive: true }); return writeFile(f, data) }
  const r = remote(bucket, p)
  const res = await fetch(r.url, { method: 'POST', headers: { ...r.headers, 'content-type': mime }, body: Buffer.from(data), signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`storage upload failed with HTTP ${res.status}`)
}
export async function getFile(bucket: Bucket, p: string): Promise<Uint8Array> {
  if (config().mode === 'demo') return readFile(localPath(bucket, p))
  const r = remote(bucket, p)
  const res = await fetch(r.url, { headers: r.headers, signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw new Error(`storage download failed with HTTP ${res.status}`)
  return new Uint8Array(await res.arrayBuffer())
}
export const putEvidence = (p: string, data: Uint8Array, mime: string) => putFile('evidence', p, data, mime)
export const getEvidence = (p: string) => getFile('evidence', p)
