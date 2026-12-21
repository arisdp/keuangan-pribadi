import React from 'react';
import { motion } from 'motion/react';
import { ArrowDownRight, ArrowUpRight, TrendingUp } from 'lucide-react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  NetWorthCombinedTrendPoint,
  NetWorthTrendWithProjectionResult,
} from '../../utils/accountingEngine';

const cardVariants = {
  hidden: { opacity: 0, y: 20 },
  show: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.42,
      ease: [0.16, 1, 0.3, 1] as const,
    },
  },
};

export interface TrendNetWorthChartProps {
  trendResult: NetWorthTrendWithProjectionResult;
  currentNetWorth: number;
  isFocusMode: boolean;
  formatValue: (amount: number, isSensitive?: boolean) => string;
  formatCompactValue: (num: number, isSensitive?: boolean) => string;
}

export const TrendNetWorthChart: React.FC<TrendNetWorthChartProps> = ({
  trendResult,
  currentNetWorth,
  isFocusMode,
  formatValue,
  formatCompactValue,
}) => {
  const [showProjection, setShowProjection] = React.useState(true);

  const historicalPoints = trendResult.historicalPoints;
  const chartData = showProjection ? trendResult.points : historicalPoints;

  const firstPoint = historicalPoints[0];
  const latestPoint = historicalPoints[historicalPoints.length - 1];
  const sixMonthDelta =
    firstPoint && latestPoint
      ? latestPoint.displayNetWorth - firstPoint.displayNetWorth
      : 0;
  const sixMonthDeltaPct =
    firstPoint && Math.abs(firstPoint.displayNetWorth) > 0
      ? (sixMonthDelta / Math.abs(firstPoint.displayNetWorth)) * 100
      : 0;

  const hasNegativeValues = chartData.some((p) => p.displayNetWorth < 0);

  return (
    <motion.div
      variants={cardVariants}
      className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-600 shrink-0">
            <TrendingUp className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
              {showProjection
                ? 'Perkembangan Kekayaan Bersih (6 Bulan & Perkiraan 3 Bulan)'
                : 'Perkembangan Kekayaan Bersih (6 Bulan Terakhir)'}
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              {showProjection
                ? 'Menggabungkan tren 6 bulan terakhir dan surplus kas bulanan untuk memperkirakan 3 bulan ke depan'
                : 'Perubahan kekayaan bersih, total aset, dan total kewajiban dari riwayat transaksi Anda'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4 shrink-0">
          {/* Ringkasan Historis 6 Bulan / Proyeksi +3 Bulan */}
          <div className="flex items-center gap-4">
            <div className="text-left lg:text-right">
              <span className="text-xs font-semibold text-slate-500 block">
                Perubahan 6 Bulan
              </span>
              <div className="flex items-center gap-1 lg:justify-end">
                {sixMonthDelta >= 0 ? (
                  <ArrowUpRight className="h-4 w-4 text-emerald-700 shrink-0" />
                ) : (
                  <ArrowDownRight className="h-4 w-4 text-rose-600 shrink-0" />
                )}
                <span
                  className={`text-sm font-black font-mono tabular-nums ${
                    sixMonthDelta >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {sixMonthDelta >= 0 ? '+' : ''}
                  {formatValue(sixMonthDelta)}
                </span>
                <span className="text-xs font-mono tabular-nums font-bold text-slate-500">
                  ({sixMonthDeltaPct >= 0 ? '+' : ''}
                  {sixMonthDeltaPct.toFixed(1)}%)
                </span>
              </div>
            </div>

            {showProjection && (
              <div className="text-left lg:text-right border-l border-slate-200 pl-4">
                <span className="text-xs font-semibold text-blue-600 block">
                  Proyeksi +3 Bulan
                </span>
                <div className="flex items-center gap-1.5 lg:justify-end">
                  <span
                    className={`text-sm font-black font-mono tabular-nums ${
                      trendResult.projectedNetWorth3M >= 0 ? 'text-slate-900' : 'text-rose-600'
                    }`}
                  >
                    {formatValue(trendResult.projectedNetWorth3M)}
                  </span>
                  <span
                    className={`text-xs font-mono tabular-nums font-bold ${
                      trendResult.projectedDeltaAmount >= 0 ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    ({trendResult.projectedDeltaAmount >= 0 ? '+' : ''}
                    {trendResult.projectedDeltaPct.toFixed(1)}%)
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Segmented Toggle: Historis vs Proyeksi +3 Bln */}
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
            <button
              type="button"
              aria-pressed={!showProjection}
              onClick={() => setShowProjection(false)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                !showProjection
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Historis 6 Bln
            </button>
            <button
              type="button"
              aria-pressed={showProjection}
              onClick={() => setShowProjection(true)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer ${
                showProjection
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Proyeksi +3 Bln
            </button>
          </div>
        </div>
      </div>

      <div className="h-72 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 12, right: 20, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
            <XAxis
              dataKey="monthLabel"
              tick={{ fill: '#64748b', fontSize: 11, fontWeight: 600 }}
              axisLine={{ stroke: '#e2e8f0' }}
              tickLine={false}
            />
            <YAxis
              tickFormatter={(val) =>
                isFocusMode ? '•••' : formatCompactValue(Number(val)) || '0'
              }
              tick={{ fill: '#64748b', fontSize: 11 }}
              axisLine={{ stroke: '#e2e8f0' }}
              tickLine={false}
              width={64}
            />
            {hasNegativeValues && (
              <ReferenceLine y={0} stroke="#cbd5e1" strokeDasharray="4 4" />
            )}
            {showProjection && trendResult.currentMonthLabel && (
              <ReferenceLine
                x={trendResult.currentMonthLabel}
                stroke="#94a3b8"
                strokeDasharray="3 3"
                label={{
                  value: 'Hari Ini',
                  position: 'top',
                  fill: '#64748b',
                  fontSize: 10,
                  fontWeight: 700,
                }}
              />
            )}
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const point = payload[0].payload as NetWorthCombinedTrendPoint;
                return (
                  <div className="bg-white border border-slate-200 rounded-xl shadow-lg p-3 text-xs space-y-1.5 min-w-[230px]">
                    <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1.5">
                      <div>
                        <span className="font-extrabold text-slate-900 block">
                          {point.monthLabel}
                        </span>
                        <span
                          className={`text-xs font-bold ${
                            point.isProjection ? 'text-blue-600' : 'text-slate-400'
                          }`}
                        >
                          {point.isProjection ? 'Proyeksi 3 Bulan' : 'Realisasi Historis'}
                        </span>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-400">
                        s.d. {point.cutoffDate}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-slate-600 font-semibold">
                        {point.isProjection ? 'Perkiraan Kekayaan Bersih' : 'Kekayaan Bersih'}
                      </span>
                      <span
                        className={`font-mono tabular-nums font-black ${
                          point.displayNetWorth >= 0 ? 'text-slate-900' : 'text-rose-600'
                        }`}
                      >
                        {formatValue(point.displayNetWorth)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-blue-600 font-semibold">
                        {point.isProjection ? 'Est. Total Aset' : 'Total Aset'}
                      </span>
                      <span className="font-mono tabular-nums font-bold text-blue-700">
                        {formatValue(point.displayAssets)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-4">
                      <span className="text-rose-600 font-semibold">
                        {point.isProjection ? 'Est. Kewajiban' : 'Total Kewajiban'}
                      </span>
                      <span className="font-mono tabular-nums font-bold text-rose-600">
                        {formatValue(point.displayDebts)}
                      </span>
                    </div>
                    {point.isProjection && (
                      <div className="pt-1 border-t border-slate-100 text-xs text-slate-500">
                        Laju campuran:{' '}
                        <span className="font-mono tabular-nums font-bold text-slate-700">
                          {trendResult.blendedMonthlyGrowth >= 0 ? '+' : ''}
                          {formatValue(trendResult.blendedMonthlyGrowth)}/bln
                        </span>
                      </div>
                    )}
                  </div>
                );
              }}
            />
            <Legend
              iconType="plainline"
              wrapperStyle={{ fontSize: '12px', fontWeight: 600, paddingTop: '10px' }}
            />
            <Line
              type="monotone"
              dataKey="netWorth"
              name="Kekayaan Bersih"
              stroke={currentNetWorth >= 0 ? '#0f172a' : '#dc2626'}
              strokeWidth={3}
              dot={{ r: 4, fill: '#ffffff', strokeWidth: 2 }}
              activeDot={{ r: 6 }}
              connectNulls={false}
            />
            <Line
              type="monotone"
              dataKey="assets"
              name="Total Aset"
              stroke="#2563eb"
              strokeWidth={2}
              dot={{ r: 3, fill: '#ffffff', strokeWidth: 2 }}
              activeDot={{ r: 5 }}
              connectNulls={false}
            />
            <Line
              type="monotone"
              dataKey="debts"
              name="Total Kewajiban"
              stroke="#e11d48"
              strokeWidth={2}
              strokeDasharray="5 4"
              dot={{ r: 3, fill: '#ffffff', strokeWidth: 2 }}
              activeDot={{ r: 5 }}
              connectNulls={false}
            />
            {showProjection && (
              <>
                <Line
                  type="monotone"
                  dataKey="projectedNetWorth"
                  name="Perkiraan Kekayaan Bersih (+3 Bln)"
                  stroke={trendResult.projectedNetWorth3M >= 0 ? '#0f172a' : '#dc2626'}
                  strokeWidth={2.5}
                  strokeDasharray="6 4"
                  dot={{ r: 4, fill: '#ffffff', strokeWidth: 2 }}
                  activeDot={{ r: 6 }}
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="projectedAssets"
                  name="Proyeksi Aset"
                  stroke="#3b82f6"
                  strokeWidth={1.75}
                  strokeDasharray="5 4"
                  dot={{ r: 3, fill: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 5 }}
                  legendType="none"
                  connectNulls={false}
                />
                <Line
                  type="monotone"
                  dataKey="projectedDebts"
                  name="Proyeksi Kewajiban"
                  stroke="#fb7185"
                  strokeWidth={1.75}
                  strokeDasharray="3 3"
                  dot={{ r: 3, fill: '#ffffff', strokeWidth: 1.5 }}
                  activeDot={{ r: 5 }}
                  legendType="none"
                  connectNulls={false}
                />
              </>
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>

      {showProjection && (
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500">
          <span>
            Basis proyeksi: Regresi tren 6 bln (
            <span className="font-mono tabular-nums font-bold text-slate-700">
              {trendResult.historicalSlopeMonthly >= 0 ? '+' : ''}
              {formatValue(trendResult.historicalSlopeMonthly)}/bln
            </span>
            ) · Rata-rata arus kas (
            <span className="font-mono tabular-nums font-bold text-slate-700">
              {trendResult.avgNetCashFlowMonthly >= 0 ? '+' : ''}
              {formatValue(trendResult.avgNetCashFlowMonthly)}/bln
            </span>
            )
          </span>
          <span>
            Estimasi laju bersih:{' '}
            <span
              className={`font-mono tabular-nums font-bold ${
                trendResult.blendedMonthlyGrowth >= 0 ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {trendResult.blendedMonthlyGrowth >= 0 ? '+' : ''}
              {formatValue(trendResult.blendedMonthlyGrowth)}/bln
            </span>
          </span>
        </div>
      )}
    </motion.div>
  );
};
