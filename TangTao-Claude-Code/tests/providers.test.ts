import type Stripe from 'stripe'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Config } from '@/server/config'
import { clock, type Db } from '@/server/db'
import * as line from '@/server/adapters/line'
import { methodsFor } from '@/domain/pricing'
import { stripeProvider } from '@/server/adapters/payments'
import { P } from '@/server/demo/fixtures'
import { runWorker } from '@/server/services/jobs'
import { testDb } from './helpers'

/** Stands in for Stripe and keeps what was created. No network and no key. */
function fakeStripe() {
  const refunds: { id: string; status: string; metadata: Record<string, string> }[] = []
  const feeRefunds: { metadata: Record<string, string>; amount: number }[] = []
  const create = vi.fn(async (p: { metadata: Record<string, string> }, _o: { stripeAccount: string; idempotencyKey: string }) => { void _o; const r = { id: `re_${refunds.length + 1}`, status: 'pending', metadata: p.metadata }; refunds.push(r); return r })
  const client = {
    refunds: { list: async () => ({ data: refunds }), create },
    paymentIntents: { retrieve: async () => ({ latest_charge: { application_fee: 'fee_1' } }) },
    applicationFees: { listRefunds: async () => ({ data: feeRefunds }), createRefund: async (_: string, p: { metadata: Record<string, string>; amount: number }) => { feeRefunds.push(p) } },
  }
  return { refunds, feeRefunds, create, provider: stripeProvider({} as Config['payments'], client as unknown as Stripe) }
}

it('offers PromptPay and card together, and leaves PromptPay out when the total is outside its limits', async () => {
  const create = vi.fn(async (p: { allowed_payment_method_types: string[] }, _o: object) => { void p; void _o; return { id: 'cs_1', url: 'https://checkout.stripe.com/c/1' } })
  const p = stripeProvider({ methods: ['promptpay', 'card'] } as unknown as Config['payments'], { checkout: { sessions: { create } } } as unknown as Stripe)
  const r = { paymentId: 'p1', orderId: 'o1', orderCode: 'TT1', applicationFeeSatang: 100, accountId: 'acct_1', returnUrl: 'https://x/orders/o1', attempt: 1 }
  await p.createCheckout({ ...r, amountSatang: 59900 }); await p.createCheckout({ ...r, amountSatang: 999 })
  expect(create.mock.calls.map(c => c[0].allowed_payment_method_types)).toEqual([['promptpay', 'card'], ['card']])
  expect(methodsFor(['promptpay'], 1000)).toEqual(['promptpay'])
})

describe('Stripe adapter, replayed after the idempotency key has expired', () => {
  const r = { refundId: 'r1', providerRef: 'pi_1', accountId: 'acct_1', amountSatang: 10000, attempt: 1 }
  it('finds the refund it already made, and makes a new one only after a failure', async () => {
    const s = fakeStripe()
    expect(await s.provider.refund(r)).toEqual({ ref: 're_1', status: 'pending' })
    expect(await s.provider.refund(r)).toEqual({ ref: 're_1', status: 'pending' })
    expect(s.create).toHaveBeenCalledTimes(1)
    s.refunds[0]!.status = 'failed'
    expect((await s.provider.refund({ ...r, attempt: 2 })).ref).toBe('re_2')
    expect(s.create.mock.calls.map(c => c[1])).toEqual([1, 2].map(n => ({ stripeAccount: 'acct_1', idempotencyKey: `refund:r1:${n}` })))
  })
  it('gives the fee back once', async () => {
    const s = fakeStripe()
    for (let i = 0; i < 2; i++) await s.provider.refundFee({ refundId: 'r1', providerRef: 'pi_1', accountId: 'acct_1', amountSatang: 1000 })
    expect(s.feeRefunds).toEqual([{ amount: 1000, metadata: { refund_id: 'r1' } }])
  })
})

describe('LINE push', () => {
  let db: Db
  beforeAll(async () => { db = await testDb() })
  afterAll(() => db.close())
  it('does not resend an attempted message once LINE has forgotten its retry key', async () => {
    const push = vi.spyOn(line, 'pushLine').mockResolvedValue('sent')
    await db.exec('delete from outbox; delete from jobs')
    await db.tx(async tx => {
      const now = await clock(tx)
      await tx.q(`insert into auth_identities (provider, subject, profile_id) values ('line_founder','U-test',$1) on conflict do nothing`, [P.founder])
      for (const [key, hours, replays] of [['old', 30, 1], ['recent', 2, 1]] as const)
        await tx.q(`insert into outbox (channel, recipient_id, template, body, automated, dedupe_key, run_at, created_at, replays) select 'line_founder',$1,'test',$2::text,false,$2::text,$3,$4,$5`, [P.founder, key, now, new Date(now.getTime() - hours * 3_600_000), replays])
    })
    await runWorker(db)
    expect(await db.tx(tx => tx.q('select dedupe_key, status from outbox order by dedupe_key'))).toEqual([{ dedupe_key: 'old', status: 'cancelled' }, { dedupe_key: 'recent', status: 'sent' }])
    expect(push).toHaveBeenCalledTimes(1)
    push.mockRestore()
  })
})
