import { z } from 'zod'
import { AppError } from '@/domain/errors'
import { addMinutes, DAY } from '@/domain/time'
import { type Actor, audit, managesBranch, openTicket, requireBranch } from '../core'
import { clock, type Tx } from '../db'
import { lockOrder, orderEvent, requestRefund } from './orders'

export const returnInput = z.discriminatedUnion('action', [
  z.object({ action: z.literal('schedule'), at: z.iso.datetime({ offset: true }) }).strict(),
  z.object({ action: z.literal('receive') }).strict(),
  z.object({ action: z.literal('inspect'), condition: z.enum(['ok', 'damaged']), notes: z.string().trim().max(500).default('') }).strict(),
  z.object({ action: z.literal('clean') }).strict(),
])

export async function returnAction(tx: Tx, actor: Actor, orderId: string, body: z.infer<typeof returnInput>) {
  const o = await lockOrder(tx, orderId)
  const now = await clock(tx)
  if (!(body.action === 'schedule' && o.customer_id === actor.id)) requireBranch(actor, o.branch_id)
  const role = managesBranch(actor, o.branch_id) ? 'merchant' : 'customer'
  const r = await tx.maybe('select * from returns where order_id = $1 for update', [orderId])
  const h = await tx.one('select * from holds where order_id = $1 for update', [orderId])
  if (!r) throw new AppError('CONFLICT', 'ออเดอร์นี้ไม่มีเตาที่ต้องคืน')
  const need = (ok: boolean) => { if (!ok) throw new AppError('ILLEGAL_TRANSITION', 'สถานะเตาเปลี่ยนไปแล้ว กรุณาโหลดล่าสุด') }
  const move = async (to: string) => {
    await tx.q('update holds set status = $2 where id = $1', [h.id, to])
    await orderEvent(tx, orderId, 'equipment', h.status, to, actor.id, role, 'notes' in body ? body.notes || null : null, now)
  }

  if (body.action === 'schedule') {
    need(r.status === 'out')
    const at = new Date(body.at)
    if (at <= now || at.getTime() > new Date(r.due_at).getTime() + 2 * DAY) throw new AppError('INVALID', 'เลือกเวลานัดภายใน 2 วันหลังกำหนดคืน')
    const clash = await tx.maybe(`select 1 from holds where equipment_id = $1 and id <> $2 and status not in ('released','expired') and during && tstzrange($3, $4)`, [h.equipment_id, h.id, now, at])
    if (clash) throw new AppError('CONFLICT', 'เตาตัวนี้มีคิวต่อก่อนเวลานั้น กรุณาเลือกเวลาเร็วขึ้น')
    await tx.q('update returns set scheduled_at = $2 where id = $1', [r.id, at])
    await orderEvent(tx, orderId, 'return_scheduled', null, null, actor.id, role, at.toISOString(), now)
  } else if (body.action === 'receive') {
    need(r.status === 'out' && h.status === 'out')
    await tx.q(`update returns set status = 'inspecting', received_at = $2 where id = $1`, [r.id, now])
    await move('inspecting')
  } else if (body.action === 'inspect') {
    need(r.status === 'inspecting')
    const { n } = await tx.one<{ n: number }>('select count(*)::int as n from evidence where order_id = $1 and created_at >= $2', [orderId, r.received_at])
    if (n < 1) throw new AppError('INVALID', 'แนบรูปหลักฐานการตรวจอย่างน้อย 1 รูป')
    if (body.condition === 'ok') {
      await tx.q(`update returns set status = 'approved', condition = 'ok', inspected_at = $2, notes = $3 where id = $1`, [r.id, now, body.notes])
      await move('cleaning')
      await tx.q('update orders set closed_at = coalesce(closed_at, $2) where id = $1', [orderId, now])
      // The store only asks. The money moves when the founder approves the request in the Dashboard.
      const p = await tx.one('select refunded_deposit_satang, forfeited_deposit_satang from payments where order_id = $1', [orderId])
      const left = o.deposit_satang - p.refunded_deposit_satang - p.forfeited_deposit_satang
      if (left > 0) {
        const refundId = await requestRefund(tx, { orderId, food: 0, delivery: 0, deposit: left, reason: 'คืนมัดจำหลังตรวจเตา', key: `deposit:${orderId}`, requestedBy: actor.id, at: now })
        await openTicket(tx, { kind: 'deposit_return', severity: 2, title: `${o.code} ตรวจเตาผ่านแล้ว รออนุมัติคืนมัดจำ`, dedupeKey: `deposit-return:${orderId}`, orderId, branchId: o.branch_id, merchantId: o.merchant_id, detail: { refundId, notes: body.notes }, at: now })
      }
      await tx.q(`update tickets set status = 'resolved', resolved_at = $2, resolution = 'ร้านตรวจรับเตาแล้ว', version = version + 1 where dedupe_key = $1 and status <> 'resolved'`, [`overdue-return:${orderId}`, now])
    } else {
      if (!body.notes) throw new AppError('INVALID', 'กรุณาอธิบายความเสียหาย')
      await tx.q(`update returns set status = 'disputed', condition = 'damaged', inspected_at = $2, notes = $3 where id = $1`, [r.id, now, body.notes])
      await tx.q(`update equipment set condition = 'disputed' where id = $1`, [h.equipment_id])
      await move('disputed')
      await openTicket(tx, { kind: 'stove_dispute', severity: 2, title: `${o.code} เตาชำรุด พักมัดจำไว้`, dedupeKey: `dispute:${orderId}`, orderId, branchId: o.branch_id, merchantId: o.merchant_id, detail: { depositHeld: o.deposit_satang, notes: body.notes }, at: now })
    }
  } else {
    need(h.status === 'cleaning')
    // Ending the window now frees the stove for earlier bookings.
    await tx.q(`update holds set status = 'released', during = tstzrange(lower(during), greatest(lower(during) + interval '1 minute', least(upper(during), $2::timestamptz))) where id = $1`, [h.id, now])
    await tx.q(`update equipment set condition = 'ready' where id = $1 and condition = 'disputed'`, [h.equipment_id])
    await orderEvent(tx, orderId, 'equipment', 'cleaning', 'released', actor.id, 'merchant', null, now)
  }
  await audit(tx, { actorId: actor.id, actorType: 'user', action: `return.${body.action}`, targetType: 'order', targetId: orderId, before: { equipment: h.status }, after: body, at: now })
  return { ok: true }
}

export const DEPOSIT_REMINDER_AFTER_MINUTES = 120
export interface WaitingDeposits { count: number; totalSatang: number; oldest: Date | null; items: { ticketId: string; code: string; store: string; satang: number; openedAt: Date }[] }
/** Deposits a store has passed, and refunds after a cancellation, that the founder has left undecided for two hours or more, oldest first. */
export async function waitingDeposits(tx: Tx, now: Date): Promise<WaitingDeposits> {
  const rows = await tx.q(`select t.id, t.opened_at, o.code, b.name as store, r.total_satang from tickets t join orders o on o.id = t.order_id join branches b on b.id = o.branch_id
    join refunds r on r.id::text = t.detail->>'refundId' and r.status = 'requested' where t.kind in ('deposit_return', 'refund_required', 'late_payment') and t.status <> 'resolved' and t.opened_at <= $1 order by t.opened_at, t.id`, [addMinutes(now, -DEPOSIT_REMINDER_AFTER_MINUTES)])
  const items = rows.map(r => ({ ticketId: r.id as string, code: r.code as string, store: r.store as string, satang: r.total_satang as number, openedAt: new Date(r.opened_at) }))
  return { count: items.length, totalSatang: items.reduce((n, i) => n + i.satang, 0), oldest: items[0]?.openedAt ?? null, items }
}
