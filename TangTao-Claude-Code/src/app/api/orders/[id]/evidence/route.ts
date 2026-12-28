import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { putEvidence, sniffImage } from '@/server/adapters/storage'
import { requireBranch } from '@/server/core'
import { clock, getDb } from '@/server/db'
import { assertSameOrigin, errorResponse } from '@/server/http'
import { requireActor } from '@/server/session'

const MAX = 5 * 1024 * 1024
/** Raw image body. Only the order's store can upload, and only while a stove return is open. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req)
    const actor = await requireActor()
    const { id } = await params
    if (!z.uuid().safeParse(id).success) throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
    const db = await getDb()
    await db.tx(async tx => {
      const o = await tx.maybe(`select o.branch_id, r.status, (select count(*)::int from evidence where order_id = o.id) as n from orders o left join returns r on r.order_id = o.id where o.id = $1`, [id])
      if (!o) throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
      requireBranch(actor, o.branch_id)
      if (o.status !== 'inspecting') throw new AppError('CONFLICT', 'แนบหลักฐานได้ตอนตรวจรับเตาเท่านั้น')
      if (o.n >= 10) throw new AppError('CONFLICT', 'แนบได้ไม่เกิน 10 รูป')
    })
    if (Number(req.headers.get('content-length') ?? 0) > MAX) throw new AppError('INVALID', 'รูปต้องไม่เกิน 5 MB')
    const data = new Uint8Array(await req.arrayBuffer())
    if (!data.length || data.length > MAX) throw new AppError('INVALID', 'รูปต้องไม่เกิน 5 MB')
    const mime = sniffImage(data)
    if (!mime) throw new AppError('INVALID', 'รองรับเฉพาะ JPEG, PNG และ WebP')
    const path = `${id}/${randomUUID()}`
    await putEvidence(path, data, mime)
    const row = await db.tx(async tx => tx.one<{ id: string }>('insert into evidence (order_id, uploaded_by, object_path, mime, size_bytes, created_at) values ($1,$2,$3,$4,$5,$6) returning id', [id, actor.id, path, mime, data.length, await clock(tx)]))
    return NextResponse.json(row, { status: 201 })
  } catch (e) { return errorResponse(e) }
}
