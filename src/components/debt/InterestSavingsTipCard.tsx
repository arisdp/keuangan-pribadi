import React, { useMemo, useState } from 'react';
import {
  TrendingUp,
  RefreshCw,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  Target,
  Snowflake,
} from 'lucide-react';
import {
  DebtInterestSavingsTipResponse,
  fetchDebtInterestSavingsTip,
} from '../../apiClient';
import {
  AccelerationDebtInput,
  DebtAccelerationSimulation,
  DebtPayoffStrategy,
} from '../../utils/debtAcceleration';
import { formatterIDR } from '../../utils/formatters';

interface InterestSavingsTipCardProps {
  activeDebts: AccelerationDebtInput[];
  simulation: DebtAccelerationSimulation;
  strategy: DebtPayoffStrategy;
  extraPayment: number;
  onApplyStrategy: (next: DebtPayoffStrategy) => void;
  onNavigateToPayDebt?: (debtId?: string) => void;
}

export const InterestSavingsTipCard: React.FC<InterestSavingsTipCardProps> = ({
  activeDebts,
  simulation,
  strategy,
  extraPayment,
  onApplyStrategy,
  onNavigateToPayDebt,
}) => {
  const [tip, setTip] = useState<DebtInterestSavingsTipResponse | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFingerprint, setLastFingerprint] = useState<string | null>(null);

  const inputFingerprint = useMemo(() => {
    const debtSig = [...activeDebts]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(
        (d) =>
          `${d.id}:${Math.round(d.balance)}:${Number(d.interestRate).toFixed(2)}:${Math.round(d.minPayment)}`
      )
      .join('|');
    return `${strategy}|${Math.round(extraPayment)}|${debtSig}`;
  }, [activeDebts, strategy, extraPayment]);

  const isStale = Boolean(tip && lastFingerprint && lastFingerprint !== inputFingerprint);

  const handleGenerateTip = async () => {
    if (isLoading || activeDebts.length === 0) return;

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const payload = {
        debts: activeDebts.map((d) => {
          const bal = Math.max(0, Math.round(Number(d.balance) || 0));
          const apr = Math.max(0, Number(d.interestRate) || 0);
          return {
            id: d.id,
            name: d.name,
            category: d.category || 'Pinjaman',
            balance: bal,
            effectiveApr: Number(apr.toFixed(2)),
            minPayment: Math.max(0, Math.round(Number(d.minPayment) || 0)),
            monthlyInterestCost: Math.round((bal * (apr / 100)) / 12),
          };
        }),
        currentStrategy: strategy,
        extraMonthly: Math.max(0, Math.round(extraPayment)),
        simulationSummary: {
          baselineTotalInterest: simulation.baseline.totalInterest,
          baselineMonthsToPayoff: simulation.baseline.monthsToPayoff,
          avalancheTotalInterest: simulation.avalanche.totalInterest,
          avalancheInterestSaved: simulation.avalanche.interestSaved,
          avalancheMonthsToPayoff: simulation.avalanche.monthsToPayoff,
          avalancheMonthsSaved: simulation.avalanche.monthsSaved,
          snowballTotalInterest: simulation.snowball.totalInterest,
          snowballInterestSaved: simulation.snowball.interestSaved,
          snowballMonthsToPayoff: simulation.snowball.monthsToPayoff,
          snowballMonthsSaved: simulation.snowball.monthsSaved,
        },
      };

      const result = await fetchDebtInterestSavingsTip(payload);
      setTip(result);
      setLastFingerprint(inputFingerprint);
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Gagal memuat rekomendasi target utang dari Gemini. Silakan coba lagi.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const targetDebtStillActive = useMemo(() => {
    if (!tip) return false;
    return activeDebts.some((d) => d.id === tip.targetDebtId);
  }, [tip, activeDebts]);

  const recommendedStrategyLabel =
    tip?.recommendedStrategy === 'snowball' ? 'Snowball' : 'Avalanche';
  const isStrategyAlreadyActive = Boolean(
    tip && strategy === tip.recommendedStrategy
  );

  return (
    <div
      aria-label="Interest Savings Tip Berbasis Gemini"
      className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5 space-y-4"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-700 shrink-0" />
            <h3 className="text-xs sm:text-sm font-bold text-slate-900">
              Tips Hemat Bunga · Rekomendasi Target Utang (Gemini)
            </h3>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed">
            {tip
              ? `Analisis personal pada ${activeDebts.length} kewajiban aktif · Diperbarui ${tip.generatedAt}`
              : 'Analisis komposisi utang aktif Anda dengan Gemini untuk menemukan satu utang paling berdampak demi penghematan bunga jangka panjang terbesar.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleGenerateTip}
          disabled={isLoading || activeDebts.length === 0}
          className={`inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-60 disabled:cursor-not-allowed ${
            tip
              ? 'bg-white border border-slate-300 text-slate-800 hover:bg-slate-100'
              : 'bg-slate-900 text-white hover:bg-slate-800'
          }`}
        >
          <RefreshCw className={`h-3.5 w-3.5 shrink-0 ${isLoading ? 'animate-spin' : ''}`} />
          <span>
            {isLoading
              ? 'Menganalisis...'
              : tip
              ? 'Perbarui Analisis'
              : 'Analisis Target Bunga'}
          </span>
        </button>
      </div>

      {/* Staleness Cue */}
      {isStale && !isLoading && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <span>
            Parameter ekstra bulanan, strategi, atau daftar utang berubah sejak analisis terakhir.
          </span>
          <button
            type="button"
            onClick={handleGenerateTip}
            className="font-semibold underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer hover:text-amber-950"
          >
            Muat Ulang
          </button>
        </div>
      )}

      {/* Loading Skeleton */}
      {isLoading && (
        <div
          aria-busy="true"
          className="rounded-lg border border-slate-200 bg-white p-4 space-y-3 animate-pulse"
        >
          <div className="flex items-center justify-between gap-4">
            <div className="h-4 w-48 bg-slate-200 rounded" />
            <div className="h-4 w-28 bg-slate-200 rounded" />
          </div>
          <div className="h-3 w-full bg-slate-100 rounded" />
          <div className="h-3 w-5/6 bg-slate-100 rounded" />
          <div className="flex gap-2 pt-1">
            <div className="h-8 w-40 bg-slate-200 rounded-lg" />
            <div className="h-8 w-36 bg-slate-100 rounded-lg" />
          </div>
        </div>
      )}

      {/* Error State */}
      {!isLoading && errorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-900"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
          <button
            type="button"
            onClick={handleGenerateTip}
            className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-rose-800 hover:bg-rose-100 font-semibold whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            Coba Lagi
          </button>
        </div>
      )}

      {/* Generated Tip Result */}
      {!isLoading && tip && (
        <div className="rounded-lg border border-slate-200 bg-white p-4 space-y-4">
          {/* Target Debt Spotlight Header */}
          <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-emerald-700">
                <Target className="h-3.5 w-3.5 shrink-0" />
                <span>Prioritas Target Utama</span>
                <span className="text-slate-300">·</span>
                <span className="text-slate-600 normal-case font-medium">
                  {tip.targetDebtCategory}
                </span>
              </div>
              <div className="text-sm font-bold text-slate-900">
                {tip.targetDebtName}
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                <span>APR {tip.targetDebtApr.toFixed(1)}%</span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="text-rose-700 font-semibold">
                  Beban bunga ~{formatterIDR.format(tip.targetDebtMonthlyInterest)}/bln
                </span>
              </div>
            </div>

            <div className="md:text-right shrink-0">
              <div className="text-xs text-slate-500">Sisa Saldo Target</div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                {formatterIDR.format(tip.targetDebtBalance)}
              </div>
              {tip.estimatedInterestImpactText && (
                <div className="text-xs font-semibold text-emerald-700 mt-0.5">
                  {tip.estimatedInterestImpactText}
                </div>
              )}
            </div>
          </div>

          {/* Gemini Analysis Narrative */}
          <div className="space-y-2">
            <h4 className="text-xs sm:text-sm font-bold text-slate-900">
              {tip.headline}
            </h4>
            {tip.rationale && (
              <p className="text-xs text-slate-600 leading-relaxed">
                {tip.rationale}
              </p>
            )}
            {tip.impactSummary && (
              <p className="text-xs text-slate-700 leading-relaxed font-medium">
                {tip.impactSummary}
              </p>
            )}
          </div>

          {/* Actionable Monthly Steps */}
          {tip.actionSteps.length > 0 && (
            <ol className="space-y-1.5 text-xs text-slate-600 pt-1">
              {tip.actionSteps.map((step, idx) => (
                <li key={idx} className="flex items-start gap-2">
                  <span className="font-mono tabular-nums text-xs font-bold text-slate-600 mt-0.5 shrink-0">
                    {idx + 1}.
                  </span>
                  <span className="leading-relaxed">{step}</span>
                </li>
              ))}
            </ol>
          )}

          {/* Interactive Action Controls */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => onApplyStrategy(tip.recommendedStrategy)}
              disabled={isStrategyAlreadyActive}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                isStrategyAlreadyActive
                  ? 'bg-emerald-50 border border-emerald-200 text-emerald-800 cursor-default'
                  : 'bg-slate-900 hover:bg-slate-800 text-white cursor-pointer'
              }`}
            >
              {isStrategyAlreadyActive ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
              ) : tip.recommendedStrategy === 'snowball' ? (
                <Snowflake className="h-3.5 w-3.5 text-blue-300 shrink-0" />
              ) : (
                <TrendingUp className="h-3.5 w-3.5 text-rose-300 shrink-0" />
              )}
              <span>
                {isStrategyAlreadyActive
                  ? `Strategi ${recommendedStrategyLabel} Aktif`
                  : `Terapkan Strategi ${recommendedStrategyLabel}`}
              </span>
            </button>

            {onNavigateToPayDebt && targetDebtStillActive && (
              <button
                type="button"
                onClick={() => onNavigateToPayDebt(tip.targetDebtId)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
              >
                <span>Bayar {tip.targetDebtName}</span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0" />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
