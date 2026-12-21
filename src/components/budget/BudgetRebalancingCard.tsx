import React, { useEffect, useMemo, useState } from 'react';
import { CategoryBudget, Transaction } from '../../types';
import {
  classifyTransaction,
  isInternalTransfer,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  normalizeLedgerDateYYYYMMDD,
} from '../../utils/accountingEngine';
import { formatterIDR } from '../../utils/formatters';
import { RefreshCw, SlidersHorizontal, TrendingUp, TrendingDown, CheckCircle2, Sliders, Check } from 'lucide-react';

interface BudgetRebalancingCardProps {
  budgets: CategoryBudget[];
  transactions: Transaction[];
  onUpdateBudgetLimit: (category: string, newLimit: number) => void;
  selectedMonthStr?: string; // Current month e.g. '2026-07'
}

export interface RebalanceSuggestion {
  category: string;
  type: 'expense' | 'saving' | 'investment';
  currentLimit: number;
  prevMonthActual: number;
  variance: number; // prevMonthActual - currentLimit
  status: 'overspent' | 'underspent' | 'balanced';
  proposedLimit: number;
  recommendationReason: string;
}

export const BudgetRebalancingCard: React.FC<BudgetRebalancingCardProps> = ({
  budgets,
  transactions,
  onUpdateBudgetLimit,
  selectedMonthStr,
}) => {
  // Determine previous month YYYY-MM
  const now = new Date();
  const currentYm = selectedMonthStr || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  
  const [targetYm, setTargetYm] = useState<string>(() => {
    const [y, m] = currentYm.split('-').map(Number);
    const prevDate = new Date(y, m - 2, 1);
    return `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
  });

  useEffect(() => {
    const [y, m] = currentYm.split('-').map(Number);
    if (!Number.isFinite(y) || !Number.isFinite(m)) return;
    const prevDate = new Date(y, m - 2, 1);
    setTargetYm(`${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`);
  }, [currentYm]);

  // Safety buffer % added to actual spending for overspent categories
  const [bufferPercent, setBufferPercent] = useState<number>(5);

  // Filter category type
  const [activeType, setActiveType] = useState<'all' | 'expense' | 'saving' | 'investment'>('expense');

  // Track applied items in session
  const [appliedCategories, setAppliedCategories] = useState<Set<string>>(new Set());

  // Compute actual spending in target month per budget category
  const rebalanceSuggestions: RebalanceSuggestion[] = useMemo(() => {
    const filteredBudgets =
      activeType === 'all' ? budgets : budgets.filter((b) => b.type === activeType);

    return filteredBudgets.map((b) => {
      // Calculate actual spent in target month (excluding adjustments, internal transfers, loan proceeds & investment sells)
      const prevMonthActual = transactions
        .filter((t) => {
          if (t.isAdjustment || isInternalTransfer(t)) return false;
          const nature = classifyTransaction(t);
          if (nature === 'debt_proceeds') return false;
          if (b.type === 'investment' && nature === 'investment_sell') return false;
          const isCategoryMatch = t.category.trim().toLowerCase() === b.category.trim().toLowerCase();
          const isTypeMatch = t.type === b.type;
          const normDate = normalizeLedgerDateYYYYMMDD(t.date);
          const isMonthMatch = Boolean(normDate && normDate.startsWith(targetYm));
          return isCategoryMatch && isTypeMatch && isMonthMatch;
        })
        .reduce((sum, t) => {
          const amt = normalizeAbsAmount(t.amount);
          if (b.type === 'expense' && t.linkedKprBreakdown) {
            return sum + normalizeDebtPaymentBreakdown(amt, t.linkedKprBreakdown).interestPart;
          }
          return sum + amt;
        }, 0);

      const isGoalBudget = b.type === 'saving' || b.type === 'investment';
      const variance = prevMonthActual - b.limit;
      let status: 'overspent' | 'underspent' | 'balanced' = 'balanced';
      let proposedLimit = b.limit;
      let recommendationReason = '';

      if (isGoalBudget) {
        if (prevMonthActual >= b.limit && b.limit > 0) {
          status = 'balanced';
          proposedLimit = b.limit;
          recommendationReason = `Target ${b.type === 'saving' ? 'tabungan' : 'investasi'} bulan lalu tercapai (${Math.round((prevMonthActual / b.limit) * 100)}%). Pertahankan atau naikkan target secara bertahap.`;
        } else {
          status = 'underspent';
          proposedLimit = b.limit;
          recommendationReason = `Realisasi ${b.type === 'saving' ? 'tabungan' : 'investasi'} baru ${b.limit > 0 ? Math.round((prevMonthActual / b.limit) * 100) : 0}% dari target (${formatterIDR.format(prevMonthActual)}). Fokus alokasikan surplus pos pengeluaran ke sini.`;
        }
      } else if (b.limit === 0 && prevMonthActual > 0) {
        status = 'overspent';
        proposedLimit = Math.ceil((prevMonthActual * (1 + bufferPercent / 100)) / 50000) * 50000;
        recommendationReason = `Kategori ini belum memiliki limit tetapi memiliki pengeluaran ${formatterIDR.format(prevMonthActual)} bulan lalu. Dibuatkan limit baru.`;
      } else if (variance > 0) {
        // Overspent
        status = 'overspent';
        // Propose increasing limit to actual + buffer, rounded up to nearest 50k
        const rawProposed = prevMonthActual * (1 + bufferPercent / 100);
        proposedLimit = Math.ceil(rawProposed / 50000) * 50000;
        const increaseAmt = proposedLimit - b.limit;
        recommendationReason = `Pengeluaran melebihi limit sebesar ${formatterIDR.format(variance)}. Disarankan menaikkan limit +${formatterIDR.format(increaseAmt)} (termasuk buffer ${bufferPercent}%) agar realistis.`;
      } else if (prevMonthActual < b.limit * 0.75 && b.limit > 100000) {
        // Significantly Underspent (less than 75% utilized)
        status = 'underspent';
        const unused = b.limit - prevMonthActual;
        // Reduce limit by 70% of unused portion, rounded to nearest 50k
        const reduction = Math.floor((unused * 0.7) / 50000) * 50000;
        proposedLimit = Math.max(50000, b.limit - reduction);
        recommendationReason = `Hanya terpakai ${Math.round((prevMonthActual / b.limit) * 100)}% dari limit (${formatterIDR.format(prevMonthActual)}). Disarankan memangkas limit -${formatterIDR.format(b.limit - proposedLimit)} untuk rebalancing ke kategori lain.`;
      } else {
        status = 'balanced';
        proposedLimit = b.limit;
        recommendationReason = `Pengunaan anggaran seimbang (${Math.round((prevMonthActual / Math.max(1, b.limit)) * 100)}%). Limit saat ini sudah optimal.`;
      }

      return {
        category: b.category,
        type: b.type,
        currentLimit: b.limit,
        prevMonthActual,
        variance,
        status,
        proposedLimit,
        recommendationReason,
      };
    }).sort((a, b) => {
      // Prioritize items that need action (overspent first, then underspent)
      const order = { overspent: 1, underspent: 2, balanced: 3 };
      return order[a.status] - order[b.status];
    });
  }, [budgets, transactions, targetYm, bufferPercent, activeType]);

  const actionableSuggestions = useMemo(() => {
    return rebalanceSuggestions.filter((s) => s.status !== 'balanced' && s.proposedLimit !== s.currentLimit);
  }, [rebalanceSuggestions]);

  // Overall Rebalancing Stats
  const totalCurrentLimit = useMemo(() => rebalanceSuggestions.reduce((a, b) => a + b.currentLimit, 0), [rebalanceSuggestions]);
  const totalProposedLimit = useMemo(() => rebalanceSuggestions.reduce((a, b) => a + b.proposedLimit, 0), [rebalanceSuggestions]);
  const netChange = totalProposedLimit - totalCurrentLimit;

  const handleApplySingle = (category: string, newLimit: number) => {
    onUpdateBudgetLimit(category, newLimit);
    setAppliedCategories((prev) => new Set(prev).add(category));
  };

  const handleApplyAll = () => {
    if (actionableSuggestions.length === 0) return;
    actionableSuggestions.forEach((item) => {
      onUpdateBudgetLimit(item.category, item.proposedLimit);
    });
    const allCatNames = new Set(actionableSuggestions.map((s) => s.category));
    setAppliedCategories(allCatNames);
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-blue-600 text-white rounded-xl">
            <SlidersHorizontal className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-black text-slate-800 flex items-center gap-2">
              Saran Otomatis Rebalancing Anggaran
              <span className="text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2.5 py-0.5 rounded-md">
                Penyeimbang Anggaran
              </span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Optimalkan limit anggaran secara fleksibel berdasarkan realisasi pengeluaran riil bulan sebelumnya.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-slate-100 px-3 py-1.5 rounded-xl border border-slate-200">
            <span className="text-xs font-bold text-slate-600">Realisasi Acuan:</span>
            <input
              type="month"
              value={targetYm}
              onChange={(e) => {
                setTargetYm(e.target.value);
                setAppliedCategories(new Set());
              }}
              className="bg-transparent text-xs font-bold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded cursor-pointer"
            />
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
            <span className="text-xs font-bold text-slate-600 px-1.5">Buffer:</span>
            {[0, 5, 10].map((b) => (
              <button
                key={b}
                onClick={() => setBufferPercent(b)}
                className={`px-2 py-1 max-sm:min-h-[44px] rounded-lg text-xs font-bold transition cursor-pointer ${
                  bufferPercent === b
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                +{b}%
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200">
            {(['expense', 'saving', 'investment', 'all'] as const).map((t) => (
              <button
                key={t}
                onClick={() => setActiveType(t)}
                className={`px-2.5 py-1 max-sm:min-h-[44px] rounded-lg text-xs font-bold capitalize transition cursor-pointer ${
                  activeType === t
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t === 'expense' ? 'Pengeluaran' : t === 'saving' ? 'Tabungan' : t === 'investment' ? 'Investasi' : 'Semua'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200">
          <span className="text-xs font-bold text-slate-600 block">
            Total Limit Saat Ini
          </span>
          <p className="text-base font-bold text-slate-800 mt-1">
            {formatterIDR.format(totalCurrentLimit)}
          </p>
        </div>

        <div className="p-3.5 bg-blue-50/70 rounded-xl border border-blue-200">
          <span className="text-xs font-bold text-blue-700 block">
            Total Usulan Rebalance
          </span>
          <p className="text-base font-bold text-blue-800 mt-1">
            {formatterIDR.format(totalProposedLimit)}
          </p>
          <span className="text-xs font-semibold text-blue-700 mt-0.5 block">
            {netChange >= 0 ? `Net Penyesuaian: +${formatterIDR.format(netChange)}` : `Net Penyesuaian: ${formatterIDR.format(netChange)}`}
          </span>
        </div>

        <div className="p-3.5 bg-emerald-50/70 rounded-xl border border-emerald-200 flex items-center justify-between gap-2">
          <div>
            <span className="text-xs font-bold text-emerald-700 block">
              Saran Perbaikan
            </span>
            <p className="text-base font-extrabold text-emerald-800 mt-1">
              {actionableSuggestions.length} Kategori
            </p>
          </div>
          <button
            onClick={handleApplyAll}
            disabled={actionableSuggestions.length === 0}
            className="px-3.5 py-2 max-sm:min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Terapkan Semua</span>
          </button>
        </div>
      </div>

      <div className="space-y-3">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-blue-600" />
          <span>Daftar Rekomendasi Rebalancing (Acuan Realisasi {targetYm}):</span>
        </h4>

        {rebalanceSuggestions.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 italic bg-slate-50 rounded-xl border border-dashed border-slate-200">
            Tidak ada kategori anggaran ditemukan untuk filter ini.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {rebalanceSuggestions.map((item) => {
              const isApplied = appliedCategories.has(item.category);
              const isNeedsAction = item.status !== 'balanced' && item.proposedLimit !== item.currentLimit;

              return (
                <div
                  key={item.category}
                  className={`p-4 rounded-xl border transition space-y-3 relative overflow-hidden ${
                    item.status === 'overspent'
                      ? 'bg-rose-50/40 border-rose-200'
                      : item.status === 'underspent'
                      ? 'bg-amber-50/40 border-amber-200'
                      : 'bg-slate-50/50 border-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 truncate">
                      <span className="font-bold text-sm text-slate-800 truncate">
                        {item.category}
                      </span>
                      <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-slate-200 text-slate-700">
                        {item.type}
                      </span>
                    </div>

                    <span
                      className={`text-xs font-bold px-2 py-0.5 rounded-md flex items-center gap-1 shrink-0 ${
                        item.status === 'overspent'
                          ? 'bg-rose-100 text-rose-700 border border-rose-200'
                          : item.status === 'underspent'
                          ? 'bg-amber-100 text-amber-700 border border-amber-200'
                          : 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                      }`}
                    >
                      {item.status === 'overspent' && <TrendingUp className="w-3 h-3" />}
                      {item.status === 'underspent' && <TrendingDown className="w-3 h-3" />}
                      {item.status === 'balanced' && <CheckCircle2 className="w-3 h-3" />}
                      <span>
                        {item.status === 'overspent'
                          ? 'Overspent / Defisit'
                          : item.status === 'underspent'
                          ? 'Underspent / Surplus'
                          : 'Optimal'}
                      </span>
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 bg-white p-2.5 rounded-xl border border-slate-100 text-xs">
                    <div>
                      <span className="text-xs text-slate-500 block font-medium">Limit Lama:</span>
                      <span className="font-bold text-slate-700">
                        {formatterIDR.format(item.currentLimit)}
                      </span>
                    </div>

                    <div>
                      <span className="text-xs text-slate-500 block font-medium">Aktual ({targetYm}):</span>
                      <span className="font-bold text-slate-800">
                        {formatterIDR.format(item.prevMonthActual)}
                      </span>
                    </div>

                    <div>
                      <span className="text-xs text-blue-700 block font-bold">
                        Usulan Limit Baru:
                      </span>
                      <span className="font-extrabold text-blue-700">
                        {formatterIDR.format(item.proposedLimit)}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {item.recommendationReason}
                  </p>

                  <div className="flex items-center justify-between pt-1">
                    <span className="text-xs text-slate-500">
                      {isApplied ? 'Sudah diterapkan' : isNeedsAction ? 'Direkomendasikan' : 'Sudah optimal'}
                    </span>

                    {isNeedsAction && (
                      <button
                        onClick={() => handleApplySingle(item.category, item.proposedLimit)}
                        className={`px-3 py-1.5 max-sm:min-h-[44px] rounded-lg text-xs font-bold transition flex items-center gap-1 cursor-pointer ${
                          isApplied
                            ? 'bg-emerald-100 text-emerald-700 border border-emerald-300'
                            : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                        }`}
                      >
                        {isApplied ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Telah Di-rebalance</span>
                          </>
                        ) : (
                          <>
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Terapkan ({formatterIDR.format(item.proposedLimit)})</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
