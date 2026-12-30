-- LINE accounts that hear about a store's new orders. A store connects one by sending a one-time code from that phone.
create table public.store_line_alerts (
  id uuid primary key default gen_random_uuid(), branch_id uuid not null references public.branches(id), linked_by uuid not null references public.profiles(id),
  line_user_id text not null, active boolean not null default true, created_at timestamptz not null, unique (branch_id, line_user_id)
);
create index on public.store_line_alerts(line_user_id);
create table public.line_link_codes (
  code_hash text primary key, branch_id uuid not null references public.branches(id), created_by uuid not null references public.profiles(id),
  created_at timestamptz not null, expires_at timestamptz not null, used_at timestamptz
);
create index on public.line_link_codes(branch_id, created_at);
alter table public.store_line_alerts enable row level security;
alter table public.line_link_codes enable row level security;
revoke all on public.store_line_alerts, public.line_link_codes from anon, authenticated;
grant all on public.store_line_alerts, public.line_link_codes to service_role;
-- The store sees that a phone is connected, never its LINE id. Codes are server only.
grant select (id, branch_id, active, created_at) on public.store_line_alerts to authenticated;
create policy p on public.store_line_alerts for select to authenticated using (app.in_branch(branch_id) or app.is_founder());
alter table public.outbox drop constraint outbox_channel_check;
alter table public.outbox add constraint outbox_channel_check check (channel in ('in_app', 'line_founder', 'line_store'));
alter table public.outbox add column store_alert_id uuid references public.store_line_alerts(id), add constraint outbox_store_alert_check check ((channel = 'line_store') = (store_alert_id is not null));
