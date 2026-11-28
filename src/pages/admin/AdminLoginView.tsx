import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  RefreshCw,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { ConnectionStatusBadge } from '../../components/ConnectionStatusBadge';
import {
  evaluatePasswordStrength,
  OWNER_ALREADY_REGISTERED_MESSAGE,
  validateOwnerEmail,
  validateOwnerIdFormat,
} from '../../utils/ownerValidation';

type AuthViewMode = 'signin' | 'signup' | 'forgot' | 'reset';

interface AdminLoginViewProps {
  initialMode?: 'signin' | 'signup' | 'reset';
}

export const AdminLoginView: React.FC<AdminLoginViewProps> = ({ initialMode = 'signin' }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const {
    restaurant,
    isSupabaseAuthEnabled,
    ownerAuthReady,
    ownerRegistered,
    ownerStatusLoading,
    ownerStatusError,
    passwordRecoveryMode,
    passwordRecoveryError,
    clearPasswordRecoveryMode,
    clearPasswordRecoveryError,
    refreshOwnerRegistrationStatus,
    registerOwner,
    signInOwner,
    sendOwnerPasswordReset,
    completeOwnerPasswordReset,
  } = useDineStore();

  const requestedResetDirect = initialMode === 'reset';
  const requestedSignupDirect =
    initialMode === 'signup' || searchParams.get('mode')?.toLowerCase() === 'signup';
  const resetJustSucceeded = searchParams.get('reset') === 'success';

  const [mode, setMode] = useState<AuthViewMode>(() => {
    if (requestedResetDirect || passwordRecoveryMode) return 'reset';
    if (requestedSignupDirect) return 'signup';
    return 'signin';
  });

  // Sign-In state (Owner ID + Password)
  const [signInOwnerId, setSignInOwnerId] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [showSignInPassword, setShowSignInPassword] = useState(false);

  // Sign-Up state (First Owner registration for Spice Garden)
  const [signUpFullName, setSignUpFullName] = useState('');
  const [signUpOwnerId, setSignUpOwnerId] = useState('');
  const [signUpEmail, setSignUpEmail] = useState('');
  const [signUpPassword, setSignUpPassword] = useState('');
  const [signUpConfirm, setSignUpConfirm] = useState('');
  const [showSignUpPassword, setShowSignUpPassword] = useState(false);

  // Forgot password state (Registered Email Address)
  const [resetEmail, setResetEmail] = useState('');

  // Recovery new-password state
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);

  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState(() =>
    resetJustSucceeded
      ? 'Your Owner password has been updated and previous sessions were signed out. Please sign in with your Owner ID and new password.'
      : ''
  );
  const [submitting, setSubmitting] = useState(false);

  // Re-check registration status on mount so signup visibility stays synced across devices
  useEffect(() => {
    void refreshOwnerRegistrationStatus();
  }, [refreshOwnerRegistrationStatus]);

  // Synchronize view mode with route & recovery state
  useEffect(() => {
    if (requestedResetDirect || passwordRecoveryMode) {
      setMode('reset');
      return;
    }
    if (requestedSignupDirect) {
      setMode('signup');
      return;
    }
    if (initialMode === 'signin' && mode === 'reset') {
      setMode('signin');
    }
  }, [requestedResetDirect, requestedSignupDirect, initialMode, passwordRecoveryMode, mode]);

  useEffect(() => {
    if (resetJustSucceeded) {
      setInfoMessage(
        'Your Owner password has been updated and previous sessions were signed out. Please sign in with your Owner ID and new password.'
      );
      setError('');
    }
  }, [resetJustSucceeded]);

  const signUpStrength = useMemo(
    () => evaluatePasswordStrength(signUpPassword),
    [signUpPassword]
  );

  const recoveryStrength = useMemo(
    () => evaluatePasswordStrength(recoveryPassword),
    [recoveryPassword]
  );

  const switchMode = (next: AuthViewMode) => {
    setMode(next);
    setError('');
    setInfoMessage('');
    if (next !== 'reset') {
      clearPasswordRecoveryError();
    }
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setInfoMessage('');

    const idCheck = validateOwnerIdFormat(signInOwnerId);
    if (!idCheck.valid) {
      setError('Invalid Owner ID or password.');
      return;
    }
    if (!signInPassword) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await signInOwner(idCheck.normalized, signInPassword);
      if (!result.session) {
        setError(result.error || 'Invalid Owner ID or password.');
      } else {
        setSignInPassword('');
        navigate('/admin', { replace: true });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setInfoMessage('');

    if (ownerRegistered) {
      setError(OWNER_ALREADY_REGISTERED_MESSAGE);
      return;
    }

    if (signUpFullName.trim().length < 2) {
      setError('Please enter the Owner full name.');
      return;
    }
    const idCheck = validateOwnerIdFormat(signUpOwnerId);
    if (!idCheck.valid) {
      setError(idCheck.error || 'Invalid Owner ID.');
      return;
    }
    const emailCheck = validateOwnerEmail(signUpEmail);
    if (!emailCheck.valid) {
      setError(emailCheck.error || 'Please enter a valid email address.');
      return;
    }
    if (!signUpStrength.isStrong) {
      setError(signUpStrength.firstError || 'Please choose a stronger password.');
      return;
    }
    if (signUpPassword !== signUpConfirm) {
      setError('Password and Confirm Password do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await registerOwner({
        ownerId: idCheck.normalized,
        fullName: signUpFullName.trim(),
        email: emailCheck.normalized,
        password: signUpPassword,
      });

      if (!result.ok) {
        setError(result.error || 'Unable to register Owner account.');
        return;
      }

      if (result.requiresManualSignIn) {
        setSignInOwnerId(idCheck.normalized);
        setMode('signin');
        setInfoMessage(
          'Owner account created for Spice Garden. Sign in with your Owner ID and password.'
        );
        navigate('/admin/login', { replace: true });
      } else {
        // Guide the first Owner straight into Kitchen & Counter PIN setup
        navigate('/admin?setup=pins', { replace: true });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');
    setInfoMessage('');

    const emailCheck = validateOwnerEmail(resetEmail);
    if (!emailCheck.valid) {
      setError(emailCheck.error || 'Please enter a valid registered email address.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await sendOwnerPasswordReset(emailCheck.normalized);
      if (!result.ok) {
        setError(result.error || 'Could not send password recovery email.');
      } else {
        setInfoMessage(
          result.message ||
            'If that email address is registered to the Spice Garden Owner account, a password recovery link has been sent.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setError('');

    if (!recoveryStrength.isStrong) {
      setError(recoveryStrength.firstError || 'Please choose a stronger password.');
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setError('Password and Confirm New Password do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await completeOwnerPasswordReset(recoveryPassword);
      if (!result.ok) {
        setError(result.error || 'Could not update Owner password.');
      } else {
        clearPasswordRecoveryMode();
        clearPasswordRecoveryError();
        setRecoveryPassword('');
        setRecoveryConfirm('');
        if (typeof window !== 'undefined' && (window.location.hash || window.location.search)) {
          window.history.replaceState(null, '', '/admin/login?reset=success');
        }
        setMode('signin');
        navigate('/admin/login?reset=success', { replace: true });
      }
    } finally {
      setSubmitting(false);
    }
  };

  const isResetView = mode === 'reset' || requestedResetDirect || passwordRecoveryMode;
  const isResetLinkBroken =
    Boolean(passwordRecoveryError) ||
    (isResetView && ownerAuthReady && !passwordRecoveryMode);
  const showBlockedSignupNotice = ownerRegistered && mode === 'signup';

  return (
    <div className="flex min-h-screen flex-col justify-between bg-[#FAF8F5] px-4 py-8 text-[#1C1917]">
      <div className="mx-auto flex w-full max-w-lg items-center justify-between">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#57534E] transition-colors hover:text-[#1C1917]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Intrahelp Dine
        </Link>
        <Link
          to="/r/spice-garden"
          className="text-xs font-semibold text-[#C2410C] hover:underline"
        >
          Open {restaurant.name} Menu
        </Link>
      </div>

      <div className="mx-auto my-8 w-full max-w-lg">
        <div className="rounded-2xl border border-[#E7E0D6] bg-white p-7 shadow-xs">
          {/* Restaurant Branding Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EA580C] font-display text-sm font-bold text-white">
                {restaurant.logoMonogram || 'SG'}
              </span>
              <div>
                <p className="text-xs font-semibold tracking-wide text-[#C2410C] uppercase">
                  {restaurant.name} · Owner Console
                </p>
                <p className="text-[11px] text-[#78716C]">{restaurant.city}</p>
              </div>
            </div>
            <ConnectionStatusBadge compact />
          </div>

          {!isSupabaseAuthEnabled && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs leading-relaxed text-[#991B1B]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
              <div>
                <p className="font-semibold">Supabase Auth Not Configured</p>
                <p className="mt-0.5">
                  Configure <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                  <code className="font-mono">VITE_SUPABASE_ANON_KEY</code> to enable Owner
                  registration, sign-in, and password recovery.
                </p>
              </div>
            </div>
          )}

          {/* MODE 1: PASSWORD RESET PAGE (/admin/reset-password) */}
          {isResetView ? (
            !ownerAuthReady && !passwordRecoveryError ? (
              <div className="flex flex-col items-center justify-center py-12 text-center">
                <Loader2 className="h-6 w-6 animate-spin text-[#EA580C]" />
                <p className="mt-3 text-xs font-medium text-[#57534E]">
                  Verifying your password recovery link...
                </p>
              </div>
            ) : isResetLinkBroken ? (
              <div className="mt-5 space-y-4">
                <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
                  Reset Link Invalid or Expired
                </h1>
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-4 text-xs leading-relaxed text-[#991B1B]"
                >
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                  <p className="font-medium">
                    {passwordRecoveryError ||
                      'This password reset link is invalid, already used, or has expired. Request a new password recovery email below.'}
                  </p>
                </div>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    onClick={() => {
                      clearPasswordRecoveryMode();
                      clearPasswordRecoveryError();
                      switchMode('forgot');
                      navigate('/admin/login', { replace: true });
                    }}
                    className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C]"
                  >
                    <Mail className="h-4 w-4" />
                    Request New Reset Link
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      clearPasswordRecoveryMode();
                      clearPasswordRecoveryError();
                      switchMode('signin');
                      navigate('/admin/login', { replace: true });
                    }}
                    className="flex items-center justify-center rounded-lg border border-[#E7E0D6] px-4 py-2.5 text-sm font-semibold text-[#57534E] hover:bg-[#FAF8F5]"
                  >
                    Back to Sign In
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-5">
                <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
                  Set New Owner Password
                </h1>
                <p className="mt-1.5 text-sm text-[#57534E]">
                  Your recovery link is verified. Choose a strong new password for your{' '}
                  <strong>{restaurant.name}</strong> Owner account. All previous sessions will be
                  signed out automatically.
                </p>

                <form onSubmit={handleRecoverySubmit} className="mt-6 space-y-4">
                  <div>
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="owner-recovery-pw"
                        className="block text-xs font-medium text-[#57534E]"
                      >
                        New Owner Password *
                      </label>
                      <button
                        type="button"
                        onClick={() => setShowRecoveryPassword((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78716C] hover:text-[#1C1917]"
                      >
                        {showRecoveryPassword ? (
                          <>
                            <EyeOff className="h-3.5 w-3.5" /> Hide
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" /> Show
                          </>
                        )}
                      </button>
                    </div>
                    <input
                      id="owner-recovery-pw"
                      type={showRecoveryPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={recoveryPassword}
                      onChange={(e) => setRecoveryPassword(e.target.value)}
                      placeholder="At least 8 chars, mixed case, number & symbol"
                      className="mt-1.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    />
                    <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg bg-[#FAF8F5] p-2.5 text-[11px]">
                      {[
                        { ok: recoveryStrength.checks.minLength, label: '8+ characters' },
                        { ok: recoveryStrength.checks.hasUppercase, label: 'Uppercase letter' },
                        { ok: recoveryStrength.checks.hasLowercase, label: 'Lowercase letter' },
                        { ok: recoveryStrength.checks.hasNumber, label: 'Number (0–9)' },
                        { ok: recoveryStrength.checks.hasSpecial, label: 'Special symbol (!@#)' },
                      ].map((rule) => (
                        <span
                          key={rule.label}
                          className={`inline-flex items-center gap-1 ${
                            rule.ok ? 'font-medium text-[#15803D]' : 'text-[#78716C]'
                          }`}
                        >
                          <Check className={`h-3 w-3 ${rule.ok ? 'opacity-100' : 'opacity-30'}`} />
                          {rule.label}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="owner-recovery-confirm"
                      className="block text-xs font-medium text-[#57534E]"
                    >
                      Confirm New Password *
                    </label>
                    <input
                      id="owner-recovery-confirm"
                      type={showRecoveryPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={recoveryConfirm}
                      onChange={(e) => setRecoveryConfirm(e.target.value)}
                      placeholder="Re-enter new password"
                      className="mt-1.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    />
                  </div>
                  {error && (
                    <div
                      role="alert"
                      className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs font-medium text-[#B91C1C]"
                    >
                      {error}
                    </div>
                  )}
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] disabled:opacity-60"
                  >
                    {submitting ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <KeyRound className="h-4 w-4" />
                    )}
                    {submitting ? 'Updating Password...' : 'Save New Owner Password'}
                  </button>
                </form>
              </div>
            )
          ) : ownerStatusLoading ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#EA580C]" />
              <p className="mt-3 text-xs font-medium text-[#57534E]">
                Checking {restaurant.name} Owner registration status...
              </p>
            </div>
          ) : mode === 'forgot' ? (
            /* MODE 2: FORGOT PASSWORD (SUPABASE AUTH EMAIL RECOVERY) */
            <div className="mt-5">
              <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
                Forgot Owner Password
              </h1>
              <p className="mt-1.5 text-sm text-[#57534E]">
                Enter the <strong>registered email address</strong> associated with the{' '}
                <strong>{restaurant.name}</strong> Owner account. Supabase Auth will send a
                time-limited password reset link.
              </p>

              <form onSubmit={handleForgotSubmit} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="reset-email"
                    className="block text-xs font-medium text-[#57534E]"
                  >
                    Registered Email Address *
                  </label>
                  <div className="relative mt-1.5">
                    <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                    <input
                      id="reset-email"
                      type="email"
                      required
                      autoComplete="email"
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="owner@spicegarden.in"
                      className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-2.5 pr-3.5 pl-9 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs font-medium text-[#B91C1C]"
                  >
                    {error}
                  </div>
                )}
                {infoMessage && (
                  <p className="flex items-start gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs text-[#166534]">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{infoMessage}</span>
                  </p>
                )}

                <button
                  type="submit"
                  disabled={!isSupabaseAuthEnabled || submitting}
                  className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Mail className="h-4 w-4" />
                  )}
                  {submitting ? 'Sending Recovery Email...' : 'Send Password Recovery Email'}
                </button>

                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="w-full text-center text-xs font-semibold text-[#57534E] hover:text-[#1C1917]"
                >
                  Back to Owner Sign In
                </button>
              </form>
            </div>
          ) : (
            /* MODE 3: OWNER AUTHENTICATION (SIGN IN + CREATE OWNER ACCOUNT BEFORE REGISTRATION) */
            <div className="mt-5">
              {ownerStatusError && isSupabaseAuthEnabled && (
                <div
                  role="alert"
                  className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] p-3.5 text-xs text-[#9A3412]"
                >
                  <div className="flex items-start gap-2">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
                    <span>
                      Could not confirm Owner registration status ({ownerStatusError}).
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void refreshOwnerRegistrationStatus()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-md border border-[#FDBA74] bg-white px-2 py-1 text-[11px] font-semibold text-[#C2410C] hover:bg-[#FFF7ED]"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Retry
                  </button>
                </div>
              )}

              {/* Dual Auth Switcher — Shown ONLY until the first Owner account is registered */}
              {!ownerRegistered && (
                <div
                  role="tablist"
                  aria-label="Owner authentication options"
                  className="mb-5 grid grid-cols-2 gap-1.5 rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-1"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signin'}
                    onClick={() => {
                      switchMode('signin');
                      navigate('/admin/login', { replace: true });
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      mode === 'signin'
                        ? 'bg-white text-[#1C1917] shadow-xs'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    <Lock className="h-3.5 w-3.5 text-[#EA580C]" />
                    Sign In
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={mode === 'signup'}
                    onClick={() => {
                      switchMode('signup');
                      navigate('/admin/signup', { replace: true });
                    }}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                      mode === 'signup'
                        ? 'bg-white text-[#1C1917] shadow-xs'
                        : 'text-[#57534E] hover:text-[#1C1917]'
                    }`}
                  >
                    <UserPlus className="h-3.5 w-3.5 text-[#EA580C]" />
                    Create Owner Account
                  </button>
                </div>
              )}

              {/* DIRECT /admin/signup ACCESS AFTER OWNER IS ALREADY REGISTERED */}
              {showBlockedSignupNotice ? (
                <div className="space-y-4">
                  <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
                    Owner Registration Closed
                  </h1>
                  <div
                    role="alert"
                    className="flex items-start gap-2.5 rounded-xl border border-[#FDBA74] bg-[#FFF7ED] p-4 text-xs leading-relaxed text-[#9A3412]"
                  >
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
                    <p className="font-medium">{OWNER_ALREADY_REGISTERED_MESSAGE}</p>
                  </div>
                  <p className="text-xs text-[#57534E]">
                    For security, only one Owner account can be registered for{' '}
                    <strong>{restaurant.name}</strong>. Existing owner account details are never
                    displayed publicly.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      switchMode('signin');
                      navigate('/admin/login', { replace: true });
                    }}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C]"
                  >
                    <Lock className="h-4 w-4" />
                    Go to Owner Sign In
                  </button>
                </div>
              ) : mode === 'signup' && !ownerRegistered ? (
                /* OWNER SIGN UP FORM (FIRST OWNER ONLY) */
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
                    Create Owner Account
                  </h1>
                  <p className="mt-1 text-sm text-[#57534E]">
                    Register the primary Owner account for <strong>{restaurant.name}</strong>. Only
                    one Owner account can ever be registered for this restaurant.
                  </p>

                  <form onSubmit={handleSignUpSubmit} className="mt-5 space-y-4">
                    {/* Fixed Restaurant Name */}
                    <div>
                      <label
                        htmlFor="signup-restaurant-name"
                        className="block text-xs font-medium text-[#57534E]"
                      >
                        Restaurant Name (Fixed Installation)
                      </label>
                      <div className="relative mt-1.5">
                        <Building2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                        <input
                          id="signup-restaurant-name"
                          type="text"
                          value={restaurant.name}
                          readOnly
                          disabled
                          className="w-full cursor-not-allowed rounded-lg border border-[#E7E0D6] bg-[#F3EFE9] py-2.5 pr-20 pl-9 text-sm font-semibold text-[#1C1917]"
                        />
                        <span className="absolute top-1/2 right-3 -translate-y-1/2 rounded bg-white px-2 py-0.5 font-mono text-[10px] font-semibold text-[#78716C]">
                          LOCKED
                        </span>
                      </div>
                    </div>

                    {/* Full Name */}
                    <div>
                      <label
                        htmlFor="signup-full-name"
                        className="block text-xs font-medium text-[#57534E]"
                      >
                        Full Name *
                      </label>
                      <input
                        id="signup-full-name"
                        type="text"
                        required
                        minLength={2}
                        maxLength={120}
                        autoComplete="name"
                        value={signUpFullName}
                        onChange={(e) => setSignUpFullName(e.target.value)}
                        placeholder="e.g. Rajesh Kulkarni"
                        className="mt-1.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      />
                    </div>

                    {/* Owner ID (Unique Username) */}
                    <div>
                      <label
                        htmlFor="signup-owner-id"
                        className="block text-xs font-medium text-[#57534E]"
                      >
                        Owner ID (Login Username) *
                      </label>
                      <div className="relative mt-1.5">
                        <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                        <input
                          id="signup-owner-id"
                          type="text"
                          required
                          minLength={3}
                          maxLength={32}
                          autoComplete="username"
                          value={signUpOwnerId}
                          onChange={(e) =>
                            setSignUpOwnerId(e.target.value.replace(/\s+/g, ''))
                          }
                          placeholder="e.g. spicegarden_owner"
                          className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-2.5 pr-3.5 pl-9 font-mono text-sm text-[#1C1917] placeholder:font-sans placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                        />
                      </div>
                      <p className="mt-1 text-[11px] text-[#78716C]">
                        3–32 characters (letters, numbers, dots, underscores, or hyphens). You will
                        use this Owner ID to sign in.
                      </p>
                    </div>

                    {/* Email Address */}
                    <div>
                      <label
                        htmlFor="signup-email"
                        className="block text-xs font-medium text-[#57534E]"
                      >
                        Email Address *
                      </label>
                      <input
                        id="signup-email"
                        type="email"
                        required
                        autoComplete="email"
                        value={signUpEmail}
                        onChange={(e) => setSignUpEmail(e.target.value)}
                        placeholder="owner@spicegarden.in"
                        className="mt-1.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      />
                      <p className="mt-1 text-[11px] text-[#78716C]">
                        Mandatory for Supabase Auth security and password recovery. Never exposed
                        publicly.
                      </p>
                    </div>

                    {/* Password + Strength Checklist */}
                    <div>
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="signup-password"
                          className="block text-xs font-medium text-[#57534E]"
                        >
                          Password *
                        </label>
                        <button
                          type="button"
                          onClick={() => setShowSignUpPassword((v) => !v)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#78716C] hover:text-[#1C1917]"
                        >
                          {showSignUpPassword ? (
                            <>
                              <EyeOff className="h-3.5 w-3.5" /> Hide
                            </>
                          ) : (
                            <>
                              <Eye className="h-3.5 w-3.5" /> Show
                            </>
                          )}
                        </button>
                      </div>
                      <input
                        id="signup-password"
                        type={showSignUpPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={signUpPassword}
                        onChange={(e) => setSignUpPassword(e.target.value)}
                        placeholder="Create a strong password"
                        className="mt-1.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      />
                      <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 rounded-lg bg-[#FAF8F5] p-2.5 text-[11px]">
                        {[
                          { ok: signUpStrength.checks.minLength, label: '8+ characters' },
                          { ok: signUpStrength.checks.hasUppercase, label: 'Uppercase letter' },
                          { ok: signUpStrength.checks.hasLowercase, label: 'Lowercase letter' },
                          { ok: signUpStrength.checks.hasNumber, label: 'Number (0–9)' },
                          { ok: signUpStrength.checks.hasSpecial, label: 'Special symbol (!@#)' },
                        ].map((rule) => (
                          <span
                            key={rule.label}
                            className={`inline-flex items-center gap-1 ${
                              rule.ok ? 'font-medium text-[#15803D]' : 'text-[#78716C]'
                            }`}
                          >
                            <Check className={`h-3 w-3 ${rule.ok ? 'opacity-100' : 'opacity-30'}`} />
                            {rule.label}
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Confirm Password */}
                    <div>
                      <label
                        htmlFor="signup-confirm-password"
                        className="block text-xs font-medium text-[#57534E]"
                      >
                        Confirm Password *
                      </label>
                      <input
                        id="signup-confirm-password"
                        type={showSignUpPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        value={signUpConfirm}
                        onChange={(e) => setSignUpConfirm(e.target.value)}
                        placeholder="Re-enter your password"
                        className="mt-1.5 w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3.5 py-2.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                      />
                    </div>

                    {error && (
                      <div
                        role="alert"
                        className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs font-medium text-[#B91C1C]"
                      >
                        {error}
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={!isSupabaseAuthEnabled || submitting}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <UserPlus className="h-4 w-4" />
                      )}
                      {submitting ? 'Registering Owner Account...' : 'Register Owner Account'}
                    </button>
                  </form>
                </div>
              ) : (
                /* OWNER SIGN IN FORM (OWNER ID + PASSWORD) */
                <div>
                  <h1 className="font-display text-2xl font-semibold text-[#1C1917]">
                    Owner Sign In
                  </h1>
                  <p className="mt-1 text-sm text-[#57534E]">
                    Sign in with your <strong>Owner ID</strong> and password to manage{' '}
                    <strong>{restaurant.name}</strong> across authorized devices.
                  </p>

                  <div className="mt-4 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-xs text-[#166534]">
                    <div className="flex items-start gap-2.5">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                      <div>
                        <p className="font-semibold text-[#14532D]">
                          Protected Supabase Owner Authentication
                        </p>
                        <p className="mt-0.5 leading-relaxed">
                          {ownerRegistered
                            ? `An owner account is registered for ${restaurant.name}. Public signup is closed.`
                            : `No owner is registered for ${restaurant.name} yet. Select Create Owner Account to complete initial setup.`}
                        </p>
                      </div>
                    </div>
                  </div>

                  <form onSubmit={handleSignInSubmit} className="mt-5 space-y-4">
                    <div>
                      <label
                        htmlFor="signin-owner-id"
                        className="block text-xs font-medium text-[#57534E]"
                      >
                        Owner ID
                      </label>
                      <div className="relative mt-1.5">
                        <User className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#78716C]" />
                        <input
                          id="signin-owner-id"
                          type="text"
                          required
                          autoComplete="username"
                          value={signInOwnerId}
                          onChange={(e) =>
                            setSignInOwnerId(e.target.value.replace(/\s+/g, ''))
                          }
                          placeholder="Enter your Owner ID"
                          className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-2.5 pr-3.5 pl-9 font-mono text-sm text-[#1C1917] placeholder:font-sans placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="signin-password"
                          className="block text-xs font-medium text-[#57534E]"
                        >
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-semibold text-[#C2410C] hover:underline"
                        >
                          Forgot Password?
                        </button>
                      </div>
                      <div className="relative mt-1.5">
                        <input
                          id="signin-password"
                          type={showSignInPassword ? 'text' : 'password'}
                          required
                          autoComplete="current-password"
                          value={signInPassword}
                          onChange={(e) => setSignInPassword(e.target.value)}
                          placeholder="Enter your password"
                          className="w-full rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] py-2.5 pr-10 pl-3.5 text-sm text-[#1C1917] placeholder:text-[#A8A29E] focus:border-[#EA580C] focus:bg-white focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowSignInPassword((v) => !v)}
                          aria-label={showSignInPassword ? 'Hide password' : 'Show password'}
                          className="absolute top-1/2 right-3 -translate-y-1/2 text-[#78716C] hover:text-[#1C1917]"
                        >
                          {showSignInPassword ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {error && (
                      <div
                        role="alert"
                        className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs font-medium text-[#B91C1C]"
                      >
                        {error}
                      </div>
                    )}
                    {infoMessage && (
                      <p className="flex items-start gap-2 rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] p-3 text-xs text-[#166534]">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{infoMessage}</span>
                      </p>
                    )}

                    <button
                      type="submit"
                      disabled={!isSupabaseAuthEnabled || submitting}
                      className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#EA580C] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {submitting ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Lock className="h-4 w-4" />
                      )}
                      {submitting ? 'Signing In...' : 'Sign In'}
                    </button>

                    {!ownerRegistered && (
                      <p className="text-center text-xs text-[#57534E]">
                        First time setting up {restaurant.name}?{' '}
                        <Link
                          to="/admin/signup"
                          onClick={() => switchMode('signup')}
                          className="font-semibold text-[#C2410C] hover:underline"
                        >
                          Create Owner Account
                        </Link>
                      </p>
                    )}
                  </form>
                </div>
              )}

              {/* Preserved Kitchen & Counter PIN Terminal Links */}
              <div className="mt-6 flex flex-wrap items-center justify-center gap-4 border-t border-[#F3EFE9] pt-4 text-xs text-[#78716C]">
                <Link to="/kitchen" className="font-semibold text-[#57534E] hover:text-[#EA580C]">
                  Kitchen Display Login →
                </Link>
                <span aria-hidden="true">·</span>
                <Link to="/counter" className="font-semibold text-[#57534E] hover:text-[#EA580C]">
                  Counter POS Login →
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-[#78716C]">
        Powered by Intrahelp · Intrahelp Dine Restaurant OS
      </p>
    </div>
  );
};
