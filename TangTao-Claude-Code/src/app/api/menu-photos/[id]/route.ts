import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { getFile } from '@/server/adapters/storage'
import { getDb } from '@/server/db'
import { errorResponse } from '@/server/http'
import { getActor } from '@/server/session'

/** Row level security decides: a photo is visible when its menu item is, to visitors too. A photo never changes, so browsers may keep it. */
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params
    const actor = await getActor()
    const row = z.uuid().safeParse(id).success ? await (await getDb()).asUser(actor?.id ?? null, tx => tx.maybe('select object_path from menu_photos where id = $1', [id])) : null
    if (!row) throw new AppError('NOT_FOUND', 'ไม่พบรูป')
    return new Response(Buffer.from(await getFile('menu-photos', row.object_path)), { headers: { 'content-type': 'image/webp', 'cache-control': 'private, max-age=604800, immutable', 'content-security-policy': "default-src 'none'" } })
  } catch (e) { return errorResponse(e) }
}
