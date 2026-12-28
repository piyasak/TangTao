import 'server-only'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { config } from './config'
import type { Actor } from './core'
import { type Db, getDb } from './db'
import { runWorker } from './services/jobs'
import { getActor } from './session'

export function errorResponse(e: unknown): NextResponse {
  if (e instanceof AppError) return NextResponse.json({ error: { code: e.code, message: e.message, detail: e.detail } }, { status: e.status })
  if (e instanceof z.ZodError) return NextResponse.json({ error: { code: 'INVALID', message: e.issues[0]?.message ?? 'ข้อมูลไม่ถูกต้อง', detail: e.issues.map(i => ({ path: i.path.join('.'), message: i.message })) } }, { status: 400 })
  const code = (e as { code?: string })?.code
  if (code === '23P01') return NextResponse.json({ error: { code: 'NO_STOVE', message: 'เตาเพิ่งถูกจอง กรุณาเลือกใหม่' } }, { status: 409 })
  if (code === '23505') return NextResponse.json({ error: { code: 'CONFLICT', message: 'รายการนี้ถูกทำไปแล้ว' } }, { status: 409 })
  console.error('[api]', e instanceof Error ? `${e.name}: ${e.message}` : 'unknown error')
  return NextResponse.json({ error: { code: 'INTERNAL', message: 'ระบบขัดข้อง ข้อมูลที่กรอกยังอยู่ ลองใหม่ได้' } }, { status: 500 })
}

/** Cookie-authenticated writes must come from our own pages. */
export function assertSameOrigin(req: Request) {
  const origin = req.headers.get('origin')
  const host = req.headers.get('host')
  const expected = config().origin
  if (!origin || (expected ? origin !== expected : new URL(origin).host !== host)) throw new AppError('FORBIDDEN', 'คำขอมาจากหน้าที่ไม่ได้รับอนุญาต')
}
export async function readBody(req: Request, max = 32_768): Promise<string> {
  if (Number(req.headers.get('content-length') ?? 0) > max) throw new AppError('INVALID', 'ข้อมูลใหญ่เกินไป')
  const text = await req.text()
  if (text.length > max) throw new AppError('INVALID', 'ข้อมูลใหญ่เกินไป')
  return text
}
const parseJson = (t: string): unknown => { try { return JSON.parse(t) } catch { throw new AppError('INVALID', 'JSON ไม่ถูกต้อง') } }

interface Ctx<B, A> { actor: A; body: B; params: Record<string, string>; req: Request; db: Db }
type RouteArgs = { params: Promise<Record<string, string>> }

/** Same-origin check, session, strict body schema, handler, then a nudge to the worker. */
export function mutation<S extends z.ZodType>(schema: S, fn: (c: Ctx<z.infer<S>, Actor>) => Promise<unknown>, opts: { status?: number } = {}) {
  return async (req: Request, { params }: RouteArgs) => {
    try {
      assertSameOrigin(req)
      const actor = await getActor()
      if (!actor) throw new AppError('UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบ')
      const p = (await params) ?? {} // Next passes undefined on routes without a dynamic segment
      if (p.id !== undefined && !z.uuid().safeParse(p.id).success) throw new AppError('NOT_FOUND', 'ไม่พบข้อมูล')
      const body = schema.parse(parseJson(await readBody(req)))
      const db = await getDb()
      const out = await fn({ actor, body, params: p, req, db })
      await kickWorker(db)
      return NextResponse.json(out, { status: opts.status ?? 200 })
    } catch (e) { return errorResponse(e) }
  }
}
/** The change is already committed. If this fails, the scheduled tick picks the work up. */
export async function kickWorker(db: Db) {
  try { await runWorker(db, 20) } catch (e) { console.error('[worker]', e instanceof Error ? e.message : 'failed') }
}
export const originOf = (req: Request) => config().origin ?? `${new URL(req.url).protocol}//${req.headers.get('host')}`
