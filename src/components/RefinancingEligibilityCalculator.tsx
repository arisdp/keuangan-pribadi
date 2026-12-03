import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from 'recharts';
import {
  Globe,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Clock,
  ExternalLink,
  RotateCcw,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Info,
  Scale,
} from 'lucide-react';
import {
  DebtRefinancingRatesResponse,
  fetchDebtRefinancingRates,
} from '../apiClient';
import {
  classifyDebtMarketBucket,
  evaluatePortfolioRefinancing,
  MARKET_BUCKET_LABELS,
  RefinancingDebtInput,
  RefinancingEligibilityStatus,
  RefinancingRepaymentMode,
} from '../utils/debtRefinancing';
import { formatterIDR } from '../utils/formatters';

interface RefinancingEligibilityCalculatorProps {
  activeDebts: RefinancingDebtInput[];
  onNavigateToPayDebt?: (debtId?: string) => void;
}

type EligibilityFilter = 'all' | 'eligible' | 'keep';

const FEE_PRESETS: Array<{ label: string; value: number | null }> = [
  { label: 'Bawaan Pasar', value: null },
  { label: '0%', value: 0 },
  { label: '1%', value: 1 },
  { label: '1.5%', value: 1.5 },
  { label: '2%', value: 2 },
];

export const RefinancingEligibilityCalculator: React.FC<
  RefinancingEligibilityCalculatorProps
> = ({ activeDebts, onNavigateToPayDebt }) => {
  const [marketData, setMarketData] = useState<DebtRefinancingRatesResponse | null>(
    null
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastFingerprint, setLastFingerprint] = useState<string | null>(null);

  const [repaymentMode, setRepaymentMode] =
    useState<RefinancingRepaymentMode>('same-term');
  const [globalFeeOverridePct, setGlobalFeeOverridePct] = useState<number | null>(
    null
  );
  const [customTargetAprByDebtId, setCustomTargetAprByDebtId] = useState<
    Record<string, number>
  >({});
  const [statusFilter, setStatusFilter] = useState<EligibilityFilter>('all');
  const [expandedDebtId, setExpandedDebtId] = useState<string | null>(null);

  const nonZeroDebts = useMemo(
    () => activeDebts.filter((d) => Number(d.balance) > 0),
    [activeDebts]
  );

  const inputFingerprint = useMemo(() => {
    return [...nonZeroDebts]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map(
        (d) =>
          `${d.id}:${Math.round(d.balance)}:${Number(d.interestRate).toFixed(2)}:${Math.round(d.minPayment)}`
      )
      .join('|');
  }, [nonZeroDebts]);

  const isStale = Boolean(
    marketData && lastFingerprint && lastFingerprint !== inputFingerprint
  );

  const preFetchStats = useMemo(() => {
    const totalBalance = nonZeroDebts.reduce((s, d) => s + d.balance, 0);
    const weightedApr =
      totalBalance > 0
        ? nonZeroDebts.reduce((s, d) => s + d.interestRate * d.balance, 0) /
          totalBalance
        : 0;
    const highestAprDebt = [...nonZeroDebts].sort(
      (a, b) => b.interestRate - a.interestRate || b.balance - a.balance
    )[0];
    const uniqueBucketLabels = Array.from(
      new Set(
        nonZeroDebts.map(
          (d) => MARKET_BUCKET_LABELS[classifyDebtMarketBucket(d.category, d.name)]
        )
      )
    );
    return {
      totalBalance,
      weightedApr,
      highestAprDebt: highestAprDebt || null,
      uniqueBucketLabels,
    };
  }, [nonZeroDebts]);

  const handleFetchMarketRates = async () => {
    if (isLoading || nonZeroDebts.length === 0) return;

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const result = await fetchDebtRefinancingRates({
        region: 'Indonesia',
        debts: nonZeroDebts.map((d) => ({
          id: d.id,
          name: d.name,
          category: d.category || 'Pinjaman',
          balance: Math.max(0, Math.round(Number(d.balance) || 0)),
          effectiveApr: Number((Number(d.interestRate) || 0).toFixed(2)),
          minPayment: Math.max(0, Math.round(Number(d.minPayment) || 0)),
        })),
      });
      setMarketData(result);
      setLastFingerprint(inputFingerprint);
      setCustomTargetAprByDebtId({});
    } catch (err: any) {
      setErrorMessage(
        err?.message ||
          'Gagal mengambil suku bunga pasar melalui Search Grounding. Silakan coba lagi.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const portfolioAnalysis = useMemo(() => {
    if (!marketData) return null;
    return evaluatePortfolioRefinancing({
      debts: nonZeroDebts,
      benchmarks: marketData.benchmarks,
      debtRecommendations: marketData.debtRecommendations,
      repaymentMode,
      globalFeeOverridePct,
      customTargetAprByDebtId,
    });
  }, [
    marketData,
    nonZeroDebts,
    repaymentMode,
    globalFeeOverridePct,
    customTargetAprByDebtId,
  ]);

  const filteredItems = useMemo(() => {
    if (!portfolioAnalysis) return [];
    if (statusFilter === 'eligible') {
      return portfolioAnalysis.items.filter(
        (i) => i.eligibilityStatus !== 'keep-current'
      );
    }
    if (statusFilter === 'keep') {
      return portfolioAnalysis.items.filter(
        (i) => i.eligibilityStatus === 'keep-current'
      );
    }
    return portfolioAnalysis.items;
  }, [portfolioAnalysis, statusFilter]);

  const chartData = useMemo(() => {
    if (!portfolioAnalysis) return [];
    return portfolioAnalysis.items.map((item) => ({
      name:
        item.debtName.length > 18
          ? `${item.debtName.slice(0, 17)}…`
          : item.debtName,
      fullName: item.debtName,
      currentApr: item.currentApr,
      marketApr: item.marketApr,
      spread: item.rateSpreadPct,
      netSavings: item.netSavings,
    }));
  }, [portfolioAnalysis]);

  const hasCustomOverrides = Object.keys(customTargetAprByDebtId).length > 0;

  const handleCustomAprChange = (debtId: string, rawVal: string) => {
    if (rawVal.trim() === '') {
      setCustomTargetAprByDebtId((prev) => {
        const next = { ...prev };
        delete next[debtId];
        return next;
      });
      return;
    }
    const parsed = parseFloat(rawVal);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.max(0, Math.min(100, parsed));
    setCustomTargetAprByDebtId((prev) => ({
      ...prev,
      [debtId]: clamped,
    }));
  };

  const renderEligibilityStatus = (
    status: RefinancingEligibilityStatus,
    label: string
  ) => {
    if (status === 'highly-eligible') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    }
    if (status === 'consider') {
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
          <Clock className="h-3.5 w-3.5 shrink-0" />
          <span>{label}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
        <Info className="h-3.5 w-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  };

  return (
    <section
      aria-label="Refinancing Eligibility Calculator"
      className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
    >
      {/* Top Header */}
      <div className="px-6 py-5 border-b border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <Scale className="h-3.5 w-3.5 text-slate-700 shrink-0" />
            <span>Analisis Suku Bunga Pasar</span>
            <span aria-hidden="true">·</span>
            <span>Google Search Grounding</span>
            {marketData && (
              <>
                <span aria-hidden="true">·</span>
                <span>Diperbarui {marketData.fetchedAt}</span>
              </>
            )}
          </div>
          <h2 className="text-base sm:text-lg font-bold tracking-tight text-slate-900">
            Refinancing Eligibility Calculator
          </h2>
          <p className="text-xs text-slate-500 max-w-2xl leading-relaxed">
            Bandingkan APR utang aktif Anda terhadap suku bunga acuan pasar terkini dari pencarian web untuk mengidentifikasi peluang take-over, konsolidasi, dan potensi penghematan bunga bersih setelah biaya provisi.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleFetchMarketRates}
            disabled={isLoading || nonZeroDebts.length === 0}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoading ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin shrink-0" />
            ) : (
              <Globe className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>
              {isLoading
                ? 'Mencari Bunga Pasar...'
                : marketData
                ? 'Perbarui Suku Bunga Pasar'
                : 'Cek Peluang Refinancing'}
            </span>
          </button>
        </div>
      </div>

      {/* Body Content */}
      <div className="p-6 space-y-6">
        {/* Empty State: No active debts */}
        {nonZeroDebts.length === 0 && (
          <div className="py-8 text-center space-y-2 border border-dashed border-slate-200 rounded-xl bg-slate-50/60 px-4">
            <p className="text-sm font-semibold text-slate-800">
              Belum ada kewajiban aktif untuk dievaluasi
            </p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Tambahkan pinjaman aktif (KPR, KTA, Kartu Kredit, atau PayLater) di bawah untuk membandingkan suku bunga Anda terhadap acuan refinancing pasar.
            </p>
          </div>
        )}

        {/* Pre-fetch Portfolio Snapshot */}
        {nonZeroDebts.length > 0 && !marketData && !isLoading && !errorMessage && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 py-4 border-y border-slate-100">
              <div>
                <div className="text-xs text-slate-500">Utang Aktif Dievaluasi</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {nonZeroDebts.length} kewajiban
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  Total {formatterIDR.format(preFetchStats.totalBalance)}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-500">Rata-rata APR Tertimbang</div>
                <div className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                  {preFetchStats.weightedApr.toFixed(2)}% / thn
                </div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Kategori: {preFetchStats.uniqueBucketLabels.slice(0, 3).join(' · ')}
                  {preFetchStats.uniqueBucketLabels.length > 3 ? ' · lainnya' : ''}
                </div>
              </div>

              <div>
                <div className="text-xs text-slate-500">APR Tertinggi Saat Ini</div>
                <div className="text-lg font-bold font-mono tabular-nums text-rose-700 mt-0.5">
                  {preFetchStats.highestAprDebt
                    ? `${preFetchStats.highestAprDebt.interestRate.toFixed(1)}%`
                    : '0%'}
                </div>
                <div className="text-xs text-slate-600 truncate mt-0.5">
                  {preFetchStats.highestAprDebt?.name || '-'}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-slate-600">
              <p className="leading-relaxed">
                Klik <strong className="text-slate-900">Cek Peluang Refinancing</strong> untuk mencari benchmark suku bunga kredit &amp; take-over terbaru di Indonesia via Google Search Grounding dan menghitung titik balik modal (break-even) setiap pinjaman.
              </p>
            </div>
          </div>
        )}

        {/* Loading Skeleton */}
        {isLoading && (
          <div aria-busy="true" className="space-y-5 animate-pulse">
            <div className="text-xs text-slate-500 flex items-center gap-2">
              <Globe className="h-3.5 w-3.5 text-slate-400" />
              <span>
                Menelusuri benchmark suku bunga pasar terkini via Google Search Grounding...
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="p-4 rounded-xl border border-slate-200 space-y-2"
                >
                  <div className="h-3 w-28 bg-slate-200 rounded" />
                  <div className="h-6 w-32 bg-slate-200 rounded" />
                  <div className="h-3 w-24 bg-slate-100 rounded" />
                </div>
              ))}
            </div>
            <div className="h-52 rounded-xl border border-slate-200 bg-slate-50" />
            <div className="space-y-2.5">
              {[0, 1, 2].map((row) => (
                <div
                  key={row}
                  className="h-12 rounded-lg border border-slate-200 bg-slate-50"
                />
              ))}
            </div>
          </div>
        )}

        {/* Error Alert */}
        {!isLoading && errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-900"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-semibold text-rose-950">
                  Gagal Mengambil Suku Bunga Pasar
                </p>
                <p>{errorMessage}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleFetchMarketRates}
              className="px-3.5 py-2 rounded-lg bg-white border border-rose-200 text-rose-800 hover:bg-rose-100 font-semibold whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
            >
              Coba Lagi
            </button>
          </div>
        )}

        {/* Populated Analysis View */}
        {!isLoading && marketData && portfolioAnalysis && nonZeroDebts.length > 0 && (
          <div className="space-y-6">
            {/* Staleness Notice */}
            {isStale && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-900">
                <span>
                  Daftar utang, saldo, atau APR berubah sejak pengambilan suku bunga pasar terakhir.
                </span>
                <button
                  type="button"
                  onClick={handleFetchMarketRates}
                  className="font-semibold underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer hover:text-amber-950"
                >
                  Segarkan Benchmark
                </button>
              </div>
            )}

            {/* Market Overview Strip */}
            <div className="rounded-xl bg-slate-50 border border-slate-200 px-4 py-3.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold text-slate-800">
                  Ringkasan Pasar Kredit {marketData.region} ({marketData.asOfDate})
                </span>
                <span className="font-mono tabular-nums">
                  {marketData.benchmarks.length} kategori acuan ·{' '}
                  {marketData.groundingSources.length} sumber web
                </span>
              </div>
              <p className="text-xs text-slate-700 leading-relaxed">
                {marketData.marketOverview}
              </p>
            </div>

            {/* 4-Column KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-white">
                <div className="text-xs text-slate-500">Utang Layak Refinancing</div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {portfolioAnalysis.eligibleOrConsiderCount}{' '}
                  <span className="text-sm font-medium text-slate-500">
                    / {portfolioAnalysis.totalActiveCount}
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {portfolioAnalysis.highlyEligibleCount} sangat layak ·{' '}
                  {portfolioAnalysis.considerCount} dipertimbangkan
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white">
                <div className="text-xs text-slate-500">
                  Potensi Hemat Bersih
                </div>
                <div
                  className={`text-xl font-bold font-mono tabular-nums mt-1 ${
                    portfolioAnalysis.totalPotentialNetSavings > 0
                      ? 'text-emerald-700'
                      : 'text-slate-900'
                  }`}
                >
                  {formatterIDR.format(portfolioAnalysis.totalPotentialNetSavings)}
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                  Setelah est. biaya{' '}
                  {formatterIDR.format(portfolioAnalysis.totalPotentialRefiFees)}
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white">
                <div className="text-xs text-slate-500">
                  {repaymentMode === 'same-term'
                    ? 'Penurunan Cicilan Bulanan'
                    : 'Saldo Layak Take-Over'}
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {repaymentMode === 'same-term'
                    ? `${formatterIDR.format(portfolioAnalysis.totalMonthlyCashflowSavings)}/bln`
                    : formatterIDR.format(portfolioAnalysis.totalEligibleBalance)}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  {repaymentMode === 'same-term'
                    ? 'Dengan tenor sisa yang sama'
                    : 'Cicilan tetap untuk lunas lebih cepat'}
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 bg-white">
                <div className="text-xs text-slate-500">
                  APR Tertimbang (Saat Ini → Target)
                </div>
                <div className="text-xl font-bold font-mono tabular-nums text-slate-900 mt-1">
                  {portfolioAnalysis.weightedAvgCurrentApr.toFixed(1)}%
                  <span className="text-slate-400 mx-1.5">→</span>
                  <span className="text-emerald-700">
                    {portfolioAnalysis.weightedAvgMarketApr.toFixed(1)}%
                  </span>
                </div>
                <div className="text-xs text-slate-500 font-mono tabular-nums mt-1">
                  Selisih{' '}
                  {(
                    portfolioAnalysis.weightedAvgCurrentApr -
                    portfolioAnalysis.weightedAvgMarketApr
                  ).toFixed(2)}{' '}
                  poin %
                </div>
              </div>
            </div>

            {/* Interactive Controls Bar (Repayment Mode, Fee Assumption, Status Filter) */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 py-3 border-y border-slate-100">
              <div className="flex flex-wrap items-center gap-4">
                {/* Repayment Mode Segmented Control */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 whitespace-nowrap">
                    Skema:
                  </span>
                  <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setRepaymentMode('same-term')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        repaymentMode === 'same-term'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Ringankan Cicilan
                    </button>
                    <button
                      type="button"
                      onClick={() => setRepaymentMode('keep-payment')}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        repaymentMode === 'keep-payment'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Percepat Lunas
                    </button>
                  </div>
                </div>

                {/* Refinancing Fee % Presets */}
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500 whitespace-nowrap">
                    Est. Biaya Provisi:
                  </span>
                  <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                    {FEE_PRESETS.map((preset) => {
                      const active = globalFeeOverridePct === preset.value;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setGlobalFeeOverridePct(preset.value)}
                          className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            active
                              ? 'bg-white text-slate-900 shadow-xs'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Status Filter + Reset Custom Rates */}
              <div className="flex flex-wrap items-center gap-2">
                {hasCustomOverrides && (
                  <button
                    type="button"
                    onClick={() => setCustomTargetAprByDebtId({})}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset APR Kustom</span>
                  </button>
                )}

                <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg">
                  {[
                    {
                      id: 'all' as EligibilityFilter,
                      label: `Semua (${portfolioAnalysis.totalActiveCount})`,
                    },
                    {
                      id: 'eligible' as EligibilityFilter,
                      label: `Layak (${portfolioAnalysis.eligibleOrConsiderCount})`,
                    },
                    {
                      id: 'keep' as EligibilityFilter,
                      label: `Pertahankan (${portfolioAnalysis.keepCurrentCount})`,
                    },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setStatusFilter(tab.id)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        statusFilter === tab.id
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Visual Rate Comparison Chart */}
            {chartData.length > 0 && (
              <div className="space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <h3 className="text-xs font-semibold text-slate-900">
                    Perbandingan APR Saat Ini vs Acuan Refinancing Pasar (% / thn)
                  </h3>
                  <span className="text-xs text-slate-500">
                    Selisih batang yang lebar menunjukkan peluang penghematan bunga terbesar
                  </span>
                </div>
                <div className="h-60 w-full border border-slate-200 rounded-xl p-3 bg-white">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartData}
                      margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                      barGap={6}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 11, fill: '#475569' }}
                        axisLine={{ stroke: '#cbd5e1' }}
                        tickLine={false}
                      />
                      <YAxis
                        tickFormatter={(v) => `${v}%`}
                        tick={{ fontSize: 11, fill: '#475569' }}
                        axisLine={false}
                        tickLine={false}
                        width={44}
                      />
                      <Tooltip
                        formatter={(value: any, name: any) => [
                          `${Number(value).toFixed(2)}% / thn`,
                          name,
                        ]}
                        labelFormatter={(_label, payload) =>
                          payload?.[0]?.payload?.fullName || _label
                        }
                        contentStyle={{
                          borderRadius: '0.75rem',
                          borderColor: '#cbd5e1',
                          fontSize: '12px',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px' }} />
                      <Bar
                        dataKey="currentApr"
                        name="APR Saat Ini"
                        fill="#334155"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={36}
                      />
                      <Bar
                        dataKey="marketApr"
                        name="APR Refinancing Pasar"
                        fill="#059669"
                        radius={[4, 4, 0, 0]}
                        maxBarSize={36}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            {/* Per-Debt Refinancing Eligibility Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600">
                    <th className="py-3 px-4">Kewajiban &amp; Kategori</th>
                    <th className="py-3 px-3 text-right">Sisa Saldo</th>
                    <th className="py-3 px-3 text-right">APR Saat Ini</th>
                    <th className="py-3 px-3 text-right">Target APR Pasar</th>
                    <th className="py-3 px-3 text-right">Est. Hemat Bersih</th>
                    <th className="py-3 px-3 text-right">Balik Modal</th>
                    <th className="py-3 px-4">Status Kelayakan</th>
                    <th className="py-3 px-3 text-right">Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredItems.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="py-8 px-4 text-center text-slate-500"
                      >
                        Tidak ada kewajiban pada filter status ini.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((item) => {
                      const isExpanded = expandedDebtId === item.debtId;
                      return (
                        <React.Fragment key={item.debtId}>
                          <tr className="hover:bg-slate-50/70 transition-colors">
                            <td className="py-3 px-4 align-middle">
                              <div className="font-semibold text-slate-900">
                                {item.debtName}
                              </div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {item.category} · Sisa ~{item.estimatedRemainingMonths} bln
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 whitespace-nowrap">
                              {formatterIDR.format(item.balance)}
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                              {item.currentApr.toFixed(2)}%
                            </td>

                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  step="0.1"
                                  min={0}
                                  max={100}
                                  aria-label={`Target APR pasar untuk ${item.debtName}`}
                                  value={
                                    customTargetAprByDebtId[item.debtId] !== undefined
                                      ? customTargetAprByDebtId[item.debtId]
                                      : item.marketApr
                                  }
                                  onChange={(e) =>
                                    handleCustomAprChange(item.debtId, e.target.value)
                                  }
                                  className="w-16 text-right font-mono tabular-nums text-xs font-semibold text-emerald-800 bg-white border border-slate-300 rounded-md px-1.5 py-1 focus:outline-none focus:ring-2 focus:ring-slate-900"
                                />
                                <span className="text-[11px] text-slate-500">%</span>
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono tabular-nums mt-0.5">
                                Pasar {item.marketRangeLow.toFixed(1)}–
                                {item.marketRangeHigh.toFixed(1)}%
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                              <div
                                className={`font-semibold ${
                                  item.netSavings > 0
                                    ? 'text-emerald-700'
                                    : 'text-slate-500'
                                }`}
                              >
                                {item.netSavings > 0
                                  ? `+${formatterIDR.format(item.netSavings)}`
                                  : formatterIDR.format(item.netSavings)}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5">
                                {repaymentMode === 'same-term' &&
                                item.monthlyCashflowSavings > 0
                                  ? `-${formatterIDR.format(item.monthlyCashflowSavings)}/bln`
                                  : repaymentMode === 'keep-payment' &&
                                    item.monthsSaved > 0
                                  ? `${item.monthsSaved} bln lebih cepat`
                                  : `Biaya ${item.refinancingFeePct.toFixed(1)}%`}
                              </div>
                            </td>

                            <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                              {item.breakEvenMonths !== null
                                ? `${item.breakEvenMonths} bln`
                                : '—'}
                            </td>

                            <td className="py-3 px-4 whitespace-nowrap">
                              {renderEligibilityStatus(
                                item.eligibilityStatus,
                                item.eligibilityLabel
                              )}
                            </td>

                            <td className="py-3 px-3 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedDebtId(isExpanded ? null : item.debtId)
                                }
                                aria-expanded={isExpanded}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                              >
                                <span>{isExpanded ? 'Tutup' : 'Rincian'}</span>
                                {isExpanded ? (
                                  <ChevronUp className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                )}
                              </button>
                            </td>
                          </tr>

                          {isExpanded && (
                            <tr className="bg-slate-50/80">
                              <td colSpan={8} className="px-4 py-4">
                                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                                  <div className="lg:col-span-7 space-y-1.5">
                                    <div className="text-xs font-semibold text-slate-900">
                                      Opsi Refinancing: {item.refinancingOption}
                                    </div>
                                    <p className="text-xs text-slate-600 leading-relaxed">
                                      {item.rationale}
                                    </p>
                                    <p className="text-[11px] text-slate-500">
                                      {item.eligibilityReason}
                                    </p>
                                  </div>

                                  <div className="lg:col-span-5 grid grid-cols-2 gap-3 text-xs font-mono tabular-nums border-t lg:border-t-0 lg:border-l border-slate-200 pt-3 lg:pt-0 lg:pl-4">
                                    <div>
                                      <div className="text-[11px] font-sans text-slate-500">
                                        Total Bunga Saat Ini
                                      </div>
                                      <div className="font-semibold text-slate-900">
                                        {formatterIDR.format(item.currentTotalInterest)}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="text-[11px] font-sans text-slate-500">
                                        Bunga Setelah Refi
                                      </div>
                                      <div className="font-semibold text-emerald-700">
                                        {formatterIDR.format(item.refinancedTotalInterest)}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="text-[11px] font-sans text-slate-500">
                                        Cicilan Saat Ini → Baru
                                      </div>
                                      <div className="font-semibold text-slate-900">
                                        {formatterIDR.format(item.currentMonthlyPayment)} →{' '}
                                        {formatterIDR.format(item.refinancedMonthlyPayment)}
                                      </div>
                                    </div>
                                    <div>
                                      <div className="text-[11px] font-sans text-slate-500">
                                        Est. Biaya Provisi ({item.refinancingFeePct.toFixed(1)}%)
                                      </div>
                                      <div className="font-semibold text-slate-900">
                                        {formatterIDR.format(item.refinancingFeeAmount)}
                                      </div>
                                    </div>

                                    {onNavigateToPayDebt && (
                                      <div className="col-span-2 pt-1 font-sans">
                                        <button
                                          type="button"
                                          onClick={() => onNavigateToPayDebt(item.debtId)}
                                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-800 transition-colors cursor-pointer"
                                        >
                                          <span>Catat Pembayaran / Pelunasan</span>
                                          <ArrowRight className="h-3.5 w-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </React.Fragment>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {/* Grounded Sources Footer */}
            <div className="pt-2 border-t border-slate-100 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                <span className="font-semibold text-slate-700">
                  Sumber Referensi Suku Bunga Pasar (Google Search Grounding)
                </span>
                <span>
                  Angka di atas merupakan simulasi hipotetis; konfirmasi syarat &amp; biaya take-over ke bank terkait.
                </span>
              </div>

              {marketData.groundingSources.length > 0 ? (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                  {marketData.groundingSources.map((src, idx) => (
                    <a
                      key={src.uri}
                      href={src.uri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-slate-600 hover:text-slate-900 underline underline-offset-2 decoration-slate-300 hover:decoration-slate-600 transition-colors max-w-xs truncate"
                      title={src.title}
                    >
                      <span className="font-mono text-[10px] text-slate-400">
                        [{idx + 1}]
                      </span>
                      <span className="truncate">{src.title}</span>
                      <ExternalLink className="h-3 w-3 shrink-0 text-slate-400" />
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-slate-400">
                  Pencarian pasar selesai dilakukan pada {marketData.asOfDate}.
                </p>
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
