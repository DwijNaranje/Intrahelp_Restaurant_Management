import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Calendar, Download, ShieldCheck } from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { downloadCsvFile, formatDateTime, formatINR } from '../../utils/formatters';

type DatePreset = 'today' | 'yesterday' | '7d' | '30d' | 'custom';

function startOfDay(date: Date): number {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function endOfDay(date: Date): number {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d.getTime();
}

function toIsoDateInput(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export const SalesReportsSection: React.FC = () => {
  const { restaurant, orders, bills, payments, menuItems, categories } = useDineStore();

  const [preset, setPreset] = useState<DatePreset>('30d');
  const [customFrom, setCustomFrom] = useState(() => toIsoDateInput(new Date()));
  const [customTo, setCustomTo] = useState(() => toIsoDateInput(new Date()));

  const dateRange = useMemo(() => {
    const now = new Date();
    if (preset === 'today') {
      return { from: startOfDay(now), to: endOfDay(now) };
    }
    if (preset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return { from: startOfDay(y), to: endOfDay(y) };
    }
    if (preset === '7d') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      return { from: startOfDay(d), to: endOfDay(now) };
    }
    if (preset === '30d') {
      const d = new Date(now);
      d.setDate(d.getDate() - 29);
      return { from: startOfDay(d), to: endOfDay(now) };
    }
    const fromDate = customFrom ? new Date(`${customFrom}T00:00:00`) : now;
    const toDate = customTo ? new Date(`${customTo}T23:59:59`) : now;
    return { from: fromDate.getTime(), to: toDate.getTime() };
  }, [preset, customFrom, customTo]);

  const report = useMemo(() => {
    const inRange = (iso: string) => {
      const ts = new Date(iso).getTime();
      return ts >= dateRange.from && ts <= dateRange.to;
    };

    const rangedOrders = orders.filter((o) => inRange(o.createdAt));
    const rangedBills = bills.filter((b) => inRange(b.createdAt) && b.status !== 'voided');
    const rangedPayments = payments.filter((p) => inRange(p.createdAt) && !p.isLegacyDemo);

    // Strictly confirmed counter PAID payments ONLY (never include UNPAID, VOIDED, or legacy demo)
    const confirmedPayments = rangedPayments.filter((p) => p.paymentStatus === 'PAID');
    const confirmedSalesTotal = confirmedPayments.reduce((s, p) => s + p.amount, 0);

    const unpaidBillsCount = rangedBills.filter((b) => b.paymentStatus === 'UNPAID').length;
    const partialBillsCount = rangedBills.filter(
      (b) => b.paymentStatus === 'PARTIALLY_PAID'
    ).length;
    const paidBillsCount = rangedBills.filter((b) => b.paymentStatus === 'PAID').length;

    const outstandingBalance = rangedBills
      .filter((b) => b.status !== 'closed')
      .reduce((s, b) => s + b.balanceDue, 0);

    const closedBills = rangedBills.filter((b) => b.status === 'closed');
    const averageBillValue =
      closedBills.length > 0
        ? closedBills.reduce((s, b) => s + b.grandTotal, 0) / closedBills.length
        : confirmedPayments.length > 0
          ? confirmedSalesTotal / confirmedPayments.length
          : 0;

    const cancelledOrRejected = rangedOrders.filter(
      (o) => o.orderStatus === 'CANCELLED' || o.orderStatus === 'REJECTED'
    ).length;

    // Counter Payment Method breakdown (Cash / UPI / Card only)
    const methodTotals: Record<'Cash' | 'UPI' | 'Card', { count: number; total: number }> = {
      Cash: { count: 0, total: 0 },
      UPI: { count: 0, total: 0 },
      Card: { count: 0, total: 0 },
    };
    confirmedPayments.forEach((p) => {
      const method = p.billPaymentMethod || p.paymentMethod;
      if (method === 'Cash' || method === 'UPI' || method === 'Card') {
        methodTotals[method].count += 1;
        methodTotals[method].total += p.amount;
      }
    });

    // Sales by Date
    const byDateMap = new Map<string, { date: string; sales: number; orders: number }>();
    rangedOrders.forEach((o) => {
      const day = new Date(o.createdAt).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
      });
      const existing = byDateMap.get(day) || { date: day, sales: 0, orders: 0 };
      existing.orders += 1;
      byDateMap.set(day, existing);
    });
    confirmedPayments.forEach((p) => {
      const day = new Date(p.createdAt).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
      });
      const existing = byDateMap.get(day) || { date: day, sales: 0, orders: 0 };
      existing.sales += p.amount;
      byDateMap.set(day, existing);
    });
    const salesByDate = Array.from(byDateMap.values());

    // Item-wise & Category-wise sales (from non-cancelled/non-rejected orders)
    const dishCategoryMap = new Map(menuItems.map((m) => [m.id, m.categoryId]));
    const catNameMap = new Map(categories.map((c) => [c.id, c.name]));

    const itemStatsMap = new Map<
      string,
      { dishId: string; name: string; category: string; quantity: number; grossAmount: number }
    >();
    const categoryStatsMap = new Map<string, { name: string; quantity: number; grossAmount: number }>();

    rangedOrders
      .filter((o) => o.orderStatus !== 'CANCELLED' && o.orderStatus !== 'REJECTED')
      .forEach((order) => {
        order.items.forEach((item) => {
          const catId = dishCategoryMap.get(item.dishId) || '';
          const catName = catNameMap.get(catId) || 'Other';

          const prevItem = itemStatsMap.get(item.dishId) || {
            dishId: item.dishId,
            name: item.name,
            category: catName,
            quantity: 0,
            grossAmount: 0,
          };
          prevItem.quantity += item.quantity;
          prevItem.grossAmount += item.subtotal;
          itemStatsMap.set(item.dishId, prevItem);

          const prevCat = categoryStatsMap.get(catName) || {
            name: catName,
            quantity: 0,
            grossAmount: 0,
          };
          prevCat.quantity += item.quantity;
          prevCat.grossAmount += item.subtotal;
          categoryStatsMap.set(catName, prevCat);
        });
      });

    const itemStats = Array.from(itemStatsMap.values()).sort((a, b) => b.quantity - a.quantity);
    const categoryStats = Array.from(categoryStatsMap.values()).sort(
      (a, b) => b.grossAmount - a.grossAmount
    );

    return {
      rangedOrders,
      rangedPayments,
      confirmedPayments,
      confirmedSalesTotal,
      unpaidBillsCount,
      partialBillsCount,
      paidBillsCount,
      outstandingBalance,
      closedBillsCount: closedBills.length,
      averageBillValue,
      cancelledOrRejected,
      methodTotals,
      salesByDate,
      itemStats,
      categoryStats,
    };
  }, [orders, bills, payments, menuItems, categories, dateRange]);

  const handleExportSummaryCsv = () => {
    downloadCsvFile(
      `spice-garden-sales-summary-${preset}.csv`,
      ['Metric', 'Value'],
      [
        ['Restaurant', restaurant.name],
        ['Report Period', preset.toUpperCase()],
        ['Total Orders', report.rangedOrders.length],
        ['Total Collected Payments (INR)', report.confirmedSalesTotal],
        ['Cash Collection (INR)', report.methodTotals.Cash.total],
        ['UPI Collection (INR)', report.methodTotals.UPI.total],
        ['Card Collection (INR)', report.methodTotals.Card.total],
        ['Outstanding Unpaid Balance (INR)', report.outstandingBalance],
        ['Unpaid Bills', report.unpaidBillsCount],
        ['Partially Paid Bills', report.partialBillsCount],
        ['Paid Bills', report.paidBillsCount],
        ['Closed Table Sessions', report.closedBillsCount],
        ['Average Bill Value (INR)', Math.round(report.averageBillValue)],
        ['Cancelled / Rejected Orders', report.cancelledOrRejected],
      ]
    );
  };

  const handleExportItemsCsv = () => {
    downloadCsvFile(
      `spice-garden-item-sales-${preset}.csv`,
      ['Dish Name', 'Category', 'Quantity Ordered', 'Gross Order Value (INR)'],
      report.itemStats.map((i) => [i.name, i.category, i.quantity, i.grossAmount])
    );
  };

  const handleExportPaymentsCsv = () => {
    downloadCsvFile(
      `spice-garden-payments-ledger-${preset}.csv`,
      ['Reference', 'Order / Bill', 'Table', 'Customer', 'Method', 'Status', 'Amount (INR)', 'Recorded By', 'Timestamp'],
      report.rangedPayments.map((p) => [
        p.transactionId,
        p.orderId,
        p.tableCode || '-',
        p.customerName,
        p.billPaymentMethod || p.paymentMethod,
        p.paymentStatus,
        p.amount,
        p.recordedBy,
        formatDateTime(p.createdAt),
      ])
    );
  };

  const presets: { id: DatePreset; label: string }[] = [
    { id: 'today', label: 'Today' },
    { id: 'yesterday', label: 'Yesterday' },
    { id: '7d', label: 'Last 7 Days' },
    { id: '30d', label: 'Last 30 Days' },
    { id: 'custom', label: 'Custom Range' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
            Sales Reports &amp; CSV Export
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Real counter collection analytics for {restaurant.name}. Only manually confirmed PAID
            counter receipts (Cash, UPI, Card) are counted as collected sales.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleExportSummaryCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF8F5]"
          >
            <Download className="h-3.5 w-3.5 text-[#EA580C]" />
            Summary CSV
          </button>
          <button
            type="button"
            onClick={handleExportItemsCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF8F5]"
          >
            <Download className="h-3.5 w-3.5 text-[#EA580C]" />
            Items CSV
          </button>
          <button
            type="button"
            onClick={handleExportPaymentsCsv}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1C1917] px-3 py-2 text-xs font-semibold text-white hover:bg-[#292524]"
          >
            <Download className="h-3.5 w-3.5" />
            Payments Ledger CSV
          </button>
        </div>
      </div>

      {/* Accounting Accuracy Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-xs text-[#166534]">
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
        <p>
          <strong>Strict Counter Collection Accounting:</strong> Unpaid bills, cancelled/rejected
          orders, and voided entries are strictly excluded from collected sales totals.
        </p>
      </div>

      {/* Date Range Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7E0D6] bg-white p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          <Calendar className="mr-1 h-4 w-4 text-[#78716C]" />
          {presets.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                preset === p.id
                  ? 'bg-[#EA580C] text-white'
                  : 'bg-[#FAF8F5] text-[#57534E] hover:bg-[#F3EFE9] hover:text-[#1C1917]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="date"
              aria-label="From date"
              value={customFrom}
              onChange={(e) => setCustomFrom(e.target.value)}
              className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-2.5 py-1.5 font-mono text-xs text-[#1C1917]"
            />
            <span className="text-[#78716C]">to</span>
            <input
              type="date"
              aria-label="To date"
              value={customTo}
              onChange={(e) => setCustomTo(e.target.value)}
              className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-2.5 py-1.5 font-mono text-xs text-[#1C1917]"
            />
          </div>
        )}
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Total Collected Payments</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#15803D] tabular-nums">
            {formatINR(report.confirmedSalesTotal)}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">
            {report.confirmedPayments.length} confirmed counter payment
            {report.confirmedPayments.length === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Outstanding Balance</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#B45309] tabular-nums">
            {formatINR(report.outstandingBalance)}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">
            {report.unpaidBillsCount} unpaid · {report.partialBillsCount} partially paid ·{' '}
            {report.paidBillsCount} paid
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Total Orders / Closed Sessions</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {report.rangedOrders.length}{' '}
            <span className="text-sm font-normal text-[#78716C]">
              / {report.closedBillsCount} closed
            </span>
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">
            {report.cancelledOrRejected} cancelled or rejected
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Average Bill Value</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {formatINR(Math.round(report.averageBillValue))}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">Across settled bills &amp; receipts</p>
        </div>

        {/* Counter Payment Method Breakdown (Cash / UPI / Card) */}
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4 sm:col-span-2">
          <p className="text-xs font-medium text-[#78716C]">
            Counter Collection Breakdown (Cash / UPI / Card)
          </p>
          <div className="mt-3 grid grid-cols-3 gap-3">
            {(['Cash', 'UPI', 'Card'] as const).map((method) => {
              const stats = report.methodTotals[method];
              return (
                <div key={method} className="rounded-lg border border-[#F3EFE9] bg-[#FAF8F5] p-2.5">
                  <p className="text-[11px] font-medium text-[#57534E]">{method}</p>
                  <p className="mt-1 font-mono text-sm font-bold text-[#1C1917] tabular-nums">
                    {formatINR(stats.total)}
                  </p>
                  <p className="font-mono text-[10px] text-[#78716C] tabular-nums">
                    {stats.count} receipt{stats.count === 1 ? '' : 's'}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Chart + Category Breakdown */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-7">
          <h2 className="text-base font-semibold text-[#1C1917]">Collected Sales by Date</h2>
          <p className="mt-0.5 text-xs text-[#78716C]">
            Daily confirmed counter collections in INR within the selected period.
          </p>

          {report.salesByDate.length === 0 ? (
            <div className="mt-6 flex h-56 items-center justify-center rounded-xl border border-dashed border-[#E7E0D6] bg-[#FAF8F5] text-xs text-[#57534E]">
              No collected sales in this date range yet. Record a counter payment on a table bill to
              populate this chart.
            </div>
          ) : (
            <div className="mt-4 h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={report.salesByDate} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#F3EFE9" vertical={false} />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: '#57534E', fontSize: 11 }}
                    axisLine={{ stroke: '#E7E0D6' }}
                    tickLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#78716C', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    formatter={(value) => [formatINR(Number(value ?? 0)), 'Collected Sales']}
                    contentStyle={{
                      backgroundColor: '#FFFFFF',
                      borderColor: '#E7E0D6',
                      borderRadius: '10px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="sales" fill="#EA580C" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-5">
          <h2 className="text-base font-semibold text-[#1C1917]">Category-Wise Order Volume</h2>
          <p className="mt-0.5 text-xs text-[#78716C]">
            Active non-cancelled dish orders grouped by category.
          </p>

          {report.categoryStats.length === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-[#E7E0D6] bg-[#FAF8F5] px-4 py-10 text-center text-xs text-[#57534E]">
              No category order volume recorded in this range.
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[#F3EFE9] text-xs">
              {report.categoryStats.map((cat) => (
                <li key={cat.name} className="flex items-center justify-between py-2.5">
                  <div>
                    <p className="font-semibold text-[#1C1917]">{cat.name}</p>
                    <p className="font-mono text-[11px] text-[#78716C] tabular-nums">
                      {cat.quantity} portions ordered
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-[#1C1917] tabular-nums">
                    {formatINR(cat.grossAmount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Item-wise Ranking */}
      <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
        <h2 className="text-base font-semibold text-[#1C1917]">
          Item-Wise Sales Performance (Most to Least Ordered)
        </h2>
        {report.itemStats.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#E7E0D6] bg-[#FAF8F5] px-4 py-8 text-center text-xs text-[#57534E]">
            No ordered dishes recorded in this period yet.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[600px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E7E0D6] bg-[#FAF8F5] font-semibold text-[#57534E]">
                  <th className="px-4 py-2.5">Rank</th>
                  <th className="px-4 py-2.5">Dish</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5 text-right">Qty Ordered</th>
                  <th className="px-4 py-2.5 text-right">Gross Value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFE9]">
                {report.itemStats.map((item, idx) => (
                  <tr key={item.dishId} className="hover:bg-[#FAF8F5]/70">
                    <td className="px-4 py-2.5 font-mono text-[#78716C] tabular-nums">#{idx + 1}</td>
                    <td className="px-4 py-2.5 font-semibold text-[#1C1917]">{item.name}</td>
                    <td className="px-4 py-2.5 text-[#57534E]">{item.category}</td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#1C1917] tabular-nums">
                      {item.quantity}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono font-semibold text-[#1C1917] tabular-nums">
                      {formatINR(item.grossAmount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
