import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart,
  Bar,
  Cell,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import {
  Sliders,
  Flame,
  Snowflake,
  TrendingDown,
  Clock,
  Gift,
  PlusCircle,
  ArrowUpRight,
  ShieldCheck,
  CheckCircle2,
  BarChart3,
  LineChart as LineChartIcon,
  Sparkles,
} from 'lucide-react';
import { FormattedNumberInput } from './FormattedNumberInput';
import { formatterIDR } from '../utils/formatters';
import {
  AccelerationDebtInput,
  DebtPayoffStrategy,
  formatDurationMonths,
} from '../utils/debtAcceleration';
import {
  AlternativeComparisonBarItem,
  AlternativeComparisonChartPoint,
  AlternativeStrategyParams,
  computeSimulatorDtiProjection,
  simulateAlternativeStrategyComparison,
  SimulatorDtiProjection,
} from '../utils/debtAlternativeAndDti';
import { evaluateSixMonthClearanceMilestone } from '../utils/debtProgressAndMilestones';
import { showToast } from '../utils/toast';

interface AlternativeStrategySimulatorProps {
  activeDebts: AccelerationDebtInput[];
  currentStrategy: DebtPayoffStrategy;
  currentExtraMonthly: number;
  effectiveMonthlyIncome?: number;
  onApplyToCurrentPlan: (nextStrategy: DebtPayoffStrategy, nextExtraMonthly: number) => void;
  onSimulatorDtiChange?: (projection: SimulatorDtiProjection | null) => void;
}

const EXTRA_MONTHLY_PRESETS = [250_000, 500_000, 1_000_000, 2_000_000];
const LUMP_SUM_PRESETS = [2_000_000, 5_000_000, 10_000_000, 25_000_000];
const LUMP_SUM_MONTH_OPTIONS = [
  { month: 1, label: 'Bulan 1 (Kini)' },
  { month: 3, label: 'Bulan 3' },
  { month: 6, label: 'Bulan 6' },
  { month: 12, label: 'Bulan 12' },
];
const STEP_UP_PRESETS = [100_000, 250_000, 500_000];

export const AlternativeStrategySimulator: React.FC<AlternativeStrategySimulatorProps> = ({
  activeDebts,
  currentStrategy,
  currentExtraMonthly,
  effectiveMonthlyIncome = 0,
  onApplyToCurrentPlan,
  onSimulatorDtiChange,
}) => {
  const [altStrategy, setAltStrategy] = useState<DebtPayoffStrategy>(currentStrategy);
  const [enableExtraMonthly, setEnableExtraMonthly] = useState<boolean>(true);
  const [altExtraMonthly, setAltExtraMonthly] = useState<number>(
    Math.max(500_000, currentExtraMonthly + 500_000)
  );
  const [enableLumpSum, setEnableLumpSum] = useState<boolean>(true);
  const [lumpSumAmount, setLumpSumAmount] = useState<number>(5_000_000);
  const [lumpSumMonth, setLumpSumMonth] = useState<number>(1);
  const [enableAnnualStepUp, setEnableAnnualStepUp] = useState<boolean>(false);
  const [annualStepUpAmount, setAnnualStepUpAmount] = useState<number>(250_000);
  const [chartView, setChartView] = useState<'bar' | 'cumulative'>('bar');
  const [appliedFlash, setAppliedFlash] = useState<boolean>(false);

  const alternativeParams: AlternativeStrategyParams = useMemo(
    () => ({
      strategy: altStrategy,
      enableExtraMonthly,
      extraMonthlyPayment: altExtraMonthly,
      enableLumpSum,
      lumpSumAmount,
      lumpSumMonth,
      enableAnnualStepUp,
      annualStepUpAmount,
    }),
    [
      altStrategy,
      enableExtraMonthly,
      altExtraMonthly,
      enableLumpSum,
      lumpSumAmount,
      lumpSumMonth,
      enableAnnualStepUp,
      annualStepUpAmount,
    ]
  );

  const comparison = useMemo(
    () =>
      simulateAlternativeStrategyComparison({
        debts: activeDebts,
        currentStrategy,
        currentExtraMonthly,
        alternative: alternativeParams,
      }),
    [activeDebts, currentStrategy, currentExtraMonthly, alternativeParams]
  );

  // Live DTI trajectory projection synchronized with DebtToIncomeImpactGauge
  const simulatorDtiProjection = useMemo(() => {
    if (!comparison.hasActiveDebts) return null;
    return computeSimulatorDtiProjection({
      comparison,
      effectiveMonthlyIncome,
    });
  }, [comparison, effectiveMonthlyIncome]);

  useEffect(() => {
    onSimulatorDtiChange?.(simulatorDtiProjection);
  }, [simulatorDtiProjection, onSimulatorDtiChange]);

  // Trigger celebratory toast when user-adjusted alternative scenario projects full debt clearance within 6 months
  const altMilestoneAlert = useMemo(
    () =>
      evaluateSixMonthClearanceMilestone({
        context: 'alternative-simulator',
        hasActiveDebts: comparison.hasActiveDebts,
        strategy: altStrategy,
        monthsToPayoff: comparison.alternativePlan.monthsToPayoff,
        payoffDateLabel: comparison.alternativePlan.payoffDateLabel,
        interestSaved: comparison.alternativePlan.interestSavedVsMinimum,
        capped: comparison.alternativePlan.capped,
      }),
    [comparison, altStrategy]
  );

  const hasMountedAltRef = useRef<boolean>(false);
  const lastAltMilestoneRef = useRef<string | null>(null);
  useEffect(() => {
    if (!hasMountedAltRef.current) {
      hasMountedAltRef.current = true;
      lastAltMilestoneRef.current = altMilestoneAlert.isQualified
        ? altMilestoneAlert.milestoneKey
        : null;
      return;
    }
    if (!altMilestoneAlert.isQualified) {
      lastAltMilestoneRef.current = null;
      return;
    }
    if (lastAltMilestoneRef.current === altMilestoneAlert.milestoneKey) {
      return;
    }
    const timer = window.setTimeout(() => {
      lastAltMilestoneRef.current = altMilestoneAlert.milestoneKey;
      showToast({
        type: 'success',
        title: altMilestoneAlert.toastTitle,
        message: altMilestoneAlert.toastMessage,
        duration: 6500,
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [altMilestoneAlert]);

  const formatCompactRp = (val: number) => {
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';
    if (abs >= 1_000_000_000) return `${sign}${(abs / 1_000_000_000).toFixed(1)}M`;
    if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}jt`;
    if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}rb`;
    return `${sign}${Math.round(abs)}`;
  };

  if (!comparison.hasActiveDebts) {
    return (
      <section
        aria-label="Alternative Strategy Simulator"
        className="bg-white rounded-xl border border-slate-200 p-6"
      >
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-emerald-50 text-emerald-700 shrink-0">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Alternative Strategy Simulator · Tidak Ada Utang Aktif
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed">
              Tambahkan pinjaman, KPR, kartu kredit, atau PayLater aktif untuk menguji berbagai skenario pelunasan alternatif seperti dana windfall (THR/bonus) atau variasi cicilan ekstra bulanan.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const applyPresetScenario = (
    preset: 'windfall' | 'boost-monthly' | 'hybrid' | 'switch-strategy'
  ) => {
    setAppliedFlash(false);
    if (preset === 'windfall') {
      setAltStrategy(currentStrategy);
      setEnableExtraMonthly(currentExtraMonthly > 0);
      setAltExtraMonthly(currentExtraMonthly);
      setEnableLumpSum(true);
      setLumpSumAmount(Math.min(10_000_000, Math.max(2_000_000, Math.round(comparison.totalStartingBalance * 0.2 / 500_000) * 500_000)));
      setLumpSumMonth(1);
      setEnableAnnualStepUp(false);
    } else if (preset === 'boost-monthly') {
      setAltStrategy(currentStrategy);
      setEnableExtraMonthly(true);
      setAltExtraMonthly(currentExtraMonthly + 1_000_000);
      setEnableLumpSum(false);
      setEnableAnnualStepUp(false);
    } else if (preset === 'hybrid') {
      setAltStrategy('avalanche');
      setEnableExtraMonthly(true);
      setAltExtraMonthly(currentExtraMonthly + 500_000);
      setEnableLumpSum(true);
      setLumpSumAmount(5_000_000);
      setLumpSumMonth(3);
      setEnableAnnualStepUp(true);
      setAnnualStepUpAmount(250_000);
    } else {
      setAltStrategy(currentStrategy === 'avalanche' ? 'snowball' : 'avalanche');
      setEnableExtraMonthly(true);
      setAltExtraMonthly(currentExtraMonthly);
      setEnableLumpSum(false);
      setEnableAnnualStepUp(false);
    }
  };

  const handleApplyToCurrent = () => {
    onApplyToCurrentPlan(altStrategy, comparison.effectiveExtraMonthly);
    setAppliedFlash(true);
    window.setTimeout(() => setAppliedFlash(false), 2400);
  };

  const extraSavedVsCurrent = comparison.additionalInterestSavedVsCurrent;
  const isAltBetter = extraSavedVsCurrent > 0;
  const isAltWorse = extraSavedVsCurrent < 0;

  const extraSliderMax = Math.max(
    5_000_000,
    Math.min(25_000_000, Math.max(altExtraMonthly, Math.ceil((comparison.totalMinPayment * 1.5) / 500_000) * 500_000))
  );

  const barColors: Record<AlternativeComparisonBarItem['id'], string> = {
    minimum: '#94a3b8',
    current: '#2563eb',
    alternative: isAltWorse ? '#e11d48' : '#059669',
  };

  return (
    <section
      aria-label="Alternative Strategy Simulator"
      className="bg-white rounded-xl border border-slate-200 p-6 space-y-6"
    >
      {/* Header Row + Quick Scenario Presets */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-emerald-700 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Alternative Strategy Simulator · Uji Skenario Pelunasan Alternatif
            </h2>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
            Aktifkan atau ubah kombinasi cicilan ekstra bulanan, dana windfall sekaligus (THR/bonus), dan kenaikan tahunan untuk membandingkan total bunga dihemat langsung terhadap rencana pelunasan Anda saat ini.
          </p>
          <div className="text-[11px] text-slate-500 font-medium pt-0.5">
            <span>
              Rencana aktif saat ini:{' '}
              <strong className="text-slate-700">
                {currentStrategy === 'avalanche' ? 'Avalanche' : 'Snowball'}
              </strong>
            </span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="font-mono tabular-nums text-slate-700">
              Ekstra {formatterIDR.format(currentExtraMonthly)}/bln
            </span>
          </div>
        </div>

        {/* Quick Preset Buttons */}
        <div className="flex flex-wrap items-center gap-1.5 self-start shrink-0">
          <button
            type="button"
            onClick={() => applyPresetScenario('windfall')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Windfall / THR
          </button>
          <button
            type="button"
            onClick={() => applyPresetScenario('boost-monthly')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            +Rp 1jt / Bln
          </button>
          <button
            type="button"
            onClick={() => applyPresetScenario('hybrid')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Kombinasi Lengkap
          </button>
          <button
            type="button"
            onClick={() => applyPresetScenario('switch-strategy')}
            className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Bandingkan {currentStrategy === 'avalanche' ? 'Snowball' : 'Avalanche'}
          </button>
        </div>
      </div>

      {/* Main Layout: Left Variable Toggles (5 cols) | Right Live Comparison Chart (7 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Variable Toggle Control Panel */}
        <div className="xl:col-span-5 space-y-3.5">
          {/* 1. Alternative Strategy Toggle */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-bold text-slate-800">Metode Strategi Alternatif</div>
              <div className="text-[11px] text-slate-500">
                Uji prioritas bunga tertinggi atau saldo terkecil
              </div>
            </div>
            <div
              role="tablist"
              aria-label="Metode strategi alternatif"
              className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg shrink-0"
            >
              <button
                type="button"
                role="tab"
                aria-selected={altStrategy === 'avalanche'}
                onClick={() => setAltStrategy('avalanche')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  altStrategy === 'avalanche'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Flame className="h-3 w-3 text-rose-600" />
                Avalanche
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={altStrategy === 'snowball'}
                onClick={() => setAltStrategy('snowball')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  altStrategy === 'snowball'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Snowflake className="h-3 w-3 text-blue-600" />
                Snowball
              </button>
            </div>
          </div>

          {/* 2. Extra Monthly Payment Variable */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <PlusCircle className="h-4 w-4 text-emerald-700 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-slate-800">
                    Variasi Cicilan Ekstra Bulanan
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Tambahan rutin setiap bulan di atas cicilan minimum
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enableExtraMonthly}
                aria-label="Aktifkan variasi cicilan ekstra bulanan"
                onClick={() => setEnableExtraMonthly((prev) => !prev)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  enableExtraMonthly ? 'bg-slate-900' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    enableExtraMonthly ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {enableExtraMonthly && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-40">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                      Rp
                    </span>
                    <FormattedNumberInput
                      value={altExtraMonthly}
                      onChange={(_, numVal) => setAltExtraMonthly(Math.max(0, numVal))}
                      className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 py-1.5 text-xs font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {EXTRA_MONTHLY_PRESETS.map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setAltExtraMonthly(val)}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono tabular-nums font-semibold cursor-pointer transition-colors ${
                          altExtraMonthly === val
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        +{formatCompactRp(val)}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  type="range"
                  aria-label="Slider ekstra bulanan alternatif"
                  min={0}
                  max={extraSliderMax}
                  step={50_000}
                  value={Math.min(extraSliderMax, altExtraMonthly)}
                  onChange={(e) => setAltExtraMonthly(Number(e.target.value))}
                  className="w-full accent-slate-900 cursor-pointer"
                />
              </div>
            )}
          </div>

          {/* 3. One-Time Lump-Sum Windfall Variable */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Gift className="h-4 w-4 text-emerald-700 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-slate-800">
                    Dana Windfall / Pelunasan Sekaligus
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Bonus tahunan, THR, atau hasil penjualan aset
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enableLumpSum}
                aria-label="Aktifkan dana windfall sekaligus"
                onClick={() => setEnableLumpSum((prev) => !prev)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  enableLumpSum ? 'bg-slate-900' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    enableLumpSum ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {enableLumpSum && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative w-40">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">
                      Rp
                    </span>
                    <FormattedNumberInput
                      value={lumpSumAmount}
                      onChange={(_, numVal) => setLumpSumAmount(Math.max(0, numVal))}
                      className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-2.5 py-1.5 text-xs font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {LUMP_SUM_PRESETS.map((val) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => setLumpSumAmount(val)}
                        className={`px-2 py-1 rounded-md text-[11px] font-mono tabular-nums font-semibold cursor-pointer transition-colors ${
                          lumpSumAmount === val
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {formatCompactRp(val)}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Timing selector for Windfall */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <span className="text-[11px] font-medium text-slate-600">
                    Waktu Masuk Dana:
                  </span>
                  <div className="flex flex-wrap gap-1">
                    {LUMP_SUM_MONTH_OPTIONS.map((opt) => (
                      <button
                        key={opt.month}
                        type="button"
                        onClick={() => setLumpSumMonth(opt.month)}
                        className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer transition-colors whitespace-nowrap ${
                          lumpSumMonth === opt.month
                            ? 'bg-emerald-700 text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 4. Optional Annual Step-Up Variable */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ArrowUpRight className="h-4 w-4 text-emerald-700 shrink-0" />
                <div>
                  <div className="text-xs font-bold text-slate-800">
                    Kenaikan Ekstra Tahunan (Step-Up)
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Otomatis tambah cicilan ekstra setiap kenaikan gaji tahunan
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={enableAnnualStepUp}
                aria-label="Aktifkan kenaikan ekstra tahunan"
                onClick={() => setEnableAnnualStepUp((prev) => !prev)}
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  enableAnnualStepUp ? 'bg-slate-900' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    enableAnnualStepUp ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {enableAnnualStepUp && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {STEP_UP_PRESETS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setAnnualStepUpAmount(val)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-mono tabular-nums font-semibold cursor-pointer transition-colors ${
                      annualStepUpAmount === val
                        ? 'bg-slate-900 text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    +{formatCompactRp(val)}/thn
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Apply Alternative Strategy Button */}
          <button
            type="button"
            onClick={handleApplyToCurrent}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer"
          >
            {appliedFlash ? (
              <>
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>Diterapkan ke Acceleration Dashboard</span>
              </>
            ) : (
              <span>
                Terapkan Metode ({altStrategy === 'avalanche' ? 'Avalanche' : 'Snowball'}) &amp; Ekstra{' '}
                {formatCompactRp(comparison.effectiveExtraMonthly)}/bln ke Rencana Aktif
              </span>
            )}
          </button>
        </div>

        {/* Right: Live Comparison KPIs & Chart */}
        <div className="xl:col-span-7 space-y-5">
          {altMilestoneAlert.isQualified && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs text-emerald-950">
              <div className="flex items-center gap-2 min-w-0">
                <Sparkles className="h-4 w-4 text-emerald-700 shrink-0" />
                <span className="truncate font-semibold">
                  {altMilestoneAlert.toastTitle} · Lunas penuh {altMilestoneAlert.payoffDateLabel}
                </span>
              </div>
              <span className="font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap shrink-0">
                ≤ 6 bln
              </span>
            </div>
          )}

          {/* 3-Column Headline Comparison Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/50 p-4 gap-y-3 sm:gap-y-0">
            <div className="sm:pr-4">
              <div className="text-xs font-medium text-slate-500">
                Selisih Bunga vs Rencana Kini
              </div>
              <div
                className={`mt-1 flex items-center gap-1.5 text-lg font-bold font-mono tabular-nums ${
                  isAltBetter
                    ? 'text-emerald-700'
                    : isAltWorse
                    ? 'text-rose-600'
                    : 'text-slate-700'
                }`}
              >
                <TrendingDown className="h-4 w-4 shrink-0" />
                <span>
                  {isAltBetter
                    ? `+${formatterIDR.format(extraSavedVsCurrent)}`
                    : isAltWorse
                    ? `-${formatterIDR.format(Math.abs(extraSavedVsCurrent))}`
                    : 'Rp 0'}
                </span>
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {isAltBetter
                  ? 'Tambahan bunga dihemat'
                  : isAltWorse
                  ? 'Bunga lebih tinggi dari rencana kini'
                  : 'Sama dengan rencana saat ini'}
              </div>
            </div>

            <div className="sm:px-4 pt-3 sm:pt-0">
              <div className="text-xs font-medium text-slate-500">
                Total Hemat Bunga (vs Minimum)
              </div>
              <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900">
                {formatterIDR.format(comparison.alternativePlan.interestSavedVsMinimum)}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                Rencana kini: {formatCompactRp(comparison.currentPlan.interestSavedVsMinimum)}
              </div>
            </div>

            <div className="sm:pl-4 pt-3 sm:pt-0">
              <div className="text-xs font-medium text-slate-500">
                Perubahan Waktu Lunas
              </div>
              <div className="mt-1 flex items-center gap-1.5 text-lg font-bold font-mono tabular-nums text-slate-900">
                <Clock className="h-4 w-4 text-blue-600 shrink-0" />
                <span>{comparison.alternativePlan.payoffDateLabel}</span>
              </div>
              <div
                className={`mt-0.5 text-[11px] font-medium ${
                  comparison.additionalMonthsSavedVsCurrent > 0
                    ? 'text-emerald-700'
                    : comparison.additionalMonthsSavedVsCurrent < 0
                    ? 'text-rose-600'
                    : 'text-slate-500'
                }`}
              >
                {comparison.formattedMonthsFasterVsCurrent} (vs{' '}
                {comparison.currentPlan.payoffDateLabel})
              </div>
            </div>
          </div>

          {/* Chart Header + View Switcher */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-slate-800">
                  {chartView === 'bar'
                    ? 'Perbandingan Total Biaya Bunga & Penghematan'
                    : 'Kurva Penghematan Bunga Kumulatif: Rencana Kini vs Alternatif'}
                </h3>
                <p className="text-[11px] text-slate-500">
                  Diperbarui secara langsung setiap kali variabel simulasi diubah.
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Jenis grafik perbandingan strategi alternatif"
                className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartView === 'bar'}
                  onClick={() => setChartView('bar')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    chartView === 'bar'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <BarChart3 className="h-3.5 w-3.5" />
                  Total Bunga
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={chartView === 'cumulative'}
                  onClick={() => setChartView('cumulative')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    chartView === 'cumulative'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LineChartIcon className="h-3.5 w-3.5" />
                  Hemat Kumulatif
                </button>
              </div>
            </div>

            {/* Chart Viewport */}
            <div className="h-[290px] w-full">
              {chartView === 'bar' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={comparison.barComparison}
                    margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
                    barCategoryGap="24%"
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                    <XAxis
                      dataKey="shortLabel"
                      tick={{ fill: '#475569', fontSize: 12, fontWeight: 600 }}
                      axisLine={{ stroke: '#cbd5e1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(val: number) => formatCompactRp(val)}
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={56}
                    />
                    <Tooltip
                      cursor={{ fill: '#f8fafc' }}
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const row = payload[0].payload as AlternativeComparisonBarItem;
                        return (
                          <div className="bg-white border border-slate-200 rounded-lg shadow-md p-3 text-xs space-y-1.5 min-w-[235px]">
                            <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
                              {row.label}
                            </div>
                            <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-500 font-sans">Total Biaya Bunga</span>
                              <span className="font-bold text-slate-900">
                                {formatterIDR.format(row.totalInterest)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-500 font-sans">Bunga Dihemat</span>
                              <span className="font-bold text-emerald-700">
                                {formatterIDR.format(row.interestSavedVsMinimum)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 font-mono tabular-nums">
                              <span className="text-slate-500 font-sans">Estimasi Lunas</span>
                              <span className="font-semibold text-slate-800">
                                {row.payoffDateLabel} ({formatDurationMonths(row.monthsToPayoff)})
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Bar
                      dataKey="totalInterest"
                      name="Total Biaya Bunga"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={72}
                    >
                      {comparison.barComparison.map((entry) => (
                        <Cell key={entry.id} fill={barColors[entry.id]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={comparison.timelineComparison}
                    margin={{ top: 12, right: 16, left: 4, bottom: 4 }}
                  >
                    <defs>
                      <linearGradient id="altSavingsFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#059669" stopOpacity={0.26} />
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
                      width={56}
                    />
                    <Tooltip
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const pt = payload[0].payload as AlternativeComparisonChartPoint;
                        return (
                          <div className="bg-white border border-slate-200 rounded-lg shadow-md p-3 text-xs space-y-1.5 min-w-[245px]">
                            <div className="font-bold text-slate-900 border-b border-slate-100 pb-1">
                              {pt.monthLabel} {pt.monthIndex > 0 ? `(Bulan ke-${pt.monthIndex})` : ''}
                            </div>
                            <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-500 font-sans">Hemat Rencana Kini</span>
                              <span className="font-semibold text-blue-700">
                                {formatterIDR.format(pt.currentPlanInterestSaved)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4 font-mono tabular-nums">
                              <span className="text-slate-500 font-sans">Hemat Strategi Alternatif</span>
                              <span className="font-bold text-emerald-700">
                                {formatterIDR.format(pt.alternativeInterestSaved)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between gap-4 pt-1 border-t border-slate-100 font-mono tabular-nums">
                              <span className="text-slate-600 font-sans font-semibold">
                                Selisih Tambahan
                              </span>
                              <span
                                className={`font-bold ${
                                  pt.extraSavingsOverCurrent >= 0
                                    ? 'text-emerald-700'
                                    : 'text-rose-600'
                                }`}
                              >
                                {pt.extraSavingsOverCurrent >= 0 ? '+' : '-'}
                                {formatterIDR.format(Math.abs(pt.extraSavingsOverCurrent))}
                              </span>
                            </div>
                          </div>
                        );
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="currentPlanInterestSaved"
                      name="Hemat Rencana Saat Ini"
                      stroke="#2563eb"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      fill="transparent"
                      dot={false}
                    />
                    <Area
                      type="monotone"
                      dataKey="alternativeInterestSaved"
                      name="Hemat Strategi Alternatif"
                      stroke="#059669"
                      strokeWidth={2.5}
                      fill="url(#altSavingsFill)"
                      dot={false}
                      activeDot={{ r: 5, fill: '#059669', stroke: '#ffffff', strokeWidth: 2 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>

            {/* Compact Side-by-Side Comparison Legend / Summary Table */}
            <div className="grid grid-cols-3 gap-2 pt-1 text-xs border-t border-slate-100">
              {comparison.barComparison.map((row) => (
                <div key={row.id} className="pt-2 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                    <span
                      className="w-2.5 h-2.5 rounded-xs inline-block shrink-0"
                      style={{ backgroundColor: barColors[row.id] }}
                    />
                    <span className="truncate">{row.shortLabel}</span>
                  </div>
                  <div className="font-mono tabular-nums font-bold text-slate-900">
                    {formatCompactRp(row.totalInterest)}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                    Lunas {row.payoffDateLabel}
                  </div>
                </div>
              ))}
            </div>

            {/* Live Linked DTI Impact Preview Strip */}
            {simulatorDtiProjection && simulatorDtiProjection.hasIncome && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-slate-700">
                  Dampak ke Gauge DTI (Sinkron Live):
                </span>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono tabular-nums text-slate-600">
                  <span>
                    Kini <strong className="text-slate-900">{simulatorDtiProjection.currentDtiRatio.toFixed(1)}%</strong>
                  </span>
                  <span aria-hidden="true">→</span>
                  <span>
                    Bln 6 <strong className="text-teal-700">{simulatorDtiProjection.projectedDtiMonth6.toFixed(1)}%</strong>
                  </span>
                  <span aria-hidden="true">→</span>
                  <span>
                    Bln 12 <strong className="text-emerald-700">{simulatorDtiProjection.projectedDtiMonth12.toFixed(1)}%</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans font-semibold text-emerald-700">
                    {simulatorDtiProjection.monthsToHealthyDti === 0
                      ? 'Sudah di zona sehat ≤30%'
                      : simulatorDtiProjection.monthsToHealthyDti !== null
                      ? `Capai ≤30% di Bulan ke-${simulatorDtiProjection.monthsToHealthyDti}${
                          simulatorDtiProjection.monthsFasterToHealthyDti > 0
                            ? ` (${simulatorDtiProjection.monthsFasterToHealthyDti} bln lebih cepat)`
                            : ''
                        }`
                      : 'Terus turun menuju zona sehat'}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
