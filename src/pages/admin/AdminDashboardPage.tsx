import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  BellRing,
  ChefHat,
  ClipboardList,
  CreditCard,
  ExternalLink,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  Loader2,
  LogOut,
  Menu,
  Monitor,
  QrCode,
  Receipt,
  Rocket,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Users,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { useDineStore, useRealtimeScope } from '../../context/DineStoreContext';
import { ConnectionStatusBadge } from '../../components/ConnectionStatusBadge';
import { AdminTab } from './adminTypes';
import { AdminLoginView } from './AdminLoginView';
import { OverviewSection } from './OverviewSection';
import { OrdersManagementSection } from './OrdersManagementSection';
import { PaymentsSection } from './PaymentsSection';
import { MenuManagementSection } from './MenuManagementSection';
import { CategoryManagementSection } from './CategoryManagementSection';
import { QrManagementSection } from './QrManagementSection';
import { RestaurantSettingsSection } from './RestaurantSettingsSection';
import { KitchenManagementSection } from './KitchenManagementSection';
import { CounterManagementSection } from './CounterManagementSection';
import { StaffAccessManagementSection } from './StaffAccessManagementSection';
import { StaffManagementSection } from './StaffManagementSection';
import { BillsSection } from './BillsSection';
import { WaiterRequestsSection } from './WaiterRequestsSection';
import { SalesReportsSection } from './SalesReportsSection';
import { OnboardingWizardSection } from './OnboardingWizardSection';
import { ConfirmDialog } from '../../components/ConfirmDialog';

interface AdminDashboardPageProps {
  initialAuthMode?: 'signin' | 'signup' | 'reset';
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  initialAuthMode = 'signin',
}) => {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    restaurant,
    orders,
    bills,
    waiterCalls,
    staffCredentials,
    adminSession,
    ownerAuthReady,
    passwordRecoveryMode,
    isSupabaseMode,
    isSupabaseAuthEnabled,
    dataSourceMode,
    dbConnectionWarning,
    refreshStaffCredentials,
    signOutOwner,
    resetDemoData,
  } = useDineStore();

  const [activeTab, setActiveTab] = useState<AdminTab>(() => {
    const params = new URLSearchParams(location.search);
    return params.get('setup') === 'pins' ? 'staff-access' : 'overview';
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [resetDialogOpen, setResetDialogOpen] = useState(false);

  useRealtimeScope('admin_owner');

  useEffect(() => {
    document.title = adminSession
      ? `${restaurant.name} Owner OS — Intrahelp Dine`
      : `${restaurant.name} Owner Authentication — Intrahelp Dine`;
  }, [adminSession, restaurant.name]);

  // If URL requests initial PIN setup right after Owner signup, open Staff Access tab
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get('setup') === 'pins') {
      setActiveTab('staff-access');
    }
  }, [location.search]);

  // Refresh Kitchen & Counter PIN status as soon as the Owner signs in
  useEffect(() => {
    if (adminSession && isSupabaseAuthEnabled) {
      void refreshStaffCredentials();
    }
  }, [adminSession?.authUserId, isSupabaseAuthEnabled, refreshStaffCredentials]);

  useEffect(() => {
    if (
      adminSession &&
      !passwordRecoveryMode &&
      initialAuthMode !== 'reset' &&
      location.pathname !== '/admin'
    ) {
      navigate('/admin', { replace: true });
    }
  }, [adminSession, passwordRecoveryMode, initialAuthMode, location.pathname, navigate]);

  // Dedicated password-reset route always shows AdminLoginView in reset mode
  if (initialAuthMode === 'reset' || passwordRecoveryMode) {
    return <AdminLoginView initialMode="reset" />;
  }

  // Wait for initial Supabase Auth restore so page refresh stays authenticated seamlessly
  if (!ownerAuthReady) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAF8F5] px-4 text-[#1C1917]">
        <Loader2 className="h-7 w-7 animate-spin text-[#EA580C]" />
        <p className="mt-3 text-xs font-medium text-[#57534E]">
          Restoring {restaurant.name} Owner session...
        </p>
      </div>
    );
  }

  if (!adminSession) {
    return <AdminLoginView initialMode={initialAuthMode} />;
  }

  const kitchenConfigured = Boolean(
    staffCredentials.find((c) => c.role === 'KITCHEN')?.configured
  );
  const counterConfigured = Boolean(
    staffCredentials.find((c) => c.role === 'COUNTER')?.configured
  );
  const needsStaffPinSetup =
    isSupabaseAuthEnabled && (!kitchenConfigured || !counterConfigured);

  const newOrderCount = orders.filter((o) => o.orderStatus === 'NEW').length;
  const openBillsCount = bills.filter((b) => b.status !== 'closed' && b.status !== 'voided').length;
  const activeWaiterCallsCount = waiterCalls.filter((c) => c.status !== 'resolved').length;

  const navItems: {
    id: AdminTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'orders', label: 'Live Orders', icon: ClipboardList, badge: newOrderCount },
    { id: 'bills', label: 'Table Bills', icon: Receipt, badge: openBillsCount },
    { id: 'waiter', label: 'Table Requests', icon: BellRing, badge: activeWaiterCallsCount },
    { id: 'menu', label: 'Menu Management', icon: UtensilsCrossed },
    { id: 'categories', label: 'Categories', icon: FolderKanban },
    { id: 'qr', label: 'Tables & QR', icon: QrCode },
    { id: 'staff-access', label: 'Staff Access', icon: KeyRound },
    { id: 'kitchen', label: 'Kitchen Stations', icon: ChefHat },
    { id: 'counter', label: 'Counter Settings', icon: Monitor },
    { id: 'staff', label: 'Staff & Audit Logs', icon: Users },
    { id: 'payments', label: 'Payments Ledger', icon: CreditCard },
    { id: 'reports', label: 'Sales Reports', icon: BarChart3 },
    { id: 'settings', label: 'Restaurant Settings', icon: Settings },
    { id: 'onboarding', label: 'Setup Guide', icon: Rocket },
  ];

  const renderSidebarContent = () => (
    <div className="flex h-full flex-col">
      {/* Brand Block — Single Restaurant (Spice Garden) */}
      <div className="border-b border-[#E7E0D6] px-5 py-4">
        <Link to="/" className="font-display text-lg font-bold tracking-tight text-[#1C1917]">
          {restaurant.name}
        </Link>
        <p className="mt-0.5 text-[11px] font-medium text-[#78716C]">
          Intrahelp Dine · Restaurant OS
        </p>
      </div>

      {/* Signed-in Owner Banner */}
      <div className="border-b border-[#E7E0D6] px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1C1917]">
            <ShieldCheck className="h-4 w-4 shrink-0 text-[#EA580C]" />
            <span>Owner Access</span>
          </div>
          <span className="font-mono text-[10px] font-semibold text-[#78716C]">
            {isSupabaseMode ? 'LIVE' : 'LOCAL'}
          </span>
        </div>
        <p className="mt-1 truncate text-xs font-medium text-[#1C1917]">{adminSession.displayName}</p>
        {adminSession.ownerId && (
          <p className="truncate font-mono text-[11px] font-semibold text-[#C2410C]">
            @{adminSession.ownerId}
          </p>
        )}
        <p className="truncate font-mono text-[11px] text-[#78716C]">{adminSession.email}</p>
      </div>

      {/* Owner Sidebar Navigation */}
      <nav aria-label="Dashboard navigation" className="flex-1 space-y-0.5 overflow-y-auto px-3 py-3">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveTab(item.id);
                setMobileNavOpen(false);
              }}
              className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-[#FFF7ED] font-semibold text-[#C2410C]'
                  : 'text-[#57534E] hover:bg-[#FAF8F5] hover:text-[#1C1917]'
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#EA580C]' : 'text-[#78716C]'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.badge !== undefined && item.badge > 0 && (
                <span className="rounded-md bg-[#EA580C] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white tabular-nums">
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}

        {/* Live Role Interfaces (3 Roles + Guest Menu) */}
        <div className="mt-3 space-y-1 border-t border-[#F3EFE9] pt-3">
          <p className="px-3 text-[10px] font-semibold tracking-wider text-[#78716C] uppercase">
            Live Terminals
          </p>
          <Link
            to="/kitchen"
            className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs font-medium text-[#57534E] hover:bg-[#FAF8F5] hover:text-[#1C1917]"
          >
            <span>Kitchen Display (KDS)</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
          <Link
            to="/counter"
            className="flex items-center justify-between rounded-lg px-3 py-1.5 text-xs font-medium text-[#57534E] hover:bg-[#FAF8F5] hover:text-[#1C1917]"
          >
            <span>Counter POS</span>
            <ExternalLink className="h-3 w-3" />
          </Link>
          <Link
            to="/r/spice-garden?table=T01"
            className="flex items-center justify-between rounded-lg border border-[#E7E0D6] bg-[#FAF8F5] px-3 py-2 text-xs font-semibold text-[#1C1917] hover:border-[#EA580C] hover:bg-[#FFF7ED] hover:text-[#9A3412]"
          >
            <span>Guest Digital Menu</span>
            <ExternalLink className="h-3.5 w-3.5" />
          </Link>
        </div>
      </nav>

      {/* Bottom Utility Actions */}
      <div className="space-y-1 border-t border-[#E7E0D6] p-3">
        {!isSupabaseMode && (
          <button
            type="button"
            onClick={() => setResetDialogOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#57534E] transition-colors hover:bg-[#FAF8F5] hover:text-[#1C1917]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset Local Preview Data
          </button>
        )}
        <button
          type="button"
          onClick={signOutOwner}
          className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-xs font-medium text-[#57534E] transition-colors hover:bg-[#FEF2F2] hover:text-[#DC2626]"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign Out
        </button>
      </div>
    </div>
  );

  const activeNavLabel = navItems.find((n) => n.id === activeTab)?.label || 'Overview';

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside className="no-print hidden w-64 shrink-0 border-r border-[#E7E0D6] bg-white lg:block">
          <div className="sticky top-0 h-screen">{renderSidebarContent()}</div>
        </aside>

        {/* Mobile Drawer Sidebar */}
        {mobileNavOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <div className="w-72 border-r border-[#E7E0D6] bg-white shadow-2xl">
              <div className="flex items-center justify-end border-b border-[#F3EFE9] px-3 py-2">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-1.5 text-[#57534E] hover:bg-[#FAF8F5]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="h-[calc(100vh-48px)]">{renderSidebarContent()}</div>
            </div>
            <div
              className="flex-1 bg-[#1C1917]/40 backdrop-blur-[1px]"
              onClick={() => setMobileNavOpen(false)}
              aria-hidden="true"
            />
          </div>
        )}

        {/* Main Workspace Canvas */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-[#E7E0D6] bg-white/95 px-4 backdrop-blur-sm sm:h-16 sm:px-8">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-lg p-2 text-[#57534E] hover:bg-[#FAF8F5] lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2 truncate text-sm">
                <span className="font-semibold text-[#1C1917]">{restaurant.name}</span>
                <span className="text-[#A8A29E]" aria-hidden="true">
                  /
                </span>
                <span className="truncate text-[#57534E]">{activeNavLabel}</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <div className="hidden md:block">
                <ConnectionStatusBadge showRefresh />
              </div>
              <Link
                to="/kitchen"
                className="hidden items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-[#FAF8F5] sm:inline-flex whitespace-nowrap"
              >
                <ChefHat className="h-3.5 w-3.5 text-[#EA580C]" />
                KDS
              </Link>
              <Link
                to="/counter"
                className="hidden items-center gap-1.5 rounded-lg border border-[#E7E0D6] bg-white px-3 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-[#FAF8F5] sm:inline-flex whitespace-nowrap"
              >
                <Monitor className="h-3.5 w-3.5 text-[#15803D]" />
                Counter
              </Link>
              <Link
                to="/r/spice-garden?table=T01"
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap shrink-0"
              >
                Guest Menu
                <ExternalLink className="h-3.5 w-3.5" />
              </Link>
            </div>
          </header>

          {dataSourceMode === 'demo' && dbConnectionWarning && (
            <div className="no-print border-b border-[#FDBA74] bg-[#FFF7ED] px-4 py-2 text-xs text-[#9A3412] sm:px-8">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>LOCAL MODE:</strong> {dbConnectionWarning}
                </span>
                <span className="font-mono text-[11px] font-semibold">Single-Browser Fallback</span>
              </div>
            </div>
          )}

          {needsStaffPinSetup && activeTab !== 'staff-access' && (
            <div className="no-print border-b border-[#FDBA74] bg-[#FFFBEB] px-4 py-3 text-xs text-[#92400E] sm:px-8">
              <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
                  <span>
                    <strong>Staff Access Setup Incomplete:</strong>{' '}
                    {!kitchenConfigured && !counterConfigured
                      ? 'Set separate 6-digit PINs for Kitchen (/kitchen) and Counter (/counter) before staff can sign in.'
                      : !kitchenConfigured
                        ? 'Kitchen PIN is not configured yet. Set a 6-digit Kitchen PIN before opening /kitchen.'
                        : 'Counter PIN is not configured yet. Set a 6-digit Counter PIN before opening /counter.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('staff-access')}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-[#EA580C] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-[#C2410C]"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  Configure Staff PINs
                </button>
              </div>
            </div>
          )}

          <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-8 sm:py-8">
            {activeTab === 'overview' && (
              <OverviewSection onNavigateTab={(tab) => setActiveTab(tab)} />
            )}
            {activeTab === 'orders' && <OrdersManagementSection />}
            {activeTab === 'bills' && <BillsSection />}
            {activeTab === 'waiter' && <WaiterRequestsSection />}
            {activeTab === 'menu' && <MenuManagementSection />}
            {activeTab === 'qr' && <QrManagementSection />}
            {activeTab === 'categories' && <CategoryManagementSection />}
            {activeTab === 'staff-access' && <StaffAccessManagementSection />}
            {activeTab === 'kitchen' && (
              <KitchenManagementSection onNavigateTab={(tab) => setActiveTab(tab)} />
            )}
            {activeTab === 'counter' && (
              <CounterManagementSection onNavigateTab={(tab) => setActiveTab(tab)} />
            )}
            {activeTab === 'staff' && (
              <StaffManagementSection onNavigateTab={(tab) => setActiveTab(tab)} />
            )}
            {activeTab === 'payments' && <PaymentsSection />}
            {activeTab === 'reports' && <SalesReportsSection />}
            {activeTab === 'settings' && <RestaurantSettingsSection />}
            {activeTab === 'onboarding' && (
              <OnboardingWizardSection onNavigateTab={(tab) => setActiveTab(tab)} />
            )}
          </main>
        </div>
      </div>

      <ConfirmDialog
        open={resetDialogOpen}
        title="Reset Spice Garden local preview data?"
        description="This will restore the original Spice Garden 27-dish menu, default kitchen stations, and tables, and clear local preview orders, bills, and payments."
        confirmLabel="Restore Local Preview"
        destructive
        onCancel={() => setResetDialogOpen(false)}
        onConfirm={() => {
          resetDemoData();
          setResetDialogOpen(false);
        }}
      />
    </div>
  );
};
