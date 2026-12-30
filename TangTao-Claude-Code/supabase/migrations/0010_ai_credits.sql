-- Credits a store spends on the AI helper. They are not money: no price, no payout, no link to the ledger.
create table public.ai_credits (
  id bigint generated always as identity primary key, merchant_id uuid not null references public.merchants(id),
  delta int not null check (delta <> 0), reason text not null check (reason in ('approved', 'used', 'returned')),
  key text not null unique, at timestamptz not null default now(), check ((reason = 'used') = (delta < 0))
);
create index on public.ai_credits(merchant_id);
alter table public.ai_credits enable row level security;
revoke all on public.ai_credits from anon, authenticated;
grant all on public.ai_credits to service_role;
grant select on public.ai_credits to authenticated;
create policy p on public.ai_credits for select to authenticated using (app.in_merchant(merchant_id) or app.is_founder());
create trigger ai_credits_append_only before update or delete on public.ai_credits for each row execute function app.forbid_mutation();
-- Approval brings 100 credits, once for each store, however it was approved.
create function app.grant_ai_credits() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'approved' then insert into public.ai_credits (merchant_id, delta, reason, key) values (new.id, 100, 'approved', 'approved:' || new.id) on conflict (key) do nothing; end if;
  return null;
end $$;
revoke all on function app.grant_ai_credits() from public;
create trigger merchants_ai_credits after insert or update of status on public.merchants for each row execute function app.grant_ai_credits();
insert into public.ai_credits (merchant_id, delta, reason, key) select id, 100, 'approved', 'approved:' || id from public.merchants where status = 'approved' on conflict (key) do nothing;
