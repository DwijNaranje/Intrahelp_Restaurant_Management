// ============================================================================
// SUPABASE EDGE FUNCTION: staff-pin-login
// Secure server-side PIN verification, session validation, and logout for
// KITCHEN and COUNTER terminals (Spice Garden).
//
// Security Guarantees:
//   • Never exposes pin_hash to the browser.
//   • Accepts ONLY a 6-digit numeric PIN for KITCHEN or COUNTER — rejects Owner
//     credentials and cross-role PINs.
//   • Verifies bcrypt PIN hash strictly on the server via service_role-only RPC.
//   • Enforces DB-backed rate limits & failed-attempt lockouts (HTTP 429).
//   • Rejects disabled staff roles (HTTP 403) and unconfigured/reset PINs (HTTP 401).
//   • Issues a short-lived (8-hour) opaque terminal session token.
//   • Validates active sessions on demand so PIN changes, resets, or role disable
//     invalidate live terminals promptly.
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

async function computeClientFingerprint(req: Request): Promise<string> {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('cf-connecting-ip') ||
    'unknown';
  const ua = req.headers.get('user-agent') || 'ua';
  const hashBuf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`staff_pin|${ip}|${ua}`)
  );
  return Array.from(new Uint8Array(hashBuf))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface StaffPinPayload {
  action?: 'login' | 'validate_session' | 'logout';
  restaurantSlug?: string;
  role?: string;
  pin?: string;
  terminalToken?: string;
  staffName?: string;
  stationId?: string | null;
  deviceLabel?: string;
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
    if (!supabaseUrl || !serviceRoleKey) {
      return jsonResponse(
        req,
        { ok: false, error: 'Server authentication service is not configured.' },
        500
      );
    }

    const body = (await req.json().catch(() => ({}))) as StaffPinPayload;
    const action = body.action || 'login';
    const restaurantSlug = String(body.restaurantSlug || RESTAURANT_SLUG).trim().toLowerCase();

    if (restaurantSlug !== RESTAURANT_SLUG) {
      return jsonResponse(req, { ok: false, error: 'Invalid restaurant identifier.' }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // -----------------------------------------------------------------------
    // ACTION: LOGOUT — Revoke/end active terminal session token
    // -----------------------------------------------------------------------
    if (action === 'logout') {
      const token = String(body.terminalToken || '').trim();
      if (token.length >= 32) {
        await adminClient.rpc('rpc_end_terminal_session', {
          p_terminal_token: token,
        });
      }
      return jsonResponse(req, { ok: true }, 200);
    }

    const role = String(body.role || '').trim().toUpperCase();
    if (role !== 'KITCHEN' && role !== 'COUNTER') {
      return jsonResponse(
        req,
        { ok: false, error: 'Terminal login is only available for Kitchen or Counter.' },
        400
      );
    }

    // -----------------------------------------------------------------------
    // ACTION: VALIDATE_SESSION — Verify in-memory terminal token is still valid
    // -----------------------------------------------------------------------
    if (action === 'validate_session') {
      const token = String(body.terminalToken || '').trim();
      if (token.length < 32) {
        return jsonResponse(
          req,
          { ok: false, code: 'SESSION_INVALID', error: 'Staff session is invalid.' },
          401
        );
      }

      const { data, error } = await adminClient.rpc('rpc_validate_staff_session', {
        p_slug: RESTAURANT_SLUG,
        p_role: role,
        p_terminal_token: token,
      });

      if (error || !data) {
        return jsonResponse(
          req,
          { ok: false, code: 'SESSION_INVALID', error: 'Unable to validate staff session.' },
          401
        );
      }

      const result = data as { ok: boolean; code?: string; error?: string; session?: Record<string, unknown> };
      if (!result.ok) {
        return jsonResponse(req, result as Record<string, unknown>, 401);
      }

      return jsonResponse(req, { ok: true, session: result.session }, 200);
    }

    // -----------------------------------------------------------------------
    // ACTION: LOGIN — Verify 6-digit numeric PIN for KITCHEN or COUNTER only
    // -----------------------------------------------------------------------
    const pin = String(body.pin || '').trim();
    const roleLabel = role === 'KITCHEN' ? 'Kitchen' : 'Counter';

    // Reject anything other than exactly 6 numeric digits (including Owner ID/passwords)
    if (!/^\d{6}$/.test(pin)) {
      return jsonResponse(
        req,
        { ok: false, code: 'INVALID_PIN_FORMAT', error: `Enter a valid 6-digit numeric ${roleLabel} PIN.` },
        400
      );
    }

    const staffName = body.staffName ? String(body.staffName).trim().slice(0, 80) : null;
    const stationId =
      role === 'KITCHEN' && body.stationId && body.stationId !== 'all'
        ? String(body.stationId).trim()
        : null;
    const deviceLabel = String(body.deviceLabel || `${role} Terminal`).trim().slice(0, 80);
    const clientFingerprint = await computeClientFingerprint(req);

    const { data, error } = await adminClient.rpc('rpc_verify_staff_pin', {
      p_slug: RESTAURANT_SLUG,
      p_role: role,
      p_pin: pin,
      p_staff_name: staffName,
      p_station_id: stationId,
      p_device_label: deviceLabel,
      p_client_fingerprint: clientFingerprint,
    });

    if (error || !data) {
      return jsonResponse(
        req,
        { ok: false, error: `Unable to verify ${roleLabel} PIN right now.` },
        500
      );
    }

    const result = data as {
      ok: boolean;
      code?: string;
      error?: string;
      session?: Record<string, unknown>;
    };

    if (!result.ok) {
      const status =
        result.code === 'RATE_LIMITED'
          ? 429
          : result.code === 'ACCESS_DISABLED'
            ? 403
            : 401;
      return jsonResponse(
        req,
        {
          ok: false,
          code: result.code || 'INVALID_CREDENTIALS',
          error: result.error || `Incorrect 6-digit ${roleLabel} PIN.`,
        },
        status
      );
    }

    return jsonResponse(req, { ok: true, session: result.session }, 200);
  } catch {
    return jsonResponse(
      req,
      { ok: false, error: 'Unable to verify credentials right now.' },
      500
    );
  }
});
