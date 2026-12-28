# Choosing one scheduler

Something must call `/api/jobs/tick` every minute with `Authorization: Bearer CRON_SECRET`. Pick **one**. Two do no damage, because jobs are claimed with row locks and dedupe keys, but failures become hard to trace.

| Option | Choose it when | Watch for |
|---|---|---|
| **Supabase Cron** (`pg_cron` + `pg_net`), recommended | The database is already Supabase | Keep the secret in Vault, not in the job text |
| Vercel Cron | Your plan allows a job every minute | It uses GET and sends `CRON_SECRET` by itself. Plans differ in minimum frequency: check yours |
| A small server's crontab | You already run one | You must notice when it is down |
| n8n | You already operate it for other work | Another system to keep alive; do not make it the only path for payments |

Nothing is scheduled by this repository. No `vercel.json` cron or `cron.schedule` is included, so deploying cannot start one by accident.

In the demo there is no scheduler: the time buttons in the yellow bar run a tick.

## Optional n8n sample

[`n8n/daily-summary.sample.json`](n8n/daily-summary.sample.json) reads the stored morning report and formats it. It is imported **inactive**, and its delivery node is **disabled** and points at `example.invalid`. It does not schedule any TangTao job.

1. n8n → Import from file.
2. Create a Header Auth credential: name `Authorization`, value `Bearer <CRON_SECRET>`. For the local demo that is `Bearer demo-cron-local-only`.
3. Set the URL in “Read stored report”, then run it by hand.

The file was checked as valid JSON and its endpoint is tested. It has not been imported into a running n8n.
