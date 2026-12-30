# Provider constraints

Checked on 28 December 2026 against the official pages linked below and Stripe's SDK types (v23.4). No provider account was used. **Verified** below means documented, not proven with your account.

## Stripe

| Topic | Status | What the code does |
|---|---|---|
| Separate charges and transfers in Thailand | Stripe says [not supported](https://support.stripe.com/questions/stripe-thailand-support-for-marketplaces) | Never assumes one payment can be split to several people. Affiliate and agency shares are recorded and paid by you at the bank |
| **Food stores in Thailand** | Stripe lists food among industries it is [unable to support for some connected accounts](https://support.stripe.com/questions/businesses-stripe-cant-support-via-connect-in-thailand), and says this concerns accounts [for whom the platform is responsible for losses](https://support.stripe.com/questions/stripe-thailand-support-for-marketplaces). The same page supports Thai-to-Thai direct charges but marks the application fee “Not applicable”. **Get Stripe's written answer before a pilot** | Test mode only |
| [Direct charges](https://docs.stripe.com/connect/direct-charges) with an application fee | Documented. **Confirm that Stripe will open Connect for your Thai platform and for each type of store account** | Charge sits on the store's account; our fee is taken from it |
| Deposit inside a direct charge | **Unverified.** The store's Stripe account holds the deposit, so it can be paid out before the stove returns | Off unless `DEPOSIT_VIA_STRIPE_VERIFIED=true` |
| Partial refunds | [Documented](https://docs.stripe.com/payments/promptpay), including partial PromptPay refunds. They finish later: Stripe may first email the customer for a bank account number (`requires_action`) | The order shows a refund only after Stripe confirms it. Our fee goes back in a separate job after that, because Stripe's automatic fee refund is proportional to the whole charge while our fee is on food only |
| A refund that fails or is cancelled | [Documented](https://docs.stripe.com/refunds) | Opens a case. Trying again is a new request to Stripe. If Stripe reports a failure after success, a severity 1 case opens and the ledger is not changed |
| Replay more than 24 hours later | Stripe may drop idempotency keys after 24 hours | The adapter looks for its own earlier refund before it creates one |
| Refund when the store's balance is empty | [Documented](https://docs.stripe.com/refunds): card refunds wait for balance, other methods **fail**. The store's balance pays | A failed refund opens a case |
| [PromptPay](https://stripe.com/docs/payments/promptpay?locale=en-GB) | Documented for Thai accounts, ฿10 to ฿999,999.99; off by default | Add it to `STRIPE_PAYMENT_METHODS` after your own test |
| Checkout expiry | Minimum 30 minutes, our hold is 10 | A job closes the session when the hold ends; later money is parked and refunded |
| Method list parameter | `payment_method_types` was [removed](https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions) | Uses `allowed_payment_method_types` |
| Processing fee | Actual fee per payment is **not imported** | Statements say so. Decide who bears it before a pilot |

## LINE

| Topic | Status |
|---|---|
| [Webhook signature](https://developers.line.biz/en/docs/messaging-api/verify-webhook-signature/) on the raw body | Documented; accepted LINE's own webhook test and a real message on staging, 30 December 2026 |
| Push with [`X-Line-Retry-Key`](https://developers.line.biz/en/reference/messaging-api/) | Documented: 409 means already accepted, and the key is forgotten after 24 hours. An attempted message older than 23 hours is therefore cancelled, not resent. A real reply reached the founder on staging. Push is off unless `LINE_PUSH_ENABLED=true` |
| [ID token check](https://developers.line.biz/en/reference/line-login/#verify-id-token) at `/oauth2/v2.1/verify` | Request and response fields match the docs; a real sign-in worked on staging through the Developing channel |
| MINI App channel settings | Each internal channel has its own channel ID and LIFF ID; use both from the same one. The endpoint URL must be `<site>/login`. Scopes `openid` and `profile` are needed: without `openid` LINE returns no ID token |
| MINI App approval for food ordering and payment | **Unverified**; ask LINE Thailand |

Customer and founder use two separate channels, under the same provider so that LINE gives a person the same user ID in both. The webhook URL is `<site>/api/webhooks/line`. The channel secrets of the two channels look alike: with the wrong one, LINE's webhook test fails with 400.

## xAI Grok

| Topic | Status |
|---|---|
| [Function calling](https://docs.grok.com/developers/tools/function-calling) on the Responses API | Documented; the adapter is tested against a stub shaped like that API |
| [Request and response schema](https://docs.grok.com/developers/rest-api-reference/inference/responses) | Compared with the reference; a real question with four tool calls worked on staging with `grok-4.7`, 30 December 2026, for about 0.016 USD. When a call fails, the server log has the reason. The documented address is now `api.grok.com`, so the adapter uses it |
| Daily cap | `max_output_tokens` does not limit reasoning or tool-call tokens. Each call sets aside 8,000 output tokens and is then charged at real usage, or at xAI's reported cost if higher. One unusually long answer can pass the cap; the next call is refused. **Set a spending limit at xAI too** |
| Model and price | Not guessed. You set `GROK_MODEL` and both prices; without prices the daily cap cannot work, so it stays off |
| Data | Requests ask for no storage and carry order codes and totals, never names, phones or addresses. Check xAI's retention terms |

## Supabase

Migrations ran on PGlite and Postgres 16 with a stand-in for Supabase's `auth` and `storage`. They are also applied to a Supabase staging project (Postgres 17), where row security, the append-only ledger and the private photo bucket were checked in the database. Supabase's advisor reports only that five tables have row security and no policy: that is intended, they are server-only. Operator sign-in and private storage are written but untested against the service.
