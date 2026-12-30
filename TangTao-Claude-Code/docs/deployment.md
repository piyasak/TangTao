# Deploy and roll back

Nothing here has been run. Each step needs your decision. This version accepts test payments only; there is no live mode to switch on.

## Before anything else

- [ ] A named person to call in an emergency, and store and deposit terms agreed in writing
- [ ] Thai personal-data duties (PDPA): notice, retention, deletion requests
- [ ] Bookkeeping method, and who bears the processing fee
- [ ] Stripe has confirmed Connect in Thailand for your case ([constraints](providers.md))
- [ ] LINE channels approved: one MINI App, one private Ops account
- [ ] A backup restored successfully at least once

## Sandbox setup

> The project `tangtao-staging` (Singapore) already has steps 1 and the area and rates of step 3. The founder user is linked too, so step 3 only needs stores and partners. The Render service `tangtao-staging` (free plan, Singapore, automatic deploys off) has every non-secret setting. It connects as `tangtao_app`, the restricted login from `0006_app_role.sql`: it cannot delete rows, change tables or switch off the append-only triggers. To give that login a password in another project, run `alter role tangtao_app login password '...'` in the SQL editor and use `tangtao_app.<project ref>` as the user in `DATABASE_URL`. Migrations still need the `postgres` login. A free service sleeps after 15 minutes without traffic. The free plan pauses a project that is not used for a while; resume it in the Supabase dashboard.

1. **Database.** Create a new, empty Supabase project. Apply `supabase/migrations` in order with the Supabase CLI. Do **not** apply `supabase/local/shim.sql` or any demo seed.
   Confirm Row Level Security shows as on for every table, and that the `evidence` bucket is private.
2. **Settings.** Fill in values from `.env.example` in your host's secret settings. Supabase signs its database certificate with its own authority, so also download the certificate in Database settings and put its text in `DATABASE_CA_CERT`. `APP_MODE=pilot`. Leave each provider empty until you reach its step.
3. **First data**, in the SQL editor. Create the operator users in Supabase Auth first, then link them:

   ```sql
   insert into areas (slug, name_th) values ('rangsit', 'รังสิต ปทุมธานี');
   insert into rate_versions (effective_from, direct_bp, marketplace_bp, affiliate_bp, affiliate_share_bp, agency_share_bp)
     values (now(), 300, 1000, 1500, 400, 100);
   with p as (insert into profiles (display_name) values ('Founder') returning id),
        i as (insert into auth_identities (provider, subject, profile_id) select 'supabase', '<auth user id>', id from p)
   insert into memberships (profile_id, role) select id, 'founder' from p;
   ```

   A store needs rows in `merchants`, `branches`, `merchant_payment_accounts` and a `merchant` membership for its branch. Founder LINE is an `auth_identities` row with provider `line_founder`. There is no screen for these yet. Give the area and the branch a `lat` and `lng`; the store can move its own pin under “ตั้งร้านและเมนู”.
4. **Deploy** to a staging address. Check that `/api/health` says `pilot` and that `/demo` is 404.
5. **Stripe test.** Webhook for connected accounts → `/api/webhooks/stripe`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `payment_intent.payment_failed`, `refund.updated`. Pay, refund part, refund all, resend an event, pay after expiry.
6. **LINE**, then **Grok**, one at a time, each with the stop switch tested.
7. **Scheduler.** Exactly [one](scheduler.md). Watch “last tick” for a day.
8. Repeat the cross-store access checks on staging with two real test accounts.

## Automatic checks and staging deploys

`.github/workflows/ci.yml` runs lint, types, all tests (embedded database and Postgres 16), the build and the browser tests on every push. It needs no secrets.

`.github/workflows/deploy-staging.yml` runs only when you press it: GitHub → Actions → “Deploy to staging” → Run workflow. It repeats every check, applies new migrations, asks your host to deploy, then waits until `/api/health` shows the same commit in `pilot` mode and `/demo` is 404. Until the settings below exist it stops at the first step and changes nothing.

In GitHub → Settings → Secrets and variables → Actions, add:

| Name | Kind | Value |
|---|---|---|
| `STAGING_ORIGIN` | Variable | `https://…` address of the staging site |
| `STAGING_DATABASE_URL` | Secret | Supabase **session pooler** string (GitHub's machines cannot use the IPv6-only direct address) |
| `STAGING_DEPLOY_HOOK_URL` | Secret | Deploy hook for `main` from your host (Vercel and Render both offer one). Anyone with it can start a deploy |

On the host, set the root folder to `TangTao-Claude-Code`, add the settings from `.env.example`, and **turn off automatic deploys** so only this button deploys. A host other than Vercel or Render must also set `APP_COMMIT` to the deployed commit.

There is no production workflow. The app accepts test payments only, and production needs its own decision.

## Release

1. CI is green on `main`.
2. Back up the database.
3. Apply new migrations. Keep them additive: add first, remove one release later, so the previous version still runs.
4. Deploy, check health, place one test order, reconcile.

For staging, “Deploy to staging” does steps 1, 3 and the first half of 4. The backup is always yours.

## Roll back

1. **Stop the bleeding.** Stop switch for AI and messages. Set `PAYMENTS_PROVIDER` empty to stop new payments. Existing orders stay visible.
   Webhooks are still recorded while `STRIPE_WEBHOOK_SECRET` is set, but approved refunds fail and go to the dead-letter list until you set it back.
2. **Code.** Redeploy the previous build. Migrations stay in place.
3. **Data.** Do not edit the ledger; it refuses. Correct with new entries through cases. Restore a backup only for corruption, and then resend provider events since the backup: duplicates are ignored.
4. Run reconciliation. Do not approve statements until it is clean.
5. Write down what happened and which jobs were replayed.
