import { NextResponse } from 'next/server'
import { z } from 'zod'
import { verifyLineIdToken } from '@/server/adapters/line'
import { getDb } from '@/server/db'
import { assertSameOrigin, errorResponse, readBody } from '@/server/http'
import { startSession } from '@/server/session'

/** Customer sign-in from the LINE MINI App. The id token is checked by LINE's own verify endpoint. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req)
    const { idToken } = z.object({ idToken: z.string().min(20).max(4000) }).strict().parse(JSON.parse(await readBody(req)))
    const { subject, name } = await verifyLineIdToken(idToken)
    const id = await (await getDb()).tx(async tx => {
      await tx.q('select pg_advisory_xact_lock(hashtext($1))', [subject]) // two tabs signing in for the first time
      const known = await tx.maybe<{ profile_id: string }>(`select profile_id from auth_identities where provider = 'line_miniapp' and subject = $1`, [subject])
      if (known) return known.profile_id
      const p = await tx.one<{ id: string }>('insert into profiles (display_name) values ($1) returning id', [name.slice(0, 80)])
      await tx.q(`insert into auth_identities (provider, subject, profile_id) values ('line_miniapp', $1, $2)`, [subject, p.id])
      return p.id
    })
    await startSession(id, false)
    return NextResponse.json({ ok: true })
  } catch (e) { return errorResponse(e instanceof SyntaxError ? new z.ZodError([]) : e) }
}
