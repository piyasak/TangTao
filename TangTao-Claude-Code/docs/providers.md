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
| [PromptPay](https://stripe.com/docs/payments/promptpay?locale=en-GB) | Documented for Thai accounts, ฿10 to ฿999,999.99; our sandbox store account accepted it on 1 January 2027. Scanning a paid QR again can charge the customer twice, and Stripe asks for an email because it may need it for a refund | `STRIPE_PAYMENT_METHODS=promptpay,card`. Left out for totals outside the limits. **Real stores need Stripe to approve PromptPay for each account** |
| Checkout expiry | Minimum 30 minutes, our hold is 10 | A job closes the session when the hold ends; later money is parked and refunded |
| Method list parameter | `payment_method_types` was [removed](https://docs.stripe.com/changelog/endive/2026-09-30/remove-payment-method-types-checkout-sessions) | Uses `allowed_payment_method_types` |
| Processing fee | Actual fee per payment is **not imported** | Statements say so. Decide who bears it before a pilot |

## LINE

| Topic | Status |
|---|---|
| [Webhook signature](https://developers.line.biz/en/docs/messaging-api/verify-webhook-signature/) on the raw body | Documented; accepted LINE's own webhook test and a real message on staging, 30 December 2026 |
| Push with [`X-Line-Retry-Key`](https://developers.line.biz/en/reference/messaging-api/) | Documented: 409 means already accepted, and the key is forgotten after 24 hours. An attempted message older than 23 hours is therefore cancelled, not resent. A real reply reached the founder on staging. Push is off unless `LINE_PUSH_ENABLED=true` |
| Order alerts to stores | Connecting a phone worked on staging, 30 December 2026. **A real order alert has not been sent**, because payments are off there. They use the Ops account, off unless `LINE_STORE_ALERTS_ENABLED=true` and `LINE_PUSH_ENABLED=true`. [The link that opens a chat with the code already typed](https://developers.line.biz/en/docs/messaging-api/using-line-url-scheme/) works on phones only. LINE answers 200 even if the person blocked the account, so a blocked phone is taken off when LINE's `unfollow` event arrives |
| [Flex cards](https://developers.line.biz/en/docs/messaging-api/using-flex-messages/) | Alerts and reports go out as one card with one button that opens the app; `outbox.card` holds the facts and `src/domain/line-card.ts` the layout. If LINE answers 400 the plain text is sent instead. Replies from Grok stay plain text. **No card has been sent through LINE yet** | Text version of every message |
| Monthly allowance | Every phone that gets an alert uses one message, and the founder's own reports and replies share the same allowance. When it runs out LINE answers 429, the message is retried, then opens a case. **Check your plan's number before a pilot** |
| [ID token check](https://developers.line.biz/en/reference/line-login/#verify-id-token) at `/oauth2/v2.1/verify` | Request and response fields match the docs; a real sign-in worked on staging through the Developing channel |
| ID token lifetime | LIFF keeps returning the token from the first sign-in after it has expired, and LINE's verify endpoint then refuses it (seen on staging, 30 December 2026). `src/lib/line-sign-in.ts` checks `exp`, signs out and in again once. **The new path has not been tried with real LINE** | Sign in from a private tab |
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

### AI help for menus

| Topic | Status |
|---|---|
| [Making](https://docs.grok.com/developers/model-capabilities/images/generation) and [editing](https://docs.grok.com/developers/model-capabilities/images/editing) pictures | Written from the documentation and tested against a stub. Making a picture worked on staging with `grok-imagine-image-2.0`, 30 December 2026. **Improving a photo has not been tried for real** |
| Settings | `GROK_IMAGE_MODEL` and `XAI_IMAGE_USD` (price of one picture). Without both, AI makes no pictures; writing still works |
| Cost | The listed price was 0.04 USD a picture for `grok-imagine-image-2.0` in December 2026. xAI does not publish the price of the picture you send in, so improving a photo is counted as two. A refused request can cost 0.05 USD |
| Limits | A store gets 100 AI credits once, when it is approved: 20 for a picture, so 5 pictures, returned when no usable answer came. Text uses no credits and also needs an approved store. Also 30 texts and 10 pictures a store each day, and all stores together at most half the day's AI budget |
| Data | The dish's name and description, with phone numbers removed, and the store's dish photo without its hidden place and phone details |
| Honesty | Customers see a label on every picture that AI made or improved. The store cannot remove it, except by using another photo |

## Supabase

Migrations ran on PGlite and Postgres 16 with a stand-in for Supabase's `auth` and `storage`. They are also applied to a Supabase staging project (Postgres 17), where row security, the append-only ledger and the private photo bucket were checked in the database. Supabase's advisor reports only that a few tables have row security and no policy: that is intended, they are server-only. Operator sign-in and private storage are written but untested against the service.

## Map

| Topic | Status | What the app does |
|---|---|---|
| [OpenFreeMap](https://openfreemap.org) | Free, commercial use allowed, no key. One operator, **no uptime promise** | Draws the map. If it cannot load, the customer writes the address instead |
| Privacy | The map service sees which area is on screen and the visitor's IP address, not the name, phone or order | Say so in the privacy notice before a pilot |
| Phone's location | Asked only after a tap on “ใช้ตำแหน่งของฉันตอนนี้”. **Not tried inside the LINE app** | Moving the map by hand always works |
| Phone number from LINE | LINE's Quick-fill needs a verified MINI App, is applied for in Japanese and [supports Japanese only](https://developers.line.biz/en/docs/line-mini-app/quick-fill/overview/) | Typed once, then remembered from the customer's own last order |

## Delivery

The store books and pays the rider in that company's app; TangTao records who carries the order and shows the tracking link. The customer pays the store's fixed fee, so the store keeps or bears the difference.

| Service | Link today | Automatic booking later |
|---|---|---|
| Store's own rider | Google Maps directions to the pin | Not needed |
| Lalamove | [Documented links](https://developers.lalamove.com/web-app/) carry pickup and drop-off as text. **Whether it accepts a map point as text is untested** | [API with a Thai market](https://developers.lalamove.com/): quote, order, webhooks, test environment. Needs a business account |
| GrabExpress | Service page | [API by commercial agreement](https://developer.grab.com/products/express-api). Grab's help pages mention 50 to 100 deliveries a day in other countries; ask for Thailand |
| LINE MAN Messenger | Service page | No public API found |
| SKOOTAR | Website | [Offers an API](https://www.skootar.com/en/faq) for high volume; Greater Bangkok and Chonburi |

A tracking link must be `https` and belong to the chosen company. The accepted domains are the companies' main ones; check them against a real booking.

## Whole sets

A store prices a set per person or as one whole set (`menus.price_per`, migration 0013). A whole set costs the same however many people eat it: the customer picks how many sets, `orders.sets` is filled and `orders.diners` is empty. Migration 0013 must be applied **before** the code that needs it.

## 3D table

`/table` shows a set as a 3D table (three.js, no outside service). Each set in the shop links to it and passes on people, delivery or pickup, stove and time; search engines are asked to skip it. Meat is drawn from the set's real grams (one slice = 25 g); vegetables, bowls and stoves are illustrations and labelled so. The 3D code is downloaded only on that page, about 140 KB compressed. Without WebGL the page shows a drawing and ordering still works. It ran smoothly on an iPhone (31 December 2026). **An older Android has not been tried**: check speed and battery there before a pilot.
