import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  ChefHat,
  ClipboardList,
  CreditCard,
  Flame,
  IndianRupee,
  KeyRound,
  Monitor,
  PackageX,
  Receipt,
  Rocket,
  Table2,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { formatINR, formatTimeShort } from '../../utils/formatters';
import { AdminTab } from './adminTypes';
import { ONBOARDING_STEPS } from './OnboardingWizardSection';

interface OverviewSectionProps {
  onNavigateTab: (tab: AdminTab) => void;
}

export const OverviewSection: React.FC<OverviewSectionProps> = ({ onNavigateTab }) => {
  const {
    restaurant,
    categories,
    menuItems,
    orders,
    bills,
    payments,
    tableSessions,
    waiterCalls,
    staffCredentials,
    activity,
    onboarding,
  } = useDineStore();

  const stats = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayTs = startOfToday.getTime();

    const todaysOrders = orders.filter((o) => new Date(o.createdAt).getTime() >= todayTs);

    // Real confirmed counter payments only (strictly excludes unpaid, cancelled, voided, legacy demo)
    const confirmedPayments = payments.filter(
      (p) => p.paymentStatus === 'PAID' && !p.isLegacyDemo
    );
    const totalCollected = confirmedPayments.reduce((s, p) => s + p.amount, 0);

    const cashCollected = confirmedPayments
      .filter((p) => (p.billPaymentMethod || p.paymentMethod) === 'Cash')
      .reduce((s, p) => s + p.amount, 0);
    const upiCollected = confirmedPayments
      .filter((p) => (p.billPaymentMethod || p.paymentMethod) === 'UPI')
      .reduce((s, p) => s + p.amount, 0);
    const cardCollected = confirmedPayments
      .filter((p) => (p.billPaymentMethod || p.paymentMethod) === 'Card')
      .reduce((s, p) => s + p.amount, 0);

    const activeBills = bills.filter((b) => b.status !== 'voided');
    const unpaidBillsCount = activeBills.filter((b) => b.paymentStatus === 'UNPAID').length;
    const partiallyPaidBillsCount = activeBills.filter(
      (b) => b.paymentStatus === 'PARTIALLY_PAID'
    ).length;
    const paidBillsCount = activeBills.filter((b) => b.paymentStatus === 'PAID').length;

    const openBills = bills.filter((b) => b.status !== 'closed' && b.status !== 'voided');
    const outstandingAmount = openBills.reduce((s, b) => s + b.balanceDue, 0);

    const activeSessionsCount = tableSessions.filter((s) => s.status !== 'closed').length;
    const newOrdersCount = orders.filter((o) => o.orderStatus === 'NEW').length;
    const cookingOrdersCount = orders.filter(
      (o) => o.orderStatus === 'ACCEPTED' || o.orderStatus === 'PREPARING'
    ).length;
    const readyOrdersCount = orders.filter((o) => o.orderStatus === 'READY').length;
    const activeWaiterCallsCount = waiterCalls.filter((c) => c.status !== 'resolved').length;
    const outOfStockCount = menuItems.filter((m) => !m.available).length;

    return {
      todaysOrdersCount: todaysOrders.length,
      totalOrdersCount: orders.length,
      totalCollected,
      confirmedPaymentsCount: confirmedPayments.length,
      cashCollected,
      upiCollected,
      cardCollected,
      unpaidBillsCount,
      partiallyPaidBillsCount,
      paidBillsCount,
      openBillsCount: openBills.length,
      outstandingAmount,
      activeSessionsCount,
      newOrdersCount,
      cookingOrdersCount,
      readyOrdersCount,
      activeWaiterCallsCount,
      outOfStockCount,
      totalItems: menuItems.length,
    };
  }, [orders, payments, tableSessions, bills, waiterCalls, menuItems]);

  const categoryChartData = useMemo(() => {
    return [...categories]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((cat) => {
        const dishes = menuItems.filter((m) => m.categoryId === cat.id);
        return {
          name: cat.name.length > 13 ? `${cat.name.slice(0, 12)}…` : cat.name,
          available: dishes.filter((d) => d.available).length,
          unavailable: dishes.filter((d) => !d.available).length,
        };
      });
  }, [categories, menuItems]);

  const kitchenCred = staffCredentials.find((c) => c.role === 'KITCHEN');
  const counterCred = staffCredentials.find((c) => c.role === 'COUNTER');

  const completedOnboardingCount = ONBOARDING_STEPS.filter((s) =>
    onboarding.completedStepIds.includes(s.id)
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
            {restaurant.name} Operations Overview
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Live Owner dashboard — real counter collections, table bills, kitchen queue, and staff
            access controls.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab('orders')}
            className="rounded-lg bg-[#EA580C] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap"
          >
            Live Orders ({stats.newOrdersCount} New)
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('bills')}
            className="rounded-lg border border-[#E7E0D6] bg-white px-4 py-2 text-sm font-semibold text-[#1C1917] transition-colors hover:bg-[#FAF8F5] whitespace-nowrap"
          >
            Open Bills ({stats.openBillsCount})
          </button>
        </div>
      </div>

      {/* Owner Onboarding Progress Prompt */}
      {completedOnboardingCount < ONBOARDING_STEPS.length && (
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] p-4 sm:flex-row sm:items-center">
          <div className="flex items-start gap-3">
            <Rocket className="mt-0.5 h-5 w-5 shrink-0 text-[#EA580C]" />
            <div>
              <p className="text-sm font-semibold text-[#9A3412]">
                Complete Your {restaurant.name} Setup ({completedOnboardingCount}/
                {ONBOARDING_STEPS.length} Steps Done)
              </p>
              <p className="mt-0.5 text-xs text-[#7C2D12]">
                Configure Kitchen &amp; Counter 6-digit PINs in Staff Access, verify GST rules,
                kitchen stations, and print table QR standees.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigateTab('onboarding')}
            className="inline-flex shrink-0 items-center gap-1.5 self-start rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] sm:self-auto whitespace-nowrap"
          >
            Continue Setup
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Real Payment & Billing KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <div className="flex items-center justify-between text-[#78716C]">
            <span className="text-xs font-medium">Today&apos;s Orders</span>
            <ClipboardList className="h-4 w-4 text-[#EA580C]" />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {stats.todaysOrdersCount}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C] tabular-nums">
            {stats.totalOrdersCount} total recorded · {stats.newOrdersCount} NEW
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <div className="flex items-center justify-between text-[#78716C]">
            <span className="text-xs font-medium">Total Collected Payments</span>
            <IndianRupee className="h-4 w-4 text-[#15803D]" />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold text-[#15803D] tabular-nums">
            {formatINR(stats.totalCollected)}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">
            {stats.confirmedPaymentsCount} confirmed counter receipt
            {stats.confirmedPaymentsCount === 1 ? '' : 's'}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <div className="flex items-center justify-between text-[#78716C]">
            <span className="text-xs font-medium">Outstanding Amount</span>
            <Receipt className="h-4 w-4 text-[#B45309]" />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold text-[#B45309] tabular-nums">
            {formatINR(stats.outstandingAmount)}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C] tabular-nums">
            {stats.unpaidBillsCount} unpaid · {stats.partiallyPaidBillsCount} partial ·{' '}
            {stats.paidBillsCount} paid bills
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <div className="flex items-center justify-between text-[#78716C]">
            <span className="text-xs font-medium">Active Table Sessions</span>
            <Table2 className="h-4 w-4 text-[#1C1917]" />
          </div>
          <p className="mt-2.5 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {stats.activeSessionsCount}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">Occupied tables with live open bills</p>
        </div>
      </div>

      {/* Counter Collection Breakdown Strip (Cash / UPI / Card) + Bill Counts */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <div className="flex items-center justify-between text-[#78716C]">
            <span className="text-xs font-medium">Cash Collection</span>
            <CreditCard className="h-3.5 w-3.5 text-[#15803D]" />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-[#1C1917] tabular-nums">
            {formatINR(stats.cashCollected)}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <div className="flex items-center justify-between text-[#78716C]">
            <span className="text-xs font-medium">UPI Collection</span>
            <CreditCard className="h-3.5 w-3.5 text-[#EA580C]" />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-[#1C1917] tabular-nums">
            {formatINR(stats.upiCollected)}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <div className="flex items-center justify-between text-[#78716C]">
            <span className="text-xs font-medium">Card Collection</span>
            <CreditCard className="h-3.5 w-3.5 text-[#1C1917]" />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-[#1C1917] tabular-nums">
            {formatINR(stats.cardCollected)}
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <div className="flex items-center justify-between text-[#78716C]">
            <span className="text-xs font-medium">Kitchen Queue</span>
            <Flame className="h-3.5 w-3.5 text-[#EA580C]" />
          </div>
          <p className="mt-2 font-mono text-xl font-semibold text-[#1C1917] tabular-nums">
            {stats.cookingOrdersCount}{' '}
            <span className="text-xs font-normal text-[#15803D]">
              · {stats.readyOrdersCount} READY
            </span>
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onNavigateTab('waiter')}
            className="rounded-xl border border-[#E7E0D6] bg-white p-3 text-left transition-colors hover:border-[#EA580C]"
          >
            <BellRing
              className={`h-4 w-4 ${stats.activeWaiterCallsCount > 0 ? 'text-[#EA580C]' : 'text-[#78716C]'}`}
            />
            <p className="mt-1.5 font-mono text-lg font-semibold text-[#1C1917] tabular-nums">
              {stats.activeWaiterCallsCount}
            </p>
            <p className="text-[10px] text-[#78716C]">Calls</p>
          </button>
          <button
            type="button"
            onClick={() => onNavigateTab('menu')}
            className="rounded-xl border border-[#E7E0D6] bg-white p-3 text-left transition-colors hover:border-[#EA580C]"
          >
            <PackageX className="h-4 w-4 text-[#57534E]" />
            <p className="mt-1.5 font-mono text-lg font-semibold text-[#1C1917] tabular-nums">
              {stats.outOfStockCount}
            </p>
            <p className="text-[10px] text-[#78716C]">86 / Out</p>
          </button>
        </div>
      </div>

      {/* Connected Restaurant OS Terminals (3 Roles + Guest Menu) */}
      <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#1C1917]">
            Connected Restaurant OS Terminals
          </h2>
          <button
            type="button"
            onClick={() => onNavigateTab('staff-access')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#C2410C] hover:underline"
          >
            <KeyRound className="h-3.5 w-3.5" />
            Manage Kitchen &amp; Counter PINs
          </button>
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Link
            to="/kitchen"
            className="flex items-center gap-3 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] p-3 text-xs transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED]"
          >
            <ChefHat className="h-5 w-5 shrink-0 text-[#EA580C]" />
            <div>
              <p className="font-semibold text-[#1C1917]">Kitchen Display (/kitchen)</p>
              <p className="font-mono text-[11px] text-[#78716C]">
                {kitchenCred?.configured
                  ? kitchenCred.accountStatus === 'active'
                    ? 'PIN Active'
                    : 'Access Disabled'
                  : 'PIN Not Set'}
              </p>
            </div>
          </Link>

          <Link
            to="/counter"
            className="flex items-center gap-3 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] p-3 text-xs transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED]"
          >
            <Monitor className="h-5 w-5 shrink-0 text-[#15803D]" />
            <div>
              <p className="font-semibold text-[#1C1917]">Counter POS (/counter)</p>
              <p className="font-mono text-[11px] text-[#78716C]">
                {counterCred?.configured
                  ? counterCred.accountStatus === 'active'
                    ? 'PIN Active'
                    : 'Access Disabled'
                  : 'PIN Not Set'}
              </p>
            </div>
          </Link>

          <button
            type="button"
            onClick={() => onNavigateTab('staff-access')}
            className="flex items-center gap-3 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] p-3 text-left text-xs transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED]"
          >
            <KeyRound className="h-5 w-5 shrink-0 text-[#B45309]" />
            <div>
              <p className="font-semibold text-[#1C1917]">Staff Access Management</p>
              <p className="font-mono text-[11px] text-[#78716C]">Set PINs &amp; Revoke Sessions</p>
            </div>
          </button>

          <Link
            to="/r/spice-garden?table=T01"
            className="flex items-center gap-3 rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] p-3 text-xs transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED]"
          >
            <CheckCircle2 className="h-5 w-5 shrink-0 text-[#1C1917]" />
            <div>
              <p className="font-semibold text-[#1C1917]">Table T01 Guest Menu</p>
              <p className="font-mono text-[11px] text-[#78716C]">/r/spice-garden?table=T01</p>
            </div>
          </Link>
        </div>
      </div>

      {/* Chart + Recent Activity */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-7">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-[#1C1917]">
                {restaurant.name} Menu Availability by Category
              </h2>
              <p className="mt-0.5 text-xs text-[#78716C]">
                Available vs. out-of-stock dishes across categories ({stats.totalItems} total)
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs text-[#57534E]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#EA580C]" />
                Available
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-xs bg-[#D6CBC0]" />
                Out of Stock
              </span>
            </div>
          </div>

          <div className="mt-5 h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryChartData} margin={{ top: 8, right: 8, left: -18, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#F3EFE9" vertical={false} />
                <XAxis
                  dataKey="name"
                  tick={{ fill: '#57534E', fontSize: 11 }}
                  axisLine={{ stroke: '#E7E0D6' }}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: '#78716C', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#FFFFFF',
                    borderColor: '#E7E0D6',
                    borderRadius: '10px',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="available" name="Available" stackId="a" fill="#EA580C" />
                <Bar
                  dataKey="unavailable"
                  name="Out of Stock"
                  stackId="a"
                  fill="#D6CBC0"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Recent Activity Log */}
        <div className="flex flex-col justify-between rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#1C1917]">Live Operational Feed</h2>
              <span className="font-mono text-xs text-[#78716C] tabular-nums">
                {activity.length} events
              </span>
            </div>

            {activity.length === 0 ? (
              <div className="mt-5 rounded-xl border border-dashed border-[#E7E0D6] bg-[#FAF8F5] px-4 py-10 text-center">
                <p className="text-sm font-semibold text-[#1C1917]">No activity recorded yet</p>
                <p className="mt-1 text-xs text-[#57534E]">
                  Place a guest order from Table T01 or update an order on /kitchen to watch live
                  events stream here.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-[#F3EFE9]">
                {activity.slice(0, 6).map((evt) => (
                  <li key={evt.id} className="py-2.5 text-xs">
                    <p className="font-medium text-[#1C1917]">{evt.summary}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#78716C] tabular-nums">
                      {evt.actor} · {formatTimeShort(evt.timestamp)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-[#F3EFE9] pt-4">
            <button
              type="button"
              onClick={() => onNavigateTab('reports')}
              className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-[#F3EFE9]"
            >
              Sales Reports
            </button>
            <button
              type="button"
              onClick={() => onNavigateTab('payments')}
              className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-[#F3EFE9]"
            >
              Payment Ledger
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
