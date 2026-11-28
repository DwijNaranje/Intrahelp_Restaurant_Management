import React from 'react';
import { CheckCircle2, AlertCircle, Info, X } from 'lucide-react';
import { useDineStore } from '../context/DineStoreContext';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useDineStore();

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="no-print pointer-events-none fixed right-4 bottom-20 z-50 flex w-full max-w-sm flex-col gap-2 sm:bottom-5"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="pointer-events-auto flex items-start gap-3 rounded-xl border border-[#E7E0D6] bg-white px-4 py-3 text-[#1C1917] shadow-lg transition-all duration-200"
        >
          <span className="mt-0.5 shrink-0">
            {toast.type === 'success' && <CheckCircle2 className="h-4 w-4 text-[#15803D]" />}
            {toast.type === 'error' && <AlertCircle className="h-4 w-4 text-[#DC2626]" />}
            {toast.type === 'info' && <Info className="h-4 w-4 text-[#EA580C]" />}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-snug text-[#1C1917]">{toast.title}</p>
            {toast.description && (
              <p className="mt-0.5 text-xs leading-relaxed text-[#57534E]">{toast.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            aria-label="Dismiss notification"
            className="shrink-0 rounded-md p-1 text-[#78716C] transition-colors hover:bg-[#F3EFE9] hover:text-[#1C1917]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
};
