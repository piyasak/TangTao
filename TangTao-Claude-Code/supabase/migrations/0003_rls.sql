-- Browser-facing roles get SELECT only, through RLS. All writes go through server functions.
create function app.is_founder() returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where profile_id = (select auth.uid()) and role = 'founder') $$;
create function app.in_branch(p_branch uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships where profile_id = (select auth.uid()) and role = 'merchant' and branch_id = p_branch) $$;
create function app.in_merchant(p_merchant uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m join public.branches b on b.id = m.branch_id
    where m.profile_id = (select auth.uid()) and m.role = 'merchant' and b.merchant_id = p_merchant) $$;
create function app.is_agency_of(p_merchant uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.agency_assignments a join public.memberships m on m.profile_id = a.agency_id and m.role = 'agency'
    where a.agency_id = (select auth.uid()) and a.merchant_id = p_merchant and a.active) $$;
create function app.is_listed(p_branch uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.branches b join public.merchants m on m.id = b.merchant_id
    where b.id = p_branch and b.is_open and not b.paused_by_ops and m.status = 'approved') $$;
create function app.can_read_order(p_order uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.orders o where o.id = p_order and (o.customer_id = (select auth.uid())
    or exists (select 1 from public.memberships m where m.profile_id = (select auth.uid()) and m.role = 'merchant' and m.branch_id = o.branch_id)))
    or app.is_founder() $$;
revoke all on all functions in schema app from public;
grant usage on schema app to anon, authenticated;
grant execute on function app.is_founder(), app.in_branch(uuid), app.in_merchant(uuid), app.is_agency_of(uuid), app.is_listed(uuid), app.can_read_order(uuid) to anon, authenticated;

do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
revoke all on all sequences in schema public from anon, authenticated;
grant usage, select on all sequences in schema public to service_role;
alter default privileges in schema public revoke all on tables from anon, authenticated;

grant select on areas, branches, menus, slots to anon, authenticated;
grant select on profiles, memberships, merchants, merchant_payment_accounts, agency_assignments, agency_followups, equipment, affiliate_links, referral_clicks,
  quotes, orders, order_contacts, order_lines, order_events, holds, returns, evidence, payments, refunds, journal_entries, journal_lines, referrals, commissions,
  statements, statement_items, reconciliations, tickets, campaign_drafts, proposals, chat_messages, tool_runs, ai_usage, audit_log, jobs, outbox, reports, app_settings, rate_versions to authenticated;
-- No grants at all (server only): auth_identities, app_sessions, payment_events, line_events, demo_state.

create policy p on areas for select to anon, authenticated using (active);
create policy p on branches for select to anon, authenticated using (app.is_listed(id) or app.in_merchant(merchant_id) or app.is_agency_of(merchant_id) or app.is_founder());
create policy p on menus for select to anon, authenticated using ((active and app.is_listed(branch_id)) or app.in_branch(branch_id) or app.is_founder()
  or exists (select 1 from branches b where b.id = branch_id and app.is_agency_of(b.merchant_id)));
create policy p on slots for select to anon, authenticated using (app.is_listed(branch_id) or app.in_branch(branch_id) or app.is_founder()
  or exists (select 1 from branches b where b.id = branch_id and app.is_agency_of(b.merchant_id)));
create policy p on profiles for select to authenticated using (id = (select auth.uid()) or app.is_founder());
create policy p on memberships for select to authenticated using (profile_id = (select auth.uid()) or app.is_founder());
create policy p on merchants for select to authenticated using (app.in_merchant(id) or app.is_agency_of(id) or app.is_founder());
create policy p on merchant_payment_accounts for select to authenticated using (app.in_merchant(merchant_id) or app.is_founder());
create policy p on agency_assignments for select to authenticated using (agency_id = (select auth.uid()) or app.is_founder());
create policy p on agency_followups for select to authenticated using (agency_id = (select auth.uid()) or app.is_founder());
create policy p on equipment for select to authenticated using (app.in_branch(branch_id) or app.is_founder());
create policy p on affiliate_links for select to authenticated using (affiliate_id = (select auth.uid()) or app.is_founder());
create policy p on referral_clicks for select to authenticated using (app.is_founder() or exists (select 1 from affiliate_links l where l.id = link_id and l.affiliate_id = (select auth.uid())));
create policy p on quotes for select to authenticated using (customer_id = (select auth.uid()));
create policy p on orders for select to authenticated using (customer_id = (select auth.uid()) or app.in_branch(branch_id) or app.is_founder());
create policy p on order_contacts for select to authenticated using (app.can_read_order(order_id));
create policy p on order_lines for select to authenticated using (app.can_read_order(order_id));
create policy p on order_events for select to authenticated using (app.can_read_order(order_id));
create policy p on holds for select to authenticated using (app.can_read_order(order_id));
create policy p on returns for select to authenticated using (app.can_read_order(order_id));
create policy p on evidence for select to authenticated using (app.can_read_order(order_id));
create policy p on payments for select to authenticated using (app.can_read_order(order_id));
create policy p on refunds for select to authenticated using (app.can_read_order(order_id));
create policy p on journal_entries for select to authenticated using (app.is_founder());
create policy p on journal_lines for select to authenticated using (app.is_founder() or (account = 'merchant_payable' and app.in_merchant(merchant_id)));
create policy p on referrals for select to authenticated using (affiliate_id = (select auth.uid()) or app.is_founder());
create policy p on commissions for select to authenticated using (beneficiary_id = (select auth.uid()) or app.is_founder());
create policy p on statements for select to authenticated using (app.in_merchant(merchant_id) or app.is_founder());
create policy p on outbox for select to authenticated using (recipient_id = (select auth.uid()) or app.in_branch(branch_id) or app.is_founder());
create policy p on rate_versions for select to authenticated using (app.is_founder());
do $$ declare t text; begin
  foreach t in array array['statement_items','reconciliations','tickets','campaign_drafts','proposals','chat_messages','tool_runs','ai_usage','audit_log','jobs','reports','app_settings'] loop
    execute format('create policy p on public.%I for select to authenticated using (app.is_founder())', t);
  end loop;
end $$;
