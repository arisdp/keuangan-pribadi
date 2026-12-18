import React, { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  BackupDetailsDrawer,
  FinancialSummaryModalButton,
  MiniSparklineStatsRow,
  SpringGlowCard,
} from './SpringGlowCard';
import { Debt, Account, Transaction, KprPreset, KprCoaMappingConfig } from '../types';
import { FormattedNumberInput } from './FormattedNumberInput';
import { AccountBrandBadge } from './FinanceIcons';
import { KprAmortizationChart, computeKprSchedule } from './KprAmortizationChart';
import { DebtReconciliationModal } from './DebtReconciliationModal';
import { SimulatorDtiProjection } from '../utils/debtAlternativeAndDti';
import { DebtPaidRadialGauge } from './DebtPaidRadialGauge';

const LoanBalanceTrendChart = lazy(() =>
  import('./LoanBalanceTrendChart').then((m) => ({ default: m.LoanBalanceTrendChart }))
);
const DebtCategoryPieCard = lazy(() =>
  import('./DebtCategoryPieCard').then((m) => ({ default: m.DebtCategoryPieCard }))
);
const KprInterestRateWhatIfCard = lazy(() =>
  import('./KprInterestRateWhatIfCard').then((m) => ({ default: m.KprInterestRateWhatIfCard }))
);
const DebtAccelerationDashboard = lazy(() =>
  import('./DebtAccelerationDashboard').then((m) => ({ default: m.DebtAccelerationDashboard }))
);
const DebtPayoffCalendar = lazy(() =>
  import('./DebtPayoffCalendar').then((m) => ({ default: m.DebtPayoffCalendar }))
);
const DebtPayoffTrendsChart = lazy(() =>
  import('./DebtPayoffTrendsChart').then((m) => ({ default: m.DebtPayoffTrendsChart }))
);
const DebtToIncomeImpactGauge = lazy(() =>
  import('./DebtToIncomeImpactGauge').then((m) => ({ default: m.DebtToIncomeImpactGauge }))
);
const AlternativeStrategySimulator = lazy(() =>
  import('./AlternativeStrategySimulator').then((m) => ({ default: m.AlternativeStrategySimulator }))
);
const RefinancingEligibilityCalculator = lazy(() =>
  import('./RefinancingEligibilityCalculator').then((m) => ({ default: m.RefinancingEligibilityCalculator }))
);
import {
  AccelerationDebtInput,
  simulateDebtAcceleration,
} from '../utils/debtAcceleration';
import {
  computeDebtCyclePaymentStatus,
  computeDebtPaidProgress,
  DebtPaidProgressSummary,
  evaluateSixMonthClearanceMilestone,
} from '../utils/debtProgressAndMilestones';
import { showToast } from '../utils/toast';
import { TablePaginationBar, computePaginationSlice } from './TablePaginationBar';
import {
  buildCreditAccountVirtualDebts,
  buildUnifiedDebts,
} from '../utils/unifiedDebts';
import {
  DEFAULT_KPR_PRESETS,
  DEFAULT_KPR_COA_MAPPING,
  calculateKprClosingCosts,
  resolveEffectiveKprCoaMapping,
} from '../utils/kprPresets';
import {
  LoanProviderPresetId,
  LoanCalculationMethod,
  AdminFeeMode,
  getLoanProviderPreset,
  getDefaultLoanCalculationMethod,
  calculateLoanFromProviderRule,
  toLoanProviderPresets,
} from '../utils/loanProviderPresets';
import { AccountCOA, DEFAULT_COA_LIST } from '../coaUtils';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  SerializableLoanProviderPreset,
} from '../utils/masterReferenceCatalog';
import {
  applyAccountBalanceChange,
  DebtReconciliationPayload,
  getAccountCreditBill,
  getCreditOverlimitAmount,
  getTransactionAccountDelta,
  isCreditAccount,
  isOperatingIncome,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  parseLocalDate,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import {
  Calculator,
  ListOrdered,
  AlertCircle,
  Plus,
  Trash2,
  ShieldAlert,
  ArrowLeftRight,
  Info,
  Calendar,
  Clock,
  Home,
  ChevronDown,
  ChevronUp,
  Wallet,
  CheckCircle2,
  Landmark,
  ShieldCheck,
  AlertTriangle,
  TrendingUp,
  BarChart3,
  Percent,
  Edit3,
  RotateCcw,
} from 'lucide-react';

export function getDaysUntilDue(dueDate?: string, dueDay?: number) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (dueDate) {
    const due = parseLocalDate(dueDate);
    if (!due) return { days: null, text: '-', status: 'none' as const };
    due.setHours(0, 0, 0, 0);
    const diffTime = due.getTime() - today.getTime();
    const days = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    
    if (days < 0) {
      return { days, text: `Terlewat ${Math.abs(days)} hari!`, status: 'urgent' as const };
    } else if (days === 0) {
      return { days, text: 'HARI INI!', status: 'urgent' as const };
    } else if (days <= 3) {
      return { days, text: `${days} hari lagi`, status: 'urgent' as const };
    } else if (days <= 7) {
      return { days, text: `${days} hari lagi`, status: 'warning' as const };
    } else {
      return { days, text: `${days} hari lagi`, status: 'safe' as const };
    }
  }

  if (dueDay && dueDay >= 1 && dueDay <= 31) {
    const currentYear = today.getFullYear();
    const currentMonth = today.getMonth();
    const currentDay = today.getDate();

    const lastDayThisMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const clampedThisMonthDay = Math.min(dueDay, lastDayThisMonth);
    let targetDate = new Date(currentYear, currentMonth, clampedThisMonthDay);
    if (clampedThisMonthDay < currentDay) {
      const lastDayNextMonth = new Date(currentYear, currentMonth + 2, 0).getDate();
      targetDate = new Date(currentYear, currentMonth + 1, Math.min(dueDay, lastDayNextMonth));
    }
    targetDate.setHours(0, 0, 0, 0);

    const diffTime = targetDate.getTime() - today.getTime();
    const days = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

    if (days === 0) {
      return { days, text: `HARI INI (Tgl ${dueDay})!`, status: 'urgent' as const };
    } else if (days <= 3) {
      return { days, text: `${days} hari lagi (Tgl ${dueDay})`, status: 'urgent' as const };
    } else if (days <= 7) {
      return { days, text: `${days} hari lagi (Tgl ${dueDay})`, status: 'warning' as const };
    } else {
      return { days, text: `${days} hari lagi (Tgl ${dueDay})`, status: 'safe' as const };
    }
  }

  return { days: null, text: '-', status: 'none' as const };
}

interface DebtTabProps {
  debts: Debt[];
  accounts: Account[];
  transactions?: Transaction[];
  coaList?: AccountCOA[];
  debtCategories?: string[];
  loanProviderPresets?: SerializableLoanProviderPreset[];
  kprPresets?: KprPreset[];
  kprCoaMapping?: KprCoaMappingConfig;
  onAddDebt: (
    debt: Omit<Debt, 'id'>,
    bankLink?:
      | string
      | {
          accountId: string;
          linkAccount?: boolean;
          disbursementMode?: 'cash' | 'direct_asset' | 'direct_expense';
          disbursementCoaCode?: string;
          transactionType?: 'income' | 'expense';
          postKprInitialCostsToJournal?: boolean;
          disbursementCashAmount?: number;
        }
  ) => void;
  onDeleteDebt: (id: string) => void;
  onReconcileDebt?: (payload: DebtReconciliationPayload) => void;
  onNavigateToPayDebt?: (debtId?: string) => void;
  externalStrategyConfig?: {
    strategy: 'avalanche' | 'snowball';
    extraMonthly?: number;
    targetDebtId?: string;
    nonce: number;
  } | null;
}

export const DebtTab: React.FC<DebtTabProps> = ({
  debts,
  accounts,
  transactions = [],
  coaList = DEFAULT_COA_LIST,
  debtCategories = DEFAULT_MASTER_REFERENCE_CATALOG.debtCategories,
  loanProviderPresets = DEFAULT_MASTER_REFERENCE_CATALOG.loanProviderPresets,
  kprPresets = DEFAULT_KPR_PRESETS,
  kprCoaMapping = DEFAULT_KPR_COA_MAPPING,
  onAddDebt,
  onDeleteDebt,
  onReconcileDebt,
  onNavigateToPayDebt,
  externalStrategyConfig,
}) => {
  const prefersReducedMotion = useReducedMotion();

  // Custom Modal/Dialog States to replace window.confirm and window.alert
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  const [alertModal, setAlertModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
  } | null>(null);

  const showConfirm = (title: string, message: string, onConfirm: () => void) => {
    setConfirmModal({ isOpen: true, title, message, onConfirm });
  };

  const showAlert = (title: string, message: string) => {
    setAlertModal({ isOpen: true, title, message });
  };

  const [reconcilingDebt, setReconcilingDebt] = useState<Debt | null>(null);

  // Sub-tab navigation & unified trend toggle
  const [debtSubTab, setDebtSubTab] = useState<'overview' | 'simulator' | 'kpr'>('overview');
  const [debtTrendMode, setDebtTrendMode] = useState<'payoff' | 'balance'>('payoff');

  // Strategy toggle, shared acceleration extra payment & Obligation status filter
  const [strategy, setStrategy] = useState<'snowball' | 'avalanche'>('avalanche');
  const [accelerationExtraPayment, setAccelerationExtraPayment] = useState<number>(500000);
  const [obligationStatusFilter, setObligationStatusFilter] = useState<'active' | 'paid' | 'all'>('active');
  const [activeDebtPage, setActiveDebtPage] = useState(1);
  const [activeDebtPageSize, setActiveDebtPageSize] = useState(8);
  const [paidDebtPage, setPaidDebtPage] = useState(1);
  const [paidDebtPageSize, setPaidDebtPageSize] = useState(8);
  const [simulatorDtiProjection, setSimulatorDtiProjection] =
    useState<SimulatorDtiProjection | null>(null);

  const effectiveLoanPresets = useMemo(
    () => toLoanProviderPresets(loanProviderPresets),
    [loanProviderPresets]
  );

  const effectiveDebtCategories = useMemo(() => {
    const base =
      debtCategories && debtCategories.length > 0
        ? debtCategories
        : DEFAULT_MASTER_REFERENCE_CATALOG.debtCategories;
    return Array.from(new Set(base.map((c) => c.trim()).filter(Boolean)));
  }, [debtCategories]);

  const directDisbursementCoaOptions = useMemo(() => {
    const source = coaList && coaList.length > 0 ? coaList : DEFAULT_COA_LIST;
    const priorityOrder = ['1600', '1610', '5900'];
    const eligible = source.filter(
      (c) =>
        c.normalBalance === 'Debet' &&
        ((c.category === 'Asset' && !['1100', '1190', '1200', '1300'].includes(c.code)) ||
          c.category === 'Expense')
    );
    return [...eligible].sort((a, b) => {
      const pa = priorityOrder.indexOf(a.code);
      const pb = priorityOrder.indexOf(b.code);
      if (pa !== -1 && pb !== -1) return pa - pb;
      if (pa !== -1) return -1;
      if (pb !== -1) return 1;
      return a.code.localeCompare(b.code);
    });
  }, [coaList]);

  // Add Debt form state (with automatic loan provider preset rules)
  const initialLoanPreset = getLoanProviderPreset('spinjam', effectiveLoanPresets);
  const initialLoanRule = initialLoanPreset.getRuleForTenor(initialLoanPreset.defaultTenor);
  const [loanProviderId, setLoanProviderId] = useState<LoanProviderPresetId>('spinjam');
  const [loanPrincipalInput, setLoanPrincipalInput] = useState('');
  const [loanTenorMonths, setLoanTenorMonths] = useState<number>(initialLoanPreset.defaultTenor);
  const [loanMonthlyRateInput, setLoanMonthlyRateInput] = useState<string>(
    String(initialLoanRule.monthlyFlatRatePct)
  );
  const [loanAdminFeePctInput, setLoanAdminFeePctInput] = useState<string>(
    String(initialLoanRule.adminFeePct)
  );
  const [loanAdminFeeMode, setLoanAdminFeeMode] = useState<AdminFeeMode>(
    initialLoanRule.adminFeeMode
  );
  const [loanCalculationMethod, setLoanCalculationMethod] = useState<LoanCalculationMethod>(
    getDefaultLoanCalculationMethod('spinjam')
  );
  const [loanCustomInstallmentInput, setLoanCustomInstallmentInput] = useState<string>('');

  const [name, setName] = useState(initialLoanPreset.defaultName);
  const [balance, setBalance] = useState('');
  const [interestRate, setInterestRate] = useState('');
  const [minPayment, setMinPayment] = useState('');
  const [purpose, setPurpose] = useState<'productive' | 'consumptive'>(initialLoanPreset.defaultPurpose);
  const [category, setCategory] = useState(initialLoanPreset.defaultCategory);
  const [dueDayInput, setDueDayInput] = useState('');
  const [linkBankEnabled, setLinkBankEnabled] = useState<boolean>(false);
  const [addDisburseAccountId, setAddDisburseAccountId] = useState('');
  const [debtDisbursementMode, setDebtDisbursementMode] = useState<'cash' | 'direct_asset' | 'direct_expense'>('cash');
  const [debtDisbursementCoaCode, setDebtDisbursementCoaCode] = useState<string>('1610');
  const [kprDisbursementMode, setKprDisbursementMode] = useState<'direct_asset' | 'cash'>('direct_asset');

  const activeLoanPreset = useMemo(
    () => getLoanProviderPreset(loanProviderId, effectiveLoanPresets),
    [loanProviderId, effectiveLoanPresets]
  );

  const isPresetLoanMode = loanProviderId !== 'custom';

  const loanRuleCalculation = useMemo(() => {
    const parsedPrincipal = normalizeAbsAmount(parseFloat(loanPrincipalInput));
    const parsedMonthlyRate = Math.max(0, parseFloat(loanMonthlyRateInput) || 0);
    const parsedAdminPct = Math.max(0, parseFloat(loanAdminFeePctInput) || 0);
    const parsedOverrideInstallment = normalizeAbsAmount(parseFloat(loanCustomInstallmentInput));
    return calculateLoanFromProviderRule({
      providerId: loanProviderId,
      principal: parsedPrincipal,
      tenorMonths: loanTenorMonths,
      monthlyFlatRatePct: parsedMonthlyRate,
      adminFeePct: parsedAdminPct,
      adminFeeMode: loanAdminFeeMode,
      calculationMethod: loanCalculationMethod,
      overrideMonthlyInstallment: parsedOverrideInstallment > 0 ? parsedOverrideInstallment : undefined,
      customPresets: effectiveLoanPresets,
    });
  }, [
    loanProviderId,
    loanPrincipalInput,
    loanTenorMonths,
    loanMonthlyRateInput,
    loanAdminFeePctInput,
    loanAdminFeeMode,
    loanCalculationMethod,
    loanCustomInstallmentInput,
    effectiveLoanPresets,
  ]);

  const handleSelectLoanProvider = (nextId: LoanProviderPresetId) => {
    const prevPreset = getLoanProviderPreset(loanProviderId, effectiveLoanPresets);
    const nextPreset = getLoanProviderPreset(nextId, effectiveLoanPresets);
    const nextRule = nextPreset.getRuleForTenor(nextPreset.defaultTenor);

    setLoanProviderId(nextId);
    setCategory(nextPreset.defaultCategory);
    setPurpose(nextPreset.defaultPurpose);
    setLoanTenorMonths(nextPreset.defaultTenor);
    setLoanMonthlyRateInput(String(nextRule.monthlyFlatRatePct));
    setLoanAdminFeePctInput(String(nextRule.adminFeePct));
    setLoanAdminFeeMode(nextRule.adminFeeMode);
    setLoanCalculationMethod(getDefaultLoanCalculationMethod(nextId));
    setLoanCustomInstallmentInput('');

    const trimmedName = name.trim();
    const isAutoPresetName =
      !trimmedName ||
      trimmedName === prevPreset.defaultName ||
      effectiveLoanPresets.some((p) => p.defaultName && p.defaultName === trimmedName);

    if (isAutoPresetName) {
      setName(nextId === 'custom' ? '' : nextPreset.defaultName);
    }
  };

  const handleSelectLoanTenor = (nextTenor: number) => {
    setLoanTenorMonths(nextTenor);
    const rule = activeLoanPreset.getRuleForTenor(nextTenor);
    setLoanMonthlyRateInput(String(rule.monthlyFlatRatePct));
    setLoanAdminFeePctInput(String(rule.adminFeePct));
    setLoanAdminFeeMode(rule.adminFeeMode);
    setLoanCustomInstallmentInput('');
  };

  // KPR calculator state
  const [kprName, setKprName] = useState('KPR Rumah Tinggal');
  const [kprPropertyPrice, setKprPropertyPrice] = useState<number>(500000000);
  const [kprDownPayment, setKprDownPayment] = useState<number>(100000000);
  const [kprTenorYears, setKprTenorYears] = useState<number>(15);
  const [kprScheme, setKprScheme] = useState<'annuity' | 'tiered' | 'flat'>('tiered');
  const [kprAnnuityMethod, setKprAnnuityMethod] = useState<'annual' | 'monthly'>('annual');
  const [kprAnnualRate, setKprAnnualRate] = useState<number>(8.5);
  const [kprFixedRate, setKprFixedRate] = useState<number>(5.5);
  const [kprFixedYears, setKprFixedYears] = useState<number>(3);
  const [kprFloatingRate, setKprFloatingRate] = useState<number>(11.5);
  const [kprActualBankInstallment, setKprActualBankInstallment] = useState<number>(0);
  const [kprDueDay, setKprDueDay] = useState<number>(10);
  const [kprPurpose, setKprPurpose] = useState<'productive' | 'consumptive'>('productive');
  const [kprLinkBankEnabled, setKprLinkBankEnabled] = useState<boolean>(false);
  const [kprDisburseAccountId, setKprDisburseAccountId] = useState<string>('');
  const [kprBankTxType, setKprBankTxType] = useState<'expense' | 'income'>('expense');
  const [kprPostInitialFees, setKprPostInitialFees] = useState<boolean>(false);
  const [showKprAmortization, setShowKprAmortization] = useState<boolean>(false);
  const [kprVisualSource, setKprVisualSource] = useState<'calculator' | 'saved'>('calculator');
  const [selectedSavedKprId, setSelectedSavedKprId] = useState<string>('');
  const [selectedKprPresetId, setSelectedKprPresetId] = useState<string>(kprPresets[0]?.id || '');

  const activeKprPreset = useMemo(() => {
    return kprPresets.find((p) => p.id === selectedKprPresetId) || kprPresets[0] || DEFAULT_KPR_PRESETS[0];
  }, [kprPresets, selectedKprPresetId]);

  const effectiveKprCoa = useMemo(() => {
    return resolveEffectiveKprCoaMapping(kprCoaMapping, activeKprPreset);
  }, [kprCoaMapping, activeKprPreset]);

  const applyKprPreset = (preset: KprPreset) => {
    setSelectedKprPresetId(preset.id);
    setKprScheme(preset.scheme);
    if (preset.id === 'kpr-flpp-subsidi') {
      setKprAnnuityMethod('annual');
    }
    setKprTenorYears(preset.tenorYears);
    setKprDownPayment(Math.round((kprPropertyPrice || 0) * (preset.dpPercent / 100)));
    setKprAnnualRate(preset.annualRate);
    setKprFixedRate(preset.fixedRate);
    setKprFixedYears(Math.min(preset.tenorYears, preset.fixedYears));
    setKprFloatingRate(preset.floatingRate);
    setKprActualBankInstallment(0);
  };

  const handleSelectKprScheme = (nextScheme: 'annuity' | 'tiered' | 'flat') => {
    if (kprScheme === 'tiered' && nextScheme !== 'tiered' && kprFixedRate > 0) {
      setKprAnnualRate(kprFixedRate);
    } else if (kprScheme !== 'tiered' && nextScheme === 'tiered' && kprAnnualRate > 0) {
      setKprFixedRate(kprAnnualRate);
    }
    setKprScheme(nextScheme);
  };

  // Debt Payment Capacity optional income simulation override
  const [customMonthlyIncome, setCustomMonthlyIncome] = useState<number | null>(null);
  const [isEditingIncome, setIsEditingIncome] = useState<boolean>(false);

  const formatterIDR = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  const formatCompactIDR = (value: number) => {
    const absVal = Math.abs(value);
    if (absVal >= 1_000_000_000) return `Rp ${(value / 1_000_000_000).toFixed(1)}M`;
    if (absVal >= 1_000_000) return `Rp ${(value / 1_000_000).toFixed(1)}jt`;
    if (absVal >= 1_000) return `Rp ${Math.round(value / 1_000)}rb`;
    return `Rp ${Math.round(value)}`;
  };

  // Extract credit cards and paylaters into virtual debts
  const accountDebts = useMemo(
    () => buildCreditAccountVirtualDebts(accounts, { useRawAccountId: true }),
    [accounts]
  );

  const allDebts = useMemo(
    () => buildUnifiedDebts(debts, accounts, { useRawAccountId: true }),
    [debts, accounts]
  );

  const activeAccelerationDebts = useMemo<AccelerationDebtInput[]>(
    () =>
      allDebts
        .filter((d) => d.balance > 0)
        .map((d) => ({
          id: d.id,
          name: d.name,
          balance: d.balance,
          interestRate: d.interestRate,
          minPayment: d.minPayment,
          category: d.category,
          dueDay: d.dueDay,
          dueDate: 'dueDate' in d ? d.dueDate : undefined,
        })),
    [allDebts]
  );

  const accelerationSimulation = useMemo(
    () => simulateDebtAcceleration(activeAccelerationDebts, accelerationExtraPayment, strategy),
    [activeAccelerationDebts, accelerationExtraPayment, strategy]
  );

  // Per-debt percentage-paid progress map (for radial progress gauges on every liability)
  const debtProgressById = useMemo<Record<string, DebtPaidProgressSummary>>(() => {
    const map: Record<string, DebtPaidProgressSummary> = {};
    for (const d of allDebts) {
      map[d.id] = computeDebtPaidProgress(d, transactions);
    }
    return map;
  }, [allDebts, transactions]);

  // 6-Month Full Debt Clearance Milestone Alert System (celebratory toast notification)
  const activeMilestoneAlert = useMemo(
    () =>
      evaluateSixMonthClearanceMilestone({
        context: 'active-plan',
        hasActiveDebts: accelerationSimulation.hasActiveDebts,
        strategy,
        monthsToPayoff: accelerationSimulation.selectedResult.monthsToPayoff,
        payoffDateLabel: accelerationSimulation.selectedResult.payoffDateLabel,
        interestSaved: accelerationSimulation.selectedResult.interestSaved,
        capped: accelerationSimulation.selectedResult.capped,
      }),
    [accelerationSimulation, strategy]
  );

  const lastAnnouncedMilestoneRef = useRef<string | null>(null);
  useEffect(() => {
    if (!activeMilestoneAlert.isQualified) {
      lastAnnouncedMilestoneRef.current = null;
      return;
    }
    if (lastAnnouncedMilestoneRef.current === activeMilestoneAlert.milestoneKey) {
      return;
    }
    const timer = window.setTimeout(() => {
      lastAnnouncedMilestoneRef.current = activeMilestoneAlert.milestoneKey;
      showToast({
        type: 'success',
        title: activeMilestoneAlert.toastTitle,
        message: activeMilestoneAlert.toastMessage,
        duration: 6500,
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [activeMilestoneAlert]);

  const liquidAccounts = accounts
    .filter(a => a.type !== 'credit-card' && a.type !== 'paylater')
    .sort((a, b) => (a.type === 'bank' ? -1 : 1) - (b.type === 'bank' ? -1 : 1));

  // Calculate order of payment based on selected strategy (only for debts with balance > 0)
  const getOrderedDebts = () => {
    const list = allDebts.filter(d => d.balance > 0);
    if (strategy === 'snowball') {
      // Order by balance ASC
      return list.sort((a, b) => a.balance - b.balance);
    } else {
      // Order by interest rate DESC
      return list.sort((a, b) => b.interestRate - a.interestRate);
    }
  };

  const orderedDebts = getOrderedDebts();
  const paidOffDebts = allDebts
    .filter((d) => d.balance <= 0)
    .sort((a, b) => Number(a.isAccount) - Number(b.isAccount) || a.name.localeCompare(b.name));
  const totalDebtBalance = allDebts.reduce((sum, d) => sum + d.balance, 0);
  const totalMinPayment = allDebts
    .filter((d) => d.balance > 0)
    .reduce((sum, d) => sum + d.minPayment, 0);

  // KPR calculation memo
  const kprCalculation = useMemo(() => {
    const propertyPrice = Math.max(0, kprPropertyPrice || 0);
    const downPayment = Math.min(propertyPrice, Math.max(0, kprDownPayment || 0));
    const principal = Math.max(0, propertyPrice - downPayment);
    const dpPercent = propertyPrice > 0 ? (downPayment / propertyPrice) * 100 : 0;
    const tenorYears = Math.max(1, Math.min(35, kprTenorYears || 1));
    const tenorMonths = tenorYears * 12;

    const computed = computeKprSchedule({
      principal,
      tenorMonths,
      scheme: kprScheme,
      annuityMethod: kprAnnuityMethod,
      annualRate: kprAnnualRate,
      fixedRate: kprFixedRate,
      fixedYears: kprFixedYears,
      floatingRate: kprFloatingRate,
      isEstimate: false,
    });

    const closingCosts = calculateKprClosingCosts(propertyPrice, principal, activeKprPreset);

    return {
      ...computed,
      dpPercent,
      closingCosts,
      totalInitialCashNeeded: downPayment + closingCosts.totalClosingCosts,
    };
  }, [
    kprPropertyPrice,
    kprDownPayment,
    kprTenorYears,
    kprScheme,
    kprAnnuityMethod,
    kprAnnualRate,
    kprFixedRate,
    kprFixedYears,
    kprFloatingRate,
    activeKprPreset,
  ]);

  // Active saved KPR debts for amortization visualization
  const activeKprDebts = useMemo(
    () =>
      debts.filter(
        (d) =>
          d.balance > 0 &&
          (d.category === 'KPR / Properti' || Boolean(d.kprScheme) || /\bkpr\b/i.test(d.name))
      ),
    [debts]
  );

  // Debt-to-income ratio memo
  const debtCapacitySummary = useMemo(() => {
    const now = new Date();
    const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

    const incomeTxs = transactions.filter((tx) => isOperatingIncome(tx));

    const currentMonthIncome = incomeTxs
      .filter((tx) => {
        const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
        return Boolean(normDate && normDate.startsWith(currentYM));
      })
      .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0);

    let detectedMonthlyIncome = currentMonthIncome;
    let incomeSourceLabel = `Bulan Berjalan (${currentYM})`;

    if (detectedMonthlyIncome <= 0 && incomeTxs.length > 0) {
      const monthTotals = new Map<string, number>();
      incomeTxs.forEach((tx) => {
        const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
        if (!normDate) return;
        const ym = normDate.slice(0, 7);
        if (ym > currentYM) return; // Ignore future-dated scheduled income entries
        monthTotals.set(ym, (monthTotals.get(ym) || 0) + normalizeAbsAmount(tx.amount));
      });
      const sortedMonths = Array.from(monthTotals.keys()).sort((a, b) => b.localeCompare(a));
      if (sortedMonths.length > 0) {
        const latestYM = sortedMonths[0];
        detectedMonthlyIncome = monthTotals.get(latestYM) || 0;
        incomeSourceLabel = `Bulan Terakhir Tercatat (${latestYM})`;
      }
    } else if (incomeTxs.length === 0) {
      incomeSourceLabel = 'Belum ada transaksi pendapatan tercatat';
    }

    const effectiveMonthlyIncome =
      customMonthlyIncome !== null ? Math.max(0, customMonthlyIncome) : detectedMonthlyIncome;

    if (customMonthlyIncome !== null) {
      incomeSourceLabel = 'Simulasi Pendapatan Manual';
    }

    const healthyLimitPct = 30;
    const healthyMaxInstallment = effectiveMonthlyIncome * (healthyLimitPct / 100);
    const hasIncome = effectiveMonthlyIncome > 0;
    const dtiRatio = hasIncome
      ? (totalMinPayment / effectiveMonthlyIncome) * 100
      : totalMinPayment > 0
      ? 100
      : 0;

    const excessOverHealthy = Math.max(0, totalMinPayment - healthyMaxInstallment);
    const remainingHealthyRoom = Math.max(0, healthyMaxInstallment - totalMinPayment);
    const freeCashAfterDebt = Math.max(0, effectiveMonthlyIncome - totalMinPayment);

    let status: 'empty' | 'very-healthy' | 'healthy' | 'warning' | 'danger' | 'no-income' = 'very-healthy';
    if (!hasIncome && totalMinPayment === 0) {
      status = 'empty';
    } else if (!hasIncome && totalMinPayment > 0) {
      status = 'no-income';
    } else if (dtiRatio > 40) {
      status = 'danger';
    } else if (dtiRatio > healthyLimitPct) {
      status = 'warning';
    } else if (dtiRatio > 20) {
      status = 'healthy';
    } else {
      status = 'very-healthy';
    }

    const kprFirstInstallment = Math.round(kprCalculation.firstMonthPayment);
    const projectedWithKprInstallment = totalMinPayment + kprFirstInstallment;
    const projectedWithKprDti = hasIncome
      ? (projectedWithKprInstallment / effectiveMonthlyIncome) * 100
      : projectedWithKprInstallment > 0
      ? 100
      : 0;

    return {
      detectedMonthlyIncome,
      effectiveMonthlyIncome,
      incomeSourceLabel,
      totalMinPayment,
      healthyLimitPct,
      healthyMaxInstallment,
      dtiRatio,
      excessOverHealthy,
      remainingHealthyRoom,
      freeCashAfterDebt,
      status,
      hasIncome,
      kprFirstInstallment,
      projectedWithKprInstallment,
      projectedWithKprDti,
    };
  }, [transactions, customMonthlyIncome, totalMinPayment, kprCalculation.firstMonthPayment]);

  // What-if simulator states and computation memo
  const [selectedSimDebtId, setSelectedSimDebtId] = useState<string>('all');
  const [simExtraMonthly, setSimExtraMonthly] = useState<number>(250000);
  const [simLumpSum, setSimLumpSum] = useState<number>(0);

  useEffect(() => {
    if (!externalStrategyConfig) return;
    setDebtSubTab('simulator');
    setStrategy(externalStrategyConfig.strategy);
    if (
      typeof externalStrategyConfig.extraMonthly === 'number' &&
      Number.isFinite(externalStrategyConfig.extraMonthly)
    ) {
      const normalizedExtra = Math.max(0, Math.round(externalStrategyConfig.extraMonthly));
      setSimExtraMonthly(normalizedExtra);
      setAccelerationExtraPayment(normalizedExtra);
    }
    if (externalStrategyConfig.targetDebtId) {
      setSelectedSimDebtId(externalStrategyConfig.targetDebtId);
    }
  }, [externalStrategyConfig]);

  const simResult = React.useMemo(() => {
    const targetDebts = selectedSimDebtId === 'all'
      ? allDebts.filter(d => d.balance > 0)
      : allDebts.filter(d => d.id === selectedSimDebtId && d.balance > 0);

    if (targetDebts.length === 0) {
      return {
        totalBalance: 0,
        baseMonths: 0,
        accMonths: 0,
        monthsSaved: 0,
        baseTotalInterest: 0,
        accTotalInterest: 0,
        interestSaved: 0,
        basePayoffDateStr: '-',
        accPayoffDateStr: '-',
      };
    }

    const totalBalance = targetDebts.reduce((sum, d) => sum + d.balance, 0);

    // Unified Avalanche / Snowball priority rollover simulator (consistent with DebtAccelerationDashboard)
    const runPriorityRolloverSim = (extraMonthly: number, lumpSum: number) => {
      const state = [...targetDebts]
        .sort((a, b) =>
          strategy === 'snowball'
            ? a.balance - b.balance || b.interestRate - a.interestRate
            : b.interestRate - a.interestRate || a.balance - b.balance
        )
        .map((d) => {
          const monthlyRate = d.interestRate > 0 ? d.interestRate / 100 / 12 : 0;
          const minPay = Math.max(d.minPayment || 0, d.balance * monthlyRate + 10000);
          return {
            balance: d.balance,
            monthlyRate,
            minPay,
          };
        });

      // Apply lump sum sequentially to highest-priority debt first
      let remainingLump = Math.max(0, lumpSum);
      for (const item of state) {
        if (remainingLump <= 0) break;
        const applied = Math.min(item.balance, remainingLump);
        item.balance -= applied;
        remainingLump -= applied;
      }

      const baseMonthlyBudget =
        state.reduce((s, item) => s + item.minPay, 0) + Math.max(0, extraMonthly);
      let months = 0;
      let totalInterest = 0;

      while (state.some((item) => item.balance > 0.01) && months < 480) {
        months += 1;
        let monthlyBudgetRemaining = baseMonthlyBudget;

        // 1. Accrue monthly interest and pay scheduled minimum on active debts
        for (const item of state) {
          if (item.balance <= 0.01) continue;
          const interest = item.balance * item.monthlyRate;
          totalInterest += interest;
          const totalDue = item.balance + interest;
          const scheduledPay = Math.min(totalDue, item.minPay);
          item.balance = Math.max(0, totalDue - scheduledPay);
          monthlyBudgetRemaining = Math.max(0, monthlyBudgetRemaining - scheduledPay);
        }

        // 2. Roll over extra + freed minimums into the top-priority active debt
        if (monthlyBudgetRemaining > 0.01) {
          for (const item of state) {
            if (item.balance <= 0.01 || monthlyBudgetRemaining <= 0.01) continue;
            const extraApplied = Math.min(item.balance, monthlyBudgetRemaining);
            item.balance = Math.max(0, item.balance - extraApplied);
            monthlyBudgetRemaining -= extraApplied;
          }
        }
      }

      return { months, totalInterest };
    };

    const baseSim = runPriorityRolloverSim(0, 0);
    const accSim = runPriorityRolloverSim(simExtraMonthly, simLumpSum);

    const maxBaseMonths = baseSim.months;
    const maxAccMonths = accSim.months;
    const baseTotalInterest = baseSim.totalInterest;
    const accTotalInterest = accSim.totalInterest;

    const monthsSaved = Math.max(0, maxBaseMonths - maxAccMonths);
    const interestSaved = Math.max(0, baseTotalInterest - accTotalInterest);

    const now = new Date();
    const basePayoffDate = new Date(now.getFullYear(), now.getMonth() + maxBaseMonths, 1);
    const accPayoffDate = new Date(now.getFullYear(), now.getMonth() + maxAccMonths, 1);

    const monthNames = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    const basePayoffDateStr = maxBaseMonths > 0 ? `${monthNames[basePayoffDate.getMonth()]} ${basePayoffDate.getFullYear()}` : 'Lunas';
    const accPayoffDateStr = maxAccMonths > 0 ? `${monthNames[accPayoffDate.getMonth()]} ${accPayoffDate.getFullYear()}` : 'Lunas';

    return {
      totalBalance,
      baseMonths: maxBaseMonths,
      accMonths: maxAccMonths,
      monthsSaved,
      baseTotalInterest,
      accTotalInterest,
      interestSaved,
      basePayoffDateStr,
      accPayoffDateStr,
    };
  }, [allDebts, selectedSimDebtId, simExtraMonthly, simLumpSum, strategy]);

  const executeSaveNewDebt = (
    debtPayload: Omit<Debt, 'id'>,
    bankLink?: {
      accountId: string;
      disbursementMode?: 'cash' | 'direct_asset' | 'direct_expense';
      disbursementCoaCode?: string;
      transactionType?: 'income' | 'expense';
      disbursementCashAmount?: number;
    }
  ) => {
    onAddDebt(debtPayload, bankLink);

    const linkedAcc = bankLink ? liquidAccounts.find((a) => a.id === bankLink.accountId) : null;
    const isDirect = bankLink?.disbursementMode === 'direct_asset' || bankLink?.disbursementMode === 'direct_expense';
    const effectiveCashDisbursed =
      bankLink?.disbursementCashAmount && bankLink.disbursementCashAmount > 0
        ? bankLink.disbursementCashAmount
        : debtPayload.balance;
    const bankActionText = linkedAcc
      ? isDirect
        ? ` Pencairan diteruskan langsung untuk ${bankLink?.disbursementMode === 'direct_asset' ? 'perolehan aset' : 'biaya'} (Saldo kas tidak berubah, kewajiban utang bertambah).`
        : effectiveCashDisbursed !== debtPayload.balance
        ? ` Dana cair bersih ${formatterIDR.format(effectiveCashDisbursed)} masuk ke ${linkedAcc.name}, sedangkan total kewajiban dicatat ${formatterIDR.format(debtPayload.balance)}.`
        : ` Dana pencairan sebesar ${formatterIDR.format(debtPayload.balance)} telah ditambahkan ke saldo ${linkedAcc.name}.`
      : '';

    // Reset Add Debt Form
    const resetPreset = getLoanProviderPreset(loanProviderId, effectiveLoanPresets);
    const resetRule = resetPreset.getRuleForTenor(resetPreset.defaultTenor);
    setName(loanProviderId === 'custom' ? '' : resetPreset.defaultName);
    setLoanPrincipalInput('');
    setLoanTenorMonths(resetPreset.defaultTenor);
    setLoanMonthlyRateInput(String(resetRule.monthlyFlatRatePct));
    setLoanAdminFeePctInput(String(resetRule.adminFeePct));
    setLoanAdminFeeMode(resetRule.adminFeeMode);
    setLoanCalculationMethod(getDefaultLoanCalculationMethod(loanProviderId));
    setLoanCustomInstallmentInput('');
    setBalance('');
    setInterestRate('');
    setMinPayment('');
    setDueDayInput('');
    setLinkBankEnabled(false);
    setAddDisburseAccountId('');
    setDebtDisbursementMode('cash');

    showAlert(
      'Hutang Disimpan & Tersinkronisasi',
      `Hutang "${debtPayload.name}" dengan total kewajiban ${formatterIDR.format(debtPayload.balance)} dan cicilan ${formatterIDR.format(debtPayload.minPayment)}/bln telah ditambahkan ke daftar aktif, prioritas Snowball/Avalanche, Simulator What-If, dan Analisis AI.${bankActionText}`
    );
  };

  const handleAddDebtSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const d = parseInt(dueDayInput) || undefined;
    const todayDateStr = toLocalYYYYMMDD();

    let debtPayload: Omit<Debt, 'id'>;
    let cashDisbursementAmount: number | undefined;

    if (isPresetLoanMode) {
      const parsedPrincipal = normalizeAbsAmount(parseFloat(loanPrincipalInput));
      const parsedRate = parseFloat(loanMonthlyRateInput);
      const parsedAdmin = parseFloat(loanAdminFeePctInput);

      if (
        !name.trim() ||
        parsedPrincipal <= 0 ||
        isNaN(parsedRate) ||
        parsedRate < 0 ||
        isNaN(parsedAdmin) ||
        parsedAdmin < 0 ||
        loanRuleCalculation.totalObligation <= 0
      ) {
        showAlert(
          'Formulir Tidak Valid',
          'Mohon isi nama pinjaman, nominal pinjaman pokok (> 0), tenor cicilan, serta persentase bunga & biaya admin (>= 0) dengan benar.'
        );
        return;
      }

      debtPayload = {
        name: name.trim(),
        // Record true principal (not principal + unaccrued future interest) so GL COA 2300
        // matches operational balance on Day 0 and payoff simulators never double-charge interest.
        balance: loanRuleCalculation.principal,
        interestRate: loanRuleCalculation.effectiveApr,
        minPayment: loanRuleCalculation.monthlyInstallment,
        purpose,
        category,
        dueDay: d && d >= 1 && d <= 31 ? d : undefined,
        startDate: todayDateStr,
        tenorMonths: loanRuleCalculation.tenorMonths,
        loanProviderId,
        loanPrincipal: loanRuleCalculation.principal,
        monthlyFlatRatePct: loanRuleCalculation.monthlyFlatRatePct,
        adminFeePct: loanRuleCalculation.adminFeePct,
        adminFeeAmount: loanRuleCalculation.adminFeeAmount,
        netDisbursedAmount: loanRuleCalculation.netDisbursedAmount,
      };
      cashDisbursementAmount = loanRuleCalculation.netDisbursedAmount;
    } else {
      const b = parseFloat(balance);
      const i = parseFloat(interestRate);
      const m = parseFloat(minPayment);

      if (!name.trim() || isNaN(b) || b <= 0 || isNaN(i) || i < 0 || isNaN(m) || m <= 0) {
        showAlert(
          'Formulir Tidak Valid',
          'Mohon isi nama, saldo pokok (> 0), bunga APR (>= 0), dan cicilan minimum (> 0) dengan benar.'
        );
        return;
      }

      debtPayload = {
        name: name.trim(),
        balance: b,
        interestRate: i,
        minPayment: m,
        purpose,
        category,
        dueDay: d && d >= 1 && d <= 31 ? d : undefined,
        startDate: todayDateStr,
        loanProviderId: 'custom',
      };
    }

    if (linkBankEnabled) {
      if (!addDisburseAccountId) {
        showAlert('Pilih Akun Bank', 'Silakan pilih akun bank/kas yang akan dihubungkan dengan utang baru ini.');
        return;
      }
      const targetAcc = liquidAccounts.find((a) => a.id === addDisburseAccountId);
      if (!targetAcc) {
        showAlert('Akun Tidak Ditemukan', 'Akun bank/kas yang dipilih tidak tersedia.');
        return;
      }
      const selectedDisbCoa = directDisbursementCoaOptions.find(
        (c) => c.code === debtDisbursementCoaCode
      );
      const effectiveMode: 'cash' | 'direct_asset' | 'direct_expense' =
        debtDisbursementMode === 'cash'
          ? 'cash'
          : selectedDisbCoa?.category === 'Expense'
            ? 'direct_expense'
            : 'direct_asset';
      executeSaveNewDebt(debtPayload, {
        accountId: targetAcc.id,
        disbursementMode: effectiveMode,
        disbursementCoaCode: effectiveMode !== 'cash' ? debtDisbursementCoaCode : undefined,
        transactionType: effectiveMode === 'cash' ? 'income' : 'expense',
        disbursementCashAmount:
          effectiveMode === 'cash' ? cashDisbursementAmount : undefined,
      });
      return;
    }

    executeSaveNewDebt(debtPayload);
  };

  const handleAddKprDebt = () => {
    const cleanName = kprName.trim();
    if (!cleanName) {
      showAlert('Nama KPR Kosong', 'Mohon isi nama/label pinjaman KPR Anda terlebih dahulu.');
      return;
    }
    if (kprCalculation.principal <= 0) {
      showAlert('Pokok KPR Tidak Valid', 'Pokok pinjaman KPR harus lebih besar dari Rp 0 (Harga Properti harus lebih besar dari Uang Muka).');
      return;
    }

    const monthlyInstallment =
      kprActualBankInstallment > 0
        ? Math.round(kprActualBankInstallment)
        : Math.round(kprCalculation.firstMonthPayment);
    const effectiveApr = Number(kprCalculation.effectiveApr.toFixed(2));
    const safeDueDay = Math.min(31, Math.max(1, Math.round(kprDueDay || 10)));
    const principalAmt = Math.round(kprCalculation.principal);
    const todayDateStr = toLocalYYYYMMDD();

    const kprPayload: Omit<Debt, 'id'> = {
      name: cleanName,
      balance: principalAmt,
      interestRate: effectiveApr,
      minPayment: monthlyInstallment,
      purpose: kprPurpose,
      category: 'KPR / Properti',
      dueDay: safeDueDay,
      startDate: todayDateStr,
      kprScheme,
      kprAnnuityMethod: kprScheme === 'annuity' ? kprAnnuityMethod : undefined,
      kprPresetId: activeKprPreset.id,
      propertyPrice: Math.round(kprPropertyPrice),
      downPayment: Math.round(kprDownPayment),
      tenorMonths: kprCalculation.tenorMonths,
      fixedRate: kprScheme === 'tiered' ? kprFixedRate : kprAnnualRate,
      fixedYears: kprScheme === 'tiered' ? kprFixedYears : undefined,
      floatingRate: kprScheme === 'tiered' ? kprFloatingRate : undefined,
      kprFeesSummary: kprCalculation.closingCosts,
      kprCoaSnapshot: effectiveKprCoa,
    };

    const commitKpr = (bankLink?: {
      accountId: string;
      disbursementMode?: 'direct_asset' | 'cash';
      transactionType?: 'income' | 'expense';
      postKprInitialCostsToJournal?: boolean;
    }) => {
      onAddDebt(kprPayload, bankLink);
      const linkedAcc = bankLink ? liquidAccounts.find((a) => a.id === bankLink.accountId) : null;
      const isDirect = bankLink?.disbursementMode === 'direct_asset';
      const bankSyncMsg = linkedAcc
        ? isDirect
          ? ` Pokok KPR sebesar ${formatterIDR.format(principalAmt)} dicatat langsung ke perolehan Aset Properti Rumah (Saldo kas ${linkedAcc.name} tidak terpotong).`
          : ` Dana pencairan KPR sebesar ${formatterIDR.format(principalAmt)} dicatat masuk ke rekening ${linkedAcc.name}.`
        : '';
      const feesJournalMsg =
        bankLink?.postKprInitialCostsToJournal && linkedAcc
          ? ` Jurnal COA biaya akad (${formatterIDR.format(kprCalculation.closingCosts.totalClosingCosts)}) & DP ikut dicatat ke ${linkedAcc.name}.`
          : '';

      showAlert(
        'KPR Ditambahkan & Tersinkronisasi',
        `"${cleanName}" dengan pokok ${formatterIDR.format(principalAmt)} dan cicilan ${formatterIDR.format(monthlyInstallment)}/bln berhasil masuk ke daftar hutang aktif serta tersinkronisasi dengan Simulator What-If, Snowball/Avalanche, dan Analisis AI.${bankSyncMsg}${feesJournalMsg}`
      );
      setKprLinkBankEnabled(false);
      setKprPostInitialFees(false);
      setKprDisburseAccountId('');
    };

    if (kprLinkBankEnabled) {
      if (!kprDisburseAccountId) {
        showAlert('Pilih Akun Bank', 'Silakan pilih akun bank/kas yang akan dihubungkan dengan KPR ini.');
        return;
      }
      const targetAcc = liquidAccounts.find((a) => a.id === kprDisburseAccountId);
      if (!targetAcc) {
        showAlert('Akun Tidak Ditemukan', 'Akun bank/kas yang dipilih tidak tersedia.');
        return;
      }
      const totalDebitEstimate = kprPostInitialFees ? kprCalculation.totalInitialCashNeeded : 0;
      if (totalDebitEstimate > 0 && targetAcc.currentBalance < totalDebitEstimate) {
        showConfirm(
          'Saldo Kas Lebih Kecil dari Estimasi Biaya Awal KPR',
          `Saldo ${targetAcc.name} (${formatterIDR.format(targetAcc.currentBalance)}) lebih kecil dari total nominal uang muka dan biaya akad (${formatterIDR.format(totalDebitEstimate)}). Tetap hubungkan dan sinkronkan?`,
          () =>
            commitKpr({
              accountId: targetAcc.id,
              disbursementMode: kprDisbursementMode,
              transactionType: kprDisbursementMode === 'cash' ? 'income' : 'expense',
              postKprInitialCostsToJournal: kprPostInitialFees,
            })
        );
        return;
      }
      commitKpr({
        accountId: targetAcc.id,
        disbursementMode: kprDisbursementMode,
        transactionType: kprDisbursementMode === 'cash' ? 'income' : 'expense',
        postKprInitialCostsToJournal: kprPostInitialFees,
      });
      return;
    }

    commitKpr();
  };

  const handleDeleteTop = () => {
    const topDebt = orderedDebts[0];
    if (!topDebt) return;
    
    if (topDebt.isAccount) {
      showAlert('Info Penghapusan', `"${topDebt.name}" terhubung langsung dengan rekening Kartu Kredit/PayLater Anda di menu Master Akun. Pelunasan atau penghapusan akun dilakukan melalui menu tersebut.`);
    } else {
      showConfirm(
        'Hapus Hutang',
        `Apakah Anda yakin ingin menghapus catatan hutang "${topDebt.name}"?`,
        () => {
          onDeleteDebt(topDebt.id);
          showAlert('Berhasil Dihapus', 'Catatan hutang berhasil dihapus.');
        }
      );
    }
  };

  const topPriorityDebt = orderedDebts[0];

  return (
    <div className="space-y-8">
      {/* Section 0: Debt-to-income ratio summary */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-6 py-4 bg-slate-900 text-white flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`p-2.5 rounded-xl border shrink-0 ${
                debtCapacitySummary.status === 'danger' || debtCapacitySummary.status === 'no-income'
                  ? 'bg-rose-500/20 border-rose-400/40 text-rose-300'
                  : debtCapacitySummary.status === 'warning'
                  ? 'bg-amber-500/20 border-amber-400/40 text-amber-300'
                  : 'bg-emerald-500/20 border-emerald-400/40 text-emerald-300'
              }`}
            >
              <Percent className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm sm:text-base font-black tracking-tight text-white">
                  Kapasitas Cicilan Utang (DSR)
                </h3>
                <span
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-full border ${
                    debtCapacitySummary.status === 'danger' || debtCapacitySummary.status === 'no-income'
                      ? 'bg-rose-500/25 text-rose-200 border-rose-400/40'
                      : debtCapacitySummary.status === 'warning'
                      ? 'bg-amber-500/25 text-amber-200 border-amber-400/40'
                      : debtCapacitySummary.status === 'healthy'
                      ? 'bg-blue-500/25 text-blue-200 border-blue-400/40'
                      : 'bg-emerald-500/25 text-emerald-200 border-emerald-400/40'
                  }`}
                >
                  {debtCapacitySummary.status === 'danger'
                    ? 'Risiko Kritis (> 40%)'
                    : debtCapacitySummary.status === 'warning'
                    ? 'Risiko Tinggi (Melebihi 30%)'
                    : debtCapacitySummary.status === 'no-income'
                    ? 'Pendapatan Belum Tercatat'
                    : debtCapacitySummary.status === 'healthy'
                    ? 'Risiko Terkendali (≤ 30%)'
                    : debtCapacitySummary.status === 'empty'
                    ? 'Bebas Cicilan Utang'
                    : 'Risiko Rendah (Sangat Sehat ≤ 20%)'}
                </span>
              </div>
              <p className="text-xs text-slate-300 mt-0.5">
                Mengukur rasio total cicilan utang bulanan terhadap total pendapatan bulanan Anda (ambang batas sehat maksimal 30%).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsEditingIncome(!isEditingIncome)}
              className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 transition cursor-pointer border border-white/15"
            >
              <Edit3 className="h-3.5 w-3.5" />
              {isEditingIncome ? 'Tutup Edit Pendapatan' : 'Ubah / Simulasi Pendapatan'}
            </button>
            {customMonthlyIncome !== null && (
              <button
                type="button"
                onClick={() => setCustomMonthlyIncome(null)}
                title="Kembalikan ke data transaksi otomatis"
                className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-200 text-xs font-bold flex items-center gap-1 transition cursor-pointer border border-amber-400/30"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="p-6 space-y-5">
          {isEditingIncome && (
            <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <p className="text-xs font-extrabold text-blue-950">
                  Simulasi Pendapatan Bulanan (Opsional)
                </p>
                <p className="text-xs text-blue-700 mt-0.5">
                  Otomatis dari transaksi: <strong>{formatterIDR.format(debtCapacitySummary.detectedMonthlyIncome)}</strong>. Masukkan angka lain untuk menguji rasio kapasitas bayar Anda.
                </p>
              </div>
              <div className="w-full sm:w-64">
                <FormattedNumberInput
                  value={customMonthlyIncome !== null ? customMonthlyIncome : debtCapacitySummary.detectedMonthlyIncome}
                  onChange={(val) => setCustomMonthlyIncome(typeof val === 'number' ? val : parseFloat(val) || 0)}
                  placeholder="Contoh: 15.000.000"
                  className="w-full bg-white border border-blue-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>
          )}

          {/* 3 Headline Capacity KPI Tiles */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
              <span className="text-xs font-bold text-slate-600 block">
                Total Cicilan Utang / Bulan
              </span>
              <p className="text-xl font-black text-slate-900 font-mono tabular-nums mt-1">
                {formatterIDR.format(debtCapacitySummary.totalMinPayment)}
              </p>
              <span className="text-xs text-slate-500 font-medium mt-1 block">
                Dari {allDebts.filter((d) => d.balance > 0).length} kewajiban aktif berjalan
              </span>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80">
              <span className="text-xs font-bold text-slate-600 block">
                Total Pendapatan Bulanan
              </span>
              <p className="text-xl font-black text-emerald-700 font-mono tabular-nums mt-1">
                {formatterIDR.format(debtCapacitySummary.effectiveMonthlyIncome)}
              </p>
              <span className="text-xs text-slate-500 font-medium mt-1 block truncate">
                Basis: {debtCapacitySummary.incomeSourceLabel}
              </span>
            </div>

            <div
              className={`p-4 rounded-xl border ${
                debtCapacitySummary.status === 'danger' || debtCapacitySummary.status === 'no-income'
                  ? 'bg-rose-50 border-rose-200'
                  : debtCapacitySummary.status === 'warning'
                  ? 'bg-amber-50 border-amber-200'
                  : 'bg-emerald-50 border-emerald-200'
              }`}
            >
              <span className="text-xs font-bold text-slate-600 block">
                Rasio Cicilan &amp; Tingkat Risiko
              </span>
              <div className="flex items-baseline gap-2 mt-1">
                <p
                  className={`text-2xl font-black font-mono tabular-nums ${
                    debtCapacitySummary.status === 'danger' || debtCapacitySummary.status === 'no-income'
                      ? 'text-rose-700'
                      : debtCapacitySummary.status === 'warning'
                      ? 'text-amber-700'
                      : 'text-emerald-700'
                  }`}
                >
                  {debtCapacitySummary.hasIncome
                    ? `${debtCapacitySummary.dtiRatio.toFixed(1)}%`
                    : debtCapacitySummary.totalMinPayment > 0
                    ? '>100%'
                    : '0.0%'}
                </p>
                <span className="text-xs font-bold text-slate-600">
                  (Batas Sehat: ≤ {debtCapacitySummary.healthyLimitPct}%)
                </span>
              </div>
              <span className="text-xs font-semibold text-slate-600 mt-1 block tabular-nums">
                Plafon Cicilan Sehat (30%): {formatterIDR.format(debtCapacitySummary.healthyMaxInstallment)}/bln
              </span>
            </div>
          </div>

          {/* Visual Debt Capacity Gauge Bar */}
          <div className="p-4 rounded-xl bg-slate-50/90 border border-slate-200 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-700">
              <span>Meteran Rasio Beban Cicilan terhadap Pendapatan (0% – 50%+)</span>
              <div className="flex items-center gap-3 text-xs font-bold">
                <span className="flex items-center gap-1 text-emerald-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 inline-block" /> 0–30% Sehat
                </span>
                <span className="flex items-center gap-1 text-amber-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" /> 30–40% Waspada
                </span>
                <span className="flex items-center gap-1 text-rose-700">
                  <span className="w-2.5 h-2.5 rounded-full bg-rose-600 inline-block" /> &gt;40% Kritis
                </span>
              </div>
            </div>

            {/* Gauge Track scaled to 50% max width */}
            <div className="relative h-6 w-full rounded-full overflow-hidden bg-slate-200 flex border border-slate-300/70">
              {/* Background zone tinting: 0-30% is 60% of bar width; 30-40% is 20%; 40-50% is 20% */}
              <div className="h-full bg-emerald-100/80 border-r border-dashed border-emerald-600/50" style={{ width: '60%' }} />
              <div className="h-full bg-amber-100/80 border-r border-dashed border-amber-600/50" style={{ width: '20%' }} />
              <div className="h-full bg-rose-100/80" style={{ width: '20%' }} />

              {/* Active Fill Bar */}
              <div
                className={`absolute top-0 left-0 h-full transition-all duration-500 rounded-l-full flex items-center justify-end pr-2 ${
                  debtCapacitySummary.dtiRatio > 40
                    ? 'bg-rose-600'
                    : debtCapacitySummary.dtiRatio > 30
                    ? 'bg-amber-600'
                    : 'bg-emerald-700'
                }`}
                style={{
                  width: `${Math.min(100, Math.max(debtCapacitySummary.dtiRatio > 0 ? 3 : 0, (debtCapacitySummary.dtiRatio / 50) * 100))}%`,
                }}
              >
                {debtCapacitySummary.dtiRatio >= 6 && (
                  <span className="text-xs font-black text-white drop-shadow-xs">
                    {debtCapacitySummary.dtiRatio.toFixed(1)}%
                  </span>
                )}
              </div>

              {/* 30% Healthy Threshold Marker */}
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-slate-900 z-10"
                style={{ left: '60%' }}
                title="Ambang Batas Sehat 30%"
              />
            </div>

            <div className="flex justify-between text-xs font-semibold text-slate-500">
              <span>0%</span>
              <span>15%</span>
              <span className="text-slate-900 font-black">30% (Batas Sehat)</span>
              <span>40% (Waspada)</span>
              <span>50%+</span>
            </div>

            {/* Income Allocation Breakdown Bar */}
            {debtCapacitySummary.hasIncome && (
              <div className="pt-2 border-t border-slate-200/80 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-200">
                  <span className="text-slate-600 font-semibold">Sisa Pendapatan Setelah Cicilan Utang:</span>
                  <span className="font-mono font-extrabold text-slate-900">
                    {formatterIDR.format(debtCapacitySummary.freeCashAfterDebt)}/bln
                  </span>
                </div>
                <div className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-200">
                  <span className="text-slate-600 font-semibold">
                    {debtCapacitySummary.dtiRatio > 30 ? 'Kelebihan Beban di Atas Batas 30%:' : 'Sisa Kapasitas Cicilan Aman (≤ 30%):'}
                  </span>
                  <span
                    className={`font-mono font-extrabold ${
                      debtCapacitySummary.dtiRatio > 30 ? 'text-rose-700' : 'text-emerald-700'
                    }`}
                  >
                    {debtCapacitySummary.dtiRatio > 30
                      ? `+${formatterIDR.format(debtCapacitySummary.excessOverHealthy)}/bln`
                      : `${formatterIDR.format(debtCapacitySummary.remainingHealthyRoom)}/bln`}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Actionable Health Advice Banner */}
          {debtCapacitySummary.status === 'warning' || debtCapacitySummary.status === 'danger' ? (
            <div
              className={`p-4 rounded-xl border flex items-start gap-3 ${
                debtCapacitySummary.status === 'danger'
                  ? 'bg-rose-50 border-rose-200 text-rose-950'
                  : 'bg-amber-50 border-amber-200 text-amber-950'
              }`}
            >
              <AlertTriangle
                className={`h-5 w-5 shrink-0 mt-0.5 ${
                  debtCapacitySummary.status === 'danger' ? 'text-rose-700' : 'text-amber-700'
                }`}
              />
              <div className="space-y-1.5 text-xs">
                <p className="font-extrabold">
                  Peringatan: Rasio Cicilan Utang ({debtCapacitySummary.dtiRatio.toFixed(1)}%) Melebihi Ambang Batas Sehat 30%!
                </p>
                <p className="leading-relaxed">
                  Saat ini total cicilan Anda melampaui batas aman sebesar{' '}
                  <strong className="font-mono">{formatterIDR.format(debtCapacitySummary.excessOverHealthy)}/bulan</strong>. Hal ini berisiko menekan arus kas kebutuhan pokok dan dana darurat.
                </p>
                <ul className="list-disc pl-4 space-y-1 text-xs font-medium">
                  <li>
                    <strong>Hentikan sementara penambahan utang/cicilan konsumtif baru</strong> hingga rasio kembali di bawah 30%.
                  </li>
                  {topPriorityDebt && (
                    <li>
                      <strong>Prioritaskan pelunasan "{topPriorityDebt.name}"</strong> ({topPriorityDebt.interestRate}% APR, cicilan {formatterIDR.format(topPriorityDebt.minPayment)}/bln) menggunakan metode {strategy === 'avalanche' ? 'Avalanche' : 'Snowball'} agar beban bulanan cepat turun.
                    </li>
                  )}
                  <li>
                    <strong>Pertimbangkan restrukturisasi atau refinancing</strong> (perpanjangan tenor / pengalihan ke bunga lebih rendah) untuk menurunkan cicilan minimum minimal sebesar {formatterIDR.format(debtCapacitySummary.excessOverHealthy)}/bln, serta alokasikan bonus/pendapatan tambahan untuk mengurangi pokok utang.
                  </li>
                </ul>
              </div>
            </div>
          ) : debtCapacitySummary.status === 'no-income' ? (
            <div className="p-4 rounded-xl border bg-amber-50 border-amber-200 text-amber-950 flex items-start gap-3">
              <AlertCircle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-extrabold">Pendapatan Bulanan Belum Tercatat untuk Menghitung Rasio</p>
                <p className="leading-relaxed">
                  Anda memiliki kewajiban cicilan sebesar <strong>{formatterIDR.format(debtCapacitySummary.totalMinPayment)}/bln</strong>, namun belum ada transaksi pemasukan yang tercatat. Catat transaksi pemasukan di menu <strong>Jurnal Transaksi</strong> atau klik <strong>Ubah / Simulasi Pendapatan</strong> di atas untuk melihat rasio kapasitas pembayaran utang Anda.
                </p>
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl border bg-emerald-50 border-emerald-200 text-emerald-950 flex items-start gap-3">
              <ShieldCheck className="h-5 w-5 text-emerald-700 shrink-0 mt-0.5" />
              <div className="text-xs space-y-1">
                <p className="font-extrabold">
                  Kapasitas Pembayaran Utang Anda {debtCapacitySummary.status === 'very-healthy' ? 'Sangat Sehat' : 'Terkendali'} (Rasio {debtCapacitySummary.dtiRatio.toFixed(1)}% ≤ 30%)
                </p>
                <p className="leading-relaxed">
                  {debtCapacitySummary.hasIncome
                    ? `Beban cicilan Anda berada di bawah ambang batas sehat 30%. Anda masih memiliki ruang kapasitas cicilan aman sebesar ${formatterIDR.format(debtCapacitySummary.remainingHealthyRoom)}/bulan apabila berencana mengambil pembiayaan produktif (seperti KPR).`
                    : 'Anda belum memiliki cicilan utang aktif maupun tekanan kewajiban bulanan. Pertahankan kondisi bebas utang konsumtif ini.'}
                </p>
              </div>
            </div>
          )}

          {/* Live KPR Impact Comparison on Capacity */}
          {kprCalculation.principal > 0 && debtCapacitySummary.hasIncome && (
            <div className="px-4 py-3 rounded-xl bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2">
                <TrendingUp className="h-4 w-4 text-blue-400 shrink-0" />
                <span>
                  Simulasi Dampak jika KPR ({formatterIDR.format(debtCapacitySummary.kprFirstInstallment || kprCalculation.firstMonthPayment)}/bln) Ditambahkan:
                </span>
              </div>
              <div className="flex items-center gap-2 font-mono font-extrabold">
                <span className="text-slate-300">{debtCapacitySummary.dtiRatio.toFixed(1)}%</span>
                <span className="text-slate-500">→</span>
                <span
                  className={
                    debtCapacitySummary.projectedWithKprDti > 30 ? 'text-rose-400' : 'text-emerald-400'
                  }
                >
                  {debtCapacitySummary.projectedWithKprDti.toFixed(1)}%
                </span>
                <span
                  className={`text-xs font-sans px-2 py-0.5 rounded-full ${
                    debtCapacitySummary.projectedWithKprDti > 30
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                  }`}
                >
                  {debtCapacitySummary.projectedWithKprDti > 30 ? 'Melebihi Batas 30%' : 'Masih Aman ≤ 30%'}
                </span>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Milestone alert banner: full debt clearance within 6 months */}
      {activeMilestoneAlert.isQualified && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          <div className="flex items-start gap-3">
            <div className="p-2 rounded-lg bg-emerald-100 text-emerald-700 shrink-0">
              <CheckCircle2 className="h-4 w-4" />
            </div>
            <div className="space-y-0.5">
              <div className="text-sm font-bold text-emerald-950">
                {activeMilestoneAlert.toastTitle}
              </div>
              <p className="text-xs text-emerald-900 leading-relaxed">
                {activeMilestoneAlert.toastMessage}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              showToast({
                type: 'success',
                title: activeMilestoneAlert.toastTitle,
                message: activeMilestoneAlert.toastMessage,
                duration: 6500,
              })
            }
            className="px-3 py-1.5 rounded-lg bg-white border border-emerald-200 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto cursor-pointer"
          >
            Tampilkan Notifikasi
          </button>
        </div>
      )}

      {/* NAVIGASI 3 SUB-TAB MANAJEMEN UTANG */}
      <div className="bg-white p-1.5 rounded-xl border border-slate-200 flex items-center gap-1 overflow-x-auto">
        {([
          { id: 'overview', label: 'Ringkasan & Daftar Utang', icon: ListOrdered },
          { id: 'simulator', label: 'Simulasi & Strategi', icon: Calculator },
          { id: 'kpr', label: 'Kalkulator KPR', icon: Home },
        ] as const).map((tab) => {
          const Icon = tab.icon;
          const isActive = debtSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setDebtSubTab(tab.id)}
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

      {/* RINGKASAN & DAFTAR UTANG: KOMPOSISI KATEGORI */}
      <Suspense
        fallback={
          <div className="p-8 rounded-xl border border-slate-200 bg-white text-center text-xs font-semibold text-slate-500">
            Memuat visualisasi &amp; simulator utang...
          </div>
        }
      >
      {debtSubTab === 'overview' && (
        <DebtCategoryPieCard
          activeDebts={allDebts.filter((d) => d.balance > 0)}
          formatterIDR={formatterIDR}
          formatCompactIDR={formatCompactIDR}
        />
      )}

      {/* SIMULASI & STRATEGI: ACCELERATION, ALTERNATIVE STRATEGY, DTI GAUGE, REFINANCING, UNIFIED TREND, & CALENDAR */}
      {debtSubTab === 'simulator' && (
        <>
          <DebtAccelerationDashboard
            activeDebts={activeAccelerationDebts}
            simulation={accelerationSimulation}
            strategy={strategy}
            onChangeStrategy={setStrategy}
            extraPayment={accelerationExtraPayment}
            onChangeExtraPayment={setAccelerationExtraPayment}
            onNavigateToPayDebt={
              onNavigateToPayDebt
                ? (debtId) => {
                    if (!debtId) {
                      onNavigateToPayDebt();
                      return;
                    }
                    const matched = allDebts.find((d) => d.id === debtId);
                    onNavigateToPayDebt(
                      matched?.isAccount && !debtId.startsWith('acc-debt-')
                        ? `acc-debt-${debtId}`
                        : debtId
                    );
                  }
                : undefined
            }
          />

          <AlternativeStrategySimulator
            activeDebts={activeAccelerationDebts}
            currentStrategy={strategy}
            currentExtraMonthly={accelerationExtraPayment}
            effectiveMonthlyIncome={debtCapacitySummary.effectiveMonthlyIncome}
            onSimulatorDtiChange={setSimulatorDtiProjection}
            onApplyToCurrentPlan={(nextStrategy, nextExtra) => {
              setStrategy(nextStrategy);
              setAccelerationExtraPayment(nextExtra);
            }}
          />

          <DebtToIncomeImpactGauge
            allDebts={allDebts}
            transactions={transactions}
            effectiveMonthlyIncome={debtCapacitySummary.effectiveMonthlyIncome}
            incomeSourceLabel={debtCapacitySummary.incomeSourceLabel}
            nextTargetDebtId={accelerationSimulation.selectedResult.payoffOrder[0]?.id ?? null}
            simulatorDtiProjection={simulatorDtiProjection}
          />

          <RefinancingEligibilityCalculator
            activeDebts={allDebts
              .filter((d) => d.balance > 0)
              .map((d) => ({
                id: d.id,
                name: d.name,
                category: d.category,
                balance: d.balance,
                interestRate: d.interestRate,
                minPayment: d.minPayment,
                tenorMonths: 'tenorMonths' in d ? d.tenorMonths : undefined,
                isAccount: d.isAccount,
              }))}
            onNavigateToPayDebt={
              onNavigateToPayDebt
                ? (debtId) => {
                    if (!debtId) {
                      onNavigateToPayDebt();
                      return;
                    }
                    const matched = allDebts.find((d) => d.id === debtId);
                    onNavigateToPayDebt(
                      matched?.isAccount && !debtId.startsWith('acc-debt-')
                        ? `acc-debt-${debtId}`
                        : debtId
                    );
                  }
                : undefined
            }
          />

          {/* TREN PENURUNAN & PELUNASAN UTANG TERPADU (HISTORI <-> PROYEKSI SALDO) */}
          <div className="space-y-3">
            <div className="bg-white px-5 py-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-extrabold text-slate-800 uppercase">
                  Grafik Tren Penurunan & Pelunasan Utang
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  Beralih antara tren pelunasan aktual bulanan dan proyeksi penurunan saldo pinjaman.
                </p>
              </div>
              <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl self-start sm:self-center">
                <button
                  type="button"
                  onClick={() => setDebtTrendMode('payoff')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    debtTrendMode === 'payoff'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Tren Pelunasan (Aktual)
                </button>
                <button
                  type="button"
                  onClick={() => setDebtTrendMode('balance')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    debtTrendMode === 'balance'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Proyeksi Saldo Pinjaman
                </button>
              </div>
            </div>

            {debtTrendMode === 'payoff' ? (
              <DebtPayoffTrendsChart
                debts={allDebts}
                transactions={transactions}
              />
            ) : (
              <LoanBalanceTrendChart
                activeDebts={allDebts.filter((d) => d.balance > 0)}
                transactions={transactions}
                strategy={strategy}
                simExtraMonthly={accelerationExtraPayment}
                simLumpSum={simLumpSum}
                formatterIDR={formatterIDR}
                formatCompactIDR={formatCompactIDR}
              />
            )}
          </div>

          <DebtPayoffCalendar
            simulation={accelerationSimulation}
            strategy={strategy}
            onChangeStrategy={setStrategy}
            onNavigateToPayDebt={
              onNavigateToPayDebt
                ? (debtId) => {
                    if (!debtId) {
                      onNavigateToPayDebt();
                      return;
                    }
                    const matched = allDebts.find((d) => d.id === debtId);
                    onNavigateToPayDebt(
                      matched?.isAccount && !debtId.startsWith('acc-debt-')
                        ? `acc-debt-${debtId}`
                        : debtId
                    );
                  }
                : undefined
            }
          />
        </>
      )}

      {/* Section 1: KPR calculator and visualization */}
      {debtSubTab === 'kpr' && (
        <>
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="bg-slate-900 px-6 py-5 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-blue-500/20 border border-blue-400/30 rounded-xl text-blue-300 shadow-inner shrink-0">
              <Home className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-black tracking-tight text-white">
                  Simulasi Cicilan KPR
                </h3>
                <span className="text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2.5 py-0.5 rounded-full">
                  Sinkron Otomatis ke Daftar Hutang
                </span>
              </div>
              <p className="text-xs text-slate-300 font-medium mt-0.5">
                Hitung simulasi cicilan Anuitas, Berjenjang (Fixed → Floating), atau Flat, lihat jadwal amortisasi, dan tambahkan langsung ke kewajiban aktif.
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* PRESET MASTER DATA KPR SELECTOR BAR */}
          {kprPresets.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  Pilih Preset Skema & Biaya dari Master Data KPR
                </span>
                <span className="text-xs text-slate-500 font-medium">
                  Klik preset untuk mengisi otomatis tenor, bunga, DP, dan estimasi biaya akad
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {kprPresets.map((preset) => {
                  const isSelected = activeKprPreset.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyKprPreset(preset)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-blue-700'
                      }`}
                    >
                      {preset.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* KPR INPUTS (LEFT 7 COLS) */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-bold text-slate-600 block">
                    Nama Properti / Pinjaman KPR
                  </label>
                  <input
                    type="text"
                    value={kprName}
                    onChange={(e) => setKprName(e.target.value)}
                    placeholder="Contoh: KPR Rumah Cluster BSD"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 block">
                    Harga Properti (Rp)
                  </label>
                  <FormattedNumberInput
                    value={kprPropertyPrice}
                    onChange={(val) => setKprPropertyPrice(typeof val === 'number' ? val : parseFloat(val) || 0)}
                    placeholder="500.000.000"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-bold text-slate-600">
                      Uang Muka / DP (Rp)
                    </label>
                    <span className="text-xs font-extrabold text-blue-700">
                      {kprCalculation.dpPercent.toFixed(1)}%
                    </span>
                  </div>
                  <FormattedNumberInput
                    value={kprDownPayment}
                    onChange={(val) => setKprDownPayment(typeof val === 'number' ? val : parseFloat(val) || 0)}
                    placeholder="100.000.000"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <div className="flex gap-1.5 pt-1 flex-wrap">
                    {[1, 10, 15, 20, 30].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => setKprDownPayment(Math.round((kprPropertyPrice || 0) * (pct / 100)))}
                        className="text-xs font-semibold px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-600 transition cursor-pointer"
                      >
                        DP {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Scheme Selector */}
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-600 block">
                  Skema Perhitungan Bunga KPR
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    { id: 'annuity', label: 'Anuitas Tetap (KPR Subsidi FLPP)', desc: 'Bunga efektif tetap sepanjang tenor (FLPP 5%)' },
                    { id: 'tiered', label: 'Berjenjang (Fixed lalu Floating)', desc: 'KPR komersial: promo lalu floating' },
                    { id: 'flat', label: 'Bunga Flat (Bukan FLPP)', desc: 'Bunga tetap dari plafon awal (lebih tinggi)' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectKprScheme(item.id as 'annuity' | 'tiered' | 'flat')}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        kprScheme === item.id
                          ? 'bg-blue-50 border-blue-500 ring-1 ring-blue-500'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <p className={`text-xs font-extrabold ${kprScheme === item.id ? 'text-blue-700' : 'text-slate-700'}`}>
                        {item.label}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">{item.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Tenor & Rate Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 block">
                    Tenor (Tahun)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={35}
                    value={kprTenorYears}
                    onChange={(e) => setKprTenorYears(Math.max(1, Math.min(35, parseInt(e.target.value) || 1)))}
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <div className="flex gap-1 pt-1 flex-wrap">
                    {[5, 10, 15, 20, 25].map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => setKprTenorYears(yr)}
                        className={`text-xs font-bold px-1.5 py-0.5 rounded border cursor-pointer transition ${
                          kprTenorYears === yr
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:text-slate-800'
                        }`}
                      >
                        {yr}th
                      </button>
                    ))}
                  </div>
                </div>

                {kprScheme === 'tiered' ? (
                  <>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 block">
                        Bunga Fixed (%/thn)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        max={40}
                        value={kprFixedRate}
                        onChange={(e) => setKprFixedRate(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <div className="flex items-center gap-1.5 pt-1">
                        <span className="text-xs font-semibold text-slate-500">Masa Fixed:</span>
                        <input
                          type="number"
                          min={1}
                          max={kprTenorYears}
                          value={kprFixedYears}
                          onChange={(e) => setKprFixedYears(Math.max(1, Math.min(kprTenorYears, parseInt(e.target.value) || 1)))}
                          className="w-12 bg-white border border-slate-200 rounded px-1.5 py-0.5 text-xs font-bold text-slate-800 text-center"
                        />
                        <span className="text-xs font-semibold text-slate-500">thn</span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 block">
                        Est. Floating (%/thn)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min={0}
                        max={40}
                        value={kprFloatingRate}
                        onChange={(e) => setKprFloatingRate(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <span className="text-xs text-slate-500 block pt-1">
                        Berlaku mulai tahun ke-{Math.min(kprTenorYears, kprFixedYears + 1)}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-xs font-bold text-slate-600 block">
                      Suku Bunga Tahunan ({kprScheme === 'flat' ? 'Flat' : 'Efektif'} %/thn)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={40}
                      value={kprAnnualRate}
                      onChange={(e) => setKprAnnualRate(parseFloat(e.target.value) || 0)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <span className="text-xs text-slate-600 block pt-1">
                      {kprScheme === 'flat'
                        ? `Bunga Flat menghitung bunga dari plafon awal (setara ~${kprCalculation.effectiveApr.toFixed(1)}% efektif). KPR Subsidi FLPP memakai Anuitas Tetap, bukan Flat.`
                        : kprAnnuityMethod === 'annual'
                        ? 'Anuitas Tahunan (standar Bank BTN / KPR Subsidi FLPP Kepmen 689): bunga dihitung dari saldo awal tahun, cicilan dibulatkan ke ratusan.'
                        : 'Anuitas Bulanan (standar bank komersial): bunga dihitung dari sisa pokok setiap bulan.'}
                    </span>
                    {kprScheme === 'annuity' && (
                      <div className="flex flex-wrap gap-1.5 pt-2">
                        <button
                          type="button"
                          onClick={() => setKprAnnuityMethod('annual')}
                          className={`text-xs font-semibold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                            kprAnnuityMethod === 'annual'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          Anuitas Tahunan (BTN / FLPP)
                        </button>
                        <button
                          type="button"
                          onClick={() => setKprAnnuityMethod('monthly')}
                          className={`text-xs font-semibold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                            kprAnnuityMethod === 'monthly'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          Anuitas Bulanan (Bank Umum)
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Extra Sync Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-slate-600 block">
                        Cicilan Riil Akad Bank (Opsional, Rp/bln)
                      </label>
                      {kprActualBankInstallment > 0 && (
                        <button
                          type="button"
                          onClick={() => setKprActualBankInstallment(0)}
                          className="text-xs font-semibold text-blue-700 hover:text-blue-800"
                        >
                          Pakai Hasil Hitung Otomatis
                        </button>
                      )}
                    </div>
                    <FormattedNumberInput
                      value={kprActualBankInstallment}
                      onChange={(val) => setKprActualBankInstallment(typeof val === 'number' ? val : parseFloat(val) || 0)}
                      placeholder="Kosongkan untuk pakai hasil hitung anuitas, atau isi cicilan riil dari akad/rekening koran"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-800"
                    />
                    <span className="text-xs text-slate-500 block">
                      Isi jika tagihan autodebet bank sedikit berbeda karena konvensi hari aktual/360, pembulatan, atau biaya akad yang masuk plafon.
                    </span>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 block">
                      Tgl Jatuh Tempo / Bln
                    </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={kprDueDay}
                    onChange={(e) => setKprDueDay(Math.min(31, Math.max(1, parseInt(e.target.value) || 1)))}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 block">
                    Sifat Kewajiban
                  </label>
                  <select
                    value={kprPurpose}
                    onChange={(e) => setKprPurpose(e.target.value as 'productive' | 'consumptive')}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <option value="productive">Produktif (Aset Properti)</option>
                    <option value="consumptive">Konsumtif</option>
                  </select>
                </div>
              </div>

              {/* Bank Link Toggle for KPR */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Landmark className="h-4 w-4 text-blue-600 shrink-0" />
                    <div>
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Hubungkan KPR dengan Akun Bank (Mutasi Pencairan)
                      </span>
                      <span className="text-xs text-slate-500 block">
                        Otomatis sinkronkan saldo kas bank & catat transaksi pencairan saat KPR disimpan.
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={kprLinkBankEnabled}
                    onClick={() => {
                      const next = !kprLinkBankEnabled;
                      setKprLinkBankEnabled(next);
                      if (next && !kprDisburseAccountId && liquidAccounts.length > 0) {
                        const preferredBank = liquidAccounts.find((a) => a.type === 'bank') || liquidAccounts[0];
                        setKprDisburseAccountId(preferredBank.id);
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                      kprLinkBankEnabled ? 'bg-blue-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition duration-200 ${
                        kprLinkBankEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {kprLinkBankEnabled && (
                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-600 block">
                          Pilih Akun Bank / Kas
                        </label>
                        <select
                          value={kprDisburseAccountId}
                          onChange={(e) => setKprDisburseAccountId(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                        >
                          <option value="">-- Pilih Akun Bank --</option>
                          {liquidAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.type === 'bank' ? '[Bank] ' : ''}{acc.name} ({formatterIDR.format(acc.currentBalance)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-600 block">
                          Skenario Pencairan KPR
                        </label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setKprDisbursementMode('direct_asset')}
                            className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition cursor-pointer text-left ${
                              kprDisbursementMode === 'direct_asset'
                                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <span className="block font-bold">1. Langsung untuk Rumah KPR</span>
                            <span className="text-xs opacity-90 block font-normal">Non-Kas: Dr. Aset 1600 · Cr. Utang 2310</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setKprDisbursementMode('cash')}
                            className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition cursor-pointer text-left ${
                              kprDisbursementMode === 'cash'
                                ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <span className="block font-bold">2. Diterima ke Rekening Kas</span>
                            <span className="text-xs opacity-90 block font-normal">Kas bertambah: Dr. Kas · Cr. Utang 2310</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={kprPostInitialFees}
                        onChange={(e) => setKprPostInitialFees(e.target.checked)}
                        className="mt-0.5 rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5 cursor-pointer"
                      />
                      <span className="text-xs text-slate-700 leading-snug">
                        <strong className="text-slate-900">Catat Sekaligus Jurnal Biaya Akad &amp; DP ke COA:</strong>{' '}
                        Otomatis memposting Uang Muka (COA {effectiveKprCoa.propertyAssetCode}), Provisi/Admin/Appraisal/Notaris (COA {effectiveKprCoa.provisiAdminLegalCode}), dan BPHTB/Asuransi (COA {effectiveKprCoa.taxInsuranceCode}).
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </div>

            {/* KPR CALCULATION SUMMARY & LIVE SYNC IMPACT (RIGHT 5 COLS) */}
            <div className="lg:col-span-5 flex flex-col justify-between bg-slate-900 text-white rounded-xl p-5 border border-slate-800 space-y-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <span className="text-xs font-bold uppercase text-blue-300">
                    Hasil Estimasi KPR
                  </span>
                  <span className="text-xs font-bold bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full">
                    Tenor {kprCalculation.tenorMonths} Bulan
                  </span>
                </div>

                <div>
                  <span className="text-xs text-slate-300 font-semibold block">
                    {kprActualBankInstallment > 0
                      ? 'Cicilan Riil Akad Bank (Dipakai Saat Simpan)'
                      : kprScheme === 'tiered'
                      ? `Cicilan Masa Fixed (${kprFixedYears} Tahun Pertama)`
                      : 'Estimasi Cicilan per Bulan'}
                  </span>
                  <p className="text-2xl sm:text-3xl font-black text-emerald-400 font-mono mt-0.5">
                    {formatterIDR.format(
                      kprActualBankInstallment > 0
                        ? kprActualBankInstallment
                        : kprCalculation.firstMonthPayment
                    )}
                    <span className="text-xs font-bold text-slate-400">/bln</span>
                  </p>
                  {kprActualBankInstallment > 0 && (
                    <p className="text-xs text-slate-300 mt-1">
                      Hitungan rumus {kprScheme === 'flat' ? 'Flat' : 'Anuitas'}:{' '}
                      <span className="font-mono">{formatterIDR.format(kprCalculation.firstMonthPayment)}/bln</span>
                      {' '}(selisih{' '}
                      <span className="font-mono">
                        {formatterIDR.format(Math.round(kprActualBankInstallment - kprCalculation.firstMonthPayment))}
                      </span>
                      /bln)
                    </p>
                  )}
                  {kprScheme === 'tiered' && kprFixedYears < kprTenorYears && (
                    <p className="text-xs text-amber-300 font-bold mt-1">
                      Est. Masa Floating (Thn {kprFixedYears + 1}–{kprTenorYears}):{' '}
                      <span className="font-mono">{formatterIDR.format(kprCalculation.floatingMonthPayment)}/bln</span>
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-800/70 p-3 rounded-xl border border-slate-700/60">
                    <span className="text-xs text-slate-400 font-bold block">Pokok Pinjaman (Plafon)</span>
                    <span className="font-extrabold text-white font-mono mt-1 block">
                      {formatterIDR.format(kprCalculation.principal)}
                    </span>
                  </div>
                  <div className="bg-slate-800/70 p-3 rounded-xl border border-slate-700/60">
                    <span className="text-xs text-slate-400 font-bold block">Total Estimasi Bunga</span>
                    <span className="font-extrabold text-rose-400 font-mono mt-1 block">
                      {formatterIDR.format(kprCalculation.totalInterest)}
                    </span>
                  </div>
                  <div className="bg-slate-800/70 p-3 rounded-xl border border-slate-700/60">
                    <span className="text-xs text-slate-400 font-bold block">Komposisi Bulan ke-1</span>
                    <span className="text-xs font-bold text-slate-200 mt-1 block">
                      Pokok {formatterIDR.format(kprCalculation.firstMonthPrincipal)} • Bunga {formatterIDR.format(kprCalculation.firstMonthInterest)}
                    </span>
                  </div>
                  <div className="bg-slate-800/70 p-3 rounded-xl border border-slate-700/60">
                    <span className="text-xs text-slate-400 font-bold block">Total Pembayaran</span>
                    <span className="font-extrabold text-blue-300 font-mono mt-1 block">
                      {formatterIDR.format(kprCalculation.totalPayment)}
                    </span>
                  </div>
                </div>

                {/* Estimasi Biaya Akad & Total Persiapan Awal */}
                <div className="bg-slate-800/70 border border-slate-700/70 rounded-xl p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-300 border-b border-slate-700/60 pb-1.5">
                    <span>Estimasi Biaya Akad ({activeKprPreset.name})</span>
                    <span className="font-mono text-amber-300">
                      {formatterIDR.format(kprCalculation.closingCosts.totalClosingCosts)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-300">
                    <div className="flex justify-between">
                      <span>Provisi ({activeKprPreset.provisiPct}%):</span>
                      <span className="font-mono tabular-nums">{formatCompactIDR(kprCalculation.closingCosts.provisiFee)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Admin &amp; Appraisal:</span>
                      <span className="font-mono tabular-nums">
                        {formatCompactIDR(kprCalculation.closingCosts.adminFee + kprCalculation.closingCosts.appraisalFee)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Notaris/AJB ({activeKprPreset.notaryAjbPct}%):</span>
                      <span className="font-mono tabular-nums">{formatCompactIDR(kprCalculation.closingCosts.notaryAjbFee)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>BPHTB ({activeKprPreset.bphtbPct}%):</span>
                      <span className="font-mono tabular-nums">{formatCompactIDR(kprCalculation.closingCosts.bphtbTax)}</span>
                    </div>
                    <div className="flex justify-between col-span-2">
                      <span>Asuransi Jiwa &amp; Properti ({activeKprPreset.insurancePct}%):</span>
                      <span className="font-mono tabular-nums">{formatCompactIDR(kprCalculation.closingCosts.insuranceFee)}</span>
                    </div>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-700/60 font-bold text-white">
                    <span>Total Dana Awal (DP + Biaya Akad):</span>
                    <span className="font-mono tabular-nums text-emerald-300">
                      {formatterIDR.format(kprCalculation.totalInitialCashNeeded)}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-slate-700/60 text-xs font-mono tabular-nums text-slate-400">
                    Pemetaan COA: Aset {effectiveKprCoa.propertyAssetCode} · Utang {effectiveKprCoa.principalLiabilityCode} · Bunga {effectiveKprCoa.interestExpenseCode} · Legal {effectiveKprCoa.provisiAdminLegalCode} · Pajak {effectiveKprCoa.taxInsuranceCode}
                  </div>
                </div>

                {/* Live Sync Impact Box */}
                <div className="bg-blue-950/60 border border-blue-800/60 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-blue-300">
                    <TrendingUp className="h-3.5 w-3.5 text-amber-400" />
                    Dampak Sinkronisasi ke Hutang Berjalan
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-300">Total Akumulasi Hutang:</span>
                      <span className="font-mono font-bold text-white">
                        {formatterIDR.format(totalDebtBalance)} →{' '}
                        <span className="text-amber-300">{formatterIDR.format(totalDebtBalance + kprCalculation.principal)}</span>
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-300">Total Cicilan Minimum/Bln:</span>
                      <span className="font-mono font-bold text-white">
                        {formatterIDR.format(totalMinPayment)} →{' '}
                        <span className="text-emerald-300">{formatterIDR.format(totalMinPayment + Math.round(kprCalculation.firstMonthPayment))}</span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={handleAddKprDebt}
                  className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Tambah ke Daftar Utang
                </button>
                <button
                  type="button"
                  onClick={() => setShowKprAmortization(!showKprAmortization)}
                  className="w-full py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {showKprAmortization ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  {showKprAmortization
                    ? 'Sembunyikan Jadwal Amortisasi Tahunan'
                    : `Lihat Jadwal Amortisasi Tahunan (${kprCalculation.tenorYears} Tahun)`}
                </button>
              </div>
            </div>
          </div>

          <KprAmortizationChart
            calculatorSchedule={kprCalculation}
            calculatorName={kprName}
            calculatorScheme={kprScheme}
            activeKprDebts={activeKprDebts}
            visualSource={kprVisualSource}
            onChangeVisualSource={setKprVisualSource}
            selectedSavedKprId={selectedSavedKprId}
            onChangeSavedKprId={setSelectedSavedKprId}
            showAmortizationTable={showKprAmortization}
            onToggleAmortizationTable={() => setShowKprAmortization((prev) => !prev)}
            formatterIDR={formatterIDR}
            formatCompactIDR={formatCompactIDR}
          />
        </div>
      </div>

      {/* SECTION 1B: SIMULATOR WHAT-IF DAMPAK PERUBAHAN SUKU BUNGA KPR */}
      <KprInterestRateWhatIfCard
        activeKprDebts={activeKprDebts}
        calculatorPrincipal={kprCalculation.principal}
        calculatorTenorMonths={kprCalculation.tenorMonths}
        calculatorEffectiveRate={kprCalculation.effectiveApr}
        calculatorMonthlyPayment={kprCalculation.firstMonthPayment}
        calculatorName={kprName}
        formatterIDR={formatterIDR}
        formatCompactIDR={formatCompactIDR}
      />
        </>
      )}

      {/* SECTION 2: MANAJEMEN HUTANG & PRIORITAS PELUNASAN (RINGKASAN & DAFTAR UTANG) */}
      {debtSubTab === 'overview' && (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Column 1: Add New Debt Only (Payments are centralized in Jurnal Transaksi) */}
        <div className="space-y-6 lg:col-span-1">
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-3.5 bg-blue-600 text-white flex items-center gap-2 border-b border-blue-700/40">
              <Plus className="h-4 w-4 shrink-0" />
              <span className="text-xs font-extrabold uppercase">Tambah Hutang Baru</span>
            </div>

            <form onSubmit={handleAddDebtSubmit} className="p-5 space-y-4">
              <div>
                <h3 className="font-bold text-slate-800 text-sm">Tambah Catatan Utang Baru</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pilih penyedia pinjaman untuk hitung bunga &amp; cicilan tenor otomatis, atau pilih Custom untuk input manual.
                </p>
              </div>

              {/* Pemilih Aturan Penyedia Pinjaman Otomatis */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-slate-600 block">
                  Penyedia Pinjaman (Aturan Otomatis)
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  {effectiveLoanPresets.map((preset) => {
                    const isSelected = loanProviderId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectLoanProvider(preset.id)}
                        className={`px-2 py-2 rounded-lg text-xs font-semibold border transition-colors text-center truncate cursor-pointer ${
                          isSelected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {preset.shortLabel}
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-slate-500 leading-snug">
                  {activeLoanPreset.ruleSummary}
                </p>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-600 block">
                  Nama Hutang / Kreditur
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={
                    isPresetLoanMode
                      ? `Contoh: ${activeLoanPreset.defaultName}`
                      : 'Contoh: KTA Bank Mandiri / Cicilan Mobil'
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 block">
                    Kategori
                  </label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    {Array.from(new Set([...effectiveDebtCategories, category].filter(Boolean))).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-600 block">
                    Sifat Utang
                  </label>
                  <select
                    value={purpose}
                    onChange={(e) => setPurpose(e.target.value as 'productive' | 'consumptive')}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <option value="consumptive">Konsumtif</option>
                    <option value="productive">Produktif</option>
                  </select>
                </div>
              </div>

              {isPresetLoanMode ? (
                <div className="space-y-3.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 block">
                      Nominal Pinjaman Pokok (Rp)
                    </label>
                    <FormattedNumberInput
                      value={loanPrincipalInput}
                      onChange={(val) => setLoanPrincipalInput(String(val))}
                      placeholder="Contoh: 3.000.000"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  {/* Pilihan Jumlah Cicilan / Tenor */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-600 block">
                      Pilihan Tenor Cicilan ({activeLoanPreset.shortLabel})
                    </label>
                    <div className="flex flex-wrap gap-1.5">
                      {activeLoanPreset.tenors.map((tenor) => {
                        const isActiveTenor = loanTenorMonths === tenor;
                        return (
                          <button
                            key={tenor}
                            type="button"
                            onClick={() => handleSelectLoanTenor(tenor)}
                            className={`px-3 py-1.5 rounded-lg text-xs font-mono font-semibold border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                              isActiveTenor
                                ? 'bg-blue-600 text-white border-blue-600'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            {tenor}x
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Parameter Tarif Otomatis (Dapat Disunting Sesuai Promo/Tier Akun) */}
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 block">
                        Bunga / Bln (%)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        min="0"
                        value={loanMonthlyRateInput}
                        onChange={(e) => setLoanMonthlyRateInput(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 block">
                        Biaya Admin (%)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={loanAdminFeePctInput}
                        onChange={(e) => setLoanAdminFeePctInput(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 block">
                        Tgl Tempo
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={dueDayInput}
                        onChange={(e) => setDueDayInput(e.target.value)}
                        placeholder="1 - 31"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Metode Perhitungan & Override Cicilan Aktual */}
                  <div className="space-y-2.5 pt-0.5">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 block">
                        Metode Hitung Cicilan
                      </label>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLoanCalculationMethod('effective_annuity_2dec')}
                          className={`px-2.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            loanCalculationMethod === 'effective_annuity_2dec'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          Anuitas 2 Desimal
                        </button>
                        <button
                          type="button"
                          onClick={() => setLoanCalculationMethod('flat')}
                          className={`px-2.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                            loanCalculationMethod === 'flat'
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          Flat Murni
                        </button>
                      </div>
                      <p className="text-xs text-slate-500 leading-snug">
                        {loanCalculationMethod === 'effective_annuity_2dec'
                          ? 'Standar SPinjam: bunga setara flat dikonversi ke efektif bulanan (2 desimal) lalu dihitung anuitas.'
                          : 'Bunga flat murni dihitung tetap dari pokok pinjaman setiap bulan.'}
                      </p>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-xs font-bold text-slate-600">
                          Cicilan Aktual / Bln (Rp){' '}
                          <span className="font-normal text-slate-500">(opsional)</span>
                        </label>
                        {loanCustomInstallmentInput && (
                          <button
                            type="button"
                            onClick={() => setLoanCustomInstallmentInput('')}
                            className="text-xs font-semibold text-blue-700 hover:underline cursor-pointer"
                          >
                            Reset otomatis
                          </button>
                        )}
                      </div>
                      <FormattedNumberInput
                        value={loanCustomInstallmentInput}
                        onChange={(val) => setLoanCustomInstallmentInput(Number(val) > 0 ? String(val) : '')}
                        placeholder="Kosongkan untuk hitung otomatis, atau isi nominal tagihan real"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  {/* Ringkasan Kalkulasi Otomatis Real-Time */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-2 text-xs">
                    <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                      <span className="font-bold text-slate-800">
                        Estimasi {activeLoanPreset.shortLabel} ({loanRuleCalculation.tenorMonths}x)
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-amber-700">
                        ~{loanRuleCalculation.effectiveApr.toFixed(1)}% APR efektif
                      </span>
                    </div>

                    {loanRuleCalculation.principal <= 0 ? (
                      <p className="text-xs text-slate-500">
                        Masukkan nominal pinjaman pokok di atas untuk melihat rincian bunga tenor, dana cair bersih, cicilan/bulan, dan total cicilan otomatis.
                      </p>
                    ) : (
                      <div className="space-y-1.5 text-xs font-mono tabular-nums">
                        <div className="flex justify-between gap-2">
                          <span className="font-sans text-slate-500">Pokok Dicatat di Neraca</span>
                          <span className="font-semibold text-slate-800">
                            {formatterIDR.format(loanRuleCalculation.principal)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span className="font-sans text-slate-500">
                            Biaya Admin ({loanRuleCalculation.adminFeePct}% ·{' '}
                            {loanRuleCalculation.adminFeeMode === 'deduct_disbursement'
                              ? 'potong cair'
                              : 'ke tagihan'}
                            )
                          </span>
                          <span className="font-semibold text-slate-700">
                            {formatterIDR.format(loanRuleCalculation.adminFeeAmount)}
                          </span>
                        </div>
                        {loanRuleCalculation.adminFeeMode === 'deduct_disbursement' && (
                          <div className="flex justify-between gap-2">
                            <span className="font-sans text-slate-500">Dana Cair Bersih</span>
                            <span className="font-bold text-emerald-700">
                              {formatterIDR.format(loanRuleCalculation.netDisbursedAmount)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between gap-2">
                          <span className="font-sans text-slate-500">
                            {loanRuleCalculation.isInstallmentOverridden
                              ? 'Total Bunga (Sesuai Cicilan Aktual)'
                              : loanRuleCalculation.calculationMethod === 'effective_annuity_2dec'
                                ? `Total Bunga (Efektif ${loanRuleCalculation.effectiveMonthlyRatePct.toFixed(2)}%/bln)`
                                : `Total Bunga (${loanRuleCalculation.monthlyFlatRatePct}% × ${loanRuleCalculation.tenorMonths} bln)`}
                          </span>
                          <span className="font-semibold text-rose-700">
                            +{formatterIDR.format(loanRuleCalculation.totalInterest)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 pt-1.5 border-t border-slate-200">
                          <span className="font-sans font-semibold text-slate-700">
                            {loanRuleCalculation.isInstallmentOverridden
                              ? 'Cicilan per Bulan (Aktual)'
                              : 'Cicilan per Bulan'}
                          </span>
                          <span className="font-bold text-slate-900">
                            {formatterIDR.format(loanRuleCalculation.monthlyInstallment)}/bln
                          </span>
                        </div>
                        <div className="flex justify-between gap-2 pt-1">
                          <span className="font-sans font-bold text-slate-900">
                            Total Cicilan s.d. Lunas
                          </span>
                          <span className="font-extrabold text-blue-700 text-xs">
                            {formatterIDR.format(loanRuleCalculation.totalObligation)}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3.5">
                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 block">
                      Sisa Pokok Hutang (Rp)
                    </label>
                    <FormattedNumberInput
                      value={balance}
                      onChange={(val) => setBalance(String(val))}
                      placeholder="Contoh: 15.000.000"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 block">
                        Bunga (% APR/Thn)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={interestRate}
                        onChange={(e) => setInterestRate(e.target.value)}
                        placeholder="Contoh: 12"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                        required
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 block">
                        Tgl Jatuh Tempo
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={dueDayInput}
                        onChange={(e) => setDueDayInput(e.target.value)}
                        placeholder="1 - 31"
                        className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 block">
                      Cicilan Minimum / Bulan (Rp)
                    </label>
                    <FormattedNumberInput
                      value={minPayment}
                      onChange={(val) => setMinPayment(String(val))}
                      placeholder="Contoh: 750.000"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
              )}

                {/* Bank Account Auto-Sync Toggle */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-start gap-2 min-w-0">
                      <Landmark className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-xs font-extrabold text-slate-800 block leading-tight">
                          Hubungkan ke Akun Bank
                        </span>
                        <span className="text-xs text-slate-500 block mt-0.5 leading-snug">
                          Catat pengeluaran otomatis pencairan pinjaman &amp; sinkronkan saldo kas saat disimpan.
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={linkBankEnabled}
                      onClick={() => {
                        const next = !linkBankEnabled;
                        setLinkBankEnabled(next);
                        if (next && !addDisburseAccountId && liquidAccounts.length > 0) {
                          const preferredBank = liquidAccounts.find((a) => a.type === 'bank') || liquidAccounts[0];
                          setAddDisburseAccountId(preferredBank.id);
                        }
                      }}
                      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                        linkBankEnabled ? 'bg-blue-600' : 'bg-slate-300'
                      }`}
                    >
                      <span
                        className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition duration-200 ${
                          linkBankEnabled ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {linkBankEnabled && (
                    <div className="space-y-3 pt-2.5 border-t border-slate-200">
                      <div className="space-y-1">
                        <label className="text-xs font-bold text-slate-600 block">
                          Pilih Akun Bank / Kas Terhubung
                        </label>
                        <select
                          value={addDisburseAccountId}
                          onChange={(e) => setAddDisburseAccountId(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                          required={linkBankEnabled}
                        >
                          <option value="">-- Pilih Akun Bank --</option>
                          {liquidAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.type === 'bank' ? '[Bank] ' : ''}{acc.name} ({formatterIDR.format(acc.currentBalance)})
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* SKENARIO PENCAIRAN: 2 jalur yang jelas sesuai standar akuntansi */}
                      <div className="space-y-2">
                        <label className="text-xs font-bold text-slate-600 block">
                          Skenario Pencairan Pinjaman
                        </label>

                        {/* Skenario 1: Dana masuk ke kas/bank */}
                        <button
                          type="button"
                          onClick={() => setDebtDisbursementMode('cash')}
                          className={`w-full py-2.5 px-3 rounded-xl text-left transition cursor-pointer border ${
                            debtDisbursementMode === 'cash'
                              ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className={`text-xs font-extrabold block ${debtDisbursementMode === 'cash' ? 'text-emerald-700' : 'text-slate-700'}`}>
                            1. Diterima ke Kas / Bank
                          </span>
                          <span className="text-xs text-slate-500 block mt-0.5">
                            Jurnal: Dr. Kas/Bank → Cr. Utang. Saldo akun bertambah.
                          </span>
                        </button>

                        {/* Skenario 2: Langsung ke aset/biaya, tidak ke kas */}
                        <button
                          type="button"
                          onClick={() => setDebtDisbursementMode('direct_asset')}
                          className={`w-full py-2.5 px-3 rounded-xl text-left transition cursor-pointer border ${
                            debtDisbursementMode === 'direct_asset'
                              ? 'bg-blue-50 border-blue-400 text-blue-800'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <span className={`text-xs font-extrabold block ${debtDisbursementMode === 'direct_asset' ? 'text-blue-700' : 'text-slate-700'}`}>
                            2. Langsung untuk Aset / Biaya (Tidak ke Kas)
                          </span>
                          <span className="text-xs text-slate-500 block mt-0.5">
                            Jurnal: Dr. Aset/Beban → Cr. Utang. Saldo kas tidak berubah.
                          </span>
                        </button>

                        {/* Sub-pilihan COA untuk skenario 2 (Dinamis dari Master COA DB) */}
                        {debtDisbursementMode === 'direct_asset' && (
                          <div className="pl-3 space-y-1.5 border-l-2 border-blue-200">
                            <label className="text-xs font-bold text-blue-700 block">
                              Debit ke Akun COA (Master COA):
                            </label>
                            <div className="grid grid-cols-1 gap-1">
                              {directDisbursementCoaOptions.slice(0, 3).map((opt) => (
                                <button
                                  key={opt.code}
                                  type="button"
                                  onClick={() => setDebtDisbursementCoaCode(opt.code)}
                                  className={`w-full py-1.5 px-2.5 rounded-lg text-xs font-bold border transition cursor-pointer text-left ${
                                    debtDisbursementCoaCode === opt.code
                                      ? 'bg-blue-600 text-white border-blue-600'
                                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                                  }`}
                                >
                                  {opt.code} – {opt.name}
                                </button>
                              ))}
                            </div>
                            {directDisbursementCoaOptions.length > 3 && (
                              <select
                                value={debtDisbursementCoaCode}
                                onChange={(e) => setDebtDisbursementCoaCode(e.target.value)}
                                className="w-full bg-white border border-slate-200 rounded-lg px-2 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
                              >
                                {directDisbursementCoaOptions.map((opt) => (
                                  <option key={opt.code} value={opt.code}>
                                    {opt.code} · {opt.name} ({opt.category === 'Asset' ? 'Aset' : 'Beban'})
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        )}
                      </div>

                      {(() => {
                        const selectedAcc = liquidAccounts.find((a) => a.id === addDisburseAccountId);
                        const parsedLiabilityBal = isPresetLoanMode
                          ? loanRuleCalculation.totalObligation
                          : normalizeAbsAmount(parseFloat(balance));
                        const parsedCashInflow = isPresetLoanMode
                          ? loanRuleCalculation.netDisbursedAmount
                          : parsedLiabilityBal;
                        if (!selectedAcc) return null;
                        const cashDelta = debtDisbursementMode === 'cash'
                          ? getTransactionAccountDelta({ type: 'income', amount: parsedCashInflow })
                          : 0;
                        const projectedBankBal = debtDisbursementMode === 'cash'
                          ? applyAccountBalanceChange(selectedAcc, cashDelta).currentBalance
                          : selectedAcc.currentBalance;
                        return (
                          <div className={`border rounded-xl p-2.5 text-xs space-y-1 ${debtDisbursementMode === 'cash' ? 'bg-emerald-50 border-emerald-200' : 'bg-blue-50 border-blue-200'}`}>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-600 font-semibold">Saldo {selectedAcc.name}:</span>
                              <span className="font-mono tabular-nums font-bold text-slate-800">
                                {formatterIDR.format(selectedAcc.currentBalance)}{' '}
                                {debtDisbursementMode === 'cash' ? (
                                  <>→ <span className="text-emerald-700">{formatterIDR.format(projectedBankBal)}</span></>
                                ) : (
                                  <span className="text-blue-700 italic">(tidak berubah)</span>
                                )}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-600 font-semibold">Total Kewajiban Utang:</span>
                              <span className="font-mono tabular-nums font-bold text-slate-800">
                                {formatterIDR.format(totalDebtBalance)} →{' '}
                                <span className="text-rose-700">{formatterIDR.format(totalDebtBalance + parsedLiabilityBal)}</span>
                              </span>
                            </div>
                            <div className={`text-xs font-semibold mt-1 ${debtDisbursementMode === 'cash' ? 'text-emerald-700' : 'text-blue-700'}`}>
                              {debtDisbursementMode === 'cash'
                                ? `Jurnal: Dr. ${selectedAcc.name} ${formatterIDR.format(parsedCashInflow)} / Cr. Utang ${formatterIDR.format(parsedLiabilityBal)}`
                                : `Jurnal: Dr. COA ${debtDisbursementCoaCode} / Cr. Utang ${formatterIDR.format(parsedLiabilityBal)}`}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold shadow-xs transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Simpan &amp; Sinkronkan Hutang
                </button>
              </form>
          </div>

          {/* Centralized Payment & Synchronization Info Card */}
          <div className="bg-slate-900 text-white p-5 rounded-xl border border-slate-800 shadow-xs space-y-3">
            <div className="flex items-center gap-2">
              <Wallet className="h-4 w-4 text-emerald-400 shrink-0" />
              <h4 className="font-bold text-xs uppercase text-slate-100">
                Pembayaran &amp; Pelunasan Terpusat
              </h4>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Menu Hutang khusus untuk <strong>perhitungan kapasitas, simulasi &amp; penambahan KPR baru, serta pencatatan hutang baru</strong>. Seluruh pembayaran cicilan hutang maupun KPR dilakukan dalam <strong>satu proses</strong> di menu <strong>Jurnal Transaksi</strong> agar tidak terjadi transaksi ganda.
            </p>
            {onNavigateToPayDebt && (
              <button
                type="button"
                onClick={() => onNavigateToPayDebt()}
                className="w-full py-2.5 px-3 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
              >
                <Wallet className="h-3.5 w-3.5" />
                Bayar Cicilan di Jurnal Transaksi →
              </button>
            )}
          </div>
        </div>

        {/* Strategy Engine & Debt Payoff Priority */}
        <div className="space-y-6 lg:col-span-2">
          {/* Toggle strategy */}
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
              <div>
                <h3 className="font-semibold text-slate-800 text-sm uppercase flex items-center gap-2">
                  <ListOrdered className="h-5 w-5 text-blue-600" />
                  Urutan Pelunasan Strategis
                </h3>
                <p className="text-xs text-slate-500 mt-1">Pilih simulasi strategi pelunasan utang tercepat & terbaik.</p>
              </div>

              {/* Toggle Buttons */}
              <div className="inline-flex bg-slate-100 p-1 rounded-lg shrink-0">
                <button
                  onClick={() => setStrategy('snowball')}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold uppercase transition cursor-pointer ${
                    strategy === 'snowball'
                      ? 'bg-white text-blue-600 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Snowball
                </button>
                <button
                  onClick={() => setStrategy('avalanche')}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold uppercase transition cursor-pointer ${
                    strategy === 'avalanche'
                      ? 'bg-white text-blue-600 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Avalanche
                </button>
              </div>
            </div>

            {/* Strategy explanation */}
            <div className="p-4 bg-slate-50 rounded-lg border border-slate-100 text-xs text-slate-600 leading-relaxed mb-6">
              {strategy === 'snowball' ? (
                <p>
                  <strong>Metode Snowball (Bola Salju):</strong> Melunasi utang dari saldo terendah terlebih dahulu. Ini secara psikologis sangat memotivasi karena Anda melihat akun utang lunas dengan cepat satu demi satu, menyuntikkan energi kedisiplinan!
                </p>
              ) : (
                <p>
                  <strong>Metode Avalanche (Longsoran):</strong> Melunasi utang dari suku bunga (APR) tertinggi terlebih dahulu. Ini adalah metode matematika paling optimal yang meminimalkan pengeluaran bunga total, menghemat uang Anda secara maksimal!
                </p>
              )}
            </div>

            {/* Combined stats */}
            <div className="grid grid-cols-2 gap-4 mb-6">
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                <span className="text-xs uppercase font-bold text-slate-500">Total Akumulasi Hutang</span>
                <p className="text-base font-bold text-rose-700 font-mono tabular-nums mt-1">
                  {formatterIDR.format(totalDebtBalance)}
                </p>
              </div>
              <div className="bg-slate-50 p-3 rounded-lg border border-slate-100">
                <span className="text-xs uppercase font-bold text-slate-500">Total Cicilan Minimum Bulanan</span>
                <p className="text-base font-bold text-slate-800 font-mono tabular-nums mt-1">
                  {formatterIDR.format(totalMinPayment)}
                </p>
              </div>
            </div>

            {/* Filter Status Kewajiban (Aktif | Lunas | Semua) */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 mb-4">
              <div>
                <h4 className="text-xs font-bold text-slate-700 uppercase">
                  Daftar Kewajiban &amp; Prioritas Pelunasan
                </h4>
                <p className="text-xs text-slate-500 font-mono tabular-nums mt-0.5">
                  {orderedDebts.length} aktif · {paidOffDebts.length} lunas / nihil · {allDebts.length} total terdaftar
                </p>
              </div>
              <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-lg shrink-0">
                <button
                  type="button"
                  onClick={() => setObligationStatusFilter('active')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    obligationStatusFilter === 'active'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Aktif ({orderedDebts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setObligationStatusFilter('paid')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    obligationStatusFilter === 'paid'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Lunas ({paidOffDebts.length})
                </button>
                <button
                  type="button"
                  onClick={() => setObligationStatusFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    obligationStatusFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua ({allDebts.length})
                </button>
              </div>
            </div>

            {/* Ordered payment list & Paid-off liabilities */}
            {allDebts.length === 0 ? (
              <div className="text-center py-12 text-slate-500 text-sm">
                Hebat! Tidak ada catatan kewajiban terdaftar. Gunakan kalkulator KPR atau formulir Tambah Hutang jika ingin mensimulasikan kewajiban baru.
              </div>
            ) : (
              <div className="space-y-6">
                {obligationStatusFilter !== 'paid' && (
                  <div className="space-y-4">
                    {orderedDebts.length === 0 ? (
                      <div className="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-200 space-y-2">
                        <p className="text-sm font-semibold text-slate-700">
                          Tidak Ada Kewajiban Aktif Saat Ini
                        </p>
                        <p className="text-xs text-slate-500">
                          Seluruh {paidOffDebts.length} pinjaman dan rekening kredit yang terdaftar saat ini berstatus lunas / nihil.
                        </p>
                        {paidOffDebts.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setObligationStatusFilter('paid')}
                            className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                          >
                            Lihat Kewajiban Lunas ({paidOffDebts.length})
                          </button>
                        )}
                      </div>
                    ) : (
                      <>
                        <h5 className="text-xs font-semibold text-rose-700">
                          Kewajiban Masih Aktif: Urutan Pelunasan ({orderedDebts.length})
                        </h5>

                        <div className="space-y-3">
                  {(() => {
                    const activeDebtSlice = computePaginationSlice(
                      orderedDebts,
                      activeDebtPage,
                      activeDebtPageSize
                    );
                    return activeDebtSlice.pageItems.map((d, pageIdx) => {
                      const index = activeDebtSlice.startIndex + pageIdx;
                      const dueInfo = getDaysUntilDue((d as Debt).dueDate, d.dueDay);
                      const cyclePaymentStatus = computeDebtCyclePaymentStatus(d, transactions);
                      const isKpr = d.category === 'KPR / Properti' || Boolean((d as Debt).kprScheme);
                      const kprTenor = (d as Debt).tenorMonths ? Math.round(((d as Debt).tenorMonths || 0) / 12) : null;
                      const paidProgress =
                        debtProgressById[d.id] || computeDebtPaidProgress(d, transactions);
                      return (
                      <div 
                        key={d.id} 
                        className={`p-4 rounded-xl border transition flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                          index === 0 
                            ? 'bg-rose-50/40 border-rose-100 shadow-xxs ring-1 ring-rose-200/50' 
                            : 'bg-white border-slate-100 hover:border-slate-200'
                        }`}
                      >
                        <div className="flex items-start gap-3">
                          <div className="flex flex-col items-center gap-1.5 shrink-0">
                            <DebtPaidRadialGauge
                              debtName={d.name}
                              progress={paidProgress}
                              size={56}
                            />
                            <span
                              className={`text-xs font-black font-mono px-1.5 py-0.5 rounded ${
                                index === 0
                                  ? 'bg-rose-100 text-rose-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              #{index + 1}
                            </span>
                          </div>
                        
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <AccountBrandBadge
                              name={d.name}
                              type={d.isAccount ? (d.category?.toLowerCase().includes('paylater') ? 'paylater' : 'credit-card') : 'loan'}
                              iconKey={
                                d.isAccount
                                  ? accounts.find((a) => `acc-debt-${a.id}` === d.id)?.iconKey
                                  : undefined
                              }
                              size="sm"
                            />
                            <h5 className="font-bold text-slate-800 text-sm">{d.name}</h5>
                            {isKpr && (
                              <span className="text-xs uppercase font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                                <Home className="h-2.5 w-2.5 shrink-0" />
                                KPR{kprTenor ? ` • ${kprTenor} Thn` : ''}
                              </span>
                            )}
                            {d.isAccount && (
                              <span className="text-xs font-semibold text-blue-700 flex items-center gap-1">
                                <ArrowLeftRight className="h-2.5 w-2.5 shrink-0" />
                                Terkoneksi Rekening
                              </span>
                            )}
                            {d.isAccount && (d as typeof accountDebts[number]).overlimitAmount > 0 && (
                              <span className="text-xs font-bold text-rose-700 font-mono tabular-nums">
                                · Overlimit (Sisa Limit {formatterIDR.format((d as typeof accountDebts[number]).remainingLimit)})
                              </span>
                            )}
                            {index === 0 && (
                              <span className="text-xs uppercase font-bold bg-rose-700 text-white px-2 py-0.5 rounded-md">
                                PRIORITAS PELUNASAN
                              </span>
                            )}
                            {cyclePaymentStatus.isPaidForCycle ? (
                              <span className="text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                {cyclePaymentStatus.statusLabel}
                              </span>
                            ) : cyclePaymentStatus.isPartiallyPaid ? (
                              <span className="text-xs font-bold bg-blue-50 text-blue-700 border border-blue-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                                <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                                Dibayar Sebagian ({formatterIDR.format(cyclePaymentStatus.totalPaidInCycle)})
                              </span>
                            ) : dueInfo.status === 'urgent' ? (
                              <span className="text-xs uppercase font-bold bg-amber-600 text-white px-2 py-0.5 rounded-md flex items-center gap-1">
                                <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                                {dueInfo.text}
                              </span>
                            ) : null}
                          </div>
                          <div className="flex flex-wrap gap-2 mt-1.5 items-center text-xs font-semibold text-slate-600 uppercase">
                            <span>{d.category}</span>
                            <span className="text-slate-300">•</span>
                            <span className={d.purpose === 'consumptive' ? 'text-amber-700' : 'text-emerald-700'}>
                              {d.purpose === 'consumptive' ? 'Konsumtif' : 'Produktif'}
                            </span>
                            {(d as Debt).kprScheme && (
                              <>
                                <span className="text-slate-300">•</span>
                                <span className="text-blue-700">
                                  {(d as Debt).kprScheme === 'tiered'
                                    ? 'Fixed → Floating'
                                    : (d as Debt).kprScheme === 'flat'
                                    ? 'Bunga Flat'
                                    : (d as Debt).kprAnnuityMethod === 'annual'
                                    ? 'Anuitas Tahunan (FLPP)'
                                    : 'Anuitas'}
                                </span>
                              </>
                            )}
                          </div>
                          <div className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                            <span>
                              Terlunasi{' '}
                              <strong className="text-emerald-700">
                                {paidProgress.percentagePaid.toFixed(1)}%
                              </strong>
                            </span>
                            <span className="mx-1.5 text-slate-300">·</span>
                            <span>
                              {formatterIDR.format(paidProgress.paidAmount)} /{' '}
                              {formatterIDR.format(paidProgress.originalAmount)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex sm:flex-col items-baseline sm:items-end justify-between sm:justify-start gap-2 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100/70">
                        <div className="flex items-center gap-2">
                          <div className="text-right">
                            <span className="text-xs text-slate-500 font-medium">Sisa Saldo</span>
                            <p className="font-bold text-slate-800 text-sm font-mono mt-0.5">
                              {formatterIDR.format(d.balance)}
                            </p>
                          </div>
                          {!d.isAccount && (
                            <button
                              type="button"
                              onClick={() =>
                                showConfirm(
                                  'Hapus Hutang',
                                  `Apakah Anda yakin ingin menghapus catatan hutang "${d.name}"?`,
                                  () => {
                                    onDeleteDebt(d.id);
                                    showAlert('Berhasil Dihapus', 'Catatan hutang berhasil dihapus.');
                                  }
                                )
                              }
                              title={`Hapus ${d.name}`}
                              className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>

                        <div className="text-right sm:mt-1 space-y-0.5">
                          <span className="text-xs text-slate-500 font-semibold block">
                            Bunga: <strong className="text-slate-700 font-mono">{d.interestRate}% APR</strong>
                          </span>
                          <span className="text-xs text-slate-500 font-semibold block">
                            Min. Bayar: <strong className="text-slate-700 font-mono">{formatterIDR.format(d.minPayment)}</strong>
                          </span>
                          <span className="text-xs text-slate-500 font-semibold flex items-center justify-end gap-1">
                            <Calendar className="h-3 w-3 text-amber-700 shrink-0" />
                            <span>Tgl Jatuh Tempo:</span>
                            <strong className="text-amber-700 font-mono">
                              {(d as Debt).dueDate ? (d as Debt).dueDate : d.dueDay ? `Tgl ${d.dueDay}` : '-'}
                            </strong>
                          </span>
                          {cyclePaymentStatus.isPaidForCycle ? (
                            <div className="space-y-0.5">
                              <span className="text-xs font-bold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                                <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>
                                  {cyclePaymentStatus.paidBeforeDueDate
                                    ? 'Dibayar sebelum jatuh tempo'
                                    : 'Tagihan periode ini lunas'}
                                  {cyclePaymentStatus.lastPaidDate ? ` (${cyclePaymentStatus.lastPaidDate})` : ''}
                                </span>
                              </span>
                              {cyclePaymentStatus.nextDueDate && (
                                <span className="block text-xs text-slate-500 font-mono">
                                  Tempo berikutnya: {cyclePaymentStatus.nextDueDate}
                                </span>
                              )}
                            </div>
                          ) : dueInfo.status !== 'none' ? (
                            <span className={`text-xs font-bold px-1.5 py-0.5 rounded inline-block ${
                              dueInfo.status === 'urgent' ? 'bg-rose-100 text-rose-700' :
                              dueInfo.status === 'warning' ? 'bg-amber-100 text-amber-700' :
                              'bg-emerald-100 text-emerald-700'
                            }`}>
                              {dueInfo.text}
                            </span>
                          ) : null}
                          <div className="pt-1 flex flex-wrap items-center justify-end gap-1.5">
                            {!d.isAccount && onReconcileDebt && (
                              <button
                                type="button"
                                onClick={() => {
                                  const realDebt = debts.find((item) => item.id === d.id);
                                  if (realDebt) setReconcilingDebt(realDebt);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-50 hover:bg-slate-800 text-slate-700 hover:text-white border border-slate-200 hover:border-slate-800 rounded-lg text-xs font-bold transition cursor-pointer"
                              >
                                <Edit3 className="h-3 w-3" />
                                Koreksi Saldo
                              </button>
                            )}
                            {isKpr && !d.isAccount && (
                              <button
                                type="button"
                                onClick={() => {
                                  setKprVisualSource('saved');
                                  setSelectedSavedKprId(d.id);
                                  document
                                    .getElementById('kpr-amortization-chart')
                                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-50 hover:bg-blue-600 text-blue-700 hover:text-white border border-blue-200 hover:border-blue-600 rounded-lg text-xs font-bold transition cursor-pointer"
                              >
                                <BarChart3 className="h-3 w-3" />
                                Grafik Amortisasi
                              </button>
                            )}
                            {onNavigateToPayDebt && (
                              <button
                                type="button"
                                onClick={() => onNavigateToPayDebt(d.isAccount ? `acc-debt-${d.id}` : d.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-700 text-emerald-700 hover:text-white border border-emerald-200 hover:border-emerald-700 rounded-lg text-xs font-bold transition cursor-pointer"
                              >
                                <Wallet className="h-3 w-3" />
                                Bayar di Jurnal →
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                    );
                    });
                  })()}
                </div>
                <TablePaginationBar
                  totalItems={orderedDebts.length}
                  currentPage={activeDebtPage}
                  pageSize={activeDebtPageSize}
                  onPageChange={setActiveDebtPage}
                  onPageSizeChange={(size) => {
                    setActiveDebtPageSize(size);
                    setActiveDebtPage(1);
                  }}
                  pageSizeOptions={[5, 8, 15, 25]}
                  itemLabel="kewajiban aktif"
                />

                {/* Strategy advice card */}
                <div className="mt-4 p-4 bg-blue-50 rounded-lg border border-blue-100 text-xs text-blue-950">
                  <p className="font-bold flex items-center gap-1.5 text-blue-900 mb-1">
                    <ShieldAlert className="h-4 w-4 shrink-0" /> Rekomendasi Alur Pembayaran:
                  </p>
                  <p className="leading-relaxed">
                    Lakukan pembayaran minimum untuk semua utang lainnya, dan salurkan dana bebas pelunasan Anda ke <strong>{orderedDebts[0]?.name}</strong> melalui menu <strong>Jurnal Transaksi</strong> agar saldo hutang dan jurnal tercatat dalam satu proses tanpa duplikasi.
                  </p>
                </div>

                        {/* Action options */}
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={handleDeleteTop}
                            className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-600 px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition"
                          >
                            <Trash2 className="h-4 w-4" /> Hapus Teratas (Lunas!)
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {obligationStatusFilter !== 'active' && (
                  <div
                    className={`space-y-3 ${
                      obligationStatusFilter === 'all' ? 'border-t border-slate-200 pt-5' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <h5 className="text-xs font-semibold text-emerald-700">
                        Kewajiban Sudah Lunas / Tagihan Nihil ({paidOffDebts.length})
                      </h5>
                      {obligationStatusFilter === 'paid' && orderedDebts.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setObligationStatusFilter('active')}
                          className="text-xs font-medium text-slate-600 hover:text-slate-900 underline whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Kembali ke Aktif ({orderedDebts.length})
                        </button>
                      )}
                    </div>

                    {paidOffDebts.length === 0 ? (
                      <div className="text-center py-8 bg-slate-50 rounded-xl border border-dashed border-slate-200 space-y-2">
                        <p className="text-sm font-semibold text-slate-700">
                          Belum Ada Kewajiban Berstatus Lunas
                        </p>
                        <p className="text-xs text-slate-500">
                          Pinjaman bersaldo Rp 0 serta Kartu Kredit dan PayLater tanpa tagihan berjalan akan muncul di sini.
                        </p>
                        <button
                          type="button"
                          onClick={() => setObligationStatusFilter('all')}
                          className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Tampilkan Semua Kewajiban
                        </button>
                      </div>
                    ) : (
                      <>
                      <div className="space-y-2.5">
                        {computePaginationSlice(paidOffDebts, paidDebtPage, paidDebtPageSize).pageItems.map((d) => {
                          const creditAcc = d.isAccount
                            ? (d as typeof accountDebts[number])
                            : null;
                          const paidProgress =
                            debtProgressById[d.id] || computeDebtPaidProgress(d, transactions);
                          return (
                            <div
                              key={`paid-${d.id}`}
                              className="p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <DebtPaidRadialGauge
                                  debtName={d.name}
                                  progress={paidProgress}
                                  size={48}
                                />
                                <div className="min-w-0 space-y-1">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <h5 className="font-semibold text-slate-800 text-sm truncate">
                                      {d.name}
                                    </h5>
                                    <span className="text-xs font-semibold text-emerald-700">
                                      · {d.isAccount ? 'Nihil / Lunas' : 'Lunas'}
                                    </span>
                                  </div>
                                  <div className="text-xs text-slate-500 font-mono tabular-nums flex flex-wrap items-center gap-1.5">
                                    <span>{d.category}</span>
                                    <span aria-hidden="true">·</span>
                                    {creditAcc ? (
                                      <span>
                                        Limit Tersedia{' '}
                                        <strong className="text-emerald-700">
                                          {formatterIDR.format(creditAcc.availableLimit)}
                                        </strong>
                                        {creditAcc.creditLimit > 0
                                          ? ` dari ${formatterIDR.format(creditAcc.creditLimit)}`
                                          : ''}
                                      </span>
                                    ) : paidProgress.originalAmount > 0 ? (
                                      <span>
                                        100% terlunasi ({formatterIDR.format(paidProgress.originalAmount)})
                                      </span>
                                    ) : (
                                      <span>Kewajiban selesai · Tidak ada sisa pokok</span>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0">
                                <div className="text-right font-mono tabular-nums">
                                  <div className="text-sm font-bold text-emerald-700">
                                    {formatterIDR.format(0)}
                                  </div>
                                  <div className="text-xs text-slate-500">
                                    {d.isAccount ? 'Sisa Tagihan' : 'Sisa Pokok'}
                                  </div>
                                </div>

                                {!d.isAccount && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      showConfirm(
                                        'Hapus Hutang Lunas',
                                        `Apakah Anda yakin ingin menghapus riwayat hutang lunas "${d.name}"?`,
                                        () => {
                                          onDeleteDebt(d.id);
                                          showAlert('Berhasil Dihapus', 'Catatan hutang berhasil dihapus.');
                                        }
                                      )
                                    }
                                    title={`Hapus ${d.name}`}
                                    className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <TablePaginationBar
                        totalItems={paidOffDebts.length}
                        currentPage={paidDebtPage}
                        pageSize={paidDebtPageSize}
                        onPageChange={setPaidDebtPage}
                        onPageSizeChange={(size) => {
                          setPaidDebtPageSize(size);
                          setPaidDebtPage(1);
                        }}
                        pageSizeOptions={[5, 8, 15, 25]}
                        itemLabel="kewajiban lunas"
                      />
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      )}

      {/* Section 3: What-if debt payoff simulator */}
      {debtSubTab === 'simulator' && (
      <SpringGlowCard
        accent="amber"
        className="text-white overflow-hidden"
        contentClassName="space-y-6"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-amber-500/20 border border-amber-400/30 rounded-xl text-amber-400">
              <Calculator className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-base font-bold tracking-tight text-white flex items-center gap-2 flex-wrap">
                Simulasi Percepatan Pelunasan Utang
                <span className="text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/30 px-2.5 py-0.5 rounded-md flex items-center gap-1">
                  <TrendingUp className="h-3 w-3" /> Percepatan Lunas
                </span>
              </h3>
              <p className="text-xs text-slate-300 font-medium mt-0.5">
                Simulasikan dampak pembayaran ekstra atau setoran sekaligus terhadap durasi bebas utang (termasuk KPR aktif) dan penghematan biaya bunga.
              </p>
            </div>
          </div>
        </div>

        {/* CONTROLS GRID */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-900/80 p-4 rounded-xl border border-slate-800">
          {/* Target Debt Select */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">
              Pilih Utang Target
            </label>
            <select
              value={selectedSimDebtId}
              onChange={(e) => setSelectedSimDebtId(e.target.value)}
              className="w-full bg-slate-800 text-white text-xs font-semibold rounded-xl border border-slate-700 p-2.5 focus:outline-none focus:border-blue-500 cursor-pointer"
            >
              <option value="all">Semua Utang Aktif ({allDebts.filter(d => d.balance > 0).length} Utang)</option>
              {allDebts.filter(d => d.balance > 0).map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({formatterIDR.format(d.balance)})
                </option>
              ))}
            </select>
          </div>

          {/* Extra Monthly Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">
              Tambahan Cicilan Bulanan
            </label>
            <FormattedNumberInput
              value={simExtraMonthly}
              onChange={(val) => setSimExtraMonthly(typeof val === 'number' ? val : parseFloat(val) || 0)}
              placeholder="0"
              className="w-full bg-slate-800 text-white text-xs font-semibold rounded-xl border border-slate-700 p-2.5 focus:outline-none focus:border-blue-500"
            />
            {/* Quick preset buttons */}
            <div className="flex gap-1 pt-1 flex-wrap">
              {[100000, 250000, 500000, 1000000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setSimExtraMonthly(amt)}
                  className={`text-xs font-bold px-2 py-0.5 rounded-lg border transition cursor-pointer ${
                    simExtraMonthly === amt
                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-extrabold'
                      : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                  }`}
                >
                  +{amt >= 1000000 ? `${amt / 1000000}jt` : `${amt / 1000}rb`}
                </button>
              ))}
            </div>
          </div>

          {/* Lump Sum Extra Input */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-300 block">
              Pembayaran Sekaligus (Bonus/THR)
            </label>
            <FormattedNumberInput
              value={simLumpSum}
              onChange={(val) => setSimLumpSum(typeof val === 'number' ? val : parseFloat(val) || 0)}
              placeholder="0"
              className="w-full bg-slate-800 text-white text-xs font-semibold rounded-xl border border-slate-700 p-2.5 focus:outline-none focus:border-blue-500"
            />
            {/* Quick preset buttons */}
            <div className="flex gap-1 pt-1 flex-wrap">
              {[0, 1000000, 2500000, 5000000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setSimLumpSum(amt)}
                  className={`text-xs font-bold px-2 py-0.5 rounded-lg border transition cursor-pointer ${
                    simLumpSum === amt
                      ? 'bg-amber-500 text-slate-950 border-amber-400 font-extrabold'
                      : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                  }`}
                >
                  {amt === 0 ? 'Rp 0' : `${amt >= 1000000 ? `${amt / 1000000}jt` : `${amt / 1000}rb`}`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* RESULTS COMPARISON DISPLAY */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <motion.div
            whileHover={
              prefersReducedMotion
                ? undefined
                : {
                    y: -2,
                    borderColor: 'rgba(251, 191, 36, 0.32)',
                    boxShadow: '0 14px 28px -12px rgba(2, 6, 23, 0.65), 0 0 0 1px rgba(251, 191, 36, 0.1)',
                  }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : {
                    y: { type: 'spring', stiffness: 360, damping: 28, mass: 0.7 },
                    borderColor: { duration: 0.2, ease: 'easeOut' },
                    boxShadow: { duration: 0.25, ease: [0.22, 1, 0.36, 1] },
                  }
            }
            className="p-4 bg-slate-900/80 border border-slate-800 rounded-xl space-y-2"
          >
            <span className="text-xs font-bold text-slate-400 block">
              Percepatan Durasi Lunas
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-2xl font-black text-amber-400">
                {simResult.accMonths} Bulan
              </span>
              <span className="text-xs text-slate-400 line-through">
                {simResult.baseMonths} Bulan (Standar)
              </span>
            </div>
            {simResult.monthsSaved > 0 && (
              <div className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400 bg-emerald-500/20 border border-emerald-500/30 px-2 py-0.5 rounded-md">
                <TrendingUp className="h-3 w-3" /> Lunas {simResult.monthsSaved} Bulan Lebih Cepat
              </div>
            )}
          </motion.div>

          <motion.div
            whileHover={
              prefersReducedMotion
                ? undefined
                : {
                    y: -2,
                    borderColor: 'rgba(52, 211, 153, 0.32)',
                    boxShadow: '0 14px 28px -12px rgba(2, 6, 23, 0.65), 0 0 0 1px rgba(52, 211, 153, 0.1)',
                  }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : {
                    y: { type: 'spring', stiffness: 360, damping: 28, mass: 0.7 },
                    borderColor: { duration: 0.2, ease: 'easeOut' },
                    boxShadow: { duration: 0.25, ease: [0.22, 1, 0.36, 1] },
                  }
            }
            className="p-4 bg-slate-900/80 border border-slate-800 rounded-xl space-y-2"
          >
            <span className="text-xs font-bold text-slate-400 block">
              Penghematan Biaya Bunga
            </span>
            <div className="text-2xl font-black text-emerald-400">
              {formatterIDR.format(simResult.interestSaved)}
            </div>
            <p className="text-xs text-slate-400">
              Total bunga skema baru: {formatterIDR.format(simResult.accTotalInterest)} (sebelumnya {formatterIDR.format(simResult.baseTotalInterest)})
            </p>
          </motion.div>

          <motion.div
            whileHover={
              prefersReducedMotion
                ? undefined
                : {
                    y: -2,
                    borderColor: 'rgba(96, 165, 250, 0.32)',
                    boxShadow: '0 14px 28px -12px rgba(2, 6, 23, 0.65), 0 0 0 1px rgba(96, 165, 250, 0.1)',
                  }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : {
                    y: { type: 'spring', stiffness: 360, damping: 28, mass: 0.7 },
                    borderColor: { duration: 0.2, ease: 'easeOut' },
                    boxShadow: { duration: 0.25, ease: [0.22, 1, 0.36, 1] },
                  }
            }
            className="p-4 bg-slate-900/80 border border-slate-800 rounded-xl space-y-2"
          >
            <span className="text-xs font-bold text-slate-400 block">
              Estimasi Tanggal Bebas Utang
            </span>
            <div className="text-lg font-black text-white flex items-center gap-2">
              <Calendar className="h-5 w-5 text-blue-400 shrink-0" />
              <span>{simResult.accPayoffDateStr}</span>
            </div>
            <p className="text-xs text-slate-400">
              Versi standar: {simResult.basePayoffDateStr}
            </p>
          </motion.div>
        </div>

        {/* COMPARISON BAR VISUALIZATION */}
        <div className="bg-slate-900/90 p-4 rounded-xl border border-slate-800 space-y-3">
          <div className="flex items-center justify-between text-xs font-bold text-slate-300">
            <span>Visualisasi Perbandingan Durasi Pelunasan</span>
            <span className="text-amber-300">
              {simResult.monthsSaved > 0 ? `Hemat ${simResult.monthsSaved} Bulan!` : 'Masukkan cicilan ekstra untuk simulasi'}
            </span>
          </div>

          <div className="space-y-2 text-xs">
            {/* Standar bar */}
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-slate-400 font-semibold">
                <span>Pembayaran Standar (Cicilan Minimum)</span>
                <span>{simResult.baseMonths} Bulan</span>
              </div>
              <div className="w-full bg-slate-800 h-3 rounded-full overflow-hidden">
                <div className="bg-slate-500 h-full rounded-full w-full"></div>
              </div>
            </div>

            {/* Simulated bar */}
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-amber-300 font-bold">
                <span>Pembayaran Dipercepat (Simulasi)</span>
                <span>{simResult.accMonths} Bulan</span>
              </div>
              <div className="w-full bg-slate-800 h-3 rounded-full overflow-hidden">
                <div
                  className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                  style={{
                    width: `${simResult.baseMonths > 0 ? Math.max(5, Math.min(100, (simResult.accMonths / simResult.baseMonths) * 100)) : 0}%`,
                  }}
                ></div>
              </div>
            </div>
          </div>

          <div className="p-3 bg-slate-800/80 rounded-lg border border-slate-700 text-xs text-slate-200 leading-relaxed flex items-start gap-2.5">
            <TrendingUp className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
            <div>
              <strong>Rekomendasi Simulasi:</strong> Dengan menambah pembayaran ekstra sebesar{' '}
              <span className="font-extrabold text-white">{formatterIDR.format(simExtraMonthly)}</span>/bulan
              {simLumpSum > 0 && <span> serta setoran awal <span className="font-extrabold text-white">{formatterIDR.format(simLumpSum)}</span></span>}, Anda akan melunasi utang{' '}
              <span className="font-extrabold text-emerald-300">{simResult.monthsSaved} bulan lebih cepat</span> dan menghemat{' '}
              <span className="font-extrabold text-amber-300">{formatterIDR.format(simResult.interestSaved)}</span> uang Anda dari biaya bunga!
            </div>
          </div>
        </div>

        <MiniSparklineStatsRow
          items={(() => {
            const activeDebtsList = allDebts.filter((d) => d.balance > 0);
            const totalActiveDebt = activeDebtsList.reduce((sum, d) => sum + d.balance, 0);
            const liquidCash = accounts
              .filter((a) => !isCreditAccount(a))
              .reduce((sum, a) => sum + Math.max(0, Number(a.currentBalance) || 0), 0);

            // 6-point debt reduction curve under accelerated simulation
            const balanceCurve = [0, 1, 2, 3, 4, 5].map((step) => {
              const progress = step / 5;
              const eased = Math.pow(progress, 1.15);
              return Math.max(0, Math.round(totalActiveDebt * (1 - eased)));
            });

            // 6-point cumulative interest savings trajectory
            const savingsCurve = [0, 1, 2, 3, 4, 5].map((step) => {
              const progress = step / 5;
              return Math.round(simResult.interestSaved * Math.pow(progress, 0.85));
            });

            // 6-point liquid reserve buffer trend factoring lump sum & monthly savings
            const startBuf = Math.max(0, liquidCash - simLumpSum);
            const bufferCurve = [0, 1, 2, 3, 4, 5].map((step) =>
              Math.max(0, Math.round(startBuf + step * Math.max(0, simExtraMonthly * 0.25)))
            );

            const interestSavePct =
              simResult.baseTotalInterest > 0
                ? Math.round((simResult.interestSaved / simResult.baseTotalInterest) * 100)
                : 0;
            const cashCoveragePct =
              totalActiveDebt > 0 ? Math.min(999, Math.round((liquidCash / totalActiveDebt) * 100)) : 100;

            return [
              {
                label: 'Tren Sisa Utang',
                value: formatterIDR.format(totalActiveDebt),
                deltaLabel: `${simResult.accMonths} bln`,
                tone: 'amber' as const,
                series: balanceCurve,
              },
              {
                label: 'Akumulasi Hemat Bunga',
                value: formatterIDR.format(simResult.interestSaved),
                deltaLabel: interestSavePct > 0 ? `-${interestSavePct}%` : '0%',
                tone: 'emerald' as const,
                series: savingsCurve,
              },
              {
                label: 'Cakupan Kas Likuid',
                value: formatterIDR.format(liquidCash),
                deltaLabel: `${cashCoveragePct}%`,
                tone: 'blue' as const,
                series: bufferCurve,
              },
            ];
          })()}
        />

        <BackupDetailsDrawer
          accent="amber"
          title="Rincian Data Cadangan"
          summaryBadge={`${allDebts.filter((d) => d.balance > 0).length} Utang Aktif`}
          metrics={(() => {
            const liquidCash = accounts
              .filter((a) => !isCreditAccount(a))
              .reduce((sum, a) => sum + Math.max(0, Number(a.currentBalance) || 0), 0);
            const activeDebtsList = allDebts.filter((d) => d.balance > 0);
            const totalActiveDebt = activeDebtsList.reduce((sum, d) => sum + d.balance, 0);
            const bufferAfterLumpSum = Math.max(0, liquidCash - simLumpSum);
            return [
              {
                label: 'Cadangan Kas Likuid',
                value: formatterIDR.format(liquidCash),
                hint: `${accounts.filter((a) => !isCreditAccount(a)).length} rekening non-kredit`,
              },
              {
                label: 'Sisa Cadangan Pasca Lump-Sum',
                value: formatterIDR.format(bufferAfterLumpSum),
                hint:
                  simLumpSum > 0
                    ? `Setelah alokasi ${formatterIDR.format(simLumpSum)}`
                    : 'Belum ada alokasi lump-sum',
              },
              {
                label: 'Total Saldo Utang Tercakup',
                value: formatterIDR.format(totalActiveDebt),
                hint: `${activeDebtsList.length} kewajiban · hemat ${formatterIDR.format(simResult.interestSaved)}`,
              },
            ];
          })()}
          footerNote="Pastikan sisa cadangan kas likuid tetap mencukupi kebutuhan dana darurat sebelum mengeksekusi pembayaran lump-sum."
        />

        {(() => {
          const liquidCash = accounts
            .filter((a) => !isCreditAccount(a))
            .reduce((sum, a) => sum + Math.max(0, Number(a.currentBalance) || 0), 0);
          const activeDebtsList = allDebts
            .filter((d) => d.balance > 0)
            .sort((a, b) => b.balance - a.balance);
          const totalActiveDebt = activeDebtsList.reduce((sum, d) => sum + d.balance, 0);
          const monthsSaved = Math.max(0, simResult.baseMonths - simResult.accMonths);

          return (
            <FinancialSummaryModalButton
              accent="amber"
              buttonLabel="Buka Ringkasan Data Finansial Utang"
              buttonBadge={`${activeDebtsList.length} Utang · Hemat ${monthsSaved} bln`}
              modalTitle="Ringkasan Finansial & Simulasi Pelunasan Utang"
              modalSubtitle="Perbandingan saldo kewajiban aktif, estimasi penghematan bunga, serta kecukupan kas likuid."
              highlights={[
                {
                  label: 'Total Sisa Utang Aktif',
                  value: formatterIDR.format(totalActiveDebt),
                  note: `${activeDebtsList.length} fasilitas kewajiban berjalan`,
                  tone: 'amber',
                },
                {
                  label: 'Estimasi Penghematan Bunga',
                  value: formatterIDR.format(simResult.interestSaved),
                  note: `Dari total bunga dasar ${formatterIDR.format(simResult.baseTotalInterest)}`,
                  tone: 'emerald',
                },
                {
                  label: 'Estimasi Waktu Lunas',
                  value: `${simResult.accMonths} bulan`,
                  note:
                    monthsSaved > 0
                      ? `Lebih cepat ${monthsSaved} bulan dibanding jadwal standar (${simResult.baseMonths} bln)`
                      : `Sesuai jadwal standar ${simResult.baseMonths} bulan`,
                  tone: 'blue',
                },
                {
                  label: 'Cadangan Kas Likuid',
                  value: formatterIDR.format(liquidCash),
                  note:
                    simLumpSum > 0
                      ? `Sisa pasca lump-sum: ${formatterIDR.format(Math.max(0, liquidCash - simLumpSum))}`
                      : `Extra bulanan simulasi: ${formatterIDR.format(simExtraMonthly)}`,
                  tone: liquidCash >= simLumpSum ? 'emerald' : 'rose',
                },
              ]}
              breakdownTitle="Daftar Utang Aktif Terbesar"
              breakdownRows={activeDebtsList.slice(0, 6).map((d) => ({
                label: d.name,
                value: formatterIDR.format(d.balance),
                meta: `Bunga ${Number(d.interestRate || 0).toFixed(1)}% p.a. · Cicilan min ${formatterIDR.format(Number(d.minPayment) || 0)}`,
              }))}
              footerNote="Simulasi bersifat indikatif berdasarkan saldo pokok, suku bunga, dan skenario ekstra pembayaran aktif."
            />
          );
        })()}
      </SpringGlowCard>
      )}

      {/* Custom confirmation modal */}
      {confirmModal && confirmModal.isOpen && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/60 transition-opacity" onClick={() => setConfirmModal(null)} />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-sm w-full overflow-hidden relative z-10 p-6 space-y-4 animate-slide-in">
            <div className="flex items-center gap-3 text-rose-700">
              <div className="p-2 bg-rose-50 rounded-lg">
                <AlertCircle className="h-5 w-5 text-rose-700" />
              </div>
              <h4 className="font-bold text-slate-900 text-xs uppercase">{confirmModal.title}</h4>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              {confirmModal.message}
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmModal.onConfirm();
                  setConfirmModal(null);
                }}
                className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Custom alert modal */}
      {alertModal && alertModal.isOpen && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/60 transition-opacity" onClick={() => setAlertModal(null)} />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-sm w-full overflow-hidden relative z-10 p-6 space-y-4 animate-slide-in">
            <div className="flex items-center gap-3 text-blue-700">
              <div className="p-2 bg-blue-50 rounded-lg">
                <Info className="h-5 w-5 text-blue-700" />
              </div>
              <h4 className="font-bold text-slate-900 text-xs uppercase">{alertModal.title}</h4>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              {alertModal.message}
            </p>
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAlertModal(null)}
                className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Debt / KPR balance & payment split reconciliation modal */}
      {onReconcileDebt && (
        <DebtReconciliationModal
          debt={reconcilingDebt}
          transactions={transactions}
          kprCoaMapping={kprCoaMapping}
          onClose={() => setReconcilingDebt(null)}
          onSubmit={onReconcileDebt}
        />
      )}
      </Suspense>
    </div>
  );
};
