# Provider constraints

Checked in December 2026 through search results, Stripe's own SDK types (v23.4) and nothing else. No provider account was used. **Verified** below means documented, not proven with your account.

## Stripe

| Topic | Status | What the code does |
|---|---|---|
| Separate charges and transfers in Thailand | Stripe says [not supported](https://support.stripe.com/questions/stripe-thailand-support-for-marketplaces) | Never assumes one payment can be split to several people. Affiliate and agency shares are recorded and paid by you at the bank |
| [Direct charges](https://docs.stripe.com/connect/direct-charges) with an application fee | Documented. **Confirm that Stripe will open Connect for your Thai platform and for each type of store account** | Charge sits on the store's account; our fee is taken from it |
| Deposit inside a direct charge | **Unverified.** The store's Stripe account holds the deposit, so it can be paid out before the stove returns | Off unless `DEPOSIT_VIA_STRIPE_VERIFIED=true` |
| Partial refunds | Documented for cards. **PromptPay refund rules for a Thai connected account are unverified** | Refund and fee refund are separate, because Stripe's automatic fee refund is proportional to the whole charge while our fee is on food only |
| Refund when the store's balance is empty | **Unverified** for Thailand | A failed refund goes to the dead-letter list and opens a case |
| [PromptPay](https://stripe.com/docs/payments/promptpay?locale=en-GB) | Documented; off by default | Add it to `STRIPE_PAYMENT_METHODS` after your own test |
| Checkout expiry | Minimum 30 minutes, our hold is 10 | A job closes the session when the hold ends; later money is parked and refunded |
| Method list parameter | `payment_method_types` was [removed](https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions) | Uses `allowed_payment_method_types` |
| Processing fee | Actual fee per payment is **not imported** | Statements say so. Decide who bears it before a pilot |

## LINE

| Topic | Status |
|---|---|
| [Webhook signature](https://developers.line.biz/en/docs/messaging-api/verify-webhook-signature/) on the raw body | Documented; tested with local signatures |
| Push with `X-Line-Retry-Key` | Documented; not sent for real. Push is off unless `LINE_PUSH_ENABLED=true` |
| ID token check at `/oauth2/v2.1/verify` | Written from prior knowledge, **not re-read in the official docs** |
| MINI App approval for food ordering and payment | **Unverified**; ask LINE Thailand |

Customer and founder use two separate channels.

## xAI Grok

| Topic | Status |
|---|---|
| [Function calling](https://docs.x.ai/docs/guides/function-calling) on the Responses API | Documented; the adapter is tested against a stub shaped like that API |
| Exact response schema | **Not compared with the raw reference** |
| Model and price | Not guessed. You set `GROK_MODEL` and both prices; without prices the daily cap cannot work, so it stays off |
| Data | Requests ask for no storage and carry order codes and totals, never names, phones or addresses. Check xAI's retention terms |

## Supabase

Migrations ran on PGlite and Postgres 16 with a stand-in for Supabase's `auth` and `storage`. They have **not** been run on a Supabase project. Operator sign-in and private storage are written but untested against the service.
