import { AppError } from './errors'
import { assertSatang, perPerson } from './money'

export interface PriceLine { menuId: string; menuVersion: number; name: string; kind: 'set' | 'addon'; /** One price for the whole set, whoever eats it: then `qty` counts sets, not people. */ per?: 'set'; qty: number; unitSatang: number }
export interface PriceInput {
  lines: PriceLine[]; fulfillment: 'delivery' | 'pickup'; deliveryFeeSatang: number; stove: boolean; depositSatang: number; discountSatang?: number
}
export interface Breakdown {
  diners: number | null; /** Only for sets with one price. */ sets?: number
  foodSatang: number; discountSatang: number; deliverySatang: number; depositSatang: number
  /** Food after discount plus delivery, before the refundable deposit. */
  mealSatang: number; perPersonSatang: number | null; totalSatang: number
}

export function priceOrder(input: PriceInput): Breakdown {
  const sets = input.lines.filter(l => l.kind === 'set')
  if (sets.length !== 1) throw new AppError('INVALID', 'เลือกชุดอาหารได้หนึ่งชุดต่อคำสั่งซื้อ')
  const count = sets[0]!.qty, whole = sets[0]!.per === 'set'
  if (!Number.isInteger(count) || count < 1 || count > 12) throw new AppError('INVALID', `จำนวน${whole ? 'ชุด' : 'คน'}ต้องอยู่ระหว่าง 1–12`)
  const gross = input.lines.reduce((sum, l) => {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 50 || l.unitSatang <= 0) throw new AppError('INVALID', 'จำนวนหรือราคาไม่ถูกต้อง')
    return sum + l.qty * assertSatang(l.unitSatang)
  }, 0)
  const discountSatang = Math.min(gross, Math.max(0, assertSatang(input.discountSatang ?? 0)))
  const foodSatang = gross - discountSatang
  const deliverySatang = input.fulfillment === 'delivery' ? assertSatang(input.deliveryFeeSatang) : 0
  const depositSatang = input.stove ? assertSatang(input.depositSatang) : 0
  const mealSatang = foodSatang + deliverySatang
  return { ...(whole ? { diners: null, sets: count } : { diners: count }), foodSatang, discountSatang, deliverySatang, depositSatang, mealSatang, perPersonSatang: whole ? null : perPerson(mealSatang, count), totalSatang: mealSatang + depositSatang }
}

/** PromptPay takes ฿10 to ฿999,999.99. Outside that the whole checkout would be refused, so only the other methods are offered. */
export const methodsFor = (methods: string[], satang: number) => methods.filter(m => m !== 'promptpay' || (satang >= 1000 && satang <= 99_999_999))
