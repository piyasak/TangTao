import { after, NextResponse } from 'next/server'
import { getDb } from '@/server/db'
import { errorResponse, kickWorker, readBody } from '@/server/http'
import { ingestLineWebhook } from '@/server/services/line'
/** Acknowledges as soon as the events are stored; the model runs afterwards. */
export async function POST(req: Request) {
  try {
    const db = await getDb()
    const out = await ingestLineWebhook(db, await readBody(req, 262_144), req.headers.get('x-line-signature'))
    after(() => kickWorker(db))
    return NextResponse.json(out)
  } catch (e) { return errorResponse(e) }
}
