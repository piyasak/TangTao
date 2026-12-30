import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import type { LineCard } from '@/domain/line-card'
import { sha256 } from '@/domain/hash'
import { formatBaht } from '@/domain/money'
import { addMinutes, dateTimeTh, timeTh } from '@/domain/time'
import { lineBasicId } from '../adapters/line'
import { config } from '../config'
import { type Actor, audit, requireBranch } from '../core'
import { clock, type Db, type Row, type Tx } from '../db'

const MAX_PHONES = 5, CODES_PER_DAY = 20, CODE_MINUTES = 15
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const LINK_TEXT = /^เชื่อมร้าน\s+([A-Z2-9]{10})$/

/** One message for each connected phone, in the same transaction as the thing it reports. */
export async function alertStore(tx: Tx, m: { branchId: string; template: string; body: string; card: Omit<LineCard, 'open'>; button?: string; key: string; at: Date; automated?: boolean; only?: string }): Promise<number> {
  if (!config().line.storeAlerts) return 0
  const url = config().origin
  const card: LineCard = { ...m.card, open: { label: m.button ?? 'เปิดหน้าร้าน', path: `/merchant?branch=${m.branchId}` } }
  const rows = await tx.q(`insert into outbox (channel, store_alert_id, branch_id, template, body, automated, dedupe_key, run_at, created_at, card)
    select 'line_store', id, branch_id, $2, $3, $4, 'line-store:' || id || ':' || $5, $6, $6, $8::jsonb from store_line_alerts where branch_id = $1 and active and ($7::uuid is null or id = $7::uuid) on conflict (dedupe_key) do nothing returning id`,
    [m.branchId, m.template, url ? `${m.body}\n${url}/merchant?branch=${m.branchId}` : m.body, m.automated ?? true, m.key, m.at, m.only ?? null, JSON.stringify(card)])
  return rows.length
}
/** What to cook and by when to answer. The customer's name, phone and address stay in the app. */
export async function alertNewOrder(tx: Tx, o: Row, now: Date) {
  const lines = await tx.q<{ name: string; qty: number }>('select name, qty from order_lines where order_id = $1 order by unit_satang desc', [o.id])
  const body = [`🔔 ออเดอร์ใหม่ ${o.code}`, ...lines.slice(0, 12).map(l => `• ${l.name} × ${l.qty}`), ...(lines.length > 12 ? [`และอีก ${lines.length - 12} อย่าง`] : []),
    `รอบ ${dateTimeTh(o.slot_at)} · ${o.fulfillment === 'delivery' ? 'จัดส่ง' : 'ลูกค้ามารับ'}`, `ค่าอาหาร ${formatBaht(o.food_satang)}`, `กดรับภายใน ${timeTh(addMinutes(now, 10))}`]
  const more = lines.length - 12
  const card = { tone: 'order' as const, label: 'ออเดอร์ใหม่', title: `${o.code} · ${dateTimeTh(o.slot_at)}`,
    items: [...lines.slice(0, 12).map((l): [string, string] => [l.name, `× ${l.qty}`]), ...(more > 0 ? [['อื่น ๆ', `${more} อย่าง`] as [string, string]] : [])],
    rows: [['รับอาหาร', o.fulfillment === 'delivery' ? 'ส่งถึงบ้าน' : 'ลูกค้ามารับ'], ...(o.deposit_satang > 0 ? [['เตา', 'ยืมเตา 1 ชุด'] as [string, string]] : []), ['ค่าอาหาร', formatBaht(o.food_satang)]] as [string, string][],
    note: `กดรับภายใน ${timeTh(addMinutes(now, 10))}` }
  await alertStore(tx, { card, button: 'เปิดเพื่อรับออเดอร์', branchId: o.branch_id, template: 'new_order', body: body.join('\n'), key: `new-order:${o.id}`, at: now })
}

export const alertsInput = z.discriminatedUnion('action', [z.object({ action: z.literal('start') }).strict(), z.object({ action: z.literal('test') }).strict(), z.object({ action: z.literal('remove'), id: z.uuid() }).strict()])
export async function alertAction(db: Db, actor: Actor, branchId: string, body: z.infer<typeof alertsInput>) {
  requireBranch(actor, branchId)
  if (!config().line.storeAlerts) throw new AppError('DISABLED', 'ยังไม่เปิดแจ้งเตือนทาง LINE')
  if (body.action === 'start') {
    const basicId = await lineBasicId()
    const code = Array.from({ length: 10 }, () => LETTERS[randomInt(LETTERS.length)]).join('')
    await db.tx(async tx => {
      await tx.q('select 1 from branches where id = $1 for update', [branchId])
      const now = await clock(tx)
      const c = await tx.one<{ phones: number; codes: number }>('select (select count(*)::int from store_line_alerts where branch_id = $1 and active) as phones, (select count(*)::int from line_link_codes where branch_id = $1 and created_at > $2) as codes', [branchId, addMinutes(now, -1440)])
      if (c.phones >= MAX_PHONES) throw new AppError('CONFLICT', `เชื่อมได้ ${MAX_PHONES} เครื่อง เอาเครื่องที่ไม่ใช้ออกก่อน`)
      if (c.codes >= CODES_PER_DAY) throw new AppError('RATE_LIMITED', 'วันนี้ขอรหัสหลายครั้งแล้ว ลองใหม่พรุ่งนี้')
      await tx.q('insert into line_link_codes (code_hash, branch_id, created_by, created_at, expires_at) values ($1,$2,$3,$4,$5)', [sha256(code), branchId, actor.id, now, addMinutes(now, CODE_MINUTES)])
    })
    const text = `เชื่อมร้าน ${code}`, id = basicId && encodeURIComponent(basicId)
    return { text, minutes: CODE_MINUTES, account: basicId, addUrl: id && `https://line.me/R/ti/p/${id}`, sendUrl: id && `https://line.me/R/oaMessage/${id}/?${encodeURIComponent(text)}` }
  }
  return db.tx(async tx => {
    const now = await clock(tx)
    if (body.action === 'remove') {
      if (!(await tx.maybe('update store_line_alerts set active = false where id = $1 and branch_id = $2 returning id', [body.id, branchId]))) throw new AppError('NOT_FOUND', 'ไม่พบเครื่องนี้')
      await audit(tx, { actorId: actor.id, actorType: 'user', action: 'store.line_removed', targetType: 'branch', targetId: branchId, after: { id: body.id }, at: now })
      return { ok: true }
    }
    if (!(await tx.maybe('select 1 from store_line_alerts where branch_id = $1 and active limit 1', [branchId]))) throw new AppError('CONFLICT', 'ยังไม่ได้เชื่อม LINE')
    // Every message uses the account's monthly allowance, so a test can be sent once in five minutes.
    const sent = await alertStore(tx, { branchId, template: 'store_test', card: { tone: 'good', label: 'ทดสอบแจ้งเตือน', title: 'ใช้งานได้แล้ว', note: 'ออเดอร์ใหม่จะแจ้งแบบนี้' }, body: '✅ ทดสอบแจ้งเตือน ถ้าเห็นข้อความนี้แปลว่าใช้งานได้', key: `test:${Math.floor(now.getTime() / 300_000)}`, at: now, automated: false })
    if (!sent) throw new AppError('RATE_LIMITED', 'เพิ่งส่งทดสอบไป รอ 5 นาทีแล้วลองใหม่')
    return { sent }
  })
}

/** A one-time code sent from a phone connects that phone, whoever holds it. */
export async function linkPhone(tx: Tx, lineUserId: string, code: string, now: Date): Promise<'store_linked' | 'store_code_invalid'> {
  if (!config().line.storeAlerts) return 'store_code_invalid'
  const c = await tx.maybe<{ branch_id: string; created_by: string }>(`update line_link_codes c set used_at = $2 where code_hash = $1 and used_at is null and expires_at > $2
    and exists (select 1 from memberships m where m.profile_id = c.created_by and m.role = 'merchant' and m.branch_id = c.branch_id) returning branch_id, created_by`, [sha256(code), now])
  if (!c) return 'store_code_invalid'
  // Codes can be asked for ahead of time, so the limit is checked again here, one phone at a time.
  const { name } = await tx.one<{ name: string }>('select name from branches where id = $1 for update', [c.branch_id])
  const { n } = await tx.one<{ n: number }>('select count(*)::int as n from store_line_alerts where branch_id = $1 and active and line_user_id <> $2', [c.branch_id, lineUserId])
  if (n >= MAX_PHONES) return 'store_code_invalid'
  const { id } = await tx.one<{ id: string }>('insert into store_line_alerts (branch_id, linked_by, line_user_id, created_at) values ($1,$2,$3,$4) on conflict (branch_id, line_user_id) do update set active = true, linked_by = excluded.linked_by, created_at = excluded.created_at returning id', [c.branch_id, c.created_by, lineUserId, now])
  await audit(tx, { actorId: c.created_by, actorType: 'user', action: 'store.line_linked', targetType: 'branch', targetId: c.branch_id, after: { id }, at: now })
  await alertStore(tx, { branchId: c.branch_id, template: 'store_linked', card: { tone: 'good', label: 'เชื่อมแล้ว', title: name, note: 'ออเดอร์ใหม่จะแจ้งที่นี่' }, body: `✅ เชื่อมแล้ว ${name}\nออเดอร์ใหม่จะแจ้งที่นี่`, key: `linked:${sha256(code).slice(0, 16)}`, at: now, automated: false, only: id })
  return 'store_linked'
}
/** The person blocked the account: stop sending to that phone. */
export const unlinkPhone = (tx: Tx, lineUserId: string) => tx.q('update store_line_alerts set active = false where line_user_id = $1', [lineUserId])
