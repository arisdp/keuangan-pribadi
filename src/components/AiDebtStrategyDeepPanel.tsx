import React, { useMemo, useState } from 'react';
import { Sparkles, Flame, Snowflake, Loader2, AlertTriangle, ArrowRight, CheckCircle2 } from 'lucide-react';
import { Debt, Transaction } from '../types';
import {
  categorizeActiveDebtsByEffectiveInterest,
  EffectiveDebtAssessment,
} from '../utils/debtStrategyAnalytics';
import { getOperatingExpenseDetail, isOperatingIncome, parseLocalDate } from '../utils/accountingEngine';
import { formatterIDR } from '../utils/formatters';
import { apiFetch } from '../apiClient';

interface AiDebtStrategyResult {
  recommendedStrategy: 'avalanche' | 'snowball';
  strategyHeadline: string;
  strategyRationale: string;
  highestInterestDebtId: string;
  highestInterestDebtName: string;
  highestInterestReason: string;
  targetPriorityDebtId: string;
  targetPriorityDebtName: string;
  recommendedExtraMonthly: number;
  actionSteps: string[];
  generatedAt: string;
}

interface AiDebtStrategyDeepPanelProps {
  activeDebts: Debt[];
  transactions: Transaction[];
  currentExtraMonthly: number;
  avalancheSummary: { totalMonths: number; totalInterestPaid: number };
  snowballSummary: { totalMonths: number; totalInterestPaid: number };
  recommendedLocalStrategy: 'avalanche' | 'snowball';
  onApplyStrategy: (params: {
    strategy: 'avalanche' | 'snowball';
    extraMonthly: number;
    targetPriorityName?: string;
    navigateToDebtsTab?: boolean;
  }) => void;
}

export const AiDebtStrategyDeepPanel: React.FC<AiDebtStrategyDeepPanelProps> = ({
  activeDebts,
  transactions,
  currentExtraMonthly,
  avalancheSummary,
  snowballSummary,
  recommendedLocalStrategy,
  onApplyStrategy,
}) => {
  const [aiResult, setAiResult] = useState<AiDebtStrategyResult | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const categorization = useMemo(
    () => categorizeActiveDebtsByEffectiveInterest(activeDebts),
    [activeDebts]
  );

  // Estimate trailing active months free cash surplus aligned with analyzeMonthlyCashflowForDebtAllocation
  const freeMonthlySurplus = useMemo(() => {
    const monthBuckets = new Map<string, { inc: number; exp: number }>();
    transactions.forEach((tx) => {
      if (!tx?.date) return;
      const d = parseLocalDate(tx.date);
      if (!d) return;
      const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const isInc = isOperatingIncome(tx);
      const opExp = getOperatingExpenseDetail(tx);
      if (!isInc && !opExp) return;
      const b = monthBuckets.get(ym) || { inc: 0, exp: 0 };
      const amt = Math.abs(Number(tx.amount) || 0);
      if (isInc) b.inc += amt;
      if (opExp) b.exp += opExp.amount;
      monthBuckets.set(ym, b);
    });
    const recentMonths = Array.from(monthBuckets.keys()).sort((a, b) => b.localeCompare(a)).slice(0, 3);
    const divisor = Math.max(1, recentMonths.length);
    let inc = 0;
    let exp = 0;
    recentMonths.forEach((ym) => {
      const b = monthBuckets.get(ym)!;
      inc += b.inc;
      exp += b.exp;
    });
    const avgMonthlyNet = (inc - exp) / divisor;
    const totalMinPay = activeDebts.reduce((s, d) => s + Math.max(0, Number(d.minPayment) || 0), 0);
    return Math.round(avgMonthlyNet - totalMinPay);
  }, [transactions, activeDebts]);

  const handleRunDeepAnalysis = async () => {
    if (categorization.assessments.length === 0) return;
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const response = await apiFetch('/api/ai-debt-strategy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: {
            debts: categorization.assessments,
            avalancheSummary,
            snowballSummary,
            freeMonthlySurplus,
            currentExtraMonthly,
            totalMonthlyInterestBurn: categorization.totalMonthlyInterestBurn,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Gagal menjalankan analisis strategi utang AI.');
      }
      setAiResult(data as AiDebtStrategyResult);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Terjadi kendala saat menghubungi layanan Gemini.');
    } finally {
      setIsLoading(false);
    }
  };

  if (categorization.assessments.length === 0) {
    return null;
  }

  const topDebt: EffectiveDebtAssessment | null = categorization.highestEffectiveDebt;
  const activeStrategyToApply: 'avalanche' | 'snowball' =
    aiResult?.recommendedStrategy || recommendedLocalStrategy;
  const activeExtraToApply = aiResult?.recommendedExtraMonthly ?? currentExtraMonthly;
  const activeTargetName =
    aiResult?.targetPriorityDebtName ||
    (activeStrategyToApply === 'avalanche'
      ? topDebt?.name
      : [...categorization.assessments].sort((a, b) => a.balance - b.balance)[0]?.name);

  return (
    <div className="border-t border-slate-200 dark:border-slate-800 pt-6 space-y-5">
      {/* Section Header & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
            Kategorisasi Bunga Efektif &amp; Analisis Strategi Mendalam AI
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            {categorization.highCount} bunga tinggi · {categorization.mediumCount} menengah ·{' '}
            {categorization.lowCount} rendah · Total beban bunga{' '}
            {formatterIDR.format(categorization.totalMonthlyInterestBurn)}/bln
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleRunDeepAnalysis}
            disabled={isLoading}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            <span>{aiResult ? 'Perbarui Analisis AI' : 'Analisis Mendalam Gemini'}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onApplyStrategy({
                strategy: activeStrategyToApply,
                extraMonthly: activeExtraToApply,
                targetPriorityName: activeTargetName,
                navigateToDebtsTab: false,
              })
            }
            className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Terapkan ke Prioritas &amp; Simulator What-If</span>
          </button>

          <button
            type="button"
            onClick={() =>
              onApplyStrategy({
                strategy: activeStrategyToApply,
                extraMonthly: activeExtraToApply,
                targetPriorityName: activeTargetName,
                navigateToDebtsTab: true,
              })
            }
            className="px-3.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>Terapkan &amp; Buka Tab Utang</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Highest Effective Interest Callout (Flat, Zero Border-l-4, Zero Static Pills) */}
      {topDebt && (
        <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/70 bg-rose-50/50 dark:bg-rose-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-rose-700 dark:text-rose-400">
              Pinjaman Bunga Efektif Tertinggi · {topDebt.interestTierLabel}
            </div>
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {topDebt.name}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                {' '}
                · {topDebt.category} · {topDebt.aprMethodNote}
              </span>
            </div>
          </div>
          <div className="text-left sm:text-right font-mono tabular-nums shrink-0">
            <div className="text-base font-bold text-rose-700 dark:text-rose-400">
              {topDebt.effectiveApr.toFixed(1)}% Efektif / thn
            </div>
            <div className="text-xs text-slate-600 dark:text-slate-300">
              Beban bunga {formatterIDR.format(topDebt.monthlyInterestCost)}/bln · Saldo{' '}
              {formatterIDR.format(topDebt.balance)}
            </div>
          </div>
        </div>
      )}

      {/* Effective Interest Ranking Table */}
      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
            <tr>
              <th className="py-2.5 px-3">Peringkat</th>
              <th className="py-2.5 px-3">Pinjaman &amp; Skema Bunga</th>
              <th className="py-2.5 px-3">Kategori Beban</th>
              <th className="py-2.5 px-3 text-right font-mono tabular-nums">Bunga Efektif</th>
              <th className="py-2.5 px-3 text-right font-mono tabular-nums">Beban Bunga/Bln</th>
              <th className="py-2.5 px-3 text-right font-mono tabular-nums">Sisa Saldo</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-slate-700 dark:text-slate-300">
            {categorization.assessments.map((item) => (
              <tr
                key={item.id}
                className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                <td className="py-2.5 px-3 font-mono tabular-nums font-bold text-slate-800 dark:text-slate-200">
                  #{item.rankByEffectiveApr}
                </td>
                <td className="py-2.5 px-3">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {item.name}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {item.category} · {item.aprMethodNote}
                  </div>
                </td>
                <td className="py-2.5 px-3">
                  <span
                    className={`font-semibold ${
                      item.interestTier === 'high'
                        ? 'text-rose-700 dark:text-rose-400'
                        : item.interestTier === 'medium'
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {item.interestTierLabel}
                  </span>
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold">
                  {item.effectiveApr.toFixed(1)}%
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-600 dark:text-rose-400">
                  {formatterIDR.format(item.monthlyInterestCost)}
                </td>
                <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold">
                  {formatterIDR.format(item.balance)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Gemini Deep Analysis States: Loading / Error / Result / Idle */}
      {isLoading && (
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 space-y-3 animate-pulse">
          <div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-1/3" />
          <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-5/6" />
          <div className="h-3 bg-slate-200 dark:bg-slate-700 rounded w-2/3" />
        </div>
      )}

      {errorMsg && !isLoading && (
        <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900 bg-rose-50/60 dark:bg-rose-950/30 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5 text-rose-800 dark:text-rose-300">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={handleRunDeepAnalysis}
            className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {aiResult && !isLoading && (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-700 pb-3">
            <div className="flex items-center gap-2">
              {aiResult.recommendedStrategy === 'avalanche' ? (
                <Flame className="h-4 w-4 text-amber-600 shrink-0" />
              ) : (
                <Snowflake className="h-4 w-4 text-sky-600 shrink-0" />
              )}
              <h5 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                {aiResult.strategyHeadline}
              </h5>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Metode {aiResult.recommendedStrategy === 'avalanche' ? 'Debt Avalanche' : 'Debt Snowball'} · Diperbarui {aiResult.generatedAt}
            </span>
          </div>

          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            {aiResult.strategyRationale}
          </p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1 text-xs">
            <div className="space-y-1">
              <div className="font-semibold text-slate-500 dark:text-slate-400">
                Diagnosis Bunga Efektif Tertinggi
              </div>
              <div className="font-bold text-slate-900 dark:text-slate-100">
                {aiResult.highestInterestDebtName}
              </div>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                {aiResult.highestInterestReason}
              </p>
            </div>

            <div className="space-y-1 font-mono tabular-nums">
              <div className="font-sans font-semibold text-slate-500 dark:text-slate-400">
                Target Eksekusi yang Disarankan
              </div>
              <div className="text-slate-900 dark:text-slate-100 font-bold">
                Prioritas #1: {aiResult.targetPriorityDebtName}
              </div>
              <div className="text-emerald-700 dark:text-emerald-400 font-semibold">
                Alokasi ekstra: {formatterIDR.format(aiResult.recommendedExtraMonthly)}/bulan
              </div>
            </div>
          </div>

          {aiResult.actionSteps.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Rencana Tindakan AI:
              </div>
              <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-slate-300">
                {aiResult.actionSteps.map((step, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {step}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
