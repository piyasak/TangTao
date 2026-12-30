import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { signLine } from '@/server/adapters/line'
import { config, DEMO_LINE_SECRET } from '@/server/config'
import { getDb } from '@/server/db'
import { PERSONAS } from '@/server/demo/fixtures'
import { payOrder, resetDemo, setClock } from '@/server/demo/seed'
import { assertSameOrigin, errorResponse, readBody } from '@/server/http'
import { runTick, runWorker } from '@/server/services/jobs'
import { ingestLineWebhook } from '@/server/services/line'
import { getActor, startSession } from '@/server/session'

const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('login'), persona: z.string() }).strict(),
  z.object({ action: z.literal('advance'), minutes: z.number().int().min(1).max(14 * 1440) }).strict(),
  z.object({ action: z.literal('reset') }).strict(),
  z.object({ action: z.literal('line'), text: z.string().max(100) }).strict(),
  z.object({ action: z.literal('pay'), orderId: z.uuid(), outcome: z.enum(['success', 'fail', 'duplicate']) }).strict(),
])
/** Everything here disappears outside the local demo: wrong mode or a non-loopback host is a plain 404. */
export async function POST(req: Request) {
  try {
    const host = (req.headers.get('host') ?? '').replace(/:\d+$/, '')
    if (process.env.APP_MODE !== 'demo' || config().mode !== 'demo' || !['localhost', '127.0.0.1', '[::1]'].includes(host)) throw new AppError('NOT_FOUND', 'not found')
    assertSameOrigin(req)
    const body = input.parse(JSON.parse(await readBody(req)))
    const db = await getDb()
    if (body.action === 'login') {
      const p = PERSONAS.find(x => x.key === body.persona)
      if (!p) throw new AppError('INVALID', 'ไม่มีบทบาทนี้')
      await startSession(p.id, true)
      return NextResponse.json({ home: p.home })
    }
    if (body.action === 'reset') { await resetDemo(db); return NextResponse.json({ ok: true }) }
    if (body.action === 'line') {
      const raw = JSON.stringify({ events: [{ type: 'message', webhookEventId: randomUUID(), source: { type: 'user', userId: 'U-demo-store-phone' }, message: { type: 'text', text: body.text } }] })
      const out = await ingestLineWebhook(db, raw, signLine(raw, DEMO_LINE_SECRET)); await runWorker(db)
      return NextResponse.json(out)
    }
    if (body.action === 'advance') {
      const { clock } = await db.tx(tx => tx.one<{ clock: Date }>('select clock from demo_state'))
      const to = new Date(new Date(clock).getTime() + body.minutes * 60_000)
      await setClock(db, to)
      return NextResponse.json({ now: to.toISOString(), tick: await runTick(db), worker: await runWorker(db) })
    }
    const actor = await getActor()
    const own = actor && await db.asUser(actor.id, tx => tx.maybe('select id from orders where id = $1 and customer_id = $2', [body.orderId, actor.id]))
    if (!own) throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
    const first = await payOrder(db, body.orderId, body.outcome === 'fail' ? 'fail' : 'success')
    const second = body.outcome === 'duplicate' ? await payOrder(db, body.orderId, 'success', first.eventId) : null
    return NextResponse.json({ ok: true, duplicateIgnored: second?.duplicate ?? false })
  } catch (e) { return errorResponse(e) }
}
