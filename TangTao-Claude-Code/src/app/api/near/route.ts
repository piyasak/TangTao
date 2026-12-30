import { NextResponse } from 'next/server'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { pinInput } from '@/domain/geo'
import { assertSameOrigin, errorResponse, readBody } from '@/server/http'
import { saveNear } from '@/server/session'

const input = z.object({ pin: pinInput }).strict()
/** Visitors may use this too. The place stays in this browser's cookie, never in the database or the address bar. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req)
    let body: unknown
    try { body = JSON.parse(await readBody(req, 1000)) } catch { throw new AppError('INVALID', 'ข้อมูลไม่ถูกต้อง') }
    await saveNear(input.parse(body).pin)
    return NextResponse.json({ ok: true })
  } catch (e) { return errorResponse(e) }
}
