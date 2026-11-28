import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  ExternalLink,
  Eye,
  Save,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { ORDER_STATUS_LIST, OrderRecord, OrderStatus } from '../../types/restaurant';
import { formatDateTime, formatINR, formatTimeShort } from '../../utils/formatters';
import { OrderStatusBadge, PaymentStatusBadge } from '../../components/StatusBadge';

type OrderFilterKey =
  | 'all'
  | 'NEW'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'READY'
  | 'SERVED'
  | 'CLOSED_ISSUE';

export const OrdersManagementSection: React.FC = () => {
  const {
    orders,
    kitchenAssignments,
    bills,
    updateOrderStatus,
    cancelOrderWithReason,
    updateOrderInternalNote,
  } = useDineStore();

  const [filter, setFilter] = useState<OrderFilterKey>('all');
  const [search, setSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancelBox, setShowCancelBox] = useState(false);

  const selectedOrder: OrderRecord | undefined = useMemo(
    () => orders.find((o) => o.id === selectedOrderId),
    [orders, selectedOrderId]
  );

  const selectedAssignments = useMemo(
    () => (selectedOrder ? kitchenAssignments.filter((a) => a.orderId === selectedOrder.id) : []),
    [kitchenAssignments, selectedOrder]
  );

  const selectedBill = useMemo(
    () => (selectedOrder?.billId ? bills.find((b) => b.id === selectedOrder.billId) : undefined),
    [bills, selectedOrder]
  );

  const openDetails = (order: OrderRecord) => {
    setSelectedOrderId(order.id);
    setNoteDraft(order.internalNote || '');
    setRejectReason('');
    setShowRejectBox(false);
    setCancelReason('');
    setShowCancelBox(false);
  };

  const counts = useMemo(() => {
    return {
      all: orders.length,
      NEW: orders.filter((o) => o.orderStatus === 'NEW').length,
      ACCEPTED: orders.filter((o) => o.orderStatus === 'ACCEPTED').length,
      PREPARING: orders.filter((o) => o.orderStatus === 'PREPARING').length,
      READY: orders.filter((o) => o.orderStatus === 'READY').length,
      SERVED: orders.filter((o) => o.orderStatus === 'SERVED').length,
      CLOSED_ISSUE: orders.filter(
        (o) => o.orderStatus === 'CANCELLED' || o.orderStatus === 'REJECTED'
      ).length,
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      if (filter === 'NEW' && o.orderStatus !== 'NEW') return false;
      if (filter === 'ACCEPTED' && o.orderStatus !== 'ACCEPTED') return false;
      if (filter === 'PREPARING' && o.orderStatus !== 'PREPARING') return false;
      if (filter === 'READY' && o.orderStatus !== 'READY') return false;
      if (filter === 'SERVED' && o.orderStatus !== 'SERVED') return false;
      if (
        filter === 'CLOSED_ISSUE' &&
        o.orderStatus !== 'CANCELLED' &&
        o.orderStatus !== 'REJECTED'
      ) {
        return false;
      }
      if (q) {
        const hay =
          `${o.id} ${o.customerName} ${o.customerPhone} ${o.tableNumber}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, filter, search]);

  const filterTabs: { id: OrderFilterKey; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: counts.all },
    { id: 'NEW', label: 'NEW', count: counts.NEW },
    { id: 'ACCEPTED', label: 'ACCEPTED', count: counts.ACCEPTED },
    { id: 'PREPARING', label: 'PREPARING', count: counts.PREPARING },
    { id: 'READY', label: 'READY', count: counts.READY },
    { id: 'SERVED', label: 'SERVED', count: counts.SERVED },
    { id: 'CLOSED_ISSUE', label: 'CANCELLED / REJECTED', count: counts.CLOSED_ISSUE },
  ];

  const handleStatusChange = (orderId: string, nextStatus: OrderStatus) => {
    updateOrderStatus(orderId, nextStatus);
  };

  const handleConfirmReject = () => {
    if (!selectedOrder) return;
    updateOrderStatus(
      selectedOrder.id,
      'REJECTED',
      rejectReason.trim() || 'Rejected by Owner.'
    );
    setShowRejectBox(false);
    setRejectReason('');
  };

  const handleConfirmCancel = async () => {
    if (!selectedOrder) return;
    const ok = await cancelOrderWithReason(
      selectedOrder.id,
      cancelReason.trim() || 'Cancelled by Owner.'
    );
    if (ok) {
      setShowCancelBox(false);
      setCancelReason('');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">Live Order Queue</h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Track incoming Pay-at-Counter &amp; WhatsApp orders, inspect kitchen station progress,
            and manage status transitions live.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/kitchen"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3.5 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-[#FAF8F5] whitespace-nowrap"
          >
            <ChefHat className="h-3.5 w-3.5 text-[#EA580C]" />
            Open KDS
          </Link>
          <Link
            to="/r/spice-garden?table=T01"
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap"
          >
            Place Test Order
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>
      </div>

      {/* Filter Bar & Search */}
      <div className="space-y-3 rounded-xl border border-[#E7E0D6] bg-white p-4">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filter === tab.id
                  ? 'bg-[#1C1917] text-white'
                  : 'bg-[#FAF8F5] text-[#57534E] hover:bg-[#F3EFE9] hover:text-[#1C1917]'
              }`}
            >
              {tab.label}{' '}
              <span className="font-mono opacity-80 tabular-nums">({tab.count})</span>
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Order ID, customer name, table code, or phone..."
            className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-2 pr-3 pl-9 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* Orders Table */}
      <div className="overflow-hidden rounded-xl border border-[#E7E0D6] bg-white">
        {filteredOrders.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <ClipboardList className="mx-auto h-9 w-9 text-[#A8A29E]" />
            <h2 className="mt-3 text-base font-semibold text-[#1C1917]">
              {orders.length === 0 ? 'No orders received yet' : 'No orders match this filter'}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#57534E]">
              {orders.length === 0
                ? 'Orders placed from the Spice Garden digital menu (Pay at Counter or WhatsApp) will appear here immediately.'
                : 'Try selecting "All" or clearing your search query.'}
            </p>
            {orders.length === 0 && (
              <Link
                to="/r/spice-garden?table=T01"
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C]"
              >
                Open Table T01 Menu
              </Link>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[920px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E0D6] bg-[#FAF8F5] text-xs font-semibold text-[#57534E]">
                  <th className="px-4 py-3">Order ID</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Table</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Channel</th>
                  <th className="px-4 py-3">Bill Payment</th>
                  <th className="px-4 py-3">Order Status</th>
                  <th className="px-4 py-3">Time</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFE9]">
                {filteredOrders.map((order) => {
                  const isNew = order.orderStatus === 'NEW';
                  return (
                    <tr
                      key={order.id}
                      className={`transition-colors ${
                        isNew ? 'bg-[#FFF7ED]/70 hover:bg-[#FFF7ED]' : 'hover:bg-[#FAF8F5]/75'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-[#1C1917]">
                            {order.id}
                          </span>
                          {isNew && (
                            <span className="text-[10px] font-bold tracking-wide text-[#C2410C] uppercase">
                              NEW
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <p className="font-medium text-[#1C1917]">{order.customerName}</p>
                        <p className="font-mono text-[11px] text-[#78716C]">
                          {order.customerPhone}
                        </p>
                      </td>

                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#1C1917]">
                        {order.tableNumber}
                      </td>

                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#1C1917] tabular-nums">
                        {formatINR(order.totalAmount)}
                      </td>

                      <td className="px-4 py-3 text-xs text-[#57534E]">
                        {order.checkoutChannel === 'whatsapp' ? 'WhatsApp' : 'Dine-In QR'} ·{' '}
                        {order.paymentMethod}
                      </td>

                      <td className="px-4 py-3">
                        <PaymentStatusBadge status={order.paymentStatus} />
                      </td>

                      <td className="px-4 py-3">
                        <OrderStatusBadge status={order.orderStatus} />
                      </td>

                      <td className="px-4 py-3 font-mono text-xs text-[#78716C] tabular-nums whitespace-nowrap">
                        {formatTimeShort(order.createdAt)}
                      </td>

                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => openDetails(order)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#EA580C] hover:text-[#C2410C] whitespace-nowrap"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          View Details
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ORDER DETAIL DRAWER */}
      {selectedOrder && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Order details for ${selectedOrder.id}`}
          className="fixed inset-0 z-50 flex justify-end bg-[#1C1917]/50 backdrop-blur-[2px]"
        >
          <div className="flex-1" onClick={() => setSelectedOrderId(null)} aria-hidden="true" />
          <div className="flex h-full w-full max-w-xl flex-col border-l border-[#E7E0D6] bg-[#FAF8F5] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E7E0D6] bg-white px-6 py-4">
              <div>
                <p className="font-mono text-xs font-semibold text-[#C2410C]">
                  {selectedOrder.id}
                  {selectedBill ? ` · ${selectedBill.billNumber}` : ''}
                </p>
                <h2 className="mt-0.5 font-display text-lg font-semibold text-[#1C1917]">
                  {selectedOrder.customerName} · {selectedOrder.tableNumber}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                aria-label="Close order details"
                className="rounded-lg p-1.5 text-[#57534E] hover:bg-[#F3EFE9] hover:text-[#1C1917]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
              {/* Quick Accept / Reject Controls for NEW Orders */}
              {selectedOrder.orderStatus === 'NEW' && (
                <div className="rounded-xl border border-[#FDBA74] bg-[#FFF7ED] p-4">
                  <p className="text-xs font-semibold text-[#9A3412]">
                    New Incoming Order — Action Needed
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={() => updateOrderStatus(selectedOrder.id, 'ACCEPTED')}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                    >
                      <CheckCircle2 className="h-4 w-4" />
                      Accept Order
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowRejectBox((prev) => !prev)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#FCA5A5] bg-white px-4 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                    >
                      <XCircle className="h-4 w-4" />
                      Reject Order
                    </button>
                  </div>

                  {showRejectBox && (
                    <div className="mt-3 space-y-2 border-t border-[#FED7AA] pt-3">
                      <label
                        htmlFor="reject-reason-input"
                        className="block text-xs font-medium text-[#7C2D12]"
                      >
                        Reason shown on customer tracking page
                      </label>
                      <input
                        id="reject-reason-input"
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="e.g. Dish sold out for tonight"
                        className="w-full rounded-lg border border-[#FDBA74] bg-white px-3 py-2 text-xs text-[#1C1917] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleConfirmReject}
                        className="rounded-lg bg-[#DC2626] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#B91C1C]"
                      >
                        Confirm Rejection
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Kitchen Station Routing Breakdown */}
              {selectedAssignments.length > 0 && (
                <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
                  <div className="flex items-center gap-2">
                    <ChefHat className="h-4 w-4 text-[#EA580C]" />
                    <h3 className="text-sm font-semibold text-[#1C1917]">
                      Kitchen Station Progress ({selectedAssignments.length})
                    </h3>
                  </div>
                  <div className="mt-3 space-y-2">
                    {selectedAssignments.map((a) => (
                      <div
                        key={a.id}
                        className="flex items-center justify-between rounded-lg border border-[#F3EFE9] bg-[#FAF8F5] px-3 py-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[#1C1917]">{a.stationName}</p>
                          <p className="text-[11px] text-[#57534E]">
                            {a.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                          </p>
                        </div>
                        <span className="rounded-md border border-[#E7E0D6] bg-white px-2 py-0.5 font-mono text-[10px] font-semibold uppercase text-[#1C1917]">
                          {a.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Status Dropdown + Cancel with Reason */}
              <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="order-status-select"
                    className="text-xs font-semibold text-[#57534E]"
                  >
                    Update Order Status
                  </label>
                  <OrderStatusBadge status={selectedOrder.orderStatus} />
                </div>

                <select
                  id="order-status-select"
                  value={selectedOrder.orderStatus}
                  onChange={(e) =>
                    handleStatusChange(selectedOrder.id, e.target.value as OrderStatus)
                  }
                  className="mt-2.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm font-medium text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                >
                  {ORDER_STATUS_LIST.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>

                {selectedOrder.orderStatus !== 'CANCELLED' &&
                  selectedOrder.orderStatus !== 'REJECTED' && (
                    <div className="mt-3 border-t border-[#F3EFE9] pt-3">
                      <button
                        type="button"
                        onClick={() => setShowCancelBox((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C] hover:underline"
                      >
                        <Ban className="h-3.5 w-3.5" />
                        Cancel Order with Reason
                      </button>

                      {showCancelBox && (
                        <div className="mt-2 space-y-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] p-3">
                          <input
                            type="text"
                            value={cancelReason}
                            onChange={(e) => setCancelReason(e.target.value)}
                            placeholder="Reason for cancellation (recorded in Audit Log)..."
                            className="w-full rounded-md border border-[#FCA5A5] bg-white px-2.5 py-1.5 text-xs text-[#1C1917]"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] text-[#991B1B]">
                              {selectedBill?.status === 'closed'
                                ? 'Blocked: bill is already closed.'
                                : 'Auto-recalculates open table bill.'}
                            </span>
                            <button
                              type="button"
                              disabled={selectedBill?.status === 'closed'}
                              onClick={() => void handleConfirmCancel()}
                              className="rounded-md bg-[#DC2626] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
                            >
                              Confirm Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
              </div>

              {/* Customer & Billing Details */}
              <div className="rounded-xl border border-[#E7E0D6] bg-white p-4 text-xs">
                <h3 className="text-sm font-semibold text-[#1C1917]">
                  Customer &amp; Billing Details
                </h3>
                <dl className="mt-3 divide-y divide-[#F3EFE9]">
                  <div className="flex justify-between py-2">
                    <dt className="text-[#78716C]">Customer</dt>
                    <dd className="font-medium text-[#1C1917]">{selectedOrder.customerName}</dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-[#78716C]">Phone</dt>
                    <dd className="font-mono text-[#1C1917]">{selectedOrder.customerPhone}</dd>
                  </div>
                  <div className="flex justify-between py-2">
                    <dt className="text-[#78716C]">Table</dt>
                    <dd className="font-mono font-semibold text-[#1C1917]">
                      {selectedOrder.tableNumber}
                    </dd>
                  </div>
                  {selectedBill && (
                    <div className="flex justify-between py-2">
                      <dt className="text-[#78716C]">Linked Table Bill</dt>
                      <dd className="font-mono font-semibold text-[#C2410C]">
                        {selectedBill.billNumber} ({selectedBill.paymentStatus})
                      </dd>
                    </div>
                  )}
                  <div className="flex justify-between py-2">
                    <dt className="text-[#78716C]">Placed At</dt>
                    <dd className="font-mono text-[#1C1917] tabular-nums">
                      {formatDateTime(selectedOrder.createdAt)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between py-2">
                    <dt className="text-[#78716C]">Payment Status</dt>
                    <dd>
                      <PaymentStatusBadge status={selectedOrder.paymentStatus} />
                    </dd>
                  </div>
                </dl>
              </div>

              {/* Ordered Dishes List */}
              <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
                <h3 className="text-sm font-semibold text-[#1C1917]">
                  Ordered Dishes ({selectedOrder.items.reduce((s, i) => s + i.quantity, 0)})
                </h3>
                <ul className="mt-3 divide-y divide-[#F3EFE9] text-sm">
                  {selectedOrder.items.map((item) => (
                    <li
                      key={`${selectedOrder.id}_${item.dishId}`}
                      className="flex items-center justify-between gap-3 py-2"
                    >
                      <div>
                        <p className="font-medium text-[#1C1917]">{item.name}</p>
                        <p className="font-mono text-xs text-[#78716C] tabular-nums">
                          {formatINR(item.price)} × {item.quantity}
                          {item.stationName ? ` · ${item.stationName}` : ''}
                        </p>
                      </div>
                      <span className="font-mono font-semibold text-[#1C1917] tabular-nums">
                        {formatINR(item.subtotal)}
                      </span>
                    </li>
                  ))}
                </ul>

                {selectedOrder.specialInstructions && (
                  <p className="mt-3 rounded-lg bg-[#FAF8F5] p-3 text-xs text-[#57534E]">
                    <strong className="text-[#1C1917]">Guest Instructions:</strong>{' '}
                    {selectedOrder.specialInstructions}
                  </p>
                )}

                <div className="mt-3 flex items-center justify-between border-t border-[#E7E0D6] pt-3 text-base font-semibold">
                  <span>Order Subtotal</span>
                  <span className="font-mono tabular-nums">
                    {formatINR(selectedOrder.totalAmount)}
                  </span>
                </div>
              </div>

              {/* Internal Kitchen / Staff Note */}
              <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
                <label
                  htmlFor="internal-order-note"
                  className="block text-sm font-semibold text-[#1C1917]"
                >
                  Internal Staff Note
                </label>
                <textarea
                  id="internal-order-note"
                  rows={2}
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="e.g. Priority table, extra spice requested..."
                  className="mt-2 w-full resize-none rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => updateOrderInternalNote(selectedOrder.id, noteDraft)}
                  className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#1C1917] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#292524]"
                >
                  <Save className="h-3.5 w-3.5" />
                  Save Internal Note
                </button>
              </div>

              {/* Audited Status History */}
              <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
                <h3 className="text-sm font-semibold text-[#1C1917]">Audited Status History</h3>
                <ol className="mt-3 space-y-2.5 text-xs">
                  {[...selectedOrder.statusHistory].reverse().map((h, i) => (
                    <li
                      key={`${h.timestamp}_${i}`}
                      className="border-b border-[#F3EFE9] pb-2 last:border-b-0 last:pb-0"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#1C1917]">
                          {h.previousStatus ? `${h.previousStatus} → ${h.status}` : h.status}
                        </span>
                        <span className="font-mono text-[11px] text-[#78716C] tabular-nums">
                          {formatDateTime(h.timestamp)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#78716C]">
                        {h.updatedBy}
                        {h.updatedByRole ? ` (${h.updatedByRole})` : ''}
                      </p>
                      {h.note && <p className="mt-0.5 text-[#57534E]">{h.note}</p>}
                    </li>
                  ))}
                </ol>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 border-t border-[#E7E0D6] bg-white px-6 py-3.5">
              <Link
                to={`/track/${encodeURIComponent(selectedOrder.id)}`}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C2410C] hover:underline"
              >
                Open Customer Tracking Page
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
              <button
                type="button"
                onClick={() => setSelectedOrderId(null)}
                className="rounded-lg border border-[#E7E0D6] px-4 py-1.5 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF8F5]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
