import React, { useMemo, useState } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Activity,
  Flame,
  Snowflake,
  TrendingDown,
  Clock,
  CalendarCheck,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import { FormattedNumberInput } from './FormattedNumberInput';
import { formatterIDR } from '../utils/formatters';
import {
  AccelerationDebtInput,
  AccelerationTimelinePoint,
  DebtAccelerationSimulation,
  DebtPayoffStrategy,
  formatDurationMonths,
} from '../utils/debtAcceleration';
import { InterestSavingsTipCard } from './InterestSavingsTipCard';

interface DebtAccelerationDashboardProps {
  activeDebts: AccelerationDebtInput[];
  simulation: DebtAccelerationSimulation;
  strategy: DebtPayoffStrategy;
  onChangeStrategy: (next: DebtPayoffStrategy) => void;
  extraPayment: number;
  onChangeExtraPayment: (next: number) => void;
  onNavigateToPayDebt?: (debtId?: string) => void;
}

const EXTRA_PRESETS = [0, 250000, 500000, 1000000, 2000000];

export const DebtAccelerationDashboard: React.FC<DebtAccelerationDashboardProps> = ({
  activeDebts,
  simulation,
  strategy,
  onChangeStrategy,
  extraPayment,
  onChangeExtraPayment,
  onNavigateToPayDebt,
}) => {
  const [showPayoffOrder, setShowPayoffOrder] = useState<boolean>(false);

  const sliderMax = useMemo(() => {
    const dynamicMax = Math.max(
      5000000,
      Math.ceil((simulation.totalMinPayment * 1.5) / 500000) * 500000
    );
    return Math.min(25000000, Math.max(dynamicMax, extraPayment));
  }, [simulation.totalMinPayment, extraPayment]);

  const formatCompactRp = (val: number) => {
    if (val >= 1000000000) return `${(val / 1000000000).toFixed(1)}M`;
    if (val >= 1000000) return `${(val / 1000000).toFixed(1)}jt`;
    if (val >= 1000) return `${Math.round(val / 1000)}rb`;
    return String(val);
  };

  if (!simulation.hasActiveDebts) {
    return (
      <section
        aria-label="Acceleration Dashboard"
        className="bg-white rounded-xl border border-slate-200 p-6"
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Acceleration Dashboard · Bebas Utang Aktif
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Saat ini tidak ada saldo utang aktif yang perlu dipercepat pelunasannya. Jika Anda menambahkan pinjaman atau tagihan kartu kredit baru, simulasi penghematan bunga Avalanche dan Snowball akan aktif otomatis di sini.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const { selectedResult, baseline, avalanche, snowball } = simulation;
  const strategyLabel = strategy === 'avalanche' ? 'Avalanche' : 'Snowball';
  const interestAvoidedPct =
    baseline.totalInterest > 0
      ? Math.round((selectedResult.interestSaved / baseline.totalInterest) * 100)
      : 0;

  return (
    <section
      aria-label="Acceleration Dashboard Simulasi Percepatan Utang"
      className="bg-white rounded-xl border border-slate-200 p-6 space-y-6"
    >
      {/* Header Row + Strategy Switcher */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-emerald-700 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Acceleration Dashboard · Simulasi Percepatan Utang
            </h2>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
            Masukkan dana tambahan bulanan untuk mensimulasikan penghematan bunga kumulatif dan percepatan bebas utang pada{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-700">
              {simulation.activeDebtCount} kewajiban aktif
            </span>{' '}
            menggunakan metode Avalanche atau Snowball.
          </p>
        </div>

        {/* Functional Strategy Toggle */}
        <div
          role="tablist"
          aria-label="Pilih metode percepatan utang"
          className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={strategy === 'avalanche'}
            onClick={() => onChangeStrategy('avalanche')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
              strategy === 'avalanche'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Flame className="h-3.5 w-3.5 text-rose-600 shrink-0" />
            <span>Avalanche</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={strategy === 'snowball'}
            onClick={() => onChangeStrategy('snowball')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
              strategy === 'snowball'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Snowflake className="h-3.5 w-3.5 text-blue-600 shrink-0" />
            <span>Snowball</span>
          </button>
        </div>
      </div>

      {/* Extra Monthly Payment Input Bar */}
      <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <label
              htmlFor="acceleration-extra-payment"
              className="block text-xs font-semibold text-slate-800"
            >
              Tambahan Pembayaran Bulanan (Ekstra)
            </label>
            <p className="text-[11px] text-slate-500">
              Otomatis digabungkan dengan cicilan minimum ({formatterIDR.format(simulation.totalMinPayment)}/bln) dan rollover utang yang lunas.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-44">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-600">
                Rp
              </span>
              <FormattedNumberInput
                id="acceleration-extra-payment"
                value={extraPayment}
                onChange={(_, numVal) => onChangeExtraPayment(Math.max(0, numVal))}
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {EXTRA_PRESETS.map((preset) => {
                const isSelected = extraPayment === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChangeExtraPayment(preset)}
                    className={`px-2.5 py-2 rounded-lg text-xs font-mono tabular-nums font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                      isSelected
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {preset === 0 ? 'Rp 0' : `+${formatCompactRp(preset)}`}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="space-y-1">
          <input
            type="range"
            aria-label="Slider tambahan pembayaran bulanan"
            min={0}
            max={sliderMax}
            step={50000}
            value={Math.min(sliderMax, extraPayment)}
            onChange={(e) => onChangeExtraPayment(Number(e.target.value))}
            className="w-full accent-slate-900 cursor-pointer"
          />
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500">
            <span>Rp 0</span>
            <span>Ekstra aktif: {formatterIDR.format(extraPayment)}/bln</span>
            <span>{formatterIDR.format(sliderMax)}</span>
          </div>
        </div>
      </div>

      {/* 4-Column Flat KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 lg:divide-x divide-slate-200 border-y border-slate-200 py-4 gap-y-4 lg:gap-y-0">
        <div className="pr-4">
          <div className="text-xs font-medium text-slate-500">
            Estimasi Penghematan Bunga
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-lg font-bold font-mono tabular-nums text-emerald-700">
            <TrendingDown className="h-4 w-4 shrink-0" />
            <span>{formatterIDR.format(selectedResult.interestSaved)}</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            Total bunga: {formatCompactRp(selectedResult.totalInterest)} (dari {formatCompactRp(baseline.totalInterest)})
          </div>
        </div>

        <div className="lg:px-5 pr-4">
          <div className="text-xs font-medium text-slate-500">
            Waktu Pelunasan Dipercepat
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-lg font-bold font-mono tabular-nums text-slate-900">
            <Clock className="h-4 w-4 text-blue-600 shrink-0" />
            <span>
              {selectedResult.monthsSaved > 0
                ? `${formatDurationMonths(selectedResult.monthsSaved)}`
                : '0 bulan'}
            </span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            {formatDurationMonths(selectedResult.monthsToPayoff)} vs {formatDurationMonths(baseline.monthsToPayoff)}
          </div>
        </div>

        <div className="lg:px-5 pr-4 pt-3 lg:pt-0">
          <div className="text-xs font-medium text-slate-500">
            Estimasi Bebas Utang
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-lg font-bold font-mono tabular-nums text-slate-900">
            <CalendarCheck className="h-4 w-4 text-emerald-700 shrink-0" />
            <span>{selectedResult.payoffDateLabel}</span>
          </div>
          <div className="mt-0.5 text-xs text-slate-500">
            Tanpa ekstra: {baseline.payoffDateLabel}
          </div>
        </div>

        <div className="lg:pl-5 pt-3 lg:pt-0">
          <div className="text-xs font-medium text-slate-500">
            Total Cicilan Bulanan Baru
          </div>
          <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
            {formatterIDR.format(simulation.newMonthlyPayment)}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
            Pokok utang: {formatCompactRp(simulation.totalStartingBalance)}
          </div>
        </div>
      </div>

      {/* Warning if any debt hits 50-year cap */}
      {(baseline.capped || selectedResult.capped) && (
        <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            Sebagian utang memiliki cicilan minimum yang lebih kecil dari bunga bulanan sehingga simulasi dibatasi hingga 50 tahun. Tambahkan pembayaran ekstra untuk mempercepat pengurangan pokok.
          </span>
        </div>
      )}

      {/* Dynamic Gemini Interest Savings Tip Card */}
      <InterestSavingsTipCard
        activeDebts={activeDebts}
        simulation={simulation}
        strategy={strategy}
        extraPayment={extraPayment}
        onApplyStrategy={onChangeStrategy}
        onNavigateToPayDebt={onNavigateToPayDebt}
      />

      {/* Side-by-Side 2-Column Charts: Remaining Balance vs Cumulative Interest Saved */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-stretch">
        {/* Left Chart: Baseline vs Accelerated Remaining Balance */}
        <div className="space-y-3 flex flex-col">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-800">
                Kurva Penurunan Saldo Utang
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Baseline vs {strategyLabel}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-0.5 border-t-2 border-dashed border-slate-400 inline-block" />
                <span>Tanpa Ekstra (Baseline)</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2 rounded-xs bg-emerald-600 inline-block" />
                <span>Dipercepat ({strategyLabel})</span>
              </span>
            </div>
          </div>

          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={simulation.chartTimeline}
                margin={{ top: 10, right: 12, left: 2, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="accelBalanceFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.22} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="monthLabel"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                  minTickGap={28}
                />
                <YAxis
                  tickFormatter={(val: number) => formatCompactRp(val)}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={50}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as AccelerationTimelinePoint;
                    const diff = Math.max(0, pt.baselineBalance - pt.acceleratedBalance);
                    return (
                      <div className="bg-white border border-slate-200 rounded-lg shadow-md p-3 text-xs space-y-1.5 min-w-[220px]">
                        <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
                          {pt.monthLabel} {pt.monthIndex > 0 ? `(Bulan ke-${pt.monthIndex})` : ''}
                        </div>
                        <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                          <span className="text-slate-500 font-sans">Saldo Baseline</span>
                          <span className="font-semibold text-slate-700">
                            {formatterIDR.format(pt.baselineBalance)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                          <span className="text-slate-500 font-sans">Saldo Dipercepat</span>
                          <span className="font-bold text-emerald-700">
                            {formatterIDR.format(pt.acceleratedBalance)}
                          </span>
                        </div>
                        {diff > 0 && (
                          <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 font-mono tabular-nums">
                            <span className="text-slate-500 font-sans">Saldo Lebih Rendah</span>
                            <span className="font-bold text-emerald-700">
                              -{formatterIDR.format(diff)}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="baselineBalance"
                  name="Tanpa Ekstra (Baseline)"
                  stroke="#94a3b8"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  fill="transparent"
                  dot={false}
                />
                <Area
                  type="monotone"
                  dataKey="acceleratedBalance"
                  name="Dipercepat"
                  stroke="#059669"
                  strokeWidth={2.5}
                  fill="url(#accelBalanceFill)"
                  dot={false}
                  activeDot={{ r: 5, fill: '#059669', stroke: '#ffffff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right Chart: Cumulative Interest Saved + Baseline vs Accelerated Cumulative Interest */}
        <div
          aria-label="Cumulative Interest Saved Chart"
          className="space-y-3 flex flex-col xl:border-l xl:border-slate-200 xl:pl-6 pt-5 xl:pt-0 border-t xl:border-t-0 border-slate-200"
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-800">
                Cumulative Interest Saved · Total Bunga Dihindari
              </h3>
              <span className="text-xs font-mono tabular-nums font-bold text-emerald-700">
                +{formatterIDR.format(selectedResult.interestSaved)}
                {interestAvoidedPct > 0 ? ` (${interestAvoidedPct}%)` : ''}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-0.5 border-t-2 border-dashed border-slate-400 inline-block" />
                <span>Bunga Baseline</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-4 h-0.5 bg-blue-600 inline-block" />
                <span>Bunga Dipercepat</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-2 rounded-xs bg-emerald-600 inline-block" />
                <span>Bunga Dihemat (Kumulatif)</span>
              </span>
            </div>
          </div>

          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={simulation.chartTimeline}
                margin={{ top: 10, right: 12, left: 2, bottom: 4 }}
              >
                <defs>
                  <linearGradient id="cumInterestSavedFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#059669" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#059669" stopOpacity={0.03} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="monthLabel"
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={{ stroke: '#cbd5e1' }}
                  tickLine={false}
                  minTickGap={28}
                />
                <YAxis
                  tickFormatter={(val: number) => formatCompactRp(val)}
                  tick={{ fill: '#64748b', fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={50}
                />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) return null;
                    const pt = payload[0].payload as AccelerationTimelinePoint;
                    const pctSaved =
                      pt.baselineCumulativeInterest > 0
                        ? Math.round(
                            (pt.cumulativeInterestSaved / pt.baselineCumulativeInterest) * 100
                          )
                        : 0;
                    return (
                      <div className="bg-white border border-slate-200 rounded-lg shadow-md p-3 text-xs space-y-1.5 min-w-[235px]">
                        <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
                          {pt.monthLabel} {pt.monthIndex > 0 ? `(Bulan ke-${pt.monthIndex})` : ''}
                        </div>
                        <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                          <span className="text-slate-500 font-sans">Bunga Baseline</span>
                          <span className="font-semibold text-slate-700">
                            {formatterIDR.format(pt.baselineCumulativeInterest)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                          <span className="text-slate-500 font-sans">Bunga Dipercepat</span>
                          <span className="font-semibold text-blue-700">
                            {formatterIDR.format(pt.acceleratedCumulativeInterest)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 font-mono tabular-nums">
                          <span className="text-slate-600 font-sans font-semibold">
                            Total Bunga Dihindari
                          </span>
                          <span className="font-bold text-emerald-700">
                            +{formatterIDR.format(pt.cumulativeInterestSaved)}
                            {pctSaved > 0 ? ` (${pctSaved}%)` : ''}
                          </span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="baselineCumulativeInterest"
                  name="Bunga Kumulatif Baseline"
                  stroke="#94a3b8"
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  fill="transparent"
                  dot={false}
                />
                <Area
                  type="monotone"
                  dataKey="acceleratedCumulativeInterest"
                  name="Bunga Kumulatif Dipercepat"
                  stroke="#2563eb"
                  strokeWidth={2}
                  fill="transparent"
                  dot={false}
                />
                <Area
                  type="monotone"
                  dataKey="cumulativeInterestSaved"
                  name="Total Bunga Dihemat (Kumulatif)"
                  stroke="#059669"
                  strokeWidth={2.5}
                  fill="url(#cumInterestSavedFill)"
                  dot={false}
                  activeDot={{ r: 5, fill: '#059669', stroke: '#ffffff', strokeWidth: 2 }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Side-by-Side Avalanche vs Snowball Summary */}
      <div className="border-t border-slate-200 pt-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-xs font-bold text-slate-800">
            Perbandingan Langsung · Avalanche vs Snowball (dengan Ekstra {formatterIDR.format(extraPayment)}/bln)
          </h3>
          <button
            type="button"
            onClick={() => setShowPayoffOrder((prev) => !prev)}
            className="text-xs font-semibold text-slate-700 hover:text-slate-900 underline underline-offset-2 cursor-pointer whitespace-nowrap"
          >
            {showPayoffOrder ? 'Sembunyikan Jadwal Urutan Lunas' : 'Lihat Urutan Target Lunas'}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-slate-200 rounded-xl border border-slate-200 overflow-hidden">
          {/* Avalanche Summary */}
          <button
            type="button"
            onClick={() => onChangeStrategy('avalanche')}
            className={`text-left p-4 transition-colors cursor-pointer space-y-2 ${
              strategy === 'avalanche' ? 'bg-slate-50' : 'bg-white hover:bg-slate-50/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Flame className="h-4 w-4 text-rose-600 shrink-0" />
                <span className="text-xs font-bold text-slate-900">
                  Metode Avalanche · Bunga Tertinggi
                </span>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                {strategy === 'avalanche' ? 'Aktif' : 'Pilih'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums text-xs">
              <div>
                <div className="text-[11px] font-sans text-slate-500">Hemat Bunga</div>
                <div className="font-bold text-emerald-700">
                  {formatCompactRp(avalanche.interestSaved)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">Durasi Lunas</div>
                <div className="font-bold text-slate-900">
                  {formatDurationMonths(avalanche.monthsToPayoff)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">Utang #1 Lunas</div>
                <div className="font-semibold text-slate-700">
                  {avalanche.firstDebtPayoffMonth ? `Bln ke-${avalanche.firstDebtPayoffMonth}` : '-'}
                </div>
              </div>
            </div>
            {simulation.avalancheVsSnowballInterestDiff > 0 && (
              <p className="text-[11px] text-emerald-700 font-medium">
                Lebih hemat bunga {formatterIDR.format(simulation.avalancheVsSnowballInterestDiff)} dibanding Snowball.
              </p>
            )}
          </button>

          {/* Snowball Summary */}
          <button
            type="button"
            onClick={() => onChangeStrategy('snowball')}
            className={`text-left p-4 transition-colors cursor-pointer space-y-2 ${
              strategy === 'snowball' ? 'bg-slate-50' : 'bg-white hover:bg-slate-50/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Snowflake className="h-4 w-4 text-blue-600 shrink-0" />
                <span className="text-xs font-bold text-slate-900">
                  Metode Snowball · Saldo Terkecil
                </span>
              </div>
              <span className="text-[11px] font-semibold text-slate-500">
                {strategy === 'snowball' ? 'Aktif' : 'Pilih'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 font-mono tabular-nums text-xs">
              <div>
                <div className="text-[11px] font-sans text-slate-500">Hemat Bunga</div>
                <div className="font-bold text-emerald-700">
                  {formatCompactRp(snowball.interestSaved)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">Durasi Lunas</div>
                <div className="font-bold text-slate-900">
                  {formatDurationMonths(snowball.monthsToPayoff)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">Utang #1 Lunas</div>
                <div className="font-semibold text-slate-700">
                  {snowball.firstDebtPayoffMonth ? `Bln ke-${snowball.firstDebtPayoffMonth}` : '-'}
                </div>
              </div>
            </div>
            {snowball.firstDebtPayoffMonth !== null &&
              avalanche.firstDebtPayoffMonth !== null &&
              snowball.firstDebtPayoffMonth < avalanche.firstDebtPayoffMonth && (
                <p className="text-[11px] text-blue-700 font-medium">
                  Menutup utang pertama {avalanche.firstDebtPayoffMonth - snowball.firstDebtPayoffMonth} bulan lebih cepat untuk momentum psikologis.
                </p>
              )}
          </button>
        </div>

        {/* Optional Expandable Payoff Order Table */}
        {showPayoffOrder && (
          <div className="overflow-x-auto pt-2">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 font-semibold">
                  <th className="py-2 pr-3">Urutan</th>
                  <th className="py-2 px-3">Nama Utang</th>
                  <th className="py-2 px-3 text-right">Saldo Awal</th>
                  <th className="py-2 px-3 text-right">Bunga (APR)</th>
                  <th className="py-2 px-3 text-right">Estimasi Bunga</th>
                  <th className="py-2 pl-3 text-right">Target Lunas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {selectedResult.payoffOrder.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-slate-50/80">
                    <td className="py-2 pr-3 font-mono tabular-nums text-slate-500">
                      #{idx + 1}
                    </td>
                    <td className="py-2 px-3 font-semibold text-slate-800">
                      {item.name}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                      {formatterIDR.format(item.startingBalance)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                      {item.interestRate.toFixed(1)}%
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-rose-700 whitespace-nowrap">
                      {formatterIDR.format(item.totalInterestPaid)}
                    </td>
                    <td className="py-2 pl-3 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                      {item.payoffDateLabel} (Bln {item.payoffMonth})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
