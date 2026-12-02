import React, { useMemo, useState } from 'react';
import {
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  ReferenceLine,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  AlertTriangle,
  CheckCircle2,
  SlidersHorizontal,
  Plus,
} from 'lucide-react';
import { CategoryBudget, Transaction } from '../types';
import {
  buildSixMonthSpendingVsBudget,
  MonthlyBudgetStatus,
  SpendingVsBudgetMonthPoint,
} from '../utils/spendingTrends';

interface SpendingTrendsSectionProps {
  transactions: Transaction[];
  budgets: CategoryBudget[];
  isFocusMode: boolean;
  formatValue: (val: number) => string;
  formatCompactValue: (val: number) => string;
  onOpenBudgetTab: () => void;
  onOpenTransactionsTab: () => void;
}

const STATUS_META: Record<
  MonthlyBudgetStatus,
  { barFill: string; label: string; textClass: string }
> = {
  under: {
    barFill: '#0f766e',
    label: 'Sesuai Anggaran',
    textClass: 'text-emerald-700',
  },
  near: {
    barFill: '#d97706',
    label: 'Mendekati Batas',
    textClass: 'text-amber-700',
  },
  over: {
    barFill: '#dc2626',
    label: 'Melebihi Anggaran',
    textClass: 'text-rose-700',
  },
  'no-budget': {
    barFill: '#475569',
    label: 'Tanpa Target',
    textClass: 'text-slate-600',
  },
};

export const SpendingTrendsSection: React.FC<SpendingTrendsSectionProps> = ({
  transactions,
  budgets,
  isFocusMode,
  formatValue,
  formatCompactValue,
  onOpenBudgetTab,
  onOpenTransactionsTab,
}) => {
  const [viewMode, setViewMode] = useState<'chart' | 'table'>('chart');

  const trends = useMemo(
    () => buildSixMonthSpendingVsBudget(transactions, budgets),
    [transactions, budgets]
  );

  const yAxisMax = useMemo(() => {
    const maxVal = trends.months.reduce(
      (acc, m) => Math.max(acc, m.spending, m.budget),
      0
    );
    return maxVal <= 0 ? 1000000 : Math.ceil(maxVal * 1.18);
  }, [trends.months]);

  const patternCopy = useMemo(() => {
    if (trends.trendDirection === 'rising' && trends.recentVsPriorTrendPct !== null) {
      return {
        label: `+${trends.recentVsPriorTrendPct.toFixed(1)}% (Naik)`,
        sub: '3 bln terakhir vs 3 bln awal',
        toneClass: 'text-rose-700',
        Icon: TrendingUp,
      };
    }
    if (trends.trendDirection === 'falling' && trends.recentVsPriorTrendPct !== null) {
      return {
        label: `${trends.recentVsPriorTrendPct.toFixed(1)}% (Hemat)`,
        sub: '3 bln terakhir vs 3 bln awal',
        toneClass: 'text-emerald-700',
        Icon: TrendingDown,
      };
    }
    if (trends.trendDirection === 'stable' && trends.recentVsPriorTrendPct !== null) {
      return {
        label: `${trends.recentVsPriorTrendPct >= 0 ? '+' : ''}${trends.recentVsPriorTrendPct.toFixed(1)}% (Stabil)`,
        sub: '3 bln terakhir vs 3 bln awal',
        toneClass: 'text-slate-800',
        Icon: Minus,
      };
    }
    return {
      label: 'Data Awal',
      sub: 'Perlu histori >3 bulan',
      toneClass: 'text-slate-600',
      Icon: Minus,
    };
  }, [trends.trendDirection, trends.recentVsPriorTrendPct]);

  const PatternIcon = patternCopy.Icon;

  return (
    <section
      aria-label="Spending Trends 6 Bulan Terakhir"
      className="bg-white rounded-xl border border-slate-200 p-6 space-y-6"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-900 tracking-tight">
            Spending Trends · Pengeluaran vs Anggaran (6 Bulan Terakhir)
          </h2>
          <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
            Bandingkan total pengeluaran bulanan dengan batas anggaran selama 6 bulan terakhir untuk mengidentifikasi pola konsumsi jangka panjang.
          </p>
        </div>

        {/* Segmented Control (Functional View Mode Toggle) */}
        <div
          role="tablist"
          aria-label="Mode tampilan Spending Trends"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'chart'}
            onClick={() => setViewMode('chart')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
              viewMode === 'chart'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Grafik 6 Bulan
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === 'table'}
            onClick={() => setViewMode('table')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
              viewMode === 'table'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tabel Ringkasan
          </button>
        </div>
      </div>

      {/* 4-Column Flat Metric Strip with Hairline Dividers */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-slate-200 border-y border-slate-200 py-4 gap-y-4 lg:gap-y-0">
        <div className="pr-4">
          <div className="text-xs font-medium text-slate-500">
            Rata-rata Pengeluaran / Bln
          </div>
          <div className="mt-1 text-lg font-bold text-slate-900 font-mono tabular-nums">
            {formatValue(trends.averageMonthlySpending)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
            Total 6 bln: {formatCompactValue(trends.totalSpending6Months)}
          </div>
        </div>

        <div className="lg:px-5 pr-4">
          <div className="text-xs font-medium text-slate-500">
            Batas Anggaran Bulanan
          </div>
          <div className="mt-1 text-lg font-bold text-slate-900 font-mono tabular-nums">
            {trends.hasBudgetConfigured
              ? formatValue(trends.monthlyBudgetTarget)
              : 'Belum diatur'}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {trends.hasBudgetConfigured
              ? `Akumulasi 6 bln: ${formatCompactValue(trends.totalBudget6Months)}`
              : 'Tetapkan target di tab Anggaran'}
          </div>
        </div>

        <div className="lg:px-5 pr-4 pt-3 lg:pt-0">
          <div className="text-xs font-medium text-slate-500">
            Disiplin Anggaran (6 Bln)
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-lg font-bold font-mono tabular-nums">
            {!trends.hasBudgetConfigured ? (
              <span className="text-slate-600">—</span>
            ) : trends.monthsOverBudget === 0 ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span className="text-emerald-700">6/6 Terkendali</span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
                <span className="text-rose-700">
                  {trends.monthsOverBudget}/6 Melebihi
                </span>
              </>
            )}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {trends.hasBudgetConfigured
              ? trends.cumulativeVariance6Months <= 0
                ? `Hemat ${formatCompactValue(Math.abs(trends.cumulativeVariance6Months))} vs target`
                : `Defisit ${formatCompactValue(trends.cumulativeVariance6Months)} vs target`
              : 'Aktif setelah anggaran dibuat'}
          </div>
        </div>

        <div className="lg:pl-5 pt-3 lg:pt-0">
          <div className="text-xs font-medium text-slate-500">
            Pola Konsumsi Jangka Panjang
          </div>
          <div
            className={`mt-1 flex items-center gap-1.5 text-lg font-bold font-mono tabular-nums ${patternCopy.toneClass}`}
          >
            <PatternIcon className="h-4 w-4 shrink-0" />
            <span>{patternCopy.label}</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">{patternCopy.sub}</div>
        </div>
      </div>

      {/* Actionable Prompt when Budget is Not Configured */}
      {!trends.hasBudgetConfigured && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 px-4 rounded-lg bg-slate-50 border border-slate-200">
          <div className="text-xs text-slate-700 leading-relaxed">
            <span className="font-semibold text-slate-900">
              Batas anggaran pengeluaran belum ditetapkan.
            </span>{' '}
            Atur anggaran kategori pengeluaran agar garis perbandingan anggaran tampil pada grafik Spending Trends.
          </div>
          <button
            type="button"
            onClick={onOpenBudgetTab}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Atur Anggaran</span>
          </button>
        </div>
      )}

      {/* Main Content: Empty State vs Chart vs Table */}
      {!trends.hasAnySpending && !trends.hasBudgetConfigured ? (
        <div className="py-12 px-4 text-center space-y-3 border border-dashed border-slate-200 rounded-lg">
          <p className="text-sm font-semibold text-slate-800">
            Belum ada data pengeluaran dalam 6 bulan terakhir
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
            Catat transaksi pengeluaran pertama Anda atau tetapkan anggaran bulanan untuk mulai memantau tren konsumsi jangka panjang.
          </p>
          <div className="flex items-center justify-center gap-2 pt-1">
            <button
              type="button"
              onClick={onOpenTransactionsTab}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Catat Transaksi</span>
            </button>
            <button
              type="button"
              onClick={onOpenBudgetTab}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Atur Anggaran</span>
            </button>
          </div>
        </div>
      ) : viewMode === 'chart' ? (
        <div className="space-y-4">
          {/* Clean Unboxed Legend Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-teal-700 inline-block" />
                <span>Pengeluaran Sesuai Target</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" />
                <span>Mendekati Batas (≥85%)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 inline-block" />
                <span>Melebihi Anggaran</span>
              </span>
              {trends.hasBudgetConfigured && (
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-4 h-0.5 bg-blue-600 inline-block" />
                  <span>Garis Batas Anggaran</span>
                </span>
              )}
            </div>
            {trends.highestSpendingMonth && (
              <div className="text-slate-500 tabular-nums">
                Puncak: <span className="font-semibold text-slate-800">{trends.highestSpendingMonth.fullMonthLabel}</span>{' '}
                ({formatCompactValue(trends.highestSpendingMonth.spending)})
              </div>
            )}
          </div>

          {/* Recharts ComposedChart: Monthly Total Spending (Bar) vs Budget (Line) */}
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={trends.months}
                margin={{ top: 14, right: 16, left: 0, bottom: 4 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="#e2e8f0"
                  vertical={false}
                />
                <XAxis
                  dataKey="monthLabel"
                  tick={{ fill: '#475569', fontSize: 11, fontWeight: 600 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, yAxisMax]}
                  tickFormatter={(val: number) =>
                    isFocusMode
                      ? '•••'
                      : val >= 1000000
                        ? `${(val / 1000000).toFixed(1)}jt`
                        : val >= 1000
                          ? `${Math.round(val / 1000)}rb`
                          : String(val)
                  }
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={54}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(241, 245, 249, 0.7)' }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const point = payload[0].payload as SpendingVsBudgetMonthPoint;
                    const statusInfo = STATUS_META[point.status];

                    return (
                      <div className="bg-white border border-slate-200 rounded-lg shadow-md p-3 text-xs space-y-2 min-w-[220px]">
                        <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1.5">
                          <span className="font-bold text-slate-900">
                            {point.fullMonthLabel}
                            {point.isCurrentMonth ? ' (Bulan Ini)' : ''}
                          </span>
                          <span className={`font-semibold ${statusInfo.textClass}`}>
                            {statusInfo.label}
                          </span>
                        </div>

                        <div className="space-y-1 font-mono tabular-nums">
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-slate-500 font-sans">Pengeluaran</span>
                            <span className="font-bold text-slate-900">
                              {formatValue(point.spending)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-4">
                            <span className="text-slate-500 font-sans">Anggaran</span>
                            <span className="font-semibold text-blue-700">
                              {point.budget > 0 ? formatValue(point.budget) : 'Belum diatur'}
                            </span>
                          </div>
                          {point.budget > 0 && (
                            <>
                              <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100">
                                <span className="text-slate-500 font-sans">
                                  {point.variance > 0 ? 'Kelebihan' : 'Sisa Anggaran'}
                                </span>
                                <span
                                  className={`font-bold ${
                                    point.variance > 0 ? 'text-rose-700' : 'text-emerald-700'
                                  }`}
                                >
                                  {point.variance > 0 ? '+' : '-'}
                                  {formatValue(Math.abs(point.variance))}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-slate-500 font-sans">Realisasi</span>
                                <span className="font-semibold text-slate-700">
                                  {point.utilizationPct !== null
                                    ? `${point.utilizationPct.toFixed(1)}%`
                                    : '-'}
                                </span>
                              </div>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  }}
                />

                {trends.averageMonthlySpending > 0 && (
                  <ReferenceLine
                    y={trends.averageMonthlySpending}
                    stroke="#94a3b8"
                    strokeDasharray="4 4"
                    label={{
                      value: 'Rata-rata',
                      position: 'insideTopRight',
                      fill: '#64748b',
                      fontSize: 10,
                      fontWeight: 600,
                    }}
                  />
                )}

                <Bar
                  dataKey="spending"
                  name="Total Pengeluaran"
                  radius={[5, 5, 0, 0]}
                  maxBarSize={46}
                >
                  {trends.months.map((entry) => (
                    <Cell
                      key={entry.monthKey}
                      fill={STATUS_META[entry.status].barFill}
                      fillOpacity={entry.isCurrentMonth ? 1 : 0.88}
                    />
                  ))}
                </Bar>

                {trends.hasBudgetConfigured && (
                  <Line
                    type="monotone"
                    dataKey="budget"
                    name="Batas Anggaran"
                    stroke="#2563eb"
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                    dot={{ r: 3.5, fill: '#ffffff', stroke: '#2563eb', strokeWidth: 2 }}
                    activeDot={{ r: 5.5, fill: '#2563eb', stroke: '#ffffff', strokeWidth: 2 }}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : (
        /* High-Density Tabular Breakdown View */
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                <th className="py-2.5 pr-4">Bulan</th>
                <th className="py-2.5 px-3 text-right">Total Pengeluaran</th>
                <th className="py-2.5 px-3 text-right">Anggaran</th>
                <th className="py-2.5 px-3 text-right">Selisih</th>
                <th className="py-2.5 px-3 text-right">Realisasi</th>
                <th className="py-2.5 pl-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {trends.months.map((row) => {
                const statusInfo = STATUS_META[row.status];
                return (
                  <tr
                    key={row.monthKey}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="py-2.5 pr-4 font-semibold text-slate-800 whitespace-nowrap">
                      {row.fullMonthLabel}
                      {row.isCurrentMonth && (
                        <span className="ml-1.5 text-slate-400 font-normal">
                          · Berjalan
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                      {formatValue(row.spending)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {row.budget > 0 ? formatValue(row.budget) : '—'}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                        row.budget <= 0
                          ? 'text-slate-400'
                          : row.variance > 0
                            ? 'text-rose-700'
                            : 'text-emerald-700'
                      }`}
                    >
                      {row.budget > 0
                        ? `${row.variance > 0 ? '+' : '-'}${formatValue(Math.abs(row.variance))}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {row.utilizationPct !== null
                        ? `${row.utilizationPct.toFixed(1)}%`
                        : '—'}
                    </td>
                    <td
                      className={`py-2.5 pl-3 text-right font-semibold whitespace-nowrap ${statusInfo.textClass}`}
                    >
                      {statusInfo.label}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
