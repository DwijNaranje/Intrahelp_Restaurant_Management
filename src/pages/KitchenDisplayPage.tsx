import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  ChefHat,
  Clock,
  Flame,
  Lock,
  LogOut,
  PackageCheck,
  Play,
  Power,
  Search,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { useDineStore, useRealtimeScope } from '../context/DineStoreContext';
import { ConnectionStatusBadge } from '../components/ConnectionStatusBadge';
import { OrderStatusBadge } from '../components/StatusBadge';
import {
  formatElapsedDuration,
  formatTableDisplay,
  formatTimeShort,
  getElapsedMinutes,
} from '../utils/formatters';
import {
  playKitchenNewOrderSound,
  requestScreenWakeLock,
  unlockOperationalAudio,
  WakeLockController,
} from '../utils/soundAlerts';
import { KitchenItemAssignment, OrderRecord } from '../types/restaurant';

export const KitchenDisplayPage: React.FC = () => {
  useRealtimeScope('kitchen');

  const {
    restaurant,
    kitchenStations,
    menuItems,
    orders,
    kitchenAssignments,
    kitchenSession,
    isSupabaseMode,
    isSupabaseAuthEnabled,
    loginTerminalByPin,
    setTerminalShiftActive,
    setKitchenTerminalStation,
    logoutTerminalSession,
    acceptOrderInKitchen,
    startPreparingInKitchen,
    rejectOrderInKitchen,
    updateKitchenAssignmentStatus,
    updateOrderStatus,
    toggleDishAvailability,
    showToast,
  } = useDineStore();

  // Login form state (zero hardcoded PINs; fixed to Spice Garden)
  const [pinInput, setPinInput] = useState('');
  const [staffNameInput, setStaffNameInput] = useState('Head Kitchen Display');
  const [loginStationId, setLoginStationId] = useState('all');
  const [loginError, setLoginError] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // KDS operational state
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [soundEnabled, setSoundEnabled] = useState(restaurant.kitchenAlertSoundEnabled);
  const [audioUnlocked, setAudioUnlocked] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const wakeLockRef = useRef<WakeLockController | null>(null);

  const [stockDrawerOpen, setStockDrawerOpen] = useState(false);
  const [stockSearch, setStockSearch] = useState('');
  const [rejectTarget, setRejectTarget] = useState<OrderRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const knownNewOrderIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    document.title = `Kitchen Display System — ${restaurant.name} | Intrahelp Dine`;
  }, [restaurant.name]);

  // Live 1-second timer tick for all KDS elapsed counters
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Release wake lock on unmount
  useEffect(() => {
    return () => {
      if (wakeLockRef.current) {
        void wakeLockRef.current.release();
        wakeLockRef.current = null;
      }
    };
  }, []);

  const selectedStationId = kitchenSession?.stationId || 'all';
  const enabledStations = useMemo(
    () => kitchenStations.filter((s) => s.enabled).sort((a, b) => a.sortOrder - b.sortOrder),
    [kitchenStations]
  );

  // Filter orders relevant to selected station
  const assignmentsByOrder = useMemo(() => {
    const map = new Map<string, KitchenItemAssignment[]>();
    kitchenAssignments.forEach((a) => {
      const list = map.get(a.orderId) || [];
      list.push(a);
      map.set(a.orderId, list);
    });
    return map;
  }, [kitchenAssignments]);

  const activeKdsOrders = useMemo(() => {
    return orders
      .filter((o) => {
        if (
          o.orderStatus === 'SERVED' ||
          o.orderStatus === 'CANCELLED' ||
          o.orderStatus === 'REJECTED'
        ) {
          return false;
        }
        if (selectedStationId === 'all') return true;
        const assigns = assignmentsByOrder.get(o.id) || [];
        return assigns.some((a) => a.stationId === selectedStationId && a.status !== 'rejected');
      })
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  }, [orders, selectedStationId, assignmentsByOrder]);

  const newOrders = useMemo(
    () => activeKdsOrders.filter((o) => o.orderStatus === 'NEW'),
    [activeKdsOrders]
  );

  const cookingOrders = useMemo(
    () =>
      activeKdsOrders.filter((o) => {
        if (selectedStationId !== 'all') {
          const stAssign = (assignmentsByOrder.get(o.id) || []).find(
            (a) => a.stationId === selectedStationId
          );
          if (stAssign && stAssign.status === 'ready') return false;
        }
        return o.orderStatus === 'ACCEPTED' || o.orderStatus === 'PREPARING';
      }),
    [activeKdsOrders, selectedStationId, assignmentsByOrder]
  );

  const readyOrders = useMemo(
    () =>
      activeKdsOrders.filter((o) => {
        if (selectedStationId !== 'all') {
          const stAssign = (assignmentsByOrder.get(o.id) || []).find(
            (a) => a.stationId === selectedStationId
          );
          if (stAssign && stAssign.status === 'ready') return true;
        }
        return o.orderStatus === 'READY';
      }),
    [activeKdsOrders, selectedStationId, assignmentsByOrder]
  );

  // Sound alert when new orders arrive or persist unaccepted while shift is active
  useEffect(() => {
    if (!kitchenSession || !kitchenSession.shiftActive || !soundEnabled || !audioUnlocked) return;

    const currentIds = new Set(newOrders.map((o) => o.id));
    let hasBrandNew = false;
    currentIds.forEach((id) => {
      if (!knownNewOrderIdsRef.current.has(id)) hasBrandNew = true;
    });
    knownNewOrderIdsRef.current = currentIds;

    if (hasBrandNew) {
      playKitchenNewOrderSound();
    }

    if (newOrders.length === 0) return;
    const repeatInterval = window.setInterval(() => {
      playKitchenNewOrderSound();
    }, 12000);

    return () => window.clearInterval(repeatInterval);
  }, [kitchenSession, newOrders, soundEnabled, audioUnlocked]);

  const handleStartShift = async () => {
    const unlocked = await unlockOperationalAudio();
    setAudioUnlocked(unlocked);
    const lock = await requestScreenWakeLock();
    if (lock) {
      wakeLockRef.current = lock;
      setWakeLockActive(true);
    }
    setTerminalShiftActive('kitchen', true);
    if (unlocked && soundEnabled) {
      playKitchenNewOrderSound();
    }
    showToast({
      type: 'success',
      title: 'Kitchen Shift Active',
      description: lock
        ? 'Audio alerts enabled and tablet screen wake lock active.'
        : 'Audio alerts enabled. Ready to receive live orders.',
    });
  };

  const handleEndShift = async () => {
    if (wakeLockRef.current) {
      await wakeLockRef.current.release();
      wakeLockRef.current = null;
      setWakeLockActive(false);
    }
    setTerminalShiftActive('kitchen', false);
    showToast({ type: 'info', title: 'Kitchen shift paused' });
  };

  const handleToggleSound = async () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (next && !audioUnlocked) {
      const ok = await unlockOperationalAudio();
      setAudioUnlocked(ok);
      if (ok) playKitchenNewOrderSound();
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loggingIn) return;
    setLoginError('');
    setLoggingIn(true);
    try {
      const result = await loginTerminalByPin({
        role: 'kitchen',
        restaurantSlug: restaurant.slug,
        pin: pinInput,
        staffName: staffNameInput,
        stationId: loginStationId,
      });
      if (!result.ok) {
        setLoginError(result.error || 'Invalid Kitchen PIN. Please try again.');
      } else {
        setPinInput('');
      }
    } finally {
      setLoggingIn(false);
    }
  };

  const handleConfirmReject = () => {
    if (!rejectTarget || !kitchenSession) return;
    rejectOrderInKitchen(
      rejectTarget.id,
      rejectReason.trim() || 'Item unavailable in kitchen',
      kitchenSession.staffName
    );
    setRejectTarget(null);
    setRejectReason('');
  };

  const filteredStockItems = useMemo(() => {
    const q = stockSearch.trim().toLowerCase();
    return menuItems.filter((item) => {
      if (selectedStationId !== 'all' && item.stationId !== selectedStationId) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q);
    });
  }, [menuItems, stockSearch, selectedStationId]);

  // KITCHEN LOGIN GATE — Server-verified 6-digit PIN managed by Owner
  if (!kitchenSession) {
    return (
      <div className="flex min-h-screen flex-col justify-center bg-[#111214] px-4 py-10 text-white">
        <div className="mx-auto w-full max-w-md rounded-2xl border border-[#2A2E35] bg-[#1B1D21] p-6 sm:p-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#EA580C] text-white">
                <ChefHat className="h-6 w-6" />
              </span>
              <div>
                <p className="text-[11px] font-semibold tracking-wider text-[#FDBA74] uppercase">
                  Intrahelp Dine · KDS
                </p>
                <h1 className="font-display text-xl font-semibold text-white">
                  Kitchen Display Login
                </h1>
              </div>
            </div>
            <Link to="/" className="text-xs font-medium text-[#A1A1AA] hover:text-white">
              Home
            </Link>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-[#A1A1AA]">
            Enter the dedicated 6-digit <strong className="text-white">Kitchen PIN</strong> for{' '}
            <strong className="text-[#FDBA74]">{restaurant.name}</strong> configured by the Owner
            under <strong className="text-[#E4E4E7]">Staff Access Management</strong>. Owner
            credentials and Counter PINs are not accepted here.
          </p>

          <div className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-[#2A2E35] bg-[#111214] p-3 text-xs text-[#A1A1AA]">
            <span>
              {isSupabaseAuthEnabled
                ? `${restaurant.name} · Server-verified Kitchen PIN`
                : 'Supabase backend connection required to verify Kitchen PIN.'}
            </span>
            <ConnectionStatusBadge dark compact />
          </div>

          <form onSubmit={handleLoginSubmit} className="mt-5 space-y-4">
            <div>
              <label htmlFor="kds-pin" className="block text-xs font-medium text-[#D4D4D8]">
                6-Digit Kitchen PIN
              </label>
              <input
                id="kds-pin"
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
                className="mt-1 w-full rounded-lg border border-[#2A2E35] bg-[#111214] px-3.5 py-2.5 font-mono text-lg tracking-[0.25em] text-white focus:border-[#EA580C] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="kds-station" className="block text-xs font-medium text-[#D4D4D8]">
                  Kitchen Station
                </label>
                <select
                  id="kds-station"
                  value={loginStationId}
                  onChange={(e) => setLoginStationId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#2A2E35] bg-[#111214] px-3 py-2.5 text-xs text-white focus:border-[#EA580C] focus:outline-none"
                >
                  <option value="all">All Stations (Master KDS)</option>
                  {enabledStations.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="kds-staff" className="block text-xs font-medium text-[#D4D4D8]">
                  Display / Chef Label
                </label>
                <input
                  id="kds-staff"
                  type="text"
                  value={staffNameInput}
                  onChange={(e) => setStaffNameInput(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#2A2E35] bg-[#111214] px-3 py-2.5 text-xs text-white focus:border-[#EA580C] focus:outline-none"
                />
              </div>
            </div>

            {loginError && (
              <p
                role="alert"
                className="rounded-lg border border-[#DC2626]/40 bg-[#DC2626]/15 px-3 py-2 text-xs text-[#FCA5A5]"
              >
                {loginError}
              </p>
            )}

            <button
              type="submit"
              disabled={!isSupabaseAuthEnabled || loggingIn || pinInput.length !== 6}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#EA580C] px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              {loggingIn ? 'Verifying Kitchen PIN...' : 'Open Kitchen Display'}
            </button>
          </form>

          <p className="mt-4 text-center text-[11px] text-[#71717A]">
            Kitchen access is scoped to order preparation and stock control only.
          </p>
        </div>
      </div>
    );
  }

  const outOfStockCount = menuItems.filter((m) => !m.available).length;

  const renderTicketItems = (order: OrderRecord) => {
    const assigns = assignmentsByOrder.get(order.id) || [];
    if (selectedStationId !== 'all') {
      const stationAssign = assigns.find((a) => a.stationId === selectedStationId);
      if (stationAssign) {
        return stationAssign.items;
      }
    }
    return order.items.map((i) => ({
      dishId: i.dishId,
      name: i.name,
      quantity: i.quantity,
      note: i.note,
    }));
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#111214] text-white">
      {/* KDS Top Command Bar */}
      <header className="sticky top-0 z-30 border-b border-[#2A2E35] bg-[#181A1F] px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Brand & Station Selector */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#EA580C]">
                <ChefHat className="h-5 w-5 text-white" />
              </span>
              <div>
                <h1 className="font-display text-base font-bold leading-tight text-white">
                  {restaurant.name} KDS
                </h1>
                <p className="text-[11px] text-[#A1A1AA]">
                  {kitchenSession.staffName} ·{' '}
                  {isSupabaseMode ? 'Supabase Live' : 'Local Sync Mode'}
                </p>
              </div>
            </div>

            <select
              aria-label="Filter kitchen station"
              value={selectedStationId}
              onChange={(e) => setKitchenTerminalStation(e.target.value)}
              className="rounded-lg border border-[#32363F] bg-[#111214] px-3 py-2 text-xs font-semibold text-white focus:border-[#EA580C] focus:outline-none"
            >
              <option value="all">All Stations ({enabledStations.length})</option>
              {enabledStations.map((st) => (
                <option key={st.id} value={st.id}>
                  Station: {st.name}
                </option>
              ))}
            </select>
          </div>

          {/* Right: Shift, Audio, Out-of-Stock, Connection, Logout */}
          <div className="flex flex-wrap items-center gap-2">
            <ConnectionStatusBadge dark showRefresh />

            <button
              type="button"
              onClick={handleToggleSound}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ${
                soundEnabled && audioUnlocked
                  ? 'border-[#32363F] bg-[#23262D] text-white hover:bg-[#2C303A]'
                  : 'border-[#D97706]/50 bg-[#D97706]/15 text-[#FCD34D]'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
              {soundEnabled ? (audioUnlocked ? 'Sound On' : 'Tap to Unlock Audio') : 'Muted'}
            </button>

            <button
              type="button"
              onClick={() => setStockDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#32363F] bg-[#23262D] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#2C303A]"
            >
              <Ban className="h-3.5 w-3.5 text-[#F87171]" />
              86 / Stock ({outOfStockCount})
            </button>

            {kitchenSession.shiftActive ? (
              <button
                type="button"
                onClick={handleEndShift}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#16A34A]/50 bg-[#16A34A]/20 px-3 py-1.5 text-xs font-semibold text-[#86EFAC] hover:bg-[#16A34A]/30"
              >
                <Power className="h-3.5 w-3.5" />
                Shift Active {wakeLockActive ? '· Wake On' : ''}
              </button>
            ) : (
              <button
                type="button"
                onClick={handleStartShift}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#15803D]"
              >
                <Play className="h-3.5 w-3.5" />
                Start Shift
              </button>
            )}

            <button
              type="button"
              onClick={() => logoutTerminalSession('kitchen')}
              aria-label="Sign out of Kitchen Display"
              className="rounded-lg border border-[#32363F] p-1.5 text-[#A1A1AA] hover:bg-[#23262D] hover:text-white"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Start Shift Gate Banner */}
      {!kitchenSession.shiftActive && (
        <div className="border-b border-[#EA580C]/40 bg-[#EA580C]/15 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 text-xs text-[#FED7AA]">
              <AlertTriangle className="h-4 w-4 shrink-0 text-[#FB923C]" />
              <span>
                <strong>Shift is paused.</strong> Tap <strong>Start Shift</strong> to unlock audible
                new-order alerts and keep this tablet screen awake during service.
              </span>
            </div>
            <button
              type="button"
              onClick={handleStartShift}
              className="rounded-lg bg-[#EA580C] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#C2410C]"
            >
              Start Kitchen Shift Now
            </button>
          </div>
        </div>
      )}

      {/* Main 3-Column High-Contrast KDS Board: NEW -> ACCEPTED / PREPARING -> READY */}
      <main className="grid flex-1 grid-cols-1 gap-4 p-4 lg:grid-cols-3 lg:p-6">
        {/* COLUMN 1: NEW */}
        <section className="flex flex-col rounded-2xl border border-[#2A2E35] bg-[#16181D]">
          <div className="flex items-center justify-between border-b border-[#2A2E35] px-4 py-3.5">
            <div className="flex items-center gap-2">
              <span className="h-2.5 w-2.5 rounded-full bg-[#EA580C]" />
              <h2 className="text-sm font-bold tracking-wide text-white uppercase">New Orders</h2>
            </div>
            <span className="rounded-md bg-[#EA580C] px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums">
              {newOrders.length}
            </span>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
            {newOrders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#2A2E35] px-4 py-12 text-center text-xs text-[#71717A]">
                No incoming orders waiting for acceptance.
              </div>
            ) : (
              newOrders.map((order) => {
                const elapsedMins = getElapsedMinutes(order.createdAt, nowMs);
                const isDelayed = elapsedMins >= 5;
                const itemsToShow = renderTicketItems(order);
                return (
                  <article
                    key={order.id}
                    className={`rounded-xl border p-4 ${
                      isDelayed
                        ? 'border-[#EF4444] bg-[#261618]'
                        : 'border-[#EA580C] bg-[#1F1A17]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-lg font-bold text-white">
                          {formatTableDisplay(order.tableNumber)}
                        </p>
                        <p className="font-mono text-xs text-[#FDBA74]">
                          {order.id} · {formatTimeShort(order.createdAt)}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-xs font-bold tabular-nums ${
                          isDelayed
                            ? 'bg-[#DC2626] text-white'
                            : 'bg-[#EA580C]/25 text-[#FDBA74]'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        {formatElapsedDuration(order.createdAt, nowMs)}
                      </span>
                    </div>

                    <ul className="mt-3.5 space-y-2 border-y border-[#32363F] py-3">
                      {itemsToShow.map((item, idx) => (
                        <li
                          key={`${order.id}_${item.dishId}_${idx}`}
                          className="flex items-baseline justify-between gap-2 text-base"
                        >
                          <span className="font-semibold text-white">
                            <span className="mr-2 inline-block min-w-[1.75rem] rounded bg-[#EA580C] px-1.5 py-0.5 text-center font-mono text-sm font-bold text-white tabular-nums">
                              {item.quantity}×
                            </span>
                            {item.name}
                          </span>
                        </li>
                      ))}
                    </ul>

                    {order.specialInstructions && (
                      <p className="mt-3 rounded-lg bg-[#FEF08A]/15 px-3 py-2 text-xs font-medium text-[#FEF08A]">
                        Note: {order.specialInstructions}
                      </p>
                    )}

                    <div className="mt-4 grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => acceptOrderInKitchen(order.id, kitchenSession.staffName)}
                        className="flex items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] px-3 py-3 text-sm font-bold text-white transition-colors hover:bg-[#15803D]"
                      >
                        <Check className="h-4 w-4" />
                        Accept Order
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRejectTarget(order);
                          setRejectReason('');
                        }}
                        className="flex items-center justify-center gap-1.5 rounded-xl border border-[#EF4444]/60 bg-[#DC2626]/15 px-3 py-3 text-sm font-bold text-[#FCA5A5] transition-colors hover:bg-[#DC2626]/30"
                      >
                        <XCircle className="h-4 w-4" />
                        Reject
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* COLUMN 2: ACCEPTED & PREPARING */}
        <section className="flex flex-col rounded-2xl border border-[#2A2E35] bg-[#16181D]">
          <div className="flex items-center justify-between border-b border-[#2A2E35] px-4 py-3.5">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-[#F59E0B]" />
              <h2 className="text-sm font-bold tracking-wide text-white uppercase">
                Accepted &amp; Preparing
              </h2>
            </div>
            <span className="rounded-md bg-[#D97706] px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums">
              {cookingOrders.length}
            </span>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
            {cookingOrders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#2A2E35] px-4 py-12 text-center text-xs text-[#71717A]">
                No orders currently accepted or cooking.
              </div>
            ) : (
              cookingOrders.map((order) => {
                const startTime = order.acceptedAt || order.createdAt;
                const elapsedMins = getElapsedMinutes(startTime, nowMs);
                const isOverdue = elapsedMins >= 18;
                const orderAssigns = (assignmentsByOrder.get(order.id) || []).filter(
                  (a) => a.status !== 'rejected'
                );
                const visibleAssigns =
                  selectedStationId === 'all'
                    ? orderAssigns
                    : orderAssigns.filter((a) => a.stationId === selectedStationId);

                return (
                  <article
                    key={order.id}
                    className={`rounded-xl border p-4 ${
                      isOverdue
                        ? 'border-[#EF4444] bg-[#241618]'
                        : 'border-[#32363F] bg-[#1D2026]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <p className="font-mono text-lg font-bold text-white">
                            {formatTableDisplay(order.tableNumber)}
                          </p>
                          <OrderStatusBadge status={order.orderStatus} />
                        </div>
                        <p className="mt-0.5 font-mono text-xs text-[#A1A1AA]">
                          {order.id} · {order.customerName}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 font-mono text-xs font-bold tabular-nums ${
                          isOverdue
                            ? 'bg-[#DC2626] text-white'
                            : 'bg-[#D97706]/25 text-[#FCD34D]'
                        }`}
                      >
                        <Clock className="h-3.5 w-3.5" />
                        {formatElapsedDuration(startTime, nowMs)}
                      </span>
                    </div>

                    {order.specialInstructions && (
                      <p className="mt-2.5 rounded-lg bg-[#FEF08A]/15 px-3 py-1.5 text-xs font-medium text-[#FEF08A]">
                        Note: {order.specialInstructions}
                      </p>
                    )}

                    {/* Explicit ACCEPTED -> PREPARING Step */}
                    {order.orderStatus === 'ACCEPTED' && (
                      <button
                        type="button"
                        onClick={() => startPreparingInKitchen(order.id, kitchenSession.staffName)}
                        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#D97706] px-3 py-2.5 text-xs font-bold text-white transition-colors hover:bg-[#B45309]"
                      >
                        <Flame className="h-4 w-4" />
                        Start Preparing
                      </button>
                    )}

                    {/* Station-by-Station Item Breakdown & Ready Controls */}
                    <div className="mt-3 space-y-2.5">
                      {visibleAssigns.map((assign) => {
                        const isReady = assign.status === 'ready';
                        return (
                          <div
                            key={assign.id}
                            className={`rounded-lg border p-3 ${
                              isReady
                                ? 'border-[#16A34A]/50 bg-[#16A34A]/10'
                                : 'border-[#32363F] bg-[#14161B]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold tracking-wide text-[#FDBA74] uppercase">
                                {assign.stationName}
                              </span>
                              <span
                                className={`font-mono text-[10px] font-bold uppercase ${
                                  isReady ? 'text-[#86EFAC]' : 'text-[#FCD34D]'
                                }`}
                              >
                                {assign.status}
                              </span>
                            </div>

                            <ul className="mt-2 space-y-1.5 text-sm">
                              {assign.items.map((it, idx) => (
                                <li
                                  key={`${assign.id}_${it.dishId}_${idx}`}
                                  className="font-medium text-white"
                                >
                                  <span className="mr-2 font-mono font-bold text-[#F59E0B] tabular-nums">
                                    {it.quantity}×
                                  </span>
                                  {it.name}
                                </li>
                              ))}
                            </ul>

                            {!isReady && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateKitchenAssignmentStatus(
                                    assign.id,
                                    'ready',
                                    kitchenSession.staffName
                                  )
                                }
                                className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#EA580C] px-3 py-2 text-xs font-bold text-white transition-colors hover:bg-[#C2410C]"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                                Mark {assign.stationName} READY
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    {selectedStationId === 'all' && visibleAssigns.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          updateOrderStatus(
                            order.id,
                            'READY',
                            'All stations marked ready from Master KDS.',
                            { name: kitchenSession.staffName, role: 'KITCHEN' }
                          )
                        }
                        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#16A34A] px-3 py-2.5 text-xs font-bold text-white hover:bg-[#15803D]"
                      >
                        <PackageCheck className="h-4 w-4" />
                        Mark Entire Order READY
                      </button>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </section>

        {/* COLUMN 3: READY (Awaiting Counter / Floor Pickup — Kitchen does NOT mark SERVED) */}
        <section className="flex flex-col rounded-2xl border border-[#2A2E35] bg-[#16181D]">
          <div className="flex items-center justify-between border-b border-[#2A2E35] px-4 py-3.5">
            <div className="flex items-center gap-2">
              <PackageCheck className="h-4 w-4 text-[#22C55E]" />
              <h2 className="text-sm font-bold tracking-wide text-white uppercase">
                Ready at Pass
              </h2>
            </div>
            <span className="rounded-md bg-[#16A34A] px-2 py-0.5 font-mono text-xs font-bold text-white tabular-nums">
              {readyOrders.length}
            </span>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
            {readyOrders.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#2A2E35] px-4 py-12 text-center text-xs text-[#71717A]">
                No orders waiting at the pass.
              </div>
            ) : (
              readyOrders.map((order) => {
                const readyTime = order.readyAt || order.updatedAt;
                const itemsToShow = renderTicketItems(order);
                const allAssigns = assignmentsByOrder.get(order.id) || [];
                const stillWaitingStations = allAssigns.filter(
                  (a) => a.status !== 'ready' && a.status !== 'rejected'
                );

                return (
                  <article
                    key={order.id}
                    className="rounded-xl border border-[#16A34A]/60 bg-[#142219] p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-lg font-bold text-white">
                          {formatTableDisplay(order.tableNumber)}
                        </p>
                        <p className="font-mono text-xs text-[#86EFAC]">
                          {order.id} · {order.customerName}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 rounded-md bg-[#16A34A]/25 px-2 py-1 font-mono text-xs font-bold text-[#86EFAC] tabular-nums">
                        <Clock className="h-3.5 w-3.5" />
                        {formatElapsedDuration(readyTime, nowMs)}
                      </span>
                    </div>

                    <ul className="mt-3 space-y-1 border-y border-[#16A34A]/30 py-2.5 text-sm">
                      {itemsToShow.map((it, idx) => (
                        <li key={`${order.id}_r_${it.dishId}_${idx}`} className="text-white">
                          <span className="mr-2 font-mono font-bold text-[#86EFAC] tabular-nums">
                            {it.quantity}×
                          </span>
                          {it.name}
                        </li>
                      ))}
                    </ul>

                    {stillWaitingStations.length > 0 ? (
                      <p className="mt-3 text-xs text-[#FCD34D]">
                        Waiting for other stations:{' '}
                        {stillWaitingStations.map((s) => s.stationName).join(', ')}
                      </p>
                    ) : (
                      <div className="mt-3 flex items-center justify-between gap-2 rounded-lg border border-[#16A34A]/40 bg-[#16A34A]/15 px-3 py-2 text-xs font-semibold text-[#86EFAC]">
                        <span className="inline-flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          Ready for Pickup
                        </span>
                        <span className="text-[11px] font-normal text-[#BBF7D0]">
                          Counter marks SERVED
                        </span>
                      </div>
                    )}
                  </article>
                );
              })
            )}
          </div>
        </section>
      </main>

      {/* REJECT ORDER MODAL */}
      {rejectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reject Kitchen Order"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#2A2E35] bg-[#1B1D21] p-6">
            <h3 className="font-display text-lg font-semibold text-white">
              Reject Order {rejectTarget.id}?
            </h3>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Provide a clear reason for {formatTableDisplay(rejectTarget.tableNumber)} so the guest
              and Counter know why this order could not be prepared.
            </p>
            <input
              type="text"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Dish sold out for tonight"
              className="mt-4 w-full rounded-lg border border-[#32363F] bg-[#111214] px-3.5 py-2.5 text-sm text-white focus:border-[#EA580C] focus:outline-none"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="rounded-lg border border-[#32363F] px-4 py-2 text-xs font-semibold text-[#D4D4D8] hover:bg-[#23262D]"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="rounded-lg bg-[#DC2626] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
              >
                Confirm Rejection
              </button>
            </div>
          </div>
        </div>
      )}

      {/* OUT-OF-STOCK QUICK MANAGEMENT DRAWER */}
      {stockDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Kitchen Out of Stock Manager"
          className="fixed inset-0 z-50 flex justify-end bg-black/70"
        >
          <div className="flex-1" onClick={() => setStockDrawerOpen(false)} aria-hidden="true" />
          <div className="flex h-full w-full max-w-md flex-col border-l border-[#2A2E35] bg-[#181A1F]">
            <div className="flex items-center justify-between border-b border-[#2A2E35] px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-white">
                  Out-of-Stock (86) Control
                </h2>
                <p className="text-xs text-[#A1A1AA]">
                  Changes update the customer menu &amp; Counter screen immediately.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStockDrawerOpen(false)}
                aria-label="Close stock drawer"
                className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-[#23262D] hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="border-b border-[#2A2E35] p-4">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#71717A]" />
                <input
                  type="search"
                  value={stockSearch}
                  onChange={(e) => setStockSearch(e.target.value)}
                  placeholder="Search dish to mark unavailable..."
                  className="w-full rounded-lg border border-[#32363F] bg-[#111214] py-2 pr-3 pl-9 text-xs text-white focus:border-[#EA580C] focus:outline-none"
                />
              </div>
            </div>

            <div className="flex-1 divide-y divide-[#2A2E35] overflow-y-auto px-4">
              {filteredStockItems.map((dish) => (
                <div key={dish.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-white">{dish.name}</p>
                    <p className="text-[11px] text-[#A1A1AA]">
                      {dish.available ? 'In Stock · Visible on Menu' : 'Marked Out of Stock'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      toggleDishAvailability(dish.id, !dish.available, {
                        name: kitchenSession.staffName,
                        role: 'KITCHEN',
                      })
                    }
                    className={`rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap ${
                      dish.available
                        ? 'border border-[#EF4444]/50 bg-[#DC2626]/15 text-[#FCA5A5] hover:bg-[#DC2626]/30'
                        : 'bg-[#16A34A] text-white hover:bg-[#15803D]'
                    }`}
                  >
                    {dish.available ? 'Mark Out' : 'Restore'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
