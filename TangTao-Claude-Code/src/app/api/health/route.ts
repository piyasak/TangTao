import { NextResponse } from 'next/server'
import { config } from '@/server/config'
import { getDb } from '@/server/db'
export const dynamic = 'force-dynamic'
export async function GET() {
  try {
    await (await getDb()).tx(tx => tx.one('select 1 as ok'))
    return NextResponse.json({ ok: true, mode: config().mode })
  } catch { return NextResponse.json({ ok: false }, { status: 503 }) }
}
