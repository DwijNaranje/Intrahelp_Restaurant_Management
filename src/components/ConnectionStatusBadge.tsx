import React from 'react';
import { Database, RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useDineStore } from '../context/DineStoreContext';

interface ConnectionStatusBadgeProps {
  dark?: boolean;
  showRefresh?: boolean;
  compact?: boolean;
}

export const ConnectionStatusBadge: React.FC<ConnectionStatusBadgeProps> = ({
  dark = false,
  showRefresh = false,
  compact = false,
}) => {
  const {
    dataSourceMode,
    connectionStatus,
    isSyncing,
    dbConnectionWarning,
    refreshFromDatabase,
  } = useDineStore();

  const isLive = dataSourceMode === 'supabase';

  const statusConfig = (() => {
    if (!isLive) {
      return {
        label: compact ? 'DEMO MODE' : 'DEMO MODE · Single Browser',
        dotClass: 'bg-[#D97706]',
        badgeClass: dark
          ? 'border-[#78350F] bg-[#451A03]/70 text-[#FCD34D]'
          : 'border-[#FDBA74] bg-[#FFF7ED] text-[#9A3412]',
        title:
          dbConnectionWarning ||
          'Supabase credentials not configured. Running in local single-browser demo mode (does not sync across separate devices).',
      };
    }

    if (connectionStatus === 'offline') {
      return {
        label: compact ? 'Offline' : 'Offline · Reconnect Needed',
        dotClass: 'bg-[#DC2626]',
        badgeClass: dark
          ? 'border-[#7F1D1D] bg-[#450A0A]/80 text-[#FCA5A5]'
          : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]',
        title: 'Network offline. Changes will sync automatically once connection is restored.',
      };
    }

    if (connectionStatus === 'reconnecting') {
      return {
        label: compact ? 'Reconnecting' : 'Reconnecting to Supabase…',
        dotClass: 'bg-[#F59E0B] animate-pulse',
        badgeClass: dark
          ? 'border-[#78350F] bg-[#451A03]/70 text-[#FDE68A]'
          : 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]',
        title: 'Re-establishing real-time sync channel with Supabase PostgreSQL.',
      };
    }

    return {
      label: compact ? 'Live Sync' : 'Supabase Live · Online',
      dotClass: 'bg-[#16A34A]',
      badgeClass: dark
        ? 'border-[#14532D] bg-[#052E16]/80 text-[#86EFAC]'
        : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]',
      title: 'Connected to centralized Supabase PostgreSQL with live Realtime updates.',
    };
  })();

  return (
    <div className="inline-flex items-center gap-1.5">
      <span
        title={statusConfig.title}
        className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${statusConfig.badgeClass}`}
      >
        <span className={`h-2 w-2 rounded-full ${statusConfig.dotClass}`} aria-hidden="true" />
        {!isLive ? (
          <Database className="h-3 w-3 shrink-0" />
        ) : connectionStatus === 'offline' ? (
          <WifiOff className="h-3 w-3 shrink-0" />
        ) : (
          <Wifi className="h-3 w-3 shrink-0" />
        )}
        <span>{statusConfig.label}</span>
      </span>

      {showRefresh && (
        <button
          type="button"
          onClick={() => void refreshFromDatabase()}
          disabled={isSyncing}
          title="Refresh authoritative data"
          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold transition-colors disabled:opacity-50 ${
            dark
              ? 'border-[#3D342E] bg-[#29221E] text-[#E7E0D6] hover:bg-[#3A302A]'
              : 'border-[#E7E0D6] bg-white text-[#57534E] hover:bg-[#FAF8F5] hover:text-[#1C1917]'
          }`}
        >
          <RefreshCw className={`h-3 w-3 ${isSyncing ? 'animate-spin' : ''}`} />
          {!compact && <span>Sync</span>}
        </button>
      )}
    </div>
  );
};
