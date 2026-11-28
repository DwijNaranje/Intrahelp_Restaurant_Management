import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ChefHat,
  ExternalLink,
  KeyRound,
  LogOut,
  Plus,
  Search,
  Volume2,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { formatDateTime } from '../../utils/formatters';
import { AdminTab } from './adminTypes';

interface KitchenManagementSectionProps {
  onNavigateTab: (tab: AdminTab) => void;
}

export const KitchenManagementSection: React.FC<KitchenManagementSectionProps> = ({
  onNavigateTab,
}) => {
  const {
    restaurant,
    kitchenStations,
    menuItems,
    categories,
    staffCredentials,
    staffSessions,
    addKitchenStation,
    updateKitchenStation,
    assignDishToStation,
    endStaffSessionById,
    updateRestaurantConfig,
  } = useDineStore();

  const [newStationName, setNewStationName] = useState('');
  const [newStationCode, setNewStationCode] = useState('');
  const [newStationDesc, setNewStationDesc] = useState('');
  const [dishSearch, setDishSearch] = useState('');
  const [stationFilter, setStationFilter] = useState('all');

  const kitchenCred = staffCredentials.find((c) => c.role === 'KITCHEN');
  const kitchenSessions = useMemo(
    () => staffSessions.filter((s) => s.role === 'kitchen' && !s.endedAt),
    [staffSessions]
  );

  const categoryMap = useMemo(() => {
    const map: Record<string, string> = {};
    categories.forEach((c) => {
      map[c.id] = c.name;
    });
    return map;
  }, [categories]);

  const dishCountByStation = useMemo(() => {
    const counts: Record<string, number> = {};
    menuItems.forEach((item) => {
      counts[item.stationId] = (counts[item.stationId] || 0) + 1;
    });
    return counts;
  }, [menuItems]);

  const filteredDishes = useMemo(() => {
    const q = dishSearch.trim().toLowerCase();
    return menuItems.filter((d) => {
      if (stationFilter !== 'all' && d.stationId !== stationFilter) return false;
      if (q) {
        const text = `${d.name} ${categoryMap[d.categoryId] || ''}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [menuItems, dishSearch, stationFilter, categoryMap]);

  const handleAddStation = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStationName.trim() || !newStationCode.trim()) return;
    addKitchenStation({
      name: newStationName.trim(),
      code: newStationCode.trim().toUpperCase(),
      description: newStationDesc.trim() || 'Dedicated kitchen prep station',
    });
    setNewStationName('');
    setNewStationCode('');
    setNewStationDesc('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
            Kitchen Stations &amp; KDS Routing
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Configure kitchen stations, route every dish to its prep counter, and monitor active
            Kitchen Display System (KDS) tablets.
          </p>
        </div>

        <Link
          to="/kitchen"
          className="inline-flex items-center gap-2 self-start rounded-lg bg-[#1C1917] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#292524] sm:self-auto whitespace-nowrap"
        >
          <ChefHat className="h-4 w-4 text-[#EA580C]" />
          Launch Kitchen Display (/kitchen)
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>

      {/* KDS Access Summary (Managed in Staff Access) + Active Sessions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#EA580C]" />
              <h2 className="text-base font-semibold text-[#1C1917]">
                Kitchen Terminal Access
              </h2>
            </div>
            <span
              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                kitchenCred?.configured && kitchenCred.accountStatus === 'active'
                  ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                  : 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
              }`}
            >
              {!kitchenCred?.configured
                ? 'Not Configured'
                : kitchenCred.accountStatus === 'active'
                  ? 'Active'
                  : 'Disabled'}
            </span>
          </div>

          <p className="mt-1.5 text-xs text-[#57534E]">
            Kitchen tablets sign in at <span className="font-mono">/kitchen</span> with restaurant
            slug <span className="font-mono font-semibold text-[#1C1917]">{restaurant.slug}</span>{' '}
            and your hashed 6-digit Kitchen PIN. Plaintext PINs are never displayed.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] px-4 py-3.5">
            <div className="text-xs text-[#57534E]">
              <p className="font-semibold text-[#1C1917]">PIN Security &amp; Rotation</p>
              <p className="mt-0.5 text-[11px] text-[#78716C]">
                {kitchenCred?.pinLastChangedAt
                  ? `Last changed ${formatDateTime(kitchenCred.pinLastChangedAt)}`
                  : 'Set an initial 6-digit Kitchen PIN to enable KDS login.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigateTab('staff-access')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C]"
            >
              Manage Kitchen PIN
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-4 border-t border-[#F3EFE9] pt-4 text-xs">
            <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#1C1917]">
              <input
                type="checkbox"
                checked={restaurant.kitchenAlertSoundEnabled}
                onChange={(e) =>
                  updateRestaurantConfig({ kitchenAlertSoundEnabled: e.target.checked })
                }
                className="h-4 w-4 accent-[#EA580C]"
              />
              <Volume2 className="h-3.5 w-3.5 text-[#EA580C]" />
              Play KDS chime on new incoming tickets
            </label>
          </div>
        </div>

        {/* Active Kitchen Sessions */}
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-6">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#1C1917]">
              Active Kitchen Terminal Sessions
            </h2>
            <span className="font-mono text-xs text-[#78716C] tabular-nums">
              {kitchenSessions.length} active
            </span>
          </div>
          <p className="mt-1 text-xs text-[#57534E]">
            Signed-in KDS tablets currently displaying {restaurant.name} order tickets.
          </p>

          {kitchenSessions.length === 0 ? (
            <div className="mt-5 rounded-xl border border-dashed border-[#E7E0D6] bg-[#FAF8F5] px-4 py-8 text-center">
              <p className="text-sm font-semibold text-[#1C1917]">No active kitchen screens</p>
              <p className="mt-1 text-xs text-[#57534E]">
                Open <span className="font-mono">/kitchen</span> and sign in with the Kitchen PIN to
                start a live kitchen shift.
              </p>
            </div>
          ) : (
            <ul className="mt-4 divide-y divide-[#F3EFE9]">
              {kitchenSessions.map((ses) => {
                const station = kitchenStations.find((st) => st.id === ses.stationId);
                return (
                  <li key={ses.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                    <div>
                      <p className="font-semibold text-[#1C1917]">
                        {ses.staffName}{' '}
                        <span className="font-normal text-[#78716C]">
                          · {station ? station.name : 'All Stations'}
                        </span>
                      </p>
                      <p className="mt-0.5 font-mono text-[11px] text-[#78716C] tabular-nums">
                        Started {formatDateTime(ses.startedAt)} ·{' '}
                        {ses.shiftActive ? 'Shift Active (Audio On)' : 'Standby'}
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
                );
              })}
            </ul>
          )}
        </div>
      </div>

      {/* Kitchen Stations Directory + Add Station */}
      <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
        <h2 className="text-base font-semibold text-[#1C1917]">Kitchen Stations</h2>
        <p className="mt-0.5 text-xs text-[#57534E]">
          Orders with dishes from multiple stations automatically split onto each station&apos;s KDS
          queue. An order becomes READY once all stations complete.
        </p>

        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {kitchenStations.map((station) => (
            <div
              key={station.id}
              className="flex flex-col justify-between rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold text-[#1C1917]">{station.name}</p>
                    <p className="font-mono text-[11px] font-semibold text-[#C2410C]">
                      {station.code}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      updateKitchenStation(station.id, { enabled: !station.enabled })
                    }
                    className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      station.enabled
                        ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                        : 'border-[#E7E0D6] bg-white text-[#78716C]'
                    }`}
                  >
                    {station.enabled ? 'Enabled' : 'Disabled'}
                  </button>
                </div>
                <p className="mt-2 text-xs text-[#57534E]">{station.description}</p>
              </div>
              <p className="mt-3 border-t border-[#E7E0D6] pt-2.5 font-mono text-xs text-[#78716C] tabular-nums">
                {dishCountByStation[station.id] || 0} assigned dishes
              </p>
            </div>
          ))}
        </div>

        {/* Add Station Inline Form */}
        <form
          onSubmit={handleAddStation}
          className="mt-5 grid grid-cols-1 gap-3 border-t border-[#F3EFE9] pt-5 md:grid-cols-12"
        >
          <div className="md:col-span-4">
            <label htmlFor="new-station-name" className="block text-xs font-medium text-[#57534E]">
              New Station Name
            </label>
            <input
              id="new-station-name"
              type="text"
              required
              value={newStationName}
              onChange={(e) => setNewStationName(e.target.value)}
              placeholder="e.g. Chaat & Live Counter"
              className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="md:col-span-2">
            <label htmlFor="new-station-code" className="block text-xs font-medium text-[#57534E]">
              Short Code
            </label>
            <input
              id="new-station-code"
              type="text"
              required
              maxLength={8}
              value={newStationCode}
              onChange={(e) => setNewStationCode(e.target.value)}
              placeholder="CHAAT"
              className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 font-mono text-sm uppercase text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="md:col-span-4">
            <label htmlFor="new-station-desc" className="block text-xs font-medium text-[#57534E]">
              Description
            </label>
            <input
              id="new-station-desc"
              type="text"
              value={newStationDesc}
              onChange={(e) => setNewStationDesc(e.target.value)}
              placeholder="Live street snacks and cold starters"
              className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#EA580C] px-4 py-2 text-sm font-semibold text-white hover:bg-[#C2410C]"
            >
              <Plus className="h-4 w-4" />
              Add Station
            </button>
          </div>
        </form>
      </div>

      {/* Dish-to-Station Assignment Matrix */}
      <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="text-base font-semibold text-[#1C1917]">Dish-to-Station Routing</h2>
            <p className="mt-0.5 text-xs text-[#57534E]">
              Assign each of {restaurant.name}&apos;s {menuItems.length} dishes to the station that
              prepares it.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#78716C]" />
              <input
                type="search"
                value={dishSearch}
                onChange={(e) => setDishSearch(e.target.value)}
                placeholder="Filter dishes..."
                className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-1.5 pr-3 pl-8 text-xs text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
              />
            </div>

            <select
              aria-label="Filter by kitchen station"
              value={stationFilter}
              onChange={(e) => setStationFilter(e.target.value)}
              className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-2.5 py-1.5 text-xs font-medium text-[#1C1917]"
            >
              <option value="all">All Stations</option>
              {kitchenStations.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[640px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E0D6] bg-[#FAF8F5] text-xs font-semibold text-[#57534E]">
                <th className="px-4 py-2.5">Dish Name</th>
                <th className="px-4 py-2.5">Menu Category</th>
                <th className="px-4 py-2.5">Assigned Kitchen Station</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3EFE9]">
              {filteredDishes.map((dish) => (
                <tr key={dish.id} className="hover:bg-[#FAF8F5]/70">
                  <td className="px-4 py-2.5 font-medium text-[#1C1917]">{dish.name}</td>
                  <td className="px-4 py-2.5 text-xs text-[#57534E]">
                    {categoryMap[dish.categoryId] || 'Uncategorized'}
                  </td>
                  <td className="px-4 py-2.5">
                    <select
                      aria-label={`Assign station for ${dish.name}`}
                      value={dish.stationId}
                      onChange={(e) => assignDishToStation(dish.id, e.target.value)}
                      className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-1.5 text-xs font-semibold text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    >
                      {kitchenStations.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name} ({st.code}){!st.enabled ? ' — Disabled' : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
