import React, { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import { Percent, AlertTriangle, RotateCcw, Home } from 'lucide-react';
import { Debt } from '../types';
import {
  KprWhatIfLockMode,
  simulateKprInterestRateWhatIf,
} from '../utils/debtStrategyAnalytics';

interface KprInterestRateWhatIfCardProps {
  activeKprDebts: Debt[];
  calculatorPrincipal: number;
  calculatorTenorMonths: number;
  calculatorEffectiveRate: number;
  calculatorMonthlyPayment: number;
  calculatorName: string;
  formatterIDR: Intl.NumberFormat;
  formatCompactIDR: (value: number) => string;
}

function formatMonthsAsYearsMonths(months: number): string {
  const safe = Math.max(0, Math.round(months));
  const yrs = Math.floor(safe / 12);
  const rem = safe % 12;
  if (yrs === 0) return `${rem} bln`;
  if (rem === 0) return `${yrs} thn`;
  return `${yrs} thn ${rem} bln`;
}

export const KprInterestRateWhatIfCard: React.FC<KprInterestRateWhatIfCardProps> = ({
  activeKprDebts,
  calculatorPrincipal,
  calculatorTenorMonths,
  calculatorEffectiveRate,
  calculatorMonthlyPayment,
  calculatorName,
  formatterIDR,
  formatCompactIDR,
}) => {
  const [sourceMode, setSourceMode] = useState<'saved' | 'calculator'>(() =>
    activeKprDebts.length > 0 ? 'saved' : 'calculator'
  );
  const [selectedKprId, setSelectedKprId] = useState<string>(activeKprDebts[0]?.id || '');
  const [lockMode, setLockMode] = useState<KprWhatIfLockMode>('fixed-payment');

  const resolvedSavedKpr = useMemo(() => {
    if (activeKprDebts.length === 0) return null;
    return activeKprDebts.find((d) => d.id === selectedKprId) || activeKprDebts[0];
  }, [activeKprDebts, selectedKprId]);

  const activeBaseline = useMemo(() => {
    if (sourceMode === 'saved' && resolvedSavedKpr) {
      const bal = Math.max(0, Number(resolvedSavedKpr.balance) || 0);
      const baseRate = Math.max(
        0,
        Number(
          resolvedSavedKpr.kprScheme === 'tiered'
            ? resolvedSavedKpr.floatingRate ?? resolvedSavedKpr.interestRate
            : resolvedSavedKpr.interestRate
        ) || 0
      );
      const tenor = Math.max(12, Math.round(resolvedSavedKpr.tenorMonths || 180));
      return {
        label: resolvedSavedKpr.name,
        principal: bal,
        rate: Number(baseRate.toFixed(2)),
        tenorMonths: tenor,
        monthlyPayment: Math.max(0, Number(resolvedSavedKpr.minPayment) || 0),
        isSaved: true,
      };
    }

    return {
      label: calculatorName.trim() || 'Simulasi Kalkulator KPR',
      principal: Math.max(0, calculatorPrincipal),
      rate: Number(Math.max(0, calculatorEffectiveRate).toFixed(2)),
      tenorMonths: Math.max(12, Math.round(calculatorTenorMonths || 180)),
      monthlyPayment: Math.max(0, Math.round(calculatorMonthlyPayment)),
      isSaved: false,
    };
  }, [
    sourceMode,
    resolvedSavedKpr,
    calculatorName,
    calculatorPrincipal,
    calculatorEffectiveRate,
    calculatorTenorMonths,
    calculatorMonthlyPayment,
  ]);

  const [simulatedRate, setSimulatedRate] = useState<number>(() =>
    Math.min(25, Number((activeBaseline.rate + 2).toFixed(2)))
  );

  // Sync slider baseline when switching KPR source or selected KPR item
  useEffect(() => {
    setSimulatedRate(Math.min(25, Number((activeBaseline.rate + 2).toFixed(2))));
  }, [sourceMode, resolvedSavedKpr?.id, activeBaseline.rate]);

  const simulation = useMemo(
    () =>
      simulateKprInterestRateWhatIf({
        principal: activeBaseline.principal,
        baselineAnnualRate: activeBaseline.rate,
        baselineTenorMonths: activeBaseline.tenorMonths,
        baselineMonthlyPayment: activeBaseline.monthlyPayment,
        newAnnualRate: simulatedRate,
        lockMode,
      }),
    [activeBaseline, simulatedRate, lockMode]
  );

  const quickRateDeltas = [-2, -1, 1, 2, 3];

  return (
    <div className="bg-white rounded-xl border border-slate-200 shadow-sm p-6 space-y-6">
      {/* Header & Source Selector */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-slate-100 text-slate-700 rounded-lg shrink-0">
            <Percent className="h-5 w-5" />
          </div>
          <div>
            <h3 className="font-bold text-slate-900 text-sm">
              Simulator What-If Perubahan Suku Bunga KPR
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Uji dampak kenaikan bunga floating atau penurunan bunga refinancing terhadap sisa tenor, cicilan bulanan, dan total bunga KPR.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
            <button
              type="button"
              onClick={() => setSourceMode('saved')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sourceMode === 'saved'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              KPR Tersimpan ({activeKprDebts.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceMode('calculator')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                sourceMode === 'calculator'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Parameter Kalkulator KPR
            </button>
          </div>

          {sourceMode === 'saved' && activeKprDebts.length > 0 && (
            <select
              aria-label="Pilih KPR Aktif untuk Simulasi Bunga"
              value={resolvedSavedKpr?.id || ''}
              onChange={(e) => setSelectedKprId(e.target.value)}
              className="bg-slate-50 border border-slate-200 text-slate-800 text-xs font-medium rounded-lg px-3 py-1.5 focus:outline-none focus:ring-2 focus:ring-slate-300 max-w-[220px] truncate cursor-pointer"
            >
              {activeKprDebts.map((kpr) => (
                <option key={kpr.id} value={kpr.id}>
                  {kpr.name} ({formatCompactIDR(kpr.balance)})
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Empty State when Saved mode selected with 0 saved KPRs */}
      {sourceMode === 'saved' && activeKprDebts.length === 0 ? (
        <div className="py-10 text-center space-y-3 border border-dashed border-slate-200 rounded-lg">
          <div className="w-10 h-10 rounded-lg bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
            <Home className="h-5 w-5" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <p className="text-sm font-semibold text-slate-800">
              Belum Ada KPR Aktif Tersimpan
            </p>
            <p className="text-xs text-slate-500">
              Simpan pinjaman KPR terlebih dahulu atau gunakan parameter dari Kalkulator KPR untuk menguji sensitivitas suku bunga.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSourceMode('calculator')}
            className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Gunakan Parameter Kalkulator KPR
          </button>
        </div>
      ) : activeBaseline.principal <= 0 ? (
        <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 rounded-lg">
          <p className="text-sm font-semibold text-slate-700">
            Pokok Pinjaman KPR Masih Rp 0
          </p>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            Pastikan harga properti lebih besar daripada uang muka pada Kalkulator KPR untuk menjalankan simulasi suku bunga.
          </p>
        </div>
      ) : (
        <>
          {/* Baseline Metadata + Mode Toggle */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 bg-slate-50 border border-slate-200/80 rounded-xl p-4">
            <div className="space-y-1">
              <div className="text-xs font-bold text-slate-900">
                {activeBaseline.label}
              </div>
              <div className="text-xs text-slate-600 font-mono tabular-nums flex flex-wrap items-center gap-2">
                <span>Sisa Pokok {formatterIDR.format(simulation.principal)}</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>Bunga Awal {simulation.baselineRate.toFixed(2)}%/thn</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>Cicilan {formatterIDR.format(simulation.baselineMonthlyPayment)}/bln</span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>Tenor {formatMonthsAsYearsMonths(simulation.baselineMonths)}</span>
              </div>
            </div>

            <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg self-start lg:self-auto">
              <button
                type="button"
                onClick={() => setLockMode('fixed-payment')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lockMode === 'fixed-payment'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Cicilan Tetap (Uji Tenor)
              </button>
              <button
                type="button"
                onClick={() => setLockMode('fixed-tenor')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  lockMode === 'fixed-tenor'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Tenor Tetap (Uji Cicilan)
              </button>
            </div>
          </div>

          {/* Interactive Interest Rate Slider & Quick Scenario Buttons */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <label
                htmlFor="kpr-whatif-rate-slider"
                className="text-xs font-semibold text-slate-700"
              >
                Suku Bunga Simulasi Baru (%/tahun)
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={0}
                  max={25}
                  step={0.25}
                  value={simulatedRate}
                  onChange={(e) => {
                    const parsed = parseFloat(e.target.value);
                    if (Number.isFinite(parsed)) {
                      setSimulatedRate(Math.max(0, Math.min(25, parsed)));
                    }
                  }}
                  aria-label="Input angka suku bunga simulasi"
                  className="w-20 bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-mono tabular-nums font-bold text-slate-900 text-right focus:outline-none focus:ring-2 focus:ring-slate-400"
                />
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-600">
                  % ({simulation.rateDelta >= 0 ? '+' : ''}
                  {simulation.rateDelta.toFixed(2)}%)
                </span>
                <button
                  type="button"
                  onClick={() => setSimulatedRate(activeBaseline.rate)}
                  className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-medium inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
            </div>

            <input
              id="kpr-whatif-rate-slider"
              type="range"
              min={0}
              max={25}
              step={0.25}
              value={simulatedRate}
              onChange={(e) => setSimulatedRate(parseFloat(e.target.value))}
              className="w-full accent-slate-900 cursor-pointer"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 font-mono tabular-nums">
              <span>0%</span>
              <div className="flex flex-wrap items-center gap-1.5 font-sans">
                {quickRateDeltas.map((delta) => {
                  const target = Math.max(0, Math.min(25, Number((activeBaseline.rate + delta).toFixed(2))));
                  const isActive = Math.abs(simulatedRate - target) < 0.01;
                  return (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => setSimulatedRate(target)}
                      className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {delta > 0 ? `+${delta}%` : `${delta}%`} ({target.toFixed(1)}%)
                    </button>
                  );
                })}
              </div>
              <span>25%</span>
            </div>
          </div>

          {/* Negative Amortization Alert (if Fixed Payment cannot cover new interest) */}
          {simulation.isNegativeAmortization && (
            <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/70 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5 text-rose-900">
                <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-bold">
                    Amortisasi Negatif: Cicilan Saat Ini Tidak Cukup Menutup Bunga Bulanan
                  </div>
                  <p className="text-rose-800 leading-relaxed">
                    Pada bunga <strong className="font-mono">{simulation.simulatedRate.toFixed(2)}%</strong>, bunga bulan pertama mencapai{' '}
                    <strong className="font-mono">{formatterIDR.format(simulation.monthlyInterestAtNewRate)}</strong> (lebih besar dari cicilan tetap{' '}
                    <strong className="font-mono">{formatterIDR.format(simulation.baselineMonthlyPayment)}</strong>). Saldo KPR tidak akan pernah lunas kecuali cicilan dinaikkan minimal{' '}
                    <strong className="font-mono">{formatterIDR.format(simulation.minViableMonthlyPayment)}/bln</strong>.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLockMode('fixed-tenor')}
                className="px-3.5 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start md:self-center"
              >
                Beralih ke Mode Tenor Tetap
              </button>
            </div>
          )}

          {/* 3-Column Comparison Metrics */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Metric 1: Sisa Tenor */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5">
              <div className="text-xs font-semibold text-slate-500">
                Dampak Sisa Tenor KPR
              </div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                {simulation.isNegativeAmortization
                  ? 'Tidak Lunas'
                  : simulation.isCappedAtMaxTenor
                  ? '> 50 Tahun'
                  : `${simulation.simulatedMonths} Bulan`}
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                {simulation.isNegativeAmortization
                  ? `Awal: ${formatMonthsAsYearsMonths(simulation.baselineMonths)}`
                  : `${formatMonthsAsYearsMonths(simulation.simulatedMonths)} · Awal: ${formatMonthsAsYearsMonths(simulation.baselineMonths)}`}
              </div>
              <div
                className={`text-xs font-semibold font-mono tabular-nums ${
                  simulation.isNegativeAmortization || simulation.monthsDelta > 0
                    ? 'text-rose-600'
                    : simulation.monthsDelta < 0
                    ? 'text-emerald-700'
                    : 'text-slate-500'
                }`}
              >
                {simulation.isNegativeAmortization
                  ? 'Perlu penyesuaian cicilan bulanan'
                  : simulation.monthsDelta > 0
                  ? `Bertambah +${simulation.monthsDelta} bulan (+${formatMonthsAsYearsMonths(simulation.monthsDelta)})`
                  : simulation.monthsDelta < 0
                  ? `Lebih cepat ${Math.abs(simulation.monthsDelta)} bulan (-${formatMonthsAsYearsMonths(Math.abs(simulation.monthsDelta))})`
                  : 'Tidak berubah (0 bulan)'}
              </div>
            </div>

            {/* Metric 2: Cicilan Bulanan */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5">
              <div className="text-xs font-semibold text-slate-500">
                Cicilan per Bulan
              </div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                {formatterIDR.format(simulation.simulatedMonthlyPayment)}
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                Awal: {formatterIDR.format(simulation.baselineMonthlyPayment)}/bln
              </div>
              <div
                className={`text-xs font-semibold font-mono tabular-nums ${
                  simulation.monthlyPaymentDelta > 0
                    ? 'text-rose-600'
                    : simulation.monthlyPaymentDelta < 0
                    ? 'text-emerald-700'
                    : 'text-slate-500'
                }`}
              >
                {simulation.monthlyPaymentDelta > 0
                  ? `Naik +${formatterIDR.format(simulation.monthlyPaymentDelta)}/bln`
                  : simulation.monthlyPaymentDelta < 0
                  ? `Turun -${formatterIDR.format(Math.abs(simulation.monthlyPaymentDelta))}/bln`
                  : 'Cicilan dipertahankan tetap'}
              </div>
            </div>

            {/* Metric 3: Total Bunga Dibayarkan */}
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/60 space-y-1.5">
              <div className="text-xs font-semibold text-slate-500">
                Total Bunga Dibayarkan
              </div>
              <div className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                {simulation.isNegativeAmortization
                  ? 'Tak Terbatas'
                  : formatterIDR.format(simulation.simulatedTotalInterest)}
              </div>
              <div className="text-xs text-slate-500 font-mono tabular-nums">
                Awal: {formatterIDR.format(simulation.baselineTotalInterest)}
              </div>
              <div
                className={`text-xs font-semibold font-mono tabular-nums ${
                  simulation.isNegativeAmortization || simulation.interestDelta > 0
                    ? 'text-rose-600'
                    : simulation.interestDelta < 0
                    ? 'text-emerald-700'
                    : 'text-slate-500'
                }`}
              >
                {simulation.isNegativeAmortization
                  ? 'Bunga bulanan melampaui cicilan'
                  : simulation.interestDelta > 0
                  ? `Beban bunga naik +${formatterIDR.format(simulation.interestDelta)}`
                  : simulation.interestDelta < 0
                  ? `Hemat bunga ${formatterIDR.format(Math.abs(simulation.interestDelta))}`
                  : 'Total bunga tidak berubah'}
              </div>
            </div>
          </div>

          {/* Dual-Curve Recharts Balance Comparison */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-800">
                Perbandingan Kurva Sisa Pokok KPR: Bunga Awal ({simulation.baselineRate.toFixed(1)}%) vs Simulasi ({simulation.simulatedRate.toFixed(1)}%)
              </span>
              <span className="text-[11px] text-slate-500">
                Mode: {lockMode === 'fixed-payment' ? 'Cicilan Tetap' : 'Tenor Tetap'}
              </span>
            </div>

            <div className="w-full h-[270px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={simulation.yearlyComparison}
                  margin={{ top: 10, right: 16, left: 6, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="yearLabel"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={{ stroke: '#cbd5e1' }}
                    minTickGap={16}
                  />
                  <YAxis
                    tickFormatter={(v) => formatCompactIDR(Number(v) || 0)}
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    tickLine={false}
                    axisLine={false}
                    width={76}
                  />
                  <Tooltip
                    content={({ active, payload, label }) => {
                      if (!active || !payload || payload.length === 0) return null;
                      const baseVal = Number(
                        payload.find((p) => p.dataKey === 'baselineBalance')?.value ?? 0
                      );
                      const simVal = Number(
                        payload.find((p) => p.dataKey === 'simulatedBalance')?.value ?? 0
                      );
                      const diff = simVal - baseVal;
                      return (
                        <div className="bg-slate-900 text-white rounded-lg p-3 shadow-lg border border-slate-800 text-xs space-y-1.5 min-w-[225px]">
                          <div className="font-bold text-slate-100 border-b border-slate-700 pb-1">
                            {label}
                          </div>
                          <div className="flex justify-between gap-4 font-mono tabular-nums">
                            <span className="text-slate-300 font-sans">
                              Skenario Awal ({simulation.baselineRate.toFixed(1)}%)
                            </span>
                            <span className="font-semibold text-blue-300">
                              {formatterIDR.format(baseVal)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4 font-mono tabular-nums">
                            <span className="text-slate-300 font-sans">
                              Simulasi ({simulation.simulatedRate.toFixed(1)}%)
                            </span>
                            <span className="font-bold text-rose-300">
                              {formatterIDR.format(simVal)}
                            </span>
                          </div>
                          <div className="flex justify-between gap-4 font-mono tabular-nums border-t border-slate-700 pt-1">
                            <span className="text-slate-400 font-sans">Selisih Sisa Pokok</span>
                            <span
                              className={`font-bold ${
                                diff > 0
                                  ? 'text-rose-400'
                                  : diff < 0
                                  ? 'text-emerald-400'
                                  : 'text-slate-300'
                              }`}
                            >
                              {diff > 0 ? '+' : ''}
                              {formatterIDR.format(diff)}
                            </span>
                          </div>
                        </div>
                      );
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '6px' }} />
                  <Line
                    type="monotone"
                    dataKey="baselineBalance"
                    name={`Sisa Pokok Awal (${simulation.baselineRate.toFixed(1)}%)`}
                    stroke="#2563eb"
                    strokeWidth={2}
                    strokeDasharray="5 4"
                    dot={false}
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="simulatedBalance"
                    name={`Sisa Pokok Simulasi (${simulation.simulatedRate.toFixed(1)}%)`}
                    stroke={simulation.rateDelta > 0 ? '#e11d48' : '#059669'}
                    strokeWidth={2.5}
                    dot={false}
                    isAnimationActive={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
