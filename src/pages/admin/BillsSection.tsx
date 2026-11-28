import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  IndianRupee,
  Receipt,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { BillPaymentMethod, BillRecord, BillStatus } from '../../types/restaurant';
import {
  formatDateTime,
  formatINR,
  formatTableDisplay,
  getElapsedMinutes,
} from '../../utils/formatters';
import { BillStatusBadge, PaymentStatusBadge } from '../../components/StatusBadge';

type BillFilter = 'all' | BillStatus;

const COUNTER_METHODS: BillPaymentMethod[] = ['Cash', 'UPI', 'Card'];

export const BillsSection: React.FC = () => {
  const {
    restaurant,
    tableSessions,
    bills,
    orders,
    payments,
    recordBillPayment,
    closeBillAndSession,
    undoRecentBillClosure,
  } = useDineStore();

  const [statusFilter, setStatusFilter] = useState<BillFilter>('all');
  const [search, setSearch] = useState('');
  const [payModalBill, setPayModalBill] = useState<BillRecord | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<BillPaymentMethod>('UPI');
  const [payNote, setPayNote] = useState('');
  const [payManuallyConfirmed, setPayManuallyConfirmed] = useState(false);
  const [submittingPayment, setSubmittingPayment] = useState(false);
  const paymentIdempotencyKeyRef = useRef<string>('');

  const sessionMap = useMemo(
    () => new Map(tableSessions.map((s) => [s.id, s])),
    [tableSessions]
  );

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bills.filter((b) => {
      if (statusFilter !== 'all' && b.status !== statusFilter) return false;
      if (q) {
        const sesCode = sessionMap.get(b.sessionId)?.sessionCode || '';
        const hay = `${b.billNumber} ${b.tableCode} ${b.sessionId} ${sesCode}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [bills, statusFilter, search, sessionMap]);

  const openCollectModal = (bill: BillRecord) => {
    setPayModalBill(bill);
    setPayAmount(String(bill.balanceDue > 0 ? bill.balanceDue : bill.grandTotal));
    setPayMethod('UPI');
    setPayNote('');
    setPayManuallyConfirmed(false);
    paymentIdempotencyKeyRef.current = `idem_adm_pay_${bill.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payModalBill || submittingPayment || !payManuallyConfirmed) return;
    const numeric = Number(payAmount);
    if (!Number.isFinite(numeric) || numeric <= 0) return;
    setSubmittingPayment(true);
    try {
      const recorded = await recordBillPayment({
        billId: payModalBill.id,
        amount: numeric,
        method: payMethod,
        manuallyConfirmed: true,
        note: payNote.trim() || undefined,
        idempotencyKey: paymentIdempotencyKeyRef.current,
      });
      if (recorded) {
        setPayModalBill(null);
        setPayManuallyConfirmed(false);
      }
    } finally {
      setSubmittingPayment(false);
    }
  };

  const counts = useMemo(() => {
    return {
      all: bills.length,
      open: bills.filter((b) => b.status === 'open').length,
      partially_paid: bills.filter((b) => b.status === 'partially_paid').length,
      paid: bills.filter((b) => b.status === 'paid').length,
      closed: bills.filter((b) => b.status === 'closed').length,
    };
  }, [bills]);

  const tabs: { id: BillFilter; label: string; count: number }[] = [
    { id: 'all', label: 'All Bills', count: counts.all },
    { id: 'open', label: 'Unpaid / Open', count: counts.open },
    { id: 'partially_paid', label: 'Partially Paid', count: counts.partially_paid },
    { id: 'paid', label: 'Paid (Ready to Close)', count: counts.paid },
    { id: 'closed', label: 'Closed Sessions', count: counts.closed },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
          Table Bills &amp; Counter Settlement
        </h1>
        <p className="mt-1 text-sm text-[#57534E]">
          Consolidated per-session table bills with GST ({restaurant.gstPercent}%), split/partial
          Cash, UPI, or Card payment collection, table session closure, and{' '}
          {restaurant.undoWindowMinutes}-minute undo window.
        </p>
      </div>

      {/* Filters */}
      <div className="space-y-3 rounded-xl border border-[#E7E0D6] bg-white p-4">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStatusFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === tab.id
                  ? 'bg-[#1C1917] text-white'
                  : 'bg-[#FAF8F5] text-[#57534E] hover:bg-[#F3EFE9] hover:text-[#1C1917]'
              }`}
            >
              {tab.label} <span className="font-mono opacity-80 tabular-nums">({tab.count})</span>
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Bill Number, Session ID, or Table (e.g. T01)..."
            className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-2 pr-3 pl-9 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* Bills List */}
      {filteredBills.length === 0 ? (
        <div className="rounded-xl border border-[#E7E0D6] bg-white px-6 py-14 text-center">
          <Receipt className="mx-auto h-9 w-9 text-[#A8A29E]" />
          <h2 className="mt-3 text-base font-semibold text-[#1C1917]">No table bills found</h2>
          <p className="mt-1 text-xs text-[#57534E]">
            Table bills are automatically created when guests place dine-in orders from a table QR.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredBills.map((bill) => {
            const session = sessionMap.get(bill.sessionId);
            const billOrders = orders.filter(
              (o) =>
                o.sessionId === bill.sessionId &&
                o.orderStatus !== 'CANCELLED' &&
                o.orderStatus !== 'REJECTED'
            );
            const billPayments = payments.filter(
              (p) => p.billId === bill.id && p.paymentStatus === 'PAID' && !p.isLegacyDemo
            );
            const canUndoClose =
              bill.status === 'closed' &&
              bill.closedAt &&
              getElapsedMinutes(bill.closedAt) <= restaurant.undoWindowMinutes;

            return (
              <div
                key={bill.id}
                className="flex flex-col justify-between rounded-xl border border-[#E7E0D6] bg-white p-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs font-semibold text-[#C2410C]">
                        {bill.billNumber} · Session {session?.sessionCode || bill.sessionId}
                      </p>
                      <h3 className="mt-0.5 font-display text-lg font-semibold text-[#1C1917]">
                        {formatTableDisplay(bill.tableCode)}
                      </h3>
                      <p className="font-mono text-[11px] text-[#78716C] tabular-nums">
                        Opened {formatDateTime(bill.createdAt)} · {billOrders.length}{' '}
                        {billOrders.length === 1 ? 'order' : 'orders'}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <PaymentStatusBadge status={bill.paymentStatus} />
                      <BillStatusBadge status={bill.status} />
                    </div>
                  </div>

                  {/* Orders summary inside bill */}
                  {billOrders.length > 0 && (
                    <div className="mt-3 rounded-lg border border-[#F3EFE9] bg-[#FAF8F5] p-3 text-xs">
                      {billOrders.map((ord) => (
                        <div
                          key={ord.id}
                          className="flex items-center justify-between gap-2 border-b border-[#EFEAE2] py-1 last:border-b-0"
                        >
                          <span className="truncate font-medium text-[#1C1917]">
                            <span className="font-mono text-[11px] text-[#78716C]">{ord.id}</span> ·{' '}
                            {ord.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
                          </span>
                          <span className="shrink-0 font-mono font-semibold text-[#1C1917] tabular-nums">
                            {formatINR(ord.totalAmount)}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Financial Totals */}
                  <dl className="mt-3 space-y-1 text-xs">
                    <div className="flex justify-between text-[#57534E]">
                      <dt>Subtotal</dt>
                      <dd className="font-mono tabular-nums">{formatINR(bill.subtotal)}</dd>
                    </div>
                    {bill.gstAmount > 0 && (
                      <div className="flex justify-between text-[#57534E]">
                        <dt>GST ({bill.gstPercent}%)</dt>
                        <dd className="font-mono tabular-nums">{formatINR(bill.gstAmount)}</dd>
                      </div>
                    )}
                    {bill.serviceChargeAmount > 0 && (
                      <div className="flex justify-between text-[#57534E]">
                        <dt>Service Charge ({bill.serviceChargePercent}%)</dt>
                        <dd className="font-mono tabular-nums">
                          {formatINR(bill.serviceChargeAmount)}
                        </dd>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-[#E7E0D6] pt-2 text-sm font-semibold text-[#1C1917]">
                      <dt>Grand Total</dt>
                      <dd className="font-mono tabular-nums">{formatINR(bill.grandTotal)}</dd>
                    </div>
                    <div className="flex justify-between text-[#15803D]">
                      <dt>
                        Total Paid ({billPayments.length} receipt
                        {billPayments.length === 1 ? '' : 's'})
                      </dt>
                      <dd className="font-mono font-semibold tabular-nums">
                        {formatINR(bill.amountPaid)}
                      </dd>
                    </div>
                    <div className="flex justify-between font-semibold text-[#C2410C]">
                      <dt>Outstanding Balance</dt>
                      <dd className="font-mono tabular-nums">{formatINR(bill.balanceDue)}</dd>
                    </div>
                  </dl>
                </div>

                {/* Actions */}
                <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-[#F3EFE9] pt-3">
                  {bill.status !== 'closed' && bill.status !== 'voided' && (
                    <>
                      {bill.balanceDue > 0 && (
                        <button
                          type="button"
                          onClick={() => openCollectModal(bill)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C]"
                        >
                          <IndianRupee className="h-3.5 w-3.5" />
                          Record Counter Payment
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void closeBillAndSession(bill.id)}
                        disabled={bill.balanceDue > 0}
                        title={
                          bill.balanceDue > 0
                            ? 'Collect remaining balance before closing table session'
                            : 'Close bill and free table for next guests'
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#15803D] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Close Table Session
                      </button>
                    </>
                  )}
                  {canUndoClose && (
                    <button
                      type="button"
                      onClick={() => void undoRecentBillClosure(bill.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#57534E] hover:bg-[#FAF8F5] hover:text-[#1C1917]"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Undo Closure
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Record Counter Payment Modal (Cash / UPI / Card + Mandatory Manual Confirmation) */}
      {payModalBill && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Record counter payment for ${payModalBill.billNumber}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-md rounded-2xl border border-[#E7E0D6] bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E7E0D6] pb-3">
              <div>
                <p className="font-mono text-xs font-semibold text-[#C2410C]">
                  {payModalBill.billNumber}
                </p>
                <h2 className="font-display text-lg font-semibold text-[#1C1917]">
                  Record Payment · {formatTableDisplay(payModalBill.tableCode)}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setPayModalBill(null)}
                aria-label="Close payment modal"
                className="rounded-lg p-1.5 text-[#78716C] hover:bg-[#FAF8F5]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRecordPayment} className="mt-4 space-y-4">
              <div className="flex justify-between rounded-lg bg-[#FAF8F5] px-3.5 py-2.5 text-xs">
                <span className="text-[#57534E]">Outstanding Balance Due</span>
                <span className="font-mono font-bold text-[#1C1917] tabular-nums">
                  {formatINR(payModalBill.balanceDue)}
                </span>
              </div>

              <div>
                <label
                  htmlFor="bill-pay-amount"
                  className="block text-xs font-medium text-[#57534E]"
                >
                  Amount Received (INR ₹) — Supports Partial / Split Payments
                </label>
                <input
                  id="bill-pay-amount"
                  type="number"
                  min={1}
                  max={payModalBill.balanceDue}
                  step="0.01"
                  required
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2 font-mono text-sm font-semibold text-[#1C1917] tabular-nums focus:border-[#EA580C] focus:bg-white focus:outline-none"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-[#57534E]">
                  Payment Method (Counter Receipt)
                </span>
                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {COUNTER_METHODS.map((method) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setPayMethod(method)}
                      className={`rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                        payMethod === method
                          ? 'border-[#EA580C] bg-[#FFF7ED] text-[#C2410C]'
                          : 'border-[#E7E0D6] bg-white text-[#57534E] hover:bg-[#FAF8F5]'
                      }`}
                    >
                      {method}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="bill-pay-note" className="block text-xs font-medium text-[#57534E]">
                  Receipt Reference / Note (Optional)
                </label>
                <input
                  id="bill-pay-note"
                  type="text"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. Split 50/50 UPI + Cash"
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

              <div className="flex justify-end gap-2 border-t border-[#E7E0D6] pt-4">
                <button
                  type="button"
                  onClick={() => setPayModalBill(null)}
                  className="rounded-lg border border-[#E7E0D6] px-4 py-2 text-xs font-semibold text-[#1C1917]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingPayment || !payManuallyConfirmed}
                  className="rounded-lg bg-[#15803D] px-5 py-2 text-xs font-semibold text-white hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {submittingPayment ? 'Recording...' : `Record ${payMethod} Payment`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
