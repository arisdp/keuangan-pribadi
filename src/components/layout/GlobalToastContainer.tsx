import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, AlertCircle, Info, X, RotateCcw } from 'lucide-react';
import { ToastItem, subscribeToasts, removeToast } from '../../utils/toast';

export const GlobalToastContainer: React.FC = () => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    const unsubscribe = subscribeToasts((updatedToasts) => {
      setToasts(updatedToasts);
    });
    return unsubscribe;
  }, []);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm sm:max-w-md w-full px-3 pointer-events-none">
      {toasts.map((toast) => {
        let bgColor = 'bg-light-inverse-surface/95 border-sidebar-border text-light-inverse-on-surface';
        let IconComponent = Info;
        let iconColor = 'text-light-inverse-primary';

        if (toast.type === 'success') {
          bgColor = 'bg-light-inverse-surface/95 border-emerald-500/50 text-light-inverse-on-surface shadow-emerald-950/20';
          IconComponent = CheckCircle2;
          iconColor = 'text-emerald-400';
        } else if (toast.type === 'error') {
          bgColor = 'bg-light-inverse-surface/95 border-rose-500/60 text-light-inverse-on-surface shadow-rose-950/20';
          IconComponent = AlertCircle;
          iconColor = 'text-rose-400';
        } else if (toast.type === 'warning') {
          bgColor = 'bg-light-inverse-surface/95 border-amber-500/50 text-light-inverse-on-surface shadow-amber-950/20';
          IconComponent = AlertTriangle;
          iconColor = 'text-amber-400';
        }

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-lg transition-all transform animate-slide-in ${bgColor}`}
          >
            <IconComponent className={`h-5 w-5 shrink-0 mt-0.5 ${iconColor}`} />
            <div className="flex-1 min-w-0">
              <h4 className="text-xs font-bold leading-snug tracking-tight text-white">{toast.title}</h4>
              {toast.message && (
                <p className="text-xs font-medium text-slate-300 mt-0.5 leading-relaxed break-words">
                  {toast.message}
                </p>
              )}
              {toast.action && (
                <button
                  type="button"
                  onClick={() => {
                    toast.action?.onClick();
                    removeToast(toast.id);
                  }}
                  className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-500/20 hover:bg-blue-500/35 text-blue-200 border border-blue-400/40 text-xs font-extrabold transition cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  <span>{toast.action.label}</span>
                </button>
              )}
            </div>
            <button
              onClick={() => removeToast(toast.id)}
              className="p-1 hover:bg-slate-800 rounded-lg text-slate-400 hover:text-slate-200 transition shrink-0 cursor-pointer"
              title="Tutup Notifikasi"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
