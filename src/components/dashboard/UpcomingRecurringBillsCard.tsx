import React, { useMemo } from 'react';
import { CalendarClock, CheckCircle2, Repeat } from 'lucide-react';
import type { Account, RecurringTransaction } from '../../types';
import { formatCurrencyIDR } from '../../utils/formatters';
import { toLocalYYYYMMDD } from '../../utils/accountingEngine';

export interface UpcomingRecurringBillsCardProps {
  recurringTransactions: RecurringTransaction[];
  accounts: Account[];
  onRunRecurringNow: (id: string) => void;
  onViewAllRecurring: () => void;
}

export const UpcomingRecurringBillsCard: React.FC<UpcomingRecurringBillsCardProps> = ({
  recurringTransactions,
  accounts,
  onRunRecurringNow,
  onViewAllRecurring,
}) => {
  const upcomingItems = useMemo(() => {
    const todayStr = toLocalYYYYMMDD();
    const [yStr, mStr, dStr] = todayStr.split('-');
    const year = Number(yStr);
    const month = Number(mStr);
    const todayDay = Number(dStr);
    const currentMonthPrefix = `${yStr}-${mStr}`;
    const daysInMonth = new Date(year, month, 0).getDate();

    return (recurringTransactions || [])
      .filter((r) => {
        if (!r.isActive) return false;
        if (r.lastProcessedDate && r.lastProcessedDate.startsWith(currentMonthPrefix)) {
          return false;
        }
        return true;
      })
      .map((r) => {
        const clampedDay = Math.max(1, Math.min(r.dayOfMonth || 1, daysInMonth));
        const daysUntil = clampedDay - todayDay;
        const dueDateStr = `${currentMonthPrefix}-${String(clampedDay).padStart(2, '0')}`;
        return { item: r, daysUntil, dueDateStr };
      })
      .filter(({ daysUntil }) => daysUntil <= 7)
      .sort((a, b) => a.daysUntil - b.daysUntil)
      .slice(0, 4);
  }, [recurringTransactions]);

  if (upcomingItems.length === 0) return null;

  return (
    <section
      aria-label="Tagihan dan transaksi berulang minggu ini"
      className="bg-white rounded-xl border border-slate-200 p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarClock className="h-4 w-4 text-blue-600 shrink-0" aria-hidden="true" />
          <h2 className="text-sm font-bold text-slate-900">
            Tagihan Berulang 7 Hari Ke Depan
          </h2>
          <span className="px-2 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200 text-xs font-mono tabular-nums font-bold">
            {upcomingItems.length}
          </span>
        </div>
        <button
          type="button"
          onClick={onViewAllRecurring}
          className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
        >
          Kelola semua jadwal
        </button>
      </div>

      <div className="divide-y divide-slate-100">
        {upcomingItems.map(({ item, daysUntil, dueDateStr }) => {
          const acc = accounts.find((a) => a.id === item.accountId);
          const isOverdue = daysUntil < 0;
          const isToday = daysUntil === 0;
          const dueLabel = isOverdue
            ? `Terlambat ${Math.abs(daysUntil)} hari`
            : isToday
              ? 'Jatuh tempo hari ini'
              : `${daysUntil} hari lagi (${dueDateStr})`;

          return (
            <div
              key={item.id}
              className="py-3 first:pt-1 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
            >
              <div className="min-w-0 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <Repeat className="h-3.5 w-3.5 text-slate-400 shrink-0" aria-hidden="true" />
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
                    {item.title || item.description || item.category}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-xs font-semibold border ${
                      isOverdue
                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                        : isToday
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-slate-50 text-slate-600 border-slate-200'
                    }`}
                  >
                    {dueLabel}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  {item.category}
                  {acc ? ` · ${acc.name}` : ''}
                </p>
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                <span
                  className={`text-sm font-bold font-mono tabular-nums ${
                    item.type === 'income' ? 'text-emerald-700' : 'text-slate-900'
                  }`}
                >
                  {item.type === 'income' ? '+' : '-'}
                  {formatCurrencyIDR(item.amount)}
                </span>
                <button
                  type="button"
                  onClick={() => onRunRecurringNow(item.id)}
                  className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Catat Sekarang</span>
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
