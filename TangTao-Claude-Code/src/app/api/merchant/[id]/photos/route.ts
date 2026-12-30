import { NextResponse } from 'next/server'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { requireBranch } from '@/server/core'
import { getDb } from '@/server/db'
import { assertSameOrigin, errorResponse } from '@/server/http'
import { saveMenuPhoto } from '@/server/services/menu-photos'
import { requireActor } from '@/server/session'

const MAX = 5 * 1024 * 1024
/** Raw image body, from the store's own people only. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req)
    const actor = await requireActor()
    const { id } = await params
    if (!z.uuid().safeParse(id).success) throw new AppError('NOT_FOUND', 'ไม่พบร้าน')
    requireBranch(actor, id)
    if (Number(req.headers.get('content-length') ?? 0) > MAX) throw new AppError('INVALID', 'รูปต้องไม่เกิน 5 MB')
    const data = new Uint8Array(await req.arrayBuffer())
    if (!data.length || data.length > MAX) throw new AppError('INVALID', 'รูปต้องไม่เกิน 5 MB')
    return NextResponse.json(await saveMenuPhoto(await getDb(), actor, id, data, null), { status: 201 })
  } catch (e) { return errorResponse(e) }
}
