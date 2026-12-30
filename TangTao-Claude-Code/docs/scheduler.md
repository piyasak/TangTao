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

## Supabase Cron, as set up on staging

Run by hand in the SQL editor, with your own address. It is not a migration, so a new project never starts a scheduler by accident.

```sql
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create or replace function app.call_tick() returns bigint language plpgsql set search_path = '' as $$
declare secret text := (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret');
begin
  if coalesce(btrim(secret), '') = '' then return null; end if;
  return net.http_post(url := 'https://YOUR-SITE/api/jobs/tick', headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || btrim(secret)), timeout_milliseconds := 55000);
end $$;
revoke all on function app.call_tick() from public, anon, authenticated, tangtao_app;
select cron.schedule('tangtao-tick', '* 23,0-16 * * *', 'select app.call_tick()');
select cron.schedule('tangtao-cron-cleanup', '30 16 * * *', $$delete from cron.job_run_details where end_time < now() - interval '7 days'$$);
```

- **Secret.** Add `cron_secret` in Vault, with the same value as the app's `CRON_SECRET`. Until then the job runs and calls nothing.
- **Hours.** Times are UTC: this is 06:00 to 23:59 in Bangkok. Render's free sites share 750 hours a month and a call every minute keeps the site awake, so staging rests at night. Work due in between is done at 06:00. A pilot needs a paid site and `* * * * *`.
- **Pause.** `select cron.alter_job((select jobid from cron.job where jobname = 'tangtao-tick'), active := false);`
- **Check.** `select status_code, error_msg, created from net._http_response order by created desc limit 5;`

## Optional n8n sample

[`n8n/daily-summary.sample.json`](n8n/daily-summary.sample.json) reads the stored morning report and formats it. It is imported **inactive**, and its delivery node is **disabled** and points at `example.invalid`. It does not schedule any TangTao job.

1. n8n → Import from file.
2. Create a Header Auth credential: name `Authorization`, value `Bearer <CRON_SECRET>`. For the local demo that is `Bearer demo-cron-local-only`.
3. Set the URL in “Read stored report”, then run it by hand.

The file was checked as valid JSON and its endpoint is tested. It has not been imported into a running n8n.
