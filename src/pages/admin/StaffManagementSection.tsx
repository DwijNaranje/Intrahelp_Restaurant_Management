import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  KeyRound,
  LogOut,
  Plus,
  Search,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { StaffRole } from '../../types/restaurant';
import { formatDateTime } from '../../utils/formatters';
import { AdminTab } from './adminTypes';

const ROLE_LABELS: Record<StaffRole, string> = {
  owner: 'Owner',
  kitchen: 'Kitchen Staff',
  counter: 'Counter / Billing',
};

interface StaffManagementSectionProps {
  onNavigateTab: (tab: AdminTab) => void;
}

export const StaffManagementSection: React.FC<StaffManagementSectionProps> = ({
  onNavigateTab,
}) => {
  const {
    staff,
    staffCredentials,
    staffSessions,
    auditLogs,
    kitchenStations,
    addStaffMember,
    toggleStaffActive,
    endStaffSessionById,
  } = useDineStore();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('kitchen');
  const [assignedStationId, setAssignedStationId] = useState('');

  const [auditSearch, setAuditSearch] = useState('');
  const [auditEntityFilter, setAuditEntityFilter] = useState('all');

  const activeSessions = useMemo(
    () => staffSessions.filter((s) => !s.endedAt),
    [staffSessions]
  );

  const kitchenCred = useMemo(
    () => staffCredentials.find((c) => c.role === 'KITCHEN'),
    [staffCredentials]
  );
  const counterCred = useMemo(
    () => staffCredentials.find((c) => c.role === 'COUNTER'),
    [staffCredentials]
  );

  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (auditEntityFilter !== 'all' && entry.entityType !== auditEntityFilter) return false;
      if (q) {
        const hay = `${entry.summary} ${entry.actorName} ${entry.action} ${entry.entityId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditLogs, auditSearch, auditEntityFilter]);

  const handleAddStaff = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) return;
    addStaffMember({
      fullName: fullName.trim(),
      email: email.trim() || undefined,
      role,
      assignedStationId: role === 'kitchen' && assignedStationId ? assignedStationId : undefined,
      active: true,
    });
    setFullName('');
    setEmail('');
    setAssignedStationId('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
            Staff Roster, Sessions &amp; Audit Logs
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Manage Kitchen and Counter team members, monitor active terminal sessions, and inspect
            immutable operational audit logs.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigateTab('staff-access')}
          className="inline-flex items-center gap-2 self-start rounded-lg bg-[#EA580C] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C2410C] sm:self-auto whitespace-nowrap"
        >
          <KeyRound className="h-3.5 w-3.5" />
          Manage Kitchen &amp; Counter PINs
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Staff Access Security Summary + Active Staff Sessions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#EA580C]" />
              <h2 className="text-base font-semibold text-[#1C1917]">
                Staff Access &amp; PIN Security
              </h2>
            </div>
            <span className="rounded-md border border-[#E7E0D6] bg-[#FAF8F5] px-2 py-0.5 text-[10px] font-semibold text-[#57534E]">
              Server-Hashed
            </span>
          </div>

          <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
            Kitchen (<span className="font-mono">/kitchen</span>) and Counter (
            <span className="font-mono">/counter</span>) terminals authenticate with server-verified
            6-digit PINs. Plaintext PINs are never stored or displayed.
          </p>

          <div className="mt-4 space-y-2.5">
            {[
              { label: 'Kitchen Display (/kitchen)', cred: kitchenCred },
              { label: 'Counter POS (/counter)', cred: counterCred },
            ].map(({ label, cred }) => {
              const isConfigured = Boolean(cred?.configured);
              const isActive = cred?.accountStatus === 'active';
              return (
                <div
                  key={label}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[#1C1917]">{label}</p>
                    <p className="mt-0.5 text-[11px] text-[#78716C]">
                      {cred?.lastLoginAt
                        ? `Last login: ${formatDateTime(cred.lastLoginAt)}`
                        : 'No terminal login recorded yet'}
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${
                      !isConfigured
                        ? 'border-[#FDBA74] bg-[#FFF7ED] text-[#C2410C]'
                        : isActive
                          ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                          : 'border-[#FCA5A5] bg-[#FEF2F2] text-[#B91C1C]'
                    }`}
                  >
                    {!isConfigured ? 'PIN Not Set' : isActive ? 'Active' : 'Disabled'}
                  </span>
                </div>
              );
            })}
          </div>

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={() => onNavigateTab('staff-access')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition-colors hover:border-[#EA580C] hover:text-[#C2410C]"
            >
              Open Staff Access Management
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Active Live Terminal Sessions */}
        <div className="rounded-xl border border-[#E7E0D6] bg-white p-5 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#1C1917]">Active Device Sessions</h2>
            <span className="font-mono text-xs text-[#78716C] tabular-nums">
              {activeSessions.length} online
            </span>
          </div>

          {activeSessions.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#E7E0D6] bg-[#FAF8F5] px-4 py-7 text-center text-xs text-[#57534E]">
              No active terminal sessions recorded yet.
            </div>
          ) : (
            <div className="mt-3 max-h-56 overflow-y-auto divide-y divide-[#F3EFE9]">
              {activeSessions.map((ses) => (
                <div key={ses.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
                  <div>
                    <p className="font-semibold text-[#1C1917]">
                      {ses.staffName}{' '}
                      <span className="font-normal text-[#C2410C]">
                        ({ROLE_LABELS[ses.role] || ses.role})
                      </span>
                    </p>
                    <p className="mt-0.5 font-mono text-[11px] text-[#78716C] tabular-nums">
                      {ses.deviceLabel} · Since {formatDateTime(ses.startedAt)}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => endStaffSessionById(ses.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#E7E0D6] px-2.5 py-1 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    End
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Staff Roster + Add Staff Member */}
      <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
        <div className="flex items-center gap-2">
          <UserPlus className="h-4 w-4 text-[#EA580C]" />
          <h2 className="text-base font-semibold text-[#1C1917]">
            Spice Garden Team Roster ({staff.length})
          </h2>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[680px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#E7E0D6] bg-[#FAF8F5] text-xs font-semibold text-[#57534E]">
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Email / Station</th>
                <th className="px-4 py-2.5 text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3EFE9]">
              {staff.map((member) => {
                const station = kitchenStations.find((st) => st.id === member.assignedStationId);
                return (
                  <tr key={member.id} className="hover:bg-[#FAF8F5]/70">
                    <td className="px-4 py-2.5 font-semibold text-[#1C1917]">{member.fullName}</td>
                    <td className="px-4 py-2.5 text-xs font-medium text-[#57534E]">
                      {ROLE_LABELS[member.role] || member.role}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs text-[#78716C]">
                      {member.email || (station ? `Station: ${station.name}` : 'PIN Terminal Access')}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <button
                        type="button"
                        disabled={member.role === 'owner'}
                        onClick={() => toggleStaffActive(member.id)}
                        className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition-colors disabled:opacity-60 ${
                          member.active
                            ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                            : 'border-[#E7E0D6] bg-[#F3EFE9] text-[#57534E]'
                        }`}
                      >
                        {member.active ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <form
          onSubmit={handleAddStaff}
          className="mt-5 grid grid-cols-1 gap-3 border-t border-[#F3EFE9] pt-5 md:grid-cols-12"
        >
          <div className="md:col-span-3">
            <label htmlFor="staff-name" className="block text-xs font-medium text-[#57534E]">
              Full Name *
            </label>
            <input
              id="staff-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. Suresh Kulkarni"
              className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="staff-role" className="block text-xs font-medium text-[#57534E]">
              Role
            </label>
            <select
              id="staff-role"
              value={role}
              onChange={(e) => setRole(e.target.value as StaffRole)}
              className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917]"
            >
              <option value="kitchen">Kitchen Staff</option>
              <option value="counter">Counter / Billing</option>
            </select>
          </div>
          <div className="md:col-span-4">
            {role === 'kitchen' ? (
              <>
                <label htmlFor="staff-station" className="block text-xs font-medium text-[#57534E]">
                  Assigned Station (Optional)
                </label>
                <select
                  id="staff-station"
                  value={assignedStationId}
                  onChange={(e) => setAssignedStationId(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917]"
                >
                  <option value="">All Kitchen Stations</option>
                  {kitchenStations.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <>
                <label htmlFor="staff-email" className="block text-xs font-medium text-[#57534E]">
                  Email (Optional)
                </label>
                <input
                  id="staff-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="counter@spicegarden.in"
                  className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                />
              </>
            )}
          </div>
          <div className="flex items-end md:col-span-2">
            <button
              type="submit"
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#EA580C] px-4 py-2 text-sm font-semibold text-white hover:bg-[#C2410C]"
            >
              <Plus className="h-4 w-4" />
              Add Staff
            </button>
          </div>
        </form>
      </div>

      {/* Immutable Operational Audit Logs */}
      <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#15803D]" />
            <div>
              <h2 className="text-base font-semibold text-[#1C1917]">
                Operational Audit Trail ({auditLogs.length})
              </h2>
              <p className="text-xs text-[#57534E]">
                Records order cancellations, bill closures, payments, undo reversals, PIN updates,
                and staff session events.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#78716C]" />
              <input
                type="search"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Search logs..."
                className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-1.5 pr-3 pl-8 text-xs text-[#1C1917]"
              />
            </div>
            <select
              aria-label="Filter audit logs by entity"
              value={auditEntityFilter}
              onChange={(e) => setAuditEntityFilter(e.target.value)}
              className="rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-2.5 py-1.5 text-xs font-medium text-[#1C1917]"
            >
              <option value="all">All Entities</option>
              <option value="order">Orders</option>
              <option value="bill">Bills</option>
              <option value="payment">Payments</option>
              <option value="pin">PINs &amp; Access</option>
              <option value="staff">Staff</option>
              <option value="menu">Menu / Stock</option>
            </select>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="mt-4 rounded-xl border border-dashed border-[#E7E0D6] bg-[#FAF8F5] px-4 py-8 text-center text-xs text-[#57534E]">
            No audit records match this filter yet.
          </div>
        ) : (
          <div className="mt-4 max-h-80 overflow-y-auto overflow-x-auto">
            <table className="w-full min-w-[680px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E7E0D6] bg-[#FAF8F5] font-semibold text-[#57534E]">
                  <th className="px-3 py-2">Timestamp</th>
                  <th className="px-3 py-2">Actor</th>
                  <th className="px-3 py-2">Entity</th>
                  <th className="px-3 py-2">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3EFE9]">
                {filteredLogs.slice(0, 60).map((entry) => (
                  <tr key={entry.id} className="hover:bg-[#FAF8F5]/70">
                    <td className="px-3 py-2 font-mono text-[11px] text-[#78716C] tabular-nums whitespace-nowrap">
                      {formatDateTime(entry.timestamp)}
                    </td>
                    <td className="px-3 py-2 font-medium text-[#1C1917]">
                      {entry.actorName}{' '}
                      <span className="text-[11px] text-[#78716C]">({entry.actorRole})</span>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] uppercase text-[#C2410C]">
                      {entry.entityType}
                    </td>
                    <td className="px-3 py-2 text-[#1C1917]">{entry.summary}</td>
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
