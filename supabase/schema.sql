-- ============================================================================
-- INTRAHELP DINE — UNIVERSAL MULTI-DEVICE RESTAURANT OPERATING SYSTEM SCHEMA
-- Single-Restaurant Centralized PostgreSQL / Supabase Architecture (Spice Garden)
-- ============================================================================
-- Safe to run on both fresh and existing Intrahelp Dine Supabase projects:
--   • Reuses all 18 existing tables (adds missing columns via ALTER TABLE IF NOT EXISTS)
--   • Adds 1 new table: public.customers
--   • Adds safe public view: public.public_restaurant_profile (never exposes PIN hashes)
--   • Enforces strict Row Level Security (RLS) across all 19 tables
--   • Provides atomic, idempotent SECURITY DEFINER RPCs for Customer QR & Staff Terminals
--   • Configures Supabase Storage bucket `food-images` policies
--   • Enables Supabase Realtime on all operational tables
--
-- SECURITY: Never expose SUPABASE_SERVICE_ROLE_KEY in frontend code.
-- Frontend uses ONLY VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. CORE TABLES (18 Existing Tables Reused & Extended + 1 New Table: customers)
-- ============================================================================

-- 1. restaurant_settings (EXISTING — extended)
create table if not exists public.restaurant_settings (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique default 'spice-garden',
  name text not null default 'Spice Garden',
  restaurant_type text not null default 'Indian Multi-Cuisine Family Restaurant',
  tagline text not null default 'Authentic Indian flavours, freshly prepared meals',
  description text not null default '',
  address text not null default '',
  city text not null default 'Pune, Maharashtra',
  phone text not null default '',
  whatsapp_number text not null default '+91 90000 00001',
  is_demo_whatsapp boolean not null default true,
  opening_hours text not null default '11:00 AM – 11:00 PM',
  currency text not null default 'INR',
  logo_monogram text not null default 'SG',
  logo_image text,
  cover_image text,
  cover_artwork text not null default 'hero-spice-garden',
  gst_percent numeric(5,2) not null default 5.00 check (gst_percent >= 0 and gst_percent <= 28),
  service_charge_percent numeric(5,2) not null default 0.00 check (service_charge_percent >= 0 and service_charge_percent <= 20),
  payment_mode text not null default 'pay_after_meal' check (payment_mode in ('pay_after_meal', 'pay_before_order')),
  occupied_table_policy text not null default 'prompt_join_or_separate' check (occupied_table_policy in ('auto_join', 'prompt_join_or_separate', 'new_session')),
  waiter_call_cooldown_seconds integer not null default 90 check (waiter_call_cooldown_seconds >= 15),
  undo_window_minutes integer not null default 5 check (undo_window_minutes >= 1 and undo_window_minutes <= 60),
  kitchen_alert_sound_enabled boolean not null default true,
  counter_alert_sound_enabled boolean not null default true,
  kitchen_pin_hash text,
  kitchen_pin_enabled boolean not null default true,
  counter_pin_hash text,
  counter_pin_enabled boolean not null default true,
  waiter_pin_hash text,
  waiter_pin_enabled boolean not null default true,
  pins_updated_at timestamptz not null default now(),
  gateway_provider text not null default 'none' check (gateway_provider in ('none', 'razorpay', 'cashfree')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.restaurant_settings
  add column if not exists cover_artwork text not null default 'hero-spice-garden',
  add column if not exists undo_window_minutes integer not null default 5,
  add column if not exists kitchen_pin_enabled boolean not null default true,
  add column if not exists counter_pin_enabled boolean not null default true,
  add column if not exists waiter_pin_enabled boolean not null default true,
  add column if not exists pins_updated_at timestamptz not null default now(),
  add column if not exists gateway_provider text not null default 'none';

-- 2. menu_categories (EXISTING — extended)
create table if not exists public.menu_categories (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  seed_code text,
  name text not null,
  description text not null default '',
  sort_order integer not null default 1,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.menu_categories add column if not exists seed_code text;
create index if not exists idx_menu_categories_sort on public.menu_categories(restaurant_id, sort_order);
create unique index if not exists uq_menu_categories_seed on public.menu_categories(restaurant_id, seed_code) where seed_code is not null;

-- 3. kitchen_stations (EXISTING — extended)
create table if not exists public.kitchen_stations (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  name text not null,
  code text not null,
  description text not null default '',
  enabled boolean not null default true,
  sort_order integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(restaurant_id, code)
);

-- 4. menu_items (EXISTING — extended)
create table if not exists public.menu_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  category_id uuid not null references public.menu_categories(id) on delete restrict,
  kitchen_station_id uuid references public.kitchen_stations(id) on delete set null,
  seed_code text,
  name text not null,
  description text not null default '',
  price_inr numeric(10,2) not null check (price_inr > 0),
  dietary text not null default 'veg' check (dietary in ('veg', 'non-veg')),
  available boolean not null default true,
  featured boolean not null default false,
  popular boolean not null default false,
  image_url text,
  artwork_key text not null default 'paneer-masala',
  spice_level text,
  serving_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.menu_items
  add column if not exists seed_code text,
  add column if not exists artwork_key text not null default 'paneer-masala';
create index if not exists idx_menu_items_category on public.menu_items(category_id);
create index if not exists idx_menu_items_station on public.menu_items(kitchen_station_id);
create index if not exists idx_menu_items_available on public.menu_items(restaurant_id, available);
create unique index if not exists uq_menu_items_seed on public.menu_items(restaurant_id, seed_code) where seed_code is not null;

-- 5. tables (EXISTING)
create table if not exists public.tables (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  table_code text not null,
  display_name text not null,
  capacity integer not null default 4 check (capacity > 0),
  section text not null default 'Main Dining',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(restaurant_id, table_code)
);

-- 6. customers (NEW TABLE — guest profile tracking across visits, private to Owner/Manager/Counter)
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  full_name text not null,
  phone text not null,
  total_orders integer not null default 0,
  last_table_code text,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(restaurant_id, phone)
);
create index if not exists idx_customers_restaurant_seen on public.customers(restaurant_id, last_seen_at desc);

-- 7. table_sessions (EXISTING — extended)
create table if not exists public.table_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  table_id uuid references public.tables(id) on delete set null,
  table_code text not null,
  session_code text not null unique,
  guest_name text,
  guest_phone text,
  status text not null default 'open' check (status in ('open', 'billing', 'closed')),
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  closed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_table_sessions_table_status on public.table_sessions(restaurant_id, table_code, status);

-- 8. bills (EXISTING — extended with version for stale-update protection)
create table if not exists public.bills (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  session_id uuid not null references public.table_sessions(id) on delete cascade,
  bill_number text not null unique,
  table_code text not null,
  subtotal_inr numeric(10,2) not null default 0,
  gst_percent numeric(5,2) not null default 5.00,
  gst_amount_inr numeric(10,2) not null default 0,
  service_charge_percent numeric(5,2) not null default 0.00,
  service_charge_inr numeric(10,2) not null default 0,
  grand_total_inr numeric(10,2) not null default 0,
  amount_paid_inr numeric(10,2) not null default 0,
  balance_due_inr numeric(10,2) not null default 0,
  status text not null default 'open' check (status in ('open', 'partially_paid', 'paid', 'closed', 'voided')),
  version integer not null default 1,
  closed_at timestamptz,
  closed_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.bills add column if not exists version integer not null default 1;
create index if not exists idx_bills_session on public.bills(session_id);
create index if not exists idx_bills_status on public.bills(restaurant_id, status);

-- 9. orders (EXISTING — extended with customer_id, idempotency_key, demo_payment_channel, version)
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  order_code text not null unique,
  idempotency_key text unique,
  customer_id uuid references public.customers(id) on delete set null,
  session_id uuid references public.table_sessions(id) on delete set null,
  bill_id uuid references public.bills(id) on delete set null,
  table_code text not null,
  customer_name text not null,
  customer_phone text not null default '',
  special_instructions text not null default '',
  total_amount_inr numeric(10,2) not null check (total_amount_inr >= 0),
  checkout_channel text not null default 'dine_in' check (checkout_channel in ('dine_in', 'whatsapp', 'online_demo')),
  payment_method text not null default 'Pay After Meal (Table Bill)',
  demo_payment_channel text,
  payment_status text not null default 'PENDING' check (payment_status in ('PAID', 'DEMO PAID', 'PARTIAL', 'PENDING', 'FAILED', 'REFUNDED (DEMO)', 'VOIDED')),
  order_status text not null default 'Order Placed' check (order_status in (
    'Order Placed', 'Order Accepted', 'Preparing', 'Ready for Pickup',
    'Out for Delivery', 'Served', 'Completed', 'Rejected', 'Cancelled'
  )),
  whatsapp_handoff_only boolean not null default false,
  transaction_id text,
  internal_note text,
  status_note text,
  cancellation_reason text,
  version integer not null default 1,
  accepted_at timestamptz,
  ready_at timestamptz,
  served_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.orders
  add column if not exists idempotency_key text,
  add column if not exists customer_id uuid references public.customers(id) on delete set null,
  add column if not exists demo_payment_channel text,
  add column if not exists whatsapp_handoff_only boolean not null default false,
  add column if not exists version integer not null default 1;
create unique index if not exists uq_orders_idempotency_key on public.orders(idempotency_key) where idempotency_key is not null;
create index if not exists idx_orders_session on public.orders(session_id);
create index if not exists idx_orders_status on public.orders(restaurant_id, order_status);
create index if not exists idx_orders_created_at on public.orders(restaurant_id, created_at desc);

-- 10. order_items (EXISTING — extended with restaurant_id for scoped Realtime)
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurant_settings(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  menu_item_id uuid references public.menu_items(id) on delete set null,
  kitchen_station_id uuid references public.kitchen_stations(id) on delete set null,
  station_name text,
  dish_name text not null,
  unit_price_inr numeric(10,2) not null,
  quantity integer not null check (quantity > 0),
  subtotal_inr numeric(10,2) not null,
  special_notes text,
  created_at timestamptz not null default now()
);
alter table public.order_items
  add column if not exists restaurant_id uuid references public.restaurant_settings(id) on delete cascade,
  add column if not exists station_name text;
create index if not exists idx_order_items_order on public.order_items(order_id);
create index if not exists idx_order_items_restaurant on public.order_items(restaurant_id);

-- 11. kitchen_item_assignments (EXISTING — extended with restaurant_id & items_snapshot)
create table if not exists public.kitchen_item_assignments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurant_settings(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  order_item_id uuid references public.order_items(id) on delete cascade,
  kitchen_station_id uuid not null references public.kitchen_stations(id) on delete cascade,
  station_name text,
  items_snapshot jsonb not null default '[]'::jsonb,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'preparing', 'ready', 'rejected')),
  started_at timestamptz,
  ready_at timestamptz,
  updated_by text,
  updated_at timestamptz not null default now()
);
alter table public.kitchen_item_assignments
  add column if not exists restaurant_id uuid references public.restaurant_settings(id) on delete cascade,
  add column if not exists station_name text,
  add column if not exists items_snapshot jsonb not null default '[]'::jsonb;
create index if not exists idx_kia_order on public.kitchen_item_assignments(order_id);
create index if not exists idx_kia_station_status on public.kitchen_item_assignments(restaurant_id, kitchen_station_id, status);

-- 12. staff (EXISTING)
create table if not exists public.staff (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  auth_user_id uuid,
  full_name text not null,
  email text,
  role text not null check (role in ('owner', 'manager', 'kitchen', 'counter', 'waiter')),
  assigned_station_id uuid references public.kitchen_stations(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_staff_auth_user on public.staff(auth_user_id) where auth_user_id is not null;

-- 13. staff_sessions (EXISTING — extended with opaque session_token & expires_at for PIN terminals)
create table if not exists public.staff_sessions (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  staff_id uuid references public.staff(id) on delete set null,
  staff_name text not null,
  role text not null check (role in ('owner', 'manager', 'kitchen', 'counter', 'waiter')),
  station_id uuid references public.kitchen_stations(id) on delete set null,
  device_label text not null default 'Web Terminal',
  session_token text unique,
  shift_active boolean not null default true,
  started_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '16 hours'),
  ended_at timestamptz
);
alter table public.staff_sessions
  add column if not exists session_token text,
  add column if not exists expires_at timestamptz not null default (now() + interval '16 hours');
create unique index if not exists uq_staff_sessions_token on public.staff_sessions(session_token) where session_token is not null;
create index if not exists idx_staff_sessions_active on public.staff_sessions(restaurant_id, role, shift_active);

-- 14. waiter_calls (EXISTING)
create table if not exists public.waiter_calls (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  session_id uuid references public.table_sessions(id) on delete set null,
  table_code text not null,
  guest_name text,
  reason text not null default 'Table assistance requested',
  status text not null default 'requested' check (status in ('requested', 'acknowledged', 'resolved')),
  acknowledged_by text,
  acknowledged_at timestamptz,
  resolved_by text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_waiter_calls_status on public.waiter_calls(restaurant_id, status, created_at desc);

-- 15. payments (EXISTING — extended with session_id, table_code, demo_channel, idempotency_key)
create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  bill_id uuid references public.bills(id) on delete set null,
  order_id uuid references public.orders(id) on delete set null,
  session_id uuid references public.table_sessions(id) on delete set null,
  table_code text,
  idempotency_key text unique,
  transaction_ref text not null,
  customer_name text not null default '',
  customer_phone text not null default '',
  amount_inr numeric(10,2) not null check (amount_inr >= 0),
  payment_method text not null,
  bill_payment_method text,
  demo_channel text,
  payment_status text not null default 'PENDING' check (payment_status in ('PAID', 'DEMO PAID', 'PARTIAL', 'PENDING', 'FAILED', 'REFUNDED (DEMO)', 'VOIDED')),
  is_demo_transaction boolean not null default true,
  recorded_by text not null default 'System',
  note text,
  created_at timestamptz not null default now()
);
alter table public.payments
  add column if not exists session_id uuid references public.table_sessions(id) on delete set null,
  add column if not exists table_code text,
  add column if not exists idempotency_key text,
  add column if not exists bill_payment_method text,
  add column if not exists demo_channel text;
create unique index if not exists uq_payments_idempotency_key on public.payments(idempotency_key) where idempotency_key is not null;
create index if not exists idx_payments_bill on public.payments(bill_id);
create index if not exists idx_payments_created_at on public.payments(restaurant_id, created_at desc);

-- 16. order_status_history (EXISTING — extended with restaurant_id & changed_by_role)
create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurant_settings(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  from_status text,
  to_status text not null,
  updated_by text not null,
  changed_by_role text not null default 'system',
  note text,
  created_at timestamptz not null default now()
);
alter table public.order_status_history
  add column if not exists restaurant_id uuid references public.restaurant_settings(id) on delete cascade,
  add column if not exists changed_by_role text not null default 'system';
create index if not exists idx_order_status_history_order on public.order_status_history(order_id, created_at desc);

-- 17. payment_status_history (EXISTING — extended with restaurant_id)
create table if not exists public.payment_status_history (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid references public.restaurant_settings(id) on delete cascade,
  payment_id uuid not null references public.payments(id) on delete cascade,
  from_status text,
  to_status text not null,
  updated_by text not null,
  note text,
  created_at timestamptz not null default now()
);
alter table public.payment_status_history
  add column if not exists restaurant_id uuid references public.restaurant_settings(id) on delete cascade;

-- 18. audit_logs (EXISTING)
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  actor_name text not null,
  actor_role text not null,
  summary text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists idx_audit_logs_created_at on public.audit_logs(restaurant_id, created_at desc);

-- 19. onboarding_progress (EXISTING)
create table if not exists public.onboarding_progress (
  id uuid primary key default gen_random_uuid(),
  restaurant_id uuid not null unique references public.restaurant_settings(id) on delete cascade,
  completed_steps text[] not null default '{}',
  dismissed boolean not null default false,
  updated_at timestamptz not null default now()
);

-- ============================================================================
-- 2. SAFE PUBLIC VIEW (Exposes Spice Garden Profile WITHOUT PIN Hashes)
-- ============================================================================
create or replace view public.public_restaurant_profile as
select
  id,
  slug,
  name,
  restaurant_type,
  tagline,
  description,
  address,
  city,
  phone,
  whatsapp_number,
  is_demo_whatsapp,
  opening_hours,
  currency,
  logo_monogram,
  logo_image,
  cover_image,
  cover_artwork,
  gst_percent,
  service_charge_percent,
  payment_mode,
  occupied_table_policy,
  waiter_call_cooldown_seconds,
  undo_window_minutes,
  kitchen_alert_sound_enabled,
  counter_alert_sound_enabled,
  gateway_provider,
  updated_at
from public.restaurant_settings;

grant select on public.public_restaurant_profile to anon, authenticated;

-- ============================================================================
-- 3. ROW LEVEL SECURITY (RLS) & ROLE AUTHORIZATION HELPERS
-- ============================================================================
alter table public.restaurant_settings enable row level security;
alter table public.menu_categories enable row level security;
alter table public.menu_items enable row level security;
alter table public.tables enable row level security;
alter table public.customers enable row level security;
alter table public.table_sessions enable row level security;
alter table public.orders enable row level security;
alter table public.order_items enable row level security;
alter table public.kitchen_stations enable row level security;
alter table public.kitchen_item_assignments enable row level security;
alter table public.staff enable row level security;
alter table public.staff_sessions enable row level security;
alter table public.waiter_calls enable row level security;
alter table public.bills enable row level security;
alter table public.payments enable row level security;
alter table public.order_status_history enable row level security;
alter table public.payment_status_history enable row level security;
alter table public.audit_logs enable row level security;
alter table public.onboarding_progress enable row level security;

-- Helper: Verify Supabase Auth user role from public.staff
create or replace function public.is_staff_with_role(allowed_roles text[])
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.staff s
    where s.auth_user_id = auth.uid()
      and s.active = true
      and s.role = any(allowed_roles)
  );
$$;

-- Helper: Verify EITHER Supabase Auth staff OR active PIN terminal session token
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
  -- 1. Check Supabase Auth user linked in public.staff
  if auth.uid() is not null then
    return query
    select s.full_name, s.role, s.id
    from public.staff s
    where s.restaurant_id = p_restaurant_id
      and s.auth_user_id = auth.uid()
      and s.active = true
      and s.role = any(p_allowed_roles)
    limit 1;
    if found then
      return;
    end if;
  end if;

  -- 2. Check verified PIN terminal session token
  if p_terminal_token is not null and length(trim(p_terminal_token)) > 16 then
    return query
    select ss.staff_name, ss.role, ss.staff_id
    from public.staff_sessions ss
    where ss.restaurant_id = p_restaurant_id
      and ss.session_token = p_terminal_token
      and ss.ended_at is null
      and ss.expires_at > now()
      and ss.role = any(p_allowed_roles)
    limit 1;
  end if;
end;
$$;

-- Drop & recreate RLS policies cleanly so script is idempotent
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
        'onboarding_progress'
      )
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

-- Narrow PUBLIC read-only policies (Menu, Categories, Active Tables, Kitchen Stations ONLY)
create policy "Public read active categories"
  on public.menu_categories for select
  using (active = true);

create policy "Public read menu items"
  on public.menu_items for select
  using (true);

create policy "Public read active tables"
  on public.tables for select
  using (active = true);

create policy "Public read enabled kitchen stations"
  on public.kitchen_stations for select
  using (enabled = true);

-- OWNER-ONLY full control policies
create policy "Owner full access restaurant_settings"
  on public.restaurant_settings for all
  using (public.is_staff_with_role(array['owner']))
  with check (public.is_staff_with_role(array['owner']));

create policy "Owner manage categories"
  on public.menu_categories for all
  using (public.is_staff_with_role(array['owner']))
  with check (public.is_staff_with_role(array['owner']));

create policy "Owner manage menu items"
  on public.menu_items for all
  using (public.is_staff_with_role(array['owner']))
  with check (public.is_staff_with_role(array['owner']));

create policy "Owner manage tables"
  on public.tables for all
  using (public.is_staff_with_role(array['owner']))
  with check (public.is_staff_with_role(array['owner']));

create policy "Owner manage kitchen stations"
  on public.kitchen_stations for all
  using (public.is_staff_with_role(array['owner']))
  with check (public.is_staff_with_role(array['owner']));

create policy "Owner manage staff"
  on public.staff for all
  using (public.is_staff_with_role(array['owner']))
  with check (public.is_staff_with_role(array['owner']));

create policy "Staff view own staff record"
  on public.staff for select
  using (auth_user_id = auth.uid());

create policy "Owner manage onboarding"
  on public.onboarding_progress for all
  using (public.is_staff_with_role(array['owner']))
  with check (public.is_staff_with_role(array['owner']));

-- ROLE-SCOPED operational policies
create policy "Staff update menu availability"
  on public.menu_items for update
  using (public.is_staff_with_role(array['owner', 'manager', 'kitchen', 'counter']))
  with check (public.is_staff_with_role(array['owner', 'manager', 'kitchen', 'counter']));

create policy "Owner Manager Counter view customers"
  on public.customers for select
  using (public.is_staff_with_role(array['owner', 'manager', 'counter']));

create policy "Staff read table_sessions"
  on public.table_sessions for select
  using (public.is_staff_with_role(array['owner', 'manager', 'kitchen', 'counter', 'waiter']));

create policy "Owner Manager Counter manage table_sessions"
  on public.table_sessions for update
  using (public.is_staff_with_role(array['owner', 'manager', 'counter']))
  with check (public.is_staff_with_role(array['owner', 'manager', 'counter']));

create policy "Staff manage orders"
  on public.orders for all
  using (public.is_staff_with_role(array['owner', 'manager', 'kitchen', 'counter', 'waiter']))
  with check (public.is_staff_with_role(array['owner', 'manager', 'kitchen', 'counter', 'waiter']));

create policy "Staff read order_items"
  on public.order_items for select
  using (public.is_staff_with_role(array['owner', 'manager', 'kitchen', 'counter', 'waiter']));

create policy "Staff manage kitchen assignments"
  on public.kitchen_item_assignments for all
  using (public.is_staff_with_role(array['owner', 'manager', 'kitchen']))
  with check (public.is_staff_with_role(array['owner', 'manager', 'kitchen']));

create policy "Waiter Counter read kitchen assignments"
  on public.kitchen_item_assignments for select
  using (public.is_staff_with_role(array['counter', 'waiter']));

create policy "Owner Manager Counter manage bills"
  on public.bills for all
  using (public.is_staff_with_role(array['owner', 'manager', 'counter']))
  with check (public.is_staff_with_role(array['owner', 'manager', 'counter']));

create policy "Owner Manager Counter manage payments"
  on public.payments for all
  using (public.is_staff_with_role(array['owner', 'manager', 'counter']))
  with check (public.is_staff_with_role(array['owner', 'manager', 'counter']));

create policy "Staff manage waiter calls"
  on public.waiter_calls for all
  using (public.is_staff_with_role(array['owner', 'manager', 'counter', 'waiter']))
  with check (public.is_staff_with_role(array['owner', 'manager', 'counter', 'waiter']));

create policy "Staff read order_status_history"
  on public.order_status_history for select
  using (public.is_staff_with_role(array['owner', 'manager', 'kitchen', 'counter', 'waiter']));

create policy "Owner Manager Counter read payment_status_history"
  on public.payment_status_history for select
  using (public.is_staff_with_role(array['owner', 'manager', 'counter']));

create policy "Owner Manager manage staff_sessions"
  on public.staff_sessions for all
  using (public.is_staff_with_role(array['owner', 'manager']))
  with check (public.is_staff_with_role(array['owner', 'manager']));

create policy "Owner Manager view audit logs"
  on public.audit_logs for select
  using (public.is_staff_with_role(array['owner', 'manager']));

create policy "Staff insert audit logs"
  on public.audit_logs for insert
  with check (public.is_staff_with_role(array['owner', 'manager', 'kitchen', 'counter', 'waiter']));

-- ============================================================================
-- 4. INTERNAL HELPER: RECALCULATE BILL TOTALS ATOMICALLY
-- ============================================================================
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
begin
  select * into v_bill from public.bills where id = p_bill_id for update;
  if not found then
    return null;
  end if;

  select coalesce(sum(total_amount_inr), 0)
  into v_subtotal
  from public.orders
  where session_id = v_bill.session_id
    and order_status not in ('Cancelled', 'Rejected');

  v_gst := round((v_subtotal * v_bill.gst_percent) / 100.0, 2);
  v_service := round((v_subtotal * v_bill.service_charge_percent) / 100.0, 2);
  v_grand := round(v_subtotal + v_gst + v_service, 2);

  select coalesce(sum(amount_inr), 0)
  into v_paid
  from public.payments
  where bill_id = p_bill_id
    and payment_status in ('PAID', 'DEMO PAID');

  v_balance := greatest(0, round(v_grand - v_paid, 2));

  v_status := v_bill.status;
  if v_status not in ('closed', 'voided') then
    if v_grand > 0 and v_balance <= 0 then
      v_status := 'paid';
    elsif v_paid > 0 and v_balance > 0 then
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
      status = v_status,
      version = version + 1,
      updated_at = now()
  where id = p_bill_id
  returning * into v_bill;

  return v_bill;
end;
$$;

-- ============================================================================
-- 5. PUBLIC CUSTOMER RPCs (Narrow Scope — Never Exposes PII or PIN Hashes)
-- ============================================================================

-- 5A. Public Menu Bundle (Spice Garden profile, categories, items, tables, stations)
create or replace function public.rpc_get_public_menu_bundle(p_slug text default 'spice-garden')
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_profile jsonb;
  v_rest_id uuid;
begin
  select to_jsonb(p), p.id
  into v_profile, v_rest_id
  from public.public_restaurant_profile p
  where p.slug = p_slug
  limit 1;

  if v_rest_id is null then
    raise exception 'Restaurant not found for slug %', p_slug;
  end if;

  return jsonb_build_object(
    'restaurant', v_profile,
    'categories', coalesce((
      select jsonb_agg(to_jsonb(c) order by c.sort_order asc, c.name asc)
      from public.menu_categories c
      where c.restaurant_id = v_rest_id and c.active = true
    ), '[]'::jsonb),
    'kitchen_stations', coalesce((
      select jsonb_agg(to_jsonb(ks) order by ks.sort_order asc)
      from public.kitchen_stations ks
      where ks.restaurant_id = v_rest_id and ks.enabled = true
    ), '[]'::jsonb),
    'menu_items', coalesce((
      select jsonb_agg(to_jsonb(mi) order by mi.name asc)
      from public.menu_items mi
      where mi.restaurant_id = v_rest_id
    ), '[]'::jsonb),
    'tables', coalesce((
      select jsonb_agg(to_jsonb(t) order by t.table_code asc)
      from public.tables t
      where t.restaurant_id = v_rest_id and t.active = true
    ), '[]'::jsonb),
    'open_table_sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ts.id,
        'session_code', ts.session_code,
        'table_code', ts.table_code,
        'status', ts.status,
        'opened_at', ts.opened_at,
        'bill_id', b.id
      ) order by ts.opened_at desc)
      from public.table_sessions ts
      left join public.bills b on b.session_id = ts.id
      where ts.restaurant_id = v_rest_id and ts.status <> 'closed'
    ), '[]'::jsonb)
  );
end;
$$;
grant execute on function public.rpc_get_public_menu_bundle(text) to anon, authenticated;

-- 5B. Atomic Table Session Open / Join (Advisory Lock Prevents Concurrent Duplicate Sessions)
create or replace function public.rpc_open_or_join_table_session(
  p_slug text default 'spice-garden',
  p_table_code text default 'T01',
  p_guest_name text default null,
  p_guest_phone text default null,
  p_force_new boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_table_code text;
  v_table_id uuid;
  v_session public.table_sessions;
  v_bill public.bills;
  v_session_code text;
  v_bill_number text;
begin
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

  -- Serialize concurrent scans on the same table within this transaction
  perform pg_advisory_xact_lock(hashtext(v_rest.id::text || ':' || v_table_code));

  select id into v_table_id
  from public.tables
  where restaurant_id = v_rest.id and upper(table_code) = v_table_code
  limit 1;

  if not p_force_new then
    select * into v_session
    from public.table_sessions
    where restaurant_id = v_rest.id
      and upper(table_code) = v_table_code
      and status <> 'closed'
    order by opened_at desc
    limit 1;

    if found then
      select * into v_bill from public.bills where session_id = v_session.id limit 1;
      if found then
        return jsonb_build_object(
          'session', to_jsonb(v_session) || jsonb_build_object('bill_id', v_bill.id),
          'bill', to_jsonb(v_bill)
        );
      end if;
    end if;
  end if;

  v_session_code := 'SES-' || v_table_code || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 5));
  v_bill_number := 'SG-BILL-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(2), 'hex'), 1, 4));

  insert into public.table_sessions (
    restaurant_id, table_id, table_code, session_code, guest_name, guest_phone, status
  )
  values (
    v_rest.id, v_table_id, v_table_code, v_session_code,
    nullif(trim(coalesce(p_guest_name, '')), ''),
    nullif(trim(coalesce(p_guest_phone, '')), ''),
    'open'
  )
  returning * into v_session;

  insert into public.bills (
    restaurant_id, session_id, bill_number, table_code,
    gst_percent, service_charge_percent, status
  )
  values (
    v_rest.id, v_session.id, v_bill_number, v_table_code,
    v_rest.gst_percent, v_rest.service_charge_percent, 'open'
  )
  returning * into v_bill;

  return jsonb_build_object(
    'session', to_jsonb(v_session) || jsonb_build_object('bill_id', v_bill.id),
    'bill', to_jsonb(v_bill)
  );
end;
$$;
grant execute on function public.rpc_open_or_join_table_session(text, text, text, text, boolean) to anon, authenticated;

-- 5C. Atomic Idempotent Customer Order Placement (Server-Side Price & Stock Validation)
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
  v_payment public.payments;
  v_order_code text;
  v_tx_id text;
  v_total numeric(10,2) := 0;
  v_item jsonb;
  v_dish public.menu_items;
  v_station public.kitchen_stations;
  v_fallback_station public.kitchen_stations;
  v_qty integer;
  v_line_subtotal numeric(10,2);
  v_station_group record;
  v_pay_method text;
  v_pay_status text;
  v_actor_note text;
begin
  -- 1. Idempotency check: prevent duplicate order creation on retry / double-click
  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing_order from public.orders where idempotency_key = p_idempotency_key limit 1;
    if found then
      select * into v_session from public.table_sessions where id = v_existing_order.session_id;
      select * into v_bill from public.bills where id = v_existing_order.bill_id;
      select * into v_payment from public.payments where order_id = v_existing_order.id order by created_at desc limit 1;
      return jsonb_build_object(
        'order', to_jsonb(v_existing_order),
        'session', case when v_session.id is not null then to_jsonb(v_session) || jsonb_build_object('bill_id', v_bill.id) else null end,
        'bill', to_jsonb(v_bill),
        'payment', to_jsonb(v_payment),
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

  perform pg_advisory_xact_lock(hashtext(v_rest.id::text || ':' || v_table_code));

  -- 2. Resolve or open active table session (NEVER attach to a closed session)
  if p_session_id is not null then
    select * into v_session from public.table_sessions where id = p_session_id and restaurant_id = v_rest.id;
    if found and v_session.status = 'closed' then
      v_session := null;
    end if;
  end if;

  if v_session.id is null then
    select * into v_session
    from public.table_sessions
    where restaurant_id = v_rest.id
      and upper(table_code) = v_table_code
      and status <> 'closed'
    order by opened_at desc
    limit 1;
  end if;

  if v_session.id is null then
    insert into public.table_sessions (
      restaurant_id, table_code, session_code, guest_name, guest_phone, status
    )
    values (
      v_rest.id,
      v_table_code,
      'SES-' || v_table_code || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 5)),
      trim(p_customer_name),
      trim(coalesce(p_customer_phone, '')),
      'open'
    )
    returning * into v_session;

    insert into public.bills (
      restaurant_id, session_id, bill_number, table_code,
      gst_percent, service_charge_percent, status
    )
    values (
      v_rest.id,
      v_session.id,
      'SG-BILL-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(2), 'hex'), 1, 4)),
      v_table_code,
      v_rest.gst_percent,
      v_rest.service_charge_percent,
      'open'
    )
    returning * into v_bill;
  else
    update public.table_sessions
    set guest_name = coalesce(nullif(guest_name, ''), trim(p_customer_name)),
        guest_phone = coalesce(nullif(guest_phone, ''), trim(coalesce(p_customer_phone, ''))),
        updated_at = now()
    where id = v_session.id
    returning * into v_session;

    select * into v_bill from public.bills where session_id = v_session.id limit 1;
    if not found then
      insert into public.bills (
        restaurant_id, session_id, bill_number, table_code,
        gst_percent, service_charge_percent, status
      )
      values (
        v_rest.id,
        v_session.id,
        'SG-BILL-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(2), 'hex'), 1, 4)),
        v_table_code,
        v_rest.gst_percent,
        v_rest.service_charge_percent,
        'open'
      )
      returning * into v_bill;
    end if;
  end if;

  -- 3. Upsert customer profile
  if length(trim(coalesce(p_customer_phone, ''))) >= 6 then
    insert into public.customers (restaurant_id, full_name, phone, total_orders, last_table_code, last_seen_at)
    values (v_rest.id, trim(p_customer_name), trim(p_customer_phone), 1, v_table_code, now())
    on conflict (restaurant_id, phone) do update
      set full_name = excluded.full_name,
          total_orders = public.customers.total_orders + 1,
          last_table_code = excluded.last_table_code,
          last_seen_at = now(),
          updated_at = now()
    returning id into v_customer_id;
  end if;

  -- 4. Validate every dish directly from menu_items (availability + authoritative price)
  select * into v_fallback_station
  from public.kitchen_stations
  where restaurant_id = v_rest.id and enabled = true
  order by sort_order asc
  limit 1;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_qty := greatest(1, coalesce((v_item->>'quantity')::integer, 1));
    select * into v_dish
    from public.menu_items
    where restaurant_id = v_rest.id
      and (id::text = (v_item->>'dishId') or seed_code = (v_item->>'dishId'))
    limit 1;

    if not found then
      raise exception 'Dish no longer exists in Spice Garden menu: %', coalesce(v_item->>'name', v_item->>'dishId');
    end if;

    if not v_dish.available then
      raise exception 'Dish "%" is currently out of stock. Please remove it from cart.', v_dish.name;
    end if;

    v_total := v_total + round(v_dish.price_inr * v_qty, 2);
  end loop;

  -- 5. Generate authoritative DB order code & channel details
  v_order_code := coalesce(
    nullif(trim(coalesce(p_order_code_hint, '')), ''),
    'SG-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 5))
  );

  if p_checkout_channel = 'online_demo' then
    v_pay_method := 'DEMO';
    v_pay_status := 'DEMO PAID';
    v_tx_id := 'SG-DEMO-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 5));
    v_actor_note := format('Simulated %s demo payment completed (%s). No real money transferred.', coalesce(p_demo_channel, 'UPI'), v_tx_id);
  elsif p_checkout_channel = 'whatsapp' then
    v_pay_method := 'WhatsApp (Pay at Table)';
    v_pay_status := 'PENDING';
    v_tx_id := 'WA-PENDING-' || right(v_order_code, 5);
    v_actor_note := 'WhatsApp message generated. Order is pending confirmation until accepted by Spice Garden.';
  else
    v_pay_method := 'Pay After Meal (Table Bill)';
    v_pay_status := 'PENDING';
    v_tx_id := null;
    v_actor_note := format('Added to table session %s. Bill payable after meal at Counter/Table.', v_session.session_code);
  end if;

  insert into public.orders (
    restaurant_id, order_code, idempotency_key, customer_id, session_id, bill_id,
    table_code, customer_name, customer_phone, special_instructions,
    total_amount_inr, checkout_channel, payment_method, demo_payment_channel,
    payment_status, order_status, whatsapp_handoff_only, transaction_id
  )
  values (
    v_rest.id, v_order_code, nullif(trim(coalesce(p_idempotency_key, '')), ''),
    v_customer_id, v_session.id, v_bill.id,
    v_table_code, trim(p_customer_name), trim(coalesce(p_customer_phone, '')),
    trim(coalesce(p_special_instructions, '')),
    v_total, p_checkout_channel, v_pay_method, p_demo_channel,
    v_pay_status, 'Order Placed', (p_checkout_channel = 'whatsapp'), v_tx_id
  )
  returning * into v_order;

  -- 6. Insert order_items with authoritative menu_items prices
  for v_item in select * from jsonb_array_elements(p_items)
  loop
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
      v_dish.name, v_dish.price_inr, v_qty, v_line_subtotal,
      nullif(trim(coalesce(v_item->>'note', '')), '')
    );
  end loop;

  -- 7. Group order items by kitchen station into kitchen_item_assignments
  for v_station_group in
    select
      coalesce(oi.kitchen_station_id, v_fallback_station.id) as station_id,
      coalesce(max(oi.station_name), v_fallback_station.name, 'Main Kitchen') as station_name,
      jsonb_agg(jsonb_build_object(
        'dishId', coalesce(oi.menu_item_id::text, oi.id::text),
        'name', oi.dish_name,
        'quantity', oi.quantity,
        'note', oi.special_notes
      )) as items_snapshot
    from public.order_items oi
    where oi.order_id = v_order.id
    group by coalesce(oi.kitchen_station_id, v_fallback_station.id)
  loop
    if v_station_group.station_id is not null then
      insert into public.kitchen_item_assignments (
        restaurant_id, order_id, kitchen_station_id, station_name, items_snapshot, status
      )
      values (
        v_rest.id, v_order.id, v_station_group.station_id, v_station_group.station_name,
        v_station_group.items_snapshot, 'pending'
      );
    end if;
  end loop;

  -- 8. Record initial order_status_history
  insert into public.order_status_history (
    restaurant_id, order_id, from_status, to_status, updated_by, changed_by_role, note
  )
  values (
    v_rest.id, v_order.id, null, 'Order Placed',
    format('Guest (%s)', trim(p_customer_name)), 'customer', v_actor_note
  );

  -- 9. Create payment record for Online Demo or WhatsApp Pending
  if p_checkout_channel = 'online_demo' then
    insert into public.payments (
      restaurant_id, bill_id, order_id, session_id, table_code,
      idempotency_key, transaction_ref, customer_name, customer_phone,
      amount_inr, payment_method, bill_payment_method, demo_channel,
      payment_status, is_demo_transaction, recorded_by, note
    )
    values (
      v_rest.id, v_bill.id, v_order.id, v_session.id, v_table_code,
      case when p_idempotency_key is not null then 'pay:' || p_idempotency_key else null end,
      v_tx_id, v_order.customer_name, v_order.customer_phone,
      v_total, format('Online Demo (%s)', coalesce(p_demo_channel, 'UPI')), 'Online Demo', p_demo_channel,
      'DEMO PAID', true, 'Customer Online Demo Checkout',
      format('Simulated %s checkout.', coalesce(p_demo_channel, 'UPI'))
    )
    returning * into v_payment;

    insert into public.payment_status_history (restaurant_id, payment_id, from_status, to_status, updated_by, note)
    values (v_rest.id, v_payment.id, null, 'DEMO PAID', 'Customer Online Demo Checkout', 'Simulated demo online payment');
  elsif p_checkout_channel = 'whatsapp' then
    insert into public.payments (
      restaurant_id, bill_id, order_id, session_id, table_code,
      idempotency_key, transaction_ref, customer_name, customer_phone,
      amount_inr, payment_method, payment_status, is_demo_transaction, recorded_by
    )
    values (
      v_rest.id, v_bill.id, v_order.id, v_session.id, v_table_code,
      case when p_idempotency_key is not null then 'pay:' || p_idempotency_key else null end,
      v_tx_id, v_order.customer_name, v_order.customer_phone,
      v_total, 'WhatsApp (Pay at Table)', 'PENDING', true, 'Customer WhatsApp Checkout'
    )
    returning * into v_payment;
  end if;

  -- 10. Recalculate consolidated table bill
  v_bill := public.internal_recalculate_bill(v_bill.id);

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'session', to_jsonb(v_session) || jsonb_build_object('bill_id', v_bill.id),
    'bill', to_jsonb(v_bill),
    'payment', to_jsonb(v_payment),
    'idempotent_replay', false
  );
end;
$$;
grant execute on function public.rpc_place_customer_order(text, text, text, text, text, text, jsonb, text, uuid, text, text) to anon, authenticated;

-- 5D. Narrow Public Order Tracking (Only the requested order_code — zero other guests' data)
create or replace function public.rpc_get_public_order_tracking(p_order_code text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_order public.orders;
begin
  select * into v_order
  from public.orders
  where lower(order_code) = lower(trim(p_order_code))
  limit 1;

  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'order', to_jsonb(v_order),
    'items', coalesce((
      select jsonb_agg(to_jsonb(oi) order by oi.created_at asc)
      from public.order_items oi
      where oi.order_id = v_order.id
    ), '[]'::jsonb),
    'kitchen_assignments', coalesce((
      select jsonb_agg(to_jsonb(kia) order by kia.updated_at asc)
      from public.kitchen_item_assignments kia
      where kia.order_id = v_order.id
    ), '[]'::jsonb),
    'status_history', coalesce((
      select jsonb_agg(to_jsonb(h) order by h.created_at asc)
      from public.order_status_history h
      where h.order_id = v_order.id
    ), '[]'::jsonb)
  );
end;
$$;
grant execute on function public.rpc_get_public_order_tracking(text) to anon, authenticated;

-- 5E. Narrow Public Session Bill View (Only that guest's own session & bill)
create or replace function public.rpc_get_public_session_bill(p_session_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_session public.table_sessions;
  v_bill public.bills;
begin
  select * into v_session from public.table_sessions where id = p_session_id limit 1;
  if not found then
    return null;
  end if;
  select * into v_bill from public.bills where session_id = v_session.id limit 1;

  return jsonb_build_object(
    'session', to_jsonb(v_session) || jsonb_build_object('bill_id', v_bill.id),
    'bill', to_jsonb(v_bill),
    'orders', coalesce((
      select jsonb_agg(
        to_jsonb(o) || jsonb_build_object(
          'items', coalesce((
            select jsonb_agg(to_jsonb(oi)) from public.order_items oi where oi.order_id = o.id
          ), '[]'::jsonb),
          'status_history', coalesce((
            select jsonb_agg(to_jsonb(h) order by h.created_at asc) from public.order_status_history h where h.order_id = o.id
          ), '[]'::jsonb)
        )
        order by o.created_at desc
      )
      from public.orders o
      where o.session_id = v_session.id
    ), '[]'::jsonb)
  );
end;
$$;
grant execute on function public.rpc_get_public_session_bill(uuid) to anon, authenticated;

-- 5F. Public Waiter Call Creation (Single Active Call + Server Cooldown Protection)
create or replace function public.rpc_create_waiter_call(
  p_slug text,
  p_table_code text,
  p_session_id uuid default null,
  p_guest_name text default null,
  p_reason text default 'Table assistance requested'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_table_code text;
  v_active public.waiter_calls;
  v_recent public.waiter_calls;
  v_call public.waiter_calls;
  v_remaining integer;
begin
  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Restaurant not found');
  end if;

  v_table_code := upper(trim(coalesce(p_table_code, 'T01')));
  if v_table_code ~ '^[0-9]+$' then
    v_table_code := 'T' || lpad(v_table_code, 2, '0');
  elsif v_table_code ~ '^T[0-9]$' then
    v_table_code := 'T0' || substring(v_table_code from 2);
  end if;

  select * into v_active
  from public.waiter_calls
  where restaurant_id = v_rest.id
    and upper(table_code) = v_table_code
    and status <> 'resolved'
  order by created_at desc
  limit 1;

  if found then
    return jsonb_build_object(
      'ok', false,
      'error', format('A waiter request for %s is already active (%s). Our team is on the way.', v_table_code, v_active.status)
    );
  end if;

  select * into v_recent
  from public.waiter_calls
  where restaurant_id = v_rest.id
    and upper(table_code) = v_table_code
  order by created_at desc
  limit 1;

  if found and extract(epoch from (now() - v_recent.created_at)) < v_rest.waiter_call_cooldown_seconds then
    v_remaining := ceil(v_rest.waiter_call_cooldown_seconds - extract(epoch from (now() - v_recent.created_at)));
    return jsonb_build_object(
      'ok', false,
      'error', format('Please wait %ss before sending another waiter call for %s.', v_remaining, v_table_code)
    );
  end if;

  insert into public.waiter_calls (restaurant_id, session_id, table_code, guest_name, reason, status)
  values (
    v_rest.id,
    p_session_id,
    v_table_code,
    nullif(trim(coalesce(p_guest_name, '')), ''),
    coalesce(nullif(trim(p_reason), ''), 'Table assistance requested'),
    'requested'
  )
  returning * into v_call;

  return jsonb_build_object('ok', true, 'call', to_jsonb(v_call));
end;
$$;
grant execute on function public.rpc_create_waiter_call(text, text, uuid, text, text) to anon, authenticated;

-- 5G. Record Failed Demo Payment Attempt (Public safe logging)
create or replace function public.rpc_record_demo_failed_payment(
  p_slug text,
  p_customer_name text,
  p_customer_phone text,
  p_amount numeric,
  p_demo_channel text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_payment public.payments;
  v_tx text;
begin
  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  if not found then
    raise exception 'Restaurant not found';
  end if;
  v_tx := 'SG-DEMO-FAIL-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 6));

  insert into public.payments (
    restaurant_id, transaction_ref, customer_name, customer_phone,
    amount_inr, payment_method, bill_payment_method, demo_channel,
    payment_status, is_demo_transaction, recorded_by, note
  )
  values (
    v_rest.id, v_tx, trim(coalesce(p_customer_name, 'Guest')), trim(coalesce(p_customer_phone, '')),
    greatest(0, coalesce(p_amount, 0)),
    format('Online Demo (%s)', coalesce(p_demo_channel, 'UPI')),
    'Online Demo',
    p_demo_channel,
    'FAILED', true, 'Customer Online Demo Checkout', 'Simulated demo failure'
  )
  returning * into v_payment;

  return to_jsonb(v_payment);
end;
$$;
grant execute on function public.rpc_record_demo_failed_payment(text, text, text, numeric, text) to anon, authenticated;

-- ============================================================================
-- 6. SERVER-SIDE PIN VERIFICATION & ROLE-FILTERED STAFF WORKSPACE RPCs
-- ============================================================================

-- 6A. Server-Side 6-Digit PIN Verification (PIN hashes NEVER leave PostgreSQL)
create or replace function public.rpc_verify_staff_pin(
  p_slug text,
  p_role text,
  p_pin text,
  p_staff_name text default null,
  p_station_id uuid default null,
  p_device_label text default 'Web Terminal'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_pin_hash text;
  v_pin_enabled boolean;
  v_token text;
  v_session public.staff_sessions;
  v_clean_pin text;
  v_display_name text;
begin
  if p_role not in ('kitchen', 'counter', 'waiter') then
    return jsonb_build_object('ok', false, 'error', 'Invalid terminal role');
  end if;

  select * into v_rest from public.restaurant_settings where slug = lower(trim(p_slug)) limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Invalid restaurant code. Use "spice-garden".');
  end if;

  v_clean_pin := regexp_replace(coalesce(p_pin, ''), '[^0-9]', '', 'g');
  if length(v_clean_pin) <> 6 then
    return jsonb_build_object('ok', false, 'error', 'Enter a valid 6-digit staff PIN.');
  end if;

  if p_role = 'kitchen' then
    v_pin_hash := v_rest.kitchen_pin_hash;
    v_pin_enabled := v_rest.kitchen_pin_enabled;
  elsif p_role = 'counter' then
    v_pin_hash := v_rest.counter_pin_hash;
    v_pin_enabled := v_rest.counter_pin_enabled;
  else
    v_pin_hash := v_rest.waiter_pin_hash;
    v_pin_enabled := v_rest.waiter_pin_enabled;
  end if;

  if not v_pin_enabled then
    return jsonb_build_object('ok', false, 'error', format('%s PIN login is currently disabled by the Owner.', initcap(p_role)));
  end if;

  if v_pin_hash is null or crypt(v_clean_pin, v_pin_hash) <> v_pin_hash then
    return jsonb_build_object('ok', false, 'error', format('Incorrect 6-digit %s PIN. Check with the Owner.', initcap(p_role)));
  end if;

  v_token := encode(gen_random_bytes(24), 'hex');
  v_display_name := coalesce(
    nullif(trim(coalesce(p_staff_name, '')), ''),
    case p_role when 'kitchen' then 'Kitchen Chef' when 'counter' then 'Counter Cashier' else 'Floor Waiter' end
  );

  insert into public.staff_sessions (
    restaurant_id, staff_name, role, station_id, device_label, session_token, shift_active, expires_at
  )
  values (
    v_rest.id, v_display_name, p_role, p_station_id, coalesce(nullif(trim(p_device_label), ''), 'Web Terminal'),
    v_token, true, now() + interval '16 hours'
  )
  returning * into v_session;

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_rest.id, 'terminal_pin_login', 'staff', v_session.id::text, v_display_name, p_role,
    format('%s signed in via verified server PIN', v_display_name)
  );

  return jsonb_build_object(
    'ok', true,
    'session', jsonb_build_object(
      'id', v_session.id,
      'role', v_session.role,
      'restaurantSlug', v_rest.slug,
      'staffName', v_session.staff_name,
      'stationId', v_session.station_id,
      'shiftActive', v_session.shift_active,
      'startedAt', v_session.started_at,
      'terminalToken', v_token
    )
  );
end;
$$;
grant execute on function public.rpc_verify_staff_pin(text, text, text, text, uuid, text) to anon, authenticated;

-- 6B. Role-Filtered Staff Workspace Snapshot (Strict Principle of Least Privilege)
-- Kitchen does NOT receive payments, customers, staff list, or owner audit logs.
-- Counter does NOT receive owner PIN hashes or owner-only settings.
-- Manager receives operational data without owner PINs or owner-only settings.
-- Owner receives complete authorized snapshot (PIN hashes remain hashed & never exposed).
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
  v_role text;
begin
  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  if not found then
    raise exception 'Restaurant not found';
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(
    v_rest.id,
    array['owner', 'manager', 'kitchen', 'counter', 'waiter'],
    p_terminal_token
  );

  if v_actor.actor_role is null then
    raise exception 'Unauthorized staff session';
  end if;

  v_role := v_actor.actor_role;

  return jsonb_build_object(
    'actor_role', v_role,
    'actor_name', v_actor.actor_name,
    'restaurant', (
      select to_jsonb(p) || jsonb_build_object(
        'kitchen_pin_enabled', v_rest.kitchen_pin_enabled,
        'counter_pin_enabled', v_rest.counter_pin_enabled,
        'waiter_pin_enabled', v_rest.waiter_pin_enabled,
        'pins_updated_at', v_rest.pins_updated_at
      )
      from public.public_restaurant_profile p
      where p.id = v_rest.id
    ),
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
    'table_sessions', coalesce((
      select jsonb_agg(to_jsonb(ts) || jsonb_build_object('bill_id', b.id) order by ts.opened_at desc)
      from public.table_sessions ts
      left join public.bills b on b.session_id = ts.id
      where ts.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'orders', coalesce((
      select jsonb_agg(
        to_jsonb(o) || jsonb_build_object(
          'items', coalesce((select jsonb_agg(to_jsonb(oi)) from public.order_items oi where oi.order_id = o.id), '[]'::jsonb),
          'status_history', coalesce((select jsonb_agg(to_jsonb(h) order by h.created_at asc) from public.order_status_history h where h.order_id = o.id), '[]'::jsonb)
        )
        order by o.created_at desc
      )
      from public.orders o
      where o.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'kitchen_assignments', coalesce((
      select jsonb_agg(to_jsonb(kia) order by kia.updated_at desc)
      from public.kitchen_item_assignments kia
      where kia.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'waiter_calls', coalesce((
      select jsonb_agg(to_jsonb(wc) order by wc.created_at desc)
      from public.waiter_calls wc
      where wc.restaurant_id = v_rest.id
    ), '[]'::jsonb),
    'bills', case when v_role in ('owner', 'manager', 'counter') then coalesce((
      select jsonb_agg(
        to_jsonb(b) || jsonb_build_object(
          'order_ids', coalesce((
            select jsonb_agg(o.order_code)
            from public.orders o
            where o.session_id = b.session_id and o.order_status not in ('Cancelled', 'Rejected')
          ), '[]'::jsonb)
        )
        order by b.created_at desc
      )
      from public.bills b where b.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'payments', case when v_role in ('owner', 'manager', 'counter') then coalesce((
      select jsonb_agg(
        to_jsonb(p) || jsonb_build_object(
          'order_code', (select o.order_code from public.orders o where o.id = p.order_id),
          'status_history', coalesce((
            select jsonb_agg(to_jsonb(ph) order by ph.created_at asc)
            from public.payment_status_history ph where ph.payment_id = p.id
          ), '[]'::jsonb)
        )
        order by p.created_at desc
      )
      from public.payments p where p.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'staff', case when v_role in ('owner', 'manager') then coalesce((
      select jsonb_agg(to_jsonb(s) order by s.created_at asc)
      from public.staff s where s.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'staff_sessions', case when v_role in ('owner', 'manager') then coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', ss.id,
          'staff_name', ss.staff_name,
          'role', ss.role,
          'station_id', ss.station_id,
          'device_label', ss.device_label,
          'shift_active', ss.shift_active,
          'started_at', ss.started_at,
          'ended_at', ss.ended_at
        )
        order by ss.started_at desc
      )
      from public.staff_sessions ss where ss.restaurant_id = v_rest.id
    ), '[]'::jsonb) else '[]'::jsonb end,
    'audit_logs', case when v_role in ('owner', 'manager') then coalesce((
      select jsonb_agg(to_jsonb(a) order by a.created_at desc)
      from (select * from public.audit_logs where restaurant_id = v_rest.id order by created_at desc limit 200) a
    ), '[]'::jsonb) else '[]'::jsonb end,
    'onboarding', case when v_role = 'owner' then (
      select to_jsonb(op) from public.onboarding_progress op where op.restaurant_id = v_rest.id limit 1
    ) else null end
  );
end;
$$;
grant execute on function public.rpc_get_staff_workspace_snapshot(text, text) to anon, authenticated;

-- ============================================================================
-- 7. ATOMIC STAFF WORKFLOW RPCs (Role-Enforced for Auth & Verified PIN Terminals)
-- ============================================================================

-- 7A. Update Order Status (Owner, Manager, Kitchen, Counter, Waiter)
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
begin
  select * into v_order from public.orders where order_code = p_order_code for update;
  if not found then
    raise exception 'Order % not found', p_order_code;
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(
    v_order.restaurant_id,
    array['owner', 'manager', 'kitchen', 'counter', 'waiter'],
    p_terminal_token
  );
  if v_actor.actor_role is null then
    raise exception 'Unauthorized to update order status';
  end if;

  -- Prevent cancelling an order attached to a closed bill
  if p_next_status in ('Cancelled', 'Rejected') and v_order.bill_id is not null then
    select * into v_bill from public.bills where id = v_order.bill_id;
    if found and v_bill.status = 'closed' then
      raise exception 'Cannot cancel an order whose table bill is already closed';
    end if;
  end if;

  v_prev_status := v_order.order_status;

  update public.orders
  set order_status = p_next_status,
      accepted_at = case when p_next_status = 'Order Accepted' and accepted_at is null then now() else accepted_at end,
      ready_at = case when p_next_status = 'Ready for Pickup' and ready_at is null then now() else ready_at end,
      served_at = case when p_next_status in ('Served', 'Completed') and served_at is null then now() else served_at end,
      status_note = coalesce(nullif(trim(coalesce(p_note, '')), ''), status_note),
      cancellation_reason = case when p_next_status in ('Cancelled', 'Rejected') then coalesce(nullif(trim(coalesce(p_note, '')), ''), cancellation_reason) else cancellation_reason end,
      version = version + 1,
      updated_at = now()
  where id = v_order.id
  returning * into v_order;

  -- Align station assignments
  if p_next_status = 'Order Accepted' then
    update public.kitchen_item_assignments
    set status = 'accepted', updated_by = v_actor.actor_name, updated_at = now()
    where order_id = v_order.id and status = 'pending';
  elsif p_next_status = 'Preparing' then
    update public.kitchen_item_assignments
    set status = 'preparing', started_at = coalesce(started_at, now()), updated_by = v_actor.actor_name, updated_at = now()
    where order_id = v_order.id and status in ('pending', 'accepted');
  elsif p_next_status in ('Ready for Pickup', 'Served', 'Completed') then
    update public.kitchen_item_assignments
    set status = 'ready', ready_at = coalesce(ready_at, now()), updated_by = v_actor.actor_name, updated_at = now()
    where order_id = v_order.id and status <> 'rejected';
  elsif p_next_status in ('Rejected', 'Cancelled') then
    update public.kitchen_item_assignments
    set status = 'rejected', updated_by = v_actor.actor_name, updated_at = now()
    where order_id = v_order.id;
  end if;

  insert into public.order_status_history (
    restaurant_id, order_id, from_status, to_status, updated_by, changed_by_role, note
  )
  values (
    v_order.restaurant_id, v_order.id, v_prev_status, p_next_status,
    v_actor.actor_name, v_actor.actor_role, nullif(trim(coalesce(p_note, '')), '')
  );

  if v_order.bill_id is not null then
    v_bill := public.internal_recalculate_bill(v_order.bill_id);
  end if;

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_order.restaurant_id, 'order_status_changed', 'order', v_order.order_code,
    v_actor.actor_name, v_actor.actor_role,
    format('Order %s: %s -> %s', v_order.order_code, v_prev_status, p_next_status)
  );

  return jsonb_build_object('ok', true, 'order', to_jsonb(v_order), 'bill', to_jsonb(v_bill));
end;
$$;
grant execute on function public.rpc_update_order_status(text, text, text, text) to anon, authenticated;

-- 7B. Update Kitchen Station Assignment (Only marks Order Ready when ALL stations are Ready)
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
  v_any_accepted boolean;
  v_next_order_status text;
begin
  select * into v_assign from public.kitchen_item_assignments where id = p_assignment_id for update;
  if not found then
    raise exception 'Kitchen assignment not found';
  end if;

  select * into v_order from public.orders where id = v_assign.order_id for update;
  if not found then
    raise exception 'Order not found';
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(
    v_order.restaurant_id,
    array['owner', 'manager', 'kitchen'],
    p_terminal_token
  );
  if v_actor.actor_role is null then
    raise exception 'Unauthorized to update kitchen station ticket';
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
    bool_and(status = 'ready'),
    bool_or(status = 'preparing'),
    bool_or(status = 'accepted')
  into v_all_ready, v_any_preparing, v_any_accepted
  from public.kitchen_item_assignments
  where order_id = v_order.id and status <> 'rejected';

  v_next_order_status := v_order.order_status;
  if v_all_ready then
    v_next_order_status := 'Ready for Pickup';
  elsif v_any_preparing then
    v_next_order_status := 'Preparing';
  elsif v_any_accepted and v_order.order_status = 'Order Placed' then
    v_next_order_status := 'Order Accepted';
  end if;

  if v_next_order_status <> v_order.order_status then
    update public.orders
    set order_status = v_next_order_status,
        accepted_at = case when v_next_order_status = 'Order Accepted' and accepted_at is null then now() else accepted_at end,
        ready_at = case when v_next_order_status = 'Ready for Pickup' and ready_at is null then now() else ready_at end,
        version = version + 1,
        updated_at = now()
    where id = v_order.id
    returning * into v_order;

    insert into public.order_status_history (
      restaurant_id, order_id, from_status, to_status, updated_by, changed_by_role, note
    )
    values (
      v_order.restaurant_id, v_order.id, null, v_next_order_status,
      v_actor.actor_name, v_actor.actor_role,
      format('Station "%s" marked %s', coalesce(v_assign.station_name, 'Kitchen'), p_next_status)
    );
  end if;

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_order.restaurant_id, 'kitchen_station_status', 'station', v_assign.id::text,
    v_actor.actor_name, v_actor.actor_role,
    format('Order %s (%s) marked %s', v_order.order_code, coalesce(v_assign.station_name, 'Station'), p_next_status)
  );

  return jsonb_build_object('ok', true, 'assignment', to_jsonb(v_assign), 'order', to_jsonb(v_order));
end;
$$;
grant execute on function public.rpc_update_station_assignment(uuid, text, text) to anon, authenticated;

-- 7C. Record Bill Payment (Atomic + Idempotency Key — Owner, Manager, Counter)
create or replace function public.rpc_record_bill_payment(
  p_bill_id uuid,
  p_amount numeric,
  p_method text,
  p_note text default null,
  p_idempotency_key text default null,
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
  v_existing_pay public.payments;
  v_payment public.payments;
  v_session public.table_sessions;
  v_first_order public.orders;
  v_tx text;
begin
  if p_idempotency_key is not null and length(trim(p_idempotency_key)) > 0 then
    select * into v_existing_pay from public.payments where idempotency_key = p_idempotency_key limit 1;
    if found then
      select * into v_bill from public.bills where id = v_existing_pay.bill_id;
      return jsonb_build_object('ok', true, 'payment', to_jsonb(v_existing_pay), 'bill', to_jsonb(v_bill), 'idempotent_replay', true);
    end if;
  end if;

  if p_amount is null or p_amount <= 0 then
    raise exception 'Payment amount must be greater than zero';
  end if;

  select * into v_bill from public.bills where id = p_bill_id for update;
  if not found then
    raise exception 'Bill not found';
  end if;
  if v_bill.status in ('closed', 'voided') then
    raise exception 'Cannot record payment on a closed or voided bill';
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(
    v_bill.restaurant_id,
    array['owner', 'manager', 'counter'],
    p_terminal_token
  );
  if v_actor.actor_role is null then
    raise exception 'Unauthorized to record payment';
  end if;

  select * into v_session from public.table_sessions where id = v_bill.session_id;
  select * into v_first_order from public.orders where session_id = v_bill.session_id order by created_at asc limit 1;

  v_tx := 'SG-PAY-' || to_char(now(), 'YYMMDD') || '-' || upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 5));

  insert into public.payments (
    restaurant_id, bill_id, order_id, session_id, table_code,
    idempotency_key, transaction_ref, customer_name, customer_phone,
    amount_inr, payment_method, bill_payment_method, payment_status,
    is_demo_transaction, recorded_by, note
  )
  values (
    v_bill.restaurant_id, v_bill.id, v_first_order.id, v_bill.session_id, v_bill.table_code,
    nullif(trim(coalesce(p_idempotency_key, '')), ''), v_tx,
    coalesce(v_session.guest_name, v_first_order.customer_name, 'Table Guest'),
    coalesce(v_session.guest_phone, v_first_order.customer_phone, ''),
    round(p_amount, 2), p_method, p_method,
    case when p_method = 'Online Demo' then 'DEMO PAID' else 'PAID' end,
    true, v_actor.actor_name, nullif(trim(coalesce(p_note, '')), '')
  )
  returning * into v_payment;

  insert into public.payment_status_history (restaurant_id, payment_id, from_status, to_status, updated_by, note)
  values (v_bill.restaurant_id, v_payment.id, null, v_payment.payment_status, v_actor.actor_name, p_note);

  v_bill := public.internal_recalculate_bill(v_bill.id);

  -- Update session orders' payment_status
  update public.orders
  set payment_status = case when v_bill.balance_due_inr <= 0 then 'PAID' else 'PARTIAL' end,
      updated_at = now()
  where session_id = v_bill.session_id
    and order_status not in ('Cancelled', 'Rejected')
    and payment_status <> 'DEMO PAID';

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_bill.restaurant_id, 'bill_payment_recorded', 'payment', v_payment.transaction_ref,
    v_actor.actor_name, v_actor.actor_role,
    format('Recorded %s payment of INR %s on %s (%s)', p_method, round(p_amount, 2), v_bill.bill_number, v_bill.table_code)
  );

  return jsonb_build_object('ok', true, 'payment', to_jsonb(v_payment), 'bill', to_jsonb(v_bill), 'idempotent_replay', false);
end;
$$;
grant execute on function public.rpc_record_bill_payment(uuid, numeric, text, text, text, text) to anon, authenticated;

-- 7D. Close Bill & Release Table Session (Enforces Balance = 0)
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
  from public.resolve_authorized_actor(
    v_bill.restaurant_id,
    array['owner', 'manager', 'counter'],
    p_terminal_token
  );
  if v_actor.actor_role is null then
    raise exception 'Unauthorized to close bill';
  end if;

  if v_bill.balance_due_inr > 0 then
    raise exception 'Cannot close bill with outstanding balance of INR %', v_bill.balance_due_inr;
  end if;

  update public.bills
  set status = 'closed', closed_at = now(), closed_by = v_actor.actor_name, version = version + 1, updated_at = now()
  where id = v_bill.id
  returning * into v_bill;

  update public.table_sessions
  set status = 'closed', closed_at = now(), closed_by = v_actor.actor_name, updated_at = now()
  where id = v_bill.session_id;

  update public.orders
  set order_status = 'Completed', served_at = coalesce(served_at, now()), version = version + 1, updated_at = now()
  where session_id = v_bill.session_id
    and order_status not in ('Cancelled', 'Rejected', 'Completed');

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_bill.restaurant_id, 'bill_closed', 'bill', v_bill.bill_number,
    v_actor.actor_name, v_actor.actor_role,
    format('Closed %s and freed table %s', v_bill.bill_number, v_bill.table_code)
  );

  return jsonb_build_object('ok', true, 'bill', to_jsonb(v_bill));
end;
$$;
grant execute on function public.rpc_close_bill_and_session(uuid, text) to anon, authenticated;

-- 7E. Undo Recent Payment (Server-Side Undo Window Enforcement)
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
  v_pay public.payments;
  v_rest public.restaurant_settings;
  v_bill public.bills;
  v_actor record;
begin
  select * into v_pay from public.payments where id = p_payment_id for update;
  if not found then
    raise exception 'Payment not found';
  end if;

  select * into v_rest from public.restaurant_settings where id = v_pay.restaurant_id;
  select * into v_actor
  from public.resolve_authorized_actor(v_pay.restaurant_id, array['owner', 'manager', 'counter'], p_terminal_token);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized to undo payment';
  end if;

  if extract(epoch from (now() - v_pay.created_at)) > (v_rest.undo_window_minutes * 60) then
    raise exception 'Undo window (% minutes) has expired', v_rest.undo_window_minutes;
  end if;

  update public.payments set payment_status = 'VOIDED' where id = v_pay.id returning * into v_pay;

  insert into public.payment_status_history (restaurant_id, payment_id, from_status, to_status, updated_by, note)
  values (v_pay.restaurant_id, v_pay.id, 'PAID', 'VOIDED', v_actor.actor_name, 'Undone within undo window');

  if v_pay.bill_id is not null then
    v_bill := public.internal_recalculate_bill(v_pay.bill_id);
  end if;

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_pay.restaurant_id, 'payment_voided_undo', 'payment', v_pay.transaction_ref,
    v_actor.actor_name, v_actor.actor_role,
    format('Voided recent payment %s (INR %s)', v_pay.transaction_ref, v_pay.amount_inr)
  );

  return jsonb_build_object('ok', true, 'payment', to_jsonb(v_pay), 'bill', to_jsonb(v_bill));
end;
$$;
grant execute on function public.rpc_undo_recent_payment(uuid, text) to anon, authenticated;

-- 7F. Undo Recent Bill Closure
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
  from public.resolve_authorized_actor(v_bill.restaurant_id, array['owner', 'manager', 'counter'], p_terminal_token);
  if v_actor.actor_role is null then
    raise exception 'Unauthorized to reopen bill';
  end if;

  if v_bill.closed_at is null or extract(epoch from (now() - v_bill.closed_at)) > (v_rest.undo_window_minutes * 60) then
    raise exception 'Undo window (% minutes) has expired', v_rest.undo_window_minutes;
  end if;

  update public.bills
  set status = 'open', closed_at = null, closed_by = null, updated_at = now()
  where id = v_bill.id;

  update public.table_sessions
  set status = 'open', closed_at = null, closed_by = null, updated_at = now()
  where id = v_bill.session_id;

  v_bill := public.internal_recalculate_bill(v_bill.id);

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_bill.restaurant_id, 'bill_closure_undone', 'bill', v_bill.bill_number,
    v_actor.actor_name, v_actor.actor_role,
    format('Reopened recently closed bill %s (%s)', v_bill.bill_number, v_bill.table_code)
  );

  return jsonb_build_object('ok', true, 'bill', to_jsonb(v_bill));
end;
$$;
grant execute on function public.rpc_undo_bill_closure(uuid, text) to anon, authenticated;

-- 7G. Waiter Call Status Update (Acknowledge / Resolve)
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
  from public.resolve_authorized_actor(
    v_call.restaurant_id,
    array['owner', 'manager', 'counter', 'waiter'],
    p_terminal_token
  );
  if v_actor.actor_role is null then
    raise exception 'Unauthorized to update waiter call';
  end if;

  if p_next_status = 'acknowledged' then
    update public.waiter_calls
    set status = 'acknowledged', acknowledged_by = v_actor.actor_name, acknowledged_at = now()
    where id = v_call.id returning * into v_call;
  elsif p_next_status = 'resolved' then
    update public.waiter_calls
    set status = 'resolved', resolved_by = v_actor.actor_name, resolved_at = now()
    where id = v_call.id returning * into v_call;
  end if;

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_call.restaurant_id, 'waiter_call_' || p_next_status, 'waiter_call', v_call.id::text,
    v_actor.actor_name, v_actor.actor_role,
    format('%s waiter request for %s', initcap(p_next_status), v_call.table_code)
  );

  return jsonb_build_object('ok', true, 'call', to_jsonb(v_call));
end;
$$;
grant execute on function public.rpc_update_waiter_call_status(uuid, text, text) to anon, authenticated;

-- 7H. Toggle Dish Availability (Owner, Manager, Kitchen, Counter — Never Deletes Order History)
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
    raise exception 'Dish not found';
  end if;

  select * into v_actor
  from public.resolve_authorized_actor(
    v_dish.restaurant_id,
    array['owner', 'manager', 'kitchen', 'counter'],
    p_terminal_token
  );
  if v_actor.actor_role is null then
    raise exception 'Unauthorized to change menu availability';
  end if;

  update public.menu_items
  set available = p_available, updated_at = now()
  where id = p_dish_id
  returning * into v_dish;

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_dish.restaurant_id, 'menu_stock_toggled', 'menu', v_dish.id::text,
    v_actor.actor_name, v_actor.actor_role,
    format('Marked "%s" as %s', v_dish.name, case when p_available then 'Available' else 'Out of Stock' end)
  );

  return jsonb_build_object('ok', true, 'dish', to_jsonb(v_dish));
end;
$$;
grant execute on function public.rpc_toggle_dish_availability(uuid, boolean, text) to anon, authenticated;

-- 7I. Owner-Only PIN Management (Server-Side Bcrypt Hashing)
create or replace function public.rpc_regenerate_role_pin(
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
  v_actor record;
  v_new_pin text;
  v_hash text;
begin
  if p_role not in ('kitchen', 'counter', 'waiter') then
    raise exception 'Invalid PIN role';
  end if;

  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  if not found then
    raise exception 'Restaurant not found';
  end if;

  select * into v_actor from public.resolve_authorized_actor(v_rest.id, array['owner'], null);
  if v_actor.actor_role is null then
    raise exception 'Only the Owner can regenerate operational PINs';
  end if;

  v_new_pin := lpad((100000 + floor(random() * 899999)::int)::text, 6, '0');
  v_hash := crypt(v_new_pin, gen_salt('bf'));

  if p_role = 'kitchen' then
    update public.restaurant_settings set kitchen_pin_hash = v_hash, pins_updated_at = now(), updated_at = now() where id = v_rest.id;
  elsif p_role = 'counter' then
    update public.restaurant_settings set counter_pin_hash = v_hash, pins_updated_at = now(), updated_at = now() where id = v_rest.id;
  else
    update public.restaurant_settings set waiter_pin_hash = v_hash, pins_updated_at = now(), updated_at = now() where id = v_rest.id;
  end if;

  insert into public.audit_logs (restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary)
  values (
    v_rest.id, 'pin_regenerated', 'pin', p_role,
    v_actor.actor_name, v_actor.actor_role,
    format('Regenerated 6-digit %s access PIN (hashed server-side)', initcap(p_role))
  );

  return jsonb_build_object('ok', true, 'pin', v_new_pin);
end;
$$;
grant execute on function public.rpc_regenerate_role_pin(text, text) to authenticated;

create or replace function public.rpc_toggle_role_pin(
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
  v_actor record;
begin
  if p_role not in ('kitchen', 'counter', 'waiter') then
    raise exception 'Invalid PIN role';
  end if;

  select * into v_rest from public.restaurant_settings where slug = p_slug limit 1;
  select * into v_actor from public.resolve_authorized_actor(v_rest.id, array['owner'], null);
  if v_actor.actor_role is null then
    raise exception 'Only the Owner can toggle operational PINs';
  end if;

  if p_role = 'kitchen' then
    update public.restaurant_settings set kitchen_pin_enabled = p_enabled, pins_updated_at = now(), updated_at = now() where id = v_rest.id;
  elsif p_role = 'counter' then
    update public.restaurant_settings set counter_pin_enabled = p_enabled, pins_updated_at = now(), updated_at = now() where id = v_rest.id;
  else
    update public.restaurant_settings set waiter_pin_enabled = p_enabled, pins_updated_at = now(), updated_at = now() where id = v_rest.id;
  end if;

  return jsonb_build_object('ok', true);
end;
$$;
grant execute on function public.rpc_toggle_role_pin(text, text, boolean) to authenticated;

-- 7J. End Terminal Session on Logout
create or replace function public.rpc_end_terminal_session(p_terminal_token text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.staff_sessions
  set shift_active = false, ended_at = now()
  where session_token = p_terminal_token;
  return jsonb_build_object('ok', true);
end;
$$;
grant execute on function public.rpc_end_terminal_session(text) to anon, authenticated;

-- ============================================================================
-- 8. SUPABASE STORAGE BUCKET & POLICIES (`food-images`)
-- ============================================================================
insert into storage.buckets (id, name, public)
values ('food-images', 'food-images', true)
on conflict (id) do nothing;

do $$
begin
  drop policy if exists "Public read food images" on storage.objects;
  drop policy if exists "Owner upload food images" on storage.objects;
  drop policy if exists "Owner update food images" on storage.objects;
  drop policy if exists "Owner delete food images" on storage.objects;

  create policy "Public read food images"
    on storage.objects for select
    using (bucket_id = 'food-images');

  create policy "Owner upload food images"
    on storage.objects for insert
    with check (
      bucket_id = 'food-images'
      and public.is_staff_with_role(array['owner'])
    );

  create policy "Owner update food images"
    on storage.objects for update
    using (
      bucket_id = 'food-images'
      and public.is_staff_with_role(array['owner'])
    );

  create policy "Owner delete food images"
    on storage.objects for delete
    using (
      bucket_id = 'food-images'
      and public.is_staff_with_role(array['owner'])
    );
exception
  when insufficient_privilege then null;
  when undefined_table then null;
end $$;

-- ============================================================================
-- 9. SUPABASE REALTIME PUBLICATION (All Operational Tables)
-- ============================================================================
do $$
declare
  t text;
  tables_to_publish text[] := array[
    'restaurant_settings',
    'menu_categories',
    'menu_items',
    'tables',
    'customers',
    'table_sessions',
    'orders',
    'order_items',
    'order_status_history',
    'kitchen_stations',
    'kitchen_item_assignments',
    'staff',
    'staff_sessions',
    'waiter_calls',
    'bills',
    'payments',
    'payment_status_history',
    'audit_logs',
    'onboarding_progress'
  ];
begin
  foreach t in array tables_to_publish
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end $$;
