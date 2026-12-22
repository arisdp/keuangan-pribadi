import React, { useMemo, useState } from 'react';
import {
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { ChevronDown, ChevronUp, PieChart as PieChartIcon } from 'lucide-react';
import { KprCoaMappingConfig, Transaction } from '../../types';
import { CategoryNode } from '../../categoryHierarchy';
import { formatterIDR } from '../../utils/formatters';
import {
  buildCurrentMonthSpendingBreakdown,
  SpendingBreakdownChartSlice,
} from '../../utils/spendingBreakdown';

interface SpendingBreakdownCardProps {
  transactions: Transaction[];
  kprCoaMapping?: KprCoaMappingConfig;
  masterCategories?: CategoryNode[];
}

export const SpendingBreakdownCard: React.FC<SpendingBreakdownCardProps> = ({
  transactions,
  kprCoaMapping,
  masterCategories,
}) => {
  const [activeSliceIndex, setActiveSliceIndex] = useState<number | null>(null);
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);

  const breakdown = useMemo(
    () => buildCurrentMonthSpendingBreakdown(transactions, kprCoaMapping, new Date(), masterCategories),
    [transactions, kprCoaMapping, masterCategories]
  );

  const activeSlice: SpendingBreakdownChartSlice | null =
    activeSliceIndex !== null && breakdown.chartSlices[activeSliceIndex]
      ? breakdown.chartSlices[activeSliceIndex]
      : null;

  return (
    <section
      aria-label="Spending Breakdown Bulan Ini"
      className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-base font-bold text-slate-900 tracking-tight">
            Spending Breakdown · Distribusi Pengeluaran Bulan Ini
          </h2>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>{breakdown.periodLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {breakdown.categories.length} kategori
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {breakdown.totalTransactions} transaksi
            </span>
            {isCollapsed && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  Total {formatterIDR.format(breakdown.totalExpenses)}
                </span>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => setIsCollapsed((prev) => !prev)}
          aria-expanded={!isCollapsed}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
        >
          {isCollapsed ? (
            <>
              <ChevronDown className="h-3.5 w-3.5" />
              <span>Tampilkan Grafik</span>
            </>
          ) : (
            <>
              <ChevronUp className="h-3.5 w-3.5" />
              <span>Sembunyikan</span>
            </>
          )}
        </button>
      </div>

      {/* Collapsible Content */}
      {!isCollapsed && (
        <>
          {breakdown.totalExpenses <= 0 ? (
            <div className="py-10 px-4 text-center border border-dashed border-slate-200 rounded-lg space-y-2">
              <div className="inline-flex items-center justify-center w-10 h-10 rounded-lg bg-slate-100 text-slate-400">
                <PieChartIcon className="h-5 w-5" />
              </div>
              <p className="text-sm font-semibold text-slate-800">
                Belum ada pengeluaran operasional pada {breakdown.periodLabel}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                Distribusi pengeluaran per kategori akan muncul otomatis setelah transaksi pengeluaran bulan ini tercatat di Jurnal Transaksi.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center border-t border-slate-200 pt-5">
              {/* Left Column: Recharts Donut Chart + Centered KPI Callout */}
              <div className="lg:col-span-5 relative h-[270px] w-full flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={breakdown.chartSlices}
                      dataKey="amount"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={74}
                      outerRadius={108}
                      paddingAngle={2}
                      stroke="#ffffff"
                      strokeWidth={2}
                      onMouseEnter={(_, index) => setActiveSliceIndex(index)}
                      onMouseLeave={() => setActiveSliceIndex(null)}
                      onClick={(_, index) =>
                        setActiveSliceIndex((prev) => (prev === index ? null : index))
                      }
                    >
                      {breakdown.chartSlices.map((slice, idx) => {
                        const isDimmed =
                          activeSliceIndex !== null && activeSliceIndex !== idx;
                        return (
                          <Cell
                            key={slice.name}
                            fill={slice.color}
                            fillOpacity={isDimmed ? 0.35 : 1}
                            style={{ cursor: 'pointer', transition: 'fill-opacity 160ms ease' }}
                          />
                        );
                      })}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const slice = payload[0].payload as SpendingBreakdownChartSlice;
                        return (
                          <div className="bg-white border border-slate-200 rounded-lg shadow-md px-3 py-2 text-xs space-y-1 min-w-[190px]">
                            <div className="flex items-center gap-2 font-semibold text-slate-900">
                              <span
                                className="w-2.5 h-2.5 rounded-xs shrink-0"
                                style={{ backgroundColor: slice.color }}
                              />
                              <span className="truncate">{slice.name}</span>
                            </div>
                            <div className="flex items-center justify-between gap-4 font-mono tabular-nums pt-0.5">
                              <span className="text-slate-500 font-sans">Total</span>
                              <span className="font-bold text-slate-900">
                                {formatterIDR.format(slice.amount)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-500 font-sans">Porsi</span>
                              <span className="font-semibold text-slate-700">
                                {slice.percentage.toFixed(1)}% · {slice.transactionCount} trx
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                {/* Center Donut Readout (pointer-events-none so hover stays on slices) */}
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                  <span className="text-xs font-medium text-slate-500 max-w-[130px] truncate">
                    {activeSlice ? activeSlice.name : 'Total Pengeluaran'}
                  </span>
                  <span className="mt-0.5 text-sm sm:text-base font-bold text-slate-900 font-mono tabular-nums">
                    {formatterIDR.format(
                      activeSlice ? activeSlice.amount : breakdown.totalExpenses
                    )}
                  </span>
                  <span className="mt-0.5 text-xs font-mono tabular-nums text-slate-500">
                    {activeSlice
                      ? `${activeSlice.percentage.toFixed(1)}% dari total`
                      : breakdown.periodLabel}
                  </span>
                </div>
              </div>

              {/* Right Column: Ranked Category Breakdown List */}
              <div className="lg:col-span-7 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 pb-2 border-b border-slate-200">
                  <span className="font-semibold text-slate-700">
                    Rincian Kategori Pengeluaran
                  </span>
                  <span>Nominal & Porsi (%)</span>
                </div>

                <div className="max-h-[250px] overflow-y-auto divide-y divide-slate-100 pr-1">
                  {breakdown.categories.map((cat) => {
                    const isHighlighted =
                      activeSliceIndex !== null &&
                      activeSliceIndex === cat.chartSliceIndex;
                    return (
                      <button
                        key={cat.name}
                        type="button"
                        onMouseEnter={() => setActiveSliceIndex(cat.chartSliceIndex)}
                        onMouseLeave={() => setActiveSliceIndex(null)}
                        onFocus={() => setActiveSliceIndex(cat.chartSliceIndex)}
                        onBlur={() => setActiveSliceIndex(null)}
                        onClick={() =>
                          setActiveSliceIndex((prev) =>
                            prev === cat.chartSliceIndex ? null : cat.chartSliceIndex
                          )
                        }
                        className={`w-full text-left py-2.5 px-2.5 rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                          isHighlighted ? 'bg-slate-100/90' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: cat.color }}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-800 truncate">
                                {cat.name}
                              </div>
                              <div className="text-xs text-slate-500 font-mono tabular-nums">
                                {cat.transactionCount} transaksi
                                {cat.isGroupedInOthers ? ' · grup Lainnya' : ''}
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0 font-mono tabular-nums">
                            <div className="text-xs font-bold text-slate-900">
                              {formatterIDR.format(cat.amount)}
                            </div>
                            <div className="text-xs font-medium text-slate-500">
                              {cat.percentage.toFixed(1)}%
                            </div>
                          </div>
                        </div>

                        {/* Thin Proportional Share Bar */}
                        <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all duration-200"
                            style={{
                              width: `${Math.min(100, Math.max(2, cat.percentage))}%`,
                              backgroundColor: cat.color,
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
};
