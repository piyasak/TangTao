-- TangTao core schema. Money is integer satang, rates are basis points, time is UTC.
create extension if not exists btree_gist with schema extensions;
create schema if not exists app;

create table areas (
  id uuid primary key default gen_random_uuid(), slug text not null unique, name_th text not null, active boolean not null default true
);
create table profiles (
  id uuid primary key default gen_random_uuid(), display_name text not null, phone text, created_at timestamptz not null default now()
);
create table auth_identities (
  provider text not null check (provider in ('line_miniapp','line_founder','supabase')),
  subject text not null, profile_id uuid not null references profiles(id), created_at timestamptz not null default now(),
  primary key (provider, subject)
);
create table app_sessions (
  id uuid primary key default gen_random_uuid(), token_hash text not null unique, profile_id uuid not null references profiles(id),
  is_demo boolean not null default false, created_at timestamptz not null, expires_at timestamptz not null,
  step_up_until timestamptz, step_up_failures int not null default 0, revoked_at timestamptz
);
create table merchants (
  id uuid primary key default gen_random_uuid(), name text not null, contact_phone text not null,
  status text not null default 'draft' check (status in ('draft','submitted','approved','changes_requested')),
  review_reason text, last_active_at timestamptz, version int not null default 1, created_at timestamptz not null default now()
);
-- Separate from merchants so that agencies can never read payout information.
create table merchant_payment_accounts (
  merchant_id uuid primary key references merchants(id), provider text not null default 'mock',
  external_account_id text unique, status text not null default 'not_ready' check (status in ('not_ready','ready')),
  processing_fee_bearer text not null default 'merchant' check (processing_fee_bearer in ('merchant','platform'))
);
create table branches (
  id uuid primary key default gen_random_uuid(), merchant_id uuid not null references merchants(id), area_id uuid not null references areas(id),
  slug text not null unique, name text not null, phone text not null, address text not null,
  is_open boolean not null default false, paused_by_ops boolean not null default false, pause_reason text,
  delivery_enabled boolean not null default true, pickup_enabled boolean not null default true,
  delivery_fee_satang bigint not null default 0 check (delivery_fee_satang >= 0),
  deposit_satang bigint not null default 30000 check (deposit_satang >= 0),
  return_time time not null default '10:00', cleaning_minutes int not null default 120 check (cleaning_minutes between 0 and 1440),
  version int not null default 1
);
create index on branches(merchant_id); create index on branches(area_id) where is_open;
create table memberships (
  id uuid primary key default gen_random_uuid(), profile_id uuid not null references profiles(id),
  role text not null check (role in ('merchant','agency','affiliate','founder')),
  branch_id uuid references branches(id), created_at timestamptz not null default now(),
  check ((role = 'merchant') = (branch_id is not null)), unique nulls not distinct (profile_id, role, branch_id)
);
create index on memberships(branch_id);
create table agency_assignments (
  id uuid primary key default gen_random_uuid(), agency_id uuid not null references profiles(id), merchant_id uuid not null references merchants(id),
  has_contract boolean not null default false, active boolean not null default true, created_at timestamptz not null default now(),
  unique (agency_id, merchant_id)
);
create unique index one_active_agency_per_merchant on agency_assignments(merchant_id) where active;
create table agency_followups (
  id uuid primary key default gen_random_uuid(), agency_id uuid not null references profiles(id), merchant_id uuid not null references merchants(id),
  draft text not null check (length(draft) between 1 and 1000), outcome text, created_at timestamptz not null default now()
);
create table menus (
  id uuid primary key default gen_random_uuid(), branch_id uuid not null references branches(id),
  category text not null check (category in ('grill','shabu','jaew')), kind text not null default 'set' check (kind in ('set','addon')),
  name text not null check (length(name) between 1 and 120), description text not null default '',
  price_satang bigint not null check (price_satang > 0), grams_per_person int not null default 0 check (grams_per_person >= 0),
  active boolean not null default true, version int not null default 1
);
create index on menus(branch_id) where active;
create table slots (
  id uuid primary key default gen_random_uuid(), branch_id uuid not null references branches(id),
  starts_at timestamptz not null, cutoff_at timestamptz not null, capacity int not null check (capacity between 0 and 500),
  active boolean not null default true, unique (branch_id, starts_at), check (cutoff_at <= starts_at)
);
create table equipment (
  id uuid primary key default gen_random_uuid(), branch_id uuid not null references branches(id), code text not null,
  condition text not null default 'ready' check (condition in ('ready','disputed','retired')), unique (branch_id, code)
);
create table rate_versions (
  id uuid primary key default gen_random_uuid(), effective_from timestamptz not null unique,
  direct_bp int not null check (direct_bp between 0 and 10000), marketplace_bp int not null check (marketplace_bp between 0 and 10000),
  affiliate_bp int not null check (affiliate_bp between 0 and 10000), affiliate_share_bp int not null, agency_share_bp int not null,
  check (affiliate_share_bp + agency_share_bp <= affiliate_bp and agency_share_bp <= direct_bp and agency_share_bp <= marketplace_bp)
);
create table affiliate_links (
  id uuid primary key default gen_random_uuid(), code text not null unique, affiliate_id uuid not null references profiles(id),
  menu_id uuid not null references menus(id), branch_id uuid not null references branches(id), active boolean not null default true,
  created_at timestamptz not null default now(), unique (affiliate_id, menu_id)
);
create table referral_clicks (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('affiliate','direct')),
  link_id uuid references affiliate_links(id), branch_id uuid not null references branches(id), visitor_id uuid not null, clicked_at timestamptz not null,
  check ((kind = 'affiliate') = (link_id is not null))
);
create index on referral_clicks(visitor_id, branch_id, clicked_at desc); create index on referral_clicks(link_id);

create table quotes (
  id uuid primary key default gen_random_uuid(), customer_id uuid not null references profiles(id), branch_id uuid not null references branches(id),
  slot_id uuid not null references slots(id), request jsonb not null, snapshot jsonb not null, total_satang bigint not null,
  created_at timestamptz not null, expires_at timestamptz not null
);
create sequence order_code_seq start 101;
create table orders (
  id uuid primary key default gen_random_uuid(), code text not null unique, customer_id uuid not null references profiles(id),
  merchant_id uuid not null references merchants(id), branch_id uuid not null references branches(id), slot_id uuid not null references slots(id),
  quote_id uuid not null unique references quotes(id), idempotency_key text not null,
  status text not null default 'awaiting_payment' check (status in ('awaiting_payment','awaiting_store','accepted','preparing','ready','delivered','cancelled')),
  version int not null default 1, diners int not null check (diners between 1 and 12),
  fulfillment text not null check (fulfillment in ('delivery','pickup')),
  food_satang bigint not null check (food_satang >= 0), delivery_satang bigint not null check (delivery_satang >= 0),
  deposit_satang bigint not null check (deposit_satang >= 0), total_satang bigint not null check (total_satang = food_satang + delivery_satang + deposit_satang),
  channel text not null check (channel in ('direct','marketplace','affiliate')),
  fee_bp int not null, affiliate_share_bp int not null, agency_share_bp int not null, snapshot jsonb not null,
  hold_until timestamptz not null, slot_at timestamptz not null, paid_at timestamptz, accepted_at timestamptz, delivered_at timestamptz,
  cancelled_at timestamptz, cancel_reason text, closed_at timestamptz, created_at timestamptz not null, unique (customer_id, idempotency_key)
);
create index on orders(branch_id, status, slot_at); create index on orders(customer_id, created_at desc); create index on orders(delivered_at);
create table order_contacts (
  order_id uuid primary key references orders(id), recipient_name text not null, phone text not null, address text, note text
);
create table order_lines (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders(id), menu_id uuid not null references menus(id),
  menu_version int not null, name text not null, qty int not null check (qty > 0), unit_satang bigint not null, line_satang bigint not null check (line_satang = qty * unit_satang)
);
create index on order_lines(order_id);
create table order_events (
  id bigint generated always as identity primary key, order_id uuid not null references orders(id), kind text not null,
  from_status text, to_status text, actor_id uuid, actor_role text not null, reason text, at timestamptz not null
);
create index on order_events(order_id);
-- One row per order: slot capacity plus (optionally) one stove for the whole delivery -> return -> cleaning window.
create table holds (
  id uuid primary key default gen_random_uuid(), order_id uuid not null unique references orders(id), branch_id uuid not null references branches(id),
  slot_id uuid not null references slots(id), equipment_id uuid references equipment(id), during tstzrange not null,
  status text not null check (status in ('held','reserved','out','inspecting','cleaning','disputed','released','expired')),
  consumes_slot boolean not null default true, expires_at timestamptz not null,
  constraint no_double_booked_stove exclude using gist (equipment_id with =, during with &&)
    where (equipment_id is not null and status not in ('released','expired'))
);
create index on holds(slot_id) where consumes_slot; create index on holds(expires_at) where status = 'held';
create table returns (
  id uuid primary key default gen_random_uuid(), order_id uuid not null unique references orders(id), due_at timestamptz not null, scheduled_at timestamptz,
  status text not null default 'out' check (status in ('out','inspecting','approved','disputed','resolved')),
  handed_over_at timestamptz not null, received_at timestamptz, inspected_at timestamptz, condition text check (condition in ('ok','damaged')), notes text
);
create table evidence (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders(id), uploaded_by uuid not null references profiles(id),
  object_path text not null unique, mime text not null, size_bytes int not null check (size_bytes between 1 and 5242880), created_at timestamptz not null
);
create index on evidence(order_id);

create table payments (
  id uuid primary key default gen_random_uuid(), order_id uuid not null unique references orders(id), provider text not null, provider_ref text unique,
  provider_charge_ref text, amount_satang bigint not null check (amount_satang > 0),
  status text not null default 'pending' check (status in ('pending','failed','paid','partially_refunded','refunded')),
  review_state text not null default 'none' check (review_state in ('none','held','resolved')),
  refunded_food_satang bigint not null default 0, refunded_delivery_satang bigint not null default 0, refunded_deposit_satang bigint not null default 0,
  forfeited_deposit_satang bigint not null default 0 check (forfeited_deposit_satang >= 0),
  paid_at timestamptz, version int not null default 1, created_at timestamptz not null,
  check (refunded_food_satang >= 0 and refunded_delivery_satang >= 0 and refunded_deposit_satang >= 0
    and refunded_food_satang + refunded_delivery_satang + refunded_deposit_satang + forfeited_deposit_satang <= amount_satang)
);
create table payment_events (
  id uuid primary key default gen_random_uuid(), provider text not null, event_id text not null, type text not null, payload jsonb not null,
  received_at timestamptz not null, processed_at timestamptz, outcome text, unique (provider, event_id)
);
create table line_events (
  id uuid primary key default gen_random_uuid(), event_id text not null unique, source_type text not null, accepted boolean not null,
  outcome text not null, received_at timestamptz not null
);
create table refunds (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders(id), payment_id uuid not null references payments(id),
  food_satang bigint not null default 0 check (food_satang >= 0), delivery_satang bigint not null default 0 check (delivery_satang >= 0),
  deposit_satang bigint not null default 0 check (deposit_satang >= 0),
  total_satang bigint generated always as (food_satang + delivery_satang + deposit_satang) stored,
  status text not null default 'requested' check (status in ('requested','processing','succeeded','failed','rejected')),
  reason text not null, idempotency_key text not null unique, provider_ref text unique, requested_by uuid, created_at timestamptz not null, completed_at timestamptz,
  check (food_satang + delivery_satang + deposit_satang > 0)
);
create index on refunds(order_id); create index on refunds(payment_id);

create table journal_entries (
  id uuid primary key default gen_random_uuid(), order_id uuid references orders(id), kind text not null, idempotency_key text not null unique,
  memo text not null default '', occurred_at timestamptz not null
);
create index on journal_entries(order_id);
create table journal_lines (
  id bigint generated always as identity primary key, entry_id uuid not null references journal_entries(id),
  account text not null check (account in ('processor_clearing','merchant_payable','platform_revenue','affiliate_payable','agency_payable','deposit_liability','suspense')),
  component text not null, merchant_id uuid references merchants(id), beneficiary_id uuid references profiles(id),
  amount_satang bigint not null check (amount_satang <> 0) -- debit positive, credit negative
);
create index on journal_lines(entry_id); create index on journal_lines(merchant_id, account);

create table referrals (
  order_id uuid primary key references orders(id), click_id uuid not null references referral_clicks(id), link_id uuid not null references affiliate_links(id),
  affiliate_id uuid not null references profiles(id), attributed_at timestamptz not null
);
create table commissions (
  id uuid primary key default gen_random_uuid(), order_id uuid not null references orders(id), beneficiary_id uuid not null references profiles(id),
  kind text not null check (kind in ('affiliate','agency')), is_adjustment boolean not null default false, rate_bp int not null,
  original_satang bigint not null, amount_satang bigint not null,
  status text not null default 'pending' check (status in ('pending','eligible','payable','recorded_paid','reversed')),
  payable_at timestamptz, external_ref text, source_refund_id uuid references refunds(id), created_at timestamptz not null, updated_at timestamptz not null
);
create unique index one_commission_per_order_kind on commissions(order_id, kind) where not is_adjustment;
create unique index one_adjustment_per_refund on commissions(source_refund_id, kind) where is_adjustment;
create index on commissions(beneficiary_id, status);
create table statements (
  id uuid primary key default gen_random_uuid(), merchant_id uuid not null references merchants(id), business_date date not null,
  food_satang bigint not null, delivery_satang bigint not null, fee_satang bigint not null, other_satang bigint not null default 0, net_satang bigint not null,
  deposits_held_satang bigint not null default 0,
  status text not null default 'draft' check (status in ('draft','blocked','approved','recorded_paid')),
  external_ref text, version int not null default 1, closed_at timestamptz not null, unique (merchant_id, business_date),
  check (net_satang = food_satang + delivery_satang + fee_satang + other_satang)
);
create table statement_items (
  statement_id uuid not null references statements(id), entry_id uuid not null references journal_entries(id), primary key (entry_id)
);
create index on statement_items(statement_id);
create table reconciliations (
  id uuid primary key default gen_random_uuid(), business_date date not null, ran_at timestamptz not null, payments_checked int not null,
  mismatches int not null, difference_satang bigint not null, detail jsonb not null default '[]'
);

create table tickets (
  id uuid primary key default gen_random_uuid(), kind text not null, severity int not null check (severity between 1 and 4), -- 1 is most urgent
  status text not null default 'open' check (status in ('open','rechecking','resolved')), title text not null, detail jsonb not null default '{}',
  order_id uuid references orders(id), branch_id uuid references branches(id), merchant_id uuid references merchants(id),
  dedupe_key text not null unique, needs_founder boolean not null default true, opened_at timestamptz not null, resolved_at timestamptz, resolution text,
  version int not null default 1
);
create index on tickets(status, severity, opened_at); create index on tickets(order_id);
create table campaign_drafts (
  id uuid primary key default gen_random_uuid(), name text not null, starts_at timestamptz not null, ends_at timestamptz not null, area_id uuid not null references areas(id),
  budget_satang bigint not null check (budget_satang > 0), template text not null, status text not null default 'draft' check (status in ('draft','approved_unpublished')),
  version int not null default 1, created_by uuid not null references profiles(id), created_at timestamptz not null, check (ends_at > starts_at)
);
create table proposals (
  id uuid primary key default gen_random_uuid(), action text not null check (action in ('refund','campaign','store_pause','resolve_dispute')),
  target_type text not null, target_id uuid not null, target_version int not null, payload jsonb not null, payload_hash text not null,
  reason text not null, impact jsonb not null, evidence_refs jsonb not null default '[]', budget_satang bigint not null default 0,
  proposed_by text not null check (proposed_by in ('ai','founder')), approver_id uuid not null references profiles(id), ticket_id uuid references tickets(id),
  status text not null default 'proposed' check (status in ('proposed','approved','executing','succeeded','rejected','expired','failed')),
  version int not null default 1, created_at timestamptz not null, expires_at timestamptz not null, decided_at timestamptz, decision_reason text, outcome jsonb
);
create index on proposals(status, expires_at);
create table chat_messages (
  id bigint generated always as identity primary key, conversation_id uuid not null, founder_id uuid not null references profiles(id),
  author text not null check (author in ('founder','assistant')), source text not null check (source in ('web','line')), body text not null,
  meta jsonb not null default '{}', at timestamptz not null
);
create index on chat_messages(founder_id, id);
create table tool_runs (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null, founder_id uuid not null references profiles(id), tool text not null, level text not null,
  arguments jsonb not null, status text not null check (status in ('succeeded','failed','denied')), result_summary jsonb, error_code text, source_at timestamptz, at timestamptz not null
);
create index on tool_runs(conversation_id);
create table ai_usage (
  id uuid primary key default gen_random_uuid(), conversation_id uuid not null, provider text not null, model text not null,
  input_tokens int not null, output_tokens int not null, cost_microusd bigint not null, business_date date not null, at timestamptz not null
);
create index on ai_usage(business_date);
create table audit_log (
  id bigint generated always as identity primary key, actor_id uuid, actor_type text not null check (actor_type in ('user','system','ai')),
  action text not null, target_type text not null, target_id text not null, reason text, before_state jsonb, after_state jsonb, at timestamptz not null
);
create index on audit_log(target_type, target_id);
create table jobs (
  id uuid primary key default gen_random_uuid(), kind text not null, payload jsonb not null default '{}', dedupe_key text not null unique,
  status text not null default 'queued' check (status in ('queued','running','succeeded','dead','cancelled')), attempts int not null default 0, max_attempts int not null default 4,
  run_at timestamptz not null, locked_until timestamptz, last_error text, replays int not null default 0, created_at timestamptz not null, finished_at timestamptz
);
create index on jobs(run_at) where status in ('queued','running');
create table outbox (
  id uuid primary key default gen_random_uuid(), channel text not null check (channel in ('in_app','line_founder')), recipient_id uuid references profiles(id),
  branch_id uuid references branches(id), template text not null, body text not null, automated boolean not null default true, dedupe_key text not null unique,
  status text not null default 'queued' check (status in ('queued','sending','sent','dead','cancelled')), attempts int not null default 0, max_attempts int not null default 4,
  run_at timestamptz not null, locked_until timestamptz, last_error text, replays int not null default 0, created_at timestamptz not null, sent_at timestamptz
);
create index on outbox(run_at) where status in ('queued','sending'); create index on outbox(branch_id);
create table reports (
  id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('morning','close')), business_date date not null, payload jsonb not null,
  source_at timestamptz not null, unique (kind, business_date)
);
create table app_settings (
  singleton boolean primary key default true check (singleton), automation_enabled boolean not null default true, stop_reason text,
  ai_daily_budget_microusd bigint not null default 1000000 check (ai_daily_budget_microusd >= 0), version int not null default 1,
  last_tick_at timestamptz, updated_at timestamptz not null default now()
);
insert into app_settings default values;
-- Only populated by the local demo. A null clock means wall-clock time.
create table demo_state (singleton boolean primary key default true check (singleton), clock timestamptz, seeded_at timestamptz);
insert into demo_state default values;
