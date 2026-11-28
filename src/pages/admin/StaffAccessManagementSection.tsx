import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  Monitor,
  Power,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { TerminalRole } from '../../types/restaurant';
import { formatDateTime } from '../../utils/formatters';

interface RoleCardState {
  newPin: string;
  confirmPin: string;
  showPins: boolean;
  error: string;
}

type PendingAction =
  | { type: 'set_pin'; role: TerminalRole; pin: string; alreadyConfigured: boolean }
  | { type: 'reset_pin'; role: TerminalRole }
  | { type: 'toggle_access'; role: TerminalRole; nextEnabled: boolean }
  | { type: 'revoke_sessions'; role: TerminalRole };

export const StaffAccessManagementSection: React.FC = () => {
  const {
    restaurant,
    staffCredentials,
    staffSessions,
    isSupabaseAuthEnabled,
    refreshStaffCredentials,
    setStaffRolePin,
    resetStaffRolePin,
    toggleStaffRoleAccess,
    revokeStaffRoleSessions,
  } = useDineStore();

  const [formState, setFormState] = useState<Record<TerminalRole, RoleCardState>>({
    kitchen: { newPin: '', confirmPin: '', showPins: false, error: '' },
    counter: { newPin: '', confirmPin: '', showPins: false, error: '' },
  });

  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    void refreshStaffCredentials();
  }, [refreshStaffCredentials]);

  const activeSessionCounts = useMemo(() => {
    const active = staffSessions.filter((s) => !s.endedAt);
    return {
      kitchen: active.filter((s) => s.role === 'kitchen').length,
      counter: active.filter((s) => s.role === 'counter').length,
    };
  }, [staffSessions]);

  const getCredentialSummary = (role: TerminalRole) => {
    const upper = role === 'kitchen' ? 'KITCHEN' : 'COUNTER';
    return staffCredentials.find((c) => c.role === upper);
  };

  const updateField = (role: TerminalRole, patch: Partial<RoleCardState>) => {
    setFormState((prev) => ({
      ...prev,
      [role]: { ...prev[role], ...patch },
    }));
  };

  const handleRequestPinSave = (
    e: React.FormEvent,
    role: TerminalRole,
    alreadyConfigured: boolean
  ) => {
    e.preventDefault();
    const state = formState[role];
    if (!/^\d{6}$/.test(state.newPin)) {
      updateField(role, { error: 'PIN must be exactly 6 numeric digits.' });
      return;
    }
    if (state.newPin !== state.confirmPin) {
      updateField(role, { error: 'PIN and Confirm PIN do not match.' });
      return;
    }
    updateField(role, { error: '' });
    setPendingAction({ type: 'set_pin', role, pin: state.newPin, alreadyConfigured });
  };

  const handleConfirmPendingAction = async () => {
    if (!pendingAction || processing) return;
    setProcessing(true);
    try {
      if (pendingAction.type === 'set_pin') {
        const res = await setStaffRolePin(pendingAction.role, pendingAction.pin);
        if (res.ok) {
          updateField(pendingAction.role, {
            newPin: '',
            confirmPin: '',
            error: '',
          });
        } else {
          updateField(pendingAction.role, {
            error: res.error || 'Could not save PIN.',
          });
        }
      } else if (pendingAction.type === 'reset_pin') {
        const res = await resetStaffRolePin(pendingAction.role);
        if (res.ok) {
          updateField(pendingAction.role, {
            newPin: '',
            confirmPin: '',
            error: '',
          });
        } else {
          updateField(pendingAction.role, {
            error: res.error || 'Could not reset PIN.',
          });
        }
      } else if (pendingAction.type === 'toggle_access') {
        const res = await toggleStaffRoleAccess(pendingAction.role, pendingAction.nextEnabled);
        if (!res.ok) {
          updateField(pendingAction.role, {
            error: res.error || 'Could not update role access.',
          });
        } else {
          updateField(pendingAction.role, { error: '' });
        }
      } else if (pendingAction.type === 'revoke_sessions') {
        const res = await revokeStaffRoleSessions(pendingAction.role);
        if (!res.ok) {
          updateField(pendingAction.role, {
            error: res.error || 'Could not revoke active sessions.',
          });
        } else {
          updateField(pendingAction.role, { error: '' });
        }
      }
    } finally {
      setProcessing(false);
      setPendingAction(null);
    }
  };

  const rolesConfig: {
    role: TerminalRole;
    title: string;
    routePath: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    accentBg: string;
    accentIcon: string;
  }[] = [
    {
      role: 'kitchen',
      title: 'KITCHEN ACCESS',
      routePath: '/kitchen',
      subtitle: 'Kitchen Display System (KDS) — Accept, Prepare, Mark READY & 86 Stock.',
      icon: ChefHat,
      accentBg: 'bg-[#FFF7ED]',
      accentIcon: 'text-[#EA580C]',
    },
    {
      role: 'counter',
      title: 'COUNTER ACCESS',
      routePath: '/counter',
      subtitle: 'Counter POS & Billing — Mark SERVED, Collect Cash/UPI/Card & Close Sessions.',
      icon: Monitor,
      accentBg: 'bg-[#F0FDF4]',
      accentIcon: 'text-[#15803D]',
    },
  ];

  const getDialogProps = () => {
    if (!pendingAction) return null;
    const roleLabel = pendingAction.role === 'kitchen' ? 'Kitchen' : 'Counter';
    if (pendingAction.type === 'set_pin') {
      return {
        title: pendingAction.alreadyConfigured
          ? `Change existing ${roleLabel} 6-digit PIN?`
          : `Set ${roleLabel} 6-digit PIN?`,
        description: pendingAction.alreadyConfigured
          ? `Replacing the existing ${roleLabel} PIN will hash and store the new PIN securely on the server. The stored PIN will never be displayed again, and all currently active ${roleLabel} terminal sessions will be signed out immediately.`
          : `The ${roleLabel} 6-digit PIN will be hashed with bcrypt on the server and never shown again after saving.`,
        confirmLabel: pendingAction.alreadyConfigured
          ? `Change ${roleLabel} PIN`
          : `Save ${roleLabel} PIN`,
        destructive: false,
      };
    }
    if (pendingAction.type === 'reset_pin') {
      return {
        title: `Reset ${roleLabel} PIN?`,
        description: `This clears the stored ${roleLabel} PIN, temporarily disables ${roleLabel} login until you set a new 6-digit PIN, and signs out all active ${roleLabel} devices immediately.`,
        confirmLabel: `Reset ${roleLabel} PIN`,
        destructive: true,
      };
    }
    if (pendingAction.type === 'toggle_access') {
      return {
        title: pendingAction.nextEnabled
          ? `Enable ${roleLabel} access?`
          : `Disable ${roleLabel} access?`,
        description: pendingAction.nextEnabled
          ? `${roleLabel} terminals will be able to sign in again using the configured 6-digit PIN.`
          : `All ${roleLabel} terminal logins will be blocked and active ${roleLabel} sessions will be terminated immediately.`,
        confirmLabel: pendingAction.nextEnabled
          ? `Enable ${roleLabel} Access`
          : `Disable ${roleLabel} Access`,
        destructive: !pendingAction.nextEnabled,
      };
    }
    return {
      title: `Revoke all active ${roleLabel} sessions?`,
      description: `Every signed-in ${roleLabel} device will be signed out and required to re-enter the 6-digit ${roleLabel} PIN.`,
      confirmLabel: 'Revoke Active Sessions',
      destructive: true,
    };
  };

  const dialogProps = getDialogProps();

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold tracking-wider text-[#C2410C] uppercase">
          Owner Security Controls
        </p>
        <h1 className="mt-1 font-display text-2xl font-semibold text-[#1C1917]">
          STAFF ACCESS MANAGEMENT
        </h1>
        <p className="mt-1 text-sm text-[#57534E]">
          Set, change, or reset separate 6-digit PINs for <strong>Kitchen</strong> and{' '}
          <strong>Counter</strong> terminals, enable or disable role access, and revoke active
          device sessions.
        </p>
      </div>

      {/* Initial Staff PIN Setup Banner (shown whenever Kitchen or Counter PIN is not configured) */}
      {isSupabaseAuthEnabled &&
        (!(getCredentialSummary('kitchen')?.configured ?? false) ||
          !(getCredentialSummary('counter')?.configured ?? false)) && (
          <div className="rounded-2xl border border-[#FDBA74] bg-[#FFFBEB] p-5">
            <div className="flex items-start gap-3">
              <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-[#EA580C]" />
              <div className="flex-1">
                <h2 className="font-display text-sm font-bold text-[#9A3412]">
                  Initial Staff PIN Setup Required
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-[#92400E]">
                  Configure separate 6-digit numeric PINs for both Kitchen and Counter terminals
                  below before staff attempt to sign in at <code className="font-mono">/kitchen</code>{' '}
                  or <code className="font-mono">/counter</code>.
                </p>
                <div className="mt-3 flex flex-wrap gap-3 text-xs">
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold ${
                      getCredentialSummary('kitchen')?.configured
                        ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                        : 'border-[#FDE68A] bg-white text-[#B45309]'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Kitchen PIN:{' '}
                    {getCredentialSummary('kitchen')?.configured ? 'Configured' : 'Pending Setup'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-semibold ${
                      getCredentialSummary('counter')?.configured
                        ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
                        : 'border-[#FDE68A] bg-white text-[#B45309]'
                    }`}
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Counter PIN:{' '}
                    {getCredentialSummary('counter')?.configured ? 'Configured' : 'Pending Setup'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        )}

      <div className="rounded-2xl border border-[#E7E0D6] bg-white p-4 text-xs text-[#57534E]">
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
          <div className="space-y-1">
            <p className="font-semibold text-[#1C1917]">
              Owner-Verified Hashed PIN Security · Restaurant:{' '}
              <span className="text-[#C2410C]">{restaurant.name}</span>
            </p>
            <p className="leading-relaxed">
              {isSupabaseAuthEnabled
                ? 'Kitchen and Counter use separate 6-digit PINs hashed server-side with bcrypt in public.staff_credentials via Owner-authorized Supabase Edge Functions. Stored PINs are never displayed again, sessions expire after 8 hours, and changing, resetting, or disabling a role revokes active sessions immediately.'
                : 'Supabase backend connection is required to manage and verify Kitchen and Counter PINs. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable staff PIN authentication.'}
            </p>
          </div>
        </div>
      </div>

      {/* Two Dedicated Role Cards: KITCHEN ACCESS & COUNTER ACCESS */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {rolesConfig.map((cfg) => {
          const Icon = cfg.icon;
          const summary = getCredentialSummary(cfg.role);
          const form = formState[cfg.role];
          const activeCount = activeSessionCounts[cfg.role];
          const isConfigured = summary?.configured ?? false;
          const isActive = isConfigured && summary?.accountStatus === 'active';

          const statusLabel = !isConfigured ? 'NOT CONFIGURED' : isActive ? 'ACTIVE' : 'DISABLED';
          const statusStyle = !isConfigured
            ? 'border-[#FDE68A] bg-[#FFFBEB] text-[#B45309]'
            : isActive
              ? 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]'
              : 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C]';

          return (
            <section
              key={cfg.role}
              className="flex flex-col justify-between rounded-2xl border border-[#E7E0D6] bg-white p-6"
            >
              <div>
                {/* Header */}
                <div className="flex items-start justify-between gap-3 border-b border-[#F3EFE9] pb-4">
                  <div className="flex items-start gap-3">
                    <span
                      className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${cfg.accentBg}`}
                    >
                      <Icon className={`h-5 w-5 ${cfg.accentIcon}`} />
                    </span>
                    <div>
                      <h2 className="font-display text-base font-bold text-[#1C1917]">
                        {cfg.title}
                      </h2>
                      <p className="mt-0.5 text-xs text-[#57534E]">{cfg.subtitle}</p>
                      <p className="mt-1 font-mono text-[11px] text-[#78716C]">
                        Terminal URL: {cfg.routePath}
                      </p>
                    </div>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold tracking-wide uppercase ${statusStyle}`}
                  >
                    {statusLabel}
                  </span>
                </div>

                {/* Metadata Grid */}
                <div className="mt-4 grid grid-cols-3 gap-2.5 rounded-xl bg-[#FAF8F5] p-3 text-xs">
                  <div>
                    <p className="text-[11px] text-[#78716C]">Active Sessions</p>
                    <p className="mt-0.5 font-mono text-sm font-bold text-[#1C1917] tabular-nums">
                      {activeCount}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#78716C]">PIN Last Changed</p>
                    <p className="mt-0.5 text-[11px] font-medium text-[#1C1917]">
                      {summary?.pinLastChangedAt
                        ? formatDateTime(summary.pinLastChangedAt)
                        : 'Not set yet'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] text-[#78716C]">Last Login</p>
                    <p className="mt-0.5 text-[11px] font-medium text-[#1C1917]">
                      {summary?.lastLoginAt ? formatDateTime(summary.lastLoginAt) : 'No logins yet'}
                    </p>
                  </div>
                </div>

                {!isConfigured && (
                  <div className="mt-4 flex items-start gap-2 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>
                      No 6-digit PIN is configured yet. Set a PIN below before staff can sign in at{' '}
                      <code className="font-mono">{cfg.routePath}</code>.
                    </span>
                  </div>
                )}

                {/* Set / Change 6-Digit PIN Form */}
                <form
                  onSubmit={(e) => handleRequestPinSave(e, cfg.role, isConfigured)}
                  className="mt-5 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#1C1917]">
                      {isConfigured ? 'Change 6-Digit PIN' : 'Set Initial 6-Digit PIN'}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateField(cfg.role, { showPins: !form.showPins })}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78716C] hover:text-[#1C1917]"
                    >
                      {form.showPins ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" />
                          Hide
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" />
                          Show
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor={`pin-${cfg.role}`}
                        className="block text-[11px] font-medium text-[#57534E]"
                      >
                        New 6-Digit PIN
                      </label>
                      <input
                        id={`pin-${cfg.role}`}
                        type={form.showPins ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={6}
                        autoComplete="off"
                        value={form.newPin}
                        onChange={(e) =>
                          updateField(cfg.role, {
                            newPin: e.target.value.replace(/[^\d]/g, ''),
                            error: '',
                          })
                        }
                        placeholder="6 digits"
                        className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 font-mono text-sm tracking-[0.2em] text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`pin-confirm-${cfg.role}`}
                        className="block text-[11px] font-medium text-[#57534E]"
                      >
                        Confirm 6-Digit PIN
                      </label>
                      <input
                        id={`pin-confirm-${cfg.role}`}
                        type={form.showPins ? 'text' : 'password'}
                        inputMode="numeric"
                        maxLength={6}
                        autoComplete="off"
                        value={form.confirmPin}
                        onChange={(e) =>
                          updateField(cfg.role, {
                            confirmPin: e.target.value.replace(/[^\d]/g, ''),
                            error: '',
                          })
                        }
                        placeholder="Re-enter PIN"
                        className="mt-1 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 font-mono text-sm tracking-[0.2em] text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      />
                    </div>
                  </div>

                  {form.error && (
                    <p role="alert" className="text-xs font-medium text-[#DC2626]">
                      {form.error}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={
                      !isSupabaseAuthEnabled ||
                      processing ||
                      form.newPin.length !== 6 ||
                      form.confirmPin.length !== 6
                    }
                    className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    {isConfigured ? 'Change 6-Digit PIN' : 'Set 6-Digit PIN'}
                  </button>
                </form>
              </div>

              {/* Access Toggle, Reset PIN & Revoke Sessions */}
              <div className="mt-5 grid grid-cols-1 gap-2 border-t border-[#F3EFE9] pt-4 sm:grid-cols-3">
                <button
                  type="button"
                  disabled={!isSupabaseAuthEnabled || !isConfigured || processing}
                  onClick={() =>
                    setPendingAction({
                      type: 'toggle_access',
                      role: cfg.role,
                      nextEnabled: !isActive,
                    })
                  }
                  className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                    isActive
                      ? 'border-[#FECACA] bg-[#FEF2F2] text-[#B91C1C] hover:bg-[#FEE2E2]'
                      : 'border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D] hover:bg-[#DCFCE7]'
                  }`}
                >
                  <Power className="h-3.5 w-3.5" />
                  {isActive ? 'Disable Access' : 'Enable Access'}
                </button>

                <button
                  type="button"
                  disabled={!isSupabaseAuthEnabled || !isConfigured || processing}
                  onClick={() =>
                    setPendingAction({
                      type: 'reset_pin',
                      role: cfg.role,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs font-semibold text-[#B45309] transition-colors hover:bg-[#FEF3C7] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset PIN
                </button>

                <button
                  type="button"
                  disabled={!isSupabaseAuthEnabled || processing}
                  onClick={() =>
                    setPendingAction({
                      type: 'revoke_sessions',
                      role: cfg.role,
                    })
                  }
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-2 text-xs font-semibold text-[#57534E] transition-colors hover:bg-[#FAF8F5] hover:text-[#1C1917] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Revoke ({activeCount})
                </button>
              </div>
            </section>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction && dialogProps)}
        title={dialogProps?.title || ''}
        description={dialogProps?.description || ''}
        confirmLabel={dialogProps?.confirmLabel || 'Confirm'}
        destructive={dialogProps?.destructive}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => void handleConfirmPendingAction()}
      />
    </div>
  );
};
