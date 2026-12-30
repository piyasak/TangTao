import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { altText, cardInput, flexCard } from '@/domain/line-card'
import { config } from '../config'

export const signLine = (rawBody: string, secret: string) => createHmac('sha256', secret).update(rawBody).digest('base64')
/** Checks x-line-signature against the untouched raw body, before any parsing. */
export function verifyLineSignature(rawBody: string, signature: string | null) {
  const secret = config().line.opsChannelSecret
  if (!secret) throw new AppError('DISABLED', 'LINE webhook not configured')
  const [a, b] = [Buffer.from(signLine(rawBody, secret)), Buffer.from(signature ?? '')]
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new AppError('INVALID', 'invalid signature')
}
export const lineWebhookBody = z.object({
  events: z.array(z.object({
    type: z.string(), webhookEventId: z.string().min(1), source: z.object({ type: z.string(), userId: z.string().optional() }).optional(),
    message: z.object({ type: z.string(), text: z.string().optional() }).optional(),
  })).max(100),
})

/** Push from the Ops account. The outbox row id is LINE's retry key, so a retried send is not delivered twice. */
export async function pushLine(lineUserId: string, text: string, retryKey: string, card?: unknown): Promise<'sent' | 'mock' | 'disabled'> {
  const c = { ...config().line, origin: config().origin }
  if (c.provider === 'mock') return 'mock'
  if (c.provider !== 'line' || !c.pushEnabled || !c.opsAccessToken) return 'disabled'
  const send = (message: object) => fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST', signal: AbortSignal.timeout(10_000), headers: { 'content-type': 'application/json', authorization: `Bearer ${c.opsAccessToken}`, 'x-line-retry-key': retryKey },
    body: JSON.stringify({ to: lineUserId, messages: [message] }),
  })
  const plain = { type: 'text', text: text.slice(0, 4900) }
  const facts = cardInput.safeParse(card)
  let res = await send(facts.success ? { type: 'flex', altText: altText(text), contents: flexCard(facts.data, c.origin) } : plain)
  // 400 means LINE took nothing. An alert must not be lost because of how it looks.
  if (res.status === 400 && facts.success) res = await send(plain)
  if (res.ok || res.status === 409) return 'sent' // 409: this retry key was already accepted
  throw new Error(`LINE push failed with HTTP ${res.status}`)
}

let basicId: string | null = null
/** The Ops account's own @id, for the link a store taps. Null in the demo. */
export async function lineBasicId(): Promise<string | null> {
  const c = config().line
  if (c.provider !== 'line') return null
  if (basicId) return basicId
  const res = await fetch('https://api.line.me/v2/bot/info', { signal: AbortSignal.timeout(10_000), headers: { authorization: `Bearer ${c.opsAccessToken}` } }).catch(() => null)
  const body = z.object({ basicId: z.string().regex(/^@/) }).safeParse(await res?.json().catch(() => null))
  if (!res?.ok || !body.success) throw new AppError('DISABLED', 'LINE ไม่ตอบสนอง ลองใหม่อีกครั้ง')
  return basicId = body.data.basicId
}

/** LINE MINI App / LIFF ID token, verified by LINE's server and bound to our channel. */
export async function verifyLineIdToken(idToken: string): Promise<{ subject: string; name: string }> {
  const c = config().line
  if (c.provider !== 'line' || !c.miniAppChannelId) throw new AppError('DISABLED', 'ยังไม่เปิดเข้าสู่ระบบด้วย LINE')
  const res = await fetch('https://api.line.me/oauth2/v2.1/verify', { method: 'POST', signal: AbortSignal.timeout(10_000), body: new URLSearchParams({ id_token: idToken, client_id: c.miniAppChannelId }) })
  const body = z.object({ iss: z.literal('https://access.line.me'), sub: z.string().min(1), aud: z.literal(c.miniAppChannelId), exp: z.number(), name: z.string().optional() }).safeParse(await res.json().catch(() => null))
  if (!res.ok || !body.success || body.data.exp * 1000 < Date.now()) throw new AppError('UNAUTHENTICATED', 'เข้าสู่ระบบด้วย LINE ไม่สำเร็จ')
  return { subject: body.data.sub, name: body.data.name ?? 'ลูกค้า LINE' }
}
