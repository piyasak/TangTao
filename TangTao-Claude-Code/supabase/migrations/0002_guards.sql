-- Invariants the application must not be able to break, even with a bug.
create function app.forbid_mutation() returns trigger language plpgsql set search_path = '' as $$
begin raise exception '% is append-only', tg_table_name using errcode = '42501'; end $$;
create trigger journal_entries_append_only before update or delete on public.journal_entries for each row execute function app.forbid_mutation();
create trigger journal_lines_append_only before update or delete on public.journal_lines for each row execute function app.forbid_mutation();
create trigger audit_append_only before update or delete on public.audit_log for each row execute function app.forbid_mutation();
create trigger order_events_append_only before update or delete on public.order_events for each row execute function app.forbid_mutation();

create function app.check_entry_balanced() returns trigger language plpgsql set search_path = '' as $$
declare v_entry uuid; v_total bigint; v_count int;
begin
  if tg_table_name = 'journal_entries' then v_entry := new.id; else v_entry := new.entry_id; end if;
  select coalesce(sum(amount_satang), 0), count(*) into v_total, v_count from public.journal_lines where entry_id = v_entry;
  if v_total <> 0 or v_count < 2 then raise exception 'journal entry % is not balanced (% satang, % lines)', v_entry, v_total, v_count using errcode = '23514'; end if;
  return null;
end $$;
create constraint trigger journal_line_balanced after insert on public.journal_lines deferrable initially deferred for each row execute function app.check_entry_balanced();
create constraint trigger journal_entry_balanced after insert on public.journal_entries deferrable initially deferred for each row execute function app.check_entry_balanced();

create function app.guard_order_status() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status and not (case old.status
    when 'awaiting_payment' then new.status in ('awaiting_store','cancelled')
    when 'awaiting_store' then new.status in ('accepted','cancelled')
    when 'accepted' then new.status in ('preparing','cancelled')
    when 'preparing' then new.status in ('ready','cancelled')
    when 'ready' then new.status in ('delivered','cancelled')
    else false end) then
    raise exception 'illegal order transition % -> %', old.status, new.status using errcode = '23514';
  end if;
  if new.version <= old.version and new.status is distinct from old.status then raise exception 'order version must increase' using errcode = '23514'; end if;
  if (new.food_satang, new.delivery_satang, new.deposit_satang, new.snapshot, new.fee_bp, new.channel) is distinct from
     (old.food_satang, old.delivery_satang, old.deposit_satang, old.snapshot, old.fee_bp, old.channel) then
    raise exception 'order commercial terms are immutable' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger orders_guard before update on public.orders for each row execute function app.guard_order_status();

create function app.guard_payment_status() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status is distinct from old.status and not (case old.status
    when 'pending' then new.status in ('failed','paid')
    when 'failed' then new.status in ('paid')
    when 'paid' then new.status in ('partially_refunded','refunded')
    when 'partially_refunded' then new.status = 'refunded'
    else false end) then
    raise exception 'illegal payment transition % -> %', old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;
create trigger payments_guard before update on public.payments for each row execute function app.guard_payment_status();

create function app.guard_proposal() returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.action, new.target_id, new.target_version, new.payload, new.payload_hash, new.approver_id, new.expires_at) is distinct from
     (old.action, old.target_id, old.target_version, old.payload, old.payload_hash, old.approver_id, old.expires_at) then
    raise exception 'proposal terms are immutable' using errcode = '23514';
  end if;
  if new.status is distinct from old.status and not (case old.status
    when 'proposed' then new.status in ('approved','rejected','expired')
    when 'approved' then new.status in ('executing','failed')
    when 'executing' then new.status in ('succeeded','failed')
    else false end) then
    raise exception 'illegal proposal transition % -> %', old.status, new.status using errcode = '23514';
  end if;
  return new;
end $$;
create trigger proposals_guard before update on public.proposals for each row execute function app.guard_proposal();

-- Shared by search, checkout and tests so availability is computed in exactly one place.
create function app.return_due(p_starts timestamptz, p_return time) returns timestamptz language sql stable set search_path = '' as $$
  select ((timezone('Asia/Bangkok', p_starts)::date + 1) + p_return) at time zone 'Asia/Bangkok' $$;
create function app.free_equipment(p_branch uuid, p_window tstzrange, p_now timestamptz) returns setof uuid language sql stable set search_path = '' as $$
  select e.id from public.equipment e where e.branch_id = p_branch and e.condition = 'ready' and not exists (
    select 1 from public.holds h where h.equipment_id = e.id and h.status not in ('released','expired')
      and not (h.status = 'held' and h.expires_at <= p_now)
      -- A stove that is overdue is not promised to anyone else until it is physically back and clean.
      and (h.during && p_window or (h.status in ('out','inspecting','cleaning','disputed') and upper(h.during) < p_now)))
  order by e.code $$;
create function app.slots_left(p_slot uuid, p_now timestamptz) returns int language sql stable set search_path = '' as $$
  select s.capacity - (select count(*)::int from public.holds h where h.slot_id = s.id and h.consumes_slot and not (h.status = 'held' and h.expires_at <= p_now))
  from public.slots s where s.id = p_slot $$;
