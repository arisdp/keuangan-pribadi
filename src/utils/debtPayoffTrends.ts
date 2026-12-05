import { Debt, Transaction } from '../types';
import {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  parseLocalDate,
  toLocalYYYYMMDD,
} from './accountingEngine';
import { computeEffectiveAprForDebt } from './debtStrategyAnalytics';

export type DebtTrendLookback = '6m' | '12m' | 'all';

export interface DebtPayoffTrendPoint {
  monthKey: string;
  label: string;
  offset: number;
  totalBalance: number;
  initialBaseline: number;
  momDelta: number; // negative = debt decreased vs previous month
  cumulativeReduction: number; // positive = debt reduced relative to initial baseline
  reductionPct: number; // positive = % reduced relative to initial baseline
  activeDebtCount: number;
}

export interface DebtPayoffTrendsResult {
  points: DebtPayoffTrendPoint[];
  initialBalance: number;
  currentBalance: number;
  totalReduction: number; // positive = net decrease from initial state
  reductionPct: number; // positive = % reduced from initial state
  avgMonthlyDecrease: number; // positive = avg monthly paydown
  weightedAvgApr: number;
  activeInterestBearingCount: number;
  paidOffInterestBearingCount: number;
  monthsTracked: number;
  initialPeriodLabel: string;
  currentPeriodLabel: string;
  hasInterestBearingDebts: boolean;
  hasHistoricalMovement: boolean;
}

const SHORT_MONTHS_ID = [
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

const MAX_HISTORY_LOOKBACK_MONTHS = 35; // Up to 36 monthly points (3 years)

function formatOffsetMonth(
  baseYear: number,
  baseMonthIndex: number,
  offset: number
): { monthKey: string; label: string } {
  const d = new Date(baseYear, baseMonthIndex + offset, 1);
  const y = d.getFullYear();
  const m = d.getMonth();
  const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
  const shortYear = String(y).slice(-2);
  const label =
    offset === 0
      ? `${SHORT_MONTHS_ID[m]} '${shortYear} (Kini)`
      : `${SHORT_MONTHS_ID[m]} '${shortYear}`;
  return { monthKey, label };
}

function getMonthIndexDiff(
  fromYYYYMM: string,
  toYear: number,
  toMonthZeroIndexed: number
): number {
  const parts = fromYYYYMM.split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]) - 1;
  if (!Number.isFinite(y) || !Number.isFinite(m)) return 0;
  return (y - toYear) * 12 + (m - toMonthZeroIndexed);
}

function isCreditStyleDebt(debt: Debt & { isAccount?: boolean }): boolean {
  const cat = (debt.category || '').toLowerCase();
  return (
    Boolean(debt.isAccount) ||
    debt.id.startsWith('acc-debt-') ||
    cat.includes('kartu kredit') ||
    cat.includes('credit card') ||
    cat.includes('paylater') ||
    cat.includes('pay later')
  );
}

function inferKnownOriginalPrincipal(debt: Debt): number {
  const loanPrincipal = normalizeAbsAmount(debt.loanPrincipal);
  if (loanPrincipal > 0) return loanPrincipal;

  const propPrice = normalizeAbsAmount(debt.propertyPrice);
  const dp = normalizeAbsAmount(debt.downPayment);
  if (propPrice > 0 && propPrice > dp) {
    return propPrice - dp;
  }

  return 0;
}

/**
 * Reconstructs month-over-month historical total balance across all interest-bearing
 * debts (loans, KPR, credit cards, and PayLater with effective APR > 0%) and compares
 * progress relative to the user's initial financial state.
 */
export function buildInterestBearingDebtPayoffTrends(params: {
  debts: Array<Debt & { isAccount?: boolean }>;
  transactions: Transaction[];
  lookback?: DebtTrendLookback;
  referenceDate?: Date;
}): DebtPayoffTrendsResult {
  const {
    debts = [],
    transactions = [],
    lookback = '12m',
    referenceDate = new Date(),
  } = params;

  const curYear = referenceDate.getFullYear();
  const curMonth = referenceDate.getMonth();
  const currentMeta = formatOffsetMonth(curYear, curMonth, 0);

  // 1. Filter to all interest-bearing debts (loans, KPR, credit cards, PayLater with effective APR > 0%)
  const interestBearingCandidates = debts
    .map((debt) => {
      const { effectiveApr } = computeEffectiveAprForDebt(debt);
      return {
        debt,
        effectiveApr,
        currentBalance: normalizeAbsAmount(debt.balance),
      };
    })
    .filter((item) => item.effectiveApr > 0);

  if (interestBearingCandidates.length === 0) {
    return {
      points: [],
      initialBalance: 0,
      currentBalance: 0,
      totalReduction: 0,
      reductionPct: 0,
      avgMonthlyDecrease: 0,
      weightedAvgApr: 0,
      activeInterestBearingCount: 0,
      paidOffInterestBearingCount: 0,
      monthsTracked: 0,
      initialPeriodLabel: currentMeta.label,
      currentPeriodLabel: currentMeta.label,
      hasInterestBearingDebts: false,
      hasHistoricalMovement: false,
    };
  }

  const historyMapByDebt = new Map<string, Map<number, number>>();
  const debtEarliestOffsetMap = new Map<string, number>();
  const debtHadActivity = new Map<string, boolean>();
  const debtStartOffsetMap = new Map<string, number | null>();

  let globalEarliestOffset = 0;

  // 2. Walk backward per interest-bearing debt from current balance using recorded transactions
  for (const item of interestBearingCandidates) {
    const { debt, currentBalance } = item;
    const isCredit = isCreditStyleDebt(debt);
    const rawAccId = debt.id.startsWith('acc-debt-')
      ? debt.id.slice('acc-debt-'.length)
      : debt.id;
    const creditLinkedId = debt.id.startsWith('acc-debt-')
      ? debt.id
      : `acc-debt-${debt.id}`;

    const matchingTxs = transactions.filter((tx) => {
      if (!tx || !tx.date) return false;
      if (tx.linkedDebtId === debt.id || (isCredit && tx.linkedDebtId === creditLinkedId)) {
        return true;
      }
      if (isCredit && tx.accountId === rawAccId && !tx.isAdjustment) {
        return true;
      }
      return false;
    });

    const netChangeByMonth = new Map<number, number>();
    let debtEarliestOffset = 0;
    let foundHistoricalDelta = false;

    for (const tx of matchingTxs) {
      const parsed = parseLocalDate(tx.date);
      if (!parsed || Number.isNaN(parsed.getTime())) continue;

      const ym = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
      const offset = getMonthIndexDiff(ym, curYear, curMonth);
      if (offset > 0) continue; // Ignore future-dated scheduled entries

      const clampedOffset = Math.max(-MAX_HISTORY_LOOKBACK_MONTHS, offset);

      let delta = 0;
      if (isCredit && tx.accountId === rawAccId && !tx.linkedDebtId) {
        delta =
          tx.type === 'expense'
            ? normalizeAbsAmount(tx.amount)
            : -normalizeAbsAmount(tx.amount);
      } else if (tx.linkedDebtAction === 'pay') {
        const principal = tx.linkedKprBreakdown
          ? normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown).principalPart
          : normalizeAbsAmount(tx.amount);
        delta = -principal;
      } else if (tx.linkedDebtAction === 'create') {
        delta = normalizeAbsAmount(tx.amount);
      } else if (tx.isAdjustment && tx.adjustmentType === 'debt_interest_accrual') {
        delta = normalizeAbsAmount(tx.amount);
      } else if (isCredit && tx.accountId === rawAccId) {
        delta =
          tx.type === 'expense'
            ? normalizeAbsAmount(tx.amount)
            : -normalizeAbsAmount(tx.amount);
      }

      if (delta !== 0) {
        netChangeByMonth.set(offset, (netChangeByMonth.get(offset) || 0) + delta);
        if (offset < 0) {
          foundHistoricalDelta = true;
        }
        if (clampedOffset < debtEarliestOffset) {
          debtEarliestOffset = clampedOffset;
        }
      }
    }

    // Step back one month ONLY when earliest non-zero delta is a net paydown (< 0),
    // so the backward walk captures pre-payment principal without inventing a fake 0
    // balance month prior to loan origination (earliestDelta > 0).
    const earliestDelta = netChangeByMonth.get(debtEarliestOffset) || 0;
    if (earliestDelta < 0 && debtEarliestOffset > -MAX_HISTORY_LOOKBACK_MONTHS) {
      debtEarliestOffset -= 1;
      foundHistoricalDelta = true;
    }

    // Respect debt startDate if available
    let parsedStartOffset: number | null = null;
    if (debt.startDate) {
      const startParsed = parseLocalDate(debt.startDate);
      if (startParsed) {
        const ym = toLocalYYYYMMDD(startParsed).slice(0, 7);
        const rawStartOffset = getMonthIndexDiff(ym, curYear, curMonth);
        parsedStartOffset = rawStartOffset;
        const clampedStart = Math.max(-MAX_HISTORY_LOOKBACK_MONTHS, Math.min(0, rawStartOffset));
        if (clampedStart < debtEarliestOffset) {
          debtEarliestOffset = clampedStart;
        }
      }
    }

    // Reconstruct month-end balances walking backward from currentBalance
    const balanceAtOffset = new Map<number, number>();
    let runningEndBal = currentBalance;
    balanceAtOffset.set(0, runningEndBal);

    for (let m = 0; m > debtEarliestOffset; m--) {
      const changeDuringMonthM = netChangeByMonth.get(m) || 0;
      const endOfPrevMonth = Math.max(0, Math.round(runningEndBal - changeDuringMonthM));
      balanceAtOffset.set(m - 1, endOfPrevMonth);
      runningEndBal = endOfPrevMonth;
    }

    // If no transactions were recorded yet, but the loan metadata stores a higher original principal
    // (e.g., user created loan or updated balance manually), anchor the earliest point to known principal
    const knownOriginal = inferKnownOriginalPrincipal(debt);
    if (!foundHistoricalDelta && knownOriginal > currentBalance) {
      if (debtEarliestOffset === 0) {
        debtEarliestOffset = -1;
      }
      const span = Math.abs(debtEarliestOffset);
      for (let m = debtEarliestOffset; m < 0; m++) {
        const ratio = span > 0 ? (m - debtEarliestOffset) / span : 0;
        const interpolated = Math.round(
          knownOriginal + (currentBalance - knownOriginal) * ratio
        );
        balanceAtOffset.set(m, Math.max(0, interpolated));
      }
      foundHistoricalDelta = true;
    }

    const hadAnyPositiveHistory = Array.from(balanceAtOffset.values()).some((v) => v > 0);
    if (currentBalance > 0 || hadAnyPositiveHistory) {
      historyMapByDebt.set(debt.id, balanceAtOffset);
      debtEarliestOffsetMap.set(debt.id, debtEarliestOffset);
      debtHadActivity.set(debt.id, foundHistoricalDelta);
      debtStartOffsetMap.set(debt.id, parsedStartOffset);
      if (debtEarliestOffset < globalEarliestOffset) {
        globalEarliestOffset = debtEarliestOffset;
      }
    }
  }

  const includedDebts = interestBearingCandidates.filter((item) =>
    historyMapByDebt.has(item.debt.id)
  );

  if (includedDebts.length === 0) {
    return {
      points: [],
      initialBalance: 0,
      currentBalance: 0,
      totalReduction: 0,
      reductionPct: 0,
      avgMonthlyDecrease: 0,
      weightedAvgApr: 0,
      activeInterestBearingCount: 0,
      paidOffInterestBearingCount: 0,
      monthsTracked: 0,
      initialPeriodLabel: currentMeta.label,
      currentPeriodLabel: currentMeta.label,
      hasInterestBearingDebts: false,
      hasHistoricalMovement: false,
    };
  }

  // 3. Backfill earlier offsets for debts that began later than globalEarliestOffset
  for (const item of includedDebts) {
    const map = historyMapByDebt.get(item.debt.id)!;
    const firstDefined = debtEarliestOffsetMap.get(item.debt.id) ?? 0;
    const startOffset = debtStartOffsetMap.get(item.debt.id) ?? null;
    const firstVal = map.get(firstDefined) ?? item.currentBalance;

    for (let m = globalEarliestOffset; m < firstDefined; m++) {
      // Before startDate, the debt did not exist yet (0); otherwise carry flat earliest balance
      map.set(m, startOffset !== null && m < startOffset ? 0 : firstVal);
    }
  }

  // 4. Determine visible offset range based on selected lookback window
  const windowMinOffset =
    lookback === '6m'
      ? Math.max(-5, globalEarliestOffset)
      : lookback === '12m'
      ? Math.max(-11, globalEarliestOffset)
      : globalEarliestOffset;

  const offsets: number[] = [];
  for (let o = windowMinOffset; o <= 0; o++) {
    offsets.push(o);
  }

  // 5. Aggregate total interest-bearing debt at each month offset
  const rawSeries = offsets.map((offset) => {
    let totalBalance = 0;
    let activeDebtCount = 0;

    for (const item of includedDebts) {
      const bal = historyMapByDebt.get(item.debt.id)?.get(offset) ?? item.currentBalance;
      const rounded = Math.max(0, Math.round(bal));
      totalBalance += rounded;
      if (rounded > 0) {
        activeDebtCount += 1;
      }
    }

    const { monthKey, label } = formatOffsetMonth(curYear, curMonth, offset);
    return {
      monthKey,
      label,
      offset,
      totalBalance,
      activeDebtCount,
    };
  });

  // Initial financial state baseline is the starting total balance of the tracked period
  const initialBalance = rawSeries[0]?.totalBalance ?? 0;
  const currentBalance = rawSeries[rawSeries.length - 1]?.totalBalance ?? 0;

  const points: DebtPayoffTrendPoint[] = rawSeries.map((row, idx) => {
    const prevTotal = idx === 0 ? row.totalBalance : rawSeries[idx - 1].totalBalance;
    const momDelta = idx === 0 ? 0 : row.totalBalance - prevTotal;
    const cumulativeReduction = initialBalance - row.totalBalance;
    const reductionPct =
      initialBalance > 0
        ? Number(((cumulativeReduction / initialBalance) * 100).toFixed(1))
        : 0;

    return {
      monthKey: row.monthKey,
      label: row.label,
      offset: row.offset,
      totalBalance: row.totalBalance,
      initialBaseline: initialBalance,
      momDelta,
      cumulativeReduction,
      reductionPct,
      activeDebtCount: row.activeDebtCount,
    };
  });

  const totalReduction = initialBalance - currentBalance;
  const reductionPct =
    initialBalance > 0 ? Number(((totalReduction / initialBalance) * 100).toFixed(1)) : 0;
  const monthsTracked = points.length;
  const avgMonthlyDecrease =
    monthsTracked > 1 ? Math.round(totalReduction / (monthsTracked - 1)) : 0;

  const activeItems = includedDebts.filter((i) => i.currentBalance > 0);
  const paidOffItems = includedDebts.filter((i) => i.currentBalance <= 0);
  const totalActiveBal = activeItems.reduce((s, i) => s + i.currentBalance, 0);
  const weightedAvgApr =
    totalActiveBal > 0
      ? Number(
          (
            activeItems.reduce((s, i) => s + i.currentBalance * i.effectiveApr, 0) /
            totalActiveBal
          ).toFixed(2)
        )
      : 0;

  const hasHistoricalMovement =
    points.length > 1 &&
    points.some((p) => p.totalBalance !== initialBalance || p.momDelta !== 0);

  return {
    points,
    initialBalance,
    currentBalance,
    totalReduction,
    reductionPct,
    avgMonthlyDecrease,
    weightedAvgApr,
    activeInterestBearingCount: activeItems.length,
    paidOffInterestBearingCount: paidOffItems.length,
    monthsTracked,
    initialPeriodLabel: points[0]?.label ?? currentMeta.label,
    currentPeriodLabel: points[points.length - 1]?.label ?? currentMeta.label,
    hasInterestBearingDebts: true,
    hasHistoricalMovement,
  };
}
