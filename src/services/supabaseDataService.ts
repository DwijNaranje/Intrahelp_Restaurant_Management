import { createInitialSpiceGardenData } from '../data/seedRestaurants';
import {
  AdminSession,
  AuditLogEntry,
  BillPaymentMethod,
  BillRecord,
  Category,
  FoodArtworkKey,
  KitchenAssignmentStatus,
  KitchenItemAssignment,
  KitchenStation,
  MenuItem,
  OrderRecord,
  OrderSnapshotItem,
  OrderStatus,
  PaymentRecord,
  RestaurantConfig,
  RoleTerminalSession,
  SpiceGardenStoreData,
  StaffCredentialSummary,
  StaffMember,
  StaffRole,
  StaffSession,
  TableRecord,
  TableSession,
  TerminalRole,
  WaiterCall,
} from '../types/restaurant';
import { compressImageFileToDataUrl } from '../utils/formatters';
import {
  deriveBillPaymentStatus,
  normalizeOrderStatus,
  normalizePaymentStatus,
} from './storageRepository';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  supabaseAnonKey,
} from './supabaseClient';

const SPICE_GARDEN_SLUG = 'spice-garden';

// Map seeded local dish image paths by artworkKey so Supabase-seeded dishes immediately show verified real food photography
const SEED_IMAGE_BY_ARTWORK: Record<string, string> = (() => {
  const initial = createInitialSpiceGardenData();
  const map: Record<string, string> = {};
  initial.menuItems.forEach((m) => {
    if (m.imageUrl) map[m.artworkKey] = m.imageUrl;
  });
  return map;
})();

function toNum(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function mapRestaurantProfile(row: Record<string, unknown>, tables: TableRecord[]): RestaurantConfig {
  const base = createInitialSpiceGardenData().config;
  return {
    ...base,
    id: String(row.id || base.id),
    slug: String(row.slug || SPICE_GARDEN_SLUG),
    name: String(row.name || base.name),
    type: String(row.restaurant_type || base.type),
    tagline: String(row.tagline || base.tagline),
    description: String(row.description ?? base.description),
    address: String(row.address ?? base.address),
    city: String(row.city || base.city),
    phone: String(row.phone ?? base.phone),
    whatsappNumber: String(row.whatsapp_number || base.whatsappNumber),
    isDemoWhatsapp: Boolean(row.is_demo_whatsapp ?? true),
    openingHours: String(row.opening_hours || base.openingHours),
    currency: 'INR',
    logoMonogram: String(row.logo_monogram || 'SG'),
    logoImage: (row.logo_image as string | null) || undefined,
    coverImage: (row.cover_image as string | null) || undefined,
    coverArtwork: (row.cover_artwork as FoodArtworkKey) || 'hero-spice-garden',
    tables: tables.filter((t) => t.active).map((t) => t.code),
    gstPercent: toNum(row.gst_percent, 5),
    serviceChargePercent: toNum(row.service_charge_percent, 0),
    paymentMode: 'pay_after_meal',
    occupiedTablePolicy:
      row.occupied_table_policy === 'auto_join' || row.occupied_table_policy === 'new_session'
        ? row.occupied_table_policy
        : 'prompt_join_or_separate',
    waiterCallCooldownSeconds: toNum(row.waiter_call_cooldown_seconds, 90),
    undoWindowMinutes: toNum(row.undo_window_minutes, 5),
    kitchenAlertSoundEnabled: Boolean(row.kitchen_alert_sound_enabled ?? true),
    counterAlertSoundEnabled: Boolean(row.counter_alert_sound_enabled ?? true),
  };
}

function mapCategory(row: Record<string, unknown>): Category {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name),
    description: String(row.description || ''),
    sortOrder: toNum(row.sort_order, 1),
  };
}

function mapStation(row: Record<string, unknown>): KitchenStation {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    name: String(row.name),
    code: String(row.code),
    description: String(row.description || ''),
    enabled: Boolean(row.enabled ?? true),
    sortOrder: toNum(row.sort_order, 1),
  };
}

function mapMenuItem(row: Record<string, unknown>): MenuItem {
  const artworkKey = (row.artwork_key as FoodArtworkKey) || 'paneer-masala';
  const rawImg = (row.image_url as string | null) || undefined;
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    categoryId: String(row.category_id),
    stationId: String(row.kitchen_station_id || ''),
    name: String(row.name),
    description: String(row.description || ''),
    price: toNum(row.price_inr, 0),
    dietary: row.dietary === 'non-veg' ? 'non-veg' : 'veg',
    available: Boolean(row.available ?? true),
    featured: Boolean(row.featured ?? false),
    popular: Boolean(row.popular ?? false),
    imageUrl: rawImg || SEED_IMAGE_BY_ARTWORK[artworkKey],
    artworkKey,
    spiceLevel: (row.spice_level as MenuItem['spiceLevel']) || undefined,
    servingNote: (row.serving_note as string | null) || undefined,
  };
}

function mapTable(row: Record<string, unknown>): TableRecord {
  return {
    id: String(row.id),
    restaurantId: String(row.restaurant_id),
    code: String(row.table_code || row.code),
    label: String(row.display_name || row.table_code || row.code),
    capacity: toNum(row.capacity, 4),
    section: String(row.section || 'Main Dining'),
    active: Boolean(row.active ?? true),
  };
}

function mapSession(row: Record<string, unknown>): TableSession {
  return {
    id: String(row.id),
    sessionCode: String(row.session_code),
    tableCode: String(row.table_code),
    guestName: (row.guest_name as string | null) || undefined,
    guestPhone: (row.guest_phone as string | null) || undefined,
    status: (row.status as TableSession['status']) || 'open',
    openedAt: String(row.opened_at || row.created_at || new Date().toISOString()),
    closedAt: (row.closed_at as string | null) || undefined,
    closedBy: (row.closed_by as string | null) || undefined,
    billId: String(row.bill_id || ''),
  };
}

function mapBill(row: Record<string, unknown>): BillRecord {
  const orderIds = Array.isArray(row.order_ids)
    ? (row.order_ids as unknown[]).map(String)
    : [];
  const grandTotal = toNum(row.grand_total_inr, 0);
  const amountPaid = toNum(row.amount_paid_inr, 0);
  const balanceDue = toNum(row.balance_due_inr, Math.max(0, grandTotal - amountPaid));
  const status = (row.status as BillRecord['status']) || 'open';
  const rawPaymentStatus = String(row.payment_status || '').toUpperCase();
  const paymentStatus =
    rawPaymentStatus === 'PAID' ||
    rawPaymentStatus === 'PARTIALLY_PAID' ||
    rawPaymentStatus === 'UNPAID'
      ? rawPaymentStatus
      : deriveBillPaymentStatus({ grandTotal, amountPaid, balanceDue, status });

  return {
    id: String(row.id),
    billNumber: String(row.bill_number),
    sessionId: String(row.session_id),
    tableCode: String(row.table_code),
    orderIds,
    subtotal: toNum(row.subtotal_inr, 0),
    gstPercent: toNum(row.gst_percent, 5),
    gstAmount: toNum(row.gst_amount_inr, 0),
    serviceChargePercent: toNum(row.service_charge_percent, 0),
    serviceChargeAmount: toNum(row.service_charge_inr, 0),
    grandTotal,
    amountPaid,
    balanceDue,
    status,
    paymentStatus,
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
    closedAt: (row.closed_at as string | null) || undefined,
    closedBy: (row.closed_by as string | null) || undefined,
  };
}

function mapOrder(row: Record<string, unknown>): OrderRecord {
  const rawItems = Array.isArray(row.items) ? (row.items as Record<string, unknown>[]) : [];
  const rawHistory = Array.isArray(row.status_history)
    ? (row.status_history as Record<string, unknown>[])
    : [];

  return {
    id: String(row.order_code || row.id),
    sessionId: (row.session_id as string | null) || undefined,
    billId: (row.bill_id as string | null) || undefined,
    customerName: String(row.customer_name || 'Guest'),
    customerPhone: String(row.customer_phone || ''),
    tableNumber: String(row.table_code || 'T01'),
    specialInstructions: String(row.special_instructions || ''),
    items: rawItems.map((it) => ({
      dishId: String(it.menu_item_id || it.dishId || it.id),
      name: String(it.dish_name || it.name || 'Item'),
      price: toNum(it.unit_price_inr ?? it.price, 0),
      quantity: toNum(it.quantity, 1),
      subtotal: toNum(it.subtotal_inr ?? it.subtotal, 0),
      stationId: (it.kitchen_station_id as string | null) || undefined,
      stationName: (it.station_name as string | null) || undefined,
      note: (it.special_notes as string | null) || undefined,
    })),
    totalAmount: toNum(row.total_amount_inr, 0),
    checkoutChannel: row.checkout_channel === 'whatsapp' ? 'whatsapp' : 'dine_in',
    paymentMethod: String(row.payment_method || 'Pay at Counter'),
    paymentStatus: normalizePaymentStatus(row.payment_status),
    orderStatus: normalizeOrderStatus(row.order_status),
    createdAt: String(row.created_at || new Date().toISOString()),
    updatedAt: String(row.updated_at || new Date().toISOString()),
    acceptedAt: (row.accepted_at as string | null) || undefined,
    readyAt: (row.ready_at as string | null) || undefined,
    servedAt: (row.served_at as string | null) || undefined,
    transactionId: (row.transaction_id as string | null) || undefined,
    internalNote: (row.internal_note as string | null) || undefined,
    statusNote: (row.status_note as string | null) || undefined,
    cancellationReason: (row.cancellation_reason as string | null) || undefined,
    whatsappHandoffOnly: Boolean(row.whatsapp_handoff_only ?? false),
    idempotencyKey: (row.idempotency_key as string | null) || undefined,
    version: toNum(row.version, 1),
    statusHistory: rawHistory.map((h) => ({
      previousStatus:
        h.previous_status || h.from_status
          ? normalizeOrderStatus(h.previous_status || h.from_status)
          : undefined,
      status: normalizeOrderStatus(h.new_status || h.to_status),
      timestamp: String(h.created_at || new Date().toISOString()),
      updatedBy: String(h.updated_by || 'System'),
      updatedByRole: (h.updated_by_role as string | null) || undefined,
      note: (h.note as string | null) || undefined,
    })),
  };
}

function mapAssignment(
  row: Record<string, unknown>,
  orderCodeByUuid: Map<string, string>
): KitchenItemAssignment {
  const orderUuid = String(row.order_id || '');
  const snapshot = Array.isArray(row.items_snapshot)
    ? (row.items_snapshot as KitchenItemAssignment['items'])
    : [];
  return {
    id: String(row.id),
    orderId: orderCodeByUuid.get(orderUuid) || orderUuid,
    stationId: String(row.kitchen_station_id),
    stationName: String(row.station_name || 'Main Kitchen'),
    items: snapshot,
    status: (row.status as KitchenAssignmentStatus) || 'pending',
    startedAt: (row.started_at as string | null) || undefined,
    readyAt: (row.ready_at as string | null) || undefined,
    updatedBy: (row.updated_by as string | null) || undefined,
    updatedAt: String(row.updated_at || new Date().toISOString()),
  };
}

function mapPayment(row: Record<string, unknown>): PaymentRecord {
  const rawHistory = Array.isArray(row.status_history)
    ? (row.status_history as Record<string, unknown>[])
    : [];
  const rawMethod = String(row.bill_payment_method || row.payment_method || 'Cash');
  const billPaymentMethod: BillPaymentMethod =
    rawMethod === 'UPI' ? 'UPI' : rawMethod === 'Card' ? 'Card' : 'Cash';
  return {
    id: String(row.id),
    transactionId: String(row.transaction_ref || row.id),
    orderId: String(row.order_code || row.order_id || 'TABLE-BILL'),
    billId: (row.bill_id as string | null) || undefined,
    sessionId: (row.session_id as string | null) || undefined,
    tableCode: (row.table_code as string | null) || undefined,
    customerName: String(row.customer_name || 'Table Guest'),
    customerPhone: String(row.customer_phone || ''),
    amount: toNum(row.amount_inr, 0),
    paymentMethod: String(row.payment_method || billPaymentMethod),
    billPaymentMethod,
    paymentStatus: normalizePaymentStatus(row.payment_status),
    createdAt: String(row.created_at || new Date().toISOString()),
    recordedBy: String(row.recorded_by || 'Counter Staff'),
    note: (row.note as string | null) || undefined,
    manuallyConfirmed: Boolean(row.manually_confirmed ?? true),
    confirmedByRole: (row.confirmed_by_role as string | null) || undefined,
    isLegacyDemo: Boolean(row.is_legacy_demo ?? false),
    idempotencyKey: (row.idempotency_key as string | null) || undefined,
    statusHistory: rawHistory.map((h) => ({
      status: normalizePaymentStatus(h.to_status),
      timestamp: String(h.created_at || new Date().toISOString()),
      updatedBy: String(h.updated_by || 'System'),
      note: (h.note as string | null) || undefined,
    })),
  };
}

function mapWaiterCall(row: Record<string, unknown>): WaiterCall {
  return {
    id: String(row.id),
    tableCode: String(row.table_code),
    sessionId: (row.session_id as string | null) || undefined,
    guestName: (row.guest_name as string | null) || undefined,
    reason: String(row.reason || 'Table assistance requested'),
    status: (row.status as WaiterCall['status']) || 'requested',
    createdAt: String(row.created_at || new Date().toISOString()),
    acknowledgedAt: (row.acknowledged_at as string | null) || undefined,
    acknowledgedBy: (row.acknowledged_by as string | null) || undefined,
    resolvedAt: (row.resolved_at as string | null) || undefined,
    resolvedBy: (row.resolved_by as string | null) || undefined,
  };
}

function mapStaff(row: Record<string, unknown>): StaffMember {
  const rawRole = String(row.role || 'counter').toLowerCase();
  const role: StaffRole =
    rawRole === 'owner' ? 'owner' : rawRole === 'kitchen' ? 'kitchen' : 'counter';
  return {
    id: String(row.id),
    fullName: String(row.full_name),
    email: (row.email as string | null) || undefined,
    role,
    assignedStationId: (row.assigned_station_id as string | null) || undefined,
    active: Boolean(row.active ?? true),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mapStaffCredential(row: Record<string, unknown>): StaffCredentialSummary {
  const role = String(row.role || '').toUpperCase() === 'KITCHEN' ? 'KITCHEN' : 'COUNTER';
  const rawStatus = String(row.accountStatus ?? row.account_status ?? 'disabled').toLowerCase();
  const pinLastChangedAt = (row.pinLastChangedAt ?? row.pin_last_changed_at ?? null) as
    | string
    | null;
  const lastLoginAt = (row.lastLoginAt ?? row.last_login_at ?? null) as string | null;
  const lockedUntil = (row.lockedUntil ?? row.locked_until ?? null) as string | null;
  const configured =
    typeof row.configured === 'boolean' ? row.configured : Boolean(pinLastChangedAt && rawStatus === 'active');

  return {
    role,
    configured,
    accountStatus: configured && rawStatus === 'active' ? 'active' : 'disabled',
    pinLastChangedAt: pinLastChangedAt || undefined,
    lastLoginAt: lastLoginAt || undefined,
    failedAttempts: toNum(row.failedAttempts ?? row.failed_attempts, 0),
    lockedUntil: lockedUntil || undefined,
  };
}

function mapStaffSession(row: Record<string, unknown>): StaffSession {
  const rawRole = String(row.role || 'kitchen').toLowerCase();
  const role: StaffRole =
    rawRole === 'owner' ? 'owner' : rawRole === 'counter' ? 'counter' : 'kitchen';
  return {
    id: String(row.id),
    staffName: String(row.staff_name),
    role,
    stationId: (row.station_id as string | null) || undefined,
    deviceLabel: String(row.device_label || 'Web Terminal'),
    shiftActive: Boolean(row.shift_active ?? true),
    startedAt: String(row.started_at || new Date().toISOString()),
    endedAt: (row.ended_at as string | null) || undefined,
  };
}

function mapAuditLog(row: Record<string, unknown>): AuditLogEntry {
  return {
    id: String(row.id),
    action: String(row.action),
    entityType: (row.entity_type as AuditLogEntry['entityType']) || 'order',
    entityId: String(row.entity_id || ''),
    actorName: String(row.actor_name || 'Staff'),
    actorRole: String(row.actor_role || 'staff'),
    summary: String(row.summary || ''),
    timestamp: String(row.created_at || new Date().toISOString()),
  };
}

function normalizeStaffCredentialPair(rows: StaffCredentialSummary[]): StaffCredentialSummary[] {
  const byRole = new Map(rows.map((r) => [r.role, r]));
  return (['KITCHEN', 'COUNTER'] as const).map(
    (role) =>
      byRole.get(role) || {
        role,
        configured: false,
        accountStatus: 'disabled',
      }
  );
}

export const supabaseDataService = {
  isConfigured(): boolean {
    return isSupabaseConfigured;
  },

  // ---------------------------------------------------------------------------
  // 1. SUPABASE OWNER AUTH (Single Owner Per Restaurant · Owner ID + Password)
  // ---------------------------------------------------------------------------
  async getOwnerRegistrationStatus(): Promise<{
    registered: boolean;
    restaurantName: string;
  }> {
    const client = getSupabaseClient();
    if (!client) {
      throw new Error('Supabase is not configured.');
    }

    const publicHeaders = supabaseAnonKey
      ? { Authorization: `Bearer ${supabaseAnonKey}` }
      : undefined;

    // Prefer dedicated Edge Function `owner-auth` (explicit anon header prevents stale JWT 401s)
    try {
      const { data, error } = await client.functions.invoke('owner-auth', {
        headers: publicHeaders,
        body: { action: 'status', restaurantSlug: SPICE_GARDEN_SLUG },
      });
      if (!error && data && (data as { ok?: boolean }).ok) {
        const res = data as { registered?: boolean; restaurantName?: string };
        return {
          registered: Boolean(res.registered),
          restaurantName: res.restaurantName || 'Spice Garden',
        };
      }
    } catch {
      // Fall through to safe boolean-only RPC
    }

    const { data, error } = await client.rpc('rpc_get_owner_registration_status', {
      p_slug: SPICE_GARDEN_SLUG,
    });
    if (error || !data) {
      throw new Error(error?.message || 'Unable to verify owner registration status.');
    }
    const row = data as { registered?: boolean; restaurant_name?: string };
    return {
      registered: Boolean(row.registered),
      restaurantName: row.restaurant_name || 'Spice Garden',
    };
  },

  async registerOwner(params: {
    ownerId: string;
    fullName: string;
    email: string;
    password: string;
  }): Promise<{ session: AdminSession | null; requiresManualSignIn?: boolean }> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const publicHeaders = supabaseAnonKey
      ? { Authorization: `Bearer ${supabaseAnonKey}` }
      : undefined;

    const { data, error } = await client.functions.invoke('owner-auth', {
      headers: publicHeaders,
      body: {
        action: 'signup',
        restaurantSlug: SPICE_GARDEN_SLUG,
        ownerId: params.ownerId.trim().toLowerCase(),
        fullName: params.fullName.trim(),
        email: params.email.trim().toLowerCase(),
        password: params.password,
      },
    });

    if (error) {
      const errCtx = (error as { context?: Response } | null)?.context;
      if (errCtx && errCtx.status) {
        if (errCtx.status === 404) {
          throw new Error(
            'Owner registration service (owner-auth Edge Function) is not deployed yet on your Supabase project. Deploy supabase/functions/owner-auth and apply migrations v4 & v6.'
          );
        }
        try {
          const parsed = (await errCtx.json()) as { error?: string };
          if (parsed.error) throw new Error(parsed.error);
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
            throw parseErr;
          }
        }
      }
      throw new Error(
        'Unable to reach the server-side Owner registration service (owner-auth). Ensure the Edge Function is deployed.'
      );
    }

    const res = data as {
      ok?: boolean;
      error?: string;
      requiresManualSignIn?: boolean;
      session?: { access_token: string; refresh_token: string };
      owner?: {
        ownerId: string;
        fullName: string;
        email: string;
        authUserId: string;
        restaurantId?: string;
      };
    } | null;

    if (!res?.ok) {
      throw new Error(res?.error || 'Unable to complete Owner registration.');
    }

    if (res.session?.access_token && res.session?.refresh_token) {
      const { error: setErr } = await client.auth.setSession({
        access_token: res.session.access_token,
        refresh_token: res.session.refresh_token,
      });
      if (setErr) {
        throw new Error('Owner account created, but session initialization failed. Please sign in.');
      }
    } else if (res.requiresManualSignIn) {
      return { session: null, requiresManualSignIn: true };
    }

    return {
      session: {
        role: 'owner',
        ownerId: res.owner?.ownerId || params.ownerId.trim().toLowerCase(),
        email: res.owner?.email || params.email.trim().toLowerCase(),
        displayName: res.owner?.fullName || params.fullName.trim(),
        restaurantId: res.owner?.restaurantId,
        authUserId: res.owner?.authUserId,
        authProvider: 'supabase',
      },
    };
  },

  async signInOwner(ownerIdInput: string, password: string): Promise<AdminSession> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const normalizedOwnerId = ownerIdInput.trim().toLowerCase();
    if (!normalizedOwnerId || !password) {
      throw new Error('Invalid Owner ID or password.');
    }

    const publicHeaders = supabaseAnonKey
      ? { Authorization: `Bearer ${supabaseAnonKey}` }
      : undefined;

    const { data, error } = await client.functions.invoke('owner-auth', {
      headers: publicHeaders,
      body: {
        action: 'signin',
        restaurantSlug: SPICE_GARDEN_SLUG,
        ownerId: normalizedOwnerId,
        password,
      },
    });

    if (error) {
      const errCtx = (error as { context?: Response } | null)?.context;
      if (errCtx && errCtx.status) {
        if (errCtx.status === 404) {
          throw new Error(
            'Owner sign-in service (owner-auth Edge Function) is not deployed yet on your Supabase project.'
          );
        }
        try {
          const parsed = (await errCtx.json()) as { error?: string };
          if (parsed.error) throw new Error(parsed.error);
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
            throw parseErr;
          }
        }
      }
      throw new Error('Invalid Owner ID or password.');
    }

    const res = data as {
      ok?: boolean;
      error?: string;
      session?: { access_token: string; refresh_token: string };
      owner?: {
        ownerId: string;
        fullName: string;
        email: string;
        authUserId: string;
        restaurantId?: string;
      };
    } | null;

    if (!res?.ok || !res.session?.access_token || !res.session?.refresh_token || !res.owner) {
      throw new Error(res?.error || 'Invalid Owner ID or password.');
    }

    const { error: setErr } = await client.auth.setSession({
      access_token: res.session.access_token,
      refresh_token: res.session.refresh_token,
    });
    if (setErr) {
      throw new Error('Could not establish Supabase Owner session. Please try again.');
    }

    // Verify the authenticated session is bound to the Spice Garden OWNER profile under RLS
    const verified = await this.restoreOwnerSession();
    if (!verified) {
      await client.auth.signOut();
      throw new Error(
        'Authenticated with Supabase, but Owner profile verification failed under RLS. Apply migration v6 (owner_profiles SELECT grant) and verify your Spice Garden owner profile.'
      );
    }

    return verified;
  },

  async restoreOwnerSession(): Promise<AdminSession | null> {
    const client = getSupabaseClient();
    if (!client) return null;

    const { data: sessionData } = await client.auth.getSession();
    if (!sessionData.session) return null;

    // Verify token server-side with Supabase Auth so revoked/expired sessions are cleared
    const { data: userData, error: userErr } = await client.auth.getUser();
    const user = userData?.user;
    if (userErr || !user) {
      // Clear invalid/revoked local Supabase token so stale JWTs cannot linger
      if (userErr && /invalid|expired|jwt|session|not found|unauthorized/i.test(userErr.message)) {
        await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
      }
      return null;
    }

    // Resolve Spice Garden restaurant id to verify restaurant ownership explicitly
    const { data: restRow } = await client
      .from('public_restaurant_profile')
      .select('id, slug')
      .eq('slug', SPICE_GARDEN_SLUG)
      .maybeSingle();

    const { data: ownerProfile } = await client
      .from('owner_profiles')
      .select('user_id, owner_id, full_name, email, restaurant_id, role, account_status')
      .eq('user_id', user.id)
      .eq('role', 'owner')
      .eq('account_status', 'active')
      .maybeSingle();

    if (ownerProfile) {
      if (restRow?.id && ownerProfile.restaurant_id !== restRow.id) {
        return null;
      }
      return {
        role: 'owner',
        ownerId: ownerProfile.owner_id,
        email: ownerProfile.email || user.email || '',
        displayName: ownerProfile.full_name || 'Spice Garden Owner',
        restaurantId: ownerProfile.restaurant_id,
        authUserId: user.id,
        authProvider: 'supabase',
      };
    }

    // Safe fallback for legacy v3 owner rows linked in public.staff before v4 migration
    const { data: staffRow } = await client
      .from('staff')
      .select('id, full_name, email, role, active, restaurant_id')
      .eq('auth_user_id', user.id)
      .eq('role', 'owner')
      .eq('active', true)
      .maybeSingle();

    if (!staffRow) {
      return null;
    }
    if (restRow?.id && staffRow.restaurant_id !== restRow.id) {
      return null;
    }

    return {
      role: 'owner',
      email: staffRow.email || user.email || '',
      displayName: staffRow.full_name || 'Spice Garden Owner',
      restaurantId: staffRow.restaurant_id,
      authUserId: user.id,
      authProvider: 'supabase',
    };
  },

  async signOutOwner(): Promise<void> {
    const client = getSupabaseClient();
    if (!client) return;
    await client.auth.signOut();
  },

  async sendOwnerPasswordReset(emailInput: string): Promise<string> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const normalizedEmail = emailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(normalizedEmail)) {
      throw new Error('Please enter a valid registered email address.');
    }

    const redirectTo =
      typeof window !== 'undefined'
        ? `${window.location.origin}/admin/reset-password`
        : undefined;

    const publicHeaders = supabaseAnonKey
      ? { Authorization: `Bearer ${supabaseAnonKey}` }
      : undefined;

    const { data, error } = await client.functions.invoke('owner-auth', {
      headers: publicHeaders,
      body: {
        action: 'forgot_password',
        restaurantSlug: SPICE_GARDEN_SLUG,
        email: normalizedEmail,
        redirectTo,
      },
    });

    if (error) {
      const errCtx = (error as { context?: Response } | null)?.context;
      if (errCtx && errCtx.status) {
        if (errCtx.status === 404) {
          throw new Error(
            'Password recovery service (owner-auth Edge Function) is not deployed yet on your Supabase project. Deploy supabase/functions/owner-auth first.'
          );
        }
        try {
          const parsed = (await errCtx.json()) as { error?: string };
          if (parsed.error) throw new Error(parsed.error);
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
            throw parseErr;
          }
        }
      }
      throw new Error(
        'Unable to reach the password recovery service (owner-auth). Ensure the Edge Function is deployed and Supabase SMTP is configured.'
      );
    }

    const res = data as { ok?: boolean; message?: string; error?: string } | null;
    if (!res?.ok) {
      throw new Error(res?.error || 'Unable to send password recovery email right now.');
    }

    return (
      res.message ||
      'If that email address is registered to the Spice Garden Owner account, a password recovery link has been sent.'
    );
  },

  async changeOwnerPassword(newPassword: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    if (newPassword.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) throw new Error(error.message);
    // Revoke sessions on other devices while preserving the current active Owner session
    await client.auth.signOut({ scope: 'others' }).catch(() => undefined);
  },

  async completeOwnerPasswordReset(newPassword: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    if (newPassword.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }

    const { data: userData, error: userErr } = await client.auth.getUser();
    if (userErr || !userData?.user) {
      throw new Error(
        'Your password recovery link has expired or is invalid. Please request a new reset link.'
      );
    }

    const { error: updateErr } = await client.auth.updateUser({ password: newPassword });
    if (updateErr) {
      throw new Error(updateErr.message || 'Unable to update Owner password.');
    }

    // Revoke ALL existing Owner sessions globally so the Owner signs in cleanly with the new password
    const { error: signOutErr } = await client.auth.signOut({ scope: 'global' });
    if (signOutErr) {
      await client.auth.signOut().catch(() => undefined);
    }
  },

  // ---------------------------------------------------------------------------
  // 2. SERVER-SIDE PIN LOGIN & SESSION VALIDATION (Trusted Edge Function Only)
  // ---------------------------------------------------------------------------
  async verifyStaffPin(params: {
    role: TerminalRole;
    restaurantSlug: string;
    pin: string;
    staffName?: string;
    stationId?: string;
  }): Promise<{ ok: boolean; code?: string; error?: string; session?: RoleTerminalSession }> {
    const client = getSupabaseClient();
    if (!client) return { ok: false, error: 'Supabase is not configured.' };

    const roleUpper = params.role.toUpperCase() as 'KITCHEN' | 'COUNTER';
    const roleLabel = roleUpper === 'KITCHEN' ? 'Kitchen' : 'Counter';
    const cleanPin = params.pin.trim();
    if (!/^\d{6}$/.test(cleanPin)) {
      return {
        ok: false,
        code: 'INVALID_PIN_FORMAT',
        error: `Enter a valid 6-digit numeric ${roleLabel} PIN.`,
      };
    }

    const deviceLabel = `${roleUpper} Terminal (${
      typeof navigator !== 'undefined' && /Mobi/i.test(navigator.userAgent)
        ? 'Mobile'
        : 'Desktop/Tablet'
    })`;

    const publicHeaders = supabaseAnonKey
      ? { Authorization: `Bearer ${supabaseAnonKey}` }
      : undefined;

    const { data, error } = await client.functions.invoke('staff-pin-login', {
      headers: publicHeaders,
      body: {
        action: 'login',
        restaurantSlug: SPICE_GARDEN_SLUG,
        role: roleUpper,
        pin: cleanPin,
        staffName: params.staffName?.trim() || undefined,
        stationId: params.role === 'kitchen' ? params.stationId || undefined : undefined,
        deviceLabel,
      },
    });

    if (error) {
      const errCtx = (error as { context?: Response } | null)?.context;
      if (errCtx && errCtx.status) {
        if (errCtx.status === 404) {
          return {
            ok: false,
            error:
              'Staff PIN login service (staff-pin-login Edge Function) is not deployed yet on Supabase. Deploy supabase/functions/staff-pin-login and run migration v5.',
          };
        }
        try {
          const parsed = (await errCtx.json()) as { error?: string; code?: string };
          return {
            ok: false,
            code: parsed.code,
            error: parsed.error || `Incorrect 6-digit ${roleLabel} PIN.`,
          };
        } catch {
          return { ok: false, error: `Incorrect 6-digit ${roleLabel} PIN.` };
        }
      }
      return {
        ok: false,
        error:
          'Unable to reach the staff-pin-login Edge Function. Ensure it is deployed on your Supabase project.',
      };
    }

    const res = data as {
      ok?: boolean;
      code?: string;
      error?: string;
      session?: Record<string, unknown>;
    } | null;

    if (!res?.ok || !res.session) {
      return {
        ok: false,
        code: res?.code,
        error: res?.error || `Incorrect 6-digit ${roleLabel} PIN.`,
      };
    }

    const rawSess = res.session;
    const mappedSession: RoleTerminalSession = {
      id: String(rawSess.id || rawSess.sessionId || `ts_${params.role}_${Date.now()}`),
      role: params.role,
      restaurantSlug: String(rawSess.restaurantSlug || SPICE_GARDEN_SLUG),
      staffName: String(
        rawSess.staffName || (params.role === 'kitchen' ? 'Kitchen Display' : 'Counter Cashier')
      ),
      stationId:
        params.role === 'kitchen'
          ? String(rawSess.stationId || params.stationId || 'all')
          : undefined,
      shiftActive: Boolean(rawSess.shiftActive ?? params.role !== 'kitchen'),
      startedAt: String(rawSess.startedAt || rawSess.signedInAt || new Date().toISOString()),
      expiresAt: (rawSess.expiresAt as string | undefined) || undefined,
      terminalToken: String(rawSess.terminalToken || ''),
    };

    if (!mappedSession.terminalToken) {
      return {
        ok: false,
        error: 'Server did not return a valid staff session token. Please try again.',
      };
    }

    return { ok: true, session: mappedSession };
  },

  async validateStaffSession(
    role: TerminalRole,
    terminalToken: string
  ): Promise<{ ok: boolean; code?: string; error?: string }> {
    const client = getSupabaseClient();
    if (!client || !terminalToken) {
      return { ok: false, code: 'SESSION_INVALID', error: 'Staff session is missing.' };
    }

    const publicHeaders = supabaseAnonKey
      ? { Authorization: `Bearer ${supabaseAnonKey}` }
      : undefined;

    const { data, error } = await client.functions.invoke('staff-pin-login', {
      headers: publicHeaders,
      body: {
        action: 'validate_session',
        restaurantSlug: SPICE_GARDEN_SLUG,
        role: role.toUpperCase(),
        terminalToken,
      },
    });

    if (error) {
      const errCtx = (error as { context?: Response } | null)?.context;
      if (errCtx && (errCtx.status === 401 || errCtx.status === 403)) {
        const parsed = (await errCtx.json().catch(() => ({}))) as {
          code?: string;
          error?: string;
        };
        return {
          ok: false,
          code: parsed.code || 'SESSION_REVOKED',
          error: parsed.error || 'Your staff session is no longer valid. Please sign in again.',
        };
      }
      // Network hiccup: don't spuriously sign out unless server explicitly rejected the token
      return { ok: true };
    }

    const res = data as { ok?: boolean; code?: string; error?: string } | null;
    if (!res?.ok) {
      return {
        ok: false,
        code: res?.code || 'SESSION_REVOKED',
        error: res?.error || 'Your staff session has ended. Please sign in again.',
      };
    }

    return { ok: true };
  },

  async endTerminalSession(terminalToken?: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client || !terminalToken) return;
    const publicHeaders = supabaseAnonKey
      ? { Authorization: `Bearer ${supabaseAnonKey}` }
      : undefined;

    await client.functions
      .invoke('staff-pin-login', {
        headers: publicHeaders,
        body: {
          action: 'logout',
          restaurantSlug: SPICE_GARDEN_SLUG,
          terminalToken,
        },
      })
      .catch(() => undefined);
  },

  // ---------------------------------------------------------------------------
  // 2B. OWNER-ONLY STAFF ACCESS MANAGEMENT (Trusted Edge Function Only)
  // ---------------------------------------------------------------------------
  async invokeManageStaffCredentials(
    payload: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { data: sessionData } = await client.auth.getSession();
    const accessToken = sessionData.session?.access_token;
    if (!accessToken) {
      throw new Error('Owner authentication is required. Please sign in as the Spice Garden Owner.');
    }

    const { data, error } = await client.functions.invoke('manage-staff-credentials', {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: {
        restaurantSlug: SPICE_GARDEN_SLUG,
        ...payload,
      },
    });

    if (error) {
      const errCtx = (error as { context?: Response } | null)?.context;
      if (errCtx && errCtx.status) {
        if (errCtx.status === 404) {
          throw new Error(
            'Staff PIN management service (manage-staff-credentials Edge Function) is not deployed yet on Supabase. Deploy supabase/functions/manage-staff-credentials and run migration v5.'
          );
        }
        try {
          const parsed = (await errCtx.json()) as { error?: string };
          if (parsed.error) throw new Error(parsed.error);
        } catch (parseErr) {
          if (parseErr instanceof Error && parseErr.message !== 'Unexpected end of JSON input') {
            throw parseErr;
          }
        }
      }
      throw new Error(
        'Unable to reach the manage-staff-credentials Edge Function. Ensure it is deployed and migration v5 has been executed.'
      );
    }

    const res = (data || {}) as Record<string, unknown>;
    if (!res.ok) {
      throw new Error(String(res.error || 'Unable to update staff credentials.'));
    }
    return res;
  },

  async fetchStaffCredentials(): Promise<StaffCredentialSummary[]> {
    const res = await this.invokeManageStaffCredentials({ action: 'list' });
    const rows = Array.isArray(res.credentials)
      ? (res.credentials as Record<string, unknown>[]).map(mapStaffCredential)
      : [];
    return normalizeStaffCredentialPair(rows);
  },

  async setStaffRolePin(
    role: TerminalRole,
    newPin: string
  ): Promise<{ credential: StaffCredentialSummary; revokedSessions: number }> {
    const res = await this.invokeManageStaffCredentials({
      action: 'set_pin',
      role: role.toUpperCase(),
      newPin,
    });
    const cred = mapStaffCredential(
      ((res.credential as Record<string, unknown>) || {
        role: role.toUpperCase(),
        configured: true,
        accountStatus: 'active',
      }) as Record<string, unknown>
    );
    return {
      credential: cred,
      revokedSessions: toNum(res.revokedSessions ?? res.revokedCount ?? res.revoked_count, 0),
    };
  },

  async resetStaffRolePin(
    role: TerminalRole
  ): Promise<{ credential: StaffCredentialSummary; revokedSessions: number }> {
    const res = await this.invokeManageStaffCredentials({
      action: 'reset_pin',
      role: role.toUpperCase(),
    });
    const cred = mapStaffCredential(
      ((res.credential as Record<string, unknown>) || {
        role: role.toUpperCase(),
        configured: false,
        accountStatus: 'disabled',
      }) as Record<string, unknown>
    );
    return {
      credential: cred,
      revokedSessions: toNum(res.revokedSessions ?? res.revokedCount ?? res.revoked_count, 0),
    };
  },

  async toggleStaffRoleAccess(
    role: TerminalRole,
    enabled: boolean
  ): Promise<{ credential: StaffCredentialSummary; revokedSessions: number }> {
    const res = await this.invokeManageStaffCredentials({
      action: 'toggle_status',
      role: role.toUpperCase(),
      enabled,
    });
    const cred = mapStaffCredential(
      ((res.credential as Record<string, unknown>) || {
        role: role.toUpperCase(),
        configured: true,
        accountStatus: enabled ? 'active' : 'disabled',
      }) as Record<string, unknown>
    );
    return {
      credential: cred,
      revokedSessions: toNum(res.revokedSessions ?? res.revokedCount ?? res.revoked_count, 0),
    };
  },

  async revokeStaffRoleSessions(role: TerminalRole): Promise<number> {
    const res = await this.invokeManageStaffCredentials({
      action: 'revoke_sessions',
      role: role.toUpperCase(),
    });
    return toNum(res.revokedSessions ?? res.revokedCount ?? res.revoked_count, 0);
  },

  // ---------------------------------------------------------------------------
  // 3. AUTHORITATIVE READS (Public Bundle, Order Tracking, Session Bill, Staff Snapshot)
  // ---------------------------------------------------------------------------
  async fetchPublicMenuBundle(): Promise<Partial<SpiceGardenStoreData>> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { data, error } = await client.rpc('rpc_get_public_menu_bundle', {
      p_slug: SPICE_GARDEN_SLUG,
    });

    if (!error && data) {
      const bundle = data as Record<string, unknown>;
      const tables = ((bundle.tables as Record<string, unknown>[]) || []).map(mapTable);
      const config = mapRestaurantProfile(
        (bundle.restaurant as Record<string, unknown>) || {},
        tables
      );
      const categories = ((bundle.categories as Record<string, unknown>[]) || []).map(mapCategory);
      const kitchenStations = (
        (bundle.kitchen_stations as Record<string, unknown>[]) || []
      ).map(mapStation);
      const menuItems = ((bundle.menu_items as Record<string, unknown>[]) || []).map(mapMenuItem);
      const tableSessions = (
        (bundle.open_table_sessions as Record<string, unknown>[]) || []
      ).map(mapSession);

      return {
        config,
        categories,
        kitchenStations,
        menuItems,
        tables,
        tableSessions,
      };
    }

    const errMsg = error?.message || '';
    const isMissingRpc =
      error?.code === 'PGRST202' ||
      error?.code === '42883' ||
      /could not find the function|schema cache|does not exist/i.test(errMsg);

    if (isMissingRpc) {
      const { data: restRow, error: restErr } = await client
        .from('restaurant_settings')
        .select('*')
        .eq('slug', SPICE_GARDEN_SLUG)
        .maybeSingle();

      if (!restErr && restRow && restRow.id) {
        const restId = String(restRow.id);
        const [tablesRes, catsRes, stationsRes, itemsRes, sessionsRes] = await Promise.all([
          client
            .from('tables')
            .select('*')
            .eq('restaurant_id', restId)
            .order('table_code', { ascending: true }),
          client
            .from('menu_categories')
            .select('*')
            .eq('restaurant_id', restId)
            .order('sort_order', { ascending: true }),
          client
            .from('kitchen_stations')
            .select('*')
            .eq('restaurant_id', restId)
            .order('sort_order', { ascending: true }),
          client
            .from('menu_items')
            .select('*')
            .eq('restaurant_id', restId)
            .order('name', { ascending: true }),
          client
            .from('table_sessions')
            .select('*')
            .eq('restaurant_id', restId)
            .neq('status', 'closed'),
        ]);

        const tables = ((tablesRes.data as Record<string, unknown>[]) || []).map(mapTable);
        const config = mapRestaurantProfile(restRow as Record<string, unknown>, tables);
        const categories = ((catsRes.data as Record<string, unknown>[]) || []).map(mapCategory);
        const kitchenStations = ((stationsRes.data as Record<string, unknown>[]) || []).map(
          mapStation
        );
        const menuItems = ((itemsRes.data as Record<string, unknown>[]) || []).map(mapMenuItem);
        const tableSessions = ((sessionsRes.data as Record<string, unknown>[]) || []).map(
          mapSession
        );

        return {
          config,
          categories,
          kitchenStations,
          menuItems,
          tables,
          tableSessions,
        };
      }

      throw new Error(
        'SCHEMA_NOT_READY: Run /supabase/schema.sql, /supabase/migrations/20261128_v3_auth_staff_credentials_pay_at_counter.sql, and /supabase/seed_spice_garden.sql in your Supabase SQL Editor.'
      );
    }

    throw new Error(errMsg || 'Failed to load Spice Garden menu from Supabase.');
  },

  async fetchStaffWorkspaceSnapshot(
    terminalToken?: string
  ): Promise<Partial<SpiceGardenStoreData>> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { data, error } = await client.rpc('rpc_get_staff_workspace_snapshot', {
      p_slug: SPICE_GARDEN_SLUG,
      p_terminal_token: terminalToken || null,
    });
    if (error || !data) {
      throw new Error(error?.message || 'Failed to load staff workspace from Supabase.');
    }

    const snap = data as Record<string, unknown>;
    const tables = ((snap.tables as Record<string, unknown>[]) || []).map(mapTable);
    const config = mapRestaurantProfile(
      (snap.restaurant as Record<string, unknown>) || {},
      tables
    );
    const categories = ((snap.categories as Record<string, unknown>[]) || []).map(mapCategory);
    const kitchenStations = (
      (snap.kitchen_stations as Record<string, unknown>[]) || []
    ).map(mapStation);
    const menuItems = ((snap.menu_items as Record<string, unknown>[]) || []).map(mapMenuItem);
    const tableSessions = ((snap.table_sessions as Record<string, unknown>[]) || []).map(
      mapSession
    );

    const rawOrders = (snap.orders as Record<string, unknown>[]) || [];
    const orderCodeByUuid = new Map<string, string>();
    rawOrders.forEach((ro) => {
      orderCodeByUuid.set(String(ro.id), String(ro.order_code || ro.id));
    });
    const orders = rawOrders.map(mapOrder);

    const kitchenAssignments = (
      (snap.kitchen_assignments as Record<string, unknown>[]) || []
    ).map((r) => mapAssignment(r, orderCodeByUuid));

    const bills = ((snap.bills as Record<string, unknown>[]) || []).map(mapBill);
    const payments = ((snap.payments as Record<string, unknown>[]) || [])
      .map(mapPayment)
      .filter((p) => !p.isLegacyDemo);
    const waiterCalls = ((snap.waiter_calls as Record<string, unknown>[]) || []).map(mapWaiterCall);
    const staff = ((snap.staff as Record<string, unknown>[]) || []).map(mapStaff);
    const staffCredentials = normalizeStaffCredentialPair(
      ((snap.staff_credentials as Record<string, unknown>[]) || []).map(mapStaffCredential)
    );
    const staffSessions = ((snap.staff_sessions as Record<string, unknown>[]) || []).map(
      mapStaffSession
    );
    const auditLogs = ((snap.audit_logs as Record<string, unknown>[]) || []).map(mapAuditLog);
    const rawOnboarding = snap.onboarding as Record<string, unknown> | null;

    return {
      config,
      categories,
      kitchenStations,
      menuItems,
      tables,
      tableSessions,
      orders,
      kitchenAssignments,
      bills,
      payments,
      waiterCalls,
      staff,
      staffCredentials,
      staffSessions,
      auditLogs,
      ...(rawOnboarding
        ? {
            onboarding: {
              completedStepIds: Array.isArray(rawOnboarding.completed_steps)
                ? (rawOnboarding.completed_steps as string[])
                : [],
              dismissedModal: Boolean(rawOnboarding.dismissed ?? false),
              updatedAt: String(rawOnboarding.updated_at || new Date().toISOString()),
            },
          }
        : {}),
    };
  },

  async fetchPublicOrderTracking(orderCode: string): Promise<{
    order: OrderRecord;
    assignments: KitchenItemAssignment[];
  } | null> {
    const client = getSupabaseClient();
    if (!client) return null;

    const { data, error } = await client.rpc('rpc_get_public_order_tracking', {
      p_order_code: orderCode.trim(),
    });
    if (error || !data) return null;

    const payload = data as Record<string, unknown>;
    const rawOrder = payload.order as Record<string, unknown>;
    const order = mapOrder({
      ...rawOrder,
      items: payload.items || [],
      status_history: payload.status_history || [],
    });

    const codeMap = new Map([[String(rawOrder.id), order.id]]);
    const assignments = (
      (payload.kitchen_assignments as Record<string, unknown>[]) || []
    ).map((r) => mapAssignment(r, codeMap));

    return { order, assignments };
  },

  async fetchPublicSessionBill(sessionId: string): Promise<{
    session: TableSession;
    bill: BillRecord;
    orders: OrderRecord[];
  } | null> {
    const client = getSupabaseClient();
    if (!client) return null;

    const { data, error } = await client.rpc('rpc_get_public_session_bill', {
      p_session_id: sessionId,
    });
    if (error || !data) return null;

    const payload = data as Record<string, unknown>;
    const session = mapSession((payload.session as Record<string, unknown>) || {});
    const orders = ((payload.orders as Record<string, unknown>[]) || []).map(mapOrder);
    const rawBill = (payload.bill as Record<string, unknown>) || {};
    const bill = mapBill({
      ...rawBill,
      order_ids: orders
        .filter((o) => o.orderStatus !== 'CANCELLED' && o.orderStatus !== 'REJECTED')
        .map((o) => o.id),
    });

    return { session, bill, orders };
  },

  // ---------------------------------------------------------------------------
  // 4. ATOMIC CUSTOMER WRITES (Sessions, Pay-at-Counter Orders, Assistance Requests)
  // ---------------------------------------------------------------------------
  async openOrJoinTableSession(params: {
    tableCode: string;
    guestName?: string;
    guestPhone?: string;
    forceNew?: boolean;
  }): Promise<{ session: TableSession; bill: BillRecord }> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { data, error } = await client.rpc('rpc_open_or_join_table_session', {
      p_slug: SPICE_GARDEN_SLUG,
      p_table_code: params.tableCode,
      p_guest_name: params.guestName || null,
      p_guest_phone: params.guestPhone || null,
      p_force_new: Boolean(params.forceNew),
    });

    if (error || !data) {
      throw new Error(error?.message || 'Unable to open table session.');
    }

    const res = data as Record<string, unknown>;
    return {
      session: mapSession((res.session as Record<string, unknown>) || {}),
      bill: mapBill((res.bill as Record<string, unknown>) || {}),
    };
  },

  async placeCustomerOrder(params: {
    tableCode: string;
    customerName: string;
    customerPhone: string;
    specialInstructions: string;
    checkoutChannel: 'dine_in' | 'whatsapp';
    items: OrderSnapshotItem[];
    idempotencyKey: string;
    sessionId?: string;
    orderCodeHint?: string;
  }): Promise<{
    order: OrderRecord;
    session: TableSession;
    bill: BillRecord;
  }> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { data, error } = await client.rpc('rpc_place_customer_order', {
      p_slug: SPICE_GARDEN_SLUG,
      p_table_code: params.tableCode,
      p_customer_name: params.customerName,
      p_customer_phone: params.customerPhone,
      p_special_instructions: params.specialInstructions,
      p_checkout_channel: params.checkoutChannel,
      p_items: params.items.map((it) => ({
        dishId: it.dishId,
        name: it.name,
        quantity: it.quantity,
        note: it.note || '',
      })),
      p_idempotency_key: params.idempotencyKey,
      p_session_id: params.sessionId || null,
      p_order_code_hint: params.orderCodeHint || null,
    });

    if (error || !data) {
      throw new Error(error?.message || 'Failed to persist order to Supabase.');
    }

    const res = data as Record<string, unknown>;
    const rawOrder = (res.order as Record<string, unknown>) || {};
    const order = mapOrder({
      ...rawOrder,
      items: params.items.map((it) => ({
        menu_item_id: it.dishId,
        dish_name: it.name,
        unit_price_inr: it.price,
        quantity: it.quantity,
        subtotal_inr: it.subtotal,
        kitchen_station_id: it.stationId,
        station_name: it.stationName,
      })),
      status_history: [
        {
          new_status: rawOrder.order_status || 'NEW',
          created_at: rawOrder.created_at || new Date().toISOString(),
          updated_by: `Guest (${params.customerName})`,
          updated_by_role: 'CUSTOMER',
        },
      ],
    });

    return {
      order,
      session: mapSession((res.session as Record<string, unknown>) || {}),
      bill: mapBill((res.bill as Record<string, unknown>) || {}),
    };
  },

  async createWaiterCall(params: {
    tableCode: string;
    sessionId?: string;
    guestName?: string;
    reason?: string;
  }): Promise<{ ok: boolean; error?: string; call?: WaiterCall }> {
    const client = getSupabaseClient();
    if (!client) return { ok: false, error: 'Supabase is not configured.' };

    const { data, error } = await client.rpc('rpc_create_waiter_call', {
      p_slug: SPICE_GARDEN_SLUG,
      p_table_code: params.tableCode,
      p_session_id: params.sessionId || null,
      p_guest_name: params.guestName || null,
      p_reason: params.reason || 'Table assistance requested',
    });
    if (error || !data) {
      return { ok: false, error: error?.message || 'Failed to send assistance request.' };
    }
    const res = data as { ok: boolean; error?: string; call?: Record<string, unknown> };
    return {
      ok: res.ok,
      error: res.error,
      call: res.call ? mapWaiterCall(res.call) : undefined,
    };
  },

  // ---------------------------------------------------------------------------
  // 5. ATOMIC STAFF WORKFLOW WRITES (KDS, Counter, Owner)
  // ---------------------------------------------------------------------------
  async updateOrderStatus(
    orderCode: string,
    nextStatus: OrderStatus,
    note?: string,
    terminalToken?: string
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { error } = await client.rpc('rpc_update_order_status', {
      p_order_code: orderCode,
      p_next_status: nextStatus,
      p_note: note || null,
      p_terminal_token: terminalToken || null,
    });
    if (error) throw new Error(error.message);
  },

  async updateStationAssignment(
    assignmentId: string,
    nextStatus: KitchenAssignmentStatus,
    terminalToken?: string
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { error } = await client.rpc('rpc_update_station_assignment', {
      p_assignment_id: assignmentId,
      p_next_status: nextStatus,
      p_terminal_token: terminalToken || null,
    });
    if (error) throw new Error(error.message);
  },

  async recordBillPayment(params: {
    billId: string;
    amount: number;
    method: BillPaymentMethod;
    manuallyConfirmed: boolean;
    note?: string;
    idempotencyKey?: string;
    terminalToken?: string;
  }): Promise<PaymentRecord> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    if (!params.manuallyConfirmed) {
      throw new Error('Staff must confirm payment receipt before recording.');
    }

    const { data, error } = await client.rpc('rpc_record_bill_payment', {
      p_bill_id: params.billId,
      p_amount: params.amount,
      p_method: params.method,
      p_note: params.note || null,
      p_idempotency_key: params.idempotencyKey || null,
      p_terminal_token: params.terminalToken || null,
      p_manually_confirmed: true,
    });
    if (error || !data) throw new Error(error?.message || 'Payment failed to persist.');
    const res = data as { payment: Record<string, unknown> };
    return mapPayment(res.payment);
  },

  async closeBillAndSession(billId: string, terminalToken?: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { error } = await client.rpc('rpc_close_bill_and_session', {
      p_bill_id: billId,
      p_terminal_token: terminalToken || null,
    });
    if (error) throw new Error(error.message);
  },

  async undoRecentPayment(paymentId: string, terminalToken?: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { error } = await client.rpc('rpc_undo_recent_payment', {
      p_payment_id: paymentId,
      p_terminal_token: terminalToken || null,
    });
    if (error) throw new Error(error.message);
  },

  async undoBillClosure(billId: string, terminalToken?: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { error } = await client.rpc('rpc_undo_bill_closure', {
      p_bill_id: billId,
      p_terminal_token: terminalToken || null,
    });
    if (error) throw new Error(error.message);
  },

  async updateWaiterCallStatus(
    callId: string,
    nextStatus: 'acknowledged' | 'resolved',
    terminalToken?: string
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { error } = await client.rpc('rpc_update_waiter_call_status', {
      p_call_id: callId,
      p_next_status: nextStatus,
      p_terminal_token: terminalToken || null,
    });
    if (error) throw new Error(error.message);
  },

  async toggleDishAvailability(
    dishId: string,
    available: boolean,
    terminalToken?: string
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { error } = await client.rpc('rpc_toggle_dish_availability', {
      p_dish_id: dishId,
      p_available: available,
      p_terminal_token: terminalToken || null,
    });
    if (error) throw new Error(error.message);
  },

  // ---------------------------------------------------------------------------
  // 6. OWNER RLS-PROTECTED CRUD (Menu, Categories, Tables, Stations, Staff, Settings)
  // ---------------------------------------------------------------------------
  async addMenuItem(restaurantId: string, item: Omit<MenuItem, 'id' | 'restaurantId'>): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const { error } = await client.from('menu_items').insert({
      restaurant_id: restaurantId,
      category_id: item.categoryId,
      kitchen_station_id: item.stationId || null,
      name: item.name,
      description: item.description,
      price_inr: item.price,
      dietary: item.dietary,
      available: item.available,
      featured: item.featured,
      popular: item.popular,
      image_url: item.imageUrl || null,
      artwork_key: item.artworkKey,
      spice_level: item.spiceLevel || null,
      serving_note: item.servingNote || null,
    });
    if (error) throw new Error(error.message);
  },

  async updateMenuItem(
    dishId: string,
    patch: Partial<Omit<MenuItem, 'id' | 'restaurantId'>>
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.categoryId !== undefined) payload.category_id = patch.categoryId;
    if (patch.stationId !== undefined) payload.kitchen_station_id = patch.stationId || null;
    if (patch.name !== undefined) payload.name = patch.name;
    if (patch.description !== undefined) payload.description = patch.description;
    if (patch.price !== undefined) payload.price_inr = patch.price;
    if (patch.dietary !== undefined) payload.dietary = patch.dietary;
    if (patch.available !== undefined) payload.available = patch.available;
    if (patch.featured !== undefined) payload.featured = patch.featured;
    if (patch.popular !== undefined) payload.popular = patch.popular;
    if (patch.imageUrl !== undefined) payload.image_url = patch.imageUrl || null;
    if (patch.artworkKey !== undefined) payload.artwork_key = patch.artworkKey;
    if (patch.servingNote !== undefined) payload.serving_note = patch.servingNote || null;

    const { error } = await client.from('menu_items').update(payload).eq('id', dishId);
    if (error) throw new Error(error.message);
  },

  async deleteMenuItem(dishId: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.from('menu_items').delete().eq('id', dishId);
    if (error) throw new Error(error.message);
  },

  async addCategory(
    restaurantId: string,
    data: { name: string; description: string; sortOrder: number }
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.from('menu_categories').insert({
      restaurant_id: restaurantId,
      name: data.name,
      description: data.description,
      sort_order: data.sortOrder,
      active: true,
    });
    if (error) throw new Error(error.message);
  },

  async updateCategory(
    categoryId: string,
    data: { name: string; description: string }
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client
      .from('menu_categories')
      .update({ name: data.name, description: data.description, updated_at: new Date().toISOString() })
      .eq('id', categoryId);
    if (error) throw new Error(error.message);
  },

  async deleteCategory(categoryId: string, reassignToCategoryId?: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    if (reassignToCategoryId) {
      const { error: moveErr } = await client
        .from('menu_items')
        .update({ category_id: reassignToCategoryId })
        .eq('category_id', categoryId);
      if (moveErr) throw new Error(moveErr.message);
    }
    const { error } = await client.from('menu_categories').delete().eq('id', categoryId);
    if (error) throw new Error(error.message);
  },

  async addTable(
    restaurantId: string,
    data: { code: string; label: string; capacity: number; section: string }
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.from('tables').insert({
      restaurant_id: restaurantId,
      table_code: data.code,
      display_name: data.label,
      capacity: data.capacity,
      section: data.section,
      active: true,
    });
    if (error) throw new Error(error.message);
  },

  async updateTable(
    tableId: string,
    patch: Partial<Pick<TableRecord, 'label' | 'capacity' | 'section' | 'active'>>
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.label !== undefined) payload.display_name = patch.label;
    if (patch.capacity !== undefined) payload.capacity = patch.capacity;
    if (patch.section !== undefined) payload.section = patch.section;
    if (patch.active !== undefined) payload.active = patch.active;
    const { error } = await client.from('tables').update(payload).eq('id', tableId);
    if (error) throw new Error(error.message);
  },

  async deleteTable(tableId: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.from('tables').delete().eq('id', tableId);
    if (error) throw new Error(error.message);
  },

  async addKitchenStation(
    restaurantId: string,
    data: { name: string; code: string; description: string; sortOrder: number }
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.from('kitchen_stations').insert({
      restaurant_id: restaurantId,
      name: data.name,
      code: data.code,
      description: data.description,
      sort_order: data.sortOrder,
      enabled: true,
    });
    if (error) throw new Error(error.message);
  },

  async updateKitchenStation(
    stationId: string,
    patch: Partial<Pick<KitchenStation, 'name' | 'code' | 'description' | 'enabled'>>
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client
      .from('kitchen_stations')
      .update({ ...patch, updated_at: new Date().toISOString() })
      .eq('id', stationId);
    if (error) throw new Error(error.message);
  },

  async updateRestaurantSettings(
    restaurantId: string,
    patch: Partial<Omit<RestaurantConfig, 'id'>>
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');

    const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.name !== undefined) payload.name = patch.name;
    if (patch.type !== undefined) payload.restaurant_type = patch.type;
    if (patch.tagline !== undefined) payload.tagline = patch.tagline;
    if (patch.description !== undefined) payload.description = patch.description;
    if (patch.address !== undefined) payload.address = patch.address;
    if (patch.city !== undefined) payload.city = patch.city;
    if (patch.phone !== undefined) payload.phone = patch.phone;
    if (patch.whatsappNumber !== undefined) payload.whatsapp_number = patch.whatsappNumber;
    if (patch.isDemoWhatsapp !== undefined) payload.is_demo_whatsapp = patch.isDemoWhatsapp;
    if (patch.openingHours !== undefined) payload.opening_hours = patch.openingHours;
    if (patch.logoMonogram !== undefined) payload.logo_monogram = patch.logoMonogram;
    if (patch.logoImage !== undefined) payload.logo_image = patch.logoImage || null;
    if (patch.coverImage !== undefined) payload.cover_image = patch.coverImage || null;
    if (patch.gstPercent !== undefined) payload.gst_percent = patch.gstPercent;
    if (patch.serviceChargePercent !== undefined)
      payload.service_charge_percent = patch.serviceChargePercent;
    if (patch.paymentMode !== undefined) payload.payment_mode = 'pay_after_meal';
    if (patch.occupiedTablePolicy !== undefined)
      payload.occupied_table_policy = patch.occupiedTablePolicy;
    if (patch.waiterCallCooldownSeconds !== undefined)
      payload.waiter_call_cooldown_seconds = patch.waiterCallCooldownSeconds;
    if (patch.undoWindowMinutes !== undefined)
      payload.undo_window_minutes = patch.undoWindowMinutes;
    if (patch.kitchenAlertSoundEnabled !== undefined)
      payload.kitchen_alert_sound_enabled = patch.kitchenAlertSoundEnabled;
    if (patch.counterAlertSoundEnabled !== undefined)
      payload.counter_alert_sound_enabled = patch.counterAlertSoundEnabled;

    const { error } = await client
      .from('restaurant_settings')
      .update(payload)
      .eq('id', restaurantId);
    if (error) throw new Error(error.message);
  },

  async addStaffMember(
    restaurantId: string,
    member: Omit<StaffMember, 'id' | 'createdAt'>
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.from('staff').insert({
      restaurant_id: restaurantId,
      full_name: member.fullName,
      email: member.email || null,
      role: member.role,
      assigned_station_id: member.assignedStationId || null,
      active: member.active,
    });
    if (error) throw new Error(error.message);
  },

  async toggleStaffActive(staffId: string, active: boolean): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client
      .from('staff')
      .update({ active, updated_at: new Date().toISOString() })
      .eq('id', staffId);
    if (error) throw new Error(error.message);
  },

  async endStaffSessionById(sessionId: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client
      .from('staff_sessions')
      .update({ shift_active: false, ended_at: new Date().toISOString() })
      .eq('id', sessionId);
    if (error) throw new Error(error.message);
  },

  async updateOrderInternalNote(orderCode: string, internalNote: string): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client
      .from('orders')
      .update({ internal_note: internalNote, updated_at: new Date().toISOString() })
      .eq('order_code', orderCode);
    if (error) throw new Error(error.message);
  },

  async saveOnboardingProgress(
    restaurantId: string,
    completedSteps: string[],
    dismissed: boolean
  ): Promise<void> {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase is not configured.');
    const { error } = await client.from('onboarding_progress').upsert(
      {
        restaurant_id: restaurantId,
        completed_steps: completedSteps,
        dismissed,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'restaurant_id' }
    );
    if (error) throw new Error(error.message);
  },

  // ---------------------------------------------------------------------------
  // 7. SUPABASE STORAGE (Food Photos, Restaurant Logo & Cover Images)
  // ---------------------------------------------------------------------------
  async uploadFoodImage(
    file: File,
    folder: 'dishes' | 'branding' = 'dishes',
    maxWidth = 720
  ): Promise<{ url: string; storageProvider: 'supabase' | 'local' }> {
    const client = getSupabaseClient();
    if (client && isSupabaseConfigured) {
      try {
        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '');
        const fileName = `${folder}/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${ext || 'jpg'}`;
        const { error: uploadErr } = await client.storage
          .from('food-images')
          .upload(fileName, file, { upsert: true, contentType: file.type || 'image/jpeg' });
        if (!uploadErr) {
          const { data: pub } = client.storage.from('food-images').getPublicUrl(fileName);
          if (pub?.publicUrl) {
            return { url: pub.publicUrl, storageProvider: 'supabase' };
          }
        }
      } catch {
        // Fallback cleanly to compressed data URL below if bucket not yet created or permission denied
      }
    }

    const dataUrl = await compressImageFileToDataUrl(file, maxWidth, 0.78);
    return { url: dataUrl, storageProvider: 'local' };
  },
};
