import { NextResponse } from 'next/server'
import { getDb } from '@/server/db'
import { errorResponse, kickWorker, readBody } from '@/server/http'
import { ingestPaymentWebhook } from '@/server/services/payments'
export async function POST(req: Request) {
  try {
    const db = await getDb()
    const out = await ingestPaymentWebhook(db, await readBody(req, 262_144), req.headers.get('stripe-signature'))
    await kickWorker(db)
    return NextResponse.json(out)
  } catch (e) { return errorResponse(e) }
}
