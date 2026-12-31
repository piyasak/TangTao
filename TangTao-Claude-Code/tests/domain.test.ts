import { describe, expect, it } from 'vitest'
import { DEMO_STRIPE_SECRET, loadConfig } from '@/server/config'
import { AppError } from '@/domain/errors'
import { canonical, payloadHash } from '@/domain/hash'
import { balanceOf, paymentLines, refundLines, splitFood } from '@/domain/ledger'
import { applyBp, formatBaht, perPerson } from '@/domain/money'
import { allowedActions, nextStatus } from '@/domain/order-machine'
import { priceOrder } from '@/domain/pricing'
import { attribute, type Touch } from '@/domain/referral'
import { bangkokAt, bangkokDate, shiftDate } from '@/domain/time'

const line = (qty: number, unitSatang: number, kind: 'set' | 'addon' = 'set') => ({ menuId: 'm', menuVersion: 1, name: 'x', kind, qty, unitSatang })
const rates = { feeBp: 1500, affiliateShareBp: 400, agencyShareBp: 100 }

describe('pricing', () => {
  it('T01: 4 × 169 + 50 delivery + 300 deposit = 1,026, or 181.50 per person before deposit', () => {
    const b = priceOrder({ lines: [line(4, 16900)], fulfillment: 'delivery', deliveryFeeSatang: 5000, stove: true, depositSatang: 30000 })
    expect(b).toMatchObject({ foodSatang: 67600, deliverySatang: 5000, depositSatang: 30000, totalSatang: 102600, perPersonSatang: 18150 })
    expect(formatBaht(b.perPersonSatang!)).toBe('฿181.50')
    expect(formatBaht(b.totalSatang)).toBe('฿1,026')
  })
  it('T02: 5 × 189 pickup + 300 = 1,245, and 945 without the stove', () => {
    const p = { lines: [line(5, 18900)], fulfillment: 'pickup' as const, deliveryFeeSatang: 4000, depositSatang: 30000 }
    expect(priceOrder({ ...p, stove: true }).totalSatang).toBe(124500)
    expect(priceOrder({ ...p, stove: false }).totalSatang).toBe(94500)
  })
  it('charges a whole set once, whoever eats it, and has no price per person', () => {
    const b = priceOrder({ lines: [{ ...line(2, 59900), per: 'set' }], fulfillment: 'delivery', deliveryFeeSatang: 5000, stove: false, depositSatang: 0 })
    expect(b).toMatchObject({ diners: null, sets: 2, foodSatang: 119800, perPersonSatang: null, totalSatang: 124800 })
    expect(() => priceOrder({ lines: [{ ...line(13, 59900), per: 'set' }], fulfillment: 'pickup', deliveryFeeSatang: 0, stove: false, depositSatang: 0 })).toThrow('จำนวนชุด')
  })
  it('counts add-ons as food but not as diners, and never discounts below zero', () => {
    const b = priceOrder({ lines: [line(2, 10000), line(3, 500, 'addon')], fulfillment: 'pickup', deliveryFeeSatang: 0, stove: false, depositSatang: 0, discountSatang: 99_999_999 })
    expect(b).toMatchObject({ diners: 2, foodSatang: 0, discountSatang: 21500 })
  })
  it.each([0, 13, 2.5])('rejects %s diners', n => { expect(() => priceOrder({ lines: [line(n, 100)], fulfillment: 'pickup', deliveryFeeSatang: 0, stove: false, depositSatang: 0 })).toThrow(AppError) })
  it('rounds half up in integers', () => {
    expect(applyBp(50, 100)).toBe(1); expect(applyBp(49, 100)).toBe(0)
    expect(perPerson(100, 3)).toBe(33); expect(perPerson(101, 2)).toBe(51)
    expect(() => applyBp(1.5, 100)).toThrow(RangeError)
  })
})

describe('ledger', () => {
  it('splits ฿1,000 of food as the PRD does', () => expect(splitFood(100000, rates)).toEqual({ fee: 15000, affiliate: 4000, agency: 1000, platformNet: 10000, merchantFood: 85000 }))
  it('recomputes shares from ฿800 after a ฿200 refund', () => {
    expect(splitFood(80000, rates)).toMatchObject({ affiliate: 3200, agency: 800 })
    const l = refundLines({ food: 20000, delivery: 0, deposit: 0 }, 100000, rates)
    expect(l.find(x => x.account === 'affiliate_payable')?.amount).toBe(800)
    expect(l.find(x => x.account === 'agency_payable')?.amount).toBe(200)
    expect(balanceOf(l)).toBe(0)
  })
  it('a deposit refund touches no revenue account', () => expect(refundLines({ food: 0, delivery: 0, deposit: 30000 }, 100000, rates).map(l => l.account).sort()).toEqual(['deposit_liability', 'processor_clearing']))
  it('payment plus any sequence of refunds always nets to zero, for awkward amounts', () => {
    for (let food = 1; food < 4000; food += 37) {
      const first = Math.floor(food / 3)
      const lines = [...paymentLines({ food, delivery: 77, deposit: 30000 }, rates), ...(first ? refundLines({ food: first, delivery: 0, deposit: 0 }, food, rates) : []), ...refundLines({ food: food - first, delivery: 77, deposit: 30000 }, food - first, rates)]
      const byAccount = new Map<string, number>()
      for (const l of lines) byAccount.set(l.account, (byAccount.get(l.account) ?? 0) + l.amount)
      expect([...byAccount.values()].every(v => v === 0)).toBe(true)
    }
  })
})

describe('order machine', () => {
  it('walks the happy path and nothing else', () => {
    expect(nextStatus('awaiting_store', 'accept', 'merchant')).toBe('accepted')
    expect(nextStatus('accepted', 'prepare', 'merchant')).toBe('preparing')
    expect(nextStatus('preparing', 'ready', 'merchant')).toBe('ready')
    expect(nextStatus('ready', 'deliver', 'merchant')).toBe('delivered')
    expect(() => nextStatus('awaiting_payment', 'accept', 'merchant')).toThrow()
    expect(() => nextStatus('delivered', 'cancel', 'customer')).toThrow()
    expect(() => nextStatus('accepted', 'cancel', 'customer')).toThrow()
    expect(() => nextStatus('awaiting_store', 'accept', 'customer')).toThrow()
    expect(() => nextStatus('awaiting_store', 'reject', 'merchant', ' ')).toThrow('ระบุเหตุผล')
    expect(allowedActions('delivered', 'merchant')).toEqual([])
  })
})

describe('referral attribution', () => {
  const now = new Date('2026-12-28T09:00:00Z')
  const t = (id: string, hoursAgo: number, x: Partial<Touch> = {}): Touch => ({ clickId: id, kind: 'affiliate', clickedAt: new Date(now.getTime() - hoursAgo * 3_600_000), linkId: 'l', affiliateId: 'aff', linkActive: true, affiliateWorksForMerchant: false, ...x })
  it('uses the last eligible touch inside seven days', () => {
    expect(attribute([t('old', 50), t('new', 2)], 'buyer', now).touch?.clickId).toBe('new')
    expect(attribute([t('edge', 168)], 'buyer', now).channel).toBe('affiliate')
    expect(attribute([t('stale', 169)], 'buyer', now).channel).toBe('marketplace')
    expect(attribute([t('a', 5), t('d', 1, { kind: 'direct', linkId: null, affiliateId: null })], 'buyer', now).channel).toBe('direct')
  })
  it('ignores self-referral, insiders and inactive links', () => {
    expect(attribute([t('self', 1)], 'aff', now).channel).toBe('marketplace')
    expect(attribute([t('in', 1, { affiliateWorksForMerchant: true })], 'buyer', now).channel).toBe('marketplace')
    expect(attribute([t('off', 1, { linkActive: false }), t('ok', 3)], 'buyer', now).touch?.clickId).toBe('ok')
  })
})

describe('time and hashing', () => {
  it('uses Bangkok calendar days', () => {
    expect(bangkokDate(new Date('2026-12-27T17:00:00Z'))).toBe('2026-12-28')
    expect(bangkokAt('2026-12-28', '06:00').toISOString()).toBe('2026-12-27T23:00:00.000Z')
    expect(shiftDate('2026-12-31', 1)).toBe('2027-01-01')
  })
  it('hashes independently of key order but not of values', () => {
    expect(canonical({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe('{"a":[2,{"c":2,"d":1}],"b":1}')
    expect(payloadHash({ a: 1, b: 2 })).toBe(payloadHash({ b: 2, a: 1 }))
    expect(payloadHash({ a: 1 })).not.toBe(payloadHash({ a: 2 }))
  })
})

describe('configuration fails closed', () => {
  const pilot = { APP_MODE: 'pilot', DATABASE_URL: 'postgres://u@db.example/x' }
  it('refuses to start without a mode, on Vercel in demo, or in demo with a remote database', () => {
    expect(() => loadConfig({})).toThrow(AppError)
    expect(() => loadConfig({ APP_MODE: 'live' })).toThrow(AppError)
    expect(() => loadConfig({ APP_MODE: 'demo', VERCEL: '1' })).toThrow(AppError)
    expect(() => loadConfig({ APP_MODE: 'demo', DATABASE_URL: 'postgres://u@db.example/x' })).toThrow(AppError)
  })
  it('ignores real credentials in demo and leaves pilot integrations off until complete', () => {
    expect(loadConfig({ APP_MODE: 'demo', STRIPE_SECRET_KEY: 'sk_live_x', XAI_API_KEY: 'x' })).toMatchObject({ payments: { provider: 'mock', secretKey: null, webhookSecret: DEMO_STRIPE_SECRET }, grok: { provider: 'mock', apiKey: null } })
    expect(loadConfig(pilot)).toMatchObject({ payments: { provider: 'disabled', webhookSecret: null }, line: { provider: 'disabled', opsChannelSecret: null }, grok: { provider: 'disabled' }, cronSecret: null })
    expect(loadConfig({ ...pilot, GROK_PROVIDER: 'xai', XAI_API_KEY: 'x', GROK_MODEL: 'm' }).grok.provider).toBe('disabled')
  })
  it('never accepts a live Stripe key', () => { expect(() => loadConfig({ ...pilot, STRIPE_SECRET_KEY: 'sk_live_abc' })).toThrow(AppError) })
})
