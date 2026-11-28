import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createInitialSpiceGardenData, SPICE_GARDEN_ID } from '../data/seedRestaurants';
import { realtimeManager, RealtimeScope } from '../services/realtimeManager';
import { deriveBillPaymentStatus, storageRepository } from '../services/storageRepository';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  SyncConnectionStatus,
} from '../services/supabaseClient';
import { supabaseDataService } from '../services/supabaseDataService';
import {
  ActivityEvent,
  AdminSession,
  AuditLogEntry,
  BillPaymentMethod,
  BillRecord,
  CartItem,
  Category,
  DataSourceMode,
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
  StaffSession,
  TableRecord,
  TableSession,
  TerminalRole,
  ToastMessage,
  WaiterCall,
} from '../types/restaurant';
import {
  generateBillNumber,
  generateOrderId,
  generatePaymentReference,
  generateSessionCode,
  normalizeTableCode,
} from '../utils/formatters';
import {
  evaluatePasswordStrength,
  validateOwnerEmail,
  validateOwnerIdFormat,
} from '../utils/ownerValidation';

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function recalculateBill(
  bill: BillRecord,
  orders: OrderRecord[],
  payments: PaymentRecord[],
  config: RestaurantConfig
): BillRecord {
  const sessionOrders = orders.filter(
    (o) =>
      o.sessionId === bill.sessionId &&
      o.orderStatus !== 'CANCELLED' &&
      o.orderStatus !== 'REJECTED'
  );
  const subtotal = roundMoney(sessionOrders.reduce((s, o) => s + o.totalAmount, 0));
  const gstPercent = bill.gstPercent ?? config.gstPercent;
  const serviceChargePercent = bill.serviceChargePercent ?? config.serviceChargePercent;
  const gstAmount = roundMoney((subtotal * gstPercent) / 100);
  const serviceChargeAmount = roundMoney((subtotal * serviceChargePercent) / 100);
  const grandTotal = roundMoney(subtotal + gstAmount + serviceChargeAmount);

  // Strictly count only real, confirmed PAID payment records (never unpaid, voided, or legacy demo)
  const validPayments = payments.filter(
    (p) => p.billId === bill.id && p.paymentStatus === 'PAID' && !p.isLegacyDemo
  );
  const amountPaid = roundMoney(validPayments.reduce((s, p) => s + p.amount, 0));
  const balanceDue = roundMoney(Math.max(0, grandTotal - amountPaid));

  let status = bill.status;
  if (status !== 'closed' && status !== 'voided') {
    if (grandTotal > 0 && balanceDue <= 0) {
      status = 'paid';
    } else if (amountPaid > 0 && balanceDue > 0) {
      status = 'partially_paid';
    } else {
      status = 'open';
    }
  }

  const paymentStatus = deriveBillPaymentStatus({ grandTotal, amountPaid, balanceDue, status });

  return {
    ...bill,
    orderIds: sessionOrders.map((o) => o.id),
    subtotal,
    gstPercent,
    gstAmount,
    serviceChargePercent,
    serviceChargeAmount,
    grandTotal,
    amountPaid,
    balanceDue,
    status,
    paymentStatus,
    updatedAt: new Date().toISOString(),
  };
}

function buildStationAssignments(
  orderId: string,
  items: OrderSnapshotItem[],
  menuItems: MenuItem[],
  stations: KitchenStation[],
  now: string
): KitchenItemAssignment[] {
  const stationMap = new Map(stations.map((s) => [s.id, s]));
  const fallbackStation = stations.find((s) => s.enabled) || stations[0];
  const grouped = new Map<string, KitchenItemAssignment['items']>();

  items.forEach((item) => {
    const dish = menuItems.find((m) => m.id === item.dishId);
    const targetStationId =
      item.stationId || dish?.stationId || fallbackStation?.id || 'st_main_kitchen';
    const station = stationMap.get(targetStationId);
    const resolvedId =
      station && station.enabled ? station.id : fallbackStation?.id || 'st_main_kitchen';
    const list = grouped.get(resolvedId) || [];
    list.push({
      dishId: item.dishId,
      name: item.name,
      quantity: item.quantity,
      note: item.note,
    });
    grouped.set(resolvedId, list);
  });

  return Array.from(grouped.entries()).map(([stationId, stationItems]) => {
    const station = stationMap.get(stationId);
    return {
      id: `kia_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      orderId,
      stationId,
      stationName: station?.name || 'Main Kitchen',
      items: stationItems,
      status: 'pending',
      updatedAt: now,
    };
  });
}

function createAuditEntry(params: Omit<AuditLogEntry, 'id' | 'timestamp'>): AuditLogEntry {
  return {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    ...params,
  };
}

function resolveOrCreateLocalSessionAndBill(
  prev: SpiceGardenStoreData,
  tableCodeRaw: string,
  customerName: string,
  customerPhone: string,
  preferredSessionId?: string
): {
  session: TableSession;
  bill: BillRecord;
  isNewSession: boolean;
} {
  const tableCode = normalizeTableCode(tableCodeRaw) || 'T01';
  let session = preferredSessionId
    ? prev.tableSessions.find((s) => s.id === preferredSessionId && s.status !== 'closed')
    : undefined;
  if (!session) {
    session = prev.tableSessions.find(
      (s) => normalizeTableCode(s.tableCode) === tableCode && s.status !== 'closed'
    );
  }

  if (session) {
    const existingBill = prev.bills.find((b) => b.sessionId === session!.id);
    if (existingBill) {
      const updatedSession: TableSession = {
        ...session,
        guestName: session.guestName || customerName.trim(),
        guestPhone: session.guestPhone || customerPhone.trim(),
      };
      return { session: updatedSession, bill: existingBill, isNewSession: false };
    }
  }

  const now = new Date().toISOString();
  const sessionId = `ses_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const billId = `bill_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const newSession: TableSession = {
    id: sessionId,
    sessionCode: generateSessionCode(tableCode),
    tableCode,
    guestName: customerName.trim(),
    guestPhone: customerPhone.trim(),
    status: 'open',
    openedAt: now,
    billId,
  };
  const newBill: BillRecord = {
    id: billId,
    billNumber: generateBillNumber(),
    sessionId,
    tableCode,
    orderIds: [],
    subtotal: 0,
    gstPercent: prev.config.gstPercent,
    gstAmount: 0,
    serviceChargePercent: prev.config.serviceChargePercent,
    serviceChargeAmount: 0,
    grandTotal: 0,
    amountPaid: 0,
    balanceDue: 0,
    status: 'open',
    paymentStatus: 'UNPAID',
    createdAt: now,
    updatedAt: now,
  };
  return { session: newSession, bill: newBill, isNewSession: true };
}

interface DineStoreContextValue {
  store: SpiceGardenStoreData;
  restaurant: RestaurantConfig;
  categories: Category[];
  kitchenStations: KitchenStation[];
  menuItems: MenuItem[];
  tables: TableRecord[];
  tableSessions: TableSession[];
  orders: OrderRecord[];
  kitchenAssignments: KitchenItemAssignment[];
  bills: BillRecord[];
  payments: PaymentRecord[];
  waiterCalls: WaiterCall[];
  staff: StaffMember[];
  staffCredentials: StaffCredentialSummary[];
  staffSessions: StaffSession[];
  auditLogs: AuditLogEntry[];
  onboarding: SpiceGardenStoreData['onboarding'];
  activity: ActivityEvent[];

  // Sync & Mode status
  isSupabaseMode: boolean;
  dataSourceMode: DataSourceMode;
  dbConnectionWarning: string | null;
  connectionStatus: SyncConnectionStatus;
  isSyncing: boolean;
  refreshFromDatabase: (scopeOverride?: RealtimeScope) => Promise<void>;
  registerRealtimeScope: (scope: RealtimeScope, orderCodeFilter?: string) => () => void;
  fetchPublicOrderById: (orderCode: string) => Promise<OrderRecord | undefined>;
  fetchPublicSessionBill: (sessionId: string) => Promise<void>;
  uploadImageAsset: (
    file: File,
    folder?: 'dishes' | 'branding',
    maxWidth?: number
  ) => Promise<{ url: string; storageProvider: 'supabase' | 'local' }>;

  // Cart
  cart: CartItem[];
  addToCart: (dishId: string) => void;
  updateCartQuantity: (dishId: string, quantity: number) => void;
  removeFromCart: (dishId: string) => void;
  clearCart: () => void;

  // Table Sessions & Customer Session Binding
  getOpenSessionsForTable: (tableCode: string) => TableSession[];
  getSessionById: (sessionId?: string) => TableSession | undefined;
  getBillForSession: (sessionId?: string) => BillRecord | undefined;
  openTableSession: (params: {
    tableCode: string;
    guestName?: string;
    guestPhone?: string;
    forceNew?: boolean;
  }) => Promise<{ session: TableSession; bill: BillRecord }>;
  closeTableSessionById: (sessionId: string, actorName?: string, actorRole?: string) => void;

  // Orders (Pay at Counter + WhatsApp)
  getOrderById: (orderId: string) => OrderRecord | undefined;
  createDineInOrder: (params: {
    customerName: string;
    customerPhone: string;
    tableNumber: string;
    specialInstructions: string;
    items: OrderSnapshotItem[];
    totalAmount: number;
    sessionId?: string;
    idempotencyKey?: string;
  }) => Promise<{ order: OrderRecord; session: TableSession; bill: BillRecord }>;
  createWhatsAppOrder: (params: {
    orderId: string;
    customerName: string;
    customerPhone: string;
    tableNumber: string;
    specialInstructions: string;
    items: OrderSnapshotItem[];
    totalAmount: number;
    sessionId?: string;
    idempotencyKey?: string;
  }) => Promise<OrderRecord>;
  updateOrderStatus: (
    orderId: string,
    nextStatus: OrderStatus,
    note?: string,
    actorOverride?: { name: string; role: string }
  ) => void;
  cancelOrderWithReason: (
    orderId: string,
    reason: string,
    actorOverride?: { name: string; role: string }
  ) => Promise<boolean>;
  updateOrderInternalNote: (orderId: string, internalNote: string) => void;

  // Kitchen Display System (KDS) & Stations
  acceptOrderInKitchen: (orderId: string, actorName: string) => void;
  startPreparingInKitchen: (orderId: string, actorName: string) => void;
  rejectOrderInKitchen: (orderId: string, reason: string, actorName: string) => void;
  updateKitchenAssignmentStatus: (
    assignmentId: string,
    nextStatus: KitchenAssignmentStatus,
    actorName: string
  ) => void;
  addKitchenStation: (data: { name: string; code: string; description: string }) => void;
  updateKitchenStation: (
    stationId: string,
    patch: Partial<Pick<KitchenStation, 'name' | 'code' | 'description' | 'enabled'>>
  ) => void;
  assignDishToStation: (dishId: string, stationId: string) => void;

  // Out of Stock (shared across Owner, Kitchen, Counter)
  toggleDishAvailability: (
    dishId: string,
    available: boolean,
    actorOverride?: { name: string; role: string }
  ) => void;

  // Counter Billing, Partial/Split Payments & Undo (Cash / UPI / Card only)
  recordBillPayment: (params: {
    billId: string;
    amount: number;
    method: BillPaymentMethod;
    manuallyConfirmed: boolean;
    note?: string;
    recordedBy?: string;
    recordedRole?: string;
    idempotencyKey?: string;
  }) => Promise<PaymentRecord | null>;
  closeBillAndSession: (
    billId: string,
    actorOverride?: { name: string; role: string }
  ) => Promise<boolean>;
  undoRecentPayment: (
    paymentId: string,
    actorOverride?: { name: string; role: string }
  ) => Promise<boolean>;
  undoRecentBillClosure: (
    billId: string,
    actorOverride?: { name: string; role: string }
  ) => Promise<boolean>;

  // Customer Assistance Requests (handled by Counter & Owner)
  createWaiterCall: (params: {
    tableCode: string;
    sessionId?: string;
    guestName?: string;
    reason?: string;
  }) => Promise<{ ok: boolean; error?: string; call?: WaiterCall }>;
  acknowledgeWaiterCall: (callId: string, actorName: string) => void;
  resolveWaiterCall: (callId: string, actorName: string) => void;

  // Tables CRUD
  addTable: (data: { code: string; label: string; capacity: number; section: string }) => void;
  updateTable: (
    tableId: string,
    patch: Partial<Pick<TableRecord, 'label' | 'capacity' | 'section' | 'active'>>
  ) => void;
  deleteTable: (tableId: string) => void;

  // Owner Menu & Category & Settings CRUD
  addMenuItem: (item: Omit<MenuItem, 'id' | 'restaurantId'>) => void;
  updateMenuItem: (itemId: string, patch: Partial<Omit<MenuItem, 'id' | 'restaurantId'>>) => void;
  deleteMenuItem: (itemId: string) => void;
  addCategory: (data: { name: string; description: string }) => void;
  updateCategory: (categoryId: string, data: { name: string; description: string }) => void;
  deleteCategory: (categoryId: string, reassignToCategoryId?: string) => void;
  assignDishToCategory: (dishId: string, categoryId: string) => void;
  updateRestaurantConfig: (patch: Partial<Omit<RestaurantConfig, 'id'>>) => void;

  // Strictly 3-Role Auth & Staff Credential Management (OWNER, KITCHEN, COUNTER)
  isSupabaseAuthEnabled: boolean;
  ownerAuthReady: boolean;
  adminSession: AdminSession | null;
  kitchenSession: RoleTerminalSession | null;
  counterSession: RoleTerminalSession | null;
  passwordRecoveryMode: boolean;
  passwordRecoveryError: string | null;
  clearPasswordRecoveryMode: () => void;
  clearPasswordRecoveryError: () => void;
  ownerRegistered: boolean;
  ownerStatusLoading: boolean;
  ownerStatusError: string | null;
  refreshOwnerRegistrationStatus: () => Promise<boolean>;
  registerOwner: (params: {
    ownerId: string;
    fullName: string;
    email: string;
    password: string;
  }) => Promise<{ ok: boolean; error?: string; requiresManualSignIn?: boolean }>;
  signInOwner: (
    ownerId: string,
    password: string
  ) => Promise<{ session: AdminSession | null; error?: string }>;
  signOutOwner: () => void;
  sendOwnerPasswordReset: (
    email: string
  ) => Promise<{ ok: boolean; message?: string; error?: string }>;
  changeOwnerPassword: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;
  completeOwnerPasswordReset: (newPassword: string) => Promise<{ ok: boolean; error?: string }>;

  loginTerminalByPin: (params: {
    role: TerminalRole;
    restaurantSlug: string;
    pin: string;
    staffName?: string;
    stationId?: string;
  }) => Promise<{ ok: boolean; error?: string; session?: RoleTerminalSession }>;
  setTerminalShiftActive: (role: TerminalRole, active: boolean) => void;
  setKitchenTerminalStation: (stationId: string) => void;
  logoutTerminalSession: (role: TerminalRole) => void;

  refreshStaffCredentials: () => Promise<void>;
  setStaffRolePin: (role: TerminalRole, newPin: string) => Promise<{ ok: boolean; error?: string }>;
  resetStaffRolePin: (role: TerminalRole) => Promise<{ ok: boolean; error?: string }>;
  toggleStaffRoleAccess: (
    role: TerminalRole,
    enabled: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  revokeStaffRoleSessions: (role: TerminalRole) => Promise<{ ok: boolean; revokedCount: number; error?: string }>;
  endStaffSessionById: (sessionId: string) => void;
  addStaffMember: (member: Omit<StaffMember, 'id' | 'createdAt'>) => void;
  toggleStaffActive: (staffId: string) => void;

  // Onboarding
  toggleOnboardingStep: (stepId: string, completed?: boolean) => void;
  dismissOnboardingModal: (dismissed: boolean) => void;

  // Local Demo Reset
  resetDemoData: () => void;

  // Toasts
  toasts: ToastMessage[];
  showToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;
}

const DineStoreContext = createContext<DineStoreContextValue | undefined>(undefined);

export const DineStoreProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [dataSourceMode, setDataSourceMode] = useState<DataSourceMode>(() =>
    isSupabaseConfigured ? 'supabase' : 'demo'
  );
  const [dbConnectionWarning, setDbConnectionWarning] = useState<string | null>(() =>
    isSupabaseConfigured
      ? null
      : 'Supabase credentials (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY) are not configured. Running in local single-browser fallback mode.'
  );
  const [isSyncing, setIsSyncing] = useState(false);

  const [store, setStore] = useState<SpiceGardenStoreData>(() =>
    isSupabaseConfigured ? createInitialSpiceGardenData() : storageRepository.loadStore()
  );
  const [cart, setCart] = useState<CartItem[]>(() => storageRepository.loadCart());
  // Owner session is restored exclusively from Supabase Auth (never localStorage)
  const [adminSession, setAdminSession] = useState<AdminSession | null>(null);
  const [ownerAuthReady, setOwnerAuthReady] = useState<boolean>(() => !isSupabaseConfigured);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const hash = window.location.hash || '';
    return /type=recovery/i.test(hash);
  });
  const [passwordRecoveryError, setPasswordRecoveryError] = useState<string | null>(null);
  const [ownerRegistered, setOwnerRegistered] = useState<boolean>(false);
  const [ownerStatusLoading, setOwnerStatusLoading] = useState<boolean>(() => isSupabaseConfigured);
  const [ownerStatusError, setOwnerStatusError] = useState<string | null>(null);
  // Staff terminal sessions are held strictly in memory and verified server-side (never localStorage)
  const [kitchenSession, setKitchenSession] = useState<RoleTerminalSession | null>(null);
  const [counterSession, setCounterSession] = useState<RoleTerminalSession | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<SyncConnectionStatus>(() =>
    realtimeManager.getStatus()
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const activeScopesRef = useRef<Set<RealtimeScope>>(new Set());
  const trackedOrderCodeRef = useRef<string | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const didInitialMountSyncRef = useRef(false);

  const isLiveSupabase = dataSourceMode === 'supabase' && isSupabaseConfigured;

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const refreshOwnerRegistrationStatus = useCallback(async (): Promise<boolean> => {
    if (!isSupabaseConfigured) {
      setOwnerRegistered(false);
      setOwnerStatusError(
        'Supabase credentials (VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY) are not configured.'
      );
      setOwnerStatusLoading(false);
      return false;
    }

    setOwnerStatusLoading(true);
    setOwnerStatusError(null);
    try {
      const status = await supabaseDataService.getOwnerRegistrationStatus();
      setOwnerRegistered(status.registered);
      return status.registered;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Unable to verify Owner registration status with Supabase.';
      setOwnerStatusError(msg);
      return false;
    } finally {
      setOwnerStatusLoading(false);
    }
  }, []);

  const getActiveTerminalToken = useCallback(
    (roleHint?: string): string | undefined => {
      if (roleHint === 'kitchen') return kitchenSession?.terminalToken;
      if (roleHint === 'counter') return counterSession?.terminalToken;
      return counterSession?.terminalToken || kitchenSession?.terminalToken;
    },
    [kitchenSession, counterSession]
  );

  const refreshFromDatabase = useCallback(
    async (scopeOverride?: RealtimeScope) => {
      if (!isSupabaseConfigured) {
        setStore(storageRepository.loadStore());
        return;
      }

      setIsSyncing(true);
      try {
        const hasAdminAuth = Boolean(adminSession?.authProvider === 'supabase');
        const activeScopes = scopeOverride ? new Set([scopeOverride]) : activeScopesRef.current;

        let tokenForSnapshot: string | undefined;
        if (activeScopes.has('kitchen') && kitchenSession?.terminalToken) {
          tokenForSnapshot = kitchenSession.terminalToken;
        } else if (activeScopes.has('counter') && counterSession?.terminalToken) {
          tokenForSnapshot = counterSession.terminalToken;
        } else if (!hasAdminAuth) {
          tokenForSnapshot = counterSession?.terminalToken || kitchenSession?.terminalToken;
        }

        if (hasAdminAuth || tokenForSnapshot) {
          try {
            const snapshot = await supabaseDataService.fetchStaffWorkspaceSnapshot(
              hasAdminAuth ? undefined : tokenForSnapshot
            );
            setStore((prev) => ({
              ...prev,
              ...snapshot,
            }));
            setDataSourceMode('supabase');
            setDbConnectionWarning(null);
            return;
          } catch (staffErr) {
            const errMsg = staffErr instanceof Error ? staffErr.message : '';
            if (!hasAdminAuth && /unauthorized|revoked|expired/i.test(errMsg)) {
              if (tokenForSnapshot && tokenForSnapshot === kitchenSession?.terminalToken) {
                setKitchenSession(null);
                showToast({
                  type: 'error',
                  title: 'Kitchen session ended',
                  description: 'PIN was changed, access was disabled, or session expired. Please sign in again.',
                });
              }
              if (tokenForSnapshot && tokenForSnapshot === counterSession?.terminalToken) {
                setCounterSession(null);
                showToast({
                  type: 'error',
                  title: 'Counter session ended',
                  description: 'PIN was changed, access was disabled, or session expired. Please sign in again.',
                });
              }
            } else {
              console.warn('Staff snapshot failed, falling back to public menu bundle:', staffErr);
            }
          }
        }

        const publicBundle = await supabaseDataService.fetchPublicMenuBundle();
        setStore((prev) => ({
          ...prev,
          ...publicBundle,
        }));
        setDataSourceMode('supabase');
        setDbConnectionWarning(null);

        if (trackedOrderCodeRef.current) {
          const tracked = await supabaseDataService.fetchPublicOrderTracking(
            trackedOrderCodeRef.current
          );
          if (tracked) {
            setStore((prev) => {
              const otherOrders = prev.orders.filter((o) => o.id !== tracked.order.id);
              const otherAssign = prev.kitchenAssignments.filter(
                (a) => a.orderId !== tracked.order.id
              );
              return {
                ...prev,
                orders: [tracked.order, ...otherOrders],
                kitchenAssignments: [...tracked.assignments, ...otherAssign],
              };
            });
          }
        }
      } catch (err) {
        const rawMsg = err instanceof Error ? err.message : 'connection error';
        const isSchemaPending = rawMsg.startsWith('SCHEMA_NOT_READY:');
        console.warn(
          isSchemaPending
            ? 'Supabase connected, waiting for SQL migration — running in local fallback mode.'
            : 'Supabase unreachable — running in local fallback mode:',
          rawMsg
        );
        setDataSourceMode('demo');
        setDbConnectionWarning(
          isSchemaPending
            ? rawMsg.replace('SCHEMA_NOT_READY:', '').trim()
            : `Unable to reach Supabase database (${rawMsg}). Running in local single-browser fallback mode.`
        );
        setStore(storageRepository.loadStore());
      } finally {
        setIsSyncing(false);
      }
    },
    [adminSession, kitchenSession, counterSession]
  );

  const scheduleRealtimeRefresh = useCallback(() => {
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
    }
    syncTimerRef.current = window.setTimeout(() => {
      syncTimerRef.current = null;
      void refreshFromDatabase();
    }, 180);
  }, [refreshFromDatabase]);

  // Initial Supabase Auth session restore + PASSWORD_RECOVERY listener + initial DB load
  useEffect(() => {
    let mounted = true;
    // Purge any legacy localStorage staff session tokens or pin vaults on startup
    storageRepository.clearLegacyStaffStorage();

    const unsubStatus = realtimeManager.onStatusChange((status) => {
      if (mounted) setConnectionStatus(status);
    });

    const unsubReconnect = realtimeManager.onReconnect(() => {
      if (mounted && isSupabaseConfigured) {
        void refreshFromDatabase();
      }
    });

    if (!isSupabaseConfigured) {
      const syncFromStorage = () => {
        setStore(storageRepository.loadStore());
        setCart(storageRepository.loadCart());
      };
      const unsubCrossTab = storageRepository.subscribeToCrossTabUpdates(syncFromStorage);
      return () => {
        mounted = false;
        unsubStatus();
        unsubReconnect();
        unsubCrossTab();
      };
    }

    const client = getSupabaseClient();

    // Detect expired or invalid Supabase recovery link parameters in URL hash/query without logging tokens
    if (typeof window !== 'undefined') {
      const hashStr = window.location.hash.startsWith('#')
        ? window.location.hash.slice(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(hashStr);
      const searchParams = new URLSearchParams(window.location.search);
      const urlErr = hashParams.get('error') || searchParams.get('error');
      const urlErrCode = hashParams.get('error_code') || searchParams.get('error_code');
      const urlErrDesc =
        hashParams.get('error_description') || searchParams.get('error_description');

      if (urlErr || urlErrCode) {
        const isExpired =
          urlErrCode === 'otp_expired' || /expired|invalid/i.test(urlErrDesc || '');
        setPasswordRecoveryError(
          isExpired
            ? 'This password reset link is invalid or has expired. Please request a new recovery email.'
            : urlErrDesc || 'Unable to verify your password reset link. Please request a new one.'
        );
        setPasswordRecoveryMode(false);
      } else if (
        /type=recovery/i.test(hashStr) ||
        (window.location.pathname === '/admin/reset-password' && searchParams.has('code'))
      ) {
        setPasswordRecoveryMode(true);
      }
    }

    void (async () => {
      try {
        const [restored] = await Promise.all([
          supabaseDataService.restoreOwnerSession(),
          refreshOwnerRegistrationStatus(),
        ]);
        if (mounted && restored) {
          setAdminSession(restored);
          setOwnerRegistered(true);
        }
      } finally {
        if (mounted) {
          setOwnerAuthReady(true);
        }
      }
      if (mounted) {
        await refreshFromDatabase();
      }
    })();

    const authSub = client?.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        if (mounted) {
          setPasswordRecoveryError(null);
          setPasswordRecoveryMode(true);
          setOwnerAuthReady(true);
        }
        return;
      }
      if (event === 'SIGNED_OUT' || !session) {
        if (mounted) {
          setAdminSession((prev) => (prev?.authProvider === 'supabase' ? null : prev));
        }
      } else {
        // If user landed on /admin/reset-password via PKCE code exchange, enter recovery mode
        if (
          mounted &&
          typeof window !== 'undefined' &&
          window.location.pathname === '/admin/reset-password'
        ) {
          setPasswordRecoveryError(null);
          setPasswordRecoveryMode(true);
        }
        void supabaseDataService.restoreOwnerSession().then((restored) => {
          if (mounted && restored) {
            setAdminSession(restored);
            setOwnerRegistered(true);
          }
        });
      }
    });

    return () => {
      mounted = false;
      unsubStatus();
      unsubReconnect();
      authSub?.data.subscription.unsubscribe();
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    if (!didInitialMountSyncRef.current) {
      didInitialMountSyncRef.current = true;
      return;
    }
    void refreshFromDatabase();
  }, [
    adminSession?.authUserId,
    kitchenSession?.terminalToken,
    counterSession?.terminalToken,
    refreshFromDatabase,
  ]);

  // Periodically verify active in-memory Kitchen & Counter sessions with the server so
  // Owner PIN changes, resets, access disable, or session revocations kick out live terminals.
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    if (!kitchenSession?.terminalToken && !counterSession?.terminalToken) return;

    let cancelled = false;
    const validateActiveTerminals = async () => {
      if (kitchenSession?.terminalToken) {
        const res = await supabaseDataService.validateStaffSession(
          'kitchen',
          kitchenSession.terminalToken
        );
        if (!cancelled && !res.ok) {
          setKitchenSession(null);
          showToast({
            type: 'error',
            title: 'Kitchen session ended',
            description:
              res.error || 'Kitchen PIN changed or access was disabled by the Owner. Sign in again.',
          });
        }
      }
      if (counterSession?.terminalToken) {
        const res = await supabaseDataService.validateStaffSession(
          'counter',
          counterSession.terminalToken
        );
        if (!cancelled && !res.ok) {
          setCounterSession(null);
          showToast({
            type: 'error',
            title: 'Counter session ended',
            description:
              res.error || 'Counter PIN changed or access was disabled by the Owner. Sign in again.',
          });
        }
      }
    };

    const timer = window.setInterval(() => {
      void validateActiveTerminals();
    }, 25000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [kitchenSession?.terminalToken, counterSession?.terminalToken, showToast]);

  useEffect(() => {
    if (dataSourceMode !== 'demo') return;
    const syncFromStorage = () => {
      setStore(storageRepository.loadStore());
      setCart(storageRepository.loadCart());
    };
    return storageRepository.subscribeToCrossTabUpdates(syncFromStorage);
  }, [dataSourceMode]);

  const registerRealtimeScope = useCallback(
    (scope: RealtimeScope, orderCodeFilter?: string): (() => void) => {
      activeScopesRef.current.add(scope);
      if (scope === 'order_tracking' && orderCodeFilter) {
        trackedOrderCodeRef.current = orderCodeFilter;
      }

      if (!isLiveSupabase || !store.config.id || store.config.id === SPICE_GARDEN_ID) {
        return () => {
          activeScopesRef.current.delete(scope);
          if (scope === 'order_tracking') trackedOrderCodeRef.current = null;
        };
      }

      const unsub = realtimeManager.subscribeScope(
        scope,
        store.config.id,
        () => {
          scheduleRealtimeRefresh();
        },
        orderCodeFilter
      );

      return () => {
        activeScopesRef.current.delete(scope);
        if (scope === 'order_tracking') trackedOrderCodeRef.current = null;
        unsub();
      };
    },
    [isLiveSupabase, store.config.id, scheduleRealtimeRefresh]
  );

  const mutateStore = useCallback(
    (updater: (prev: SpiceGardenStoreData) => SpiceGardenStoreData) => {
      setStore((prev) => {
        const next = updater(prev);
        if (dataSourceMode === 'demo') {
          storageRepository.saveStore(next);
        }
        return next;
      });
    },
    [dataSourceMode]
  );

  const mutateCart = useCallback((updater: (prev: CartItem[]) => CartItem[]) => {
    setCart((prev) => {
      const next = updater(prev);
      storageRepository.saveCart(next);
      return next;
    });
  }, []);

  const actorLabel = adminSession ? `${adminSession.displayName} (Owner)` : 'Guest';
  const actorRole = adminSession ? 'OWNER' : 'GUEST';

  const fetchPublicOrderById = useCallback(
    async (orderCode: string): Promise<OrderRecord | undefined> => {
      const trimmed = orderCode.trim();
      if (!trimmed) return undefined;

      if (isLiveSupabase) {
        const tracked = await supabaseDataService.fetchPublicOrderTracking(trimmed);
        if (tracked) {
          setStore((prev) => {
            const otherOrders = prev.orders.filter((o) => o.id !== tracked.order.id);
            const otherAssign = prev.kitchenAssignments.filter(
              (a) => a.orderId !== tracked.order.id
            );
            return {
              ...prev,
              orders: [tracked.order, ...otherOrders],
              kitchenAssignments: [...tracked.assignments, ...otherAssign],
            };
          });
          return tracked.order;
        }
        return undefined;
      }

      return store.orders.find((o) => o.id.toLowerCase() === trimmed.toLowerCase());
    },
    [isLiveSupabase, store.orders]
  );

  const fetchPublicSessionBill = useCallback(
    async (sessionId: string): Promise<void> => {
      if (!isLiveSupabase || !sessionId) return;
      const result = await supabaseDataService.fetchPublicSessionBill(sessionId);
      if (!result) return;
      setStore((prev) => {
        const otherSessions = prev.tableSessions.filter((s) => s.id !== result.session.id);
        const otherBills = prev.bills.filter((b) => b.id !== result.bill.id);
        const incomingOrderIds = new Set(result.orders.map((o) => o.id));
        const otherOrders = prev.orders.filter((o) => !incomingOrderIds.has(o.id));
        return {
          ...prev,
          tableSessions: [result.session, ...otherSessions],
          bills: [result.bill, ...otherBills],
          orders: [...result.orders, ...otherOrders],
        };
      });
    },
    [isLiveSupabase]
  );

  const uploadImageAsset = useCallback(
    async (file: File, folder: 'dishes' | 'branding' = 'dishes', maxWidth = 720) => {
      return supabaseDataService.uploadFoodImage(file, folder, maxWidth);
    },
    []
  );

  // Cart Actions
  const addToCart = useCallback(
    (dishId: string) => {
      const dish = store.menuItems.find((m) => m.id === dishId);
      if (!dish || !dish.available) {
        showToast({
          type: 'error',
          title: 'Item unavailable',
          description: 'This dish is currently marked out of stock by the kitchen.',
        });
        return;
      }
      mutateCart((items) => {
        const existing = items.find((i) => i.dishId === dishId);
        if (existing) {
          return items.map((i) => (i.dishId === dishId ? { ...i, quantity: i.quantity + 1 } : i));
        }
        return [...items, { dishId, quantity: 1 }];
      });
      showToast({
        type: 'success',
        title: `Added ${dish.name}`,
        description: 'Cart total updated.',
      });
    },
    [store.menuItems, mutateCart, showToast]
  );

  const updateCartQuantity = useCallback(
    (dishId: string, quantity: number) => {
      mutateCart((items) => {
        if (quantity <= 0) return items.filter((i) => i.dishId !== dishId);
        return items.map((i) => (i.dishId === dishId ? { ...i, quantity } : i));
      });
    },
    [mutateCart]
  );

  const removeFromCart = useCallback(
    (dishId: string) => {
      mutateCart((items) => items.filter((i) => i.dishId !== dishId));
    },
    [mutateCart]
  );

  const clearCart = useCallback(() => {
    mutateCart(() => []);
  }, [mutateCart]);

  // Table Sessions
  const getOpenSessionsForTable = useCallback(
    (tableCode: string) => {
      const norm = normalizeTableCode(tableCode);
      if (!norm) return [];
      return store.tableSessions.filter(
        (s) => normalizeTableCode(s.tableCode) === norm && s.status !== 'closed'
      );
    },
    [store.tableSessions]
  );

  const getSessionById = useCallback(
    (sessionId?: string) =>
      sessionId ? store.tableSessions.find((s) => s.id === sessionId) : undefined,
    [store.tableSessions]
  );

  const getBillForSession = useCallback(
    (sessionId?: string) =>
      sessionId ? store.bills.find((b) => b.sessionId === sessionId) : undefined,
    [store.bills]
  );

  const openTableSession = useCallback(
    async (params: {
      tableCode: string;
      guestName?: string;
      guestPhone?: string;
      forceNew?: boolean;
    }): Promise<{ session: TableSession; bill: BillRecord }> => {
      if (isLiveSupabase) {
        const result = await supabaseDataService.openOrJoinTableSession(params);
        setStore((prev) => ({
          ...prev,
          tableSessions: [
            result.session,
            ...prev.tableSessions.filter((s) => s.id !== result.session.id),
          ],
          bills: [result.bill, ...prev.bills.filter((b) => b.id !== result.bill.id)],
        }));
        return result;
      }

      const normalized = normalizeTableCode(params.tableCode) || 'T01';
      if (!params.forceNew) {
        const existing = store.tableSessions.find(
          (s) => normalizeTableCode(s.tableCode) === normalized && s.status !== 'closed'
        );
        if (existing) {
          const existingBill = store.bills.find((b) => b.sessionId === existing.id);
          if (existingBill) return { session: existing, bill: existingBill };
        }
      }

      const now = new Date().toISOString();
      const sessionId = `ses_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const billId = `bill_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      const session: TableSession = {
        id: sessionId,
        sessionCode: generateSessionCode(normalized),
        tableCode: normalized,
        guestName: params.guestName?.trim() || undefined,
        guestPhone: params.guestPhone?.trim() || undefined,
        status: 'open',
        openedAt: now,
        billId,
      };

      const bill: BillRecord = {
        id: billId,
        billNumber: generateBillNumber(),
        sessionId,
        tableCode: normalized,
        orderIds: [],
        subtotal: 0,
        gstPercent: store.config.gstPercent,
        gstAmount: 0,
        serviceChargePercent: store.config.serviceChargePercent,
        serviceChargeAmount: 0,
        grandTotal: 0,
        amountPaid: 0,
        balanceDue: 0,
        status: 'open',
        paymentStatus: 'UNPAID',
        createdAt: now,
        updatedAt: now,
      };

      mutateStore((prev) => ({
        ...prev,
        tableSessions: [session, ...prev.tableSessions],
        bills: [bill, ...prev.bills],
        activity: [
          {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'table_session_updated' as const,
            timestamp: now,
            summary: `Opened dining session ${session.sessionCode} for ${normalized}`,
            actor: params.guestName?.trim() || 'Guest QR Scan',
          },
          ...prev.activity,
        ].slice(0, 80),
      }));

      return { session, bill };
    },
    [
      isLiveSupabase,
      store.tableSessions,
      store.bills,
      store.config.gstPercent,
      store.config.serviceChargePercent,
      mutateStore,
    ]
  );

  const closeTableSessionById = useCallback(
    (sessionId: string, actorName = actorLabel, role = actorRole) => {
      if (isLiveSupabase) {
        const bill = store.bills.find((b) => b.sessionId === sessionId);
        if (bill) {
          void supabaseDataService
            .closeBillAndSession(bill.id, getActiveTerminalToken(role.toLowerCase()))
            .then(() => {
              void refreshFromDatabase();
              showToast({
                type: 'info',
                title: 'Table session closed',
                description: 'Next QR scan on this table will start a fresh session.',
              });
            })
            .catch((err) => {
              showToast({
                type: 'error',
                title: 'Unable to close session',
                description: err instanceof Error ? err.message : 'Check remaining balance first.',
              });
            });
          return;
        }
      }

      const now = new Date().toISOString();
      mutateStore((prev) => {
        const target = prev.tableSessions.find((s) => s.id === sessionId);
        if (!target || target.status === 'closed') return prev;
        return {
          ...prev,
          tableSessions: prev.tableSessions.map((s) =>
            s.id === sessionId
              ? { ...s, status: 'closed', closedAt: now, closedBy: actorName }
              : s
          ),
          bills: prev.bills.map((b) =>
            b.sessionId === sessionId
              ? {
                  ...b,
                  status: 'closed',
                  paymentStatus: b.balanceDue <= 0 ? 'PAID' : b.paymentStatus,
                  closedAt: now,
                  closedBy: actorName,
                  updatedAt: now,
                }
              : b
          ),
          auditLogs: [
            createAuditEntry({
              action: 'table_session_closed',
              entityType: 'session',
              entityId: sessionId,
              actorName,
              actorRole: role,
              summary: `Closed table session ${target.sessionCode} (${target.tableCode})`,
            }),
            ...prev.auditLogs,
          ].slice(0, 200),
        };
      });
      showToast({
        type: 'info',
        title: 'Table session closed',
        description: 'Next QR scan on this table will start a fresh session.',
      });
    },
    [
      isLiveSupabase,
      store.bills,
      actorLabel,
      actorRole,
      getActiveTerminalToken,
      refreshFromDatabase,
      mutateStore,
      showToast,
    ]
  );

  // Orders (Pay at Counter + WhatsApp)
  const getOrderById = useCallback(
    (orderId: string) =>
      store.orders.find((o) => o.id.toLowerCase() === orderId.trim().toLowerCase()),
    [store.orders]
  );

  const createDineInOrder = useCallback(
    async (params: {
      customerName: string;
      customerPhone: string;
      tableNumber: string;
      specialInstructions: string;
      items: OrderSnapshotItem[];
      totalAmount: number;
      sessionId?: string;
      idempotencyKey?: string;
    }): Promise<{ order: OrderRecord; session: TableSession; bill: BillRecord }> => {
      const idemKey =
        params.idempotencyKey || `ord_dine_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      if (isLiveSupabase) {
        const result = await supabaseDataService.placeCustomerOrder({
          tableCode: params.tableNumber,
          customerName: params.customerName,
          customerPhone: params.customerPhone,
          specialInstructions: params.specialInstructions,
          checkoutChannel: 'dine_in',
          items: params.items,
          idempotencyKey: idemKey,
          sessionId: params.sessionId,
        });
        setStore((prev) => ({
          ...prev,
          orders: [result.order, ...prev.orders.filter((o) => o.id !== result.order.id)],
          tableSessions: [
            result.session,
            ...prev.tableSessions.filter((s) => s.id !== result.session.id),
          ],
          bills: [result.bill, ...prev.bills.filter((b) => b.id !== result.bill.id)],
        }));
        mutateCart(() => []);
        return { order: result.order, session: result.session, bill: result.bill };
      }

      const existingDup = store.orders.find((o) => o.idempotencyKey === idemKey);
      if (existingDup) {
        const existingSession = store.tableSessions.find((s) => s.id === existingDup.sessionId)!;
        const existingBill = store.bills.find((b) => b.id === existingDup.billId)!;
        return { order: existingDup, session: existingSession, bill: existingBill };
      }

      for (const item of params.items) {
        const dish = store.menuItems.find((m) => m.id === item.dishId);
        if (dish && !dish.available) {
          throw new Error(
            `"${dish.name}" was just marked out of stock. Please remove it from cart.`
          );
        }
      }

      const now = new Date().toISOString();
      const orderId = generateOrderId();
      const normalizedTable = normalizeTableCode(params.tableNumber) || params.tableNumber.trim();

      let createdOrder!: OrderRecord;
      let resolvedSession!: TableSession;
      let resolvedBill!: BillRecord;

      mutateStore((prev) => {
        const { session, bill, isNewSession } = resolveOrCreateLocalSessionAndBill(
          prev,
          normalizedTable,
          params.customerName,
          params.customerPhone,
          params.sessionId
        );

        const enrichedItems = params.items.map((item) => {
          const dish = prev.menuItems.find((m) => m.id === item.dishId);
          const station = prev.kitchenStations.find((st) => st.id === dish?.stationId);
          return {
            ...item,
            stationId: dish?.stationId || 'st_main_kitchen',
            stationName: station?.name || 'Main Kitchen',
          };
        });

        const order: OrderRecord = {
          id: orderId,
          idempotencyKey: idemKey,
          sessionId: session.id,
          billId: bill.id,
          customerName: params.customerName.trim(),
          customerPhone: params.customerPhone.trim(),
          tableNumber: normalizedTable,
          specialInstructions: params.specialInstructions.trim(),
          items: enrichedItems,
          totalAmount: params.totalAmount,
          checkoutChannel: 'dine_in',
          paymentMethod: 'Pay at Counter',
          paymentStatus: 'UNPAID',
          orderStatus: 'NEW',
          createdAt: now,
          updatedAt: now,
          statusHistory: [
            {
              status: 'NEW',
              timestamp: now,
              updatedBy: `Guest (${params.customerName.trim()})`,
              updatedByRole: 'CUSTOMER',
              note: `Added to table session ${session.sessionCode}. Pay at restaurant counter after meal.`,
            },
          ],
        };

        const assignments = buildStationAssignments(
          orderId,
          enrichedItems,
          prev.menuItems,
          prev.kitchenStations,
          now
        );

        const nextOrders = [order, ...prev.orders];
        const nextSessions = isNewSession
          ? [session, ...prev.tableSessions]
          : prev.tableSessions.map((s) => (s.id === session.id ? session : s));

        const updatedBill = recalculateBill(bill, nextOrders, prev.payments, prev.config);
        const nextBills = isNewSession
          ? [updatedBill, ...prev.bills]
          : prev.bills.map((b) => (b.id === updatedBill.id ? updatedBill : b));

        createdOrder = order;
        resolvedSession = session;
        resolvedBill = updatedBill;

        return {
          ...prev,
          tableSessions: nextSessions,
          bills: nextBills,
          orders: nextOrders,
          kitchenAssignments: [...assignments, ...prev.kitchenAssignments],
          activity: [
            {
              id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: 'order_created_dine_in' as const,
              timestamp: now,
              summary: `New order ${orderId} (${normalizedTable} · ${order.customerName}) placed — added to ${updatedBill.billNumber} (UNPAID)`,
              actor: order.customerName,
              orderId,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });

      mutateCart(() => []);
      return { order: createdOrder, session: resolvedSession, bill: resolvedBill };
    },
    [
      isLiveSupabase,
      store.orders,
      store.tableSessions,
      store.bills,
      store.menuItems,
      mutateStore,
      mutateCart,
    ]
  );

  const createWhatsAppOrder = useCallback(
    async (params: {
      orderId: string;
      customerName: string;
      customerPhone: string;
      tableNumber: string;
      specialInstructions: string;
      items: OrderSnapshotItem[];
      totalAmount: number;
      sessionId?: string;
      idempotencyKey?: string;
    }): Promise<OrderRecord> => {
      const idemKey = params.idempotencyKey || `ord_wa_${params.orderId}_${Date.now()}`;

      if (isLiveSupabase) {
        const result = await supabaseDataService.placeCustomerOrder({
          tableCode: params.tableNumber,
          customerName: params.customerName,
          customerPhone: params.customerPhone,
          specialInstructions: params.specialInstructions,
          checkoutChannel: 'whatsapp',
          items: params.items,
          idempotencyKey: idemKey,
          sessionId: params.sessionId,
          orderCodeHint: params.orderId,
        });
        setStore((prev) => ({
          ...prev,
          orders: [result.order, ...prev.orders.filter((o) => o.id !== result.order.id)],
          tableSessions: [
            result.session,
            ...prev.tableSessions.filter((s) => s.id !== result.session.id),
          ],
          bills: [result.bill, ...prev.bills.filter((b) => b.id !== result.bill.id)],
        }));
        return result.order;
      }

      const existingDup = store.orders.find((o) => o.idempotencyKey === idemKey);
      if (existingDup) return existingDup;

      const now = new Date().toISOString();
      const normalizedTable = normalizeTableCode(params.tableNumber) || params.tableNumber.trim();
      let createdOrder!: OrderRecord;

      mutateStore((prev) => {
        const { session, bill, isNewSession } = resolveOrCreateLocalSessionAndBill(
          prev,
          normalizedTable,
          params.customerName,
          params.customerPhone,
          params.sessionId
        );

        const enrichedItems = params.items.map((item) => {
          const dish = prev.menuItems.find((m) => m.id === item.dishId);
          const station = prev.kitchenStations.find((st) => st.id === dish?.stationId);
          return {
            ...item,
            stationId: dish?.stationId || 'st_main_kitchen',
            stationName: station?.name || 'Main Kitchen',
          };
        });

        const order: OrderRecord = {
          id: params.orderId,
          idempotencyKey: idemKey,
          sessionId: session.id,
          billId: bill.id,
          customerName: params.customerName.trim(),
          customerPhone: params.customerPhone.trim(),
          tableNumber: normalizedTable,
          specialInstructions: params.specialInstructions.trim(),
          items: enrichedItems,
          totalAmount: params.totalAmount,
          checkoutChannel: 'whatsapp',
          paymentMethod: 'WhatsApp (Pay at Counter)',
          paymentStatus: 'UNPAID',
          orderStatus: 'NEW',
          createdAt: now,
          updatedAt: now,
          whatsappHandoffOnly: true,
          statusHistory: [
            {
              status: 'NEW',
              timestamp: now,
              updatedBy: `Guest (${params.customerName.trim()})`,
              updatedByRole: 'CUSTOMER',
              note: 'WhatsApp order message generated. Pay at restaurant counter after meal.',
            },
          ],
        };

        const assignments = buildStationAssignments(
          params.orderId,
          enrichedItems,
          prev.menuItems,
          prev.kitchenStations,
          now
        );

        const nextOrders = [order, ...prev.orders];
        const nextSessions = isNewSession
          ? [session, ...prev.tableSessions]
          : prev.tableSessions.map((s) => (s.id === session.id ? session : s));

        const updatedBill = recalculateBill(bill, nextOrders, prev.payments, prev.config);
        const nextBills = isNewSession
          ? [updatedBill, ...prev.bills]
          : prev.bills.map((b) => (b.id === updatedBill.id ? updatedBill : b));

        createdOrder = order;

        return {
          ...prev,
          tableSessions: nextSessions,
          bills: nextBills,
          orders: nextOrders,
          kitchenAssignments: [...assignments, ...prev.kitchenAssignments],
          activity: [
            {
              id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: 'whatsapp_checkout_initiated' as const,
              timestamp: now,
              summary: `WhatsApp order ${params.orderId} (${normalizedTable} · ${order.customerName}) created — UNPAID`,
              actor: order.customerName,
              orderId: params.orderId,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });

      return createdOrder;
    },
    [isLiveSupabase, store.orders, mutateStore]
  );

  const updateOrderStatus = useCallback(
    (
      orderId: string,
      nextStatus: OrderStatus,
      note?: string,
      actorOverride?: { name: string; role: string }
    ) => {
      if (isLiveSupabase) {
        const token = getActiveTerminalToken(actorOverride?.role?.toLowerCase());
        void supabaseDataService
          .updateOrderStatus(orderId, nextStatus, note, token)
          .then(() => {
            void refreshFromDatabase();
            showToast({
              type: 'success',
              title: `Order ${orderId} updated`,
              description: `Status set to ${nextStatus}. Synced via Supabase.`,
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Order update failed',
              description: err instanceof Error ? err.message : 'Unable to update order status.',
            });
          });
        return;
      }

      const now = new Date().toISOString();
      const actor = actorOverride?.name || actorLabel;
      const role = (actorOverride?.role || actorRole).toUpperCase();

      mutateStore((prev) => {
        const target = prev.orders.find((o) => o.id === orderId);
        if (!target) return prev;
        const prevStatus = target.orderStatus;

        const updatedOrders = prev.orders.map((order) => {
          if (order.id !== orderId) return order;
          return {
            ...order,
            orderStatus: nextStatus,
            updatedAt: now,
            acceptedAt: nextStatus === 'ACCEPTED' && !order.acceptedAt ? now : order.acceptedAt,
            readyAt: nextStatus === 'READY' && !order.readyAt ? now : order.readyAt,
            servedAt: nextStatus === 'SERVED' && !order.servedAt ? now : order.servedAt,
            statusNote: note?.trim() ? note.trim() : order.statusNote,
            cancellationReason:
              nextStatus === 'CANCELLED' || nextStatus === 'REJECTED'
                ? note?.trim() || order.cancellationReason
                : order.cancellationReason,
            statusHistory: [
              ...order.statusHistory,
              {
                previousStatus: prevStatus,
                status: nextStatus,
                timestamp: now,
                updatedBy: actor,
                updatedByRole: role,
                note: note?.trim() || undefined,
              },
            ],
          };
        });

        const updatedAssignments = prev.kitchenAssignments.map((a) => {
          if (a.orderId !== orderId) return a;
          if (nextStatus === 'ACCEPTED' && a.status === 'pending') {
            return { ...a, status: 'accepted' as const, updatedBy: actor, updatedAt: now };
          }
          if (nextStatus === 'PREPARING' && (a.status === 'pending' || a.status === 'accepted')) {
            return {
              ...a,
              status: 'preparing' as const,
              startedAt: a.startedAt || now,
              updatedBy: actor,
              updatedAt: now,
            };
          }
          if ((nextStatus === 'READY' || nextStatus === 'SERVED') && a.status !== 'rejected') {
            return {
              ...a,
              status: 'ready' as const,
              readyAt: a.readyAt || now,
              updatedBy: actor,
              updatedAt: now,
            };
          }
          if (nextStatus === 'REJECTED' || nextStatus === 'CANCELLED') {
            return { ...a, status: 'rejected' as const, updatedBy: actor, updatedAt: now };
          }
          return a;
        });

        const updatedBills = target.billId
          ? prev.bills.map((b) =>
              b.id === target.billId
                ? recalculateBill(b, updatedOrders, prev.payments, prev.config)
                : b
            )
          : prev.bills;

        return {
          ...prev,
          orders: updatedOrders,
          kitchenAssignments: updatedAssignments,
          bills: updatedBills,
          auditLogs: [
            createAuditEntry({
              action: 'order_status_changed',
              entityType: 'order',
              entityId: orderId,
              actorName: actor,
              actorRole: role,
              summary: `Order ${orderId}: ${prevStatus} → ${nextStatus}${note ? ` (${note})` : ''}`,
            }),
            ...prev.auditLogs,
          ].slice(0, 200),
          activity: [
            {
              id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: 'order_status_updated' as const,
              timestamp: now,
              summary: `Order ${orderId} status changed to ${nextStatus}`,
              actor,
              orderId,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });

      showToast({
        type: 'success',
        title: `Order ${orderId} updated`,
        description: `Status set to ${nextStatus}.`,
      });
    },
    [
      isLiveSupabase,
      getActiveTerminalToken,
      refreshFromDatabase,
      mutateStore,
      actorLabel,
      actorRole,
      showToast,
    ]
  );

  const cancelOrderWithReason = useCallback(
    async (
      orderId: string,
      reason: string,
      actorOverride?: { name: string; role: string }
    ): Promise<boolean> => {
      const trimmedReason = reason.trim() || 'Cancelled by staff';
      if (isLiveSupabase) {
        try {
          await supabaseDataService.updateOrderStatus(
            orderId,
            'CANCELLED',
            trimmedReason,
            getActiveTerminalToken(actorOverride?.role?.toLowerCase())
          );
          await refreshFromDatabase();
          showToast({ type: 'info', title: `Order ${orderId} cancelled` });
          return true;
        } catch (err) {
          showToast({
            type: 'error',
            title: 'Cannot cancel order',
            description: err instanceof Error ? err.message : 'Unable to cancel order.',
          });
          return false;
        }
      }

      const order = store.orders.find((o) => o.id === orderId);
      if (!order) return false;
      const bill = order.billId ? store.bills.find((b) => b.id === order.billId) : undefined;
      if (bill && bill.status === 'closed') {
        showToast({
          type: 'error',
          title: 'Cannot cancel completed bill order',
          description: `Order ${orderId} belongs to closed bill ${bill.billNumber}.`,
        });
        return false;
      }
      updateOrderStatus(orderId, 'CANCELLED', trimmedReason, actorOverride);
      return true;
    },
    [
      isLiveSupabase,
      getActiveTerminalToken,
      refreshFromDatabase,
      store.orders,
      store.bills,
      updateOrderStatus,
      showToast,
    ]
  );

  const updateOrderInternalNote = useCallback(
    (orderId: string, internalNote: string) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .updateOrderInternalNote(orderId, internalNote.trim())
          .then(() => {
            void refreshFromDatabase();
            showToast({ type: 'success', title: 'Internal note saved' });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Failed to save note',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        orders: prev.orders.map((o) =>
          o.id === orderId
            ? { ...o, internalNote: internalNote.trim(), updatedAt: new Date().toISOString() }
            : o
        ),
      }));
      showToast({
        type: 'success',
        title: 'Internal note saved',
        description: `Updated kitchen note for ${orderId}.`,
      });
    },
    [isLiveSupabase, refreshFromDatabase, mutateStore, showToast]
  );

  // Kitchen Display System (KDS) Actions: NEW -> ACCEPTED -> PREPARING -> READY (+ REJECTED)
  const acceptOrderInKitchen = useCallback(
    (orderId: string, actorName: string) => {
      updateOrderStatus(orderId, 'ACCEPTED', 'Accepted on Kitchen Display System.', {
        name: actorName,
        role: 'KITCHEN',
      });
    },
    [updateOrderStatus]
  );

  const startPreparingInKitchen = useCallback(
    (orderId: string, actorName: string) => {
      updateOrderStatus(
        orderId,
        'PREPARING',
        'Preparation started across assigned kitchen stations.',
        {
          name: actorName,
          role: 'KITCHEN',
        }
      );
    },
    [updateOrderStatus]
  );

  const rejectOrderInKitchen = useCallback(
    (orderId: string, reason: string, actorName: string) => {
      updateOrderStatus(orderId, 'REJECTED', reason.trim() || 'Rejected by kitchen display.', {
        name: actorName,
        role: 'KITCHEN',
      });
    },
    [updateOrderStatus]
  );

  const updateKitchenAssignmentStatus = useCallback(
    (assignmentId: string, nextStatus: KitchenAssignmentStatus, actorName: string) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .updateStationAssignment(assignmentId, nextStatus, getActiveTerminalToken('kitchen'))
          .then(() => void refreshFromDatabase())
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Station update failed',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      const now = new Date().toISOString();
      mutateStore((prev) => {
        const targetAssignment = prev.kitchenAssignments.find((a) => a.id === assignmentId);
        if (!targetAssignment) return prev;

        const updatedAssignments = prev.kitchenAssignments.map((a) =>
          a.id === assignmentId
            ? {
                ...a,
                status: nextStatus,
                startedAt: nextStatus === 'preparing' && !a.startedAt ? now : a.startedAt,
                readyAt: nextStatus === 'ready' ? now : a.readyAt,
                updatedBy: actorName,
                updatedAt: now,
              }
            : a
        );

        const orderAssignments = updatedAssignments.filter(
          (a) => a.orderId === targetAssignment.orderId && a.status !== 'rejected'
        );
        const allStationsReady =
          orderAssignments.length > 0 && orderAssignments.every((a) => a.status === 'ready');
        const anyPreparing = orderAssignments.some(
          (a) => a.status === 'preparing' || a.status === 'ready'
        );

        const parentOrder = prev.orders.find((o) => o.id === targetAssignment.orderId);
        let nextOrderStatus: OrderStatus | null = null;
        let statusNote = '';

        if (parentOrder) {
          if (allStationsReady && parentOrder.orderStatus !== 'READY') {
            nextOrderStatus = 'READY';
            statusNote = 'All kitchen stations marked their items ready.';
          } else if (
            !allStationsReady &&
            anyPreparing &&
            (parentOrder.orderStatus === 'NEW' || parentOrder.orderStatus === 'ACCEPTED')
          ) {
            nextOrderStatus = 'PREPARING';
            statusNote = `${targetAssignment.stationName} started preparing items.`;
          }
        }

        const updatedOrders = nextOrderStatus
          ? prev.orders.map((o) =>
              o.id === targetAssignment.orderId
                ? {
                    ...o,
                    orderStatus: nextOrderStatus!,
                    readyAt: nextOrderStatus === 'READY' ? now : o.readyAt,
                    updatedAt: now,
                    statusHistory: [
                      ...o.statusHistory,
                      {
                        previousStatus: o.orderStatus,
                        status: nextOrderStatus!,
                        timestamp: now,
                        updatedBy: `${actorName} (${targetAssignment.stationName})`,
                        updatedByRole: 'KITCHEN',
                        note: statusNote,
                      },
                    ],
                  }
                : o
            )
          : prev.orders;

        return {
          ...prev,
          kitchenAssignments: updatedAssignments,
          orders: updatedOrders,
          auditLogs: [
            createAuditEntry({
              action: 'station_assignment_updated',
              entityType: 'station',
              entityId: assignmentId,
              actorName,
              actorRole: 'KITCHEN',
              summary: `${targetAssignment.stationName} marked ${targetAssignment.orderId} items as ${nextStatus.toUpperCase()}${allStationsReady ? ' (All stations ready → READY)' : ''}`,
            }),
            ...prev.auditLogs,
          ].slice(0, 200),
          activity: [
            {
              id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: 'kitchen_station_updated' as const,
              timestamp: now,
              summary: `${targetAssignment.stationName} marked ${targetAssignment.orderId} → ${nextStatus.toUpperCase()}${allStationsReady ? ' · Order READY!' : ''}`,
              actor: actorName,
              orderId: targetAssignment.orderId,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });
    },
    [isLiveSupabase, getActiveTerminalToken, refreshFromDatabase, mutateStore, showToast]
  );

  // Kitchen Stations CRUD
  const addKitchenStation = useCallback(
    (data: { name: string; code: string; description: string }) => {
      const trimmedName = data.name.trim();
      if (!trimmedName) return;
      const code = (data.code.trim() || trimmedName.slice(0, 6)).toUpperCase();

      if (isLiveSupabase) {
        void supabaseDataService
          .addKitchenStation(store.config.id, {
            name: trimmedName,
            code,
            description: data.description.trim(),
            sortOrder: store.kitchenStations.length + 1,
          })
          .then(() => {
            void refreshFromDatabase();
            showToast({
              type: 'success',
              title: 'Kitchen station added',
              description: trimmedName,
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Unable to add station',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      const now = new Date().toISOString();
      const station: KitchenStation = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        restaurantId: SPICE_GARDEN_ID,
        name: trimmedName,
        code,
        description: data.description.trim(),
        enabled: true,
        sortOrder: store.kitchenStations.length + 1,
      };
      mutateStore((prev) => ({
        ...prev,
        kitchenStations: [...prev.kitchenStations, station],
        auditLogs: [
          createAuditEntry({
            action: 'station_created',
            entityType: 'station',
            entityId: station.id,
            actorName: actorLabel,
            actorRole,
            summary: `Created kitchen station "${station.name}" (${station.code})`,
          }),
          ...prev.auditLogs,
        ].slice(0, 200),
        activity: [
          {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'kitchen_station_updated' as const,
            timestamp: now,
            summary: `Created kitchen station "${station.name}"`,
            actor: actorLabel,
          },
          ...prev.activity,
        ].slice(0, 80),
      }));
      showToast({ type: 'success', title: 'Kitchen station added', description: station.name });
    },
    [
      isLiveSupabase,
      store.config.id,
      store.kitchenStations.length,
      refreshFromDatabase,
      mutateStore,
      actorLabel,
      actorRole,
      showToast,
    ]
  );

  const updateKitchenStation = useCallback(
    (
      stationId: string,
      patch: Partial<Pick<KitchenStation, 'name' | 'code' | 'description' | 'enabled'>>
    ) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .updateKitchenStation(stationId, patch)
          .then(() => {
            void refreshFromDatabase();
            showToast({ type: 'success', title: 'Kitchen station updated' });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Station update failed',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        kitchenStations: prev.kitchenStations.map((s) =>
          s.id === stationId ? { ...s, ...patch } : s
        ),
      }));
      showToast({ type: 'success', title: 'Kitchen station updated' });
    },
    [isLiveSupabase, refreshFromDatabase, mutateStore, showToast]
  );

  const assignDishToStation = useCallback(
    (dishId: string, stationId: string) => {
      const dish = store.menuItems.find((m) => m.id === dishId);
      const station = store.kitchenStations.find((s) => s.id === stationId);
      if (!dish || !station) return;

      if (isLiveSupabase) {
        void supabaseDataService
          .updateMenuItem(dishId, { stationId })
          .then(() => {
            void refreshFromDatabase();
            showToast({
              type: 'success',
              title: 'Station assigned',
              description: `"${dish.name}" routed to ${station.name}.`,
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Unable to assign station',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) => (m.id === dishId ? { ...m, stationId } : m)),
      }));
      showToast({
        type: 'success',
        title: 'Station assigned',
        description: `"${dish.name}" routed to ${station.name}.`,
      });
    },
    [
      isLiveSupabase,
      store.menuItems,
      store.kitchenStations,
      refreshFromDatabase,
      mutateStore,
      showToast,
    ]
  );

  const toggleDishAvailability = useCallback(
    (dishId: string, available: boolean, actorOverride?: { name: string; role: string }) => {
      const dish = store.menuItems.find((m) => m.id === dishId);
      if (!dish) return;

      if (isLiveSupabase) {
        void supabaseDataService
          .toggleDishAvailability(
            dishId,
            available,
            getActiveTerminalToken(actorOverride?.role?.toLowerCase())
          )
          .then(() => {
            void refreshFromDatabase();
            if (!available) {
              mutateCart((items) => items.filter((i) => i.dishId !== dishId));
            }
            showToast({
              type: available ? 'success' : 'info',
              title: available ? 'Dish restored in stock' : 'Dish marked Out of Stock',
              description: `"${dish.name}" synced live via Supabase.`,
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Stock update failed',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      const actor = actorOverride?.name || actorLabel;
      const role = (actorOverride?.role || actorRole).toUpperCase();
      const now = new Date().toISOString();

      mutateStore((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) => (m.id === dishId ? { ...m, available } : m)),
        auditLogs: [
          createAuditEntry({
            action: available ? 'dish_restored_in_stock' : 'dish_marked_out_of_stock',
            entityType: 'menu',
            entityId: dishId,
            actorName: actor,
            actorRole: role,
            summary: `Marked "${dish.name}" as ${available ? 'Available (In Stock)' : 'Out of Stock'}`,
          }),
          ...prev.auditLogs,
        ].slice(0, 200),
        activity: [
          {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'menu_item_updated' as const,
            timestamp: now,
            summary: `${dish.name} marked ${available ? 'In Stock' : 'Out of Stock'} by ${actor}`,
            actor,
          },
          ...prev.activity,
        ].slice(0, 80),
      }));

      if (!available) {
        mutateCart((items) => items.filter((i) => i.dishId !== dishId));
      }

      showToast({
        type: available ? 'success' : 'info',
        title: available ? 'Dish restored in stock' : 'Dish marked Out of Stock',
        description: `"${dish.name}" updated across menu and staff screens.`,
      });
    },
    [
      isLiveSupabase,
      store.menuItems,
      getActiveTerminalToken,
      refreshFromDatabase,
      mutateStore,
      mutateCart,
      actorLabel,
      actorRole,
      showToast,
    ]
  );

  // Counter Billing & Payment Collection (Strictly Cash, UPI, Card + Mandatory Staff Confirmation)
  const recordBillPayment = useCallback(
    async (params: {
      billId: string;
      amount: number;
      method: BillPaymentMethod;
      manuallyConfirmed: boolean;
      note?: string;
      recordedBy?: string;
      recordedRole?: string;
      idempotencyKey?: string;
    }): Promise<PaymentRecord | null> => {
      if (!params.manuallyConfirmed) {
        showToast({
          type: 'error',
          title: 'Confirmation required',
          description: 'Please confirm that payment was received at the counter before recording.',
        });
        return null;
      }

      const amount = roundMoney(params.amount);
      if (!Number.isFinite(amount) || amount <= 0) {
        showToast({ type: 'error', title: 'Invalid payment amount' });
        return null;
      }

      const idemKey =
        params.idempotencyKey ||
        `pay_${params.billId}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      if (isLiveSupabase) {
        try {
          const payment = await supabaseDataService.recordBillPayment({
            billId: params.billId,
            amount,
            method: params.method,
            manuallyConfirmed: true,
            note: params.note,
            idempotencyKey: idemKey,
            terminalToken: getActiveTerminalToken(params.recordedRole?.toLowerCase()),
          });
          await refreshFromDatabase();
          showToast({
            type: 'success',
            title: `Recorded ${params.method} payment`,
            description: `₹${amount} manually confirmed and saved in Supabase.`,
          });
          return payment;
        } catch (err) {
          showToast({
            type: 'error',
            title: 'Payment failed',
            description: err instanceof Error ? err.message : 'Unable to record payment.',
          });
          return null;
        }
      }

      const dupPay = store.payments.find((p) => p.idempotencyKey === idemKey);
      if (dupPay) return dupPay;

      const targetBill = store.bills.find((b) => b.id === params.billId);
      if (!targetBill) return null;
      if (targetBill.status === 'closed') {
        showToast({ type: 'error', title: 'Bill is already closed' });
        return null;
      }
      if (amount > targetBill.balanceDue + 0.01) {
        showToast({
          type: 'error',
          title: 'Amount exceeds outstanding balance',
          description: `Maximum collectible balance is ₹${targetBill.balanceDue}.`,
        });
        return null;
      }

      const now = new Date().toISOString();
      const recordedBy = params.recordedBy || actorLabel;
      const recordedRole = (params.recordedRole || actorRole).toUpperCase();
      const session = store.tableSessions.find((s) => s.id === targetBill.sessionId);
      const firstOrder = store.orders.find((o) => o.billId === targetBill.id);

      const payment: PaymentRecord = {
        id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        idempotencyKey: idemKey,
        transactionId: generatePaymentReference(`POS-${params.method.toUpperCase()}`),
        orderId: firstOrder?.id || targetBill.billNumber,
        billId: targetBill.id,
        sessionId: targetBill.sessionId,
        tableCode: targetBill.tableCode,
        customerName:
          session?.guestName || firstOrder?.customerName || `Table ${targetBill.tableCode}`,
        customerPhone: session?.guestPhone || firstOrder?.customerPhone || 'Walk-in Guest',
        amount,
        paymentMethod: params.method,
        billPaymentMethod: params.method,
        paymentStatus: 'PAID',
        createdAt: now,
        recordedBy,
        manuallyConfirmed: true,
        confirmedByRole: recordedRole,
        note: params.note?.trim() || undefined,
        statusHistory: [
          {
            status: 'PAID',
            timestamp: now,
            updatedBy: recordedBy,
            note: `Manually confirmed ${params.method} payment at counter.${
              params.note?.trim() ? ` ${params.note.trim()}` : ''
            }`,
          },
        ],
      };

      mutateStore((prev) => {
        const nextPayments = [payment, ...prev.payments];
        const nextBills = prev.bills.map((b) =>
          b.id === targetBill.id
            ? recalculateBill(b, prev.orders, nextPayments, prev.config)
            : b
        );
        const refreshedBill = nextBills.find((b) => b.id === targetBill.id)!;
        const nextOrderPayStatus =
          refreshedBill.balanceDue <= 0
            ? ('PAID' as const)
            : refreshedBill.amountPaid > 0
              ? ('PARTIALLY_PAID' as const)
              : ('UNPAID' as const);

        const nextOrders = prev.orders.map((o) =>
          o.billId === targetBill.id
            ? {
                ...o,
                paymentStatus: nextOrderPayStatus,
                paymentMethod: params.method,
                transactionId: payment.transactionId,
                updatedAt: now,
              }
            : o
        );

        return {
          ...prev,
          payments: nextPayments,
          bills: nextBills,
          orders: nextOrders,
          auditLogs: [
            createAuditEntry({
              action: 'bill_payment_recorded',
              entityType: 'payment',
              entityId: payment.id,
              actorName: recordedBy,
              actorRole: recordedRole,
              summary: `Confirmed ${params.method} payment of ₹${amount} on ${targetBill.billNumber} (${targetBill.tableCode})`,
            }),
            ...prev.auditLogs,
          ].slice(0, 200),
          activity: [
            {
              id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: 'payment_recorded' as const,
              timestamp: now,
              summary: `Collected ₹${amount} via ${params.method} for ${targetBill.billNumber} (${targetBill.tableCode})`,
              actor: recordedBy,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });

      showToast({
        type: 'success',
        title: `Recorded ${params.method} payment`,
        description: `₹${amount} manually confirmed on ${targetBill.billNumber}.`,
      });
      return payment;
    },
    [
      isLiveSupabase,
      store.payments,
      store.bills,
      store.tableSessions,
      store.orders,
      getActiveTerminalToken,
      refreshFromDatabase,
      actorLabel,
      actorRole,
      mutateStore,
      showToast,
    ]
  );

  const closeBillAndSession = useCallback(
    async (
      billId: string,
      actorOverride?: { name: string; role: string }
    ): Promise<boolean> => {
      if (isLiveSupabase) {
        try {
          await supabaseDataService.closeBillAndSession(
            billId,
            getActiveTerminalToken(actorOverride?.role?.toLowerCase())
          );
          await refreshFromDatabase();
          showToast({
            type: 'success',
            title: 'Bill & table session closed',
            description: 'Table is now free for the next guests.',
          });
          return true;
        } catch (err) {
          showToast({
            type: 'error',
            title: 'Unable to close bill',
            description: err instanceof Error ? err.message : 'Check remaining balance first.',
          });
          return false;
        }
      }

      const targetBill = store.bills.find((b) => b.id === billId);
      if (!targetBill) return false;
      if (targetBill.balanceDue > 0) {
        showToast({
          type: 'error',
          title: 'Outstanding balance remaining',
          description: `Collect remaining ₹${targetBill.balanceDue} before closing ${targetBill.billNumber}.`,
        });
        return false;
      }

      const now = new Date().toISOString();
      const actor = actorOverride?.name || actorLabel;
      const role = (actorOverride?.role || actorRole).toUpperCase();

      mutateStore((prev) => ({
        ...prev,
        bills: prev.bills.map((b) =>
          b.id === billId
            ? { ...b, status: 'closed', paymentStatus: 'PAID', closedAt: now, closedBy: actor, updatedAt: now }
            : b
        ),
        tableSessions: prev.tableSessions.map((s) =>
          s.id === targetBill.sessionId
            ? { ...s, status: 'closed', closedAt: now, closedBy: actor }
            : s
        ),
        auditLogs: [
          createAuditEntry({
            action: 'bill_closed',
            entityType: 'bill',
            entityId: billId,
            actorName: actor,
            actorRole: role,
            summary: `Closed bill ${targetBill.billNumber} and released ${targetBill.tableCode}`,
          }),
          ...prev.auditLogs,
        ].slice(0, 200),
        activity: [
          {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'bill_closed' as const,
            timestamp: now,
            summary: `Closed bill ${targetBill.billNumber} (${targetBill.tableCode})`,
            actor,
          },
          ...prev.activity,
        ].slice(0, 80),
      }));

      showToast({
        type: 'success',
        title: `Bill ${targetBill.billNumber} closed`,
        description: `${targetBill.tableCode} is now free for the next guests.`,
      });
      return true;
    },
    [
      isLiveSupabase,
      store.bills,
      getActiveTerminalToken,
      refreshFromDatabase,
      actorLabel,
      actorRole,
      mutateStore,
      showToast,
    ]
  );

  const undoRecentPayment = useCallback(
    async (
      paymentId: string,
      actorOverride?: { name: string; role: string }
    ): Promise<boolean> => {
      if (isLiveSupabase) {
        try {
          await supabaseDataService.undoRecentPayment(
            paymentId,
            getActiveTerminalToken(actorOverride?.role?.toLowerCase())
          );
          await refreshFromDatabase();
          showToast({ type: 'info', title: 'Payment voided (Undo)' });
          return true;
        } catch (err) {
          showToast({
            type: 'error',
            title: 'Undo unavailable',
            description: err instanceof Error ? err.message : 'Undo window expired.',
          });
          return false;
        }
      }

      const pay = store.payments.find((p) => p.id === paymentId);
      if (!pay || pay.paymentStatus !== 'PAID') return false;
      const ageMinutes = (Date.now() - new Date(pay.createdAt).getTime()) / 60000;
      const maxMin = store.config.undoWindowMinutes || 5;
      if (ageMinutes > maxMin) {
        showToast({
          type: 'error',
          title: 'Undo window expired',
          description: `Payments can only be undone within ${maxMin} minutes.`,
        });
        return false;
      }

      const now = new Date().toISOString();
      const actor = actorOverride?.name || actorLabel;
      const role = (actorOverride?.role || actorRole).toUpperCase();

      mutateStore((prev) => {
        const nextPayments = prev.payments.map((p) =>
          p.id === paymentId
            ? {
                ...p,
                paymentStatus: 'VOIDED' as const,
                statusHistory: [
                  ...(p.statusHistory || []),
                  {
                    status: 'VOIDED' as const,
                    timestamp: now,
                    updatedBy: actor,
                    note: 'Voided within undo window.',
                  },
                ],
              }
            : p
        );
        const nextBills = pay.billId
          ? prev.bills.map((b) =>
              b.id === pay.billId
                ? recalculateBill(
                    b.status === 'closed' ? { ...b, status: 'open', closedAt: undefined } : b,
                    prev.orders,
                    nextPayments,
                    prev.config
                  )
                : b
            )
          : prev.bills;
        const targetBill = pay.billId ? nextBills.find((b) => b.id === pay.billId) : undefined;
        const nextOrderPayStatus = targetBill
          ? targetBill.balanceDue <= 0
            ? ('PAID' as const)
            : targetBill.amountPaid > 0
              ? ('PARTIALLY_PAID' as const)
              : ('UNPAID' as const)
          : ('UNPAID' as const);

        const nextOrders = pay.billId
          ? prev.orders.map((o) =>
              o.billId === pay.billId
                ? { ...o, paymentStatus: nextOrderPayStatus, updatedAt: now }
                : o
            )
          : prev.orders;

        return {
          ...prev,
          payments: nextPayments,
          bills: nextBills,
          orders: nextOrders,
          auditLogs: [
            createAuditEntry({
              action: 'payment_voided_undo',
              entityType: 'payment',
              entityId: paymentId,
              actorName: actor,
              actorRole: role,
              summary: `Undid payment ${pay.transactionId} (₹${pay.amount}) within undo window`,
            }),
            ...prev.auditLogs,
          ].slice(0, 200),
          activity: [
            {
              id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              type: 'payment_voided' as const,
              timestamp: now,
              summary: `Voided payment ${pay.transactionId} (₹${pay.amount})`,
              actor,
            },
            ...prev.activity,
          ].slice(0, 80),
        };
      });

      showToast({
        type: 'info',
        title: 'Payment undone',
        description: `Payment ${pay.transactionId} voided and bill balance recalculated.`,
      });
      return true;
    },
    [
      isLiveSupabase,
      store.payments,
      store.config.undoWindowMinutes,
      getActiveTerminalToken,
      refreshFromDatabase,
      actorLabel,
      actorRole,
      mutateStore,
      showToast,
    ]
  );

  const undoRecentBillClosure = useCallback(
    async (
      billId: string,
      actorOverride?: { name: string; role: string }
    ): Promise<boolean> => {
      if (isLiveSupabase) {
        try {
          await supabaseDataService.undoBillClosure(
            billId,
            getActiveTerminalToken(actorOverride?.role?.toLowerCase())
          );
          await refreshFromDatabase();
          showToast({ type: 'info', title: 'Bill reopened (Undo)' });
          return true;
        } catch (err) {
          showToast({
            type: 'error',
            title: 'Cannot reopen bill',
            description: err instanceof Error ? err.message : 'Undo window expired.',
          });
          return false;
        }
      }

      const bill = store.bills.find((b) => b.id === billId);
      if (!bill || bill.status !== 'closed' || !bill.closedAt) return false;
      const ageMinutes = (Date.now() - new Date(bill.closedAt).getTime()) / 60000;
      const maxMin = store.config.undoWindowMinutes || 5;
      if (ageMinutes > maxMin) {
        showToast({
          type: 'error',
          title: 'Undo window expired',
          description: `Bills can only be reopened within ${maxMin} minutes.`,
        });
        return false;
      }

      const now = new Date().toISOString();
      const actor = actorOverride?.name || actorLabel;
      const role = (actorOverride?.role || actorRole).toUpperCase();

      mutateStore((prev) => ({
        ...prev,
        bills: prev.bills.map((b) =>
          b.id === billId
            ? recalculateBill(
                { ...b, status: 'open', closedAt: undefined, closedBy: undefined },
                prev.orders,
                prev.payments,
                prev.config
              )
            : b
        ),
        tableSessions: prev.tableSessions.map((s) =>
          s.id === bill.sessionId
            ? { ...s, status: 'open', closedAt: undefined, closedBy: undefined }
            : s
        ),
        auditLogs: [
          createAuditEntry({
            action: 'bill_reopened_undo',
            entityType: 'bill',
            entityId: billId,
            actorName: actor,
            actorRole: role,
            summary: `Reopened bill ${bill.billNumber} (${bill.tableCode}) within undo window`,
          }),
          ...prev.auditLogs,
        ].slice(0, 200),
      }));

      showToast({
        type: 'info',
        title: `Bill ${bill.billNumber} reopened`,
        description: `Session restored for ${bill.tableCode}.`,
      });
      return true;
    },
    [
      isLiveSupabase,
      store.bills,
      store.config.undoWindowMinutes,
      getActiveTerminalToken,
      refreshFromDatabase,
      actorLabel,
      actorRole,
      mutateStore,
      showToast,
    ]
  );

  // Assistance Calls
  const createWaiterCall = useCallback(
    async (params: {
      tableCode: string;
      sessionId?: string;
      guestName?: string;
      reason?: string;
    }): Promise<{ ok: boolean; error?: string; call?: WaiterCall }> => {
      if (isLiveSupabase) {
        const res = await supabaseDataService.createWaiterCall(params);
        if (res.ok && res.call) {
          setStore((prev) => ({
            ...prev,
            waiterCalls: [res.call!, ...prev.waiterCalls.filter((w) => w.id !== res.call!.id)],
          }));
        }
        return res;
      }

      const normalizedTable = normalizeTableCode(params.tableCode) || 'T01';
      const nowMs = Date.now();
      const cooldownMs = (store.config.waiterCallCooldownSeconds || 90) * 1000;

      const activeCall = store.waiterCalls.find(
        (w) => normalizeTableCode(w.tableCode) === normalizedTable && w.status !== 'resolved'
      );
      if (activeCall) {
        return {
          ok: false,
          error: `An assistance request is already ${activeCall.status} for ${normalizedTable}. Staff are on the way.`,
        };
      }

      const recentCall = store.waiterCalls.find(
        (w) =>
          normalizeTableCode(w.tableCode) === normalizedTable &&
          nowMs - new Date(w.createdAt).getTime() < cooldownMs
      );
      if (recentCall) {
        const waitSec = Math.ceil(
          (cooldownMs - (nowMs - new Date(recentCall.createdAt).getTime())) / 1000
        );
        return {
          ok: false,
          error: `Please wait ${waitSec}s before sending another request for ${normalizedTable}.`,
        };
      }

      const now = new Date().toISOString();
      const call: WaiterCall = {
        id: `wcall_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tableCode: normalizedTable,
        sessionId: params.sessionId,
        guestName: params.guestName?.trim() || undefined,
        reason: params.reason?.trim() || 'Table assistance requested',
        status: 'requested',
        createdAt: now,
      };

      mutateStore((prev) => ({
        ...prev,
        waiterCalls: [call, ...prev.waiterCalls],
        activity: [
          {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'waiter_call_created' as const,
            timestamp: now,
            summary: `Assistance requested at ${normalizedTable}: ${call.reason}`,
            actor: call.guestName || `Table ${normalizedTable}`,
          },
          ...prev.activity,
        ].slice(0, 80),
      }));

      return { ok: true, call };
    },
    [isLiveSupabase, store.waiterCalls, store.config.waiterCallCooldownSeconds, mutateStore]
  );

  const acknowledgeWaiterCall = useCallback(
    (callId: string, actorName: string) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .updateWaiterCallStatus(callId, 'acknowledged', getActiveTerminalToken())
          .then(() => void refreshFromDatabase())
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Request update failed',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      const now = new Date().toISOString();
      mutateStore((prev) => ({
        ...prev,
        waiterCalls: prev.waiterCalls.map((w) =>
          w.id === callId
            ? { ...w, status: 'acknowledged', acknowledgedAt: now, acknowledgedBy: actorName }
            : w
        ),
        activity: [
          {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'waiter_call_updated' as const,
            timestamp: now,
            summary: `Table assistance acknowledged by ${actorName}`,
            actor: actorName,
          },
          ...prev.activity,
        ].slice(0, 80),
      }));
    },
    [isLiveSupabase, getActiveTerminalToken, refreshFromDatabase, mutateStore, showToast]
  );

  const resolveWaiterCall = useCallback(
    (callId: string, actorName: string) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .updateWaiterCallStatus(callId, 'resolved', getActiveTerminalToken())
          .then(() => void refreshFromDatabase())
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Request update failed',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      const now = new Date().toISOString();
      mutateStore((prev) => ({
        ...prev,
        waiterCalls: prev.waiterCalls.map((w) =>
          w.id === callId
            ? {
                ...w,
                status: 'resolved',
                acknowledgedAt: w.acknowledgedAt || now,
                acknowledgedBy: w.acknowledgedBy || actorName,
                resolvedAt: now,
                resolvedBy: actorName,
              }
            : w
        ),
        activity: [
          {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'waiter_call_updated' as const,
            timestamp: now,
            summary: `Table assistance resolved by ${actorName}`,
            actor: actorName,
          },
          ...prev.activity,
        ].slice(0, 80),
      }));
    },
    [isLiveSupabase, getActiveTerminalToken, refreshFromDatabase, mutateStore, showToast]
  );

  // Tables CRUD
  const addTable = useCallback(
    (data: { code: string; label: string; capacity: number; section: string }) => {
      const normalized = normalizeTableCode(data.code);
      if (!normalized) return;
      if (store.tables.some((t) => normalizeTableCode(t.code) === normalized)) {
        showToast({ type: 'error', title: `Table ${normalized} already exists` });
        return;
      }

      const cleanPayload = {
        code: normalized,
        label: data.label.trim() || `Table ${normalized.replace(/^T/, '')}`,
        capacity: Math.max(1, Math.round(data.capacity || 4)),
        section: data.section.trim() || 'Main Dining',
      };

      if (isLiveSupabase) {
        void supabaseDataService
          .addTable(store.config.id, cleanPayload)
          .then(() => {
            void refreshFromDatabase();
            showToast({ type: 'success', title: `Table ${normalized} added` });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Unable to add table',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      const newTable: TableRecord = {
        id: `tbl_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        restaurantId: SPICE_GARDEN_ID,
        ...cleanPayload,
        active: true,
      };
      mutateStore((prev) => {
        const nextTables = [...prev.tables, newTable];
        return {
          ...prev,
          tables: nextTables,
          config: {
            ...prev.config,
            tables: nextTables.filter((t) => t.active).map((t) => t.code),
          },
        };
      });
      showToast({ type: 'success', title: `Table ${normalized} added` });
    },
    [isLiveSupabase, store.config.id, store.tables, refreshFromDatabase, mutateStore, showToast]
  );

  const updateTable = useCallback(
    (
      tableId: string,
      patch: Partial<Pick<TableRecord, 'label' | 'capacity' | 'section' | 'active'>>
    ) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .updateTable(tableId, patch)
          .then(() => {
            void refreshFromDatabase();
            showToast({ type: 'success', title: 'Table updated' });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Unable to update table',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => {
        const nextTables = prev.tables.map((t) => (t.id === tableId ? { ...t, ...patch } : t));
        return {
          ...prev,
          tables: nextTables,
          config: {
            ...prev.config,
            tables: nextTables.filter((t) => t.active).map((t) => t.code),
          },
        };
      });
      showToast({ type: 'success', title: 'Table updated' });
    },
    [isLiveSupabase, refreshFromDatabase, mutateStore, showToast]
  );

  const deleteTable = useCallback(
    (tableId: string) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .deleteTable(tableId)
          .then(() => {
            void refreshFromDatabase();
            showToast({ type: 'info', title: 'Table removed' });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Unable to remove table',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => {
        const nextTables = prev.tables.filter((t) => t.id !== tableId);
        return {
          ...prev,
          tables: nextTables,
          config: {
            ...prev.config,
            tables: nextTables.filter((t) => t.active).map((t) => t.code),
          },
        };
      });
      showToast({ type: 'info', title: 'Table removed' });
    },
    [isLiveSupabase, refreshFromDatabase, mutateStore, showToast]
  );

  // Owner Menu & Category CRUD
  const addMenuItem = useCallback(
    (item: Omit<MenuItem, 'id' | 'restaurantId'>) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .addMenuItem(store.config.id, item)
          .then(() => {
            void refreshFromDatabase();
            showToast({
              type: 'success',
              title: 'Dish added to menu',
              description: `"${item.name}" is now live in Supabase.`,
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Failed to add dish',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      const newItem: MenuItem = {
        ...item,
        stationId: item.stationId || 'st_main_kitchen',
        id: `dish_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        restaurantId: SPICE_GARDEN_ID,
      };
      mutateStore((prev) => ({
        ...prev,
        menuItems: [newItem, ...prev.menuItems],
        activity: [
          {
            id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            type: 'menu_item_created' as const,
            timestamp: new Date().toISOString(),
            summary: `Added new dish "${newItem.name}" at ₹${newItem.price}`,
            actor: actorLabel,
          },
          ...prev.activity,
        ].slice(0, 80),
      }));
      showToast({
        type: 'success',
        title: 'Dish added to menu',
        description: `"${newItem.name}" is now live on Spice Garden's digital menu.`,
      });
    },
    [isLiveSupabase, store.config.id, refreshFromDatabase, mutateStore, actorLabel, showToast]
  );

  const updateMenuItem = useCallback(
    (itemId: string, patch: Partial<Omit<MenuItem, 'id' | 'restaurantId'>>) => {
      const existing = store.menuItems.find((i) => i.id === itemId);
      const itemName = patch.name ?? existing?.name ?? 'Menu item';

      if (isLiveSupabase) {
        void supabaseDataService
          .updateMenuItem(itemId, patch)
          .then(() => {
            void refreshFromDatabase();
            if (patch.available === false) {
              mutateCart((items) => items.filter((i) => i.dishId !== itemId));
            }
            showToast({ type: 'success', title: 'Menu updated', description: `Updated "${itemName}".` });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Failed to update dish',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) => (m.id === itemId ? { ...m, ...patch } : m)),
      }));
      if (patch.available === false) {
        mutateCart((items) => items.filter((i) => i.dishId !== itemId));
      }
      showToast({ type: 'success', title: 'Menu updated', description: `Updated "${itemName}".` });
    },
    [isLiveSupabase, store.menuItems, refreshFromDatabase, mutateStore, mutateCart, showToast]
  );

  const deleteMenuItem = useCallback(
    (itemId: string) => {
      const existing = store.menuItems.find((i) => i.id === itemId);
      if (isLiveSupabase) {
        void supabaseDataService
          .deleteMenuItem(itemId)
          .then(() => {
            void refreshFromDatabase();
            mutateCart((items) => items.filter((i) => i.dishId !== itemId));
            showToast({
              type: 'info',
              title: 'Dish removed',
              description: existing ? `"${existing.name}" was deleted.` : 'Menu item deleted.',
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Unable to delete dish',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        menuItems: prev.menuItems.filter((m) => m.id !== itemId),
      }));
      mutateCart((items) => items.filter((i) => i.dishId !== itemId));
      showToast({ type: 'info', title: 'Dish removed' });
    },
    [isLiveSupabase, store.menuItems, refreshFromDatabase, mutateStore, mutateCart, showToast]
  );

  const addCategory = useCallback(
    (data: { name: string; description: string }) => {
      const trimmedName = data.name.trim();
      if (!trimmedName) return;

      if (isLiveSupabase) {
        const nextOrder = store.categories.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 1;
        void supabaseDataService
          .addCategory(store.config.id, {
            name: trimmedName,
            description: data.description.trim(),
            sortOrder: nextOrder,
          })
          .then(() => {
            void refreshFromDatabase();
            showToast({ type: 'success', title: 'Category created', description: trimmedName });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Failed to create category',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => {
        const nextOrder = prev.categories.reduce((max, c) => Math.max(max, c.sortOrder), 0) + 1;
        const newCat: Category = {
          id: `cat_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
          restaurantId: SPICE_GARDEN_ID,
          name: trimmedName,
          description: data.description.trim(),
          sortOrder: nextOrder,
        };
        return { ...prev, categories: [...prev.categories, newCat] };
      });
      showToast({ type: 'success', title: 'Category created', description: trimmedName });
    },
    [isLiveSupabase, store.config.id, store.categories, refreshFromDatabase, mutateStore, showToast]
  );

  const updateCategory = useCallback(
    (categoryId: string, data: { name: string; description: string }) => {
      const trimmedName = data.name.trim();
      if (!trimmedName) return;
      if (isLiveSupabase) {
        void supabaseDataService
          .updateCategory(categoryId, { name: trimmedName, description: data.description.trim() })
          .then(() => {
            void refreshFromDatabase();
            showToast({ type: 'success', title: 'Category saved' });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Category update failed',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        categories: prev.categories.map((c) =>
          c.id === categoryId
            ? { ...c, name: trimmedName, description: data.description.trim() }
            : c
        ),
      }));
      showToast({ type: 'success', title: 'Category saved' });
    },
    [isLiveSupabase, refreshFromDatabase, mutateStore, showToast]
  );

  const deleteCategory = useCallback(
    (categoryId: string, reassignToCategoryId?: string) => {
      const fallbackCat =
        reassignToCategoryId || store.categories.find((c) => c.id !== categoryId)?.id || '';
      if (isLiveSupabase) {
        void supabaseDataService
          .deleteCategory(categoryId, fallbackCat || undefined)
          .then(() => {
            void refreshFromDatabase();
            showToast({ type: 'info', title: 'Category deleted' });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Unable to delete category',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        categories: prev.categories.filter((c) => c.id !== categoryId),
        menuItems: fallbackCat
          ? prev.menuItems.map((m) =>
              m.categoryId === categoryId ? { ...m, categoryId: fallbackCat } : m
            )
          : prev.menuItems.filter((m) => m.categoryId !== categoryId),
      }));
      showToast({ type: 'info', title: 'Category deleted' });
    },
    [isLiveSupabase, store.categories, refreshFromDatabase, mutateStore, showToast]
  );

  const assignDishToCategory = useCallback(
    (dishId: string, categoryId: string) => {
      const dish = store.menuItems.find((m) => m.id === dishId);
      const cat = store.categories.find((c) => c.id === categoryId);
      if (!dish || !cat) return;

      if (isLiveSupabase) {
        void supabaseDataService
          .updateMenuItem(dishId, { categoryId })
          .then(() => {
            void refreshFromDatabase();
            showToast({
              type: 'success',
              title: 'Dish reassigned',
              description: `"${dish.name}" moved to ${cat.name}.`,
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Reassign failed',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        menuItems: prev.menuItems.map((m) => (m.id === dishId ? { ...m, categoryId } : m)),
      }));
      showToast({
        type: 'success',
        title: 'Dish reassigned',
        description: `"${dish.name}" moved to ${cat.name}.`,
      });
    },
    [isLiveSupabase, store.menuItems, store.categories, refreshFromDatabase, mutateStore, showToast]
  );

  const updateRestaurantConfig = useCallback(
    (patch: Partial<Omit<RestaurantConfig, 'id'>>) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .updateRestaurantSettings(store.config.id, patch)
          .then(() => {
            void refreshFromDatabase();
            showToast({
              type: 'success',
              title: 'Restaurant settings saved',
              description: 'Synced across all connected devices via Supabase.',
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Failed to save settings',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        config: { ...prev.config, ...patch, paymentMode: 'pay_after_meal' },
        auditLogs: [
          createAuditEntry({
            action: 'settings_updated',
            entityType: 'settings',
            entityId: prev.config.id,
            actorName: actorLabel,
            actorRole,
            summary: 'Updated restaurant settings & operational rules',
          }),
          ...prev.auditLogs,
        ].slice(0, 200),
      }));
      showToast({
        type: 'success',
        title: 'Restaurant settings saved',
        description: 'Changes are live across Customer Menu, Kitchen, and Counter.',
      });
    },
    [
      isLiveSupabase,
      store.config.id,
      refreshFromDatabase,
      mutateStore,
      actorLabel,
      actorRole,
      showToast,
    ]
  );

  // ---------------------------------------------------------------------------
  // OWNER AUTHENTICATION (Single Owner Per Restaurant · Owner ID + Supabase Auth)
  // ---------------------------------------------------------------------------
  const registerOwner = useCallback(
    async (params: {
      ownerId: string;
      fullName: string;
      email: string;
      password: string;
    }): Promise<{ ok: boolean; error?: string; requiresManualSignIn?: boolean }> => {
      const idCheck = validateOwnerIdFormat(params.ownerId);
      if (!idCheck.valid) {
        return { ok: false, error: idCheck.error };
      }
      const fullName = params.fullName.trim();
      if (fullName.length < 2) {
        return { ok: false, error: 'Owner full name must be at least 2 characters.' };
      }
      const emailCheck = validateOwnerEmail(params.email);
      if (!emailCheck.valid) {
        return { ok: false, error: emailCheck.error };
      }
      const strength = evaluatePasswordStrength(params.password);
      if (!strength.isStrong) {
        return { ok: false, error: strength.firstError || 'Please choose a stronger password.' };
      }

      if (!isSupabaseConfigured) {
        return {
          ok: false,
          error:
            'Supabase Auth is required for Owner registration. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }

      try {
        const result = await supabaseDataService.registerOwner({
          ownerId: idCheck.normalized,
          fullName,
          email: emailCheck.normalized,
          password: params.password,
        });
        setOwnerRegistered(true);
        setOwnerStatusError(null);
        if (result.session) {
          setAdminSession(result.session);
          showToast({
            type: 'success',
            title: 'Owner account registered',
            description: `Welcome, ${result.session.displayName}. Next step: configure Kitchen & Counter PINs.`,
          });
        } else {
          showToast({
            type: 'success',
            title: 'Owner account registered',
            description: 'Please sign in with your Owner ID and password.',
          });
        }
        return { ok: true, requiresManualSignIn: result.requiresManualSignIn };
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to register Owner account.';
        if (/already registered/i.test(message)) {
          setOwnerRegistered(true);
        }
        return { ok: false, error: message };
      }
    },
    [showToast]
  );

  const signInOwner = useCallback(
    async (
      ownerId: string,
      password: string
    ): Promise<{ session: AdminSession | null; error?: string }> => {
      const idCheck = validateOwnerIdFormat(ownerId);
      if (!idCheck.valid || !password) {
        return { session: null, error: 'Invalid Owner ID or password.' };
      }

      if (!isSupabaseConfigured) {
        return {
          session: null,
          error:
            'Supabase Auth is required for Owner sign-in. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }

      try {
        const session = await supabaseDataService.signInOwner(idCheck.normalized, password);
        setAdminSession(session);
        setOwnerRegistered(true);
        setOwnerStatusError(null);
        showToast({
          type: 'success',
          title: 'Signed in as Owner',
          description: `Authenticated as @${session.ownerId || idCheck.normalized} (${session.displayName}).`,
        });
        return { session };
      } catch (err) {
        return {
          session: null,
          error: err instanceof Error ? err.message : 'Invalid Owner ID or password.',
        };
      }
    },
    [showToast]
  );

  const signOutOwner = useCallback(() => {
    if (adminSession?.authProvider === 'supabase') {
      void supabaseDataService.signOutOwner();
    }
    setAdminSession(null);
    setPasswordRecoveryMode(false);
    setPasswordRecoveryError(null);
    storageRepository.saveAdminSession(null);
    showToast({
      type: 'info',
      title: 'Signed out',
      description: 'You have exited the Spice Garden Owner Dashboard.',
    });
  }, [adminSession, showToast]);

  const sendOwnerPasswordReset = useCallback(
    async (
      email: string
    ): Promise<{ ok: boolean; message?: string; error?: string }> => {
      const emailCheck = validateOwnerEmail(email);
      if (!emailCheck.valid) {
        return {
          ok: false,
          error: emailCheck.error || 'Please enter a valid registered email address.',
        };
      }
      if (!isSupabaseConfigured) {
        return {
          ok: false,
          error: 'Password recovery emails require Supabase Auth to be connected.',
        };
      }
      try {
        const message = await supabaseDataService.sendOwnerPasswordReset(emailCheck.normalized);
        showToast({
          type: 'success',
          title: 'Recovery request submitted',
          description: 'If that email matches the Owner account, check your inbox for the reset link.',
        });
        return { ok: true, message };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to send password recovery email.',
        };
      }
    },
    [showToast]
  );

  const changeOwnerPassword = useCallback(
    async (newPassword: string): Promise<{ ok: boolean; error?: string }> => {
      const strength = evaluatePasswordStrength(newPassword);
      if (!strength.isStrong) {
        return {
          ok: false,
          error: strength.firstError || 'Please choose a stronger password.',
        };
      }
      if (!isSupabaseConfigured) {
        return {
          ok: false,
          error: 'Supabase Auth is required to update the Owner password.',
        };
      }
      try {
        await supabaseDataService.changeOwnerPassword(newPassword);
        setPasswordRecoveryMode(false);
        setPasswordRecoveryError(null);
        showToast({
          type: 'success',
          title: 'Owner password updated',
          description: 'Your password was updated and other active Owner sessions were signed out.',
        });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to change password.',
        };
      }
    },
    [showToast]
  );

  const completeOwnerPasswordReset = useCallback(
    async (newPassword: string): Promise<{ ok: boolean; error?: string }> => {
      const strength = evaluatePasswordStrength(newPassword);
      if (!strength.isStrong) {
        return {
          ok: false,
          error: strength.firstError || 'Please choose a stronger password.',
        };
      }
      if (!isSupabaseConfigured) {
        return {
          ok: false,
          error: 'Supabase Auth is required to reset the Owner password.',
        };
      }
      try {
        await supabaseDataService.completeOwnerPasswordReset(newPassword);
        setAdminSession(null);
        setPasswordRecoveryMode(false);
        setPasswordRecoveryError(null);
        showToast({
          type: 'success',
          title: 'Password reset complete',
          description: 'Please sign in with your Owner ID and new password.',
        });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to reset Owner password.',
        };
      }
    },
    [showToast]
  );

  // ---------------------------------------------------------------------------
  // KITCHEN & COUNTER PIN AUTHENTICATION (Trusted Supabase Edge Function Only)
  // ---------------------------------------------------------------------------
  const loginTerminalByPin = useCallback(
    async (params: {
      role: TerminalRole;
      restaurantSlug: string;
      pin: string;
      staffName?: string;
      stationId?: string;
    }): Promise<{ ok: boolean; error?: string; session?: RoleTerminalSession }> => {
      const roleLabel = params.role === 'kitchen' ? 'Kitchen' : 'Counter';
      if (!/^\d{6}$/.test(params.pin.trim())) {
        return { ok: false, error: `Enter a valid 6-digit numeric ${roleLabel} PIN.` };
      }

      if (!isSupabaseConfigured) {
        return {
          ok: false,
          error:
            'Supabase backend is required for Kitchen and Counter PIN authentication. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }

      const res = await supabaseDataService.verifyStaffPin(params);
      if (res.ok && res.session) {
        const sess: RoleTerminalSession = {
          ...res.session,
          stationId: params.role === 'kitchen' ? params.stationId || res.session.stationId || 'all' : undefined,
          shiftActive: params.role !== 'kitchen',
        };
        if (params.role === 'kitchen') {
          setKitchenSession(sess);
        } else {
          setCounterSession(sess);
        }
        return { ok: true, session: sess };
      }
      return {
        ok: false,
        error: res.error || `Incorrect 6-digit ${roleLabel} PIN.`,
      };
    },
    []
  );

  const setTerminalShiftActive = useCallback((role: TerminalRole, active: boolean) => {
    const updater = (prev: RoleTerminalSession | null) => {
      if (!prev) return null;
      return { ...prev, shiftActive: active };
    };
    if (role === 'kitchen') setKitchenSession(updater);
    else setCounterSession(updater);
  }, []);

  const setKitchenTerminalStation = useCallback((stationId: string) => {
    setKitchenSession((prev) => {
      if (!prev) return null;
      return { ...prev, stationId };
    });
  }, []);

  const logoutTerminalSession = useCallback(
    (role: TerminalRole) => {
      const activeSess = role === 'kitchen' ? kitchenSession : counterSession;
      if (isSupabaseConfigured && activeSess?.terminalToken) {
        void supabaseDataService.endTerminalSession(activeSess.terminalToken);
      }
      if (role === 'kitchen') setKitchenSession(null);
      else setCounterSession(null);
      storageRepository.saveTerminalSession(role, null);
    },
    [kitchenSession, counterSession]
  );

  // ---------------------------------------------------------------------------
  // OWNER-ONLY STAFF CREDENTIAL MANAGEMENT (Trusted Edge Function Only)
  // ---------------------------------------------------------------------------
  const refreshStaffCredentials = useCallback(async () => {
    if (!isSupabaseConfigured || adminSession?.authProvider !== 'supabase') return;
    try {
      const creds = await supabaseDataService.fetchStaffCredentials();
      setStore((prev) => ({
        ...prev,
        staffCredentials: creds,
      }));
    } catch {
      // Snapshot already populates staffCredentials; silent retry on manual action
    }
  }, [adminSession?.authProvider]);

  const setStaffRolePin = useCallback(
    async (role: TerminalRole, newPin: string): Promise<{ ok: boolean; error?: string }> => {
      if (!/^\d{6}$/.test(newPin)) {
        return { ok: false, error: 'PIN must be exactly 6 numeric digits.' };
      }
      if (!adminSession || adminSession.role !== 'owner') {
        return { ok: false, error: 'Only the authenticated Owner can manage staff PINs.' };
      }
      if (!isSupabaseConfigured) {
        const msg =
          'Supabase backend is required to store hashed staff PINs securely. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.';
        showToast({ type: 'error', title: 'Supabase required', description: msg });
        return { ok: false, error: msg };
      }

      try {
        const { credential, revokedSessions } = await supabaseDataService.setStaffRolePin(
          role,
          newPin
        );
        setStore((prev) => ({
          ...prev,
          staffCredentials: prev.staffCredentials.some((c) => c.role === credential.role)
            ? prev.staffCredentials.map((c) => (c.role === credential.role ? credential : c))
            : [...prev.staffCredentials, credential],
        }));
        if (role === 'kitchen') {
          setKitchenSession(null);
        } else {
          setCounterSession(null);
        }
        await refreshFromDatabase();
        showToast({
          type: 'success',
          title: `${role.toUpperCase()} PIN saved`,
          description:
            revokedSessions > 0
              ? `Hashed securely in Supabase and revoked ${revokedSessions} active session(s).`
              : 'Hashed securely in Supabase. Plaintext PIN is never stored or displayed.',
        });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to update staff PIN.';
        showToast({ type: 'error', title: 'PIN update failed', description: msg });
        return { ok: false, error: msg };
      }
    },
    [adminSession, refreshFromDatabase, showToast]
  );

  const resetStaffRolePin = useCallback(
    async (role: TerminalRole): Promise<{ ok: boolean; error?: string }> => {
      if (!adminSession || adminSession.role !== 'owner') {
        return { ok: false, error: 'Only the authenticated Owner can reset staff PINs.' };
      }
      if (!isSupabaseConfigured) {
        const msg = 'Supabase backend is required to manage staff PINs.';
        showToast({ type: 'error', title: 'Supabase required', description: msg });
        return { ok: false, error: msg };
      }

      try {
        const { credential, revokedSessions } = await supabaseDataService.resetStaffRolePin(role);
        setStore((prev) => ({
          ...prev,
          staffCredentials: prev.staffCredentials.some((c) => c.role === credential.role)
            ? prev.staffCredentials.map((c) => (c.role === credential.role ? credential : c))
            : [...prev.staffCredentials, credential],
        }));
        if (role === 'kitchen') {
          setKitchenSession(null);
        } else {
          setCounterSession(null);
        }
        await refreshFromDatabase();
        showToast({
          type: 'info',
          title: `${role.toUpperCase()} PIN reset`,
          description:
            revokedSessions > 0
              ? `Cleared PIN, disabled access, and revoked ${revokedSessions} session(s). Set a new PIN to re-enable.`
              : 'Cleared PIN and disabled access until a new 6-digit PIN is set.',
        });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to reset staff PIN.';
        showToast({ type: 'error', title: 'PIN reset failed', description: msg });
        return { ok: false, error: msg };
      }
    },
    [adminSession, refreshFromDatabase, showToast]
  );

  const toggleStaffRoleAccess = useCallback(
    async (role: TerminalRole, enabled: boolean): Promise<{ ok: boolean; error?: string }> => {
      if (!adminSession || adminSession.role !== 'owner') {
        return { ok: false, error: 'Only the authenticated Owner can change staff access.' };
      }
      if (!isSupabaseConfigured) {
        const msg = 'Supabase backend is required to manage staff access.';
        showToast({ type: 'error', title: 'Supabase required', description: msg });
        return { ok: false, error: msg };
      }

      try {
        const { credential, revokedSessions } = await supabaseDataService.toggleStaffRoleAccess(
          role,
          enabled
        );
        setStore((prev) => ({
          ...prev,
          staffCredentials: prev.staffCredentials.some((c) => c.role === credential.role)
            ? prev.staffCredentials.map((c) => (c.role === credential.role ? credential : c))
            : [...prev.staffCredentials, credential],
        }));
        if (!enabled) {
          if (role === 'kitchen') {
            setKitchenSession(null);
          } else {
            setCounterSession(null);
          }
        }
        await refreshFromDatabase();
        showToast({
          type: 'info',
          title: `${role.toUpperCase()} access ${enabled ? 'enabled' : 'disabled'}`,
          description:
            !enabled && revokedSessions > 0
              ? `Revoked ${revokedSessions} active ${role} session(s).`
              : undefined,
        });
        return { ok: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to toggle staff access.';
        showToast({ type: 'error', title: 'Update failed', description: msg });
        return { ok: false, error: msg };
      }
    },
    [adminSession, refreshFromDatabase, showToast]
  );

  const revokeStaffRoleSessions = useCallback(
    async (
      role: TerminalRole
    ): Promise<{ ok: boolean; revokedCount: number; error?: string }> => {
      if (!adminSession || adminSession.role !== 'owner') {
        return {
          ok: false,
          revokedCount: 0,
          error: 'Only the authenticated Owner can revoke staff sessions.',
        };
      }
      if (!isSupabaseConfigured) {
        const msg = 'Supabase backend is required to revoke staff sessions.';
        showToast({ type: 'error', title: 'Supabase required', description: msg });
        return { ok: false, revokedCount: 0, error: msg };
      }

      try {
        const revokedCount = await supabaseDataService.revokeStaffRoleSessions(role);
        if (role === 'kitchen') {
          setKitchenSession(null);
        } else {
          setCounterSession(null);
        }
        await refreshFromDatabase();
        showToast({
          type: 'info',
          title: `${role.toUpperCase()} sessions revoked`,
          description: `${revokedCount} active session(s) signed out.`,
        });
        return { ok: true, revokedCount };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to revoke sessions.';
        showToast({ type: 'error', title: 'Revoke failed', description: msg });
        return { ok: false, revokedCount: 0, error: msg };
      }
    },
    [adminSession, refreshFromDatabase, showToast]
  );

  const endStaffSessionById = useCallback(
    (sessionId: string) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .endStaffSessionById(sessionId)
          .then(() => {
            void refreshFromDatabase();
            showToast({ type: 'info', title: 'Staff session terminated' });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Failed to end session',
              description: err instanceof Error ? err.message : undefined,
            });
          });
      } else {
        const now = new Date().toISOString();
        mutateStore((prev) => ({
          ...prev,
          staffSessions: prev.staffSessions.map((s) =>
            s.id === sessionId ? { ...s, shiftActive: false, endedAt: now } : s
          ),
          auditLogs: [
            createAuditEntry({
              action: 'staff_session_ended',
              entityType: 'staff',
              entityId: sessionId,
              actorName: actorLabel,
              actorRole: 'OWNER',
              summary: `Ended active staff terminal session ${sessionId}`,
            }),
            ...prev.auditLogs,
          ].slice(0, 200),
        }));
        showToast({ type: 'info', title: 'Staff session terminated' });
      }

      if (kitchenSession?.id === sessionId) {
        setKitchenSession(null);
        storageRepository.saveTerminalSession('kitchen', null);
      }
      if (counterSession?.id === sessionId) {
        setCounterSession(null);
        storageRepository.saveTerminalSession('counter', null);
      }
    },
    [
      isLiveSupabase,
      kitchenSession,
      counterSession,
      refreshFromDatabase,
      mutateStore,
      actorLabel,
      showToast,
    ]
  );

  const addStaffMember = useCallback(
    (member: Omit<StaffMember, 'id' | 'createdAt'>) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .addStaffMember(store.config.id, member)
          .then(() => {
            void refreshFromDatabase();
            showToast({
              type: 'success',
              title: 'Staff member added',
              description: `${member.fullName} (${member.role.toUpperCase()})`,
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Unable to add staff member',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      const now = new Date().toISOString();
      const newMember: StaffMember = {
        ...member,
        id: `staff_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        createdAt: now,
      };
      mutateStore((prev) => ({
        ...prev,
        staff: [newMember, ...prev.staff],
        auditLogs: [
          createAuditEntry({
            action: 'staff_created',
            entityType: 'staff',
            entityId: newMember.id,
            actorName: actorLabel,
            actorRole: 'OWNER',
            summary: `Added staff member ${newMember.fullName} (${newMember.role.toUpperCase()})`,
          }),
          ...prev.auditLogs,
        ].slice(0, 200),
      }));
      showToast({
        type: 'success',
        title: 'Staff member added',
        description: `${newMember.fullName} (${newMember.role.toUpperCase()})`,
      });
    },
    [isLiveSupabase, store.config.id, refreshFromDatabase, mutateStore, actorLabel, showToast]
  );

  const toggleStaffActive = useCallback(
    (staffId: string) => {
      const target = store.staff.find((s) => s.id === staffId);
      if (!target) return;
      const nextActive = !target.active;

      if (isLiveSupabase) {
        void supabaseDataService
          .toggleStaffActive(staffId, nextActive)
          .then(() => {
            void refreshFromDatabase();
            showToast({
              type: 'info',
              title: nextActive ? 'Staff activated' : 'Staff deactivated',
            });
          })
          .catch((err) => {
            showToast({
              type: 'error',
              title: 'Staff update failed',
              description: err instanceof Error ? err.message : undefined,
            });
          });
        return;
      }

      mutateStore((prev) => ({
        ...prev,
        staff: prev.staff.map((s) => (s.id === staffId ? { ...s, active: nextActive } : s)),
      }));
      showToast({ type: 'info', title: nextActive ? 'Staff activated' : 'Staff deactivated' });
    },
    [isLiveSupabase, store.staff, refreshFromDatabase, mutateStore, showToast]
  );

  // Onboarding
  const toggleOnboardingStep = useCallback(
    (stepId: string, completed?: boolean) => {
      const current = store.onboarding.completedStepIds;
      const exists = current.includes(stepId);
      const shouldAdd = completed !== undefined ? completed : !exists;
      const nextIds = shouldAdd
        ? exists
          ? current
          : [...current, stepId]
        : current.filter((id) => id !== stepId);

      if (isLiveSupabase) {
        void supabaseDataService
          .saveOnboardingProgress(store.config.id, nextIds, store.onboarding.dismissedModal)
          .then(() => void refreshFromDatabase())
          .catch(() => {});
      }

      mutateStore((prev) => ({
        ...prev,
        onboarding: {
          ...prev.onboarding,
          completedStepIds: nextIds,
          updatedAt: new Date().toISOString(),
        },
      }));
    },
    [isLiveSupabase, store.config.id, store.onboarding, refreshFromDatabase, mutateStore]
  );

  const dismissOnboardingModal = useCallback(
    (dismissed: boolean) => {
      if (isLiveSupabase) {
        void supabaseDataService
          .saveOnboardingProgress(store.config.id, store.onboarding.completedStepIds, dismissed)
          .then(() => void refreshFromDatabase())
          .catch(() => {});
      }
      mutateStore((prev) => ({
        ...prev,
        onboarding: {
          ...prev.onboarding,
          dismissedModal: dismissed,
          updatedAt: new Date().toISOString(),
        },
      }));
    },
    [isLiveSupabase, store.config.id, store.onboarding.completedStepIds, refreshFromDatabase, mutateStore]
  );

  const resetDemoData = useCallback(() => {
    if (isLiveSupabase) {
      showToast({
        type: 'info',
        title: 'Live Supabase database active',
        description: 'Demo reset only applies to local fallback storage.',
      });
      return;
    }
    const fresh = storageRepository.resetAllDemoData();
    setStore(fresh);
    setCart([]);
    showToast({
      type: 'info',
      title: 'Local data reset',
      description: 'Spice Garden menu restored and local demo orders cleared.',
    });
  }, [isLiveSupabase, showToast]);

  const value = useMemo<DineStoreContextValue>(
    () => ({
      store,
      restaurant: store.config,
      categories: store.categories,
      kitchenStations: store.kitchenStations,
      menuItems: store.menuItems,
      tables: store.tables,
      tableSessions: store.tableSessions,
      orders: store.orders,
      kitchenAssignments: store.kitchenAssignments,
      bills: store.bills,
      payments: store.payments,
      waiterCalls: store.waiterCalls,
      staff: store.staff,
      staffCredentials: store.staffCredentials,
      staffSessions: store.staffSessions,
      auditLogs: store.auditLogs,
      onboarding: store.onboarding,
      activity: store.activity,
      isSupabaseMode: isLiveSupabase,
      dataSourceMode,
      dbConnectionWarning,
      connectionStatus,
      isSyncing,
      refreshFromDatabase,
      registerRealtimeScope,
      fetchPublicOrderById,
      fetchPublicSessionBill,
      uploadImageAsset,
      cart,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      getOpenSessionsForTable,
      getSessionById,
      getBillForSession,
      openTableSession,
      closeTableSessionById,
      getOrderById,
      createDineInOrder,
      createWhatsAppOrder,
      updateOrderStatus,
      cancelOrderWithReason,
      updateOrderInternalNote,
      acceptOrderInKitchen,
      startPreparingInKitchen,
      rejectOrderInKitchen,
      updateKitchenAssignmentStatus,
      addKitchenStation,
      updateKitchenStation,
      assignDishToStation,
      toggleDishAvailability,
      recordBillPayment,
      closeBillAndSession,
      undoRecentPayment,
      undoRecentBillClosure,
      createWaiterCall,
      acknowledgeWaiterCall,
      resolveWaiterCall,
      addTable,
      updateTable,
      deleteTable,
      addMenuItem,
      updateMenuItem,
      deleteMenuItem,
      addCategory,
      updateCategory,
      deleteCategory,
      assignDishToCategory,
      updateRestaurantConfig,
      isSupabaseAuthEnabled: isSupabaseConfigured,
      ownerAuthReady,
      adminSession,
      kitchenSession,
      counterSession,
      passwordRecoveryMode,
      passwordRecoveryError,
      clearPasswordRecoveryMode: () => setPasswordRecoveryMode(false),
      clearPasswordRecoveryError: () => setPasswordRecoveryError(null),
      ownerRegistered,
      ownerStatusLoading,
      ownerStatusError,
      refreshOwnerRegistrationStatus,
      registerOwner,
      signInOwner,
      signOutOwner,
      sendOwnerPasswordReset,
      changeOwnerPassword,
      completeOwnerPasswordReset,
      loginTerminalByPin,
      setTerminalShiftActive,
      setKitchenTerminalStation,
      logoutTerminalSession,
      refreshStaffCredentials,
      setStaffRolePin,
      resetStaffRolePin,
      toggleStaffRoleAccess,
      revokeStaffRoleSessions,
      endStaffSessionById,
      addStaffMember,
      toggleStaffActive,
      toggleOnboardingStep,
      dismissOnboardingModal,
      resetDemoData,
      toasts,
      showToast,
      dismissToast,
    }),
    [
      store,
      isLiveSupabase,
      dataSourceMode,
      dbConnectionWarning,
      connectionStatus,
      isSyncing,
      refreshFromDatabase,
      registerRealtimeScope,
      fetchPublicOrderById,
      fetchPublicSessionBill,
      uploadImageAsset,
      cart,
      addToCart,
      updateCartQuantity,
      removeFromCart,
      clearCart,
      getOpenSessionsForTable,
      getSessionById,
      getBillForSession,
      openTableSession,
      closeTableSessionById,
      getOrderById,
      createDineInOrder,
      createWhatsAppOrder,
      updateOrderStatus,
      cancelOrderWithReason,
      updateOrderInternalNote,
      acceptOrderInKitchen,
      startPreparingInKitchen,
      rejectOrderInKitchen,
      updateKitchenAssignmentStatus,
      addKitchenStation,
      updateKitchenStation,
      assignDishToStation,
      toggleDishAvailability,
      recordBillPayment,
      closeBillAndSession,
      undoRecentPayment,
      undoRecentBillClosure,
      createWaiterCall,
      acknowledgeWaiterCall,
      resolveWaiterCall,
      addTable,
      updateTable,
      deleteTable,
      addMenuItem,
      updateMenuItem,
      deleteMenuItem,
      addCategory,
      updateCategory,
      deleteCategory,
      assignDishToCategory,
      updateRestaurantConfig,
      ownerAuthReady,
      adminSession,
      kitchenSession,
      counterSession,
      passwordRecoveryMode,
      passwordRecoveryError,
      ownerRegistered,
      ownerStatusLoading,
      ownerStatusError,
      refreshOwnerRegistrationStatus,
      registerOwner,
      signInOwner,
      signOutOwner,
      sendOwnerPasswordReset,
      changeOwnerPassword,
      completeOwnerPasswordReset,
      loginTerminalByPin,
      setTerminalShiftActive,
      setKitchenTerminalStation,
      logoutTerminalSession,
      refreshStaffCredentials,
      setStaffRolePin,
      resetStaffRolePin,
      toggleStaffRoleAccess,
      revokeStaffRoleSessions,
      endStaffSessionById,
      addStaffMember,
      toggleStaffActive,
      toggleOnboardingStep,
      dismissOnboardingModal,
      resetDemoData,
      toasts,
      showToast,
      dismissToast,
    ]
  );

  return <DineStoreContext.Provider value={value}>{children}</DineStoreContext.Provider>;
};

export function useDineStore(): DineStoreContextValue {
  const ctx = useContext(DineStoreContext);
  if (!ctx) {
    throw new Error('useDineStore must be used within a DineStoreProvider');
  }
  return ctx;
}

export function useRealtimeScope(scope: RealtimeScope, orderCodeFilter?: string) {
  const { registerRealtimeScope } = useDineStore();
  useEffect(() => {
    return registerRealtimeScope(scope, orderCodeFilter);
  }, [registerRealtimeScope, scope, orderCodeFilter]);
}
