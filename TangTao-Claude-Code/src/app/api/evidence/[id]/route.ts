import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { getEvidence } from '@/server/adapters/storage'
import { getDb } from '@/server/db'
import { errorResponse } from '@/server/http'
import { requireActor } from '@/server/session'

/** Row level security decides who may see the file; the storage path never leaves the server. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireActor()
    const { id } = await params
    const row = z.uuid().safeParse(id).success ? await (await getDb()).asUser(actor.id, tx => tx.maybe('select object_path, mime from evidence where id = $1', [id])) : null
    if (!row) throw new AppError('NOT_FOUND', 'ไม่พบไฟล์')
    return new Response(Buffer.from(await getEvidence(row.object_path)), { headers: { 'content-type': row.mime, 'cache-control': 'private, no-store', 'content-disposition': 'inline', 'content-security-policy': "default-src 'none'" } })
  } catch (e) { return errorResponse(e) }
}
