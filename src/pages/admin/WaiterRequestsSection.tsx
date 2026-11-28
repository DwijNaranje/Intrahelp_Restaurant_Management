import React, { useEffect, useState } from 'react';
import { BellRing, Check, CheckCircle2, Clock } from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import {
  formatDateTime,
  formatElapsedDuration,
  formatTableDisplay,
} from '../../utils/formatters';
import { WaiterCallStatusBadge } from '../../components/StatusBadge';

export const WaiterRequestsSection: React.FC = () => {
  const {
    restaurant,
    waiterCalls,
    adminSession,
    acknowledgeWaiterCall,
    resolveWaiterCall,
    updateRestaurantConfig,
  } = useDineStore();

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [filter, setFilter] = useState<'active' | 'all'>('active');

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const actorName = adminSession?.displayName || 'Owner';
  const activeCalls = waiterCalls.filter((c) => c.status !== 'resolved');
  const visibleCalls = filter === 'active' ? activeCalls : waiterCalls;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
            Waiter Assistance Requests
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Live table calls triggered by diners scanning QR codes at {restaurant.name}.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 rounded-lg border border-[#E7E0D6] bg-white px-3 py-1.5 text-xs">
            <span className="text-[#57534E]">Cooldown:</span>
            <select
              aria-label="Waiter call cooldown seconds"
              value={restaurant.waiterCallCooldownSeconds}
              onChange={(e) =>
                updateRestaurantConfig({ waiterCallCooldownSeconds: Number(e.target.value) })
              }
              className="font-mono font-semibold text-[#1C1917] focus:outline-none"
            >
              <option value={30}>30s</option>
              <option value={60}>60s</option>
              <option value={90}>90s</option>
              <option value={120}>120s</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => setFilter('active')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              filter === 'active'
                ? 'bg-[#1C1917] text-white'
                : 'border border-[#E7E0D6] bg-white text-[#57534E]'
            }`}
          >
            Active ({activeCalls.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
              filter === 'all'
                ? 'bg-[#1C1917] text-white'
                : 'border border-[#E7E0D6] bg-white text-[#57534E]'
            }`}
          >
            All History ({waiterCalls.length})
          </button>
        </div>
      </div>

      {visibleCalls.length === 0 ? (
        <div className="rounded-xl border border-[#E7E0D6] bg-white px-6 py-14 text-center">
          <BellRing className="mx-auto h-9 w-9 text-[#A8A29E]" />
          <h2 className="mt-3 text-base font-semibold text-[#1C1917]">
            {filter === 'active' ? 'No pending table calls right now' : 'No waiter calls recorded yet'}
          </h2>
          <p className="mt-1 text-xs text-[#57534E]">
            When a guest taps &ldquo;Call Waiter&rdquo; on the digital menu, the alert appears here
            and on the Counter POS screen immediately.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {visibleCalls.map((call) => {
            const isOpen = call.status !== 'resolved';
            return (
              <div
                key={call.id}
                className={`rounded-xl border p-5 ${
                  call.status === 'requested'
                    ? 'border-[#FDBA74] bg-[#FFF7ED]'
                    : 'border-[#E7E0D6] bg-white'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-[#1C1917]">
                      {formatTableDisplay(call.tableCode)}
                    </h3>
                    <p className="mt-0.5 text-sm font-medium text-[#57534E]">{call.reason}</p>
                    {call.guestName && (
                      <p className="mt-0.5 text-xs text-[#78716C]">Guest: {call.guestName}</p>
                    )}
                  </div>
                  <WaiterCallStatusBadge status={call.status} />
                </div>

                <div className="mt-3 flex items-center justify-between text-xs text-[#78716C]">
                  <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    {isOpen
                      ? `Waiting ${formatElapsedDuration(call.createdAt, nowMs)}`
                      : formatDateTime(call.createdAt)}
                  </span>
                  {call.acknowledgedBy && (
                    <span>Ack: {call.acknowledgedBy}</span>
                  )}
                </div>

                {isOpen && (
                  <div className="mt-4 flex gap-2 border-t border-[#E7E0D6]/80 pt-3">
                    {call.status === 'requested' && (
                      <button
                        type="button"
                        onClick={() => acknowledgeWaiterCall(call.id, actorName)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] hover:bg-[#FAF8F5]"
                      >
                        <Check className="h-3.5 w-3.5 text-[#EA580C]" />
                        Acknowledge
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => resolveWaiterCall(call.id, actorName)}
                      className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#15803D] px-3 py-2 text-xs font-semibold text-white hover:bg-[#166534]"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Mark Resolved
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
