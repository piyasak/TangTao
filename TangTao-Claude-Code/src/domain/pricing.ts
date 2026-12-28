import { AppError } from './errors'
import { assertSatang, perPerson } from './money'

export interface PriceLine { menuId: string; menuVersion: number; name: string; kind: 'set' | 'addon'; qty: number; unitSatang: number }
export interface PriceInput {
  lines: PriceLine[]; fulfillment: 'delivery' | 'pickup'; deliveryFeeSatang: number; stove: boolean; depositSatang: number; discountSatang?: number
}
export interface Breakdown {
  diners: number; foodSatang: number; discountSatang: number; deliverySatang: number; depositSatang: number
  /** Food after discount plus delivery, before the refundable deposit. */
  mealSatang: number; perPersonSatang: number; totalSatang: number
}

export function priceOrder(input: PriceInput): Breakdown {
  const sets = input.lines.filter(l => l.kind === 'set')
  if (sets.length !== 1) throw new AppError('INVALID', 'เลือกชุดอาหารได้หนึ่งชุดต่อคำสั่งซื้อ')
  const diners = sets[0]!.qty
  if (!Number.isInteger(diners) || diners < 1 || diners > 12) throw new AppError('INVALID', 'จำนวนคนต้องอยู่ระหว่าง 1–12')
  const gross = input.lines.reduce((sum, l) => {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 50 || l.unitSatang <= 0) throw new AppError('INVALID', 'จำนวนหรือราคาไม่ถูกต้อง')
    return sum + l.qty * assertSatang(l.unitSatang)
  }, 0)
  const discountSatang = Math.min(gross, Math.max(0, assertSatang(input.discountSatang ?? 0)))
  const foodSatang = gross - discountSatang
  const deliverySatang = input.fulfillment === 'delivery' ? assertSatang(input.deliveryFeeSatang) : 0
  const depositSatang = input.stove ? assertSatang(input.depositSatang) : 0
  const mealSatang = foodSatang + deliverySatang
  return { diners, foodSatang, discountSatang, deliverySatang, depositSatang, mealSatang, perPersonSatang: perPerson(mealSatang, diners), totalSatang: mealSatang + depositSatang }
}
