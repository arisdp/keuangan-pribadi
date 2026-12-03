import React, { useMemo, useState } from 'react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from 'recharts';
import {
  TrendingDown,
  TrendingUp,
  ShieldCheck,
  LineChart as LineChartIcon,
  Info,
} from 'lucide-react';
import { Debt, Transaction } from '../types';
import { formatterIDR } from '../utils/formatters';
import {
  buildInterestBearingDebtPayoffTrends,
  DebtPayoffTrendPoint,
  DebtTrendLookback,
} from '../utils/debtPayoffTrends';

interface DebtPayoffTrendsChartProps {
  debts: Array<Debt & { isAccount?: boolean }>;
  transactions: Transaction[];
}

const LOOKBACK_OPTIONS: Array<{ id: DebtTrendLookback; label: string }> = [
  { id: '6m', label: '6 Bln' },
  { id: '12m', label: '12 Bln' },
  { id: 'all', label: 'Semua' },
];

export const DebtPayoffTrendsChart: React.FC<DebtPayoffTrendsChartProps> = ({
  debts,
  transactions,
}) => {
  const [lookback, setLookback] = useState<DebtTrendLookback>('12m');

  const trends = useMemo(
    () =>
      buildInterestBearingDebtPayoffTrends({
        debts,
        transactions,
        lookback,
      }),
    [debts, transactions, lookback]
  );

  const formatCompactRp = (val: number) => {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}M`;
    if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}jt`;
    if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}rb`;
    return `${sign}${Math.round(abs)}`;
  };

  if (!trends.hasInterestBearingDebts) {
    return (
      <section
        aria-label="Debt Payoff Trends"
        className="bg-white rounded-xl border border-slate-200 p-6"
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Debt Payoff Trends · Bebas Utang Berbunga
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
              Tidak ada pinjaman, KPR, kartu kredit, atau PayLater berbunga (APR &gt; 0%) yang tercatat. Grafik tren penurunan utang berbunga dari bulan ke bulan akan otomatis aktif ketika Anda memiliki kewajiban berbunga.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const isNetDecreased = trends.totalReduction > 0;
  const isNetIncreased = trends.totalReduction < 0;
  const lineStrokeColor = isNetIncreased ? '#e11d48' : '#059669';

  const maxChartY = useMemo(() => {
    const maxPoint = Math.max(
      trends.initialBalance,
      ...trends.points.map((p) => p.totalBalance)
    );
    if (maxPoint <= 0) return 1_000_000;
    return Math.ceil((maxPoint * 1.12) / 100_000) * 100_000;
  }, [trends]);

  return (
    <section
      aria-label="Debt Payoff Trends — Tren Penurunan Total Utang Berbunga"
      className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
    >
      {/* Header Row + Lookback Selector */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <LineChartIcon className="h-4 w-4 text-emerald-700 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Debt Payoff Trends · Tren Penurunan Utang Berbunga
            </h2>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
            Memantau penurunan total seluruh utang berbunga (pinjaman, KPR, kartu kredit, &amp; PayLater dengan APR &gt; 0%) dari bulan ke bulan dibanding posisi awal Anda.
          </p>
          <div className="text-[11px] text-slate-500 font-medium pt-0.5">
            <span>{trends.activeInterestBearingCount} utang berbunga aktif</span>
            {trends.paidOffInterestBearingCount > 0 && (
              <>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="text-emerald-700">
                  {trends.paidOffInterestBearingCount} lunas tercatat
                </span>
              </>
            )}
            {trends.weightedAvgApr > 0 && (
              <>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="font-mono tabular-nums text-slate-700">
                  APR rata-rata tertimbang {trends.weightedAvgApr.toFixed(1)}%
                </span>
              </>
            )}
          </div>
        </div>

        {/* Lookback Segmented Control */}
        <div
          role="tablist"
          aria-label="Rentang waktu tren utang berbunga"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0"
        >
          {LOOKBACK_OPTIONS.map((opt) => {
            const active = lookback === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setLookback(opt.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                  active
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-slate-200 border-y border-slate-200 py-4 gap-y-4 lg:gap-y-0">
        <div className="pr-4">
          <div className="text-xs font-medium text-slate-500">
            Posisi Awal (Baseline)
          </div>
          <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
            {formatterIDR.format(trends.initialBalance)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Mulai {trends.initialPeriodLabel}
          </div>
        </div>

        <div className="lg:px-5 pr-4">
          <div className="text-xs font-medium text-slate-500">
            Saldo Berbunga Saat Ini
          </div>
          <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
            {formatterIDR.format(trends.currentBalance)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Periode {trends.currentPeriodLabel}
          </div>
        </div>

        <div className="lg:px-5 pr-4 pt-3 lg:pt-0">
          <div className="text-xs font-medium text-slate-500">
            Progres vs Posisi Awal
          </div>
          <div
            className={`mt-1 flex items-center gap-1.5 text-lg font-bold font-mono tabular-nums ${
              isNetDecreased
                ? 'text-emerald-700'
                : isNetIncreased
                ? 'text-rose-600'
                : 'text-slate-700'
            }`}
          >
            {isNetDecreased ? (
              <TrendingDown className="h-4 w-4 shrink-0" />
            ) : isNetIncreased ? (
              <TrendingUp className="h-4 w-4 shrink-0" />
            ) : null}
            <span>
              {isNetDecreased
                ? `-${trends.reductionPct.toFixed(1)}%`
                : isNetIncreased
                ? `+${Math.abs(trends.reductionPct).toFixed(1)}%`
                : '0.0%'}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            {isNetDecreased
              ? `Berkurang ${formatCompactRp(trends.totalReduction)}`
              : isNetIncreased
              ? `Bertambah ${formatCompactRp(Math.abs(trends.totalReduction))}`
              : 'Belum ada perubahan saldo'}
          </div>
        </div>

        <div className="lg:pl-5 pt-3 lg:pt-0">
          <div className="text-xs font-medium text-slate-500">
            Rata-rata Penurunan / Bln
          </div>
          <div
            className={`mt-1 text-lg font-bold font-mono tabular-nums ${
              trends.avgMonthlyDecrease > 0
                ? 'text-emerald-700'
                : trends.avgMonthlyDecrease < 0
                ? 'text-rose-600'
                : 'text-slate-900'
            }`}
          >
            {trends.avgMonthlyDecrease > 0
              ? `-${formatterIDR.format(trends.avgMonthlyDecrease)}`
              : trends.avgMonthlyDecrease < 0
              ? `+${formatterIDR.format(Math.abs(trends.avgMonthlyDecrease))}`
              : 'Rp 0'}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            Rentang {trends.monthsTracked} bulan tercatat
          </div>
        </div>
      </div>

      {/* Inline Legend & Single-Month Hint */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="w-4 h-0.5 inline-block"
              style={{ backgroundColor: lineStrokeColor }}
            />
            <span>Total Utang Berbunga (Bulan ke Bulan)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 h-0.5 border-t-2 border-dashed border-slate-400 inline-block" />
            <span>
              Garis Baseline Posisi Awal ({formatCompactRp(trends.initialBalance)})
            </span>
          </span>
        </div>

        {trends.points.length <= 1 && (
          <span className="inline-flex items-center gap-1.5 text-slate-500">
            <Info className="h-3.5 w-3.5 shrink-0" />
            <span>
              Baseline awal terbentuk. Pembayaran cicilan berikutnya akan memperpanjang kurva bulanan.
            </span>
          </span>
        )}
      </div>

      {/* Line Chart */}
      <div className="h-[280px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart
            data={trends.points}
            margin={{ top: 16, right: 20, left: 4, bottom: 4 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: '#64748b', fontSize: 11 }}
              axisLine={{ stroke: '#cbd5e1' }}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              domain={[0, maxChartY]}
              tickFormatter={(val: number) => formatCompactRp(val)}
              tick={{ fill: '#64748b', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              width={54}
            />
            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const pt = payload[0].payload as DebtPayoffTrendPoint;
                const momDecreased = pt.momDelta < 0;
                const momIncreased = pt.momDelta > 0;
                const reducedFromStart = pt.cumulativeReduction > 0;
                const increasedFromStart = pt.cumulativeReduction < 0;

                return (
                  <div className="bg-white border border-slate-200 rounded-lg shadow-md p-3 text-xs space-y-1.5 min-w-[245px]">
                    <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-1">
                      <span className="font-bold text-slate-900">{pt.label}</span>
                      <span className="text-[11px] text-slate-500 font-mono tabular-nums">
                        {pt.activeDebtCount} utang aktif
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                      <span className="text-slate-500 font-sans">Total Berbunga</span>
                      <span className="font-bold text-slate-900">
                        {formatterIDR.format(pt.totalBalance)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                      <span className="text-slate-500 font-sans">Baseline Awal</span>
                      <span className="font-medium text-slate-600">
                        {formatterIDR.format(pt.initialBaseline)}
                      </span>
                    </div>

                    {pt.momDelta !== 0 && (
                      <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                        <span className="text-slate-500 font-sans">Perubahan MoM</span>
                        <span
                          className={`font-semibold ${
                            momDecreased
                              ? 'text-emerald-700'
                              : momIncreased
                              ? 'text-rose-600'
                              : 'text-slate-600'
                          }`}
                        >
                          {momDecreased
                            ? `-${formatterIDR.format(Math.abs(pt.momDelta))}`
                            : `+${formatterIDR.format(pt.momDelta)}`}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 font-mono tabular-nums">
                      <span className="text-slate-600 font-sans font-semibold">
                        vs Posisi Awal
                      </span>
                      <span
                        className={`font-bold ${
                          reducedFromStart
                            ? 'text-emerald-700'
                            : increasedFromStart
                            ? 'text-rose-600'
                            : 'text-slate-600'
                        }`}
                      >
                        {reducedFromStart
                          ? `-${formatterIDR.format(pt.cumulativeReduction)} (-${pt.reductionPct.toFixed(1)}%)`
                          : increasedFromStart
                          ? `+${formatterIDR.format(Math.abs(pt.cumulativeReduction))} (+${Math.abs(pt.reductionPct).toFixed(1)}%)`
                          : '0% (Baseline)'}
                      </span>
                    </div>
                  </div>
                );
              }}
            />
            <ReferenceLine
              y={trends.initialBalance}
              stroke="#94a3b8"
              strokeWidth={1.5}
              strokeDasharray="6 4"
              label={{
                value: `Posisi Awal ${formatCompactRp(trends.initialBalance)}`,
                position: 'insideTopRight',
                fill: '#64748b',
                fontSize: 11,
                fontWeight: 600,
              }}
            />
            <Line
              type="monotone"
              dataKey="totalBalance"
              name="Total Utang Berbunga"
              stroke={lineStrokeColor}
              strokeWidth={2.5}
              dot={{
                r: 4,
                fill: '#ffffff',
                stroke: lineStrokeColor,
                strokeWidth: 2,
              }}
              activeDot={{
                r: 6,
                fill: lineStrokeColor,
                stroke: '#ffffff',
                strokeWidth: 2,
              }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
};
