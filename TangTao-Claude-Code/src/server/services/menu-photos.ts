import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { AppError } from '@/domain/errors'
import { addMinutes } from '@/domain/time'
import { getFile, putFile, sniffImage } from '../adapters/storage'
import { type Actor, audit, requireBranch } from '../core'
import { clock, type Db } from '../db'

export type PhotoAi = 'made' | 'improved' | null
export interface MenuPhoto { id: string; ai: PhotoAi }
const PER_DAY = 100

/** Every photo is redrawn at one size and shape. That also drops the place and phone details hidden in the file. */
export async function normalize(data: Uint8Array): Promise<Buffer> {
  if (!sniffImage(data)) throw new AppError('INVALID', 'รองรับเฉพาะรูป JPEG, PNG และ WebP')
  try { return await sharp(data, { limitInputPixels: 50_000_000 }).rotate().resize(1200, 900, { fit: 'cover', position: 'attention' }).webp({ quality: 80 }).toBuffer() } catch { throw new AppError('INVALID', 'เปิดรูปนี้ไม่ได้ ลองรูปอื่น') }
}
export async function saveMenuPhoto(db: Db, actor: Actor, branchId: string, data: Uint8Array, ai: PhotoAi): Promise<MenuPhoto> {
  requireBranch(actor, branchId)
  await db.tx(async tx => {
    const { n } = await tx.one<{ n: number }>('select count(*)::int as n from menu_photos where branch_id = $1 and created_at > $2', [branchId, addMinutes(await clock(tx), -1440)])
    if (n >= PER_DAY) throw new AppError('RATE_LIMITED', `วันนี้เพิ่มรูปครบ ${PER_DAY} รูปแล้ว`)
  })
  const file = await normalize(data)
  const path = `${branchId}/${randomUUID()}`
  await putFile('menu-photos', path, file, 'image/webp')
  return db.tx(async tx => {
    const now = await clock(tx)
    const row = await tx.one<{ id: string }>('insert into menu_photos (branch_id, uploaded_by, object_path, size_bytes, ai, created_at) values ($1,$2,$3,$4,$5,$6) returning id', [branchId, actor.id, path, file.length, ai, now])
    await audit(tx, { actorId: actor.id, actorType: 'user', action: 'store.photo', targetType: 'branch', targetId: branchId, after: { id: row.id, ai }, at: now })
    return { id: row.id, ai }
  })
}
/** The store's own photo, for the AI helper. */
export async function readOwnPhoto(db: Db, branchId: string, photoId: string) {
  const p = await db.tx(tx => tx.maybe<{ object_path: string; ai: PhotoAi }>('select object_path, ai from menu_photos where id = $1 and branch_id = $2', [photoId, branchId]))
  if (!p) throw new AppError('NOT_FOUND', 'ไม่พบรูป')
  return { ai: p.ai, dataUri: `data:image/jpeg;base64,${(await sharp(await getFile('menu-photos', p.object_path)).jpeg({ quality: 85 }).toBuffer()).toString('base64')}` }
}
