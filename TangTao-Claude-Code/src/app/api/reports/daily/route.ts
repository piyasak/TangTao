import { NextResponse } from 'next/server'
import { sha256 } from '@/domain/hash'
import { AppError } from '@/domain/errors'
import { config } from '@/server/config'
import { getDb } from '@/server/db'
import { errorResponse } from '@/server/http'

/** Read-only feed for the optional n8n sample: the last stored morning report, no personal data. */
export async function GET(req: Request) {
  try {
    const secret = config().cronSecret
    if (!secret || sha256(req.headers.get('authorization') ?? '') !== sha256(`Bearer ${secret}`)) throw new AppError('UNAUTHENTICATED', 'unauthorized')
    const row = await (await getDb()).tx(tx => tx.maybe(`select business_date::text as date, payload, source_at from reports where kind = 'morning' order by business_date desc limit 1`))
    if (!row) throw new AppError('NOT_FOUND', 'no report yet')
    return NextResponse.json({ mode: config().mode, ...row })
  } catch (e) { return errorResponse(e) }
}
