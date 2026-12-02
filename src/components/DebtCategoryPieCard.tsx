import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
} from 'recharts';
import { PieChart as PieChartIcon, RotateCcw } from 'lucide-react';
import { Debt } from '../types';
import {
  buildDebtCategoryComposition,
  DebtCategorySlice,
} from '../utils/debtStrategyAnalytics';

interface DebtCategoryPieCardProps {
  activeDebts: Debt[];
  formatterIDR: Intl.NumberFormat;
  formatCompactIDR: (value: number) => string;
}

export const DebtCategoryPieCard: React.FC<DebtCategoryPieCardProps> = ({
  activeDebts,
  formatterIDR,
  formatCompactIDR,
}) => {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);

  const composition = useMemo(
    () => buildDebtCategoryComposition(activeDebts),
    [activeDebts]
  );

  const activeSlice: DebtCategorySlice | null = useMemo(() => {
    if (!selectedCategory) return null;
    return composition.slices.find((s) => s.category === selectedCategory) || null;
  }, [composition.slices, selectedCategory]);

  const handleToggleCategory = (category: string) => {
    setSelectedCategory((prev) => (prev === category ? null : category));
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <PieChartIcon className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-sm">
              Komposisi Proporsi Saldo Hutang per Kategori
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Gabungan saldo pinjaman aktif (KPR, Bank/KTA, Kendaraan) dan tagihan berjalan Kartu Kredit serta PayLater.
            </p>
          </div>
        </div>

        {activeSlice && (
          <button
            type="button"
            onClick={() => setSelectedCategory(null)}
            className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Semua Kategori
          </button>
        )}
      </div>

      {composition.slices.length === 0 ? (
        <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 rounded-lg">
          <p className="text-sm font-semibold text-slate-700">
            Portofolio Bebas Hutang Aktif
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Belum ada saldo pinjaman, KPR, Kartu Kredit, atau PayLater yang aktif. Catat kewajiban pada formulir atau kalkulator KPR di bawah untuk melihat proporsi kategorinya di sini.
          </p>
        </div>
      ) : (
        <>
          {/* Main 12-Col Split: Donut Chart + Category Breakdown List */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            {/* Donut Pie Chart (5 cols) */}
            <div className="lg:col-span-5 flex flex-col items-center">
              <div className="w-full h-[260px] relative">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={composition.slices}
                      dataKey="balance"
                      nameKey="category"
                      cx="50%"
                      cy="50%"
                      innerRadius={66}
                      outerRadius={104}
                      paddingAngle={composition.slices.length > 1 ? 2.5 : 0}
                      isAnimationActive={false}
                      onClick={(_, index) => {
                        const slice = composition.slices[index];
                        if (slice) {
                          handleToggleCategory(slice.category);
                        }
                      }}
                    >
                      {composition.slices.map((slice) => {
                        const isSelected = selectedCategory === slice.category;
                        const isDimmed = selectedCategory !== null && !isSelected;
                        return (
                          <Cell
                            key={slice.category}
                            fill={slice.color}
                            fillOpacity={isDimmed ? 0.35 : 1}
                            stroke={isSelected ? '#0f172a' : '#ffffff'}
                            strokeWidth={isSelected ? 2 : 1.5}
                            className="cursor-pointer transition-opacity"
                          />
                        );
                      })}
                    </Pie>
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const slice = payload[0]?.payload as DebtCategorySlice | undefined;
                        if (!slice) return null;
                        return (
                          <div className="bg-slate-900 text-white rounded-lg p-3 shadow-lg border border-slate-800 text-xs space-y-1.5 min-w-[205px]">
                            <div className="font-bold text-slate-100 border-b border-slate-700 pb-1">
                              {slice.category}
                            </div>
                            <div className="flex justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-300 font-sans">Saldo</span>
                              <span className="font-bold text-white">
                                {formatterIDR.format(slice.balance)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-300 font-sans">Proporsi</span>
                              <span className="font-bold text-emerald-300">
                                {slice.percentage.toFixed(1)}%
                              </span>
                            </div>
                            <div className="flex justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-300 font-sans">Rata-rata Efektif</span>
                              <span className="font-semibold text-amber-300">
                                {slice.weightedApr.toFixed(1)}% / thn
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 pt-0.5">
                              {slice.count} kewajiban aktif · Klik untuk rincian
                            </div>
                          </div>
                        );
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>

                {/* Center KPI Readout */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center px-6">
                  <span className="text-[11px] font-medium text-slate-500">
                    {activeSlice ? activeSlice.category : 'Total Kewajiban'}
                  </span>
                  <span className="text-base font-bold text-slate-900 font-mono tabular-nums mt-0.5">
                    {formatCompactIDR(
                      activeSlice ? activeSlice.balance : composition.totalBalance
                    )}
                  </span>
                  <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                    {activeSlice
                      ? `${activeSlice.percentage.toFixed(1)}% · ${activeSlice.count} item`
                      : `${composition.totalCount} item aktif`}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 text-center">
                Klik potongan diagram atau baris kategori untuk melihat rincian tiap pinjaman.
              </p>
            </div>

            {/* Category Breakdown Table (7 cols) */}
            <div className="lg:col-span-7 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-[11px] font-semibold text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Kategori Hutang</th>
                    <th className="py-2 px-3 text-right font-mono tabular-nums">Rata-rata APR</th>
                    <th className="py-2 px-3 text-right font-mono tabular-nums">Saldo Aktif</th>
                    <th className="py-2 pl-3 text-right font-mono tabular-nums">Proporsi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {composition.slices.map((slice) => {
                    const isSelected = selectedCategory === slice.category;
                    return (
                      <tr
                        key={slice.category}
                        onClick={() => handleToggleCategory(slice.category)}
                        className={`cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-slate-100/90'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 pr-3">
                          <div className="flex items-center gap-2.5">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: slice.color }}
                              aria-hidden="true"
                            />
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900 truncate">
                                {slice.category}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {slice.count} kewajiban aktif
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600">
                          {slice.weightedApr.toFixed(1)}%
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {formatterIDR.format(slice.balance)}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <div className="font-mono tabular-nums font-bold text-slate-900">
                            {slice.percentage.toFixed(1)}%
                          </div>
                          <div className="w-20 h-1.5 bg-slate-100 rounded-full overflow-hidden ml-auto mt-1">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${Math.min(100, Math.max(2, slice.percentage))}%`,
                                backgroundColor: slice.color,
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Drill-down Panel when a category slice is clicked */}
          {activeSlice && (
            <div className="border-t border-slate-200 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-bold text-slate-900">
                  Rincian Kewajiban: {activeSlice.category}
                </div>
                <div className="text-slate-500 font-mono tabular-nums">
                  {activeSlice.count} item · Total {formatterIDR.format(activeSlice.balance)} ({activeSlice.percentage.toFixed(1)}% dari total hutang)
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {activeSlice.items.map((item) => (
                  <div
                    key={item.id}
                    className="p-3 rounded-lg border border-slate-200 bg-slate-50/70 space-y-1"
                  >
                    <div className="font-semibold text-slate-900 text-xs truncate">
                      {item.name}
                    </div>
                    <div className="flex items-baseline justify-between gap-2 font-mono tabular-nums">
                      <span className="text-sm font-bold text-slate-900">
                        {formatterIDR.format(item.balance)}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-600">
                        {item.shareWithinCategoryPct.toFixed(1)}% kategori
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                      Bunga {item.effectiveApr.toFixed(1)}% ef. · Cicilan {formatterIDR.format(item.minPayment)}/bln
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
