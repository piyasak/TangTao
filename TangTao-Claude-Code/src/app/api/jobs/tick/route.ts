import { timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'
import { sha256 } from '@/domain/hash'
import { AppError } from '@/domain/errors'
import { config } from '@/server/config'
import { getDb } from '@/server/db'
import { errorResponse } from '@/server/http'
import { runTick, runWorker } from '@/server/services/jobs'

export const maxDuration = 60
/** Called every minute by exactly one scheduler. GET is accepted because Vercel Cron uses it. */
async function tick(req: Request) {
  try {
    const secret = config().cronSecret
    if (!secret) throw new AppError('DISABLED', 'CRON_SECRET is not set')
    const [a, b] = [sha256(req.headers.get('authorization') ?? ''), sha256(`Bearer ${secret}`)]
    if (!timingSafeEqual(Buffer.from(a), Buffer.from(b))) throw new AppError('UNAUTHENTICATED', 'unauthorized')
    const db = await getDb()
    return NextResponse.json({ tick: await runTick(db), worker: await runWorker(db) })
  } catch (e) { return errorResponse(e) }
}
export const GET = tick
export const POST = tick
