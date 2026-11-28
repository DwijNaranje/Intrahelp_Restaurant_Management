import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Search, ShieldCheck, Undo2 } from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { PaymentStatus } from '../../types/restaurant';
import { formatDateTime, formatINR, getElapsedMinutes } from '../../utils/formatters';
import { PaymentStatusBadge } from '../../components/StatusBadge';

type PaymentFilter = 'ALL' | PaymentStatus;

export const PaymentsSection: React.FC = () => {
  const { restaurant, payments, bills, undoRecentPayment } = useDineStore();

  const [statusFilter, setStatusFilter] = useState<PaymentFilter>('ALL');
  const [search, setSearch] = useState('');

  const billMap = useMemo(() => {
    const map: Record<string, string> = {};
    bills.forEach((b) => {
      map[b.id] = b.billNumber;
    });
    return map;
  }, [bills]);

  const realPayments = useMemo(() => payments.filter((p) => !p.isLegacyDemo), [payments]);

  const summary = useMemo(() => {
    const paid = realPayments.filter((p) => p.paymentStatus === 'PAID');
    const voided = realPayments.filter((p) => p.paymentStatus === 'VOIDED');
    const totalCollected = paid.reduce((sum, p) => sum + p.amount, 0);
    const cashTotal = paid
      .filter((p) => (p.billPaymentMethod || p.paymentMethod) === 'Cash')
      .reduce((sum, p) => sum + p.amount, 0);
    const upiTotal = paid
      .filter((p) => (p.billPaymentMethod || p.paymentMethod) === 'UPI')
      .reduce((sum, p) => sum + p.amount, 0);
    const cardTotal = paid
      .filter((p) => (p.billPaymentMethod || p.paymentMethod) === 'Card')
      .reduce((sum, p) => sum + p.amount, 0);

    return {
      paidCount: paid.length,
      voidedCount: voided.length,
      totalCollected,
      cashTotal,
      upiTotal,
      cardTotal,
    };
  }, [realPayments]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return realPayments.filter((p) => {
      if (statusFilter !== 'ALL' && p.paymentStatus !== statusFilter) return false;
      if (q) {
        const hay =
          `${p.transactionId} ${p.orderId} ${p.tableCode || ''} ${p.customerName} ${p.paymentMethod} ${p.recordedBy} ${p.note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [realPayments, statusFilter, search]);

  const filterOptions: { id: PaymentFilter; label: string; count: number }[] = [
    { id: 'ALL', label: 'All Receipts', count: realPayments.length },
    { id: 'PAID', label: 'PAID (Confirmed)', count: summary.paidCount },
    { id: 'VOIDED', label: 'VOIDED (Reversed)', count: summary.voidedCount },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
          Counter Payments Ledger
        </h1>
        <p className="mt-1 text-sm text-[#57534E]">
          Owner ledger of manually confirmed Cash, UPI, and Card counter payments recorded for{' '}
          {restaurant.name} table bills.
        </p>
      </div>

      {/* Counter Payment Recording Policy Notice */}
      <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
          <div className="text-xs leading-relaxed text-[#166534]">
            <p className="font-semibold text-[#14532D]">
              Pay-at-Counter Manual Receipt Ledger (Cash · UPI · Card)
            </p>
            <p className="mt-0.5">
              Every confirmed payment here was manually verified at the restaurant counter by Counter
              or Owner staff. Voided entries are excluded from all sales totals.
            </p>
          </div>
        </div>
      </div>

      {/* Real Collection Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Total Collected</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#15803D] tabular-nums">
            {formatINR(summary.totalCollected)}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">
            {summary.paidCount} confirmed receipt{summary.paidCount === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Cash Collection</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {formatINR(summary.cashTotal)}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">Counter cash drawer</p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">UPI Collection</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {formatINR(summary.upiTotal)}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">Counter QR / UPI receipts</p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Card Collection</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {formatINR(summary.cardTotal)}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">
            {summary.voidedCount} voided receipt{summary.voidedCount === 1 ? '' : 's'} excluded
          </p>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="space-y-3 rounded-xl border border-[#E7E0D6] bg-white p-4">
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {filterOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setStatusFilter(opt.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === opt.id
                  ? 'bg-[#1C1917] text-white'
                  : 'bg-[#FAF8F5] text-[#57534E] hover:bg-[#F3EFE9] hover:text-[#1C1917]'
              }`}
            >
              {opt.label}{' '}
              <span className="font-mono opacity-80 tabular-nums">({opt.count})</span>
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by Receipt Reference, Bill, table, customer, method, or staff..."
            className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-2 pr-3 pl-9 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      {/* Payments Table */}
      <div className="overflow-hidden rounded-xl border border-[#E7E0D6] bg-white">
        {filteredPayments.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <CreditCard className="mx-auto h-9 w-9 text-[#A8A29E]" />
            <h2 className="mt-3 text-base font-semibold text-[#1C1917]">
              No payment records match this view
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[#57534E]">
              When guests dine and pay at the counter (Cash, UPI, or Card), recorded receipts appear
              here immediately.
            </p>
            <Link
              to="/counter"
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C]"
            >
              Open Counter POS
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[940px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E7E0D6] bg-[#FAF8F5] text-xs font-semibold text-[#57534E]">
                  <th className="px-4 py-3">Receipt Ref</th>
                  <th className="px-4 py-3">Bill / Order</th>
                  <th className="px-4 py-3">Table / Guest</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Method &amp; Confirmed By</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Date &amp; Time</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFE9]">
                {filteredPayments.map((payment) => {
                  const canUndo =
                    payment.paymentStatus === 'PAID' &&
                    getElapsedMinutes(payment.createdAt) <= restaurant.undoWindowMinutes;
                  return (
                    <tr key={payment.id} className="transition-colors hover:bg-[#FAF8F5]/75">
                      <td className="px-4 py-3">
                        <p className="font-mono text-xs font-semibold text-[#1C1917]">
                          {payment.transactionId}
                        </p>
                        {payment.manuallyConfirmed && (
                          <p className="text-[10px] font-medium text-[#15803D]">
                            Counter confirmed
                          </p>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <span className="font-mono text-xs font-semibold text-[#1C1917]">
                          {payment.billId && billMap[payment.billId]
                            ? billMap[payment.billId]
                            : payment.orderId}
                        </span>
                      </td>

                      <td className="px-4 py-3">
                        <p className="font-medium text-[#1C1917]">
                          {payment.customerName}
                          {payment.tableCode ? ` · ${payment.tableCode}` : ''}
                        </p>
                        {payment.note && (
                          <p className="truncate text-[11px] text-[#78716C]">{payment.note}</p>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right font-mono font-semibold text-[#1C1917] tabular-nums">
                        {formatINR(payment.amount)}
                      </td>

                      <td className="px-4 py-3 text-xs">
                        <p className="font-semibold text-[#1C1917]">
                          {payment.billPaymentMethod || payment.paymentMethod}
                        </p>
                        <p className="text-[11px] text-[#78716C]">
                          {payment.recordedBy}
                          {payment.confirmedByRole ? ` (${payment.confirmedByRole})` : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3">
                        <PaymentStatusBadge status={payment.paymentStatus} />
                      </td>

                      <td className="px-4 py-3 font-mono text-xs text-[#78716C] tabular-nums whitespace-nowrap">
                        {formatDateTime(payment.createdAt)}
                      </td>

                      <td className="px-4 py-3 text-right">
                        {canUndo ? (
                          <button
                            type="button"
                            onClick={() => void undoRecentPayment(payment.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#FCA5A5] bg-white px-2.5 py-1 text-xs font-medium text-[#B91C1C] hover:bg-[#FEF2F2] whitespace-nowrap"
                          >
                            <Undo2 className="h-3 w-3" />
                            Undo
                          </button>
                        ) : (
                          <span className="text-xs text-[#A8A29E]">—</span>
                        )}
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
  );
};
