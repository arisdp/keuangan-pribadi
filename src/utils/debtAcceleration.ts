export type DebtPayoffStrategy = 'avalanche' | 'snowball';

export interface AccelerationDebtInput {
  id: string;
  name: string;
  balance: number;
  interestRate: number; // Annual APR %
  minPayment: number;
  category?: string;
}

export interface DebtPayoffMilestone {
  id: string;
  name: string;
  startingBalance: number;
  interestRate: number;
  payoffMonth: number; // 1-indexed month when balance reaches 0
  payoffDateLabel: string;
  totalInterestPaid: number;
}

export interface StrategySimulationResult {
  strategy: DebtPayoffStrategy | 'baseline';
  monthsToPayoff: number;
  totalInterest: number;
  totalPaid: number;
  interestSaved: number;
  monthsSaved: number;
  payoffDateLabel: string;
  firstDebtPayoffMonth: number | null;
  payoffOrder: DebtPayoffMilestone[];
  capped: boolean;
  monthlyBalances: number[]; // index 0 = starting balance, index m = remaining total balance after month m
}

export interface AccelerationTimelinePoint {
  monthIndex: number;
  monthLabel: string;
  baselineBalance: number;
  acceleratedBalance: number;
}

export interface DebtAccelerationSimulation {
  hasActiveDebts: boolean;
  activeDebtCount: number;
  totalStartingBalance: number;
  totalMinPayment: number;
  extraMonthlyPayment: number;
  newMonthlyPayment: number;
  baseline: StrategySimulationResult;
  avalanche: StrategySimulationResult;
  snowball: StrategySimulationResult;
  selectedResult: StrategySimulationResult;
  avalancheVsSnowballInterestDiff: number; // positive => avalanche saves more interest
  avalancheVsSnowballMonthsDiff: number; // positive => avalanche finishes faster
  chartTimeline: AccelerationTimelinePoint[];
}

const MAX_SIMULATION_MONTHS = 600; // 50-year hard cap to prevent infinite loops on underfunded debt

const SHORT_ID_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export function formatProjectedMonthLabel(
  monthsFromNow: number,
  referenceDate: Date = new Date()
): string {
  const target = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth() + Math.max(0, Math.round(monthsFromNow)),
    1
  );
  return `${SHORT_ID_MONTHS[target.getMonth()]} ${target.getFullYear()}`;
}

export function formatDurationMonths(months: number): string {
  const safe = Math.max(0, Math.round(months));
  if (safe === 0) return '0 bulan';
  const years = Math.floor(safe / 12);
  const rem = safe % 12;
  if (years === 0) return `${rem} bulan`;
  if (rem === 0) return `${years} tahun`;
  return `${years} thn ${rem} bln`;
}

interface WorkingDebtState {
  id: string;
  name: string;
  startingBalance: number;
  balance: number;
  interestRate: number;
  monthlyRate: number;
  minPayment: number;
  totalInterestPaid: number;
  payoffMonth: number | null;
}

function runPayoffSchedule(
  activeDebts: AccelerationDebtInput[],
  strategy: DebtPayoffStrategy | 'baseline',
  extraMonthlyPayment: number,
  referenceDate: Date
): StrategySimulationResult {
  const totalStarting = activeDebts.reduce((sum, d) => sum + d.balance, 0);
  if (activeDebts.length === 0 || totalStarting <= 0) {
    return {
      strategy,
      monthsToPayoff: 0,
      totalInterest: 0,
      totalPaid: 0,
      interestSaved: 0,
      monthsSaved: 0,
      payoffDateLabel: formatProjectedMonthLabel(0, referenceDate),
      firstDebtPayoffMonth: null,
      payoffOrder: [],
      capped: false,
      monthlyBalances: [0],
    };
  }

  const working: WorkingDebtState[] = activeDebts.map((d) => {
    const rate = Math.max(0, Number(d.interestRate) || 0);
    const monthlyRate = rate / 100 / 12;
    const minPay = Math.max(0, Number(d.minPayment) || 0);
    // If user didn't configure a minimum payment, assume a safe 5% fallback so simulation stays meaningful
    const effectiveMin = minPay > 0 ? minPay : Math.max(50000, Math.round(d.balance * 0.05));
    return {
      id: d.id,
      name: d.name,
      startingBalance: d.balance,
      balance: d.balance,
      interestRate: rate,
      monthlyRate,
      minPayment: effectiveMin,
      totalInterestPaid: 0,
      payoffMonth: null,
    };
  });

  const baseMonthlyBudget = working.reduce((sum, d) => sum + d.minPayment, 0);
  const totalMonthlyBudget =
    strategy === 'baseline'
      ? baseMonthlyBudget
      : baseMonthlyBudget + Math.max(0, extraMonthlyPayment);

  const monthlyBalances: number[] = [Math.round(totalStarting)];
  let totalInterest = 0;
  let totalPaid = 0;
  let month = 0;
  let firstDebtPayoffMonth: number | null = null;
  let capped = false;

  const sortTargets = (items: WorkingDebtState[]): WorkingDebtState[] => {
    const alive = items.filter((d) => d.balance > 0.01);
    if (strategy === 'snowball') {
      return alive.sort((a, b) => a.balance - b.balance || b.interestRate - a.interestRate);
    }
    return alive.sort((a, b) => b.interestRate - a.interestRate || a.balance - b.balance);
  };

  while (month < MAX_SIMULATION_MONTHS) {
    const alive = working.filter((d) => d.balance > 0.01);
    if (alive.length === 0) break;

    month += 1;

    // Step 1: Accrue monthly interest on each active debt
    for (const d of alive) {
      const interest = d.balance * d.monthlyRate;
      d.balance += interest;
      d.totalInterestPaid += interest;
      totalInterest += interest;
    }

    // Step 2: Pay each active debt's required minimum first
    let paidThisMonth = 0;
    for (const d of alive) {
      const payment = Math.min(d.balance, d.minPayment);
      d.balance -= payment;
      paidThisMonth += payment;
      totalPaid += payment;

      if (d.balance <= 0.01) {
        d.balance = 0;
        if (d.payoffMonth === null) {
          d.payoffMonth = month;
          if (firstDebtPayoffMonth === null) firstDebtPayoffMonth = month;
        }
      }
    }

    // Step 3: For Avalanche / Snowball, allocate extra + rolled-over freed minimums to priority targets
    if (strategy !== 'baseline') {
      let surplusPool = Math.max(0, totalMonthlyBudget - paidThisMonth);
      if (surplusPool > 0.01) {
        const prioritized = sortTargets(working);
        for (const target of prioritized) {
          if (surplusPool <= 0.01) break;
          const extraPay = Math.min(target.balance, surplusPool);
          target.balance -= extraPay;
          surplusPool -= extraPay;
          totalPaid += extraPay;

          if (target.balance <= 0.01) {
            target.balance = 0;
            if (target.payoffMonth === null) {
              target.payoffMonth = month;
              if (firstDebtPayoffMonth === null) firstDebtPayoffMonth = month;
            }
          }
        }
      }
    }

    const remainingTotal = working.reduce((sum, d) => sum + d.balance, 0);
    monthlyBalances.push(Math.round(remainingTotal));

    if (remainingTotal <= 0.01) {
      break;
    }

    if (month === MAX_SIMULATION_MONTHS && remainingTotal > 0.01) {
      capped = true;
    }
  }

  const payoffOrder: DebtPayoffMilestone[] = working
    .map((d) => {
      const finalMonth = d.payoffMonth ?? month;
      return {
        id: d.id,
        name: d.name,
        startingBalance: Math.round(d.startingBalance),
        interestRate: d.interestRate,
        payoffMonth: finalMonth,
        payoffDateLabel: formatProjectedMonthLabel(finalMonth, referenceDate),
        totalInterestPaid: Math.round(d.totalInterestPaid),
      };
    })
    .sort((a, b) => a.payoffMonth - b.payoffMonth || b.interestRate - a.interestRate);

  return {
    strategy,
    monthsToPayoff: month,
    totalInterest: Math.round(totalInterest),
    totalPaid: Math.round(totalPaid),
    interestSaved: 0,
    monthsSaved: 0,
    payoffDateLabel: formatProjectedMonthLabel(month, referenceDate),
    firstDebtPayoffMonth,
    payoffOrder,
    capped,
    monthlyBalances,
  };
}

/**
 * Simulates baseline minimum-only payoff vs. Avalanche and Snowball acceleration
 * with extra monthly payments and automatic minimum-payment rollover.
 */
export function simulateDebtAcceleration(
  debts: AccelerationDebtInput[],
  extraMonthlyPayment: number,
  selectedStrategy: DebtPayoffStrategy = 'avalanche',
  referenceDate: Date = new Date()
): DebtAccelerationSimulation {
  const activeDebts = (debts || [])
    .filter((d) => d && (Number(d.balance) || 0) > 0)
    .map((d) => ({
      ...d,
      balance: Math.max(0, Number(d.balance) || 0),
      interestRate: Math.max(0, Number(d.interestRate) || 0),
      minPayment: Math.max(0, Number(d.minPayment) || 0),
    }));

  const safeExtra = Math.max(0, Math.round(Number(extraMonthlyPayment) || 0));
  const totalStartingBalance = Math.round(
    activeDebts.reduce((sum, d) => sum + d.balance, 0)
  );
  const totalMinPayment = Math.round(
    activeDebts.reduce(
      (sum, d) =>
        sum + (d.minPayment > 0 ? d.minPayment : Math.max(50000, Math.round(d.balance * 0.05))),
      0
    )
  );

  const baseline = runPayoffSchedule(activeDebts, 'baseline', 0, referenceDate);
  const avalancheRaw = runPayoffSchedule(activeDebts, 'avalanche', safeExtra, referenceDate);
  const snowballRaw = runPayoffSchedule(activeDebts, 'snowball', safeExtra, referenceDate);

  const avalanche: StrategySimulationResult = {
    ...avalancheRaw,
    interestSaved: Math.max(0, baseline.totalInterest - avalancheRaw.totalInterest),
    monthsSaved: Math.max(0, baseline.monthsToPayoff - avalancheRaw.monthsToPayoff),
  };

  const snowball: StrategySimulationResult = {
    ...snowballRaw,
    interestSaved: Math.max(0, baseline.totalInterest - snowballRaw.totalInterest),
    monthsSaved: Math.max(0, baseline.monthsToPayoff - snowballRaw.monthsToPayoff),
  };

  const selectedResult = selectedStrategy === 'snowball' ? snowball : avalanche;

  // Build smoothly sampled Recharts timeline comparing baseline vs selected accelerated strategy
  const maxMonths = Math.max(baseline.monthsToPayoff, selectedResult.monthsToPayoff);
  const chartTimeline: AccelerationTimelinePoint[] = [];

  if (maxMonths === 0) {
    chartTimeline.push({
      monthIndex: 0,
      monthLabel: formatProjectedMonthLabel(0, referenceDate),
      baselineBalance: totalStartingBalance,
      acceleratedBalance: totalStartingBalance,
    });
  } else {
    const maxPoints = 36;
    const step = maxMonths <= maxPoints ? 1 : Math.ceil(maxMonths / maxPoints);
    const includedIndices = new Set<number>();

    for (let m = 0; m <= maxMonths; m += step) {
      includedIndices.add(m);
    }
    includedIndices.add(selectedResult.monthsToPayoff);
    includedIndices.add(maxMonths);

    Array.from(includedIndices)
      .sort((a, b) => a - b)
      .forEach((m) => {
        const baseVal =
          m < baseline.monthlyBalances.length ? baseline.monthlyBalances[m] : 0;
        const accelVal =
          m < selectedResult.monthlyBalances.length
            ? selectedResult.monthlyBalances[m]
            : 0;
        chartTimeline.push({
          monthIndex: m,
          monthLabel: m === 0 ? 'Saat Ini' : formatProjectedMonthLabel(m, referenceDate),
          baselineBalance: baseVal,
          acceleratedBalance: accelVal,
        });
      });
  }

  return {
    hasActiveDebts: activeDebts.length > 0,
    activeDebtCount: activeDebts.length,
    totalStartingBalance,
    totalMinPayment,
    extraMonthlyPayment: safeExtra,
    newMonthlyPayment: totalMinPayment + safeExtra,
    baseline,
    avalanche,
    snowball,
    selectedResult,
    avalancheVsSnowballInterestDiff: snowball.totalInterest - avalanche.totalInterest,
    avalancheVsSnowballMonthsDiff: snowball.monthsToPayoff - avalanche.monthsToPayoff,
    chartTimeline,
  };
}
