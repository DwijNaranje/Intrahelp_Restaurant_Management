import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ExternalLink,
  KeyRound,
  LogOut,
  Monitor,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { formatDateTime } from '../../utils/formatters';
import { AdminTab } from './adminTypes';

interface CounterManagementSectionProps {
  onNavigateTab: (tab: AdminTab) => void;
}

export const CounterManagementSection: React.FC<CounterManagementSectionProps> = ({
  onNavigateTab,
}) => {
  const {
    restaurant,
    staffCredentials,
    staffSessions,
    bills,
    waiterCalls,
    endStaffSessionById,
    updateRestaurantConfig,
  } = useDineStore();

  const counterCred = staffCredentials.find((c) => c.role === 'COUNTER');
  const counterSessions = useMemo(
    () => staffSessions.filter((s) => s.role === 'counter' && !s.endedAt),
    [staffSessions]
  );

  const openBillsCount = bills.filter((b) => b.status !== 'closed' && b.status !== 'voided').length;
  const activeWaiterCallsCount = waiterCalls.filter((c) => c.status !== 'resolved').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
            Counter POS Settings &amp; Terminals
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Configure billing undo window, counter audio notifications, and monitor signed-in
            Counter POS workstations for {restaurant.name}.
          </p>
        </div>

        <Link
          to="/counter"
          className="inline-flex items-center gap-2 self-start rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] sm:self-auto whitespace-nowrap"
        >
          <Monitor className="h-4 w-4" />
          Launch Counter Screen (/counter)
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* Live Counter Operational KPIs */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Open Table Bills</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {openBillsCount}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">Pending settlement at counter</p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Active Table Requests</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#EA580C] tabular-nums">
            {activeWaiterCallsCount}
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">Alerting Counter POS &amp; Owner</p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white p-4">
          <p className="text-xs font-medium text-[#78716C]">Billing Undo Window</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#1C1917] tabular-nums">
            {restaurant.undoWindowMinutes} min
          </p>
          <p className="mt-1 text-[11px] text-[#78716C]">Accidental payment/close reversal</p>
        </div>
      </div>

      {/* Counter Access & Settings + Active Sessions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#EA580C]" />
              <h2 className="text-base font-semibold text-[#1C1917]">Counter Terminal Access</h2>
            </div>
            <span
              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                counterCred?.configured && counterCred.accountStatus === 'active'
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                  : 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
              }`}
            >
              {!counterCred?.configured
                ? 'Not Configured'
                : counterCred.accountStatus === 'active'
                  ? 'Active'
                  : 'Disabled'}
            </span>
          </div>

          <p className="mt-1.5 text-xs text-[#57534E]">
            Cashiers sign in at <span className="font-mono">/counter</span> with slug{' '}
            <span className="font-mono font-semibold text-[#1C1917]">{restaurant.slug}</span> and
            your hashed 6-digit Counter PIN. Plaintext PINs are never displayed.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] px-4 py-3.5">
            <div className="text-xs text-[#57534E]">
              <p className="font-semibold text-[#1C1917]">PIN Security &amp; Rotation</p>
              <p className="mt-0.5 text-[11px] text-[#78716C]">
                {counterCred?.pinLastChangedAt
                  ? `Last changed ${formatDateTime(counterCred.pinLastChangedAt)}`
                  : 'Set an initial 6-digit Counter PIN to enable POS login.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('staff-access')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C]"
            >
              Manage Counter PIN
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 space-y-3 border-t border-[#F3EFE9] pt-4 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#1C1917]">
              <input
                type="checkbox"
                checked={restaurant.counterAlertSoundEnabled}
                onChange={(e) =>
                  updateRestaurantConfig({ counterAlertSoundEnabled: e.target.checked })
                }
                className="h-4 w-4 accent-[#EA580C]"
              />
              <Volume2 className="h-3.5 w-3.5 text-[#EA580C]" />
              Play Counter alerts for new orders &amp; table requests
            </label>

            <div className="flex items-center justify-between gap-3 rounded-lg bg-[#FAF8F5] px-3 py-2.5">
              <label htmlFor="counter-undo-window" className="font-medium text-[#57534E]">
                Accidental Payment / Bill Closure Undo Window
              </label>
              <select
                id="counter-undo-window"
                value={restaurant.undoWindowMinutes}
                onChange={(e) =>
                  updateRestaurantConfig({ undoWindowMinutes: Number(e.target.value) })
                }
                className="rounded-md border border-[#E7E0D6] bg-white px-2.5 py-1 font-mono text-xs font-semibold text-[#1C1917]"
              >
                <option value={5}>5 minutes</option>
                <option value={10}>10 minutes</option>
                <option value={15}>15 minutes</option>
                <option value={30}>30 minutes</option>
              </select>
            </div>
          </div>

          <div className="mt-3 flex items-start gap-2 rounded-lg bg-[#FAF8F5] p-2.5 text-[11px] text-[#78716C]">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803D]" />
            <span>
              Counter staff record Cash, UPI, or Card receipts with mandatory manual confirmation,
              close paid table sessions, and void mistaken entries inside the undo window.
            </span>
          </div>
        </div>

        {/* Active Counter Sessions */}
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#1C1917]">Active Counter Terminals</h2>
            <span className="font-mono text-xs text-[#78716C] tabular-nums">
              {counterSessions.length} active
            </span>
          </div>
          <p className="mt-1 text-xs text-[#57534E]">
            Cashier workstations currently signed in to {restaurant.name} Counter POS.
          </p>

          {counterSessions.length === 0 ? (
            <div className="mt-5 rounded-xl border border-dashed border-[#E7E0D6] bg-[#FAF8F5] px-4 py-8 text-center">
              <p className="text-sm font-semibold text-[#1C1917]">No active counter terminals</p>
              <p className="mt-1 text-xs text-[#57534E]">
                Open <span className="font-mono">/counter</span> and sign in with the Counter PIN to
                manage live bills and table settlements.
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[#F3EFE9]">
              {counterSessions.map((ses) => (
                <li key={ses.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#1C1917]">{ses.staffName}</p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#78716C] tabular-nums">
                      Started {formatDateTime(ses.startedAt)} · {ses.deviceLabel}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => endStaffSessionById(ses.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0D6] px-2.5 py-1.5 font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    End Session
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
