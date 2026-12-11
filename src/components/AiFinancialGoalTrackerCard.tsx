import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../apiClient';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  RefreshCw,
  Sparkles,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  Account,
  CategoryBudget,
  Debt,
  InvestmentGoal,
  SavingsGoal,
  Transaction,
} from '../types';
import {
  buildGoalTrackerEvaluation,
  EvaluatedFinancialGoal,
} from '../utils/aiInsightsAndGoals';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';

interface GoalAiRecommendationItem {
  goalId: string;
  recommendedMonthlyAllocation: number;
  suggestedTrimCategory: string;
  suggestedTrimAmount: number;
  actionAdvice: string;
}

interface AiGoalTrackerResponse {
  overallAssessment: string;
  totalRecommendedMonthlySaving: number;
  recommendations: GoalAiRecommendationItem[];
  generatedAt?: string;
}

interface AiFinancialGoalTrackerCardProps {
  transactions: Transaction[];
  budgets: CategoryBudget[];
  savingsGoals?: SavingsGoal[];
  investmentGoals?: InvestmentGoal[];
  debts?: Debt[];
  accounts?: Account[];
  onApplyGoalAllocation?: (params: {
    category: string;
    monthlyLimit: number;
    budgetType: 'saving' | 'investment';
    investmentGoalId?: string;
    goalTitle: string;
  }) => void;
}

export const AiFinancialGoalTrackerCard: React.FC<AiFinancialGoalTrackerCardProps> = ({
  transactions,
  budgets,
  savingsGoals = [],
  investmentGoals = [],
  debts = [],
  accounts = [],
  onApplyGoalAllocation,
}) => {
  const evaluation = useMemo(
    () =>
      buildGoalTrackerEvaluation({
        transactions,
        budgets,
        savingsGoals,
        investmentGoals,
        debts,
        accounts,
      }),
    [transactions, budgets, savingsGoals, investmentGoals, debts, accounts]
  );

  const [aiResult, setAiResult] = useState<AiGoalTrackerResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastSignatureRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchGoalAdvice = useCallback(
    async (isManual = false) => {
      if (evaluation.goals.length === 0) {
        setAiResult(null);
        setError(null);
        setLoading(false);
        return;
      }

      if (!isManual && lastSignatureRef.current === evaluation.signature) {
        return;
      }

      if (abortRef.current) {
        abortRef.current.abort();
      }
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);

      try {
        const res = await apiFetch('/api/ai-goal-tracker', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ evaluation }),
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            json?.error || 'Gagal memuat analisis AI Financial Goal Tracker.'
          );
        }

        if (controller.signal.aborted) return;
        lastSignatureRef.current = evaluation.signature;
        setAiResult(json as AiGoalTrackerResponse);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(
          err?.message || 'Gagal meminta saran penyesuaian tabungan dari Gemini.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [evaluation]
  );

  useEffect(() => {
    if (evaluation.goals.length === 0) {
      setAiResult(null);
      setError(null);
      lastSignatureRef.current = null;
      return;
    }

    if (lastSignatureRef.current !== evaluation.signature) {
      fetchGoalAdvice(false);
    }

    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [evaluation.goals.length, evaluation.signature, fetchGoalAdvice]);

  const recByGoalId = useMemo(() => {
    const map = new Map<string, GoalAiRecommendationItem>();
    for (const rec of aiResult?.recommendations || []) {
      if (rec?.goalId) map.set(rec.goalId, rec);
    }
    return map;
  }, [aiResult]);

  const statusMeta = (status: EvaluatedFinancialGoal['status']) => {
    switch (status) {
      case 'completed':
        return {
          label: 'Tercapai',
          textClass: 'text-emerald-700 dark:text-emerald-400',
          barClass: 'bg-emerald-600',
          icon: <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />,
        };
      case 'on_track':
        return {
          label: 'Sesuai Target',
          textClass: 'text-emerald-700 dark:text-emerald-400',
          barClass: 'bg-emerald-600',
          icon: <TrendingUp className="h-3.5 w-3.5 shrink-0" />,
        };
      case 'overdue':
        return {
          label: 'Lewat Tenggat',
          textClass: 'text-rose-700 dark:text-rose-400',
          barClass: 'bg-rose-600',
          icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" />,
        };
      default:
        return {
          label: 'Perlu Tambah Alokasi',
          textClass: 'text-amber-700 dark:text-amber-400',
          barClass: 'bg-amber-500',
          icon: <Clock className="h-3.5 w-3.5 shrink-0" />,
        };
    }
  };

  const handleApplyAllocation = (
    goal: EvaluatedFinancialGoal,
    monthlyLimit: number
  ) => {
    if (!onApplyGoalAllocation || monthlyLimit <= 0) return;
    onApplyGoalAllocation({
      category: goal.category,
      monthlyLimit,
      budgetType: goal.goalKind === 'investment' ? 'investment' : 'saving',
      investmentGoalId: goal.goalKind === 'investment' ? goal.id : undefined,
      goalTitle: goal.title,
    });

    showToast({
      type: 'success',
      title: 'Alokasi Target Diperbarui',
      message: `Alokasi "${goal.title}" (${goal.category}) diatur sebesar ${formatterIDR.format(monthlyLimit)}/bulan.`,
      duration: 4200,
    });
  };

  return (
    <section
      aria-label="AI Financial Goal Tracker"
      className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-5"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Target className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              AI Financial Goal Tracker
            </h3>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            Membandingkan progres akumulasi target Anda terhadap sisa waktu serta laju menabung 3 bulan terakhir, lalu menyarankan penyesuaian alokasi bulanan agar target tetap tercapai.
          </p>
          {evaluation.goals.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-0.5">
              <span className="font-mono tabular-nums">
                {evaluation.goals.length} Target Aktif
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Laju Tabungan 3 Bln: {formatterIDR.format(evaluation.avgMonthlySavingRate3M)}/bln
              </span>
              {evaluation.behindOrOverdueCount > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-semibold text-amber-700 dark:text-amber-400 font-mono tabular-nums">
                    {evaluation.behindOrOverdueCount} Perlu Penyesuaian
                  </span>
                </>
              )}
              {aiResult?.generatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    AI diperbarui {aiResult.generatedAt}
                  </span>
                </>
              )}
            </div>
          )}
        </div>

        {evaluation.goals.length > 0 && (
          <button
            type="button"
            onClick={() => fetchGoalAdvice(true)}
            disabled={loading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 self-start lg:self-auto"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'}`}
            />
            {loading ? 'Menganalisis Target...' : 'Hitung Penyesuaian AI'}
          </button>
        )}
      </div>

      {/* Empty State */}
      {evaluation.goals.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-8 text-center space-y-1.5">
          <Target className="h-7 w-7 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada target tabungan atau investasi yang aktif
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Tambahkan Savings Goal di Dashboard atau Investment Goal di tab Investasi agar AI Financial Goal Tracker dapat memantau progres waktu dan menyarankan alokasi bulanannya.
          </p>
        </div>
      ) : (
        <>
          {/* Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Terkumpul vs Total Target
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatterIDR.format(evaluation.totalCurrentAmount)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                dari {formatterIDR.format(evaluation.totalTargetAmount)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Sisa Kebutuhan Dana
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatterIDR.format(evaluation.totalRemainingAmount)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Surplus bebas 3 bln: {formatterIDR.format(evaluation.avgMonthlyFreeSurplus)}/bln
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Rekomendasi Alokasi Bulanan
              </div>
              <div className="text-base font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
                {aiResult
                  ? `${formatterIDR.format(aiResult.totalRecommendedMonthlySaving)}/bln`
                  : `${formatterIDR.format(
                      evaluation.goals.reduce((s, g) => s + g.requiredMonthlySaving, 0)
                    )}/bln`}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {aiResult ? 'Disarankan AI Gemini' : 'Kebutuhan matematis dasar'}
              </div>
            </div>
          </div>

          {/* AI Overall Assessment / Loading / Error */}
          {loading && !aiResult ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-4 space-y-2 animate-pulse">
              <div className="h-3.5 w-48 bg-slate-200 dark:bg-slate-700 rounded" />
              <div className="h-3 w-full max-w-2xl bg-slate-200 dark:bg-slate-700 rounded" />
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Saran penyesuaian AI Goal Tracker belum berhasil dimuat ({error})
                  </p>
                  <p className="text-rose-700/90 dark:text-rose-300/90 mt-0.5">
                    Perhitungan progres waktu dan kebutuhan setoran bulanan di bawah tetap dapat Anda gunakan secara langsung.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fetchGoalAdvice(true)}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Coba Lagi
              </button>
            </div>
          ) : aiResult ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 px-4 py-3 space-y-1">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Evaluasi Penyesuaian AI</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {aiResult.overallAssessment}
              </p>
            </div>
          ) : null}

          {/* Goal Rows */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            {evaluation.goals.map((goal) => {
              const meta = statusMeta(goal.status);
              const aiRec = recByGoalId.get(goal.id);
              const suggestedMonthly =
                aiRec?.recommendedMonthlyAllocation ?? goal.requiredMonthlySaving;
              const isAllocationAlreadyActive =
                goal.status !== 'completed' &&
                goal.existingMonthlyBudgetLimit > 0 &&
                goal.existingMonthlyBudgetLimit === suggestedMonthly;

              return (
                <div
                  key={goal.id}
                  className="p-4 sm:p-5 bg-white dark:bg-slate-900 space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                          {goal.title}
                        </h4>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-xs font-semibold ${meta.textClass}`}
                        >
                          {meta.icon}
                          {meta.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        <span>
                          {goal.goalKind === 'investment' ? 'Target Investasi' : 'Target Tabungan'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Kategori: {goal.category}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          Tenggat: {goal.targetDate || 'Belum diatur'} ({goal.monthsRemaining} bln lagi)
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                      <div className="text-right">
                        <div className="text-xs font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {formatterIDR.format(goal.currentAmount)} /{' '}
                          {formatterIDR.format(goal.targetAmount)}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {goal.progressPct}% tercapai
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${meta.barClass}`}
                      style={{ width: `${Math.min(100, Math.max(2, goal.progressPct))}%` }}
                    />
                  </div>

                  {/* Quantitative Comparison + AI Advice + CTA */}
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pt-1">
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        <span>
                          Kebutuhan: <strong>{formatterIDR.format(goal.requiredMonthlySaving)}/bln</strong>
                        </span>
                        <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                          ·
                        </span>
                        <span>
                          Laju Saat Ini: <strong>{formatterIDR.format(goal.actualMonthlySavingRate)}/bln</strong>
                        </span>
                        {goal.monthlyGap > 0 && (
                          <>
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                              ·
                            </span>
                            <span className="text-amber-700 dark:text-amber-400 font-semibold">
                              Kurang {formatterIDR.format(goal.monthlyGap)}/bln
                            </span>
                          </>
                        )}
                      </div>

                      {loading && !aiRec ? (
                        <div className="h-3 w-3/4 bg-slate-200 dark:bg-slate-700 rounded animate-pulse" />
                      ) : aiRec ? (
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {aiRec.actionAdvice}
                          {aiRec.suggestedTrimCategory && aiRec.suggestedTrimAmount > 0 && (
                            <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200 font-medium">
                              {' '}
                              (Opsi realokasi: kurangi {aiRec.suggestedTrimCategory}{' '}
                              {formatterIDR.format(aiRec.suggestedTrimAmount)}/bln)
                            </span>
                          )}
                        </p>
                      ) : goal.status === 'behind' || goal.status === 'overdue' ? (
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          Naikkan alokasi ke {formatterIDR.format(goal.requiredMonthlySaving)}/bln untuk mengejar target {goal.targetDate}.
                        </p>
                      ) : null}
                    </div>

                    {goal.status !== 'completed' && onApplyGoalAllocation && (
                      <div className="shrink-0">
                        {isAllocationAlreadyActive ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                            <Check className="h-3.5 w-3.5" />
                            Alokasi Aktif ({formatterIDR.format(suggestedMonthly)}/bln)
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleApplyAllocation(goal, suggestedMonthly)
                            }
                            disabled={suggestedMonthly <= 0}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
                          >
                            <Target className="h-3.5 w-3.5" />
                            Terapkan Alokasi {formatterIDR.format(suggestedMonthly)}/bln
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}
    </section>
  );
};
