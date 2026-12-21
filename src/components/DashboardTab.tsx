import React, { lazy, Suspense } from 'react';
import { motion } from 'motion/react';
import { Transaction, Account, CategoryBudget, Debt, EmergencyFundConfig, EmergencyFundTransaction, FixedAsset, InvestmentAsset, SavingsGoal, AppUiMode } from '../types';
import { CategoryNode } from '../categoryHierarchy';
import { AccountCOA } from '../coaUtils';
import { AccountBrandBadge, CategoryIconBadge } from './FinanceIcons';
import { FormattedNumberInput } from './FormattedNumberInput';
import { DashboardPriorityQueue } from './DashboardPriorityQueue';
import { AnimatedKpiNumber } from './AnimatedKpiNumber';
import { NetWorthSnapshot, getActivePortfolioAssets } from '../utils/portfolioValuationEngine';
import {
  buildEnvelopeRebalanceProposals,
  computeMonthlyBudgetPacing,
} from '../utils/budgetBurnRateEngine';
import {
  buildDashboardPriorityActions,
  DashboardPriorityAction,
} from '../utils/dashboardPriorityActions';
import { CategoryAnomalyDetectionResult, SevenDayVelocityAlertResult } from '../utils/anomalyDetection';
import { BarChart, Bar, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, PieChart, Pie, Cell, ReferenceLine } from 'recharts';

const DashboardFinancialHealthPanel = lazy(() =>
  import('./DashboardFinancialHealthPanel').then((m) => ({ default: m.DashboardFinancialHealthPanel }))
);
const DashboardHealthScannerCard = lazy(() =>
  import('./DashboardHealthScannerCard').then((m) => ({ default: m.DashboardHealthScannerCard }))
);
const SavingsAchievementCard = lazy(() =>
  import('./SavingsAchievementCard').then((m) => ({ default: m.SavingsAchievementCard }))
);
const SpendingTrendsSection = lazy(() =>
  import('./SpendingTrendsSection').then((m) => ({ default: m.SpendingTrendsSection }))
);
const CashBankTrend6MonthsCard = lazy(() =>
  import('./CashBankTrend6MonthsCard').then((m) => ({ default: m.CashBankTrend6MonthsCard }))
);
const NetWorthHistoryPanel = lazy(() =>
  import('./NetWorthHistoryPanel').then((m) => ({ default: m.NetWorthHistoryPanel }))
);
import { TrendingUp, TrendingDown, Wallet, ShieldAlert, CreditCard, PiggyBank, ArrowRight, CheckCircle2, AlertTriangle, Calendar, ChevronLeft, ChevronRight, ChevronDown, ArrowUpRight, ArrowDownRight, Info, Eye, EyeOff, Percent, ArrowDown, Lightbulb, Target, Plus, Trash2, Edit2, Clock, Bell, DollarSign, X, RefreshCw, Activity, BarChart3, Table, GitCommit, Scale, FileCheck, ShieldCheck, Building2 } from 'lucide-react';
import {
  BatchFixedAssetDepreciationResult,
  FixedAssetDepreciationResult,
  FixedAssetLifecycleMetrics,
  FixedAssetValuationResult,
  NetWorthCombinedTrendPoint,
  NetWorthTrendWithProjectionResult,
  WeeklyFinancialPrioritiesResult,
  calculateAssetDepreciation,
  calculateCombinedPortfolioWealth,
  calculateFixedAssetLifecycleMetrics,
  calculateFixedAssetValuation,
  calculateTotalLiquidCash,
  calculateCreditPaylaterBills,
  calculateTotalEmergencyFund,
  calculateTotalDebts,
  calculateMonthlyDebtService,
  calculateCFPFinancialHealthRatios,
  calculateIncomeStatementSummary,
  calculateNetWorthTrendWithProjection,
  calculateWeeklyFinancialPriorities,
  getAccountCreditBill,
  getCreditAccounts,
  getCreditOverlimitAmount,
  getLiquidAccounts,
  getOperatingExpenseDetail,
  isOperatingIncome,
  isOperatingExpense,
  isInternalTransfer,
  classifyTransaction,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  parseLocalDate,
  syncKprDebtsToFixedAssets,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import { getInvestmentEffectiveMarketValue } from '../utils/goldPricing';
import { computeDebtCyclePaymentStatus } from '../utils/debtProgressAndMilestones';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  DEFAULT_TAX_CONFIG,
  LabeledOption,
  MasterTaxConfig,
} from '../utils/masterReferenceCatalog';

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.1,
    },
  },
};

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

const kpiGridVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: {
      staggerChildren: 0.08,
      delayChildren: 0.06,
    },
  },
};

const kpiCardVariants = {
  hidden: { opacity: 0, y: 16, scale: 0.985 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: {
      duration: 0.42,
      ease: [0.16, 1, 0.3, 1] as const,
    },
  },
};

export type NetWorthModalCategory = 'liquid' | 'investment' | 'fixed' | 'debt';

export interface FixedAssetModalRow {
  asset: FixedAsset;
  valuation: FixedAssetValuationResult;
  depreciation?: FixedAssetDepreciationResult;
  lifecycle: FixedAssetLifecycleMetrics;
}

export interface FixedAssetDepreciationDetailProps {
  row: FixedAssetModalRow;
  formatValue: (amount: number, isSensitive?: boolean) => string;
  onSyncFixedAssetDepreciation?: (assetId: string) => void;
}

export const FixedAssetDepreciationDetail: React.FC<FixedAssetDepreciationDetailProps> = ({
  row,
  formatValue,
  onSyncFixedAssetDepreciation,
}) => {
  const { asset, valuation: val, depreciation: dep, lifecycle } = row;
  const formatYears = (years: number) =>
    years >= 1 ? `${years.toFixed(1).replace('.', ',')} thn` : `${Math.round(years * 12)} bln`;

  const progressBarTone = !lifecycle.isDepreciable
    ? 'bg-emerald-500'
    : lifecycle.ageProgressPct >= 90
    ? 'bg-rose-600'
    : lifecycle.ageProgressPct >= 65
    ? 'bg-amber-500'
    : 'bg-blue-600';

  const statusTextTone = !lifecycle.isDepreciable
    ? 'text-emerald-700'
    : lifecycle.ageProgressPct >= 90
    ? 'text-rose-700'
    : lifecycle.ageProgressPct >= 65
    ? 'text-amber-700'
    : 'text-blue-700';

  return (
    <div className="px-4 py-3.5 bg-slate-50/75 border-t border-slate-200/80 space-y-3">
      {/* Progress Bar Durasi Nilai Buku */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-slate-700">
            <Clock className="h-3.5 w-3.5 text-slate-500 shrink-0" />
            <span>
              {lifecycle.isDepreciable
                ? 'Masa Pakai Berjalan vs Estimasi Umur Ekonomis'
                : asset.isKprLinked
                ? 'Progres Pelunasan Pokok & Nilai Buku Properti'
                : 'Durasi Kepemilikan & Laju Apresiasi Nilai'}
            </span>
          </div>
          <span className={`font-mono tabular-nums font-extrabold ${statusTextTone}`}>
            {lifecycle.isDepreciable
              ? `${formatYears(lifecycle.elapsedAgeYears)} / ${formatYears(
                  lifecycle.estimatedUsefulLifeYears
                )} · ${lifecycle.ageProgressPct.toFixed(1)}%`
              : asset.isKprLinked
              ? `${val.ownershipPct.toFixed(1)}% Lunas`
              : `+${lifecycle.annualRatePctAbs.toFixed(1)}%/thn`}
          </span>
        </div>

        <div
          role="progressbar"
          aria-label={`Durasi nilai buku ${asset.name}`}
          aria-valuenow={
            lifecycle.isDepreciable || asset.isKprLinked
              ? Math.round(lifecycle.ageProgressPct)
              : 100
          }
          aria-valuemin={0}
          aria-valuemax={100}
          className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-all duration-500 ${progressBarTone}`}
            style={{
              width: `${
                lifecycle.isDepreciable || asset.isKprLinked
                  ? Math.min(100, Math.max(2, lifecycle.ageProgressPct))
                  : 100
              }%`,
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Perolehan{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-700">
              {lifecycle.acquisitionDate}
            </span>{' '}
            · Umur{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-700">
              {lifecycle.totalAgeDays.toLocaleString('id-ID')} hari
            </span>
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-600">
            {lifecycle.isDepreciable
              ? lifecycle.remainingLifeDays > 0
                ? `Sisa masa manfaat: ${formatYears(lifecycle.remainingLifeYears)}`
                : 'Estimasi umur ekonomis tercapai'
              : `Sisa nilai buku: ${lifecycle.bookValueRemainingPct.toFixed(1)}%`}
          </span>
        </div>
      </div>

      {/* Rincian Akumulasi Penyusutan & Nilai Buku */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200/70 text-xs">
        <div className="space-y-0.5">
          <span className="text-slate-500 block">Basis Nilai Buku</span>
          <span className="font-mono tabular-nums font-bold text-slate-900 block">
            {formatValue(val.basisValue)}
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="text-slate-500 block">
            {lifecycle.isDepreciable
              ? `Tarif Susut (${lifecycle.annualRatePctAbs}%/thn)`
              : `Laju Tahunan (+${lifecycle.annualRatePctAbs}%)`}
          </span>
          <span className="font-mono tabular-nums font-bold text-slate-900 block">
            {lifecycle.isDepreciable
              ? `-${formatValue(lifecycle.monthlyDepreciationAmount)}/bln`
              : `+${formatValue(Math.round((val.basisValue * lifecycle.annualRatePctAbs) / 100))}/thn`}
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="text-slate-500 block">Akumulasi Tercatat</span>
          <span className="font-mono tabular-nums font-bold text-amber-700 block">
            {lifecycle.accumulatedDepreciationRecorded > 0
              ? `-${formatValue(lifecycle.accumulatedDepreciationRecorded)}`
              : formatValue(0)}
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="text-slate-500 block">
            {lifecycle.pendingDepreciationAmount > 0
              ? 'Proyeksi Stlh Posting'
              : 'Sisa Nilai Buku'}
          </span>
          <span className="font-mono tabular-nums font-bold text-slate-900 block">
            {formatValue(
              lifecycle.pendingDepreciationAmount > 0
                ? lifecycle.projectedBookValueAfterSync
                : val.currentBookValue
            )}
            <span className="text-slate-500 font-normal">
              {' '}
              ({lifecycle.bookValueRemainingPct.toFixed(0)}%)
            </span>
          </span>
        </div>
      </div>

      {/* Footer Info / Aksi Posting Inline */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-xs">
        <span className="text-slate-500">
          Status: <strong className={statusTextTone}>{lifecycle.lifecycleStatus}</strong>
          {lifecycle.pendingDepreciationAmount > 0 && (
            <>
              {' '}
              · Draft belum diposting:{' '}
              <span className="font-mono tabular-nums font-bold text-amber-700">
                -{formatValue(lifecycle.pendingDepreciationAmount)}
              </span>
            </>
          )}
        </span>

        {onSyncFixedAssetDepreciation &&
          dep &&
          dep.isDepreciable &&
          dep.cappedDepreciationAmount > 0 &&
          dep.draftAdjustment && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSyncFixedAssetDepreciation(asset.id);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Catat Penyusutan Nilai</span>
            </button>
          )}
      </div>
    </div>
  );
};

export interface NeracaKekayaanBersihProps {
  netWorth: number;
  totalCurrentAssets: number;
  totalDebts: number;
  totalLiquidAssets: number;
  totalEmergency: number;
  totalLiquidWithEmergency: number;
  totalInvestments: number;
  totalInvestmentGain: number;
  totalFixedAssets: number;
  totalFixedAssetBasis: number;
  totalFixedAssetNetChange: number;
  loanDebtsOnly: number;
  totalCreditCardBills: number;
  liquidAccounts: Account[];
  creditCardAndPaylaterAccounts: Account[];
  investments: InvestmentAsset[];
  fixedAssetRows: FixedAssetModalRow[];
  debts: Debt[];
  batchAssetDepreciation: BatchFixedAssetDepreciationResult;
  healthStatus: 'Sehat' | 'Waspada' | 'Kritis';
  healthColor: string;
  healthRatioText: string;
  asOfDate?: string;
  isFocusMode?: boolean;
  uiMode?: AppUiMode;
  formatValue: (amount: number, isSensitive?: boolean) => string;
  onSyncFixedAssetDepreciation?: (assetId: string) => void;
  onSyncAllFixedAssetDepreciations?: () => void;
  onQuickAction: (tab: string) => void;
}

export const NeracaKekayaanBersih: React.FC<NeracaKekayaanBersihProps> = ({
  netWorth,
  totalCurrentAssets,
  totalDebts,
  totalLiquidAssets,
  totalEmergency,
  totalLiquidWithEmergency,
  totalInvestments,
  totalInvestmentGain,
  totalFixedAssets,
  totalFixedAssetBasis,
  totalFixedAssetNetChange,
  loanDebtsOnly,
  totalCreditCardBills,
  liquidAccounts,
  creditCardAndPaylaterAccounts,
  investments,
  fixedAssetRows,
  debts,
  batchAssetDepreciation,
  healthStatus,
  healthColor,
  healthRatioText,
  asOfDate,
  isFocusMode = false,
  uiMode = 'advanced',
  formatValue,
  onSyncFixedAssetDepreciation,
  onSyncAllFixedAssetDepreciations,
  onQuickAction,
}) => {
  const [activeNetWorthModal, setActiveNetWorthModal] =
    React.useState<NetWorthModalCategory | null>(null);
  const [expandedAssetId, setExpandedAssetId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setExpandedAssetId(null);
  }, [activeNetWorthModal]);

  React.useEffect(() => {
    if (!activeNetWorthModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveNetWorthModal(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeNetWorthModal]);

  const assetSum = Math.max(0, totalCurrentAssets);
  const liquidPct = assetSum > 0 ? (totalLiquidWithEmergency / assetSum) * 100 : 0;
  const investPct = assetSum > 0 ? (totalInvestments / assetSum) * 100 : 0;
  const fixedPct = assetSum > 0 ? (totalFixedAssets / assetSum) * 100 : 0;
  const debtToAssetPct =
    assetSum > 0 ? (totalDebts / assetSum) * 100 : totalDebts > 0 ? 100 : 0;
  const equityRatioPct =
    assetSum > 0 ? Math.max(0, Math.min(100, (netWorth / assetSum) * 100)) : 0;

  return (
    <motion.section
      variants={cardVariants}
      aria-label="Posisi Keuangan Saat Ini"
      className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-slate-900 text-white shrink-0">
            <Scale className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
              Posisi Keuangan Saat Ini
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              {asOfDate ? `Per ${asOfDate}` : 'Terkini'}
              <span aria-hidden="true"> · </span>
              Kas, investasi, dan aset tetap dikurangi total kewajiban
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${healthColor}`}
          >
            {healthStatus === 'Sehat' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{healthStatus}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{healthRatioText}</span>
          </span>

          <button
            type="button"
            onClick={() => onQuickAction('reports')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>Laporan Neraca</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Unified 3-Column Executive Snapshot Strip: Total Saldo Bersih, Total Aset & Total Kewajiban */}
      <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-100 border-b border-slate-100 pb-5">
        {/* 1. Total Kekayaan Bersih */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: [0.16, 1, 0.3, 1] }}
          className="pb-4 md:pb-0 md:pr-5 space-y-1"
        >
          <span className="text-xs font-bold text-slate-500 block">
            Total Kekayaan Bersih
          </span>
          <div
            className={`text-2xl sm:text-3xl font-black font-mono tabular-nums tracking-tight ${
              netWorth >= 0 ? 'text-slate-900' : 'text-rose-600'
            }`}
          >
            <AnimatedKpiNumber
              value={netWorth}
              format={formatValue}
              isMasked={isFocusMode}
              duration={0.85}
            />
          </div>
          <p className="text-xs text-slate-500 font-medium">
            {netWorth >= 0 ? (
              <>
                Aset − Kewajiban · Ekuitas bersih{' '}
                <span className="font-mono tabular-nums font-bold text-slate-700">
                  {equityRatioPct.toFixed(1)}%
                </span>
              </>
            ) : (
              <span className="text-rose-700 font-semibold">
                Defisit bersih · Kewajiban melebihi total aset
              </span>
            )}
          </p>
        </motion.div>

        {/* 2. Total Aset */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, delay: 0.06, ease: [0.16, 1, 0.3, 1] }}
          className="py-4 md:py-0 md:px-5 space-y-1"
        >
          <span className="text-xs font-bold text-slate-500 block">Total Aset</span>
          <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums tracking-tight text-blue-700">
            <AnimatedKpiNumber
              value={totalCurrentAssets}
              format={formatValue}
              isMasked={isFocusMode}
              duration={0.8}
              delay={0.06}
            />
          </div>
          <p className="text-xs text-slate-500 font-medium">
            Kas &amp; bank, dana darurat, investasi, dan aset tetap bersih
          </p>
        </motion.div>

        {/* 3. Total Kewajiban */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, delay: 0.12, ease: [0.16, 1, 0.3, 1] }}
          className="pt-4 md:pt-0 md:pl-5 space-y-1"
        >
          <span className="text-xs font-bold text-slate-500 block">Total Kewajiban</span>
          <div
            className={`text-2xl sm:text-3xl font-black font-mono tabular-nums tracking-tight ${
              totalDebts > 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            <AnimatedKpiNumber
              value={totalDebts}
              format={formatValue}
              isMasked={isFocusMode}
              duration={0.8}
              delay={0.12}
            />
          </div>
          <p className="text-xs text-slate-500 font-medium">
            {totalDebts > 0 ? (
              <>
                Pinjaman, KPR &amp; tagihan kredit ·{' '}
                <span className="font-mono tabular-nums font-bold text-rose-700">
                  {debtToAssetPct.toFixed(1)}%
                </span>{' '}
                dari aset
              </>
            ) : (
              <span className="text-emerald-700 font-semibold">
                Bebas kewajiban · Tidak ada utang aktif
              </span>
            )}
          </p>
        </motion.div>
      </div>

      {/* Komposisi Bruto Aset Aktif */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
        className="space-y-2"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 font-medium">
          <span>Komposisi Bruto Aset Aktif</span>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 font-medium">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block shrink-0" />
              Kas Likuid{' '}
              <span className="font-mono tabular-nums font-bold text-slate-800">
                <AnimatedKpiNumber
                  value={liquidPct}
                  precision={1}
                  delay={0.1}
                  format={(v) => `${v.toFixed(1)}%`}
                />
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block shrink-0" />
              Investasi{' '}
              <span className="font-mono tabular-nums font-bold text-slate-800">
                <AnimatedKpiNumber
                  value={investPct}
                  precision={1}
                  delay={0.16}
                  format={(v) => `${v.toFixed(1)}%`}
                />
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block shrink-0" />
              Aset Tetap Net{' '}
              <span className="font-mono tabular-nums font-bold text-slate-800">
                <AnimatedKpiNumber
                  value={fixedPct}
                  precision={1}
                  delay={0.22}
                  format={(v) => `${v.toFixed(1)}%`}
                />
              </span>
            </span>
          </div>
        </div>
        <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden flex">
          {liquidPct > 0 && (
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.65, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
              className="bg-blue-600 h-full origin-left"
              style={{ width: `${liquidPct}%` }}
              title={`Kas Likuid: ${liquidPct.toFixed(1)}%`}
            />
          )}
          {investPct > 0 && (
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.65, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="bg-blue-600 h-full origin-left"
              style={{ width: `${investPct}%` }}
              title={`Investasi: ${investPct.toFixed(1)}%`}
            />
          )}
          {fixedPct > 0 && (
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.65, delay: 0.26, ease: [0.16, 1, 0.3, 1] }}
              className="bg-amber-500 h-full origin-left"
              style={{ width: `${fixedPct}%` }}
              title={`Aset Tetap Net: ${fixedPct.toFixed(1)}%`}
            />
          )}
        </div>
      </motion.div>

      {/* 4-Column Interactive Balance Sheet Summary KPI Cards */}
      <motion.div
        variants={kpiGridVariants}
        initial="hidden"
        animate="show"
        className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded-xl overflow-hidden"
      >
        {/* 1. Kas Likuid */}
        <motion.button
          type="button"
          variants={kpiCardVariants}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.99 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => setActiveNetWorthModal('liquid')}
          className="p-4 flex flex-col justify-between space-y-3 text-left bg-white hover:bg-slate-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <div className="space-y-1 w-full">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600">
              <span className="flex items-center gap-1.5">
                <Wallet className="h-3.5 w-3.5 text-blue-600" />
                Kas Likuid
              </span>
              <span className="font-mono tabular-nums text-xs text-slate-400">
                <AnimatedKpiNumber
                  value={liquidPct}
                  precision={1}
                  delay={0.08}
                  format={(v) => `${v.toFixed(1)}%`}
                />
              </span>
            </div>
            <div className="text-lg font-black font-mono tabular-nums text-slate-900">
              <AnimatedKpiNumber
                value={totalLiquidWithEmergency}
                format={formatValue}
                isMasked={isFocusMode}
                delay={0.08}
                duration={0.8}
              />
            </div>
            <div className="text-xs text-slate-500 space-y-0.5 pt-1">
              <div className="flex justify-between gap-2">
                <span>Kas &amp; Bank ({liquidAccounts.length})</span>
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  <AnimatedKpiNumber
                    value={totalLiquidAssets}
                    format={formatValue}
                    isMasked={isFocusMode}
                    delay={0.12}
                    duration={0.7}
                  />
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Dana Darurat</span>
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  <AnimatedKpiNumber
                    value={totalEmergency}
                    format={formatValue}
                    isMasked={isFocusMode}
                    delay={0.14}
                    duration={0.7}
                  />
                </span>
              </div>
            </div>
          </div>
          <span className="inline-flex items-center justify-between w-full text-xs font-bold text-blue-600 pt-1">
            <span>Lihat rincian item</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </motion.button>

        {/* 2. Aset Investasi */}
        <motion.button
          type="button"
          variants={kpiCardVariants}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.99 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => setActiveNetWorthModal('investment')}
          className="p-4 flex flex-col justify-between space-y-3 text-left bg-white hover:bg-slate-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
        >
          <div className="space-y-1 w-full">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600">
              <span className="flex items-center gap-1.5">
                <TrendingUp className="h-3.5 w-3.5 text-blue-600" />
                Aset Investasi
              </span>
              <span className="font-mono tabular-nums text-xs text-slate-400">
                <AnimatedKpiNumber
                  value={investPct}
                  precision={1}
                  delay={0.16}
                  format={(v) => `${v.toFixed(1)}%`}
                />
              </span>
            </div>
            <div className="text-lg font-black font-mono tabular-nums text-slate-900">
              <AnimatedKpiNumber
                value={totalInvestments}
                format={formatValue}
                isMasked={isFocusMode}
                delay={0.16}
                duration={0.8}
              />
            </div>
            <div className="text-xs text-slate-500 space-y-0.5 pt-1">
              <div className="flex justify-between gap-2">
                <span>Instrumen Aktif</span>
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  {investments.length} aset
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Gain / Loss</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    totalInvestmentGain >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  <AnimatedKpiNumber
                    value={totalInvestmentGain}
                    isMasked={isFocusMode}
                    delay={0.2}
                    duration={0.7}
                    format={(v) => `${v >= 0 ? '+' : ''}${formatValue(v)}`}
                  />
                </span>
              </div>
            </div>
          </div>
          <span className="inline-flex items-center justify-between w-full text-xs font-bold text-blue-600 pt-1">
            <span>Lihat rincian item</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </motion.button>

        {/* 3. Aset Tetap (Net Penyusutan) */}
        <motion.button
          type="button"
          variants={kpiCardVariants}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.99 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => setActiveNetWorthModal('fixed')}
          className="p-4 flex flex-col justify-between space-y-3 text-left bg-white hover:bg-slate-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600"
        >
          <div className="space-y-1 w-full">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600">
              <span className="flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-amber-700" />
                Aset Tetap (Net)
              </span>
              <span className="font-mono tabular-nums text-xs text-slate-400">
                <AnimatedKpiNumber
                  value={fixedPct}
                  precision={1}
                  delay={0.24}
                  format={(v) => `${v.toFixed(1)}%`}
                />
              </span>
            </div>
            <div className="text-lg font-black font-mono tabular-nums text-slate-900">
              <AnimatedKpiNumber
                value={totalFixedAssets}
                format={formatValue}
                isMasked={isFocusMode}
                delay={0.24}
                duration={0.8}
              />
            </div>
            <div className="text-xs text-slate-500 space-y-0.5 pt-1">
              <div className="flex justify-between gap-2">
                <span>Nilai Dasar / Ekuitas</span>
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  <AnimatedKpiNumber
                    value={totalFixedAssetBasis}
                    format={formatValue}
                    isMasked={isFocusMode}
                    delay={0.28}
                    duration={0.7}
                  />
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Penyesuaian / Susut</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    totalFixedAssetNetChange >= 0 ? 'text-emerald-700' : 'text-amber-700'
                  }`}
                >
                  <AnimatedKpiNumber
                    value={totalFixedAssetNetChange}
                    isMasked={isFocusMode}
                    delay={0.3}
                    duration={0.7}
                    format={(v) => `${v >= 0 ? '+' : '-'}${formatValue(Math.abs(v))}`}
                  />
                </span>
              </div>
            </div>
          </div>
          <span className="inline-flex items-center justify-between w-full text-xs font-bold text-amber-700 pt-1">
            <span>
              Rincian ({fixedAssetRows.length} aset
              {batchAssetDepreciation.pendingCount > 0
                ? ` · ${batchAssetDepreciation.pendingCount} susut`
                : ''}
              )
            </span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </motion.button>

        {/* 4. Total Liabilitas / Utang */}
        <motion.button
          type="button"
          variants={kpiCardVariants}
          whileHover={{ y: -2 }}
          whileTap={{ scale: 0.99 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          onClick={() => setActiveNetWorthModal('debt')}
          className="p-4 flex flex-col justify-between space-y-3 text-left bg-white hover:bg-slate-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-600"
        >
          <div className="space-y-1 w-full">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600">
              <span className="flex items-center gap-1.5">
                <CreditCard className="h-3.5 w-3.5 text-rose-600" />
                Total Kewajiban
              </span>
              <span className="font-mono tabular-nums text-xs text-rose-600 font-bold">
                <AnimatedKpiNumber
                  value={
                    totalCurrentAssets > 0
                      ? (totalDebts / totalCurrentAssets) * 100
                      : totalDebts > 0
                      ? 100
                      : 0
                  }
                  precision={1}
                  delay={0.32}
                  format={(v) => `${v.toFixed(1)}%`}
                />
              </span>
            </div>
            <div className="text-lg font-black font-mono tabular-nums text-rose-600">
              <AnimatedKpiNumber
                value={totalDebts}
                isMasked={isFocusMode}
                delay={0.32}
                duration={0.8}
                format={(v) => (v > 0 ? `-${formatValue(v)}` : formatValue(0))}
              />
            </div>
            <div className="text-xs text-slate-500 space-y-0.5 pt-1">
              <div className="flex justify-between gap-2">
                <span>Pinjaman &amp; KPR</span>
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  <AnimatedKpiNumber
                    value={loanDebtsOnly}
                    format={formatValue}
                    isMasked={isFocusMode}
                    delay={0.35}
                    duration={0.7}
                  />
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span>Kartu Kredit &amp; PayLater</span>
                <span className="font-mono tabular-nums font-semibold text-slate-700">
                  <AnimatedKpiNumber
                    value={totalCreditCardBills}
                    format={formatValue}
                    isMasked={isFocusMode}
                    delay={0.38}
                    duration={0.7}
                  />
                </span>
              </div>
            </div>
          </div>
          <span className="inline-flex items-center justify-between w-full text-xs font-bold text-rose-600 pt-1">
            <span>Lihat rincian item</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </span>
        </motion.button>
      </motion.div>

      {/* Centered Modal Rincian Item & Navigasi Cepat */}
      {activeNetWorthModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setActiveNetWorthModal(null)}
          role="dialog"
          aria-modal="true"
          aria-labelledby="net-worth-modal-title"
        >
          <div
            className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <div
                  className={`p-2.5 rounded-xl shrink-0 ${
                    activeNetWorthModal === 'liquid'
                      ? 'bg-blue-50 text-blue-600'
                      : activeNetWorthModal === 'investment'
                      ? 'bg-blue-50 text-blue-600'
                      : activeNetWorthModal === 'fixed'
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-rose-50 text-rose-600'
                  }`}
                >
                  {activeNetWorthModal === 'liquid' && <Wallet className="h-5 w-5" />}
                  {activeNetWorthModal === 'investment' && <TrendingUp className="h-5 w-5" />}
                  {activeNetWorthModal === 'fixed' && <Building2 className="h-5 w-5" />}
                  {activeNetWorthModal === 'debt' && <CreditCard className="h-5 w-5" />}
                </div>
                <div className="min-w-0">
                  <h3
                    id="net-worth-modal-title"
                    className="text-base font-extrabold text-slate-900 tracking-tight"
                  >
                    {activeNetWorthModal === 'liquid' && 'Rincian Kas Likuid & Dana Darurat'}
                    {activeNetWorthModal === 'investment' && 'Rincian Portofolio Investasi'}
                    {activeNetWorthModal === 'fixed' && 'Rincian Aset Tetap & Penyusutan'}
                    {activeNetWorthModal === 'debt' && 'Rincian Kewajiban, Utang & Tagihan Kredit'}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {activeNetWorthModal === 'liquid' &&
                      `${liquidAccounts.length} rekening kas aktif, termasuk dana darurat`}
                    {activeNetWorthModal === 'investment' &&
                      `${investments.length} instrumen aktif · Nilai pasar & imbal hasil terkini`}
                    {activeNetWorthModal === 'fixed' &&
                      `${fixedAssetRows.length} aset tetap & properti KPR · Nilai buku setelah penyusutan`}
                    {activeNetWorthModal === 'debt' &&
                      `${debts.filter((d) => d.balance > 0).length} pinjaman aktif · ${
                        creditCardAndPaylaterAccounts.filter((a) => getAccountCreditBill(a) > 0).length
                      } tagihan kredit/PayLater`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 shrink-0">
                <div className="text-right hidden sm:block">
                  <span className="text-xs font-semibold text-slate-400 block">
                    Total Kategori
                  </span>
                  <span
                    className={`text-sm font-black font-mono tabular-nums ${
                      activeNetWorthModal === 'debt' ? 'text-rose-600' : 'text-slate-900'
                    }`}
                  >
                    {activeNetWorthModal === 'liquid' && formatValue(totalLiquidWithEmergency)}
                    {activeNetWorthModal === 'investment' && formatValue(totalInvestments)}
                    {activeNetWorthModal === 'fixed' && formatValue(totalFixedAssets)}
                    {activeNetWorthModal === 'debt' &&
                      (totalDebts > 0 ? `-${formatValue(totalDebts)}` : formatValue(0))}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveNetWorthModal(null)}
                  className="p-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-500 hover:text-slate-800 transition cursor-pointer"
                  aria-label="Tutup modal rincian"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4">
              {activeNetWorthModal === 'liquid' && (
                <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                  {liquidAccounts.length === 0 && totalEmergency <= 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Belum ada rekening kas atau dana darurat yang terdaftar.
                    </div>
                  ) : (
                    <>
                      {liquidAccounts.map((acc) => (
                        <div
                          key={acc.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70 transition-colors"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <AccountBrandBadge account={acc} size="sm" />
                            <div className="min-w-0">
                              <span className="font-bold text-slate-800 block truncate">
                                {acc.name}
                              </span>
                              <span className="text-xs text-slate-500">
                                {acc.type === 'e-wallet'
                                  ? 'Dompet Digital'
                                  : acc.type === 'cash'
                                  ? 'Kas Tunai'
                                  : 'Rekening Bank'}
                              </span>
                            </div>
                          </div>
                          <span className="font-mono tabular-nums font-bold text-slate-900 shrink-0">
                            {formatValue(acc.currentBalance)}
                          </span>
                        </div>
                      ))}
                      <div className="px-4 py-3 flex items-center justify-between gap-3 text-xs bg-slate-50/70">
                        <div className="min-w-0">
                          <span className="font-bold text-slate-800 block">Dana Darurat</span>
                          <span className="text-xs text-slate-500">
                            Cadangan likuid khusus kondisi darurat
                          </span>
                        </div>
                        <span className="font-mono tabular-nums font-bold text-blue-700 shrink-0">
                          {formatValue(totalEmergency)}
                        </span>
                      </div>
                    </>
                  )}
                </div>
              )}

              {activeNetWorthModal === 'investment' && (
                <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                  {investments.length === 0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Belum ada instrumen investasi aktif. Buka tab Portofolio untuk mencatat aset investasi.
                    </div>
                  ) : (
                    investments.map((inv) => {
                      const marketValue = getInvestmentEffectiveMarketValue(inv);
                      const capital =
                        inv.initialCapital !== undefined ? inv.initialCapital : marketValue;
                      const gain = marketValue - capital;
                      return (
                        <div
                          key={inv.id}
                          className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70 transition-colors"
                        >
                          <div className="min-w-0">
                            <span className="font-bold text-slate-800 block truncate">
                              {inv.name}
                            </span>
                            <span className="text-xs text-slate-500">
                              {inv.category}
                              {inv.quantity || inv.units
                                ? ` · ${inv.quantity ?? inv.units} ${inv.unitName || 'unit'}`
                                : ''}
                            </span>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="font-mono tabular-nums font-bold text-slate-900 block">
                              {formatValue(marketValue)}
                            </span>
                            <span
                              className={`font-mono tabular-nums text-xs font-semibold ${
                                gain >= 0 ? 'text-emerald-700' : 'text-rose-600'
                              }`}
                            >
                              {gain >= 0 ? '+' : ''}
                              {formatValue(gain)}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {activeNetWorthModal === 'fixed' && (
                <>
                  {batchAssetDepreciation.pendingCount > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-extrabold text-slate-900">
                          {batchAssetDepreciation.pendingCount} Aset Siap Posting Jurnal Penyusutan
                        </div>
                        <p className="text-xs text-slate-600 font-medium">
                          {uiMode === 'advanced'
                            ? 'Akumulasi draft penyusutan non-kas (Dr 5960 / Cr 1690): '
                            : 'Akumulasi estimasi penyusutan nilai aset tetap: '}
                          <span className="font-mono tabular-nums font-bold text-amber-800">
                            -{formatValue(batchAssetDepreciation.totalDepreciationAmount)}
                          </span>
                        </p>
                      </div>

                      {(onSyncAllFixedAssetDepreciations || onSyncFixedAssetDepreciation) && (
                        <button
                          type="button"
                          onClick={() => {
                            if (onSyncAllFixedAssetDepreciations) {
                              onSyncAllFixedAssetDepreciations();
                            } else if (onSyncFixedAssetDepreciation) {
                              batchAssetDepreciation.draftAdjustments.forEach((entry) => {
                                onSyncFixedAssetDepreciation(entry.assetId);
                              });
                            }
                          }}
                          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Posting Semua Penyusutan</span>
                        </button>
                      )}
                    </div>
                  )}

                  <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
                    {fixedAssetRows.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Belum ada aset tetap atau properti KPR tercatat. Tambahkan melalui tab Portofolio &amp; Aset Tetap.
                      </div>
                    ) : (
                      fixedAssetRows.map((row) => {
                        const { asset, valuation: val, depreciation: dep, lifecycle } = row;
                        const isExpanded = expandedAssetId === asset.id;
                        return (
                          <div key={asset.id}>
                            <div
                              role="button"
                              tabIndex={0}
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setExpandedAssetId((prev) => (prev === asset.id ? null : asset.id))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  setExpandedAssetId((prev) =>
                                    prev === asset.id ? null : asset.id
                                  );
                                }
                              }}
                              className={`px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-500 ${
                                isExpanded ? 'bg-slate-50/90' : 'hover:bg-slate-50/70'
                              }`}
                            >
                              <div className="min-w-0 flex items-start gap-2.5">
                                <ChevronDown
                                  className={`h-4 w-4 text-slate-400 mt-0.5 shrink-0 transition-transform duration-200 ${
                                    isExpanded ? 'rotate-180 text-slate-700' : ''
                                  }`}
                                />
                                <div className="min-w-0 space-y-0.5">
                                  <span className="font-bold text-slate-800 block truncate">
                                    {asset.name}
                                  </span>
                                  <span className="text-xs text-slate-500 block">
                                    {asset.category} · Dasar{' '}
                                    <span className="font-mono tabular-nums font-semibold text-slate-700">
                                      {formatValue(val.basisValue)}
                                    </span>{' '}
                                    · Penyesuaian{' '}
                                    <span
                                      className={`font-mono tabular-nums font-semibold ${
                                        val.totalNetValueChange >= 0
                                          ? 'text-emerald-700'
                                          : 'text-amber-700'
                                      }`}
                                    >
                                      {val.totalNetValueChange >= 0 ? '+' : '-'}
                                      {formatValue(Math.abs(val.totalNetValueChange))}
                                    </span>
                                    {lifecycle.isDepreciable &&
                                      ` · Terpakai ${lifecycle.ageProgressPct.toFixed(0)}%`}
                                    {asset.isKprLinked && ` · ${val.ownershipPct.toFixed(1)}% lunas`}
                                  </span>
                                </div>
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0 pl-6 sm:pl-0">
                                {onSyncFixedAssetDepreciation &&
                                  dep &&
                                  dep.isDepreciable &&
                                  dep.cappedDepreciationAmount > 0 &&
                                  dep.draftAdjustment && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onSyncFixedAssetDepreciation(asset.id);
                                      }}
                                      title={dep.draftAdjustment.note}
                                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                                    >
                                      <RefreshCw className="h-3 w-3" />
                                      <span>
                                        Posting Susut (-{formatValue(dep.cappedDepreciationAmount)})
                                      </span>
                                    </button>
                                  )}
                                <span className="font-mono tabular-nums font-bold text-slate-900">
                                  {formatValue(val.currentBookValue)}
                                </span>
                              </div>
                            </div>

                            {isExpanded && (
                              <FixedAssetDepreciationDetail
                                row={row}
                                formatValue={formatValue}
                                onSyncFixedAssetDepreciation={onSyncFixedAssetDepreciation}
                              />
                            )}
                          </div>
                        );
                      })
                    )}
                  </div>
                </>
              )}

              {activeNetWorthModal === 'debt' && (
                <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
                  {debts.filter((d) => d.balance > 0).length === 0 &&
                  creditCardAndPaylaterAccounts.filter((a) => getAccountCreditBill(a) > 0).length ===
                    0 ? (
                    <div className="p-6 text-center text-xs text-slate-500">
                      Tidak ada kewajiban pinjaman atau tagihan kartu kredit/PayLater aktif saat ini.
                    </div>
                  ) : (
                    <>
                      {debts
                        .filter((d) => d.balance > 0)
                        .map((debt) => (
                          <div
                            key={debt.id}
                            className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70 transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <AccountBrandBadge name={debt.name} type="loan" size="sm" />
                              <div className="min-w-0">
                                <span className="font-bold text-slate-800 block truncate">
                                  {debt.name}
                                </span>
                                <span className="text-xs text-slate-500">
                                  {debt.category} · Bunga {debt.interestRate}%/thn
                                </span>
                              </div>
                            </div>
                            <span className="font-mono tabular-nums font-bold text-rose-600 shrink-0">
                              -{formatValue(debt.balance)}
                            </span>
                          </div>
                        ))}
                      {creditCardAndPaylaterAccounts
                        .filter((acc) => getAccountCreditBill(acc) > 0)
                        .map((acc) => {
                          const bill = getAccountCreditBill(acc);
                          return (
                            <div
                              key={acc.id}
                              className="px-4 py-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70 transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <AccountBrandBadge account={acc} size="sm" />
                                <div className="min-w-0">
                                  <span className="font-bold text-slate-800 block truncate">
                                    {acc.name}
                                  </span>
                                  <span className="text-xs text-slate-500">
                                    {acc.type === 'credit-card'
                                      ? 'Tagihan Kartu Kredit'
                                      : 'Tagihan PayLater'}
                                  </span>
                                </div>
                              </div>
                              <span className="font-mono tabular-nums font-bold text-rose-600 shrink-0">
                                -{formatValue(bill)}
                              </span>
                            </div>
                          );
                        })}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Modal Footer with Quick Navigation */}
            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setActiveNetWorthModal(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition cursor-pointer whitespace-nowrap"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetTab =
                    activeNetWorthModal === 'liquid'
                      ? 'accounts'
                      : activeNetWorthModal === 'debt'
                      ? 'debts'
                      : 'investments';
                  setActiveNetWorthModal(null);
                  onQuickAction(targetTab);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>
                  {activeNetWorthModal === 'liquid' && 'Kelola Rekening'}
                  {activeNetWorthModal === 'investment' && 'Buka Portofolio'}
                  {activeNetWorthModal === 'fixed' && 'Kelola Aset Tetap'}
                  {activeNetWorthModal === 'debt' && 'Kelola Utang & KPR'}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </motion.section>
  );
};

interface TrendNetWorthChartProps {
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

export interface WawasanAIProps {
  result: WeeklyFinancialPrioritiesResult;
  lastAnalyzedAt: string;
  isRefreshing: boolean;
  isFocusMode?: boolean;
  onTriggerAnalysis: () => void;
  onQuickAction: (tab: string) => void;
  formatValue: (amount: number, isSensitive?: boolean) => string;
}

export const WawasanAI: React.FC<WawasanAIProps> = ({
  result,
  lastAnalyzedAt,
  isRefreshing,
  isFocusMode = false,
  onTriggerAnalysis,
  onQuickAction,
  formatValue,
}) => {
  const weekDiffSign = result.weekDeltaAmount >= 0 ? '+' : '-';
  const weekDeltaTone =
    result.weekDeltaAmount > 0 && result.prevWeekExpense > 0
      ? 'text-rose-700'
      : result.weekDeltaAmount < 0
      ? 'text-emerald-700'
      : 'text-slate-700';

  const trendScoreTone =
    result.weeklyTrendSeverity === 'high'
      ? 'text-rose-700'
      : result.weeklyTrendSeverity === 'medium'
      ? 'text-amber-700'
      : 'text-emerald-700';

  return (
    <motion.section
      variants={cardVariants}
      aria-label="Wawasan AI Prioritas Mingguan"
      className="bg-white rounded-xl border border-slate-200 p-5 sm:p-6 space-y-5"
    >
      {/* Header Row */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-xl bg-slate-900 text-white shrink-0">
            <Lightbulb className="h-5 w-5" />
          </div>
          <div className="space-y-0.5">
            <h2 className="text-base font-extrabold text-slate-900 tracking-tight">
              Prioritas Minggu Ini
            </h2>
            <p className="text-xs text-slate-500 font-medium">
              3 hal keuangan yang perlu diperhatikan · {result.weekRangeLabel} · Diperbarui {lastAnalyzedAt}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4 shrink-0">
          {/* Skor Tren Mingguan & Ringkasan Perbandingan 7 Hari */}
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div>
              <span className="text-xs font-medium text-slate-500 block">
                Skor Tren Mingguan
              </span>
              <span className={`font-bold ${trendScoreTone}`}>
                {result.weeklyTrendLabel} ·{' '}
                <span className="font-medium text-slate-600">{result.weeklyTrendScore}</span>
              </span>
            </div>
            <div className="border-l border-slate-200 pl-4">
              <span className="text-xs font-medium text-slate-500 block">
                Pengeluaran 7 Hari
              </span>
              <span className="font-mono tabular-nums font-bold text-slate-900">
                <AnimatedKpiNumber
                  value={result.thisWeekExpense}
                  format={formatValue}
                  isMasked={isFocusMode}
                  duration={0.75}
                />
              </span>
            </div>
            <div className="border-l border-slate-200 pl-4">
              <span className="text-xs font-medium text-slate-500 block">
                vs Minggu Sebelumnya
              </span>
              <span className={`font-mono tabular-nums font-bold ${weekDeltaTone}`}>
                {result.thisWeekExpense === 0 && result.prevWeekExpense === 0
                  ? 'Belum ada mutasi'
                  : `${weekDiffSign}${formatValue(Math.abs(result.weekDeltaAmount))} (${
                      result.weekDeltaAmount >= 0 ? '+' : ''
                    }${result.weekDeltaPct.toFixed(0)}%)`}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onTriggerAnalysis}
            disabled={isRefreshing}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            <span>{isRefreshing ? 'Menganalisis...' : 'Refresh Analisis'}</span>
          </button>
        </div>
      </div>

      {/* 3 Priorities Grid (Single-Elevation Divided Container) */}
      {isRefreshing ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50/50 grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="p-4 sm:p-5 space-y-3">
              <div className="h-3.5 w-28 bg-slate-200 rounded" />
              <div className="h-4 w-48 bg-slate-200 rounded" />
              <div className="h-3 w-full bg-slate-100 rounded" />
              <div className="h-3 w-4/5 bg-slate-100 rounded" />
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-200 bg-slate-50/40 grid grid-cols-1 lg:grid-cols-3 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
          {result.priorities.map((item) => {
            const urgencyStyle =
              item.severity === 'high'
                ? 'text-rose-700'
                : item.severity === 'medium'
                ? 'text-amber-700'
                : 'text-emerald-700';

            return (
              <div
                key={item.id}
                className="p-4 sm:p-5 flex flex-col justify-between gap-4 hover:bg-white transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={`inline-flex items-center gap-1.5 font-bold ${urgencyStyle}`}>
                      {item.severity === 'high' ? (
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      ) : item.severity === 'medium' ? (
                        <Clock className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>
                        0{item.rank}. {item.urgencyLabel}
                      </span>
                    </span>
                    <span className="text-slate-500 font-medium truncate">
                      {item.categoryLabel}
                    </span>
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-sm font-extrabold text-slate-900 leading-snug">
                      {item.title}
                    </h3>
                    <p className="text-xs font-mono tabular-nums font-bold text-slate-800">
                      {item.metricSummary}
                    </p>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">
                    {item.description}
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => onQuickAction(item.targetTab)}
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-900 hover:text-blue-700 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <span>{item.actionLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Consolidated Footer Shortcut (absorbs AI Intelligent Advisor CTA) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1 text-xs">
        <p className="text-slate-500 font-medium">
          Butuh audit pengeluaran mendalam, rekomendasi alokasi anggaran khusus, dan strategi pelunasan utang?
        </p>
        <button
          type="button"
          onClick={() => onQuickAction('ai-analysis')}
          className="inline-flex items-center gap-1.5 font-bold text-slate-900 hover:text-blue-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>Buka Analisis AI Lengkap</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </motion.section>
  );
};

interface DashboardTabProps {
  transactions: Transaction[];
  accounts: Account[];
  budgets: CategoryBudget[];
  debts: Debt[];
  masterCategories?: CategoryNode[];
  coaList?: AccountCOA[];
  emergencyConfig?: EmergencyFundConfig;
  emergencyTransactions: EmergencyFundTransaction[];
  investments: InvestmentAsset[];
  fixedAssets?: FixedAsset[];
  savingsGoals?: SavingsGoal[];
  savingsGoalCategories?: LabeledOption[];
  taxConfig?: MasterTaxConfig;
  uiMode?: AppUiMode;
  onAddSavingsGoal?: (goal: Omit<SavingsGoal, 'id'>) => void;
  onUpdateSavingsGoal?: (id: string, updated: Partial<SavingsGoal>) => void;
  onDeleteSavingsGoal?: (id: string) => void;
  onDepositSavingsGoal?: (id: string, amount: number) => void;
  onSyncFixedAssetDepreciation?: (assetId: string) => void;
  onSyncAllFixedAssetDepreciations?: () => void;
  onQuickAction: (tab: string) => void;
  onOpenReport?: (reportId: string) => void;
  anomalyDetection?: CategoryAnomalyDetectionResult;
  hasUndismissedAnomalies?: boolean;
  onDismissAnomalies?: () => void;
  sevenDayVelocityResult?: SevenDayVelocityAlertResult;
  hasUndismissed7dAlerts?: boolean;
  onDismiss7dAlerts?: () => void;
  onOpenSmartCleanup?: (target?: {
    category?: string;
    startDate?: string;
    endDate?: string;
  }) => void;
  netWorthSnapshots?: NetWorthSnapshot[];
  onCaptureNetWorthSnapshot?: () => void;
  onDeleteNetWorthSnapshot?: (id: string) => void;
  onOpenBatchPriceUpdater?: () => void;
}

export const DashboardTab: React.FC<DashboardTabProps> = ({
  transactions,
  accounts,
  budgets,
  debts,
  masterCategories = [],
  coaList = [],
  emergencyConfig = { jobStability: 'medium', dependents: 0, monthlyExpense: 0 },
  emergencyTransactions,
  investments = [],
  fixedAssets = [],
  savingsGoals = [],
  savingsGoalCategories = DEFAULT_MASTER_REFERENCE_CATALOG.savingsGoalCategories,
  uiMode = 'advanced',
  onAddSavingsGoal,
  onUpdateSavingsGoal,
  onDeleteSavingsGoal,
  onDepositSavingsGoal,
  onSyncFixedAssetDepreciation,
  onSyncAllFixedAssetDepreciations,
  onQuickAction,
  onOpenReport,
  anomalyDetection,
  hasUndismissedAnomalies = false,
  onDismissAnomalies,
  sevenDayVelocityResult,
  hasUndismissed7dAlerts = false,
  onDismiss7dAlerts,
  onOpenSmartCleanup,
  netWorthSnapshots = [],
  onCaptureNetWorthSnapshot,
  onDeleteNetWorthSnapshot,
  onOpenBatchPriceUpdater,
}) => {
  const [dashboardSubTab, setDashboardSubTab] = React.useState<'overview' | 'trends' | 'health'>('overview');
  const [categoryChartMode, setCategoryChartMode] = React.useState<'pie' | 'bar'>('pie');

  const navigateToReport = React.useCallback(
    (reportId: string) => {
      if (onOpenReport) {
        onOpenReport(reportId);
      } else {
        onQuickAction('reports');
      }
    },
    [onOpenReport, onQuickAction]
  );

  // Dynamically calculate actual date from system
  const actualDate = React.useMemo(() => new Date(), []);
  const actualYear = actualDate.getFullYear();
  const actualMonth = actualDate.getMonth() + 1;
  const actualDay = actualDate.getDate();

  // Format current actual date dynamically (e.g. '2026-07-21')
  const systemTodayStr = `${actualYear}-${String(actualMonth).padStart(2, '0')}-${String(actualDay).padStart(2, '0')}`;
  const currentMonthStr = `${actualYear}-${String(actualMonth).padStart(2, '0')}`;

  const currentMonthBudgetPacing = React.useMemo(
    () => computeMonthlyBudgetPacing(budgets, transactions, currentMonthStr, actualDate),
    [budgets, transactions, currentMonthStr, actualDate]
  );

  const currentMonthRebalanceCount = React.useMemo(
    () => buildEnvelopeRebalanceProposals(currentMonthBudgetPacing.envelopes).length,
    [currentMonthBudgetPacing.envelopes]
  );

  // 1. Calculate Net Worth (Liquid Accounts + Emergency Funds + Investments + Fixed Assets/KPR - Debts)
  const liquidAccounts = React.useMemo(() => getLiquidAccounts(accounts), [accounts]);
  const creditCardAndPaylaterAccounts = React.useMemo(() => getCreditAccounts(accounts), [accounts]);
  const creditAccountIds = React.useMemo(
    () => new Set(creditCardAndPaylaterAccounts.map((a) => a.id)),
    [creditCardAndPaylaterAccounts]
  );

  const totalLiquidAssets = calculateTotalLiquidCash(accounts);
  const totalCreditCardBills = calculateCreditPaylaterBills(accounts);
  const totalDebts = calculateTotalDebts(accounts, debts);

  // Total emergency fund
  const totalEmergency = calculateTotalEmergencyFund(emergencyTransactions);

  // Single-pass synchronized KPR + fixed asset + portfolio summary
  const syncedFixedAssetsList = React.useMemo(
    () => syncKprDebtsToFixedAssets(fixedAssets, debts, systemTodayStr),
    [fixedAssets, debts, systemTodayStr]
  );
  const combinedPortfolioWealth = React.useMemo(
    () => calculateCombinedPortfolioWealth(investments, syncedFixedAssetsList, debts, systemTodayStr),
    [investments, syncedFixedAssetsList, debts, systemTodayStr]
  );
  const batchAssetDepreciation = React.useMemo(
    () => calculateAssetDepreciation(syncedFixedAssetsList, debts, systemTodayStr),
    [syncedFixedAssetsList, debts, systemTodayStr]
  );
  const fixedAssetModalRows = React.useMemo<FixedAssetModalRow[]>(() => {
    const depById = new Map<string, FixedAssetDepreciationResult>();
    batchAssetDepreciation.items.forEach((item) => {
      depById.set(item.assetId, item);
    });
    return syncedFixedAssetsList.map((asset) => {
      const valuation = calculateFixedAssetValuation(asset, debts, systemTodayStr);
      const depreciation = depById.get(asset.id);
      const lifecycle = calculateFixedAssetLifecycleMetrics(
        asset,
        valuation,
        depreciation,
        systemTodayStr
      );
      return {
        asset,
        valuation,
        depreciation,
        lifecycle,
      };
    });
  }, [syncedFixedAssetsList, debts, systemTodayStr, batchAssetDepreciation]);

  const totalInvestments = combinedPortfolioWealth.totalInvestmentValue;
  const totalFixedAssets = combinedPortfolioWealth.totalFixedAssetBookValue;
  const totalLiquidWithEmergency = totalLiquidAssets + totalEmergency;
  const loanDebtsOnly = React.useMemo(
    () => (debts || []).reduce((sum, d) => sum + Math.max(0, d.balance || 0), 0),
    [debts]
  );

  // Unified interconnected Net Worth
  const totalCurrentAssets = totalLiquidWithEmergency + totalInvestments + totalFixedAssets;
  const netWorth = totalCurrentAssets - totalDebts;

  // Calculate Financial Health Status based on Current Assets vs Total Debts
  let healthStatus: 'Sehat' | 'Waspada' | 'Kritis' = 'Sehat';
  let healthColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
  let healthDesc = 'Aset lancar Anda jauh melebihi utang Anda. Kondisi keuangan Anda prima dan sangat sehat!';
  let healthRatioText = 'Rasio Utang 0%';

  if (totalDebts > 0) {
    const debtToAssetRatio = totalCurrentAssets > 0 ? (totalDebts / totalCurrentAssets) * 100 : 100;
    healthRatioText = `Rasio Utang: ${debtToAssetRatio.toFixed(1)}%`;
    if (debtToAssetRatio <= 35) {
      healthStatus = 'Sehat';
      healthColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
      healthDesc = `Utang Anda berada di tingkat sangat aman (${debtToAssetRatio.toFixed(1)}% dari total aset lancar). Kondisi keuangan sehat.`;
    } else if (debtToAssetRatio <= 75) {
      healthStatus = 'Waspada';
      healthColor = 'bg-amber-50 text-amber-700 border-amber-200';
      healthDesc = `Utang Anda mencapai ${debtToAssetRatio.toFixed(1)}% dari total aset lancar. Harap berhati-hati dan prioritaskan pelunasan utang.`;
    } else {
      healthStatus = 'Kritis';
      healthColor = 'bg-rose-50 text-rose-700 border-rose-200';
      healthDesc = `Kondisi kritis! Utang Anda sangat tinggi (${debtToAssetRatio.toFixed(1)}% dari total aset lancar). Segera kurangi pengeluaran non-primer.`;
    }
  } else if (totalCurrentAssets === 0) {
    healthStatus = 'Waspada';
    healthColor = 'bg-amber-50 text-amber-700 border-amber-200';
    healthDesc = 'Belum ada aset terdaftar. Mulai isi rekening tabungan atau tabung dana darurat Anda.';
    healthRatioText = 'Rasio Utang 0%';
  }

  // 2. Calculate current month dynamically
  const activeMonthStr = `${actualYear}-${String(actualMonth).padStart(2, '0')}`;
  const monthlyTxs = React.useMemo(
    () => transactions.filter(tx => normalizeLedgerDateYYYYMMDD(tx.date).startsWith(activeMonthStr)),
    [transactions, activeMonthStr]
  );

  const monthlySummary = React.useMemo(
    () => calculateIncomeStatementSummary(monthlyTxs),
    [monthlyTxs]
  );

  const monthlyIncome = monthlySummary.operatingIncome;
  const monthlyExpense = monthlySummary.operatingExpense;
  const monthlySaving = monthlySummary.emergencyAdditions;
  const monthlyInvestment = monthlySummary.investmentPurchases;

  // Unified 6-month historical Net Worth trend + 3-month blended projection
  const netWorthTrendWithProjection = React.useMemo(() => {
    return calculateNetWorthTrendWithProjection(
      transactions,
      accounts,
      totalCurrentAssets,
      totalDebts,
      systemTodayStr
    );
  }, [transactions, accounts, totalCurrentAssets, totalDebts, systemTodayStr]);

  // Generate 30-day daily cash flow (inflow & outflow, excluding internal transfers & debt proceeds) trend
  const cashFlowTrend30Days = React.useMemo(() => {
    const dataPoints = [];
    const today = new Date(`${systemTodayStr}T00:00:00`);
    
    for (let i = 29; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(today.getDate() - i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const dateStr = `${y}-${m}-${day}`;
      
      const dayTxs = transactions.filter(tx => tx.date === dateStr);
      
      const inflow = dayTxs
        .filter(isOperatingIncome)
        .reduce((sum, tx) => sum + tx.amount, 0);
        
      const outflow = dayTxs
        .filter(
          (tx) =>
            !tx.isAdjustment &&
            !isInternalTransfer(tx) &&
            tx.type !== 'income' &&
            classifyTransaction(tx) !== 'debt_proceeds' &&
            !(tx.accountId && creditAccountIds.has(tx.accountId))
        )
        .reduce((sum, tx) => sum + Math.abs(Number(tx.amount) || 0), 0);
        
      let formattedDate = dateStr;
      try {
        formattedDate = d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short' });
      } catch (e) {
        // fallback
      }
      
      dataPoints.push({
        dateStr,
        date: formattedDate,
        Pemasukan: inflow,
        Pengeluaran: outflow,
      });
    }
    return dataPoints;
  }, [transactions, systemTodayStr, creditAccountIds]);

  // 3-Month Projection Logic based on average monthly income & expense
  const monthsProjection = 3;
  const avgMonthlyIncome = monthlyIncome;
  const avgMonthlyExpense = monthlyExpense;
  const baselineNetSavings = avgMonthlyIncome - avgMonthlyExpense;
  const projectedSurplus = baselineNetSavings * monthsProjection;
  
  const projectedAssets = Math.max(0, totalCurrentAssets + projectedSurplus);
  const projectedDebts = totalDebts;
  const projectedNetWorth = projectedAssets - projectedDebts;
  
  let projectedHealthStatus: 'Sehat' | 'Waspada' | 'Kritis' = 'Sehat';
  let projectedHealthColor = 'text-emerald-700 bg-emerald-50 border-emerald-200';
  let projectedHealthIconBg = 'bg-emerald-100 text-emerald-700';
  let projectedHealthDesc = '';
  let projectedRatioText = 'Rasio Utang: 0%';

  if (projectedDebts > 0) {
    const projectedRatio = projectedAssets > 0 ? (projectedDebts / projectedAssets) * 100 : 100;
    projectedRatioText = `Rasio Utang: ${projectedRatio.toFixed(1)}%`;
    if (projectedRatio <= 35) {
      projectedHealthStatus = 'Sehat';
      projectedHealthColor = 'text-emerald-700 bg-emerald-50 border-emerald-200';
      projectedHealthIconBg = 'bg-emerald-100 text-emerald-700';
      projectedHealthDesc = `Luar biasa! Dalam 3 bulan ke depan, keuangan Anda diproyeksikan tetap SEHAT dengan rasio utang ${projectedRatio.toFixed(1)}% dari total aset.`;
    } else if (projectedRatio <= 75) {
      projectedHealthStatus = 'Waspada';
      projectedHealthColor = 'text-amber-700 bg-amber-50 border-amber-200';
      projectedHealthIconBg = 'bg-amber-100 text-amber-700';
      projectedHealthDesc = `Waspada! Proyeksi rasio utang Anda meningkat menjadi ${projectedRatio.toFixed(1)}% dari aset lancar. Kurangi pengeluaran sekunder Anda.`;
    } else {
      projectedHealthStatus = 'Kritis';
      projectedHealthColor = 'text-rose-700 bg-rose-50 border-rose-200';
      projectedHealthIconBg = 'bg-rose-100 text-rose-700';
      projectedHealthDesc = `Sangat Kritis! Akumulasi spending berlebih berisiko memperburuk rasio utang hingga ${projectedRatio.toFixed(1)}%. Segera kurangi anggaran non-primer.`;
    }
  } else if (projectedAssets === 0) {
    projectedHealthStatus = 'Waspada';
    projectedHealthColor = 'text-amber-700 bg-amber-50 border-amber-200';
    projectedHealthIconBg = 'bg-amber-100 text-amber-700';
    projectedHealthDesc = 'Aset Anda diproyeksikan habis dalam 3 bulan jika tidak memulai kebiasaan menabung atau menambah pemasukan.';
  } else {
    projectedHealthDesc = 'Sempurna! Tanpa utang dan pertumbuhan dana lancar yang konsisten, posisi finansial Anda diproyeksikan sangat prima.';
  }

  // 3. Prepare Chart Data: Income vs Expense comparison
  const comparisonData = [
    {
      name: 'Uang Masuk / Keluar',
      Pemasukan: monthlyIncome,
      Pengeluaran: monthlyExpense,
      Tabungan: monthlySaving,
      Investasi: monthlyInvestment,
    },
  ];

  // 4. Expense Breakdown by Category for Pie Chart (Operating Expense Only)
  const expenseByCategory = monthlyTxs
    .filter(isOperatingExpense)
    .reduce((acc: { [key: string]: number }, tx) => {
      acc[tx.category] = (acc[tx.category] || 0) + tx.amount;
      return acc;
    }, {});

  const pieData = Object.keys(expenseByCategory).map(cat => ({
    name: cat,
    value: expenseByCategory[cat],
  }));

  const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#06b6d4'];

  // 5. Budget Status progress (exclude non-cash adjustments; use abs amounts)
  const budgetProgress = budgets.map(b => {
    const actual = monthlyTxs
      .filter(
        tx =>
          !tx.isAdjustment &&
          !isInternalTransfer(tx) &&
          classifyTransaction(tx) !== 'debt_proceeds' &&
          tx.type === b.type &&
          tx.category.toLowerCase() === b.category.toLowerCase()
      )
      .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0);
    const percentage = b.limit > 0 ? (actual / b.limit) * 100 : 0;
    return {
      ...b,
      actual,
      percentage: Math.min(percentage, 100),
      rawPercentage: percentage,
      isOver: actual > b.limit,
    };
  });

  // Automated budget monitoring (>90% limit exceeded alerts for expense budgets).
  const budgetAlerts = React.useMemo(() => {
    return budgetProgress.filter(b => b.type === 'expense' && b.limit > 0 && b.rawPercentage >= 90);
  }, [budgetProgress]);

  // Filter Rentang Waktu State ('this-week' | 'this-month' | 'last-3-months' | 'all')
  const [dashboardPeriod, setDashboardPeriod] = React.useState<'this-week' | 'this-month' | 'last-3-months' | 'all'>('this-month');

  // Filtered transactions according to dashboardPeriod
  const periodFilteredTxs = React.useMemo(() => {
    const todayEnd = new Date(actualYear, actualMonth - 1, actualDay, 23, 59, 59, 999);
    if (dashboardPeriod === 'this-week') {
      const sevenDaysAgo = new Date(actualYear, actualMonth - 1, actualDay - 7, 0, 0, 0, 0);
      return transactions.filter((tx) => {
        const d = parseLocalDate(tx.date);
        return d !== null && d >= sevenDaysAgo && d <= todayEnd;
      });
    }
    if (dashboardPeriod === 'this-month') {
      return monthlyTxs;
    }
    if (dashboardPeriod === 'last-3-months') {
      const ninetyDaysAgo = new Date(actualYear, actualMonth - 1, actualDay - 90, 0, 0, 0, 0);
      return transactions.filter((tx) => {
        const d = parseLocalDate(tx.date);
        return d !== null && d >= ninetyDaysAgo && d <= todayEnd;
      });
    }
    return transactions;
  }, [transactions, dashboardPeriod, monthlyTxs, actualYear, actualMonth, actualDay]);

  // Category Expense Breakdown for Donut Chart (Unified Operating Expense including KPR Interest & Sell Fees)
  const periodExpenseByCategory = React.useMemo(() => {
    return periodFilteredTxs.reduce((acc: { [key: string]: number }, tx) => {
      const detail = getOperatingExpenseDetail(tx);
      if (detail && detail.amount > 0) {
        acc[detail.category] = (acc[detail.category] || 0) + detail.amount;
      }
      return acc;
    }, {});
  }, [periodFilteredTxs]);

  const totalPeriodExpense = React.useMemo(() => {
    return Object.values(periodExpenseByCategory).reduce((a: number, b: number) => a + b, 0);
  }, [periodExpenseByCategory]);

  const periodPieData = React.useMemo(() => {
    return Object.keys(periodExpenseByCategory)
      .map(cat => {
        const val = periodExpenseByCategory[cat];
        const pct = totalPeriodExpense > 0 ? (val / totalPeriodExpense) * 100 : 0;
        return {
          name: cat,
          value: val,
          pct: pct.toFixed(1),
        };
      })
      .sort((a, b) => b.value - a.value);
  }, [periodExpenseByCategory, totalPeriodExpense]);

  // State untuk kalender harian arus kas
  const [calMonth, setCalMonth] = React.useState(actualMonth); // dynamic month
  const [calYear, setCalYear] = React.useState(actualYear); // dynamic year
  const [selectedDateStr, setSelectedDateStr] = React.useState<string | null>(systemTodayStr); // dynamic selected date

  // Cash flow forecast state.
  const [forecastIncomeAdjPct, setForecastIncomeAdjPct] = React.useState<number>(0);
  const [forecastExpenseAdjPct, setForecastExpenseAdjPct] = React.useState<number>(0);
  const [forecastIncludeUpcomingBills, setForecastIncludeUpcomingBills] = React.useState<boolean>(true);
  const [forecastChartView, setForecastChartView] = React.useState<'trend' | 'balance'>('trend');

  // Weekly 3 priorities local trigger state.
  const [analysisTriggerCount, setAnalysisTriggerCount] = React.useState(0);
  const [isRefreshingInsights, setIsRefreshingInsights] = React.useState(false);
  const [lastAnalyzedAt, setLastAnalyzedAt] = React.useState(() =>
    new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
  );

  const handleTriggerWawasanAi = React.useCallback(() => {
    setIsRefreshingInsights(true);
    window.setTimeout(() => {
      setAnalysisTriggerCount((c) => c + 1);
      setLastAnalyzedAt(
        new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
      );
      setIsRefreshingInsights(false);
      showToast({
        type: 'success',
        title: 'Wawasan AI Diperbarui',
        message: '3 prioritas keuangan mingguan telah dievaluasi ulang dari data transaksi terkini.',
      });
    }, 220);
  }, []);

  // Goal tracker state and handlers.
  const savingsGoalsSectionRef = React.useRef<HTMLDivElement>(null);
  const [showGoalModal, setShowGoalModal] = React.useState(false);
  const [goalEditingId, setGoalEditingId] = React.useState<string | null>(null);
  const [goalTitleInput, setGoalTitleInput] = React.useState('');
  const [goalTargetAmountInput, setGoalTargetAmountInput] = React.useState<number | ''>('');
  const [goalCurrentAmountInput, setGoalCurrentAmountInput] = React.useState<number | ''>('');
  const [goalTargetDateInput, setGoalTargetDateInput] = React.useState('');
  const [goalCategoryInput, setGoalCategoryInput] = React.useState('Liburan');
  const [goalNotesInput, setGoalNotesInput] = React.useState('');

  const [depositGoalItem, setDepositGoalItem] = React.useState<SavingsGoal | null>(null);
  const [depositAmountInput, setDepositAmountInput] = React.useState<number | ''>('');

  const handleOpenAddGoal = () => {
    setGoalEditingId(null);
    setGoalTitleInput('');
    setGoalTargetAmountInput('');
    setGoalCurrentAmountInput(0);
    setGoalTargetDateInput('2026-12-31');
    setGoalCategoryInput('Liburan');
    setGoalNotesInput('');
    setShowGoalModal(true);
  };

  const handleOpenEditGoal = (goal: SavingsGoal) => {
    setGoalEditingId(goal.id);
    setGoalTitleInput(goal.title);
    setGoalTargetAmountInput(goal.targetAmount);
    setGoalCurrentAmountInput(goal.currentAmount);
    setGoalTargetDateInput(goal.targetDate);
    setGoalCategoryInput(goal.category || 'Liburan');
    setGoalNotesInput(goal.notes || '');
    setShowGoalModal(true);
  };

  const handleSaveGoalModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!goalTitleInput || !goalTargetAmountInput || Number(goalTargetAmountInput) <= 0) return;

    if (goalEditingId && onUpdateSavingsGoal) {
      onUpdateSavingsGoal(goalEditingId, {
        title: goalTitleInput,
        targetAmount: Number(goalTargetAmountInput),
        currentAmount: Number(goalCurrentAmountInput) || 0,
        targetDate: goalTargetDateInput,
        category: goalCategoryInput,
        notes: goalNotesInput,
      });
    } else if (onAddSavingsGoal) {
      onAddSavingsGoal({
        title: goalTitleInput,
        targetAmount: Number(goalTargetAmountInput),
        currentAmount: Number(goalCurrentAmountInput) || 0,
        targetDate: goalTargetDateInput,
        category: goalCategoryInput,
        notes: goalNotesInput,
      });
    }
    setShowGoalModal(false);
  };

  const handleSaveDeposit = (e: React.FormEvent) => {
    e.preventDefault();
    if (depositGoalItem && depositAmountInput && Number(depositAmountInput) > 0 && onDepositSavingsGoal) {
      onDepositSavingsGoal(depositGoalItem.id, Number(depositAmountInput));
      setDepositGoalItem(null);
      setDepositAmountInput('');
    }
  };

  // Emergency fund vs configured profile target memo.
  const emergencyFundIdealMetrics = React.useMemo(() => {
    const stabilityMultiplier =
      emergencyConfig.jobStability === 'high'
        ? 3
        : emergencyConfig.jobStability === 'low'
        ? 9
        : 6;
    const dependentsBonus = Math.max(0, Number(emergencyConfig.dependents) || 0);
    const targetMonths = stabilityMultiplier + dependentsBonus;
    const stretchMonths = Math.max(12, targetMonths + 3);
    const configuredMonthly = Number(emergencyConfig.monthlyExpense) || 0;
    const monthlyExpenseBasis = configuredMonthly > 0 ? configuredMonthly : monthlyExpense;
    const idealTargetMin = monthlyExpenseBasis * targetMonths;
    const idealTargetMax = monthlyExpenseBasis * stretchMonths;
    const coverageMonths = monthlyExpenseBasis > 0 ? totalEmergency / monthlyExpenseBasis : 0;
    const pctMin = idealTargetMin > 0 ? Math.min(100, (totalEmergency / idealTargetMin) * 100) : 0;
    const shortfall = Math.max(0, idealTargetMin - totalEmergency);

    return {
      monthlyExpenseBasis,
      targetMonths,
      stretchMonths,
      usingConfiguredBasis: configuredMonthly > 0,
      idealTargetMin,
      idealTargetMax,
      coverageMonths,
      pctMin,
      shortfall,
      isTargetReached: idealTargetMin > 0 && totalEmergency >= idealTargetMin,
    };
  }, [emergencyConfig, monthlyExpense, totalEmergency]);

  // Canonical CFP financial health metrics.
  const cfpHealthMetrics = React.useMemo(
    () =>
      calculateCFPFinancialHealthRatios(
        transactions,
        accounts,
        debts,
        investments,
        emergencyTransactions,
        syncedFixedAssetsList
      ),
    [transactions, accounts, debts, investments, emergencyTransactions, syncedFixedAssetsList]
  );

  // Compact Budget Discipline Status (complements CFP ratios without duplicating a conflicting /100 score)
  const budgetDisciplineSummary = React.useMemo(() => {
    const expenseBudgets = budgetProgress.filter((b) => b.type === 'expense');
    const overBudgetCount = expenseBudgets.filter((b) => b.isOver).length;
    const totalBudgetsEvaluated = expenseBudgets.length;
    const label =
      totalBudgetsEvaluated === 0
        ? 'Belum ada limit pengeluaran'
        : overBudgetCount === 0
        ? `Semua ${totalBudgetsEvaluated} pos anggaran terkendali`
        : `${overBudgetCount}/${totalBudgetsEvaluated} pos anggaran melebihi limit`;
    return {
      overBudgetCount,
      totalBudgetsEvaluated,
      label,
      isHealthy: overBudgetCount === 0,
    };
  }, [budgetProgress]);

  const INDONESIAN_MONTHS = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];

  // Sistem pengingat jatuh tempo (visual notification) dalam 3 hari ke depan (atau overdue)
  const todayDay = actualDay; // Hari ini dinamis mengikuti sistem tanggal actualDay
  
  // Compute cross-month aware days until dueDay (clamped to month-end for short months like Feb 28/29)
  const computeDaysUntilMonthlyDueDay = (dueDay: number): number => {
    const clampedDay = Math.max(1, Math.min(31, Math.round(dueDay)));
    const todayMidnight = new Date(actualYear, actualMonth - 1, actualDay);
    const lastDayThisMonth = new Date(actualYear, actualMonth, 0).getDate();
    const thisMonthDue = new Date(actualYear, actualMonth - 1, Math.min(clampedDay, lastDayThisMonth));
    const diffThisMonth = Math.round(
      (thisMonthDue.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24)
    );
    if (diffThisMonth >= -5) return diffThisMonth;
    // Roll forward to next month when this month's due date passed >5 days ago (catches cross-month bills e.g. Mar 30 -> Apr 1)
    const nextMonthIdx = actualMonth; // 0-indexed next month
    const lastDayNextMonth = new Date(actualYear, nextMonthIdx + 1, 0).getDate();
    const nextMonthDue = new Date(actualYear, nextMonthIdx, Math.min(clampedDay, lastDayNextMonth));
    return Math.round(
      (nextMonthDue.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24)
    );
  };

  const upcomingPayments = [
    // 1. Dari Kartu Kredit dan PayLater (kecualikan yang sudah dibayar pada siklus ini, termasuk bayar lebih awal)
    ...creditCardAndPaylaterAccounts
      .filter(acc => {
        const bill = getAccountCreditBill(acc);
        if (bill <= 0 || acc.dueDay === undefined) return false;
        const cycleStatus = computeDebtCyclePaymentStatus(
          {
            id: `acc-debt-${acc.id}`,
            balance: bill,
            minPayment: Math.min(bill, Math.max(50000, Math.round(bill * 0.1))),
            dueDay: acc.dueDay,
            category: acc.type === 'paylater' ? 'PayLater / Fintech' : 'Kartu Kredit',
            isAccount: true,
          },
          transactions
        );
        return !cycleStatus.isPaidForCycle;
      })
      .map(acc => {
        const diff = computeDaysUntilMonthlyDueDay(acc.dueDay || 1);
        return {
          id: acc.id,
          name: acc.name,
          type: acc.type === 'credit-card' ? 'Kartu Kredit' : 'PayLater',
          amount: getAccountCreditBill(acc),
          dueDay: acc.dueDay || 0,
          daysLeft: diff,
        };
      }),
    // 2. Dari Cicilan Utang / Debts (kecualikan yang sudah dibayar pada siklus ini, termasuk bayar lebih awal)
    ...debts
      .filter(debt => {
        if (debt.balance <= 0 || debt.dueDay === undefined) return false;
        const cycleStatus = computeDebtCyclePaymentStatus(debt, transactions);
        return !cycleStatus.isPaidForCycle;
      })
      .map(debt => {
        const diff = computeDaysUntilMonthlyDueDay(debt.dueDay || 1);
        return {
          id: debt.id,
          name: debt.name,
          type: 'Cicilan Utang',
          amount: debt.minPayment > 0 ? Math.min(debt.minPayment, debt.balance) : debt.balance,
          dueDay: debt.dueDay || 0,
          daysLeft: diff,
        };
      })
  ].filter(p => p.daysLeft >= -5 && p.daysLeft <= 3) // Sesuai permintaan 3 hari ke depan, plus overdue maks 5 hari lalu agar tidak terlewat
   .sort((a, b) => a.daysLeft - b.daysLeft);

  // Kalkulasi data Kalender
  const firstDayIndex = new Date(calYear, calMonth - 1, 1).getDay(); // 0: Minggu, 1: Senin, ..., 6: Sabtu
  const daysInMonth = new Date(calYear, calMonth, 0).getDate();
  
  // Total nominal pada bulan kalender yang aktif
  const calMonthlyTxs = transactions.filter(tx => {
    const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
    return Boolean(normDate && normDate.startsWith(`${calYear}-${String(calMonth).padStart(2, '0')}`));
  });
  
  const calMonthlySummary = calculateIncomeStatementSummary(calMonthlyTxs);
  const calMonthlyIncome = calMonthlySummary.operatingIncome;
  const calMonthlyExpense = calMonthlySummary.operatingExpense;
  const calMonthlySaving = calMonthlySummary.emergencyAdditions;
  const calMonthlyInvestment = calMonthlySummary.investmentPurchases;

  const calMonthlyCashOutflow = calMonthlyTxs
    .filter(
      (tx) =>
        !tx.isAdjustment &&
        !isInternalTransfer(tx) &&
        tx.type !== 'income' &&
        classifyTransaction(tx) !== 'debt_proceeds' &&
        !(tx.accountId && creditAccountIds.has(tx.accountId))
    )
    .reduce((sum, tx) => sum + Math.abs(Number(tx.amount) || 0), 0);

  const calMonthlyOutflow = calMonthlyCashOutflow;
  const calMonthlyNetFlow = calMonthlyIncome - calMonthlyOutflow;

  const calendarCells: (number | null)[] = [];
  for (let i = 0; i < firstDayIndex; i++) {
    calendarCells.push(null);
  }
  for (let d = 1; d <= daysInMonth; d++) {
    calendarCells.push(d);
  }

  const CALENDAR_WEEKDAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

  const formatCompactIDR = (num: number) => {
    if (num === 0) return '';
    if (num >= 1000000) {
      const formatted = (num / 1000000).toFixed(num % 1000000 === 0 ? 0 : 1);
      return `${formatted}jt`;
    }
    if (num >= 1000) {
      return `${(num / 1000).toFixed(0)}rb`;
    }
    return `${num}`;
  };

  // Focus mode state and helpers.
  const [isFocusMode, setIsFocusMode] = React.useState(false);

  // Helper to format values considering Focus Mode
  const formatValue = (amount: number, isSensitive = true) => {
    if (isFocusMode && isSensitive) {
      return 'Rp ••••••';
    }
    return formatterIDR.format(amount);
  };

  const formatCompactValue = (num: number, isSensitive = true) => {
    if (isFocusMode && isSensitive) {
      return '•••••';
    }
    return formatCompactIDR(num);
  };

  // Weekly financial priorities memo.
  const weeklyPrioritiesResult = React.useMemo(() => {
    return calculateWeeklyFinancialPriorities({
      transactions,
      accounts,
      budgets,
      debts,
      investments,
      emergencyTransactions,
      systemTodayStr,
      emergencyConfig,
      formatCurrency: (amt) => formatValue(amt),
    });
  }, [
    transactions,
    accounts,
    budgets,
    debts,
    investments,
    emergencyTransactions,
    emergencyConfig,
    systemTodayStr,
    isFocusMode,
    analysisTriggerCount,
  ]);

  // Cash flow forecast computation memo.
  const cashFlowForecast = React.useMemo(() => {
    // 1. Calculate historical average monthly cash income & non-debt cash outflow using normalized dates
    const monthSet = new Set<string>();
    const monthlyMap: Record<string, { income: number; expense: number }> = {};
    let totalHistIncome = 0;
    let totalHistNonDebtCashOutflow = 0;

    transactions.forEach(tx => {
      if (!tx || tx.isAdjustment || isInternalTransfer(tx)) return;
      const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
      if (!normDate || normDate.length < 7) return;
      const monthKey = normDate.substring(0, 7);
      const nature = classifyTransaction(tx);
      if (nature === 'debt_proceeds') return;

      monthSet.add(monthKey);
      if (!monthlyMap[monthKey]) {
        monthlyMap[monthKey] = { income: 0, expense: 0 };
      }

      const absAmt = normalizeAbsAmount(tx.amount);
      if (isOperatingIncome(tx)) {
        totalHistIncome += absAmt;
        monthlyMap[monthKey].income += absAmt;
      } else if (tx.type !== 'income' && !(tx.accountId && creditAccountIds.has(tx.accountId))) {
        monthlyMap[monthKey].expense += absAmt;
        // Separate debt principal/KPR repayments when user enables scheduled monthly debt obligations below
        if (nature !== 'debt_principal_pay') {
          totalHistNonDebtCashOutflow += absAmt;
        }
      }
    });

    const historyMonthsCount = Math.max(1, monthSet.size);

    const avgMonthlyIncomeHist = totalHistIncome > 0 ? (totalHistIncome / historyMonthsCount) : (monthlyIncome || 0);
    const avgMonthlyExpenseHist =
      totalHistNonDebtCashOutflow > 0 ? (totalHistNonDebtCashOutflow / historyMonthsCount) : (monthlyExpense || 0);

    // Apply user adjustment percentage
    const forecastIncomeNextMonth = Math.max(0, avgMonthlyIncomeHist * (1 + forecastIncomeAdjPct / 100));
    const forecastExpenseBase = avgMonthlyExpenseHist * (1 + forecastExpenseAdjPct / 100);

    // Full monthly scheduled debt service + credit bills (no duplicate counting with historical debt_principal_pay)
    const upcomingBillsTotal = forecastIncludeUpcomingBills
      ? calculateMonthlyDebtService(accounts, debts)
      : 0;

    const forecastExpenseNextMonth = Math.max(0, forecastExpenseBase + upcomingBillsTotal);

    // Current liquid cash & bank
    const currentLiquidCash = totalLiquidAssets;

    // Remaining days in current month (0 pada hari terakhir bulan, bukan dipaksa 1)
    const daysInCurrentMonth = new Date(actualYear, actualMonth, 0).getDate();
    const remainingDaysInCurrentMonth = Math.max(0, daysInCurrentMonth - actualDay);

    const dailyAvgExpenseThisMonth =
      monthlyExpense > 0
        ? monthlyExpense / Math.max(1, actualDay)
        : avgMonthlyExpenseHist / Math.max(1, daysInCurrentMonth);
    const projectedRemainingExpenseThisMonth = dailyAvgExpenseThisMonth * remainingDaysInCurrentMonth;

    // Expected ending liquid balance for CURRENT & NEXT month (do not clamp deficits to 0!)
    const projectedEndOfCurrentMonthBalance = currentLiquidCash - projectedRemainingExpenseThisMonth;
    const forecastNextMonthNetCashFlow = forecastIncomeNextMonth - forecastExpenseNextMonth;
    const projectedEndOfNextMonthBalance = projectedEndOfCurrentMonthBalance + forecastNextMonthNetCashFlow;

    // Next Month Label & Name
    const nextMonthIndex = (actualMonth % 12);
    const nextMonthYear = actualMonth === 12 ? actualYear + 1 : actualYear;
    const nextMonthLabel = `${INDONESIAN_MONTHS[nextMonthIndex]} ${nextMonthYear}`;

    // Safe daily spending limit after deducting projected next-month outflows & debt service
    const daysInNextMonth = new Date(nextMonthYear, nextMonthIndex + 1, 0).getDate();
    const safeDailySpendingNextMonth = forecastIncomeNextMonth > 0
      ? Math.max(0, (forecastIncomeNextMonth - forecastExpenseNextMonth) / daysInNextMonth)
      : 0;

    // Per-account ending balance estimation
    const accountEstimations = liquidAccounts.map(acc => {
      const share = totalLiquidAssets > 0 ? (acc.currentBalance / totalLiquidAssets) : (1 / Math.max(1, liquidAccounts.length));
      const projectedChange = forecastNextMonthNetCashFlow * share;
      const projectedEndingBalance = acc.currentBalance + projectedChange;

      return {
        id: acc.id,
        name: acc.name,
        type: acc.type,
        currentBalance: acc.currentBalance,
        projectedEndingBalance,
        estimatedChange: projectedChange,
      };
    });

    // Chart data points - 1. Cash Balance Trajectory
    const forecastTrajectoryChartData = [
      {
        stage: 'Hari Ini (Kas & Bank)',
        Saldo: currentLiquidCash,
      },
      {
        stage: `Akhir ${INDONESIAN_MONTHS[actualMonth - 1]} (Est.)`,
        Saldo: projectedEndOfCurrentMonthBalance,
      },
      {
        stage: `Akhir ${nextMonthLabel} (Est.)`,
        Saldo: projectedEndOfNextMonthBalance,
      }
    ];

    const sortedMonthKeys = Object.keys(monthlyMap).sort();
    const recentMonthKeys = sortedMonthKeys.slice(-3); // Last 3 months of history

    const historicalAndForecastTrendData = recentMonthKeys.map(key => {
      const [yStr, mStr] = key.split('-');
      const mIdx = Math.max(0, parseInt(mStr, 10) - 1);
      const label = `${INDONESIAN_MONTHS[mIdx]} ${yStr}`;
      const inc = monthlyMap[key].income;
      const exp = monthlyMap[key].expense;
      return {
        bulan: label,
        Pemasukan: inc,
        Pengeluaran: exp,
        'Net Kas': inc - exp,
        isForecast: false,
      };
    });

    // Append next month forecast point
    historicalAndForecastTrendData.push({
      bulan: `${nextMonthLabel} (Prediksi)`,
      Pemasukan: Math.round(forecastIncomeNextMonth),
      Pengeluaran: Math.round(forecastExpenseNextMonth),
      'Net Kas': Math.round(forecastNextMonthNetCashFlow),
      isForecast: true,
    });

    // Status Indicator
    let forecastStatus: 'Surplus' | 'Waspada' | 'Defisit' = 'Surplus';
    let forecastStatusBg = 'bg-emerald-50 text-emerald-800 border-emerald-200';
    let forecastStatusBadge = 'bg-emerald-600 text-white';
    let forecastStatusMsg = `Sangat Baik! Arus kas bulan mendatang diproyeksikan SURPLUS sebesar ${formatterIDR.format(forecastNextMonthNetCashFlow)}. Saldo kas Anda berpotensi tumbuh.`;

    if (forecastNextMonthNetCashFlow < 0) {
      if (Math.abs(forecastNextMonthNetCashFlow) > (currentLiquidCash * 0.4)) {
        forecastStatus = 'Defisit';
        forecastStatusBg = 'bg-rose-50 text-rose-800 border-rose-200';
        forecastStatusBadge = 'bg-rose-600 text-white';
        forecastStatusMsg = `Peringatan Defisit! Pengeluaran bulan mendatang diproyeksikan melebihi pemasukan sebesar ${formatterIDR.format(Math.abs(forecastNextMonthNetCashFlow))}. Saldo akun terancam tergerus signifikan!`;
      } else {
        forecastStatus = 'Waspada';
        forecastStatusBg = 'bg-amber-50 text-amber-800 border-amber-200';
        forecastStatusBadge = 'bg-amber-600 text-white';
        forecastStatusMsg = `Waspada Arus Kas Negatif! Diproyeksikan defisit sebesar ${formatterIDR.format(Math.abs(forecastNextMonthNetCashFlow))}. Kurangi transaksi non-primer untuk menjaga kecukupan saldo.`;
      }
    }

    return {
      avgMonthlyIncomeHist,
      avgMonthlyExpenseHist,
      forecastIncomeNextMonth,
      forecastExpenseNextMonth,
      forecastNextMonthNetCashFlow,
      currentLiquidCash,
      projectedEndOfCurrentMonthBalance,
      projectedEndOfNextMonthBalance,
      nextMonthLabel,
      safeDailySpendingNextMonth,
      accountEstimations,
      forecastTrajectoryChartData,
      historicalAndForecastTrendData,
      forecastStatus,
      forecastStatusBg,
      forecastStatusBadge,
      forecastStatusMsg,
      upcomingBillsTotal,
      historyMonthsCount,
    };
  }, [
    transactions,
    totalLiquidAssets,
    liquidAccounts,
    monthlyIncome,
    monthlyExpense,
    monthlySaving,
    upcomingPayments,
    actualYear,
    actualMonth,
    actualDay,
    forecastIncomeAdjPct,
    forecastExpenseAdjPct,
    forecastIncludeUpcomingBills,
    INDONESIAN_MONTHS,
    formatterIDR,
  ]);

  // Calculate debts due in less than 3 days
  const urgentDueDebts = React.useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const list: Array<{
      id: string;
      name: string;
      balance: number;
      minPayment: number;
      dueText: string;
      daysRemaining: number;
    }> = [];

    const combinedDebts = [
      ...debts.map(d => ({ ...d, isAccount: false })),
      ...creditCardAndPaylaterAccounts.map(a => {
        const bill = getAccountCreditBill(a);
        return {
          id: a.id,
          name: a.name,
          balance: bill,
          minPayment: a.minPayment || bill * 0.1,
          dueDay: a.dueDay,
          dueDate: undefined,
          isAccount: true,
        };
      })
    ];

    combinedDebts.forEach(d => {
      if (d.balance <= 0) return;
      let daysRemaining: number | null = null;
      let dueText = '';

      if (d.dueDate) {
        const due = parseLocalDate(d.dueDate);
        if (due) {
          due.setHours(0, 0, 0, 0);
          daysRemaining = Math.ceil((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
          if (daysRemaining < 0) dueText = `Terlewat ${Math.abs(daysRemaining)} hari`;
          else if (daysRemaining === 0) dueText = `HARI INI JATUH TEMPO!`;
          else dueText = `${daysRemaining} hari lagi`;
        }
      } else if (d.dueDay && d.dueDay >= 1 && d.dueDay <= 31) {
        const currentYear = today.getFullYear();
        const currentMonth = today.getMonth();
        const currentDay = today.getDate();

        let targetDate = new Date(currentYear, currentMonth, d.dueDay);
        if (d.dueDay < currentDay) {
          targetDate = new Date(currentYear, currentMonth + 1, d.dueDay);
        }
        targetDate.setHours(0, 0, 0, 0);

        daysRemaining = Math.ceil((targetDate.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
        if (daysRemaining === 0) dueText = `HARI INI (Tgl ${d.dueDay})`;
        else dueText = `${daysRemaining} hari lagi (Tgl ${d.dueDay})`;
      }

      if (daysRemaining !== null && daysRemaining <= 3) {
        list.push({
          id: d.id,
          name: d.name,
          balance: d.balance,
          minPayment: d.minPayment,
          dueText,
          daysRemaining,
        });
      }
    });

    return list.sort((a, b) => a.daysRemaining - b.daysRemaining);
  }, [debts, creditCardAndPaylaterAccounts]);

  const unifiedPriorityActions = React.useMemo(
    () =>
      buildDashboardPriorityActions({
        upcomingPayments: upcomingPayments.map((p) => ({
          id: p.id,
          name: p.name,
          type: p.type,
          amount: p.amount,
          daysLeft: p.daysLeft,
        })),
        budgetAlerts: budgetAlerts.map((b) => ({
          category: b.category,
          limit: b.limit,
          spent: b.actual,
          percentage: Math.round(b.rawPercentage),
        })),
        velocityAlerts:
          hasUndismissed7dAlerts && sevenDayVelocityResult
            ? sevenDayVelocityResult.alerts.map((a) => ({
                category: a.category,
                recent7dCount: a.recent7dTxCount,
                historicalWeeklyAvgCount: a.prior21dWeeklyAvgSpikeDays,
                recent7dTotalAmount: a.recent7dSpend,
                frequencyMultiplier: a.frequencyMultiplier,
              }))
            : [],
        spendingAnomalies:
          hasUndismissedAnomalies && anomalyDetection
            ? anomalyDetection.anomalies.map((a) => ({
                category: a.category,
                currentMonthAmount: a.currentMonthAmount,
                historicalAverage: a.threeMonthAvgAmount,
                deviationPercent: a.increasePct,
              }))
            : [],
        formatAmount: (val) => formatValue(val),
      }),
    [
      upcomingPayments,
      budgetAlerts,
      hasUndismissed7dAlerts,
      sevenDayVelocityResult,
      hasUndismissedAnomalies,
      anomalyDetection,
      formatValue,
    ]
  );

  const handleExecutePriorityAction = React.useCallback(
    (action: DashboardPriorityAction) => {
      if (action.kind === 'velocity_7d' && onOpenSmartCleanup && sevenDayVelocityResult) {
        onOpenSmartCleanup({
          category: action.category,
          startDate: sevenDayVelocityResult.windowStartDate,
          endDate: sevenDayVelocityResult.windowEndDate,
        });
        return;
      }
      if (action.kind === 'spending_anomaly' && onOpenSmartCleanup) {
        onOpenSmartCleanup(action.category ? { category: action.category } : undefined);
        return;
      }
      onQuickAction(action.targetTab);
    },
    [onOpenSmartCleanup, sevenDayVelocityResult, onQuickAction]
  );

  const handleDismissPriorityGroup = React.useCallback(
    (group: 'velocity_7d' | 'spending_anomaly') => {
      if (group === 'velocity_7d') {
        onDismiss7dAlerts?.();
      } else {
        onDismissAnomalies?.();
      }
    },
    [onDismiss7dAlerts, onDismissAnomalies]
  );

  const subTabSkeleton = (
    <div role="status" aria-label="Memuat bagian ringkasan" className="space-y-4">
      <div className="h-56 rounded-xl bg-white border border-slate-200" />
      <div className="h-44 rounded-xl bg-white border border-slate-200" />
    </div>
  );

  return (
    <motion.div variants={containerVariants} initial="hidden" animate="show" className="space-y-6">
      {/* Top Header Bar with Title, Time Range Filter, and Focus Mode Toggle */}
      <motion.div variants={cardVariants} className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200 bg-white p-4 sm:p-4.5 rounded-xl shadow-xs border">
        <div>
          <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Wallet className="h-5 w-5 text-blue-600 shrink-0" aria-hidden="true" />
            Ringkasan Keuangan
          </h2>
          <p className="text-xs text-slate-500 font-medium">
            Pantau saldo bersih, pengeluaran, anggaran, dan target tabungan Anda.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full lg:w-auto">
          {/* Kontrol Filter Rentang Waktu */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200 shadow-2xs overflow-x-auto max-w-full scrollbar-none">
            <span className="text-xs font-extrabold uppercase text-slate-500 px-2 tracking-wider flex items-center gap-1 shrink-0">
              <Calendar className="h-3.5 w-3.5 text-blue-600" /> Filter:
            </span>
            {[
              { id: 'this-week', label: 'Minggu Ini' },
              { id: 'this-month', label: 'Bulan Ini' },
              { id: 'last-3-months', label: '3 Bulan' },
              { id: 'all', label: 'Semua' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setDashboardPeriod(p.id as any)}
                className={`px-2.5 sm:px-3 py-1.5 text-xs font-extrabold rounded-lg transition cursor-pointer shrink-0 whitespace-nowrap ${
                  dashboardPeriod === p.id
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Focus Mode Toggle */}
          <button
            type="button"
            onClick={() => setIsFocusMode(!isFocusMode)}
            className={`flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold transition-all duration-200 cursor-pointer shadow-xs border shrink-0 ${
              isFocusMode 
                ? 'bg-slate-800 border-slate-900 text-white hover:bg-slate-900' 
                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
            }`}
          >
            {isFocusMode ? (
              <>
                <EyeOff className="h-3.5 w-3.5 text-blue-400" />
                <span>Mode Fokus: Aktif</span>
              </>
            ) : (
              <>
                <Eye className="h-3.5 w-3.5 text-slate-500" />
                <span>Mode Fokus: Nonaktif</span>
              </>
            )}
          </button>
        </div>
      </motion.div>

      {/* PANEL RINGKASAN UTAMA TERPADU: SNAPSHOT KEUANGAN & NERACA BERSIH REAL-TIME */}
      <NeracaKekayaanBersih
        netWorth={netWorth}
        totalCurrentAssets={totalCurrentAssets}
        totalDebts={totalDebts}
        totalLiquidAssets={totalLiquidAssets}
        totalEmergency={totalEmergency}
        totalLiquidWithEmergency={totalLiquidWithEmergency}
        totalInvestments={totalInvestments}
        totalInvestmentGain={combinedPortfolioWealth.totalInvestmentGain}
        totalFixedAssets={totalFixedAssets}
        totalFixedAssetBasis={combinedPortfolioWealth.totalFixedAssetBasis}
        totalFixedAssetNetChange={combinedPortfolioWealth.totalFixedAssetNetChange}
        loanDebtsOnly={loanDebtsOnly}
        totalCreditCardBills={totalCreditCardBills}
        liquidAccounts={liquidAccounts}
        creditCardAndPaylaterAccounts={creditCardAndPaylaterAccounts}
        investments={investments}
        fixedAssetRows={fixedAssetModalRows}
        debts={debts}
        batchAssetDepreciation={batchAssetDepreciation}
        healthStatus={healthStatus}
        healthColor={healthColor}
        healthRatioText={healthRatioText}
        asOfDate={`${actualDay} ${INDONESIAN_MONTHS[actualMonth - 1]} ${actualYear}`}
        isFocusMode={isFocusMode}
        uiMode={uiMode}
        formatValue={formatValue}
        onSyncFixedAssetDepreciation={onSyncFixedAssetDepreciation}
        onSyncAllFixedAssetDepreciations={onSyncAllFixedAssetDepreciations}
        onQuickAction={onQuickAction}
      />

      {/* RINGKASAN LAJU ANGGARAN HARIAN (SAFE-TO-SPEND TODAY) */}
      {currentMonthBudgetPacing.totalBudgetLimit > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-2 flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-slate-900">
                Batas Belanja Aman Hari Ini
              </span>
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                  currentMonthBudgetPacing.pacingStatus === 'overbudget' ||
                  currentMonthBudgetPacing.pacingStatus === 'overpace'
                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                    : currentMonthBudgetPacing.pacingStatus === 'caution'
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                }`}
              >
                {currentMonthBudgetPacing.pacingStatus === 'overbudget'
                  ? 'Melebihi Anggaran'
                  : currentMonthBudgetPacing.pacingStatus === 'overpace'
                    ? 'Laju Terlalu Cepat'
                    : currentMonthBudgetPacing.pacingStatus === 'caution'
                      ? 'Waspada'
                      : 'Tepat Jalur'}
              </span>
              <span className="text-xs text-slate-500 font-mono tabular-nums">
                Hari ke-{currentMonthBudgetPacing.daysElapsed}/{currentMonthBudgetPacing.daysInMonth} · Sisa {currentMonthBudgetPacing.daysRemaining} hr
              </span>
            </div>

            <div className="relative pt-1">
              <div className="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    currentMonthBudgetPacing.pacingStatus === 'overbudget' ||
                    currentMonthBudgetPacing.pacingStatus === 'overpace'
                      ? 'bg-rose-600'
                      : currentMonthBudgetPacing.pacingStatus === 'caution'
                        ? 'bg-amber-500'
                        : 'bg-emerald-600'
                  }`}
                  style={{ width: `${Math.min(100, Math.max(0, currentMonthBudgetPacing.spentPct))}%` }}
                />
              </div>
              <div
                aria-hidden="true"
                className="absolute top-0 bottom-0 w-0.5 bg-slate-900"
                style={{ left: `${Math.min(98, Math.max(2, currentMonthBudgetPacing.monthProgressPct))}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 font-mono tabular-nums">
              <span>
                Terpakai {Math.round(currentMonthBudgetPacing.spentPct)}% ({formatValue(currentMonthBudgetPacing.totalSpent)} / {formatValue(currentMonthBudgetPacing.totalBudgetLimit)})
              </span>
              <span>·</span>
              <span>Burn-rate {currentMonthBudgetPacing.burnRateRatio.toFixed(2)}x</span>
              {currentMonthRebalanceCount > 0 && (
                <>
                  <span>·</span>
                  <span className="font-sans font-semibold text-blue-700">
                    {currentMonthRebalanceCount} saran geser amplop siap dipakai
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between lg:justify-end gap-4 shrink-0 border-t lg:border-t-0 border-slate-100 pt-3 lg:pt-0">
            <div className="lg:text-right">
              <span className="text-xs text-slate-500 block">Jatah aman / hari</span>
              <span
                className={`text-lg sm:text-xl font-extrabold font-mono tabular-nums ${
                  currentMonthBudgetPacing.pacingStatus === 'overbudget' ||
                  currentMonthBudgetPacing.pacingStatus === 'overpace'
                    ? 'text-rose-700'
                    : currentMonthBudgetPacing.pacingStatus === 'caution'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                }`}
              >
                {formatValue(Math.round(currentMonthBudgetPacing.safeToSpendToday))}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onQuickAction('budget')}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{currentMonthRebalanceCount > 0 ? 'Geser Amplop' : 'Cek Anggaran'}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {/* PUSAT AKSI PRIORITAS TERPADU (TAGIHAN, ANGGARAN >=90%, LONJAKAN 7 HARI & ANOMALI) */}
      <DashboardPriorityQueue
        actions={unifiedPriorityActions}
        onExecuteAction={handleExecutePriorityAction}
        onDismissGroup={handleDismissPriorityGroup}
      />

      {/* NAVIGASI SUB-TAB DASHBOARD (3 FOKUS UTAMA AGAR RINGKAS & CEPAT DI MOBILE) */}
      <div className="bg-white p-1.5 rounded-xl border border-slate-200 flex items-center gap-1 overflow-x-auto">
        {([
          { id: 'overview', label: 'Fokus Minggu Ini', icon: Wallet },
          { id: 'trends', label: 'Tren & Arus Kas', icon: TrendingUp },
          { id: 'health', label: `Kesehatan & Target (${Math.round(cfpHealthMetrics.healthScore)}/100)`, icon: Activity },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          const isActive = dashboardSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDashboardSubTab(tab.id)}
              className={`flex-1 min-w-fit min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Sub-tab 1: Fokus Minggu Ini (Ringkas, Bebas Duplikasi & Cepat di Mobile) */}
      {dashboardSubTab === 'overview' && (
        <div className="space-y-6">
          {onQuickAction && (
            <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-slate-900">Aksi Cepat Harian</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Catat transaksi harian, bayar cicilan, atau pantau anggaran dalam satu klik.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onQuickAction('transactions')}
                  className="min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-600 text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  + Catat Transaksi
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAction('debt')}
                  className="min-h-[40px] px-3 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cicilan &amp; KPR
                </button>
                <button
                  type="button"
                  onClick={() => onQuickAction('budget')}
                  className="min-h-[40px] px-3 py-2 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-300 text-slate-800 text-xs font-semibold transition-colors cursor-pointer"
                >
                  Cek Anggaran
                </button>
              </div>
            </div>
          )}

          <WawasanAI
            result={weeklyPrioritiesResult}
            lastAnalyzedAt={lastAnalyzedAt}
            isRefreshing={isRefreshingInsights}
            isFocusMode={isFocusMode}
            onTriggerAnalysis={handleTriggerWawasanAi}
            onQuickAction={onQuickAction}
            formatValue={formatValue}
          />
        </div>
      )}

      {/* Sub-tab 2: Tren & Arus Kas (Grafik Berat Dimuat Bertahap Saat Dibuka) */}
      {dashboardSubTab === 'trends' && (
        <Suspense fallback={subTabSkeleton}>
          <div className="space-y-6">
            {/* Riwayat Kekayaan Bersih 6/12 Bulan, Rincian Bulanan & Snapshot Valuasi */}
            <NetWorthHistoryPanel
              transactions={transactions}
              accounts={accounts}
              currentAssets={totalCurrentAssets}
              currentDebts={totalDebts}
              currentNetWorth={netWorth}
              snapshots={netWorthSnapshots}
              systemTodayStr={systemTodayStr}
              isFocusMode={isFocusMode}
              formatValue={formatValue}
              formatCompactValue={formatCompactValue}
              onCaptureSnapshot={() => onCaptureNetWorthSnapshot?.()}
              onDeleteSnapshot={onDeleteNetWorthSnapshot}
              onOpenBatchPriceUpdater={onOpenBatchPriceUpdater}
              activeInvestmentCount={getActivePortfolioAssets(investments).length}
            />

            {/* Tren Kekayaan Bersih 6 Bulan + Proyeksi 3 Bulan */}
            <TrendNetWorthChart
              trendResult={netWorthTrendWithProjection}
              currentNetWorth={netWorth}
              isFocusMode={isFocusMode}
              formatValue={formatValue}
              formatCompactValue={formatCompactValue}
            />

          {/* Grafik Tren Saldo Kas & Bank 6 Bulan Terakhir */}
          <CashBankTrend6MonthsCard
            accounts={accounts}
            transactions={transactions}
            systemTodayStr={systemTodayStr}
            isFocusMode={isFocusMode}
            formatValue={formatValue}
            formatCompactValue={formatCompactValue}
            onOpenAccountsTab={() => onQuickAction('accounts')}
          />

          {/* Tren Pengeluaran Bulanan vs Anggaran (6 Bulan) */}
          <SpendingTrendsSection
            transactions={transactions}
            budgets={budgets}
            isFocusMode={isFocusMode}
            formatValue={formatValue}
            formatCompactValue={formatCompactValue}
            onOpenBudgetTab={() => onQuickAction('budget')}
            onOpenTransactionsTab={() => onQuickAction('transactions')}
          />

          {/* Distribusi Kategori Pengeluaran (1 Grafik Terpadu: Donut / Batang) */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="text-sm font-extrabold text-slate-800 uppercase tracking-wider">
                  Distribusi Pengeluaran per Kategori
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Periode:{' '}
                  {dashboardPeriod === 'this-week' && 'Minggu Ini'}
                  {dashboardPeriod === 'this-month' && 'Bulan Ini'}
                  {dashboardPeriod === 'last-3-months' && '3 Bulan Terakhir'}
                  {dashboardPeriod === 'all' && 'Semua Waktu'}
                  {' · '}Total: <span className="font-mono tabular-nums font-bold text-slate-800">{formatValue(totalPeriodExpense)}</span>
                </p>
              </div>
              <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start sm:self-center">
                <button
                  type="button"
                  onClick={() => setCategoryChartMode('pie')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    categoryChartMode === 'pie'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Proporsi (Donut)
                </button>
                <button
                  type="button"
                  onClick={() => setCategoryChartMode('bar')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    categoryChartMode === 'bar'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Nominal (Batang)
                </button>
              </div>
            </div>

            {periodPieData.length === 0 ? (
              <div className="h-56 flex flex-col items-center justify-center text-slate-400 text-xs space-y-2.5 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                <p className="font-medium">Belum ada data pengeluaran untuk periode ini.</p>
                <button
                  type="button"
                  onClick={() => onQuickAction('transactions')}
                  className="text-xs bg-slate-900 text-white px-3.5 py-2 rounded-xl hover:bg-slate-800 font-bold transition cursor-pointer"
                >
                  + Catat Transaksi
                </button>
              </div>
            ) : categoryChartMode === 'pie' ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-5 h-60 relative flex items-center justify-center">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={periodPieData}
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={84}
                        paddingAngle={3}
                        dataKey="value"
                      >
                        {periodPieData.map((_, index) => (
                          <Cell key={`unified-pie-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip
                        formatter={(value, name) => [
                          isFocusMode ? 'Rp ••••••' : formatterIDR.format(Number(value)),
                          name,
                        ]}
                        contentStyle={{ backgroundColor: '#0f172a', borderRadius: '10px', border: 'none', color: '#fff', fontSize: '11px' }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                    <span className="text-xs font-bold uppercase text-slate-400 tracking-wider">Total</span>
                    <span className="text-xs font-black text-slate-900 font-mono tabular-nums">
                      {formatCompactValue(totalPeriodExpense)}
                    </span>
                  </div>
                </div>
                <div className="lg:col-span-7 space-y-2 max-h-60 overflow-y-auto pr-1 divide-y divide-slate-100">
                  {periodPieData.map((item, index) => (
                    <div key={item.name} className="flex items-center justify-between pt-2 first:pt-0 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: COLORS[index % COLORS.length] }}
                        />
                        <span className="text-slate-700 font-semibold truncate">{item.name}</span>
                      </div>
                      <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                        <span className="text-xs font-bold text-slate-500">{item.pct}%</span>
                        <span className="text-slate-900 font-bold">{formatValue(item.value)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={periodPieData} margin={{ top: 10, right: 12, left: -12, bottom: 10 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                      <XAxis
                        dataKey="name"
                        tick={{ fill: '#64748b', fontSize: 10 }}
                        axisLine={{ stroke: '#e2e8f0' }}
                        tickLine={false}
                      />
                      <YAxis
                        domain={[0, (dataMax: number) => (dataMax <= 0 ? 1000000 : Math.ceil(dataMax * 1.15))]}
                        tickFormatter={(val) => formatCompactValue(val)}
                        tick={{ fill: '#64748b', fontSize: 10 }}
                        axisLine={{ stroke: '#e2e8f0' }}
                        tickLine={false}
                      />
                      <Tooltip
                        content={({ active, payload }) => {
                          if (!active || !payload || !payload.length) return null;
                          const data = payload[0].payload;
                          const budget = budgets.find((b) => b.category.toLowerCase() === data.name.toLowerCase());
                          const pct = budget && budget.limit > 0 ? (data.value / budget.limit) * 100 : 0;
                          return (
                            <div className="bg-slate-900 text-white p-3 rounded-xl border border-slate-700 text-xs space-y-1">
                              <p className="font-bold text-slate-200">{data.name}</p>
                              <div className="flex justify-between gap-4 font-mono tabular-nums">
                                <span className="text-slate-400">Realisasi:</span>
                                <span className="font-bold">{formatValue(data.value)} ({data.pct}%)</span>
                              </div>
                              {budget && (
                                <div className="flex justify-between gap-4 font-mono tabular-nums border-t border-slate-700 pt-1">
                                  <span className="text-slate-400">Anggaran:</span>
                                  <span className={pct >= 100 ? 'text-rose-400 font-bold' : pct >= 80 ? 'text-amber-400 font-bold' : 'text-emerald-400 font-bold'}>
                                    {formatValue(budget.limit)} ({pct.toFixed(0)}%)
                                  </span>
                                </div>
                              )}
                            </div>
                          );
                        }}
                      />
                      <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                        {periodPieData.map((entry, index) => {
                          const budget = budgets.find((b) => b.category.toLowerCase() === entry.name.toLowerCase());
                          const pct = budget && budget.limit > 0 ? (entry.value / budget.limit) * 100 : 0;
                          let barColor = COLORS[index % COLORS.length];
                          if (budget) {
                            if (pct >= 100) barColor = '#f43f5e';
                            else if (pct >= 80) barColor = '#f59e0b';
                          }
                          return <Cell key={`unified-bar-${index}`} fill={barColor} />;
                        })}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500 font-medium">
                  <span>Merah = Melebihi anggaran (≥100%) · Kuning = Mendekati batas (≥80%)</span>
                  <button
                    type="button"
                    onClick={() => onQuickAction('budget')}
                    className="text-blue-600 hover:text-blue-700 font-bold cursor-pointer whitespace-nowrap"
                  >
                    Kelola Anggaran →
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Prediksi Arus Kas & Estimasi Saldo Akhir Bulan Mendatang */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 space-y-5">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
              <div className="flex items-start gap-3">
                <div className="p-2.5 bg-blue-50 text-blue-600 rounded-xl border border-blue-100 shrink-0">
                  <TrendingUp className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900 tracking-tight uppercase">
                    Prediksi Arus Kas & Estimasi Saldo ({cashFlowForecast.nextMonthLabel})
                  </h2>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    Berdasarkan {cashFlowForecast.historyMonthsCount} bulan riwayat transaksi · Batas belanja harian aman:{' '}
                    <strong className="font-mono tabular-nums text-slate-800">{formatValue(cashFlowForecast.safeDailySpendingNextMonth)}/hari</strong>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 bg-slate-50 p-2.5 rounded-xl border border-slate-200 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-bold text-slate-600 text-xs">Masuk:</span>
                  <input
                    type="number"
                    value={forecastIncomeAdjPct}
                    onChange={(e) => setForecastIncomeAdjPct(Number(e.target.value) || 0)}
                    className="w-14 px-1.5 py-1 bg-white border border-slate-200 rounded-lg font-mono font-bold text-slate-800 text-xs text-center focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                  <span className="font-mono text-slate-400 text-xs">%</span>
                </div>
                <div className="flex items-center gap-1.5 border-l border-slate-200 pl-3">
                  <span className="font-bold text-slate-600 text-xs">Keluar:</span>
                  <input
                    type="number"
                    value={forecastExpenseAdjPct}
                    onChange={(e) => setForecastExpenseAdjPct(Number(e.target.value) || 0)}
                    className="w-14 px-1.5 py-1 bg-white border border-slate-200 rounded-lg font-mono font-bold text-slate-800 text-xs text-center focus:ring-2 focus:ring-blue-500 focus:outline-none"
                  />
                  <span className="font-mono text-slate-400 text-xs">%</span>
                </div>
                <label className="flex items-center gap-1.5 border-l border-slate-200 pl-3 cursor-pointer font-bold text-slate-600 text-xs">
                  <input
                    type="checkbox"
                    checked={forecastIncludeUpcomingBills}
                    onChange={(e) => setForecastIncludeUpcomingBills(e.target.checked)}
                    className="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5 cursor-pointer"
                  />
                  <span>Tagihan ({formatCompactValue(cashFlowForecast.upcomingBillsTotal)})</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wide block">Kas & Bank Saat Ini</span>
                <p className="text-base font-black text-slate-900 font-mono tabular-nums">{formatValue(cashFlowForecast.currentLiquidCash)}</p>
              </div>
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wide block">Estimasi Akhir Bulan Ini</span>
                <p className="text-base font-black text-blue-700 font-mono tabular-nums">{formatValue(cashFlowForecast.projectedEndOfCurrentMonthBalance)}</p>
              </div>
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wide block">Estimasi Akhir {cashFlowForecast.nextMonthLabel}</span>
                <p className="text-base font-black text-emerald-700 font-mono tabular-nums">{formatValue(cashFlowForecast.projectedEndOfNextMonthBalance)}</p>
              </div>
              <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-1">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wide block">Net Arus Kas {cashFlowForecast.nextMonthLabel}</span>
                <p className={`text-base font-black font-mono tabular-nums ${cashFlowForecast.forecastNextMonthNetCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {cashFlowForecast.forecastNextMonthNetCashFlow >= 0 ? '+' : ''}{formatValue(cashFlowForecast.forecastNextMonthNetCashFlow)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                  <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">Grafik Proyeksi</h4>
                  <div className="flex items-center gap-1 bg-slate-200/80 p-0.5 rounded-lg text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setForecastChartView('trend')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${forecastChartView === 'trend' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}
                    >
                      Arus Kas
                    </button>
                    <button
                      type="button"
                      onClick={() => setForecastChartView('balance')}
                      className={`px-2.5 py-1 rounded-md transition cursor-pointer ${forecastChartView === 'balance' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'}`}
                    >
                      Trajektori Saldo
                    </button>
                  </div>
                </div>
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    {forecastChartView === 'trend' ? (
                      <LineChart data={cashFlowForecast.historicalAndForecastTrendData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="bulan" tick={{ fontSize: 10, fill: '#64748b' }} />
                        <YAxis tickFormatter={(val) => formatCompactValue(val)} tick={{ fontSize: 10, fill: '#64748b' }} domain={['auto', 'auto']} />
                        <Tooltip
                          formatter={(val, name) => [formatValue(Number(val)), name]}
                          contentStyle={{ background: '#0f172a', color: '#fff', borderRadius: '10px', fontSize: '11px', border: 'none' }}
                        />
                        <Legend wrapperStyle={{ fontSize: '10px', paddingTop: '4px' }} />
                        <Line type="monotone" dataKey="Pemasukan" stroke="#10b981" strokeWidth={2.5} dot={{ r: 3.5 }} />
                        <Line type="monotone" dataKey="Pengeluaran" stroke="#f43f5e" strokeWidth={2.5} dot={{ r: 3.5 }} />
                        <Line type="monotone" dataKey="Net Kas" stroke="#3b82f6" strokeWidth={2.5} dot={{ r: 4, fill: '#ffffff', strokeWidth: 2 }} />
                      </LineChart>
                    ) : (
                      <LineChart data={cashFlowForecast.forecastTrajectoryChartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                        <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="#e2e8f0" />
                        <XAxis dataKey="stage" tick={{ fontSize: 10, fill: '#64748b' }} />
                        <YAxis tickFormatter={(val) => formatCompactValue(val)} tick={{ fontSize: 10, fill: '#64748b' }} domain={['auto', 'auto']} />
                        <Tooltip
                          formatter={(val) => [formatValue(Number(val)), 'Estimasi Saldo']}
                          contentStyle={{ background: '#0f172a', color: '#fff', borderRadius: '10px', fontSize: '11px', border: 'none' }}
                        />
                        <Line type="monotone" dataKey="Saldo" stroke="#2563eb" strokeWidth={2.5} dot={{ r: 4, strokeWidth: 2, fill: '#ffffff' }} />
                      </LineChart>
                    )}
                  </ResponsiveContainer>
                </div>
              </div>

              <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                <div className="flex justify-between items-center border-b border-slate-200 pb-2.5">
                  <h4 className="font-bold text-slate-800 text-xs uppercase tracking-wider">
                    Estimasi Saldo Per Rekening ({cashFlowForecast.nextMonthLabel})
                  </h4>
                  <span className="text-xs font-semibold text-slate-500">
                    {cashFlowForecast.accountEstimations.length} Rekening
                  </span>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {cashFlowForecast.accountEstimations.map((acc) => (
                    <div key={acc.id} className="p-3 bg-white rounded-xl border border-slate-200 flex justify-between items-center text-xs">
                      <div className="min-w-0">
                        <span className="font-bold text-slate-800 block truncate">{acc.name}</span>
                        <span className="text-xs text-slate-400 font-semibold uppercase">{acc.type}</span>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <span className="font-bold text-slate-900 block">{formatValue(acc.projectedEndingBalance)}</span>
                        <span className={`text-xs font-bold block ${acc.estimatedChange >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                          {acc.estimatedChange >= 0 ? '+' : ''}{formatValue(acc.estimatedChange)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
        </Suspense>
      )}

      {/* Sub-tab 3: Kesehatan & Target */}
      {dashboardSubTab === 'health' && (
        <Suspense fallback={subTabSkeleton}>
        <div className="space-y-6">
          {/* Evaluasi Kesehatan Keuangan Terpadu (Single Source of Truth CFP + Status Disiplin Anggaran) */}
          <div className="space-y-4">
            <DashboardFinancialHealthPanel
              transactions={transactions}
              accounts={accounts}
              debts={debts}
              investments={investments}
              emergencyTransactions={emergencyTransactions}
              fixedAssets={syncedFixedAssetsList}
              isFocusMode={isFocusMode}
              onOpenReports={() => navigateToReport('financial-ratios')}
              onAddTransaction={() => onQuickAction('transactions')}
            />
            <div className="bg-white px-5 py-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2.5">
                <Target className={`h-4 w-4 shrink-0 ${budgetDisciplineSummary.isHealthy ? 'text-emerald-700' : 'text-amber-700'}`} />
                <span className="font-bold text-slate-800">Disiplin Anggaran Bulan Ini:</span>
                <span className={`font-semibold ${budgetDisciplineSummary.isHealthy ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {budgetDisciplineSummary.label}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onQuickAction('budget')}
                className="inline-flex items-center gap-1 font-bold text-blue-600 hover:text-blue-800 transition cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <span>Kelola Batas Anggaran</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Pencapaian Tabungan & Anggaran */}
          <SavingsAchievementCard
            budgets={budgets}
            transactions={transactions}
            savingsGoals={savingsGoals}
            activeMonthStr={activeMonthStr}
            activeMonthLabel={`${INDONESIAN_MONTHS[actualMonth - 1]} ${actualYear}`}
            formatValue={formatValue}
            onOpenBudgetTab={() => onQuickAction('budget')}
            onOpenAddGoal={handleOpenAddGoal}
            onScrollToGoals={() => {
              savingsGoalsSectionRef.current?.scrollIntoView({
                behavior: 'smooth',
                block: 'start',
              });
            }}
          />

          {/* Pemeriksaan Kesehatan Otomatis (Scanner Kategori, Akun Nonaktif & Dana Darurat) */}
          <DashboardHealthScannerCard
            transactions={transactions}
            accounts={accounts}
            emergencyConfig={emergencyConfig}
            emergencyTransactions={emergencyTransactions}
            isFocusMode={isFocusMode}
            onQuickAction={onQuickAction}
          />

          {/* TARGET TABUNGAN & INDIKATOR DANA DARURAT (2 KOLOM BERSIH) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        
        <div
          ref={savingsGoalsSectionRef}
          className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4 animate-fadeIn transition-all duration-300 hover:border-emerald-300 flex flex-col justify-between"
        >
          <div className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-emerald-50 text-emerald-700 rounded-xl">
                  <Target className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 text-xs uppercase tracking-wider">
                    Target Tabungan
                  </h3>
                  <p className="text-xs text-slate-600 font-medium">Progres visual kedekatan menuju target nominal impian Anda</p>
                </div>
              </div>
              <button
                onClick={handleOpenAddGoal}
                className="px-3 py-1.5 max-sm:min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-xl transition flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>Tambah Target</span>
              </button>
            </div>

            {savingsGoals.length > 0 && (() => {
              const totalGoalTarget = savingsGoals.reduce((sum, g) => sum + (g.targetAmount || 0), 0);
              const totalGoalSaved = savingsGoals.reduce((sum, g) => sum + (g.currentAmount || 0), 0);
              const overallGoalPct = totalGoalTarget > 0 ? Math.min(100, (totalGoalSaved / totalGoalTarget) * 100) : 0;
              const completedCount = savingsGoals.filter(g => g.targetAmount > 0 && g.currentAmount >= g.targetAmount).length;

              return (
                <div className="p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-xl space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-emerald-900">
                      Akumulasi Seluruh Target ({completedCount}/{savingsGoals.length} Tercapai)
                    </span>
                    <span className="font-mono font-black text-emerald-700">
                      {overallGoalPct.toFixed(1)}%
                    </span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label="Total progres seluruh target tabungan"
                    aria-valuenow={Math.round(overallGoalPct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    className="w-full h-2.5 bg-white/80 rounded-full overflow-hidden border border-emerald-200/60"
                  >
                    <div
                      className="h-full rounded-full bg-emerald-700 transition-all duration-700 ease-out"
                      style={{ width: `${overallGoalPct}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                    <span>Terkumpul: <strong className="font-mono text-emerald-700">{formatValue(totalGoalSaved)}</strong></span>
                    <span>Total Target: <strong className="font-mono text-slate-800">{formatValue(totalGoalTarget)}</strong></span>
                  </div>
                </div>
              );
            })()}
          </div>

          {savingsGoals.length === 0 ? (
            <div className="text-center py-10 border border-dashed border-slate-200 rounded-xl space-y-2.5 bg-slate-50/50">
              <PiggyBank className="h-10 w-10 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-600 font-medium">Belum ada target tabungan yang dikonfigurasi.</p>
              <button
                onClick={handleOpenAddGoal}
                className="text-xs text-emerald-700 font-bold hover:underline cursor-pointer max-sm:min-h-[44px]"
              >
                + Buat Target Tabungan Pertama
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 max-h-[460px] overflow-y-auto pr-1">
              {savingsGoals.map((goal) => {
                const rawPct = goal.targetAmount > 0 ? (goal.currentAmount / goal.targetAmount) * 100 : 0;
                const pct = Math.min(100, Math.max(0, rawPct));
                const remaining = Math.max(0, goal.targetAmount - goal.currentAmount);

                // Calculate days left
                let daysLeft = 0;
                if (goal.targetDate) {
                  const targetDt = parseLocalDate(goal.targetDate);
                  if (targetDt) {
                    const diffTime = targetDt.getTime() - new Date().getTime();
                    daysLeft = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
                  }
                }

                const proximityMeta = pct >= 100
                  ? {
                      label: 'Target Terpenuhi',
                      badgeClass: 'bg-emerald-100 text-emerald-800',
                      barClass: 'bg-emerald-700',
                      pctTextClass: 'text-emerald-700',
                    }
                  : pct >= 75
                  ? {
                      label: 'Hampir Tercapai',
                      badgeClass: 'bg-blue-100 text-blue-800',
                      barClass: 'bg-blue-600',
                      pctTextClass: 'text-blue-700',
                    }
                  : pct >= 40
                  ? {
                      label: 'Berjalan Baik',
                      badgeClass: 'bg-blue-50 text-blue-800',
                      barClass: 'bg-blue-600',
                      pctTextClass: 'text-blue-700',
                    }
                  : {
                      label: 'Tahap Awal',
                      badgeClass: 'bg-amber-100 text-amber-800',
                      barClass: 'bg-amber-600',
                      pctTextClass: 'text-amber-700',
                    };

                return (
                  <div key={goal.id} className="p-4 bg-slate-50/90 rounded-xl border border-slate-200/80 space-y-3 hover:bg-slate-100/80 transition flex flex-col justify-between">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-md">
                            {goal.category || 'Tabungan'}
                          </span>
                          <span className={`px-2 py-0.5 text-xs font-bold rounded-md ${proximityMeta.badgeClass}`}>
                            {proximityMeta.label}
                          </span>
                          {goal.targetDate && (
                            <span className={`text-xs font-bold flex items-center gap-1 ${
                              daysLeft < 0 ? 'text-rose-700' : daysLeft <= 30 ? 'text-amber-700' : 'text-slate-600'
                            }`}>
                              <Clock className="h-3 w-3" />
                              {daysLeft < 0 ? 'Lewat Batas' : `Sisa ${daysLeft} Hr`}
                            </span>
                          )}
                        </div>
                        <h4 className="font-extrabold text-slate-800 text-xs mt-1.5 leading-snug truncate">{goal.title}</h4>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => {
                            setDepositGoalItem(goal);
                            setDepositAmountInput('');
                          }}
                          className="px-2.5 py-1.5 max-sm:min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                          title="Setor Tabungan"
                        >
                          + Setor
                        </button>
                        <button
                          onClick={() => handleOpenEditGoal(goal)}
                          className="p-1.5 max-sm:min-h-[44px] max-sm:min-w-[44px] flex items-center justify-center text-slate-500 hover:text-blue-600 rounded transition cursor-pointer"
                          title="Edit Target"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        {onDeleteSavingsGoal && (
                          <button
                            onClick={() => onDeleteSavingsGoal(goal.id)}
                            className="p-1.5 max-sm:min-h-[44px] max-sm:min-w-[44px] flex items-center justify-center text-slate-500 hover:text-rose-700 rounded transition cursor-pointer"
                            title="Hapus Target"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between items-baseline text-xs">
                        <span className="font-bold text-slate-600">
                          Terkumpul: <strong className="text-emerald-700 font-mono">{formatValue(goal.currentAmount)}</strong>
                        </span>
                        <span className="font-bold text-slate-600">
                          Target: <strong className="text-slate-800 font-mono">{formatValue(goal.targetAmount)}</strong>
                        </span>
                      </div>

                      <div className="relative">
                        <div
                          role="progressbar"
                          aria-label={`Progres ${goal.title}`}
                          aria-valuenow={Math.round(pct)}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          className="w-full bg-slate-200 h-3 rounded-full overflow-hidden relative"
                        >
                          <div
                            className={`h-full rounded-full transition-all duration-700 ease-out ${proximityMeta.barClass}`}
                            style={{ width: `${pct}%` }}
                          />
                          <div className="absolute inset-y-0 left-1/4 w-px bg-white/40 pointer-events-none" />
                          <div className="absolute inset-y-0 left-1/2 w-px bg-white/40 pointer-events-none" />
                          <div className="absolute inset-y-0 left-3/4 w-px bg-white/40 pointer-events-none" />
                        </div>
                      </div>

                      <div className="flex justify-between items-center text-xs font-bold">
                        <span className={`font-mono font-black ${proximityMeta.pctTextClass}`}>
                          {pct.toFixed(1)}% dari target
                        </span>
                        <span className="text-slate-600">
                          {pct >= 100
                            ? 'Target Nominal Tercapai!'
                            : `Kurang ${formatValue(remaining)} (${(100 - pct).toFixed(1)}%)`}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4 animate-fadeIn transition-all duration-300 hover:border-amber-300 flex flex-col justify-between">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2.5 bg-amber-50 text-amber-700 rounded-xl">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-black text-slate-800 text-xs uppercase tracking-wider">
                    Progres Dana Darurat
                  </h3>
                  <p className="text-xs text-slate-600 font-medium">
                    Target Profil Anda: {emergencyFundIdealMetrics.targetMonths} Bulan ({emergencyFundIdealMetrics.usingConfiguredBasis ? 'Basis Profil Dana Darurat' : 'Basis Pengeluaran Bulan Ini'})
                  </p>
                </div>
              </div>
              <span className={`px-2.5 py-1 rounded-md text-xs font-bold ${
                emergencyFundIdealMetrics.monthlyExpenseBasis <= 0
                  ? 'bg-slate-100 text-slate-700'
                  : emergencyFundIdealMetrics.isTargetReached
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-amber-100 text-amber-800'
              }`}>
                {emergencyFundIdealMetrics.monthlyExpenseBasis <= 0
                  ? 'Target Belum Diatur'
                  : `${emergencyFundIdealMetrics.usingConfiguredBasis ? '' : 'Estimasi · '}${emergencyFundIdealMetrics.coverageMonths.toFixed(1)} Bln Terpenuhi`}
              </span>
            </div>

            <div className="space-y-2 bg-slate-50/80 p-3.5 rounded-xl border border-slate-200">
              <div className="flex justify-between items-baseline text-xs font-bold">
                <span className="text-slate-700">Saldo Darurat: <strong className="text-slate-900 font-mono">{formatValue(totalEmergency)}</strong></span>
                <span className="text-slate-600 text-xs">
                  Target {emergencyFundIdealMetrics.targetMonths} Bln: <strong className="text-slate-800 font-mono">{formatValue(emergencyFundIdealMetrics.idealTargetMin)}</strong>
                </span>
              </div>

              <div className="w-full bg-slate-200 h-3 rounded-full overflow-hidden border border-slate-200/60">
                <div
                  className={`h-full rounded-full transition-all duration-500 ${
                    emergencyFundIdealMetrics.isTargetReached
                      ? 'bg-emerald-700'
                      : 'bg-amber-600'
                  }`}
                  style={{ width: `${emergencyFundIdealMetrics.pctMin}%` }}
                />
              </div>

              <div className="flex justify-between items-center text-xs font-semibold text-slate-600">
                <span>Progres: {emergencyFundIdealMetrics.pctMin.toFixed(1)}% dari Target {emergencyFundIdealMetrics.targetMonths} Bulan</span>
                <span>Cadangan Ekstra ({emergencyFundIdealMetrics.stretchMonths} Bln): {formatValue(emergencyFundIdealMetrics.idealTargetMax)}</span>
              </div>
            </div>

            <div className={`p-3.5 rounded-xl border text-xs leading-relaxed font-medium ${
              emergencyFundIdealMetrics.isTargetReached
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}>
              {emergencyFundIdealMetrics.monthlyExpenseBasis <= 0 ? (
                <><strong>Lengkapi Profil Dana Darurat:</strong> Atur estimasi pengeluaran bulanan di menu <strong>Dana Darurat</strong> atau catat transaksi pengeluaran bulan ini agar target dana darurat dihitung otomatis.</>
              ) : emergencyFundIdealMetrics.isTargetReached ? (
                <><strong>Sangat Aman:</strong> Saldo Dana Darurat Anda telah mencukupi <strong>{emergencyFundIdealMetrics.coverageMonths.toFixed(1)} bulan</strong> biaya hidup (memenuhi target profil {emergencyFundIdealMetrics.targetMonths} bulan). Pertahankan bantalan dana ini untuk perlindungan masa depan.</>
              ) : (
                <><strong>Saran Finansial:</strong> Dana Darurat Anda baru mencakup <strong>{emergencyFundIdealMetrics.coverageMonths.toFixed(1)} bulan</strong> pengeluaran (target profil Anda {emergencyFundIdealMetrics.targetMonths} bulan). Disarankan menambah sekitar <strong>{formatValue(emergencyFundIdealMetrics.shortfall)}</strong> lagi agar posisi keuangan Anda terlindungi.</>
              )}
            </div>
          </div>
        </div>

          </div>
        </div>
        </Suspense>
      )}

      {dashboardSubTab === 'trends' && (
      <div id="cashflow-calendar-section" className="bg-white p-6 rounded-xl border border-slate-200 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <Calendar className="h-5 w-5 text-blue-600" />
              <h3 className="font-black text-slate-800 text-sm uppercase tracking-wider">Kalender Arus Kas Harian</h3>
            </div>
            <p className="text-xs text-slate-600 mt-1 font-medium">
              Pilih tanggal untuk melihat rincian pemasukan dan pengeluaran harian secara rinci.
            </p>
          </div>
          
          {/* Kontrol Kalender */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => {
                setCalMonth(prev => {
                  if (prev === 1) {
                    setCalYear(y => y - 1);
                    return 12;
                  }
                  return prev - 1;
                });
              }}
              className="p-1.5 hover:bg-slate-100 rounded-lg border border-slate-200 transition text-slate-600 cursor-pointer"
              title="Bulan Sebelumnya"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            
            <span className="text-xs font-black text-slate-800 bg-slate-50 border border-slate-200 px-4 py-1.5 rounded-lg font-mono min-w-[140px] text-center">
              {INDONESIAN_MONTHS[calMonth - 1]} {calYear}
            </span>
            
            <button
              onClick={() => {
                setCalMonth(prev => {
                  if (prev === 12) {
                    setCalYear(y => y + 1);
                    return 1;
                  }
                  return prev + 1;
                });
              }}
              className="p-1.5 hover:bg-slate-100 rounded-lg border border-slate-200 transition text-slate-600 cursor-pointer"
              title="Bulan Berikutnya"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            <button
              onClick={() => {
                setCalMonth(actualMonth);
                setCalYear(actualYear);
                setSelectedDateStr(systemTodayStr);
              }}
              className="text-xs font-bold bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white px-3 py-1.5 rounded-lg border border-blue-100 transition cursor-pointer"
              title="Kembali ke Hari Ini"
            >
              Hari Ini ({actualDay} {INDONESIAN_MONTHS[actualMonth - 1]})
            </button>
          </div>
        </div>

        {/* Ringkasan Arus Kas Kalender */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-100">
          <div className="flex items-center space-x-3 bg-white p-3 rounded-lg border border-slate-200/60 shadow-xs">
            <div className="p-2 bg-emerald-50 text-emerald-700 rounded-lg">
              <TrendingUp className="h-4 w-4" />
            </div>
            <div>
              <span className="text-xs uppercase tracking-wider text-slate-400 font-extrabold block">Pemasukan Bulan Ini</span>
              <span className="text-sm font-bold text-emerald-700 font-mono">{formatValue(calMonthlyIncome)}</span>
            </div>
          </div>

          <div className="flex items-center space-x-3 bg-white p-3 rounded-lg border border-slate-200/60 shadow-xs">
            <div className="p-2 bg-rose-50 text-rose-600 rounded-lg">
              <TrendingDown className="h-4 w-4" />
            </div>
            <div>
              <span className="text-xs uppercase tracking-wider text-slate-400 font-extrabold block">Pengeluaran Bulan Ini</span>
              <span className="text-sm font-bold text-rose-500 font-mono">{formatValue(calMonthlyOutflow)}</span>
            </div>
          </div>

          <div className="flex items-center space-x-3 bg-white p-3 rounded-lg border border-slate-200/60 shadow-xs">
            <div className="p-2 bg-blue-50 text-blue-600 rounded-lg">
              <Wallet className="h-4 w-4" />
            </div>
            <div>
              <span className="text-xs uppercase tracking-wider text-slate-400 font-extrabold block">Aliran Bersih (Net)</span>
              <span className={`text-sm font-bold font-mono ${calMonthlyNetFlow >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                {isFocusMode ? 'Rp ••••••' : (calMonthlyNetFlow >= 0 ? '+' : '') + formatterIDR.format(calMonthlyNetFlow)}
              </span>
            </div>
          </div>
        </div>

        {/* Grid Kalender */}
        <div className="overflow-x-auto">
          <div className="min-w-[700px] space-y-2">
            {/* Nama Hari */}
            <div className="grid grid-cols-7 gap-2 text-center text-xs font-black text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-2">
              {CALENDAR_WEEKDAYS.map(day => (
                <div key={day} className={day === 'Minggu' ? 'text-rose-500 font-black' : 'text-slate-500 font-bold'}>
                  {day}
                </div>
              ))}
            </div>

            {/* Sel Hari */}
            <div className="grid grid-cols-7 gap-2">
              {calendarCells.map((day, idx) => {
                if (day === null) {
                  return <div key={`empty-${idx}`} className="bg-slate-50/30 rounded-lg border border-slate-100/50 min-h-[72px]" />;
                }

                // Ambil data transaksi harian (dinormalisasi bebas UTC & sinkron 100% dengan header kalender)
                const dateString = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const dayTxs = transactions.filter(t => normalizeLedgerDateYYYYMMDD(t.date) === dateString);
                const daySummary = calculateIncomeStatementSummary(dayTxs);
                const income = daySummary.operatingIncome;
                const outflow = dayTxs
                  .filter(
                    (tx) =>
                      !tx.isAdjustment &&
                      !isInternalTransfer(tx) &&
                      tx.type !== 'income' &&
                      classifyTransaction(tx) !== 'debt_proceeds' &&
                      !(tx.accountId && creditAccountIds.has(tx.accountId))
                  )
                  .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0);

                const isSelected = selectedDateStr === dateString;
                const isTodaySimulated = dateString === systemTodayStr;

                return (
                  <button
                    key={`day-${day}`}
                    type="button"
                    onClick={() => setSelectedDateStr(dateString)}
                    className={`min-h-[72px] p-2 flex flex-col justify-between rounded-xl border text-left transition-all duration-200 cursor-pointer relative ${
                      isSelected
                        ? 'bg-blue-50/70 border-blue-500 ring-2 ring-blue-500/20 shadow-sm'
                        : isTodaySimulated
                        ? 'bg-amber-50/40 border-amber-400 ring-2 ring-amber-400/20 shadow-xs'
                        : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
                    }`}
                  >
                    <div className="flex justify-between items-center w-full">
                      <span className={`text-xs font-bold ${
                        isTodaySimulated 
                          ? 'bg-amber-500 text-white w-5 h-5 rounded-full flex items-center justify-center font-mono text-xs font-black' 
                          : isSelected 
                          ? 'text-blue-700 font-mono font-black' 
                          : 'text-slate-600 font-mono font-bold'
                      }`}>
                        {day}
                      </span>
                      {dayTxs.length > 0 && (
                        <span className="w-1.5 h-1.5 bg-blue-600 rounded-full absolute top-2.5 right-2.5" />
                      )}
                      {isTodaySimulated && !isSelected && (
                        <span className="text-xs font-bold text-amber-700 uppercase font-mono">KINI</span>
                      )}
                    </div>

                    <div className="space-y-0.5 mt-1.5 w-full">
                      {income > 0 && (
                        <div className="text-xs font-extrabold text-emerald-700 leading-none truncate font-mono">
                          +{formatCompactValue(income)}
                        </div>
                      )}
                      {outflow > 0 && (
                        <div className="text-xs font-extrabold text-rose-500 leading-none truncate font-mono">
                          -{formatCompactValue(outflow)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Panel Detail Transaksi Harian di Bawah Kalender */}
        <div className="bg-slate-50 rounded-xl p-4 border border-slate-150/80">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/70 pb-3 mb-3">
            <div className="flex items-center gap-2 text-slate-800">
              <Info className="h-4 w-4 text-blue-500" />
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 font-black">
                Daftar Transaksi: {selectedDateStr ? (() => {
                  try {
                    const d = parseLocalDate(selectedDateStr);
                    if (!d) return selectedDateStr;
                    const options: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' };
                    return d.toLocaleDateString('id-ID', options);
                  } catch (e) {
                    return selectedDateStr;
                  }
                })() : 'Silakan pilih tanggal pada kalender'}
              </h4>
            </div>
            {selectedDateStr === systemTodayStr && (
              <span className="text-xs bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full font-bold">
                Hari Ini
              </span>
            )}
          </div>

          {/* List Transaksi */}
          {(() => {
            const dayTxs = transactions.filter(t => normalizeLedgerDateYYYYMMDD(t.date) === selectedDateStr);
            if (dayTxs.length === 0) {
              return (
                <div className="text-center py-8 text-slate-400 text-xs font-bold">
                  Tidak ada transaksi tercatat pada tanggal ini.
                  <button
                    type="button"
                    onClick={() => onQuickAction('transactions')}
                    className="ml-1.5 text-blue-600 hover:underline font-bold"
                  >
                    + Catat Transaksi Baru
                  </button>
                </div>
              );
            }

            return (
              <div className="space-y-2 max-h-[250px] overflow-y-auto pr-1">
                {dayTxs.map(tx => {
                  const accountName = tx.isAdjustment
                    ? uiMode === 'advanced'
                      ? 'Jurnal Penyesuaian (Non-Kas)'
                      : 'Penyesuaian Nilai Aset'
                    : (accounts.find(a => a.id === tx.accountId)?.name || 'Akun Tidak Dikenal');
                  
                  let typeBadgeColor = 'bg-rose-50 text-rose-600 border-rose-100';
                  let icon = <ArrowDownRight className="h-3.5 w-3.5 text-rose-500" />;
                  let typeLabel = 'Pengeluaran';
                  
                  if (tx.type === 'income') {
                    typeBadgeColor = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                    icon = <ArrowUpRight className="h-3.5 w-3.5 text-emerald-700" />;
                    typeLabel = 'Pemasukan';
                  } else if (tx.type === 'saving') {
                    typeBadgeColor = 'bg-blue-50 text-blue-700 border-blue-200';
                    icon = <PiggyBank className="h-3.5 w-3.5 text-blue-600" />;
                    typeLabel = 'Tabungan';
                  } else if (tx.type === 'investment') {
                    typeBadgeColor = 'bg-blue-50 text-blue-700 border-blue-200';
                    icon = <TrendingUp className="h-3.5 w-3.5 text-blue-600" />;
                    typeLabel = 'Investasi';
                  }

                  const matchedAcc = accounts.find((a) => a.id === tx.accountId);
                  return (
                    <div key={tx.id} className="bg-white p-3 rounded-xl border border-slate-200/70 shadow-2xs hover:border-slate-300 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center space-x-3">
                        <CategoryIconBadge
                          categoryName={tx.category}
                          transactionType={tx.type}
                          categories={masterCategories}
                          coaList={coaList}
                          size="sm"
                        />
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-bold text-slate-800 text-xs">{tx.category}</span>
                            <span className="text-xs text-slate-300 font-semibold">•</span>
                            <span className="inline-flex items-center gap-1 text-xs text-slate-600 font-semibold">
                              {matchedAcc && <AccountBrandBadge account={matchedAcc} size="xs" />}
                              <span>{accountName}</span>
                            </span>
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5 truncate max-w-[280px]" title={tx.description}>
                            {tx.description || <span className="italic text-slate-300">Tidak ada deskripsi</span>}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100">
                        <span className="text-xs uppercase tracking-wider font-extrabold text-slate-400 sm:hidden">
                          {typeLabel}
                        </span>
                        <span className={`text-xs font-mono tabular-nums font-black ${
                          tx.type === 'income' ? 'text-emerald-700' : 'text-slate-800'
                        }`}>
                          {tx.type === 'income' ? '+' : '-'}{formatValue(tx.amount)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      </div>
      )}

      {showGoalModal && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-lg border border-slate-200 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-800 text-sm uppercase tracking-wider flex items-center gap-2">
                <Target className="h-4 w-4 text-emerald-700" />
                {goalEditingId ? 'Edit Target Tabungan' : 'Tambah Target Tabungan Baru'}
              </h3>
              <button
                onClick={() => setShowGoalModal(false)}
                className="p-1.5 max-sm:min-h-[44px] max-sm:min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGoalModal} className="space-y-4">
              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Judul / Impian Target</label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: DP Rumah, Liburan Bali, Gadget Baru"
                  value={goalTitleInput}
                  onChange={(e) => setGoalTitleInput(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">Target Nominal (Rp)</label>
                  <FormattedNumberInput
                    required
                    placeholder="Contoh: 15.000.000"
                    value={goalTargetAmountInput}
                    onChange={(_, numVal) => setGoalTargetAmountInput(numVal)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">Saldo Terkumpul Awal (Rp)</label>
                  <FormattedNumberInput
                    placeholder="0"
                    value={goalCurrentAmountInput}
                    onChange={(_, numVal) => setGoalCurrentAmountInput(numVal)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">Kategori Impian</label>
                  <select
                    value={goalCategoryInput}
                    onChange={(e) => setGoalCategoryInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                  >
                    {(savingsGoalCategories.length > 0
                      ? savingsGoalCategories
                      : DEFAULT_MASTER_REFERENCE_CATALOG.savingsGoalCategories
                    ).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                    {goalCategoryInput &&
                      !(
                        savingsGoalCategories.length > 0
                          ? savingsGoalCategories
                          : DEFAULT_MASTER_REFERENCE_CATALOG.savingsGoalCategories
                      ).some((opt) => opt.value === goalCategoryInput) && (
                        <option value={goalCategoryInput}>{goalCategoryInput}</option>
                      )}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-bold text-slate-700">Batas Waktu (Deadline)</label>
                  <input
                    type="date"
                    required
                    value={goalTargetDateInput}
                    onChange={(e) => setGoalTargetDateInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Catatan Tambahan (Opsional)</label>
                <input
                  type="text"
                  placeholder="Contoh: Nabung 1.2jt per bulan"
                  value={goalNotesInput}
                  onChange={(e) => setGoalNotesInput(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowGoalModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 max-sm:min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  {goalEditingId ? 'Simpan Perubahan' : 'Buat Target Tabungan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {depositGoalItem && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-lg border border-slate-200 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-800 text-sm">Setor Dana Tabungan</h3>
                <p className="text-xs text-emerald-700 font-bold">{depositGoalItem.title}</p>
              </div>
              <button
                onClick={() => setDepositGoalItem(null)}
                className="p-1.5 max-sm:min-h-[44px] max-sm:min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDeposit} className="space-y-4">
              <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-100 space-y-1">
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span>Terkumpul Saat Ini:</span>
                  <span className="text-emerald-700 font-mono">{formatValue(depositGoalItem.currentAmount)}</span>
                </div>
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span>Target Nominal:</span>
                  <span className="text-slate-800 font-mono">{formatValue(depositGoalItem.targetAmount)}</span>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block text-xs font-bold text-slate-700">Nominal Setoran Baru (Rp)</label>
                <FormattedNumberInput
                  required
                  placeholder="Contoh: 500.000"
                  value={depositAmountInput}
                  onChange={(_, numVal) => setDepositAmountInput(numVal)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDepositGoalItem(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer"
                >
                  Konfirmasi Setoran
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </motion.div>
  );
};
