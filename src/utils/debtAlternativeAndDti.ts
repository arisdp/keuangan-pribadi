import { Debt, Transaction } from '../types';
import {
  AccelerationDebtInput,
  DebtPayoffStrategy,
  formatDurationMonths,
  formatProjectedMonthLabel,
} from './debtAcceleration';
import { normalizeAbsAmount, parseLocalDate } from './accountingEngine';

const MAX_SIM_MONTHS = 600;

export interface AlternativeStrategyParams {
  strategy: DebtPayoffStrategy;
  enableExtraMonthly: boolean;
  extraMonthlyPayment: number;
  enableLumpSum: boolean;
  lumpSumAmount: number;
  lumpSumMonth: number; // 1-indexed month when windfall is applied (1 = immediately)
  enableAnnualStepUp: boolean;
  annualStepUpAmount: number; // additional monthly payment added every 12 months
}

export interface StrategyScenarioMetrics {
  label: string;
  strategy: DebtPayoffStrategy | 'baseline';
  totalInterest: number;
  interestSavedVsMinimum: number;
  monthsToPayoff: number;
  monthsSavedVsMinimum: number;
  payoffDateLabel: string;
  totalPrincipalAndInterestPaid: number;
  capped: boolean;
  monthlyBalances: number[];
  monthlyCumulativeInterest: number[];
  monthlyActiveMinObligations: number[];
  immediateWindfallPaidOffIds: string[];
}

export interface AlternativeComparisonChartPoint {
  monthIndex: number;
  monthLabel: string;
  minimumCumulativeInterest: number;
  currentPlanCumulativeInterest: number;
  alternativeCumulativeInterest: number;
  currentPlanInterestSaved: number;
  alternativeInterestSaved: number;
  extraSavingsOverCurrent: number;
}

export interface AlternativeComparisonBarItem {
  id: 'minimum' | 'current' | 'alternative';
  label: string;
  shortLabel: string;
  totalInterest: number;
  interestSavedVsMinimum: number;
  monthsToPayoff: number;
  payoffDateLabel: string;
}

export interface AlternativeStrategyComparisonResult {
  hasActiveDebts: boolean;
  activeDebtCount: number;
  totalStartingBalance: number;
  totalMinPayment: number;
  minimumBaseline: StrategyScenarioMetrics;
  currentPlan: StrategyScenarioMetrics;
  alternativePlan: StrategyScenarioMetrics;
  additionalInterestSavedVsCurrent: number; // positive = alternative saves more interest than current plan
  additionalMonthsSavedVsCurrent: number; // positive = alternative finishes faster than current plan
  barComparison: AlternativeComparisonBarItem[];
  timelineComparison: AlternativeComparisonChartPoint[];
  effectiveExtraMonthly: number;
  effectiveLumpSum: number;
  effectiveLumpSumMonth: number;
  effectiveAnnualStepUp: number;
  formattedMonthsFasterVsCurrent: string;
}

interface InternalDebtState {
  id: string;
  name: string;
  balance: number;
  interestRate: number;
  monthlyRate: number;
  minPayment: number;
}

function runFlexibleDebtSchedule(params: {
  debts: AccelerationDebtInput[];
  label: string;
  strategy: DebtPayoffStrategy | 'baseline';
  extraMonthlyPayment: number;
  lumpSumAmount: number;
  lumpSumMonth: number;
  annualStepUpAmount: number;
  referenceDate: Date;
}): StrategyScenarioMetrics {
  const {
    debts,
    label,
    strategy,
    extraMonthlyPayment,
    lumpSumAmount,
    lumpSumMonth,
    annualStepUpAmount,
    referenceDate,
  } = params;

  const active = debts
    .filter((d) => (Number(d.balance) || 0) > 0)
    .map<InternalDebtState>((d) => {
      const bal = Math.max(0, Number(d.balance) || 0);
      const rate = Math.max(0, Number(d.interestRate) || 0);
      const monthlyRate = rate / 100 / 12;
      const minPay = Math.max(0, Number(d.minPayment) || 0);
      const baseMin = minPay > 0 ? minPay : Math.max(50_000, Math.round(bal * 0.05));
      const firstMonthInterest = bal * monthlyRate;
      const effectiveMin =
        firstMonthInterest > 0 && baseMin <= firstMonthInterest
          ? Math.ceil(firstMonthInterest) + Math.max(10_000, Math.round(bal * 0.001))
          : baseMin;
      return {
        id: d.id,
        name: d.name,
        balance: bal,
        interestRate: rate,
        monthlyRate,
        minPayment: effectiveMin,
      };
    });

  const totalStarting = active.reduce((sum, d) => sum + d.balance, 0);
  if (active.length === 0 || totalStarting <= 0) {
    return {
      label,
      strategy,
      totalInterest: 0,
      interestSavedVsMinimum: 0,
      monthsToPayoff: 0,
      monthsSavedVsMinimum: 0,
      payoffDateLabel: formatProjectedMonthLabel(0, referenceDate),
      totalPrincipalAndInterestPaid: 0,
      capped: false,
      monthlyBalances: [0],
      monthlyCumulativeInterest: [0],
      monthlyActiveMinObligations: [0],
      immediateWindfallPaidOffIds: [],
    };
  }

  const baseMinBudget = active.reduce((sum, d) => sum + d.minPayment, 0);
  const safeExtra = strategy === 'baseline' ? 0 : Math.max(0, extraMonthlyPayment);
  const safeLump = strategy === 'baseline' ? 0 : Math.max(0, lumpSumAmount);
  const safeLumpMonth = Math.max(1, Math.min(120, Math.round(lumpSumMonth || 1)));
  const safeStepUp = strategy === 'baseline' ? 0 : Math.max(0, annualStepUpAmount);

  const sortPriority = (items: InternalDebtState[]): InternalDebtState[] => {
    const alive = items.filter((d) => d.balance > 0.01);
    if (strategy === 'snowball') {
      return alive.sort((a, b) => a.balance - b.balance || b.interestRate - a.interestRate);
    }
    return alive.sort((a, b) => b.interestRate - a.interestRate || a.balance - b.balance);
  };

  let totalInterest = 0;
  let totalPaid = 0;
  let month = 0;
  let capped = false;
  let lumpSumApplied = false;

  const monthlyBalances: number[] = [Math.round(totalStarting)];
  const monthlyCumulativeInterest: number[] = [0];
  const monthlyActiveMinObligations: number[] = [Math.round(baseMinBudget)];
  const immediateWindfallPaidOffIds: string[] = [];

  // If lump sum is applied immediately (month 1), reduce priority principal before month 1 interest accrues
  if (safeLump > 0 && safeLumpMonth === 1) {
    let remainingWindfall = safeLump;
    const targets = sortPriority(active);
    for (const target of targets) {
      if (remainingWindfall <= 0.01) break;
      const applied = Math.min(target.balance, remainingWindfall);
      target.balance = Math.max(0, target.balance - applied);
      if (target.balance <= 0.01) {
        target.balance = 0;
        immediateWindfallPaidOffIds.push(target.id);
      }
      remainingWindfall -= applied;
      totalPaid += applied;
    }
    lumpSumApplied = true;
    // If immediate Month-1 windfall cleared 100% of active debt, push Month-1 zero point
    // so DTI projections and timeline charts reflect Rp 0 obligation immediately.
    if (active.every((d) => d.balance <= 0.01)) {
      monthlyBalances.push(0);
      monthlyCumulativeInterest.push(0);
      monthlyActiveMinObligations.push(0);
    }
  }

  while (month < MAX_SIM_MONTHS) {
    const alive = active.filter((d) => d.balance > 0.01);
    if (alive.length === 0) break;

    month += 1;

    // Apply delayed lump-sum windfall right at the start of its scheduled month before interest accrues
    if (safeLump > 0 && !lumpSumApplied && month === safeLumpMonth) {
      let remainingWindfall = safeLump;
      const targets = sortPriority(active);
      for (const target of targets) {
        if (remainingWindfall <= 0.01) break;
        const applied = Math.min(target.balance, remainingWindfall);
        target.balance = Math.max(0, target.balance - applied);
        if (target.balance <= 0.01) target.balance = 0;
        remainingWindfall -= applied;
        totalPaid += applied;
      }
      lumpSumApplied = true;
    }

    const stillAliveAfterWindfall = active.filter((d) => d.balance > 0.01);
    if (stillAliveAfterWindfall.length === 0) {
      monthlyBalances.push(0);
      monthlyCumulativeInterest.push(Math.round(totalInterest));
      monthlyActiveMinObligations.push(0);
      break;
    }

    // Step 1: Accrue monthly interest
    for (const d of stillAliveAfterWindfall) {
      const interest = d.balance * d.monthlyRate;
      d.balance += interest;
      totalInterest += interest;
    }

    // Step 2: Pay minimum payments across all active debts
    let paidThisMonth = 0;
    for (const d of stillAliveAfterWindfall) {
      const pay = Math.min(d.balance, d.minPayment);
      d.balance = Math.max(0, d.balance - pay);
      if (d.balance <= 0.01) d.balance = 0;
      paidThisMonth += pay;
      totalPaid += pay;
    }

    // Step 3: Allocate extra monthly payment + rolled-over freed minimums + annual step-up
    if (strategy !== 'baseline') {
      const completedYears = Math.floor((month - 1) / 12);
      const steppedExtra = safeExtra + completedYears * safeStepUp;
      const monthBudget = baseMinBudget + steppedExtra;
      let surplus = Math.max(0, monthBudget - paidThisMonth);

      if (surplus > 0.01) {
        const targets = sortPriority(active);
        for (const target of targets) {
          if (surplus <= 0.01) break;
          const extraPay = Math.min(target.balance, surplus);
          target.balance = Math.max(0, target.balance - extraPay);
          if (target.balance <= 0.01) target.balance = 0;
          surplus -= extraPay;
          totalPaid += extraPay;
        }
      }
    }

    const remainingTotal = active.reduce((sum, d) => sum + d.balance, 0);
    const remainingActiveMin = active
      .filter((d) => d.balance > 0.01)
      .reduce((sum, d) => sum + d.minPayment, 0);
    monthlyBalances.push(Math.round(remainingTotal));
    monthlyCumulativeInterest.push(Math.round(totalInterest));
    monthlyActiveMinObligations.push(Math.round(remainingActiveMin));

    if (remainingTotal <= 0.01) break;
    if (month === MAX_SIM_MONTHS && remainingTotal > 0.01) {
      capped = true;
    }
  }

  return {
    label,
    strategy,
    totalInterest: Math.round(totalInterest),
    interestSavedVsMinimum: 0,
    monthsToPayoff: month,
    monthsSavedVsMinimum: 0,
    payoffDateLabel: formatProjectedMonthLabel(month, referenceDate),
    totalPrincipalAndInterestPaid: Math.round(totalPaid),
    capped,
    monthlyBalances,
    monthlyCumulativeInterest,
    monthlyActiveMinObligations,
    immediateWindfallPaidOffIds,
  };
}

/**
 * Compares the minimum-only baseline, the user's current payoff plan (active strategy + extra payment),
 * and a toggleable alternative strategy with varying extra monthly payments, lump-sum windfalls,
 * and optional annual step-ups.
 */
export function simulateAlternativeStrategyComparison(params: {
  debts: AccelerationDebtInput[];
  currentStrategy: DebtPayoffStrategy;
  currentExtraMonthly: number;
  alternative: AlternativeStrategyParams;
  referenceDate?: Date;
}): AlternativeStrategyComparisonResult {
  const {
    debts = [],
    currentStrategy,
    currentExtraMonthly,
    alternative,
    referenceDate = new Date(),
  } = params;

  const activeDebts = debts.filter((d) => d && (Number(d.balance) || 0) > 0);
  const totalStartingBalance = Math.round(
    activeDebts.reduce((sum, d) => sum + Math.max(0, Number(d.balance) || 0), 0)
  );
  const totalMinPayment = Math.round(
    activeDebts.reduce((sum, d) => {
      const bal = Math.max(0, Number(d.balance) || 0);
      const minPay = Math.max(0, Number(d.minPayment) || 0);
      return sum + (minPay > 0 ? minPay : Math.max(50_000, Math.round(bal * 0.05)));
    }, 0)
  );

  const effectiveExtraMonthly = alternative.enableExtraMonthly
    ? Math.max(0, Math.round(alternative.extraMonthlyPayment || 0))
    : 0;
  const effectiveLumpSum = alternative.enableLumpSum
    ? Math.max(0, Math.round(alternative.lumpSumAmount || 0))
    : 0;
  const effectiveLumpSumMonth = Math.max(1, Math.min(120, Math.round(alternative.lumpSumMonth || 1)));
  const effectiveAnnualStepUp = alternative.enableAnnualStepUp
    ? Math.max(0, Math.round(alternative.annualStepUpAmount || 0))
    : 0;

  const minimumRaw = runFlexibleDebtSchedule({
    debts: activeDebts,
    label: 'Minimum Saja',
    strategy: 'baseline',
    extraMonthlyPayment: 0,
    lumpSumAmount: 0,
    lumpSumMonth: 1,
    annualStepUpAmount: 0,
    referenceDate,
  });

  const currentRaw = runFlexibleDebtSchedule({
    debts: activeDebts,
    label: 'Rencana Saat Ini',
    strategy: currentStrategy,
    extraMonthlyPayment: Math.max(0, Math.round(currentExtraMonthly || 0)),
    lumpSumAmount: 0,
    lumpSumMonth: 1,
    annualStepUpAmount: 0,
    referenceDate,
  });

  const alternativeRaw = runFlexibleDebtSchedule({
    debts: activeDebts,
    label: 'Strategi Alternatif',
    strategy: alternative.strategy,
    extraMonthlyPayment: effectiveExtraMonthly,
    lumpSumAmount: effectiveLumpSum,
    lumpSumMonth: effectiveLumpSumMonth,
    annualStepUpAmount: effectiveAnnualStepUp,
    referenceDate,
  });

  const minimumBaseline: StrategyScenarioMetrics = {
    ...minimumRaw,
    interestSavedVsMinimum: 0,
    monthsSavedVsMinimum: 0,
  };

  const currentPlan: StrategyScenarioMetrics = {
    ...currentRaw,
    interestSavedVsMinimum: Math.max(0, minimumBaseline.totalInterest - currentRaw.totalInterest),
    monthsSavedVsMinimum: Math.max(0, minimumBaseline.monthsToPayoff - currentRaw.monthsToPayoff),
  };

  const alternativePlan: StrategyScenarioMetrics = {
    ...alternativeRaw,
    interestSavedVsMinimum: Math.max(
      0,
      minimumBaseline.totalInterest - alternativeRaw.totalInterest
    ),
    monthsSavedVsMinimum: Math.max(
      0,
      minimumBaseline.monthsToPayoff - alternativeRaw.monthsToPayoff
    ),
  };

  const additionalInterestSavedVsCurrent =
    currentPlan.totalInterest - alternativePlan.totalInterest;
  const additionalMonthsSavedVsCurrent =
    currentPlan.monthsToPayoff - alternativePlan.monthsToPayoff;

  const barComparison: AlternativeComparisonBarItem[] = [
    {
      id: 'minimum',
      label: 'Minimum Saja (Baseline)',
      shortLabel: 'Minimum',
      totalInterest: minimumBaseline.totalInterest,
      interestSavedVsMinimum: 0,
      monthsToPayoff: minimumBaseline.monthsToPayoff,
      payoffDateLabel: minimumBaseline.payoffDateLabel,
    },
    {
      id: 'current',
      label: `Rencana Saat Ini (${currentStrategy === 'avalanche' ? 'Avalanche' : 'Snowball'})`,
      shortLabel: 'Rencana Kini',
      totalInterest: currentPlan.totalInterest,
      interestSavedVsMinimum: currentPlan.interestSavedVsMinimum,
      monthsToPayoff: currentPlan.monthsToPayoff,
      payoffDateLabel: currentPlan.payoffDateLabel,
    },
    {
      id: 'alternative',
      label: `Strategi Alternatif (${alternative.strategy === 'avalanche' ? 'Avalanche' : 'Snowball'})`,
      shortLabel: 'Alternatif',
      totalInterest: alternativePlan.totalInterest,
      interestSavedVsMinimum: alternativePlan.interestSavedVsMinimum,
      monthsToPayoff: alternativePlan.monthsToPayoff,
      payoffDateLabel: alternativePlan.payoffDateLabel,
    },
  ];

  // Sample cumulative interest saved timeline cleanly up to max payoff horizon
  const maxMonths = Math.max(
    minimumBaseline.monthsToPayoff,
    currentPlan.monthsToPayoff,
    alternativePlan.monthsToPayoff
  );
  const timelineComparison: AlternativeComparisonChartPoint[] = [];

  if (maxMonths === 0) {
    timelineComparison.push({
      monthIndex: 0,
      monthLabel: 'Saat Ini',
      minimumCumulativeInterest: 0,
      currentPlanCumulativeInterest: 0,
      alternativeCumulativeInterest: 0,
      currentPlanInterestSaved: 0,
      alternativeInterestSaved: 0,
      extraSavingsOverCurrent: 0,
    });
  } else {
    const maxPoints = 32;
    const step = maxMonths <= maxPoints ? 1 : Math.ceil(maxMonths / maxPoints);
    const indices = new Set<number>([0]);
    for (let m = 0; m <= maxMonths; m += step) {
      indices.add(m);
    }
    indices.add(currentPlan.monthsToPayoff);
    indices.add(alternativePlan.monthsToPayoff);
    if (effectiveLumpSum > 0 && effectiveLumpSumMonth <= maxMonths) {
      indices.add(effectiveLumpSumMonth);
    }
    indices.add(maxMonths);

    Array.from(indices)
      .sort((a, b) => a - b)
      .forEach((m) => {
        const minCum =
          m < minimumBaseline.monthlyCumulativeInterest.length
            ? minimumBaseline.monthlyCumulativeInterest[m]
            : minimumBaseline.totalInterest;
        const curCum =
          m < currentPlan.monthlyCumulativeInterest.length
            ? currentPlan.monthlyCumulativeInterest[m]
            : currentPlan.totalInterest;
        const altCum =
          m < alternativePlan.monthlyCumulativeInterest.length
            ? alternativePlan.monthlyCumulativeInterest[m]
            : alternativePlan.totalInterest;

        const curSaved = Math.max(0, minCum - curCum);
        const altSaved = Math.max(0, minCum - altCum);

        timelineComparison.push({
          monthIndex: m,
          monthLabel: m === 0 ? 'Saat Ini' : formatProjectedMonthLabel(m, referenceDate),
          minimumCumulativeInterest: minCum,
          currentPlanCumulativeInterest: curCum,
          alternativeCumulativeInterest: altCum,
          currentPlanInterestSaved: curSaved,
          alternativeInterestSaved: altSaved,
          extraSavingsOverCurrent: curCum - altCum,
        });
      });
  }

  return {
    hasActiveDebts: activeDebts.length > 0,
    activeDebtCount: activeDebts.length,
    totalStartingBalance,
    totalMinPayment,
    minimumBaseline,
    currentPlan,
    alternativePlan,
    additionalInterestSavedVsCurrent,
    additionalMonthsSavedVsCurrent,
    barComparison,
    timelineComparison,
    effectiveExtraMonthly,
    effectiveLumpSum,
    effectiveLumpSumMonth,
    effectiveAnnualStepUp,
    formattedMonthsFasterVsCurrent:
      additionalMonthsSavedVsCurrent > 0
        ? `${formatDurationMonths(additionalMonthsSavedVsCurrent)} lebih cepat`
        : additionalMonthsSavedVsCurrent < 0
        ? `${formatDurationMonths(Math.abs(additionalMonthsSavedVsCurrent))} lebih lama`
        : 'Durasi sama',
  };
}

// ============================================================================
// DEBT-TO-INCOME (DTI) IMPACT GAUGE ENGINE
// ============================================================================

export type DtiHealthTier =
  | 'debt-free'
  | 'very-healthy'
  | 'healthy'
  | 'warning'
  | 'danger'
  | 'no-income';

export interface DtiDebtContribution {
  id: string;
  name: string;
  category: string;
  balance: number;
  minPayment: number;
  dtiPoints: number; // percentage points of monthly income consumed by this debt
  interestRate: number;
}

export interface DebtToIncomeImpactSummary {
  effectiveMonthlyIncome: number;
  hasIncome: boolean;
  totalMonthlyDebtObligations: number;
  currentDtiRatio: number; // 0..100+
  simulatedDtiRatio: number; // DTI after excluding user-selected "paid-off" preview debts
  simulatedDtiDropPoints: number; // positive = improvement from simulated payoff
  simulatedMonthlyCashFreed: number;
  healthyThresholdPct: number;
  healthyMaxInstallment: number;
  remainingHealthyRoom: number;
  excessOverHealthy: number;
  tier: DtiHealthTier;
  tierLabel: string;
  simulatedTier: DtiHealthTier;
  simulatedTierLabel: string;
  // Automatic historical & transaction-driven health improvement indicators
  paidOffDebtCount: number;
  freedMonthlyFromPaidOffDebts: number;
  estimatedPreviousDtiBeforePayoffs: number;
  historicalDtiImprovementPoints: number; // positive = DTI dropped because debts were paid off
  recentNewDebtCount: number;
  recentNewDebtAmount: number;
  recentDebtPaymentTotal: number;
  // Next payoff milestone DTI impact
  nextTargetDebtName: string | null;
  nextTargetMonthlyRelief: number;
  projectedDtiAfterNextPayoff: number;
  nextPayoffDtiDropPoints: number;
  // Breakdown per active debt
  debtContributions: DtiDebtContribution[];
}

export function classifyDtiTier(
  dtiRatio: number,
  hasIncome: boolean,
  totalMonthlyDebtObligations: number
): { tier: DtiHealthTier; label: string } {
  if (totalMonthlyDebtObligations <= 0) {
    return { tier: 'debt-free', label: 'Bebas Beban Cicilan' };
  }
  if (!hasIncome) {
    return { tier: 'no-income', label: 'Pendapatan Belum Tercatat' };
  }
  if (dtiRatio > 40) {
    return { tier: 'danger', label: 'Kritis (> 40%)' };
  }
  if (dtiRatio > 30) {
    return { tier: 'warning', label: 'Waspada (30–40%)' };
  }
  if (dtiRatio > 20) {
    return { tier: 'healthy', label: 'Sehat Terkendali (20–30%)' };
  }
  return { tier: 'very-healthy', label: 'Sangat Sehat (≤ 20%)' };
}

/**
 * Calculates live Debt-to-Income (DTI) ratio, tracks health improvement as debts
 * are paid off or new debt transactions are added, and projects DTI impact after
 * paying off selected or next-priority debts.
 */
export function computeDebtToIncomeImpact(params: {
  allDebts: Array<Debt & { isAccount?: boolean }>;
  transactions: Transaction[];
  effectiveMonthlyIncome: number;
  nextTargetDebtId?: string | null;
  simulatedPaidOffIds?: string[];
  referenceDate?: Date;
}): DebtToIncomeImpactSummary {
  const {
    allDebts = [],
    transactions = [],
    effectiveMonthlyIncome,
    nextTargetDebtId = null,
    simulatedPaidOffIds = [],
    referenceDate = new Date(),
  } = params;

  const safeIncome = Math.max(0, Number(effectiveMonthlyIncome) || 0);
  const hasIncome = safeIncome > 0;
  const healthyThresholdPct = 30;
  const healthyMaxInstallment = Math.round(safeIncome * (healthyThresholdPct / 100));

  const activeDebts = allDebts.filter((d) => normalizeAbsAmount(d.balance) > 0);
  const paidOffDebts = allDebts.filter((d) => normalizeAbsAmount(d.balance) <= 0);

  const debtContributions: DtiDebtContribution[] = activeDebts
    .map((d) => {
      const minPay = normalizeAbsAmount(d.minPayment);
      const dtiPoints = hasIncome ? Number(((minPay / safeIncome) * 100).toFixed(1)) : 0;
      return {
        id: d.id,
        name: d.name,
        category: d.category || 'Pinjaman',
        balance: normalizeAbsAmount(d.balance),
        minPayment: minPay,
        dtiPoints,
        interestRate: Math.max(0, Number(d.interestRate) || 0),
      };
    })
    .sort((a, b) => b.minPayment - a.minPayment || b.interestRate - a.interestRate);

  const totalMonthlyDebtObligations = Math.round(
    debtContributions.reduce((sum, item) => sum + item.minPayment, 0)
  );

  const currentDtiRatio = hasIncome
    ? Number(((totalMonthlyDebtObligations / safeIncome) * 100).toFixed(1))
    : totalMonthlyDebtObligations > 0
    ? 100
    : 0;

  // Simulated payoff preview (if user toggles active debts as paid off on the gauge)
  const simSet = new Set(simulatedPaidOffIds);
  const simulatedMonthlyCashFreed = Math.round(
    debtContributions
      .filter((d) => simSet.has(d.id))
      .reduce((sum, d) => sum + d.minPayment, 0)
  );
  const simulatedRemainingObligations = Math.max(
    0,
    totalMonthlyDebtObligations - simulatedMonthlyCashFreed
  );
  const simulatedDtiRatio = hasIncome
    ? Number(((simulatedRemainingObligations / safeIncome) * 100).toFixed(1))
    : simulatedRemainingObligations > 0
    ? 100
    : 0;
  const simulatedDtiDropPoints = Number(
    Math.max(0, currentDtiRatio - simulatedDtiRatio).toFixed(1)
  );

  const currentTierInfo = classifyDtiTier(
    currentDtiRatio,
    hasIncome,
    totalMonthlyDebtObligations
  );
  const simulatedTierInfo = classifyDtiTier(
    simulatedDtiRatio,
    hasIncome,
    simulatedRemainingObligations
  );

  // Detect recent debt payments & new debt additions (last 60 days)
  const cutoffMs = referenceDate.getTime() - 60 * 24 * 60 * 60 * 1000;
  let recentNewDebtCount = 0;
  let recentNewDebtAmount = 0;
  let recentDebtPaymentTotal = 0;

  // Track typical monthly payment per debt (minimum recurring installment, NEVER max lump-sum payoff!)
  const payAmountsByDebtId = new Map<string, number[]>();
  for (const tx of transactions) {
    if (!tx || !tx.date) continue;
    const parsed = parseLocalDate(tx.date);
    if (!parsed) continue;
    const txTime = parsed.getTime();
    if (Number.isNaN(txTime)) continue;

    if (tx.linkedDebtAction === 'pay' && tx.linkedDebtId) {
      const amt = normalizeAbsAmount(tx.amount);
      if (amt > 0) {
        const cleanId = tx.linkedDebtId.startsWith('acc-debt-')
          ? tx.linkedDebtId.slice('acc-debt-'.length)
          : tx.linkedDebtId;
        const arr = payAmountsByDebtId.get(cleanId) || [];
        arr.push(amt);
        payAmountsByDebtId.set(cleanId, arr);
        if (txTime >= cutoffMs) {
          recentDebtPaymentTotal += amt;
        }
      }
    } else if (tx.linkedDebtAction === 'create' && txTime >= cutoffMs) {
      recentNewDebtCount += 1;
      recentNewDebtAmount += normalizeAbsAmount(tx.amount);
    }
  }

  let freedMonthlyFromPaidOffDebts = 0;
  for (const paid of paidOffDebts) {
    const storedMin = normalizeAbsAmount(paid.minPayment);
    if (storedMin > 0) {
      freedMonthlyFromPaidOffDebts += storedMin;
    } else if (!paid.isAccount) {
      // Only infer from recurring installments (>= 2 payments -> median/smallest regular payment);
      // do not treat a single lump-sum payoff as a recurring monthly obligation.
      const history = payAmountsByDebtId.get(paid.id) || [];
      if (history.length >= 2) {
        const sorted = [...history].sort((a, b) => a - b);
        freedMonthlyFromPaidOffDebts += sorted[Math.floor(sorted.length / 2)];
      }
    }
  }
  freedMonthlyFromPaidOffDebts = Math.round(freedMonthlyFromPaidOffDebts);

  const estimatedPreviousDtiBeforePayoffs = hasIncome
    ? Number(
        (
          ((totalMonthlyDebtObligations + freedMonthlyFromPaidOffDebts) / safeIncome) *
          100
        ).toFixed(1)
      )
    : currentDtiRatio;

  const historicalDtiImprovementPoints = Number(
    Math.max(0, estimatedPreviousDtiBeforePayoffs - currentDtiRatio).toFixed(1)
  );

  // Next payoff milestone relief
  const nextTarget =
    (nextTargetDebtId
      ? debtContributions.find((d) => d.id === nextTargetDebtId)
      : null) ||
    debtContributions[0] ||
    null;

  const nextTargetMonthlyRelief = nextTarget ? nextTarget.minPayment : 0;
  const remainingAfterNext = Math.max(
    0,
    totalMonthlyDebtObligations - nextTargetMonthlyRelief
  );
  const projectedDtiAfterNextPayoff = hasIncome
    ? Number(((remainingAfterNext / safeIncome) * 100).toFixed(1))
    : remainingAfterNext > 0
    ? 100
    : 0;
  const nextPayoffDtiDropPoints = Number(
    Math.max(0, currentDtiRatio - projectedDtiAfterNextPayoff).toFixed(1)
  );

  return {
    effectiveMonthlyIncome: Math.round(safeIncome),
    hasIncome,
    totalMonthlyDebtObligations,
    currentDtiRatio,
    simulatedDtiRatio,
    simulatedDtiDropPoints,
    simulatedMonthlyCashFreed,
    healthyThresholdPct,
    healthyMaxInstallment,
    remainingHealthyRoom: Math.max(0, healthyMaxInstallment - totalMonthlyDebtObligations),
    excessOverHealthy: Math.max(0, totalMonthlyDebtObligations - healthyMaxInstallment),
    tier: currentTierInfo.tier,
    tierLabel: currentTierInfo.label,
    simulatedTier: simulatedTierInfo.tier,
    simulatedTierLabel: simulatedTierInfo.label,
    paidOffDebtCount: paidOffDebts.length,
    freedMonthlyFromPaidOffDebts,
    estimatedPreviousDtiBeforePayoffs,
    historicalDtiImprovementPoints,
    recentNewDebtCount,
    recentNewDebtAmount: Math.round(recentNewDebtAmount),
    recentDebtPaymentTotal: Math.round(recentDebtPaymentTotal),
    nextTargetDebtName: nextTarget ? nextTarget.name : null,
    nextTargetMonthlyRelief,
    projectedDtiAfterNextPayoff,
    nextPayoffDtiDropPoints,
    debtContributions,
  };
}

export interface SimulatorDtiProjection {
  strategyLabel: string;
  hasIncome: boolean;
  currentDtiRatio: number;
  projectedDtiMonth1: number;
  projectedDtiMonth6: number;
  projectedDtiMonth12: number;
  dtiDropByMonth6: number;
  dtiDropByMonth12: number;
  monthlyCashFreedMonth6: number;
  monthlyCashFreedMonth12: number;
  monthsToHealthyDti: number | null;
  monthsToHealthyDtiCurrentPlan: number | null;
  monthsFasterToHealthyDti: number;
  immediateWindfallPaidOffIds: string[];
  projectedTierMonth12: DtiHealthTier;
  projectedTierLabelMonth12: string;
  extraMonthlyAmount: number;
  lumpSumAmount: number;
  lumpSumMonth: number;
}

function getObligationAtMonth(series: number[], monthIndex: number): number {
  if (!series || series.length === 0) return 0;
  if (monthIndex < series.length) return series[monthIndex];
  return series[series.length - 1] ?? 0;
}

function findMonthsUntilHealthy(
  series: number[],
  monthlyIncome: number,
  thresholdPct: number
): number | null {
  if (monthlyIncome <= 0 || !series || series.length === 0) return null;
  for (let m = 0; m < series.length; m += 1) {
    const ratio = (series[m] / monthlyIncome) * 100;
    if (ratio <= thresholdPct + 0.0001) {
      return m;
    }
  }
  return null;
}

/**
 * Links an Alternative Strategy Simulator comparison directly to projected DTI
 * milestones so the Debt-to-Income Impact Gauge reflects live payoff variables.
 */
export function computeSimulatorDtiProjection(params: {
  comparison: AlternativeStrategyComparisonResult;
  effectiveMonthlyIncome: number;
  healthyThresholdPct?: number;
}): SimulatorDtiProjection {
  const {
    comparison,
    effectiveMonthlyIncome,
    healthyThresholdPct = 30,
  } = params;

  const safeIncome = Math.max(0, Number(effectiveMonthlyIncome) || 0);
  const hasIncome = safeIncome > 0;
  const altSeries = comparison.alternativePlan.monthlyActiveMinObligations;
  const curSeries = comparison.currentPlan.monthlyActiveMinObligations;

  const startObligation = getObligationAtMonth(altSeries, 0);
  const month1Obligation = getObligationAtMonth(altSeries, 1);
  const month6Obligation = getObligationAtMonth(altSeries, 6);
  const month12Obligation = getObligationAtMonth(altSeries, 12);

  const toRatio = (obligation: number) =>
    hasIncome
      ? Number(((obligation / safeIncome) * 100).toFixed(1))
      : obligation > 0
      ? 100
      : 0;

  const currentDtiRatio = toRatio(startObligation);
  const projectedDtiMonth1 = toRatio(month1Obligation);
  const projectedDtiMonth6 = toRatio(month6Obligation);
  const projectedDtiMonth12 = toRatio(month12Obligation);

  const monthsToHealthyDti = findMonthsUntilHealthy(
    altSeries,
    safeIncome,
    healthyThresholdPct
  );
  const monthsToHealthyDtiCurrentPlan = findMonthsUntilHealthy(
    curSeries,
    safeIncome,
    healthyThresholdPct
  );
  const monthsFasterToHealthyDti =
    monthsToHealthyDti !== null && monthsToHealthyDtiCurrentPlan !== null
      ? Math.max(0, monthsToHealthyDtiCurrentPlan - monthsToHealthyDti)
      : 0;

  const tier12 = classifyDtiTier(
    projectedDtiMonth12,
    hasIncome,
    month12Obligation
  );

  return {
    strategyLabel: comparison.alternativePlan.label,
    hasIncome,
    currentDtiRatio,
    projectedDtiMonth1,
    projectedDtiMonth6,
    projectedDtiMonth12,
    dtiDropByMonth6: Number(
      Math.max(0, currentDtiRatio - projectedDtiMonth6).toFixed(1)
    ),
    dtiDropByMonth12: Number(
      Math.max(0, currentDtiRatio - projectedDtiMonth12).toFixed(1)
    ),
    monthlyCashFreedMonth6: Math.max(0, startObligation - month6Obligation),
    monthlyCashFreedMonth12: Math.max(0, startObligation - month12Obligation),
    monthsToHealthyDti,
    monthsToHealthyDtiCurrentPlan,
    monthsFasterToHealthyDti,
    immediateWindfallPaidOffIds: [
      ...comparison.alternativePlan.immediateWindfallPaidOffIds,
    ],
    projectedTierMonth12: tier12.tier,
    projectedTierLabelMonth12: tier12.label,
    extraMonthlyAmount: comparison.effectiveExtraMonthly,
    lumpSumAmount: comparison.effectiveLumpSum,
    lumpSumMonth: comparison.effectiveLumpSumMonth,
  };
}

