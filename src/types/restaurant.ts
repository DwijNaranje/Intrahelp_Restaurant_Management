export type DietaryType = 'veg' | 'non-veg';

export type FoodArtworkKey =
  | 'hero-spice-garden'
  | 'paneer-tikka'
  | 'veg-manchurian'
  | 'veg-manchurian-gravy'
  | 'chicken-tikka'
  | 'hara-bhara'
  | 'tandoori-prawns'
  | 'butter-chicken'
  | 'paneer-masala'
  | 'kadhai-paneer'
  | 'dal-tadka'
  | 'mutton-curry'
  | 'palak-paneer'
  | 'masala-dosa'
  | 'veg-biryani'
  | 'chicken-biryani'
  | 'mutton-biryani'
  | 'butter-naan'
  | 'garlic-naan'
  | 'tandoori-roti'
  | 'lachha-paratha'
  | 'hakka-noodles'
  | 'chilli-chicken'
  | 'cold-coffee'
  | 'lime-soda'
  | 'mango-lassi'
  | 'gulab-jamun'
  | 'brownie-icecream';

// Strictly 3 staff roles across the entire Restaurant Operating System
export type AdminRole = 'owner';
export type TerminalRole = 'kitchen' | 'counter';
export type StaffRole = 'owner' | 'kitchen' | 'counter';

export type OrderStatus =
  | 'NEW'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CANCELLED'
  | 'REJECTED';

export const ORDER_STATUS_LIST: OrderStatus[] = [
  'NEW',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'SERVED',
  'CANCELLED',
  'REJECTED',
];

export const ACTIVE_PROGRESS_STEPS: OrderStatus[] = [
  'NEW',
  'ACCEPTED',
  'PREPARING',
  'READY',
  'SERVED',
];

export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'VOIDED';

export type BillPaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID';

export type BillPaymentMethod = 'Cash' | 'UPI' | 'Card';

export type OrderPaymentMode = 'pay_after_meal';

export type OccupiedTablePolicy = 'auto_join' | 'prompt_join_or_separate' | 'new_session';

export interface StaffCredentialSummary {
  role: 'KITCHEN' | 'COUNTER';
  configured: boolean;
  accountStatus: 'active' | 'disabled';
  pinLastChangedAt?: string;
  lastLoginAt?: string;
  failedAttempts?: number;
  lockedUntil?: string;
}

export interface RestaurantConfig {
  id: string;
  slug: string;
  name: string;
  type: string;
  tagline: string;
  description: string;
  address: string;
  city: string;
  phone: string;
  whatsappNumber: string;
  isDemoWhatsapp: boolean;
  openingHours: string;
  currency: 'INR';
  logoMonogram: string;
  logoImage?: string;
  coverImage?: string;
  coverArtwork: FoodArtworkKey;
  tables: string[];
  // Restaurant OS operational settings
  gstPercent: number;
  serviceChargePercent: number;
  paymentMode: OrderPaymentMode;
  occupiedTablePolicy: OccupiedTablePolicy;
  waiterCallCooldownSeconds: number;
  kitchenAlertSoundEnabled: boolean;
  counterAlertSoundEnabled: boolean;
  undoWindowMinutes: number;
}

export interface Category {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  sortOrder: number;
}

export interface KitchenStation {
  id: string;
  restaurantId: string;
  name: string;
  code: string;
  description: string;
  enabled: boolean;
  sortOrder: number;
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  categoryId: string;
  stationId: string;
  name: string;
  description: string;
  price: number;
  dietary: DietaryType;
  available: boolean;
  featured: boolean;
  popular: boolean;
  imageUrl?: string;
  artworkKey: FoodArtworkKey;
  spiceLevel?: 'Mild' | 'Medium' | 'Rich' | 'None';
  servingNote?: string;
}

export interface TableRecord {
  id: string;
  restaurantId: string;
  code: string; // e.g., T01
  label: string; // e.g., Table 01
  capacity: number;
  section: string;
  active: boolean;
}

export type TableSessionStatus = 'open' | 'billing' | 'closed';

export interface TableSession {
  id: string;
  sessionCode: string;
  tableCode: string;
  guestName?: string;
  guestPhone?: string;
  status: TableSessionStatus;
  openedAt: string;
  closedAt?: string;
  closedBy?: string;
  billId: string;
}

export type KitchenAssignmentStatus = 'pending' | 'accepted' | 'preparing' | 'ready' | 'rejected';

export interface KitchenItemAssignment {
  id: string;
  orderId: string;
  stationId: string;
  stationName: string;
  items: {
    dishId: string;
    name: string;
    quantity: number;
    note?: string;
  }[];
  status: KitchenAssignmentStatus;
  startedAt?: string;
  readyAt?: string;
  updatedBy?: string;
  updatedAt: string;
}

export interface CartItem {
  dishId: string;
  quantity: number;
}

export interface CheckoutFormData {
  customerName: string;
  customerPhone: string;
  tableNumber: string;
  specialInstructions: string;
}

export interface OrderSnapshotItem {
  dishId: string;
  name: string;
  price: number;
  quantity: number;
  subtotal: number;
  stationId?: string;
  stationName?: string;
  note?: string;
}

export interface OrderStatusHistoryEntry {
  previousStatus?: OrderStatus;
  status: OrderStatus;
  timestamp: string;
  updatedBy: string;
  updatedByRole?: string;
  note?: string;
}

export interface OrderRecord {
  id: string;
  sessionId?: string;
  billId?: string;
  customerName: string;
  customerPhone: string;
  tableNumber: string;
  specialInstructions: string;
  items: OrderSnapshotItem[];
  totalAmount: number;
  checkoutChannel: 'dine_in' | 'whatsapp';
  paymentMethod: string;
  paymentStatus: PaymentStatus;
  orderStatus: OrderStatus;
  createdAt: string;
  updatedAt: string;
  acceptedAt?: string;
  readyAt?: string;
  servedAt?: string;
  transactionId?: string;
  internalNote?: string;
  statusNote?: string;
  cancellationReason?: string;
  whatsappHandoffOnly?: boolean;
  idempotencyKey?: string;
  version?: number;
  statusHistory: OrderStatusHistoryEntry[];
}

export type BillStatus = 'open' | 'partially_paid' | 'paid' | 'closed' | 'voided';

export interface BillRecord {
  id: string;
  billNumber: string;
  sessionId: string;
  tableCode: string;
  orderIds: string[];
  subtotal: number;
  gstPercent: number;
  gstAmount: number;
  serviceChargePercent: number;
  serviceChargeAmount: number;
  grandTotal: number;
  amountPaid: number;
  balanceDue: number;
  status: BillStatus;
  paymentStatus: BillPaymentStatus;
  createdAt: string;
  updatedAt: string;
  closedAt?: string;
  closedBy?: string;
}

export interface PaymentStatusHistoryEntry {
  status: PaymentStatus;
  timestamp: string;
  updatedBy: string;
  note?: string;
}

export interface PaymentRecord {
  id: string;
  transactionId: string;
  orderId: string;
  billId?: string;
  sessionId?: string;
  tableCode?: string;
  customerName: string;
  customerPhone: string;
  amount: number;
  paymentMethod: string;
  billPaymentMethod?: BillPaymentMethod;
  paymentStatus: PaymentStatus;
  createdAt: string;
  recordedBy: string;
  note?: string;
  manuallyConfirmed?: boolean;
  confirmedByRole?: string;
  isLegacyDemo?: boolean;
  idempotencyKey?: string;
  statusHistory?: PaymentStatusHistoryEntry[];
}

export interface CustomerRecord {
  id: string;
  fullName: string;
  phone: string;
  totalOrders: number;
  lastTableCode?: string;
  lastSeenAt: string;
}

export type WaiterCallStatus = 'requested' | 'acknowledged' | 'resolved';

export interface WaiterCall {
  id: string;
  tableCode: string;
  sessionId?: string;
  guestName?: string;
  reason: string;
  status: WaiterCallStatus;
  createdAt: string;
  acknowledgedAt?: string;
  acknowledgedBy?: string;
  resolvedAt?: string;
  resolvedBy?: string;
}

export interface StaffMember {
  id: string;
  fullName: string;
  email?: string;
  role: StaffRole;
  assignedStationId?: string;
  active: boolean;
  createdAt: string;
}

export interface StaffSession {
  id: string;
  staffName: string;
  role: StaffRole;
  stationId?: string;
  deviceLabel: string;
  shiftActive: boolean;
  startedAt: string;
  endedAt?: string;
}

export interface AuditLogEntry {
  id: string;
  action: string;
  entityType:
    | 'order'
    | 'bill'
    | 'payment'
    | 'session'
    | 'menu'
    | 'station'
    | 'waiter_call'
    | 'pin'
    | 'staff'
    | 'settings';
  entityId: string;
  actorName: string;
  actorRole: string;
  summary: string;
  timestamp: string;
}

export interface OnboardingProgress {
  completedStepIds: string[];
  dismissedModal: boolean;
  updatedAt: string;
}

export type ActivityEventType =
  | 'order_created_dine_in'
  | 'whatsapp_checkout_initiated'
  | 'order_status_updated'
  | 'kitchen_station_updated'
  | 'payment_recorded'
  | 'payment_voided'
  | 'bill_closed'
  | 'waiter_call_created'
  | 'waiter_call_updated'
  | 'table_session_updated'
  | 'menu_item_updated'
  | 'menu_item_created'
  | 'menu_item_deleted'
  | 'category_updated'
  | 'settings_updated'
  | 'pin_updated';

export interface ActivityEvent {
  id: string;
  type: ActivityEventType;
  timestamp: string;
  summary: string;
  actor: string;
  orderId?: string;
}

export interface SpiceGardenStoreData {
  config: RestaurantConfig;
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
  onboarding: OnboardingProgress;
  activity: ActivityEvent[];
}

export type DataSourceMode = 'supabase' | 'demo';

export interface AdminSession {
  role: AdminRole;
  ownerId?: string;
  email: string;
  displayName: string;
  restaurantId?: string;
  sessionId?: string;
  authUserId?: string;
  authProvider?: 'supabase' | 'demo';
}

export interface RoleTerminalSession {
  id: string;
  role: TerminalRole;
  restaurantSlug: string;
  staffName: string;
  stationId?: string;
  shiftActive: boolean;
  startedAt: string;
  expiresAt?: string;
  terminalToken?: string;
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}
