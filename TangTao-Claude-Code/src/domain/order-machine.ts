import { AppError } from './errors'

export type OrderStatus = 'awaiting_payment' | 'awaiting_store' | 'accepted' | 'preparing' | 'ready' | 'delivered' | 'cancelled'
export type OrderAction = 'accept' | 'prepare' | 'ready' | 'deliver' | 'reject' | 'cancel'
export type OrderActor = 'customer' | 'merchant' | 'system'

const TABLE: Record<OrderAction, { from: OrderStatus[]; to: OrderStatus; by: OrderActor[]; reason?: boolean }> = {
  accept: { from: ['awaiting_store'], to: 'accepted', by: ['merchant'] },
  prepare: { from: ['accepted'], to: 'preparing', by: ['merchant'] },
  ready: { from: ['preparing'], to: 'ready', by: ['merchant'] },
  deliver: { from: ['ready'], to: 'delivered', by: ['merchant'] },
  reject: { from: ['awaiting_store', 'accepted', 'preparing', 'ready'], to: 'cancelled', by: ['merchant'], reason: true },
  // Once the store has accepted, a customer asks for help instead of cancelling unilaterally.
  cancel: { from: ['awaiting_payment', 'awaiting_store'], to: 'cancelled', by: ['customer', 'system'] },
}

export function nextStatus(from: OrderStatus, action: OrderAction, by: OrderActor, reason?: string | null): OrderStatus {
  const rule = TABLE[action]
  if (!rule.by.includes(by)) throw new AppError('FORBIDDEN', 'บัญชีนี้ทำรายการนี้ไม่ได้')
  if (by === 'system' && from !== 'awaiting_payment') throw new AppError('ILLEGAL_TRANSITION', 'ระบบยกเลิกได้เฉพาะรายการที่ยังไม่จ่าย')
  if (!rule.from.includes(from)) throw new AppError('ILLEGAL_TRANSITION', 'สถานะเปลี่ยนไปแล้ว กรุณาโหลดข้อมูลล่าสุด')
  if (rule.reason && !reason?.trim()) throw new AppError('INVALID', 'กรุณาระบุเหตุผล')
  return rule.to
}

export function allowedActions(status: OrderStatus, by: OrderActor): OrderAction[] {
  return (Object.keys(TABLE) as OrderAction[]).filter(a => TABLE[a].by.includes(by) && TABLE[a].from.includes(status))
}
