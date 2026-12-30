import { AppError } from '@/domain/errors'
import { lineWebhookBody, verifyLineSignature } from '../adapters/line'
import { enqueueJob } from '../core'
import { clock, type Db } from '../db'
import { LINK_TEXT, linkPhone, unlinkPhone } from './store-alerts'

/** Private chat only, once per event. The linked founder can talk to Grok; anyone else can only send a store's one-time code. The rest is recorded and ignored. */
export async function ingestLineWebhook(db: Db, rawBody: string, signature: string | null) {
  verifyLineSignature(rawBody, signature)
  const parsed = lineWebhookBody.safeParse(JSON.parse(rawBody))
  if (!parsed.success) throw new AppError('INVALID', 'bad payload')
  return db.tx(async tx => {
    const now = await clock(tx)
    let accepted = 0
    for (const e of parsed.data.events) {
      const founder = e.source?.type === 'user' && e.source.userId ? await tx.maybe<{ profile_id: string }>(
        `select i.profile_id from auth_identities i join memberships m on m.profile_id = i.profile_id and m.role = 'founder' where i.provider = 'line_founder' and i.subject = $1`, [e.source.userId]) : null
      const text = e.type === 'message' && e.message?.type === 'text' ? e.message.text?.trim().slice(0, 1000) : null
      const userId = e.source?.type === 'user' ? e.source.userId : undefined
      const code = userId && text ? LINK_TEXT.exec(text)?.[1] : undefined
      const outcome = code ? 'store_code' : e.type === 'unfollow' && userId ? 'unfollowed' : e.source?.type !== 'user' ? 'rejected_not_private' : !founder ? 'rejected_not_founder' : !text ? 'ignored_type' : 'queued'
      const row = await tx.maybe('insert into line_events (event_id, source_type, accepted, outcome, received_at) values ($1,$2,$3,$4,$5) on conflict (event_id) do nothing returning id', [e.webhookEventId, e.source?.type ?? 'unknown', outcome === 'queued', outcome, now])
      if (!row) continue
      if (outcome === 'unfollowed') await unlinkPhone(tx, userId!)
      if (code) await tx.q('update line_events set outcome = $2, accepted = $3 where id = $1', [row.id, ...(await linkPhone(tx, userId!, code, now) === 'store_linked' ? ['store_linked', true] : ['store_code_invalid', false])])
      if (outcome !== 'queued') continue
      const conv = await tx.maybe<{ conversation_id: string }>(`select conversation_id from chat_messages where founder_id = $1 and source = 'line' order by id desc limit 1`, [founder!.profile_id])
      await enqueueJob(tx, { kind: 'founder_chat', payload: { founderId: founder!.profile_id, text, eventId: e.webhookEventId, conversationId: conv?.conversation_id }, dedupeKey: `line:${e.webhookEventId}`, runAt: now, at: now })
      accepted++
    }
    return { received: parsed.data.events.length, accepted }
  })
}
