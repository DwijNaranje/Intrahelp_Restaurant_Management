// ============================================================================
// SUPABASE EDGE FUNCTION: manage-staff-credentials
// Owner-only management for KITCHEN and COUNTER 6-digit PINs, access toggles,
// PIN resets, and active session revocation.
//
// Security Guarantees:
//   • Verifies Owner Supabase Auth Bearer JWT server-side via adminClient.auth.getUser(jwt).
//   • Explicitly confirms caller is an ACTIVE OWNER of Spice Garden in owner_profiles
//     (or legacy staff owner row). Rejects Kitchen/Counter/unauthenticated callers (401/403).
//   • Executes service_role-only PostgreSQL RPCs that hash 6-digit PINs with bcrypt
//     (pgcrypto cost 10) and enforce distinct PINs between Kitchen and Counter.
//   • Revokes active sessions whenever a PIN changes, is reset, or access is disabled.
//   • Never returns pin_hash or plaintext PINs.
//   • Reflects Origin header (no wildcard * on authenticated endpoint).
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const RESTAURANT_SLUG = 'spice-garden';

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
    'Content-Type': 'application/json',
  };
  if (origin) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

function jsonResponse(
  req: Request,
  body: Record<string, unknown>,
  status = 200
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: buildCorsHeaders(req),
  });
}

interface ManageRequest {
  action?: 'list' | 'set_pin' | 'reset_pin' | 'toggle_status' | 'revoke_sessions';
  restaurantSlug?: string;
  role?: 'KITCHEN' | 'COUNTER';
  newPin?: string;
  enabled?: boolean;
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }

  if (req.method !== 'POST') {
    return jsonResponse(req, { ok: false, error: 'Method not allowed.' }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const authHeader = req.headers.get('Authorization') || req.headers.get('authorization');

    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse(req, { ok: false, error: 'Server environment is not configured.' }, 500);
    }

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return jsonResponse(req, { ok: false, error: 'Owner authentication token is required.' }, 401);
    }

    const jwt = authHeader.slice('Bearer '.length).trim();
    if (!jwt) {
      return jsonResponse(req, { ok: false, error: 'Owner authentication token is required.' }, 401);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // 1. Authoritatively verify Supabase Auth JWT server-side
    const { data: userData, error: userErr } = await adminClient.auth.getUser(jwt);
    if (userErr || !userData?.user) {
      return jsonResponse(
        req,
        { ok: false, error: 'Invalid or expired Owner session. Please sign in again.' },
        401
      );
    }

    const authUser = userData.user;

    const body = (await req.json().catch(() => ({}))) as ManageRequest;
    const action = body.action;
    const restaurantSlug = String(body.restaurantSlug || RESTAURANT_SLUG).trim().toLowerCase();

    if (restaurantSlug !== RESTAURANT_SLUG) {
      return jsonResponse(req, { ok: false, error: 'Invalid restaurant identifier.' }, 400);
    }

    // 2. Resolve Spice Garden restaurant_id & verify caller is the active OWNER of Spice Garden
    const { data: restRow, error: restErr } = await adminClient
      .from('restaurant_settings')
      .select('id, slug')
      .eq('slug', RESTAURANT_SLUG)
      .maybeSingle();

    if (restErr || !restRow) {
      return jsonResponse(req, { ok: false, error: 'Restaurant configuration not found.' }, 404);
    }

    const { data: ownerProfile } = await adminClient
      .from('owner_profiles')
      .select('user_id, full_name, role, account_status, restaurant_id')
      .eq('user_id', authUser.id)
      .eq('restaurant_id', restRow.id)
      .eq('role', 'owner')
      .eq('account_status', 'active')
      .maybeSingle();

    let actorName = ownerProfile?.full_name || '';

    if (!ownerProfile) {
      // Safe fallback for legacy v3 owner row in public.staff
      const { data: staffOwner } = await adminClient
        .from('staff')
        .select('id, full_name, role, active, restaurant_id')
        .eq('auth_user_id', authUser.id)
        .eq('restaurant_id', restRow.id)
        .eq('role', 'owner')
        .eq('active', true)
        .maybeSingle();

      if (!staffOwner) {
        return jsonResponse(
          req,
          { ok: false, error: 'Forbidden: Only the active Spice Garden Owner can manage staff PINs.' },
          403
        );
      }
      actorName = staffOwner.full_name || 'Spice Garden Owner';
    }

    // 3. Action: LIST safe credential summaries (never returns pin_hash)
    if (action === 'list') {
      const { data, error } = await adminClient.rpc('rpc_admin_list_staff_credentials', {
        p_slug: RESTAURANT_SLUG,
      });
      if (error || !data) {
        return jsonResponse(
          req,
          { ok: false, error: error?.message || 'Unable to load staff credentials.' },
          500
        );
      }
      return jsonResponse(req, data as Record<string, unknown>, 200);
    }

    const role = String(body.role || '').trim().toUpperCase();
    if (role !== 'KITCHEN' && role !== 'COUNTER') {
      return jsonResponse(req, { ok: false, error: 'Target role must be KITCHEN or COUNTER.' }, 400);
    }

    // 4. Action: SET / CHANGE 6-digit PIN
    if (action === 'set_pin') {
      const pin = String(body.newPin || '').trim();
      if (!/^\d{6}$/.test(pin)) {
        return jsonResponse(req, { ok: false, error: 'PIN must be exactly 6 numeric digits.' }, 400);
      }

      const { data, error } = await adminClient.rpc('rpc_admin_set_staff_pin', {
        p_slug: RESTAURANT_SLUG,
        p_role: role,
        p_new_pin: pin,
        p_actor_name: actorName,
      });

      if (error || !data) {
        return jsonResponse(
          req,
          { ok: false, error: error?.message || 'Unable to save staff PIN.' },
          500
        );
      }

      const res = data as { ok?: boolean; error?: string; code?: string };
      if (!res.ok) {
        return jsonResponse(req, res as Record<string, unknown>, 400);
      }
      return jsonResponse(req, res as Record<string, unknown>, 200);
    }

    // 5. Action: RESET / CLEAR PIN (disables access & revokes all sessions until a new PIN is set)
    if (action === 'reset_pin') {
      const { data, error } = await adminClient.rpc('rpc_admin_reset_staff_pin', {
        p_slug: RESTAURANT_SLUG,
        p_role: role,
        p_actor_name: actorName,
      });

      if (error || !data) {
        return jsonResponse(
          req,
          { ok: false, error: error?.message || 'Unable to reset staff PIN.' },
          500
        );
      }

      const res = data as { ok?: boolean; error?: string };
      return jsonResponse(req, res as Record<string, unknown>, res.ok ? 200 : 400);
    }

    // 6. Action: TOGGLE ENABLE / DISABLE ACCESS
    if (action === 'toggle_status') {
      const { data, error } = await adminClient.rpc('rpc_admin_toggle_staff_access', {
        p_slug: RESTAURANT_SLUG,
        p_role: role,
        p_enabled: Boolean(body.enabled),
        p_actor_name: actorName,
      });

      if (error || !data) {
        return jsonResponse(
          req,
          { ok: false, error: error?.message || 'Unable to update staff access status.' },
          500
        );
      }

      const res = data as { ok?: boolean; error?: string };
      return jsonResponse(req, res as Record<string, unknown>, res.ok ? 200 : 400);
    }

    // 7. Action: REVOKE ALL ACTIVE SESSIONS FOR ROLE
    if (action === 'revoke_sessions') {
      const { data, error } = await adminClient.rpc('rpc_admin_revoke_staff_sessions', {
        p_slug: RESTAURANT_SLUG,
        p_role: role,
        p_actor_name: actorName,
      });

      if (error || !data) {
        return jsonResponse(
          req,
          { ok: false, error: error?.message || 'Unable to revoke active sessions.' },
          500
        );
      }

      const res = data as { ok?: boolean; error?: string };
      return jsonResponse(req, res as Record<string, unknown>, res.ok ? 200 : 400);
    }

    return jsonResponse(req, { ok: false, error: 'Unsupported credential action.' }, 400);
  } catch {
    return jsonResponse(
      req,
      { ok: false, error: 'Unable to update staff credentials right now.' },
      500
    );
  }
});
