import { NextResponse } from 'next/server'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { verifyPassword } from '@/server/adapters/identity'
import { getDb } from '@/server/db'
import { assertSameOrigin, errorResponse, readBody } from '@/server/http'
import { startSession } from '@/server/session'

/** Stores, partners and the founder. An account must already be linked; signing in never grants a role. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req)
    const body = z.object({ email: z.email(), password: z.string().min(1).max(200) }).strict().parse(JSON.parse(await readBody(req)))
    const { subject } = await verifyPassword(body.email, body.password)
    const row = await (await getDb()).tx(tx => tx.maybe<{ profile_id: string }>(`select profile_id from auth_identities where provider = 'supabase' and subject = $1`, [subject]))
    if (!row) throw new AppError('FORBIDDEN', 'บัญชีนี้ยังไม่ได้ผูกกับร้านหรือบทบาทใด')
    await startSession(row.profile_id, false)
    return NextResponse.json({ ok: true })
  } catch (e) { return errorResponse(e instanceof SyntaxError ? new z.ZodError([]) : e) }
}
