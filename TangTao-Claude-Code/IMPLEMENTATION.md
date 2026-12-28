# Implementation and evidence

Last checked: 28 December 2026, Node 22.24, Postgres 16, Chromium. **All provider results below are simulated. This is not evidence of production readiness.**

## Status

| Phase (CLAUDE_PROMPT.md) | State |
|---|---|
| 1 Local demo, fixtures, clock, reset | Done |
| 2 Schema, row security, transactions, domain rules | Done; not yet run on a Supabase project |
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
| `npm test` (PGlite) | 61 of 61 pass |
| `npm run test:pg` (Postgres 16) | 61 of 61 pass |
| `npm run build` | Pass |
| `playwright test` | 48 of 48 pass |
| `npm run demo:reset`, `npm run demo:line` | Pass, by hand; all commands in `docs/line-commands.md` tried |
| Pilot mode on Postgres with no provider keys | `/demo` and demo login 404, webhooks 503, tick 401 without the right secret |
| `npm audit --omit=dev` | 0 vulnerabilities |
| Real LINE, Stripe, xAI, Supabase | **Blocked**: no credentials; not attempted |

## Acceptance

| Test | Automated evidence |
|---|---|
| T01 ฿1,026 and ฿181.50 | `domain`, `orders`, browser |
| T02 ฿1,245 and ฿945 | `domain`, `orders`, browser |
| T03 Last stove | 2 and 20 simultaneous buyers in the database; two browsers |
| T04 Webhooks repeated, reordered, late | `orders` |
| T05 Partial refund, deposit once, statement | `domain`, `orders` |
| T06 Isolation | Row security on every table (`security`), services, HTTP |
| T07 Injection, expiry, changed balance, replay | `security`; browser approval with PIN |
| T08 AI off or out of budget | `security`, browser |
| T09 Four widths, five roles | Browser: no sideways scroll, 48px targets, axe WCAG 2 A/AA, keyboard, loading, empty, error, offline |
| T10 Delivery to closed return after refresh | `orders`, browser |

Tests: `tests/*.test.ts`, `e2e/*.spec.ts`. Screenshots: `docs/screenshots`.

## Decisions to confirm

1. A deposit is returned automatically once the store passes the stove with photo evidence. Damage always goes to the founder.
2. The stop switch halts AI and automatic messages, not payments, holds or actions a person already approved.
3. Statements are by the date money was recorded, and exclude the payment processing fee.
4. A daily statement is created only when there is an amount to approve. A mismatch found later puts the store's open statements on hold.
5. “Founder minutes” counts 5-minute periods containing founder activity. It is an estimate.

## Gaps

- No real provider has been called. Thai Connect, PromptPay refunds and deposits inside a direct charge are unproven ([constraints](docs/providers.md)).
- LINE's token endpoint and xAI's raw response schema were not re-read in the official docs.
- Creating stores, partners, their logins and payment accounts in pilot is done by SQL; there is no screen.
- Actual processing fees are not imported.
- Approving a campaign records it. Nothing is published or discounted; coupons are P1.
- No CI, monitoring, rate limiting at the network edge, load test, backup drill, or automated personal-data deletion.
- Tested in Chromium only, not inside the LINE app or Safari.
- A missing order page shows “not found” but answers HTTP 200, because the page shell is sent first. No data is included.
