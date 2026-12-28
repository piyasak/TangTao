import { applyBp } from './money'

export interface Rates { feeBp: number; affiliateShareBp: number; agencyShareBp: number }
export interface Split { fee: number; affiliate: number; agency: number; platformNet: number; merchantFood: number }

/** The platform fee is taken from net food only; partner shares come out of that fee, never on top of it. */
export function splitFood(netFood: number, r: Rates): Split {
  const fee = applyBp(netFood, r.feeBp)
  const affiliate = applyBp(netFood, r.affiliateShareBp)
  const agency = applyBp(netFood, r.agencyShareBp)
  // Rounding each share half up can exceed a tiny fee by a satang; the platform absorbs it.
  return { fee, affiliate, agency, platformNet: fee - affiliate - agency, merchantFood: netFood - fee }
}

export type Account = 'processor_clearing' | 'merchant_payable' | 'platform_revenue' | 'affiliate_payable' | 'agency_payable' | 'deposit_liability' | 'suspense'
export type Component = 'cash' | 'food' | 'fee' | 'delivery' | 'share' | 'deposit' | 'late_payment'
export interface JournalLine { account: Account; component: Component; amount: number }
export interface Portions { food: number; delivery: number; deposit: number }

const clean = (lines: JournalLine[]) => lines.filter(l => l.amount !== 0)
export const balanceOf = (lines: JournalLine[]) => lines.reduce((s, l) => s + l.amount, 0)
export function assertBalanced(lines: JournalLine[]): JournalLine[] {
  if (balanceOf(lines) !== 0 || lines.length < 2) throw new Error('unbalanced journal entry')
  return lines
}

/** Debit positive, credit negative. */
export function paymentLines(p: Portions, r: Rates): JournalLine[] {
  const s = splitFood(p.food, r)
  return assertBalanced(clean([
    { account: 'processor_clearing', component: 'cash', amount: p.food + p.delivery + p.deposit },
    { account: 'merchant_payable', component: 'food', amount: -p.food },
    { account: 'merchant_payable', component: 'fee', amount: s.fee },
    { account: 'merchant_payable', component: 'delivery', amount: -p.delivery },
    { account: 'platform_revenue', component: 'fee', amount: -s.platformNet },
    { account: 'affiliate_payable', component: 'share', amount: -s.affiliate },
    { account: 'agency_payable', component: 'share', amount: -s.agency },
    { account: 'deposit_liability', component: 'deposit', amount: -p.deposit },
  ]))
}

/** A refund reverses the difference between the split before and after it, so history is never edited. */
export function refundLines(refund: Portions, foodBefore: number, r: Rates): JournalLine[] {
  if (refund.food > foodBefore) throw new RangeError('refund exceeds remaining food')
  const a = splitFood(foodBefore, r)
  const b = splitFood(foodBefore - refund.food, r)
  return assertBalanced(clean([
    { account: 'processor_clearing', component: 'cash', amount: -(refund.food + refund.delivery + refund.deposit) },
    { account: 'merchant_payable', component: 'food', amount: refund.food },
    { account: 'merchant_payable', component: 'fee', amount: b.fee - a.fee },
    { account: 'merchant_payable', component: 'delivery', amount: refund.delivery },
    { account: 'platform_revenue', component: 'fee', amount: a.platformNet - b.platformNet },
    { account: 'affiliate_payable', component: 'share', amount: a.affiliate - b.affiliate },
    { account: 'agency_payable', component: 'share', amount: a.agency - b.agency },
    { account: 'deposit_liability', component: 'deposit', amount: refund.deposit },
  ]))
}
