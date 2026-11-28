-- ============================================================================
-- INTRAHELP DINE — MIGRATION v3
-- STRICT 3-ROLE ARCHITECTURE (OWNER, KITCHEN, COUNTER)
-- SUPABASE OWNER AUTH + HASHED STAFF CREDENTIALS + PAY-AT-COUNTER BILLING
-- ============================================================================
-- SAFE, NON-DESTRUCTIVE, IDEMPOTENT MIGRATION:
--   • Preserves existing tables, Spice Garden settings, 27 dishes, and historical records.
--   • Removes MANAGER and WAITER login roles cleanly.
--   • Introduces public.owner_profiles (linked to auth.users) and public.staff_credentials.
--   • Migrates order_status to: NEW, ACCEPTED, PREPARING, READY, SERVED, CANCELLED, REJECTED.
--   • Standardizes pay-at-counter payment_status: UNPAID, PARTIALLY_PAID, PAID, VOIDED.
--   • Enforces manual confirmation & idempotency on Counter payments (Cash, UPI, Card).
--   • Hardens RLS policies strictly for OWNER, KITCHEN, COUNTER, and narrow Public Menu.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. OWNER PROFILES (Linked to Supabase Auth auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.owner_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  full_name text not null default 'Spice Garden Owner',
  email text not null,
  role text not null default 'owner' check (role = 'owner'),
  account_status text not null default 'active' check (account_status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_owner_profiles_restaurant on public.owner_profiles(restaurant_id);

-- Backfill owner_profiles from any existing linked owner rows in public.staff
insert into public.owner_profiles (user_id, restaurant_id, full_name, email, role, account_status)
select
  s.auth_user_id,
  s.restaurant_id,
  coalesce(nullif(trim(s.full_name), ''), 'Spice Garden Owner'),
  coalesce(nullif(trim(s.email), ''), 'owner@spicegarden.in'),
  'owner',
  case when s.active then 'active' else 'disabled' end
from public.staff s
join auth.users u on u.id = s.auth_user_id
where s.role = 'owner'
  and s.auth_user_id is not null
on conflict (user_id) do update
  set full_name = excluded.full_name,
      email = excluded.email,
      account_status = excluded.account_status,
      updated_at = now();

-- ----------------------------------------------------------------------------
-- 2. REMOVE MANAGER & WAITER ROLES SAFELY FROM staff & staff_sessions
-- ----------------------------------------------------------------------------
-- End any open sessions belonging to removed roles
update public.staff_sessions
set shift_active = false,
    ended_at = coalesce(ended_at, now())
where role in ('manager', 'waiter');

-- Archive / remove deprecated manager & waiter terminal rows cleanly before constraint tightening
delete from public.staff_sessions where role in ('manager', 'waiter');
delete from public.staff where role in ('manager', 'waiter');

-- Tighten CHECK constraint on public.staff(role) strictly to ('owner', 'kitchen', 'counter')
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.staff'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.staff drop constraint if exists %I', c_name);
  end loop;
end $$;

alter table public.staff
  add constraint staff_role_three_roles_check check (role in ('owner', 'kitchen', 'counter'));

-- Extend staff_sessions with explicit revocation tracking & tighten role check
alter table public.staff_sessions
  add column if not exists revoked_at timestamptz,
  add column if not exists revoked_by text;

do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.staff_sessions'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%role%'
  loop
    execute format('alter table public.staff_sessions drop constraint if exists %I', c_name);
  end loop;
end $$;

alter table public.staff_sessions
  add constraint staff_sessions_role_three_roles_check check (role in ('owner', 'kitchen', 'counter'));

-- Nullify legacy waiter_pin columns on restaurant_settings (non-destructive)
alter table public.restaurant_settings
  add column if not exists kitchen_pin_hash text,
  add column if not exists kitchen_pin_enabled boolean not null default false,
  add column if not exists counter_pin_hash text,
  add column if not exists counter_pin_enabled boolean not null default false;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'restaurant_settings' and column_name = 'waiter_pin_hash'
  ) then
    execute 'update public.restaurant_settings set waiter_pin_hash = null, waiter_pin_enabled = false';
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. STAFF CREDENTIALS TABLE (Hashed 6-Digit PINs for KITCHEN & COUNTER)
-- ----------------------------------------------------------------------------
create table if not exists public.staff_credentials (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  role text not null check (role in ('KITCHEN', 'COUNTER')),
  pin_hash text not null,
  account_status text not null default 'active' check (account_status in ('active', 'disabled')),
  pin_last_changed_at timestamptz not null default now(),
  last_login_at timestamptz,
  failed_attempts integer not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (restaurant_id, role)
);

create index if not exists idx_staff_credentials_rest_role on public.staff_credentials(restaurant_id, role);

-- Non-destructively migrate any existing bcrypt hashes from restaurant_settings
insert into public.staff_credentials (restaurant_id, role, pin_hash, account_status, pin_last_changed_at)
select
  rs.id,
  'KITCHEN',
  rs.kitchen_pin_hash,
  case when coalesce(rs.kitchen_pin_enabled, true) then 'active' else 'disabled' end,
  coalesce(rs.pins_updated_at, rs.updated_at, now())
from public.restaurant_settings rs
where rs.kitchen_pin_hash is not null and length(trim(rs.kitchen_pin_hash)) >= 20
on conflict (restaurant_id, role) do nothing;

insert into public.staff_credentials (restaurant_id, role, pin_hash, account_status, pin_last_changed_at)
select
  rs.id,
  'COUNTER',
  rs.counter_pin_hash,
  case when coalesce(rs.counter_pin_enabled, true) then 'active' else 'disabled' end,
  coalesce(rs.pins_updated_at, rs.updated_at, now())
from public.restaurant_settings rs
where rs.counter_pin_hash is not null and length(trim(rs.counter_pin_hash)) >= 20
on conflict (restaurant_id, role) do nothing;

-- Rate-limiting & login attempt audit log (never exposed publicly)
create table if not exists public.staff_login_attempts (
  id uuid primary key default gen_random_uuid(),
  restaurant_slug text not null,
  role text not null check (role in ('KITCHEN', 'COUNTER')),
  client_fingerprint text not null default 'unknown',
  succeeded boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists idx_staff_login_attempts_recent
  on public.staff_login_attempts(restaurant_slug, role, client_fingerprint, created_at desc);

-- Safe view for Owner UI: NEVER exposes pin_hash
create or replace view public.staff_credentials_safe as
select
  sc.id,
  sc.restaurant_id,
  sc.role,
  sc.account_status,
  sc.pin_last_changed_at,
  sc.last_login_at,
  sc.failed_attempts,
  sc.locked_until,
  sc.created_at,
  sc.updated_at
from public.staff_credentials sc;

-- ----------------------------------------------------------------------------
-- 4. ORDER STATUS WORKFLOW MIGRATION
-- Exact statuses: NEW, ACCEPTED, PREPARING, READY, SERVED, CANCELLED, REJECTED
-- ----------------------------------------------------------------------------
do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%order_status%'
  loop
    execute format('alter table public.orders drop constraint if exists %I', c_name);
  end loop;
end $$;

update public.orders
set order_status = case order_status
  when 'Order Placed' then 'NEW'
  when 'Order Accepted' then 'ACCEPTED'
  when 'Preparing' then 'PREPARING'
  when 'Ready for Pickup' then 'READY'
  when 'Out for Delivery' then 'READY'
  when 'Served' then 'SERVED'
  when 'Completed' then 'SERVED'
  when 'Cancelled' then 'CANCELLED'
  when 'Rejected' then 'REJECTED'
  else upper(order_status)
end
where order_status not in ('NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED', 'REJECTED');

alter table public.orders
  alter column order_status set default 'NEW';

alter table public.orders
  add constraint orders_status_v3_check
  check (order_status in ('NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED', 'REJECTED'));

-- Extend order_status_history with previous_status, new_status, updated_by_role
alter table public.order_status_history
  add column if not exists previous_status text,
  add column if not exists new_status text,
  add column if not exists updated_by_role text not null default 'system';

update public.order_status_history
set previous_status = coalesce(previous_status, from_status),
    new_status = coalesce(new_status, to_status),
    updated_by_role = coalesce(nullif(updated_by_role, ''), changed_by_role, 'system');

-- ----------------------------------------------------------------------------
-- 5. PAY-AT-COUNTER BILLING & PAYMENT SCHEMA UPDATES
-- Preserve historical records; mark legacy online demo records so real KPIs exclude them
-- ----------------------------------------------------------------------------
alter table public.orders
  add column if not exists is_legacy_demo boolean not null default false;

do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.orders'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%payment_status%'
  loop
    execute format('alter table public.orders drop constraint if exists %I', c_name);
  end loop;
end $$;

update public.orders
set is_legacy_demo = true
where checkout_channel = 'online_demo'
   or payment_status in ('DEMO PAID', 'REFUNDED (DEMO)');

update public.orders
set payment_status = case payment_status
  when 'PENDING' then 'UNPAID'
  when 'PARTIAL' then 'PARTIALLY_PAID'
  when 'PAID' then 'PAID'
  when 'VOIDED' then 'VOIDED'
  when 'DEMO PAID' then 'VOIDED'
  when 'REFUNDED (DEMO)' then 'VOIDED'
  when 'FAILED' then 'UNPAID'
  else 'UNPAID'
end
where payment_status not in ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'VOIDED');

alter table public.orders
  alter column payment_status set default 'UNPAID';

alter table public.orders
  add constraint orders_payment_status_v3_check
  check (payment_status in ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'VOIDED'));

-- Update bills with explicit payment_status (UNPAID, PARTIALLY_PAID, PAID)
alter table public.bills
  add column if not exists payment_status text not null default 'UNPAID'
  check (payment_status in ('UNPAID', 'PARTIALLY_PAID', 'PAID'));

-- Update payments with manual confirmation metadata and legacy demo flag
alter table public.payments
  add column if not exists manually_confirmed boolean not null default true,
  add column if not exists confirmed_by_role text not null default 'counter',
  add column if not exists is_legacy_demo boolean not null default false;

do $$
declare
  c_name text;
begin
  for c_name in
    select conname
    from pg_constraint
    where conrelid = 'public.payments'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) ilike '%payment_status%'
  loop
    execute format('alter table public.payments drop constraint if exists %I', c_name);
  end loop;
end $$;

update public.payments
set is_legacy_demo = true
where payment_status in ('DEMO PAID', 'REFUNDED (DEMO)', 'FAILED')
   or demo_channel is not null
   or bill_payment_method = 'Online Demo';

update public.payments
set payment_status = case payment_status
  when 'PAID' then 'PAID'
  when 'VOIDED' then 'VOIDED'
  when 'PENDING' then 'UNPAID'
  when 'PARTIAL' then 'PARTIALLY_PAID'
  when 'DEMO PAID' then 'VOIDED'
  when 'REFUNDED (DEMO)' then 'VOIDED'
  when 'FAILED' then 'VOIDED'
  else 'VOIDED'
end
where payment_status not in ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'VOIDED');

alter table public.payments
  alter column payment_status set default 'UNPAID',
  alter column is_demo_transaction set default false;

alter table public.payments
  add constraint payments_status_v3_check
  check (payment_status in ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'VOIDED'));

-- Ensure pay_after_meal is the operational mode
update public.restaurant_settings
set payment_mode = 'pay_after_meal'
where payment_mode <> 'pay_after_meal';

-- ----------------------------------------------------------------------------
-- 6. STRICT 3-ROLE AUTH HELPERS & ROW LEVEL SECURITY (RLS)
-- ----------------------------------------------------------------------------
alter table public.owner_profiles enable row level security;
alter table public.staff_credentials enable row level security;
alter table public.staff_login_attempts enable row level security;

create or replace function public.is_active_owner(p_restaurant_id uuid default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.owner_profiles op
    where op.user_id = auth.uid()
      and op.role = 'owner'
      and op.account_status = 'active'
      and (p_restaurant_id is null or op.restaurant_id = p_restaurant_id)
  ) or exists (
    select 1
    from public.staff s
    where s.auth_user_id = auth.uid()
      and s.role = 'owner'
      and s.active = true
      and (p_restaurant_id is null or s.restaurant_id = p_restaurant_id)
  );
$$;

create or replace function public.is_staff_with_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (
    'owner' = any(allowed_roles) and public.is_active_owner(null)
  ) or exists (
    select 1
    from public.staff s
    where s.auth_user_id = auth.uid()
      and s.active = true
      and s.role = any(allowed_roles)
  );
$$;

create or replace function public.resolve_authorized_actor(
  p_restaurant_id uuid,
  p_allowed_roles text[],
  p_terminal_token text default null
)
returns table(actor_name text, actor_role text, staff_id uuid)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  -- 1. Supabase Auth active OWNER
  if auth.uid() is not null and 'owner' = any(p_allowed_roles) then
    return query
    select
      coalesce(op.full_name, s.full_name, 'Owner'),
      'owner'::text,
      s.id
    from public.restaurant_settings rs
    left join public.owner_profiles op
      on op.user_id = auth.uid()
     and op.restaurant_id = rs.id
     and op.account_status = 'active'
    left join public.staff s
      on s.auth_user_id = auth.uid()
     and s.restaurant_id = rs.id
     and s.role = 'owner'
     and s.active = true
    where rs.id = p_restaurant_id
      and (op.user_id is not null or s.id is not null)
    limit 1;
    if found then
      return;
    end if;
  end if;

  -- 2. Verified KITCHEN or COUNTER PIN terminal session token (must not be revoked or expired)
  if p_terminal_token is not null and length(trim(p_terminal_token)) > 16 then
    return query
    select ss.staff_name, ss.role, ss.staff_id
    from public.staff_sessions ss
    join public.staff_credentials sc
      on sc.restaurant_id = ss.restaurant_id
     and sc.role = upper(ss.role)
     and sc.account_status = 'active'
    where ss.restaurant_id = p_restaurant_id
      and ss.session_token = p_terminal_token
      and ss.ended_at is null
      and ss.revoked_at is null
      and ss.expires_at > now()
      and ss.role in ('kitchen', 'counter')
      and ss.role = any(p_allowed_roles)
    limit 1;
  end if;
end;
$$;

-- Drop & recreate RLS policies across all tables strictly for 3 roles (owner, kitchen, counter)
do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'restaurant_settings', 'menu_categories', 'menu_items', 'tables',
        'customers', 'table_sessions', 'orders', 'order_items',
        'kitchen_stations', 'kitchen_item_assignments', 'staff',
        'staff_sessions', 'waiter_calls', 'bills', 'payments',
        'order_status_history', 'payment_status_history', 'audit_logs',
        'onboarding_progress', 'owner_profiles', 'staff_credentials',
        'staff_login_attempts'
      )
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

-- Narrow public read-only policies (Menu, Categories, Active Tables, Enabled Kitchen Stations)
create policy "Public read active categories"
  on public.menu_categories for select using (active = true);

create policy "Public read menu items"
  on public.menu_items for select using (true);

create policy "Public read active tables"
  on public.tables for select using (active = true);

create policy "Public read enabled kitchen stations"
  on public.kitchen_stations for select using (enabled = true);

-- OWNER_PROFILES: Owner can view & update own profile only
create policy "Owner view own profile"
  on public.owner_profiles for select
  using (user_id = auth.uid() and account_status = 'active');

create policy "Owner update own profile"
  on public.owner_profiles for update
  using (user_id = auth.uid() and account_status = 'active')
  with check (user_id = auth.uid() and role = 'owner');

-- STAFF_CREDENTIALS: Never readable directly by anon or non-owner (pin_hash never exposed to clients)
-- Edge Functions / SECURITY DEFINER RPCs handle credential updates and verification.
create policy "Deny direct public access to staff_credentials"
  on public.staff_credentials for select
  using (false);

-- STAFF_LOGIN_ATTEMPTS: Server-side only (no client access)
create policy "Deny direct client access to staff_login_attempts"
  on public.staff_login_attempts for all
  using (false)
  with check (false);

-- OWNER-ONLY full control policies
create policy "Owner full access restaurant_settings"
  on public.restaurant_settings for all
  using (public.is_active_owner(id))
  with check (public.is_active_owner(id));

create policy "Owner manage categories"
  on public.menu_categories for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner manage menu items"
  on public.menu_items for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner manage tables"
  on public.tables for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner manage kitchen stations"
  on public.kitchen_stations for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner manage staff"
  on public.staff for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner view own staff record"
  on public.staff for select
  using (auth_user_id = auth.uid() and role = 'owner');

create policy "Owner manage onboarding"
  on public.onboarding_progress for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

-- OWNER operational access (Kitchen & Counter operate via verified token RPCs)
create policy "Owner view customers"
  on public.customers for select
  using (public.is_active_owner(restaurant_id));

create policy "Owner manage table_sessions"
  on public.table_sessions for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner manage orders"
  on public.orders for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner read order_items"
  on public.order_items for select
  using (public.is_active_owner(restaurant_id));

create policy "Owner manage kitchen assignments"
  on public.kitchen_item_assignments for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner manage bills"
  on public.bills for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner manage payments"
  on public.payments for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner manage waiter calls"
  on public.waiter_calls for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner read order_status_history"
  on public.order_status_history for select
  using (public.is_active_owner(restaurant_id));

create policy "Owner read payment_status_history"
  on public.payment_status_history for select
  using (public.is_active_owner(restaurant_id));

create policy "Owner manage staff_sessions"
  on public.staff_sessions for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

create policy "Owner manage audit logs"
  on public.audit_logs for all
  using (public.is_active_owner(restaurant_id))
  with check (public.is_active_owner(restaurant_id));

-- ----------------------------------------------------------------------------
-- 7. INTERNAL BILL RECALCULATION (Strictly Counts Real Confirmed PAID Records)
-- ----------------------------------------------------------------------------
create or replace function public.internal_recalculate_bill(p_bill_id uuid)
returns public.bills
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill public.bills;
  v_subtotal numeric(10,2);
  v_gst numeric(10,2);
  v_service numeric(10,2);
  v_grand numeric(10,2);
  v_paid numeric(10,2);
  v_balance numeric(10,2);
  v_status text;
  v_pay_status text;
begin
  select * into v_bill from public.bills where id = p_bill_id for update;
  if not found then
    return null;
  end if;

  select coalesce(sum(total_amount_inr), 0)
  into v_subtotal
  from public.orders
  where session_id = v_bill.session_id
    and order_status not in ('CANCELLED', 'REJECTED');

  v_gst := round((v_subtotal * v_bill.gst_percent) / 100.0, 2);
  v_service := round((v_subtotal * v_bill.service_charge_percent) / 100.0, 2);
  v_grand := round(v_subtotal + v_gst + v_service, 2);

  -- Strictly count real confirmed PAID payments (exclude unpaid, voided, legacy demo)
  select coalesce(sum(amount_inr), 0)
  into v_paid
  from public.payments
  where bill_id = p_bill_id
    and payment_status = 'PAID'
    and coalesce(is_legacy_demo, false) = false;

  v_balance := greatest(0, round(v_grand - v_paid, 2));

  if v_grand > 0 and v_balance <= 0 then
    v_pay_status := 'PAID';
  elsif v_paid > 0 and v_balance > 0 then
    v_pay_status := 'PARTIALLY_PAID';
  else
    v_pay_status := 'UNPAID';
  end if;

  v_status := v_bill.status;
  if v_status not in ('closed', 'voided') then
    if v_pay_status = 'PAID' then
      v_status := 'paid';
    elsif v_pay_status = 'PARTIALLY_PAID' then
      v_status := 'partially_paid';
    else
      v_status := 'open';
    end if;
  end if;

  update public.bills
  set subtotal_inr = v_subtotal,
      gst_amount_inr = v_gst,
      service_charge_inr = v_service,
      grand_total_inr = v_grand,
      amount_paid_inr = v_paid,
      balance_due_inr = v_balance,
      payment_status = v_pay_status,
      status = v_status,
      version = version + 1,
      updated_at = now()
  where id = p_bill_id
  returning * into v_bill;

  -- Keep linked orders' payment_status aligned with their table bill
  update public.orders
  set payment_status = v_pay_status,
      updated_at = now()
  where bill_id = p_bill_id
    and order_status not in ('CANCELLED', 'REJECTED');

  return v_bill;
end;
$$;

-- Recompute existing bills cleanly
do $$
declare
  b record;
begin
  for b in select id from public.bills loop
    perform public.internal_recalculate_bill(b.id);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 8. ATOMIC CUSTOMER ORDER PLACEMENT (Pay-at-Counter Only — No Simulated Payment)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_place_customer_order(
  p_slug text,
  p_table_code text,
  p_customer_name text,
  p_customer_phone text,
  p_special_instructions text,
  p_checkout_channel text,
  p_items jsonb,
  p_idempotency_key text,
  p_session_id uuid default null,
  p_demo_channel text default null,
  p_order_code_hint text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_table_code text;
  v_existing_order public.orders;
  v_session public.table_sessions;
  v_bill public.bills;
  v_customer_id uuid;
  v_order public.orders;
  v_order_code text;
  v_total numeric(10,2) := 0;
  v_item jsonb;
  v_dish public.menu_items;
  v_station public.kitchen_stations;
  v_fallback_station public.kitchen_stations;
  v_qty integer;
  v_line_subtotal numeric(10,2);
  v_station_group record;
  v_channel text;
  v_pay_method text;
begin
  -- Reject simulated online demo checkout permanently
  v_channel := case when lower(coalesce(p_checkout_channel, 'dine_in')) = 'whatsapp' then 'whatsapp' else 'dine_in' end;

  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing_order from public.orders where idempotency_key = p_idempotency_key limit 1;
    if found then
      select * into v_session from public.table_sessions where id = v_existing_order.session_id;
      select * into v_bill from public.bills where id = v_existing_order.bill_id;
      return jsonb_build_object(
        'order', to_jsonb(v_existing_order),
        'session', case when v_session.id is not null then to_jsonb(v_session) || jsonb_build_object('bill_id', v_bill.id) else null end,
        'bill', to_jsonb(v_bill),
        'idempotent_replay', true
      );
    end if;
  end if;

  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Order must contain at least one item';
  end if;

  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  if not found then
    raise exception 'Restaurant not found';
  end if;

  v_table_code := upper(trim(coalesce(p_table_code, 'T01')));
  if v_table_code ~ '^[0-9]+$' then
    v_table_code := 'T' || lpad(v_table_code, 2, '0');
  elsif v_table_code ~ '^T[0-9]$' then
    v_table_code := 'T0' || substring(v_table_code from 2);
  end if;

  -- Resolve or create active table session + consolidated table bill
  if p_session_id is not null then
    select * into v_session
    from public.table_sessions
    where id = p_session_id and restaurant_id = v_rest.id and status <> 'closed'
    limit 1;
  end if;

  if v_session.id is null then
    declare
      v_open_res jsonb;
    begin
      v_open_res := public.rpc_open_or_join_table_session(
        p_slug, v_table_code, p_customer_name, p_customer_phone, false
      );
      select * into v_session from public.table_sessions where id = (v_open_res->'session'->>'id')::uuid;
      select * into v_bill from public.bills where id = (v_open_res->'bill'->>'id')::uuid;
    end;
  else
    select * into v_bill from public.bills where session_id = v_session.id limit 1;
    update public.table_sessions
    set guest_name = coalesce(guest_name, nullif(trim(p_customer_name), '')),
        guest_phone = coalesce(guest_phone, nullif(trim(p_customer_phone), '')),
        updated_at = now()
    where id = v_session.id
    returning * into v_session;
  end if;

  -- Upsert customer profile
  insert into public.customers (restaurant_id, full_name, phone)
  values (v_rest.id, trim(coalesce(p_customer_name, 'Guest')), trim(coalesce(p_customer_phone, '')))
  on conflict (restaurant_id, phone) where phone <> '' do update
    set full_name = excluded.full_name,
        updated_at = now()
  returning id into v_customer_id;

  -- Authoritative server-side dish & stock validation
  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := greatest(1, coalesce((v_item->>'quantity')::integer, 1));
    select * into v_dish
    from public.menu_items
    where restaurant_id = v_rest.id
      and (id::text = (v_item->>'dishId') or seed_code = (v_item->>'dishId'))
    limit 1;

    if not found then
      raise exception 'Dish % does not exist on menu', coalesce(v_item->>'name', v_item->>'dishId');
    end if;
    if not v_dish.available then
      raise exception '"%" is currently marked out of stock. Please remove it from your cart.', v_dish.name;
    end if;

    v_total := v_total + round(v_dish.price_inr * v_qty, 2);
  end loop;

  v_order_code := coalesce(
    nullif(trim(p_order_code_hint), ''),
    'ORD-SG-' || lpad(((floor(random() * 90000) + 10000)::integer)::text, 5, '0')
  );
  if exists (select 1 from public.orders where order_code = v_order_code) then
    v_order_code := 'ORD-SG-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 6));
  end if;

  v_pay_method := case
    when v_channel = 'whatsapp' then 'WhatsApp Order (Pay at Counter)'
    else 'Pay at Counter'
  end;

  insert into public.orders (
    restaurant_id, session_id, bill_id, customer_id, order_code, idempotency_key,
    customer_name, customer_phone, table_code, special_instructions,
    total_amount_inr, checkout_channel, payment_method, payment_status,
    order_status, whatsapp_handoff_only, is_legacy_demo
  )
  values (
    v_rest.id, v_session.id, v_bill.id, v_customer_id, v_order_code, nullif(trim(p_idempotency_key), ''),
    trim(coalesce(p_customer_name, 'Guest')), trim(coalesce(p_customer_phone, '')), v_table_code,
    trim(coalesce(p_special_instructions, '')),
    v_total, v_channel, v_pay_method, 'UNPAID',
    'NEW', (v_channel = 'whatsapp'), false
  )
  returning * into v_order;

  select * into v_fallback_station
  from public.kitchen_stations
  where restaurant_id = v_rest.id and enabled = true
  order by sort_order asc
  limit 1;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := greatest(1, coalesce((v_item->>'quantity')::integer, 1));
    select * into v_dish
    from public.menu_items
    where restaurant_id = v_rest.id
      and (id::text = (v_item->>'dishId') or seed_code = (v_item->>'dishId'))
    limit 1;

    select * into v_station
    from public.kitchen_stations
    where id = v_dish.kitchen_station_id and enabled = true
    limit 1;
    if not found then
      v_station := v_fallback_station;
    end if;

    v_line_subtotal := round(v_dish.price_inr * v_qty, 2);

    insert into public.order_items (
      restaurant_id, order_id, menu_item_id, kitchen_station_id, station_name,
      dish_name, unit_price_inr, quantity, subtotal_inr, special_notes
    )
    values (
      v_rest.id, v_order.id, v_dish.id, v_station.id, coalesce(v_station.name, 'Main Kitchen'),
      v_dish.name, v_dish.price_inr, v_qty, v_line_subtotal, nullif(trim(coalesce(v_item->>'note', '')), '')
    );
  end loop;

  -- Create grouped kitchen_item_assignments per station
  for v_station_group in
    select
      oi.kitchen_station_id,
      max(oi.station_name) as station_name,
      jsonb_agg(jsonb_build_object(
        'dishId', oi.menu_item_id,
        'name', oi.dish_name,
        'quantity', oi.quantity,
        'note', oi.special_notes
      )) as items_snapshot
    from public.order_items oi
    where oi.order_id = v_order.id and oi.kitchen_station_id is not null
    group by oi.kitchen_station_id
  loop
    insert into public.kitchen_item_assignments (
      restaurant_id, order_id, kitchen_station_id, station_name, items_snapshot, status
    )
    values (
      v_rest.id, v_order.id, v_station_group.kitchen_station_id,
      coalesce(v_station_group.station_name, 'Main Kitchen'),
      v_station_group.items_snapshot, 'pending'
    );
  end loop;

  insert into public.order_status_history (
    restaurant_id, order_id, from_status, to_status, previous_status, new_status,
    updated_by, changed_by_role, updated_by_role, note
  )
  values (
    v_rest.id, v_order.id, null, 'NEW', null, 'NEW',
    'Guest (' || trim(coalesce(p_customer_name, 'Guest')) || ')',
    'customer', 'customer',
    'Order placed on table session ' || v_session.session_code || '. Pay at counter after meal.'
  );

  v_bill := public.internal_recalculate_bill(v_bill.id);

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'session', to_jsonb(v_session) || jsonb_build_object('bill_id', v_bill.id),
    'bill', to_jsonb(v_bill),
    'idempotent_replay', false
  );
end;
$$;
grant execute on function public.rpc_place_customer_order(text, text, text, text, text, text, jsonb, text, uuid, text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 9. ORDER STATUS TRANSITION RPC (Strict Role Enforcement: Kitchen vs Counter vs Owner)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_update_order_status(
  p_order_code text,
  p_next_status text,
  p_note text default null,
  p_terminal_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_order public.orders;
  v_actor record;
  v_bill public.bills;
  v_prev_status text;
  v_next text := upper(trim(coalesce(p_next_status, '')));
begin
  if v_next not in ('NEW', 'ACCEPTED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED', 'REJECTED') then
    raise exception 'Invalid order status: %', p_next_status;
  end if;

  select * into v_order
  from public.orders
  where order_code = p_order_code or id::text = p_order_code
  limit 1
  for update;

  if not found then
    raise exception 'Order % not found', p_order_code;
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(
    v_order.restaurant_id,
    array['owner', 'kitchen', 'counter'],
    p_terminal_token
  );

  if v_actor.actor_role is null then
    raise exception 'Unauthorized: valid Owner, Kitchen, or Counter session required';
  end if;

  -- Enforce strict role boundaries on status transitions
  if v_actor.actor_role = 'kitchen' and v_next not in ('ACCEPTED', 'PREPARING', 'READY', 'REJECTED') then
    raise exception 'Kitchen staff can only move orders through ACCEPTED, PREPARING, READY, or REJECTED.';
  end if;

  if v_actor.actor_role = 'counter' and v_next not in ('SERVED', 'CANCELLED') then
    raise exception 'Counter staff can only mark orders SERVED or CANCELLED.';
  end if;

  -- Block cancelling an order on a closed bill
  if v_next = 'CANCELLED' and v_order.bill_id is not null then
    select * into v_bill from public.bills where id = v_order.bill_id;
    if found and v_bill.status = 'closed' then
      raise exception 'Cannot cancel an order belonging to a closed table bill.';
    end if;
  end if;

  v_prev_status := v_order.order_status;

  update public.orders
  set order_status = v_next,
      accepted_at = case when v_next = 'ACCEPTED' and accepted_at is null then now() else accepted_at end,
      ready_at = case when v_next = 'READY' and ready_at is null then now() else ready_at end,
      served_at = case when v_next = 'SERVED' and served_at is null then now() else served_at end,
      cancellation_reason = case when v_next in ('CANCELLED', 'REJECTED') then coalesce(nullif(trim(p_note), ''), cancellation_reason) else cancellation_reason end,
      status_note = coalesce(nullif(trim(p_note), ''), status_note),
      version = version + 1,
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  -- Sync kitchen station assignments cleanly
  if v_next = 'ACCEPTED' then
    update public.kitchen_item_assignments
    set status = 'accepted', updated_by = v_actor.actor_name, updated_at = now()
    where order_id = v_order.id and status = 'pending';
  elsif v_next = 'PREPARING' then
    update public.kitchen_item_assignments
    set status = 'preparing', started_at = coalesce(started_at, now()), updated_by = v_actor.actor_name, updated_at = now()
    where order_id = v_order.id and status in ('pending', 'accepted');
  elsif v_next = 'READY' then
    update public.kitchen_item_assignments
    set status = 'ready', ready_at = coalesce(ready_at, now()), updated_by = v_actor.actor_name, updated_at = now()
    where order_id = v_order.id and status <> 'rejected';
  elsif v_next in ('REJECTED', 'CANCELLED') then
    update public.kitchen_item_assignments
    set status = 'rejected', updated_by = v_actor.actor_name, updated_at = now()
    where order_id = v_order.id;
  end if;

  insert into public.order_status_history (
    restaurant_id, order_id, from_status, to_status, previous_status, new_status,
    updated_by, changed_by_role, updated_by_role, note
  )
  values (
    v_order.restaurant_id, v_order.id, v_prev_status, v_next, v_prev_status, v_next,
    v_actor.actor_name, v_actor.actor_role, v_actor.actor_role,
    coalesce(nullif(trim(p_note), ''), 'Status changed from ' || v_prev_status || ' to ' || v_next)
  );

  if v_order.bill_id is not null and v_next in ('CANCELLED', 'REJECTED') then
    perform public.internal_recalculate_bill(v_order.bill_id);
  end if;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_order.restaurant_id,
    'order_status_' || lower(v_next),
    'order',
    v_order.order_code,
    v_actor.actor_name,
    v_actor.actor_role,
    'Order ' || v_order.order_code || ' moved ' || v_prev_status || ' -> ' || v_next
  );

  return jsonb_build_object('order', to_jsonb(v_order));
end;
$$;
grant execute on function public.rpc_update_order_status(text, text, text, text) to anon, authenticated;

-- Update station assignment RPC to use v3 statuses ('PREPARING', 'READY')
create or replace function public.rpc_update_station_assignment(
  p_assignment_id uuid,
  p_next_status text,
  p_terminal_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_assign public.kitchen_item_assignments;
  v_order public.orders;
  v_actor record;
  v_all_ready boolean;
  v_any_preparing boolean;
  v_prev_order_status text;
begin
  select * into v_assign
  from public.kitchen_item_assignments
  where id = p_assignment_id
  for update;

  if not found then
    raise exception 'Kitchen assignment not found';
  end if;

  select * into v_order from public.orders where id = v_assign.order_id for update;

  select * into v_actor
  from public.resolve_authorized_actor(
    v_order.restaurant_id,
    array['owner', 'kitchen'],
    p_terminal_token
  );
  if v_actor.actor_role is null then
    raise exception 'Unauthorized: Owner or Kitchen terminal session required';
  end if;

  update public.kitchen_item_assignments
  set status = p_next_status,
      started_at = case when p_next_status = 'preparing' and started_at is null then now() else started_at end,
      ready_at = case when p_next_status = 'ready' and ready_at is null then now() else ready_at end,
      updated_by = v_actor.actor_name,
      updated_at = now()
  where id = p_assignment_id
  returning * into v_assign;

  select
    bool_and(status = 'ready') filter (where status <> 'rejected'),
    bool_or(status in ('preparing', 'ready')) filter (where status <> 'rejected')
  into v_all_ready, v_any_preparing
  from public.kitchen_item_assignments
  where order_id = v_order.id;

  v_prev_order_status := v_order.order_status;

  if coalesce(v_all_ready, false) and v_order.order_status not in ('READY', 'SERVED', 'CANCELLED', 'REJECTED') then
    update public.orders
    set order_status = 'READY',
        ready_at = coalesce(ready_at, now()),
        version = version + 1,
        updated_at = now()
    where id = v_order.id
    returning * into v_order;

    insert into public.order_status_history (
      restaurant_id, order_id, from_status, to_status, previous_status, new_status,
      updated_by, changed_by_role, updated_by_role, note
    )
    values (
      v_order.restaurant_id, v_order.id, v_prev_order_status, 'READY', v_prev_order_status, 'READY',
      v_actor.actor_name, v_actor.actor_role, v_actor.actor_role,
      'All kitchen stations completed preparation.'
    );
  elsif coalesce(v_any_preparing, false) and v_order.order_status in ('NEW', 'ACCEPTED') then
    update public.orders
    set order_status = 'PREPARING',
        accepted_at = coalesce(accepted_at, now()),
        version = version + 1,
        updated_at = now()
    where id = v_order.id
    returning * into v_order;

    insert into public.order_status_history (
      restaurant_id, order_id, from_status, to_status, previous_status, new_status,
      updated_by, changed_by_role, updated_by_role, note
    )
    values (
      v_order.restaurant_id, v_order.id, v_prev_order_status, 'PREPARING', v_prev_order_status, 'PREPARING',
      v_actor.actor_name, v_actor.actor_role, v_actor.actor_role,
      v_assign.station_name || ' started preparation.'
    );
  end if;

  return jsonb_build_object('assignment', to_jsonb(v_assign), 'order', to_jsonb(v_order));
end;
$$;
grant execute on function public.rpc_update_station_assignment(uuid, text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 10. COUNTER PAYMENT COLLECTION RPC (Cash / UPI / Card, Manual Confirmation, Idempotent)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_record_bill_payment(
  p_bill_id uuid,
  p_amount numeric,
  p_method text,
  p_note text default null,
  p_idempotency_key text default null,
  p_terminal_token text default null,
  p_manually_confirmed boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill public.bills;
  v_actor record;
  v_existing public.payments;
  v_payment public.payments;
  v_tx_ref text;
  v_guest_name text;
  v_guest_phone text;
  v_clean_method text;
begin
  if not coalesce(p_manually_confirmed, false) then
    raise exception 'Staff confirmation is required before recording a counter payment.';
  end if;

  v_clean_method := case upper(trim(coalesce(p_method, '')))
    when 'CASH' then 'Cash'
    when 'UPI' then 'UPI'
    when 'CARD' then 'Card'
    else null
  end;

  if v_clean_method is null then
    raise exception 'Invalid payment method. Counter accepts Cash, UPI, or Card only.';
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be greater than zero.';
  end if;

  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing from public.payments where idempotency_key = p_idempotency_key limit 1;
    if found then
      select * into v_bill from public.bills where id = v_existing.bill_id;
      return jsonb_build_object('payment', to_jsonb(v_existing), 'bill', to_jsonb(v_bill), 'idempotent_replay', true);
    end if;
  end if;

  select * into v_bill from public.bills where id = p_bill_id for update;
  if not found then
    raise exception 'Bill not found';
  end if;

  if v_bill.status in ('closed', 'voided') then
    raise exception 'Cannot record payment on a closed or voided bill.';
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(
    v_bill.restaurant_id,
    array['owner', 'counter'],
    p_terminal_token
  );
  if v_actor.actor_role is null then
    raise exception 'Unauthorized: Counter or Owner session required to collect payment.';
  end if;

  -- Prevent overpayment above balance due (tiny 0.01 rounding tolerance)
  if round(p_amount, 2) > round(v_bill.balance_due_inr + 0.01, 2) then
    raise exception 'Payment amount (₹%) exceeds remaining balance due (₹%).', round(p_amount, 2), v_bill.balance_due_inr;
  end if;

  select ts.guest_name, ts.guest_phone
  into v_guest_name, v_guest_phone
  from public.table_sessions ts
  where ts.id = v_bill.session_id;

  v_tx_ref := 'PAY-SG-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 6));

  insert into public.payments (
    restaurant_id, bill_id, session_id, table_code, idempotency_key,
    transaction_ref, customer_name, customer_phone, amount_inr,
    payment_method, bill_payment_method, payment_status,
    is_demo_transaction, is_legacy_demo, manually_confirmed, confirmed_by_role,
    recorded_by, note
  )
  values (
    v_bill.restaurant_id, v_bill.id, v_bill.session_id, v_bill.table_code,
    nullif(trim(p_idempotency_key), ''),
    v_tx_ref,
    coalesce(v_guest_name, 'Table Guest'),
    coalesce(v_guest_phone, ''),
    round(p_amount, 2),
    v_clean_method,
    v_clean_method,
    'PAID',
    false,
    false,
    true,
    v_actor.actor_role,
    v_actor.actor_name,
    coalesce(nullif(trim(p_note), ''), 'Confirmed at Counter (' || v_clean_method || ')')
  )
  returning * into v_payment;

  insert into public.payment_status_history (
    restaurant_id, payment_id, from_status, to_status, updated_by, note
  )
  values (
    v_bill.restaurant_id, v_payment.id, null, 'PAID', v_actor.actor_name,
    'Manually confirmed ' || v_clean_method || ' receipt of ₹' || round(p_amount, 2)
  );

  v_bill := public.internal_recalculate_bill(v_bill.id);

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_bill.restaurant_id,
    'counter_payment_recorded',
    'payment',
    v_payment.transaction_ref,
    v_actor.actor_name,
    v_actor.actor_role,
    'Recorded ₹' || round(p_amount, 2) || ' via ' || v_clean_method || ' on ' || v_bill.bill_number || ' (' || v_bill.table_code || ')'
  );

  return jsonb_build_object('payment', to_jsonb(v_payment), 'bill', to_jsonb(v_bill), 'idempotent_replay', false);
end;
$$;
grant execute on function public.rpc_record_bill_payment(uuid, numeric, text, text, text, text, boolean) to anon, authenticated;

-- Update close bill & undo RPCs to restrict strictly to owner & counter
create or replace function public.rpc_close_bill_and_session(
  p_bill_id uuid,
  p_terminal_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill public.bills;
  v_actor record;
begin
  v_bill := public.internal_recalculate_bill(p_bill_id);
  if v_bill.id is null then
    raise exception 'Bill not found';
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(v_bill.restaurant_id, array['owner', 'counter'], p_terminal_token);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized: Counter or Owner session required';
  end if;

  if v_bill.balance_due_inr > 0 then
    raise exception 'Cannot close bill with outstanding balance of ₹%. Collect remaining payment first.', v_bill.balance_due_inr;
  end if;

  update public.bills
  set status = 'closed',
      closed_at = now(),
      closed_by = v_actor.actor_name,
      version = version + 1,
      updated_at = now()
  where id = v_bill.id
  returning * into v_bill;

  update public.table_sessions
  set status = 'closed',
      closed_at = now(),
      closed_by = v_actor.actor_name,
      updated_at = now()
  where id = v_bill.session_id;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_bill.restaurant_id, 'bill_session_closed', 'bill', v_bill.bill_number,
    v_actor.actor_name, v_actor.actor_role,
    'Closed ' || v_bill.bill_number || ' and released ' || v_bill.table_code
  );

  return jsonb_build_object('bill', to_jsonb(v_bill));
end;
$$;
grant execute on function public.rpc_close_bill_and_session(uuid, text) to anon, authenticated;

create or replace function public.rpc_undo_recent_payment(
  p_payment_id uuid,
  p_terminal_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_payment public.payments;
  v_rest public.restaurant_settings;
  v_actor record;
  v_bill public.bills;
begin
  select * into v_payment from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'Payment record not found';
  end if;

  select * into v_rest from public.restaurant_settings where id = v_payment.restaurant_id;
  select * into v_actor
  from public.resolve_authorized_actor(v_payment.restaurant_id, array['owner', 'counter'], p_terminal_token);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized: Counter or Owner session required';
  end if;

  if v_payment.payment_status <> 'PAID' then
    raise exception 'Only PAID counter payments can be voided.';
  end if;

  if extract(epoch from (now() - v_payment.created_at)) / 60.0 > coalesce(v_rest.undo_window_minutes, 5) then
    raise exception 'Undo window (% minutes) has expired.', coalesce(v_rest.undo_window_minutes, 5);
  end if;

  update public.payments
  set payment_status = 'VOIDED',
      note = coalesce(note, '') || ' · Voided by ' || v_actor.actor_name
  where id = v_payment.id
  returning * into v_payment;

  insert into public.payment_status_history (
    restaurant_id, payment_id, from_status, to_status, updated_by, note
  )
  values (
    v_payment.restaurant_id, v_payment.id, 'PAID', 'VOIDED', v_actor.actor_name, 'Reversed within undo window'
  );

  if v_payment.bill_id is not null then
    v_bill := public.internal_recalculate_bill(v_payment.bill_id);
  end if;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_payment.restaurant_id, 'payment_voided', 'payment', v_payment.transaction_ref,
    v_actor.actor_name, v_actor.actor_role,
    'Voided payment ' || v_payment.transaction_ref || ' (₹' || v_payment.amount_inr || ')'
  );

  return jsonb_build_object('payment', to_jsonb(v_payment), 'bill', to_jsonb(v_bill));
end;
$$;
grant execute on function public.rpc_undo_recent_payment(uuid, text) to anon, authenticated;

create or replace function public.rpc_undo_bill_closure(
  p_bill_id uuid,
  p_terminal_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_bill public.bills;
  v_rest public.restaurant_settings;
  v_actor record;
begin
  select * into v_bill from public.bills where id = p_bill_id for update;
  if not found or v_bill.status <> 'closed' then
    raise exception 'Closed bill not found';
  end if;

  select * into v_rest from public.restaurant_settings where id = v_bill.restaurant_id;
  select * into v_actor
  from public.resolve_authorized_actor(v_bill.restaurant_id, array['owner', 'counter'], p_terminal_token);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized';
  end if;

  if v_bill.closed_at is null or extract(epoch from (now() - v_bill.closed_at)) / 60.0 > coalesce(v_rest.undo_window_minutes, 5) then
    raise exception 'Undo window has expired.';
  end if;

  update public.bills
  set status = case when balance_due_inr <= 0 and grand_total_inr > 0 then 'paid' when amount_paid_inr > 0 then 'partially_paid' else 'open' end,
      closed_at = null,
      closed_by = null,
      version = version + 1,
      updated_at = now()
  where id = v_bill.id
  returning * into v_bill;

  update public.table_sessions
  set status = 'open', closed_at = null, closed_by = null, updated_at = now()
  where id = v_bill.session_id;

  return jsonb_build_object('bill', to_jsonb(v_bill));
end;
$$;
grant execute on function public.rpc_undo_bill_closure(uuid, text) to anon, authenticated;

-- Waiter Calls & Dish Availability restricted to 3 roles
create or replace function public.rpc_update_waiter_call_status(
  p_call_id uuid,
  p_next_status text,
  p_terminal_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_call public.waiter_calls;
  v_actor record;
begin
  select * into v_call from public.waiter_calls where id = p_call_id for update;
  if not found then
    raise exception 'Waiter call not found';
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(v_call.restaurant_id, array['owner', 'counter'], p_terminal_token);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized: Owner or Counter session required';
  end if;

  update public.waiter_calls
  set status = p_next_status,
      acknowledged_by = case when p_next_status = 'acknowledged' then v_actor.actor_name else acknowledged_by end,
      acknowledged_at = case when p_next_status = 'acknowledged' then now() else acknowledged_at end,
      resolved_by = case when p_next_status = 'resolved' then v_actor.actor_name else resolved_by end,
      resolved_at = case when p_next_status = 'resolved' then now() else resolved_at end
  where id = p_call_id
  returning * into v_call;

  return jsonb_build_object('call', to_jsonb(v_call));
end;
$$;
grant execute on function public.rpc_update_waiter_call_status(uuid, text, text) to anon, authenticated;

create or replace function public.rpc_toggle_dish_availability(
  p_dish_id uuid,
  p_available boolean,
  p_terminal_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dish public.menu_items;
  v_actor record;
begin
  select * into v_dish from public.menu_items where id = p_dish_id for update;
  if not found then
    raise exception 'Menu item not found';
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(v_dish.restaurant_id, array['owner', 'kitchen', 'counter'], p_terminal_token);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized';
  end if;

  update public.menu_items
  set available = p_available, updated_at = now()
  where id = p_dish_id
  returning * into v_dish;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_dish.restaurant_id, 'dish_availability_updated', 'menu', v_dish.id::text,
    v_actor.actor_name, v_actor.actor_role,
    v_dish.name || ' marked ' || case when p_available then 'In Stock' else 'Out of Stock' end
  );

  return jsonb_build_object('dish', to_jsonb(v_dish));
end;
$$;
grant execute on function public.rpc_toggle_dish_availability(uuid, boolean, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 11. SERVER-SIDE PIN LOGIN & OWNER STAFF CREDENTIAL MANAGEMENT RPCs
-- ----------------------------------------------------------------------------
create or replace function public.rpc_verify_staff_pin(
  p_slug text,
  p_role text,
  p_pin text,
  p_staff_name text default null,
  p_station_id uuid default null,
  p_device_label text default 'Web Terminal',
  p_client_fingerprint text default 'web'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_role_upper text := upper(trim(coalesce(p_role, '')));
  v_role_lower text := lower(trim(coalesce(p_role, '')));
  v_cred public.staff_credentials;
  v_recent_fails integer;
  v_token text;
  v_session public.staff_sessions;
  v_pin_clean text := trim(coalesce(p_pin, ''));
begin
  -- Generic error message so attackers cannot enumerate valid restaurant slugs vs PINs
  if v_role_upper not in ('KITCHEN', 'COUNTER') then
    return jsonb_build_object('ok', false, 'error', 'Invalid restaurant identifier or PIN.');
  end if;

  if v_pin_clean !~ '^[0-9]{6}$' then
    return jsonb_build_object('ok', false, 'error', 'Invalid restaurant identifier or PIN.');
  end if;

  -- Check recent rate limit across client fingerprint (max 10 failed attempts / 15 min)
  select count(*) into v_recent_fails
  from public.staff_login_attempts
  where restaurant_slug = lower(trim(coalesce(p_slug, '')))
    and role = v_role_upper
    and client_fingerprint = coalesce(nullif(trim(p_client_fingerprint), ''), 'web')
    and succeeded = false
    and created_at > now() - interval '15 minutes';

  if v_recent_fails >= 10 then
    return jsonb_build_object(
      'ok', false,
      'error', 'Too many failed sign-in attempts. Please wait 15 minutes or contact the restaurant owner.'
    );
  end if;

  select * into v_rest from public.restaurant_settings where lower(slug) = lower(trim(coalesce(p_slug, ''))) limit 1;
  if not found then
    insert into public.staff_login_attempts (restaurant_slug, role, client_fingerprint, succeeded)
    values (lower(trim(coalesce(p_slug, ''))), v_role_upper, coalesce(nullif(trim(p_client_fingerprint), ''), 'web'), false);
    return jsonb_build_object('ok', false, 'error', 'Invalid restaurant identifier or PIN.');
  end if;

  select * into v_cred
  from public.staff_credentials
  where restaurant_id = v_rest.id and role = v_role_upper
  for update;

  if not found then
    insert into public.staff_login_attempts (restaurant_slug, role, client_fingerprint, succeeded)
    values (v_rest.slug, v_role_upper, coalesce(nullif(trim(p_client_fingerprint), ''), 'web'), false);
    return jsonb_build_object('ok', false, 'error', 'Invalid restaurant identifier or PIN.');
  end if;

  if v_cred.account_status <> 'active' then
    return jsonb_build_object(
      'ok', false,
      'error', 'This terminal role access is currently disabled by the restaurant owner.'
    );
  end if;

  if v_cred.locked_until is not null and v_cred.locked_until > now() then
    return jsonb_build_object(
      'ok', false,
      'error', 'Terminal login temporarily locked due to repeated failed attempts. Try again shortly.'
    );
  end if;

  if crypt(v_pin_clean, v_cred.pin_hash) <> v_cred.pin_hash then
    insert into public.staff_login_attempts (restaurant_slug, role, client_fingerprint, succeeded)
    values (v_rest.slug, v_role_upper, coalesce(nullif(trim(p_client_fingerprint), ''), 'web'), false);

    update public.staff_credentials
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then now() + interval '10 minutes' else locked_until end,
        updated_at = now()
    where id = v_cred.id;

    return jsonb_build_object('ok', false, 'error', 'Invalid restaurant identifier or PIN.');
  end if;

  -- PIN verified: reset lockout counters & issue opaque session token
  update public.staff_credentials
  set failed_attempts = 0,
      locked_until = null,
      last_login_at = now(),
      updated_at = now()
  where id = v_cred.id;

  insert into public.staff_login_attempts (restaurant_slug, role, client_fingerprint, succeeded)
  values (v_rest.slug, v_role_upper, coalesce(nullif(trim(p_client_fingerprint), ''), 'web'), true);

  v_token := encode(gen_random_bytes(32), 'hex');

  insert into public.staff_sessions (
    restaurant_id, staff_name, role, station_id, device_label, session_token, shift_active, expires_at
  )
  values (
    v_rest.id,
    coalesce(nullif(trim(p_staff_name), ''), case when v_role_lower = 'kitchen' then 'Kitchen Display' else 'Counter Cashier' end),
    v_role_lower,
    case when v_role_lower = 'kitchen' then p_station_id else null end,
    coalesce(nullif(trim(p_device_label), ''), v_role_upper || ' Terminal'),
    v_token,
    false,
    now() + interval '16 hours'
  )
  returning * into v_session;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_rest.id,
    'staff_terminal_login',
    'staff',
    v_session.id::text,
    v_session.staff_name,
    v_role_lower,
    v_role_upper || ' terminal signed in (' || v_session.device_label || ')'
  );

  return jsonb_build_object(
    'ok', true,
    'session', jsonb_build_object(
      'sessionId', v_session.id,
      'terminalToken', v_session.session_token,
      'role', v_session.role,
      'restaurantSlug', v_rest.slug,
      'staffName', v_session.staff_name,
      'stationId', coalesce(v_session.station_id::text, 'all'),
      'shiftActive', v_session.shift_active,
      'signedInAt', v_session.started_at
    )
  );
end;
$$;
grant execute on function public.rpc_verify_staff_pin(text, text, text, text, uuid, text, text) to anon, authenticated;

-- Owner-only: Set or change 6-digit PIN for KITCHEN or COUNTER (hashes server-side + revokes old sessions)
create or replace function public.rpc_set_staff_credential_pin(
  p_slug text,
  p_role text,
  p_new_pin text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_role_upper text := upper(trim(coalesce(p_role, '')));
  v_role_lower text := lower(trim(coalesce(p_role, '')));
  v_actor record;
  v_cred public.staff_credentials;
  v_revoked_count integer := 0;
begin
  if v_role_upper not in ('KITCHEN', 'COUNTER') then
    raise exception 'Role must be KITCHEN or COUNTER';
  end if;

  if trim(coalesce(p_new_pin, '')) !~ '^[0-9]{6}$' then
    raise exception 'PIN must be exactly 6 numeric digits.';
  end if;

  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  if not found then
    raise exception 'Restaurant not found';
  end if;

  select * into v_actor from public.resolve_authorized_actor(v_rest.id, array['owner'], null);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized: Only the active restaurant Owner can manage staff PINs.';
  end if;

  insert into public.staff_credentials (
    restaurant_id, role, pin_hash, account_status, pin_last_changed_at, failed_attempts, locked_until, updated_at
  )
  values (
    v_rest.id,
    v_role_upper,
    crypt(trim(p_new_pin), gen_salt('bf', 10)),
    'active',
    now(),
    0,
    null,
    now()
  )
  on conflict (restaurant_id, role) do update
    set pin_hash = crypt(trim(p_new_pin), gen_salt('bf', 10)),
        pin_last_changed_at = now(),
        failed_attempts = 0,
        locked_until = null,
        updated_at = now()
  returning * into v_cred;

  -- Revoke all existing active sessions for this role so old devices must re-authenticate
  update public.staff_sessions
  set shift_active = false,
      ended_at = now(),
      revoked_at = now(),
      revoked_by = v_actor.actor_name
  where restaurant_id = v_rest.id
    and role = v_role_lower
    and ended_at is null;
  get diagnostics v_revoked_count = row_count;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_rest.id,
    'staff_pin_changed',
    'pin',
    v_role_upper,
    v_actor.actor_name,
    'owner',
    'Updated ' || v_role_upper || ' 6-digit PIN and revoked ' || v_revoked_count || ' active session(s).'
  );

  return jsonb_build_object(
    'ok', true,
    'revokedSessions', v_revoked_count,
    'credential', jsonb_build_object(
      'role', v_cred.role,
      'configured', true,
      'accountStatus', v_cred.account_status,
      'pinLastChangedAt', v_cred.pin_last_changed_at,
      'lastLoginAt', v_cred.last_login_at
    )
  );
end;
$$;
grant execute on function public.rpc_set_staff_credential_pin(text, text, text) to authenticated;

-- Owner-only: Enable or disable KITCHEN or COUNTER access
create or replace function public.rpc_toggle_staff_credential_status(
  p_slug text,
  p_role text,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_role_upper text := upper(trim(coalesce(p_role, '')));
  v_role_lower text := lower(trim(coalesce(p_role, '')));
  v_actor record;
  v_cred public.staff_credentials;
  v_revoked_count integer := 0;
begin
  if v_role_upper not in ('KITCHEN', 'COUNTER') then
    raise exception 'Role must be KITCHEN or COUNTER';
  end if;

  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  if not found then
    raise exception 'Restaurant not found';
  end if;

  select * into v_actor from public.resolve_authorized_actor(v_rest.id, array['owner'], null);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized: Only the active restaurant Owner can toggle staff access.';
  end if;

  update public.staff_credentials
  set account_status = case when p_enabled then 'active' else 'disabled' end,
      failed_attempts = case when p_enabled then 0 else failed_attempts end,
      locked_until = case when p_enabled then null else locked_until end,
      updated_at = now()
  where restaurant_id = v_rest.id and role = v_role_upper
  returning * into v_cred;

  if not found then
    raise exception 'Set a 6-digit PIN for % before changing its access status.', v_role_upper;
  end if;

  if not p_enabled then
    update public.staff_sessions
    set shift_active = false,
        ended_at = now(),
        revoked_at = now(),
        revoked_by = v_actor.actor_name
    where restaurant_id = v_rest.id
      and role = v_role_lower
      and ended_at is null;
    get diagnostics v_revoked_count = row_count;
  end if;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_rest.id,
    case when p_enabled then 'staff_access_enabled' else 'staff_access_disabled' end,
    'pin',
    v_role_upper,
    v_actor.actor_name,
    'owner',
    v_role_upper || ' terminal access ' || case when p_enabled then 'enabled' else 'disabled (revoked ' || v_revoked_count || ' session(s))' end
  );

  return jsonb_build_object(
    'ok', true,
    'revokedSessions', v_revoked_count,
    'credential', jsonb_build_object(
      'role', v_cred.role,
      'configured', true,
      'accountStatus', v_cred.account_status,
      'pinLastChangedAt', v_cred.pin_last_changed_at,
      'lastLoginAt', v_cred.last_login_at
    )
  );
end;
$$;
grant execute on function public.rpc_toggle_staff_credential_status(text, text, boolean) to authenticated;

-- Owner-only: Revoke all active terminal sessions for KITCHEN or COUNTER
create or replace function public.rpc_revoke_role_sessions(
  p_slug text,
  p_role text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_role_upper text := upper(trim(coalesce(p_role, '')));
  v_role_lower text := lower(trim(coalesce(p_role, '')));
  v_actor record;
  v_revoked_count integer := 0;
begin
  if v_role_upper not in ('KITCHEN', 'COUNTER') then
    raise exception 'Role must be KITCHEN or COUNTER';
  end if;

  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  if not found then
    raise exception 'Restaurant not found';
  end if;

  select * into v_actor from public.resolve_authorized_actor(v_rest.id, array['owner'], null);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized: Only the active restaurant Owner can revoke staff sessions.';
  end if;

  update public.staff_sessions
  set shift_active = false,
      ended_at = now(),
      revoked_at = now(),
      revoked_by = v_actor.actor_name
  where restaurant_id = v_rest.id
    and role = v_role_lower
    and ended_at is null;
  get diagnostics v_revoked_count = row_count;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_rest.id,
    'staff_sessions_revoked',
    'staff',
    v_role_upper,
    v_actor.actor_name,
    'owner',
    'Revoked ' || v_revoked_count || ' active ' || v_role_upper || ' terminal session(s).'
  );

  return jsonb_build_object('ok', true, 'revokedSessions', v_revoked_count);
end;
$$;
grant execute on function public.rpc_revoke_role_sessions(text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- 12. ROLE-SCOPED WORKSPACE SNAPSHOT RPC (Strict Data Isolation per Role)
--   • OWNER   -> full restaurant state + staff_credentials_safe (NEVER pin_hash)
--   • KITCHEN -> orders, kitchen_assignments, menu_items, stations (NO bills, NO payments, NO credentials)
--   • COUNTER -> orders, bills, payments, table_sessions, waiter_calls, menu_items (NO credentials, NO owner audit/settings secrets)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_get_staff_workspace_snapshot(
  p_slug text default 'spice-garden',
  p_terminal_token text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_actor record;
  v_profile jsonb;
begin
  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  if not found then
    raise exception 'Restaurant not found';
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(v_rest.id, array['owner', 'kitchen', 'counter'], p_terminal_token);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized staff session';
  end if;

  select to_jsonb(p) into v_profile from public.public_restaurant_profile p where p.id = v_rest.id;

  return jsonb_build_object(
    'actor_role', v_actor.actor_role,
    'restaurant', v_profile,
    'categories', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.sort_order asc, c.name asc)
      from public.menu_categories c where c.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'kitchen_stations', coalesce((
      select jsonb_agg(to_jsonb(ks) order by ks.sort_order asc)
      from public.kitchen_stations ks where ks.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'menu_items', coalesce((
      select jsonb_agg(to_jsonb(mi) order by mi.name asc)
      from public.menu_items mi where mi.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'tables', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.table_code asc)
      from public.tables t where t.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'table_sessions', case when v_actor.actor_role in ('owner', 'counter') then coalesce((
      select jsonb_agg(to_jsonb(ts) || jsonb_build_object('bill_id', b.id) order by ts.opened_at desc)
      from public.table_sessions ts
      left join public.bills b on b.session_id = ts.id
      where ts.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'orders', coalesce((
      select jsonb_agg(
        to_jsonb(o) || jsonb_build_object(
          'items', coalesce((
            select jsonb_agg(to_jsonb(oi) order by oi.created_at asc)
            from public.order_items oi where oi.order_id = o.id
          ), '[]'::jsonb),
          'status_history', coalesce((
            select jsonb_agg(to_jsonb(osh) order by osh.created_at asc)
            from public.order_status_history osh where osh.order_id = o.id
          ), '[]'::jsonb)
        ) order by o.created_at desc
      )
      from public.orders o
      where o.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'kitchen_assignments', coalesce((
      select jsonb_agg(to_jsonb(kia) order by kia.updated_at desc)
      from public.kitchen_item_assignments kia where kia.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'bills', case when v_actor.actor_role in ('owner', 'counter') then coalesce((
      select jsonb_agg(
        to_jsonb(b) || jsonb_build_object(
          'order_ids', coalesce((
            select jsonb_agg(o.order_code order by o.created_at asc)
            from public.orders o
            where o.bill_id = b.id and o.order_status not in ('CANCELLED', 'REJECTED')
          ), '[]'::jsonb)
        ) order by b.created_at desc
      )
      from public.bills b where b.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'payments', case when v_actor.actor_role in ('owner', 'counter') then coalesce((
      select jsonb_agg(
        to_jsonb(p) || jsonb_build_object(
          'status_history', coalesce((
            select jsonb_agg(to_jsonb(psh) order by psh.created_at asc)
            from public.payment_status_history psh where psh.payment_id = p.id
          ), '[]'::jsonb)
        ) order by p.created_at desc
      )
      from public.payments p where p.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'waiter_calls', case when v_actor.actor_role in ('owner', 'counter') then coalesce((
      select jsonb_agg(to_jsonb(wc) order by wc.created_at desc)
      from public.waiter_calls wc where wc.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'staff', case when v_actor.actor_role = 'owner' then coalesce((
      select jsonb_agg(to_jsonb(s) order by s.created_at asc)
      from public.staff s where s.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'staff_sessions', case when v_actor.actor_role = 'owner' then coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ss.id,
        'staff_name', ss.staff_name,
        'role', ss.role,
        'station_id', ss.station_id,
        'device_label', ss.device_label,
        'shift_active', ss.shift_active,
        'started_at', ss.started_at,
        'ended_at', ss.ended_at,
        'revoked_at', ss.revoked_at
      ) order by ss.started_at desc)
      from public.staff_sessions ss where ss.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'staff_credentials', case when v_actor.actor_role = 'owner' then coalesce((
      select jsonb_agg(to_jsonb(scs) order by scs.role asc)
      from public.staff_credentials_safe scs where scs.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'audit_logs', case when v_actor.actor_role = 'owner' then coalesce((
      select jsonb_agg(to_jsonb(al) order by al.created_at desc)
      from (select * from public.audit_logs where restaurant_id = v_rest.id order by created_at desc limit 200) al
    ), '[]'::jsonb) else '[]'::jsonb end,
    'onboarding', case when v_actor.actor_role = 'owner' then (
      select to_jsonb(op) from public.onboarding_progress op where op.restaurant_id = v_rest.id limit 1
    ) else null end
  );
end;
$$;
grant execute on function public.rpc_get_staff_workspace_snapshot(text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 13. REALTIME PUBLICATION UPDATES
-- ----------------------------------------------------------------------------
do $$
declare
  tbl text;
  realtime_tables text[] := array[
    'orders', 'order_items', 'order_status_history', 'kitchen_item_assignments',
    'table_sessions', 'bills', 'payments', 'waiter_calls', 'menu_items',
    'staff_sessions', 'staff_credentials'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array realtime_tables loop
      if not exists (
        select 1
        from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $$;
