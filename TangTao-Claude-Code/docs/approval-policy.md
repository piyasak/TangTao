# Approval policy

| Level | Who can start it | Examples | What the server enforces |
|---|---|---|---|
| L1 read | Founder through Grok | Yesterday's summary, late orders, payment exceptions, partner results, system health | Fixed queries, capped rows and dates, no names, phones or addresses reach the model |
| L2 by rule | Founder through Grok | Open a case, remind late stores, draft a campaign | Fixed templates and recipients taken from live data; one reminder per order and step; drafts are never published |
| L3 propose | Founder through Grok or the dashboard | Refund, campaign, pause a store, split a disputed deposit | Creates a proposal only |
| L4 founder only | Founder, in the dashboard | Transfers, bank details, roles, resuming after a stop | **No tool exists for the model to call** |

## What makes an approval valid

All of these are checked when the button is pressed, and the money checks again when the job runs:

1. The approver is the founder the proposal was addressed to, signed in to the web dashboard.
2. Identity was confirmed within the last 5 minutes.
3. The version and SHA-256 hash of the exact payload match what was on screen.
4. It is less than 15 minutes old and has not been used.
5. The target has not changed. If a balance moved, the proposal fails and must be raised again.

Typing “อนุมัติ” in the chat or LINE does nothing except explain this. Text inside menu names, notes or messages is data, never instruction.

## What happens without an approval

These follow fixed rules and are written to the audit log:

- Releasing a hold after 10 minutes; reminders at 3 and 5 minutes; a case at 10.
- Reversing commissions in proportion to a refund.

**Every deposit return needs the founder's approval** (founder's decision, 28 December 2026). When a store passes a stove with photo evidence, the system opens a “รออนุมัติคืนมัดจำ” case with the photos and the exact amount. Nothing is returned until it is approved with the PIN, and the case cannot be closed without returning the deposit. After 2 hours it also shows as a notice on `/admin` and in the 10:00 and 18:00 LINE reminder. The stop switch silences the LINE reminder, not the notice. A reminder never approves anything.

A damaged stove never results in an automatic deduction. The deposit stays held until the founder decides the split.

## Stop switch

`/admin/grok` → “หยุด AI และข้อความอัตโนมัติ”. Takes effect at once and cancels automatic messages still in the queue. It does **not** stop payments, webhooks, hold expiry, or anything a person already approved. Fixed reports still work. Resuming needs the identity check.

## Refund after a cancellation

When a paid order is cancelled, or money arrives after the hold ended, the app works out the full refund and sends the founder one LINE message with a link. The case page then takes one approval instead of two pages. It still needs step-up, is bound to the amount and payment version shown, and writes the same proposal, decision and audit rows. Other refunds and stove deposits keep the two-page route. Grok cannot use this.
