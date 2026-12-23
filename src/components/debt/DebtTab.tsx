import React, { useState, useMemo, useEffect, useRef, lazy, Suspense } from 'react';
import { Debt, Account, Transaction, KprPreset, KprCoaMappingConfig } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { AccountBrandBadge } from '../ui/FinanceIcons';
import { computeKprSchedule } from './KprAmortizationChart';
import { DebtReconciliationModal } from '../modals/DebtReconciliationModal';
import { SimulatorDtiProjection } from '../../utils/debtAlternativeAndDti';
import { DebtPaidRadialGauge } from './DebtPaidRadialGauge';
import { DebtKprCalculatorSection } from './DebtKprCalculatorSection';
import { DebtCreationFormCard, type DebtCreationBankLink } from './DebtCreationFormCard';
import { DebtWhatIfSimulatorCard } from './DebtWhatIfSimulatorCard';
import { DebtConfirmationModals } from './DebtConfirmationModals';

const LoanBalanceTrendChart = lazy(() =>
  import('./LoanBalanceTrendChart').then((m) => ({ default: m.LoanBalanceTrendChart }))
);
const DebtCategoryPieCard = lazy(() =>
  import('./DebtCategoryPieCard').then((m) => ({ default: m.DebtCategoryPieCard }))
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
} from '../../utils/debtAcceleration';
import {
  computeDebtCyclePaymentStatus,
  computeDebtPaidProgress,
  DebtPaidProgressSummary,
  evaluateSixMonthClearanceMilestone,
} from '../../utils/debtProgressAndMilestones';
import { showToast } from '../../utils/toast';
import { TablePaginationBar, computePaginationSlice } from '../ui/TablePaginationBar';
import {
  buildCreditAccountVirtualDebts,
  buildUnifiedDebts,
} from '../../utils/unifiedDebts';
import {
  DEFAULT_KPR_PRESETS,
  DEFAULT_KPR_COA_MAPPING,
  calculateKprClosingCosts,
  resolveEffectiveKprCoaMapping,
} from '../../utils/kprPresets';
import { toLoanProviderPresets } from '../../utils/loanProviderPresets';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  SerializableLoanProviderPreset,
} from '../../utils/masterReferenceCatalog';
import {
  DebtReconciliationPayload,
  isOperatingIncome,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  parseLocalDate,
  toLocalYYYYMMDD,
} from '../../utils/accountingEngine';
import {
  Calculator,
  ListOrdered,
  AlertCircle,
  Trash2,
  ShieldAlert,
  ArrowLeftRight,
  Calendar,
  Clock,
  Home,
  Wallet,
  CheckCircle2,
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

  const [kprDisbursementMode, setKprDisbursementMode] = useState<'direct_asset' | 'cash'>('direct_asset');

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

  type VirtualAccountDebt = ReturnType<typeof buildCreditAccountVirtualDebts>[number];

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

  const executeSaveNewDebt = (
    debtPayload: Omit<Debt, 'id'>,
    bankLink?: DebtCreationBankLink
  ) => {
    onAddDebt(debtPayload, bankLink);

    const linkedAcc = bankLink ? liquidAccounts.find((a) => a.id === bankLink.accountId) : null;
    const isDirect =
      bankLink?.disbursementMode === 'direct_asset' ||
      bankLink?.disbursementMode === 'direct_expense';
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

    showAlert(
      'Hutang Disimpan & Tersinkronisasi',
      `Hutang "${debtPayload.name}" dengan total kewajiban ${formatterIDR.format(debtPayload.balance)} dan cicilan ${formatterIDR.format(debtPayload.minPayment)}/bln telah ditambahkan ke daftar aktif, prioritas Snowball/Avalanche, Simulator What-If, dan Analisis AI.${bankActionText}`
    );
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
          ? ` Biaya akad (${formatterIDR.format(kprCalculation.closingCosts.totalClosingCosts)}) & DP ikut dicatat ke ${linkedAcc.name}.`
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
        <DebtKprCalculatorSection
          kprPresets={kprPresets}
          activeKprPreset={activeKprPreset}
          effectiveKprCoa={effectiveKprCoa}
          applyKprPreset={applyKprPreset}
          kprName={kprName}
          setKprName={setKprName}
          kprPropertyPrice={kprPropertyPrice}
          setKprPropertyPrice={setKprPropertyPrice}
          kprDownPayment={kprDownPayment}
          setKprDownPayment={setKprDownPayment}
          kprScheme={kprScheme}
          handleSelectKprScheme={handleSelectKprScheme}
          kprTenorYears={kprTenorYears}
          setKprTenorYears={setKprTenorYears}
          kprFixedRate={kprFixedRate}
          setKprFixedRate={setKprFixedRate}
          kprFixedYears={kprFixedYears}
          setKprFixedYears={setKprFixedYears}
          kprFloatingRate={kprFloatingRate}
          setKprFloatingRate={setKprFloatingRate}
          kprAnnualRate={kprAnnualRate}
          setKprAnnualRate={setKprAnnualRate}
          kprAnnuityMethod={kprAnnuityMethod}
          setKprAnnuityMethod={setKprAnnuityMethod}
          kprActualBankInstallment={kprActualBankInstallment}
          setKprActualBankInstallment={setKprActualBankInstallment}
          kprDueDay={kprDueDay}
          setKprDueDay={setKprDueDay}
          kprPurpose={kprPurpose}
          setKprPurpose={setKprPurpose}
          kprLinkBankEnabled={kprLinkBankEnabled}
          setKprLinkBankEnabled={setKprLinkBankEnabled}
          kprDisburseAccountId={kprDisburseAccountId}
          setKprDisburseAccountId={setKprDisburseAccountId}
          kprDisbursementMode={kprDisbursementMode}
          setKprDisbursementMode={setKprDisbursementMode}
          kprPostInitialFees={kprPostInitialFees}
          setKprPostInitialFees={setKprPostInitialFees}
          liquidAccounts={liquidAccounts}
          kprCalculation={kprCalculation}
          totalDebtBalance={totalDebtBalance}
          totalMinPayment={totalMinPayment}
          handleAddKprDebt={handleAddKprDebt}
          showKprAmortization={showKprAmortization}
          setShowKprAmortization={setShowKprAmortization}
          activeKprDebts={activeKprDebts}
          kprVisualSource={kprVisualSource}
          setKprVisualSource={setKprVisualSource}
          selectedSavedKprId={selectedSavedKprId}
          setSelectedSavedKprId={setSelectedSavedKprId}
          formatterIDR={formatterIDR}
          formatCompactIDR={formatCompactIDR}
        />
      )}

      {/* SECTION 2: MANAJEMEN HUTANG & PRIORITAS PELUNASAN (RINGKASAN & DAFTAR UTANG) */}
      {debtSubTab === 'overview' && (
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        {/* Column 1: Add New Debt Only (Isolated form state component) */}
        <DebtCreationFormCard
          effectiveLoanPresets={effectiveLoanPresets}
          effectiveDebtCategories={effectiveDebtCategories}
          liquidAccounts={liquidAccounts}
          totalDebtBalance={totalDebtBalance}
          formatterIDR={formatterIDR}
          onSaveNewDebt={executeSaveNewDebt}
          onAlert={showAlert}
          onNavigateToPayDebt={onNavigateToPayDebt}
        />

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
                            {d.isAccount && ((d as VirtualAccountDebt).overlimitAmount ?? 0) > 0 && (
                              <span className="text-xs font-bold text-rose-700 font-mono tabular-nums">
                                · Overlimit (Sisa Limit {formatterIDR.format((d as VirtualAccountDebt).remainingLimit ?? 0)})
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
                            ? (d as VirtualAccountDebt)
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
                                          {formatterIDR.format(creditAcc.availableLimit ?? 0)}
                                        </strong>
                                        {(creditAcc.creditLimit ?? 0) > 0
                                          ? ` dari ${formatterIDR.format(creditAcc.creditLimit ?? 0)}`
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
        <DebtWhatIfSimulatorCard
          allDebts={allDebts}
          accounts={accounts}
          strategy={strategy}
          selectedSimDebtId={selectedSimDebtId}
          onSelectSimDebtId={setSelectedSimDebtId}
          simExtraMonthly={simExtraMonthly}
          onChangeSimExtraMonthly={setSimExtraMonthly}
          simLumpSum={simLumpSum}
          onChangeSimLumpSum={setSimLumpSum}
          formatterIDR={formatterIDR}
        />
      )}

      {/* Custom confirmation and alert modals */}
      <DebtConfirmationModals
        confirmModal={confirmModal}
        alertModal={alertModal}
        onCloseConfirm={() => setConfirmModal(null)}
        onCloseAlert={() => setAlertModal(null)}
      />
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
