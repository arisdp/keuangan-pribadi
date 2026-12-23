import React, { useState, lazy, Suspense } from 'react';
import { logger } from '../../utils/logger';
import { apiFetch } from '../../apiClient';
import { Transaction, CategoryBudget, Debt, EmergencyFundConfig, AIAnalysisResult, AIMonthlyComparisonResult, AICategoryConsolidationResult, CategoryConsolidationGroup, InvestmentAsset, Account, RecurringTransaction, SavingsGoal, InvestmentGoal, AppUiMode } from '../../types';
import { Activity, Loader2, ArrowRightLeft, ShieldCheck, AlertTriangle, ArrowUpRight, ArrowDownRight, CheckCircle2, TrendingUp, TrendingDown, PiggyBank, Wallet, Calendar, Scale, Layers, ArrowRight, GitMerge } from 'lucide-react';
import { CategoryNode, DEFAULT_CATEGORY_HIERARCHY, flattenCategoryHierarchy } from '../../categoryHierarchy';
import { classifyTransaction, isInternalTransfer, isOperatingExpense, isOperatingIncome, normalizeLedgerDateYYYYMMDD, parseLocalDate } from '../../utils/accountingEngine';
import { computeEffectiveAprForDebt } from '../../utils/debtStrategyAnalytics';
import { buildCategoryAnomalyTimeline } from '../../utils/anomalyDetection';
import { showToast } from '../../utils/toast';
import { buildUnifiedDebts } from '../../utils/unifiedDebts';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

const WhatIfSavingsSimulator = lazy(() =>
  import('../budget/WhatIfSavingsSimulator').then((m) => ({ default: m.WhatIfSavingsSimulator }))
);
const OverlimitTrendChart = lazy(() =>
  import('../debt/CreditOverlimitTrendAnalyzer').then((m) => ({ default: m.OverlimitTrendChart }))
);
const AiCategoryExpenseTrendChart = lazy(() =>
  import('./AiCategoryExpenseTrendChart').then((m) => ({ default: m.AiCategoryExpenseTrendChart }))
);
const CashFlowProjectionCard = lazy(() =>
  import('../reports/CashFlowProjectionCard').then((m) => ({ default: m.CashFlowProjectionCard }))
);
const AnomalySmartCleanupCard = lazy(() =>
  import('./AnomalySmartCleanupCard').then((m) => ({ default: m.AnomalySmartCleanupCard }))
);
const CategoryAnomalyTrendChart = lazy(() =>
  import('./CategoryAnomalyTrendChart').then((m) => ({ default: m.CategoryAnomalyTrendChart }))
);
const AnomalyDistributionPieChart = lazy(() =>
  import('./AnomalyDistributionPieChart').then((m) => ({ default: m.AnomalyDistributionPieChart }))
);
const AnomalyHistoryChatBox = lazy(() =>
  import('./AnomalyHistoryChatBox').then((m) => ({ default: m.AnomalyHistoryChatBox }))
);
const AiBudgetProjectionCard = lazy(() =>
  import('./AiBudgetProjectionCard').then((m) => ({ default: m.AiBudgetProjectionCard }))
);
const AiFinancialInsightsCard = lazy(() =>
  import('./AiFinancialInsightsCard').then((m) => ({ default: m.AiFinancialInsightsCard }))
);
const ExpenseHierarchyTreemapCard = lazy(() =>
  import('../reports/ExpenseHierarchyTreemapCard').then((m) => ({ default: m.ExpenseHierarchyTreemapCard }))
);
const AiFinancialGoalTrackerCard = lazy(() =>
  import('./AiFinancialGoalTrackerCard').then((m) => ({ default: m.AiFinancialGoalTrackerCard }))
);
const AiDebtStrategyDeepPanel = lazy(() =>
  import('./AiDebtStrategyDeepPanel').then((m) => ({ default: m.AiDebtStrategyDeepPanel }))
);
const AiCashflowDebtAllocationCard = lazy(() =>
  import('./AiCashflowDebtAllocationCard').then((m) => ({ default: m.AiCashflowDebtAllocationCard }))
);
import {
  BackupDetailsDrawer,
  FinancialSummaryModalButton,
  MiniSparklineStatsRow,
  SpringGlowCard,
} from '../ui/SpringGlowCard';

interface AiAnalysisTabProps {
  transactions: Transaction[];
  budgets: CategoryBudget[];
  accounts?: Account[];
  recurringTransactions?: RecurringTransaction[];
  debts: Debt[];
  emergencyConfig: EmergencyFundConfig;
  emergencyBalance: number;
  investments: InvestmentAsset[];
  masterCategories?: CategoryNode[];
  savingsGoals?: SavingsGoal[];
  investmentGoals?: InvestmentGoal[];
  uiMode?: AppUiMode;
  externalCleanupTarget?: {
    category?: string;
    startDate?: string;
    endDate?: string;
    nonce: number;
  } | null;
  onApplyBudgetSuggestion: (category: string, recommendedLimit: number) => void;
  onBatchApplyBudgets?: (items: Array<{ category: string; limit: number }>) => void;
  onApplyGoalAllocation?: (params: {
    category: string;
    monthlyLimit: number;
    budgetType: 'saving' | 'investment';
    investmentGoalId?: string;
    goalTitle: string;
  }) => void;
  onConsolidateCategories?: (sourceCategories: string[], targetCategory: string) => void;
  onReassignTransactionCategories?: (transactionIds: string[], targetCategory: string) => void;
  onBatchReassignTransactionCategories?: (
    assignments: Array<{ transactionIds: string[]; targetCategory: string }>
  ) => void;
  onApplyDebtStrategy?: (params: {
    strategy: 'avalanche' | 'snowball';
    extraMonthly: number;
    targetPriorityName?: string;
    navigateToDebtsTab?: boolean;
  }) => void;
}

export interface DebtPayoffItem {
  id: string;
  name: string;
  balance: number;
  interestRate: number;
  minPayment: number;
  purpose: string;
  payoffMonth: number;
  payoffDateStr: string;
  totalInterestForDebt: number;
  rank: number;
}

export interface DebtPayoffSimulationResult {
  strategy: 'snowball' | 'avalanche';
  totalMonths: number;
  years: number;
  remMonths: number;
  totalInterestPaid: number;
  totalPaid: number;
  debtSequence: DebtPayoffItem[];
}

export function runDebtPayoffSimulation(
  debtsList: Debt[],
  extraMonthly: number,
  strategy: 'snowball' | 'avalanche'
): DebtPayoffSimulationResult {
  const activeDebts = debtsList
    .filter((d) => d.balance > 0)
    .map((d) => {
      const { effectiveApr } = computeEffectiveAprForDebt(d);
      const monthlyRate = Math.max(0, effectiveApr) / 100 / 12;
      const firstMonthInterest = d.balance * monthlyRate;
      const baseMin = Math.max(0, d.minPayment || 0);
      // Negative amortization guard (matching debtAcceleration.ts): ensure principal is gradually amortized
      const guardedMin =
        firstMonthInterest > 0 && baseMin <= firstMonthInterest
          ? Math.ceil(firstMonthInterest) + Math.max(10_000, Math.round(d.balance * 0.001))
          : baseMin;
      return {
        id: d.id,
        name: d.name,
        balance: d.balance,
        originalBalance: d.balance,
        interestRate: effectiveApr,
        minPayment: guardedMin,
        purpose: d.purpose || 'consumptive',
        payoffMonth: 0,
        totalInterestForDebt: 0,
      };
    });

  if (activeDebts.length === 0) {
    return {
      strategy,
      totalMonths: 0,
      years: 0,
      remMonths: 0,
      totalInterestPaid: 0,
      totalPaid: 0,
      debtSequence: [],
    };
  }

  // Sort based on strategy
  if (strategy === 'snowball') {
    // Smallest balance first
    activeDebts.sort((a, b) => a.balance - b.balance);
  } else {
    // Highest interest rate first
    activeDebts.sort((a, b) => b.interestRate - a.interestRate);
  }

  const simDebts = activeDebts.map((d) => ({ ...d }));
  let month = 0;
  let totalInterestPaid = 0;
  let totalPaid = 0;
  const maxMonths = 360; // 30 years cap

  const totalMonthlyBudget =
    simDebts.reduce((s, d) => s + Math.max(0, d.minPayment), 0) + Math.max(0, extraMonthly);

  while (simDebts.some((d) => d.balance > 0) && month < maxMonths) {
    month++;

    // 1. Accrue interest for this month
    for (const debt of simDebts) {
      if (debt.balance > 0) {
        const monthlyRate = (debt.interestRate || 0) / 100 / 12;
        const interest = debt.balance * monthlyRate;
        debt.balance += interest;
        debt.totalInterestForDebt += interest;
        totalInterestPaid += interest;
      }
    }

    // 2. Minimum payments across active debts (track actual minimum cash paid for rollover)
    let paidMinimums = 0;
    for (const debt of simDebts) {
      if (debt.balance > 0) {
        const pay = Math.min(debt.balance, Math.max(0, debt.minPayment));
        debt.balance -= pay;
        totalPaid += pay;
        paidMinimums += pay;
        if (debt.balance <= 0 && debt.payoffMonth === 0) {
          debt.balance = 0;
          debt.payoffMonth = month;
        }
      }
    }

    // 3. Rollover freed minimums + extraMonthly, cascading across active priority debts
    let extraRemaining = Math.max(0, totalMonthlyBudget - paidMinimums);
    for (const debt of simDebts) {
      if (debt.balance > 0 && extraRemaining > 0) {
        const extraPay = Math.min(debt.balance, extraRemaining);
        debt.balance -= extraPay;
        totalPaid += extraPay;
        extraRemaining -= extraPay;
        if (debt.balance <= 0 && debt.payoffMonth === 0) {
          debt.balance = 0;
          debt.payoffMonth = month;
        }
      }
    }
  }

  const years = Math.floor(month / 12);
  const remMonths = month % 12;

  const debtSequence = simDebts.map((d, idx) => {
    const targetDate = new Date();
    targetDate.setMonth(targetDate.getMonth() + (d.payoffMonth || month));
    const payoffDateStr = targetDate.toLocaleDateString('id-ID', {
      month: 'long',
      year: 'numeric',
    });

    return {
      id: d.id,
      name: d.name,
      balance: d.originalBalance,
      interestRate: d.interestRate,
      minPayment: d.minPayment,
      purpose: d.purpose,
      payoffMonth: d.payoffMonth || month,
      payoffDateStr,
      totalInterestForDebt: Math.round(d.totalInterestForDebt),
      rank: idx + 1,
    };
  });

  return {
    strategy,
    totalMonths: month,
    years,
    remMonths,
    totalInterestPaid: Math.round(totalInterestPaid),
    totalPaid: Math.round(totalPaid),
    debtSequence,
  };
}

export const AiAnalysisTab: React.FC<AiAnalysisTabProps> = ({
  transactions,
  budgets,
  accounts = [],
  recurringTransactions = [],
  debts,
  emergencyConfig,
  emergencyBalance,
  investments = [],
  masterCategories = [],
  savingsGoals = [],
  investmentGoals = [],
  externalCleanupTarget = null,
  onApplyBudgetSuggestion,
  onBatchApplyBudgets,
  onApplyGoalAllocation,
  onConsolidateCategories,
  onReassignTransactionCategories,
  onBatchReassignTransactionCategories,
  onApplyDebtStrategy,
}) => {
  const formatterIDR = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  });

  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AIAnalysisResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cleanupMonthFilter, setCleanupMonthFilter] = useState<{
    ym: string;
    nonce: number;
  } | null>(null);
  const [cleanupCategoryFilter, setCleanupCategoryFilter] = useState<{
    category?: string;
    startDate?: string;
    endDate?: string;
    nonce: number;
  } | null>(null);

  const [aiSubTab, setAiSubTab] = useState<'insights' | 'anomalies' | 'projections' | 'strategy'>('insights');
  const [anomalyView, setAnomalyView] = useState<'charts' | 'cleanup'>('charts');
  const [expenseVisualMode, setExpenseVisualMode] = useState<'trend' | 'treemap'>('trend');

  React.useEffect(() => {
    if (!externalCleanupTarget) return;
    setAiSubTab('anomalies');
    setAnomalyView('cleanup');
    setCleanupCategoryFilter(externalCleanupTarget);
  }, [externalCleanupTarget]);

  // Anomaly detection states
  const [anomalyLoading, setAnomalyLoading] = useState(false);
  const [anomalyResult, setAnomalyResult] = useState<{
    status: string;
    analysisPeriod?: string;
    unusualTransactionsCount?: number;
    anomalies: Array<{
      category: string;
      currentMonthAmount: number;
      previousAverageAmount: number;
      increasePercentage: number;
      severity: 'high' | 'medium' | 'low';
      explanation: string;
      recommendation: string;
    }>;
    overallAssessment: string;
    aiAdvice: string;
  } | null>(null);
  const [anomalyError, setAnomalyError] = useState<string | null>(null);

  // Monthly comparison states
  const [compareLoading, setCompareLoading] = useState(false);
  const [compareResult, setCompareResult] = useState<AIMonthlyComparisonResult | null>(null);
  const [compareError, setCompareError] = useState<string | null>(null);

  // 3-month trend and savings recommendations states
  const [trendLoading, setTrendLoading] = useState(false);
  const [trendResult, setTrendResult] = useState<{
    currentMonthName: string;
    threeMonthsRangeName: string;
    totalCurrentExpense: number;
    totalThreeMonthAvg: number;
    totalDifference: number;
    percentageVsAvg: number;
    trendStatus: 'Meningkat' | 'Penghematan' | 'Stabil';
    overallTrendSummary: string;
    categoryAnalyses: Array<{
      category: string;
      currentMonthAmount: number;
      threeMonthAvgAmount: number;
      budgetLimit: number;
      budgetDiff: number;
      percentageVsAvg: number;
      status: 'Membengkak' | 'Hemat' | 'Sesuai Target';
      savingsRecommendation: string;
    }>;
    topSavingsRecommendations: Array<{
      title: string;
      category: string;
      potentialSavingsAmount: number;
      actionPlan: string;
    }>;
    generalTips: string[];
  } | null>(null);
  const [trendError, setTrendError] = useState<string | null>(null);

  // Category consolidation scanner states
  const [consolidationLoading, setConsolidationLoading] = useState(false);
  const [consolidationResult, setConsolidationResult] = useState<AICategoryConsolidationResult | null>(null);
  const [consolidationError, setConsolidationError] = useState<string | null>(null);
  const [appliedGroupIds, setAppliedGroupIds] = useState<string[]>([]);

  // Two-category area chart comparison states
  const [compareTwoCategoriesEnabled, setCompareTwoCategoriesEnabled] = useState<boolean>(false);
  const [primaryComparisonCategory, setPrimaryComparisonCategory] = useState<string>('');
  const [anomalyComparisonCategory, setAnomalyComparisonCategory] = useState<string>('');

  const twoCategoryComparisonData = React.useMemo(() => {
    const timeline = buildCategoryAnomalyTimeline({ transactions, budgets, monthCount: 6 });
    const expenseTotalsByCategory = new Map<string, number>();
    const monthlyAmountsByCategory = new Map<string, Map<string, number>>();

    transactions.forEach((tx) => {
      if (!isOperatingExpense(tx)) return;
      const cat = (tx.category || 'Lainnya').trim();
      const absAmt = Math.abs(Number(tx.amount) || 0);
      if (absAmt <= 0) return;

      expenseTotalsByCategory.set(cat, (expenseTotalsByCategory.get(cat) || 0) + absAmt);

      const ymd = normalizeLedgerDateYYYYMMDD(tx.date);
      const ym = ymd ? ymd.slice(0, 7) : '';
      if (!ym) return;
      if (!monthlyAmountsByCategory.has(cat)) {
        monthlyAmountsByCategory.set(cat, new Map());
      }
      const mMap = monthlyAmountsByCategory.get(cat)!;
      mMap.set(ym, (mMap.get(ym) || 0) + absAmt);
    });

    const allExpenseCategories = Array.from(expenseTotalsByCategory.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([cat]) => cat);

    const anomalyCategoryNames = timeline.topCategories.map((c) => c.category);
    const aiAnomalyNames = (anomalyResult?.anomalies || []).map((a) => a.category).filter(Boolean);
    const combinedAnomalyCandidates = Array.from(new Set([...aiAnomalyNames, ...anomalyCategoryNames, ...allExpenseCategories]));

    const effectivePrimary =
      primaryComparisonCategory && allExpenseCategories.includes(primaryComparisonCategory)
        ? primaryComparisonCategory
        : allExpenseCategories[0] || '';

    const defaultAnomaly =
      combinedAnomalyCandidates.find((c) => c !== effectivePrimary) ||
      allExpenseCategories[1] ||
      effectivePrimary;

    const effectiveAnomaly =
      anomalyComparisonCategory && allExpenseCategories.includes(anomalyComparisonCategory)
        ? anomalyComparisonCategory
        : defaultAnomaly;

    const primaryMonthMap = monthlyAmountsByCategory.get(effectivePrimary) || new Map<string, number>();
    const anomalyMonthMap = monthlyAmountsByCategory.get(effectiveAnomaly) || new Map<string, number>();

    const series = timeline.series.map((pt) => {
      const primaryAmount = primaryMonthMap.get(pt.ym) || 0;
      const anomalyAmount = anomalyMonthMap.get(pt.ym) || 0;
      return {
        ym: pt.ym,
        monthLabel: pt.monthLabel,
        primaryAmount,
        anomalyAmount,
        difference: primaryAmount - anomalyAmount,
        primarySpikePct: pt.categorySpikePct?.[effectivePrimary],
        anomalySpikePct: pt.categorySpikePct?.[effectiveAnomaly],
      };
    });

    const primaryTotal = series.reduce((s, p) => s + p.primaryAmount, 0);
    const anomalyTotal = series.reduce((s, p) => s + p.anomalyAmount, 0);

    return {
      allExpenseCategories,
      anomalyCategorySet: new Set([...aiAnomalyNames, ...anomalyCategoryNames]),
      effectivePrimary,
      effectiveAnomaly,
      series,
      primaryTotal,
      anomalyTotal,
      primaryAvg: series.length > 0 ? primaryTotal / series.length : 0,
      anomalyAvg: series.length > 0 ? anomalyTotal / series.length : 0,
    };
  }, [transactions, budgets, anomalyResult, primaryComparisonCategory, anomalyComparisonCategory]);

  const masterCategoryNames = React.useMemo(() => {
    const sourceHierarchy =
      masterCategories && masterCategories.length > 0 ? masterCategories : DEFAULT_CATEGORY_HIERARCHY;
    const flattened = flattenCategoryHierarchy(sourceHierarchy);
    return Array.from(
      new Set(
        flattened
          .filter((node) => node.type === 'item')
          .map((node) => node.name.trim())
          .filter(Boolean)
      )
    );
  }, [masterCategories]);

  const categoryFragmentationMetrics = React.useMemo(() => {
    const scannableTxs = transactions.filter(
      (t) =>
        !t.isAdjustment &&
        !isInternalTransfer(t) &&
        classifyTransaction(t) !== 'debt_proceeds'
    );
    const masterLowerSet = new Set(masterCategoryNames.map((n) => n.toLowerCase()));
    const catStats = new Map<string, { name: string; count: number; total: number; isMaster: boolean }>();

    for (const tx of scannableTxs) {
      const catName = String(tx.category || 'Lainnya').trim();
      const key = catName.toLowerCase();
      const existing = catStats.get(key) || {
        name: catName,
        count: 0,
        total: 0,
        isMaster: masterLowerSet.has(key),
      };
      existing.count += 1;
      existing.total += Math.abs(Number(tx.amount) || 0);
      catStats.set(key, existing);
    }

    const entries = Array.from(catStats.values());
    const nonMasterCategories = entries.filter((e) => !e.isMaster);
    const lowFrequencyCategories = entries.filter((e) => !e.isMaster && e.count <= 2);

    return {
      totalScannedTx: scannableTxs.length,
      uniqueCategoriesCount: entries.length,
      nonMasterCount: nonMasterCategories.length,
      lowFrequencyCount: lowFrequencyCategories.length,
      nonMasterSamples: nonMasterCategories.slice(0, 6).map((c) => c.name),
    };
  }, [transactions, masterCategoryNames]);

  const handleRunCategoryConsolidation = async () => {
    setConsolidationLoading(true);
    setConsolidationError(null);
    setAppliedGroupIds([]);
    try {
      const response = await apiFetch('/api/analyze-category-consolidation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          transactions,
          masterCategoryNames,
          budgets,
        }),
      });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'Gagal memindai fragmentasi kategori transaksi.');
      }
      const data: AICategoryConsolidationResult = await response.json();
      setConsolidationResult(data);
    } catch (err: unknown) {
      logger.error('AI analysis request failed');
      setConsolidationError(
        err instanceof Error ? err.message : 'Gagal tersambung ke layanan konsolidasi kategori AI.'
      );
    } finally {
      setConsolidationLoading(false);
    }
  };

  const handleApplyConsolidationGroup = (group: CategoryConsolidationGroup) => {
    if (!onConsolidateCategories) return;
    if (appliedGroupIds.includes(group.id)) return;
    const sources = group.sourceCategories.map((s) => s.name).filter(Boolean);
    if (sources.length === 0) return;
    onConsolidateCategories(sources, group.targetMasterCategory);
    setAppliedGroupIds((prev) => (prev.includes(group.id) ? prev : [...prev, group.id]));
  };

  const handleApplyAllConsolidations = () => {
    if (!onConsolidateCategories || !consolidationResult) return;
    const pendingGroups = consolidationResult.consolidationGroups.filter(
      (g) => !appliedGroupIds.includes(g.id)
    );
    if (pendingGroups.length === 0) {
      showToast({
        type: 'info',
        title: 'Semua Rekomendasi Sudah Diterapkan',
        message: 'Tidak ada kelompok kategori tersisa untuk digabungkan.',
      });
      return;
    }

    pendingGroups.forEach((grp) => {
      const sources = grp.sourceCategories.map((s) => s.name).filter(Boolean);
      if (sources.length > 0) {
        onConsolidateCategories(sources, grp.targetMasterCategory);
      }
    });

    setAppliedGroupIds((prev) => [
      ...prev,
      ...pendingGroups.map((g) => g.id).filter((id) => !prev.includes(id)),
    ]);
  };

  const handleRun3MonthTrend = async () => {
    setTrendLoading(true);
    setTrendError(null);
    try {
      const response = await apiFetch('/api/analyze-3month-trend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactions, budgets }),
      });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'Gagal menganalisis tren pengeluaran 3 bulanan.');
      }
      const data = await response.json();
      setTrendResult(data);
    } catch (err: unknown) {
      logger.error('AI analysis request failed');
      setTrendError(
        err instanceof Error ? err.message : 'Gagal tersambung ke layanan analisis tren AI Gemini.'
      );
    } finally {
      setTrendLoading(false);
    }
  };

  const handleRunMonthlyComparison = async () => {
    setCompareLoading(true);
    setCompareError(null);
    try {
      const response = await apiFetch('/api/compare-monthly-expenses', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactions, budgets }),
      });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'Gagal melakukan perbandingan pengeluaran bulanan.');
      }
      const data = await response.json();
      setCompareResult(data);
    } catch (err: unknown) {
      logger.error('AI analysis request failed');
      setCompareError(
        err instanceof Error ? err.message : 'Gagal tersambung ke layanan komparasi bulanan AI Gemini.'
      );
    } finally {
      setCompareLoading(false);
    }
  };

  const handleRunAnomalyDetection = async () => {
    setAnomalyLoading(true);
    setAnomalyError(null);
    try {
      const response = await apiFetch('/api/detect-anomalies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactions, budgets }),
      });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'Gagal mendeteksi anomali pengeluaran.');
      }
      const data = await response.json();
      setAnomalyResult(data);
    } catch (err: unknown) {
      logger.error('AI analysis request failed');
      setAnomalyError(
        err instanceof Error ? err.message : 'Gagal tersambung ke layanan deteksi anomali AI.'
      );
    } finally {
      setAnomalyLoading(false);
    }
  };

  // Automatic weekly and monthly expense audit with spike notifications
  const weeklyMonthlyAudit = React.useMemo(() => {
    const expenseTxs = transactions.filter((t) => isOperatingExpense(t));
    if (expenseTxs.length === 0) {
      return {
        currentWeekTotal: 0,
        prevWeekAvgTotal: 0,
        currentMonthTotal: 0,
        prevMonthAvgTotal: 0,
        categoryAudit: [],
        spikes: [],
      };
    }

    const getTxTime = (tx: Transaction) => parseLocalDate(tx.date)?.getTime() ?? 0;
    const dates = expenseTxs.map(getTxTime).filter(Boolean).sort((a, b) => b - a);
    const latestMs = dates[0] || Date.now();
    const ONE_DAY = 24 * 60 * 60 * 1000;

    const currentWeekTxs = expenseTxs.filter(t => {
      const diff = latestMs - getTxTime(t);
      return diff >= 0 && diff < 7 * ONE_DAY;
    });

    const prev3WeeksTxs = expenseTxs.filter(t => {
      const diff = latestMs - getTxTime(t);
      return diff >= 7 * ONE_DAY && diff < 28 * ONE_DAY;
    });

    const currentWeekTotal = currentWeekTxs.reduce((s, t) => s + Math.abs(t.amount), 0);
    const prev3WeeksTotal = prev3WeeksTxs.reduce((s, t) => s + Math.abs(t.amount), 0);
    const prevWeekAvgTotal = Math.round(prev3WeeksTotal / 3);

    const currentMonthTxs = expenseTxs.filter(t => {
      const diff = latestMs - getTxTime(t);
      return diff >= 0 && diff < 30 * ONE_DAY;
    });

    const prev2MonthsTxs = expenseTxs.filter(t => {
      const diff = latestMs - getTxTime(t);
      return diff >= 30 * ONE_DAY && diff < 90 * ONE_DAY;
    });

    const currentMonthTotal = currentMonthTxs.reduce((s, t) => s + Math.abs(t.amount), 0);
    const prev2MonthsTotal = prev2MonthsTxs.reduce((s, t) => s + Math.abs(t.amount), 0);
    const prevMonthAvgTotal = Math.round(prev2MonthsTotal / 2);

    const categories = Array.from(new Set(expenseTxs.map(t => String(t.category))));

    const categoryAudit = categories.map(cat => {
      const catLower = String(cat).toLowerCase();
      const curWeekCatAmount = currentWeekTxs
        .filter(t => String(t.category).toLowerCase() === catLower)
        .reduce((s, t) => s + Math.abs(t.amount), 0);

      const prev3WeekCatAmount = prev3WeeksTxs
        .filter(t => String(t.category).toLowerCase() === catLower)
        .reduce((s, t) => s + Math.abs(t.amount), 0);

      const prevWeekCatAvg = Math.round(prev3WeekCatAmount / 3);

      const curMonthCatAmount = currentMonthTxs
        .filter(t => String(t.category).toLowerCase() === catLower)
        .reduce((s, t) => s + Math.abs(t.amount), 0);

      const prev2MonthCatAmount = prev2MonthsTxs
        .filter(t => String(t.category).toLowerCase() === catLower)
        .reduce((s, t) => s + Math.abs(t.amount), 0);

      const prevMonthCatAvg = Math.round(prev2MonthCatAmount / 2);

      const spikeRatio = prevWeekCatAvg > 0 ? (curWeekCatAmount / prevWeekCatAvg) : (curWeekCatAmount > 100000 ? 2 : 1);
      const spikePercentage = Math.round((spikeRatio - 1) * 100);
      const isSpike = (spikeRatio >= 1.30 && curWeekCatAmount >= 100000) || (prevWeekCatAvg === 0 && curWeekCatAmount >= 250000);

      return {
        category: cat,
        curWeekCatAmount,
        prevWeekCatAvg,
        curMonthCatAmount,
        prevMonthCatAvg,
        spikeRatio,
        spikePercentage,
        isSpike,
        diffWeekAmount: curWeekCatAmount - prevWeekCatAvg,
      };
    }).filter(c => c.curWeekCatAmount > 0 || c.prevWeekCatAvg > 0);

    const spikes = categoryAudit.filter(c => c.isSpike);

    return {
      currentWeekTotal,
      prevWeekAvgTotal,
      currentMonthTotal,
      prevMonthAvgTotal,
      categoryAudit,
      spikes,
    };
  }, [transactions]);

  // Debt structure analysis and payoff strategy states
  const [extraDebtPayoff, setExtraDebtPayoff] = useState<number>(500000);

  const debtAnalysis = React.useMemo(() => {
    const activeDebts = buildUnifiedDebts(debts, accounts, {
      activeOnly: true,
      appendBillSuffix: true,
    });
    const totalDebtBalance = activeDebts.reduce((sum, d) => sum + d.balance, 0);
    const totalMinPayment = activeDebts.reduce((sum, d) => sum + (d.minPayment || 0), 0);

    const weightedInterestSum = activeDebts.reduce((sum, d) => sum + (d.balance * (d.interestRate || 0)), 0);
    const avgInterestRate = totalDebtBalance > 0 ? (weightedInterestSum / totalDebtBalance) : 0;

    const highInterestDebts = activeDebts.filter((d) => (d.interestRate || 0) >= 15);
    const consumptiveDebts = activeDebts.filter((d) => d.purpose === 'consumptive');
    const productiveDebts = activeDebts.filter((d) => d.purpose === 'productive');

    const avalancheSim = runDebtPayoffSimulation(activeDebts, extraDebtPayoff, 'avalanche');
    const snowballSim = runDebtPayoffSimulation(activeDebts, extraDebtPayoff, 'snowball');

    const interestSavedByAvalanche = Math.max(0, snowballSim.totalInterestPaid - avalancheSim.totalInterestPaid);
    const monthsSavedByAvalanche = Math.max(0, snowballSim.totalMonths - avalancheSim.totalMonths);

    const recommendedStrategy: 'avalanche' | 'snowball' = 
      interestSavedByAvalanche > 100000 ? 'avalanche' : 'snowball';

    return {
      activeDebts,
      totalDebtBalance,
      totalMinPayment,
      avgInterestRate,
      highInterestDebts,
      consumptiveDebts,
      productiveDebts,
      avalancheSim,
      snowballSim,
      interestSavedByAvalanche,
      monthsSavedByAvalanche,
      recommendedStrategy,
    };
  }, [debts, accounts, extraDebtPayoff]);

  const handleRunAnalysis = async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await apiFetch('/api/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          transactions,
          budgets,
          debts,
          emergencyFund: {
            config: emergencyConfig,
            currentBalance: emergencyBalance,
          },
          investments,
        }),
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || 'Terjadi kesalahan saat memproses data keuangan.');
      }

      const data = await response.json();
      setResult(data);
    } catch (err: unknown) {
      logger.error('AI analysis request failed');
      setError(err instanceof Error ? err.message : 'Gagal tersambung dengan asisten AI Gemini.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Introduction Card */}
      <SpringGlowCard accent="blue" className="text-white overflow-hidden">
        <div className="relative space-y-4 max-w-3xl">
          <div className="inline-flex items-center gap-2 bg-blue-500/20 text-blue-200 px-3 py-1 rounded-md text-xs font-semibold">
            <Activity className="h-3.5 w-3.5 text-blue-300" />
            Asisten Analis Keuangan
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            Analisis Pengeluaran & Rekomendasi Anggaran
          </h2>
          <p className="text-xs sm:text-sm text-blue-200 leading-relaxed">
            Asisten AI kami akan membaca seluruh log transaksi bulanan Anda, membandingkan pengeluaran riil terhadap batas anggaran kategori, menilai rasio hutang serta target dana darurat, dan merancang strategi disiplin finansial terbaik yang dirancang khusus untuk kondisi keuangan Anda.
          </p>

          <div className="pt-2 flex flex-wrap gap-2.5">
            <button
              onClick={() => {
                setAiSubTab('insights');
                handleRunAnalysis();
              }}
              disabled={loading}
              className="flex items-center gap-2 bg-white hover:bg-blue-50 text-slate-950 disabled:bg-slate-800 disabled:text-slate-500 font-bold px-4 py-2.5 rounded-xl text-xs transition cursor-pointer whitespace-nowrap shrink-0 disabled:cursor-not-allowed"
            >
              {loading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
                  Menganalisis Data...
                </>
              ) : (
                <>
                  <Activity className="h-4 w-4 text-blue-600" />
                  Mulai Analisis AI
                </>
              )}
            </button>

            <button
              onClick={() => {
                setAiSubTab('insights');
                handleRunMonthlyComparison();
              }}
              disabled={compareLoading}
              className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white disabled:bg-slate-800 disabled:text-slate-500 font-bold px-4 py-2.5 rounded-xl text-xs transition cursor-pointer whitespace-nowrap shrink-0 disabled:cursor-not-allowed"
            >
              {compareLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  Membandingkan...
                </>
              ) : (
                <>
                  <Calendar className="h-4 w-4 text-blue-200" />
                  Komparasi Bulanan
                </>
              )}
            </button>

            <button
              onClick={() => {
                setAiSubTab('anomalies');
                handleRunAnomalyDetection();
              }}
              disabled={anomalyLoading}
              className="flex items-center gap-2 bg-rose-600 hover:bg-rose-700 text-white disabled:bg-slate-800 disabled:text-slate-500 font-bold px-4 py-2.5 rounded-xl text-xs transition cursor-pointer whitespace-nowrap shrink-0 disabled:cursor-not-allowed"
            >
              {anomalyLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  Mendeteksi Anomali...
                </>
              ) : (
                <>
                  <AlertTriangle className="h-4 w-4 text-amber-200" />
                  Deteksi Anomali
                </>
              )}
            </button>

            <button
              onClick={() => {
                setAiSubTab('insights');
                handleRun3MonthTrend();
              }}
              disabled={trendLoading}
              className="flex items-center gap-2 bg-emerald-700 hover:bg-emerald-800 text-white disabled:bg-slate-800 disabled:text-slate-500 font-bold px-4 py-2.5 rounded-xl text-xs transition cursor-pointer whitespace-nowrap shrink-0 disabled:cursor-not-allowed"
            >
              {trendLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-white" />
                  Menganalisis Tren...
                </>
              ) : (
                <>
                  <TrendingUp className="h-4 w-4 text-emerald-200" />
                  Tren 3 Bulan
                </>
              )}
            </button>

            <button
              onClick={() => {
                setAiSubTab('anomalies');
                handleRunCategoryConsolidation();
                setTimeout(() => {
                  document.getElementById('category-consolidation-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }, 120);
              }}
              disabled={consolidationLoading}
              className="flex items-center gap-2 bg-amber-400 hover:bg-amber-300 text-slate-950 disabled:bg-slate-800 disabled:text-slate-500 font-extrabold px-4 py-2.5 rounded-xl text-xs transition cursor-pointer whitespace-nowrap shrink-0 disabled:cursor-not-allowed"
            >
              {consolidationLoading ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-slate-950" />
                  Memindai...
                </>
              ) : (
                <>
                  <GitMerge className="h-4 w-4 text-slate-900" />
                  Pindai Kategori
                </>
              )}
            </button>

            {(result || anomalyResult || compareResult || trendResult || consolidationResult) && (
              <button
                onClick={() => {
                  setResult(null);
                  setAnomalyResult(null);
                  setCompareResult(null);
                  setTrendResult(null);
                  setConsolidationResult(null);
                  setAppliedGroupIds([]);
                }}
                className="bg-slate-800/40 hover:bg-slate-800/60 text-slate-200 text-xs px-4 py-2.5 rounded-xl border border-slate-700/50 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                Reset Hasil
              </button>
            )}
          </div>
        </div>

        <MiniSparklineStatsRow
          className="mt-5 pt-4 border-t border-slate-800/80"
          items={(() => {
            const now = new Date();
            const monthKeys: string[] = [];
            for (let i = 5; i >= 0; i--) {
              const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
              monthKeys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
            }
            const incByMonth = new Map<string, number>(monthKeys.map((k) => [k, 0]));
            const expByMonth = new Map<string, number>(monthKeys.map((k) => [k, 0]));

            transactions.forEach((tx) => {
              const norm = normalizeLedgerDateYYYYMMDD(tx.date);
              if (!norm) return;
              const ym = norm.slice(0, 7);
              if (!incByMonth.has(ym)) return;
              const amt = Math.abs(Number(tx.amount) || 0);
              if (isOperatingIncome(tx)) {
                incByMonth.set(ym, (incByMonth.get(ym) || 0) + amt);
              } else if (isOperatingExpense(tx)) {
                expByMonth.set(ym, (expByMonth.get(ym) || 0) + amt);
              }
            });

            const incSeries = monthKeys.map((k) => incByMonth.get(k) || 0);
            const expSeries = monthKeys.map((k) => expByMonth.get(k) || 0);
            const netSeries = monthKeys.map((_, idx) => incSeries[idx] - expSeries[idx]);

            const formatMoM = (arr: number[]) => {
              const curr = arr[arr.length - 1] || 0;
              const prev = arr[arr.length - 2] || 0;
              if (prev === 0) return '6 bln';
              const pct = Math.round(((curr - prev) / Math.abs(prev)) * 100);
              return `${pct >= 0 ? '+' : ''}${pct}%`;
            };

            const latestInc = incSeries[incSeries.length - 1] || 0;
            const latestExp = expSeries[expSeries.length - 1] || 0;
            const latestNet = netSeries[netSeries.length - 1] || 0;

            return [
              {
                label: 'Pemasukan Bulan Ini',
                value: formatterIDR.format(latestInc),
                deltaLabel: formatMoM(incSeries),
                tone: 'emerald' as const,
                series: incSeries,
              },
              {
                label: 'Pengeluaran Bulan Ini',
                value: formatterIDR.format(latestExp),
                deltaLabel: formatMoM(expSeries),
                tone: 'rose' as const,
                series: expSeries,
              },
              {
                label: 'Arus Kas Bersih',
                value: formatterIDR.format(latestNet),
                deltaLabel: '6 bln',
                tone: latestNet >= 0 ? ('blue' as const) : ('amber' as const),
                series: netSeries,
              },
            ];
          })()}
        />

        <BackupDetailsDrawer
          accent="blue"
          className="mt-3"
          title="Rincian Data Cadangan"
          summaryBadge={`${transactions.length} Tx · ${accounts.length} Rek`}
          metrics={[
            {
              label: 'Saldo Dana Darurat',
              value: formatterIDR.format(emergencyBalance),
              hint: (() => {
                const targetMonths =
                  (emergencyConfig.jobStability === 'low'
                    ? 9
                    : emergencyConfig.jobStability === 'medium'
                      ? 6
                      : 3) + Math.min(6, Math.max(0, emergencyConfig.dependents || 0));
                const targetAmount = (emergencyConfig.monthlyExpense || 0) * targetMonths;
                if (targetAmount <= 0) return `Target ${targetMonths} bulan pengeluaran`;
                const pct = Math.min(999, Math.round((emergencyBalance / targetAmount) * 100));
                return `${pct}% dari target ${targetMonths} bulan`;
              })(),
            },
            {
              label: 'Cakupan Transaksi & Rekening',
              value: `${transactions.length} transaksi`,
              hint: `${accounts.length} rekening · ${recurringTransactions.length} rutin`,
            },
            {
              label: 'Portofolio & Kewajiban',
              value: `${investments.length} investasi · ${debts.length} utang`,
              hint: `${budgets.length} pos anggaran · ${savingsGoals.length + investmentGoals.length} target`,
            },
          ]}
          footerNote="Seluruh ringkasan di atas mencerminkan snapshot data cadangan terkini yang digunakan sebagai sumber analisis keuangan Anda."
        />

        {(() => {
          const liquidAccounts = accounts.filter(
            (a) => a.type !== 'credit-card' && a.type !== 'paylater'
          );
          const totalLiquidCash = liquidAccounts.reduce(
            (sum, a) => sum + Math.max(0, Number(a.currentBalance) || 0),
            0
          );
          const totalInvestmentValue = investments.reduce(
            (sum, inv) => sum + Math.max(0, Number(inv.balance) || 0),
            0
          );
          const activeDebts = debts.filter((d) => Number(d.balance) > 0);
          const totalDebtBalance = activeDebts.reduce(
            (sum, d) => sum + Math.max(0, Number(d.balance) || 0),
            0
          );
          const now = new Date();
          const currentYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
          let monthIncome = 0;
          let monthExpense = 0;
          transactions.forEach((tx) => {
            const norm = normalizeLedgerDateYYYYMMDD(tx.date);
            if (!norm || !norm.startsWith(currentYm)) return;
            const amt = Math.abs(Number(tx.amount) || 0);
            if (isOperatingIncome(tx)) monthIncome += amt;
            else if (isOperatingExpense(tx)) monthExpense += amt;
          });
          const monthNetCashflow = monthIncome - monthExpense;

          return (
            <FinancialSummaryModalButton
              accent="blue"
              className="mt-2.5"
              buttonLabel="Buka Ringkasan Data Finansial"
              buttonBadge={`${accounts.length} Rek · ${investments.length} Inv`}
              modalTitle="Ringkasan Data Finansial Terpadu"
              modalSubtitle="Potret menyeluruh arus kas bulan berjalan, likuiditas, dana darurat, investasi, dan kewajiban aktif."
              highlights={[
                {
                  label: 'Total Kas Likuid',
                  value: formatterIDR.format(totalLiquidCash),
                  note: `${liquidAccounts.length} rekening kas, bank & e-wallet aktif`,
                  tone: 'blue',
                },
                {
                  label: 'Arus Kas Bersih Bulan Ini',
                  value: `${monthNetCashflow >= 0 ? '+' : '-'}${formatterIDR.format(Math.abs(monthNetCashflow))}`,
                  note: `Masuk ${formatterIDR.format(monthIncome)} · Keluar ${formatterIDR.format(monthExpense)}`,
                  tone: monthNetCashflow >= 0 ? 'emerald' : 'rose',
                },
                {
                  label: 'Dana Darurat & Investasi',
                  value: formatterIDR.format(emergencyBalance + totalInvestmentValue),
                  note: `Darurat ${formatterIDR.format(emergencyBalance)} · Portofolio ${formatterIDR.format(totalInvestmentValue)}`,
                  tone: 'emerald',
                },
                {
                  label: 'Total Kewajiban Utang Aktif',
                  value: formatterIDR.format(totalDebtBalance),
                  note: `${activeDebts.length} fasilitas utang masih berjalan`,
                  tone: totalDebtBalance > 0 ? 'amber' : 'emerald',
                },
              ]}
              breakdownTitle="Ringkasan Rekening & Komponen Finansial"
              breakdownRows={[
                {
                  label: 'Saldo Dana Darurat',
                  value: formatterIDR.format(emergencyBalance),
                  meta: `Pengeluaran bulanan acuan: ${formatterIDR.format(emergencyConfig.monthlyExpense || 0)}`,
                },
                {
                  label: 'Total Nilai Portofolio Investasi',
                  value: formatterIDR.format(totalInvestmentValue),
                  meta: `${investments.length} aset investasi terdaftar`,
                },
                {
                  label: 'Pemasukan Operasional Bulan Ini',
                  value: formatterIDR.format(monthIncome),
                  meta: `Periode ${currentYm}`,
                },
                {
                  label: 'Pengeluaran Operasional Bulan Ini',
                  value: formatterIDR.format(monthExpense),
                  meta: `${budgets.length} pos anggaran terpantau`,
                },
                {
                  label: 'Sisa Utang Aktif',
                  value: formatterIDR.format(totalDebtBalance),
                  meta: `${savingsGoals.length + investmentGoals.length} target keuangan aktif`,
                },
              ]}
              footerNote="Seluruh angka ditarik langsung secara real-time dari buku besar dan portofolio akun Anda."
            />
          );
        })()}
      </SpringGlowCard>

      {/* Navigasi sub-tab analisis */}
      <div className="bg-white p-1.5 rounded-xl border border-slate-200 flex items-center gap-1 overflow-x-auto">
        {([
          { id: 'insights', label: 'Wawasan & Analisis', icon: Activity },
          { id: 'anomalies', label: 'Anomali & Pembersihan', icon: AlertTriangle },
          { id: 'projections', label: 'Proyeksi & Tren', icon: TrendingUp },
          { id: 'strategy', label: 'Strategi & Target', icon: ShieldCheck },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          const isActive = aiSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setAiSubTab(tab.id)}
              className={`flex-1 min-w-fit inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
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

      {/* AI FINANCIAL INSIGHTS: 3 POIN UTAMA KEBIASAAN BELANJA GEMINI */}
      <Suspense
        fallback={
          <div className="p-8 rounded-xl border border-slate-200 bg-white text-center text-xs font-semibold text-slate-500">
            Memuat panel analisis keuangan...
          </div>
        }
      >
      {aiSubTab === 'insights' && (
        <AiFinancialInsightsCard
          transactions={transactions}
          budgets={budgets}
          savingsGoals={savingsGoals}
        />
      )}

      {/* PROYEKSI & TREN: BUDGET PROJECTION + UNIFIED CATEGORY VISUAL + CASH FLOW PROJECTION */}
      {aiSubTab === 'projections' && (
        <>
          <CashFlowProjectionCard
            accounts={accounts}
            transactions={transactions}
            recurringTransactions={recurringTransactions}
            debts={debts}
          />

          <AiBudgetProjectionCard
            transactions={transactions}
            budgets={budgets}
            onApplyBudgetSuggestion={onApplyBudgetSuggestion}
            onBatchApplyBudgets={onBatchApplyBudgets}
          />

          {/* VISUALISASI KATEGORI PENGELUARAN TERPADU (TREN BULANAN <-> PETA HIRARKI TREEMAP) */}
          <div className="space-y-3">
            <div className="bg-white px-5 py-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-extrabold text-slate-800">
                  Visualisasi Pengeluaran per Kategori
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  Pilih tampilan tren bulanan & target hemat AI atau peta hirarki sub-kategori.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start sm:self-center">
                <button
                  type="button"
                  onClick={() => setExpenseVisualMode('trend')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    expenseVisualMode === 'trend'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tren Bulanan
                </button>
                <button
                  type="button"
                  onClick={() => setExpenseVisualMode('treemap')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    expenseVisualMode === 'treemap'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Peta Hirarki (Treemap)
                </button>
              </div>
            </div>

            {expenseVisualMode === 'trend' ? (
              <AiCategoryExpenseTrendChart
                transactions={transactions}
                budgets={budgets}
                accounts={accounts}
                masterCategories={masterCategories}
                aiAnalysisResult={result}
                trendAnalysisResult={trendResult}
                compareResult={compareResult}
              />
            ) : (
              <ExpenseHierarchyTreemapCard
                transactions={transactions}
                masterCategories={masterCategories}
              />
            )}
          </div>
        </>
      )}

      {/* Financial goal tracker */}
      {aiSubTab === 'strategy' && (
        <AiFinancialGoalTrackerCard
          transactions={transactions}
          budgets={budgets}
          savingsGoals={savingsGoals}
          investmentGoals={investmentGoals}
          debts={debts}
          accounts={accounts}
          onApplyGoalAllocation={onApplyGoalAllocation}
        />
      )}

      {/* ANOMALI & PEMBERSIHAN: 2-TAB INTERNAL SWITCHER AGAR RINGKAS & TERSTRUKTUR */}
      {aiSubTab === 'anomalies' && (
        <>
          <div className="bg-white p-2 rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setAnomalyView('charts')}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  anomalyView === 'charts'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Grafik &amp; Pola Anomali
              </button>
              <button
                type="button"
                onClick={() => setAnomalyView('cleanup')}
                className={`px-3.5 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer ${
                  anomalyView === 'cleanup'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:bg-slate-100'
                }`}
              >
                Pembersihan &amp; Konsolidasi Kategori
              </button>
            </div>
            <span className="text-xs font-medium text-slate-500 px-2">
              {anomalyView === 'charts'
                ? 'Menampilkan tren anomali, distribusi kategori & audit lonjakan'
                : 'Menampilkan chat riwayat, Smart Cleanup & penggabungan kategori'}
            </span>
          </div>

          {anomalyView === 'charts' && (
            <>
          {/* Tren anomali pengeluaran per kategori */}
          <CategoryAnomalyTrendChart
            transactions={transactions}
            budgets={budgets}
            onSelectMonthForCleanup={(ym) => {
              setCleanupMonthFilter({ ym, nonce: Date.now() });
              setAnomalyView('cleanup');
              window.setTimeout(() => {
                const targetEl = document.getElementById('anomaly-smart-cleanup-section');
                if (targetEl) {
                  targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }
              }, 80);
            }}
          />

          {/* Perbandingan dua kategori dalam satu area chart */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="p-2.5 bg-blue-600 text-white rounded-xl shrink-0">
              <ArrowRightLeft className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-800 text-base">
                Perbandingan Dua Kategori (Area Chart)
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Bandingkan pola pengeluaran bulanan antara kategori utama dengan kategori anomali secara berdampingan dalam satu area chart.
              </p>
            </div>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={compareTwoCategoriesEnabled}
            onClick={() => setCompareTwoCategoriesEnabled((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-extrabold transition cursor-pointer shrink-0 border ${
              compareTwoCategoriesEnabled
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs hover:bg-blue-700'
                : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
            }`}
          >
            <Layers className="h-4 w-4" />
            {compareTwoCategoriesEnabled ? 'Perbandingan Aktif' : 'Aktifkan Perbandingan Dua Kategori'}
          </button>
        </div>

        {compareTwoCategoriesEnabled && (
          <div className="space-y-5 pt-4 border-t border-slate-100">
            {twoCategoryComparisonData.allExpenseCategories.length < 1 ? (
              <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">
                Belum ada data transaksi pengeluaran yang cukup untuk membandingkan dua kategori.
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200/80 space-y-1.5">
                    <label htmlFor="nw-aianalysistab-text-xs-font-semibold-text-b" className="text-xs font-semibold text-blue-700 block">
                      Kategori Utama (Baseline)
                    </label>
                    <select id="nw-aianalysistab-text-xs-font-semibold-text-b"
                      value={twoCategoryComparisonData.effectivePrimary}
                      onChange={(e) => setPrimaryComparisonCategory(e.target.value)}
                      className="w-full bg-white border border-blue-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      {twoCategoryComparisonData.allExpenseCategories.map((cat) => (
                        <option key={`primary-${cat}`} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <div className="flex justify-between text-xs text-slate-600 pt-1">
                      <span>Rata-rata / bln:</span>
                      <span className="font-mono font-bold text-blue-700">
                        {formatterIDR.format(twoCategoryComparisonData.primaryAvg)}
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200/80 space-y-1.5">
                    <label htmlFor="nw-aianalysistab-text-xs-font-semibold-text-r" className="text-xs font-semibold text-rose-700 block">
                      Kategori Anomali (Pembanding)
                    </label>
                    <select id="nw-aianalysistab-text-xs-font-semibold-text-r"
                      value={twoCategoryComparisonData.effectiveAnomaly}
                      onChange={(e) => setAnomalyComparisonCategory(e.target.value)}
                      className="w-full bg-white border border-rose-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      {twoCategoryComparisonData.allExpenseCategories.map((cat) => (
                        <option key={`anomaly-${cat}`} value={cat}>
                          {twoCategoryComparisonData.anomalyCategorySet.has(cat) ? `${cat} (Anomali)` : cat}
                        </option>
                      ))}
                    </select>
                    <div className="flex justify-between text-xs text-slate-600 pt-1">
                      <span>Rata-rata / bln:</span>
                      <span className="font-mono font-bold text-rose-700">
                        {formatterIDR.format(twoCategoryComparisonData.anomalyAvg)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={twoCategoryComparisonData.series} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="gradPrimaryCategory" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#2563eb" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                        </linearGradient>
                        <linearGradient id="gradAnomalyCategory" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#e11d48" stopOpacity={0.35} />
                          <stop offset="95%" stopColor="#e11d48" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                      <XAxis dataKey="monthLabel" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis
                        tick={{ fontSize: 11, fill: '#64748b' }}
                        tickFormatter={(v: number) =>
                          v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}jt` : v >= 1_000 ? `${Math.round(v / 1_000)}rb` : String(v)
                        }
                      />
                      <Tooltip
                        formatter={(value, name) => [formatterIDR.format(Number(value) || 0), String(name ?? '')]}
                        contentStyle={{
                          borderRadius: '12px',
                          border: '1px solid #e2e8f0',
                          fontSize: '12px',
                          fontWeight: 600,
                        }}
                      />
                      <Legend wrapperStyle={{ fontSize: '12px', fontWeight: 700 }} />
                      <Area
                        type="monotone"
                        dataKey="primaryAmount"
                        name={`Utama: ${twoCategoryComparisonData.effectivePrimary}`}
                        stroke="#2563eb"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#gradPrimaryCategory)"
                      />
                      <Area
                        type="monotone"
                        dataKey="anomalyAmount"
                        name={`Anomali: ${twoCategoryComparisonData.effectiveAnomaly}`}
                        stroke="#e11d48"
                        strokeWidth={2.5}
                        fillOpacity={1}
                        fill="url(#gradAnomalyCategory)"
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Distribusi proporsi anomali dan insight otomatis */}
      <AnomalyDistributionPieChart
        transactions={transactions}
        masterCategories={masterCategories}
      />
            </>
          )}

          {anomalyView === 'cleanup' && (
            <>
      {/* CHAT BOX MINIMALIS: TANYA RIWAYAT ANOMALI BERBASIS DATA TRANSAKSI */}
      <AnomalyHistoryChatBox
        transactions={transactions}
        budgets={budgets}
        onFilterCategoryInCleanup={(category) => {
          setCleanupCategoryFilter({ category, nonce: Date.now() });
          const targetEl = document.getElementById('anomaly-smart-cleanup-section');
          if (targetEl) {
            targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        }}
      />

      {/* DETEKTOR ANOMALI PENGELUARAN (> +30%) & SMART CLEANUP */}
      <AnomalySmartCleanupCard
        transactions={transactions}
        budgets={budgets}
        accounts={accounts}
        masterCategories={masterCategories}
        externalMonthFilter={cleanupMonthFilter}
        externalCategoryFilter={cleanupCategoryFilter}
        onReassignTransactionCategories={onReassignTransactionCategories}
        onBatchReassignTransactionCategories={onBatchReassignTransactionCategories}
      />

      {/* Pemindai efisiensi dan rekomendasi penggabungan kategori */}
      <div
        id="category-consolidation-section"
        className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-5"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-start gap-3">
            <div className="p-3 bg-amber-600 text-white rounded-xl shrink-0">
              <GitMerge className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-extrabold text-slate-800 text-base">
                  Rapikan &amp; Gabungkan Kategori Serupa
                </h3>
                <span className="px-2.5 py-0.5 bg-amber-100 text-amber-900 text-xs font-bold rounded-md">
                  Perapian Kategori
                </span>
              </div>
              <p className="text-xs text-slate-600 font-medium mt-1 leading-relaxed">
                Cari kategori yang terlalu rinci (seperti nama merek kopi, ojek online, atau toko tertentu) lalu gabungkan ke kategori utama agar laporan dan anggaran lebih ringkas.
              </p>
            </div>
          </div>

          <button
            onClick={handleRunCategoryConsolidation}
            disabled={consolidationLoading || categoryFragmentationMetrics.totalScannedTx === 0}
            className="flex items-center justify-center gap-2 bg-slate-900 hover:bg-slate-800 text-white disabled:bg-slate-200 disabled:text-slate-500 font-bold px-4 py-2.5 rounded-xl text-xs transition cursor-pointer shrink-0 disabled:cursor-not-allowed"
          >
            {consolidationLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Memindai {categoryFragmentationMetrics.totalScannedTx} Transaksi...
              </>
            ) : (
              <>
                <Layers className="h-4 w-4" />
                {consolidationResult ? 'Pindai Ulang Kategori' : 'Pindai Kategori Transaksi'}
              </>
            )}
          </button>
        </div>

        {/* Live Metrics Preview from Current Transactions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl">
            <span className="text-xs font-semibold text-slate-600 block">
              Total Transaksi Terpindai
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {categoryFragmentationMetrics.totalScannedTx} <span className="text-xs font-bold text-slate-500 font-sans">Transaksi</span>
            </span>
          </div>

          <div className="p-3.5 bg-slate-50 border border-slate-200/80 rounded-xl">
            <span className="text-xs font-semibold text-slate-600 block">
              Kategori Unik Terdeteksi
            </span>
            <span className="text-lg font-black text-slate-800 font-mono mt-0.5 block">
              {categoryFragmentationMetrics.uniqueCategoriesCount} <span className="text-xs font-bold text-slate-500 font-sans">dari {masterCategoryNames.length} Master</span>
            </span>
          </div>

          <div className={`p-3.5 rounded-xl border ${
            categoryFragmentationMetrics.nonMasterCount > 0
              ? 'bg-amber-50/80 border-amber-200'
              : 'bg-emerald-50/80 border-emerald-200'
          }`}>
            <span className="text-xs font-semibold text-slate-600 block">
              Kategori Spesifik di Luar Master
            </span>
            <div className="flex items-baseline justify-between mt-0.5">
              <span className={`text-lg font-black font-mono ${
                categoryFragmentationMetrics.nonMasterCount > 0
                  ? 'text-amber-700'
                  : 'text-emerald-700'
              }`}>
                {categoryFragmentationMetrics.nonMasterCount} <span className="text-xs font-bold font-sans">Kategori</span>
              </span>
              {categoryFragmentationMetrics.nonMasterCount > 0 && (
                <span className="text-xs font-bold text-amber-700">
                  Perlu Konsolidasi
                </span>
              )}
            </div>
          </div>
        </div>

        {categoryFragmentationMetrics.nonMasterSamples.length > 0 && !consolidationResult && !consolidationLoading && (
          <div className="p-3 bg-amber-50/60 border border-amber-200/70 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-1.5 text-amber-900 font-medium">
              <span className="font-bold">Contoh kategori di luar master terdeteksi:</span>
              {categoryFragmentationMetrics.nonMasterSamples.map((sample) => (
                <span
                  key={sample}
                  className="px-2 py-0.5 bg-white border border-amber-200 rounded-md text-xs font-bold text-amber-800"
                >
                  {sample}
                </span>
              ))}
            </div>
            <span className="text-xs text-amber-700 font-semibold shrink-0">
              Klik "Pindai Kategori Transaksi" untuk rekomendasi AI
            </span>
          </div>
        )}

        {consolidationError && (
          <div className="p-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl flex items-center gap-3 text-xs animate-fadeIn">
            <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0" />
            <div>
              <p className="font-bold">Gagal Memindai Konsolidasi Kategori</p>
              <p className="text-rose-700">{consolidationError}</p>
            </div>
          </div>
        )}

        {consolidationLoading && (
          <div className="p-8 text-center flex flex-col items-center justify-center space-y-3 bg-slate-50 border border-slate-200 rounded-xl">
            <Loader2 className="h-8 w-8 animate-spin text-amber-700" />
            <div className="space-y-1">
              <p className="font-bold text-slate-800 text-xs">
                Sedang Memindai Seluruh Transaksi & Mencocokkan Kategori Master...
              </p>
              <p className="text-xs text-slate-500">
                Menganalisis kesamaan makna deskripsi, frekuensi kategori mikro, dan struktur master kategori Anda.
              </p>
            </div>
          </div>
        )}

        {consolidationResult && !consolidationLoading && (
          <div className="space-y-4 animate-fadeIn">
            {/* Summary & Batch Merge Bar */}
            <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs font-black text-amber-900">
                  <span>Hasil Pemindaian AI</span>
                  <span className="px-2 py-0.5 bg-white/90 text-amber-700 rounded-full border border-amber-200 font-mono">
                    {consolidationResult.totalUniqueCategories} Kategori &rarr; {consolidationResult.recommendedMasterCountAfterMerge} Master
                  </span>
                  {consolidationResult.efficiencyGainPercent > 0 && (
                    <span className="px-2 py-0.5 bg-emerald-100 text-emerald-800 rounded-full">
                      +{consolidationResult.efficiencyGainPercent}% Lebih Ringkas
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-700 font-medium leading-relaxed">
                  {consolidationResult.overallSummary}
                </p>
              </div>

              {consolidationResult.consolidationGroups.length > 0 && onConsolidateCategories && (
                <button
                  onClick={handleApplyAllConsolidations}
                  disabled={consolidationResult.consolidationGroups.every((g) => appliedGroupIds.includes(g.id))}
                  className="flex items-center justify-center gap-2 bg-emerald-700 hover:bg-emerald-800 disabled:bg-emerald-100 text-white disabled:text-emerald-700 font-bold px-4 py-2.5 rounded-xl text-xs transition cursor-pointer shrink-0 disabled:cursor-default"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {consolidationResult.consolidationGroups.every((g) => appliedGroupIds.includes(g.id))
                    ? 'Semua Telah Digabungkan'
                    : 'Gabungkan Semua Rekomendasi'}
                </button>
              )}
            </div>

            {consolidationResult.consolidationGroups.length === 0 ? (
              <div className="p-5 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-3 text-xs text-emerald-900 font-semibold">
                <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                <span>
                  Struktur kategori transaksi Anda sudah sangat efisien dan konsisten dengan Master Kategori. Tidak diperlukan penggabungan saat ini.
                </span>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {consolidationResult.consolidationGroups.map((group) => {
                  const isApplied = appliedGroupIds.includes(group.id);
                  const txTypeLabel =
                    group.transactionType === 'income'
                      ? 'Pemasukan'
                      : group.transactionType === 'saving'
                      ? 'Tabungan'
                      : group.transactionType === 'investment'
                      ? 'Investasi'
                      : 'Pengeluaran';

                  return (
                    <div
                      key={group.id}
                      className={`p-4 rounded-xl border transition space-y-3 flex flex-col justify-between ${
                        isApplied
                          ? 'bg-emerald-50/50 border-emerald-200'
                          : 'bg-slate-50/80 border-slate-200 hover:border-amber-300'
                      }`}
                    >
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="px-2 py-0.5 bg-slate-200/80 text-slate-700 text-xs font-bold rounded-md">
                              {txTypeLabel}
                            </span>
                            <span
                              className={`px-2 py-0.5 text-xs font-bold rounded-md ${
                                group.confidence === 'high'
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-blue-100 text-blue-800'
                              }`}
                            >
                              {group.confidence === 'high' ? 'Rekomendasi Kuat' : 'Saran Efisiensi'}
                            </span>
                          </div>
                          <span className="text-xs font-mono font-bold text-slate-500">
                            {group.affectedTxCount} tx &bull; {formatterIDR.format(group.affectedTotalAmount)}
                          </span>
                        </div>

                        {/* Mapping Flow: Source Specific Categories -> Target Master Category */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3 bg-white rounded-xl border border-slate-200/80">
                          <div className="flex-1 flex flex-wrap gap-1.5">
                            {group.sourceCategories.map((src) => (
                              <div
                                key={src.name}
                                className="px-2.5 py-1 bg-rose-50 border border-rose-200/80 rounded-lg text-xs"
                                title={
                                  src.sampleDescriptions && src.sampleDescriptions.length > 0
                                    ? `Contoh: ${src.sampleDescriptions.join(', ')}`
                                    : undefined
                                }
                              >
                                <span className="font-bold text-rose-800">{src.name}</span>
                                <span className="ml-1.5 text-xs font-mono text-rose-700">
                                  ({src.txCount}x &bull; {formatterIDR.format(src.totalAmount)})
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center justify-center shrink-0">
                            <ArrowRight className="h-4 w-4 text-amber-700 rotate-90 sm:rotate-0" />
                          </div>

                          <div className="shrink-0">
                            <span className="text-xs font-semibold text-slate-600 block mb-0.5">
                              Kategori Master Target
                            </span>
                            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 text-white rounded-lg text-xs font-bold">
                              <Layers className="h-3.5 w-3.5" />
                              {group.targetMasterCategory}
                            </span>
                          </div>
                        </div>

                        <p className="text-xs text-slate-600 leading-relaxed font-medium">
                          {group.reason}
                        </p>
                      </div>

                      <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-500">
                          {group.sourceCategories.length} kategori akan disatukan
                        </span>
                        {onConsolidateCategories && (
                          <button
                            onClick={() => handleApplyConsolidationGroup(group)}
                            disabled={isApplied}
                            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                              isApplied
                                ? 'bg-emerald-100 text-emerald-700 cursor-default'
                                : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {isApplied ? 'Sudah Digabungkan' : 'Terapkan Penggabungan'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
            </>
          )}
        </>
      )}

      {/* Analisis visual overlimit trend chart */}
      {aiSubTab === 'projections' && (
        <OverlimitTrendChart
          accounts={accounts}
          transactions={transactions}
          budgets={budgets}
          onApplyBudgetSuggestion={onApplyBudgetSuggestion}
        />
      )}

      {/* Simulasi what-if tabungan */}
      {aiSubTab === 'strategy' && (
        <WhatIfSavingsSimulator
          transactions={transactions}
          accounts={accounts}
          emergencyBalance={emergencyBalance}
          budgets={budgets}
        />
      )}

      {/* Audit pengeluaran mingguan dan bulanan */}
      {aiSubTab === 'anomalies' && anomalyView === 'charts' && (
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-amber-600 text-white rounded-xl">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-800 text-base flex items-center gap-2">
                Audit Otomatis Pengeluaran Mingguan & Bulanan
                <span className="px-2.5 py-0.5 bg-amber-100 text-amber-900 text-xs font-bold rounded-md">
                  Real-time Audit Engine
                </span>
              </h3>
              <p className="text-xs text-slate-500 font-medium">
                Sistem secara otomatis mendeteksi pola transaksi 7 hari terakhir dibanding rata-rata mingguan sebelumnya & memberi notifikasi lonjakan tidak lazim.
              </p>
            </div>
          </div>

          {weeklyMonthlyAudit.spikes.length > 0 ? (
            <div className="px-3.5 py-2 bg-rose-50 border border-rose-200 rounded-xl flex items-center gap-2 text-rose-800 font-bold text-xs">
              <AlertTriangle className="h-4 w-4 text-rose-600" />
              <span>Peringatan: {weeklyMonthlyAudit.spikes.length} Lonjakan Kategori Ditemukan!</span>
            </div>
          ) : (
            <div className="px-3.5 py-2 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-2 text-emerald-800 font-extrabold text-xs">
              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
              <span>Pengeluaran Mingguan Stabil & Normal</span>
            </div>
          )}
        </div>

        {/* Notifikasi lonjakan pengeluaran */}
        {weeklyMonthlyAudit.spikes.length > 0 && (
          <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl space-y-3">
            <div className="flex items-center gap-2 text-rose-900 font-bold text-xs">
              <AlertTriangle className="h-5 w-5 text-rose-700" />
              <span>Peringatan Lonjakan Pengeluaran</span>
            </div>
            <p className="text-xs text-rose-800 font-medium leading-relaxed">
              Ditemukan pengeluaran pada kategori di bawah ini yang melonjak lebih dari <strong>30%</strong> dibandingkan rata-rata mingguan sebelumnya. Harap periksa apakah transaksi ini direncanakan atau memerlukan evaluasi!
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              {weeklyMonthlyAudit.spikes.map((spike, idx) => (
                <div key={idx} className="p-3.5 bg-white border border-rose-200 rounded-xl shadow-2xs space-y-2">
                  <div className="flex items-center justify-between">
                    <strong className="text-slate-800 text-xs font-black">{spike.category}</strong>
                    <span className="px-2 py-0.5 bg-rose-600 text-white font-bold text-xs rounded-md">
                      +{spike.spikePercentage}% LONJAKAN
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs font-bold border-t border-slate-100 pt-1.5">
                    <div>
                      <span className="text-xs text-slate-500 block">7 Hari Terakhir</span>
                      <span className="text-rose-700 font-mono">{formatterIDR.format(spike.curWeekCatAmount)}</span>
                    </div>
                    <div>
                      <span className="text-xs text-slate-500 block">Rata-Rata Mingguan Lalu</span>
                      <span className="text-slate-600 font-mono">{formatterIDR.format(spike.prevWeekCatAvg)}</span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 font-medium bg-rose-50/60 p-2 rounded-lg border border-rose-100">
                    <strong>Notifikasi Audit:</strong> Pengeluaran minggu ini naik {formatterIDR.format(spike.diffWeekAmount)} dibanding rata-rata. Pertimbangkan untuk membatasi pengeluaran kategori ini di sisa minggu.
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Ringkasan perbandingan mingguan dan bulanan */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-xs font-semibold text-slate-600 block">
              Pengeluaran 7 Hari Terakhir
            </span>
            <span className="text-base font-black text-slate-800 font-mono block">
              {formatterIDR.format(weeklyMonthlyAudit.currentWeekTotal)}
            </span>
            <span className="text-xs font-medium text-slate-500">
              Avg Mingguan Lalu: {formatterIDR.format(weeklyMonthlyAudit.prevWeekAvgTotal)}
            </span>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-xs font-semibold text-slate-600 block">
              Deviasi Pengeluaran Mingguan
            </span>
            <div className="flex items-center gap-1.5">
              <span className={`text-base font-black font-mono ${
                weeklyMonthlyAudit.currentWeekTotal > weeklyMonthlyAudit.prevWeekAvgTotal ? 'text-rose-700' : 'text-emerald-700'
              }`}>
                {weeklyMonthlyAudit.currentWeekTotal > weeklyMonthlyAudit.prevWeekAvgTotal ? '+' : ''}
                {formatterIDR.format(weeklyMonthlyAudit.currentWeekTotal - weeklyMonthlyAudit.prevWeekAvgTotal)}
              </span>
            </div>
            <span className="text-xs font-medium text-slate-500">
              {weeklyMonthlyAudit.currentWeekTotal > weeklyMonthlyAudit.prevWeekAvgTotal ? 'Melonjak dibanding minggu lalu' : 'Hemat dibanding minggu lalu'}
            </span>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-xs font-semibold text-slate-600 block">
              Pengeluaran 30 Hari Terakhir
            </span>
            <span className="text-base font-black text-slate-800 font-mono block">
              {formatterIDR.format(weeklyMonthlyAudit.currentMonthTotal)}
            </span>
            <span className="text-xs font-medium text-slate-500">
              Avg Bulanan Lalu: {formatterIDR.format(weeklyMonthlyAudit.prevMonthAvgTotal)}
            </span>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
            <span className="text-xs font-semibold text-slate-600 block">
              Status Audit Otomatis
            </span>
            <div className="text-sm font-extrabold pt-0.5">
              {weeklyMonthlyAudit.spikes.length > 0 ? (
                <span className="text-rose-700 flex items-center gap-1">
                  <AlertTriangle className="h-4 w-4" /> Perlu Perhatian
                </span>
              ) : (
                <span className="text-emerald-700 flex items-center gap-1">
                  <ShieldCheck className="h-4 w-4" /> Terkendali Safe
                </span>
              )}
            </div>
            <span className="text-xs font-medium text-slate-500">
              Audit transaksi diperbarui otomatis
            </span>
          </div>
        </div>

        {/* Tabel rincian audit per kategori */}
        <div className="space-y-3">
          <h4 className="text-xs font-black text-slate-700 flex items-center justify-between">
            <span>Hasil Audit Rincian per Kategori Pengeluaran</span>
            <span className="text-xs font-normal text-slate-500">{weeklyMonthlyAudit.categoryAudit.length} Kategori Diaudit</span>
          </h4>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-xs font-medium">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="py-2.5 px-3">Kategori</th>
                  <th className="py-2.5 px-3 font-mono">Minggu Ini (7 Hari)</th>
                  <th className="py-2.5 px-3 font-mono">Avg Mingguan Lalu</th>
                  <th className="py-2.5 px-3 font-mono">Bulan Ini (30 Hari)</th>
                  <th className="py-2.5 px-3 font-mono">Avg Bulanan Lalu</th>
                  <th className="py-2.5 px-3 text-center">Status Audit & Lonjakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {weeklyMonthlyAudit.categoryAudit.map((item, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/80 transition">
                    <td className="py-2.5 px-3 font-bold text-slate-800">{item.category}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-900 font-bold">{formatterIDR.format(item.curWeekCatAmount)}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">{formatterIDR.format(item.prevWeekCatAvg)}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-900 font-bold">{formatterIDR.format(item.curMonthCatAmount)}</td>
                    <td className="py-2.5 px-3 font-mono text-slate-500">{formatterIDR.format(item.prevMonthCatAvg)}</td>
                    <td className="py-2.5 px-3 text-center">
                      {item.isSpike ? (
                        <span className="px-2.5 py-0.5 bg-rose-100 text-rose-800 font-bold text-xs rounded-md inline-flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3 text-rose-600" /> Lonjakan +{item.spikePercentage}%
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 font-bold text-xs rounded-md">
                          Wajar / Normal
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

      {/* Analisis arus kas bulanan dan strategi utang */}
      {aiSubTab === 'strategy' && (
        <>
      <AiCashflowDebtAllocationCard
        transactions={transactions}
        activeDebts={debtAnalysis.activeDebts}
        emergencyConfig={emergencyConfig}
        emergencyBalance={emergencyBalance}
        onApplyRecommendation={(params) => {
          setExtraDebtPayoff(Math.max(0, params.extraMonthly));
          if (onApplyDebtStrategy) {
            onApplyDebtStrategy(params);
          } else {
            showToast({
              type: 'success',
              title: 'Alokasi Ekstra Diterapkan',
              message: `Tambahan +${formatterIDR.format(params.extraMonthly)}/bln diarahkan ke ${params.targetPriorityName || 'utang bunga tertinggi'}.`,
            });
          }
        }}
      />

      {/* Strategi pelunasan utang */}
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-amber-600 text-white rounded-xl">
              <Scale className="h-6 w-6" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 text-base flex items-center gap-2 flex-wrap">
                <span>Strategi Pelunasan Utang</span>
                <span className="px-2.5 py-0.5 bg-amber-100 text-amber-800 text-xs font-bold rounded-md border border-amber-300">
                  Terhubung ke Simulator Utang
                </span>
              </h3>
              <p className="text-xs text-slate-600 font-medium">
                Bandingkan metode Avalanche dan Snowball untuk utang aktif Anda. Untuk jadwal cicilan yang lebih rinci, buka tab <strong>Utang &amp; Cicilan KPR</strong>.
              </p>
            </div>
          </div>

          {debtAnalysis.activeDebts.length > 0 && onApplyDebtStrategy && (
            <button
              type="button"
              onClick={() =>
                onApplyDebtStrategy({
                  strategy: debtAnalysis.recommendedStrategy,
                  extraMonthly: extraDebtPayoff,
                  navigateToDebtsTab: true,
                })
              }
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer shrink-0"
            >
              <span>Buka Simulator Utang Terpadu</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        {debtAnalysis.activeDebts.length === 0 ? (
          <div className="p-8 bg-emerald-50/70 border border-emerald-200 rounded-xl text-center space-y-3">
            <div className="inline-flex p-3 bg-emerald-100 text-emerald-700 rounded-full">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h4 className="font-bold text-base text-slate-900">
              Tidak ada utang aktif saat ini
            </h4>
            <p className="text-xs text-slate-600 max-w-lg mx-auto leading-relaxed font-medium">
              Saat ini tidak ada catatan kewajiban utang yang berjalan. Anda bisa mengalihkan kelebihan kas bulanan ke dana darurat atau investasi rutin.
            </p>
          </div>
        ) : (
          <AiDebtStrategyDeepPanel
            activeDebts={debtAnalysis.activeDebts}
            transactions={transactions}
            currentExtraMonthly={extraDebtPayoff}
            avalancheSummary={{
              totalMonths: debtAnalysis.avalancheSim.totalMonths,
              totalInterestPaid: debtAnalysis.avalancheSim.totalInterestPaid,
            }}
            snowballSummary={{
              totalMonths: debtAnalysis.snowballSim.totalMonths,
              totalInterestPaid: debtAnalysis.snowballSim.totalInterestPaid,
            }}
            recommendedLocalStrategy={debtAnalysis.recommendedStrategy}
            onApplyStrategy={(params) => {
              setExtraDebtPayoff(Math.max(0, params.extraMonthly));
              if (onApplyDebtStrategy) {
                onApplyDebtStrategy(params);
              } else {
                showToast({
                  type: 'success',
                  title: `Strategi ${params.strategy === 'avalanche' ? 'Debt Avalanche' : 'Debt Snowball'} Diterapkan`,
                  message: `Tambahan alokasi +${formatterIDR.format(params.extraMonthly)}/bln.`,
                });
              }
            }}
          />
        )}
      </div>
        </>
      )}

      {/* Perbandingan bulanan dan hasil tren 3 bulan */}
      {aiSubTab === 'insights' && (
        <>
      {compareResult && (
        <div className="bg-white p-6 rounded-xl border border-blue-200 shadow-xs space-y-6 animate-fadeIn">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-blue-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-blue-50 text-blue-700 rounded-xl">
                <Calendar className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-800 text-base flex items-center gap-2 flex-wrap">
                  <span>Komparasi Pengeluaran Bulanan: {compareResult.currentMonthName || 'Bulan Ini'} vs {compareResult.previousMonthName || 'Bulan Lalu'}</span>
                  {'isFallback' in compareResult && (compareResult as { isFallback?: boolean }).isFallback ? (
                    <span className="px-2.5 py-0.5 bg-amber-100 text-amber-900 border border-amber-300 text-xs font-bold rounded-md">
                      Mode Estimasi Lokal (Non-AI)
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 bg-blue-50 text-blue-700 text-xs font-bold rounded-md">
                      Gemini AI Model
                    </span>
                  )}
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  Analisis perbandingan otomatis dari total transaksi pengeluaran bulan ini dibanding bulan sebelumnya.
                </p>
              </div>
            </div>

            <div className={`px-3 py-1.5 rounded-xl border text-xs font-black flex items-center gap-1.5 self-start sm:self-center ${
              compareResult.trendStatus === 'Penghematan' 
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                : compareResult.trendStatus === 'Meningkat'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-blue-50 text-blue-800 border-blue-200'
            }`}>
              {compareResult.trendStatus === 'Penghematan' ? (
                <ArrowDownRight className="h-4 w-4 text-emerald-700" />
              ) : compareResult.trendStatus === 'Meningkat' ? (
                <ArrowUpRight className="h-4 w-4 text-rose-600" />
              ) : (
                <Scale className="h-4 w-4 text-blue-600" />
              )}
              <span>Tren: {compareResult.trendStatus.toUpperCase()}</span>
            </div>
          </div>

          {/* Key KPI Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-xs font-semibold text-slate-600 block">
                Total {compareResult.previousMonthName || 'Bulan Lalu'}
              </span>
              <span className="text-lg font-black text-slate-700 font-mono block">
                {formatterIDR.format(compareResult.totalPreviousMonthExpense || 0)}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-blue-50/60 border border-blue-200 space-y-1">
              <span className="text-xs font-semibold text-blue-700 block">
                Total {compareResult.currentMonthName || 'Bulan Ini'}
              </span>
              <span className="text-lg font-black text-blue-900 font-mono block">
                {formatterIDR.format(compareResult.totalCurrentMonthExpense || 0)}
              </span>
            </div>

            <div className={`p-4 rounded-xl border space-y-1 ${
              (compareResult.differenceAmount || 0) > 0 
                ? 'bg-rose-50/70 border-rose-200 text-rose-900'
                : (compareResult.differenceAmount || 0) < 0
                ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                : 'bg-slate-50 border-slate-200 text-slate-800'
            }`}>
              <span className="text-xs font-semibold block opacity-80">
                Selisih & Perubahan (%)
              </span>
              <div className="flex items-center gap-2">
                <span className="text-lg font-black font-mono">
                  {formatterIDR.format(Math.abs(compareResult.differenceAmount || 0))}
                </span>
                <span className={`text-xs font-black px-2 py-0.5 rounded-full ${
                  (compareResult.differenceAmount || 0) > 0
                    ? 'bg-rose-200/80 text-rose-900'
                    : (compareResult.differenceAmount || 0) < 0
                    ? 'bg-emerald-200/80 text-emerald-900'
                    : 'bg-slate-200 text-slate-700'
                }`}>
                  {(compareResult.differenceAmount || 0) > 0 ? '+' : ''}{compareResult.percentageChange?.toFixed(1) || 0}%
                </span>
              </div>
            </div>
          </div>

          {/* Executive Summary */}
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-700 font-medium leading-relaxed">
            <strong className="text-slate-900 block mb-1">Evaluasi Komparasi Gemini AI:</strong>
            {compareResult.overallSummary}
          </div>

          {/* Highlights Box: Top Increase & Top Savings */}
          {(compareResult.topIncreaseCategory || compareResult.topSavingsCategory) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {compareResult.topIncreaseCategory && (
                <div className="p-4 rounded-xl bg-rose-50/50 border border-rose-200 space-y-2">
                  <div className="flex items-center gap-2 text-rose-800 font-black text-xs">
                    <TrendingUp className="h-4 w-4 text-rose-600" />
                    <span>Kenaikan Pengeluaran Terbesar</span>
                  </div>
                  <div className="flex justify-between items-baseline pt-1">
                    <strong className="text-slate-800 text-sm">{compareResult.topIncreaseCategory.category}</strong>
                    <span className="text-rose-700 font-mono font-bold text-xs">
                      +{formatterIDR.format(compareResult.topIncreaseCategory.increaseAmount)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed font-medium bg-white/80 p-2.5 rounded-lg border border-rose-100">
                    {compareResult.topIncreaseCategory.reason}
                  </p>
                </div>
              )}

              {compareResult.topSavingsCategory && (
                <div className="p-4 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2">
                  <div className="flex items-center gap-2 text-emerald-800 font-black text-xs">
                    <TrendingDown className="h-4 w-4 text-emerald-700" />
                    <span>Penghematan Terbesar</span>
                  </div>
                  <div className="flex justify-between items-baseline pt-1">
                    <strong className="text-slate-800 text-sm">{compareResult.topSavingsCategory.category}</strong>
                    <span className="text-emerald-700 font-mono font-bold text-xs">
                      -{formatterIDR.format(compareResult.topSavingsCategory.savingsAmount)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed font-medium bg-white/80 p-2.5 rounded-lg border border-emerald-100">
                    {compareResult.topSavingsCategory.reason}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Category Comparisons Table / Cards */}
          {compareResult.categoryComparisons && compareResult.categoryComparisons.length > 0 && (
            <div className="space-y-3">
              <h4 className="font-extrabold text-slate-800 text-xs">
                Rincian Perbandingan Pengeluaran per Kategori:
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {compareResult.categoryComparisons.map((cat, idx) => {
                  const isUp = cat.trend === 'Naik' || cat.differenceAmount > 0;
                  const isDown = cat.trend === 'Turun' || cat.differenceAmount < 0;

                  return (
                    <div key={idx} className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3 hover:bg-slate-100/50 transition">
                      <div className="flex justify-between items-center">
                        <strong className="text-slate-800 text-sm">{cat.category}</strong>
                        <span className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                          isUp ? 'bg-rose-100 text-rose-700' :
                          isDown ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-700'
                        }`}>
                          {isUp ? `+${cat.percentageChange?.toFixed(1) || 0}% (Naik)` : isDown ? `${cat.percentageChange?.toFixed(1) || 0}% (Hemat)` : 'Sama'}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-2 text-xs font-bold pt-1 border-t border-slate-200">
                        <div>
                          <span className="text-xs text-slate-500 block">Bulan Lalu</span>
                          <span className="text-slate-600 font-mono">{formatterIDR.format(cat.previousMonthAmount)}</span>
                        </div>
                        <div>
                          <span className="text-xs text-slate-500 block">Bulan Ini</span>
                          <span className="text-blue-900 font-mono">{formatterIDR.format(cat.currentMonthAmount)}</span>
                        </div>
                        <div>
                          <span className="text-xs text-slate-500 block">Selisih</span>
                          <span className={`font-mono ${isUp ? 'text-rose-700' : isDown ? 'text-emerald-700' : 'text-slate-600'}`}>
                            {isUp ? '+' : ''}{formatterIDR.format(cat.differenceAmount)}
                          </span>
                        </div>
                      </div>

                      {cat.insight && (
                        <p className="text-xs text-slate-600 leading-relaxed font-medium bg-white/80 p-2.5 rounded-lg border border-slate-200">
                          <strong>Insight Gemini AI:</strong> {cat.insight}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Actionable Recommendations */}
          {compareResult.actionableRecommendations && compareResult.actionableRecommendations.length > 0 && (
            <div className="p-4 bg-blue-50 border border-blue-200 text-slate-900 rounded-xl text-xs leading-relaxed space-y-2">
              <strong className="block font-bold text-blue-900 text-xs">
                Rekomendasi Taktis AI untuk Bulan Depan:
              </strong>
              <ul className="list-disc list-inside space-y-1 font-medium">
                {compareResult.actionableRecommendations.map((rec, idx) => (
                  <li key={idx}>{rec}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Compare Error State */}
      {compareError && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl flex items-center gap-3 text-sm animate-fadeIn">
          <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0" />
          <div>
            <p className="font-bold">Gagal Melakukan Komparasi Bulanan AI</p>
            <p className="text-xs text-rose-700">{compareError}</p>
          </div>
        </div>
      )}

      {/* Tren pengeluaran 3 bulan dan rekomendasi penghematan */}
      {trendResult && (
        <div className="bg-white p-6 rounded-xl border border-emerald-200 shadow-xs space-y-6 animate-fadeIn">
          {/* Header */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-emerald-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-emerald-100 text-emerald-700 rounded-xl">
                <TrendingUp className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-800 text-base flex items-center gap-2">
                  <span>Analisis Tren 3 Bulan ({trendResult.currentMonthName || 'Bulan Ini'} vs Rata-Rata {trendResult.threeMonthsRangeName || '3 Bulan Terakhir'})</span>
                  <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 text-xs font-bold rounded-md">
                    Gemini AI Model
                  </span>
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  Membandingkan total pengeluaran bulan ini terhadap rata-rata 3 bulan terakhir & mengevaluasi selisih anggaran per kategori.
                </p>
              </div>
            </div>

            <div className={`px-3 py-1.5 rounded-xl border text-xs font-black flex items-center gap-1.5 self-start sm:self-center ${
              trendResult.trendStatus === 'Penghematan' 
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200' 
                : trendResult.trendStatus === 'Meningkat'
                ? 'bg-rose-50 text-rose-800 border-rose-200'
                : 'bg-blue-50 text-blue-800 border-blue-200'
            }`}>
              {trendResult.trendStatus === 'Penghematan' ? (
                <ArrowDownRight className="h-4 w-4 text-emerald-700" />
              ) : trendResult.trendStatus === 'Meningkat' ? (
                <ArrowUpRight className="h-4 w-4 text-rose-600" />
              ) : (
                <Scale className="h-4 w-4 text-blue-600" />
              )}
              <span>Tren: {trendResult.trendStatus.toUpperCase()}</span>
            </div>
          </div>

          {/* Key KPI Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-xs font-semibold text-slate-600 block">
                Total Bulan Ini ({trendResult.currentMonthName})
              </span>
              <span className="text-base font-black text-slate-800 font-mono block">
                {formatterIDR.format(trendResult.totalCurrentExpense || 0)}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
              <span className="text-xs font-semibold text-slate-600 block">
                Rata-Rata 3 Bulan Terakhir
              </span>
              <span className="text-base font-black text-slate-700 font-mono block">
                {formatterIDR.format(trendResult.totalThreeMonthAvg || 0)}
              </span>
            </div>

            <div className={`p-4 rounded-xl border space-y-1 ${
              trendResult.totalDifference > 0 ? 'bg-rose-50/70 border-rose-200' : 'bg-emerald-50/70 border-emerald-200'
            }`}>
              <span className="text-xs font-semibold text-slate-600 block">
                Selisih vs Rata-Rata
              </span>
              <span className={`text-base font-black font-mono block ${
                trendResult.totalDifference > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}>
                {trendResult.totalDifference > 0 ? '+' : ''}{formatterIDR.format(trendResult.totalDifference || 0)}
              </span>
            </div>

            <div className="p-4 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-1">
              <span className="text-xs font-semibold text-emerald-700 block">
                Perubahan % vs Rata-Rata
              </span>
              <span className="text-base font-black text-emerald-900 font-mono block">
                {trendResult.percentageVsAvg > 0 ? `+${trendResult.percentageVsAvg.toFixed(1)}%` : `${trendResult.percentageVsAvg?.toFixed(1) || 0}%`}
              </span>
            </div>
          </div>

          {/* Executive Summary */}
          {trendResult.overallTrendSummary && (
            <div className="p-4 bg-emerald-50/50 rounded-xl border border-emerald-100 text-xs text-slate-700 space-y-1">
              <p className="font-extrabold text-emerald-900 flex items-center gap-1.5 text-xs">
                <Activity className="h-4 w-4 text-emerald-700" /> Ringkasan Analisis Tren:
              </p>
              <p className="leading-relaxed font-medium text-slate-700">
                {trendResult.overallTrendSummary}
              </p>
            </div>
          )}

          {/* Top Savings Recommendations Section */}
          {trendResult.topSavingsRecommendations && trendResult.topSavingsRecommendations.length > 0 && (
            <div className="space-y-3 pt-2">
              <h4 className="font-black text-slate-800 text-xs flex items-center gap-2">
                <PiggyBank className="h-4 w-4 text-emerald-700" />
                Rekomendasi Utama Penghematan Anggaran
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {trendResult.topSavingsRecommendations.map((rec, idx) => (
                  <div key={idx} className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-xs text-slate-800">{rec.title}</span>
                      <span className="text-xs bg-emerald-700 text-white font-bold px-2 py-0.5 rounded-md shrink-0">
                        Potensi Hemat: {formatterIDR.format(rec.potentialSavingsAmount)}
                      </span>
                    </div>
                    <span className="text-xs font-bold text-emerald-700 bg-white border border-emerald-200 px-2 py-0.5 rounded inline-block">
                      Kategori: {rec.category}
                    </span>
                    <p className="text-xs text-slate-600 leading-relaxed font-medium">
                      {rec.actionPlan}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Category Breakdown & Budget Variance Table */}
          {trendResult.categoryAnalyses && trendResult.categoryAnalyses.length > 0 && (
            <div className="space-y-3 pt-2">
              <h4 className="font-black text-slate-800 text-xs flex items-center gap-2">
                <Wallet className="h-4 w-4 text-emerald-700" />
                Rincian Kategori vs Rata-Rata 3 Bulan & Batas Anggaran
              </h4>
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <tr>
                      <th className="py-2.5 px-3">Kategori</th>
                      <th className="py-2.5 px-3 font-mono">Bulan Ini</th>
                      <th className="py-2.5 px-3 font-mono">Rata2 3 Bulan</th>
                      <th className="py-2.5 px-3 font-mono">Batas Anggaran</th>
                      <th className="py-2.5 px-3 font-mono">Selisih Anggaran</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Saran Penghematan</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                    {trendResult.categoryAnalyses.map((cat, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/80 transition">
                        <td className="py-2.5 px-3 font-bold text-slate-800">{cat.category}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-800">{formatterIDR.format(cat.currentMonthAmount)}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">{formatterIDR.format(cat.threeMonthAvgAmount)}</td>
                        <td className="py-2.5 px-3 font-mono text-slate-500">
                          {cat.budgetLimit > 0 ? formatterIDR.format(cat.budgetLimit) : '-'}
                        </td>
                        <td className={`py-2.5 px-3 font-mono font-bold ${
                          cat.budgetDiff < 0 ? 'text-rose-700' : 'text-emerald-700'
                        }`}>
                          {cat.budgetLimit > 0 ? (
                            cat.budgetDiff < 0 
                              ? `Membengkak ${formatterIDR.format(Math.abs(cat.budgetDiff))}`
                              : `Sisa ${formatterIDR.format(cat.budgetDiff)}`
                          ) : '-'}
                        </td>
                        <td className="py-2.5 px-3">
                          <span className={`px-2 py-0.5 rounded text-xs font-bold ${
                            cat.status === 'Membengkak' ? 'bg-rose-100 text-rose-700' :
                            cat.status === 'Hemat' ? 'bg-emerald-100 text-emerald-700' :
                            'bg-blue-100 text-blue-700'
                          }`}>
                            {cat.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-slate-600 text-xs leading-snug">{cat.savingsRecommendation}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* General Tips */}
          {trendResult.generalTips && trendResult.generalTips.length > 0 && (
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-2">
              <span className="font-bold text-slate-700 block text-xs">
                Tips Taktis Penghematan Lainnya:
              </span>
              <ul className="list-disc list-inside space-y-1 text-slate-600 font-medium">
                {trendResult.generalTips.map((tip, idx) => (
                  <li key={idx}>{tip}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* Trend Error State */}
      {trendError && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl flex items-center gap-3 text-sm animate-fadeIn">
          <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0" />
          <div>
            <p className="font-bold">Gagal Menganalisis Tren Pengeluaran 3 Bulan</p>
            <p className="text-xs text-rose-700">{trendError}</p>
          </div>
        </div>
      )}
        </>
      )}

      {/* Hasil deteksi anomali */}
      {aiSubTab === 'anomalies' && anomalyView === 'charts' && (
        <>
      {anomalyResult && (
        <div className="bg-white p-6 rounded-xl border border-rose-200 shadow-xs space-y-5 animate-fadeIn">
          <div className="flex items-center justify-between border-b border-rose-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-rose-100 text-rose-600 rounded-xl">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-extrabold text-slate-800 text-base flex items-center gap-2">
                  <span>Hasil Deteksi Anomali & Transaksi Tidak Wajar</span>
                  <span className="px-2.5 py-0.5 bg-rose-100 text-rose-800 text-xs font-bold rounded-md">
                    Gemini AI Model
                  </span>
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  {anomalyResult.analysisPeriod || 'Perbandingan Pengeluaran Bulan Ini vs Rata-Rata 3 Bulan Sebelumnya'}
                </p>
              </div>
            </div>
            {anomalyResult.unusualTransactionsCount !== undefined && (
              <span className="px-3 py-1 bg-amber-100 text-amber-900 font-extrabold text-xs rounded-xl border border-amber-200">
                {anomalyResult.unusualTransactionsCount} Anomali Ditemukan
              </span>
            )}
          </div>

          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-xs text-slate-700 font-medium leading-relaxed">
            <strong className="text-slate-900 block mb-1"> Ringkasan Evaluasi AI:</strong>
            {anomalyResult.overallAssessment}
          </div>

          {/* Anomalies List */}
          {anomalyResult.anomalies && anomalyResult.anomalies.length > 0 ? (
            <div className="space-y-4">
              <h4 className="font-extrabold text-slate-800 text-xs">
                Daftar Lonjakan & Anomali Kategori Pengeluaran:
              </h4>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {anomalyResult.anomalies.map((anom, idx) => (
                  <div
                    key={idx}
                    className={`p-4 rounded-xl border space-y-3 ${
                      anom.severity === 'high'
                        ? 'bg-rose-50/70 border-rose-200'
                        : anom.severity === 'medium'
                        ? 'bg-amber-50/70 border-amber-200'
                        : 'bg-slate-50 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-black text-slate-800 text-sm">{anom.category}</span>
                      <span
                        className={`px-2.5 py-0.5 rounded-md text-xs font-bold ${
                          anom.severity === 'high'
                            ? 'bg-rose-600 text-white'
                            : anom.severity === 'medium'
                            ? 'bg-amber-700 text-white'
                            : 'bg-blue-600 text-white'
                        }`}
                      >
                        +{anom.increasePercentage}% SPIKE ({anom.severity.toUpperCase()})
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs font-bold pt-1 border-t border-slate-200/60">
                      <div>
                        <span className="text-xs text-slate-500 block">Bulan Ini</span>
                        <span className="text-rose-600 font-mono">{formatterIDR.format(anom.currentMonthAmount)}</span>
                      </div>
                      <div>
                        <span className="text-xs text-slate-500 block">Rata-Rata 3 Bln</span>
                        <span className="text-slate-600 font-mono">{formatterIDR.format(anom.previousAverageAmount)}</span>
                      </div>
                    </div>

                    <p className="text-xs text-slate-600 leading-relaxed font-medium bg-white/80 p-2.5 rounded-lg border border-slate-150">
                      <strong>Penjelasan Anomali:</strong> {anom.explanation}
                    </p>

                    <p className="text-xs text-emerald-800 leading-relaxed font-semibold bg-emerald-50/80 p-2.5 rounded-lg border border-emerald-150">
                      <strong>Saran AI:</strong> {anom.recommendation}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
              <span>Tidak terdeteksi anomali pengeluaran ekstrem. Pengeluaran Anda terpantau wajar dan stabil!</span>
            </div>
          )}

          {anomalyResult.aiAdvice && (
            <div className="p-4 bg-blue-50 border border-blue-200 text-blue-900 rounded-xl text-xs leading-relaxed space-y-1">
              <strong className="block font-bold"> Rekomendasi Utama Asisten Gemini AI:</strong>
              <p className="font-medium">{anomalyResult.aiAdvice}</p>
            </div>
          )}
        </div>
      )}

      {/* Anomaly Error state */}
      {anomalyError && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl flex items-center gap-3 text-sm animate-fadeIn">
          <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0" />
          <div>
            <p className="font-bold">Gagal Melakukan Deteksi Anomali AI</p>
            <p className="text-xs text-rose-700">{anomalyError}</p>
          </div>
        </div>
      )}
        </>
      )}

      {/* AI MAIN RESULT, LOADING & PLACEHOLDER (WAWASAN & ANALISIS) */}
      {aiSubTab === 'insights' && (
        <>
      {error && (
        <div className="p-4 bg-rose-50 border border-rose-200 text-rose-900 rounded-xl flex items-center gap-3 text-sm">
          <AlertTriangle className="h-5 w-5 text-rose-500 shrink-0" />
          <div>
            <p className="font-bold">Gagal Melakukan Analisis AI</p>
            <p className="text-xs text-rose-700 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {/* Loading Ambient Overlay */}
      {loading && (
        <div className="p-12 text-center flex flex-col items-center justify-center space-y-4 bg-white border border-slate-200 rounded-xl shadow-xs">
          <div className="relative flex items-center justify-center">
            <div className="w-12 h-12 rounded-full border-4 border-blue-100" />
            <Loader2 className="h-10 w-10 animate-spin text-blue-600" />
          </div>
          <div className="space-y-1.5 max-w-sm">
            <h4 className="font-bold text-slate-800 text-sm">Memproses ringkasan keuangan Anda</h4>
            <p className="text-xs text-slate-500">
              Membandingkan pengeluaran dengan anggaran bulanan, menghitung sisa cicilan, dan menyusun saran penyesuaian...
            </p>
          </div>
        </div>
      )}

      {/* Tampilan hasil analisis */}
      {result && !loading && (
        <div className="space-y-6">
          {'isFallback' in result && (result as { isFallback?: boolean }).isFallback && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-center gap-2 font-semibold">
              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0" />
              <span>
                <strong>Mode Estimasi Lokal (Non-AI):</strong> Kunci Gemini AI sedang tidak aktif/terbatas. Ringkasan di bawah dihitung secara deterministik dari data transaksi Anda tanpa mengarang angka fiktif.
              </span>
            </div>
          )}
          {/* 1. Executive Summary */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
            <h3 className="font-bold text-slate-800 text-sm mb-3">Ringkasan Kondisi Keuangan</h3>
            <p className="text-slate-600 text-sm leading-relaxed font-medium">
              {result.summary}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            {/* 2. Category Expense Analysis */}
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <h3 className="font-bold text-slate-800 text-sm">Pengeluaran per Kategori</h3>
              <div className="space-y-3.5 max-h-[420px] overflow-y-auto pr-1">
                {result.analysis.map((item) => {
                  const isOver = item.status.toLowerCase().includes('berlebih') || item.status.toLowerCase().includes('over');
                  const isWarn = item.status.toLowerCase().includes('peringatan') || item.status.toLowerCase().includes('warn');

                  return (
                    <div key={item.category} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-1.5 hover:bg-slate-100/50 transition">
                      <div className="flex justify-between items-center">
                        <strong className="text-slate-800 text-sm">{item.category}</strong>
                        <span className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                          isOver ? 'bg-rose-100 text-rose-700' :
                          isWarn ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'
                        }`}>
                          {item.status} ({item.percentageOfTotal}%)
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 leading-relaxed font-medium">
                        {item.insight}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Budget Recommendation & Adjustments */}
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
              <h3 className="font-bold text-slate-800 text-sm">Rekomendasi Penyesuaian Anggaran</h3>
              
              <div className="space-y-3.5 max-h-[420px] overflow-y-auto pr-1">
                {result.budgetSuggestions.map((sug) => (
                  <div key={sug.category} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                    <div className="flex justify-between items-start">
                      <div>
                        <h4 className="font-bold text-slate-800 text-sm">{sug.category}</h4>
                        <div className="flex gap-4 mt-1 text-xs font-bold">
                          <span className="text-slate-500">Semula: <strong className="text-slate-700">{formatterIDR.format(sug.currentBudget)}</strong></span>
                          <span className="text-blue-600">Saran AI: <strong className="text-blue-700">{formatterIDR.format(sug.recommendedBudget)}</strong></span>
                        </div>
                      </div>

                      <button
                        onClick={() => {
                          onApplyBudgetSuggestion(sug.category, sug.recommendedBudget);
                          showToast({
                            type: 'success',
                            title: 'Anggaran Diperbarui',
                            message: `Batas anggaran untuk "${sug.category}" berhasil disesuaikan menjadi ${formatterIDR.format(sug.recommendedBudget)}.`,
                          });
                        }}
                        className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition cursor-pointer"
                      >
                        Terapkan
                      </button>
                    </div>
                    
                    <p className="text-xs text-slate-500 leading-relaxed bg-white p-2.5 rounded-lg border border-slate-200 font-medium">
                      <strong>Rasionalisasi AI:</strong> {sug.reason}
                    </p>
                  </div>
                ))}
              </div>
            </div>

          </div>

          {/* 4. Debt, Emergency Fund, and Investment Strategic Advice */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Debt Strategist */}
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-800 text-sm flex items-center gap-1.5">
                <ArrowRightLeft className="h-5 w-5 text-blue-600" />
                Saran Pelunasan Utang
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-medium">
                {result.debtAdvice}
              </p>
            </div>

            {/* Emergency Fund Advisor */}
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-800 text-sm flex items-center gap-1.5">
                <CheckCircle2 className="h-5 w-5 text-emerald-700" />
                Saran Dana Darurat
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-medium">
                {result.emergencyFundAdvice}
              </p>
            </div>

            {/* Investment Portfolio Advisor */}
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-3">
              <h3 className="font-bold text-slate-800 text-sm flex items-center gap-1.5">
                <TrendingUp className="h-5 w-5 text-blue-600" />
                Saran Alokasi Investasi
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed font-medium">
                {result.investmentAdvice || "Belum ada alokasi aset portofolio investasi terdaftar. Anda dapat memulai investasi berkala dari kategori saham, reksadana, atau logam mulia untuk mendiversifikasi aset Anda."}
              </p>
            </div>

          </div>

          {/* 5. Habits / Discipline Tips */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <h3 className="font-bold text-slate-800 text-sm">Saran Pengelolaan Keuangan</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {result.disciplineTips.map((tip, idx) => (
                <div key={idx} className="p-4 bg-blue-50/50 border border-blue-100 rounded-xl space-y-2 relative">
                  <div className="w-6 h-6 bg-blue-100 rounded-full flex items-center justify-center text-xs font-black text-blue-600">
                    {idx + 1}
                  </div>
                  <p className="text-xs text-slate-700 leading-relaxed font-semibold">
                    {tip}
                  </p>
                </div>
              ))}
            </div>
          </div>

        </div>
      )}

      {/* Placeholder State (on first load) */}
      {!result && !loading && (
        <div className="p-12 text-center flex flex-col items-center justify-center space-y-4 bg-white border border-slate-200 rounded-xl shadow-xs">
          <div className="p-4 bg-blue-50 text-blue-600 rounded-full">
            <Activity className="h-8 w-8" />
          </div>
          <div className="space-y-1.5 max-w-sm">
            <h4 className="font-bold text-slate-800 text-sm">Belum ada analisis yang dijalankan</h4>
            <p className="text-xs text-slate-500">
              Pastikan transaksi dan anggaran bulanan sudah terisi, lalu klik tombol analisis di atas untuk melihat ringkasan dan saran penyesuaian.
            </p>
          </div>
        </div>
      )}
        </>
      )}
      </Suspense>
    </div>
  );
};
