// ============================================================================
// SUPABASE EDGE FUNCTION: owner-auth
// Secure server-side Owner Registration, Owner-ID Sign In, Status Check, and
// Password Recovery for Spice Garden (Single-Owner-Per-Restaurant Enforcement).
//
// Security Guarantees:
//   • Never exposes SUPABASE_SERVICE_ROLE_KEY to the browser.
//   • Never exposes the registered owner's email, user_id, or owner_id publicly.
//   • Never logs passwords, emails, or recovery tokens.
//   • Reflects Origin header (no wildcard * CORS).
//   • Enforces ONE OWNER PER RESTAURANT atomically via PostgreSQL advisory lock
//     + UNIQUE(restaurant_id) constraint (`rpc_claim_restaurant_owner`).
//   • Race-condition safe: if two signups arrive concurrently, the losing
//     request automatically deletes its newly created Auth user and returns
//     HTTP 409 with the exact already-registered error message.
//   • Owner Sign In looks up Owner ID strictly server-side (resolving the
//     authoritative auth.users email via `rpc_get_owner_auth_record` with safe
//     fallback to `owner_profiles`), verifies active OWNER status, signs in via
//     Supabase Auth (`signInWithPassword`), and returns a standard Supabase
//     session (`access_token`, `refresh_token`) supporting multiple devices.
//   • Forgot Password validates the email format, restricts `redirectTo` to
//     `<caller-origin>/admin/reset-password`, triggers real Supabase Auth
//     `resetPasswordForEmail` when the email matches the active owner, surfaces
//     genuine SMTP/delivery errors honestly (never fakes email delivery), and
//     never reveals whether an arbitrary email is registered.
//   • Rate-limits failed Owner Sign In and recovery attempts per client fingerprint.
// ============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

const ALREADY_REGISTERED_MSG =
  'An owner account is already registered for this restaurant. Please sign in using your existing credentials.';

const INVALID_CREDENTIALS_MSG = 'Invalid Owner ID or password.';

const GENERIC_RECOVERY_MSG =
  'If that email address is registered to the Spice Garden Owner account, a password recovery link has been sent. Please check your inbox and spam folder.';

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

function validateOwnerId(raw: string): string | null {
  const normalized = raw.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(normalized)) {
    return null;
  }
  return normalized;
}

function validateEmail(raw: string): string | null {
  const normalized = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalized) || normalized.length > 254) {
    return null;
  }
  return normalized;
}

function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) {
    return 'Password must be at least 8 characters long.';
  }
  if (password.length > 128) {
    return 'Password must be 128 characters or fewer.';
  }
  if (!/[A-Z]/.test(password)) {
    return 'Password must include at least one uppercase letter.';
  }
  if (!/[a-z]/.test(password)) {
    return 'Password must include at least one lowercase letter.';
  }
  if (!/\d/.test(password)) {
    return 'Password must include at least one number.';
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return 'Password must include at least one special character (e.g. !@#$%).';
  }
  return null;
}

function sanitizeResetRedirectTo(
  rawRedirect: string | undefined,
  req: Request
): string | undefined {
  const originHeader = req.headers.get('origin');
  const candidate = rawRedirect?.trim() || (originHeader ? `${originHeader}/admin/reset-password` : '');
  if (!candidate) return undefined;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return undefined;
    }
    if (originHeader) {
      const originParsed = new URL(originHeader);
      if (parsed.origin !== originParsed.origin) {
        return `${originParsed.origin}/admin/reset-password`;
      }
    }
    return `${parsed.origin}/admin/reset-password`;
  } catch {
    return undefined;
  }
}

async function computeClientFingerprint(req: Request): Promise<string> {
  const ip =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('cf-connecting-ip') ||
    'unknown';
  const ua = req.headers.get('user-agent') || 'ua';
  const hashBuf = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`owner_auth|${ip}|${ua}`)
  );
  return Array.from(new Uint8Array(hashBuf))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

interface OwnerAuthRecord {
  user_id: string;
  owner_id: string;
  full_name: string;
  email: string;
  restaurant_id: string;
  role: string;
  account_status: string;
  email_confirmed?: boolean;
}

async function resolveOwnerRecord(
  adminClient: ReturnType<typeof createClient>
): Promise<OwnerAuthRecord | null> {
  // Prefer v6 authoritative RPC joining owner_profiles + auth.users
  const { data: rpcData, error: rpcErr } = await adminClient.rpc('rpc_get_owner_auth_record', {
    p_slug: RESTAURANT_SLUG,
  });

  if (!rpcErr && rpcData && typeof rpcData === 'object') {
    const rec = rpcData as { found?: boolean } & Partial<OwnerAuthRecord>;
    if (rec.found && rec.user_id && rec.owner_id && rec.email && rec.restaurant_id) {
      return {
        user_id: rec.user_id,
        owner_id: rec.owner_id.toLowerCase(),
        full_name: rec.full_name || 'Spice Garden Owner',
        email: rec.email.toLowerCase(),
        restaurant_id: rec.restaurant_id,
        role: rec.role || 'owner',
        account_status: rec.account_status || 'active',
        email_confirmed: rec.email_confirmed,
      };
    }
    if (rec.found === false) {
      return null;
    }
  }

  // Safe fallback if migration v6 has not been applied yet (compatible with v4 schema)
  const { data: restRow } = await adminClient
    .from('restaurant_settings')
    .select('id')
    .eq('slug', RESTAURANT_SLUG)
    .maybeSingle();

  if (!restRow) return null;

  const { data: ownerProfile } = await adminClient
    .from('owner_profiles')
    .select('user_id, owner_id, full_name, email, restaurant_id, role, account_status')
    .eq('restaurant_id', restRow.id)
    .eq('role', 'owner')
    .maybeSingle();

  if (!ownerProfile) return null;

  let authoritativeEmail = String(ownerProfile.email || '').trim().toLowerCase();
  let emailConfirmed: boolean | undefined;

  const { data: authUserRes } = await adminClient.auth.admin
    .getUserById(ownerProfile.user_id)
    .catch(() => ({ data: null }));

  if (authUserRes?.user?.email) {
    authoritativeEmail = authUserRes.user.email.trim().toLowerCase();
    emailConfirmed = Boolean(authUserRes.user.email_confirmed_at);
  }

  return {
    user_id: ownerProfile.user_id,
    owner_id: String(ownerProfile.owner_id || '').trim().toLowerCase(),
    full_name: ownerProfile.full_name || 'Spice Garden Owner',
    email: authoritativeEmail,
    restaurant_id: ownerProfile.restaurant_id,
    role: ownerProfile.role || 'owner',
    account_status: ownerProfile.account_status || 'active',
    email_confirmed: emailConfirmed,
  };
}

interface OwnerAuthPayload {
  action?: 'status' | 'signup' | 'signin' | 'forgot_password';
  restaurantSlug?: string;
  ownerId?: string;
  fullName?: string;
  email?: string;
  password?: string;
  identifier?: string;
  redirectTo?: string;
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
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

    if (!supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse(
        req,
        { ok: false, error: 'Server authentication service is not configured.' },
        500
      );
    }

    const body = (await req.json().catch(() => ({}))) as OwnerAuthPayload;
    const action = body.action;
    const slug = String(body.restaurantSlug || RESTAURANT_SLUG).trim().toLowerCase() || RESTAURANT_SLUG;

    if (slug !== RESTAURANT_SLUG) {
      return jsonResponse(req, { ok: false, error: 'Invalid restaurant identifier.' }, 400);
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const anonClient = createClient(supabaseUrl, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // -----------------------------------------------------------------------
    // ACTION 1: STATUS — Publicly returns ONLY boolean registered state
    // -----------------------------------------------------------------------
    if (action === 'status') {
      const { data, error } = await adminClient.rpc('rpc_get_owner_registration_status', {
        p_slug: RESTAURANT_SLUG,
      });
      if (error || !data) {
        return jsonResponse(
          req,
          { ok: false, error: 'Unable to check owner registration status.' },
          500
        );
      }
      const statusObj = data as {
        registered: boolean;
        restaurant_name: string;
        restaurant_slug: string;
      };
      return jsonResponse(req, {
        ok: true,
        registered: Boolean(statusObj.registered),
        restaurantName: statusObj.restaurant_name || 'Spice Garden',
        restaurantSlug: statusObj.restaurant_slug || RESTAURANT_SLUG,
      });
    }

    // -----------------------------------------------------------------------
    // ACTION 2: SIGNUP — Atomic Single-Owner Registration
    // -----------------------------------------------------------------------
    if (action === 'signup') {
      const ownerId = validateOwnerId(String(body.ownerId || ''));
      const fullName = String(body.fullName || '').trim().slice(0, 120);
      const email = validateEmail(String(body.email || ''));
      const password = String(body.password || '');

      if (fullName.length < 2) {
        return jsonResponse(req, { ok: false, error: 'Please enter the Owner full name.' }, 400);
      }
      if (!ownerId) {
        return jsonResponse(
          req,
          {
            ok: false,
            error:
              'Owner ID must be 3–32 characters using only letters, numbers, dots, underscores, or hyphens.',
          },
          400
        );
      }
      if (!email) {
        return jsonResponse(req, { ok: false, error: 'Please enter a valid email address.' }, 400);
      }
      const pwErr = validatePasswordStrength(password);
      if (pwErr) {
        return jsonResponse(req, { ok: false, error: pwErr }, 400);
      }

      // Fast pre-check before touching Auth (database advisory lock + unique constraint is still authoritative)
      const { data: statusData } = await adminClient.rpc('rpc_get_owner_registration_status', {
        p_slug: RESTAURANT_SLUG,
      });
      if ((statusData as { registered?: boolean } | null)?.registered) {
        return jsonResponse(
          req,
          { ok: false, code: 'OWNER_ALREADY_REGISTERED', error: ALREADY_REGISTERED_MSG },
          409
        );
      }

      // Create Supabase Auth user (passwords managed exclusively by Supabase Auth)
      const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: {
          full_name: fullName,
          owner_id: ownerId,
          role: 'OWNER',
          restaurant_slug: RESTAURANT_SLUG,
        },
      });

      if (createErr || !created?.user) {
        const msg = createErr?.message || 'Unable to create Owner account.';
        const isDuplicateEmail = /already|registered|exists/i.test(msg);
        return jsonResponse(
          req,
          {
            ok: false,
            error: isDuplicateEmail
              ? 'This email address is already associated with an account.'
              : msg,
          },
          400
        );
      }

      const newUserId = created.user.id;

      // Atomically claim the single Owner slot in PostgreSQL (advisory lock + UNIQUE(restaurant_id))
      const { data: claimData, error: claimErr } = await adminClient.rpc(
        'rpc_claim_restaurant_owner',
        {
          p_slug: RESTAURANT_SLUG,
          p_user_id: newUserId,
          p_owner_id: ownerId,
          p_full_name: fullName,
          p_email: email,
        }
      );

      const claimResult = claimData as {
        ok?: boolean;
        code?: string;
        error?: string;
        profile?: Record<string, unknown>;
      } | null;

      // RACE-CONDITION ROLLBACK: If another signup won the DB lock simultaneously (or validation failed),
      // immediately delete the orphaned Supabase Auth user so no second owner exists anywhere.
      if (claimErr || !claimResult?.ok) {
        await adminClient.auth.admin.deleteUser(newUserId).catch(() => undefined);
        const isAlreadyRegistered = claimResult?.code === 'OWNER_ALREADY_REGISTERED';
        return jsonResponse(
          req,
          {
            ok: false,
            code: claimResult?.code || 'CLAIM_FAILED',
            error: isAlreadyRegistered
              ? ALREADY_REGISTERED_MSG
              : claimResult?.error || claimErr?.message || 'Unable to register owner account.',
          },
          isAlreadyRegistered ? 409 : 400
        );
      }

      // Establish a genuine Supabase Auth session for immediate redirect to /admin
      const { data: signInData, error: signInErr } = await anonClient.auth.signInWithPassword({
        email,
        password,
      });

      if (signInErr || !signInData?.session) {
        return jsonResponse(req, {
          ok: true,
          requiresManualSignIn: true,
          owner: {
            ownerId,
            fullName,
            email,
            role: 'owner',
            authUserId: newUserId,
          },
        });
      }

      return jsonResponse(req, {
        ok: true,
        session: {
          access_token: signInData.session.access_token,
          refresh_token: signInData.session.refresh_token,
        },
        owner: {
          ownerId,
          fullName,
          email,
          role: 'owner',
          authUserId: newUserId,
          restaurantId: String(claimResult.profile?.restaurant_id || ''),
        },
      });
    }

    // -----------------------------------------------------------------------
    // ACTION 3: SIGNIN — Owner ID + Password via Supabase Auth
    // -----------------------------------------------------------------------
    if (action === 'signin') {
      const ownerId = validateOwnerId(String(body.ownerId || ''));
      const password = String(body.password || '');
      const fingerprint = await computeClientFingerprint(req);

      // Rate-limit failed attempts (max 10 failed attempts per 15 minutes per client fingerprint)
      const windowStart = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { count: recentFailures } = await adminClient
        .from('owner_login_attempts')
        .select('id', { count: 'exact', head: true })
        .eq('restaurant_slug', RESTAURANT_SLUG)
        .eq('client_fingerprint', fingerprint)
        .eq('succeeded', false)
        .gte('created_at', windowStart);

      if ((recentFailures || 0) >= 10) {
        return jsonResponse(
          req,
          {
            ok: false,
            code: 'RATE_LIMITED',
            error: 'Too many failed sign-in attempts. Please wait 15 minutes and try again.',
          },
          429
        );
      }

      const logAttempt = async (succeeded: boolean, idInput: string) => {
        await adminClient
          .from('owner_login_attempts')
          .insert({
            restaurant_slug: RESTAURANT_SLUG,
            owner_id_input: idInput.slice(0, 64),
            client_fingerprint: fingerprint,
            succeeded,
          })
          .then(() => undefined, () => undefined);
      };

      if (!ownerId || !password) {
        await logAttempt(false, String(body.ownerId || ''));
        return jsonResponse(req, { ok: false, error: INVALID_CREDENTIALS_MSG }, 401);
      }

      const ownerRecord = await resolveOwnerRecord(adminClient);

      if (
        !ownerRecord ||
        ownerRecord.role !== 'owner' ||
        ownerRecord.account_status !== 'active' ||
        ownerRecord.owner_id.toLowerCase() !== ownerId
      ) {
        await logAttempt(false, ownerId);
        return jsonResponse(req, { ok: false, error: INVALID_CREDENTIALS_MSG }, 401);
      }

      // Authenticate using Supabase Auth with the authoritative Auth email
      const { data: authData, error: authErr } = await anonClient.auth.signInWithPassword({
        email: ownerRecord.email,
        password,
      });

      if (
        authErr ||
        !authData?.session ||
        !authData?.user ||
        authData.user.id !== ownerRecord.user_id
      ) {
        await logAttempt(false, ownerId);
        return jsonResponse(req, { ok: false, error: INVALID_CREDENTIALS_MSG }, 401);
      }

      await logAttempt(true, ownerId);

      return jsonResponse(req, {
        ok: true,
        session: {
          access_token: authData.session.access_token,
          refresh_token: authData.session.refresh_token,
        },
        owner: {
          ownerId: ownerRecord.owner_id,
          fullName: ownerRecord.full_name,
          email: ownerRecord.email,
          role: 'owner',
          authUserId: ownerRecord.user_id,
          restaurantId: ownerRecord.restaurant_id,
        },
      });
    }

    // -----------------------------------------------------------------------
    // ACTION 4: FORGOT PASSWORD — Real Supabase Auth Email Recovery
    // -----------------------------------------------------------------------
    if (action === 'forgot_password') {
      const email = validateEmail(String(body.email || body.identifier || ''));
      if (!email) {
        return jsonResponse(
          req,
          { ok: false, error: 'Please enter a valid registered email address.' },
          400
        );
      }

      const fingerprint = await computeClientFingerprint(req);
      const windowStart = new Date(Date.now() - 15 * 60 * 1000).toISOString();
      const { count: recentAttempts } = await adminClient
        .from('owner_login_attempts')
        .select('id', { count: 'exact', head: true })
        .eq('restaurant_slug', RESTAURANT_SLUG)
        .eq('client_fingerprint', fingerprint)
        .eq('owner_id_input', 'password_recovery')
        .gte('created_at', windowStart);

      if ((recentAttempts || 0) >= 6) {
        return jsonResponse(
          req,
          {
            ok: false,
            code: 'RATE_LIMITED',
            error: 'Too many password recovery requests. Please wait 15 minutes and try again.',
          },
          429
        );
      }

      await adminClient
        .from('owner_login_attempts')
        .insert({
          restaurant_slug: RESTAURANT_SLUG,
          owner_id_input: 'password_recovery',
          client_fingerprint: fingerprint,
          succeeded: false,
        })
        .then(() => undefined, () => undefined);

      const ownerRecord = await resolveOwnerRecord(adminClient);

      if (
        ownerRecord &&
        ownerRecord.role === 'owner' &&
        ownerRecord.account_status === 'active' &&
        ownerRecord.email.toLowerCase() === email
      ) {
        const redirectTo = sanitizeResetRedirectTo(body.redirectTo, req);
        const { error: resetErr } = await anonClient.auth.resetPasswordForEmail(ownerRecord.email, {
          redirectTo,
        });

        if (resetErr) {
          const msg = resetErr.message || '';
          const isRateLimit = /rate limit|too many|429|seconds/i.test(msg);
          if (isRateLimit) {
            return jsonResponse(
              req,
              {
                ok: false,
                code: 'EMAIL_RATE_LIMITED',
                error:
                  'Supabase email rate limit reached. Please wait a few minutes before requesting another password recovery email.',
              },
              429
            );
          }

          // Surface genuine SMTP / delivery / redirect configuration errors honestly (never fake delivery)
          return jsonResponse(
            req,
            {
              ok: false,
              code: 'EMAIL_DELIVERY_FAILED',
              error:
                'Supabase could not send the password recovery email. Check Supabase Dashboard → Authentication → SMTP Settings and URL Configuration (add /admin/reset-password to Redirect URLs).',
            },
            502
          );
        }
      }

      // Return neutral response so we never confirm or deny whether an email address is registered
      return jsonResponse(req, {
        ok: true,
        message: GENERIC_RECOVERY_MSG,
      });
    }

    return jsonResponse(req, { ok: false, error: 'Unsupported action.' }, 400);
  } catch {
    return jsonResponse(
      req,
      { ok: false, error: 'Unable to complete Owner authentication right now.' },
      500
    );
  }
});
