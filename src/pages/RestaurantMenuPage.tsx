import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  BellRing,
  CheckCircle2,
  Clock,
  MapPin,
  MessageCircle,
  Phone,
  Receipt,
  Search,
  ShoppingBag,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { useDineStore, useRealtimeScope } from '../context/DineStoreContext';
import { storageRepository } from '../services/storageRepository';
import { DishVisual } from '../components/FoodArtwork';
import { DishCard } from '../components/DishCard';
import { CartDrawer } from '../components/CartDrawer';
import { ConnectionStatusBadge } from '../components/ConnectionStatusBadge';
import { BillStatusBadge, OrderStatusBadge, WaiterCallStatusBadge } from '../components/StatusBadge';
import {
  formatINR,
  formatTableDisplay,
  formatTimeShort,
  normalizeTableCode,
} from '../utils/formatters';

const WAITER_REASONS = [
  'Need water / cutlery',
  'Ready for the bill',
  'Have a menu question',
  'Table assistance needed',
];

export const RestaurantMenuPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTableParam = searchParams.get('table') || '';
  const detectedTable = useMemo(() => normalizeTableCode(rawTableParam), [rawTableParam]);

  useRealtimeScope('public_menu');

  const {
    restaurant,
    categories,
    menuItems,
    cart,
    orders,
    waiterCalls,
    getOpenSessionsForTable,
    getSessionById,
    getBillForSession,
    fetchPublicSessionBill,
    openTableSession,
    createWaiterCall,
    addToCart,
    updateCartQuantity,
    showToast,
  } = useDineStore();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [vegOnly, setVegOnly] = useState(false);
  const [showUnavailable, setShowUnavailable] = useState(true);
  const [cartOpen, setCartOpen] = useState(false);
  const [billDrawerOpen, setBillDrawerOpen] = useState(false);

  // Table session state
  const [boundSessionId, setBoundSessionId] = useState<string | undefined>(undefined);
  const [occupiedPromptDismissed, setOccupiedPromptDismissed] = useState(false);

  // Call Waiter confirmation modal
  const [waiterModalOpen, setWaiterModalOpen] = useState(false);
  const [waiterReason, setWaiterReason] = useState(WAITER_REASONS[0]);
  const [waiterError, setWaiterError] = useState('');
  const [submittingWaiter, setSubmittingWaiter] = useState(false);

  const handleCloseCart = useCallback(() => setCartOpen(false), []);

  useEffect(() => {
    document.title = `${restaurant.name} — Digital Menu | Intrahelp Dine`;
  }, [restaurant.name]);

  // Bind or open table session when table QR is scanned
  const openSessionsOnTable = useMemo(
    () => (detectedTable ? getOpenSessionsForTable(detectedTable) : []),
    [detectedTable, getOpenSessionsForTable]
  );

  useEffect(() => {
    if (!detectedTable) {
      setBoundSessionId(undefined);
      return;
    }

    const savedMap = storageRepository.loadCustomerTableSessionMap();
    const savedId = savedMap[detectedTable];
    const savedSession = savedId ? getSessionById(savedId) : undefined;

    if (savedSession && savedSession.status !== 'closed') {
      setBoundSessionId(savedSession.id);
      return;
    }

    let cancelled = false;
    const ensureSession = async () => {
      try {
        if (openSessionsOnTable.length === 0) {
          const { session } = await openTableSession({ tableCode: detectedTable });
          if (cancelled) return;
          const nextMap = { ...savedMap, [detectedTable]: session.id };
          storageRepository.saveCustomerTableSessionMap(nextMap);
          setBoundSessionId(session.id);
          setOccupiedPromptDismissed(false);
        } else if (restaurant.occupiedTablePolicy === 'auto_join') {
          const target = openSessionsOnTable[0];
          storageRepository.saveCustomerTableSessionMap({ ...savedMap, [detectedTable]: target.id });
          setBoundSessionId(target.id);
        } else if (restaurant.occupiedTablePolicy === 'new_session') {
          const { session } = await openTableSession({ tableCode: detectedTable, forceNew: true });
          if (cancelled) return;
          storageRepository.saveCustomerTableSessionMap({ ...savedMap, [detectedTable]: session.id });
          setBoundSessionId(session.id);
        } else {
          setBoundSessionId(undefined);
          setOccupiedPromptDismissed(false);
        }
      } catch {
        // Session will be opened/resolved on first order if network is temporarily busy
      }
    };

    void ensureSession();
    return () => {
      cancelled = true;
    };
  }, [detectedTable, openSessionsOnTable, getSessionById, openTableSession, restaurant.occupiedTablePolicy]);

  const handleJoinExistingSession = (sessionId: string) => {
    if (!detectedTable) return;
    const savedMap = storageRepository.loadCustomerTableSessionMap();
    storageRepository.saveCustomerTableSessionMap({ ...savedMap, [detectedTable]: sessionId });
    setBoundSessionId(sessionId);
    setOccupiedPromptDismissed(true);
    showToast({
      type: 'success',
      title: `Joined ${formatTableDisplay(detectedTable)} session`,
      description: 'Your orders will appear on the shared table bill.',
    });
  };

  const handleStartSeparateSession = async () => {
    if (!detectedTable) return;
    try {
      const { session } = await openTableSession({ tableCode: detectedTable, forceNew: true });
      const savedMap = storageRepository.loadCustomerTableSessionMap();
      storageRepository.saveCustomerTableSessionMap({ ...savedMap, [detectedTable]: session.id });
      setBoundSessionId(session.id);
      setOccupiedPromptDismissed(true);
      showToast({
        type: 'success',
        title: `Started separate bill for ${formatTableDisplay(detectedTable)}`,
        description: `Session ${session.sessionCode} created independently.`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not start separate session',
        description: err instanceof Error ? err.message : 'Please try again.',
      });
    }
  };

  const handleSessionResolved = useCallback(
    (sessionId: string) => {
      setBoundSessionId(sessionId);
      if (detectedTable) {
        const savedMap = storageRepository.loadCustomerTableSessionMap();
        storageRepository.saveCustomerTableSessionMap({ ...savedMap, [detectedTable]: sessionId });
      }
    },
    [detectedTable]
  );

  const activeSession = useMemo(() => {
    const sess = getSessionById(boundSessionId);
    if (sess && sess.status !== 'closed') return sess;
    return undefined;
  }, [boundSessionId, getSessionById]);

  const activeBill = useMemo(
    () => (activeSession ? getBillForSession(activeSession.id) : undefined),
    [activeSession, getBillForSession]
  );

  const sessionOrders = useMemo(
    () => (activeSession ? orders.filter((o) => o.sessionId === activeSession.id) : []),
    [activeSession, orders]
  );

  const latestWaiterCallForTable = useMemo(() => {
    if (!detectedTable) return undefined;
    return waiterCalls.find((w) => normalizeTableCode(w.tableCode) === detectedTable);
  }, [waiterCalls, detectedTable]);

  const showOccupiedPrompt =
    Boolean(detectedTable) &&
    !boundSessionId &&
    !occupiedPromptDismissed &&
    openSessionsOnTable.length > 0 &&
    restaurant.occupiedTablePolicy === 'prompt_join_or_separate';

  // Hydrate authoritative bill & orders when opening the My Table Bill drawer
  useEffect(() => {
    if (billDrawerOpen && activeSession?.id) {
      void fetchPublicSessionBill(activeSession.id);
    }
  }, [billDrawerOpen, activeSession?.id, fetchPublicSessionBill]);

  const handleConfirmWaiterCall = async () => {
    if (submittingWaiter) return;
    setSubmittingWaiter(true);
    try {
      const targetTable = detectedTable || restaurant.tables[0] || 'T01';
      const result = await createWaiterCall({
        tableCode: targetTable,
        sessionId: activeSession?.id,
        guestName: activeSession?.guestName,
        reason: waiterReason,
      });
      if (!result.ok) {
        setWaiterError(result.error || 'Could not send waiter request.');
        return;
      }
      setWaiterError('');
      setWaiterModalOpen(false);
      showToast({
        type: 'success',
        title: 'Assistance requested',
        description: `Alert sent to Counter Desk for ${formatTableDisplay(targetTable)}.`,
      });
    } finally {
      setSubmittingWaiter(false);
    }
  };

  const cartQtyByDish = useMemo(() => {
    const map: Record<string, number> = {};
    cart.forEach((item) => {
      map[item.dishId] = item.quantity;
    });
    return map;
  }, [cart]);

  const cartStats = useMemo(() => {
    let count = 0;
    let total = 0;
    cart.forEach((ci) => {
      const dish = menuItems.find((m) => m.id === ci.dishId);
      if (dish) {
        count += ci.quantity;
        total += dish.price * ci.quantity;
      }
    });
    return { count, total };
  }, [cart, menuItems]);

  const sortedCategories = useMemo(
    () => [...categories].sort((a, b) => a.sortOrder - b.sortOrder),
    [categories]
  );

  const categoryNameById = useMemo(() => {
    const map: Record<string, string> = {};
    categories.forEach((c) => {
      map[c.id] = c.name;
    });
    return map;
  }, [categories]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return menuItems.filter((dish) => {
      if (selectedCategoryId !== 'all' && dish.categoryId !== selectedCategoryId) {
        return false;
      }
      if (vegOnly && dish.dietary !== 'veg') {
        return false;
      }
      if (!showUnavailable && !dish.available) {
        return false;
      }
      if (q) {
        const hay =
          `${dish.name} ${dish.description} ${categoryNameById[dish.categoryId] || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [menuItems, selectedCategoryId, vegOnly, showUnavailable, searchQuery, categoryNameById]);

  const featuredItems = useMemo(
    () => menuItems.filter((m) => m.featured && m.available && (!vegOnly || m.dietary === 'veg')),
    [menuItems, vegOnly]
  );

  const groupedByCategory = useMemo(() => {
    return sortedCategories
      .map((cat) => ({
        category: cat,
        items: filteredItems.filter((item) => item.categoryId === cat.id),
      }))
      .filter((group) => group.items.length > 0);
  }, [sortedCategories, filteredItems]);

  const isDefaultBrowseView = selectedCategoryId === 'all' && !searchQuery.trim();
  const latestOrderId = sessionOrders[0]?.id || orders[0]?.id;

  return (
    <div className="min-h-screen bg-[#FAF8F5] pb-24 text-[#1C1917] sm:pb-12">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-[#E7E0D6] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-4 px-4 sm:h-16 sm:gap-8 sm:px-8">
          <Link
            to="/r/spice-garden"
            className="font-display text-lg font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0 sm:text-xl"
          >
            {restaurant.name}
          </Link>

          <nav
            aria-label="Restaurant sections"
            className="hidden items-center gap-6 text-sm font-medium text-[#57534E] md:flex"
          >
            <a
              href="#featured"
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Featured
            </a>
            <a
              href="#menu"
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Full Menu
            </a>
            <Link
              to={latestOrderId ? `/track/${encodeURIComponent(latestOrderId)}` : '/track'}
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Track Order
            </Link>
            <Link
              to="/admin"
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Staff Login
            </Link>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:block">
              <ConnectionStatusBadge compact />
            </div>
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap shrink-0"
            >
              <ShoppingBag className="h-4 w-4" />
              <span>Cart</span>
              {cartStats.count > 0 && (
                <span className="font-mono text-xs tabular-nums">
                  ({cartStats.count} · {formatINR(cartStats.total)})
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Automatic Table Welcome & Dine-In Action Bar */}
      <div className="border-b border-[#E7E0D6] bg-white">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-3 px-4 py-3 sm:flex-row sm:items-center sm:px-8">
          {detectedTable ? (
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-[#15803D]" />
              <span className="font-medium text-[#1C1917]">
                Welcome! You are ordering from{' '}
                <strong className="font-semibold text-[#C2410C]">
                  {formatTableDisplay(detectedTable)}
                </strong>
                .
              </span>
              {activeSession && (
                <span className="font-mono text-xs text-[#78716C]">
                  Session {activeSession.sessionCode}
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E]">
              <span>Dining in at Spice Garden? Select your table QR:</span>
              <div className="flex flex-wrap gap-1.5">
                {restaurant.tables.slice(0, 6).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setSearchParams({ table: t })}
                    className="rounded-md border border-[#E7E0D6] bg-[#FAF8F5] px-2.5 py-1 font-mono text-xs font-semibold text-[#1C1917] hover:border-[#EA580C] hover:text-[#C2410C]"
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setWaiterError('');
                setWaiterModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#FDBA74] bg-[#FFF7ED] px-3 py-1.5 text-xs font-semibold text-[#9A3412] transition-colors hover:bg-[#FFEDD5] whitespace-nowrap"
            >
              <BellRing className="h-3.5 w-3.5" />
              Call Waiter
            </button>

            <button
              type="button"
              onClick={() => setBillDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-[#F3EFE9] whitespace-nowrap"
            >
              <Receipt className="h-3.5 w-3.5 text-[#EA580C]" />
              My Table Bill
              {activeBill && activeBill.grandTotal > 0 && (
                <span className="font-mono tabular-nums text-[#C2410C]">
                  · {formatINR(activeBill.grandTotal)}
                </span>
              )}
            </button>

            {sessionOrders.length > 0 && (
              <Link
                to={`/track/${encodeURIComponent(sessionOrders[0].id)}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF8F5] whitespace-nowrap"
              >
                Live Status ({sessionOrders.length})
              </Link>
            )}
          </div>
        </div>
      </div>

      {/* Live Waiter Call Status Strip for this table */}
      {latestWaiterCallForTable && latestWaiterCallForTable.status !== 'resolved' && (
        <div className="border-b border-[#FDE68A] bg-[#FFFBEB]">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs sm:px-8">
            <div className="flex items-center gap-2 text-[#92400E]">
              <BellRing className="h-4 w-4 shrink-0 text-[#D97706]" />
              <span>
                <strong>Waiter Call ({formatTableDisplay(latestWaiterCallForTable.tableCode)}):</strong>{' '}
                {latestWaiterCallForTable.reason}
                {latestWaiterCallForTable.status === 'acknowledged' &&
                  latestWaiterCallForTable.acknowledgedBy &&
                  ` — Acknowledged by ${latestWaiterCallForTable.acknowledgedBy}, on the way!`}
              </span>
            </div>
            <WaiterCallStatusBadge status={latestWaiterCallForTable.status} />
          </div>
        </div>
      )}

      {/* Occupied Table Session Choice Prompt */}
      {showOccupiedPrompt && (
        <div className="border-b border-[#BFDBFE] bg-[#EFF6FF]">
          <div className="mx-auto flex max-w-6xl flex-col justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-8">
            <div className="flex items-start gap-2.5 text-xs text-[#1E3A8A]">
              <Users className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" />
              <div>
                <p className="font-semibold">
                  {formatTableDisplay(detectedTable)} already has an open dining session (
                  {openSessionsOnTable[0].sessionCode}).
                </p>
                <p className="mt-0.5 text-[#1E40AF]">
                  Join the existing table bill if you are dining together, or start a separate
                  independent bill.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleJoinExistingSession(openSessionsOnTable[0].id)}
                className="rounded-lg bg-[#1D4ED8] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E40AF]"
              >
                Join Active Session
              </button>
              <button
                type="button"
                onClick={() => void handleStartSeparateSession()}
                className="rounded-lg border border-[#93C5FD] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#1E3A8A] hover:bg-[#DBEAFE]"
              >
                Start Separate Bill
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Editorial Restaurant Hero Cover */}
      <section className="relative overflow-hidden border-b border-[#E7E0D6] bg-[#241610]">
        <div className="absolute inset-0">
          <DishVisual
            imageUrl={restaurant.coverImage}
            artworkKey={restaurant.coverArtwork}
            alt={`${restaurant.name} restaurant cover`}
            className="h-full w-full"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#1C1917]/90 via-[#1C1917]/72 to-[#1C1917]/35" />
        </div>

        <div className="relative mx-auto max-w-6xl px-4 py-10 sm:px-8 sm:py-14">
          <div className="max-w-2xl text-white">
            <div className="flex items-center gap-3">
              {restaurant.logoImage ? (
                <img
                  src={restaurant.logoImage}
                  alt={`${restaurant.name} logo`}
                  referrerPolicy="no-referrer"
                  className="h-11 w-11 rounded-xl border border-white/20 bg-white object-cover"
                />
              ) : (
                <span className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/20 bg-[#EA580C] font-display text-base font-bold text-white">
                  {restaurant.logoMonogram}
                </span>
              )}
              <div className="text-xs font-medium text-white/85">
                <span>{restaurant.type}</span>
                {detectedTable && (
                  <>
                    <span className="mx-2" aria-hidden="true">
                      ·
                    </span>
                    <span className="font-semibold text-[#FDBA74]">
                      {formatTableDisplay(detectedTable)} Active
                    </span>
                  </>
                )}
              </div>
            </div>

            <h1
              className="mt-4 font-display text-3xl font-semibold leading-tight tracking-tight text-white sm:text-5xl"
              style={{ textWrap: 'balance' }}
            >
              {restaurant.name}
            </h1>

            <p className="mt-3 text-sm leading-relaxed text-white/85 sm:text-base">
              {restaurant.description}
            </p>

            <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-white/85 sm:text-sm">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-4 w-4 text-[#FDBA74]" />
                {restaurant.openingHours}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-[#FDBA74]" />
                {restaurant.city}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Phone className="h-4 w-4 text-[#FDBA74]" />
                {restaurant.phone}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Main Menu Container */}
      <main className="mx-auto max-w-6xl px-4 pt-8 sm:px-8">
        {/* Search & Dietary Toolbar */}
        <section id="menu" aria-label="Menu search and filters" className="space-y-4">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="relative flex-1 md:max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`Search ${restaurant.name} dishes, e.g. Paneer, Biryani, Naan...`}
                aria-label="Search menu dishes"
                className="w-full rounded-lg border border-[#E7E0D6] bg-white py-2.5 pr-10 pl-10 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-[#78716C] hover:text-[#1C1917]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div
                role="group"
                aria-label="Dietary filter"
                className="inline-flex rounded-lg border border-[#E7E0D6] bg-[#F3EFE9] p-1"
              >
                <button
                  type="button"
                  onClick={() => setVegOnly(false)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    !vegOnly
                      ? 'bg-white text-[#1C1917] shadow-xs'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  All Dishes
                </button>
                <button
                  type="button"
                  onClick={() => setVegOnly(true)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                    vegOnly
                      ? 'bg-[#15803D] text-white shadow-xs'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  Pure Veg Only
                </button>
              </div>

              <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#57534E] select-none">
                <input
                  type="checkbox"
                  checked={showUnavailable}
                  onChange={(e) => setShowUnavailable(e.target.checked)}
                  className="h-4 w-4 rounded border-[#D6CBC0] accent-[#EA580C]"
                />
                Show out-of-stock dishes
              </label>
            </div>
          </div>

          {/* Interactive Category Navigation Buttons */}
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategoryId('all')}
              className={`rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                selectedCategoryId === 'all'
                  ? 'border-[#1C1917] bg-[#1C1917] text-white'
                  : 'border-[#E7E0D6] bg-white text-[#57534E] hover:border-[#D6CBC0] hover:text-[#1C1917]'
              }`}
            >
              All Categories ({menuItems.length})
            </button>
            {sortedCategories.map((cat) => {
              const count = menuItems.filter((m) => m.categoryId === cat.id).length;
              const isSelected = selectedCategoryId === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setSelectedCategoryId(cat.id)}
                  className={`rounded-lg border px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'border-[#EA580C] bg-[#EA580C] text-white'
                      : 'border-[#E7E0D6] bg-white text-[#57534E] hover:border-[#D6CBC0] hover:text-[#1C1917]'
                  }`}
                >
                  {cat.name} ({count})
                </button>
              );
            })}
          </div>
        </section>

        {/* Featured Chef's Picks Row */}
        {isDefaultBrowseView && featuredItems.length > 0 && (
          <section id="featured" className="mt-10">
            <div className="flex items-end justify-between gap-4 border-b border-[#E7E0D6] pb-3">
              <div>
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C2410C]">
                  <Sparkles className="h-3.5 w-3.5" />
                  Chef&apos;s Highlights
                </p>
                <h2 className="mt-1 font-display text-2xl font-semibold text-[#1C1917]">
                  Signature Dishes
                </h2>
              </div>
              <span className="font-mono text-xs text-[#78716C] tabular-nums">
                {featuredItems.length} featured
              </span>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {featuredItems.slice(0, 6).map((dish) => (
                <DishCard
                  key={`feat_${dish.id}`}
                  dish={dish}
                  categoryName={categoryNameById[dish.categoryId]}
                  quantityInCart={cartQtyByDish[dish.id] || 0}
                  onAdd={() => addToCart(dish.id)}
                  onUpdateQuantity={(qty) => updateCartQuantity(dish.id, qty)}
                />
              ))}
            </div>
          </section>
        )}

        {/* Categorized Full Menu Grid */}
        <section aria-label="Menu items" className="mt-12 space-y-12">
          {groupedByCategory.length === 0 ? (
            <div className="rounded-2xl border border-[#E7E0D6] bg-white px-6 py-14 text-center">
              <Search className="mx-auto h-8 w-8 text-[#A8A29E]" />
              <h3 className="mt-3 text-base font-semibold text-[#1C1917]">
                No matching dishes found
              </h3>
              <p className="mt-1.5 text-sm text-[#57534E]">
                Try adjusting your search query, dietary preference, or category filter.
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setSelectedCategoryId('all');
                  setVegOnly(false);
                  setShowUnavailable(true);
                }}
                className="mt-5 rounded-lg bg-[#EA580C] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C]"
              >
                Reset Menu Filters
              </button>
            </div>
          ) : (
            groupedByCategory.map(({ category, items }) => (
              <div key={category.id}>
                <div className="flex flex-col justify-between gap-1 border-b border-[#E7E0D6] pb-3 sm:flex-row sm:items-end">
                  <div>
                    <h2 className="font-display text-2xl font-semibold text-[#1C1917]">
                      {category.name}
                    </h2>
                    {category.description && (
                      <p className="mt-1 text-sm text-[#57534E]">{category.description}</p>
                    )}
                  </div>
                  <span className="font-mono text-xs text-[#78716C] tabular-nums">
                    {items.length} {items.length === 1 ? 'dish' : 'dishes'}
                  </span>
                </div>

                <div className="mt-5 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((dish) => (
                    <DishCard
                      key={dish.id}
                      dish={dish}
                      quantityInCart={cartQtyByDish[dish.id] || 0}
                      onAdd={() => addToCart(dish.id)}
                      onUpdateQuantity={(qty) => updateCartQuantity(dish.id, qty)}
                    />
                  ))}
                </div>
              </div>
            ))
          )}
        </section>

        {/* Restaurant Information & Contact Section */}
        <section
          id="info"
          className="mt-16 rounded-2xl border border-[#E7E0D6] bg-white p-6 sm:p-8"
        >
          <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#1C1917]">
                About {restaurant.name}
              </h2>
              <p className="mt-2.5 text-sm leading-relaxed text-[#57534E]">
                {restaurant.description}
              </p>
              <p className="mt-3 text-xs text-[#78716C]">
                Currency: {restaurant.currency} (₹) · GST {restaurant.gstPercent}% · Dine-in
                digital table ordering
              </p>
            </div>

            <div className="space-y-3 text-sm">
              <h3 className="font-semibold text-[#1C1917]">Visit &amp; Hours</h3>
              <p className="flex items-start gap-2.5 text-[#57534E]">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
                <span>{restaurant.address}</span>
              </p>
              <p className="flex items-center gap-2.5 text-[#57534E]">
                <Clock className="h-4 w-4 shrink-0 text-[#EA580C]" />
                <span>Open Daily · {restaurant.openingHours}</span>
              </p>
            </div>

            <div className="space-y-3 text-sm">
              <h3 className="font-semibold text-[#1C1917]">Contact &amp; WhatsApp Desk</h3>
              <p className="flex items-center gap-2.5 text-[#57534E]">
                <Phone className="h-4 w-4 shrink-0 text-[#EA580C]" />
                <span>{restaurant.phone}</span>
              </p>
              <p className="flex items-start gap-2.5 text-[#57534E]">
                <MessageCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                <span>
                  <span className="font-mono font-medium text-[#1C1917]">
                    {restaurant.whatsappNumber}
                  </span>
                  {restaurant.isDemoWhatsapp && (
                    <span className="mt-0.5 block text-xs text-[#78716C]">
                      Configurable demo WhatsApp number
                    </span>
                  )}
                </span>
              </p>

              <div className="flex flex-wrap gap-4 pt-2 text-xs font-semibold">
                <Link to="/track" className="text-[#C2410C] hover:underline">
                  Track Your Order →
                </Link>
                <Link to="/admin" className="text-[#57534E] hover:text-[#1C1917] hover:underline">
                  Owner Login
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Subtle Powered by Intrahelp Footer */}
      <footer className="mt-14 border-t border-[#E7E0D6] py-7">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 text-xs text-[#78716C] sm:flex-row sm:px-8">
          <p>
            © {new Date().getFullYear()} {restaurant.name}. Restaurant OS digital dining experience.
          </p>
          <p>
            Powered by{' '}
            <Link to="/" className="font-semibold text-[#1C1917] hover:text-[#EA580C]">
              Intrahelp
            </Link>{' '}
            · Intrahelp Dine
          </p>
        </div>
      </footer>

      {/* Compact Floating Cart Bar on mobile */}
      {cartStats.count > 0 && !cartOpen && (
        <div className="fixed right-4 bottom-4 left-4 z-30 mx-auto max-w-md md:hidden">
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            className="flex h-13 w-full items-center justify-between rounded-xl bg-[#1C1917] px-4 text-sm font-semibold text-white shadow-xl"
          >
            <span className="font-mono text-xs tabular-nums">
              {cartStats.count} {cartStats.count === 1 ? 'item' : 'items'} ·{' '}
              {formatINR(cartStats.total)}
            </span>
            <span className="inline-flex items-center gap-1.5 text-[#FDBA74]">
              View Order
              <ShoppingBag className="h-4 w-4" />
            </span>
          </button>
        </div>
      )}

      {/* CALL WAITER CONFIRMATION MODAL */}
      {waiterModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Call Waiter"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/55 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E7E0D6] bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#FFF7ED] text-[#EA580C]">
                  <BellRing className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="font-display text-lg font-semibold text-[#1C1917]">
                    Call a Waiter
                  </h3>
                  <p className="text-xs text-[#78716C]">
                    For {formatTableDisplay(detectedTable || restaurant.tables[0] || 'T01')} ·
                    Instant alert to Counter &amp; Floor Staff
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setWaiterModalOpen(false)}
                aria-label="Close waiter modal"
                className="rounded-lg p-1 text-[#78716C] hover:bg-[#FAF8F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2">
              <p className="text-xs font-medium text-[#57534E]">How can our team assist you?</p>
              <div className="grid grid-cols-1 gap-2">
                {WAITER_REASONS.map((reason) => (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setWaiterReason(reason)}
                    className={`rounded-lg border px-3.5 py-2.5 text-left text-xs font-semibold transition-colors ${
                      waiterReason === reason
                        ? 'border-[#EA580C] bg-[#FFF7ED] text-[#9A3412]'
                        : 'border-[#E7E0D6] bg-[#FAF8F5] text-[#1C1917] hover:border-[#D6CBC0]'
                    }`}
                  >
                    {reason}
                  </button>
                ))}
              </div>
            </div>

            {waiterError && (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#B91C1C]"
              >
                {waiterError}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setWaiterModalOpen(false)}
                className="rounded-lg border border-[#E7E0D6] px-4 py-2 text-xs font-semibold text-[#57534E] hover:bg-[#FAF8F5]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingWaiter}
                onClick={() => void handleConfirmWaiterCall()}
                className="rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] disabled:opacity-60"
              >
                {submittingWaiter ? 'Sending Alert...' : 'Confirm & Call Waiter'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOMER CONSOLIDATED TABLE BILL DRAWER */}
      {billDrawerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="My Table Bill"
          className="fixed inset-0 z-50 flex justify-end bg-[#1C1917]/55 backdrop-blur-[2px]"
        >
          <div className="flex-1" onClick={() => setBillDrawerOpen(false)} aria-hidden="true" />
          <div className="flex h-full w-full max-w-lg flex-col border-l border-[#E7E0D6] bg-[#FAF8F5] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E7E0D6] bg-white px-5 py-4">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1C1917]">
                  My Table Bill
                </h2>
                <p className="text-xs text-[#78716C]">
                  {detectedTable ? formatTableDisplay(detectedTable) : restaurant.name}
                  {activeBill ? ` · ${activeBill.billNumber}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBillDrawerOpen(false)}
                aria-label="Close table bill"
                className="rounded-lg p-2 text-[#57534E] hover:bg-[#F3EFE9]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
              {!activeBill || sessionOrders.length === 0 ? (
                <div className="rounded-2xl border border-[#E7E0D6] bg-white px-6 py-12 text-center">
                  <Receipt className="mx-auto h-8 w-8 text-[#A8A29E]" />
                  <h3 className="mt-3 text-sm font-semibold text-[#1C1917]">
                    No orders on this table bill yet
                  </h3>
                  <p className="mt-1 text-xs text-[#57534E]">
                    Place your first order from the menu. Every order round in this table session
                    will appear consolidated right here.
                  </p>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between rounded-xl border border-[#E7E0D6] bg-white p-4">
                    <div>
                      <p className="font-mono text-xs font-semibold text-[#C2410C]">
                        {activeBill.billNumber}
                      </p>
                      {activeSession && (
                        <p className="mt-0.5 font-mono text-[11px] text-[#78716C]">
                          {formatTableDisplay(activeSession.tableCode)} · Session {activeSession.sessionCode}
                        </p>
                      )}
                      <p className="mt-0.5 text-xs text-[#57534E]">
                        {sessionOrders.length}{' '}
                        {sessionOrders.length === 1 ? 'order' : 'orders'} in session · Pay at counter
                      </p>
                    </div>
                    <BillStatusBadge status={activeBill.status} />
                  </div>

                  {/* Orders in Current Table Session */}
                  <div className="space-y-3">
                    {sessionOrders.map((ord, idx) => (
                      <div
                        key={ord.id}
                        className="rounded-xl border border-[#E7E0D6] bg-white p-4"
                      >
                        <div className="flex items-center justify-between gap-2 border-b border-[#F3EFE9] pb-2.5">
                          <div>
                            <Link
                              to={`/track/${encodeURIComponent(ord.id)}`}
                              onClick={() => setBillDrawerOpen(false)}
                              className="font-mono text-xs font-semibold text-[#C2410C] hover:underline"
                            >
                              Round {sessionOrders.length - idx} · {ord.id}
                            </Link>
                            <p className="text-[11px] text-[#78716C]">
                              {formatTimeShort(ord.createdAt)}
                            </p>
                          </div>
                          <OrderStatusBadge status={ord.orderStatus} />
                        </div>

                        <ul className="mt-2.5 space-y-1.5 text-xs">
                          {ord.items.map((item) => (
                            <li
                              key={`${ord.id}_${item.dishId}`}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="text-[#1C1917]">
                                {item.name}{' '}
                                <span className="font-mono text-[#78716C]">× {item.quantity}</span>
                              </span>
                              <span className="font-mono font-medium text-[#1C1917] tabular-nums">
                                {formatINR(item.subtotal)}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>

                  {/* Consolidated Totals */}
                  <div className="rounded-xl border border-[#E7E0D6] bg-white p-4 text-sm">
                    <div className="flex justify-between py-1 text-[#57534E]">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">
                        {formatINR(activeBill.subtotal)}
                      </span>
                    </div>
                    <div className="flex justify-between py-1 text-[#57534E]">
                      <span>GST ({activeBill.gstPercent}%)</span>
                      <span className="font-mono tabular-nums">
                        {formatINR(activeBill.gstAmount)}
                      </span>
                    </div>
                    {activeBill.serviceChargePercent > 0 && (
                      <div className="flex justify-between py-1 text-[#57534E]">
                        <span>Service Charge ({activeBill.serviceChargePercent}%)</span>
                        <span className="font-mono tabular-nums">
                          {formatINR(activeBill.serviceChargeAmount)}
                        </span>
                      </div>
                    )}
                    <div className="mt-2 flex justify-between border-t border-[#E7E0D6] pt-2.5 text-base font-semibold text-[#1C1917]">
                      <span>Grand Total</span>
                      <span className="font-mono tabular-nums">
                        {formatINR(activeBill.grandTotal)}
                      </span>
                    </div>
                    <div className="mt-2 flex justify-between text-xs text-[#15803D]">
                      <span>Paid So Far</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatINR(activeBill.amountPaid)}
                      </span>
                    </div>
                    <div className="mt-1 flex justify-between text-xs font-semibold text-[#C2410C]">
                      <span>Remaining Balance</span>
                      <span className="font-mono tabular-nums">
                        {formatINR(activeBill.balanceDue)}
                      </span>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="space-y-2 border-t border-[#E7E0D6] bg-white px-5 py-4">
              <button
                type="button"
                onClick={() => setBillDrawerOpen(false)}
                className="w-full rounded-xl bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C]"
              >
                Order More Dishes
              </button>
              <button
                type="button"
                onClick={() => {
                  setBillDrawerOpen(false);
                  setWaiterReason('Ready for the bill');
                  setWaiterError('');
                  setWaiterModalOpen(true);
                }}
                className="w-full rounded-lg border border-[#E7E0D6] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF8F5]"
              >
                Request Waiter for Bill Settlement
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Cart, Pay-at-Counter & WhatsApp Checkout Drawer */}
      <CartDrawer
        open={cartOpen}
        onClose={handleCloseCart}
        initialTable={detectedTable}
        activeSessionId={activeSession?.id}
        onSessionResolved={handleSessionResolved}
      />
    </div>
  );
};
