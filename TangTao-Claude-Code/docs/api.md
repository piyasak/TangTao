# Endpoints

All JSON. Money is integer satang. Unknown fields are rejected. Browser calls need a session cookie **and** an `Origin` matching the host. Errors: `{ "error": { "code", "message", "detail?" } }`, with a Thai message that is safe to show.

| Status | Codes |
|---|---|
| 400 | `INVALID` |
| 401 | `UNAUTHENTICATED` |
| 403 | `FORBIDDEN`, `STEP_UP_REQUIRED` |
| 404 | `NOT_FOUND`, also returned for someone else's record |
| 409 | `CONFLICT`, `STALE_VERSION`, `PRICE_CHANGED`, `QUOTE_EXPIRED`, `SOLD_OUT`, `NO_STOVE`, `SLOT_CLOSED`, `STORE_CLOSED`, `ILLEGAL_TRANSITION`, `EXPIRED` |
| 429 / 503 | `RATE_LIMITED` / `DISABLED` (integration not configured) |

## Customer

| Method and path | Body | Notes |
|---|---|---|
| POST `/api/quotes` | `branchId, slotId, items[{menuId, qty}], stove, fulfillment` | Returns `quoteId, breakdown, snapshot, expiresAt`. Prices come from the database |
| POST `/api/orders` | `quoteId, contact{name, phone, pin{lat, lng}?, address?, note?}` + `Idempotency-Key` header | Returns `orderId, code, holdUntil`. 409 carries other rounds. Delivery needs a pin or an address; a pin must be inside the store's range |
| POST `/api/orders/[id]/pay` | `{}` | Returns the checkout URL |
| POST `/api/orders/[id]/transition` | `version, action, reason?` | Customer: `cancel`. Store: `accept, prepare, ready, deliver, reject` |
| POST `/api/orders/[id]/dispatch` | `carrier, trackingUrl?` | Store, after accepting and before handing over. `own, lalamove, grab, lineman, skootar, other`. Records the choice; books nothing |
| POST `/api/orders/[id]/issues` | `kind, message` | `food_unsafe` alerts the founder at once |
| POST `/api/orders/[id]/return` | `action` = `schedule{at}` (customer), `receive`, `inspect{condition, notes}`, `clean` (store) | Inspection needs evidence |
| POST `/api/orders/[id]/evidence` | Raw JPEG, PNG or WebP, 5 MB max | Store, during inspection |
| GET `/api/evidence/[id]` | | Only that order's customer, store and founder |
| POST `/api/admin/refunds/[id]` | `totalSatang`, `paymentVersion` | Founder with step-up. Only for the refund the app made after a cancellation; writes the usual proposal and decision |
| POST `/api/near` | `pin{lat, lng}` | Anyone. Kept only in the browser's cookie, rounded to about 100 m, for 7 days or until sign-out |
| GET `/api/menu-photos/[id]` | | Anyone who may see the menu item |
| POST `/api/merchant/[id]/photos` | Raw JPEG, PNG or WebP, 5 MB max → `id, ai` | That store. A new menu item needs its `photoId` |
| POST `/api/merchant/[id]/line` | `action` = `start` (a one-time code and links), `test`, `remove{id}` | That store. 5 phones, code lasts 15 minutes |
| POST `/api/merchant/[id]/ai` | `action` = `text` or `photo`, `kind, name?, description?, photoId?` → `suggestion` or `photo` | That store. Approved stores; a picture uses 20 AI credits; saves no menu |
| GET `/r/[code]`, `/s/[slug]` | | Affiliate link and store direct link; record the visit, then redirect |

## Store and partners

| Method and path | Body |
|---|---|
| POST `/api/merchant/[branchId]/config` | `action` = `profile`, `menu` (`kind` `set` or `addon`; à la carte takes `section`), `slot` (one round), `slots` (`dates[], times[], capacity`; existing rounds are skipped), `stove`, `open`, `submit` |
| POST `/api/agency/followups` | `merchantId, draft, outcome?`. Records only, sends nothing |
| POST `/api/affiliate/links` | `menuId` |

## Founder

⚿ = needs a fresh identity check (`/api/auth/step-up`, valid 5 minutes).

| Method and path | Body |
|---|---|
| POST `/api/ops/chat` | `text, conversationId?` → `summary, evidenceRefs, proposalId` |
| POST `/api/admin/proposals` | `action` = `refund, campaign, store_pause, resolve_dispute`; `payload, reason, ticketId?` |
| POST `/api/approvals/[id]/decision` ⚿ to approve | `decision, version, payloadHash, reason` → `auditId, jobId` |
| POST `/api/admin/tickets/[id]` | `action` = `recheck, resolve, post_missing_deposit` ⚿; `version, reason` |
| POST `/api/admin/merchants/[id]/review` | `decision` = `approve, request_changes`; `version, reason` |
| POST `/api/admin/statements/[id]` ⚿ | `approve` or `record_paid{externalRef}`; `version, reason`. Never moves money |
| POST `/api/admin/commissions` ⚿ | `beneficiaryId, expectedSatang, externalRef, reason`. Never moves money |
| POST `/api/admin/settings` | `stop`, `resume` ⚿, `ai_budget{microUsd}` ⚿, `unpause_store{branchId}` ⚿; `reason` |
| POST `/api/admin/jobs/[id]/replay` | `table` = `jobs` or `outbox`; `reason` |
| POST `/api/admin/reconcile` | `{}` |

## Machines

| Method and path | Authentication |
|---|---|
| POST `/api/webhooks/stripe` | `Stripe-Signature` over the raw body |
| POST `/api/webhooks/line` | `X-Line-Signature` over the raw body |
| GET or POST `/api/jobs/tick` | `Authorization: Bearer CRON_SECRET` |
| GET `/api/reports/daily` | `Authorization: Bearer CRON_SECRET`. Latest stored morning report, no personal data |
| GET `/api/health` | None. `{ok, mode, commit}` |

## Sign-in

POST `/api/auth/line` (`idToken`), `/api/auth/operator` (`email, password`), `/api/auth/step-up` (`secret`, plus `email` in pilot), `/api/auth/logout`. POST `/api/demo` (`login, advance, reset, pay`) answers 404 outside the local demo.
