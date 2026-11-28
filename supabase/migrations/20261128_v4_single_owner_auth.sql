-- ============================================================================
-- INTRAHELP DINE — MIGRATION v4
-- SINGLE OWNER REGISTRATION & OWNER-ID AUTHENTICATION (SPICE GARDEN)
-- ============================================================================
-- SAFE, NON-DESTRUCTIVE, IDEMPOTENT MIGRATION:
--   • Inspects and preserves all existing restaurant records, menu items,
--     orders, bills, payments, settings, Kitchen & Counter PIN credentials.
--   • Upgrades public.owner_profiles with a unique username (owner_id) and
--     a strict DATABASE-LEVEL UNIQUE CONSTRAINT enforcing ONE OWNER PER RESTAURANT.
--   • Never stores passwords or password hashes in owner_profiles (Supabase Auth
--     manages all Owner passwords exclusively).
--   • Prevents race conditions during simultaneous signups using PostgreSQL
--     transactional advisory locks + unique constraint enforcement.
--   • Locks down RLS so public users CANNOT insert OWNER records directly or
--     read the registered owner's email / private details.
--   • Preserves existing Kitchen and Counter PIN authentication untouched.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. ENSURE & UPGRADE public.owner_profiles (NO PASSWORD COLUMNS)
-- ----------------------------------------------------------------------------
create table if not exists public.owner_profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  owner_id text,
  restaurant_id uuid not null references public.restaurant_settings(id) on delete cascade,
  full_name text not null default 'Spice Garden Owner',
  email text not null,
  role text not null default 'owner' check (role = 'owner'),
  account_status text not null default 'active' check (account_status in ('active', 'disabled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.owner_profiles
  add column if not exists owner_id text,
  add column if not exists full_name text not null default 'Spice Garden Owner',
  add column if not exists email text,
  add column if not exists role text not null default 'owner',
  add column if not exists account_status text not null default 'active',
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

-- ----------------------------------------------------------------------------
-- 2. SAFE MIGRATION FOR EXISTING OWNER DATA (DO NOT CREATE DUPLICATES)
-- ----------------------------------------------------------------------------
-- If an active owner already exists in public.staff (linked to auth.users) AND
-- no owner_profiles row exists yet for that restaurant, migrate that single
-- earliest owner cleanly.
insert into public.owner_profiles (
  user_id,
  owner_id,
  restaurant_id,
  full_name,
  email,
  role,
  account_status,
  created_at,
  updated_at
)
select distinct on (s.restaurant_id)
  s.auth_user_id,
  coalesce(
    nullif(
      regexp_replace(
        lower(split_part(coalesce(nullif(trim(s.email), ''), u.email, 'spicegarden_owner'), '@', 1)),
        '[^a-z0-9._-]',
        '',
        'g'
      ),
      ''
    ),
    'spicegarden_owner'
  ),
  s.restaurant_id,
  coalesce(nullif(trim(s.full_name), ''), 'Spice Garden Owner'),
  lower(trim(coalesce(nullif(trim(s.email), ''), u.email, 'owner@spicegarden.in'))),
  'owner',
  case when s.active then 'active' else 'disabled' end,
  coalesce(s.created_at, now()),
  now()
from public.staff s
join auth.users u on u.id = s.auth_user_id
where s.role = 'owner'
  and s.auth_user_id is not null
  and not exists (
    select 1 from public.owner_profiles op where op.restaurant_id = s.restaurant_id
  )
order by s.restaurant_id, s.created_at asc
on conflict (user_id) do nothing;

-- Backfill owner_id on any pre-existing owner_profiles rows that were created before v4
update public.owner_profiles
set owner_id = case
      when length(
        regexp_replace(lower(split_part(coalesce(email, 'owner'), '@', 1)), '[^a-z0-9._-]', '', 'g')
      ) >= 3
      then substr(
        regexp_replace(lower(split_part(coalesce(email, 'owner'), '@', 1)), '[^a-z0-9._-]', '', 'g'),
        1,
        32
      )
      else 'owner_' || substr(replace(user_id::text, '-', ''), 1, 8)
    end,
    email = lower(trim(email)),
    updated_at = now()
where owner_id is null or trim(owner_id) = '';

-- Enforce non-null & valid format on owner_id and email
alter table public.owner_profiles
  alter column owner_id set not null,
  alter column email set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.owner_profiles'::regclass
      and conname = 'owner_profiles_owner_id_format_check'
  ) then
    alter table public.owner_profiles
      add constraint owner_profiles_owner_id_format_check
      check (owner_id ~ '^[a-zA-Z0-9._-]{3,32}$');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. HARD DATABASE-LEVEL SINGLE-OWNER CONSTRAINTS
-- ----------------------------------------------------------------------------
-- CRITICAL: Enforces at the database level that ONLY ONE owner account can
-- EVER exist per restaurant (cannot be bypassed by changing email or Owner ID
-- or by simultaneous concurrent registration requests).
create unique index if not exists uq_owner_profiles_one_owner_per_restaurant
  on public.owner_profiles (restaurant_id);

-- Enforce unique Owner ID (case-insensitive)
create unique index if not exists uq_owner_profiles_owner_id_lower
  on public.owner_profiles (lower(owner_id));

-- Enforce unique Owner Email (case-insensitive)
create unique index if not exists uq_owner_profiles_email_lower
  on public.owner_profiles (lower(email));

-- ----------------------------------------------------------------------------
-- 4. OWNER LOGIN RATE-LIMITING TABLE (SERVER-SIDE ONLY)
-- ----------------------------------------------------------------------------
create table if not exists public.owner_login_attempts (
  id uuid primary key default gen_random_uuid(),
  restaurant_slug text not null,
  owner_id_input text not null default '',
  client_fingerprint text not null default 'unknown',
  succeeded boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_owner_login_attempts_recent
  on public.owner_login_attempts (restaurant_slug, client_fingerprint, created_at desc);

alter table public.owner_login_attempts enable row level security;

drop policy if exists "Deny direct client access to owner_login_attempts" on public.owner_login_attempts;
create policy "Deny direct client access to owner_login_attempts"
  on public.owner_login_attempts for all
  using (false)
  with check (false);

-- ----------------------------------------------------------------------------
-- 5. STRICT ROW LEVEL SECURITY ON public.owner_profiles
-- ----------------------------------------------------------------------------
-- Public users CANNOT read owner emails/IDs or insert OWNER records directly.
-- Registration & Owner ID lookup happen exclusively through the server-side
-- Edge Function `owner-auth`.
alter table public.owner_profiles enable row level security;

do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'owner_profiles'
  loop
    execute format('drop policy if exists %I on public.owner_profiles', pol.policyname);
  end loop;
end $$;

create policy "Owner view own profile"
  on public.owner_profiles for select
  using (user_id = auth.uid() and role = 'owner' and account_status = 'active');

create policy "Deny direct client update on owner_profiles"
  on public.owner_profiles for update
  using (false)
  with check (false);

create policy "Deny direct client insert on owner_profiles"
  on public.owner_profiles for insert
  with check (false);

create policy "Deny direct client delete on owner_profiles"
  on public.owner_profiles for delete
  using (false);

-- ----------------------------------------------------------------------------
-- 6. SAFE PUBLIC STATUS RPC (RETURNS BOOLEAN ONLY — ZERO PII EXPOSURE)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_get_owner_registration_status(
  p_slug text default 'spice-garden'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_registered boolean := false;
begin
  select *
  into v_rest
  from public.restaurant_settings
  where slug = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    return jsonb_build_object(
      'registered', false,
      'restaurant_slug', lower(trim(coalesce(p_slug, 'spice-garden'))),
      'restaurant_name', 'Spice Garden'
    );
  end if;

  select exists (
    select 1
    from public.owner_profiles op
    where op.restaurant_id = v_rest.id
      and op.role = 'owner'
  ) into v_registered;

  -- Strictly boolean + public restaurant name only. Never expose owner email, owner_id, or user_id.
  return jsonb_build_object(
    'registered', v_registered,
    'restaurant_slug', v_rest.slug,
    'restaurant_name', v_rest.name
  );
end;
$$;

revoke all on function public.rpc_get_owner_registration_status(text) from public;
grant execute on function public.rpc_get_owner_registration_status(text) to anon, authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 7. ATOMIC SERVER-SIDE OWNER REGISTRATION RPC (SERVICE-ROLE ONLY)
-- ----------------------------------------------------------------------------
-- Uses pg_advisory_xact_lock + UNIQUE(restaurant_id) to guarantee that
-- simultaneous signup attempts can NEVER create two owners for the restaurant.
create or replace function public.rpc_claim_restaurant_owner(
  p_slug text,
  p_user_id uuid,
  p_owner_id text,
  p_full_name text,
  p_email text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rest public.restaurant_settings;
  v_owner_id text := lower(trim(coalesce(p_owner_id, '')));
  v_full_name text := trim(coalesce(p_full_name, ''));
  v_email text := lower(trim(coalesce(p_email, '')));
  v_profile public.owner_profiles;
begin
  if p_user_id is null then
    return jsonb_build_object('ok', false, 'code', 'INVALID_USER', 'error', 'Missing authenticated user ID.');
  end if;

  if v_owner_id !~ '^[a-z0-9._-]{3,32}$' then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_OWNER_ID',
      'error', 'Owner ID must be 3–32 characters using only letters, numbers, dots, underscores, or hyphens.'
    );
  end if;

  if length(v_full_name) < 2 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_NAME', 'error', 'Owner full name is required.');
  end if;

  if v_email = '' or position('@' in v_email) = 0 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_EMAIL', 'error', 'A valid email address is required.');
  end if;

  select *
  into v_rest
  from public.restaurant_settings
  where slug = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'RESTAURANT_NOT_FOUND', 'error', 'Restaurant not found.');
  end if;

  -- Serialize concurrent owner registration attempts for this restaurant inside the transaction
  perform pg_advisory_xact_lock(hashtext('intrahelp_dine_owner_claim:' || v_rest.id::text));

  -- Check if ANY owner is already registered for this restaurant
  if exists (
    select 1 from public.owner_profiles op where op.restaurant_id = v_rest.id
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'OWNER_ALREADY_REGISTERED',
      'error', 'An owner account is already registered for this restaurant. Please sign in using your existing Owner ID and password.'
    );
  end if;

  -- Check Owner ID uniqueness
  if exists (
    select 1 from public.owner_profiles op where lower(op.owner_id) = v_owner_id
  ) then
    return jsonb_build_object(
      'ok', false,
      'code', 'OWNER_ID_TAKEN',
      'error', 'That Owner ID is already in use. Please choose another Owner ID.'
    );
  end if;

  insert into public.owner_profiles (
    user_id,
    owner_id,
    restaurant_id,
    full_name,
    email,
    role,
    account_status
  )
  values (
    p_user_id,
    v_owner_id,
    v_rest.id,
    v_full_name,
    v_email,
    'owner',
    'active'
  )
  returning * into v_profile;

  -- Keep public.staff synchronized with the single authorized owner row (without duplicating)
  if exists (
    select 1 from public.staff where restaurant_id = v_rest.id and role = 'owner'
  ) then
    update public.staff
    set auth_user_id = p_user_id,
        full_name = v_full_name,
        email = v_email,
        active = true,
        updated_at = now()
    where id = (
      select id from public.staff
      where restaurant_id = v_rest.id and role = 'owner'
      order by created_at asc
      limit 1
    );
  else
    insert into public.staff (restaurant_id, auth_user_id, full_name, email, role, active)
    values (v_rest.id, p_user_id, v_full_name, v_email, 'owner', true);
  end if;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_rest.id,
    'owner_registered',
    'staff',
    v_profile.owner_id,
    v_profile.full_name,
    'owner',
    'Primary restaurant owner registered with Owner ID "' || v_profile.owner_id || '".'
  );

  return jsonb_build_object(
    'ok', true,
    'profile', jsonb_build_object(
      'user_id', v_profile.user_id,
      'owner_id', v_profile.owner_id,
      'full_name', v_profile.full_name,
      'email', v_profile.email,
      'restaurant_id', v_profile.restaurant_id,
      'role', v_profile.role,
      'account_status', v_profile.account_status,
      'created_at', v_profile.created_at
    )
  );
exception
  when unique_violation then
    return jsonb_build_object(
      'ok', false,
      'code', 'OWNER_ALREADY_REGISTERED',
      'error', 'An owner account is already registered for this restaurant. Please sign in using your existing Owner ID and password.'
    );
end;
$$;

-- CRITICAL: Only service_role (Edge Function `owner-auth`) may invoke rpc_claim_restaurant_owner.
revoke all on function public.rpc_claim_restaurant_owner(text, uuid, text, text, text) from public;
revoke all on function public.rpc_claim_restaurant_owner(text, uuid, text, text, text) from anon;
revoke all on function public.rpc_claim_restaurant_owner(text, uuid, text, text, text) from authenticated;
grant execute on function public.rpc_claim_restaurant_owner(text, uuid, text, text, text) to service_role;

-- ----------------------------------------------------------------------------
-- 8. SAFE SQL HELPER FOR LINKING AN EXISTING SUPABASE AUTH OWNER (OPTIONAL)
-- ----------------------------------------------------------------------------
-- Run manually from SQL Editor ONLY if you created an Owner user in Supabase
-- Auth before deploying v4 and want to bind it to an Owner ID safely.
create or replace function public.rpc_link_existing_owner_account(
  p_auth_email text,
  p_owner_id text,
  p_full_name text default 'Spice Garden Owner',
  p_slug text default 'spice-garden'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
begin
  select id into v_user_id
  from auth.users
  where lower(email) = lower(trim(p_auth_email))
  limit 1;

  if v_user_id is null then
    return jsonb_build_object('ok', false, 'error', 'No Supabase Auth user found for that email.');
  end if;

  return public.rpc_claim_restaurant_owner(
    p_slug,
    v_user_id,
    p_owner_id,
    p_full_name,
    lower(trim(p_auth_email))
  );
end;
$$;

revoke all on function public.rpc_link_existing_owner_account(text, text, text, text) from public;
revoke all on function public.rpc_link_existing_owner_account(text, text, text, text) from anon;
revoke all on function public.rpc_link_existing_owner_account(text, text, text, text) from authenticated;
grant execute on function public.rpc_link_existing_owner_account(text, text, text, text) to service_role;
