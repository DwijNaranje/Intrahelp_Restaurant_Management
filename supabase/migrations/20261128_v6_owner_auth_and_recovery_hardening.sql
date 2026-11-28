-- ============================================================================
-- INTRAHELP DINE — MIGRATION v6
-- OWNER AUTHENTICATION, RECOVERY & STAFF CREDENTIAL HARDENING (SPICE GARDEN)
-- ============================================================================
-- SAFE, NON-DESTRUCTIVE, IDEMPOTENT MIGRATION:
--   • Preserves existing Owner account (owner_profiles + auth.users), Owner ID,
--     email, Spice Garden settings, menu, categories, tables, QR codes, orders,
--     bills, payments, Realtime subscriptions, and existing Kitchen/Counter PINs.
--   • Explicitly grants SELECT on public.owner_profiles to authenticated (scoped
--     strictly by existing RLS `user_id = auth.uid()`) and revokes all direct
--     privileges from anon, plus revokes INSERT/UPDATE/DELETE from authenticated.
--   • Ensures public.owner_profiles is NOT exposed in supabase_realtime.
--   • Safely synchronizes owner_profiles.email with auth.users.email if an owner
--     updated their email in Supabase Auth (never creates a second owner).
--   • Adds service_role-only RPC `rpc_get_owner_auth_record` so `owner-auth`
--     resolves Owner ID -> authoritative auth.users email & status atomically.
--   • Ensures `owner_login_attempts` exists with deny-all client RLS.
--   • Standardizes single-owner duplicate error message across DB & Edge Function.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. EXPLICIT TABLE PRIVILEGES ON public.owner_profiles & public_restaurant_profile
-- ----------------------------------------------------------------------------
alter table public.owner_profiles enable row level security;

revoke all on table public.owner_profiles from public;
revoke all on table public.owner_profiles from anon;
revoke insert, update, delete, truncate, references, trigger on table public.owner_profiles from authenticated;
grant select on table public.owner_profiles to authenticated;
grant all on table public.owner_profiles to service_role;

grant select on public.public_restaurant_profile to anon, authenticated;

-- Remove public.owner_profiles from supabase_realtime publication if present
do $$
begin
  if exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'owner_profiles'
  ) then
    alter publication supabase_realtime drop table public.owner_profiles;
  end if;
end $$;

-- Ensure owner_login_attempts table & deny-all RLS exist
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

revoke all on table public.owner_login_attempts from public, anon, authenticated;
grant all on table public.owner_login_attempts to service_role;

drop policy if exists "Deny direct client access to owner_login_attempts" on public.owner_login_attempts;
create policy "Deny direct client access to owner_login_attempts"
  on public.owner_login_attempts for all
  using (false)
  with check (false);

-- ----------------------------------------------------------------------------
-- 2. SAFE REPAIR OF EXISTING OWNER PROFILE EMAIL / STAFF SYNC (NO DUPLICATES)
-- ----------------------------------------------------------------------------
-- Keep owner_profiles.email normalized and aligned with auth.users.email
update public.owner_profiles op
set email = lower(trim(u.email)),
    updated_at = now()
from auth.users u
where u.id = op.user_id
  and u.email is not null
  and trim(u.email) <> ''
  and lower(trim(op.email)) <> lower(trim(u.email));

-- Ensure owner_profiles.owner_id is stored lowercase & trimmed
update public.owner_profiles
set owner_id = lower(trim(owner_id)),
    updated_at = now()
where owner_id <> lower(trim(owner_id));

-- Keep legacy public.staff owner record linked to the existing owner_profiles row (never duplicates)
update public.staff s
set auth_user_id = op.user_id,
    full_name = op.full_name,
    email = op.email,
    active = (op.account_status = 'active'),
    updated_at = now()
from public.owner_profiles op
where s.restaurant_id = op.restaurant_id
  and s.role = 'owner'
  and (
    s.auth_user_id is distinct from op.user_id
    or lower(coalesce(s.email, '')) <> lower(op.email)
  );

-- ----------------------------------------------------------------------------
-- 3. SERVICE-ROLE-ONLY OWNER AUTH LOOKUP RPC (RESOLVES OWNER ID OR EMAIL)
-- ----------------------------------------------------------------------------
-- Used exclusively by the `owner-auth` Edge Function so Owner ID -> Supabase Auth
-- email resolution is authoritative and NEVER exposed to anon or authenticated clients.
create or replace function public.rpc_get_owner_auth_record(
  p_slug text default 'spice-garden'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_rest public.restaurant_settings;
  v_rec record;
begin
  select *
  into v_rest
  from public.restaurant_settings
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    return jsonb_build_object('found', false);
  end if;

  select
    op.user_id,
    op.owner_id,
    op.full_name,
    coalesce(nullif(lower(trim(u.email)), ''), lower(trim(op.email))) as auth_email,
    op.restaurant_id,
    op.role,
    op.account_status,
    (u.email_confirmed_at is not null) as email_confirmed
  into v_rec
  from public.owner_profiles op
  join auth.users u on u.id = op.user_id
  where op.restaurant_id = v_rest.id
    and op.role = 'owner'
  limit 1;

  if not found then
    return jsonb_build_object('found', false, 'restaurant_id', v_rest.id);
  end if;

  return jsonb_build_object(
    'found', true,
    'user_id', v_rec.user_id,
    'owner_id', lower(trim(v_rec.owner_id)),
    'full_name', v_rec.full_name,
    'email', v_rec.auth_email,
    'restaurant_id', v_rec.restaurant_id,
    'role', v_rec.role,
    'account_status', v_rec.account_status,
    'email_confirmed', v_rec.email_confirmed
  );
end;
$$;

revoke all on function public.rpc_get_owner_auth_record(text) from public, anon, authenticated;
grant execute on function public.rpc_get_owner_auth_record(text) to service_role;

-- ----------------------------------------------------------------------------
-- 4. UPDATE rpc_get_owner_registration_status TO REQUIRE VALID auth.users LINK
-- ----------------------------------------------------------------------------
-- Guarantees that an orphaned/deleted auth user never permanently locks out registration,
-- while a valid registered owner always returns registered = true (zero PII exposed).
create or replace function public.rpc_get_owner_registration_status(
  p_slug text default 'spice-garden'
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_rest public.restaurant_settings;
  v_registered boolean := false;
begin
  select *
  into v_rest
  from public.restaurant_settings
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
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
    join auth.users u on u.id = op.user_id
    where op.restaurant_id = v_rest.id
      and op.role = 'owner'
  ) into v_registered;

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
-- 5. STANDARDIZE ALREADY-REGISTERED MESSAGE IN rpc_claim_restaurant_owner
-- ----------------------------------------------------------------------------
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
set search_path = public, extensions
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
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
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
      'error', 'An owner account is already registered for this restaurant. Please sign in using your existing credentials.'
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
      'error', 'An owner account is already registered for this restaurant. Please sign in using your existing credentials.'
    );
end;
$$;

revoke all on function public.rpc_claim_restaurant_owner(text, uuid, text, text, text) from public, anon, authenticated;
grant execute on function public.rpc_claim_restaurant_owner(text, uuid, text, text, text) to service_role;
