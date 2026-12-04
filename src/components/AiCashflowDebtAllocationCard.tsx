import React, { useMemo, useState, useEffect } from 'react';
import { apiFetch } from '../apiClient';
import {
  Sparkles,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  Flame,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { Debt, EmergencyFundConfig, Transaction } from '../types';
import {
  analyzeMonthlyCashflowForDebtAllocation,
  DebtAllocationPosture,
} from '../utils/debtStrategyAnalytics';
import { formatterIDR } from '../utils/formatters';

interface AiCashflowOptimizationResponse {
  headline: string;
  cashflowVerdict: string;
  recommendedPosture: DebtAllocationPosture;
  postureReason: string;
  expenseOptimizationIdeas: Array<{
    category: string;
    suggestedMonthlySaving: number;
    actionNote: string;
  }>;
  monthlyExecutionPlan: string[];
  generatedAt: string;
}

interface AiCashflowDebtAllocationCardProps {
  transactions: Transaction[];
  activeDebts: Debt[];
  emergencyConfig: EmergencyFundConfig;
  emergencyBalance: number;
  onApplyRecommendation: (params: {
    strategy: 'avalanche';
    extraMonthly: number;
    targetPriorityName?: string;
    navigateToDebtsTab?: boolean;
  }) => void;
}

const POSTURE_ORDER: DebtAllocationPosture[] = ['conservative', 'balanced', 'aggressive'];

export const AiCashflowDebtAllocationCard: React.FC<AiCashflowDebtAllocationCardProps> = ({
  transactions,
  activeDebts,
  emergencyConfig,
  emergencyBalance,
  onApplyRecommendation,
}) => {
  const analysis = useMemo(
    () =>
      analyzeMonthlyCashflowForDebtAllocation({
        transactions,
        activeDebts,
        emergencyConfig,
        emergencyBalance,
      }),
    [transactions, activeDebts, emergencyConfig, emergencyBalance]
  );

  const [selectedPosture, setSelectedPosture] = useState<DebtAllocationPosture>(
    analysis.defaultRecommendedPosture
  );
  const [aiResult, setAiResult] = useState<AiCashflowOptimizationResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setSelectedPosture(analysis.defaultRecommendedPosture);
  }, [analysis.defaultRecommendedPosture]);

  const activePlan = analysis.posturePlans[selectedPosture];
  const targetDebt = analysis.highestInterestDebt;

  const formatDuration = (months: number) => {
    if (months <= 0) return 'Lunas';
    const y = Math.floor(months / 12);
    const m = months % 12;
    if (y > 0 && m > 0) return `${y} thn ${m} bln`;
    if (y > 0) return `${y} tahun`;
    return `${m} bulan`;
  };

  const handleRunGeminiCashflowAnalysis = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const response = await apiFetch('/api/ai-cashflow-debt-allocation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: {
            periodLabel: analysis.periodLabel,
            avgMonthlyIncome: analysis.avgMonthlyIncome,
            avgMonthlyOperatingExpense: analysis.avgMonthlyOperatingExpense,
            totalMinDebtPayment: analysis.totalMinDebtPayment,
            rawMonthlySurplus: analysis.rawMonthlySurplus,
            safetyBufferAmount: analysis.safetyBufferAmount,
            allocatableSurplus: analysis.allocatableSurplus,
            emergencyFundedPct: analysis.emergencyFundedPct,
            selectedPosture,
            highestInterestDebt: analysis.highestInterestDebt,
            posturePlans: analysis.posturePlans,
            topExpenseCategories: analysis.topExpenseCategories,
          },
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Gagal menjalankan analisis arus kas AI.');
      }
      setAiResult(data as AiCashflowOptimizationResponse);
      if (
        data?.recommendedPosture === 'conservative' ||
        data?.recommendedPosture === 'balanced' ||
        data?.recommendedPosture === 'aggressive'
      ) {
        setSelectedPosture(data.recommendedPosture);
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Terjadi kendala saat menghubungi layanan Gemini.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h3 className="font-bold text-slate-900 dark:text-slate-100 text-base">
              Analisis Arus Kas Bulanan &amp; Rekomendasi Alokasi Ekstra Utang
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            Otomatis · Periode {analysis.periodLabel} · Dana Darurat {analysis.emergencyFundedPct}% tercapai
          </p>
        </div>

        <button
          type="button"
          onClick={handleRunGeminiCashflowAnalysis}
          disabled={isLoading || analysis.monthsAnalyzed === 0}
          className="px-4 py-2 bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {isLoading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Sparkles className="h-3.5 w-3.5" />
          )}
          <span>{aiResult ? 'Perbarui Saran Arus Kas Gemini' : 'Optimasi Arus Kas Gemini'}</span>
        </button>
      </div>

      {/* 4-KPI Monthly Cash Flow & Buffer Breakdown */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
            Pemasukan Rata-Rata / Bln
          </span>
          <span className="text-base font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 block">
            {formatterIDR.format(analysis.avgMonthlyIncome)}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
            Arus kas operasional masuk
          </span>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
            Pengeluaran Operasional / Bln
          </span>
          <span className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 block">
            {formatterIDR.format(analysis.avgMonthlyOperatingExpense)}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
            Di luar cicilan pokok utang
          </span>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
            Cicilan Minimum Utang / Bln
          </span>
          <span className="text-base font-bold font-mono tabular-nums text-rose-700 dark:text-rose-400 block">
            {formatterIDR.format(analysis.totalMinDebtPayment)}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
            {analysis.activeDebtCount} kewajiban aktif
          </span>
        </div>

        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-1">
          <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 block">
            Surplus Bersih &amp; Dana Aman
          </span>
          <span
            className={`text-base font-bold font-mono tabular-nums block ${
              analysis.rawMonthlySurplus > 0
                ? 'text-slate-900 dark:text-slate-100'
                : 'text-rose-700 dark:text-rose-400'
            }`}
          >
            {analysis.rawMonthlySurplus >= 0 ? '' : '-'}
            {formatterIDR.format(Math.abs(analysis.rawMonthlySurplus))}
          </span>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums block">
            Buffer aman {formatterIDR.format(analysis.safetyBufferAmount)} · Siap alokasi{' '}
            {formatterIDR.format(analysis.allocatableSurplus)}
          </span>
        </div>
      </div>

      {/* Automatic Safety Buffer Explanation Row */}
      <div className="flex items-start gap-2.5 px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 text-xs text-slate-600 dark:text-slate-300">
        <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong className="text-slate-800 dark:text-slate-100">Penyisihan Dana Aman Otomatis:</strong>{' '}
          {analysis.safetyBufferReason}
        </p>
      </div>

      {/* Empty / Edge States vs Interactive Posture Allocation */}
      {!targetDebt ? (
        <div className="p-5 rounded-xl border border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/40 dark:bg-emerald-950/20 flex items-start gap-3 text-xs">
          <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Tidak Ada Utang Aktif untuk Dipercepat
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Seluruh kewajiban utang Anda saat ini Rp 0. Surplus siap alokasi sebesar{' '}
              <span className="font-mono tabular-nums font-semibold">
                {formatterIDR.format(analysis.allocatableSurplus)}/bln
              </span>{' '}
              dapat langsung diarahkan ke Dana Darurat atau target investasi.
            </p>
          </div>
        </div>
      ) : analysis.cashflowStatus === 'no-data' ? (
        <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex items-start gap-3 text-xs">
          <Wallet className="h-4 w-4 text-slate-500 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Belum Ada Riwayat Arus Kas Bulanan
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Catat transaksi pemasukan dan pengeluaran operasional di menu Jurnal Transaksi agar Asisten AI dapat menghitung surplus bulanan otomatis dan menentukan nominal percepatan untuk{' '}
              <strong>{targetDebt.name}</strong> ({targetDebt.effectiveApr.toFixed(1)}% efektif/thn).
            </p>
          </div>
        </div>
      ) : analysis.cashflowStatus === 'deficit' || analysis.cashflowStatus === 'tight' ? (
        <div className="p-5 rounded-xl border border-amber-200 dark:border-amber-900/70 bg-amber-50/50 dark:bg-amber-950/20 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-semibold text-amber-900 dark:text-amber-300">
            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
            <span>
              {analysis.cashflowStatus === 'deficit'
                ? 'Arus Kas Belum Surplus — Alokasi Ekstra Dikunci di Rp 0'
                : 'Surplus Sangat Tipis — Pertahankan Penuh sebagai Dana Aman'}
            </span>
          </div>
          <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
            Saat ini prioritas utama adalah menjaga pembayaran cicilan minimum tetap lancar dan merampingkan pos pengeluaran terbesar Anda agar muncul surplus untuk menyerang{' '}
            <strong>{targetDebt.name}</strong> ({targetDebt.effectiveApr.toFixed(1)}% efektif/thn). Klik{' '}
            <strong>Optimasi Arus Kas Gemini</strong> di atas untuk melihat kategori yang dapat dihemat bulan ini.
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {/* Posture Selector (Konservatif / Seimbang / Agresif) */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-slate-100">
                  Pilih Porsi Alokasi Surplus ke Utang Bunga Tertinggi
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Dihitung dari surplus siap alokasi{' '}
                  <span className="font-mono tabular-nums font-semibold text-slate-700 dark:text-slate-200">
                    {formatterIDR.format(analysis.allocatableSurplus)}/bln
                  </span>{' '}
                  setelah penyisihan dana aman otomatis.
                </p>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                Rekomendasi sistem: {analysis.posturePlans[analysis.defaultRecommendedPosture].label}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {POSTURE_ORDER.map((postureKey) => {
                const plan = analysis.posturePlans[postureKey];
                const isSelected = selectedPosture === postureKey;
                const isDefault = analysis.defaultRecommendedPosture === postureKey;

                return (
                  <button
                    key={postureKey}
                    type="button"
                    onClick={() => setSelectedPosture(postureKey)}
                    className={`text-left p-4 rounded-xl border transition-colors cursor-pointer space-y-2 ${
                      isSelected
                        ? 'border-slate-900 dark:border-slate-100 bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:bg-slate-50 dark:hover:bg-slate-800/70 text-slate-800 dark:text-slate-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold">
                        {plan.label} · {plan.sharePct}%
                      </span>
                      {isDefault && (
                        <span
                          className={`text-[10px] font-semibold ${
                            isSelected
                              ? 'text-emerald-300 dark:text-emerald-700'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          Disarankan
                        </span>
                      )}
                    </div>

                    <div className="text-lg font-bold font-mono tabular-nums">
                      +{formatterIDR.format(plan.recommendedExtraMonthly)}
                      <span className="text-[11px] font-normal opacity-75">/bln</span>
                    </div>

                    <div
                      className={`text-[11px] font-mono tabular-nums ${
                        isSelected
                          ? 'text-slate-300 dark:text-slate-600'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Sisa bantalan kas {formatterIDR.format(plan.retainedSafetyBuffer)}/bln · Hemat{' '}
                      {plan.monthsSaved} bln
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Target #1 Highest-Interest Debt Impact & 1-Click Apply */}
          <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700 dark:text-rose-400">
                  <Flame className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    Target Prioritas #1 (Bunga Efektif Tertinggi) · {targetDebt.effectiveApr.toFixed(1)}% / thn
                  </span>
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  {targetDebt.name}
                  <span className="text-xs font-normal text-slate-500 dark:text-slate-400">
                    {' '}
                    · {targetDebt.category} · Saldo {formatterIDR.format(targetDebt.balance)}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  {activePlan.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    onApplyRecommendation({
                      strategy: 'avalanche',
                      extraMonthly: activePlan.recommendedExtraMonthly,
                      targetPriorityName: targetDebt.name,
                      navigateToDebtsTab: false,
                    })
                  }
                  className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Terapkan ke Prioritas &amp; Simulator What-If</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    onApplyRecommendation({
                      strategy: 'avalanche',
                      extraMonthly: activePlan.recommendedExtraMonthly,
                      targetPriorityName: targetDebt.name,
                      navigateToDebtsTab: true,
                    })
                  }
                  className="px-3.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-semibold transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span>Buka Tab Utang</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-3 border-t border-slate-200 dark:border-slate-700/80 text-xs">
              <div className="space-y-0.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  Tambahan ke {targetDebt.name}
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 block">
                  +{formatterIDR.format(activePlan.recommendedExtraMonthly)}/bln
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Total bayar target {formatterIDR.format(targetDebt.minPayment + activePlan.recommendedExtraMonthly)}/bln
                </span>
              </div>

              <div className="space-y-0.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  Percepatan Bebas Utang Total
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100 block">
                  {activePlan.monthsSaved > 0
                    ? `${activePlan.monthsSaved} bulan lebih cepat`
                    : 'Sesuai jadwal minimum'}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {formatDuration(activePlan.baselineTotalMonths)} → {formatDuration(activePlan.acceleratedTotalMonths)}
                </span>
              </div>

              <div className="space-y-0.5">
                <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                  Estimasi Total Bunga Dihemat
                </span>
                <span className="text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 block">
                  {formatterIDR.format(activePlan.interestSaved)}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  Target #1 lunas dlm {formatDuration(activePlan.targetDebtAcceleratedMonths)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Gemini Deep Cash Flow Optimization Result States */}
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
            onClick={handleRunGeminiCashflowAnalysis}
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
              <Sparkles className="h-4 w-4 text-emerald-600 shrink-0" />
              <h4 className="font-bold text-slate-900 dark:text-slate-100 text-sm">
                {aiResult.headline}
              </h4>
            </div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Profil AI: {analysis.posturePlans[aiResult.recommendedPosture].label} · Diperbarui {aiResult.generatedAt}
            </span>
          </div>

          <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            {aiResult.cashflowVerdict}{' '}
            <span className="text-slate-500 dark:text-slate-400">{aiResult.postureReason}</span>
          </p>

          {aiResult.expenseOptimizationIdeas.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Peluang Penghematan Pos Pengeluaran untuk Tambahan Pelunasan:
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {aiResult.expenseOptimizationIdeas.map((idea, idx) => (
                  <div
                    key={idx}
                    className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {idea.category}
                      </span>
                      {idea.suggestedMonthlySaving > 0 && (
                        <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                          +{formatterIDR.format(idea.suggestedMonthlySaving)}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                      {idea.actionNote}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {aiResult.monthlyExecutionPlan.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-700 pt-3 space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Rencana Eksekusi Bulan Ini:
              </div>
              <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 dark:text-slate-300">
                {aiResult.monthlyExecutionPlan.map((step, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {step}
                  </li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
