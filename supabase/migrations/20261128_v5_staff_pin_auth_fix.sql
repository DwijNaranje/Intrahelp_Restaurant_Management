-- ============================================================================
-- INTRAHELP DINE — MIGRATION v5
-- FIX KITCHEN & COUNTER PIN MANAGEMENT, HASHING, VERIFICATION & SESSION REVOCATION
-- ============================================================================
-- SAFE, NON-DESTRUCTIVE, IDEMPOTENT MIGRATION:
--   • Preserves existing Owner accounts (owner_profiles), Spice Garden settings,
--     27 dishes, categories, tables, orders, bills, payments, and QR codes.
--   • Reuses existing public.staff_credentials, public.staff_sessions, and
--     public.staff_login_attempts tables (zero duplicate tables).
--   • ROOT CAUSE FIXES:
--       1. Adds `extensions` to `set search_path = public, extensions` on all
--          bcrypt / pgcrypto RPCs so `crypt()`, `gen_salt('bf', 10)`, and
--          `gen_random_bytes()` resolve properly on hosted Supabase Postgres.
--       2. Drops the legacy 6-argument `rpc_verify_staff_pin` overload from
--          schema.sql (and legacy `rpc_update_role_pin` / `rpc_toggle_role_pin`)
--          so PostgREST never routes PIN checks to stale restaurant_settings cols.
--       3. Allows `pin_hash` to be NULL when Owner resets a PIN, and rejects
--          duplicate PINs across KITCHEN and COUNTER so roles stay strictly separate.
--       4. Enforces `sc.pin_hash is not null` and `ss.started_at >= sc.pin_last_changed_at`
--          inside `resolve_authorized_actor` so PIN changes, resets, or disabling
--          immediately invalidate all prior sessions.
--       5. Shortens staff terminal session TTL to 8 hours and standardizes JSON
--          response keys (`id`, `startedAt`, `expiresAt`, `configured`, `accountStatus`).
--       6. Restricts staff credential & PIN verification RPCs strictly to
--          `service_role` so all calls must pass through trusted Edge Functions
--          (`manage-staff-credentials` & `staff-pin-login`).
--       7. Removes `public.staff_credentials` from `supabase_realtime` publication.
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. ALLOW NULL pin_hash FOR EXPLICIT PIN RESET & ENSURE STRICT RLS
-- ----------------------------------------------------------------------------
alter table public.staff_credentials
  alter column pin_hash drop not null;

alter table public.staff_credentials enable row level security;
alter table public.staff_login_attempts enable row level security;

-- Drop any legacy permissive policies on staff_credentials and enforce deny-all for clients
do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public' and tablename = 'staff_credentials'
  loop
    execute format('drop policy if exists %I on public.staff_credentials', pol.policyname);
  end loop;
end $$;

create policy "Deny all direct client access to staff_credentials"
  on public.staff_credentials for all
  using (false)
  with check (false);

-- Remove public.staff_credentials from supabase_realtime publication if present
do $$
begin
  if exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'staff_credentials'
  ) then
    alter publication supabase_realtime drop table public.staff_credentials;
  end if;
end $$;

-- Update safe metadata view (NEVER exposes pin_hash; appends `configured` boolean at the end
-- to preserve positional column compatibility with v3 under PostgreSQL CREATE OR REPLACE VIEW)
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
  sc.updated_at,
  (sc.pin_hash is not null and length(trim(sc.pin_hash)) >= 20) as configured
from public.staff_credentials sc;

-- ----------------------------------------------------------------------------
-- 2. REMOVE CONFLICTING LEGACY PIN FUNCTIONS & OVERLOADS
-- ----------------------------------------------------------------------------
drop function if exists public.rpc_verify_staff_pin(text, text, text, text, uuid, text);
drop function if exists public.rpc_verify_staff_pin(text, text, text, text, uuid, text, text);
drop function if exists public.rpc_update_role_pin(text, text, text);
drop function if exists public.rpc_toggle_role_pin(text, text, boolean);

-- Revoke direct client execution on v3 credential RPCs so all mutations go through Edge Functions
do $$
begin
  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rpc_set_staff_credential_pin'
  ) then
    revoke all on function public.rpc_set_staff_credential_pin(text, text, text) from public, anon, authenticated;
  end if;

  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rpc_toggle_staff_credential_status'
  ) then
    revoke all on function public.rpc_toggle_staff_credential_status(text, text, boolean) from public, anon, authenticated;
  end if;

  if exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'rpc_revoke_role_sessions'
  ) then
    revoke all on function public.rpc_revoke_role_sessions(text, text) from public, anon, authenticated;
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- 3. HARDEN resolve_authorized_actor (Defense-in-Depth Session Invalidation)
-- ----------------------------------------------------------------------------
create or replace function public.resolve_authorized_actor(
  p_restaurant_id uuid,
  p_allowed_roles text[],
  p_terminal_token text default null
)
returns table(actor_name text, actor_role text, staff_id uuid)
language plpgsql
stable
security definer
set search_path = public, extensions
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
     and op.role = 'owner'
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

  -- 2. Verified KITCHEN or COUNTER PIN terminal session token
  --    Enforces: active role, configured PIN, not ended/revoked/expired,
  --    AND issued at or after the most recent PIN change/reset.
  if p_terminal_token is not null and length(trim(p_terminal_token)) >= 32 then
    return query
    select ss.staff_name, ss.role, ss.staff_id
    from public.staff_sessions ss
    join public.staff_credentials sc
      on sc.restaurant_id = ss.restaurant_id
     and sc.role = upper(ss.role)
     and sc.account_status = 'active'
     and sc.pin_hash is not null
     and length(trim(sc.pin_hash)) >= 20
     and ss.started_at >= sc.pin_last_changed_at
    where ss.restaurant_id = p_restaurant_id
      and ss.session_token = trim(p_terminal_token)
      and ss.ended_at is null
      and ss.revoked_at is null
      and ss.expires_at > now()
      and ss.role in ('kitchen', 'counter')
      and ss.role = any(p_allowed_roles)
    limit 1;
  end if;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. SERVICE-ROLE-ONLY OWNER CREDENTIAL MANAGEMENT RPCs
--    (Called strictly by Edge Function `manage-staff-credentials` after
--     verifying the Owner's Supabase Auth JWT and active `owner_profiles` row.)
-- ----------------------------------------------------------------------------

-- 4A. List safe credential status + active session counts (NEVER returns pin_hash)
create or replace function public.rpc_admin_list_staff_credentials(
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
begin
  select * into v_rest
  from public.restaurant_settings
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'error', 'Restaurant not found.');
  end if;

  return jsonb_build_object(
    'ok', true,
    'credentials', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'role', scs.role,
          'configured', scs.configured,
          'accountStatus', scs.account_status,
          'pinLastChangedAt', scs.pin_last_changed_at,
          'lastLoginAt', scs.last_login_at,
          'failedAttempts', scs.failed_attempts,
          'lockedUntil', scs.locked_until,
          'activeSessions', (
            select count(*)
            from public.staff_sessions ss
            where ss.restaurant_id = v_rest.id
              and ss.role = lower(scs.role)
              and ss.ended_at is null
              and ss.revoked_at is null
              and ss.expires_at > now()
          )
        )
        order by scs.role asc
      )
      from public.staff_credentials_safe scs
      where scs.restaurant_id = v_rest.id
    ), '[]'::jsonb)
  );
end;
$$;

-- 4B. Set or change 6-digit PIN (bcrypt cost 10, enforces distinct Kitchen vs Counter PINs, revokes sessions)
create or replace function public.rpc_admin_set_staff_pin(
  p_slug text,
  p_role text,
  p_new_pin text,
  p_actor_name text default 'Owner'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_rest public.restaurant_settings;
  v_role_upper text := upper(trim(coalesce(p_role, '')));
  v_role_lower text := lower(trim(coalesce(p_role, '')));
  v_other_role text;
  v_other_cred public.staff_credentials;
  v_pin_clean text := trim(coalesce(p_new_pin, ''));
  v_cred public.staff_credentials;
  v_revoked_count integer := 0;
  v_now timestamptz := now();
begin
  if v_role_upper not in ('KITCHEN', 'COUNTER') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ROLE', 'error', 'Role must be KITCHEN or COUNTER.');
  end if;

  if v_pin_clean !~ '^[0-9]{6}$' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_PIN', 'error', 'PIN must be exactly 6 numeric digits.');
  end if;

  select * into v_rest
  from public.restaurant_settings
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'RESTAURANT_NOT_FOUND', 'error', 'Restaurant not found.');
  end if;

  -- Enforce separate PINs for Kitchen and Counter
  v_other_role := case when v_role_upper = 'KITCHEN' then 'COUNTER' else 'KITCHEN' end;
  select * into v_other_cred
  from public.staff_credentials
  where restaurant_id = v_rest.id
    and role = v_other_role
    and pin_hash is not null
    and length(trim(pin_hash)) >= 20
  limit 1;

  if found and crypt(v_pin_clean, v_other_cred.pin_hash) = v_other_cred.pin_hash then
    return jsonb_build_object(
      'ok', false,
      'code', 'DUPLICATE_ROLE_PIN',
      'error', 'Kitchen and Counter must use different 6-digit PINs. Please choose a unique PIN.'
    );
  end if;

  insert into public.staff_credentials (
    restaurant_id,
    role,
    pin_hash,
    account_status,
    pin_last_changed_at,
    failed_attempts,
    locked_until,
    updated_at
  )
  values (
    v_rest.id,
    v_role_upper,
    crypt(v_pin_clean, gen_salt('bf', 10)),
    'active',
    v_now,
    0,
    null,
    v_now
  )
  on conflict (restaurant_id, role) do update
    set pin_hash = crypt(v_pin_clean, gen_salt('bf', 10)),
        account_status = 'active',
        pin_last_changed_at = v_now,
        failed_attempts = 0,
        locked_until = null,
        updated_at = v_now
  returning * into v_cred;

  -- Clear any recent failed login attempt records for this role so the new PIN works immediately
  delete from public.staff_login_attempts
  where restaurant_slug = v_rest.slug
    and role = v_role_upper
    and succeeded = false;

  -- Revoke all existing active sessions for this role so devices must re-authenticate with the new PIN
  update public.staff_sessions
  set shift_active = false,
      ended_at = v_now,
      revoked_at = v_now,
      revoked_by = coalesce(nullif(trim(p_actor_name), ''), 'Owner')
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
    coalesce(nullif(trim(p_actor_name), ''), 'Owner'),
    'owner',
    'Set/updated ' || v_role_upper || ' 6-digit PIN (bcrypt) and revoked ' || v_revoked_count || ' active session(s).'
  );

  return jsonb_build_object(
    'ok', true,
    'revokedSessions', v_revoked_count,
    'credential', jsonb_build_object(
      'role', v_cred.role,
      'configured', true,
      'accountStatus', v_cred.account_status,
      'pinLastChangedAt', v_cred.pin_last_changed_at,
      'lastLoginAt', v_cred.last_login_at,
      'failedAttempts', v_cred.failed_attempts,
      'lockedUntil', v_cred.locked_until
    )
  );
end;
$$;

-- 4C. Reset / Clear PIN (clears pin_hash, disables access until a new PIN is set, revokes all sessions)
create or replace function public.rpc_admin_reset_staff_pin(
  p_slug text,
  p_role text,
  p_actor_name text default 'Owner'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_rest public.restaurant_settings;
  v_role_upper text := upper(trim(coalesce(p_role, '')));
  v_role_lower text := lower(trim(coalesce(p_role, '')));
  v_cred public.staff_credentials;
  v_revoked_count integer := 0;
  v_now timestamptz := now();
begin
  if v_role_upper not in ('KITCHEN', 'COUNTER') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ROLE', 'error', 'Role must be KITCHEN or COUNTER.');
  end if;

  select * into v_rest
  from public.restaurant_settings
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'RESTAURANT_NOT_FOUND', 'error', 'Restaurant not found.');
  end if;

  insert into public.staff_credentials (
    restaurant_id,
    role,
    pin_hash,
    account_status,
    pin_last_changed_at,
    failed_attempts,
    locked_until,
    updated_at
  )
  values (
    v_rest.id,
    v_role_upper,
    null,
    'disabled',
    v_now,
    0,
    null,
    v_now
  )
  on conflict (restaurant_id, role) do update
    set pin_hash = null,
        account_status = 'disabled',
        pin_last_changed_at = v_now,
        failed_attempts = 0,
        locked_until = null,
        updated_at = v_now
  returning * into v_cred;

  delete from public.staff_login_attempts
  where restaurant_slug = v_rest.slug
    and role = v_role_upper;

  update public.staff_sessions
  set shift_active = false,
      ended_at = v_now,
      revoked_at = v_now,
      revoked_by = coalesce(nullif(trim(p_actor_name), ''), 'Owner')
  where restaurant_id = v_rest.id
    and role = v_role_lower
    and ended_at is null;
  get diagnostics v_revoked_count = row_count;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_rest.id,
    'staff_pin_reset',
    'pin',
    v_role_upper,
    coalesce(nullif(trim(p_actor_name), ''), 'Owner'),
    'owner',
    'Reset ' || v_role_upper || ' PIN (cleared credential & revoked ' || v_revoked_count || ' session(s)).'
  );

  return jsonb_build_object(
    'ok', true,
    'revokedSessions', v_revoked_count,
    'credential', jsonb_build_object(
      'role', v_cred.role,
      'configured', false,
      'accountStatus', 'disabled',
      'pinLastChangedAt', v_cred.pin_last_changed_at,
      'lastLoginAt', v_cred.last_login_at,
      'failedAttempts', 0,
      'lockedUntil', null
    )
  );
end;
$$;

-- 4D. Enable / Disable KITCHEN or COUNTER access (revokes sessions when disabled)
create or replace function public.rpc_admin_toggle_staff_access(
  p_slug text,
  p_role text,
  p_enabled boolean,
  p_actor_name text default 'Owner'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_rest public.restaurant_settings;
  v_role_upper text := upper(trim(coalesce(p_role, '')));
  v_role_lower text := lower(trim(coalesce(p_role, '')));
  v_cred public.staff_credentials;
  v_revoked_count integer := 0;
  v_now timestamptz := now();
begin
  if v_role_upper not in ('KITCHEN', 'COUNTER') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ROLE', 'error', 'Role must be KITCHEN or COUNTER.');
  end if;

  select * into v_rest
  from public.restaurant_settings
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'RESTAURANT_NOT_FOUND', 'error', 'Restaurant not found.');
  end if;

  select * into v_cred
  from public.staff_credentials
  where restaurant_id = v_rest.id and role = v_role_upper
  for update;

  if not found or v_cred.pin_hash is null or length(trim(v_cred.pin_hash)) < 20 then
    return jsonb_build_object(
      'ok', false,
      'code', 'PIN_NOT_CONFIGURED',
      'error', 'Set a 6-digit ' || initcap(v_role_lower) || ' PIN before enabling access.'
    );
  end if;

  update public.staff_credentials
  set account_status = case when p_enabled then 'active' else 'disabled' end,
      failed_attempts = case when p_enabled then 0 else failed_attempts end,
      locked_until = case when p_enabled then null else locked_until end,
      updated_at = v_now
  where id = v_cred.id
  returning * into v_cred;

  if not p_enabled then
    update public.staff_sessions
    set shift_active = false,
        ended_at = v_now,
        revoked_at = v_now,
        revoked_by = coalesce(nullif(trim(p_actor_name), ''), 'Owner')
    where restaurant_id = v_rest.id
      and role = v_role_lower
      and ended_at is null;
    get diagnostics v_revoked_count = row_count;
  else
    delete from public.staff_login_attempts
    where restaurant_slug = v_rest.slug
      and role = v_role_upper
      and succeeded = false;
  end if;

  insert into public.audit_logs (
    restaurant_id, action, entity_type, entity_id, actor_name, actor_role, summary
  )
  values (
    v_rest.id,
    case when p_enabled then 'staff_access_enabled' else 'staff_access_disabled' end,
    'pin',
    v_role_upper,
    coalesce(nullif(trim(p_actor_name), ''), 'Owner'),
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
      'lastLoginAt', v_cred.last_login_at,
      'failedAttempts', v_cred.failed_attempts,
      'lockedUntil', v_cred.locked_until
    )
  );
end;
$$;

-- 4E. Revoke all active sessions for KITCHEN or COUNTER
create or replace function public.rpc_admin_revoke_staff_sessions(
  p_slug text,
  p_role text,
  p_actor_name text default 'Owner'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_rest public.restaurant_settings;
  v_role_upper text := upper(trim(coalesce(p_role, '')));
  v_role_lower text := lower(trim(coalesce(p_role, '')));
  v_revoked_count integer := 0;
  v_now timestamptz := now();
begin
  if v_role_upper not in ('KITCHEN', 'COUNTER') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ROLE', 'error', 'Role must be KITCHEN or COUNTER.');
  end if;

  select * into v_rest
  from public.restaurant_settings
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'RESTAURANT_NOT_FOUND', 'error', 'Restaurant not found.');
  end if;

  update public.staff_sessions
  set shift_active = false,
      ended_at = v_now,
      revoked_at = v_now,
      revoked_by = coalesce(nullif(trim(p_actor_name), ''), 'Owner')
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
    coalesce(nullif(trim(p_actor_name), ''), 'Owner'),
    'owner',
    'Revoked ' || v_revoked_count || ' active ' || v_role_upper || ' terminal session(s).'
  );

  return jsonb_build_object('ok', true, 'revokedSessions', v_revoked_count);
end;
$$;

-- ----------------------------------------------------------------------------
-- 5. SERVICE-ROLE-ONLY STAFF PIN VERIFICATION & SESSION VALIDATION RPCs
--    (Called strictly by Edge Function `staff-pin-login`.)
-- ----------------------------------------------------------------------------
create or replace function public.rpc_verify_staff_pin(
  p_slug text,
  p_role text,
  p_pin text,
  p_staff_name text default null,
  p_station_id text default null,
  p_device_label text default 'Web Terminal',
  p_client_fingerprint text default 'web'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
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
  v_fingerprint text := coalesce(nullif(trim(p_client_fingerprint), ''), 'web');
  v_station_uuid uuid := null;
  v_role_label text;
begin
  if v_role_upper not in ('KITCHEN', 'COUNTER') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_ROLE', 'error', 'Invalid terminal role.');
  end if;

  v_role_label := case when v_role_upper = 'KITCHEN' then 'Kitchen' else 'Counter' end;

  if v_pin_clean !~ '^[0-9]{6}$' then
    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_PIN_FORMAT',
      'error', 'Enter a valid 6-digit numeric ' || v_role_label || ' PIN.'
    );
  end if;

  -- Check client-fingerprint rate limit (max 5 failed attempts in 15 minutes)
  select count(*) into v_recent_fails
  from public.staff_login_attempts
  where restaurant_slug = lower(trim(coalesce(p_slug, 'spice-garden')))
    and role = v_role_upper
    and client_fingerprint = v_fingerprint
    and succeeded = false
    and created_at > now() - interval '15 minutes';

  if v_recent_fails >= 5 then
    return jsonb_build_object(
      'ok', false,
      'code', 'RATE_LIMITED',
      'error', 'Too many incorrect ' || v_role_label || ' PIN attempts. Please wait 15 minutes or ask the restaurant Owner to reset access.'
    );
  end if;

  select * into v_rest
  from public.restaurant_settings
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    insert into public.staff_login_attempts (restaurant_slug, role, client_fingerprint, succeeded)
    values (lower(trim(coalesce(p_slug, 'spice-garden'))), v_role_upper, v_fingerprint, false);
    return jsonb_build_object('ok', false, 'code', 'INVALID_CREDENTIALS', 'error', 'Incorrect ' || v_role_label || ' PIN.');
  end if;

  select * into v_cred
  from public.staff_credentials
  where restaurant_id = v_rest.id and role = v_role_upper
  for update;

  if not found or v_cred.pin_hash is null or length(trim(v_cred.pin_hash)) < 20 then
    insert into public.staff_login_attempts (restaurant_slug, role, client_fingerprint, succeeded)
    values (v_rest.slug, v_role_upper, v_fingerprint, false);
    return jsonb_build_object(
      'ok', false,
      'code', 'PIN_NOT_CONFIGURED',
      'error', v_role_label || ' PIN has not been set by the restaurant Owner yet.'
    );
  end if;

  if v_cred.account_status <> 'active' then
    return jsonb_build_object(
      'ok', false,
      'code', 'ACCESS_DISABLED',
      'error', v_role_label || ' access is currently disabled by the restaurant Owner.'
    );
  end if;

  if v_cred.locked_until is not null and v_cred.locked_until > now() then
    return jsonb_build_object(
      'ok', false,
      'code', 'RATE_LIMITED',
      'error', v_role_label || ' login is temporarily locked due to repeated incorrect PIN attempts. Try again shortly.'
    );
  end if;

  -- Verify bcrypt hash strictly for THIS role only
  if crypt(v_pin_clean, v_cred.pin_hash) <> v_cred.pin_hash then
    insert into public.staff_login_attempts (restaurant_slug, role, client_fingerprint, succeeded)
    values (v_rest.slug, v_role_upper, v_fingerprint, false);

    update public.staff_credentials
    set failed_attempts = failed_attempts + 1,
        locked_until = case when failed_attempts + 1 >= 5 then now() + interval '10 minutes' else locked_until end,
        updated_at = now()
    where id = v_cred.id;

    return jsonb_build_object(
      'ok', false,
      'code', 'INVALID_CREDENTIALS',
      'error', 'Incorrect 6-digit ' || v_role_label || ' PIN.'
    );
  end if;

  -- Safely parse optional kitchen station UUID (ignore 'all' or non-UUID values)
  if v_role_lower = 'kitchen' and p_station_id is not null
     and trim(p_station_id) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_station_uuid := trim(p_station_id)::uuid;
  end if;

  -- Reset failed attempt counters on successful verification
  update public.staff_credentials
  set failed_attempts = 0,
      locked_until = null,
      last_login_at = now(),
      updated_at = now()
  where id = v_cred.id;

  insert into public.staff_login_attempts (restaurant_slug, role, client_fingerprint, succeeded)
  values (v_rest.slug, v_role_upper, v_fingerprint, true);

  -- Issue short-lived (8-hour) high-entropy opaque session token
  v_token := encode(gen_random_bytes(32), 'hex');

  insert into public.staff_sessions (
    restaurant_id,
    staff_name,
    role,
    station_id,
    device_label,
    session_token,
    shift_active,
    expires_at
  )
  values (
    v_rest.id,
    coalesce(nullif(trim(p_staff_name), ''), case when v_role_lower = 'kitchen' then 'Kitchen Display' else 'Counter Cashier' end),
    v_role_lower,
    v_station_uuid,
    coalesce(nullif(trim(p_device_label), ''), v_role_upper || ' Terminal'),
    v_token,
    (v_role_lower = 'counter'),
    now() + interval '8 hours'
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
      'id', v_session.id,
      'terminalToken', v_session.session_token,
      'role', v_session.role,
      'restaurantSlug', v_rest.slug,
      'staffName', v_session.staff_name,
      'stationId', coalesce(v_session.station_id::text, 'all'),
      'shiftActive', v_session.shift_active,
      'startedAt', v_session.started_at,
      'expiresAt', v_session.expires_at
    )
  );
end;
$$;

-- 5B. Validate an active KITCHEN or COUNTER terminal session token
create or replace function public.rpc_validate_staff_session(
  p_slug text,
  p_role text,
  p_terminal_token text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
as $$
declare
  v_rest public.restaurant_settings;
  v_role_lower text := lower(trim(coalesce(p_role, '')));
  v_role_upper text := upper(trim(coalesce(p_role, '')));
  v_session public.staff_sessions;
  v_cred public.staff_credentials;
begin
  if v_role_lower not in ('kitchen', 'counter') or p_terminal_token is null or length(trim(p_terminal_token)) < 32 then
    return jsonb_build_object('ok', false, 'code', 'SESSION_INVALID', 'error', 'Staff session is invalid.');
  end if;

  select * into v_rest
  from public.restaurant_settings
  where lower(slug) = lower(trim(coalesce(p_slug, 'spice-garden')))
  limit 1;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'SESSION_INVALID', 'error', 'Restaurant not found.');
  end if;

  select * into v_cred
  from public.staff_credentials
  where restaurant_id = v_rest.id and role = v_role_upper
  limit 1;

  if not found or v_cred.account_status <> 'active' or v_cred.pin_hash is null then
    return jsonb_build_object(
      'ok', false,
      'code', 'ACCESS_REVOKED',
      'error', initcap(v_role_lower) || ' access was disabled or reset by the Owner.'
    );
  end if;

  select * into v_session
  from public.staff_sessions
  where restaurant_id = v_rest.id
    and role = v_role_lower
    and session_token = trim(p_terminal_token)
    and ended_at is null
    and revoked_at is null
    and expires_at > now()
    and started_at >= v_cred.pin_last_changed_at
  limit 1;

  if not found then
    return jsonb_build_object(
      'ok', false,
      'code', 'SESSION_REVOKED',
      'error', 'Your ' || initcap(v_role_lower) || ' session has expired or been revoked. Please sign in again.'
    );
  end if;

  return jsonb_build_object(
    'ok', true,
    'session', jsonb_build_object(
      'id', v_session.id,
      'role', v_session.role,
      'restaurantSlug', v_rest.slug,
      'staffName', v_session.staff_name,
      'stationId', coalesce(v_session.station_id::text, 'all'),
      'shiftActive', v_session.shift_active,
      'startedAt', v_session.started_at,
      'expiresAt', v_session.expires_at
    )
  );
end;
$$;

-- 5C. End a terminal session cleanly on logout
create or replace function public.rpc_end_terminal_session(p_terminal_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_terminal_token is null or length(trim(p_terminal_token)) < 32 then
    return jsonb_build_object('ok', true);
  end if;
  update public.staff_sessions
  set shift_active = false,
      ended_at = coalesce(ended_at, now())
  where session_token = trim(p_terminal_token);
  return jsonb_build_object('ok', true);
end;
$$;

-- Restrict ALL sensitive staff credential & PIN verification RPCs strictly to service_role
revoke all on function public.rpc_admin_list_staff_credentials(text) from public, anon, authenticated;
grant execute on function public.rpc_admin_list_staff_credentials(text) to service_role;

revoke all on function public.rpc_admin_set_staff_pin(text, text, text, text) from public, anon, authenticated;
grant execute on function public.rpc_admin_set_staff_pin(text, text, text, text) to service_role;

revoke all on function public.rpc_admin_reset_staff_pin(text, text, text) from public, anon, authenticated;
grant execute on function public.rpc_admin_reset_staff_pin(text, text, text) to service_role;

revoke all on function public.rpc_admin_toggle_staff_access(text, text, boolean, text) from public, anon, authenticated;
grant execute on function public.rpc_admin_toggle_staff_access(text, text, boolean, text) to service_role;

revoke all on function public.rpc_admin_revoke_staff_sessions(text, text, text) from public, anon, authenticated;
grant execute on function public.rpc_admin_revoke_staff_sessions(text, text, text) to service_role;

revoke all on function public.rpc_verify_staff_pin(text, text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.rpc_verify_staff_pin(text, text, text, text, text, text, text) to service_role;

revoke all on function public.rpc_validate_staff_session(text, text, text) from public, anon, authenticated;
grant execute on function public.rpc_validate_staff_session(text, text, text) to service_role;

revoke all on function public.rpc_end_terminal_session(text) from public, anon, authenticated;
grant execute on function public.rpc_end_terminal_session(text) to service_role;

-- Ensure rpc_get_staff_workspace_snapshot includes `extensions` in search_path and returns `configured` on staff_credentials
create or replace function public.rpc_get_staff_workspace_snapshot(
  p_slug text default 'spice-garden',
  p_terminal_token text default null
)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, extensions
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
        'ended_at', coalesce(ss.ended_at, case when ss.expires_at <= now() then ss.expires_at else null end),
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
