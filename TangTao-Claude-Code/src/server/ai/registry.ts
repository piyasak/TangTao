import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { formatBaht } from '@/domain/money'
import { addMinutes, bangkokAt, bangkokDate, dateTimeTh, fullDateTh, shiftDate } from '@/domain/time'
import { type Actor, audit, enqueueMessage, hasRole, openTicket } from '../core'
import { clock, type Row, type Tx } from '../db'
import { businessSummary } from '../services/finance'
import { reportText } from '../services/jobs'
import { slaMessage } from '../services/orders'
import { createProposal, describeImpact, MAX_CAMPAIGN_SATANG } from '../services/proposals'

/**
 * L1 read, L2 rule-bound action, L3 proposal only. L4 (transfers, bank details, permissions, resuming after a stop)
 * has no tool at all, so there is nothing for the model to call.
 */
export type Level = 'L1' | 'L2' | 'L3'
export interface ToolContext { tx: Tx; founder: Actor; now: Date }
export interface ToolResult { data: Row; evidence: string[]; proposalId?: string }
export interface Tool { name: string; level: Level; description: string; schema: z.ZodType; run(ctx: ToolContext, args: never): Promise<ToolResult>; render(data: Row): string }
const define = <S extends z.ZodType>(t: { name: string; level: Level; description: string; schema: S; run(ctx: ToolContext, args: z.infer<S>): Promise<ToolResult>; render(data: Row): string }) => t as unknown as Tool

const day = z.iso.date()
const recentDay = (now: Date, d: string) => { if (d > bangkokDate(now) || d < shiftDate(bangkokDate(now), -90)) throw new AppError('INVALID', 'ดูย้อนหลังได้ไม่เกิน 90 วัน') ; return d }
/** Names typed by stores are data. Control characters and markup are stripped and length is capped before the model sees them. */
export const untrusted = (s: string) => s.replace(/[\p{Cc}\p{Cf}<>{}`]/gu, ' ').slice(0, 60)
const orderCode = z.string().regex(/^TT\d{1,8}$/)
const reason = z.string().trim().min(3).max(200)
async function orderByCode(tx: Tx, code: string) {
  const o = await tx.maybe('select * from orders where code = $1', [code])
  if (!o) throw new AppError('NOT_FOUND', 'ไม่พบออเดอร์')
  return o
}
async function delayed(tx: Tx, now: Date, limit: number) {
  return tx.q(`select o.id, o.code, o.branch_id, o.paid_at, b.name from orders o join branches b on b.id = o.branch_id where o.status = 'awaiting_store' and o.paid_at <= $1 order by o.paid_at limit $2`, [addMinutes(now, -3), limit])
}
const minutesSince = (now: Date, d: Date | string) => Math.floor((now.getTime() - new Date(d).getTime()) / 60_000)
/** AI may write only a limited number of records per Bangkok day. */
async function dailyCap(tx: Tx, now: Date, action: string, cap: number) {
  const { n } = await tx.one<{ n: number }>(`select count(*)::int as n from audit_log where actor_type = 'ai' and action = $1 and at >= $2`, [action, bangkokAt(bangkokDate(now))])
  if (n >= cap) throw new AppError('RATE_LIMITED', 'ครบจำนวนที่ AI ทำได้วันนี้แล้ว')
}

export const TOOLS: Tool[] = [
  define({
    name: 'get_business_summary', level: 'L1', description: 'สรุปยอดอาหารส่งมอบสุทธิ ออเดอร์ ค่าบริการ ส่วนแบ่ง และเคสค้างของหนึ่งวัน เทียบวันก่อนหน้า',
    schema: z.object({ date: day.describe('วันที่ตามเวลาไทย YYYY-MM-DD') }).strict(),
    run: async ({ tx, now }, a) => { const s = await businessSummary(tx, recentDay(now, a.date)); return { data: s, evidence: [`report:${s.date}`] } },
    render: d => reportText(d as never),
  }),
  define({
    name: 'get_delayed_orders', level: 'L1', description: 'ออเดอร์ที่ชำระแล้วและร้านยังไม่รับเกิน 3 นาที', schema: z.object({ limit: z.number().int().min(1).max(20).default(10) }).strict(),
    run: async ({ tx, now }, a) => { const rows = await delayed(tx, now, a.limit); return { data: { orders: rows.map(r => ({ code: r.code, store: untrusted(r.name), minutes: minutesSince(now, r.paid_at) })) }, evidence: rows.map(r => `order:${r.code}`) } },
    render: d => d.orders.length ? `ร้านยังไม่รับ ${d.orders.length} ออเดอร์\n` + d.orders.map((o: Row) => `• ${o.code} ${o.store} รอ ${o.minutes} นาที`).join('\n') : 'ไม่มีออเดอร์ที่ร้านรับช้า',
  }),
  define({
    name: 'get_payment_exceptions', level: 'L1', description: 'เคสการเงินที่ยังเปิดอยู่ เช่น ยอดไม่ตรง เงินเข้าหลังหมดเวลา รอคืนเงิน', schema: z.object({ limit: z.number().int().min(1).max(20).default(10) }).strict(),
    run: async ({ tx }, a) => {
      const rows = await tx.q(`select t.kind, t.severity, t.title, t.opened_at, t.detail->>'difference' as difference, o.code from tickets t left join orders o on o.id = t.order_id where t.status <> 'resolved' and t.kind in ('reconciliation','payment_mismatch','late_payment','refund_required','refund_failed','unmatched_payment','external_refund','stove_dispute','deposit_return') order by t.severity, t.opened_at limit $1`, [a.limit])
      return { data: { cases: rows.map(r => ({ kind: r.kind, title: untrusted(r.title), order: r.code, differenceSatang: r.difference ? Number(r.difference) : null })) }, evidence: rows.map(r => r.code ? `order:${r.code}` : `case:${r.kind}`) }
    },
    render: d => d.cases.length ? `รายการเงินที่ต้องตรวจ ${d.cases.length} เคส\n` + d.cases.map((c: Row) => `• ${c.title}${c.differenceSatang ? ` ส่วนต่าง ${formatBaht(c.differenceSatang)}` : ''}`).join('\n') : 'ไม่มีรายการเงินผิดปกติค้างอยู่',
  }),
  define({
    name: 'get_partner_performance', level: 'L1', description: 'ผลงานร้านและส่วนแบ่งรวมในช่วงวัน', schema: z.object({ days: z.number().int().min(1).max(30).default(7) }).strict(),
    run: async ({ tx, now }, a) => {
      const from = bangkokAt(shiftDate(bangkokDate(now), -(a.days - 1)))
      const stores = await tx.q(`select b.name, b.slug, count(o.id)::int as orders, coalesce(sum(o.food_satang - p.refunded_food_satang), 0)::bigint as food from branches b join merchants m on m.id = b.merchant_id and m.status = 'approved'
        left join orders o on o.branch_id = b.id and o.delivered_at >= $1 left join payments p on p.order_id = o.id group by b.id order by food desc, b.slug limit 10`, [from])
      const shares = await tx.q(`select kind, status, coalesce(sum(amount_satang), 0)::bigint as amount from commissions group by kind, status order by kind, status`)
      return { data: { days: a.days, stores: stores.map(s => ({ store: untrusted(s.name), slug: s.slug, orders: s.orders, foodSatang: s.food })), shares }, evidence: [`partners:${a.days}d`] }
    },
    render: d => `ผลงานร้าน ${d.days} วัน\n` + d.stores.map((s: Row) => `• ${s.store} ${s.orders} ออเดอร์ ${formatBaht(s.foodSatang)}`).join('\n') + `\nส่วนแบ่งพร้อมจ่าย ${formatBaht(d.shares.filter((s: Row) => s.status === 'payable').reduce((t: number, s: Row) => t + s.amount, 0))}`,
  }),
  define({
    name: 'get_system_health', level: 'L1', description: 'สถานะคิวงาน งานล้มเหลว การกระทบยอดล่าสุด และสวิตช์หยุด', schema: z.object({}).strict(),
    run: async ({ tx }) => {
      const r = await tx.one(`select (select count(*)::int from jobs where status in ('queued','running')) as queued, (select count(*)::int from jobs where status = 'dead') + (select count(*)::int from outbox where status = 'dead') as dead,
        (select count(*)::int from outbox where status = 'queued') as messages, (select max(ran_at) from reconciliations) as reconciled_at, (select last_tick_at from app_settings) as ticked_at, (select automation_enabled from app_settings) as enabled`)
      return { data: r, evidence: ['system:jobs'] }
    },
    render: d => `ระบบอัตโนมัติ ${d.enabled ? 'เปิดอยู่' : 'หยุดอยู่'} · งานรอคิว ${d.queued} · ข้อความรอส่ง ${d.messages} · ล้มเหลวถาวร ${d.dead}\nกระทบยอดล่าสุด ${d.reconciled_at ? dateTimeTh(d.reconciled_at) : 'ยังไม่เคย'}`,
  }),
  define({
    name: 'create_ticket', level: 'L2', description: 'เปิดเคสติดตามจากรายการหัวข้อที่กำหนด', schema: z.object({ topic: z.enum(['store_followup', 'customer_followup', 'finance_check', 'system_check']), orderCode: orderCode.optional() }).strict(),
    run: async ({ tx, now, founder }, a) => {
      await dailyCap(tx, now, 'ai.create_ticket', 20)
      const o = a.orderCode ? await orderByCode(tx, a.orderCode) : null
      const title = { store_followup: 'ติดตามร้าน', customer_followup: 'ติดตามลูกค้า', finance_check: 'ตรวจรายการเงิน', system_check: 'ตรวจระบบ' }[a.topic] + (o ? ` ${o.code}` : '')
      const t = await openTicket(tx, { kind: 'ai_followup', severity: 3, title, dedupeKey: `ai:${a.topic}:${o?.id ?? 'none'}:${bangkokDate(now)}`, orderId: o?.id, branchId: o?.branch_id, merchantId: o?.merchant_id, at: now })
      if (t.created) await audit(tx, { actorId: founder.id, actorType: 'ai', action: 'ai.create_ticket', targetType: 'ticket', targetId: t.id, at: now })
      return { data: { title, created: t.created }, evidence: [`ticket:${t.id}`] }
    },
    render: d => d.created ? `เปิดเคส “${d.title}” แล้ว` : `มีเคส “${d.title}” อยู่แล้ว ไม่เปิดซ้ำ`,
  }),
  define({
    name: 'enqueue_reminder', level: 'L2', description: 'เข้าคิวเตือนร้านที่ยังไม่รับออเดอร์ ผู้รับและข้อความมาจากระบบเท่านั้น', schema: z.object({ audience: z.literal('stores_with_delayed_orders') }).strict(),
    run: async ({ tx, now, founder }) => {
      const rows = await delayed(tx, now, 20)
      let queued = 0
      for (const o of rows) if (await enqueueMessage(tx, slaMessage(o, minutesSince(now, o.paid_at) >= 5 ? 5 : 3, now))) queued++
      const { sent, dead } = await tx.one<{ sent: number; dead: number }>(`select count(*) filter (where status = 'sent')::int as sent, count(*) filter (where status = 'dead')::int as dead from outbox where template = 'sla_reminder' and split_part(dedupe_key, ':', 3) = any($1::text[])`, [rows.map(r => r.id)])
      if (queued) await audit(tx, { actorId: founder.id, actorType: 'ai', action: 'ai.enqueue_reminder', targetType: 'outbox', targetId: 'sla', after: { queued }, at: now })
      return { data: { delayed: rows.length, queued, alreadySent: sent, failed: dead }, evidence: rows.map(r => `order:${r.code}`) }
    },
    render: d => `เข้าคิวใหม่ ${d.queued} · ส่งสำเร็จไปแล้ว ${d.alreadySent} · ล้มเหลว ${d.failed} (ออเดอร์ช้า ${d.delayed})${d.delayed && !d.queued ? '\nขั้นเตือนนี้ส่งแล้ว จึงไม่ส่งซ้ำ' : ''}`,
  }),
  define({
    name: 'draft_campaign', level: 'L2', description: 'สร้างร่างแคมเปญที่ยังไม่เผยแพร่', schema: z.object({ name: z.string().trim().min(3).max(80), startDate: day, endDate: day, budgetBaht: z.number().int().min(100).max(MAX_CAMPAIGN_SATANG / 100), area: z.string().max(40).default('rangsit'), template: z.enum(['weekend_set', 'new_store']).default('weekend_set') }).strict(),
    run: async ({ tx, now, founder }, a) => {
      await dailyCap(tx, now, 'ai.draft_campaign', 10)
      const area = await tx.maybe('select id, name_th from areas where slug = $1 and active', [a.area])
      if (!area) throw new AppError('INVALID', 'ไม่พบพื้นที่')
      const [s, e] = [bangkokAt(a.startDate), bangkokAt(shiftDate(a.endDate, 1))]
      if (a.startDate < bangkokDate(now) || e <= s || e.getTime() - s.getTime() > 31 * 86_400_000) throw new AppError('INVALID', 'ช่วงวันของแคมเปญไม่ถูกต้อง')
      const r = await tx.one<{ id: string }>('insert into campaign_drafts (name, starts_at, ends_at, area_id, budget_satang, template, created_by, created_at) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id', [a.name, s, e, area.id, a.budgetBaht * 100, a.template, founder.id, now])
      await audit(tx, { actorId: founder.id, actorType: 'ai', action: 'ai.draft_campaign', targetType: 'campaign_draft', targetId: r.id, at: now })
      return { data: { draftId: r.id, name: untrusted(a.name), startsAt: s, endsAt: e, area: area.name_th, budgetSatang: a.budgetBaht * 100, published: false }, evidence: [`campaign:${r.id}`] }
    },
    render: d => `ร่าง “${d.name}” แล้ว ยังไม่ส่งจริง\n${fullDateTh(d.startsAt)} ถึงก่อน ${fullDateTh(d.endsAt)} · ร้านในพื้นที่${d.area} · เพดานรวม ${formatBaht(d.budgetSatang)}`,
  }),
  define({
    name: 'propose_refund', level: 'L3', description: 'เสนอคืนเงินให้ผู้ดูแลตรวจ ไม่ได้คืนเงิน ระบุยอดเป็นบาท', schema: z.object({ orderCode, foodBaht: z.number().min(0).max(100_000).multipleOf(0.01).default(0), depositBaht: z.number().min(0).max(100_000).multipleOf(0.01).default(0), reason }).strict(),
    run: async ({ tx, founder }, a) => {
      const o = await orderByCode(tx, a.orderCode)
      const p = await createProposal(tx, founder, { action: 'refund', reason: a.reason, payload: { orderId: o.id, foodSatang: Math.round(a.foodBaht * 100), deliverySatang: 0, depositSatang: Math.round(a.depositBaht * 100) } }, 'ai')
      return { data: { impact: p.impact, expiresAt: p.expiresAt }, evidence: [`order:${o.code}`], proposalId: p.proposalId }
    },
    render: d => `สร้างข้อเสนอคืนเงินแล้ว ยังไม่ได้คืน\n${describeImpact(d.impact)}\nเปิดหน้าอนุมัติเพื่อตรวจและยืนยันตัวตนก่อน ${dateTimeTh(d.expiresAt)}`,
  }),
  define({
    name: 'propose_campaign', level: 'L3', description: 'ส่งร่างแคมเปญให้ผู้ดูแลอนุมัติ', schema: z.object({ draftId: z.uuid(), reason }).strict(),
    run: async ({ tx, founder }, a) => {
      const d = await tx.maybe('select budget_satang from campaign_drafts where id = $1', [a.draftId])
      if (!d) throw new AppError('NOT_FOUND', 'ไม่พบร่าง')
      const p = await createProposal(tx, founder, { action: 'campaign', reason: a.reason, payload: { draftId: a.draftId, budgetSatang: d.budget_satang } }, 'ai')
      return { data: { impact: p.impact, expiresAt: p.expiresAt }, evidence: [`campaign:${a.draftId}`], proposalId: p.proposalId }
    },
    render: d => `ส่งแคมเปญให้ตรวจแล้ว ยังไม่เผยแพร่\n${describeImpact(d.impact)}`,
  }),
  define({
    name: 'propose_store_pause', level: 'L3', description: 'เสนอพักรับออเดอร์ใหม่ของร้าน ใช้ slug จาก get_partner_performance', schema: z.object({ storeSlug: z.string().regex(/^[a-z0-9-]{2,60}$/), reason }).strict(),
    run: async ({ tx, founder }, a) => {
      const b = await tx.maybe('select id from branches where slug = $1', [a.storeSlug])
      if (!b) throw new AppError('NOT_FOUND', 'ไม่พบร้าน')
      const p = await createProposal(tx, founder, { action: 'store_pause', reason: a.reason, payload: { branchId: b.id, pause: true } }, 'ai')
      return { data: { impact: p.impact, expiresAt: p.expiresAt }, evidence: [`branch:${a.storeSlug}`], proposalId: p.proposalId }
    },
    render: d => `สร้างข้อเสนอพักร้านแล้ว ร้านยังเปิดอยู่จนกว่าจะอนุมัติ\n${describeImpact(d.impact)}`,
  }),
]

export interface ToolRun { tool: string; level: Level | 'none'; ok: boolean; data?: Row; error?: string; evidence: string[]; proposalId?: string; sourceAt: string; text: string }

/**
 * The only way a model request becomes an effect. Identity comes from the verified session, never from arguments,
 * and policy is read again for every call.
 */
export async function callTool(tx: Tx, founder: Actor, conversationId: string, name: string, rawArgs: unknown, allowed: Level[]): Promise<ToolRun> {
  const now = await clock(tx)
  const tool = TOOLS.find(t => t.name === name)
  const settings = await tx.one('select automation_enabled from app_settings')
  const parsed = tool?.schema.safeParse(rawArgs)
  const deny = !tool ? 'UNKNOWN_TOOL' : !hasRole(founder, 'founder') ? 'FORBIDDEN' : !allowed.includes(tool.level) ? 'LEVEL_NOT_ALLOWED' : tool.level !== 'L1' && !settings.automation_enabled ? 'AUTOMATION_STOPPED' : !parsed!.success ? 'INVALID_ARGUMENTS' : null
  const args = parsed?.success ? parsed.data : { rejected: true }
  const log = (status: string, summary: unknown, code: string | null) => tx.q(
    'insert into tool_runs (conversation_id, founder_id, tool, level, arguments, status, result_summary, error_code, source_at, at) values ($1,$2,$3,$4,$5::jsonb,$6,$7::jsonb,$8,$9,$9)',
    [conversationId, founder.id, tool?.name ?? 'unknown', tool?.level ?? 'none', JSON.stringify(args), status, summary ? JSON.stringify(summary) : null, code, now])
  const base = { tool: tool?.name ?? 'unknown', level: tool?.level ?? 'none' as const, evidence: [], sourceAt: now.toISOString() }
  if (deny || !tool) { await log('denied', null, deny); return { ...base, ok: false, error: deny ?? 'UNKNOWN_TOOL', text: 'คำสั่งนี้ไม่ได้รับอนุญาต' } }
  try {
    const r = await tool.run({ tx, founder, now }, args as never)
    const data = JSON.parse(JSON.stringify(r.data)) as Row
    await log('succeeded', { evidence: r.evidence.slice(0, 20), proposalId: r.proposalId, data }, null)
    return { ...base, ok: true, data, evidence: r.evidence.slice(0, 20), proposalId: r.proposalId, text: tool.render(data) }
  } catch (e) {
    if (!(e instanceof AppError)) throw e
    await log('failed', null, e.code)
    return { ...base, ok: false, error: e.code, text: e.message }
  }
}

export const toolDefinitions = () => TOOLS.map(t => {
  const parameters = z.toJSONSchema(t.schema, { io: 'input' }) as Record<string, unknown>
  delete parameters.$schema
  return { type: 'function' as const, name: t.name, description: `[${t.level}] ${t.description}`, parameters }
})
