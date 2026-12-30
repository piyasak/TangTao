# Implementation and evidence

Last checked: 30 December 2026, Node 22.24, Postgres 16, Chromium. **All provider results below are simulated. This is not evidence of production readiness.**

## Status

| Phase (CLAUDE_PROMPT.md) | State |
|---|---|
| 1 Local demo, fixtures, clock, reset | Done |
| 2 Schema, row security, transactions, domain rules | Done; applied to the Supabase project `tangtao-staging` (Postgres 17) on 29 December 2026 |
| 3 Screens C01–F02 | Done |
| 4 LINE, Stripe test, xAI adapters | Written and tested with local fixtures and stubs; **never called a real provider** |
| 5 Founder bot, L1–L4, approvals | Done with the simulated model |
| 6 Jobs, outbox, dead letters, replay, schedule | Done; n8n sample not imported into a real n8n |
| 7 Tests, build, screenshots | Done |

## Commands run

| Command | Result |
|---|---|
| `npm run lint` | Pass |
| `npm run typecheck` | Pass |
| `npm test` (PGlite) | 77 of 77 pass |
| `npm run test:pg` (Postgres 16) | 77 of 77 pass |
| `npm run build` | Pass |
| `playwright test` | 60 tests: 59 in one full run, the last after its test was corrected |
| `npm run demo:reset`, `npm run demo:line` | Pass, by hand; all commands in `docs/line-commands.md` tried |
| Pilot mode on Postgres with no provider keys | `/demo` and demo login 404, webhooks 503, tick 401 without the right secret |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Migrations on Supabase `tangtao-staging` | Stored SQL identical to the repository; row security on 47 of 47 tables; ledger, audit and role checks held in a rolled-back test |
| The app running against Supabase on Render | Founder sign-in works; photo upload not tried |
| LINE on staging | Customer sign-in, founder message and reply worked with real accounts |
| Menu photos, AI help and AI credits | On staging; one real AI picture made, 20 credits taken. **Improving a photo and AI text not tried for real** |
| One card per restaurant, a restaurant page, and a map pin that can be tapped or dragged | On staging |
| Shorter checkout: options folded, people changed in place, the map opens where the customer searched, and an old address far from there is questioned | On staging |
| LINE message to the founder when a cancelled order waits for a refund, and one approval on the case page | Tested locally; **not on staging** |
| LINE alerts and reports as Flex cards with one button (migration 0012) | Tested locally and against LINE's published types; **no card sent through LINE yet** |
| Order page opens with the time, four steps and what happens next; a finished refund has its own message | Tested locally; **not on staging** |
| First screen: grill drawing, starting price from live menus and number of people together; a picture on every set | Tested locally; **not on staging** |
| Phone menu for founder and stores as tabs at the bottom; case rows lined up | Tested locally; **not on staging** |
| Stores grouped by distance on the first page | On staging. Straight-line distance, so roads are longer |
| LINE order alerts to stores | On staging; connecting a real phone worked. **No real order alert yet: payments and the scheduler are off** |
| Grok on staging | Answered a real question with `grok-4.7` and read-only tools; proposals not tried |
| Real Stripe | Sandbox connected on staging, cards only: charge, platform fee, full refund, payment page and signed webhook checked through the API. One order paid and handed over, one cancelled and refunded with its fee, through the screens; stove deposits off |

## Acceptance

| Test | Automated evidence |
|---|---|
| T01 ฿1,026 and ฿181.50 | `domain`, `orders`, browser |
| T02 ฿1,245 and ฿945 | `domain`, `orders`, browser |
| T03 Last stove | 2 and 20 simultaneous buyers in the database; two browsers |
| T04 Webhooks repeated, reordered, late | `orders` |
| T05 Partial refund, deposit once, statement | `domain`, `orders`; slow, failed, retried and replayed refunds in `orders` and `providers` |
| T06 Isolation | Row security on every table (`security`), services, HTTP |
| T07 Injection, expiry, changed balance, replay | `security`; browser approval with PIN |
| T08 AI off or out of budget | `security`, browser |
| T09 Four widths, five roles | Browser: no sideways scroll, 48px targets, axe WCAG 2 A/AA, keyboard, loading, empty, error, offline |
| T10 Delivery to closed return after refresh | `orders`, browser |

Tests: `tests/*.test.ts`, `e2e/*.spec.ts`. Screenshots: `docs/screenshots`.

## Checked against official docs

Reading the LINE, Stripe and xAI pages on 28 December 2026 led to these fixes:

- Retrying a failed refund is a new Stripe request; before, Stripe would have repeated the old failure.
- Our fee goes back only after the customer's refund is confirmed.
- A cancelled refund counts as failed, and a failure reported after success opens a case.
- Jobs replayed after 24 hours cannot refund twice or send the same LINE message twice.
- Reasoning tokens count toward the AI budget, and the xAI address is now `api.grok.com`.

## Decided by the founder

- Every deposit return waits for the founder's approval, even when the store passes the stove (28 December 2026).

## Decisions to confirm

1. The stop switch halts AI and automatic messages, not payments, holds or actions a person already approved.
2. Statements are by the date money was recorded, and exclude the payment processing fee.
3. A daily statement is created only when there is an amount to approve. A mismatch found later puts the store's open statements on hold.
4. “Founder minutes” counts 5-minute periods containing founder activity. It is an estimate.

## Gaps

- The new-order sound works only while the store keeps the page open and awake, and must be turned on each visit. Not tried on a real phone. A message to the store's LINE is not built.
- À la carte items are sold beside a set. An order without a set is refused.
- Riders are booked by the store in the rider company's own app. Nothing is booked, priced or paid from here, and a stove's trip back is not arranged either.
- The map and phone location have not been tried inside the LINE app, and the delivery fee does not change with distance.
- No real provider has been called. Thai Connect, PromptPay refunds and deposits inside a direct charge still need a sandbox test ([constraints](docs/providers.md)).
- The daily AI cap is an estimate for one call at a time: a single very long answer can pass it. Set a limit at xAI as well.
- Creating stores, partners, their logins and payment accounts in pilot is done by SQL; there is no screen.
- Actual processing fees are not imported.
- Approving a campaign records it. Nothing is published or discounted; coupons are P1.
- The staging deploy workflow has not been run against a real host; there is none yet.
- No monitoring, rate limiting at the network edge, load test, backup drill, or automated personal-data deletion.
- Tested in Chromium only, not inside the LINE app or Safari.
- A missing order page shows “not found” but answers HTTP 200, because the page shell is sent first. No data is included.
