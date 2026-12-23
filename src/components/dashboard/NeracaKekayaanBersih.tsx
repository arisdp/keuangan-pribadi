import React from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  CreditCard,
  Info,
  RefreshCw,
  Scale,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { Account, AppUiMode, Debt, InvestmentAsset } from '../../types';
import {
  BatchFixedAssetDepreciationResult,
  getAccountCreditBill,
} from '../../utils/accountingEngine';
import { getInvestmentEffectiveMarketValue } from '../../utils/goldPricing';
import { AccountBrandBadge } from '../ui/FinanceIcons';
import { AnimatedKpiNumber } from '../ui/AnimatedKpiNumber';
import {
  FixedAssetDepreciationDetail,
  FixedAssetModalRow,
  NetWorthModalCategory,
} from './FixedAssetDepreciationDetail';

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
  healthStatus: 'Sehat' | 'Waspada' | 'Kritis' | 'Belum Ada Data';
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
              {uiMode === 'personal' ? 'Kekayaan Bersih Anda' : 'Posisi Keuangan Saat Ini'}
            </h2>
            <p className="text-xs text-slate-500 font-medium mt-0.5">
              {asOfDate ? `Per ${asOfDate}` : 'Terkini'}
              <span aria-hidden="true"> · </span>
              {uiMode === 'personal'
                ? 'Total tabungan, investasi & aset dikurangi utang aktif'
                : 'Kas, investasi, dan aset tetap dikurangi total kewajiban'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-bold ${healthColor}`}
          >
            {healthStatus === 'Sehat' ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : healthStatus === 'Belum Ada Data' ? (
              <Info className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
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
            <span>{uiMode === 'personal' ? 'Lihat Laporan' : 'Laporan Neraca'}</span>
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
                Aset − Utang · Porsi bersih{' '}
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
          <span className="text-xs font-bold text-slate-500 block">
            {uiMode === 'personal' ? 'Total Utang & Tagihan' : 'Total Kewajiban'}
          </span>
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
          <span>{uiMode === 'personal' ? 'Sebaran Aset Anda' : 'Komposisi Bruto Aset Aktif'}</span>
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
              <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block shrink-0" />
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
              Aset Tetap{' '}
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
              className="bg-emerald-600 h-full origin-left"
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
          <span className="inline-flex items-center w-full text-xs font-semibold text-blue-700 pt-1 group-hover:underline">
            Lihat rincian item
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
          className="p-4 flex flex-col justify-between space-y-3 text-left bg-white hover:bg-slate-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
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
          <span className="inline-flex items-center w-full text-xs font-semibold text-blue-700 pt-1">
            Lihat rincian item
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
                {uiMode === 'personal' ? 'Properti & Aset' : 'Aset Tetap (Net)'}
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
          <span className="inline-flex items-center w-full text-xs font-semibold text-amber-700 pt-1">
            Rincian ({fixedAssetRows.length} aset
            {uiMode === 'advanced' && batchAssetDepreciation.pendingCount > 0
              ? ` · ${batchAssetDepreciation.pendingCount} susut`
              : ''}
            )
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
          className="p-4 flex flex-col justify-between space-y-3 text-left bg-white hover:bg-slate-50 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
        >
          <div className="space-y-1 w-full">
            <div className="flex items-center justify-between text-xs font-bold text-slate-600">
              <span className="flex items-center gap-1.5">
                <CreditCard className={`h-3.5 w-3.5 ${totalDebts > 0 ? 'text-rose-600' : 'text-emerald-700'}`} />
                {uiMode === 'personal' ? 'Total Utang' : 'Total Kewajiban'}
              </span>
              <span className={`font-mono tabular-nums text-xs font-bold ${totalDebts > 0 ? 'text-rose-600' : 'text-slate-400'}`}>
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
            <div className={`text-lg font-black font-mono tabular-nums ${totalDebts > 0 ? 'text-rose-600' : 'text-emerald-700'}`}>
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
          <span className={`inline-flex items-center w-full text-xs font-semibold pt-1 ${totalDebts > 0 ? 'text-rose-700' : 'text-slate-600'}`}>
            Lihat rincian item
          </span>
        </motion.button>
      </motion.div>

      {/* Centered Modal Rincian Item & Navigasi Cepat */}
      {activeNetWorthModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setActiveNetWorthModal(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="net-worth-modal-title"
            className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden flex flex-col max-h-[85vh]"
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
                    {activeNetWorthModal === 'fixed' && 'Rincian Aset Tetap & Properti'}
                    {activeNetWorthModal === 'debt' && 'Rincian Kewajiban, Utang & Tagihan Kredit'}
                  </h3>
                  <p className="text-xs text-slate-500 font-medium mt-0.5">
                    {activeNetWorthModal === 'liquid' &&
                      `${liquidAccounts.length} rekening kas aktif, termasuk dana darurat`}
                    {activeNetWorthModal === 'investment' &&
                      `${investments.length} instrumen aktif · Nilai pasar & imbal hasil terkini`}
                    {activeNetWorthModal === 'fixed' &&
                      `${fixedAssetRows.length} aset tetap & properti KPR · Nilai buku terkini`}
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
                  {uiMode === 'advanced' && batchAssetDepreciation.pendingCount > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="text-xs font-extrabold text-slate-900">
                          {batchAssetDepreciation.pendingCount} Aset Siap Posting Jurnal Penyusutan
                        </div>
                        <p className="text-xs text-slate-600 font-medium">
                          Akumulasi draft penyusutan non-kas (Dr 5960 / Cr 1690):{' '}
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
                                {uiMode === 'advanced' &&
                                  onSyncFixedAssetDepreciation &&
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
                                onSyncFixedAssetDepreciation={
                                  uiMode === 'advanced' ? onSyncFixedAssetDepreciation : undefined
                                }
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
