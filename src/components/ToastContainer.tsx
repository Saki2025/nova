import { CheckCircle2, Info, Radio, ShieldAlert, X } from 'lucide-react';
import type { ToastMessage } from '../types/transfer';

interface ToastContainerProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastContainer({ toasts, onDismiss }: ToastContainerProps) {
  if (toasts.length === 0) return null;

  return (
    <div
      className="fixed bottom-20 md:bottom-6 right-4 left-4 md:left-auto z-50 flex flex-col gap-2.5 md:w-[340px] pointer-events-none"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const icon =
          toast.tone === 'emerald' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : toast.tone === 'cyan' ? (
            <Radio className="w-4 h-4 text-cyan-400 shrink-0" />
          ) : toast.tone === 'amber' ? (
            <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-zinc-400 shrink-0" />
          );

        return (
          <div
            key={toast.id}
            className="pointer-events-auto animate-toast-in glass-panel rounded-xl px-4 py-3 flex items-start gap-3 shadow-2xl shadow-black/60"
          >
            <div className="mt-0.5">{icon}</div>
            <div className="flex-1 min-w-0">
              <p className="text-[13px] font-semibold text-zinc-100 leading-snug">{toast.title}</p>
              {toast.description && (
                <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">{toast.description}</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => onDismiss(toast.id)}
              className="text-zinc-500 hover:text-zinc-200 transition-colors p-0.5 -mr-1 shrink-0 cursor-pointer"
              aria-label="Dismiss notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
