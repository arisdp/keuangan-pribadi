import React, { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  ArrowDownRight,
  ArrowUpRight,
  Camera,
  ChevronDown,
  Coins,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { Account, Transaction } from '../../types';
import {
  buildNetWorthHistorySeries,
  NetWorthHistoryPoint,
  NetWorthSnapshot,
} from '../../utils/portfolioValuationEngine';

export interface NetWorthHistoryPanelProps {
  transactions: Transaction[];
  accounts: Account[];
  currentAssets: number;
  currentDebts: number;
  currentNetWorth: number;
  snapshots: NetWorthSnapshot[];
  systemTodayStr: string;
  isFocusMode: boolean;
  formatValue: (amount: number, isSensitive?: boolean) => string;
  formatCompactValue: (num: number, isSensitive?: boolean) => string;
  onCaptureSnapshot: () => void;
  onDeleteSnapshot?: (id: string) => void;
  onOpenBatchPriceUpdater?: () => void;
  activeInvestmentCount?: number;
}

export const NetWorthHistoryPanel: React.FC<NetWorthHistoryPanelProps> = ({
  transactions,
  accounts,
  currentAssets,
  currentDebts,
  currentNetWorth,
  snapshots,
  systemTodayStr,
  isFocusMode,
  formatValue,
  formatCompactValue,
  onCaptureSnapshot,
  onDeleteSnapshot,
  onOpenBatchPriceUpdater,
  activeInvestmentCount = 0,
}) => {
  const [rangeMonths, setRangeMonths] = useState<6 | 12>(6);
  const [chartMode, setChartMode] = useState<'net_worth' | 'assets_vs_debts'>('net_worth');
  const [showBreakdownTable, setShowBreakdownTable] = useState<boolean>(true);
  const [showSnapshotDrawer, setShowSnapshotDrawer] = useState<boolean>(false);

  const series = useMemo(
    () =>
      buildNetWorthHistorySeries({
        transactions,
        accounts,
        currentAssets,
        currentDebts,
        snapshots,
        systemTodayStr,
        months: rangeMonths,
      }),
    [transactions, accounts, currentAssets, currentDebts, snapshots, systemTodayStr, rangeMonths]
  );

  const hasNegative = useMemo(
    () => series.points.some((pt) => pt.netWorth < 0),
    [series.points]
  );

  const reversedPoints = useMemo(() => [...series.points].reverse(), [series.points]);
  const sortedSnapshotsDesc = useMemo(
    () => [...snapshots].sort((a, b) => b.date.localeCompare(a.date)),
    [snapshots]
  );

  return (
    <section className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5">
      {/* Header & Direct Weekly Actions */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 shrink-0">
            <TrendingUp className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Riwayat Kekayaan Bersih &amp; Pertumbuhan Bulanan
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Menggabungkan snapshot valuasi tercatat dengan riwayat arus kas aktual {rangeMonths} bulan terakhir.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onOpenBatchPriceUpdater && (
            <button
              type="button"
              onClick={onOpenBatchPriceUpdater}
              className="min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Coins className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Update Harga Portofolio
                {activeInvestmentCount > 0 ? ` (${activeInvestmentCount})` : ''}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={onCaptureSnapshot}
            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Camera className="h-3.5 w-3.5 text-blue-700 shrink-0" aria-hidden="true" />
            <span>Catat Snapshot</span>
          </button>
        </div>
      </div>

      {/* KPI Strip + Segmented Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 flex-1">
          <div>
            <span className="text-xs text-slate-500 block">Kekayaan Bersih Saat Ini</span>
            <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900">
              {formatValue(currentNetWorth)}
            </span>
          </div>

          <div>
            <span className="text-xs text-slate-500 block">
              Pertumbuhan {rangeMonths} Bulan
            </span>
            <span
              className={`text-sm sm:text-base font-bold font-mono tabular-nums inline-flex items-center gap-1 ${
                series.periodDeltaAmount >= 0 ? 'text-emerald-700' : 'text-rose-700'
              }`}
            >
              {series.periodDeltaAmount >= 0 ? (
                <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <ArrowDownRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              {series.periodDeltaAmount >= 0 ? '+' : ''}
              {formatCompactValue(series.periodDeltaAmount)}
              {!isFocusMode && (
                <span className="text-xs font-semibold">
                  ({series.periodDeltaPct >= 0 ? '+' : ''}
                  {series.periodDeltaPct.toFixed(1)}%)
                </span>
              )}
            </span>
          </div>

          <div>
            <span className="text-xs text-slate-500 block">Rata-Rata / Bulan</span>
            <span
              className={`text-sm sm:text-base font-bold font-mono tabular-nums ${
                series.averageMonthlyGrowth >= 0 ? 'text-slate-900' : 'text-rose-700'
              }`}
            >
              {series.averageMonthlyGrowth >= 0 ? '+' : ''}
              {formatCompactValue(series.averageMonthlyGrowth)}
            </span>
          </div>

          <div>
            <span className="text-xs text-slate-500 block">Snapshot Tercatat</span>
            <div className="flex items-center gap-2">
              <span className="text-sm sm:text-base font-bold font-mono tabular-nums text-slate-900">
                {snapshots.length} titik
              </span>
              {snapshots.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowSnapshotDrawer((v) => !v)}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                >
                  {showSnapshotDrawer ? 'Tutup' : 'Kelola'}
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Range & Mode Segmented Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 border border-slate-200">
            {([6, 12] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setRangeMonths(m)}
                className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  rangeMonths === m
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m} Bulan
              </button>
            ))}
          </div>

          <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setChartMode('net_worth')}
              className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                chartMode === 'net_worth'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Kekayaan Bersih
            </button>
            <button
              type="button"
              onClick={() => setChartMode('assets_vs_debts')}
              className={`min-h-[34px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                chartMode === 'assets_vs_debts'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Aset vs Utang
            </button>
          </div>
        </div>
      </div>

      {/* Optional Recorded Snapshot Management Drawer */}
      {showSnapshotDrawer && sortedSnapshotsDesc.length > 0 && (
        <div className="border border-slate-200 rounded-xl bg-slate-50/70 divide-y divide-slate-200">
          <div className="px-4 py-2.5 flex items-center justify-between text-xs font-semibold text-slate-700">
            <span>Daftar Snapshot Valuasi Tersimpan</span>
            <span className="text-slate-500 font-normal">
              Diperbarui otomatis saat Update Harga Massal atau klik Catat Snapshot
            </span>
          </div>
          {sortedSnapshotsDesc.slice(0, 8).map((snap) => (
            <div
              key={snap.id}
              className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
            >
              <div className="min-w-0">
                <span className="font-mono font-semibold text-slate-900">{snap.date}</span>
                <span className="text-slate-400 mx-1.5">·</span>
                <span className="text-slate-600">
                  {snap.source === 'batch_price_update'
                    ? 'Update Harga Portofolio'
                    : 'Snapshot Manual'}
                </span>
                {snap.note && (
                  <>
                    <span className="text-slate-400 mx-1.5">·</span>
                    <span className="text-slate-500">{snap.note}</span>
                  </>
                )}
              </div>
              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                <span className="font-mono tabular-nums font-bold text-slate-900">
                  {formatValue(snap.netWorth)}
                </span>
                {onDeleteSnapshot && (
                  <button
                    type="button"
                    aria-label={`Hapus snapshot ${snap.date}`}
                    onClick={() => onDeleteSnapshot(snap.id)}
                    className="min-w-[34px] min-h-[34px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-rose-600 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Main Chart Viewport */}
      <div className="h-[260px] sm:h-[290px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          {chartMode === 'net_worth' ? (
            <AreaChart data={series.points} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
              <defs>
                <linearGradient id="nwHistoryGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563EB" stopOpacity={0.18} />
                  <stop offset="95%" stopColor="#2563EB" stopOpacity={0.01} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: '#475569' }}
                axisLine={{ stroke: '#E2E8F0' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v: number) => formatCompactValue(v)}
                tick={{ fontSize: 12, fill: '#475569', fontFamily: 'IBM Plex Mono, monospace' }}
                axisLine={false}
                tickLine={false}
                width={76}
              />
              {hasNegative && <ReferenceLine y={0} stroke="#94A3B8" strokeDasharray="4 4" />}
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const pt = payload[0].payload as NetWorthHistoryPoint;
                  return (
                    <div className="bg-slate-900 text-white px-3.5 py-2.5 rounded-lg shadow-lg border border-slate-700 text-xs space-y-1.5">
                      <div className="font-semibold text-slate-100 flex items-center justify-between gap-4">
                        <span>{pt.label}</span>
                        <span className="text-slate-400 font-normal">
                          {pt.hasRecordedSnapshot ? `Snapshot ${pt.snapshotDate}` : 'Estimasi Arus Kas'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-300">Kekayaan Bersih</span>
                        <span className="font-mono tabular-nums font-bold text-blue-300">
                          {formatValue(pt.netWorth)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-300">Total Aset</span>
                        <span className="font-mono tabular-nums text-emerald-300">
                          {formatValue(pt.totalAssets)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-300">Total Kewajiban</span>
                        <span className="font-mono tabular-nums text-rose-300">
                          {formatValue(pt.totalDebts)}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-slate-700 flex items-center justify-between gap-4">
                        <span className="text-slate-400">Perubahan Bulanan</span>
                        <span
                          className={`font-mono tabular-nums font-semibold ${
                            pt.momDeltaAmount >= 0 ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {pt.momDeltaAmount >= 0 ? '+' : ''}
                          {formatValue(pt.momDeltaAmount)} ({pt.momDeltaPct >= 0 ? '+' : ''}
                          {pt.momDeltaPct.toFixed(1)}%)
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              <Area
                type="monotone"
                dataKey="netWorth"
                name="Kekayaan Bersih"
                stroke="#1D4ED8"
                strokeWidth={2.5}
                fill="url(#nwHistoryGradient)"
                dot={{ r: 3.5, fill: '#1D4ED8', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                activeDot={{ r: 5.5, fill: '#1D4ED8', stroke: '#FFFFFF', strokeWidth: 2 }}
              />
            </AreaChart>
          ) : (
            <LineChart data={series.points} margin={{ top: 10, right: 12, left: 0, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 12, fill: '#475569' }}
                axisLine={{ stroke: '#E2E8F0' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={(v: number) => formatCompactValue(v)}
                tick={{ fontSize: 12, fill: '#475569', fontFamily: 'IBM Plex Mono, monospace' }}
                axisLine={false}
                tickLine={false}
                width={76}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (!active || !payload || !payload.length) return null;
                  const pt = payload[0].payload as NetWorthHistoryPoint;
                  return (
                    <div className="bg-slate-900 text-white px-3.5 py-2.5 rounded-lg shadow-lg border border-slate-700 text-xs space-y-1.5">
                      <div className="font-semibold text-slate-100">{pt.label}</div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-300">Total Aset</span>
                        <span className="font-mono tabular-nums font-bold text-emerald-300">
                          {formatValue(pt.totalAssets)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <span className="text-slate-300">Total Utang</span>
                        <span className="font-mono tabular-nums font-bold text-rose-300">
                          {formatValue(pt.totalDebts)}
                        </span>
                      </div>
                      <div className="pt-1 border-t border-slate-700 flex items-center justify-between gap-4">
                        <span className="text-slate-300">Kekayaan Bersih</span>
                        <span className="font-mono tabular-nums font-bold text-blue-300">
                          {formatValue(pt.netWorth)}
                        </span>
                      </div>
                    </div>
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="totalAssets"
                name="Total Aset"
                stroke="#047857"
                strokeWidth={2.5}
                dot={{ r: 3, fill: '#047857' }}
              />
              <Line
                type="monotone"
                dataKey="totalDebts"
                name="Total Kewajiban"
                stroke="#BE123C"
                strokeWidth={2.2}
                strokeDasharray="5 4"
                dot={{ r: 3, fill: '#BE123C' }}
              />
            </LineChart>
          )}
        </ResponsiveContainer>
      </div>

      {/* Monthly Growth Breakdown Table Toggle & Ledger Table */}
      <div className="pt-2 border-t border-slate-100 space-y-3">
        <button
          type="button"
          aria-expanded={showBreakdownTable}
          onClick={() => setShowBreakdownTable((v) => !v)}
          className="w-full flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 hover:text-slate-900 cursor-pointer min-h-[36px]"
        >
          <span>Rincian Pertumbuhan Bulanan ({rangeMonths} Bulan)</span>
          <ChevronDown
            className={`h-4 w-4 text-slate-500 transition-transform ${
              showBreakdownTable ? 'rotate-180' : ''
            }`}
          />
        </button>

        {showBreakdownTable && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-3.5">Bulan</th>
                  <th className="py-2.5 px-3 text-right">Total Aset</th>
                  <th className="py-2.5 px-3 text-right">Kewajiban</th>
                  <th className="py-2.5 px-3 text-right">Kekayaan Bersih</th>
                  <th className="py-2.5 px-3 text-right">Perubahan MoM</th>
                  <th className="py-2.5 px-3.5 text-right">Sumber Data</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {reversedPoints.map((pt, idx) => {
                  const isOldestRow = idx === reversedPoints.length - 1;
                  return (
                    <tr key={pt.monthKey} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-3.5 font-semibold text-slate-900 whitespace-nowrap">
                        {pt.label}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatValue(pt.totalAssets)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatValue(pt.totalDebts)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {formatValue(pt.netWorth)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap">
                        {isOldestRow ? (
                          <span className="text-slate-400">Basis awal</span>
                        ) : (
                          <span
                            className={
                              pt.momDeltaAmount >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }
                          >
                            {pt.momDeltaAmount >= 0 ? '+' : ''}
                            {formatCompactValue(pt.momDeltaAmount)}
                            {!isFocusMode && (
                              <span className="ml-1 font-normal">
                                ({pt.momDeltaPct >= 0 ? '+' : ''}
                                {pt.momDeltaPct.toFixed(1)}%)
                              </span>
                            )}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3.5 text-right text-slate-500 whitespace-nowrap">
                        {pt.hasRecordedSnapshot
                          ? `Snapshot ${pt.snapshotDate}`
                          : 'Arus kas aktual'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
