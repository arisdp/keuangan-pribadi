import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { apiFetch } from '../apiClient';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Calculator,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { CategoryBudget, Transaction } from '../types';
import { buildBudgetProjectionBaseline, Category3MonthBaseline, roundToNearest10k } from '../utils/budgetProjection';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import { FormattedNumberInput } from './FormattedNumberInput';

export interface AiBudgetProjectionItem {
  category: string;
  recommendedBudget: number;
  priceTrendAdjustmentPct: number;
  trendDirection: 'rising' | 'stable' | 'cooling';
  rationale: string;
}

export interface AiBudgetProjectionResponse {
  headlineSummary: string;
  macroInflationNote: string;
  projections: AiBudgetProjectionItem[];
  generatedAt?: string;
}

interface AiBudgetProjectionCardProps {
  transactions: Transaction[];
  budgets: CategoryBudget[];
  onApplyBudgetSuggestion: (category: string, recommendedLimit: number) => void;
  onBatchApplyBudgets?: (items: Array<{ category: string; limit: number }>) => void;
}

const DEFAULT_VISIBLE_CATEGORIES = 8;

export const AiBudgetProjectionCard: React.FC<AiBudgetProjectionCardProps> = ({
  transactions,
  budgets,
  onApplyBudgetSuggestion,
  onBatchApplyBudgets,
}) => {
  const baseline = useMemo(
    () => buildBudgetProjectionBaseline(transactions, budgets),
    [transactions, budgets]
  );

  const [aiResult, setAiResult] = useState<AiBudgetProjectionResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [editedLimits, setEditedLimits] = useState<Record<string, number>>({});
  const [showAllRows, setShowAllRows] = useState(false);

  const lastFetchedSignatureRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Exclude budget limits from the AI refetch signature so applying a budget doesn't re-trigger Gemini unnecessarily
  const expenseSignature = useMemo(
    () =>
      `${baseline.monthKeys.join(',')}|${baseline.categories
        .map((c) => `${c.category}:${c.threeMonthTotal}:${c.txCount3Months}`)
        .join(';')}`,
    [baseline]
  );

  const runProjection = useCallback(
    async (isManualRefresh = false) => {
      if (baseline.categories.length === 0) {
        setAiResult(null);
        setError(null);
        setLoading(false);
        return;
      }

      if (!isManualRefresh && lastFetchedSignatureRef.current === expenseSignature) {
        return;
      }

      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
      const controller = new AbortController();
      abortControllerRef.current = controller;

      setLoading(true);
      setError(null);

      try {
        const response = await apiFetch('/api/ai-budget-projection', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            targetMonthLabel: baseline.targetMonthLabel,
            basisRangeLabel: baseline.basisRangeLabel,
            monthLabels: baseline.monthLabels,
            categories: baseline.categories.slice(0, 18),
          }),
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(
            data?.error || 'Gagal memuat proyeksi anggaran AI dari server.'
          );
        }

        if (controller.signal.aborted) return;
        lastFetchedSignatureRef.current = expenseSignature;
        setAiResult(data as AiBudgetProjectionResponse);
        if (isManualRefresh) {
          setEditedLimits({});
        }
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
        setError(
          err?.message || 'Gagal memproyeksikan anggaran bulan depan dengan AI.'
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [baseline, expenseSignature]
  );

  useEffect(() => {
    if (baseline.categories.length === 0) {
      setAiResult(null);
      setError(null);
      lastFetchedSignatureRef.current = null;
      return;
    }

    if (lastFetchedSignatureRef.current !== expenseSignature) {
      runProjection(false);
    }

    return () => {
      if (abortControllerRef.current) {
        abortControllerRef.current.abort();
      }
    };
  }, [baseline.categories.length, expenseSignature, runProjection]);

  const aiProjectionMap = useMemo(() => {
    const map = new Map<string, AiBudgetProjectionItem>();
    for (const item of aiResult?.projections || []) {
      const key = String(item?.category || '').trim().toLowerCase();
      if (key) map.set(key, item);
    }
    return map;
  }, [aiResult]);

  const rows = useMemo(() => {
    return baseline.categories.map((cat: Category3MonthBaseline) => {
      const lowerKey = cat.category.toLowerCase();
      const aiMatch = aiProjectionMap.get(lowerKey);
      const aiOrBaselineLimit =
        aiMatch?.recommendedBudget && aiMatch.recommendedBudget > 0
          ? aiMatch.recommendedBudget
          : cat.baselineProjectedBudget;

      const hasOverride = Object.prototype.hasOwnProperty.call(
        editedLimits,
        lowerKey
      );
      const effectiveLimit = hasOverride
        ? editedLimits[lowerKey]
        : aiOrBaselineLimit;

      const effectiveTrendPct = aiMatch
        ? aiMatch.priceTrendAdjustmentPct
        : cat.historicalPriceTrendPct;

      const trendDirection: 'rising' | 'stable' | 'cooling' = aiMatch
        ? aiMatch.trendDirection
        : effectiveTrendPct >= 2
        ? 'rising'
        : effectiveTrendPct <= -2
        ? 'cooling'
        : 'stable';

      const rationale =
        aiMatch?.rationale ||
        (cat.historicalPriceTrendPct >= 2
          ? `Rata-rata 3 bulan ${formatterIDR.format(cat.threeMonthAvg)} dengan tren kenaikan historis +${cat.historicalPriceTrendPct}%.`
          : cat.historicalPriceTrendPct <= -2
          ? `Pengeluaran cenderung melandai (${cat.historicalPriceTrendPct}%) dibanding awal periode 3 bulan.`
          : `Pengeluaran stabil di kisaran rata-rata 3 bulan ${formatterIDR.format(cat.threeMonthAvg)}.`);

      const isAlreadyMatched =
        cat.hasExistingBudget && cat.currentBudgetLimit === effectiveLimit;
      const needsCreate = !cat.hasExistingBudget;
      const needsUpdate =
        cat.hasExistingBudget && cat.currentBudgetLimit !== effectiveLimit;

      return {
        ...cat,
        lowerKey,
        aiRecommendedLimit: aiOrBaselineLimit,
        effectiveLimit,
        hasOverride,
        effectiveTrendPct,
        trendDirection,
        rationale,
        isFromAi: Boolean(aiMatch),
        isAlreadyMatched,
        needsCreate,
        needsUpdate,
      };
    });
  }, [baseline.categories, aiProjectionMap, editedLimits]);

  const summaryStats = useMemo(() => {
    const totalProjected = rows.reduce((s, r) => s + r.effectiveLimit, 0);
    const totalAvg = baseline.totalThreeMonthAvg;
    const deltaAmount = totalProjected - totalAvg;
    const blendedPricePct =
      totalAvg > 0 ? Number(((deltaAmount / totalAvg) * 100).toFixed(1)) : 0;
    const missingBudgetCount = rows.filter((r) => r.needsCreate).length;
    const updateBudgetCount = rows.filter((r) => r.needsUpdate).length;
    const actionableRows = rows.filter(
      (r) => (r.needsCreate || r.needsUpdate) && r.effectiveLimit > 0
    );

    return {
      totalProjected,
      totalAvg,
      deltaAmount,
      blendedPricePct,
      missingBudgetCount,
      updateBudgetCount,
      actionableRows,
    };
  }, [rows, baseline.totalThreeMonthAvg]);

  const visibleRows = showAllRows
    ? rows
    : rows.slice(0, DEFAULT_VISIBLE_CATEGORIES);

  const handleLimitChange = (lowerKey: string, numValue: number) => {
    const cleanVal = Math.max(0, Math.round(Number(numValue) || 0));
    setEditedLimits((prev) => ({
      ...prev,
      [lowerKey]: cleanVal,
    }));
  };

  const handleResetRowLimit = (lowerKey: string) => {
    setEditedLimits((prev) => {
      const next = { ...prev };
      delete next[lowerKey];
      return next;
    });
  };

  const handleApplySingle = (
    category: string,
    limit: number,
    isCreate: boolean
  ) => {
    const cleanLimit = Math.max(0, Math.round(limit));
    if (cleanLimit <= 0) return;
    onApplyBudgetSuggestion(category, cleanLimit);
    showToast({
      type: 'success',
      title: isCreate ? 'Budget Baru Dibuat' : 'Limit Budget Diperbarui',
      message: `Anggaran "${category}" untuk ${baseline.targetMonthLabel} ditetapkan sebesar ${formatterIDR.format(cleanLimit)}.`,
      duration: 3800,
    });
  };

  const handleApplyAll = () => {
    const actionable = summaryStats.actionableRows;
    if (actionable.length === 0) return;

    const payload = actionable.map((r) => ({
      category: r.category,
      limit: roundToNearest10k(r.effectiveLimit) || r.effectiveLimit,
    }));

    if (onBatchApplyBudgets) {
      onBatchApplyBudgets(payload);
    } else {
      payload.forEach((item) => onApplyBudgetSuggestion(item.category, item.limit));
    }

    showToast({
      type: 'success',
      title: 'Semua Proyeksi Budget Diterapkan',
      message: `${payload.length} kategori anggaran berhasil dibuat atau diperbarui untuk ${baseline.targetMonthLabel}.`,
      duration: 4500,
    });
  };

  return (
    <section
      aria-label="AI Budget Projection"
      className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-5"
    >
      {/* Header & Global Controls */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2.5">
            <Calculator className="h-5 w-5 text-blue-600 dark:text-blue-400 shrink-0" />
            <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 tracking-tight">
              AI Budget Projection
            </h3>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-2xl">
            Memprediksi kebutuhan anggaran bulan depan per kategori dari rata-rata pengeluaran 3 bulan terakhir serta tren kenaikan harga historis dan kontekstual AI.
          </p>
          {baseline.categories.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 pt-0.5">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Target: {baseline.targetMonthLabel}
              </span>
              <span aria-hidden="true">·</span>
              <span>Basis 3 Bulan: {baseline.basisRangeLabel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {baseline.categories.length} Kategori Pengeluaran
              </span>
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

        {baseline.categories.length > 0 && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => runProjection(true)}
              disabled={loading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-blue-600 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'}`}
              />
              {loading ? 'Memproyeksikan AI...' : 'Hitung Ulang Proyeksi AI'}
            </button>

            <button
              type="button"
              onClick={handleApplyAll}
              disabled={loading || summaryStats.actionableRows.length === 0}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-blue-600 hover:bg-slate-800 dark:hover:bg-blue-500 text-white text-xs font-semibold transition cursor-pointer disabled:bg-slate-100 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              {summaryStats.actionableRows.length === 0 ? (
                <>
                  <CheckCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                  Semua Budget Sesuai
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  Terapkan Semua Budget ({summaryStats.actionableRows.length})
                </>
              )}
            </button>
          </div>
        )}
      </div>

      {/* Empty State */}
      {baseline.categories.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 p-8 text-center space-y-2">
          <Calculator className="h-7 w-7 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-800 dark:text-slate-200">
            Belum ada histori pengeluaran 3 bulan untuk diproyeksikan
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
            Catat transaksi pengeluaran operasional terlebih dahulu agar AI Budget Projection dapat menghitung rata-rata 3 bulan terakhir dan tren kenaikan biaya tiap kategori.
          </p>
        </div>
      ) : (
        <>
          {/* 4-Column KPI Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Total Proyeksi {baseline.targetMonthLabel}
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatterIDR.format(summaryStats.totalProjected)}
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {baseline.totalCurrentBudget > 0
                  ? `Pagu aktif: ${formatterIDR.format(baseline.totalCurrentBudget)}`
                  : 'Belum ada total pagu aktif'}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Rata-rata 3 Bulan Terakhir
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatterIDR.format(summaryStats.totalAvg)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                Periode {baseline.basisRangeLabel}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Penyesuaian Tren Harga
              </div>
              <div
                className={`text-lg font-bold font-mono tabular-nums flex items-center gap-1.5 ${
                  summaryStats.blendedPricePct >= 2
                    ? 'text-amber-700 dark:text-amber-400'
                    : summaryStats.blendedPricePct <= -2
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-900 dark:text-slate-100'
                }`}
              >
                {summaryStats.blendedPricePct >= 2 ? (
                  <ArrowUpRight className="h-4 w-4 shrink-0" />
                ) : summaryStats.blendedPricePct <= -2 ? (
                  <ArrowDownRight className="h-4 w-4 shrink-0" />
                ) : (
                  <Minus className="h-4 w-4 shrink-0" />
                )}
                <span>
                  {summaryStats.blendedPricePct >= 0 ? '+' : ''}
                  {summaryStats.blendedPricePct}%
                </span>
              </div>
              <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                Selisih {summaryStats.deltaAmount >= 0 ? '+' : ''}
                {formatterIDR.format(summaryStats.deltaAmount)} / bln
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-1">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Kesiapan Budget Kategori
              </div>
              <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {summaryStats.actionableRows.length} Perlu Aksi
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {summaryStats.missingBudgetCount} baru · {summaryStats.updateBudgetCount} ubah limit
              </div>
            </div>
          </div>

          {/* AI Status: Loading Skeleton / Executive Note / Error Banner */}
          {loading && !aiResult ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 p-4 space-y-2 animate-pulse">
              <div className="h-3.5 w-52 bg-slate-200 dark:bg-slate-700 rounded" />
              <div className="h-3 w-full max-w-2xl bg-slate-200 dark:bg-slate-700 rounded" />
              <div className="h-3 w-2/3 bg-slate-200 dark:bg-slate-700 rounded" />
            </div>
          ) : error ? (
            <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle className="h-4 w-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    Penyesuaian AI Gemini belum berhasil dimuat ({error})
                  </p>
                  <p className="text-rose-700/90 dark:text-rose-300/90 mt-0.5">
                    Tabel di bawah tetap menampilkan kalkulasi historis 3 bulan terakhir dan tren harga lokal agar Anda tetap dapat membuat budget.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => runProjection(true)}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Coba Lagi
              </button>
            </div>
          ) : aiResult ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 px-4 py-3.5 space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <Sparkles className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span>Ringkasan Proyeksi AI untuk {baseline.targetMonthLabel}</span>
              </div>
              <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {aiResult.headlineSummary}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                {aiResult.macroInflationNote}
              </p>
            </div>
          ) : null}

          {/* Category Projections Table */}
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left border-collapse min-w-[820px]">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <th className="py-3 px-4">Kategori & Tren Kenaikan Harga</th>
                  <th className="py-3 px-3 text-right font-mono tabular-nums">
                    {baseline.monthLabels[0]}
                  </th>
                  <th className="py-3 px-3 text-right font-mono tabular-nums">
                    {baseline.monthLabels[1]}
                  </th>
                  <th className="py-3 px-3 text-right font-mono tabular-nums">
                    {baseline.monthLabels[2]}
                  </th>
                  <th className="py-3 px-3 text-right">Rata-rata 3 Bln</th>
                  <th className="py-3 px-3 text-right">Proyeksi Budget</th>
                  <th className="py-3 px-4 text-right">Aksi Budget</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                {visibleRows.map((row) => {
                  const trendToneClass =
                    row.trendDirection === 'rising'
                      ? row.effectiveTrendPct >= 10
                        ? 'text-rose-700 dark:text-rose-400'
                        : 'text-amber-700 dark:text-amber-400'
                      : row.trendDirection === 'cooling'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-600 dark:text-slate-400';

                  const trendText =
                    row.trendDirection === 'rising'
                      ? `Naik ${row.effectiveTrendPct >= 0 ? '+' : ''}${row.effectiveTrendPct}%`
                      : row.trendDirection === 'cooling'
                      ? `Turun ${row.effectiveTrendPct}%`
                      : `Stabil ${row.effectiveTrendPct >= 0 ? '+' : ''}${row.effectiveTrendPct}%`;

                  return (
                    <tr
                      key={row.category}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/30 transition-colors align-top"
                    >
                      <td className="py-3.5 px-4 max-w-[300px]">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-semibold text-slate-900 dark:text-slate-100">
                            {row.category}
                          </span>
                          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                            ·
                          </span>
                          <span
                            className={`inline-flex items-center gap-0.5 font-mono tabular-nums font-semibold ${trendToneClass}`}
                          >
                            {row.trendDirection === 'rising' ? (
                              <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                            ) : row.trendDirection === 'cooling' ? (
                              <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <Minus className="h-3 w-3 shrink-0" />
                            )}
                            {trendText}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
                          {row.txCount3Months} transaksi · aktif {row.activeMonthsCount}/3 bln
                          {row.hasExistingBudget
                            ? ` · pagu kini ${formatterIDR.format(row.currentBudgetLimit)}`
                            : ' · belum ada budget'}
                        </div>
                        {loading && !aiResult ? (
                          <div className="h-3 w-48 bg-slate-200 dark:bg-slate-700 rounded mt-1.5 animate-pulse" />
                        ) : (
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                            {row.rationale}
                          </p>
                        )}
                      </td>

                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatterIDR.format(row.monthlyAmounts[0])}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatterIDR.format(row.monthlyAmounts[1])}
                      </td>
                      <td className="py-3.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {formatterIDR.format(row.monthlyAmounts[2])}
                      </td>

                      <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {formatterIDR.format(row.threeMonthAvg)}
                      </td>

                      <td className="py-3.5 px-3 text-right whitespace-nowrap">
                        <div className="inline-flex flex-col items-end gap-1">
                          <div className="relative flex items-center">
                            <span className="absolute left-2.5 text-[11px] font-mono text-slate-400 pointer-events-none">
                              Rp
                            </span>
                            <FormattedNumberInput
                              aria-label={`Proyeksi budget ${row.category}`}
                              value={row.effectiveLimit}
                              onChange={(_, numVal) =>
                                handleLimitChange(row.lowerKey, numVal)
                              }
                              className="w-36 pl-8 pr-2.5 py-1.5 text-right text-xs font-bold font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                            />
                          </div>
                          {row.hasOverride && (
                            <button
                              type="button"
                              onClick={() => handleResetRowLimit(row.lowerKey)}
                              className="inline-flex items-center gap-1 text-[11px] text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                            >
                              <RotateCcw className="h-3 w-3" />
                              Reset ke {formatterIDR.format(row.aiRecommendedLimit)}
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {row.isAlreadyMatched ? (
                          <span className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
                            <Check className="h-3.5 w-3.5" />
                            Budget Aktif
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() =>
                              handleApplySingle(
                                row.category,
                                row.effectiveLimit,
                                row.needsCreate
                              )
                            }
                            disabled={row.effectiveLimit <= 0}
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                              row.needsCreate
                                ? 'bg-blue-600 hover:bg-blue-700 text-white'
                                : 'bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-900'
                            }`}
                          >
                            <Plus className="h-3.5 w-3.5" />
                            {row.needsCreate ? 'Buat Budget' : 'Perbarui Budget'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Expand / Collapse Footer */}
          {rows.length > DEFAULT_VISIBLE_CATEGORIES && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={() => setShowAllRows((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                {showAllRows ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    Tampilkan Lebih Sedikit
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    Lihat Semua {rows.length} Kategori
                  </>
                )}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
};
