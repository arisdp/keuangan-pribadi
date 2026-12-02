import { CategoryBudget, Transaction } from '../types';
import {
  calculateIncomeStatementSummary,
  normalizeLedgerDateYYYYMMDD,
} from './accountingEngine';

const SHORT_INDONESIAN_MONTHS = [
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

const FULL_INDONESIAN_MONTHS = [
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

export type MonthlyBudgetStatus = 'under' | 'near' | 'over' | 'no-budget';

export interface SpendingVsBudgetMonthPoint {
  monthKey: string;
  monthLabel: string;
  fullMonthLabel: string;
  spending: number;
  budget: number;
  variance: number; // positive = over budget, negative = under budget
  utilizationPct: number | null;
  status: MonthlyBudgetStatus;
  transactionCount: number;
  isCurrentMonth: boolean;
}

export interface SixMonthSpendingTrendsSummary {
  months: SpendingVsBudgetMonthPoint[];
  monthlyBudgetTarget: number;
  hasBudgetConfigured: boolean;
  hasAnySpending: boolean;
  totalSpending6Months: number;
  totalBudget6Months: number;
  cumulativeVariance6Months: number;
  averageMonthlySpending: number;
  monthsOverBudget: number;
  monthsOnTrack: number;
  highestSpendingMonth: SpendingVsBudgetMonthPoint | null;
  lowestSpendingMonth: SpendingVsBudgetMonthPoint | null;
  recentVsPriorTrendPct: number | null; // Last 3 months vs earlier 3 months
  trendDirection: 'rising' | 'falling' | 'stable' | 'insufficient';
}

/**
 * Computes monthly total operating spending vs total monthly expense budget
 * for the past 6 calendar months (ending with the month of `referenceDate`).
 */
export function buildSixMonthSpendingVsBudget(
  transactions: Transaction[],
  budgets: CategoryBudget[],
  referenceDate: Date = new Date()
): SixMonthSpendingTrendsSummary {
  const refYear = referenceDate.getFullYear();
  const refMonthIdx = referenceDate.getMonth(); // 0-indexed

  const monthlyBudgetTarget = (budgets || [])
    .filter((b) => b && b.type === 'expense')
    .reduce((sum, b) => sum + Math.max(0, Number(b.limit) || 0), 0);

  const hasBudgetConfigured = monthlyBudgetTarget > 0;

  // Build ordered 6-month window buckets
  const monthBuckets = new Map<string, Transaction[]>();
  const orderedMonthsMeta: {
    monthKey: string;
    monthLabel: string;
    fullMonthLabel: string;
    isCurrentMonth: boolean;
  }[] = [];

  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(refYear, refMonthIdx - offset, 1);
    const year = d.getFullYear();
    const monthIdx = d.getMonth();
    const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
    const monthLabel = `${SHORT_INDONESIAN_MONTHS[monthIdx]} ${String(year).slice(-2)}`;
    const fullMonthLabel = `${FULL_INDONESIAN_MONTHS[monthIdx]} ${year}`;

    orderedMonthsMeta.push({
      monthKey,
      monthLabel,
      fullMonthLabel,
      isCurrentMonth: offset === 0,
    });
    monthBuckets.set(monthKey, []);
  }

  (transactions || []).forEach((tx) => {
    if (!tx || !tx.date) return;
    const key = normalizeLedgerDateYYYYMMDD(tx.date).slice(0, 7);
    const bucket = monthBuckets.get(key);
    if (bucket) {
      bucket.push(tx);
    }
  });

  const months: SpendingVsBudgetMonthPoint[] = orderedMonthsMeta.map((meta) => {
    const monthTxs = monthBuckets.get(meta.monthKey) || [];
    const summary = calculateIncomeStatementSummary(monthTxs);
    const spending = Math.round(summary.operatingExpense);
    const budget = Math.round(monthlyBudgetTarget);
    const variance = spending - budget;
    const utilizationPct =
      budget > 0 ? Math.round((spending / budget) * 1000) / 10 : null;

    let status: MonthlyBudgetStatus = 'no-budget';
    if (budget > 0) {
      if (spending > budget) {
        status = 'over';
      } else if (utilizationPct !== null && utilizationPct >= 85) {
        status = 'near';
      } else {
        status = 'under';
      }
    }

    return {
      monthKey: meta.monthKey,
      monthLabel: meta.monthLabel,
      fullMonthLabel: meta.fullMonthLabel,
      spending,
      budget,
      variance,
      utilizationPct,
      status,
      transactionCount: monthTxs.length,
      isCurrentMonth: meta.isCurrentMonth,
    };
  });

  const totalSpending6Months = months.reduce((sum, m) => sum + m.spending, 0);
  const totalBudget6Months = months.reduce((sum, m) => sum + m.budget, 0);
  const cumulativeVariance6Months = totalSpending6Months - totalBudget6Months;
  const averageMonthlySpending = Math.round(totalSpending6Months / months.length);
  const hasAnySpending = totalSpending6Months > 0;

  const monthsOverBudget = hasBudgetConfigured
    ? months.filter((m) => m.status === 'over').length
    : 0;
  const monthsOnTrack = hasBudgetConfigured
    ? months.length - monthsOverBudget
    : 0;

  const nonZeroMonths = months.filter((m) => m.spending > 0);
  const highestSpendingMonth =
    nonZeroMonths.length > 0
      ? nonZeroMonths.reduce((max, m) => (m.spending > max.spending ? m : max), nonZeroMonths[0])
      : null;
  const lowestSpendingMonth =
    nonZeroMonths.length > 0
      ? nonZeroMonths.reduce((min, m) => (m.spending < min.spending ? m : min), nonZeroMonths[0])
      : null;

  // Compare recent 3 months vs prior 3 months for long-term consumption pattern detection
  const prior3Sum = months.slice(0, 3).reduce((sum, m) => sum + m.spending, 0);
  const recent3Sum = months.slice(3, 6).reduce((sum, m) => sum + m.spending, 0);

  let recentVsPriorTrendPct: number | null = null;
  let trendDirection: 'rising' | 'falling' | 'stable' | 'insufficient' = 'insufficient';

  if (prior3Sum > 0 && recent3Sum > 0) {
    const pct = ((recent3Sum - prior3Sum) / prior3Sum) * 100;
    recentVsPriorTrendPct = Math.round(pct * 10) / 10;
    if (recentVsPriorTrendPct >= 5) {
      trendDirection = 'rising';
    } else if (recentVsPriorTrendPct <= -5) {
      trendDirection = 'falling';
    } else {
      trendDirection = 'stable';
    }
  } else if (hasAnySpending) {
    trendDirection = 'insufficient';
  }

  return {
    months,
    monthlyBudgetTarget: Math.round(monthlyBudgetTarget),
    hasBudgetConfigured,
    hasAnySpending,
    totalSpending6Months,
    totalBudget6Months,
    cumulativeVariance6Months,
    averageMonthlySpending,
    monthsOverBudget,
    monthsOnTrack,
    highestSpendingMonth,
    lowestSpendingMonth,
    recentVsPriorTrendPct,
    trendDirection,
  };
}
