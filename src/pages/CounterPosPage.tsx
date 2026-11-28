import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  BellRing,
  CheckCircle2,
  ClipboardList,
  CreditCard,
  Lock,
  LogOut,
  Receipt,
  RotateCcw,
  Search,
  ShieldCheck,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { useDineStore, useRealtimeScope } from '../context/DineStoreContext';
import { ConnectionStatusBadge } from '../components/ConnectionStatusBadge';
import { BillPaymentMethod, BillRecord, OrderRecord } from '../types/restaurant';
import {
  formatDateTime,
  formatElapsedDuration,
  formatINR,
  formatTableDisplay,
  formatTimeShort,
} from '../utils/formatters';
import {
  playCounterOrderSound,
  playWaiterCallSound,
  unlockOperationalAudio,
} from '../utils/soundAlerts';
import {
  BillStatusBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
  WaiterCallStatusBadge,
} from '../components/StatusBadge';

type CounterTab = 'orders' | 'bills' | 'stock' | 'waiter';

const PAYMENT_METHODS: BillPaymentMethod[] = ['Cash', 'UPI', 'Card'];

export const CounterPosPage: React.FC = () => {
  useRealtimeScope('counter');

  const {
    restaurant,
    menuItems,
    tableSessions,
    orders,
    bills,
    payments,
    waiterCalls,
    counterSession,
    isSupabaseMode,
    isSupabaseAuthEnabled,
    loginTerminalByPin,
    logoutTerminalSession,
    updateOrderStatus,
    cancelOrderWithReason,
    recordBillPayment,
    closeBillAndSession,
    undoRecentPayment,
    undoRecentBillClosure,
    toggleDishAvailability,
    acknowledgeWaiterCall,
    resolveWaiterCall,
    showToast,
  } = useDineStore();

  // Login state (zero hardcoded PINs; fixed to Spice Garden)
  const [pinInput, setPinInput] = useState('');
  const [staffNameInput, setStaffNameInput] = useState('Front Counter Cashier');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // POS state
  const [activeTab, setActiveTab] = useState<CounterTab>('bills');
  const [soundEnabled, setSoundEnabled] = useState(restaurant.counterAlertSoundEnabled);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [search, setSearch] = useState('');

  // Cancel Order modal
  const [cancelTarget, setCancelTarget] = useState<OrderRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Payment Collector modal (Cash / UPI / Card with mandatory manual confirmation)
  const [payBillTarget, setPayBillTarget] = useState<BillRecord | null>(null);
  const [payMethod, setPayMethod] = useState<BillPaymentMethod>('UPI');
  const [payAmount, setPayAmount] = useState('');
  const [payNote, setPayNote] = useState('');
  const [payManuallyConfirmed, setPayManuallyConfirmed] = useState(false);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const paymentIdempotencyKeyRef = useRef<string>('');

  const prevWaiterCountRef = useRef(0);
  const prevOrderCountRef = useRef(orders.length);

  useEffect(() => {
    document.title = `Counter POS — ${restaurant.name} | Intrahelp Dine`;
  }, [restaurant.name]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  const sessionMap = useMemo(
    () => new Map(tableSessions.map((s) => [s.id, s])),
    [tableSessions]
  );

  const activeWaiterCalls = useMemo(
    () => waiterCalls.filter((w) => w.status !== 'resolved'),
    [waiterCalls]
  );

  // Live audio alerts for incoming table assistance calls and new orders
  useEffect(() => {
    if (!counterSession || !soundEnabled || !audioUnlocked) {
      prevWaiterCountRef.current = activeWaiterCalls.length;
      prevOrderCountRef.current = orders.length;
      return;
    }
    if (activeWaiterCalls.length > prevWaiterCountRef.current) {
      playWaiterCallSound();
    } else if (orders.length > prevOrderCountRef.current) {
      playCounterOrderSound();
    }
    prevWaiterCountRef.current = activeWaiterCalls.length;
    prevOrderCountRef.current = orders.length;
  }, [counterSession, soundEnabled, audioUnlocked, activeWaiterCalls.length, orders.length]);

  const handleEnableAudio = async () => {
    const next = !soundEnabled || !audioUnlocked;
    setSoundEnabled(next);
    if (next) {
      const ok = await unlockOperationalAudio();
      setAudioUnlocked(ok);
      if (ok) {
        playCounterOrderSound();
        showToast({ type: 'success', title: 'Counter sound alerts active' });
      }
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggingIn) return;
    setLoginError('');
    setLoggingIn(true);
    try {
      const result = await loginTerminalByPin({
        role: 'counter',
        restaurantSlug: restaurant.slug,
        pin: pinInput,
        staffName: staffNameInput,
      });
      if (!result.ok) {
        setLoginError(result.error || 'Invalid Counter PIN. Please try again.');
        return;
      }
      setPinInput('');
      const ok = await unlockOperationalAudio();
      setAudioUnlocked(ok);
    } finally {
      setLoggingIn(false);
    }
  };

  const openPaymentModal = (bill: BillRecord) => {
    setPayBillTarget(bill);
    setPayMethod('UPI');
    setPayAmount(String(bill.balanceDue > 0 ? bill.balanceDue : bill.grandTotal));
    setPayNote('');
    setPayManuallyConfirmed(false);
    paymentIdempotencyKeyRef.current = `idem_pay_${bill.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  };

  const handleConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payBillTarget || !counterSession || submittingPayment || !payManuallyConfirmed) return;
    const parsed = Number(payAmount);
    if (!Number.isFinite(parsed) || parsed <= 0) return;
    setSubmittingPayment(true);
    try {
      const recorded = await recordBillPayment({
        billId: payBillTarget.id,
        amount: parsed,
        method: payMethod,
        manuallyConfirmed: true,
        note: payNote,
        recordedBy: counterSession.staffName,
        recordedRole: 'COUNTER',
        idempotencyKey: paymentIdempotencyKeyRef.current,
      });
      if (recorded) {
        setPayBillTarget(null);
        setPayManuallyConfirmed(false);
      }
    } finally {
      setSubmittingPayment(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget || !counterSession) return;
    const ok = await cancelOrderWithReason(
      cancelTarget.id,
      cancelReason.trim() || 'Cancelled at Counter POS',
      { name: counterSession.staffName, role: 'COUNTER' }
    );
    if (ok) {
      setCancelTarget(null);
      setCancelReason('');
    }
  };

  const openBills = useMemo(
    () => bills.filter((b) => b.status !== 'closed' && b.status !== 'voided'),
    [bills]
  );
  const recentClosedBills = useMemo(
    () => bills.filter((b) => b.status === 'closed').slice(0, 12),
    [bills]
  );
  const outOfStockDishes = useMemo(() => menuItems.filter((m) => !m.available), [menuItems]);

  // COUNTER LOGIN GATE — Server-verified 6-digit PIN managed by Owner
  if (!counterSession) {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-[#FAF8F5] px-4 py-10 text-[#1C1917]">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-[#E7E0D6] bg-white p-6 shadow-xs sm:p-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1C1917] text-white">
                <Receipt className="h-5 w-5 text-[#FDBA74]" />
              </span>
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-[#C2410C] uppercase">
                  Intrahelp Dine · Counter POS
                </p>
                <h1 className="font-display text-xl font-semibold text-[#1C1917]">
                  Counter / Billing Login
                </h1>
              </div>
            </div>
            <Link to="/" className="text-xs font-medium text-[#78716C] hover:text-[#1C1917]">
              Home
            </Link>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-[#57534E]">
            Enter the dedicated 6-digit <strong>Counter PIN</strong> for{' '}
            <strong className="text-[#C2410C]">{restaurant.name}</strong> configured by the Owner
            under <strong>Staff Access Management</strong>. Owner credentials and Kitchen PINs are
            not accepted here.
          </p>

          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-3 text-xs text-[#57534E]">
            <span>
              {isSupabaseAuthEnabled
                ? `${restaurant.name} · Server-verified Counter PIN`
                : 'Supabase backend connection required to verify Counter PIN.'}
            </span>
            <ConnectionStatusBadge compact />
          </div>

          <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="pos-pin" className="block text-xs font-medium text-[#57534E]">
                6-Digit Counter PIN
              </label>
              <input
                id="pos-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                autoComplete="off"
                autoFocus
                required
                value={pinInput}
                onChange={(e) => {
                  setPinInput(e.target.value.replace(/[^\d]/g, ''));
                  if (loginError) setLoginError('');
                }}
                placeholder="••••••"
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 font-mono text-lg tracking-[0.25em] text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="pos-name" className="block text-xs font-medium text-[#57534E]">
                Cashier Name
              </label>
              <input
                id="pos-name"
                type="text"
                value={staffNameInput}
                onChange={(e) => setStaffNameInput(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
              />
            </div>

            {loginError && (
              <p
                role="alert"
                className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
              >
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={!isSupabaseAuthEnabled || loggingIn || pinInput.length !== 6}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#EA580C] px-4 py-3 text-sm font-semibold text-white hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {loggingIn ? 'Verifying Counter PIN...' : 'Open Counter POS'}
            </button>
          </form>

          <p className="mt-4 text-center text-[11px] text-[#78716C]">
            Counter sessions can manage orders, table bills, and counter payments only.
          </p>
        </div>
      </div>
    );
  }

  const tabs: {
    id: CounterTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    {
      id: 'orders',
      label: 'Orders',
      icon: ClipboardList,
      badge: orders.filter(
        (o) =>
          o.orderStatus !== 'SERVED' &&
          o.orderStatus !== 'CANCELLED' &&
          o.orderStatus !== 'REJECTED'
      ).length,
    },
    { id: 'bills', label: 'Table Bills', icon: Receipt, badge: openBills.length },
    { id: 'stock', label: 'Out of Stock', icon: Ban, badge: outOfStockDishes.length },
    { id: 'waiter', label: 'Table Requests', icon: BellRing, badge: activeWaiterCalls.length },
  ];

  const canUndoTimestamp = (iso?: string) => {
    if (!iso) return false;
    return (nowMs - new Date(iso).getTime()) / 60000 <= restaurant.undoWindowMinutes;
  };

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
      {/* POS Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[#E7E0D6] bg-white px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#1C1917] text-white">
              <Receipt className="h-4 w-4 text-[#FDBA74]" />
            </span>
            <div>
              <h1 className="font-display text-base font-bold leading-tight text-[#1C1917]">
                {restaurant.name} · Counter POS
              </h1>
              <p className="text-[11px] text-[#78716C]">
                {counterSession.staffName} ·{' '}
                {isSupabaseMode ? 'Supabase Live' : 'Local Sync Mode'}
              </p>
            </div>
          </div>

          <nav aria-label="Counter POS tabs" className="flex flex-wrap items-center gap-1.5">
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#1C1917] text-white'
                      : 'border border-[#E7E0D6] bg-[#FAF8F5] text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                        tab.id === 'waiter'
                          ? 'bg-[#DC2626] text-white'
                          : active
                            ? 'bg-[#EA580C] text-white'
                            : 'bg-[#E7E0D6] text-[#1C1917]'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex flex-wrap items-center gap-2">
            <ConnectionStatusBadge showRefresh />
            <button
              type="button"
              onClick={handleEnableAudio}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold ${
                soundEnabled && audioUnlocked
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                  : 'border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412]'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              {soundEnabled && audioUnlocked ? 'Alerts On' : 'Enable Sound'}
            </button>
            <button
              type="button"
              onClick={() => logoutTerminalSession('counter')}
              className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0D6] px-2.5 py-1.5 text-xs font-medium text-[#57534E] hover:bg-[#FEF2F2] hover:text-[#DC2626]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      {/* Live Visual Banner for Incoming Table Assistance Calls */}
      {activeWaiterCalls.length > 0 && activeTab !== 'waiter' && (
        <div className="border-b border-[#FCA5A5] bg-[#FEF2F2] px-4 py-2.5 sm:px-6">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs text-[#991B1B]">
            <div className="flex items-center gap-2 font-semibold">
              <BellRing className="h-4 w-4 text-[#DC2626]" />
              <span>
                {activeWaiterCalls.length} Active Table{' '}
                {activeWaiterCalls.length === 1 ? 'Request' : 'Requests'}:{' '}
                {activeWaiterCalls
                  .map((w) => `${formatTableDisplay(w.tableCode)} (${w.reason})`)
                  .join(' · ')}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('waiter')}
              className="rounded-md bg-[#DC2626] px-3 py-1 text-xs font-semibold text-white hover:bg-[#B91C1C]"
            >
              Respond Now
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* TAB 1: ORDERS */}
        {activeTab === 'orders' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#1C1917]">
                  Live Counter Orders
                </h2>
                <p className="text-xs text-[#57534E]">
                  Mark READY orders as SERVED after floor handoff, or cancel open orders with a
                  reason.
                </p>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search order ID or table..."
                  className="w-full rounded-lg border border-[#E7E0D6] bg-white py-2 pr-3 pl-9 text-xs text-[#1C1917] focus:border-[#EA580C] focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-[#E7E0D6] bg-white">
              {orders.length === 0 ? (
                <div className="px-6 py-12 text-center text-sm text-[#78716C]">
                  No orders yet. Orders from Table QR scans appear here automatically.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[860px] border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E7E0D6] bg-[#FAF8F5] font-semibold text-[#57534E]">
                        <th className="px-4 py-3">Order &amp; Table</th>
                        <th className="px-4 py-3">Items</th>
                        <th className="px-4 py-3 text-right">Amount</th>
                        <th className="px-4 py-3">Order Status</th>
                        <th className="px-4 py-3">Bill Payment</th>
                        <th className="px-4 py-3">Time</th>
                        <th className="px-4 py-3 text-right">Counter Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F3EFE9]">
                      {orders
                        .filter((o) => {
                          const q = search.trim().toLowerCase();
                          if (!q) return true;
                          return `${o.id} ${o.tableNumber} ${o.customerName}`
                            .toLowerCase()
                            .includes(q);
                        })
                        .map((order) => {
                          const isFinished =
                            order.orderStatus === 'SERVED' ||
                            order.orderStatus === 'CANCELLED' ||
                            order.orderStatus === 'REJECTED';
                          const isReady = order.orderStatus === 'READY';
                          return (
                            <tr key={order.id} className="hover:bg-[#FAF8F5]/75">
                              <td className="px-4 py-3">
                                <p className="font-mono font-semibold text-[#1C1917]">{order.id}</p>
                                <p className="text-[11px] text-[#57534E]">
                                  {formatTableDisplay(order.tableNumber)} · {order.customerName}
                                </p>
                              </td>
                              <td className="max-w-xs px-4 py-3 text-[#1C1917]">
                                {order.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                              </td>
                              <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                                {formatINR(order.totalAmount)}
                              </td>
                              <td className="px-4 py-3">
                                <OrderStatusBadge status={order.orderStatus} />
                              </td>
                              <td className="px-4 py-3">
                                <PaymentStatusBadge status={order.paymentStatus} />
                              </td>
                              <td className="px-4 py-3 font-mono text-[#78716C] tabular-nums">
                                {formatTimeShort(order.createdAt)}
                              </td>
                              <td className="px-4 py-3 text-right">
                                <div className="inline-flex items-center gap-1.5">
                                  {isReady && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateOrderStatus(
                                          order.id,
                                          'SERVED',
                                          'Served to table and confirmed at Counter POS.',
                                          {
                                            name: counterSession.staffName,
                                            role: 'COUNTER',
                                          }
                                        )
                                      }
                                      className="rounded-md bg-[#15803D] px-2.5 py-1.5 font-semibold text-white hover:bg-[#166534]"
                                    >
                                      Mark SERVED
                                    </button>
                                  )}
                                  {!isFinished && !isReady && (
                                    <span className="rounded-md border border-[#E7E0D6] bg-[#FAF8F5] px-2 py-1 text-[11px] text-[#78716C]">
                                      In Kitchen
                                    </span>
                                  )}
                                  {!isFinished && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCancelTarget(order);
                                        setCancelReason('');
                                      }}
                                      className="rounded-md border border-[#FCA5A5] bg-white px-2.5 py-1.5 font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                                    >
                                      Cancel
                                    </button>
                                  )}
                                  {isFinished && <span className="text-[#A8A29E]">—</span>}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: TABLE BILLS & COUNTER PAYMENT COLLECTION */}
        {activeTab === 'bills' && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-semibold text-[#1C1917]">
                  Active Table Bills ({openBills.length})
                </h2>
                <p className="text-xs text-[#57534E]">
                  Pay-at-Counter billing per table session. Record Cash, UPI, or Card receipts with
                  partial/split payment support and close the session once paid in full.
                </p>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-1.5 text-[11px] font-semibold text-[#166534]">
                <ShieldCheck className="h-3.5 w-3.5" />
                Manual Counter Payment Recording · Cash / UPI / Card
              </span>
            </div>

            {openBills.length === 0 ? (
              <div className="rounded-2xl border border-[#E7E0D6] bg-white px-6 py-14 text-center">
                <Receipt className="mx-auto h-8 w-8 text-[#A8A29E]" />
                <p className="mt-3 text-sm font-semibold text-[#1C1917]">No open table bills</p>
                <p className="mt-1 text-xs text-[#57534E]">
                  When guests scan a table QR and place orders, their consolidated table bill opens
                  here automatically.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {openBills.map((bill) => {
                  const session = sessionMap.get(bill.sessionId);
                  const billOrders = orders.filter(
                    (o) =>
                      o.sessionId === bill.sessionId &&
                      o.orderStatus !== 'CANCELLED' &&
                      o.orderStatus !== 'REJECTED'
                  );
                  const billPayments = payments.filter((p) => p.billId === bill.id);
                  return (
                    <div
                      key={bill.id}
                      className="flex flex-col justify-between rounded-2xl border border-[#E7E0D6] bg-white p-5"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 border-b border-[#F3EFE9] pb-3.5">
                          <div>
                            <p className="font-mono text-lg font-bold text-[#1C1917]">
                              {formatTableDisplay(bill.tableCode)}
                            </p>
                            <p className="font-mono text-xs text-[#78716C]">
                              {bill.billNumber} · Session{' '}
                              <span className="font-semibold text-[#1C1917]">
                                {session?.sessionCode || bill.sessionId}
                              </span>{' '}
                              · {billOrders.length} {billOrders.length === 1 ? 'order' : 'orders'}
                            </p>
                          </div>
                          <div className="flex flex-col items-end gap-1">
                            <PaymentStatusBadge status={bill.paymentStatus} />
                            <BillStatusBadge status={bill.status} />
                          </div>
                        </div>

                        {/* Itemized Orders */}
                        <div className="mt-3 max-h-48 space-y-2 overflow-y-auto text-xs">
                          {billOrders.length === 0 ? (
                            <p className="text-[#78716C]">Session open — awaiting first order.</p>
                          ) : (
                            billOrders.map((ord) => (
                              <div
                                key={ord.id}
                                className="rounded-lg border border-[#F3EFE9] bg-[#FAF8F5]/60 p-2.5"
                              >
                                <div className="mb-1 flex items-center justify-between gap-2">
                                  <span className="font-mono text-[11px] font-semibold text-[#57534E]">
                                    {ord.id} · {ord.customerName}
                                  </span>
                                  <OrderStatusBadge status={ord.orderStatus} />
                                </div>
                                {ord.items.map((item, idx) => (
                                  <div
                                    key={`${ord.id}_${item.dishId}_${idx}`}
                                    className="flex items-center justify-between gap-2 py-0.5"
                                  >
                                    <span className="truncate text-[#1C1917]">
                                      {item.name}{' '}
                                      <span className="font-mono text-[#78716C]">
                                        × {item.quantity} ({formatINR(item.price)})
                                      </span>
                                    </span>
                                    <span className="font-mono font-medium tabular-nums">
                                      {formatINR(item.subtotal)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ))
                          )}
                        </div>

                        {/* Totals Breakdown */}
                        <div className="mt-3 space-y-1 border-t border-[#E7E0D6] pt-3 text-xs">
                          <div className="flex justify-between text-[#57534E]">
                            <span>Subtotal</span>
                            <span className="font-mono tabular-nums">{formatINR(bill.subtotal)}</span>
                          </div>
                          <div className="flex justify-between text-[#57534E]">
                            <span>GST ({bill.gstPercent}%)</span>
                            <span className="font-mono tabular-nums">
                              {formatINR(bill.gstAmount)}
                            </span>
                          </div>
                          {bill.serviceChargePercent > 0 && (
                            <div className="flex justify-between text-[#57534E]">
                              <span>Service Charge ({bill.serviceChargePercent}%)</span>
                              <span className="font-mono tabular-nums">
                                {formatINR(bill.serviceChargeAmount)}
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between pt-1.5 text-sm font-bold text-[#1C1917]">
                            <span>Grand Total</span>
                            <span className="font-mono tabular-nums">
                              {formatINR(bill.grandTotal)}
                            </span>
                          </div>
                          <div className="flex justify-between text-[#15803D]">
                            <span>Total Paid</span>
                            <span className="font-mono font-semibold tabular-nums">
                              {formatINR(bill.amountPaid)}
                            </span>
                          </div>
                          <div className="flex justify-between font-semibold text-[#C2410C]">
                            <span>Outstanding Balance</span>
                            <span className="font-mono tabular-nums">
                              {formatINR(bill.balanceDue)}
                            </span>
                          </div>
                        </div>

                        {/* Payment History on this Bill with Undo */}
                        {billPayments.length > 0 && (
                          <div className="mt-3 rounded-lg bg-[#FAF8F5] p-2.5 text-[11px]">
                            <p className="font-semibold text-[#57534E]">
                              Confirmed Counter Payments
                            </p>
                            <ul className="mt-1.5 space-y-1">
                              {billPayments.map((p) => (
                                <li
                                  key={p.id}
                                  className="flex items-center justify-between gap-2"
                                >
                                  <span className="truncate text-[#1C1917]">
                                    {p.paymentMethod} ·{' '}
                                    <span className="font-mono">{formatINR(p.amount)}</span>{' '}
                                    <span className="text-[#78716C]">({p.paymentStatus})</span>
                                  </span>
                                  {p.paymentStatus === 'PAID' && canUndoTimestamp(p.createdAt) && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void undoRecentPayment(p.id, {
                                          name: counterSession.staffName,
                                          role: 'COUNTER',
                                        })
                                      }
                                      className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#C2410C] hover:underline"
                                    >
                                      <RotateCcw className="h-3 w-3" />
                                      Undo
                                    </button>
                                  )}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>

                      <div className="mt-4 flex flex-wrap gap-2 border-t border-[#F3EFE9] pt-3.5">
                        {bill.balanceDue > 0 && (
                          <button
                            type="button"
                            onClick={() => openPaymentModal(bill)}
                            className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#C2410C]"
                          >
                            <CreditCard className="h-4 w-4" />
                            Collect Payment ({formatINR(bill.balanceDue)})
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={bill.balanceDue > 0}
                          onClick={() =>
                            void closeBillAndSession(bill.id, {
                              name: counterSession.staffName,
                              role: 'COUNTER',
                            })
                          }
                          className="flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#166534] disabled:cursor-not-allowed disabled:bg-[#E7E0D6] disabled:text-[#78716C]"
                        >
                          <CheckCircle2 className="h-4 w-4" />
                          Close Table Session
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Recently Closed Bills with Undo within window */}
            {recentClosedBills.length > 0 && (
              <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
                <h3 className="text-sm font-semibold text-[#1C1917]">
                  Recently Closed Table Sessions (Undo available within{' '}
                  {restaurant.undoWindowMinutes} mins)
                </h3>
                <div className="mt-3 divide-y divide-[#F3EFE9] text-xs">
                  {recentClosedBills.map((bill) => (
                    <div
                      key={bill.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div>
                        <span className="font-mono font-semibold text-[#1C1917]">
                          {bill.billNumber}
                        </span>{' '}
                        · {formatTableDisplay(bill.tableCode)} ·{' '}
                        <span className="font-mono font-semibold tabular-nums">
                          {formatINR(bill.grandTotal)}
                        </span>
                        <span className="ml-2 text-[#78716C]">
                          Closed {bill.closedAt ? formatDateTime(bill.closedAt) : ''}
                        </span>
                      </div>
                      {canUndoTimestamp(bill.closedAt) && (
                        <button
                          type="button"
                          onClick={() =>
                            void undoRecentBillClosure(bill.id, {
                              name: counterSession.staffName,
                              role: 'COUNTER',
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-md border border-[#E7E0D6] px-2.5 py-1 text-xs font-semibold text-[#C2410C] hover:bg-[#FFF7ED]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Undo Closure
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 3: OUT OF STOCK */}
        {activeTab === 'stock' && (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#1C1917]">
                Out-of-Stock Management
              </h2>
              <p className="text-xs text-[#57534E]">
                Restore dishes back to the digital menu or mark items unavailable in real time.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {[...menuItems]
                .sort((a, b) => Number(a.available) - Number(b.available))
                .map((dish) => (
                  <div
                    key={dish.id}
                    className={`flex items-center justify-between gap-3 rounded-xl border p-4 ${
                      dish.available
                        ? 'border-[#E7E0D6] bg-white'
                        : 'border-[#FCA5A5] bg-[#FEF2F2]/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#1C1917]">{dish.name}</p>
                      <p className="font-mono text-xs text-[#78716C] tabular-nums">
                        {formatINR(dish.price)} ·{' '}
                        <span className={dish.available ? 'text-[#15803D]' : 'text-[#B91C1C]'}>
                          {dish.available ? 'In Stock' : 'Out of Stock'}
                        </span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        toggleDishAvailability(dish.id, !dish.available, {
                          name: counterSession.staffName,
                          role: 'COUNTER',
                        })
                      }
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                        dish.available
                          ? 'border border-[#E7E0D6] bg-[#FAF8F5] text-[#57534E] hover:border-[#FCA5A5] hover:text-[#B91C1C]'
                          : 'bg-[#15803D] text-white hover:bg-[#166534]'
                      }`}
                    >
                      {dish.available ? 'Mark Out' : 'Restore'}
                    </button>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* TAB 4: TABLE ASSISTANCE REQUESTS */}
        {activeTab === 'waiter' && (
          <div className="space-y-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#1C1917]">
                Live Table Assistance Requests ({activeWaiterCalls.length} Active)
              </h2>
              <p className="text-xs text-[#57534E]">
                Respond to guest table assistance calls. Status updates live on the guest&apos;s
                menu screen.
              </p>
            </div>

            {waiterCalls.length === 0 ? (
              <div className="rounded-2xl border border-[#E7E0D6] bg-white px-6 py-12 text-center text-sm text-[#78716C]">
                No table assistance requests yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {waiterCalls.map((call) => (
                  <div
                    key={call.id}
                    className={`rounded-xl border p-5 ${
                      call.status === 'requested'
                        ? 'border-[#FCA5A5] bg-[#FEF2F2]'
                        : call.status === 'acknowledged'
                          ? 'border-[#FDE68A] bg-[#FFFBEB]'
                          : 'border-[#E7E0D6] bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-lg font-bold text-[#1C1917]">
                          {formatTableDisplay(call.tableCode)}
                        </p>
                        <p className="text-xs font-medium text-[#57534E]">{call.reason}</p>
                        <p className="mt-1 font-mono text-[11px] text-[#78716C] tabular-nums">
                          {formatTimeShort(call.createdAt)} ·{' '}
                          {call.status !== 'resolved'
                            ? `Waiting ${formatElapsedDuration(call.createdAt, nowMs)}`
                            : `Resolved by ${call.resolvedBy || 'Counter Staff'}`}
                        </p>
                      </div>
                      <WaiterCallStatusBadge status={call.status} />
                    </div>

                    {call.status !== 'resolved' && (
                      <div className="mt-4 flex gap-2">
                        {call.status === 'requested' && (
                          <button
                            type="button"
                            onClick={() => acknowledgeWaiterCall(call.id, counterSession.staffName)}
                            className="flex-1 rounded-lg bg-[#D97706] px-3 py-2 text-xs font-semibold text-white hover:bg-[#B45309]"
                          >
                            Acknowledge
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => resolveWaiterCall(call.id, counterSession.staffName)}
                          className="flex-1 rounded-lg bg-[#15803D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                        >
                          Mark Resolved
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>

      {/* COLLECT COUNTER PAYMENT MODAL (CASH / UPI / CARD + MANDATORY RECEIPT CONFIRMATION) */}
      {payBillTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Record Counter Payment"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/55 p-4 backdrop-blur-[2px]"
        >
          <form
            onSubmit={handleConfirmPayment}
            className="w-full max-w-md rounded-2xl border border-[#E7E0D6] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-semibold text-[#C2410C]">
                  {payBillTarget.billNumber} · {formatTableDisplay(payBillTarget.tableCode)}
                </p>
                <h3 className="mt-0.5 font-display text-lg font-semibold text-[#1C1917]">
                  Record Counter Payment
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPayBillTarget(null)}
                aria-label="Close payment modal"
                className="rounded-lg p-1 text-[#78716C] hover:bg-[#FAF8F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-4">
              <div className="flex items-center justify-between rounded-lg bg-[#FAF8F5] px-3.5 py-2.5 text-xs">
                <span className="text-[#57534E]">Outstanding Balance Due</span>
                <span className="font-mono text-base font-bold text-[#1C1917] tabular-nums">
                  {formatINR(payBillTarget.balanceDue)}
                </span>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#57534E]">
                  Payment Method (Counter Receipt)
                </span>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {PAYMENT_METHODS.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setPayMethod(m)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        payMethod === m
                          ? 'border-[#EA580C] bg-[#FFF7ED] text-[#9A3412]'
                          : 'border-[#E7E0D6] bg-white text-[#1C1917] hover:bg-[#FAF8F5]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="pos-pay-amount" className="text-xs font-medium text-[#57534E]">
                    Amount Received (Supports Partial / Split)
                  </label>
                  <button
                    type="button"
                    onClick={() => setPayAmount(String(payBillTarget.balanceDue))}
                    className="text-[11px] font-semibold text-[#C2410C] hover:underline"
                  >
                    Full Balance
                  </button>
                </div>
                <input
                  id="pos-pay-amount"
                  type="number"
                  min={1}
                  max={payBillTarget.balanceDue}
                  step="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 font-mono text-base font-semibold text-[#1C1917] tabular-nums focus:border-[#EA580C] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="pos-pay-note" className="block text-xs font-medium text-[#57534E]">
                  Receipt Note / UPI Last 4 Digits (Optional)
                </label>
                <input
                  id="pos-pay-note"
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. UPI soundbox verified or Cash tendered"
                  className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                />
              </div>

              {/* Mandatory Manual Receipt Confirmation */}
              <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] p-3 text-xs text-[#9A3412]">
                <input
                  type="checkbox"
                  checked={payManuallyConfirmed}
                  onChange={(e) => setPayManuallyConfirmed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 shrink-0 accent-[#EA580C]"
                />
                <span className="leading-relaxed">
                  <strong>I confirm this payment has actually been received</strong> at the
                  restaurant counter (manual counter recording — not gateway-verified).
                </span>
              </label>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPayBillTarget(null)}
                className="rounded-lg border border-[#E7E0D6] px-4 py-2 text-xs font-semibold text-[#57534E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingPayment || !payManuallyConfirmed}
                className="rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submittingPayment ? 'Recording Payment...' : `Record ${payMethod} Payment`}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CANCEL ORDER REASON MODAL */}
      {cancelTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Cancel Order"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/55 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E7E0D6] bg-white p-6 shadow-2xl">
            <div className="flex items-center gap-2 text-[#B91C1C]">
              <XCircle className="h-5 w-5" />
              <h3 className="font-display text-lg font-semibold text-[#1C1917]">
                Cancel Order {cancelTarget.id}?
              </h3>
            </div>
            <p className="mt-1.5 text-xs text-[#57534E]">
              Enter a cancellation reason. This updates the Kitchen Display, audit log, and open
              table bill automatically.
            </p>
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="e.g. Guest changed mind before cooking"
              className="mt-4 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-lg border border-[#E7E0D6] px-4 py-2 text-xs font-semibold text-[#57534E]"
              >
                Keep Order
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmCancel()}
                className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
              >
                Confirm Cancellation
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
