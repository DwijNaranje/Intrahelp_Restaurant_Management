import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Circle,
  ExternalLink,
  Rocket,
} from 'lucide-react';
import { useDineStore } from '../../context/DineStoreContext';
import { AdminTab } from './adminTypes';

interface OnboardingWizardSectionProps {
  onNavigateTab: (tab: AdminTab) => void;
}

interface OnboardingStepDefinition {
  id: string;
  stepNumber: string;
  title: string;
  description: string;
  actionLabel: string;
  targetTab?: AdminTab;
  externalRoute?: string;
}

export const ONBOARDING_STEPS: OnboardingStepDefinition[] = [
  {
    id: 'restaurant_details',
    stepNumber: '01',
    title: 'Verify Restaurant Profile, GST & Pay-at-Counter Rules',
    description:
      'Review Spice Garden address, opening hours, WhatsApp number, 5% GST, table session join policy, and Pay-at-Counter billing settings.',
    actionLabel: 'Open Restaurant Settings',
    targetTab: 'settings',
  },
  {
    id: 'menu_photos',
    stepNumber: '02',
    title: 'Review Menu Dishes, Prices & Kitchen Station Mapping',
    description:
      'Verify all 27 dishes, INR prices, authentic food photos, availability toggles, and each dish’s kitchen station routing.',
    actionLabel: 'Review Menu Management',
    targetTab: 'menu',
  },
  {
    id: 'tables_qr',
    stepNumber: '03',
    title: 'Configure Dining Tables & Print Table QR Standees',
    description:
      'Add or edit your dining tables (T01–T08), verify live QR destination URLs, and export PNG cards or print the full table QR sheet.',
    actionLabel: 'Open Tables & QR',
    targetTab: 'qr',
  },
  {
    id: 'kitchen_setup',
    stepNumber: '04',
    title: 'Configure Kitchen & Counter 6-Digit Access PINs',
    description:
      'Set server-hashed 6-digit PINs for /kitchen and /counter inside Staff Access Management. PINs are never hardcoded or displayed after saving.',
    actionLabel: 'Open Staff Access',
    targetTab: 'staff-access',
  },
  {
    id: 'counter_setup',
    stepNumber: '05',
    title: 'Review Kitchen Stations & Counter POS Settings',
    description:
      'Confirm your 5 kitchen stations (Main Kitchen, Tandoor, Chinese, Beverages, Desserts) along with Counter billing alerts and undo window.',
    actionLabel: 'Open Counter Management',
    targetTab: 'counter',
  },
  {
    id: 'test_order',
    stepNumber: '06',
    title: 'Place a Live Pay-at-Counter Test Order',
    description:
      'Open Table T01 digital menu, place an order, advance it on /kitchen (NEW → ACCEPTED → PREPARING → READY), mark SERVED on /counter, record Cash/UPI/Card payment, and close the table session.',
    actionLabel: 'Launch Table T01 Menu',
    externalRoute: '/r/spice-garden?table=T01',
  },
];

export const OnboardingWizardSection: React.FC<OnboardingWizardSectionProps> = ({
  onNavigateTab,
}) => {
  const { restaurant, onboarding, toggleOnboardingStep } = useDineStore();

  const completedCount = ONBOARDING_STEPS.filter((s) =>
    onboarding.completedStepIds.includes(s.id)
  ).length;
  const percent = Math.round((completedCount / ONBOARDING_STEPS.length) * 100);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wide text-[#C2410C]">
            INTRAHELP DINE · OWNER SETUP GUIDE
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-[#1C1917]">
            {restaurant.name} Onboarding Checklist
          </h1>
          <p className="mt-1 text-sm text-[#57534E]">
            Complete these 6 guided steps to launch your QR ordering, Kitchen Display (KDS), and
            Counter POS Pay-at-Counter workflow. Progress saves automatically.
          </p>
        </div>

        <div className="rounded-xl border border-[#E7E0D6] bg-white px-4 py-2.5 text-right">
          <p className="text-[11px] font-medium text-[#78716C]">Setup Progress</p>
          <p className="font-mono text-lg font-bold text-[#1C1917] tabular-nums">
            {completedCount} / {ONBOARDING_STEPS.length}{' '}
            <span className="text-xs font-semibold text-[#EA580C]">({percent}%)</span>
          </p>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="rounded-xl border border-[#E7E0D6] bg-white p-5">
        <div className="flex items-center justify-between text-xs font-semibold text-[#1C1917]">
          <span className="inline-flex items-center gap-2">
            <Rocket className="h-4 w-4 text-[#EA580C]" />
            {completedCount === ONBOARDING_STEPS.length
              ? 'All onboarding steps completed — Spice Garden is ready for live service!'
              : `${ONBOARDING_STEPS.length - completedCount} step${ONBOARDING_STEPS.length - completedCount === 1 ? '' : 's'} remaining`}
          </span>
          <span className="font-mono text-[#78716C] tabular-nums">{percent}%</span>
        </div>
        <div className="mt-3 h-2.5 w-full overflow-hidden rounded-full bg-[#F3EFE9]">
          <div
            className="h-full rounded-full bg-[#EA580C] transition-all duration-300"
            style={{ width: `${percent}%` }}
          />
        </div>
      </div>

      {/* 6 Step Cards */}
      <div className="space-y-3">
        {ONBOARDING_STEPS.map((step) => {
          const isDone = onboarding.completedStepIds.includes(step.id);
          return (
            <div
              key={step.id}
              className={`flex flex-col justify-between gap-4 rounded-xl border p-5 transition-colors sm:flex-row sm:items-center ${
                isDone
                  ? 'border-[#BBF7D0] bg-[#F0FDF4]/50'
                  : 'border-[#E7E0D6] bg-white hover:border-[#D6CBC0]'
              }`}
            >
              <div className="flex items-start gap-3.5">
                <button
                  type="button"
                  onClick={() => toggleOnboardingStep(step.id)}
                  aria-label={`Mark step ${step.stepNumber} as ${isDone ? 'incomplete' : 'complete'}`}
                  className="mt-0.5 shrink-0 text-[#EA580C] transition-transform hover:scale-105"
                >
                  {isDone ? (
                    <CheckCircle2 className="h-5 w-5 text-[#15803D]" />
                  ) : (
                    <Circle className="h-5 w-5 text-[#A8A29E]" />
                  )}
                </button>
                <div>
                  <p className="font-mono text-[11px] font-semibold text-[#C2410C]">
                    STEP {step.stepNumber}
                  </p>
                  <h2
                    className={`mt-0.5 text-base font-semibold ${
                      isDone ? 'text-[#166534] line-through' : 'text-[#1C1917]'
                    }`}
                  >
                    {step.title}
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-[#57534E]">{step.description}</p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2 sm:pl-4">
                <button
                  type="button"
                  onClick={() => toggleOnboardingStep(step.id)}
                  className="rounded-lg border border-[#E7E0D6] bg-white px-3 py-2 text-xs font-medium text-[#57534E] hover:bg-[#FAF8F5] hover:text-[#1C1917] whitespace-nowrap"
                >
                  {isDone ? 'Mark Undone' : 'Mark Done'}
                </button>

                {step.targetTab ? (
                  <button
                    type="button"
                    onClick={() => onNavigateTab(step.targetTab!)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#EA580C] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#C2410C] whitespace-nowrap"
                  >
                    {step.actionLabel}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                ) : (
                  <Link
                    to={step.externalRoute || '/r/spice-garden?table=T01'}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#1C1917] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#292524] whitespace-nowrap"
                  >
                    {step.actionLabel}
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
