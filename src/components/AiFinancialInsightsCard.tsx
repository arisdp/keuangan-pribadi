import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../apiClient';
import {
  AlertTriangle,
  Flame,
  PiggyBank,
  RefreshCw,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { CategoryBudget, SavingsGoal, Transaction } from '../types';
import { buildFinancialInsightsSnapshot } from '../utils/aiInsightsAndGoals';
import { formatterIDR } from '../utils/formatters';

interface InsightPointItem {
  type: 'top_category' | 'habit_pattern' | 'savings_action';
  category: string;
  title: string;
  description: string;
  metricLabel: string;
}

interface AiFinancialInsightsResponse {
  headline: string;
  insights: InsightPointItem[];
  generatedAt?: string;
}

interface AiFinancialInsightsCardProps {
  transactions: Transaction[];
  budgets: CategoryBudget[];
  savingsGoals?: SavingsGoal[];
}

export const AiFinancialInsightsCard: React.FC<AiFinancialInsightsCardProps> = ({
  transactions,
  budgets,
  savingsGoals = [],
}) => {
  const snapshot = useMemo(
    () => buildFinancialInsightsSnapshot(transactions, budgets, savingsGoals),
    [transactions, budgets, savingsGoals]
  );

  const [data, setData] = useState<AiFinancialInsightsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastSignatureRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const fetchInsights = useCallback(
    async (isManual = false) => {
      if (!snapshot.hasData) {
        setData(null);
        setError(null);
        setLoading(false);
        return;
      }

      if (!isManual && lastSignatureRef.current === snapshot.signature) {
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
        const res = await apiFetch('/api/ai-financial-insights', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({ snapshot }),
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(
            json?.error || 'Gagal memuat ringkasan AI Financial Insights.'
          );
        }

        if (controller.signal.aborted) return;
        lastSignatureRef.current = snapshot.signature;
        setData(json as AiFinancialInsightsResponse);
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(
          err?.message || 'Gagal menyusun AI Financial Insights dari layanan Gemini.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [snapshot]
  );

  useEffect(() => {
    if (!snapshot.hasData) {
      setData(null);
      setError(null);
      lastSignatureRef.current = null;
      return;
    }

    if (lastSignatureRef.current !== snapshot.signature) {
      fetchInsights(false);
    }

    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, [snapshot.hasData, snapshot.signature, fetchInsights]);

  const pointMeta = (type: InsightPointItem['type'], idx: number) => {
    if (type === 'top_category') {
      return {
        label: 'Pengeluaran Tertinggi',
        icon: <Flame className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0" />,
        accentText: 'text-rose-700 dark:text-rose-400',
      };
    }
    if (type === 'habit_pattern') {
      return {
        label: 'Pola Kebiasaan',
        icon: <TrendingUp className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0" />,
        accentText: 'text-amber-700 dark:text-amber-400',
      };
    }
    return {
      label: idx === 2 ? 'Saran Target Tabungan' : 'Saran Penghematan',
      icon: <PiggyBank className="h-4 w-4 text-emerald-600 dark:text-emerald-400 shrink-0" />,
      accentText: 'text-emerald-700 dark:text-emerald-400',
    };
  };

  return (
    <section
      aria-label="AI Financial Insights"
      className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-blue-600 dark:text-blue-400 shrink-0" />
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              AI Financial Insights
            </h3>
          </div>
          {snapshot.hasData ? (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>Periode: {snapshot.analysisMonthLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Total Belanja: {formatterIDR.format(snapshot.totalCurrentExpense)}
              </span>
              {data?.generatedAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    Diperbarui {data.generatedAt}
                  </span>
                </>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              3 poin ringkas kebiasaan belanja dan saran penghematan berbasis transaksi Anda.
            </p>
          )}
        </div>

        {snapshot.hasData && (
          <button
            type="button"
            onClick={() => fetchInsights(true)}
            disabled={loading}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold text-slate-800 dark:text-slate-100 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'}`}
            />
            {loading ? 'Menganalisis...' : 'Segarkan Insights'}
          </button>
        )}
      </div>

      {/* Empty State */}
      {!snapshot.hasData ? (
        <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-6 text-center space-y-1.5">
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada transaksi pengeluaran operasional bulan ini
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Tambahkan catatan pengeluaran terlebih dahulu agar Gemini dapat merangkum 3 poin utama kebiasaan belanja Anda.
          </p>
        </div>
      ) : loading && !data ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 animate-pulse">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-2.5"
            >
              <div className="h-3.5 w-32 bg-slate-200 dark:bg-slate-700 rounded" />
              <div className="h-4 w-44 bg-slate-200 dark:bg-slate-700 rounded" />
              <div className="h-3 w-full bg-slate-200 dark:bg-slate-700 rounded" />
              <div className="h-3 w-4/5 bg-slate-200 dark:bg-slate-700 rounded" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
            <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Gagal memuat ringkasan AI Financial Insights
              </p>
              <p className="text-rose-700/90 dark:text-rose-300/90 mt-0.5">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => fetchInsights(true)}
            className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
          >
            Coba Lagi
          </button>
        </div>
      ) : data ? (
        <div className="space-y-3.5">
          {data.headline && (
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {data.headline}
            </p>
          )}

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {data.insights.slice(0, 3).map((point, idx) => {
              const meta = pointMeta(point.type, idx);
              return (
                <div
                  key={`${point.type}-${idx}`}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/35 p-4 flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                        {meta.icon}
                        <span>
                          0{idx + 1}. {meta.label}
                        </span>
                      </span>
                    </div>

                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug">
                      {point.title}
                    </h4>

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {point.description}
                    </p>
                  </div>

                  <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-700/60 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-slate-500 dark:text-slate-400 truncate">
                      {point.category}
                    </span>
                    <span className={`font-mono tabular-nums font-semibold shrink-0 ${meta.accentText}`}>
                      {point.metricLabel}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
};
