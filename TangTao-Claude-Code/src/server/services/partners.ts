import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { pinInput } from '@/domain/geo'
import { SECTIONS } from '@/domain/labels'
import { addMinutes, bangkokDate, bangkokAt, shiftDate } from '@/domain/time'
import { type Actor, audit, checkVersion, requireBranch, requireRole } from '../core'
import { clock, type Tx } from '../db'

const baht = z.number().int().min(0).max(10_000_000)
const text = (max: number) => z.string().trim().min(1).max(max)
export const merchantConfigInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('profile'), version: z.number().int(), name: text(80), phone: z.string().trim().regex(/^0\d{8,9}$/, 'เบอร์โทรไม่ถูกต้อง'), address: text(300), deliveryFeeSatang: baht, depositSatang: baht, deliveryEnabled: z.boolean(), pickupEnabled: z.boolean(), returnTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), pin: pinInput.optional(), deliveryRadiusM: z.number().int().min(500).max(100_000).optional() }).strict(),
  z.object({ action: z.literal('menu'), id: z.uuid().optional(), version: z.number().int().optional(), category: z.enum(['grill', 'shabu', 'jaew']), kind: z.enum(['set', 'addon']), section: z.enum(SECTIONS).optional(), name: text(120), description: z.string().trim().max(300).default(''), photoId: z.uuid().optional(), priceSatang: baht.min(100), /** Left out: a dish keeps what it had. */ pricePer: z.enum(['person', 'set']).optional(), gramsPerPerson: z.number().int().min(0).max(20_000), active: z.boolean() }).strict(),
  z.object({ action: z.literal('slot'), id: z.uuid().optional(), date: z.iso.date().optional(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(), capacity: z.number().int().min(0).max(500), active: z.boolean() }).strict(),
  z.object({ action: z.literal('slots'), dates: z.array(z.iso.date()).min(1).max(14), times: z.array(z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)).min(1).max(10), capacity: z.number().int().min(1).max(500) }).strict(),
  z.object({ action: z.literal('stove'), id: z.uuid().optional(), code: text(30).optional(), retired: z.boolean().default(false) }).strict(),
  z.object({ action: z.literal('open'), open: z.boolean(), version: z.number().int() }).strict(),
  z.object({ action: z.literal('submit') }).strict(),
])

/** What still blocks a store from selling. The same list drives the UI checklist and the server check. */
export async function readiness(tx: Tx, branchId: string) {
  const now = await clock(tx)
  const r = await tx.one(
    `select m.status, exists(select 1 from menus where branch_id = b.id and active and kind = 'set') as menu,
       exists(select 1 from slots where branch_id = b.id and active and cutoff_at > $2 and capacity > 0) as slot,
       coalesce((select status = 'ready' from merchant_payment_accounts where merchant_id = m.id), false) as payment, b.paused_by_ops as paused
     from branches b join merchants m on m.id = b.merchant_id where b.id = $1`, [branchId, now])
  return { approved: r.status === 'approved', menu: r.menu as boolean, slot: r.slot as boolean, payment: r.payment as boolean, notPaused: !r.paused }
}

export async function merchantConfig(tx: Tx, actor: Actor, branchId: string, body: z.infer<typeof merchantConfigInput>) {
  requireBranch(actor, branchId)
  const b = await tx.one('select b.*, m.status as merchant_status from branches b join merchants m on m.id = b.merchant_id where b.id = $1 for update of b', [branchId])
  const now = await clock(tx)
  let id = branchId, added: number | undefined
  if (body.action === 'profile') {
    checkVersion(b.version, body.version)
    if (!body.deliveryEnabled && !body.pickupEnabled) throw new AppError('INVALID', 'เปิดวิธีรับอาหารอย่างน้อยหนึ่งแบบ')
    await tx.q('update branches set name=$2, phone=$3, address=$4, delivery_fee_satang=$5, deposit_satang=$6, delivery_enabled=$7, pickup_enabled=$8, return_time=$9::time, lat=coalesce($10, lat), lng=coalesce($11, lng), delivery_radius_m=coalesce($12, delivery_radius_m), version=version+1 where id=$1', [branchId, body.name, body.phone, body.address, body.deliveryFeeSatang, body.depositSatang, body.deliveryEnabled, body.pickupEnabled, body.returnTime, body.pin?.lat ?? null, body.pin?.lng ?? null, body.deliveryRadiusM ?? null])
  } else if (body.action === 'menu') {
    if (!body.id && !body.photoId) throw new AppError('INVALID', 'ใส่รูปเมนูหนึ่งรูปก่อนบันทึก')
    if (body.photoId && !(await tx.maybe('select 1 from menu_photos where id = $1 and branch_id = $2', [body.photoId, branchId]))) throw new AppError('NOT_FOUND', 'ไม่พบรูปนี้ ลองใส่รูปใหม่')
    const v = [body.category, body.kind, body.name, body.description, body.priceSatang, body.kind === 'set' ? body.gramsPerPerson : 0, body.active, body.kind === 'addon' ? body.section ?? 'other' : null, body.photoId ?? null, body.kind === 'set' ? body.pricePer ?? null : 'person']
    if (body.id) {
      const m = await tx.maybe('select version from menus where id = $1 and branch_id = $2 for update', [body.id, branchId])
      if (!m) throw new AppError('NOT_FOUND', 'ไม่พบเมนู')
      checkVersion(m.version, body.version ?? -1)
      await tx.q('update menus set category=$2, kind=$3, name=$4, description=$5, price_satang=$6, grams_per_person=$7, active=$8, section=$9, photo_id=coalesce($10, photo_id), price_per=coalesce($11, price_per), version=version+1 where id=$1', [body.id, ...v])
      id = body.id
    } else id = (await tx.one<{ id: string }>(`insert into menus (branch_id, category, kind, name, description, price_satang, grams_per_person, active, section, photo_id, price_per) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,coalesce($11, 'person')) returning id`, [branchId, ...v])).id
  } else if (body.action === 'slot') {
    if (body.id) {
      const s = await tx.maybe('select id, capacity, app.slots_left(id, $3) as left from slots where id = $1 and branch_id = $2', [body.id, branchId, now])
      if (!s) throw new AppError('NOT_FOUND', 'ไม่พบรอบ')
      if (body.capacity < s.capacity - s.left) throw new AppError('CONFLICT', 'ความจุน้อยกว่าออเดอร์ที่จองไว้แล้ว')
      await tx.q('update slots set capacity = $2, active = $3 where id = $1', [body.id, body.capacity, body.active])
      id = body.id
    } else {
      if (!body.date || !body.time) throw new AppError('INVALID', 'ระบุวันและเวลารอบ')
      const at = bangkokAt(body.date, body.time)
      if (addMinutes(at, -60) <= now || body.date > shiftDate(bangkokDate(now), 60)) throw new AppError('INVALID', 'รอบต้องอยู่ข้างหน้าอย่างน้อย 1 ชั่วโมงและไม่เกิน 60 วัน')
      const s = await tx.maybe<{ id: string }>('insert into slots (branch_id, starts_at, cutoff_at, capacity, active) values ($1,$2,$3,$4,$5) on conflict (branch_id, starts_at) do nothing returning id', [branchId, at, addMinutes(at, -60), body.capacity, body.active])
      if (!s) throw new AppError('CONFLICT', 'มีรอบเวลานี้แล้ว')
      id = s.id
    }
  } else if (body.action === 'slots') {
    // Rounds that already exist, are too soon or too far ahead are left alone, so repeating the same choice is harmless.
    const latest = shiftDate(bangkokDate(now), 60)
    const starts = body.dates.filter(d => d <= latest).flatMap(d => body.times.map(t => bangkokAt(d, t))).filter(at => addMinutes(at, -60) > now)
    added = 0
    for (const at of starts) added += (await tx.q('insert into slots (branch_id, starts_at, cutoff_at, capacity, active) values ($1,$2,$3,$4,true) on conflict (branch_id, starts_at) do nothing returning id', [branchId, at, addMinutes(at, -60), body.capacity])).length
    if (!added) throw new AppError('CONFLICT', 'รอบที่เลือกมีอยู่แล้ว หรือเหลือเวลาไม่ถึง 1 ชั่วโมง')
  } else if (body.action === 'stove') {
    if (body.id) {
      if (await tx.maybe(`select 1 from holds where equipment_id = $1 and status not in ('released','expired')`, [body.id])) throw new AppError('CONFLICT', 'เตานี้มีคิวอยู่ ปิดใช้งานไม่ได้')
      const r = await tx.q(`update equipment set condition = $3 where id = $1 and branch_id = $2 and condition <> 'disputed' returning id`, [body.id, branchId, body.retired ? 'retired' : 'ready'])
      if (!r.length) throw new AppError('CONFLICT', 'แก้สถานะเตานี้ไม่ได้')
      id = body.id
    } else {
      const s = body.code ? await tx.maybe<{ id: string }>('insert into equipment (branch_id, code) values ($1,$2) on conflict (branch_id, code) do nothing returning id', [branchId, body.code]) : null
      if (!s) throw new AppError('CONFLICT', 'รหัสเตาซ้ำหรือว่าง')
      id = s.id
    }
  } else if (body.action === 'open') {
    checkVersion(b.version, body.version)
    if (body.open) {
      const r = await readiness(tx, branchId)
      if (!Object.values(r).every(Boolean)) throw new AppError('CONFLICT', 'ยังเปิดขายไม่ได้ ตรวจรายการที่ยังไม่พร้อม', r)
    }
    await tx.q('update branches set is_open = $2, version = version + 1 where id = $1', [branchId, body.open])
  } else {
    if (!['draft', 'changes_requested'].includes(b.merchant_status)) throw new AppError('ILLEGAL_TRANSITION', 'ร้านส่งตรวจไปแล้ว')
    const r = await readiness(tx, branchId)
    if (!r.menu || !r.slot) throw new AppError('CONFLICT', 'เพิ่มเมนูและรอบขายก่อนส่งตรวจ', r)
    await tx.q(`update merchants set status = 'submitted', review_reason = null, version = version + 1 where id = $1`, [b.merchant_id])
  }
  await tx.q('update merchants set last_active_at = $2 where id = $1', [b.merchant_id, now])
  await audit(tx, { actorId: actor.id, actorType: 'user', action: `store.${body.action}`, targetType: 'branch', targetId: branchId, after: { ...body, id }, at: now })
  return { id, ...(added === undefined ? {} : { added }) }
}

export const followupInput = z.object({ merchantId: z.uuid(), draft: text(1000), outcome: z.string().trim().max(200).optional() }).strict()
/** Records what the agency plans to say. Nothing is sent from here. */
export async function recordFollowup(tx: Tx, actor: Actor, body: z.infer<typeof followupInput>) {
  requireRole(actor, 'agency')
  if (!(await tx.maybe('select 1 from agency_assignments where agency_id = $1 and merchant_id = $2 and active', [actor.id, body.merchantId]))) throw new AppError('NOT_FOUND', 'ไม่พบร้าน')
  const now = await clock(tx)
  const r = await tx.one<{ id: string }>('insert into agency_followups (agency_id, merchant_id, draft, outcome, created_at) values ($1,$2,$3,$4,$5) returning id', [actor.id, body.merchantId, body.draft, body.outcome || null, now])
  await audit(tx, { actorId: actor.id, actorType: 'user', action: 'agency.followup', targetType: 'merchant', targetId: body.merchantId, at: now })
  return { id: r.id, sent: false }
}

export const affiliateLinkInput = z.object({ menuId: z.uuid() }).strict()
export async function createAffiliateLink(tx: Tx, actor: Actor, body: z.infer<typeof affiliateLinkInput>) {
  requireRole(actor, 'affiliate')
  const m = await tx.maybe(`select m.id, m.branch_id, b.merchant_id from menus m join branches b on b.id = m.branch_id join merchants me on me.id = b.merchant_id where m.id = $1 and m.active and m.kind = 'set' and b.is_open and me.status = 'approved'`, [body.menuId])
  if (!m) throw new AppError('NOT_FOUND', 'ชุดนี้ยังไม่เปิดขาย')
  if (await tx.maybe('select 1 from memberships mm join branches b on b.id = mm.branch_id where mm.profile_id = $1 and b.merchant_id = $2', [actor.id, m.merchant_id])) throw new AppError('FORBIDDEN', 'แนะนำร้านของตัวเองไม่ได้')
  const row = await tx.one<{ code: string }>('insert into affiliate_links (code, affiliate_id, menu_id, branch_id, created_at) values ($1,$2,$3,$4,$5) on conflict (affiliate_id, menu_id) do update set active = true returning code', [randomBytes(5).toString('hex'), actor.id, m.id, m.branch_id, await clock(tx)])
  return { code: row.code, path: `/r/${row.code}` }
}

/** At most one click per visitor and target each minute, so refreshes do not inflate counts. */
export async function recordTouch(tx: Tx, visitorId: string, t: { code: string } | { branchSlug: string }) {
  const now = await clock(tx)
  const target = 'code' in t
    ? await tx.maybe('select l.id as link_id, l.branch_id, l.menu_id, b.slug from affiliate_links l join branches b on b.id = l.branch_id where l.code = $1 and l.active', [t.code])
    : await tx.maybe(`select null as link_id, b.id as branch_id, null as menu_id, b.slug from branches b join merchants m on m.id = b.merchant_id where b.slug = $1 and m.status = 'approved'`, [t.branchSlug])
  if (!target) return null
  await tx.q(`insert into referral_clicks (kind, link_id, branch_id, visitor_id, clicked_at) select $1,$2,$3,$4,$5 where not exists
    (select 1 from referral_clicks where visitor_id = $4 and branch_id = $3 and link_id is not distinct from $2 and clicked_at > $5::timestamptz - interval '1 minute')`, [target.link_id ? 'affiliate' : 'direct', target.link_id, target.branch_id, visitorId, now])
  return { menuId: target.menu_id as string | null, branchSlug: target.slug as string }
}
