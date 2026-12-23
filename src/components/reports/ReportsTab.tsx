import React, { useState, useMemo, useRef, useEffect, useTransition, useCallback, lazy, Suspense } from 'react';
import { logger } from '../../utils/logger';
import {
  Transaction,
  Account,
  AppUiMode,
  CategoryBudget,
  Debt,
  FixedAsset,
  InvestmentAsset,
  EmergencyFundTransaction,
  KprCoaMappingConfig,
  JournalLine,
  MonthlyClosingStatement,
  SourceDocumentRecord,
  AuditPreparationItem,
} from '../../types';
import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  resolveDisplayCategoryName,
} from '../../categoryHierarchy';
import { getUiModeCopy } from '../../utils/navigationAndMode';
import {
  DEFAULT_TAX_CONFIG,
  MasterReferenceCatalog,
  MasterTaxConfig,
} from '../../utils/masterReferenceCatalog';
import { AccountBrandBadge, CategoryIconBadge } from '../ui/FinanceIcons';
import { calculateCategoryLedgerBalances } from '../../utils/categoryLedgerBalances';
import {
  aggregatePeriodCashFlowIndexed,
  buildSankeyPeriodIndex,
  getPeriodRangeLabel,
  lookupReportsPeriodTransactions,
  lookupSankeyPeriodEntries,
  QuarterNum,
  ReportsPeriodFilter,
  SankeyDrilldownSelection,
  SankeyPeriodMode,
} from '../../utils/cashFlowSankey';
import type { AdjustingEntryDraft } from './AdjustingEntriesPanel';
import {
  exportIncomeStatementToCSV,
  exportBalanceSheetToCSV,
  exportCashFlowToCSV,
  exportBudgetRealizationToCSV,
  buildMonthlyBalanceAndIncomeSummary,
  exportMonthlyBalanceAndIncomePDF,
} from '../../utils/exportFinancialReports';
import html2canvas from 'html2canvas';

const MonthlyClosingAuditPanel = lazy(() =>
  import('./MonthlyClosingAuditPanel').then((m) => ({ default: m.MonthlyClosingAuditPanel }))
);
const HierarchicalPivotReport = lazy(() =>
  import('./HierarchicalPivotReport').then((m) => ({ default: m.HierarchicalPivotReport }))
);
const TaxCalculatorCard = lazy(() =>
  import('./TaxCalculatorCard').then((m) => ({ default: m.TaxCalculatorCard }))
);
const ZakatCalculatorCard = lazy(() =>
  import('./ZakatCalculatorCard').then((m) => ({ default: m.ZakatCalculatorCard }))
);
const SankeyFlowChart = lazy(() =>
  import('./SankeyFlowChart').then((m) => ({ default: m.SankeyFlowChart }))
);
const SankeyCashFlowSummary = lazy(() =>
  import('./SankeyCashFlowSummary').then((m) => ({ default: m.SankeyCashFlowSummary }))
);
const TransactionDrillDownTable = lazy(() =>
  import('../transactions/TransactionDrillDownTable').then((m) => ({ default: m.TransactionDrillDownTable }))
);
const FinancialHealthRatios = lazy(() =>
  import('./FinancialHealthRatios').then((m) => ({ default: m.FinancialHealthRatios }))
);
const LiquidityProjectionCard = lazy(() =>
  import('./LiquidityProjectionCard').then((m) => ({ default: m.LiquidityProjectionCard }))
);
const AiLedgerReconciliation = lazy(() =>
  import('../ai/AiLedgerReconciliation').then((m) => ({ default: m.AiLedgerReconciliation }))
);
const AccountingHistoryReview = lazy(() =>
  import('./AccountingHistoryReview').then((m) => ({ default: m.AccountingHistoryReview }))
);
const MonthlyExpenseD3TrendChart = lazy(() =>
  import('./MonthlyExpenseD3TrendChart').then((m) => ({ default: m.MonthlyExpenseD3TrendChart }))
);
const IntegrityReport = lazy(() =>
  import('./IntegrityReport').then((m) => ({ default: m.IntegrityReport }))
);
const AdjustingEntriesPanel = lazy(() =>
  import('./AdjustingEntriesPanel').then((m) => ({ default: m.AdjustingEntriesPanel }))
);
const LaporanLabaRugi = lazy(() =>
  import('./LaporanLabaRugi').then((m) => ({ default: m.LaporanLabaRugi }))
);
const BalanceSheetLiabilitiesModule = lazy(() =>
  import('./BalanceSheetLiabilitiesModule').then((m) => ({ default: m.BalanceSheetLiabilitiesModule }))
);
const SpendingBreakdownCard = lazy(() =>
  import('../budget/SpendingBreakdownCard').then((m) => ({ default: m.SpendingBreakdownCard }))
);
const SptAndExcelExportPanel = lazy(() =>
  import('./SptAndExcelExportPanel').then((m) => ({ default: m.SptAndExcelExportPanel }))
);
import jsPDF from 'jspdf';
import {
  calculateCashFlowStatement,
  calculateBalanceSheet,
  calculateFixedAssetValuation,
  getOperatingExpenseDetail,
  LedgerAnomalyScanResult,
  MonthlyIncomeStatementPoint,
  normalizeAbsAmount,
  syncKprDebtsToFixedAssets,
  toLocalYYYYMMDD,
} from '../../utils/accountingEngine';
import { getInvestmentEffectiveMarketValue } from '../../utils/goldPricing';
import type { NetWorthSnapshot } from '../../utils/portfolioValuationEngine';
import { formatterIDR } from '../../utils/formatters';
import { showToast } from '../../utils/toast';
import { TablePaginationBar, computePaginationSlice } from '../ui/TablePaginationBar';
import { 
  FileText, 
  FileSpreadsheet, 
  BarChart3, 
  BookOpen, 
  TrendingUp, 
  Calendar, 
  AlertTriangle, 
  Search, 
  Download, 
  Printer, 
  ShieldCheck, 
  Scale, 
  Layers, 
  RefreshCw,
  Sliders,
  Table,
  Calculator,
  GitCommit,
  Activity,
  FileCheck,
  ClipboardCheck,
  X,
} from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

interface ReportsTabProps {
  transactions: Transaction[];
  accounts: Account[];
  journalLines: JournalLine[];
  budgets: CategoryBudget[];
  debts: Debt[];
  investments: InvestmentAsset[];
  emergencyTransactions: EmergencyFundTransaction[];
  fixedAssets?: FixedAsset[];
  netWorthSnapshots?: NetWorthSnapshot[];
  fxRates?: Record<string, number>;
  onCaptureNetWorthSnapshot?: () => void;
  masterCategories?: CategoryNode[];
  kprCoaMapping?: KprCoaMappingConfig;
  taxConfig?: MasterTaxConfig;
  referenceCatalog?: MasterReferenceCatalog;
  currentUserName?: string;
  monthlyClosings?: MonthlyClosingStatement[];
  sourceDocuments?: SourceDocumentRecord[];
  auditPreparationItems?: AuditPreparationItem[];
  onUpdateMonthlyClosings?: (next: MonthlyClosingStatement[]) => void;
  onUpdateSourceDocuments?: (next: SourceDocumentRecord[]) => void;
  onUpdateAuditPreparationItems?: (next: AuditPreparationItem[]) => void;
  onPostAuditJournalTransaction?: (tx: Omit<Transaction, 'id'>) => boolean;
  onUpdateMasterCategories?: (newCats: CategoryNode[]) => void;
  onResetMasterCategories?: () => void;
  onUpdateAccounts?: (updatedAccounts: Account[]) => void;
  onUpdateTransactions?: (updatedTransactions: Transaction[]) => void;
  onUpdateInvestments?: (updatedInvestments: InvestmentAsset[]) => void;
  onApplyAdjustments?: (entries: AdjustingEntryDraft[]) => void;
  onReverseAdjustment?: (txId: string) => void;
  onOpenIntegrityModal?: () => void;
  ledgerScanResult?: LedgerAnomalyScanResult;
  onRescanLedger?: () => LedgerAnomalyScanResult | void;
  initialReport?: string | null;
  onConsumeInitialReport?: () => void;
  onActiveReportChange?: (reportId: string) => void;
  uiMode?: AppUiMode;
  onChangeUiMode?: (mode: AppUiMode) => void;
  pgSyncMeta?: {
    truncated?: boolean;
    totalTransactionsOnServer?: number;
    loadedTransactions?: number;
  };
  onLoadAllHistory?: () => void;
}

type ReportId =
  | 'pivot-tree'
  | 'income-statement'
  | 'cashflow'
  | 'balance-sheet'
  | 'adjusting-entries'
  | 'monthly-closing'
  | 'budget-realization'
  | 'tax-calculator'
  | 'advanced-analytics'
  | 'sankey-flow'
  | 'financial-ratios'
  | 'ai-reconciliation'
  | 'integrity-report';

type ReportCategoryId = 'statements' | 'audit' | 'analytics' | 'planning';

const REPORT_ITEMS: Array<{
  id: ReportId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  category: ReportCategoryId;
}> = [
  // Laporan Keuangan (4)
  { id: 'pivot-tree', label: 'Pivot Keuangan', icon: Table, category: 'statements' },
  { id: 'income-statement', label: 'Laba-Rugi', icon: TrendingUp, category: 'statements' },
  { id: 'cashflow', label: 'Arus Kas', icon: BarChart3, category: 'statements' },
  { id: 'balance-sheet', label: 'Neraca', icon: Scale, category: 'statements' },
  // Audit & Tutup Buku (4)
  { id: 'adjusting-entries', label: 'Adjusting Entries', icon: BookOpen, category: 'audit' },
  { id: 'monthly-closing', label: 'Tutup Buku & Audit Pack', icon: ClipboardCheck, category: 'audit' },
  { id: 'ai-reconciliation', label: 'Rekonsiliasi Kategori & Mutasi', icon: FileCheck, category: 'audit' },
  { id: 'integrity-report', label: 'Integritas Dataset', icon: ShieldCheck, category: 'audit' },
  // Analisis Visual (2)
  { id: 'advanced-analytics', label: 'Analisis, Tren & Distribusi', icon: TrendingUp, category: 'analytics' },
  { id: 'sankey-flow', label: 'Diagram Sankey', icon: GitCommit, category: 'analytics' },
  // Rasio & Pajak (3)
  { id: 'financial-ratios', label: 'Rasio Kesehatan CFP', icon: Activity, category: 'planning' },
  { id: 'budget-realization', label: 'Budget vs Realisasi', icon: Sliders, category: 'planning' },
  { id: 'tax-calculator', label: 'Estimasi Pajak & Zakat', icon: Calculator, category: 'planning' },
];

const PERSONAL_ESSENTIAL_REPORT_IDS: ReadonlySet<ReportId> = new Set([
  'income-statement',
  'cashflow',
  'balance-sheet',
  'budget-realization',
  'tax-calculator',
  'monthly-closing',
]);

export const ReportsTab: React.FC<ReportsTabProps> = ({
  transactions,
  accounts,
  journalLines,
  budgets,
  debts,
  investments,
  emergencyTransactions,
  fixedAssets = [],
  netWorthSnapshots = [],
  fxRates,
  onCaptureNetWorthSnapshot,
  masterCategories = DEFAULT_CATEGORY_HIERARCHY,
  kprCoaMapping,
  taxConfig = DEFAULT_TAX_CONFIG,
  referenceCatalog,
  currentUserName = 'Pengguna',
  monthlyClosings = [],
  sourceDocuments = [],
  auditPreparationItems = [],
  onUpdateMonthlyClosings,
  onUpdateSourceDocuments,
  onUpdateAuditPreparationItems,
  onPostAuditJournalTransaction,
  onUpdateMasterCategories,
  onResetMasterCategories: _onResetMasterCategories,
  onUpdateAccounts,
  onUpdateTransactions,
  onUpdateInvestments,
  onApplyAdjustments,
  onReverseAdjustment,
  onOpenIntegrityModal,
  ledgerScanResult,
  onRescanLedger,
  initialReport = null,
  onConsumeInitialReport,
  onActiveReportChange,
  uiMode = 'advanced',
  onChangeUiMode,
  pgSyncMeta,
  onLoadAllHistory,
}) => {
  const isPersonalMode = uiMode === 'personal';
  const [showTrialBalanceInPersonal, setShowTrialBalanceInPersonal] = useState(false);
  const [trialBalancePage, setTrialBalancePage] = useState(1);
  const [trialBalancePageSize, setTrialBalancePageSize] = useState(15);
  const [budgetTablePage, setBudgetTablePage] = useState(1);
  const [budgetTablePageSize, setBudgetTablePageSize] = useState(10);

  const visibleReportItems = useMemo(() => {
    if (!isPersonalMode) return REPORT_ITEMS;
    return REPORT_ITEMS
      .filter((item) => PERSONAL_ESSENTIAL_REPORT_IDS.has(item.id))
      .map((item) => {
        if (item.id === 'income-statement') return { ...item, label: 'Ringkasan Bulanan' };
        if (item.id === 'balance-sheet') return { ...item, label: 'Kekayaan Bersih' };
        if (item.id === 'monthly-closing') return { ...item, label: 'Tutup Buku Bulanan' };
        if (item.id === 'tax-calculator') return { ...item, label: 'Pajak & Zakat' };
        return item;
      });
  }, [isPersonalMode]);

  // Sub-tab selection with non-blocking React transition (honors deep-linked initialReport on first render)
  const [isReportPending, startReportTransition] = useTransition();
  const [activeReport, setActiveReport] = useState<ReportId>(() => {
    if (initialReport) {
      const matched = REPORT_ITEMS.find((item) => item.id === initialReport);
      if (matched) return matched.id;
    }
    return isPersonalMode ? 'income-statement' : 'pivot-tree';
  });
  const [selectedCategoryFilter, setSelectedCategoryFilter] = useState<ReportCategoryId>(() => {
    if (initialReport) {
      const matched = REPORT_ITEMS.find((item) => item.id === initialReport);
      if (matched) return matched.category;
    }
    return 'statements';
  });

  useEffect(() => {
    if (isPersonalMode && !PERSONAL_ESSENTIAL_REPORT_IDS.has(activeReport)) {
      setActiveReport('income-statement');
      setSelectedCategoryFilter('statements');
    }
  }, [isPersonalMode, activeReport]);

  const initialReportUiRef = useRef({ isPersonalMode, onChangeUiMode });
  initialReportUiRef.current = { isPersonalMode, onChangeUiMode };

  useEffect(() => {
    if (!initialReport) return;
    const matched = REPORT_ITEMS.find((item) => item.id === initialReport);
    if (matched) {
      if (
        initialReportUiRef.current.isPersonalMode &&
        !PERSONAL_ESSENTIAL_REPORT_IDS.has(matched.id)
      ) {
        initialReportUiRef.current.onChangeUiMode?.('advanced');
      }
      setSelectedCategoryFilter(matched.category);
      setActiveReport(matched.id);
    }
    onConsumeInitialReport?.();
  }, [initialReport, onConsumeInitialReport]);

  useEffect(() => {
    onActiveReportChange?.(activeReport);
  }, [activeReport, onActiveReportChange]);
  const [selectedIncomeMonthPoint, setSelectedIncomeMonthPoint] = useState<{
    monthKey: string;
    fullMonthLabel: string;
  }>(() => {
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const fullMonthLabel = now.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' });
    return { monthKey, fullMonthLabel };
  });

  // PDF Export
  const reportRef = useRef<HTMLDivElement>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [exportMonth, setExportMonth] = useState<number>(() => new Date().getMonth() + 1);
  const [exportYear, setExportYear] = useState<number>(() => new Date().getFullYear());

  // Synced Period State & O(1) Pre-Index Map shared across all ReportsTab period modules
  const [isSankeyPending, startSankeyTransition] = useTransition();
  const sankeyPeriodIndex = useMemo(
    () => buildSankeyPeriodIndex(transactions, masterCategories),
    [transactions, masterCategories]
  );
  const [sankeyPeriodMode, setSankeyPeriodMode] = useState<SankeyPeriodMode>('all');
  const [sankeySelectedMonth, setSankeySelectedMonth] = useState<string>(
    () => sankeyPeriodIndex.availableMonthKeys[0] || sankeyPeriodIndex.currentLocalMonth
  );
  const [sankeySelectedYear, setSankeySelectedYear] = useState<string>(
    () => sankeyPeriodIndex.availableYears[0] || sankeyPeriodIndex.currentLocalYear
  );
  const [sankeySelectedQuarter, setSankeySelectedQuarter] = useState<QuarterNum>(
    sankeyPeriodIndex.currentLocalQuarter
  );
  const [sankeyDrilldownSelection, setSankeyDrilldownSelection] =
    useState<SankeyDrilldownSelection | null>(null);
  const [sankeyClearToken, setSankeyClearToken] = useState<number>(0);

  useEffect(() => {
    if (
      sankeyPeriodIndex.availableMonthKeys.length > 0 &&
      !sankeyPeriodIndex.availableMonthKeys.includes(sankeySelectedMonth)
    ) {
      setSankeySelectedMonth(sankeyPeriodIndex.availableMonthKeys[0]);
    }
  }, [sankeyPeriodIndex.availableMonthKeys, sankeySelectedMonth]);

  useEffect(() => {
    if (
      sankeyPeriodIndex.availableYears.length > 0 &&
      !sankeyPeriodIndex.availableYears.includes(sankeySelectedYear)
    ) {
      setSankeySelectedYear(sankeyPeriodIndex.availableYears[0]);
    }
  }, [sankeyPeriodIndex.availableYears, sankeySelectedYear]);

  const handleSankeyPeriodModeChange = useCallback((mode: SankeyPeriodMode) => {
    startSankeyTransition(() => setSankeyPeriodMode(mode));
  }, []);

  const handleSankeyMonthChange = useCallback((monthKey: string) => {
    startSankeyTransition(() => setSankeySelectedMonth(monthKey));
  }, []);

  const handleSankeyQuarterChange = useCallback((quarter: QuarterNum) => {
    startSankeyTransition(() => setSankeySelectedQuarter(quarter));
  }, []);

  const handleSankeyYearChange = useCallback((year: string) => {
    startSankeyTransition(() => setSankeySelectedYear(year));
  }, []);

  const handleClearSankeyDrilldown = useCallback(() => {
    setSankeyClearToken((prev) => prev + 1);
    setSankeyDrilldownSelection(null);
  }, []);

  const sankeyIndexedEntries = useMemo(
    () =>
      lookupSankeyPeriodEntries(
        sankeyPeriodIndex,
        sankeyPeriodMode,
        sankeySelectedMonth,
        sankeySelectedQuarter,
        sankeySelectedYear
      ),
    [
      sankeyPeriodIndex,
      sankeyPeriodMode,
      sankeySelectedMonth,
      sankeySelectedQuarter,
      sankeySelectedYear,
    ]
  );

  const sankeyPeriodSummary = useMemo(
    () => aggregatePeriodCashFlowIndexed(sankeyIndexedEntries, debts, masterCategories),
    [sankeyIndexedEntries, debts, masterCategories]
  );

  const sankeyPeriodRangeLabel = useMemo(
    () =>
      getPeriodRangeLabel(
        sankeyPeriodMode,
        sankeySelectedMonth,
        sankeySelectedQuarter,
        sankeySelectedYear
      ),
    [sankeyPeriodMode, sankeySelectedMonth, sankeySelectedQuarter, sankeySelectedYear]
  );

  const availableExportYears = useMemo(() => {
    const currentYear = Number(sankeyPeriodIndex.currentLocalYear) || new Date().getFullYear();
    const yearSet = new Set<number>([currentYear, currentYear - 1]);
    sankeyPeriodIndex.availableYears.forEach((yrStr) => {
      const y = parseInt(yrStr, 10);
      if (!Number.isNaN(y) && y >= 2000 && y <= currentYear + 5) {
        yearSet.add(y);
      }
    });
    return Array.from(yearSet).sort((a, b) => b - a);
  }, [sankeyPeriodIndex]);

  // Lazy computation: only build monthly summary when the Export Modal is actually open
  const exportPreviewSummary = useMemo(() => {
    if (!showExportModal) return null;
    return buildMonthlyBalanceAndIncomeSummary({
      month: exportMonth,
      year: exportYear,
      transactions,
      accounts,
      debts,
      investments,
      emergencyTransactions,
      fixedAssets,
      kprCoaMapping,
      masterCategories,
    });
  }, [
    showExportModal,
    exportMonth,
    exportYear,
    transactions,
    accounts,
    debts,
    investments,
    emergencyTransactions,
    fixedAssets,
    kprCoaMapping,
    masterCategories,
  ]);

  const handleExportStructuredPDF = () => {
    setIsExporting(true);
    try {
      const summaryForToast =
        exportPreviewSummary ??
        buildMonthlyBalanceAndIncomeSummary({
          month: exportMonth,
          year: exportYear,
          transactions,
          accounts,
          debts,
          investments,
          emergencyTransactions,
          fixedAssets,
          kprCoaMapping,
          masterCategories,
        });
      const filename = exportMonthlyBalanceAndIncomePDF({
        month: exportMonth,
        year: exportYear,
        transactions,
        accounts,
        debts,
        investments,
        emergencyTransactions,
        fixedAssets,
        kprCoaMapping,
        masterCategories,
      });
      showToast({
        type: 'success',
        title: 'Laporan PDF Diunduh',
        message: `Ringkasan Neraca & Laba-Rugi ${summaryForToast.periodLabel} (${filename}) berhasil dibuat.`,
      });
      setShowExportModal(false);
    } catch {
      logger.error('Failed to export structured PDF');
      showToast({
        type: 'error',
        title: 'Gagal Ekspor PDF',
        message: 'Terjadi kendala saat menyusun dokumen PDF Neraca & Laba-Rugi.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const exportToPDF = async () => {
    if (!reportRef.current) return;
    setIsExporting(true);
    try {
      const canvas = await html2canvas(reportRef.current, { scale: 2, useCORS: true });
      const imgData = canvas.toDataURL('image/png');
      const pdf = new jsPDF('p', 'mm', 'a4');
      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = (canvas.height * pdfWidth) / canvas.width;

      pdf.addImage(imgData, 'PNG', 0, 0, pdfWidth, pdfHeight);
      pdf.save(`Laporan_Keuangan_NusantaraWealth_${toLocalYYYYMMDD()}.pdf`);
      setShowExportModal(false);
    } catch {
      logger.error('Failed to export PDF');
      showToast({
        type: 'error',
        title: 'Gagal Ekspor PDF',
        message: 'Terjadi kendala saat membuat dokumen PDF laporan keuangan.',
      });
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportCSV = () => {
    switch (activeReport) {
      case 'balance-sheet':
        exportBalanceSheetToCSV(balanceSheetData, accounts, debts, investments, syncedFixedAssets);
        break;
      case 'cashflow':
        exportCashFlowToCSV(cashflowData);
        break;
      case 'budget-realization':
        exportBudgetRealizationToCSV(
          budgetVsRealization.map((item) => ({
            ...item,
            limit: item.budgetLimit,
            actual: item.actualSpending,
          }))
        );
        break;
      case 'income-statement': {
        const monthPrefix = selectedIncomeMonthPoint.monthKey;
        const monthTxs = monthPrefix
          ? (sankeyPeriodIndex.byMonth.get(monthPrefix) ?? []).map((entry) => entry.tx)
          : filteredTxs;
        exportIncomeStatementToCSV(
          monthTxs,
          selectedIncomeMonthPoint.fullMonthLabel || periodFilter,
          kprCoaMapping,
          masterCategories
        );
        break;
      }
      case 'pivot-tree':
      default:
        exportIncomeStatementToCSV(filteredTxs, periodFilter, kprCoaMapping, masterCategories);
        break;
    }
  };

  // Filter Period State with non-blocking React transition & Map pre-index lookup
  const [periodFilter, setPeriodFilter] = useState<ReportsPeriodFilter>('this-month');

  // Search query for Budget vs Realization
  const [searchQuery, setSearchQuery] = useState<string>('');

  // O(1) Map lookup for filtered period transactions
  const filteredTxs = useMemo(
    () => lookupReportsPeriodTransactions(sankeyPeriodIndex, periodFilter),
    [sankeyPeriodIndex, periodFilter]
  );

  // Cashflow statement calculations (standardized 3-activity Category engine)
  const cashflowData = useMemo(() => {
    return calculateCashFlowStatement(filteredTxs, accounts, masterCategories);
  }, [filteredTxs, accounts, masterCategories]);

  const syncedFixedAssets = useMemo(() => {
    return syncKprDebtsToFixedAssets(fixedAssets, debts);
  }, [fixedAssets, debts]);

  // Unified domain-native Balance sheet calculations (zero COA)
  const balanceSheetData = useMemo(() => {
    return calculateBalanceSheet(
      accounts,
      emergencyTransactions,
      investments,
      debts,
      syncedFixedAssets,
      transactions
    );
  }, [accounts, emergencyTransactions, investments, debts, syncedFixedAssets, transactions]);

  const categoryLedgerSummary = useMemo(
    () =>
      calculateCategoryLedgerBalances({
        transactions,
        accounts,
        debts,
        investments,
        fixedAssets: syncedFixedAssets,
        emergencyBalance: balanceSheetData.emergencyAssets,
        masterCategories,
      }),
    [transactions, accounts, debts, investments, syncedFixedAssets, balanceSheetData.emergencyAssets, masterCategories]
  );

  // Budget vs realization calculations via month map bucket (matched by durable categoryId first)
  const baseBudgetVsRealization = useMemo(() => {
    const currentMonthEntries =
      sankeyPeriodIndex.byMonth.get(sankeyPeriodIndex.currentLocalMonth) ?? [];
    const expenseByCatLower = new Map<string, number>();
    const expenseByCatId = new Map<string, number>();
    const otherByTypeAndCat = new Map<string, number>();
    const otherByTypeAndCatId = new Map<string, number>();
    const expenseByRawCategory: Record<string, { displayName: string; categoryId?: string; amount: number }> = {};

    for (let i = 0; i < currentMonthEntries.length; i += 1) {
      const { tx, nature } = currentMonthEntries[i];
      if (tx.isAdjustment || nature === 'internal_transfer' || nature === 'debt_proceeds') continue;

      const amt = normalizeAbsAmount(tx.amount);
      const opExp = getOperatingExpenseDetail(tx, 'Beban Bunga KPR', masterCategories);
      if (opExp && opExp.amount > 0) {
        const expCatKey = opExp.category.trim().toLowerCase();
        expenseByCatLower.set(expCatKey, (expenseByCatLower.get(expCatKey) || 0) + opExp.amount);
        if (opExp.categoryId) {
          expenseByCatId.set(opExp.categoryId, (expenseByCatId.get(opExp.categoryId) || 0) + opExp.amount);
        }
        const bucketKey = opExp.categoryId ? `id:${opExp.categoryId}` : `name:${expCatKey}`;
        if (!expenseByRawCategory[bucketKey]) {
          expenseByRawCategory[bucketKey] = {
            displayName: opExp.category,
            categoryId: opExp.categoryId,
            amount: 0,
          };
        }
        expenseByRawCategory[bucketKey].amount += opExp.amount;
      }

      if (tx.type === 'saving' || (tx.type === 'investment' && tx.linkedInvestmentAction !== 'sell')) {
        const displayCat = resolveDisplayCategoryName(tx.categoryId, tx.category || '', masterCategories);
        const catKey = displayCat.trim().toLowerCase();
        const typeCatKey = `${tx.type}:${catKey}`;
        otherByTypeAndCat.set(typeCatKey, (otherByTypeAndCat.get(typeCatKey) || 0) + amt);
        if (tx.categoryId) {
          const typeIdKey = `${tx.type}:${tx.categoryId}`;
          otherByTypeAndCatId.set(typeIdKey, (otherByTypeAndCatId.get(typeIdKey) || 0) + amt);
        }
      }
    }

    const budgetedCatKeys = new Set<string>();
    const budgetedCatIds = new Set<string>();
    const result = budgets.map((b) => {
      const liveCatName = resolveDisplayCategoryName(b.categoryId, b.category, masterCategories);
      const catKey = liveCatName.trim().toLowerCase();
      budgetedCatKeys.add(catKey);
      budgetedCatKeys.add((b.category || '').trim().toLowerCase());
      if (b.categoryId) budgetedCatIds.add(b.categoryId);

      const actual =
        b.type === 'expense'
          ? (b.categoryId ? expenseByCatId.get(b.categoryId) : undefined) ??
            expenseByCatLower.get(catKey) ??
            expenseByCatLower.get((b.category || '').trim().toLowerCase()) ??
            0
          : (b.categoryId ? otherByTypeAndCatId.get(`${b.type}:${b.categoryId}`) : undefined) ??
            otherByTypeAndCat.get(`${b.type}:${catKey}`) ??
            0;

      const legacyBudget = b as CategoryBudget & { monthlyLimit?: number; id?: string };
      const limit = legacyBudget.monthlyLimit || b.limit || 0;
      const isGoalBudget = b.type === 'saving' || b.type === 'investment';
      const variance = isGoalBudget ? actual - limit : limit - actual;
      const usagePercent = limit > 0 ? (actual / limit) * 100 : 0;

      let status: 'Aman' | 'Waspada' | 'Kritis' | 'Over Budget' | 'Tercapai' | 'Progres Baik' | 'Belum Tercapai' = 'Aman';
      let statusBg = 'bg-emerald-50 text-emerald-700 border-emerald-200';

      if (isGoalBudget) {
        if (usagePercent >= 100) {
          status = 'Tercapai';
          statusBg = 'bg-emerald-50 text-emerald-700 border-emerald-200 font-extrabold';
        } else if (usagePercent >= 75) {
          status = 'Progres Baik';
          statusBg = 'bg-blue-50 text-blue-700 border-blue-200';
        } else {
          status = 'Belum Tercapai';
          statusBg = 'bg-amber-50 text-amber-700 border-amber-200';
        }
      } else {
        if (usagePercent > 100) {
          status = 'Over Budget';
          statusBg = 'bg-rose-100 text-rose-800 border-rose-300 font-extrabold';
        } else if (usagePercent >= 90) {
          status = 'Kritis';
          statusBg = 'bg-rose-50 text-rose-700 border-rose-200';
        } else if (usagePercent >= 75) {
          status = 'Waspada';
          statusBg = 'bg-amber-50 text-amber-700 border-amber-200';
        }
      }

      return {
        id: legacyBudget.id || b.categoryId || liveCatName,
        category: liveCatName,
        isGoalBudget,
        budgetLimit: limit,
        actualSpending: actual,
        variance,
        usagePercent,
        status,
        statusBg,
      };
    });

    // Add unbudgeted operating expense categories
    Object.values(expenseByRawCategory).forEach((entry) => {
      const alreadyBudgeted =
        (entry.categoryId && budgetedCatIds.has(entry.categoryId)) ||
        budgetedCatKeys.has(entry.displayName.toLowerCase());
      if (!alreadyBudgeted) {
        result.push({
          id: `unbudgeted-${entry.categoryId || entry.displayName}`,
          category: entry.displayName,
          isGoalBudget: false,
          budgetLimit: 0,
          actualSpending: entry.amount,
          variance: -entry.amount,
          usagePercent: 100,
          status: 'Over Budget',
          statusBg: 'bg-rose-100 text-rose-800 border-rose-300',
        });
      }
    });

    return result;
  }, [budgets, sankeyPeriodIndex, masterCategories]);

  const budgetVsRealization = useMemo(() => {
    const q = searchQuery.toLowerCase();
    if (!q) return baseBudgetVsRealization;
    return baseBudgetVsRealization.filter((item) => item.category.toLowerCase().includes(q));
  }, [baseBudgetVsRealization, searchQuery]);

  // Overall Budget Savings & Efficiency Summary (khusus anggaran beban operasional agar tidak tercampur target tabungan/investasi)
  const overallBudgetSummary = useMemo(() => {
    const expenseScoped = budgetVsRealization.filter((b) => !b.isGoalBudget);
    const scoped = expenseScoped.length > 0 ? expenseScoped : budgetVsRealization;
    const totalBudget = scoped.reduce((sum, b) => sum + b.budgetLimit, 0);
    const totalActual = scoped.reduce((sum, b) => sum + b.actualSpending, 0);
    const totalVariance = totalBudget - totalActual;
    const overallUsage = totalBudget > 0 ? (totalActual / totalBudget) * 100 : 0;

    return {
      totalBudget,
      totalActual,
      totalVariance,
      overallUsage,
    };
  }, [budgetVsRealization]);

  // Visual Chart Data for Budget vs Realization (Recharts)
  const budgetVsRealizationChartData = useMemo(() => {
    return budgetVsRealization.map((item) => ({
      category: item.category,
      'Target Anggaran': item.budgetLimit,
      'Realisasi Pengeluaran': item.actualSpending,
    }));
  }, [budgetVsRealization]);

  // Advanced analytics calculations (month map bucket lookups)
  // A. YoY Comparison (Current Month vs Same Month Last Year via Map O(1) lookup)
  const yoyComparisonData = useMemo(() => {
    const now = new Date();
    const currentYM = sankeyPeriodIndex.currentLocalMonth;
    const lastYearYM = `${now.getFullYear() - 1}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const currentMonthEntries = sankeyPeriodIndex.byMonth.get(currentYM) ?? [];
    const lastYearEntries = sankeyPeriodIndex.byMonth.get(lastYearYM) ?? [];

    const categoryMap: Record<string, { current: number; lastYear: number }> = {};

    for (let i = 0; i < currentMonthEntries.length; i += 1) {
      const { tx, nature } = currentMonthEntries[i];
      if (nature !== 'operating_expense') continue;
      if (!categoryMap[tx.category]) categoryMap[tx.category] = { current: 0, lastYear: 0 };
      categoryMap[tx.category].current += tx.amount;
    }

    for (let i = 0; i < lastYearEntries.length; i += 1) {
      const { tx, nature } = lastYearEntries[i];
      if (nature !== 'operating_expense') continue;
      if (!categoryMap[tx.category]) categoryMap[tx.category] = { current: 0, lastYear: 0 };
      categoryMap[tx.category].lastYear += tx.amount;
    }

    return Object.entries(categoryMap)
      .map(([name, vals]) => ({
        name,
        "Tahun Ini": vals.current,
        "Tahun Lalu": vals.lastYear,
        total: vals.current + vals.lastYear
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 5);
  }, [sankeyPeriodIndex]);

  // Daily expense heatmap (last 30 days, current and previous month buckets)
  const heatmapData = useMemo(() => {
    const data = [];
    const now = new Date();
    const currYM = sankeyPeriodIndex.currentLocalMonth;
    const prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevYM = `${prevDate.getFullYear()}-${String(prevDate.getMonth() + 1).padStart(2, '0')}`;
    const map: Record<string, number> = {};

    const collectBucket = (bucket: ReturnType<typeof sankeyPeriodIndex.byMonth.get>) => {
      if (!bucket) return;
      for (let i = 0; i < bucket.length; i += 1) {
        const entry = bucket[i];
        if (entry.nature === 'operating_expense' && entry.normalizedDate) {
          map[entry.normalizedDate] = (map[entry.normalizedDate] || 0) + entry.tx.amount;
        }
      }
    };

    collectBucket(sankeyPeriodIndex.byMonth.get(currYM));
    if (prevYM !== currYM) collectBucket(sankeyPeriodIndex.byMonth.get(prevYM));

    let maxExpense = 0;
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const amount = map[dateStr] || 0;
      if (amount > maxExpense) maxExpense = amount;

      data.push({
        date: dateStr,
        label: d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }),
        amount
      });
    }

    return { data, maxExpense };
  }, [sankeyPeriodIndex]);

  return (
    <div className="space-y-6 animate-fadeIn pb-12" ref={reportRef}>
      {/* HEADER SECTION */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="h-6 w-6 text-blue-600 shrink-0" />
            <h2 className="text-xl font-black text-slate-800 tracking-tight">
              {isPersonalMode ? 'Laporan Keuangan Pribadi' : 'Laporan Keuangan & Pembukuan'}
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-1 font-medium leading-relaxed max-w-2xl">
            {getUiModeCopy(uiMode).reportsSubtitle}
          </p>
        </div>

        {/* Global Print & Export Actions */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
            title="Ekspor Data Laporan Aktif ke Format CSV Spreadsheet"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Ekspor CSV</span>
          </button>
          <button
            type="button"
            onClick={() => setShowExportModal(true)}
            disabled={isExporting}
            className="flex items-center gap-1.5 px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            {isExporting ? <RefreshCw className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            <span>{isExporting ? 'Mengekspor...' : 'Ekspor Laporan'}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="flex items-center gap-1.5 px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition cursor-pointer border border-slate-200 whitespace-nowrap shrink-0"
          >
            <Printer className="h-4 w-4 text-slate-600" />
            <span>Cetak</span>
          </button>
        </div>
      </div>

      {/* Warning banner when server history is truncated (>2,500 transactions) */}
      {pgSyncMeta?.truncated && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div>
              <p className="font-extrabold">
                Menampilkan {pgSyncMeta.loadedTransactions ?? transactions.length} dari{' '}
                {pgSyncMeta.totalTransactionsOnServer ?? '?'} transaksi di server
              </p>
              <p className="text-amber-800 mt-0.5">
                Laporan multi-tahun dan rekonsiliasi saldo membutuhkan seluruh riwayat transaksi agar tidak terpotong.
              </p>
            </div>
          </div>
          {onLoadAllHistory && (
            <button
              type="button"
              onClick={onLoadAllHistory}
              className="px-3.5 py-2 rounded-lg bg-amber-700 hover:bg-amber-800 text-white font-bold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              Muat Semua Riwayat
            </button>
          )}
        </div>
      )}

      {/* EKSPOR EXCEL 8-SHEET & PAKET SPT TAHUNAN (DJP) */}
      <SptAndExcelExportPanel
        ownerName={currentUserName}
        transactions={transactions}
        accounts={accounts}
        masterCategories={masterCategories}
        budgets={budgets}
        debts={debts}
        investments={investments}
        fixedAssets={fixedAssets}
        emergencyTransactions={emergencyTransactions}
      />

      {/* MODAL EKSPOR LAPORAN PDF TERSTRUKTUR (NERACA & LABA-RUGI BULANAN) */}
      {showExportModal && (
        <div
          role="presentation"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isExporting) setShowExportModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-report-modal-title"
            className="bg-white rounded-xl border border-slate-200 w-full max-w-lg overflow-hidden shadow-lg"
          >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl bg-slate-900 text-white shrink-0">
                  <FileText className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h3
                    id="export-report-modal-title"
                    className="text-sm font-extrabold text-slate-900 truncate"
                  >
                    Ekspor Laporan Keuangan (PDF)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Ringkasan Neraca &amp; Laporan Laba-Rugi Bulanan format A4 rapi
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Tutup modal ekspor"
                disabled={isExporting}
                onClick={() => setShowExportModal(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer disabled:opacity-50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-5">
              {/* Pemilih Bulan & Tahun Laporan Laba-Rugi */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="export-report-month"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Bulan Laba-Rugi
                  </label>
                  <select
                    id="export-report-month"
                    value={exportMonth}
                    onChange={(e) => setExportMonth(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    {[
                      'Januari',
                      'Februari',
                      'Maret',
                      'April',
                      'Mei',
                      'Juni',
                      'Juli',
                      'Agustus',
                      'September',
                      'Oktober',
                      'November',
                      'Desember',
                    ].map((monthName, idx) => (
                      <option key={monthName} value={idx + 1}>
                        {monthName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="export-report-year"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Tahun
                  </label>
                  <select
                    id="export-report-year"
                    value={exportYear}
                    onChange={(e) => setExportYear(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                  >
                    {availableExportYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Pratinjau Ringkas Dokumen */}
              {exportPreviewSummary && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/60 divide-y divide-slate-200 text-xs">
                  <div className="px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                      <span>Bagian I · Ringkasan Neraca Posisi Terkini</span>
                      <span
                        className={
                          exportPreviewSummary.balanceSheet.isBalanced === null
                            ? 'text-slate-500'
                            : exportPreviewSummary.balanceSheet.isBalanced
                            ? 'text-emerald-700'
                            : 'text-rose-700'
                        }
                      >
                        {exportPreviewSummary.balanceSheet.isBalanced === null
                          ? 'Belum diverifikasi'
                          : exportPreviewSummary.balanceSheet.isBalanced
                          ? 'Seimbang'
                          : 'Cek Balance'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div>
                        <span className="text-xs text-slate-500 block">Total Aset</span>
                        <span className="font-mono tabular-nums font-bold text-slate-900">
                          {formatterIDR.format(exportPreviewSummary.balanceSheet.totalAssets)}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">Total Kewajiban</span>
                        <span className="font-mono tabular-nums font-bold text-rose-700">
                          {formatterIDR.format(exportPreviewSummary.balanceSheet.totalLiabilities)}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">Ekuitas Bersih</span>
                        <span className="font-mono tabular-nums font-bold text-emerald-700">
                          {formatterIDR.format(exportPreviewSummary.balanceSheet.equity)}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="px-4 py-3 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                      <span>Bagian II · Laba-Rugi {exportPreviewSummary.periodLabel}</span>
                      <span className="font-mono tabular-nums text-slate-500 font-medium">
                        {exportPreviewSummary.monthTxCount} transaksi
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-2 pt-1">
                      <div>
                        <span className="text-xs text-slate-500 block">Pendapatan</span>
                        <span className="font-mono tabular-nums font-bold text-emerald-700">
                          {formatterIDR.format(exportPreviewSummary.totalIncome)}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">Beban</span>
                        <span className="font-mono tabular-nums font-bold text-rose-700">
                          -{formatterIDR.format(exportPreviewSummary.totalExpense)}
                        </span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">Surplus Bersih</span>
                        <span
                          className={`font-mono tabular-nums font-bold ${
                            exportPreviewSummary.netSurplus >= 0
                              ? 'text-emerald-700'
                              : 'text-rose-700'
                          }`}
                        >
                          {exportPreviewSummary.netSurplus >= 0 ? '+' : ''}
                          {formatterIDR.format(exportPreviewSummary.netSurplus)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={exportToPDF}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <FileCheck className="h-3.5 w-3.5" />
                <span>Tangkap Tab Aktif ke PDF</span>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={handleExportStructuredPDF}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {isExporting ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                <span>{isExporting ? 'Menyusun PDF...' : 'Unduh PDF Laporan'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* NAVIGASI LAPORAN TERSTRUKTUR (4 KATEGORI UTAMA + SUB-LAPORAN RINGKAS) */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-blue-600 shrink-0" />
            <span className="text-xs font-extrabold text-slate-800">
              Modul Laporan & Analitik
            </span>
            {isReportPending && (
              <span
                role="status"
                aria-live="polite"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap shrink-0 ml-1"
              >
                <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-600" />
                <span>Memperbarui...</span>
              </span>
            )}
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl overflow-x-auto">
            {(isPersonalMode
              ? ([
                  { id: 'statements', label: 'Laporan Utama' },
                  { id: 'planning', label: 'Anggaran & Pajak' },
                  { id: 'audit', label: 'Tutup Buku' },
                ] as const)
              : ([
                  { id: 'statements', label: 'Laporan Keuangan' },
                  { id: 'audit', label: 'Audit & Tutup Buku' },
                  { id: 'analytics', label: 'Analisis Visual' },
                  { id: 'planning', label: 'Rasio & Pajak' },
                ] as const)
            ).map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => {
                  startReportTransition(() => {
                    setSelectedCategoryFilter(cat.id);
                    const matchingReports = visibleReportItems.filter((item) => item.category === cat.id);
                    if (matchingReports.length > 0 && !matchingReports.some((item) => item.id === activeReport)) {
                      setActiveReport(matchingReports[0].id);
                      setSearchQuery('');
                    }
                  });
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                  selectedCategoryFilter === cat.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Sub-Report Switcher Bar (hanya 2–4 laporan sesuai kategori terpilih & UI Mode) */}
        <div className="flex flex-wrap items-center gap-2">
          {visibleReportItems
            .filter((item) => item.category === selectedCategoryFilter)
            .map((item) => {
              const Icon = item.icon;
              const isActive = activeReport === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    startReportTransition(() => {
                      setActiveReport(item.id);
                      setSearchQuery('');
                    });
                  }}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 border ${
                    isActive
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 hover:bg-slate-100 text-slate-700 hover:text-slate-900 border-slate-200'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-white' : 'text-blue-600'}`} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          {isPersonalMode && onChangeUiMode && (
            <button
              type="button"
              onClick={() => onChangeUiMode('advanced')}
              className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <Sliders className="h-3.5 w-3.5 text-blue-700" />
              <span>Buka 13 Laporan Lengkap (Mode Akuntansi)</span>
            </button>
          )}
        </div>
      </div>

      <Suspense
        fallback={
          <div className="bg-white rounded-xl border border-slate-200 p-8 text-center space-y-2 animate-pulse">
            <div className="h-4 w-48 bg-slate-200 rounded mx-auto" />
            <div className="h-3 w-72 bg-slate-100 rounded mx-auto" />
          </div>
        }
      >
      {/* VIEW 0A: LAPORAN PIVOT KEUANGAN BERTINGKAT */}
      {activeReport === 'pivot-tree' && (
        <div className={`transition-opacity duration-150 ${isReportPending ? 'opacity-75' : 'opacity-100'}`}>
          <HierarchicalPivotReport
            transactions={transactions}
            masterCategories={masterCategories}
            kprCoaMapping={kprCoaMapping}
            periodIndex={sankeyPeriodIndex}
          />
        </div>
      )}

      {/* VIEW 0A-NEW: LAPORAN LABA-RUGI BULANAN (MODULAR COMPONENT) */}
      {activeReport === 'income-statement' && (
        <div className={`transition-opacity duration-150 ${isReportPending ? 'opacity-75' : 'opacity-100'}`}>
          <LaporanLabaRugi
            transactions={transactions}
            accounts={accounts}
            masterCategories={masterCategories}
            kprCoaMapping={kprCoaMapping}
            periodIndex={sankeyPeriodIndex}
            uiMode={uiMode}
            onSelectedMonthChange={(pt: MonthlyIncomeStatementPoint) => {
              setSelectedIncomeMonthPoint((prev) =>
                prev.monthKey === pt.monthKey && prev.fullMonthLabel === pt.fullMonthLabel
                  ? prev
                  : { monthKey: pt.monthKey, fullMonthLabel: pt.fullMonthLabel }
              );
            }}
            onExportMonthCSV={(pt: MonthlyIncomeStatementPoint) => {
              const monthTxs = (sankeyPeriodIndex.byMonth.get(pt.monthKey) ?? []).map((entry) => entry.tx);
              exportIncomeStatementToCSV(monthTxs, pt.fullMonthLabel, kprCoaMapping, masterCategories);
            }}
            onExportMonthPDF={(pt: MonthlyIncomeStatementPoint) => {
              setExportMonth(pt.month);
              setExportYear(pt.year);
              setShowExportModal(true);
            }}
          />
        </div>
      )}

      {/* VIEW 0A2: MODUL ADJUSTING ENTRIES (JURNAL PENYESUAIAN OTOMATIS) */}
      {activeReport === 'adjusting-entries' && (
        <AdjustingEntriesPanel
          transactions={transactions}
          investments={investments}
          debts={debts}
          kprCoaMapping={kprCoaMapping}
          onApplyAdjustments={(entries) => onApplyAdjustments?.(entries)}
          onReverseAdjustment={(txId) => onReverseAdjustment?.(txId)}
        />
      )}

      {/* VIEW 0A3: TUTUP BUKU BULANAN, ARSIP DOKUMEN & PAKET SIAP AUDIT */}
      {activeReport === 'monthly-closing' && (
        <MonthlyClosingAuditPanel
          transactions={transactions}
          accounts={accounts}
          debts={debts}
          investments={investments}
          fixedAssets={fixedAssets}
          masterCategories={masterCategories}
          referenceCatalog={referenceCatalog}
          currentUserName={currentUserName}
          monthlyClosings={monthlyClosings}
          sourceDocuments={sourceDocuments}
          auditPreparationItems={auditPreparationItems}
          onUpdateMonthlyClosings={(next) => onUpdateMonthlyClosings?.(next)}
          onUpdateSourceDocuments={(next) => onUpdateSourceDocuments?.(next)}
          onUpdateAuditPreparationItems={(next) => onUpdateAuditPreparationItems?.(next)}
          onPostAuditJournalTransaction={onPostAuditJournalTransaction}
          uiMode={uiMode}
          onChangeUiMode={onChangeUiMode}
        />
      )}

      {/* VIEW 0C: RINGKASAN ARUS KAS + DIAGRAM ALIR SANKEY & DETEKSI KEBOCORAN */}
      {activeReport === 'sankey-flow' && (
        <div className="space-y-6 animate-fadeIn">
          <SankeyCashFlowSummary
            summary={sankeyPeriodSummary}
            transactionCount={sankeyIndexedEntries.length}
            periodRangeLabel={sankeyPeriodRangeLabel}
            periodMode={sankeyPeriodMode}
            onPeriodModeChange={handleSankeyPeriodModeChange}
            selectedMonth={sankeySelectedMonth}
            onSelectedMonthChange={handleSankeyMonthChange}
            selectedQuarter={sankeySelectedQuarter}
            onSelectedQuarterChange={handleSankeyQuarterChange}
            selectedYear={sankeySelectedYear}
            onSelectedYearChange={handleSankeyYearChange}
            availableMonthKeys={sankeyPeriodIndex.availableMonthKeys}
            availableYears={sankeyPeriodIndex.availableYears}
            currentLocalMonth={sankeyPeriodIndex.currentLocalMonth}
            isPending={isSankeyPending}
          />
          <div className={`transition-opacity duration-150 ${isSankeyPending ? 'opacity-75' : 'opacity-100'}`}>
            <SankeyFlowChart
              transactions={transactions}
              accounts={accounts}
              debts={debts}
              periodIndex={sankeyPeriodIndex}
              precomputedSummary={sankeyPeriodSummary}
              filteredCount={sankeyIndexedEntries.length}
              periodMode={sankeyPeriodMode}
              onPeriodModeChange={handleSankeyPeriodModeChange}
              selectedMonth={sankeySelectedMonth}
              onSelectedMonthChange={handleSankeyMonthChange}
              selectedQuarter={sankeySelectedQuarter}
              onSelectedQuarterChange={handleSankeyQuarterChange}
              selectedYear={sankeySelectedYear}
              onSelectedYearChange={handleSankeyYearChange}
              hidePeriodControls
              hideInlineSummaryStrip
              renderExternalDrilldown
              onDrilldownSelect={setSankeyDrilldownSelection}
              clearSelectionToken={sankeyClearToken}
            />
          </div>
          {sankeyDrilldownSelection && (
            <TransactionDrillDownTable
              selection={sankeyDrilldownSelection}
              accounts={accounts}
              onClearSelection={handleClearSankeyDrilldown}
            />
          )}
        </div>
      )}

      {/* VIEW 0D: RASIO KESEHATAN FINANSIAL (CFP BENCHMARK) & PROYEKSI SOLVABILITAS */}
      {activeReport === 'financial-ratios' && (
        <div className="space-y-6 animate-fadeIn">
          <FinancialHealthRatios
            transactions={transactions}
            accounts={accounts}
            debts={debts}
            investments={investments}
            emergencyTransactions={emergencyTransactions}
            fixedAssets={syncedFixedAssets}
          />
          <LiquidityProjectionCard
            transactions={transactions}
            accounts={accounts}
            debts={debts}
            emergencyTransactions={emergencyTransactions}
          />
        </div>
      )}

      {/* VIEW 0E: REKONSILIASI JURNAL & AUDIT AKUNTANSI BULANAN */}
      {activeReport === 'ai-reconciliation' && (
        <div className="animate-fadeIn">
          <AiLedgerReconciliation
            transactions={transactions}
            accounts={accounts}
            journalLines={journalLines}
            masterCategories={masterCategories}
            onReconcileFix={(missingCategories) => {
              if (missingCategories.length > 0 && onUpdateMasterCategories) {
                // Auto add missing categories into masterCategories tree under 'Pengeluaran Lainnya'
                const updatedTree = JSON.parse(JSON.stringify(masterCategories)) as CategoryNode[];
                const expGroup = updatedTree.find((n) => n.id === 'cat-exp' || n.name.toLowerCase().includes('pengeluaran'));
                if (expGroup && expGroup.children) {
                  const otherGroup = expGroup.children.find((c) => c.name.toLowerCase().includes('lain'));
                  missingCategories.forEach((catName) => {
                    const newNode: CategoryNode = {
                      id: `cat-auto-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
                      name: catName,
                      type: 'item',
                      transactionType: 'expense',
                    };
                    if (otherGroup && otherGroup.children) {
                      otherGroup.children.push(newNode);
                    } else if (expGroup.children) {
                      expGroup.children.push(newNode);
                    }
                  });
                  onUpdateMasterCategories(updatedTree);
                }
              }
            }}
          />
        </div>
      )}

      {/* VIEW 0E2: LAPORAN INTEGRITAS DATASET & AUDIT ANOMALI */}
      {activeReport === 'integrity-report' && (
        <div className="animate-fadeIn">
          <AccountingHistoryReview
            transactions={transactions}
            debts={debts}
            onUpdateTransactions={onUpdateTransactions}
          />
          <IntegrityReport
            accounts={accounts}
            transactions={transactions}
            masterCategories={masterCategories}
            investments={investments}
            debts={debts}
            budgets={budgets}
            fixedAssets={fixedAssets}
            emergencyTransactions={emergencyTransactions}
            netWorthSnapshots={netWorthSnapshots}
            fxRates={fxRates}
            onCaptureNetWorthSnapshot={onCaptureNetWorthSnapshot}
            ledgerScanResult={ledgerScanResult}
            onRescanLedger={onRescanLedger}
            onOpenIntegrityModal={onOpenIntegrityModal}
            onUpdateAccounts={onUpdateAccounts}
            onUpdateTransactions={onUpdateTransactions}
            onUpdateInvestments={onUpdateInvestments}
            onHarmonizeCategories={(missingCats) => {
              if (missingCats.length > 0 && onUpdateMasterCategories) {
                const updatedTree = JSON.parse(JSON.stringify(masterCategories)) as CategoryNode[];
                const expGroup = updatedTree.find((n) => n.id === 'cat-exp' || n.name.toLowerCase().includes('pengeluaran'));
                if (expGroup && expGroup.children) {
                  const otherGroup = expGroup.children.find((c) => c.name.toLowerCase().includes('lain'));
                  missingCats.forEach((catName) => {
                    const newNode: CategoryNode = {
                      id: `cat-auto-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
                      name: catName,
                      type: 'item',
                      transactionType: 'expense',
                    };
                    if (otherGroup && otherGroup.children) {
                      otherGroup.children.push(newNode);
                    } else if (expGroup.children) {
                      expGroup.children.push(newNode);
                    }
                  });
                  onUpdateMasterCategories(updatedTree);
                }
              }
            }}
            onOpenModalFix={onOpenIntegrityModal}
          />
        </div>
      )}

      {/* VIEW 0C: KALKULATOR ESTIMASI PAJAK TAHUNAN & ZAKAT */}
      {activeReport === 'tax-calculator' && (
        <div className="space-y-6 animate-fadeIn">
          <TaxCalculatorCard transactions={transactions} taxConfig={taxConfig} />
          <ZakatCalculatorCard
            accounts={accounts}
            investments={investments}
            emergencyTransactions={emergencyTransactions}
            transactions={transactions}
          />
        </div>
      )}

      {/* VIEW 1: REPORT - ARUS KAS (CASH FLOW STATEMENT) */}
      {activeReport === 'cashflow' && (
        <div className={`space-y-6 animate-fadeIn transition-opacity duration-150 ${isReportPending ? 'opacity-75' : 'opacity-100'}`}>
          {/* Period Filter Bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-blue-600" />
              Periode Laporan Arus Kas:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {isReportPending && (
                <span
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-600" />
                  <span>Memperbarui...</span>
                </span>
              )}
              <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-lg">
                {[
                  { id: 'this-month', label: 'Bulan Ini' },
                  { id: 'last-3-months', label: '3 Bulan Terakhir' },
                  { id: 'this-year', label: 'Tahun Ini' },
                  { id: 'all', label: 'Semua Periode' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => startReportTransition(() => setPeriodFilter(p.id as ReportsPeriodFilter))}
                    className={`px-3 py-1.5 text-xs font-bold rounded-md transition cursor-pointer whitespace-nowrap shrink-0 ${
                      periodFilter === p.id ? 'bg-white text-blue-600 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Cashflow Summary Cards */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-1">
              <p className="text-xs text-slate-600 font-extrabold">Arus Kas Operasional</p>
              <p className={`text-base font-black ${cashflowData.netOperating >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {formatterIDR.format(cashflowData.netOperating)}
              </p>
              <p className="text-xs text-slate-500">Pemasukan vs Pengeluaran Rutin</p>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-1">
              <p className="text-xs text-slate-600 font-extrabold">Arus Kas Investasi & Cadangan</p>
              <p className={`text-base font-black ${cashflowData.netInvesting >= 0 ? 'text-emerald-700' : 'text-blue-700'}`}>
                {formatterIDR.format(cashflowData.netInvesting)}
              </p>
              <p className="text-xs text-slate-500">Investasi & Dana Darurat</p>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-1">
              <p className="text-xs text-slate-600 font-extrabold">Arus Kas Pendanaan</p>
              <p className={`text-base font-black ${cashflowData.netFinancing >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                {formatterIDR.format(cashflowData.netFinancing)}
              </p>
              <p className="text-xs text-slate-500">Pinjaman Baru & Cicilan Utang</p>
            </div>

            <div className="bg-blue-600 text-white p-5 rounded-xl shadow-xs space-y-1">
              <p className="text-xs text-blue-100 font-extrabold">Perubahan Kas Bersih</p>
              <p className="text-lg font-black font-mono">
                {cashflowData.netCashChange >= 0 ? '+' : ''}{formatterIDR.format(cashflowData.netCashChange)}
              </p>
              <p className="text-xs text-blue-100">Surplus / Defisit Kas Periode Ini</p>
            </div>
          </div>

          {/* Detailed Statement Table */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-extrabold text-slate-800 text-xs">
                Rincian Laporan Arus Kas (Cash Flow Statement)
              </h3>
              <span className="text-xs text-slate-500 font-mono">
                {getUiModeCopy(uiMode).balanceSheetFormatLabel}
              </span>
            </div>

            <div className="divide-y divide-slate-100 text-xs">
              {/* 1. OPERATING ACTIVITIES */}
              <div className="p-4 bg-slate-50/50">
                <p className="font-extrabold text-xs mb-2 text-blue-700">
                  1. Arus Kas Dari Aktivitas Operasional
                </p>
                <div className="space-y-2 pl-3">
                  <div className="flex justify-between text-slate-600">
                    <span>Penerimaan Kas dari Pendapatan & Gaji</span>
                    <span className="font-mono text-emerald-700 font-bold">+{formatterIDR.format(cashflowData.operatingInflows)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Pengeluaran Kas untuk Beban & Operasional Harian</span>
                    <span className="font-mono text-rose-600 font-bold">-{formatterIDR.format(cashflowData.operatingOutflows)}</span>
                  </div>
                  <div className="flex justify-between font-extrabold text-slate-800 border-t border-slate-200 pt-2">
                    <span>Kas Bersih Dari Aktivitas Operasional</span>
                    <span className={`font-mono ${cashflowData.netOperating >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                      {formatterIDR.format(cashflowData.netOperating)}
                    </span>
                  </div>
                </div>
              </div>

              {/* 2. INVESTING & RESERVE ACTIVITIES */}
              <div className="p-4">
                <p className="font-extrabold text-xs mb-2 text-blue-700">
                  2. Arus Kas Dari Aktivitas Investasi & Cadangan Aset
                </p>
                <div className="space-y-2 pl-3">
                  <div className="flex justify-between text-slate-600">
                    <span>Pencairan / Penjualan Portofolio Investasi</span>
                    <span className="font-mono text-emerald-700 font-bold">+{formatterIDR.format(cashflowData.investmentInflows)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Pembelian / Setoran Modal ke Portofolio Investasi</span>
                    <span className="font-mono text-blue-600 font-bold">-{formatterIDR.format(cashflowData.investmentOutflows)}</span>
                  </div>
                  {cashflowData.fixedAssetOutflows > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Pembelian / Akuisisi Aset Tetap</span>
                      <span className="font-mono text-blue-600 font-bold">-{formatterIDR.format(cashflowData.fixedAssetOutflows)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>Pencairan Cadangan Dana Darurat</span>
                    <span className="font-mono text-emerald-700 font-bold">+{formatterIDR.format(cashflowData.savingInflows)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Setoran Alokasi Dana Darurat</span>
                    <span className="font-mono text-blue-600 font-bold">-{formatterIDR.format(cashflowData.savingOutflows)}</span>
                  </div>
                  <div className="flex justify-between font-extrabold text-slate-800 border-t border-slate-200 pt-2">
                    <span>Kas Bersih Untuk Aktivitas Investasi & Cadangan</span>
                    <span className={`font-mono ${cashflowData.netInvesting >= 0 ? 'text-emerald-700' : 'text-blue-700'}`}>
                      {formatterIDR.format(cashflowData.netInvesting)}
                    </span>
                  </div>
                </div>
              </div>

              {/* 3. FINANCING ACTIVITIES */}
              <div className="p-4 bg-slate-50/50">
                <p className="font-extrabold text-xs mb-2 text-blue-700">
                  3. Arus Kas Dari Aktivitas Pendanaan / Pembiayaan
                </p>
                <div className="space-y-2 pl-3">
                  <div className="flex justify-between text-slate-600">
                    <span>Penerimaan / Pencairan Pinjaman Utang Baru</span>
                    <span className="font-mono text-emerald-700 font-bold">+{formatterIDR.format(cashflowData.debtProceedsInflows)}</span>
                  </div>
                  {(cashflowData.equityInflows || 0) > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <span>Setoran Modal / Injeksi Ekuitas Awal</span>
                      <span className="font-mono text-emerald-700 font-bold">+{formatterIDR.format(cashflowData.equityInflows)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-slate-600">
                    <span>Pembayaran Cicilan Pokok Utang & KPR</span>
                    <span className="font-mono text-amber-700 font-bold">-{formatterIDR.format(cashflowData.debtPaymentOutflows)}</span>
                  </div>
                  <div className="flex justify-between font-extrabold text-slate-800 border-t border-slate-200 pt-2">
                    <span>Kas Bersih Dari Aktivitas Pendanaan</span>
                    <span className={`font-mono ${cashflowData.netFinancing >= 0 ? 'text-emerald-700' : 'text-amber-700'}`}>
                      {formatterIDR.format(cashflowData.netFinancing)}
                    </span>
                  </div>
                </div>
              </div>

              {/* NON-CASH CREDIT USAGE DISCLOSURE */}
              {cashflowData.nonCashCreditOutflows > 0 && (
                <div className="p-4 bg-slate-50/70 flex justify-between items-center text-slate-600">
                  <div>
                    <span className="font-semibold text-slate-700 block">
                      Belanja Non-Kas via Kartu Kredit / PayLater (Terpisah dari Arus Kas Keluar Tunai)
                    </span>
                    <span className="text-xs text-slate-500">
                      Beban diakui di Laba Rugi; arus kas keluar dicatat saat pelunasan tagihan kartu.
                    </span>
                  </div>
                  <span className="font-mono font-bold text-slate-700">
                    {formatterIDR.format(cashflowData.nonCashCreditOutflows)}
                  </span>
                </div>
              )}

              {/* TOTAL NET CASH FLOW */}
              <div className="p-4 bg-blue-50/80 border-t-2 border-blue-200 flex justify-between items-center font-extrabold text-sm text-slate-900">
                <span>KENAIKAN / (PENURUNAN) BERSIH KAS & SETARA KAS</span>
                <span className={`font-mono text-base ${cashflowData.netCashChange >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {cashflowData.netCashChange >= 0 ? '+' : ''}{formatterIDR.format(cashflowData.netCashChange)}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW 2: REPORT - NERACA (BALANCE SHEET) */}
      {activeReport === 'balance-sheet' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Status persamaan akuntansi Neraca */}
          <div
            className={`p-4 rounded-xl border flex items-center justify-between gap-4 ${
              balanceSheetData.isBalanced === null
                ? 'bg-slate-50 border-slate-200 text-slate-700'
                : balanceSheetData.isBalanced
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            <div className="flex items-center gap-3">
              <ShieldCheck className={`h-6 w-6 shrink-0 ${balanceSheetData.isBalanced === null ? 'text-slate-500' : balanceSheetData.isBalanced ? 'text-emerald-700' : 'text-rose-700'}`} />
              <div>
                <p className="font-extrabold text-xs">
                  {balanceSheetData.isBalanced === null
                    ? 'Posisi Kekayaan Bersih (Aset − Kewajiban = Ekuitas)'
                    : balanceSheetData.isBalanced
                    ? 'Neraca Seimbang (Aset = Kewajiban + Ekuitas)'
                    : `Ada Selisih Saldo pada ${categoryLedgerSummary.unreconciledWalletCount} Rekening`}
                </p>
                <p className="text-xs text-slate-600 mt-0.5 font-mono tabular-nums">
                  Total Aset {formatterIDR.format(balanceSheetData.totalAssets)} = Kewajiban{' '}
                  {formatterIDR.format(balanceSheetData.totalLiabilities)} + Ekuitas{' '}
                  {formatterIDR.format(balanceSheetData.equity)}
                  {categoryLedgerSummary.totalWalletVariance >= 1 && (
                    <span className="ml-2 text-rose-700 font-bold">
                      · Selisih Saldo: {formatterIDR.format(categoryLedgerSummary.totalWalletVariance)}
                    </span>
                  )}
                </p>
              </div>
            </div>
            <span className={`px-3 py-1 text-white text-xs font-black rounded-lg uppercase shrink-0 ${balanceSheetData.isBalanced === null ? 'bg-slate-600' : balanceSheetData.isBalanced ? 'bg-emerald-700' : 'bg-rose-700'}`}>
              {balanceSheetData.isBalanced === null ? 'RINGKASAN' : balanceSheetData.isBalanced ? 'SEIMBANG' : 'PERLU DICEK'}
            </span>
          </div>

          {/* Balance Sheet Grid Columns */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* LEFT COLUMN: ASET (ASSETS) */}
            <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
                <h3 className="font-extrabold text-xs text-emerald-400">
                  1. ASET / HARTA (ASSETS)
                </h3>
                <span className="text-xs text-slate-300">Sisi Aktiva</span>
              </div>

              <div className="p-4 space-y-4 text-xs">
                {/* Aset Lancar / Kas */}
                <div>
                  <p className="font-bold text-slate-700 text-xs mb-2 border-b pb-1">
                    A. Aset Lancar & Kas Bank
                  </p>
                  <div className="space-y-1.5 pl-2 text-slate-600">
                    {accounts
                      .filter((a) => a.type !== 'credit-card' && a.type !== 'paylater')
                      .map((acc, index) => (
                        <div key={acc.id ? `acc-${acc.id}-${index}` : `acc-${index}`} className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <AccountBrandBadge account={acc} size="xs" />
                            <span className="truncate">{acc.name} ({acc.type.toUpperCase()})</span>
                          </span>
                          <span className="font-mono tabular-nums font-semibold shrink-0">{formatterIDR.format(acc.currentBalance)}</span>
                        </div>
                      ))}
                    <div className="flex justify-between font-bold text-slate-800 border-t pt-1 mt-1">
                      <span>Total Aset Lancar Likuid</span>
                      <span className="font-mono text-emerald-700">{formatterIDR.format(balanceSheetData.liquidAssets)}</span>
                    </div>
                    {(balanceSheetData.receivablesAssets || 0) !== 0 && (
                      <div className="flex justify-between text-slate-600 pt-1">
                        <span>Piutang Pribadi &amp; Usaha</span>
                        <span className="font-mono font-semibold">{formatterIDR.format(balanceSheetData.receivablesAssets || 0)}</span>
                      </div>
                    )}
                    {(balanceSheetData.otherAssets || 0) !== 0 && (
                      <div className="flex justify-between text-slate-600 pt-1">
                        <span>Aset Lancar / Lainnya</span>
                        <span className="font-mono font-semibold">{formatterIDR.format(balanceSheetData.otherAssets || 0)}</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* Dana Darurat */}
                <div>
                  <p className="font-bold text-slate-700 text-xs mb-2 border-b pb-1">
                    B. Cadangan Dana Darurat
                  </p>
                  <div className="space-y-1.5 pl-2 text-slate-600">
                    <div className="flex justify-between">
                      <span>Saldo Alokasi Dana Darurat</span>
                      <span className="font-mono font-semibold">{formatterIDR.format(balanceSheetData.emergencyAssets)}</span>
                    </div>
                  </div>
                </div>

                {/* Aset Investasi */}
                <div>
                  <p className="font-bold text-slate-700 text-xs mb-2 border-b pb-1">
                    C. Aset Investasi & Portofolio
                  </p>
                  <div className="space-y-1.5 pl-2 text-slate-600">
                    {investments.map((inv, index) => {
                      const legacyInv = inv as InvestmentAsset & { assetType?: string; type?: string };
                      return (
                        <div key={inv.id ? `inv-${inv.id}-${index}` : `inv-${index}`} className="flex justify-between">
                          <span>{inv.name} ({legacyInv.assetType || inv.category || legacyInv.type || 'Investasi'})</span>
                          <span className="font-mono font-semibold">{formatterIDR.format(getInvestmentEffectiveMarketValue(inv))}</span>
                        </div>
                      );
                    })}
                    {balanceSheetData.investmentFairValueAdjustment !== undefined &&
                      Math.abs(balanceSheetData.investmentFairValueAdjustment) >= 1 && (
                        <div className="pt-1.5 mt-1 border-t border-dashed border-slate-200 space-y-1 text-xs text-slate-500">
                          <div className="flex justify-between">
                            <span>Harga Perolehan / Cost Basis</span>
                            <span className="font-mono">{formatterIDR.format(balanceSheetData.investmentHistoricalCost || 0)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>Penyesuaian Nilai Pasar (MTM)</span>
                            <span className={`font-mono font-semibold ${balanceSheetData.investmentFairValueAdjustment >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {balanceSheetData.investmentFairValueAdjustment >= 0 ? '+' : ''}
                              {formatterIDR.format(balanceSheetData.investmentFairValueAdjustment)}
                            </span>
                          </div>
                        </div>
                      )}
                    <div className="flex justify-between font-bold text-slate-800 border-t pt-1 mt-1">
                      <span>Total Aset Investasi (Nilai Pasar)</span>
                      <span className="font-mono text-blue-600">{formatterIDR.format(balanceSheetData.investmentAssets)}</span>
                    </div>
                  </div>
                </div>

                {/* Aset Tetap & Ekuitas Properti KPR */}
                <div>
                  <p className="font-bold text-slate-700 text-xs mb-2 border-b pb-1">
                    D. Aset Tetap &amp; Ekuitas Properti KPR
                  </p>
                  <div className="space-y-2 pl-2 text-slate-600">
                    {syncedFixedAssets.length === 0 ? (
                      <div className="text-xs text-slate-500 italic">
                        Belum ada aset tetap atau properti KPR tercatat.
                      </div>
                    ) : (
                      syncedFixedAssets.map((fa, index) => {
                        const val = calculateFixedAssetValuation(fa, debts);
                        const statusText = fa.isKprLinked
                          ? val.isPaidOff
                            ? 'Lunas · 100% Aset Tetap'
                            : `KPR ${val.ownershipPct.toFixed(1)}% lunas`
                          : fa.category;
                        return (
                          <div key={fa.id ? `fa-${fa.id}-${index}` : `fa-${index}`} className="flex justify-between items-start gap-2">
                            <div className="min-w-0">
                              <span className="block text-slate-700 font-medium truncate">
                                {fa.name} ({statusText})
                              </span>
                              <span className="text-xs text-slate-500 font-mono tabular-nums block">
                                Basis {formatterIDR.format(val.basisValue)} · Penyesuaian{' '}
                                {val.totalNetValueChange >= 0 ? '+' : ''}
                                {formatterIDR.format(val.totalNetValueChange)}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums font-semibold shrink-0">
                              {formatterIDR.format(val.currentBookValue)}
                            </span>
                          </div>
                        );
                      })
                    )}
                    <div className="flex justify-between font-bold text-slate-800 border-t pt-1 mt-1">
                      <span>Total Nilai Buku Aset Tetap</span>
                      <span className="font-mono tabular-nums text-emerald-700">
                        {formatterIDR.format(balanceSheetData.fixedAssetsValue)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* KOMBINASI INVESTASI & ASET TETAP */}
                <div className="p-2.5 bg-blue-50/70 rounded-lg border border-blue-200/80 flex justify-between items-center text-xs font-bold text-blue-900">
                  <span>Kombinasi Portofolio Investasi &amp; Aset Tetap</span>
                  <span className="font-mono tabular-nums">
                    {formatterIDR.format(balanceSheetData.combinedInvestmentAndFixedAssets)}
                  </span>
                </div>

                {/* TOTAL ASET */}
                <div className="p-3 bg-emerald-50 rounded-lg border border-emerald-200 flex justify-between items-center font-black text-sm text-emerald-900 mt-4">
                  <span>TOTAL ASET (HARTA)</span>
                  <span className="font-mono text-base">{formatterIDR.format(balanceSheetData.totalAssets)}</span>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: KEWAJIBAN & EKUITAS (LIABILITIES & EQUITY) */}
            <div className="space-y-6">
              {/* KEWAJIBAN / UTANG */}
              <BalanceSheetLiabilitiesModule
                accounts={accounts}
                debts={debts}
                transactions={transactions}
                ledgerCreditBillsTotal={balanceSheetData.creditCardPaylaterBills}
                ledgerActiveLoansTotal={balanceSheetData.activeDebtsBalance}
                otherCurrentLiabilities={balanceSheetData.otherCurrentLiabilities}
                totalLiabilities={balanceSheetData.totalLiabilities}
                formatterIDR={formatterIDR}
              />

              {/* EKUITAS / MODAL */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
                  <h3 className="font-extrabold text-xs text-blue-300">
                    3. EKUITAS / KEKAYAAN BERSIH (EQUITY)
                  </h3>
                  <span className="text-xs text-slate-300">Sisi Pasiva (Modal)</span>
                </div>

                <div className="p-4 space-y-3 text-xs">
                  <div className="space-y-1.5 text-slate-600">
                    <div className="flex justify-between">
                      <span>Modal &amp; Akumulasi Surplus Terealisasi</span>
                      <span className="font-mono font-semibold text-slate-700">
                        {formatterIDR.format(balanceSheetData.equity - (balanceSheetData.investmentUnrealizedOci || 0))}
                      </span>
                    </div>
                    {balanceSheetData.investmentUnrealizedOci !== undefined &&
                      Math.abs(balanceSheetData.investmentUnrealizedOci) >= 1 && (
                        <div className="flex justify-between">
                          <span>Laba/Rugi Belum Terealisasi Investasi</span>
                          <span className={`font-mono font-semibold ${balanceSheetData.investmentUnrealizedOci >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {balanceSheetData.investmentUnrealizedOci >= 0 ? '+' : ''}
                            {formatterIDR.format(balanceSheetData.investmentUnrealizedOci)}
                          </span>
                        </div>
                      )}
                    <div className="flex justify-between border-t border-slate-100 pt-1.5">
                      <span>Kekayaan Bersih Terakumulasi (Net Worth)</span>
                      <span className="font-mono font-bold text-blue-600">
                        {formatterIDR.format(balanceSheetData.equity)}
                      </span>
                    </div>
                  </div>

                  <div className="p-3 bg-blue-50 rounded-lg border border-blue-200 flex justify-between items-center font-black text-xs text-blue-900 mt-2">
                    <span>TOTAL EKUITAS</span>
                    <span className="font-mono text-sm">{formatterIDR.format(balanceSheetData.equity)}</span>
                  </div>
                </div>
              </div>

              {/* TOTAL KEWAJIBAN + EKUITAS */}
              <div className="p-4 bg-slate-900 text-white rounded-xl shadow-md flex justify-between items-center font-black text-sm">
                <span>TOTAL KEWAJIBAN + EKUITAS</span>
                <span className="font-mono text-emerald-400 text-base">
                  {formatterIDR.format(balanceSheetData.totalLiabilities + balanceSheetData.equity)}
                </span>
              </div>
            </div>
          </div>

          {/* Neraca Saldo (Debit/Kredit berbasis Kategori) & Cek Kesesuaian Saldo Dompet */}
          {isPersonalMode && !showTrialBalanceInPersonal ? (
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className={`px-2 py-0.5 text-xs font-bold rounded-md ${categoryLedgerSummary.isReconciled ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
                  {categoryLedgerSummary.isReconciled ? 'Saldo Seimbang' : `${categoryLedgerSummary.unreconciledWalletCount} Rekening Selisih`}
                </span>
                <span className="text-xs text-slate-600 font-medium">
                  Rincian Neraca Saldo (Debit/Kredit) dan cek saldo rekening disembunyikan pada Mode Ringkas.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowTrialBalanceInPersonal(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer shrink-0 self-start sm:self-auto"
              >
                <span>Lihat Neraca Saldo</span>
              </button>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Tabel 1: Neraca Saldo (Format Akuntansi Debit / Kredit dari Master Kategori) */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-extrabold text-xs text-emerald-300">
                      Neraca Saldo
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Ringkasan posisi aset, kewajiban, ekuitas, pemasukan, dan pengeluaran per kategori.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 text-right">
                    {isPersonalMode && (
                      <button
                        type="button"
                        onClick={() => setShowTrialBalanceInPersonal(false)}
                        className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold transition cursor-pointer"
                      >
                        Sembunyikan
                      </button>
                    )}
                    <span
                      className={`px-2 py-0.5 text-xs font-black rounded-md uppercase ${
                        Math.abs(categoryLedgerSummary.totalTrialDebit - categoryLedgerSummary.totalTrialCredit) < 1 &&
                        categoryLedgerSummary.isReconciled
                          ? 'bg-emerald-700 text-white'
                          : 'bg-rose-700 text-white'
                      }`}
                    >
                      {Math.abs(categoryLedgerSummary.totalTrialDebit - categoryLedgerSummary.totalTrialCredit) < 1 &&
                      categoryLedgerSummary.isReconciled
                        ? 'SEIMBANG'
                        : 'PERLU DICEK'}
                    </span>
                  </div>
                </div>

                {(() => {
                  const rows = categoryLedgerSummary.trialBalanceRows;
                  const tbSlice = computePaginationSlice(rows, trialBalancePage, trialBalancePageSize);
                  const grandDebit = categoryLedgerSummary.totalTrialDebit;
                  const grandCredit = categoryLedgerSummary.totalTrialCredit;
                  const isTrialBalanced = Math.abs(grandDebit - grandCredit) < 1 && categoryLedgerSummary.isReconciled;
                  const groupColors: Record<string, string> = {
                    Aset: 'bg-emerald-100 text-emerald-800',
                    Kewajiban: 'bg-rose-100 text-rose-800',
                    Ekuitas: 'bg-blue-100 text-blue-800',
                    Pemasukan: 'bg-emerald-50 text-emerald-700',
                    Pengeluaran: 'bg-amber-100 text-amber-800',
                  };

                  return (
                    <>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200">
                            <tr>
                              <th className="px-4 py-2.5 text-left font-extrabold text-slate-600 uppercase tracking-wider text-xs">Kategori / Pos</th>
                              <th className="px-4 py-2.5 text-center font-extrabold text-slate-600 uppercase tracking-wider text-xs w-28">Kelompok</th>
                              <th className="px-4 py-2.5 text-right font-extrabold text-blue-700 uppercase tracking-wider text-xs w-36">Total Debit</th>
                              <th className="px-4 py-2.5 text-right font-extrabold text-slate-700 uppercase tracking-wider text-xs w-36">Total Kredit</th>
                              <th className="px-4 py-2.5 text-right font-extrabold text-slate-600 uppercase tracking-wider text-xs w-36">Saldo Akhir</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {tbSlice.pageItems.map((row) => {
                              const isCreditNormal =
                                row.group === 'Kewajiban' ||
                                row.group === 'Ekuitas' ||
                                row.group === 'Pemasukan';
                              const txTypeHint =
                                row.group === 'Pemasukan'
                                  ? 'income'
                                  : row.group === 'Pengeluaran'
                                    ? 'expense'
                                    : undefined;
                              return (
                                <tr key={row.key} className="hover:bg-slate-50 transition">
                                  <td className="px-4 py-2 text-slate-800 font-semibold">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <CategoryIconBadge
                                        categoryName={row.label}
                                        transactionType={txTypeHint}
                                        categories={masterCategories}
                                        size="xs"
                                      />
                                      <span className="truncate">{row.label}</span>
                                      {row.txCount !== undefined && row.txCount > 0 && (
                                        <span className="text-xs font-normal text-slate-400 shrink-0">
                                          ({row.txCount} trx)
                                        </span>
                                      )}
                                    </div>
                                  </td>
                                  <td className="px-4 py-2 text-center">
                                    <span className={`px-2 py-0.5 rounded text-xs font-bold ${groupColors[row.group] || 'bg-slate-100 text-slate-600'}`}>
                                      {row.group}
                                    </span>
                                  </td>
                                  <td className="px-4 py-2 text-right font-mono tabular-nums text-blue-700 font-semibold">
                                    {row.debit > 0 ? formatterIDR.format(row.debit) : '-'}
                                  </td>
                                  <td className="px-4 py-2 text-right font-mono tabular-nums text-slate-700 font-semibold">
                                    {row.credit > 0 ? formatterIDR.format(row.credit) : '-'}
                                  </td>
                                  <td
                                    className={`px-4 py-2 text-right font-mono tabular-nums font-black ${
                                      row.balance > 0
                                        ? isCreditNormal
                                          ? 'text-slate-800'
                                          : 'text-emerald-700'
                                        : row.balance < 0
                                          ? 'text-rose-700'
                                          : 'text-slate-500'
                                    }`}
                                  >
                                    {row.balance !== 0 ? formatterIDR.format(row.balance) : 'Rp 0'}
                                  </td>
                                </tr>
                              );
                            })}
                            <tr className="bg-slate-900 text-white font-black text-xs border-t-2 border-slate-700">
                              <td colSpan={2} className="px-4 py-3 uppercase tracking-wider">
                                TOTAL ({rows.length} POS)
                              </td>
                              <td className="px-4 py-3 text-right font-mono tabular-nums text-blue-300">
                                {formatterIDR.format(grandDebit)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-200">
                                {formatterIDR.format(grandCredit)}
                              </td>
                              <td className={`px-4 py-3 text-right font-mono tabular-nums ${isTrialBalanced ? 'text-emerald-400' : 'text-rose-400'}`}>
                                {isTrialBalanced
                                  ? 'SEIMBANG'
                                  : categoryLedgerSummary.totalWalletVariance >= 1
                                    ? `Selisih Dompet: ${formatterIDR.format(categoryLedgerSummary.totalWalletVariance)}`
                                    : `Selisih: ${formatterIDR.format(grandDebit - grandCredit)}`}
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                      <div className="px-4 pb-3 border-t border-slate-100">
                        <TablePaginationBar
                          totalItems={rows.length}
                          currentPage={tbSlice.safePage}
                          pageSize={trialBalancePageSize}
                          onPageChange={setTrialBalancePage}
                          onPageSizeChange={(size) => {
                            setTrialBalancePageSize(size);
                            setTrialBalancePage(1);
                          }}
                          pageSizeOptions={[10, 15, 25, 50]}
                          itemLabel="pos neraca saldo"
                        />
                      </div>
                    </>
                  );
                })()}
              </div>

              {/* Tabel 2: Cek Kesesuaian Saldo Rekening / Dompet */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
                <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-extrabold text-xs text-blue-300">
                      Cek Kesesuaian Saldo Rekening
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Perbandingan saldo awal dan mutasi transaksi dengan saldo tercatat di setiap rekening.
                    </p>
                  </div>
                  <span className={`px-2 py-0.5 text-xs font-black rounded-md uppercase ${categoryLedgerSummary.isReconciled ? 'bg-emerald-700 text-white' : 'bg-rose-700 text-white'}`}>
                    {categoryLedgerSummary.isReconciled ? 'SESUAI' : `${categoryLedgerSummary.unreconciledWalletCount} SELISIH`}
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-extrabold text-slate-600 uppercase tracking-wider text-xs">Rekening</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-slate-600 uppercase tracking-wider text-xs">Saldo Awal</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-emerald-700 uppercase tracking-wider text-xs">Masuk</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-rose-700 uppercase tracking-wider text-xs">Keluar</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-blue-700 uppercase tracking-wider text-xs">Saldo Hitung</th>
                        <th className="px-3 py-2.5 text-right font-extrabold text-slate-700 uppercase tracking-wider text-xs">Saldo Tercatat</th>
                        <th className="px-4 py-2.5 text-right font-extrabold text-slate-600 uppercase tracking-wider text-xs">Selisih</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {categoryLedgerSummary.walletReconciliations.map((w) => (
                        <tr key={w.accountId} className="hover:bg-slate-50 transition">
                          <td className="px-4 py-2 font-semibold text-slate-800">
                            <span>{w.accountName}</span>
                            <span className="text-xs font-normal text-slate-400 ml-1.5">({w.txCount} trx)</span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                            {formatterIDR.format(w.startingBalance - w.initialDebt)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                            {w.totalIn > 0 ? `+${formatterIDR.format(w.totalIn)}` : '-'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-rose-700 font-semibold">
                            {w.totalOut > 0 ? `-${formatterIDR.format(w.totalOut)}` : '-'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-blue-700 font-bold">
                            {formatterIDR.format(w.calculatedBalance)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-900 font-bold">
                            {formatterIDR.format(w.recordedBalance)}
                          </td>
                          <td className="px-4 py-2 text-right font-mono tabular-nums font-black">
                            {w.isReconciled ? (
                              <span className="text-emerald-700">Rp 0 (Sesuai)</span>
                            ) : (
                              <span className="text-rose-700">
                                {w.variance > 0 ? '+' : ''}
                                {formatterIDR.format(w.variance)}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}


      {/* VIEW 4: BUDGET VS REALISASI (EKSPERIMEN) */}
      {activeReport === 'budget-realization' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Summary Banner */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-1">
              <p className="text-xs text-slate-600 font-extrabold">Total Batas Anggaran</p>
              <p className="text-base font-black text-slate-800 font-mono">
                {formatterIDR.format(overallBudgetSummary.totalBudget)}
              </p>
              <p className="text-xs text-slate-500">Target Batas Pengeluaran Bulan Ini</p>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-1">
              <p className="text-xs text-slate-600 font-extrabold">Realisasi Pengeluaran</p>
              <p className="text-base font-black text-rose-700 font-mono">
                {formatterIDR.format(overallBudgetSummary.totalActual)}
              </p>
              <p className="text-xs text-slate-500">Total Pengeluaran Aktual Terjadi</p>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-1">
              <p className="text-xs text-slate-600 font-extrabold">Sisa Varian (Penghematan)</p>
              <p
                className={`text-base font-black font-mono ${
                  overallBudgetSummary.totalVariance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {overallBudgetSummary.totalVariance >= 0 ? '+' : ''}{formatterIDR.format(overallBudgetSummary.totalVariance)}
              </p>
              <p className="text-xs text-slate-500">
                {overallBudgetSummary.totalVariance >= 0 ? 'Surplus / Sisa Anggaran' : 'Over Budget (Sebut Defisit)'}
              </p>
            </div>

            <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-xs space-y-1">
              <p className="text-xs text-slate-600 font-extrabold">% Penyerapan Anggaran</p>
              <p
                className={`text-base font-black font-mono ${
                  overallBudgetSummary.overallUsage > 100
                    ? 'text-rose-700'
                    : overallBudgetSummary.overallUsage >= 90
                    ? 'text-amber-700'
                    : 'text-emerald-700'
                }`}
              >
                {overallBudgetSummary.overallUsage.toFixed(1)}%
              </p>
              <p className="text-xs text-slate-500">Tingkat Efisiensi Keseluruhan</p>
            </div>
          </div>

          {/* Budget visualization chart */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-blue-50 text-blue-600 rounded-xl">
                    <BarChart3 className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-slate-800 text-xs">
                      Perbandingan Kategori Anggaran (Budget vs Realisasi)
                    </h3>
                    <p className="text-xs text-slate-500 font-medium">
                      Target batas anggaran vs realisasi pengeluaran per kategori
                    </p>
                  </div>
                </div>
                <span className="text-xs bg-blue-50 text-blue-700 px-2.5 py-1 rounded-md font-extrabold">
                  Recharts Bar
                </span>
              </div>

              {budgetVsRealizationChartData.length === 0 ? (
                <div className="h-72 flex flex-col items-center justify-center text-center p-6 border border-dashed border-slate-200 rounded-xl bg-slate-50/50">
                  <BarChart3 className="h-10 w-10 text-slate-300 mb-2" />
                  <p className="text-xs font-bold text-slate-500">Belum Ada Kategori Anggaran</p>
                </div>
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={budgetVsRealizationChartData} margin={{ top: 15, right: 15, left: -10, bottom: 25 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                      <XAxis
                        dataKey="category"
                        tick={{ fill: '#64748b', fontSize: 10, fontWeight: 'bold' }}
                        axisLine={{ stroke: '#e2e8f0' }}
                        tickLine={false}
                        interval={0}
                        angle={-15}
                        textAnchor="end"
                      />
                      <YAxis
                        tickFormatter={(val) => (val >= 1000000 ? `${(val / 1000000).toFixed(1)}M` : `${(val / 1000).toFixed(0)}K`)}
                        tick={{ fill: '#64748b', fontSize: 10 }}
                        axisLine={{ stroke: '#e2e8f0' }}
                        tickLine={false}
                      />
                      <Tooltip
                        formatter={(val, name) => [formatterIDR.format(Number(val) || 0), String(name ?? '')]}
                        contentStyle={{
                          backgroundColor: '#ffffff',
                          borderRadius: '12px',
                          border: '1px solid #e2e8f0',
                          color: '#1e293b',
                          fontSize: '12px',
                          boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)',
                          fontWeight: 'bold',
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '11px', fontWeight: 'bold', paddingTop: '8px' }} />
                      <Bar dataKey="Target Anggaran" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="Realisasi Pengeluaran" fill="#e11d48" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
          </div>

          {/* Search bar */}
          <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm max-w-md">
            <div className="relative">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
              <input
                type="text"
                placeholder="Cari kategori anggaran..."
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setBudgetTablePage(1);
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
              />
            </div>
          </div>

          {/* Comparative Table */}
          {(() => {
            const budgetSlice = computePaginationSlice(
              budgetVsRealization,
              budgetTablePage,
              budgetTablePageSize
            );
            return (
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="p-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                  <h3 className="font-extrabold text-slate-800 text-xs">
                    Laporan Eksperimen: Perbandingan Budget vs Realisasi Pengeluaran
                  </h3>
                  <span className="text-xs text-slate-500 font-mono">Bulan Berjalan</span>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 font-bold uppercase tracking-wider text-xs border-b border-slate-200">
                        <th className="p-3">Kategori</th>
                        <th className="p-3 text-right">Anggaran (Budget)</th>
                        <th className="p-3 text-right">Realisasi (Actual)</th>
                        <th className="p-3 text-right">Varian (Sisa)</th>
                        <th className="p-3 text-center">Progress Penyerapan</th>
                        <th className="p-3 text-center">Status Varian</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {budgetSlice.pageItems.map((item, index) => (
                        <tr key={item.id ? `bvr-${item.id}-${index}` : `bvr-${item.category}-${index}`} className="hover:bg-slate-50 transition-colors font-medium text-slate-800">
                          <td className="p-3 font-extrabold text-slate-800">{item.category}</td>
                          <td className="p-3 text-right font-mono font-bold text-slate-700">
                            {formatterIDR.format(item.budgetLimit)}
                          </td>
                          <td className="p-3 text-right font-mono font-bold text-rose-600">
                            {formatterIDR.format(item.actualSpending)}
                          </td>
                          <td
                            className={`p-3 text-right font-mono font-extrabold ${
                              item.variance >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {item.variance >= 0 ? '+' : ''}{formatterIDR.format(item.variance)}
                          </td>
                          <td className="p-3 w-48">
                            <div className="space-y-1">
                              <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden border border-slate-200">
                                <div
                                  className={`h-full rounded-full transition-all duration-300 ${
                                    item.isGoalBudget
                                      ? item.usagePercent >= 100
                                        ? 'bg-emerald-500'
                                        : item.usagePercent >= 75
                                        ? 'bg-blue-500'
                                        : 'bg-amber-500'
                                      : item.usagePercent > 100
                                      ? 'bg-rose-600'
                                      : item.usagePercent >= 90
                                      ? 'bg-amber-500'
                                      : 'bg-emerald-500'
                                  }`}
                                  style={{ width: `${Math.min(100, item.usagePercent)}%` }}
                                />
                              </div>
                              <p className="text-xs text-center font-mono font-bold text-slate-600">
                                {item.usagePercent.toFixed(1)}%
                              </p>
                            </div>
                          </td>
                          <td className="p-3 text-center">
                            <span
                              className={`px-2.5 py-1 rounded-md text-xs font-extrabold border ${item.statusBg}`}
                            >
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="px-4 pb-3 border-t border-slate-100">
                  <TablePaginationBar
                    totalItems={budgetVsRealization.length}
                    currentPage={budgetSlice.safePage}
                    pageSize={budgetTablePageSize}
                    onPageChange={setBudgetTablePage}
                    onPageSizeChange={(size) => {
                      setBudgetTablePageSize(size);
                      setBudgetTablePage(1);
                    }}
                    pageSizeOptions={[10, 20, 50]}
                    itemLabel="kategori anggaran"
                  />
                </div>
              </div>
            );
          })()}
        </div>
      )}
      {activeReport === 'advanced-analytics' && (
        <div className="space-y-6 animate-fadeIn">
          <SpendingBreakdownCard
            transactions={transactions}
            kprCoaMapping={kprCoaMapping}
            masterCategories={masterCategories}
          />
          <MonthlyExpenseD3TrendChart transactions={transactions} />

          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
            <h3 className="font-black text-slate-800 text-lg mb-1">Analisis Perbandingan &amp; Intensitas Harian</h3>
            <p className="text-xs font-medium text-slate-500 mb-6">
              Perbandingan pengeluaran Tahun-ke-Tahun (YoY) dan peta intensitas belanja 30 hari terakhir. Proyeksi kas terpadu dapat dipantau di <strong>Dashboard → Tren &amp; Arus Kas</strong> serta <strong>Rasio Kesehatan CFP</strong>.
            </p>
            
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* YoY Comparison */}
              <div className="bg-slate-50 p-5 rounded-xl border border-slate-200">
                <div className="flex items-center gap-2 mb-4">
                  <BarChart3 className="h-5 w-5 text-blue-700" />
                  <h4 className="font-bold text-slate-700 text-sm">Perbandingan Pengeluaran YoY (Bulan Sama)</h4>
                </div>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={yoyComparisonData} margin={{ top: 10, right: 10, left: 20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="name" tick={{ fontSize: 10, fill: '#64748b', fontWeight: 'bold' }} axisLine={false} tickLine={false} />
                      <YAxis tickFormatter={(val) => `Rp${(val / 1000000).toFixed(1)}Jt`} tick={{ fontSize: 10, fill: '#64748b', fontWeight: 'bold' }} axisLine={false} tickLine={false} width={70} />
                      <Tooltip formatter={(val) => formatterIDR.format(Number(val) || 0)} cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }} />
                      <Legend iconType="circle" wrapperStyle={{ fontSize: '10px', fontWeight: 'bold', paddingTop: '10px' }} />
                      <Bar dataKey="Tahun Ini" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="Tahun Lalu" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <p className="text-xs text-slate-500 mt-3 text-center">Top 5 kategori pengeluaran bulan ini vs bulan yang sama tahun lalu.</p>
              </div>

              {/* Heatmap Calendar */}
              <div className="bg-slate-50 p-5 rounded-xl border border-slate-200 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 mb-4">
                    <Calendar className="h-5 w-5 text-rose-500" />
                    <h4 className="font-bold text-slate-700 text-sm">Intensitas Pengeluaran Harian (30 Hari Terakhir)</h4>
                  </div>
                  
                  <div className="bg-white p-4 rounded-xl border border-slate-200">
                    <div className="flex flex-wrap gap-1.5 justify-center md:justify-start">
                      {heatmapData.data.map((day, i) => {
                        let bgClass = "bg-slate-100"; // default empty
                        if (day.amount > 0) {
                          const ratio = day.amount / (heatmapData.maxExpense || 1);
                          if (ratio > 0.75) bgClass = "bg-rose-600";
                          else if (ratio > 0.5) bgClass = "bg-rose-500";
                          else if (ratio > 0.25) bgClass = "bg-rose-400";
                          else bgClass = "bg-rose-300";
                        }
                        return (
                          <div 
                            key={i} 
                            className={`w-6 h-6 md:w-8 md:h-8 rounded-sm ${bgClass} cursor-help transition-all hover:ring-2 ring-slate-400 ring-offset-2`}
                            title={`${day.label}: ${formatterIDR.format(day.amount)}`}
                          ></div>
                        );
                      })}
                    </div>
                    
                    <div className="mt-6 flex items-center justify-end gap-2 text-xs text-slate-600 font-bold">
                      <span>Tidak Ada / Sedikit</span>
                      <div className="flex gap-1 mx-2">
                        <div className="w-4 h-4 rounded-sm bg-slate-100"></div>
                        <div className="w-4 h-4 rounded-sm bg-rose-300"></div>
                        <div className="w-4 h-4 rounded-sm bg-rose-400"></div>
                        <div className="w-4 h-4 rounded-sm bg-rose-500"></div>
                        <div className="w-4 h-4 rounded-sm bg-rose-600"></div>
                      </div>
                      <span>Banyak</span>
                    </div>
                  </div>
                </div>
                <p className="text-xs text-slate-500 mt-3 text-center">Arahkan kursor pada kotak tanggal untuk melihat nominal pengeluaran harian.</p>
              </div>
            </div>
          </div>
        </div>
      )}

      </Suspense>
    </div>
  );
};
