import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { bangkokDate } from '@/domain/time'
import { config } from '../config'
import { type Actor, requireRole } from '../core'
import { clock, type Db, type Tx } from '../db'
import { callGrok, type InputItem, RESERVED_OUTPUT_TOKENS, systemItem } from './grok'
import { plan, REFUSE_TRANSFER, type Step } from './planner'
import { callTool, type Level, type ToolRun } from './registry'

export const MAX_ROUNDS = 4
export const chatInput = z.object({ text: z.string().trim().min(1).max(1000), conversationId: z.uuid().optional() }).strict()
export interface ChatReply { summary: string; evidenceRefs: string[]; proposalId: string | null; conversationId: string; mode: 'grok' | 'mock' | 'fallback'; fallbackReason: string | null; costMicroUsd: number; sourceAt: string; tools: { tool: string; level: string; ok: boolean; sourceAt: string }[] }

export const redact = (s: string) => s.replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[อีเมล]').replace(/(?<!\d)0[\d-]{8,11}(?!\d)/g, '[เบอร์โทร]')
export async function aiSpend(tx: Tx, now: Date) {
  const r = await tx.one<{ spent: number; budget: number; enabled: boolean }>(`select coalesce((select sum(cost_microusd) from ai_usage where business_date = $1::date), 0)::bigint as spent, ai_daily_budget_microusd as budget, automation_enabled as enabled from app_settings`, [bangkokDate(now)])
  return r
}
export const tokenCost = (inTok: number, outTok: number) => { const c = config().grok; return Math.ceil(inTok * c.inputUsdPerMtok + outTok * c.outputUsdPerMtok) } // USD per million tokens = micro-USD per token

/** Reserves a generous estimate before each model call, then charges what was really used. A single unusually long answer can pass the cap; the next call is then refused. */
async function reserve(db: Db, conversationId: string, inputChars: number, provider: string, model: string): Promise<string | null> {
  return db.tx(async tx => {
    await tx.q('select 1 from app_settings for update')
    const now = await clock(tx)
    const s = await aiSpend(tx, now)
    const worst = tokenCost(inputChars, RESERVED_OUTPUT_TOKENS)
    if (!s.enabled || s.spent + worst > s.budget) return null
    return (await tx.one<{ id: string }>('insert into ai_usage (conversation_id, provider, model, input_tokens, output_tokens, cost_microusd, business_date, at) values ($1,$2,$3,$4,$5,$6,$7::date,$8) returning id', [conversationId, provider, model, inputChars, RESERVED_OUTPUT_TOKENS, worst, bangkokDate(now), now])).id
  })
}
const settle = (db: Db, id: string, i: number, o: number, reported = 0) => db.tx(tx => tx.q('update ai_usage set input_tokens=$2, output_tokens=$3, cost_microusd=$4 where id=$1', [id, i, o, Math.max(tokenCost(i, o), reported)]))

export async function opsChat(db: Db, founder: Actor, input: z.infer<typeof chatInput>, source: 'web' | 'line'): Promise<ChatReply> {
  requireRole(founder, 'founder')
  const c = config().grok
  const conversationId = input.conversationId ?? randomUUID()
  const { now, settings, history } = await db.tx(async tx => {
    const now = await clock(tx)
    if (await tx.maybe('select 1 from chat_messages where conversation_id = $1 and founder_id <> $2 limit 1', [conversationId, founder.id])) throw new AppError('NOT_FOUND', 'ไม่พบบทสนทนา')
    const { n } = await tx.one<{ n: number }>(`select count(*)::int as n from chat_messages where founder_id = $1 and author = 'founder' and at > $2::timestamptz - interval '1 hour'`, [founder.id, now])
    if (n >= 120) throw new AppError('RATE_LIMITED', 'ถามบ่อยเกินไป พักสักครู่')
    const history = await tx.q<{ author: string; body: string }>('select author, body from (select id, author, body from chat_messages where conversation_id = $1 order by id desc limit 6) x order by id', [conversationId])
    await tx.q(`insert into chat_messages (conversation_id, founder_id, author, source, body, at) values ($1,$2,'founder',$3,$4,$5)`, [conversationId, founder.id, source, input.text, now])
    return { now, settings: await aiSpend(tx, now), history }
  })

  const runs: ToolRun[] = []
  let spent = 0
  const execute = async (step: Extract<Step, { calls: unknown }>, allowed: Level[]) => {
    const out: ToolRun[] = []
    for (const call of step.calls.slice(0, 4)) { const r = await db.tx(tx => callTool(tx, founder, conversationId, call.name, call.args, allowed)); runs.push(r); out.push(r) }
    return out
  }
  const viaRules = async (allowed: Level[]) => {
    for (let i = 0; i < MAX_ROUNDS; i++) { const s = plan(input.text, now, runs); if ('text' in s) return s.text; await execute(s, allowed); if (runs.some(r => !r.ok)) break }
    return runs.map(r => r.text).join('\n\n')
  }

  let mode: ChatReply['mode'] = c.provider === 'xai' ? 'grok' : 'mock'
  let fallbackReason: string | null = !settings.enabled ? 'หยุด AI อยู่' : c.provider === 'disabled' ? 'ยังไม่ได้ตั้งค่า Grok' : null
  let summary = ''
  if (!fallbackReason && c.provider === 'mock') {
    const id = await reserve(db, conversationId, input.text.length, 'mock', 'mock-planner')
    if (!id) fallbackReason = 'ครบงบ AI วันนี้'
    else { summary = await viaRules(['L1', 'L2', 'L3']); const o = summary.length; await settle(db, id, input.text.length, o); spent = tokenCost(input.text.length, o) }
  } else if (!fallbackReason) {
    try {
      const items: InputItem[] = [systemItem(bangkokDate(now)), ...history.map(h => ({ role: h.author === 'founder' ? 'user' : 'assistant', content: redact(h.body) })), { role: 'user', content: redact(input.text) }]
      for (let round = 0; ; round++) {
        const id = await reserve(db, conversationId, JSON.stringify(items).length + 8000, 'xai', c.model!)
        if (!id) { fallbackReason = 'ครบงบ AI วันนี้'; break }
        const turn = await callGrok(items) // on failure the full reservation stays charged, which is the safe direction
        await settle(db, id, turn.inputTokens, turn.outputTokens, turn.reportedMicroUsd)
        spent += Math.max(tokenCost(turn.inputTokens, turn.outputTokens), turn.reportedMicroUsd)
        if ('text' in turn.step) { summary = turn.step.text; break }
        if (round >= MAX_ROUNDS) { summary = runs.map(r => r.text).join('\n\n'); break }
        const calls = turn.step.calls
        const results = await execute(turn.step, ['L1', 'L2', 'L3'])
        items.push(...turn.items, ...calls.map((k, i) => ({ type: 'function_call_output', call_id: k.id, output: JSON.stringify(results[i] ? { ok: results[i].ok, error: results[i].error, source_at: results[i].sourceAt, untrusted_data: results[i].data } : { ok: false, error: 'TOO_MANY_CALLS' }).slice(0, 6000) })))
      }
    } catch (e) {
      if (e instanceof AppError) throw e
      fallbackReason = 'Grok ไม่ตอบสนอง'
      // Server log only, and never the content: our own status message, or just the kind of error.
      console.error('grok call failed:', e instanceof Error ? (e.message.startsWith('xAI returned HTTP') ? e.message : e.name) : 'unknown')
    }
  }
  if (fallbackReason) {
    mode = 'fallback'
    // Without the model, only fixed read-only reports run. Anything already done is reported, not repeated.
    const text = runs.length ? runs.map(r => r.text).join('\n\n') : await viaRules(['L1'])
    const blocked = runs.find(r => r.error === 'LEVEL_NOT_ALLOWED')
    summary = `[รายงานคงที่ · ${fallbackReason}]\n${text}${blocked ? '\nคำสั่งนี้ต้องทำเองในหน้าเคสหรือหน้าร้าน' : ''}`
  }
  if (!summary.trim()) summary = runs.map(r => r.text).join('\n\n') || REFUSE_TRANSFER

  const proposalId = runs.findLast(r => r.proposalId)?.proposalId ?? null
  const reply: ChatReply = {
    summary, evidenceRefs: [...new Set(runs.flatMap(r => r.evidence))], proposalId, conversationId, mode, fallbackReason, costMicroUsd: spent, sourceAt: runs.at(-1)?.sourceAt ?? now.toISOString(),
    tools: runs.map(r => ({ tool: r.tool, level: r.level, ok: r.ok, sourceAt: r.sourceAt })),
  }
  const { summary: _body, conversationId: _id, ...meta } = reply
  void _body; void _id
  await db.tx(tx => tx.q(`insert into chat_messages (conversation_id, founder_id, author, source, body, meta, at) values ($1,$2,'assistant',$3,$4,$5::jsonb,$6)`, [conversationId, founder.id, source, summary, JSON.stringify(meta), now]))
  return reply
}
