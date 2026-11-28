import React, { useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  ChefHat,
  ClipboardCheck,
  LayoutDashboard,
  Monitor,
  QrCode,
  Receipt,
  ShieldCheck,
  Store,
  Users,
} from 'lucide-react';
import { useDineStore } from '../context/DineStoreContext';
import { DishVisual } from '../components/FoodArtwork';

const COMMERCIAL_PLANS = [
  {
    name: 'Starter',
    setupFee: '₹7,999',
    subtitle: 'One-time setup · Single outlet digital menu & QR ordering',
    features: [
      'Custom restaurant digital menu & authentic food photography',
      'Individual table QR standees (PNG & print sheet)',
      'Direct Pay-at-Counter & WhatsApp customer checkout',
      'Owner dashboard & instant dish stock toggles',
    ],
    featured: false,
  },
  {
    name: 'Growth',
    setupFee: '₹14,999',
    subtitle: 'One-time setup · Full QR Ordering + Kitchen & Counter OS',
    features: [
      'Everything in Starter plus Kitchen Display System (KDS)',
      'Multi-station routing (Main Kitchen, Tandoor, Beverages)',
      'Counter POS billing, GST, Cash/UPI/Card split payments & table sessions',
      'Live order tracking, assistance alerts & CSV sales reports',
    ],
    featured: true,
  },
  {
    name: 'Premium',
    setupFee: '₹24,999',
    subtitle: 'One-time setup · Custom domain, onboarding & staff training',
    features: [
      'Everything in Growth with dedicated onboarding setup',
      'Custom domain deployment & branded table tent artwork',
      'Owner-managed Kitchen & Counter PIN access & audit logs',
      'Priority launch support & multi-device Supabase sync',
    ],
    featured: false,
  },
];

export const LandingPage: React.FC = () => {
  const { restaurant, categories, menuItems, orders, kitchenStations, tables } = useDineStore();

  useEffect(() => {
    document.title = 'Intrahelp Dine — Spice Garden Restaurant Operating System';
  }, []);

  const activeDishes = menuItems.filter((m) => m.available).length;

  return (
    <div className="min-h-screen bg-[#FAF8F5] text-[#1C1917]">
      <header className="sticky top-0 z-30 border-b border-[#E7E0D6] bg-[#FAF8F5]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-5 py-4 sm:px-8">
          <Link
            to="/"
            className="font-display text-xl font-bold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0"
          >
            Intrahelp Dine
          </Link>

          <nav
            aria-label="Primary navigation"
            className="hidden items-center gap-6 text-sm font-medium text-[#57534E] md:flex"
          >
            <a
              href="#interfaces"
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              OS Modules
            </a>
            <a
              href="#pricing"
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Pricing
            </a>
            <Link
              to="/track"
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Track Order
            </Link>
            <Link
              to="/admin"
              className="transition-colors hover:text-[#1C1917] whitespace-nowrap shrink-0"
            >
              Owner Console
            </Link>
          </nav>

          <div className="flex items-center shrink-0">
            <Link
              to="/r/spice-garden?table=T01"
              className="rounded-lg bg-[#EA580C] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap shrink-0"
            >
              Open Table T01 Menu
            </Link>
          </div>
        </div>
      </header>

      <main>
        {/* Split Editorial Hero */}
        <section className="mx-auto max-w-6xl px-5 pt-12 pb-16 sm:px-8 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 items-stretch gap-10 lg:grid-cols-12">
            <div className="flex flex-col justify-center lg:col-span-6">
              <p className="text-xs font-semibold tracking-wide text-[#C2410C]">
                INTRAHELP DINE · COMPLETE RESTAURANT OPERATING SYSTEM
              </p>

              <h1
                className="mt-3 font-display text-4xl font-semibold leading-[1.12] tracking-tight text-[#1C1917] sm:text-5xl"
                style={{ textWrap: 'balance' }}
              >
                Your Restaurant. Digitally Connected.
              </h1>

              <p className="mt-5 max-w-xl text-base leading-relaxed text-[#57534E]">
                Experience the end-to-end connected restaurant workflow for{' '}
                <strong className="font-semibold text-[#1C1917]">{restaurant.name}</strong> — table
                QR digital menu, Pay-at-Counter ordering, live Kitchen Display System (KDS), Counter
                POS billing, and Owner operations.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  to="/r/spice-garden?table=T01"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#EA580C] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#C2410C] whitespace-nowrap"
                >
                  Open Guest Menu (T01)
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/admin"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E7E0D6] bg-white px-5 py-3 text-sm font-semibold text-[#1C1917] transition-colors hover:border-[#D6CBC0] hover:bg-[#F3EFE9]/60 whitespace-nowrap"
                >
                  <LayoutDashboard className="h-4 w-4 text-[#EA580C]" />
                  Owner Console
                </Link>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#E7E0D6] pt-6 text-xs text-[#57534E]">
                <span>Scan QR &amp; Pay at Counter</span>
                <span aria-hidden="true">·</span>
                <span>Multi-Station Kitchen KDS</span>
                <span aria-hidden="true">·</span>
                <span>Counter POS Billing</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="relative h-full min-h-[300px] overflow-hidden rounded-2xl border border-[#E7E0D6] bg-[#2B1A12]">
                <DishVisual
                  imageUrl={restaurant.coverImage}
                  artworkKey={restaurant.coverArtwork}
                  alt="Spice Garden digital dining presentation"
                  className="h-full w-full"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#1C1917]/85 via-[#1C1917]/25 to-transparent" />
                <div className="absolute right-5 bottom-5 left-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
                  <div className="text-white">
                    <p className="text-xs font-medium text-[#FDBA74]">{restaurant.type}</p>
                    <p className="mt-0.5 font-display text-2xl font-semibold">
                      {restaurant.name}, Pune
                    </p>
                    <p className="mt-1 text-xs text-white/80 tabular-nums">
                      {menuItems.length} dishes ({activeDishes} available) · {categories.length}{' '}
                      categories · {kitchenStations.length} KDS stations · {tables.length} tables
                    </p>
                  </div>
                  <Link
                    to="/r/spice-garden"
                    className="inline-flex items-center gap-1.5 self-start rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-[#1C1917] transition-colors hover:bg-[#FAF8F5] sm:self-auto whitespace-nowrap shrink-0"
                  >
                    Launch Menu
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Connected Restaurant OS Interfaces (Public Customer + Strictly 3 Staff Roles) */}
        <section id="interfaces" className="border-t border-[#E7E0D6] bg-white py-16">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <p className="text-xs font-semibold tracking-wide text-[#C2410C]">
                  CONNECTED WORKFLOW INTERFACES · SPICE GARDEN
                </p>
                <h2 className="mt-1.5 font-display text-2xl font-semibold text-[#1C1917] sm:text-3xl">
                  Launch Any Live Restaurant Screen
                </h2>
              </div>
              <p className="text-xs text-[#57534E]">
                Three staff roles (Owner, Kitchen, Counter) + instant public guest menu &amp;
                tracker.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <Link
                to="/r/spice-garden?table=T01"
                className="group flex flex-col justify-between rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-5 transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <QrCode className="h-5 w-5 text-[#EA580C]" />
                    <span className="font-mono text-[11px] font-semibold text-[#78716C]">
                      /r/spice-garden
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-[#1C1917]">
                    Guest Digital Menu &amp; Table Bill
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
                    Auto-detected Table T01 session, Pay-at-Counter &amp; WhatsApp ordering,
                    assistance requests, and consolidated table bill view.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#C2410C]">
                  Open Table T01 Menu <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </Link>

              <Link
                to="/track"
                className="group flex flex-col justify-between rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-5 transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <ClipboardCheck className="h-5 w-5 text-[#EA580C]" />
                    <span className="font-mono text-[11px] font-semibold text-[#78716C]">
                      /track
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-[#1C1917]">
                    Live Customer Order Tracker
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
                    Real-time 5-stage progress tracker from NEW → ACCEPTED → PREPARING → READY →
                    SERVED with per-station kitchen updates.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center justify-between text-xs font-semibold text-[#C2410C]">
                  <span>Track an Order</span>
                  <span className="font-mono text-[11px] text-[#78716C]">
                    {orders.length} active record{orders.length === 1 ? '' : 's'}
                  </span>
                </span>
              </Link>

              <Link
                to="/kitchen"
                className="group flex flex-col justify-between rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-5 transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <ChefHat className="h-5 w-5 text-[#EA580C]" />
                    <span className="font-mono text-[11px] font-semibold text-[#78716C]">
                      /kitchen
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-[#1C1917]">
                    Kitchen Display System (KDS)
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
                    Dark high-contrast tablet screen with station routing, prep timers, audio
                    alerts, Wake Lock, and Out-of-Stock toggles.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center justify-between text-xs font-semibold text-[#C2410C]">
                  <span>Launch KDS</span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#78716C]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Owner-Managed PIN
                  </span>
                </span>
              </Link>

              <Link
                to="/counter"
                className="group flex flex-col justify-between rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-5 transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED]"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <Monitor className="h-5 w-5 text-[#15803D]" />
                    <span className="font-mono text-[11px] font-semibold text-[#78716C]">
                      /counter
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-[#1C1917]">
                    Counter &amp; Billing POS Screen
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
                    Serve ready orders, view table-wise bills, record confirmed Cash / UPI / Card
                    partial or full payments, and close table sessions.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center justify-between text-xs font-semibold text-[#C2410C]">
                  <span>Launch Counter POS</span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-[#78716C]">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Owner-Managed PIN
                  </span>
                </span>
              </Link>

              <Link
                to="/admin"
                className="group flex flex-col justify-between rounded-xl border border-[#E7E0D6] bg-[#FAF8F5] p-5 transition-colors hover:border-[#EA580C] hover:bg-[#FFF7ED] sm:col-span-2 lg:col-span-2"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <LayoutDashboard className="h-5 w-5 text-[#1C1917]" />
                    <span className="font-mono text-[11px] font-semibold text-[#78716C]">
                      /admin
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-semibold text-[#1C1917]">
                    Owner Operations Console
                  </h3>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#57534E]">
                    Full authorized restaurant management suite protected by Supabase Auth: Menu &amp;
                    Stations, Tables &amp; QR Codes, Bills &amp; Counter Payments, Staff Access
                    Management (Kitchen &amp; Counter PINs), Audit Logs, and Real Revenue Reports.
                  </p>
                </div>
                <span className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-[#C2410C]">
                  Sign In as Owner <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </Link>
            </div>
          </div>
        </section>

        {/* Commercial Pricing for Indian Restaurants */}
        <section id="pricing" className="border-t border-[#E7E0D6] bg-[#FAF8F5] py-16">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold tracking-wide text-[#C2410C]">
                INTRAHELP DINE COMMERCIAL PLANS (INDIA)
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-semibold text-[#1C1917] sm:text-3xl">
                Transparent Setup &amp; Support Pricing
              </h2>
              <p className="mt-2 text-sm text-[#57534E]">
                Built for independent restaurants, cafés, and dining rooms across India — zero
                per-order commissions.
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
              {COMMERCIAL_PLANS.map((plan) => (
                <div
                  key={plan.name}
                  className={`flex flex-col justify-between rounded-2xl border p-6 ${
                    plan.featured ? 'border-[#EA580C] bg-white' : 'border-[#E7E0D6] bg-white'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="font-display text-xl font-semibold text-[#1C1917]">
                        {plan.name}
                      </h3>
                      {plan.featured && (
                        <span className="rounded-md bg-[#FFF7ED] px-2.5 py-0.5 text-[11px] font-semibold text-[#C2410C]">
                          Most Popular
                        </span>
                      )}
                    </div>
                    <p className="mt-3 font-mono text-3xl font-bold text-[#1C1917] tabular-nums">
                      {plan.setupFee}
                    </p>
                    <p className="mt-1 text-xs text-[#57534E]">{plan.subtitle}</p>

                    <ul className="mt-5 space-y-2.5 border-t border-[#F3EFE9] pt-5 text-xs text-[#1C1917]">
                      {plan.features.map((feat) => (
                        <li key={feat} className="flex items-start gap-2">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#15803D]" />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <Link
                    to="/admin"
                    className={`mt-6 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-xs font-semibold transition-colors ${
                      plan.featured
                        ? 'bg-[#EA580C] text-white hover:bg-[#C2410C]'
                        : 'border border-[#E7E0D6] bg-[#FAF8F5] text-[#1C1917] hover:bg-[#F3EFE9]'
                    }`}
                  >
                    Explore Live System
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              ))}
            </div>

            <div className="mt-6 grid grid-cols-1 gap-4 rounded-xl border border-[#E7E0D6] bg-white p-5 sm:grid-cols-2">
              <div className="flex items-start gap-3">
                <Receipt className="mt-0.5 h-4 w-4 shrink-0 text-[#EA580C]" />
                <div>
                  <p className="text-sm font-semibold text-[#1C1917]">
                    Standard Support —{' '}
                    <span className="font-mono text-[#C2410C] tabular-nums">₹2,000 / month</span>
                  </p>
                  <p className="mt-0.5 text-xs text-[#57534E]">
                    Cloud hosting, menu updates assistance, QR re-exports, and business-hours
                    WhatsApp support.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Users className="mt-0.5 h-4 w-4 shrink-0 text-[#15803D]" />
                <div>
                  <p className="text-sm font-semibold text-[#1C1917]">
                    Premium Support —{' '}
                    <span className="font-mono text-[#15803D] tabular-nums">₹5,000 / month</span>
                  </p>
                  <p className="mt-0.5 text-xs text-[#57534E]">
                    Priority dining-hours support, staff onboarding refreshes, monthly reporting
                    setup, and feature upgrades.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E7E0D6] bg-white py-10">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-4 px-5 text-sm text-[#57534E] sm:flex-row sm:items-center sm:px-8">
          <div>
            <p className="font-display text-base font-semibold text-[#1C1917]">INTRAHELP DINE</p>
            <p className="mt-0.5 text-xs text-[#78716C]">
              Developed and powered by INTRAHELP · Commercial Restaurant OS for Spice Garden, Pune
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-medium">
            <Link to="/r/spice-garden?table=T01" className="hover:text-[#1C1917]">
              Guest Menu
            </Link>
            <Link to="/kitchen" className="hover:text-[#1C1917]">
              Kitchen KDS
            </Link>
            <Link to="/counter" className="hover:text-[#1C1917]">
              Counter POS
            </Link>
            <Link
              to="/admin"
              className="inline-flex items-center gap-1 text-[#C2410C] hover:text-[#9A3412]"
            >
              <Store className="h-3.5 w-3.5" />
              Owner Console
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
