import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChefHat,
  Clock,
  Flame,
  Info,
  Loader2,
  PackageCheck,
  Search,
  Utensils,
  UtensilsCrossed,
  XCircle,
} from 'lucide-react';
import { useDineStore, useRealtimeScope } from '../context/DineStoreContext';
import { ACTIVE_PROGRESS_STEPS, OrderStatus } from '../types/restaurant';
import { formatDateTime, formatINR, formatTableDisplay } from '../utils/formatters';
import { OrderStatusBadge, PaymentStatusBadge } from '../components/StatusBadge';
import { ConnectionStatusBadge } from '../components/ConnectionStatusBadge';

function getOrderProgressDescription(status: OrderStatus): string {
  switch (status) {
    case 'NEW':
      return 'Order placed — awaiting acceptance by Spice Garden Kitchen.';
    case 'ACCEPTED':
      return 'Accepted by Kitchen — queued for preparation across stations.';
    case 'PREPARING':
      return 'Chefs are freshly preparing your dishes now.';
    case 'READY':
      return 'Your dishes are ready at the kitchen pass and arriving shortly.';
    case 'SERVED':
      return 'Order served at your table. Enjoy your meal and pay at the counter when ready!';
    case 'REJECTED':
      return 'This order could not be accepted by the kitchen.';
    case 'CANCELLED':
      return 'This order has been cancelled.';
  }
}

export const OrderTrackingPage: React.FC = () => {
  const { orderId } = useParams<{ orderId?: string }>();
  const navigate = useNavigate();

  useRealtimeScope('order_tracking', orderId);

  const { restaurant, orders, kitchenAssignments, getOrderById, fetchPublicOrderById } =
    useDineStore();

  const [lookupInput, setLookupInput] = useState(orderId || '');
  const [loadingOrder, setLoadingOrder] = useState(false);

  const order = orderId ? getOrderById(orderId) : undefined;

  useEffect(() => {
    setLookupInput(orderId || '');
    if (!orderId) return;
    let active = true;
    setLoadingOrder(true);
    void fetchPublicOrderById(orderId).finally(() => {
      if (active) setLoadingOrder(false);
    });
    return () => {
      active = false;
    };
  }, [orderId, fetchPublicOrderById]);

  const orderStationAssignments = useMemo(
    () => (order ? kitchenAssignments.filter((a) => a.orderId === order.id) : []),
    [order, kitchenAssignments]
  );

  useEffect(() => {
    document.title = order
      ? `Track Order ${order.id} — ${restaurant.name} | Intrahelp Dine`
      : `Track Your Order — ${restaurant.name} | Intrahelp Dine`;
  }, [order, restaurant.name]);

  const handleLookupSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupInput.trim()) return;
    navigate(`/track/${encodeURIComponent(lookupInput.trim())}`);
  };

  const isTerminated =
    order?.orderStatus === 'REJECTED' || order?.orderStatus === 'CANCELLED';

  const currentStepIndex = useMemo(() => {
    if (!order) return -1;
    return ACTIVE_PROGRESS_STEPS.indexOf(order.orderStatus);
  }, [order]);

  const orderMoreUrl = order?.tableNumber
    ? `/r/spice-garden?table=${encodeURIComponent(order.tableNumber)}`
    : '/r/spice-garden';

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
      <header className="sticky top-0 z-30 border-b border-[#E7E0D6] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-8 px-4 sm:px-8">
          <Link
            to="/r/spice-garden"
            className="font-display text-lg font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0 sm:text-xl"
          >
            {restaurant.name}
          </Link>

          <nav
            aria-label="Tracking navigation"
            className="hidden items-center gap-6 text-sm font-medium text-[#57534E] md:flex"
          >
            <Link
              to={orderMoreUrl}
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Digital Menu
            </Link>
            <Link
              to="/track"
              className="font-semibold text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Track Orders
            </Link>
            <Link
              to="/admin"
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Owner Console
            </Link>
          </nav>

          <div className="shrink-0">
            <Link
              to={orderMoreUrl}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap"
            >
              <UtensilsCrossed className="h-3.5 w-3.5" />
              Order More
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-8 sm:py-10">
        {loadingOrder && !order ? (
          <div className="flex flex-col items-center justify-center rounded-2xl border border-[#E7E0D6] bg-white px-6 py-16 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-[#EA580C]" />
            <p className="mt-3 text-sm font-semibold text-[#1C1917]">
              Fetching live status for {orderId}...
            </p>
            <p className="mt-1 text-xs text-[#78716C]">
              Syncing directly with Spice Garden&apos;s order database.
            </p>
          </div>
        ) : order ? (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Link
                to="/track"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#57534E] hover:text-[#1C1917]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                All Recent Orders
              </Link>

              <ConnectionStatusBadge showRefresh />
            </div>

            {/* Primary Status Hero Card */}
            <section className="rounded-2xl border border-[#E7E0D6] bg-white p-6 sm:p-8">
              <div className="flex flex-col justify-between gap-4 border-b border-[#F3EFE9] pb-6 sm:flex-row sm:items-start">
                <div>
                  <p className="font-mono text-xs font-semibold text-[#C2410C]">
                    ORDER ID · {order.id}
                  </p>
                  <h1 className="mt-1.5 font-display text-2xl font-semibold text-[#1C1917] sm:text-3xl">
                    {order.orderStatus}
                  </h1>
                  <p className="mt-1.5 text-sm text-[#57534E]">
                    Placed on {formatDateTime(order.createdAt)} ·{' '}
                    <strong className="font-mono text-[#1C1917]">
                      {formatTableDisplay(order.tableNumber)}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <PaymentStatusBadge status={order.paymentStatus} />
                  <OrderStatusBadge status={order.orderStatus} />
                </div>
              </div>

              <div className="mt-5 flex flex-col justify-between gap-3 rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] px-4 py-3.5 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
                  <div>
                    <p className="text-xs font-semibold text-[#1C1917]">Live Kitchen Status</p>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      {getOrderProgressDescription(order.orderStatus)}
                    </p>
                  </div>
                </div>
                <span className="text-[11px] text-[#78716C] shrink-0">
                  Real-time updates via Spice Garden KDS
                </span>
              </div>

              {/* 5-Step Progress Tracker OR Rejected/Cancelled */}
              {isTerminated ? (
                <div className="mt-6 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-5">
                  <div className="flex items-start gap-3">
                    {order.orderStatus === 'REJECTED' ? (
                      <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" />
                    ) : (
                      <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#B91C1C]" />
                    )}
                    <div>
                      <h2 className="text-base font-semibold text-[#991B1B]">
                        {order.orderStatus === 'REJECTED'
                          ? 'This order could not be accepted'
                          : 'This order has been cancelled'}
                      </h2>
                      <p className="mt-1 text-sm leading-relaxed text-[#7F1D1D]">
                        {order.cancellationReason ||
                          order.statusNote ||
                          'Please speak with restaurant counter staff or place a fresh order from the menu.'}
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mt-8">
                  <h2 className="text-xs font-semibold tracking-wide text-[#78716C] uppercase">
                    Live Order Progress
                  </h2>
                  <ol className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {ACTIVE_PROGRESS_STEPS.map((stepName, index) => {
                      const isCompleted = index < currentStepIndex;
                      const isCurrent = index === currentStepIndex;
                      const StepIcon =
                        stepName === 'PREPARING'
                          ? ChefHat
                          : stepName === 'READY'
                            ? PackageCheck
                            : stepName === 'SERVED'
                              ? Utensils
                              : Check;

                      return (
                        <li
                          key={stepName}
                          className={`flex flex-col rounded-xl border p-3.5 transition-colors ${
                            isCurrent
                              ? 'border-[#EA580C] bg-[#FFF7ED]'
                              : isCompleted
                                ? 'border-[#BBF7D0] bg-[#F0FDF4]'
                                : 'border-[#E7E0D6] bg-[#FAF8F5]'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span
                              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold ${
                                isCurrent
                                  ? 'bg-[#EA580C] text-white'
                                  : isCompleted
                                    ? 'bg-[#15803D] text-white'
                                    : 'border border-[#D6CBC0] bg-white text-[#78716C]'
                              }`}
                            >
                              {isCompleted || isCurrent ? (
                                <StepIcon className="h-3.5 w-3.5" />
                              ) : (
                                index + 1
                              )}
                            </span>
                            <span className="font-mono text-[10px] font-medium text-[#78716C]">
                              0{index + 1}
                            </span>
                          </div>
                          <p
                            className={`mt-3 text-xs font-semibold leading-snug ${
                              isCurrent
                                ? 'text-[#9A3412]'
                                : isCompleted
                                  ? 'text-[#166534]'
                                  : 'text-[#78716C]'
                            }`}
                          >
                            {stepName}
                          </p>
                        </li>
                      );
                    })}
                  </ol>
                </div>
              )}

              {/* Live Kitchen Station Progress Breakdown */}
              {orderStationAssignments.length > 0 && !isTerminated && (
                <div className="mt-6 rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-4">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917]">
                    <Flame className="h-4 w-4 text-[#EA580C]" />
                    Kitchen Station Progress
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {orderStationAssignments.map((st) => (
                      <div
                        key={st.id}
                        className="flex items-center justify-between rounded-lg border border-[#E7E0D6] bg-white px-3.5 py-2.5 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[#1C1917]">{st.stationName}</p>
                          <p className="text-[11px] text-[#78716C]">
                            {st.items.map((i) => `${i.name} ×${i.quantity}`).join(', ')}
                          </p>
                        </div>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase ${
                            st.status === 'ready'
                              ? 'bg-[#F0FDF4] text-[#15803D]'
                              : st.status === 'preparing'
                                ? 'bg-[#FEFCE8] text-[#A16207]'
                                : 'bg-[#FFF7ED] text-[#C2410C]'
                          }`}
                        >
                          {st.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {order.paymentStatus !== 'PAID' && !isTerminated && (
                <div className="mt-6 flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 text-xs leading-relaxed text-[#92400E]">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
                  <span>
                    Payment Status: <strong>{order.paymentStatus.replace('_', ' ')}</strong>. You
                    can pay your consolidated table bill at the restaurant counter (Cash, UPI, or
                    Card) after your meal.
                  </span>
                </div>
              )}
            </section>

            {/* Two-Column Summary + Status History */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <section className="rounded-2xl border border-[#E7E0D6] bg-white p-6 lg:col-span-7">
                <h2 className="font-display text-lg font-semibold text-[#1C1917]">
                  Order Summary
                </h2>

                <div className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-[#FAF8F5] p-3.5 text-xs sm:grid-cols-3">
                  <div>
                    <span className="text-[#78716C]">Guest</span>
                    <p className="mt-0.5 font-semibold text-[#1C1917]">{order.customerName}</p>
                  </div>
                  <div>
                    <span className="text-[#78716C]">Phone</span>
                    <p className="mt-0.5 font-mono font-medium text-[#1C1917]">
                      {order.customerPhone}
                    </p>
                  </div>
                  <div>
                    <span className="text-[#78716C]">Table</span>
                    <p className="mt-0.5 font-mono font-semibold text-[#1C1917]">
                      {formatTableDisplay(order.tableNumber)}
                    </p>
                  </div>
                </div>

                <ul className="mt-4 divide-y divide-[#F3EFE9]">
                  {order.items.map((item) => (
                    <li
                      key={`${order.id}_${item.dishId}`}
                      className="flex items-center justify-between gap-3 py-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-[#1C1917]">{item.name}</p>
                        <p className="font-mono text-xs text-[#78716C] tabular-nums">
                          {formatINR(item.price)} × {item.quantity}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-[#1C1917] tabular-nums">
                        {formatINR(item.subtotal)}
                      </span>
                    </li>
                  ))}
                </ul>

                {order.specialInstructions && (
                  <div className="mt-3 rounded-lg bg-[#FAF8F5] p-3 text-xs text-[#57534E]">
                    <span className="font-semibold text-[#1C1917]">Special Instructions:</span>{' '}
                    {order.specialInstructions}
                  </div>
                )}

                <div className="mt-4 flex items-center justify-between border-t border-[#E7E0D6] pt-4 text-base font-semibold text-[#1C1917]">
                  <span>Order Subtotal</span>
                  <span className="font-mono tabular-nums">{formatINR(order.totalAmount)}</span>
                </div>
              </section>

              <section className="rounded-2xl border border-[#E7E0D6] bg-white p-6 lg:col-span-5">
                <h2 className="font-display text-lg font-semibold text-[#1C1917]">
                  Status Timeline
                </h2>
                <p className="mt-0.5 text-xs text-[#78716C]">
                  Audited kitchen &amp; service transitions for this order.
                </p>

                <ol className="mt-5 space-y-4">
                  {[...order.statusHistory].reverse().map((entry, idx) => (
                    <li
                      key={`${entry.timestamp}_${idx}`}
                      className="relative border-b border-[#F3EFE9] pb-3.5 last:border-b-0 last:pb-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-semibold text-[#1C1917]">
                          {entry.previousStatus ? `${entry.previousStatus} → ` : ''}
                          {entry.status}
                        </span>
                        <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                          {formatDateTime(entry.timestamp)}
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-[#78716C]">
                        Updated by {entry.updatedBy}
                        {entry.updatedByRole ? ` (${entry.updatedByRole})` : ''}
                      </p>
                      {entry.note && (
                        <p className="mt-1 text-xs leading-relaxed text-[#57534E]">{entry.note}</p>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            </div>
          </div>
        ) : (
          <div className="space-y-8">
            <div className="rounded-2xl border border-[#E7E0D6] bg-white p-6 sm:p-8">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-semibold text-[#C2410C]">SPICE GARDEN · LIVE TRACKER</p>
                <ConnectionStatusBadge showRefresh />
              </div>
              <h1 className="mt-1.5 font-display text-2xl font-semibold text-[#1C1917] sm:text-3xl">
                Track Your Order
              </h1>
              <p className="mt-2 max-w-xl text-sm text-[#57534E]">
                Enter your Order ID (for example, <span className="font-mono">ORD-SG-48210</span>)
                or select one of your recent orders.
              </p>

              <form onSubmit={handleLookupSubmit} className="mt-5 flex flex-col gap-3 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                  <input
                    type="text"
                    value={lookupInput}
                    onChange={(e) => setLookupInput(e.target.value)}
                    placeholder="Enter Order ID (e.g. ORD-SG-12345)"
                    className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-2.5 pr-4 pl-10 font-mono text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  className="rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap"
                >
                  Find Order
                </button>
              </form>

              {orderId && !order && (
                <p role="alert" className="mt-3 text-xs font-medium text-[#DC2626]">
                  No order found with ID &ldquo;{orderId}&rdquo;.
                </p>
              )}
            </div>

            <section>
              <div className="flex items-center justify-between">
                <h2 className="font-display text-xl font-semibold text-[#1C1917]">
                  Recent Orders ({orders.length})
                </h2>
                <Link
                  to="/r/spice-garden"
                  className="text-xs font-semibold text-[#C2410C] hover:underline"
                >
                  Back to Spice Garden Menu →
                </Link>
              </div>

              {orders.length === 0 ? (
                <div className="mt-4 rounded-2xl border border-[#E7E0D6] bg-white px-6 py-12 text-center">
                  <UtensilsCrossed className="mx-auto h-8 w-8 text-[#A8A29E]" />
                  <h3 className="mt-3 text-base font-semibold text-[#1C1917]">
                    No orders placed yet
                  </h3>
                  <p className="mt-1.5 text-sm text-[#57534E]">
                    Add dishes from the Spice Garden menu to watch live kitchen progress here.
                  </p>
                  <Link
                    to="/r/spice-garden?table=T01"
                    className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C]"
                  >
                    Browse Spice Garden Menu
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
                  {orders.map((ord) => (
                    <Link
                      key={ord.id}
                      to={`/track/${encodeURIComponent(ord.id)}`}
                      className="flex flex-col justify-between rounded-xl border border-[#E7E0D6] bg-white p-5 transition-all hover:-translate-y-0.5 hover:border-[#EA580C]/50 hover:shadow-sm"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-sm font-semibold text-[#1C1917]">
                            {ord.id}
                          </span>
                          <OrderStatusBadge status={ord.orderStatus} />
                        </div>
                        <p className="mt-2 text-xs text-[#57534E]">
                          {ord.customerName} ·{' '}
                          <span className="font-mono font-semibold text-[#1C1917]">
                            {formatTableDisplay(ord.tableNumber)}
                          </span>{' '}
                          · {ord.items.reduce((s, i) => s + i.quantity, 0)} items
                        </p>
                      </div>

                      <div className="mt-4 flex items-center justify-between border-t border-[#F3EFE9] pt-3">
                        <PaymentStatusBadge status={ord.paymentStatus} />
                        <span className="font-mono text-sm font-semibold text-[#1C1917] tabular-nums">
                          {formatINR(ord.totalAmount)}
                        </span>
                      </div>
                    </Link>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </main>

      <footer className="mt-12 border-t border-[#E7E0D6] py-6">
        <div className="mx-auto flex max-w-5xl flex-col items-center justify-between gap-2 px-4 text-xs text-[#78716C] sm:flex-row sm:px-8">
          <p>{restaurant.name} · Live Order Tracking</p>
          <p>
            Powered by{' '}
            <Link to="/" className="font-semibold text-[#1C1917] hover:text-[#EA580C]">
              Intrahelp
            </Link>{' '}
            · Intrahelp Dine
          </p>
        </div>
      </footer>
    </div>
  );
};
