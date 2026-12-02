import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import { TrendingDown } from 'lucide-react';
import { Debt, Transaction } from '../types';
import {
  buildActiveLoansBalanceTimeline,
  LoanTrendHorizon,
  LoanTrendScenario,
} from '../utils/debtStrategyAnalytics';

interface LoanBalanceTrendChartProps {
  activeDebts: Debt[];
  transactions: Transaction[];
  strategy: 'avalanche' | 'snowball';
  simExtraMonthly: number;
  simLumpSum: number;
  formatterIDR: Intl.NumberFormat;
  formatCompactIDR: (val: number) => string;
}

export const LoanBalanceTrendChart: React.FC<LoanBalanceTrendChartProps> = ({
  activeDebts,
  transactions,
  strategy,
  simExtraMonthly,
  simLumpSum,
  formatterIDR,
  formatCompactIDR,
}) => {
  const [horizonMode, setHorizonMode] = useState<LoanTrendHorizon>('36m');
  const [scenario, setScenario] = useState<LoanTrendScenario>('whatif');
  const [selectedDebtId, setSelectedDebtId] = useState<string>('all');

  const safeSelectedDebtId = useMemo(() => {
    if (selectedDebtId === 'all') return 'all';
    return activeDebts.some((d) => d.id === selectedDebtId && d.balance > 0)
      ? selectedDebtId
      : 'all';
  }, [activeDebts, selectedDebtId]);

  const timeline = useMemo(
    () =>
      buildActiveLoansBalanceTimeline({
        activeDebts,
        transactions,
        horizonMode,
        scenario,
        extraMonthly: simExtraMonthly,
        lumpSum: simLumpSum,
        strategy,
        selectedDebtId: safeSelectedDebtId,
      }),
    [
      activeDebts,
      transactions,
      horizonMode,
      scenario,
      simExtraMonthly,
      simLumpSum,
      strategy,
      safeSelectedDebtId,
    ]
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <TrendingDown className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-sm">
              Tren Penurunan Saldo Setiap Pinjaman Aktif
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Gabungan riwayat pembayaran tercatat hingga bulan ini dan kurva proyeksi pelunasan ke depan.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Filter Pinjaman */}
          {activeDebts.length > 1 && (
            <select
              value={safeSelectedDebtId}
              onChange={(e) => setSelectedDebtId(e.target.value)}
              aria-label="Filter Pinjaman Aktif"
              className="bg-slate-50 border border-slate-200 text-slate-700 text-xs font-medium rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-slate-300 cursor-pointer"
            >
              <option value="all">Semua Pinjaman Aktif ({activeDebts.length})</option>
              {activeDebts.map((debt) => (
                <option key={debt.id} value={debt.id}>
                  {debt.name}
                </option>
              ))}
            </select>
          )}

          {/* Scenario Segmented Control */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setScenario('baseline')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scenario === 'baseline'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Cicilan Standar
            </button>
            <button
              type="button"
              onClick={() => setScenario('whatif')}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                scenario === 'whatif'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Simulasi What-If
            </button>
          </div>

          {/* Horizon Segmented Control */}
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            {(
              [
                { id: '12m', label: '12 Bln' },
                { id: '36m', label: '36 Bln' },
                { id: 'payoff', label: 'Hingga Lunas' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setHorizonMode(opt.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  horizonMode === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Empty State vs Populated Chart */}
      {timeline.series.length === 0 || timeline.points.length === 0 ? (
        <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 rounded-lg">
          <p className="text-sm font-semibold text-slate-700">
            Belum Ada Pinjaman Aktif untuk Ditampilkan
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Tambahkan catatan pinjaman baru atau KPR terlebih dahulu untuk memantau grafik tren penurunan saldonya dari waktu ke waktu.
          </p>
        </div>
      ) : (
        <>
          {/* Quiet Unboxed Summary Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <div className="flex flex-wrap items-center gap-2 font-mono tabular-nums">
              <span>
                Total Saldo Dipantau:{' '}
                <strong className="text-slate-900">
                  {formatterIDR.format(timeline.totalCurrentBalance)}
                </strong>
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>
                Estimasi Bebas Utang:{' '}
                <strong className="text-emerald-700">{timeline.projectedZeroMonthLabel}</strong>
              </span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <span>
                {scenario === 'whatif'
                  ? `Mode What-If (${strategy === 'avalanche' ? 'Avalanche' : 'Snowball'} + ${formatCompactIDR(simExtraMonthly)}/bln)`
                  : 'Mode Cicilan Minimum Standar'}
              </span>
            </div>
            <div className="text-[11px] text-slate-500">
              {timeline.hasHistoricalTransactions
                ? 'Garis sebelum tanda Kini menampilkan riwayat pembayaran aktual'
                : 'Belum ada histori pembayaran bulan lalu · menampilkan proyeksi mulai bulan ini'}
            </div>
          </div>

          {/* Recharts Multi-Series LineChart */}
          <div className="w-full h-[320px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={timeline.points}
                margin={{ top: 12, right: 18, left: 8, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={{ stroke: '#cbd5e1' }}
                  minTickGap={22}
                />
                <YAxis
                  tickFormatter={(val) => formatCompactIDR(Number(val) || 0)}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  tickLine={false}
                  axisLine={false}
                  width={76}
                />
                <Tooltip
                  content={({ active, payload, label }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const phase = payload[0]?.payload?.phase as string | undefined;
                    const phaseLabel =
                      phase === 'history'
                        ? 'Riwayat Pembayaran Aktual'
                        : phase === 'current'
                        ? 'Saldo Bulan Ini'
                        : 'Proyeksi Pelunasan';
                    return (
                      <div className="bg-slate-900 text-white rounded-lg p-3 shadow-lg border border-slate-800 text-xs space-y-2 min-w-[210px]">
                        <div className="border-b border-slate-700 pb-1.5">
                          <div className="font-bold text-slate-100">{label}</div>
                          <div className="text-[10px] text-slate-400">{phaseLabel}</div>
                        </div>
                        <div className="space-y-1">
                          {payload.map((entry) => (
                            <div
                              key={String(entry.dataKey)}
                              className="flex items-center justify-between gap-4 font-mono tabular-nums"
                            >
                              <span className="text-slate-200 truncate max-w-[140px]">
                                {entry.name}
                              </span>
                              <span
                                className="font-bold"
                                style={{ color: entry.color || '#ffffff' }}
                              >
                                {formatterIDR.format(Number(entry.value) || 0)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }}
                />
                <Legend
                  wrapperStyle={{ fontSize: '11px', paddingTop: '8px' }}
                  iconType="plainline"
                />
                <ReferenceLine
                  x={timeline.currentMarkerLabel}
                  stroke="#0f172a"
                  strokeDasharray="4 4"
                  label={{
                    value: 'Bulan Ini',
                    position: 'top',
                    fill: '#0f172a',
                    fontSize: 10,
                    fontWeight: 700,
                  }}
                />
                {timeline.series.map((s) => (
                  <Line
                    key={s.key}
                    type="monotone"
                    dataKey={s.key}
                    name={s.name}
                    stroke={s.color}
                    strokeWidth={2.25}
                    dot={timeline.points.length <= 20 ? { r: 2.5 } : false}
                    activeDot={{ r: 5 }}
                    isAnimationActive={false}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Per-Loan Payoff Horizon Strip */}
          <div className="border-t border-slate-100 pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-6 gap-y-2 text-xs">
            {timeline.series.map((s) => (
              <div
                key={s.debtId}
                className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-b-0 sm:border-b-0"
              >
                <div className="min-w-0">
                  <span
                    className="inline-block w-2.5 h-0.5 mr-2 align-middle"
                    style={{ backgroundColor: s.color }}
                  />
                  <span className="font-medium text-slate-800 truncate">{s.name}</span>
                  <span className="text-[11px] text-slate-400 ml-1.5 font-mono tabular-nums">
                    ({s.effectiveApr.toFixed(1)}% ef.)
                  </span>
                </div>
                <span className="font-mono tabular-nums text-[11px] text-slate-600 shrink-0">
                  {s.payoffMonths >= 360 ? '>360 bln' : `${s.payoffMonths} bln`}
                </span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
