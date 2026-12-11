import { CategoryBudget, Transaction } from '../types';
import {
  getOperatingExpenseDetail,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  toLocalYYYYMMDD,
} from './accountingEngine';

export interface Category3MonthBaseline {
  category: string;
  monthlyAmounts: [number, number, number]; // [oldest, middle, latest]
  monthlyTxCounts: [number, number, number];
  monthlyAvgTickets: [number, number, number];
  threeMonthTotal: number;
  threeMonthAvg: number;
  activeMonthsCount: number;
  txCount3Months: number;
  avgTicketOverall: number;
  ticketEscalationPct: number;
  spendVelocityPct: number;
  historicalPriceTrendPct: number;
  baselineProjectedBudget: number;
  currentBudgetLimit: number;
  hasExistingBudget: boolean;
}

export interface BudgetProjectionBaselineSummary {
  monthKeys: [string, string, string];
  monthLabels: [string, string, string];
  basisRangeLabel: string;
  targetMonthKey: string;
  targetMonthLabel: string;
  categories: Category3MonthBaseline[];
  totalThreeMonthAvg: number;
  totalBaselineProjected: number;
  totalCurrentBudget: number;
  signature: string;
}

const MONTHS_SHORT_ID = [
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

const MONTHS_LONG_ID = [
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

export function formatShortMonthYearID(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return ym;
  return `${MONTHS_SHORT_ID[m - 1]} ${String(y).slice(-2)}`;
}

export function formatLongMonthYearID(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return ym;
  return `${MONTHS_LONG_ID[m - 1]} ${y}`;
}

function shiftYYYYMM(baseYM: string, deltaMonths: number): string {
  const [yStr, mStr] = baseYM.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return baseYM;
  const dt = new Date(y, m - 1 + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function roundToNearest10k(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.max(10000, Math.round(value / 10000) * 10000);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function buildBudgetProjectionBaseline(
  transactions: Transaction[],
  budgets: CategoryBudget[]
): BudgetProjectionBaselineSummary {
  const todayYM = toLocalYYYYMMDD().slice(0, 7);

  // Collect operating expenses normalized by ledger date
  const expenseEntries: Array<{ ym: string; category: string; amount: number }> = [];
  const monthHasExpenses = new Set<string>();

  for (const tx of transactions || []) {
    const opExp = tx ? getOperatingExpenseDetail(tx) : null;
    if (!opExp || opExp.amount <= 0) continue;
    const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
    if (!normDate || normDate.length < 7) continue;
    const ym = normDate.slice(0, 7);
    expenseEntries.push({ ym, category: opExp.category, amount: opExp.amount });
    monthHasExpenses.add(ym);
  }

  // Anchor 3-month basis:
  // Use current month if it already has expenses; otherwise end at the most recent month with expenses (or previous month).
  const sortedMonths = Array.from(monthHasExpenses).sort();
  const latestExpenseYM = sortedMonths.length > 0 ? sortedMonths[sortedMonths.length - 1] : todayYM;

  let anchorEndYM = todayYM;
  if (!monthHasExpenses.has(todayYM)) {
    anchorEndYM = latestExpenseYM < todayYM ? latestExpenseYM : shiftYYYYMM(todayYM, -1);
  } else if (latestExpenseYM > todayYM) {
    anchorEndYM = latestExpenseYM;
  }

  const monthKeys: [string, string, string] = [
    shiftYYYYMM(anchorEndYM, -2),
    shiftYYYYMM(anchorEndYM, -1),
    anchorEndYM,
  ];
  const monthIndexMap = new Map<string, 0 | 1 | 2>([
    [monthKeys[0], 0],
    [monthKeys[1], 1],
    [monthKeys[2], 2],
  ]);

  const monthLabels: [string, string, string] = [
    formatShortMonthYearID(monthKeys[0]),
    formatShortMonthYearID(monthKeys[1]),
    formatShortMonthYearID(monthKeys[2]),
  ];

  // Target next month relative to anchor (at least next calendar month if anchor is current/prior recent month)
  const targetMonthKey =
    anchorEndYM >= todayYM ? shiftYYYYMM(anchorEndYM, 1) : shiftYYYYMM(todayYM, 1);
  const targetMonthLabel = formatLongMonthYearID(targetMonthKey);
  const basisRangeLabel = `${monthLabels[0]} – ${monthLabels[2]}`;

  // Map existing expense budgets by lowercase name
  const budgetMap = new Map<string, CategoryBudget>();
  for (const b of budgets || []) {
    if (!b || b.type !== 'expense') continue;
    const key = String(b.category || '').trim().toLowerCase();
    if (!key) continue;
    budgetMap.set(key, b);
  }

  interface Accumulator {
    displayName: string;
    amounts: [number, number, number];
    counts: [number, number, number];
  }

  const categoryBuckets = new Map<string, Accumulator>();

  for (const item of expenseEntries) {
    const idx = monthIndexMap.get(item.ym);
    if (idx === undefined) continue;
    const key = item.category.toLowerCase();
    let acc = categoryBuckets.get(key);
    if (!acc) {
      acc = {
        displayName: item.category,
        amounts: [0, 0, 0],
        counts: [0, 0, 0],
      };
      categoryBuckets.set(key, acc);
    }
    acc.amounts[idx] += item.amount;
    acc.counts[idx] += 1;
  }

  const baselines: Category3MonthBaseline[] = [];

  const windowActiveMonthsCount = Math.max(
    1,
    monthKeys.filter((mk) => monthHasExpenses.has(mk)).length
  );

  for (const [key, acc] of categoryBuckets.entries()) {
    const [a0, a1, a2] = acc.amounts;
    const [c0, c1, c2] = acc.counts;
    const threeMonthTotal = a0 + a1 + a2;
    if (threeMonthTotal <= 0) continue;

    const threeMonthAvg = threeMonthTotal / windowActiveMonthsCount;
    const activeMonthsCount = [a0, a1, a2].filter((v) => v > 0).length;
    const txCount3Months = c0 + c1 + c2;
    const avgTicketOverall = txCount3Months > 0 ? threeMonthTotal / txCount3Months : 0;

    const avgTickets: [number, number, number] = [
      c0 > 0 ? a0 / c0 : 0,
      c1 > 0 ? a1 / c1 : 0,
      c2 > 0 ? a2 / c2 : 0,
    ];

    // Calculate ticket escalation between earliest active month and latest active month
    const activeTicketPoints = avgTickets.filter((t) => t > 0);
    let ticketEscalationPct = 0;
    if (activeTicketPoints.length >= 2) {
      const firstTicket = activeTicketPoints[0];
      const lastTicket = activeTicketPoints[activeTicketPoints.length - 1];
      if (firstTicket > 0) {
        ticketEscalationPct = clamp(((lastTicket - firstTicket) / firstTicket) * 100, -15, 30);
      }
    }

    // Calculate monthly spend slope / momentum across active months
    let spendVelocityPct = 0;
    if (a0 > 0 && a1 > 0 && a2 > 0) {
      const mom1 = (a1 - a0) / a0;
      const mom2 = (a2 - a1) / a1;
      // Weight the latest MoM step slightly higher (60% latest, 40% prior)
      spendVelocityPct = clamp((mom1 * 0.4 + mom2 * 0.6) * 100, -15, 30);
    } else if (a1 > 0 && a2 > 0) {
      spendVelocityPct = clamp(((a2 - a1) / a1) * 100, -15, 30);
    } else if (a0 > 0 && a2 > 0) {
      spendVelocityPct = clamp(((a2 - a0) / a0) * 50, -15, 30);
    }

    // Blended historical price/spend escalation rate (conservative 60% spend velocity, 40% ticket inflation)
    const rawBlendedTrend =
      activeTicketPoints.length >= 2
        ? spendVelocityPct * 0.6 + ticketEscalationPct * 0.4
        : spendVelocityPct;
    const historicalPriceTrendPct = Number(clamp(rawBlendedTrend, -10, 25).toFixed(1));

    // Deterministic baseline projection: apply positive price-trend buffer or modest downward smoothing
    const effectiveAdjustment =
      historicalPriceTrendPct >= 0
        ? historicalPriceTrendPct
        : Math.max(-5, historicalPriceTrendPct * 0.5);

    const baselineProjectedBudget = roundToNearest10k(
      threeMonthAvg * (1 + effectiveAdjustment / 100)
    );

    const existingBudget = budgetMap.get(key);
    const currentBudgetLimit = existingBudget ? Math.max(0, Number(existingBudget.limit) || 0) : 0;

    baselines.push({
      category: existingBudget ? existingBudget.category : acc.displayName,
      monthlyAmounts: [Math.round(a0), Math.round(a1), Math.round(a2)],
      monthlyTxCounts: [c0, c1, c2],
      monthlyAvgTickets: [
        Math.round(avgTickets[0]),
        Math.round(avgTickets[1]),
        Math.round(avgTickets[2]),
      ],
      threeMonthTotal: Math.round(threeMonthTotal),
      threeMonthAvg: Math.round(threeMonthAvg),
      activeMonthsCount,
      txCount3Months,
      avgTicketOverall: Math.round(avgTicketOverall),
      ticketEscalationPct: Number(ticketEscalationPct.toFixed(1)),
      spendVelocityPct: Number(spendVelocityPct.toFixed(1)),
      historicalPriceTrendPct,
      baselineProjectedBudget,
      currentBudgetLimit,
      hasExistingBudget: Boolean(existingBudget),
    });
  }

  // Sort by 3-month average descending so highest-impact spending categories lead
  baselines.sort((a, b) => b.threeMonthAvg - a.threeMonthAvg);

  const totalThreeMonthAvg = baselines.reduce((sum, item) => sum + item.threeMonthAvg, 0);
  const totalBaselineProjected = baselines.reduce(
    (sum, item) => sum + item.baselineProjectedBudget,
    0
  );
  const totalCurrentBudget = baselines.reduce((sum, item) => sum + item.currentBudgetLimit, 0);

  const signature = `${monthKeys.join(',')}|${baselines
    .map((c) => `${c.category}:${c.threeMonthTotal}:${c.currentBudgetLimit}`)
    .join(';')}`;

  return {
    monthKeys,
    monthLabels,
    basisRangeLabel,
    targetMonthKey,
    targetMonthLabel,
    categories: baselines,
    totalThreeMonthAvg,
    totalBaselineProjected,
    totalCurrentBudget,
    signature,
  };
}
