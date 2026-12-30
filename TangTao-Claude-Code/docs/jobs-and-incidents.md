# Jobs, replay and incidents

## How jobs run

One scheduler calls `/api/jobs/tick` every minute. Each tick applies time rules (hold expiry, late-store steps, overdue stoves, commission maturity, proposal expiry), queues the day's scheduled work, then runs the queue. Webhooks and dashboard actions also run the queue straight away, so the tick is the safety net.

| Bangkok time | Job |
|---|---|
| 06:00 | Reconcile every payment against the ledger (and Stripe, when connected) |
| 07:00 | Morning report for yesterday |
| 10:00 and 18:00 | Remind the founder on LINE about deposits that have waited 2 hours or more. One message lists them all; none is sent if nothing is waiting. A round missed by more than 2 hours is skipped, so nothing arrives at night |
| 22:30 | Close store statements |

A store that connected LINE gets one message when an order is paid and one more after 5 minutes without an answer. Both are dropped if the order has moved on, and both stop with the automatic-message switch. The first is sent with the payment; the second needs the scheduler.

After downtime the next tick catches up on the last 7 days, once per job per scheduled time. A failure retries after 1, 5 and 15 minutes. The fourth failure makes it dead and opens a case.

## Replaying a dead job

1. Open `/admin/jobs` and read the error under “ล้มเหลวถาวร”.
2. Fix the cause first: a missing setting, a provider outage, a wrong account.
3. Press “ทำซ้ำ” and give a reason. The attempt counter restarts, the case closes, and the replay is audited.

Replays are safe because every effect has its own key: `evt_…` per provider event, `refund:<id>` at Stripe, one journal entry per payment or refund, one message per dedupe key. A payment taken twice at the provider is a different payment and shows up as a mismatch.

## Incidents

| Sign | Do this |
|---|---|
| **Unsafe food** case | Call the customer and the store (numbers are on the case). Propose pausing the store from `/admin/stores`. Then deal with the refund |
| **ยอดไม่ตรงกัน** | Leave the funds held. Compare the case's payment, refund and ledger lines with the Stripe dashboard. If the gap is exactly an unrecorded deposit, use “บันทึกมัดจำที่ตกหล่น”. Otherwise keep the case open; never edit the ledger |
| Money arrived after the hold expired | The order stays cancelled and the stove stays with the new customer. Approve the refund on the case |
| Store not answering | Case opens at 10 minutes. Call. If they cannot take it, have them reject with a reason, which opens a full refund request |
| Grok wrong, slow or expensive | Press stop. Stores, payments and fixed reports continue |
| `last tick` on `/admin/jobs` is old | The scheduler is down. Call the tick by hand (below), then repair the scheduler |
| Webhooks failing with 400 | The signing secret does not match. Correct it, then resend the events from the provider's dashboard; duplicates are ignored |
| Key leaked | Revoke it at the provider first, then replace the setting and redeploy. Empty means off |
| Suspected account misuse | Revoke the sessions (below), then read `/admin/audit` |

Run the tick by hand:

```bash
curl -fsS -X POST "$APP_ORIGIN/api/jobs/tick" -H "Authorization: Bearer $CRON_SECRET"
```

Revoke every session of one person, in the SQL editor:

```sql
update app_sessions set revoked_at = now() where profile_id = '<profile id>' and revoked_at is null;
```

The store's phone number is on every order and case page, so the business can run by phone if the AI or LINE is down.
