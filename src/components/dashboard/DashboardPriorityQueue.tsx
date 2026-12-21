import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  ChevronDown,
  ChevronUp,
  Flame,
  TrendingUp,
  X,
} from 'lucide-react';
import { DashboardPriorityAction } from '../../utils/dashboardPriorityActions';

interface DashboardPriorityQueueProps {
  actions: DashboardPriorityAction[];
  onExecuteAction: (action: DashboardPriorityAction) => void;
  onDismissGroup?: (group: 'velocity_7d' | 'spending_anomaly') => void;
}

export const DashboardPriorityQueue: React.FC<DashboardPriorityQueueProps> = ({
  actions,
  onExecuteAction,
  onDismissGroup,
}) => {
  const [expanded, setExpanded] = useState(false);

  if (actions.length === 0) return null;

  const criticalCount = actions.filter((a) => a.severity === 'critical').length;
  const visibleActions = expanded ? actions : actions.slice(0, 2);
  const hiddenCount = Math.max(0, actions.length - visibleActions.length);

  const renderIcon = (action: DashboardPriorityAction) => {
    if (action.kind === 'upcoming_payment') {
      return <Bell className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />;
    }
    if (action.kind === 'budget_alert') {
      return <AlertTriangle className="h-4 w-4 shrink-0 text-rose-700" aria-hidden="true" />;
    }
    if (action.kind === 'velocity_7d') {
      return <Flame className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />;
    }
    return <TrendingUp className="h-4 w-4 shrink-0 text-blue-700" aria-hidden="true" />;
  };

  return (
    <section
      aria-label="Aksi prioritas hari ini"
      className="bg-white border border-slate-200 rounded-xl shadow-xs overflow-hidden"
    >
      <div className="px-4 sm:px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <h3 className="text-xs sm:text-sm font-bold text-slate-900 truncate">
            Perlu Perhatian Hari Ini
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-600">
            · {actions.length} item
            {criticalCount > 0 ? ` (${criticalCount} mendesak)` : ''}
          </span>
        </div>

        {actions.length > 2 && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1 min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>{expanded ? 'Ringkas' : `Lihat semua (${actions.length})`}</span>
            {expanded ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>
        )}
      </div>

      <div className="divide-y divide-slate-100">
        {visibleActions.map((action) => (
          <div
            key={action.id}
            className="px-4 sm:px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-slate-50/70 transition-colors"
          >
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`mt-0.5 p-2 rounded-lg shrink-0 ${
                  action.severity === 'critical'
                    ? 'bg-rose-50'
                    : action.severity === 'warning'
                      ? 'bg-amber-50'
                      : 'bg-blue-50'
                }`}
              >
                {renderIcon(action)}
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                    {action.title}
                  </span>
                  <span
                    className={`text-xs font-semibold ${
                      action.severity === 'critical'
                        ? 'text-rose-700'
                        : action.severity === 'warning'
                          ? 'text-amber-700'
                          : 'text-blue-700'
                    }`}
                  >
                    · {action.severity === 'critical' ? 'Mendesak' : action.severity === 'warning' ? 'Waspada' : 'Info'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
                  {action.detail}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
              <button
                type="button"
                onClick={() => onExecuteAction(action)}
                className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>{action.actionLabel}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              </button>
              {action.dismissGroup && onDismissGroup && (
                <button
                  type="button"
                  onClick={() => onDismissGroup(action.dismissGroup!)}
                  aria-label={`Abaikan peringatan ${action.title}`}
                  title="Tandai sudah dibaca"
                  className="inline-flex items-center justify-center min-h-[40px] min-w-[40px] sm:min-h-[34px] sm:min-w-[34px] rounded-lg border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {!expanded && hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 border-t border-slate-100 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
        >
          Tampilkan {hiddenCount} peringatan lainnya
        </button>
      )}
    </section>
  );
};
