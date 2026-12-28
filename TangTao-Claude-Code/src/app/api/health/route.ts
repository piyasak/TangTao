import { NextResponse } from 'next/server'
import { config } from '@/server/config'
import { getDb } from '@/server/db'
export const dynamic = 'force-dynamic'
/** Which version is running, as reported by the host, so a release can prove it is live. */
const commit = () => process.env.VERCEL_GIT_COMMIT_SHA ?? process.env.RENDER_GIT_COMMIT ?? process.env.APP_COMMIT ?? null
export async function GET() {
  try {
    await (await getDb()).tx(tx => tx.one('select 1 as ok'))
    return NextResponse.json({ ok: true, mode: config().mode, commit: commit() })
  } catch { return NextResponse.json({ ok: false }, { status: 503 }) }
}
