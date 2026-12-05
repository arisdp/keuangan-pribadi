export type DebtPayoffStrategy = 'avalanche' | 'snowball';

export interface AccelerationDebtInput {
  id: string;
  name: string;
  balance: number;
  interestRate: number; // Annual APR %
  minPayment: number;
  category?: string;
  dueDay?: number;
  dueDate?: string;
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

export interface MonthlyDebtPaymentEvent {
  monthIndex: number; // 1-indexed simulation month
  debtId: string;
  debtName: string;
  interestRate: number;
  minPaymentApplied: number;
  extraPaymentApplied: number;
  totalPayment: number;
  interestPortion: number;
  principalPortion: number;
  remainingBalanceAfter: number;
  isPayoffMilestone: boolean;
  isPriorityTarget: boolean;
  dueDay: number;
  isDefaultDueDay: boolean;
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
  monthlyCumulativeInterest: number[]; // index 0 = 0, index m = cumulative interest accrued through month m
  monthlyPayments: MonthlyDebtPaymentEvent[][]; // element i corresponds to monthIndex i + 1
}

export interface AccelerationTimelinePoint {
  monthIndex: number;
  monthLabel: string;
  baselineBalance: number;
  acceleratedBalance: number;
  baselineCumulativeInterest: number;
  acceleratedCumulativeInterest: number;
  cumulativeInterestSaved: number;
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

export interface CalendarPaymentEvent extends MonthlyDebtPaymentEvent {
  dateKey: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  year: number;
  month: number; // 0-indexed (0 = Jan)
  day: number;
  dateLabel: string; // e.g. "10 Agu 2027"
}

export interface CalendarMilestoneSummary {
  debtId: string;
  debtName: string;
  startingBalance: number;
  interestRate: number;
  payoffMonth: number;
  dateKey: string;
  monthKey: string;
  dateLabel: string;
  payoffDateLabel: string;
  totalInterestPaid: number;
  isDefaultDueDay: boolean;
}

export interface DebtPayoffCalendarProjection {
  eventsByDate: Record<string, CalendarPaymentEvent[]>;
  eventsByMonth: Record<string, CalendarPaymentEvent[]>;
  milestones: CalendarMilestoneSummary[];
  firstMonthKey: string;
  lastMonthKey: string;
  totalProjectedEvents: number;
}

const MAX_SIMULATION_MONTHS = 600; // 50-year hard cap to prevent infinite loops on underfunded debt
const DEFAULT_DUE_DAY = 25;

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

const FULL_ID_MONTHS = [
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

export function formatFullMonthYear(year: number, monthIndex: number): string {
  return `${FULL_ID_MONTHS[monthIndex] || ''} ${year}`.trim();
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

export function resolveDebtDueDay(debt: Pick<AccelerationDebtInput, 'dueDay' | 'dueDate'>): {
  dueDay: number;
  isDefault: boolean;
} {
  if (
    typeof debt.dueDay === 'number' &&
    Number.isFinite(debt.dueDay) &&
    debt.dueDay >= 1 &&
    debt.dueDay <= 31
  ) {
    return { dueDay: Math.round(debt.dueDay), isDefault: false };
  }

  if (debt.dueDate) {
    const match = String(debt.dueDate).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const parsedDay = parseInt(match[3], 10);
      if (parsedDay >= 1 && parsedDay <= 31) {
        return { dueDay: parsedDay, isDefault: false };
      }
    }
  }

  return { dueDay: DEFAULT_DUE_DAY, isDefault: true };
}

export function toDateKey(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function toMonthKey(year: number, monthIndex: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

export function getDaysInMonth(year: number, monthIndex: number): number {
  return new Date(year, monthIndex + 1, 0).getDate();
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
  dueDay: number;
  isDefaultDueDay: boolean;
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
      monthlyCumulativeInterest: [0],
      monthlyPayments: [],
    };
  }

  const working: WorkingDebtState[] = activeDebts.map((d) => {
    const rate = Math.max(0, Number(d.interestRate) || 0);
    const monthlyRate = rate / 100 / 12;
    const minPay = Math.max(0, Number(d.minPayment) || 0);
    const baseMin = minPay > 0 ? minPay : Math.max(50000, Math.round(d.balance * 0.05));
    const firstMonthInterest = d.balance * monthlyRate;
    // Prevent negative amortization runaway when minPayment <= monthly interest
    const effectiveMin =
      firstMonthInterest > 0 && baseMin <= firstMonthInterest
        ? Math.ceil(firstMonthInterest) + Math.max(10000, Math.round(d.balance * 0.001))
        : baseMin;
    const resolvedDue = resolveDebtDueDay(d);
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
      dueDay: resolvedDue.dueDay,
      isDefaultDueDay: resolvedDue.isDefault,
    };
  });

  const baseMonthlyBudget = working.reduce((sum, d) => sum + d.minPayment, 0);
  const totalMonthlyBudget =
    strategy === 'baseline'
      ? baseMonthlyBudget
      : baseMonthlyBudget + Math.max(0, extraMonthlyPayment);

  const monthlyBalances: number[] = [Math.round(totalStarting)];
  const monthlyCumulativeInterest: number[] = [0];
  const monthlyPayments: MonthlyDebtPaymentEvent[][] = [];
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

    const monthInterestMap = new Map<string, number>();
    const monthMinPayMap = new Map<string, number>();
    const monthExtraPayMap = new Map<string, number>();
    const monthPayoffSet = new Set<string>();
    const priorityTargetIds = new Set<string>();

    // Step 1: Accrue monthly interest on each active debt
    for (const d of alive) {
      const interest = d.balance * d.monthlyRate;
      d.balance += interest;
      d.totalInterestPaid += interest;
      totalInterest += interest;
      monthInterestMap.set(d.id, interest);
    }

    // Step 2: Pay each active debt's required minimum first
    let paidThisMonth = 0;
    for (const d of alive) {
      const payment = Math.min(d.balance, d.minPayment);
      d.balance -= payment;
      paidThisMonth += payment;
      totalPaid += payment;
      monthMinPayMap.set(d.id, payment);

      if (d.balance <= 0.01) {
        d.balance = 0;
        if (d.payoffMonth === null) {
          d.payoffMonth = month;
          monthPayoffSet.add(d.id);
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
          monthExtraPayMap.set(target.id, (monthExtraPayMap.get(target.id) || 0) + extraPay);
          if (extraPay > 0.01) {
            priorityTargetIds.add(target.id);
          }

          if (target.balance <= 0.01) {
            target.balance = 0;
            if (target.payoffMonth === null) {
              target.payoffMonth = month;
              monthPayoffSet.add(target.id);
              if (firstDebtPayoffMonth === null) firstDebtPayoffMonth = month;
            }
          }
        }
      }
    }

    // Record structured per-debt payment events for this month
    const eventsForMonth: MonthlyDebtPaymentEvent[] = alive
      .map((d) => {
        const minApplied = monthMinPayMap.get(d.id) || 0;
        const extraApplied = monthExtraPayMap.get(d.id) || 0;
        const totalPayment = minApplied + extraApplied;
        const interestRaw = monthInterestMap.get(d.id) || 0;
        const principalRaw = Math.max(0, totalPayment - interestRaw);

        return {
          monthIndex: month,
          debtId: d.id,
          debtName: d.name,
          interestRate: d.interestRate,
          minPaymentApplied: Math.round(minApplied),
          extraPaymentApplied: Math.round(extraApplied),
          totalPayment: Math.round(totalPayment),
          interestPortion: Math.round(interestRaw),
          principalPortion: Math.round(principalRaw),
          remainingBalanceAfter: Math.round(d.balance),
          isPayoffMilestone: monthPayoffSet.has(d.id),
          isPriorityTarget: priorityTargetIds.has(d.id),
          dueDay: d.dueDay,
          isDefaultDueDay: d.isDefaultDueDay,
        };
      })
      .filter((ev) => ev.totalPayment > 0);

    monthlyPayments.push(eventsForMonth);

    const remainingTotal = working.reduce((sum, d) => sum + d.balance, 0);
    monthlyBalances.push(Math.round(remainingTotal));
    monthlyCumulativeInterest.push(Math.round(totalInterest));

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
    monthlyCumulativeInterest,
    monthlyPayments,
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
      baselineCumulativeInterest: 0,
      acceleratedCumulativeInterest: 0,
      cumulativeInterestSaved: 0,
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
        const baseCumInt =
          m < baseline.monthlyCumulativeInterest.length
            ? baseline.monthlyCumulativeInterest[m]
            : baseline.totalInterest;
        const accelCumInt =
          m < selectedResult.monthlyCumulativeInterest.length
            ? selectedResult.monthlyCumulativeInterest[m]
            : selectedResult.totalInterest;

        chartTimeline.push({
          monthIndex: m,
          monthLabel: m === 0 ? 'Saat Ini' : formatProjectedMonthLabel(m, referenceDate),
          baselineBalance: baseVal,
          acceleratedBalance: accelVal,
          baselineCumulativeInterest: baseCumInt,
          acceleratedCumulativeInterest: accelCumInt,
          cumulativeInterestSaved: Math.max(0, baseCumInt - accelCumInt),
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

/**
 * Projects the selected strategy's month-by-month payment allocations onto real
 * calendar dates (with month-end clamping for days 29-31) and extracts clickable
 * payoff milestones.
 */
export function buildDebtPayoffCalendar(
  simulation: DebtAccelerationSimulation,
  referenceDate: Date = new Date()
): DebtPayoffCalendarProjection {
  const refYear = referenceDate.getFullYear();
  const refMonth = referenceDate.getMonth();
  const refDay = referenceDate.getDate();
  const defaultMonthKey = toMonthKey(refYear, refMonth);

  const eventsByDate: Record<string, CalendarPaymentEvent[]> = {};
  const eventsByMonth: Record<string, CalendarPaymentEvent[]> = {};
  const milestoneDateByDebt = new Map<string, CalendarPaymentEvent>();

  let firstMonthKey = defaultMonthKey;
  let lastMonthKey = defaultMonthKey;
  let totalProjectedEvents = 0;

  if (!simulation.hasActiveDebts || simulation.selectedResult.monthlyPayments.length === 0) {
    return {
      eventsByDate,
      eventsByMonth,
      milestones: [],
      firstMonthKey,
      lastMonthKey,
      totalProjectedEvents: 0,
    };
  }

  // Determine each debt's first upcoming payment month offset:
  // If dueDay >= today's day (clamped to current month length), first payment lands in current month (offset 0),
  // otherwise it lands in the next month (offset 1) so scheduled dates are never in the past.
  const currentMonthDays = getDaysInMonth(refYear, refMonth);
  const firstMonthOffsetForDueDay = (dueDay: number): number => {
    const clampedCurrent = Math.min(dueDay, currentMonthDays);
    return clampedCurrent >= refDay ? 0 : 1;
  };

  for (const monthEvents of simulation.selectedResult.monthlyPayments) {
    for (const ev of monthEvents) {
      const baseOffset = firstMonthOffsetForDueDay(ev.dueDay);
      const targetMonthStart = new Date(refYear, refMonth + baseOffset + (ev.monthIndex - 1), 1);
      const year = targetMonthStart.getFullYear();
      const month = targetMonthStart.getMonth();
      const maxDay = getDaysInMonth(year, month);
      const day = Math.min(ev.dueDay, maxDay);

      const dateKey = toDateKey(year, month, day);
      const monthKey = toMonthKey(year, month);
      const dateLabel = `${day} ${SHORT_ID_MONTHS[month]} ${year}`;

      const calendarEvent: CalendarPaymentEvent = {
        ...ev,
        dateKey,
        monthKey,
        year,
        month,
        day,
        dateLabel,
      };

      if (!eventsByDate[dateKey]) eventsByDate[dateKey] = [];
      eventsByDate[dateKey].push(calendarEvent);

      if (!eventsByMonth[monthKey]) eventsByMonth[monthKey] = [];
      eventsByMonth[monthKey].push(calendarEvent);

      totalProjectedEvents += 1;

      if (totalProjectedEvents === 1 || monthKey < firstMonthKey) {
        firstMonthKey = monthKey;
      }
      if (monthKey > lastMonthKey) {
        lastMonthKey = monthKey;
      }

      if (ev.isPayoffMilestone) {
        milestoneDateByDebt.set(ev.debtId, calendarEvent);
      }
    }
  }

  // Sort each date's events: payoff milestones first, then priority extra targets, then largest payment
  Object.values(eventsByDate).forEach((list) => {
    list.sort(
      (a, b) =>
        Number(b.isPayoffMilestone) - Number(a.isPayoffMilestone) ||
        Number(b.isPriorityTarget) - Number(a.isPriorityTarget) ||
        b.totalPayment - a.totalPayment
    );
  });

  const milestones: CalendarMilestoneSummary[] = simulation.selectedResult.payoffOrder
    .map((orderItem) => {
      const matchedEvent = milestoneDateByDebt.get(orderItem.id);
      if (!matchedEvent) return null;
      return {
        debtId: orderItem.id,
        debtName: orderItem.name,
        startingBalance: orderItem.startingBalance,
        interestRate: orderItem.interestRate,
        payoffMonth: orderItem.payoffMonth,
        dateKey: matchedEvent.dateKey,
        monthKey: matchedEvent.monthKey,
        dateLabel: matchedEvent.dateLabel,
        payoffDateLabel: `${SHORT_ID_MONTHS[matchedEvent.month]} ${matchedEvent.year}`,
        totalInterestPaid: orderItem.totalInterestPaid,
        isDefaultDueDay: matchedEvent.isDefaultDueDay,
      };
    })
    .filter((item): item is CalendarMilestoneSummary => item !== null)
    .sort((a, b) => a.dateKey.localeCompare(b.dateKey));

  return {
    eventsByDate,
    eventsByMonth,
    milestones,
    firstMonthKey,
    lastMonthKey,
    totalProjectedEvents,
  };
}
