import {
  createInitialSpiceGardenData,
  DEFAULT_KITCHEN_STATIONS,
  DEFAULT_STAFF,
  DEFAULT_TABLES,
} from '../data/seedRestaurants';
import {
  AdminSession,
  BillPaymentStatus,
  BillRecord,
  CartItem,
  OrderRecord,
  OrderStatus,
  PaymentRecord,
  PaymentStatus,
  RoleTerminalSession,
  SpiceGardenStoreData,
  StaffCredentialSummary,
  StaffMember,
  TerminalRole,
} from '../types/restaurant';

const STORAGE_VERSION = 'v3_sg';
const STORE_KEY = `intrahelp_dine_${STORAGE_VERSION}_store`;
const CART_KEY = `intrahelp_dine_${STORAGE_VERSION}_cart`;
const ADMIN_SESSION_KEY = `intrahelp_dine_${STORAGE_VERSION}_admin_session`;
const KITCHEN_SESSION_KEY = `intrahelp_dine_${STORAGE_VERSION}_kitchen_session`;
const COUNTER_SESSION_KEY = `intrahelp_dine_${STORAGE_VERSION}_counter_session`;
const CUSTOMER_ACTIVE_SESSION_KEY = `intrahelp_dine_${STORAGE_VERSION}_customer_table_sessions`;

const BROADCAST_CHANNEL_NAME = 'intrahelp_dine_os_sync_v3';

let channelInstance: BroadcastChannel | null = null;

function getBroadcastChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return null;
  if (!channelInstance) {
    channelInstance = new BroadcastChannel(BROADCAST_CHANNEL_NAME);
  }
  return channelInstance;
}

export function normalizeOrderStatus(raw: unknown): OrderStatus {
  const value = String(raw || '').trim();
  switch (value) {
    case 'NEW':
    case 'Order Placed':
      return 'NEW';
    case 'ACCEPTED':
    case 'Order Accepted':
      return 'ACCEPTED';
    case 'PREPARING':
    case 'Preparing':
      return 'PREPARING';
    case 'READY':
    case 'Ready for Pickup':
    case 'Out for Delivery':
      return 'READY';
    case 'SERVED':
    case 'Served':
    case 'Completed':
      return 'SERVED';
    case 'CANCELLED':
    case 'Cancelled':
      return 'CANCELLED';
    case 'REJECTED':
    case 'Rejected':
      return 'REJECTED';
    default:
      return 'NEW';
  }
}

export function normalizePaymentStatus(raw: unknown): PaymentStatus {
  const value = String(raw || '').trim().toUpperCase();
  switch (value) {
    case 'PAID':
      return 'PAID';
    case 'PARTIALLY_PAID':
    case 'PARTIAL':
      return 'PARTIALLY_PAID';
    case 'VOIDED':
    case 'REFUNDED (DEMO)':
    case 'FAILED':
      return 'VOIDED';
    case 'UNPAID':
    case 'PENDING':
    case 'DEMO PAID':
    default:
      return 'UNPAID';
  }
}

export function deriveBillPaymentStatus(bill: Partial<BillRecord>): BillPaymentStatus {
  const grandTotal = Number(bill.grandTotal || 0);
  const amountPaid = Number(bill.amountPaid || 0);
  const balanceDue = Number(bill.balanceDue ?? Math.max(0, grandTotal - amountPaid));
  if (bill.status === 'paid' || bill.status === 'closed' || (grandTotal > 0 && balanceDue <= 0)) {
    return 'PAID';
  }
  if (amountPaid > 0 && balanceDue > 0) {
    return 'PARTIALLY_PAID';
  }
  return 'UNPAID';
}

export const storageRepository = {
  loadStore(): SpiceGardenStoreData {
    try {
      const seeded = createInitialSpiceGardenData();
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) {
        localStorage.setItem(STORE_KEY, JSON.stringify(seeded));
        return seeded;
      }
      const parsed = JSON.parse(raw) as Partial<SpiceGardenStoreData>;
      if (!parsed || !parsed.config || !Array.isArray(parsed.menuItems)) {
        localStorage.setItem(STORE_KEY, JSON.stringify(seeded));
        return seeded;
      }

      const seedById = new Map(seeded.menuItems.map((item) => [item.id, item]));
      const hydratedMenuItems = parsed.menuItems.map((item) => {
        const seed = seedById.get(item.id);
        const stationId = item.stationId || seed?.stationId || 'st_main_kitchen';
        if (!seed) return { ...item, stationId };
        const hasCustomUpload =
          typeof item.imageUrl === 'string' && item.imageUrl.startsWith('data:image/');
        if (hasCustomUpload) {
          return { ...item, stationId, artworkKey: seed.artworkKey };
        }
        return {
          ...item,
          stationId,
          imageUrl: seed.imageUrl,
          artworkKey: seed.artworkKey,
        };
      });

      const hydratedTables =
        Array.isArray(parsed.tables) && parsed.tables.length > 0
          ? parsed.tables
          : DEFAULT_TABLES.map((t) => ({ ...t }));

      const hydratedConfig = {
        ...seeded.config,
        ...parsed.config,
        tables: hydratedTables.filter((t) => t.active).map((t) => t.code),
        gstPercent:
          typeof parsed.config.gstPercent === 'number'
            ? parsed.config.gstPercent
            : seeded.config.gstPercent,
        serviceChargePercent:
          typeof parsed.config.serviceChargePercent === 'number'
            ? parsed.config.serviceChargePercent
            : seeded.config.serviceChargePercent,
        paymentMode: 'pay_after_meal' as const,
        occupiedTablePolicy:
          parsed.config.occupiedTablePolicy || seeded.config.occupiedTablePolicy,
        waiterCallCooldownSeconds:
          typeof parsed.config.waiterCallCooldownSeconds === 'number'
            ? parsed.config.waiterCallCooldownSeconds
            : seeded.config.waiterCallCooldownSeconds,
        kitchenAlertSoundEnabled:
          typeof parsed.config.kitchenAlertSoundEnabled === 'boolean'
            ? parsed.config.kitchenAlertSoundEnabled
            : true,
        counterAlertSoundEnabled:
          typeof parsed.config.counterAlertSoundEnabled === 'boolean'
            ? parsed.config.counterAlertSoundEnabled
            : true,
        undoWindowMinutes:
          typeof parsed.config.undoWindowMinutes === 'number'
            ? parsed.config.undoWindowMinutes
            : 5,
      };

      const normalizedOrders: OrderRecord[] = Array.isArray(parsed.orders)
        ? parsed.orders.map((o) => ({
            ...o,
            checkoutChannel: o.checkoutChannel === 'whatsapp' ? 'whatsapp' : 'dine_in',
            orderStatus: normalizeOrderStatus(o.orderStatus),
            paymentStatus: normalizePaymentStatus(o.paymentStatus),
            statusHistory: Array.isArray(o.statusHistory)
              ? o.statusHistory.map((h) => ({
                  ...h,
                  previousStatus: h.previousStatus ? normalizeOrderStatus(h.previousStatus) : undefined,
                  status: normalizeOrderStatus(h.status),
                }))
              : [],
          }))
        : [];

      const normalizedBills: BillRecord[] = Array.isArray(parsed.bills)
        ? parsed.bills.map((b) => ({
            ...b,
            paymentStatus: b.paymentStatus || deriveBillPaymentStatus(b),
          }))
        : [];

      const normalizedPayments: PaymentRecord[] = Array.isArray(parsed.payments)
        ? parsed.payments
            .filter((p) => !p.isLegacyDemo)
            .map((p) => ({
              ...p,
              paymentStatus: normalizePaymentStatus(p.paymentStatus),
              billPaymentMethod:
                p.billPaymentMethod === 'Cash' ||
                p.billPaymentMethod === 'UPI' ||
                p.billPaymentMethod === 'Card'
                  ? p.billPaymentMethod
                  : 'Cash',
            }))
        : [];

      const validStaff: StaffMember[] =
        Array.isArray(parsed.staff) && parsed.staff.length > 0
          ? parsed.staff.filter(
              (s) => s.role === 'owner' || s.role === 'kitchen' || s.role === 'counter'
            )
          : DEFAULT_STAFF.map((s) => ({ ...s }));

      const hydratedCredentials: StaffCredentialSummary[] =
        Array.isArray(parsed.staffCredentials) && parsed.staffCredentials.length > 0
          ? parsed.staffCredentials
          : seeded.staffCredentials;

      return {
        config: hydratedConfig,
        categories:
          Array.isArray(parsed.categories) && parsed.categories.length > 0
            ? parsed.categories
            : seeded.categories,
        kitchenStations:
          Array.isArray(parsed.kitchenStations) && parsed.kitchenStations.length > 0
            ? parsed.kitchenStations
            : DEFAULT_KITCHEN_STATIONS.map((s) => ({ ...s })),
        menuItems: hydratedMenuItems,
        tables: hydratedTables,
        tableSessions: Array.isArray(parsed.tableSessions) ? parsed.tableSessions : [],
        orders: normalizedOrders,
        kitchenAssignments: Array.isArray(parsed.kitchenAssignments)
          ? parsed.kitchenAssignments
          : [],
        bills: normalizedBills,
        payments: normalizedPayments,
        waiterCalls: Array.isArray(parsed.waiterCalls) ? parsed.waiterCalls : [],
        staff: validStaff.length > 0 ? validStaff : DEFAULT_STAFF.map((s) => ({ ...s })),
        staffCredentials: hydratedCredentials,
        staffSessions: Array.isArray(parsed.staffSessions)
          ? parsed.staffSessions.filter(
              (s) => s.role === 'owner' || s.role === 'kitchen' || s.role === 'counter'
            )
          : [],
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
        onboarding: parsed.onboarding || seeded.onboarding,
        activity: Array.isArray(parsed.activity) ? parsed.activity : [],
      };
    } catch {
      return createInitialSpiceGardenData();
    }
  },

  saveStore(data: SpiceGardenStoreData): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(data));
      getBroadcastChannel()?.postMessage({ type: 'store_updated', ts: Date.now() });
    } catch (error) {
      console.warn('Failed to persist store data to localStorage:', error);
    }
  },

  subscribeToCrossTabUpdates(onUpdate: () => void): () => void {
    const channel = getBroadcastChannel();
    const handleBroadcast = (event: MessageEvent) => {
      if (event.data?.type === 'store_updated') {
        onUpdate();
      }
    };
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORE_KEY || event.key === null) {
        onUpdate();
      }
    };
    channel?.addEventListener('message', handleBroadcast);
    window.addEventListener('storage', handleStorage);
    window.addEventListener('focus', onUpdate);
    return () => {
      channel?.removeEventListener('message', handleBroadcast);
      window.removeEventListener('storage', handleStorage);
      window.removeEventListener('focus', onUpdate);
    };
  },

  loadCart(): CartItem[] {
    try {
      const raw = localStorage.getItem(CART_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  },

  saveCart(items: CartItem[]): void {
    try {
      localStorage.setItem(CART_KEY, JSON.stringify(items));
    } catch {
      // ignore
    }
  },

  loadAdminSession(): AdminSession | null {
    // Never trust localStorage as proof of Owner authentication.
    // Supabase Auth session verification (`restoreOwnerSession`) is the sole source of truth.
    return null;
  },

  saveAdminSession(_session: AdminSession | null): void {
    try {
      localStorage.removeItem(ADMIN_SESSION_KEY);
    } catch {
      // ignore storage errors
    }
  },

  clearLegacyStaffStorage(): void {
    try {
      localStorage.removeItem(ADMIN_SESSION_KEY);
      localStorage.removeItem(KITCHEN_SESSION_KEY);
      localStorage.removeItem(COUNTER_SESSION_KEY);
      localStorage.removeItem('intrahelp_dine_v3_local_pin_vault');
      localStorage.removeItem('intrahelp_dine_v3_local_owner_vault');
    } catch {
      // ignore
    }
  },

  loadTerminalSession(_role: TerminalRole): RoleTerminalSession | null {
    // Staff terminal sessions are held strictly in React memory and verified by the server.
    // Never read staff authentication tokens from localStorage.
    return null;
  },

  saveTerminalSession(role: TerminalRole, _session: RoleTerminalSession | null): void {
    // Never store staff authentication tokens in localStorage; remove any legacy key.
    const key = role === 'kitchen' ? KITCHEN_SESSION_KEY : COUNTER_SESSION_KEY;
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  },

  loadCustomerTableSessionMap(): Record<string, string> {
    try {
      const raw = localStorage.getItem(CUSTOMER_ACTIVE_SESSION_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  },

  saveCustomerTableSessionMap(map: Record<string, string>): void {
    try {
      localStorage.setItem(CUSTOMER_ACTIVE_SESSION_KEY, JSON.stringify(map));
    } catch {
      // ignore
    }
  },

  resetAllDemoData(): SpiceGardenStoreData {
    const seeded = createInitialSpiceGardenData();
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(seeded));
      localStorage.removeItem(CART_KEY);
      localStorage.removeItem(CUSTOMER_ACTIVE_SESSION_KEY);
      getBroadcastChannel()?.postMessage({ type: 'store_updated', ts: Date.now() });
    } catch {
      // ignore storage errors
    }
    return seeded;
  },

  getStoreKey(): string {
    return STORE_KEY;
  },
};
