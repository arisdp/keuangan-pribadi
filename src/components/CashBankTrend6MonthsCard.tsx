import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Landmark,
  Wallet,
} from 'lucide-react';
import { Account, Transaction } from '../types';
import {
  calculateCashAndBankTrend6Months,
  CashBankMonthlyTrendPoint,
} from '../utils/cashBankTrend';
import { AnimatedKpiNumber } from './AnimatedKpiNumber';

export interface CashBankTrend6MonthsCardProps {
  accounts: Account[];
  transactions: Transaction[];
  systemTodayStr: string;
  isFocusMode: boolean;
  formatValue: (amount: number, isSensitive?: boolean) => string;
  formatCompactValue: (num: number, isSensitive?: boolean) => string;
  onOpenAccountsTab?: () => void;
}

type ViewMode = 'area' | 'line' | 'table';
type SeriesFocus = 'all' | 'bank' | 'cash' | 'ewallet';

const SERIES_COLORS = {
  total: '#0f172a',
  bank: '#2563eb',
  cash: '#0f766e',
  eWallet: '#6366f1',
  avgLine: '#94a3b8',
} as const;

const cardVariants = {
  hidden: { opacity: 0, y: 18 },
  show: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.42,
      ease: [0.16, 1, 0.3, 1] as const,
    },
  },
};

export const CashBankTrend6MonthsCard: React.FC<CashBankTrend6MonthsCardProps> = ({
  accounts,
  transactions,
  systemTodayStr,
  isFocusMode,
  formatValue,
  formatCompactValue,
  onOpenAccountsTab,
}) => {
  const [viewMode, setViewMode] = useState<ViewMode>('area');
  const [seriesFocus, setSeriesFocus] = useState<SeriesFocus>('all');

  const trend = useMemo(
    () => calculateCashAndBankTrend6Months(accounts, transactions, systemTodayStr),
    [accounts, transactions, systemTodayStr]
  );

  const effectiveFocus: SeriesFocus =
    seriesFocus === 'ewallet' && !trend.hasEWalletAccounts ? 'all' : seriesFocus;

  const positivePool =
    Math.max(0, trend.currentBankBalance) +
    Math.max(0, trend.currentCashBalance) +
    Math.max(0, trend.currentEWalletBalance);
  const bankSharePct =
    positivePool > 0
      ? (Math.max(0, trend.currentBankBalance) / positivePool) * 100
      : 0;
  const cashSharePct =
    positivePool > 0
      ? (Math.max(0, trend.currentCashBalance) / positivePool) * 100
      : 0;
  const eWalletSharePct =
    positivePool > 0
      ? (Math.max(0, trend.currentEWalletBalance) / positivePool) * 100
      : 0;

  const showTotalSeries = effectiveFocus === 'all';
  const showBankSeries = effectiveFocus === 'all' || effectiveFocus === 'bank';
  const showCashSeries = effectiveFocus === 'all' || effectiveFocus === 'cash';
  const showEWalletSeries =
    trend.hasEWalletAccounts &&
    (effectiveFocus === 'all' || effectiveFocus === 'ewallet');

  return (
    <motion.section
      variants={cardVariants}
      aria-label="Tren Saldo Kas dan Bank 6 Bulan Terakhir"
      className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-teal-50 text-teal-700 shrink-0">
            <Landmark className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
              Tren Saldo Kas &amp; Bank (6 Bulan Terakhir)
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              {trend.hasLiquidAccounts ? (
                <>
                  <span>
                    {trend.bankAccountCount} rekening bank · {trend.cashAccountCount} kas tunai
                    {trend.hasEWalletAccounts
                      ? ` · ${trend.eWalletAccountCount} dompet digital`
                      : ''}
                  </span>
                  <span aria-hidden="true"> · </span>
                  <span>
                    {trend.totalTransactionsInWindow} mutasi tercatat dalam 6 bulan
                  </span>
                </>
              ) : (
                'Pergerakan historis saldo kas tunai dan rekening bank selama 6 bulan terakhir'
              )}
            </p>
          </div>
        </div>

        {/* View Mode Segmented Control */}
        {trend.hasLiquidAccounts && (
          <div
            role="tablist"
            aria-label="Mode visualisasi tren saldo kas dan bank"
            className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200 self-start lg:self-auto shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'area'}
              onClick={() => setViewMode('area')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                viewMode === 'area'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Area Tren
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'line'}
              onClick={() => setViewMode('line')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                viewMode === 'line'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Garis Detail
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={viewMode === 'table'}
              onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                viewMode === 'table'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tabel 6 Bln
            </button>
          </div>
        )}
      </div>

      {/* Empty State when no Cash/Bank accounts exist */}
      {!trend.hasLiquidAccounts ? (
        <div className="py-10 px-4 text-center space-y-3 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
          <div className="mx-auto w-11 h-11 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
            <Wallet className="h-5 w-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm font-bold text-slate-900">
              Belum ada rekening kas atau bank aktif
            </h3>
            <p className="text-xs text-slate-500 leading-relaxed">
              Tambahkan rekening kas tunai atau bank terlebih dahulu agar grafik tren saldo 6 bulan terakhir dapat dihitung secara otomatis dari riwayat transaksi Anda.
            </p>
          </div>
          {onOpenAccountsTab && (
            <button
              type="button"
              onClick={onOpenAccountsTab}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <span>Kelola Rekening Kas &amp; Bank</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ) : (
        <>
          {/* 3-Column Single-Elevation Summary KPI Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {/* KPI 1: Saldo Saat Ini & Perubahan Bulanan */}
            <div className="bg-white p-4 space-y-1.5">
              <span className="text-xs font-semibold text-slate-500 block">
                Total Saldo Kas &amp; Bank Saat Ini
              </span>
              <div
                className={`text-xl font-black font-mono tabular-nums tracking-tight ${
                  trend.currentTotalBalance >= 0 ? 'text-slate-900' : 'text-rose-600'
                }`}
              >
                <AnimatedKpiNumber
                  value={trend.currentTotalBalance}
                  format={formatValue}
                  isMasked={isFocusMode}
                  duration={0.75}
                />
              </div>
              <div className="flex items-center gap-1 text-[11px] font-medium">
                {trend.momDelta >= 0 ? (
                  <ArrowUpRight className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <ArrowDownRight className="h-3.5 w-3.5 text-rose-600 shrink-0" />
                )}
                <span
                  className={`font-mono tabular-nums font-bold ${
                    trend.momDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {trend.momDelta >= 0 ? '+' : ''}
                  {formatValue(trend.momDelta)}
                </span>
                {trend.momDeltaPct !== null && (
                  <span className="font-mono tabular-nums text-slate-500">
                    ({trend.momDeltaPct >= 0 ? '+' : ''}
                    {trend.momDeltaPct.toFixed(1)}%)
                  </span>
                )}
                <span className="text-slate-500">vs bln lalu</span>
              </div>
            </div>

            {/* KPI 2: Distribusi Bank vs Kas Tunai */}
            <div className="bg-white p-4 space-y-1.5">
              <span className="text-xs font-semibold text-slate-500 block">
                Komposisi Saldo Aktif
              </span>
              <div className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: SERIES_COLORS.bank }}
                    />
                    Rekening Bank
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {formatValue(trend.currentBankBalance)}{' '}
                    <span className="text-slate-400 font-semibold">
                      ({bankSharePct.toFixed(0)}%)
                    </span>
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: SERIES_COLORS.cash }}
                    />
                    Kas Tunai
                  </span>
                  <span className="font-mono tabular-nums font-bold text-slate-900">
                    {formatValue(trend.currentCashBalance)}{' '}
                    <span className="text-slate-400 font-semibold">
                      ({cashSharePct.toFixed(0)}%)
                    </span>
                  </span>
                </div>
                {trend.hasEWalletAccounts && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: SERIES_COLORS.eWallet }}
                      />
                      Dompet Digital
                    </span>
                    <span className="font-mono tabular-nums font-bold text-slate-900">
                      {formatValue(trend.currentEWalletBalance)}{' '}
                      <span className="text-slate-400 font-semibold">
                        ({eWalletSharePct.toFixed(0)}%)
                      </span>
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* KPI 3: Pergerakan 6 Bulan & Rata-Rata Saldo */}
            <div className="bg-white p-4 space-y-1.5">
              <span className="text-xs font-semibold text-slate-500 block">
                Perubahan 6 Bulan · Rata-rata Saldo
              </span>
              <div className="flex items-baseline gap-1.5 flex-wrap">
                <span
                  className={`text-base font-black font-mono tabular-nums ${
                    trend.sixMonthDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {trend.sixMonthDelta >= 0 ? '+' : ''}
                  {formatValue(trend.sixMonthDelta)}
                </span>
                {trend.sixMonthDeltaPct !== null && (
                  <span className="text-xs font-mono tabular-nums font-bold text-slate-500">
                    ({trend.sixMonthDeltaPct >= 0 ? '+' : ''}
                    {trend.sixMonthDeltaPct.toFixed(1)}%)
                  </span>
                )}
              </div>
              <div className="text-[11px] text-slate-500 font-medium">
                Rata-rata 6 bln:{' '}
                <span className="font-mono tabular-nums font-bold text-slate-800">
                  {formatValue(Math.round(trend.averageTotalBalance))}
                </span>
              </div>
            </div>
          </div>

          {/* Series Filter Bar (only for Chart modes) */}
          {viewMode !== 'table' && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="Filter seri saldo kas dan bank"
                className="inline-flex flex-wrap items-center gap-1.5"
              >
                {(
                  [
                    { id: 'all', label: 'Semua Seri' },
                    { id: 'bank', label: 'Rekening Bank' },
                    { id: 'cash', label: 'Kas Tunai' },
                    ...(trend.hasEWalletAccounts
                      ? [{ id: 'ewallet' as const, label: 'Dompet Digital' }]
                      : []),
                  ] as Array<{ id: SeriesFocus; label: string }>
                ).map((item) => {
                  const isActive = effectiveFocus === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={isActive}
                      onClick={() => setSeriesFocus(item.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition whitespace-nowrap shrink-0 cursor-pointer border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                        isActive
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>

              {trend.highestPoint && trend.lowestPoint && (
                <div className="text-[11px] text-slate-500 font-medium">
                  Puncak{' '}
                  <span className="font-mono tabular-nums font-bold text-slate-800">
                    {trend.highestPoint.monthLabel} (
                    {formatValue(trend.highestPoint.totalBalance)})
                  </span>
                  <span aria-hidden="true"> · </span>
                  Terendah{' '}
                  <span className="font-mono tabular-nums font-bold text-slate-800">
                    {trend.lowestPoint.monthLabel} (
                    {formatValue(trend.lowestPoint.totalBalance)})
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Chart / Table Viewport */}
          {viewMode !== 'table' ? (
            <div className="h-72 sm:h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={trend.points}
                  margin={{ top: 14, right: 20, left: 0, bottom: 6 }}
                >
                  <defs>
                    <linearGradient id="cashBankTotalFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={SERIES_COLORS.total} stopOpacity={0.14} />
                      <stop offset="95%" stopColor={SERIES_COLORS.total} stopOpacity={0.01} />
                    </linearGradient>
                    <linearGradient id="cashBankBankFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={SERIES_COLORS.bank} stopOpacity={0.22} />
                      <stop offset="95%" stopColor={SERIES_COLORS.bank} stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="cashBankCashFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={SERIES_COLORS.cash} stopOpacity={0.22} />
                      <stop offset="95%" stopColor={SERIES_COLORS.cash} stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="cashBankEWalletFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor={SERIES_COLORS.eWallet} stopOpacity={0.2} />
                      <stop offset="95%" stopColor={SERIES_COLORS.eWallet} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>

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
                    width={66}
                  />

                  {trend.hasNegativeValues && (
                    <ReferenceLine y={0} stroke="#cbd5e1" strokeDasharray="4 4" />
                  )}

                  {effectiveFocus === 'all' && trend.averageTotalBalance > 0 && (
                    <ReferenceLine
                      y={trend.averageTotalBalance}
                      stroke={SERIES_COLORS.avgLine}
                      strokeDasharray="4 4"
                      label={{
                        value: 'Rata-rata',
                        position: 'insideTopRight',
                        fill: '#64748b',
                        fontSize: 10,
                        fontWeight: 700,
                      }}
                    />
                  )}

                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const point = payload[0].payload as CashBankMonthlyTrendPoint;
                      return (
                        <div className="bg-white border border-slate-200 rounded-xl shadow-lg p-3.5 text-xs space-y-2 min-w-[250px]">
                          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2">
                            <div>
                              <span className="font-extrabold text-slate-900 block">
                                {point.fullMonthLabel}
                              </span>
                              <span className="text-[10px] font-medium text-slate-500">
                                Saldo akhir s.d. {point.cutoffDate}
                              </span>
                            </div>
                            <span className="text-[11px] font-mono tabular-nums text-slate-500">
                              {point.transactionCount} mutasi
                            </span>
                          </div>

                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between gap-4">
                              <span className="font-bold text-slate-900">
                                Total Kas &amp; Bank
                              </span>
                              <span
                                className={`font-mono tabular-nums font-black ${
                                  point.totalBalance >= 0 ? 'text-slate-900' : 'text-rose-600'
                                }`}
                              >
                                {formatValue(point.totalBalance)}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-4">
                              <span className="text-blue-700 font-semibold">
                                Rekening Bank
                              </span>
                              <span className="font-mono tabular-nums font-bold text-blue-700">
                                {formatValue(point.bankBalance)}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-4">
                              <span className="text-teal-700 font-semibold">Kas Tunai</span>
                              <span className="font-mono tabular-nums font-bold text-teal-700">
                                {formatValue(point.cashBalance)}
                              </span>
                            </div>

                            {trend.hasEWalletAccounts && (
                              <div className="flex items-center justify-between gap-4">
                                <span className="text-indigo-700 font-semibold">
                                  Dompet Digital
                                </span>
                                <span className="font-mono tabular-nums font-bold text-indigo-700">
                                  {formatValue(point.eWalletBalance)}
                                </span>
                              </div>
                            )}
                          </div>

                          <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px]">
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-slate-500">Mutasi Masuk / Keluar</span>
                              <span className="font-mono tabular-nums font-semibold text-slate-700">
                                +{formatCompactValue(point.monthlyInflow)} / -
                                {formatCompactValue(point.monthlyOutflow)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-3">
                              <span className="text-slate-500">Arus Kas Bersih Bulan Ini</span>
                              <span
                                className={`font-mono tabular-nums font-bold ${
                                  point.monthlyNetFlow >= 0
                                    ? 'text-emerald-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {point.monthlyNetFlow >= 0 ? '+' : ''}
                                {formatValue(point.monthlyNetFlow)}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    }}
                  />

                  <Legend
                    iconType="plainline"
                    wrapperStyle={{ fontSize: '12px', fontWeight: 600, paddingTop: '10px' }}
                  />

                  {viewMode === 'area' ? (
                    <>
                      {showBankSeries && (
                        <Area
                          type="monotone"
                          dataKey="bankBalance"
                          name="Rekening Bank"
                          stroke={SERIES_COLORS.bank}
                          strokeWidth={2}
                          fill="url(#cashBankBankFill)"
                          dot={{ r: 3.5, fill: '#ffffff', strokeWidth: 2 }}
                          activeDot={{ r: 5.5 }}
                        />
                      )}
                      {showCashSeries && (
                        <Area
                          type="monotone"
                          dataKey="cashBalance"
                          name="Kas Tunai"
                          stroke={SERIES_COLORS.cash}
                          strokeWidth={2}
                          fill="url(#cashBankCashFill)"
                          dot={{ r: 3.5, fill: '#ffffff', strokeWidth: 2 }}
                          activeDot={{ r: 5.5 }}
                        />
                      )}
                      {showEWalletSeries && (
                        <Area
                          type="monotone"
                          dataKey="eWalletBalance"
                          name="Dompet Digital"
                          stroke={SERIES_COLORS.eWallet}
                          strokeWidth={2}
                          fill="url(#cashBankEWalletFill)"
                          dot={{ r: 3, fill: '#ffffff', strokeWidth: 2 }}
                          activeDot={{ r: 5 }}
                        />
                      )}
                      {showTotalSeries && (
                        <Line
                          type="monotone"
                          dataKey="totalBalance"
                          name="Total Kas & Bank"
                          stroke={SERIES_COLORS.total}
                          strokeWidth={2.75}
                          dot={{ r: 4, fill: '#ffffff', strokeWidth: 2.25 }}
                          activeDot={{ r: 6 }}
                        />
                      )}
                    </>
                  ) : (
                    <>
                      {showTotalSeries && (
                        <Line
                          type="monotone"
                          dataKey="totalBalance"
                          name="Total Kas & Bank"
                          stroke={SERIES_COLORS.total}
                          strokeWidth={3}
                          dot={{ r: 4, fill: '#ffffff', strokeWidth: 2.25 }}
                          activeDot={{ r: 6 }}
                        />
                      )}
                      {showBankSeries && (
                        <Line
                          type="monotone"
                          dataKey="bankBalance"
                          name="Rekening Bank"
                          stroke={SERIES_COLORS.bank}
                          strokeWidth={2.25}
                          dot={{ r: 3.5, fill: '#ffffff', strokeWidth: 2 }}
                          activeDot={{ r: 5.5 }}
                        />
                      )}
                      {showCashSeries && (
                        <Line
                          type="monotone"
                          dataKey="cashBalance"
                          name="Kas Tunai"
                          stroke={SERIES_COLORS.cash}
                          strokeWidth={2.25}
                          strokeDasharray="5 3"
                          dot={{ r: 3.5, fill: '#ffffff', strokeWidth: 2 }}
                          activeDot={{ r: 5.5 }}
                        />
                      )}
                      {showEWalletSeries && (
                        <Line
                          type="monotone"
                          dataKey="eWalletBalance"
                          name="Dompet Digital"
                          stroke={SERIES_COLORS.eWallet}
                          strokeWidth={2}
                          strokeDasharray="3 3"
                          dot={{ r: 3, fill: '#ffffff', strokeWidth: 2 }}
                          activeDot={{ r: 5 }}
                        />
                      )}
                    </>
                  )}
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          ) : (
            /* High-Density Tabular Breakdown View */
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <th className="py-2.5 px-3.5 font-bold">Bulan</th>
                    <th className="py-2.5 px-3.5 font-bold text-right">Rekening Bank</th>
                    <th className="py-2.5 px-3.5 font-bold text-right">Kas Tunai</th>
                    {trend.hasEWalletAccounts && (
                      <th className="py-2.5 px-3.5 font-bold text-right">Dompet Digital</th>
                    )}
                    <th className="py-2.5 px-3.5 font-bold text-right">Total Saldo</th>
                    <th className="py-2.5 px-3.5 font-bold text-right">Perubahan MoM</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {trend.points.map((point, idx) => (
                    <tr
                      key={point.monthKey}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="py-2.5 px-3.5 font-semibold text-slate-900 whitespace-nowrap">
                        {point.fullMonthLabel}
                        <span className="block text-[10px] font-mono tabular-nums font-normal text-slate-400">
                          s.d. {point.cutoffDate}
                        </span>
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold text-blue-700 whitespace-nowrap">
                        {formatValue(point.bankBalance)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold text-teal-700 whitespace-nowrap">
                        {formatValue(point.cashBalance)}
                      </td>
                      {trend.hasEWalletAccounts && (
                        <td className="py-2.5 px-3.5 text-right font-mono tabular-nums font-semibold text-indigo-700 whitespace-nowrap">
                          {formatValue(point.eWalletBalance)}
                        </td>
                      )}
                      <td
                        className={`py-2.5 px-3.5 text-right font-mono tabular-nums font-black whitespace-nowrap ${
                          point.totalBalance >= 0 ? 'text-slate-900' : 'text-rose-600'
                        }`}
                      >
                        {formatValue(point.totalBalance)}
                      </td>
                      <td className="py-2.5 px-3.5 text-right font-mono tabular-nums whitespace-nowrap">
                        {idx === 0 ? (
                          <span className="text-slate-400">Basis Awal</span>
                        ) : (
                          <span
                            className={`font-bold ${
                              point.deltaFromPrev >= 0
                                ? 'text-emerald-700'
                                : 'text-rose-700'
                            }`}
                          >
                            {point.deltaFromPrev >= 0 ? '+' : ''}
                            {formatValue(point.deltaFromPrev)}
                            {point.deltaPctFromPrev !== null && (
                              <span className="text-[10px] font-semibold text-slate-500 ml-1">
                                ({point.deltaPctFromPrev >= 0 ? '+' : ''}
                                {point.deltaPctFromPrev.toFixed(1)}%)
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Subtle Footer Context */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px] text-slate-500">
            <span>
              Dihitung dari saldo rekening likuid aktif dengan rollback mutasi non-penyesuaian (tidak termasuk limit kartu kredit/PayLater).
            </span>
            {onOpenAccountsTab && (
              <button
                type="button"
                onClick={onOpenAccountsTab}
                className="inline-flex items-center gap-1 font-bold text-slate-700 hover:text-slate-900 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Rincian Rekening</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </>
      )}
    </motion.section>
  );
};
