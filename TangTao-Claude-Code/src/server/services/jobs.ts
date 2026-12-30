import { AppError } from '@/domain/errors'
import type { LineCard } from '@/domain/line-card'
import { formatBaht } from '@/domain/money'
import { addMinutes, bangkokAt, bangkokDate, dateTimeTh, fullDateTh, shiftDate } from '@/domain/time'
import { pushLine } from '../adapters/line'
import { config } from '../config'
import { type Actor, audit, enqueueJob, enqueueMessage, founderId, loadActor, openTicket, requireRole } from '../core'
import { clock, type Db, type Row, type Tx } from '../db'
import { type BusinessSummary, businessSummary, closeStatements, matureCommissions, reconcile } from './finance'
import { expireHolds, runAcceptanceSla, runOverdueReturns } from './orders'
import { expireCheckout, processFeeRefund, processPaymentEvent, processRefund } from './payments'
import { executeProposal, expireProposals } from './proposals'
import { waitingDeposits } from './returns'

/** Bangkok wall-clock schedule. One external scheduler calls the tick; the dedupe key makes extra calls harmless. */
export const SCHEDULE = [
  { kind: 'daily_reconcile', time: '06:00' },
  { kind: 'morning_report', time: '07:00' },
  { kind: 'deposit_reminder', time: '10:00' },
  { kind: 'deposit_reminder', time: '18:00' },
  { kind: 'close_day', time: '22:30' },
] as const
const BACKOFF_MINUTES = [1, 5, 15]
const LEASE_SECONDS = 120

const handlers: Record<string, (db: Db, payload: Row) => Promise<unknown>> = {
  payment_event: (db, p) => db.tx(tx => processPaymentEvent(tx, p.id)),
  process_refund: (db, p) => processRefund(db, p.refundId),
  refund_fee: (db, p) => processFeeRefund(db, { refundId: p.refundId, amountSatang: p.amountSatang }),
  execute_proposal: (db, p) => executeProposal(db, p.proposalId),
  expire_checkout: (db, p) => expireCheckout(db, p.orderId),
  daily_reconcile: db => reconcile(db),
  morning_report: (db, p) => db.tx(tx => dailyReport(tx, 'morning', shiftDate(p.date, -1))),
  close_day: (db, p) => db.tx(async tx => { await closeStatements(tx, p.date, await clock(tx)); await dailyReport(tx, 'close', p.date) }),
  deposit_reminder: (db, p) => db.tx(tx => depositReminder(tx, p.date, p.time)),
  founder_chat: async (db, p) => {
    const { opsChat } = await import('../ai/chat')
    const founder = await db.tx(tx => loadActor(tx, p.founderId))
    const reply = await opsChat(db, founder, { text: p.text, conversationId: p.conversationId }, 'line')
    await db.tx(async tx => enqueueMessage(tx, { channel: 'line_founder', recipientId: p.founderId, template: 'chat_reply', body: reply.summary, dedupeKey: `chat-reply:${p.eventId}`, at: await clock(tx), automated: false }))
  },
}

export function reportText(s: BusinessSummary): string {
  const delta = s.gmvSatang - s.previous.gmvSatang
  return [
    `สรุป ${fullDateTh(bangkokAt(s.date))}`,
    `ยอดอาหารส่งมอบสุทธิ ${formatBaht(s.gmvSatang)} (${delta >= 0 ? '+' : ''}${formatBaht(delta)} จากวันก่อนหน้า)`,
    `ออเดอร์ส่งมอบ ${s.orders} (วันก่อน ${s.previous.orders})`,
    `ค่าบริการ ${formatBaht(s.feeSatang)} · ส่วนแบ่ง Affiliate ${formatBaht(s.affiliateSatang)} · Agency ${formatBaht(s.agencySatang)}`,
    `เคสค้าง ${s.openCases}`,
    s.complete ? 'ข้อมูลครบ' : `ข้อมูลยังไม่ครบ: ${s.gaps.join(', ')}`,
  ].join('\n')
}
export function reportCard(s: BusinessSummary, kind: 'morning' | 'close'): LineCard {
  const delta = s.gmvSatang - s.previous.gmvSatang
  return { tone: 'report', label: kind === 'morning' ? 'สรุปเมื่อวาน' : 'สรุปปิดวัน', title: fullDateTh(bangkokAt(s.date)), big: formatBaht(s.gmvSatang), bigNote: `ยอดอาหารส่งมอบสุทธิ · ${delta === 0 ? 'เท่าวันก่อนหน้า' : `${delta > 0 ? 'เพิ่ม' : 'ลด'} ${formatBaht(Math.abs(delta))} จากวันก่อนหน้า`}`,
    rows: [['ออเดอร์ส่งมอบ', `${s.orders} (วันก่อน ${s.previous.orders})`], ['ค่าบริการ', formatBaht(s.feeSatang)], ['ส่วนแบ่ง Affiliate', formatBaht(s.affiliateSatang)], ['ส่วนแบ่ง Agency', formatBaht(s.agencySatang)], ['เคสค้าง', String(s.openCases)]],
    ...(s.complete ? {} : { note: `ข้อมูลยังไม่ครบ: ${s.gaps.join(', ')}` }), open: { label: s.openCases ? 'ดูเคสค้าง' : 'เปิดภาพรวม', path: '/admin' } }
}
async function dailyReport(tx: Tx, kind: 'morning' | 'close', date: string) {
  const s = await businessSummary(tx, date)
  await tx.q(`insert into reports (kind, business_date, payload, source_at) values ($1,$2::date,$3::jsonb,$4) on conflict (kind, business_date) do update set payload = excluded.payload, source_at = excluded.source_at`, [kind, date, JSON.stringify(s), new Date(s.sourceAt)])
  await enqueueMessage(tx, { channel: 'line_founder', recipientId: await founderId(tx), template: `${kind}_report`, body: reportText(s), card: reportCard(s, kind), dedupeKey: `${kind}-report:${date}`, at: new Date(s.sourceAt) })
}

/** One message for everything waiting, twice a day at most. It only reminds: nothing is approved or returned here. */
async function depositReminder(tx: Tx, date: string, time: string) {
  const now = await clock(tx)
  if (now > addMinutes(bangkokAt(date, time), 120)) return // Catching up after downtime: the next round covers it.
  const w = await waitingDeposits(tx, now)
  if (!w.count) return
  const lines = w.items.slice(0, 5).map(i => `• ${i.code} ${i.store} ${formatBaht(i.satang)} รอตั้งแต่ ${dateTimeTh(i.openedAt)}`)
  if (w.count > 5) lines.push(`และอีก ${w.count - 5} รายการ`)
  await enqueueMessage(tx, { channel: 'line_founder', recipientId: await founderId(tx), template: 'deposit_reminder', card: { tone: 'warn', label: 'เงินรอคุณอนุมัติคืน', title: `${w.count} รายการ`, big: formatBaht(w.totalSatang), items: [...w.items.slice(0, 5).map((i): [string, string] => [`${i.code} ${i.store}`, formatBaht(i.satang)]), ...(w.count > 5 ? [['อื่น ๆ', `${w.count - 5} รายการ`] as [string, string]] : [])], note: `รอนานสุดตั้งแต่ ${dateTimeTh(w.items[0]!.openedAt)}`, open: { label: 'ตรวจและอนุมัติ', path: '/admin' } }, body: [`เงินรออนุมัติคืน ${w.count} รายการ รวม ${formatBaht(w.totalSatang)}`, ...lines, 'ตรวจและอนุมัติใน Dashboard'].join('\n'), dedupeKey: `deposit-reminder:${date}:${time}`, at: now })
}

/** Time-based rules. Holds and payments keep running even when the founder has pressed stop. */
export async function runTick(db: Db) {
  return db.tx(async tx => {
    const now = await clock(tx)
    const s = await tx.one('select * from app_settings for update')
    const expired = await expireHolds(tx, now)
    const sla = await runAcceptanceSla(tx, now)
    const overdue = await runOverdueReturns(tx, now)
    await matureCommissions(tx, now)
    await expireProposals(tx, now)
    const today = bangkokDate(now)
    const last = s.last_tick_at ? new Date(s.last_tick_at) : addMinutes(now, -1)
    let scheduled = 0
    for (let i = 7; i >= 0; i--) {
      const date = shiftDate(today, -i)
      for (const j of SCHEDULE) {
        const at = bangkokAt(date, j.time)
        if (at > last && at <= now && await enqueueJob(tx, { kind: j.kind, payload: { date, time: j.time }, dedupeKey: j.kind === 'deposit_reminder' ? `${j.kind}:${date}:${j.time}` : `${j.kind}:${date}`, runAt: at, at: now })) scheduled++
      }
    }
    await tx.q('update app_settings set last_tick_at = $1', [now])
    return { expired, sla, overdue, scheduled, at: now.toISOString() }
  })
}

async function claim(tx: Tx, table: 'jobs' | 'outbox', now: Date): Promise<Row | null> {
  const active = table === 'jobs' ? 'running' : 'sending'
  // Leases use the real clock: a crashed worker must release its work even if the demo clock is frozen.
  return tx.maybe(`update ${table} set status = '${active}', attempts = attempts + 1, locked_until = clock_timestamp() + interval '${LEASE_SECONDS} seconds'
    where id = (select id from ${table} where (status = 'queued' and run_at <= $1) or (status = '${active}' and locked_until < clock_timestamp()) order by run_at, created_at, id limit 1 for update skip locked) returning *`, [now])
}
/** Never stores raw error text: provider errors can contain request details. */
const safeError = (e: unknown) => e instanceof AppError ? e.code : e instanceof Error ? `${e.name}: ${e.message}`.replace(/[\w.+-]+@[\w.-]+|\b(sk|rk|whsec|xai|Bearer)[-_ ]\S+|\d{9,}/gi, '[redacted]').slice(0, 200) : 'unknown error'

async function fail(tx: Tx, table: 'jobs' | 'outbox', row: Row, e: unknown, now: Date) {
  if (row.attempts < row.max_attempts) {
    await tx.q(`update ${table} set status = 'queued', locked_until = null, last_error = $2, run_at = $3 where id = $1`, [row.id, safeError(e), addMinutes(now, BACKOFF_MINUTES[row.attempts - 1] ?? 15)])
    return
  }
  await tx.q(`update ${table} set status = 'dead', locked_until = null, last_error = $2 where id = $1`, [row.id, safeError(e)])
  await openTicket(tx, { kind: 'dead_letter', severity: ['payment_event', 'process_refund', 'refund_fee', 'execute_proposal'].includes(row.kind) ? 1 : 2, title: `งานอัตโนมัติล้มเหลว: ${row.kind ?? row.template}`, dedupeKey: `dead:${row.id}:${row.replays}`, detail: { table, id: row.id, error: safeError(e) }, at: now })
}

async function sendMessage(db: Db, m: Row): Promise<'sent' | 'cancelled'> {
  const check = await db.tx(async tx => {
    const s = await tx.one('select automation_enabled from app_settings')
    if (m.automated && !s.automation_enabled) return { cancel: 'หยุดระบบอัตโนมัติ' }
    if (m.template === 'sla_reminder' || (m.channel === 'line_store' && m.template === 'new_order')) {
      const o = await tx.maybe(`select status from orders where id::text = $1`, [String(m.dedupe_key).split(':').at(-1)])
      if (o?.status !== 'awaiting_store') return { cancel: 'ร้านดำเนินการแล้ว' }
    }
    if (m.template === 'refund_waiting' && !(await tx.maybe(`select 1 from tickets where 'refund-waiting:' || id = $1 and status <> 'resolved'`, [m.dedupe_key]))) return { cancel: 'ตัดสินใจแล้ว' }
    if (m.template === 'deposit_reminder' && !(await waitingDeposits(tx, await clock(tx))).count) return { cancel: 'ตัดสินใจครบแล้ว' }
    if (m.channel === 'in_app') return { ok: true }
    // LINE forgets a retry key after 24 hours, so an older attempt could be delivered twice. By then the Dashboard is the better source.
    if ((m.attempts > 1 || m.replays > 0) && (await clock(tx)).getTime() - new Date(m.created_at).getTime() > 23 * 3_600_000) return { cancel: 'เกิน 24 ชั่วโมง ไม่ส่งซ้ำ ดูได้ใน Dashboard' }
    if (m.channel === 'line_store') {
      const to = await tx.maybe<{ line_user_id: string }>(`select a.line_user_id from store_line_alerts a join memberships s on s.profile_id = a.linked_by and s.role = 'merchant' and s.branch_id = a.branch_id where a.id = $1 and a.active`, [m.store_alert_id])
      return !config().line.storeAlerts ? { cancel: 'ปิดแจ้งเตือนร้านทาง LINE' } : to ? { line: to.line_user_id } : { cancel: 'ร้านเลิกเชื่อม LINE แล้ว' }
    }
    return { line: (await tx.maybe<{ subject: string }>(`select subject from auth_identities where provider = 'line_founder' and profile_id = $1`, [m.recipient_id]))?.subject ?? null }
  })
  if (check.cancel) { await db.tx(tx => tx.q(`update outbox set status = 'cancelled', last_error = $2 where id = $1`, [m.id, check.cancel])); return 'cancelled' }
  if (check.ok) return 'sent'
  if (!check.line) throw new Error('founder LINE identity is not linked')
  if (await pushLine(check.line, m.body, m.id, m.card) === 'disabled') { await db.tx(tx => tx.q(`update outbox set status = 'cancelled', last_error = 'ปิดการส่ง LINE ดูได้ใน Dashboard' where id = $1`, [m.id])); return 'cancelled' }
  return 'sent'
}

/** Drains due work. Several workers can run at once; each row is leased to one of them. */
export async function runWorker(db: Db, limit = 100) {
  const out = { jobs: 0, sent: 0, failed: 0, cancelled: 0 }
  for (let i = 0; i < limit; i++) {
    const got = await db.tx(async tx => {
      const now = await clock(tx)
      const job = await claim(tx, 'jobs', now)
      return job ? { job, now } : { msg: await claim(tx, 'outbox', now), now }
    })
    if (got.job) {
      try {
        const h = handlers[got.job.kind]
        if (!h) throw new Error('no handler for job')
        await h(db, got.job.payload)
        await db.tx(tx => tx.q(`update jobs set status = 'succeeded', finished_at = $2, locked_until = null, last_error = null where id = $1`, [got.job!.id, got.now]))
        out.jobs++
      } catch (e) { await db.tx(tx => fail(tx, 'jobs', got.job!, e, got.now)); out.failed++ }
    } else if (got.msg) {
      try {
        if (await sendMessage(db, got.msg) === 'cancelled') { out.cancelled++; continue }
        await db.tx(tx => tx.q(`update outbox set status = 'sent', sent_at = $2, locked_until = null, last_error = null where id = $1`, [got.msg!.id, got.now]))
        out.sent++
      } catch (e) { await db.tx(tx => fail(tx, 'outbox', got.msg!, e, got.now)); out.failed++ }
    } else break
  }
  return out
}

export async function replay(tx: Tx, actor: Actor, table: 'jobs' | 'outbox', id: string, reason: string) {
  requireRole(actor, 'founder')
  const row = await tx.maybe(`select * from ${table} where id = $1 for update`, [id])
  if (!row) throw new AppError('NOT_FOUND', 'ไม่พบงาน')
  if (row.status !== 'dead') throw new AppError('CONFLICT', 'ทำซ้ำได้เฉพาะงานที่ล้มเหลวถาวร')
  const now = await clock(tx)
  await tx.q(`update ${table} set status = 'queued', attempts = 0, replays = replays + 1, run_at = $2 where id = $1`, [id, now])
  await tx.q(`update tickets set status = 'resolved', resolved_at = $2, resolution = $3, version = version + 1 where dedupe_key = $1 and status <> 'resolved'`, [`dead:${id}:${row.replays}`, now, `สั่งทำซ้ำ: ${reason}`])
  await audit(tx, { actorId: actor.id, actorType: 'user', action: 'job.replayed', targetType: table, targetId: id, reason, before: { attempts: row.attempts, error: row.last_error }, at: now })
  return { queued: true }
}
