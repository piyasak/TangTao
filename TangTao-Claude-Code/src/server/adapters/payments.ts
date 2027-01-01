import Stripe from 'stripe'
import { AppError } from '@/domain/errors'
import { methodsFor } from '@/domain/pricing'
import { type Config, config } from '../config'

export interface CheckoutRequest { paymentId: string; orderId: string; orderCode: string; amountSatang: number; applicationFeeSatang: number; accountId: string; returnUrl: string; attempt: number }
export interface RefundRequest { refundId: string; providerRef: string; accountId: string; amountSatang: number; attempt: number }
export interface FeeRefundRequest { refundId: string; providerRef: string; accountId: string; amountSatang: number }
export interface PaymentProvider {
  name: string
  createCheckout(r: CheckoutRequest): Promise<{ url: string; ref: string }>
  expireCheckout(ref: string, accountId: string): Promise<void>
  refund(r: RefundRequest): Promise<{ ref: string; status: 'succeeded' | 'pending' | 'failed' }>
  /** Gives back our share of the fee. Only called once the customer's refund is confirmed. */
  refundFee(r: FeeRefundRequest): Promise<void>
  /** What the provider itself believes, for reconciliation. Null when there is nothing external to compare. */
  lookup(providerRef: string, accountId: string): Promise<{ receivedSatang: number; refundedSatang: number } | null>
}

const mock: PaymentProvider = {
  name: 'mock',
  createCheckout: async r => ({ url: `/pay/demo/${r.orderId}`, ref: `cs_mock_${r.paymentId}` }),
  expireCheckout: async () => {},
  refund: async r => ({ ref: `re_mock_${r.refundId}_${r.attempt}`, status: 'succeeded' }),
  refundFee: async () => {},
  lookup: async () => null,
}

/**
 * Stripe Connect direct charges, test keys only. The charge lives on the store's account and the platform
 * takes application_fee_amount. Stripe does not support separate charges and transfers in Thailand, so
 * affiliate and agency shares are recorded in our ledger and paid outside the system.
 */
export function stripeProvider(c: Config['payments'], stripe = new Stripe(c.secretKey!, { maxNetworkRetries: 2, timeout: 15_000 })): PaymentProvider {
  return {
    name: 'stripe_test',
    async createCheckout(r) {
      const metadata = { payment_id: r.paymentId, order_id: r.orderId }
      const s = await stripe.checkout.sessions.create({
        mode: 'payment', allowed_payment_method_types: methodsFor(c.methods, r.amountSatang) as Stripe.Checkout.SessionCreateParams['allowed_payment_method_types'],
        line_items: [{ quantity: 1, price_data: { currency: 'thb', unit_amount: r.amountSatang, product_data: { name: `TangTao ${r.orderCode}` } } }],
        payment_intent_data: { application_fee_amount: r.applicationFeeSatang, metadata }, metadata,
        // Stripe's minimum is 30 minutes, longer than our 10-minute hold, so the expiry job also closes the session.
        expires_at: Math.floor(Date.now() / 1000) + 31 * 60, success_url: `${r.returnUrl}?from=payment`, cancel_url: r.returnUrl,
      }, { stripeAccount: r.accountId, idempotencyKey: `checkout:${r.paymentId}:${r.attempt}` })
      if (!s.url) throw new Error('checkout session has no url')
      return { url: s.url, ref: s.id }
    },
    async expireCheckout(ref, accountId) {
      const s = await stripe.checkout.sessions.retrieve(ref, {}, { stripeAccount: accountId })
      if (s.status === 'open') await stripe.checkout.sessions.expire(ref, {}, { stripeAccount: accountId })
    },
    async refund(r) {
      // Stripe may forget an idempotency key after 24 hours. An unfinished job replayed later must find its own refund, not make a second one.
      const made = await stripe.refunds.list({ payment_intent: r.providerRef, limit: 100 }, { stripeAccount: r.accountId })
      const refund = made.data.find(x => x.metadata?.refund_id === r.refundId && x.status !== 'failed' && x.status !== 'canceled') ?? await stripe.refunds.create({ payment_intent: r.providerRef, amount: r.amountSatang, refund_application_fee: false, metadata: { refund_id: r.refundId } }, { stripeAccount: r.accountId, idempotencyKey: `refund:${r.refundId}:${r.attempt}` })
      return { ref: refund.id, status: refund.status === 'succeeded' ? 'succeeded' : refund.status === 'failed' || refund.status === 'canceled' ? 'failed' : 'pending' }
    },
    async refundFee(r) {
      // Stripe's automatic fee refund is proportional to the whole charge, including delivery and deposit. Ours depends on food only.
      const pi = await stripe.paymentIntents.retrieve(r.providerRef, { expand: ['latest_charge'] }, { stripeAccount: r.accountId })
      const fee = (pi.latest_charge as Stripe.Charge | null)?.application_fee
      const feeId = typeof fee === 'string' ? fee : fee?.id
      if (!feeId) throw new Error('application fee not found on charge')
      // A job replayed days later is past Stripe's idempotency window, so look before giving money back.
      const done = await stripe.applicationFees.listRefunds(feeId, { limit: 100 })
      if (done.data.some(x => x.metadata?.refund_id === r.refundId)) return
      await stripe.applicationFees.createRefund(feeId, { amount: r.amountSatang, metadata: { refund_id: r.refundId } }, { idempotencyKey: `fee-refund:${r.refundId}` })
    },
    async lookup(ref, accountId) {
      const pi = await stripe.paymentIntents.retrieve(ref, { expand: ['latest_charge'] }, { stripeAccount: accountId })
      return { receivedSatang: pi.amount_received, refundedSatang: (pi.latest_charge as Stripe.Charge | null)?.amount_refunded ?? 0 }
    },
  }
}

export function paymentProvider(): PaymentProvider {
  const c = config().payments
  if (c.provider === 'mock') return mock
  if (c.provider === 'stripe_test') return stripeProvider(c)
  throw new AppError('DISABLED', 'ยังไม่เปิดระบบรับชำระเงิน')
}

/** Only the fields we act on. Raw provider payloads carry customer details we do not want to keep. */
export interface PaymentEvent {
  id: string; type: string; account: string | null; livemode: boolean
  object: { id: string; paymentIntent: string | null; amount: number | null; currency: string | null; status: string | null; paymentStatus: string | null; paymentId: string | null; refundId: string | null }
}

const verifier = new Stripe('sk_test_signature_verification_only')
export function verifyPaymentEvent(rawBody: string, signature: string | null): PaymentEvent {
  const secret = config().payments.webhookSecret
  if (!secret) throw new AppError('DISABLED', 'webhook not configured')
  let e: Stripe.Event
  try { e = verifier.webhooks.constructEvent(rawBody, signature ?? '', secret) } catch { throw new AppError('INVALID', 'invalid signature') }
  const o = e.data.object as unknown as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  const meta = (o.metadata ?? {}) as Record<string, unknown>
  const isPi = str(o.object) === 'payment_intent'
  return {
    id: e.id, type: e.type, account: e.account ?? null, livemode: e.livemode,
    object: {
      id: String(o.id), paymentIntent: isPi ? String(o.id) : str(o.payment_intent), currency: str(o.currency), status: str(o.status), paymentStatus: str(o.payment_status),
      amount: typeof o.amount_total === 'number' ? o.amount_total : typeof o.amount === 'number' ? o.amount : null, paymentId: str(meta.payment_id), refundId: str(meta.refund_id),
    },
  }
}

/** Local fixtures use Stripe's real signature scheme, so the demo exercises the production webhook path. */
export function signFixture(event: Record<string, unknown>): { body: string; signature: string } {
  const c = config()
  if (c.mode !== 'demo') throw new AppError('DISABLED', 'fixtures are demo only')
  const body = JSON.stringify(event)
  return { body, signature: verifier.webhooks.generateTestHeaderString({ payload: body, secret: c.payments.webhookSecret! }) }
}
export function checkoutFixture(p: { paymentId: string; amount: number; account: string; eventId: string; type: 'checkout.session.completed' | 'payment_intent.payment_failed' }) {
  const metadata = { payment_id: p.paymentId }
  const object = p.type === 'checkout.session.completed'
    ? { id: `cs_mock_${p.paymentId}`, object: 'checkout.session', payment_intent: `pi_mock_${p.paymentId}`, amount_total: p.amount, currency: 'thb', payment_status: 'paid', status: 'complete', metadata }
    : { id: `pi_mock_${p.paymentId}`, object: 'payment_intent', amount: p.amount, currency: 'thb', status: 'requires_payment_method', metadata }
  return { id: p.eventId, object: 'event', type: p.type, account: p.account, livemode: false, created: 0, data: { object } }
}
