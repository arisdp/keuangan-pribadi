import React, { useMemo, useState } from 'react';
import {
  Gauge,
  TrendingDown,
  TrendingUp,
  ShieldCheck,
  AlertTriangle,
  RotateCcw,
  Check,
  Sparkles,
} from 'lucide-react';
import { Debt, Transaction } from '../types';
import { formatterIDR } from '../utils/formatters';
import {
  computeDebtToIncomeImpact,
  DtiHealthTier,
  SimulatorDtiProjection,
} from '../utils/debtAlternativeAndDti';

interface DebtToIncomeImpactGaugeProps {
  allDebts: Array<Debt & { isAccount?: boolean }>;
  transactions: Transaction[];
  effectiveMonthlyIncome: number;
  incomeSourceLabel: string;
  nextTargetDebtId?: string | null;
  simulatorDtiProjection?: SimulatorDtiProjection | null;
}

const CX = 140;
const CY = 140;
const RADIUS = 104;
const MAX_SCALE_PCT = 50;

function polarPoint(pct: number, r: number = RADIUS): { x: number; y: number } {
  const clamped = Math.max(0, Math.min(MAX_SCALE_PCT, pct));
  const theta = Math.PI * (1 - clamped / MAX_SCALE_PCT);
  return {
    x: Number((CX + r * Math.cos(theta)).toFixed(2)),
    y: Number((CY - r * Math.sin(theta)).toFixed(2)),
  };
}

function buildArcPath(startPct: number, endPct: number, r: number = RADIUS): string {
  const start = polarPoint(startPct, r);
  const end = polarPoint(endPct, r);
  return `M ${start.x} ${start.y} A ${r} ${r} 0 0 1 ${end.x} ${end.y}`;
}

function tierColorClasses(tier: DtiHealthTier): {
  text: string;
  accentBg: string;
  border: string;
} {
  switch (tier) {
    case 'debt-free':
    case 'very-healthy':
      return {
        text: 'text-emerald-700',
        accentBg: 'bg-emerald-50',
        border: 'border-emerald-200',
      };
    case 'healthy':
      return {
        text: 'text-teal-700',
        accentBg: 'bg-teal-50',
        border: 'border-teal-200',
      };
    case 'warning':
      return {
        text: 'text-amber-700',
        accentBg: 'bg-amber-50',
        border: 'border-amber-200',
      };
    case 'danger':
    case 'no-income':
      return {
        text: 'text-rose-700',
        accentBg: 'bg-rose-50',
        border: 'border-rose-200',
      };
  }
}

export const DebtToIncomeImpactGauge: React.FC<DebtToIncomeImpactGaugeProps> = ({
  allDebts,
  transactions,
  effectiveMonthlyIncome,
  incomeSourceLabel,
  nextTargetDebtId,
  simulatorDtiProjection = null,
}) => {
  const [simulatedPaidOffIds, setSimulatedPaidOffIds] = useState<string[]>([]);
  const [previewMode, setPreviewMode] = useState<'actual' | 'simulator'>('actual');

  // Filter out stale simulated IDs whenever active debts change
  const activeIdSet = useMemo(
    () => new Set(allDebts.filter((d) => d.balance > 0).map((d) => d.id)),
    [allDebts]
  );

  const validSimulatedIds = useMemo(
    () => simulatedPaidOffIds.filter((id) => activeIdSet.has(id)),
    [simulatedPaidOffIds, activeIdSet]
  );

  const impact = useMemo(
    () =>
      computeDebtToIncomeImpact({
        allDebts,
        transactions,
        effectiveMonthlyIncome,
        nextTargetDebtId,
        simulatedPaidOffIds: validSimulatedIds,
      }),
    [allDebts, transactions, effectiveMonthlyIncome, nextTargetDebtId, validSimulatedIds]
  );

  const isManualSimulating = validSimulatedIds.length > 0;
  const isSimulatorLinkedMode =
    !isManualSimulating &&
    previewMode === 'simulator' &&
    Boolean(simulatorDtiProjection && simulatorDtiProjection.hasIncome);
  const isSimulating = isManualSimulating || isSimulatorLinkedMode;

  const displayedDti = isManualSimulating
    ? impact.simulatedDtiRatio
    : isSimulatorLinkedMode && simulatorDtiProjection
    ? simulatorDtiProjection.projectedDtiMonth12
    : impact.currentDtiRatio;
  const displayedDropPoints = isManualSimulating
    ? impact.simulatedDtiDropPoints
    : isSimulatorLinkedMode && simulatorDtiProjection
    ? simulatorDtiProjection.dtiDropByMonth12
    : 0;
  const displayedTier = isManualSimulating
    ? impact.simulatedTier
    : isSimulatorLinkedMode && simulatorDtiProjection
    ? simulatorDtiProjection.projectedTierMonth12
    : impact.tier;
  const displayedTierLabel = isManualSimulating
    ? impact.simulatedTierLabel
    : isSimulatorLinkedMode && simulatorDtiProjection
    ? simulatorDtiProjection.projectedTierLabelMonth12
    : impact.tierLabel;
  const tierStyles = tierColorClasses(displayedTier);

  const needleDeg =
    (Math.max(0, Math.min(MAX_SCALE_PCT, displayedDti)) / MAX_SCALE_PCT) * 180;
  const currentGhostDeg =
    (Math.max(0, Math.min(MAX_SCALE_PCT, impact.currentDtiRatio)) / MAX_SCALE_PCT) * 180;

  const thresholdInner = polarPoint(30, RADIUS - 12);
  const thresholdOuter = polarPoint(30, RADIUS + 12);
  const nextMilestoneDot =
    impact.hasIncome && impact.nextPayoffDtiDropPoints > 0 && !isSimulating
      ? polarPoint(impact.projectedDtiAfterNextPayoff, RADIUS)
      : null;

  const toggleSimulatedDebt = (id: string) => {
    setSimulatedPaidOffIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  return (
    <section
      aria-label="Debt-to-Income Impact Gauge"
      className="bg-white rounded-xl border border-slate-200 p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-emerald-700 shrink-0" />
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              Debt-to-Income Impact · Indikator Kesehatan Rasio Utang (DTI)
            </h2>
          </div>
          <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
            Memantau rasio cicilan utang bulanan terhadap pendapatan secara otomatis setiap kali utang dilunasi atau transaksi utang baru ditambahkan.
          </p>
          <div className="text-[11px] text-slate-500 font-medium">
            <span>Basis pendapatan: {incomeSourceLabel}</span>
            <span className="mx-1.5 text-slate-300">·</span>
            <span className="font-mono tabular-nums text-slate-700">
              {formatterIDR.format(impact.effectiveMonthlyIncome)}/bln
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 self-start">
          {simulatorDtiProjection && simulatorDtiProjection.hasIncome && !isManualSimulating && (
            <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => setPreviewMode('actual')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  previewMode === 'actual'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                DTI Aktual
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode('simulator')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  previewMode === 'simulator'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Proyeksi Simulator (12 Bln)
              </button>
            </div>
          )}

          {isManualSimulating && (
            <button
              type="button"
              onClick={() => setSimulatedPaidOffIds([])}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>Kembali ke DTI Aktual</span>
            </button>
          )}
        </div>
      </div>

      {/* Main 2-Column Gauge + Impact Metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left: Precision 180° Radial SVG Gauge */}
        <div className="lg:col-span-5 flex flex-col items-center justify-center rounded-xl bg-slate-50/80 border border-slate-200 px-4 pt-5 pb-4">
          <div className="relative w-full max-w-[280px]">
            <svg
              viewBox="0 0 280 165"
              className="w-full h-auto overflow-visible"
              role="img"
              aria-label={`Gauge Debt-to-Income ${displayedDti.toFixed(1)} persen, status ${displayedTierLabel}`}
            >
              {/* Background Track */}
              <path
                d={buildArcPath(0, 50)}
                fill="none"
                stroke="#e2e8f0"
                strokeWidth={18}
                strokeLinecap="butt"
              />

              {/* 4 Health Zone Segments */}
              <path
                d={buildArcPath(0, 20)}
                fill="none"
                stroke="#10b981"
                strokeWidth={18}
                strokeOpacity={0.9}
              />
              <path
                d={buildArcPath(20, 30)}
                fill="none"
                stroke="#14b8a6"
                strokeWidth={18}
                strokeOpacity={0.9}
              />
              <path
                d={buildArcPath(30, 40)}
                fill="none"
                stroke="#f59e0b"
                strokeWidth={18}
                strokeOpacity={0.9}
              />
              <path
                d={buildArcPath(40, 50)}
                fill="none"
                stroke="#e11d48"
                strokeWidth={18}
                strokeOpacity={0.9}
              />

              {/* 30% Healthy Threshold Tick Mark */}
              <line
                x1={thresholdInner.x}
                y1={thresholdInner.y}
                x2={thresholdOuter.x}
                y2={thresholdOuter.y}
                stroke="#0f172a"
                strokeWidth={2.5}
                strokeLinecap="round"
              />

              {/* Next Milestone Target Marker on Arc */}
              {nextMilestoneDot && (
                <circle
                  cx={nextMilestoneDot.x}
                  cy={nextMilestoneDot.y}
                  r={5}
                  fill="#ffffff"
                  stroke="#059669"
                  strokeWidth={2.5}
                />
              )}

              {/* Ghost Needle showing Actual DTI during Payoff Preview */}
              {isSimulating && (
                <g
                  style={{
                    transform: `rotate(${currentGhostDeg}deg)`,
                    transformOrigin: `${CX}px ${CY}px`,
                  }}
                >
                  <line
                    x1={CX}
                    y1={CY}
                    x2={CX - (RADIUS - 16)}
                    y2={CY}
                    stroke="#94a3b8"
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    strokeLinecap="round"
                  />
                </g>
              )}

              {/* Primary Animated Needle */}
              <g
                className="transition-transform duration-500 ease-out"
                style={{
                  transform: `rotate(${needleDeg}deg)`,
                  transformOrigin: `${CX}px ${CY}px`,
                }}
              >
                <line
                  x1={CX}
                  y1={CY}
                  x2={CX - (RADIUS - 14)}
                  y2={CY}
                  stroke="#0f172a"
                  strokeWidth={3.5}
                  strokeLinecap="round"
                />
              </g>
              <circle cx={CX} cy={CY} r={7} fill="#0f172a" />
              <circle cx={CX} cy={CY} r={3} fill="#ffffff" />

              {/* Scale Labels */}
              <text
                x="24"
                y="157"
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono font-semibold"
              >
                0%
              </text>
              <text
                x="180"
                y="24"
                textAnchor="middle"
                className="fill-slate-900 text-[10px] font-mono font-bold"
              >
                30% Batas
              </text>
              <text
                x="256"
                y="157"
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-mono font-semibold"
              >
                50%+
              </text>
            </svg>
          </div>

          {/* Center Numeric Readout */}
          <div className="text-center -mt-2 space-y-1">
            <div className="flex items-baseline justify-center gap-2">
              <span
                className={`text-3xl font-black font-mono tabular-nums tracking-tight ${tierStyles.text}`}
              >
                {impact.hasIncome || impact.totalMonthlyDebtObligations === 0
                  ? `${displayedDti.toFixed(1)}%`
                  : '>100%'}
              </span>
              {isSimulating && displayedDropPoints > 0 && (
                <span className="text-xs font-mono tabular-nums font-bold text-emerald-700">
                  (-{displayedDropPoints.toFixed(1)}%)
                </span>
              )}
            </div>
            <div className={`text-xs font-bold ${tierStyles.text}`}>
              {isManualSimulating
                ? `Simulasi: ${displayedTierLabel}`
                : isSimulatorLinkedMode
                ? `Proyeksi Bln 12: ${displayedTierLabel}`
                : displayedTierLabel}
            </div>
            {isSimulating && (
              <div className="text-[11px] text-slate-500 font-mono tabular-nums">
                Aktual {impact.currentDtiRatio.toFixed(1)}% →{' '}
                {isSimulatorLinkedMode ? 'Bln 12' : 'Simulasi'}{' '}
                {displayedDti.toFixed(1)}%
              </div>
            )}
          </div>

          {/* Compact Zone Key */}
          <div className="mt-3 pt-3 border-t border-slate-200 w-full flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] font-medium text-slate-600">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-emerald-500 inline-block" />
              0–20%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-teal-500 inline-block" />
              20–30%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-amber-500 inline-block" />
              30–40%
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-xs bg-rose-600 inline-block" />
              &gt;40%
            </span>
          </div>
        </div>

        {/* Right: Live Financial Health Improvement Indicators */}
        <div className="lg:col-span-7 space-y-4">
          {/* 2x2 Flat Metric Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <div className="text-xs font-medium text-slate-500">
                Beban Cicilan Aktif / Bln
              </div>
              <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900">
                {formatterIDR.format(
                  isManualSimulating
                    ? Math.max(
                        0,
                        impact.totalMonthlyDebtObligations -
                          impact.simulatedMonthlyCashFreed
                      )
                    : isSimulatorLinkedMode && simulatorDtiProjection
                    ? Math.max(
                        0,
                        impact.totalMonthlyDebtObligations -
                          simulatorDtiProjection.monthlyCashFreedMonth12
                      )
                    : impact.totalMonthlyDebtObligations
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                Plafon sehat 30%: {formatterIDR.format(impact.healthyMaxInstallment)}/bln
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <div className="text-xs font-medium text-slate-500">
                {impact.currentDtiRatio > 30
                  ? 'Kelebihan di Atas Batas 30%'
                  : 'Ruang Cicilan Sehat Tersisa'}
              </div>
              <div
                className={`mt-1 text-base font-bold font-mono tabular-nums ${
                  impact.currentDtiRatio > 30
                    ? 'text-rose-700'
                    : 'text-emerald-700'
                }`}
              >
                {impact.hasIncome
                  ? impact.currentDtiRatio > 30
                    ? `+${formatterIDR.format(impact.excessOverHealthy)}/bln`
                    : `${formatterIDR.format(impact.remainingHealthyRoom)}/bln`
                  : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-slate-500">
                {impact.currentDtiRatio > 30
                  ? 'Perlu diturunkan agar arus kas lega'
                  : 'Kapasitas aman sebelum melewati 30%'}
              </div>
            </div>

            {/* Automatic Improvement from Paid-Off Debts / Recent Transactions */}
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <div className="text-xs font-medium text-slate-500">
                Peningkatan Kesehatan DTI
              </div>
              {impact.historicalDtiImprovementPoints > 0 ? (
                <>
                  <div className="mt-1 flex items-center gap-1.5 text-base font-bold font-mono tabular-nums text-emerald-700">
                    <TrendingDown className="h-4 w-4 shrink-0" />
                    <span>-{impact.historicalDtiImprovementPoints.toFixed(1)} poin %</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    Dari {impact.estimatedPreviousDtiBeforePayoffs.toFixed(1)}% ·{' '}
                    {impact.paidOffDebtCount} utang lunas ({formatterIDR.format(impact.freedMonthlyFromPaidOffDebts)}/bln lega)
                  </div>
                </>
              ) : impact.recentNewDebtCount > 0 ? (
                <>
                  <div className="mt-1 flex items-center gap-1.5 text-base font-bold font-mono tabular-nums text-amber-700">
                    <TrendingUp className="h-4 w-4 shrink-0" />
                    <span>+{impact.recentNewDebtCount} utang baru (60 hr)</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                    Penambahan {formatterIDR.format(impact.recentNewDebtAmount)} memengaruhi rasio DTI
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-800">
                    {impact.recentDebtPaymentTotal > 0
                      ? formatterIDR.format(impact.recentDebtPaymentTotal)
                      : 'Stabil'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {impact.recentDebtPaymentTotal > 0
                      ? 'Total cicilan dibayar dalam 60 hari terakhir'
                      : 'DTI otomatis turun begitu utang dilunasi'}
                  </div>
                </>
              )}
            </div>

            {/* Next Milestone Payoff Relief */}
            <div className="rounded-lg border border-slate-200 bg-white p-3.5">
              <div className="text-xs font-medium text-slate-500">
                Dampak Pelunasan Target Berikutnya
              </div>
              {impact.nextTargetDebtName && impact.hasIncome ? (
                <>
                  <div className="mt-1 flex items-center gap-1.5 text-base font-bold font-mono tabular-nums text-emerald-700">
                    <Sparkles className="h-4 w-4 shrink-0" />
                    <span>
                      {impact.currentDtiRatio.toFixed(1)}% →{' '}
                      {impact.projectedDtiAfterNextPayoff.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 truncate">
                    Saat <span className="font-semibold text-slate-700">{impact.nextTargetDebtName}</span> lunas (-
                    {formatterIDR.format(impact.nextTargetMonthlyRelief)}/bln)
                  </div>
                </>
              ) : (
                <>
                  <div className="mt-1 flex items-center gap-1.5 text-base font-bold text-emerald-700">
                    <ShieldCheck className="h-4 w-4 shrink-0" />
                    <span>0.0%</span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Tidak ada cicilan aktif yang membebani pendapatan
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Live Synchronized Alternative Strategy Simulator DTI Trajectory */}
          {simulatorDtiProjection && simulatorDtiProjection.hasIncome && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900">
                  Proyeksi DTI dari Alternative Strategy Simulator
                </span>
                <span className="text-[11px] font-semibold text-emerald-800">
                  {simulatorDtiProjection.monthsToHealthyDti === 0
                    ? 'Sudah di zona sehat ≤30%'
                    : simulatorDtiProjection.monthsToHealthyDti !== null
                    ? `Target ≤30% tercapai di Bulan ke-${simulatorDtiProjection.monthsToHealthyDti}${
                        simulatorDtiProjection.monthsFasterToHealthyDti > 0
                          ? ` (${simulatorDtiProjection.monthsFasterToHealthyDti} bln lebih cepat)`
                          : ''
                      }`
                    : 'Proyeksi penurunan bertahap'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums pt-0.5">
                <div className="rounded-md bg-white border border-emerald-200/70 px-2.5 py-2">
                  <div className="text-[10px] font-sans font-medium text-slate-500">
                    Bulan 1
                  </div>
                  <div className="font-bold text-slate-900">
                    {simulatorDtiProjection.projectedDtiMonth1.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-md bg-white border border-emerald-200/70 px-2.5 py-2">
                  <div className="text-[10px] font-sans font-medium text-slate-500">
                    Bulan 6
                  </div>
                  <div className="font-bold text-teal-700">
                    {simulatorDtiProjection.projectedDtiMonth6.toFixed(1)}%
                  </div>
                </div>
                <div className="rounded-md bg-white border border-emerald-200/70 px-2.5 py-2">
                  <div className="text-[10px] font-sans font-medium text-slate-500">
                    Bulan 12
                  </div>
                  <div className="font-bold text-emerald-700">
                    {simulatorDtiProjection.projectedDtiMonth12.toFixed(1)}%
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-slate-600">
                Arus kas bulanan bebas di Bulan 12:{' '}
                <span className="font-mono tabular-nums font-bold text-emerald-800">
                  {formatterIDR.format(simulatorDtiProjection.monthlyCashFreedMonth12)}/bln
                </span>
                {simulatorDtiProjection.immediateWindfallPaidOffIds.length > 0 && (
                  <span>
                    {' '}
                    · Windfall Bulan 1 langsung melunasi{' '}
                    <strong>{simulatorDtiProjection.immediateWindfallPaidOffIds.length}</strong> utang prioritas
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Interactive Debt Payoff DTI Preview Bar */}
          {impact.debtContributions.length > 0 && impact.hasIncome && (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800">
                  Uji Dampak Pelunasan pada Gauge DTI
                </span>
                <span className="text-[11px] text-slate-500">
                  Klik utang untuk melihat jarum DTI turun secara langsung
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {impact.debtContributions.slice(0, 6).map((item) => {
                  const selected = validSimulatedIds.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleSimulatedDebt(item.id)}
                      aria-pressed={selected}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                        selected
                          ? 'bg-emerald-700 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3 shrink-0" />}
                      <span className="max-w-[140px] truncate">{item.name}</span>
                      <span
                        className={`font-mono tabular-nums text-[11px] ${
                          selected ? 'text-emerald-100' : 'text-slate-500'
                        }`}
                      >
                        -{item.dtiPoints.toFixed(1)}%
                      </span>
                    </button>
                  );
                })}
              </div>
              {isManualSimulating && (
                <div className="text-[11px] font-medium text-emerald-800 pt-1">
                  Melunasi {validSimulatedIds.length} kewajiban terpilih membebaskan{' '}
                  <span className="font-mono tabular-nums font-bold">
                    {formatterIDR.format(impact.simulatedMonthlyCashFreed)}/bln
                  </span>{' '}
                  dan memperbaiki DTI sebesar{' '}
                  <span className="font-mono tabular-nums font-bold">
                    -{impact.simulatedDtiDropPoints.toFixed(1)} poin %
                  </span>
                  .
                </div>
              )}
            </div>
          )}

          {/* No Income Warning */}
          {!impact.hasIncome && impact.totalMonthlyDebtObligations > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 flex items-start gap-2.5 text-xs text-amber-900">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Catat transaksi pemasukan bulanan atau gunakan simulasi pendapatan di atas agar rasio DTI dapat dihitung secara presisi.
              </span>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
