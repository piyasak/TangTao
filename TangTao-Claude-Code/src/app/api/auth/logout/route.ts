import { NextResponse } from 'next/server'
import { assertSameOrigin, errorResponse } from '@/server/http'
import { clearNear, endSession } from '@/server/session'
export async function POST(req: Request) {
  try { assertSameOrigin(req); await endSession(); await clearNear(); return NextResponse.json({ ok: true }) } catch (e) { return errorResponse(e) }
}
