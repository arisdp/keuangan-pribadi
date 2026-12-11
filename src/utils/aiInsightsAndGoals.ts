import { CategoryNode } from '../categoryHierarchy';
import {
  Account,
  CategoryBudget,
  Debt,
  InvestmentGoal,
  SavingsGoal,
  Transaction,
} from '../types';
import {
  calculateMonthlyDebtService,
  classifyTransaction,
  getOperatingExpenseDetail,
  isInternalTransfer,
  isOperatingIncome,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  toLocalYYYYMMDD,
} from './accountingEngine';
import { buildCategoryToMainGroupMap } from './anomalyDetection';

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

export const TREEMAP_PALETTE = [
  '#2563eb', // Blue
  '#0d9488', // Teal
  '#4f46e5', // Indigo
  '#d97706', // Amber
  '#e11d48', // Rose
  '#0891b2', // Cyan
  '#7c3aed', // Violet
  '#059669', // Emerald
  '#64748b', // Slate
];

function formatLongMonthID(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return ym;
  return `${MONTHS_LONG_ID[m - 1]} ${y}`;
}

function formatShortMonthID(ym: string): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return ym;
  return `${MONTHS_SHORT_ID[m - 1]} ${String(y).slice(-2)}`;
}

function shiftYYYYMM(baseYM: string, deltaMonths: number): string {
  const [yStr, mStr] = baseYM.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return baseYM;
  const dt = new Date(y, m - 1 + deltaMonths, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

function roundTo10k(val: number): number {
  if (!Number.isFinite(val) || val <= 0) return 0;
  return Math.max(10000, Math.round(val / 10000) * 10000);
}

// ============================================================================
// 1. AI FINANCIAL INSIGHTS SNAPSHOT BUILDER
// ============================================================================

export interface FinancialInsightCategoryStat {
  category: string;
  currentMonthAmount: number;
  prevMonthAmount: number;
  threeMonthAvg: number;
  sharePct: number;
  txCount: number;
  budgetLimit: number;
  budgetUsagePct: number;
}

export interface FinancialInsightsSnapshot {
  hasData: boolean;
  analysisMonthYM: string;
  analysisMonthLabel: string;
  prevMonthLabel: string;
  totalCurrentExpense: number;
  totalPrevExpense: number;
  expenseChangePct: number;
  totalCurrentIncome: number;
  totalCurrentSaving: number;
  savingsRatePct: number;
  topCategories: FinancialInsightCategoryStat[];
  overBudgetCategories: Array<{ category: string; spent: number; limit: number; overPct: number }>;
  activeGoalsCount: number;
  totalGoalRemaining: number;
  nearestGoalTitle: string;
  signature: string;
}

export function buildFinancialInsightsSnapshot(
  transactions: Transaction[],
  budgets: CategoryBudget[],
  savingsGoals: SavingsGoal[] = []
): FinancialInsightsSnapshot {
  const todayYM = toLocalYYYYMMDD().slice(0, 7);

  const operatingExpenses: Array<{ ym: string; category: string; amount: number }> = [];
  const monthExpenseSet = new Set<string>();
  const monthlyIncomeMap = new Map<string, number>();
  const monthlySavingMap = new Map<string, number>();

  for (const tx of transactions || []) {
    if (!tx) continue;
    const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
    if (!normDate || normDate.length < 7) continue;
    const ym = normDate.slice(0, 7);
    const amt = normalizeAbsAmount(tx.amount);
    if (amt <= 0) continue;

    const opExp = getOperatingExpenseDetail(tx);
    if (opExp) {
      operatingExpenses.push({ ym, category: opExp.category, amount: opExp.amount });
      monthExpenseSet.add(ym);
    } else if (!tx.isAdjustment && isOperatingIncome(tx)) {
      monthlyIncomeMap.set(ym, (monthlyIncomeMap.get(ym) || 0) + amt);
    } else if (
      !tx.isAdjustment &&
      classifyTransaction(tx) === 'emergency_fund_transfer'
    ) {
      const signedSaving = tx.type === 'income' ? -amt : amt;
      monthlySavingMap.set(ym, (monthlySavingMap.get(ym) || 0) + signedSaving);
    }
  }

  const sortedExpenseMonths = Array.from(monthExpenseSet).sort();
  const analysisMonthYM = monthExpenseSet.has(todayYM)
    ? todayYM
    : sortedExpenseMonths[sortedExpenseMonths.length - 1] || todayYM;
  const prevMonthYM = shiftYYYYMM(analysisMonthYM, -1);
  const trailing3Months = new Set([
    shiftYYYYMM(analysisMonthYM, -3),
    shiftYYYYMM(analysisMonthYM, -2),
    shiftYYYYMM(analysisMonthYM, -1),
  ]);

  const budgetByLower = new Map<string, CategoryBudget>();
  for (const b of budgets || []) {
    if (!b || b.type !== 'expense') continue;
    const key = String(b.category || '').trim().toLowerCase();
    if (key) budgetByLower.set(key, b);
  }

  interface CatAcc {
    name: string;
    currentAmt: number;
    currentCount: number;
    prevAmt: number;
    trailing3Amt: number;
  }

  const catMap = new Map<string, CatAcc>();
  const activeTrailingMonths = new Set<string>();
  let totalCurrentExpense = 0;
  let totalPrevExpense = 0;

  for (const item of operatingExpenses) {
    const lower = item.category.toLowerCase();
    let acc = catMap.get(lower);
    if (!acc) {
      acc = {
        name: budgetByLower.get(lower)?.category || item.category,
        currentAmt: 0,
        currentCount: 0,
        prevAmt: 0,
        trailing3Amt: 0,
      };
      catMap.set(lower, acc);
    }

    if (item.ym === analysisMonthYM) {
      acc.currentAmt += item.amount;
      acc.currentCount += 1;
      totalCurrentExpense += item.amount;
    }
    if (item.ym === prevMonthYM) {
      acc.prevAmt += item.amount;
      totalPrevExpense += item.amount;
    }
    if (trailing3Months.has(item.ym)) {
      acc.trailing3Amt += item.amount;
      activeTrailingMonths.add(item.ym);
    }
  }

  const trailingDivisor = Math.max(1, activeTrailingMonths.size);
  const currentStats: FinancialInsightCategoryStat[] = Array.from(catMap.values())
    .filter((acc) => acc.currentAmt > 0)
    .map((acc) => {
      const budget = budgetByLower.get(acc.name.toLowerCase());
      const budgetLimit = budget ? Math.max(0, Number(budget.limit) || 0) : 0;
      return {
        category: acc.name,
        currentMonthAmount: Math.round(acc.currentAmt),
        prevMonthAmount: Math.round(acc.prevAmt),
        threeMonthAvg: Math.round(acc.trailing3Amt / trailingDivisor),
        sharePct:
          totalCurrentExpense > 0
            ? Number(((acc.currentAmt / totalCurrentExpense) * 100).toFixed(1))
            : 0,
        txCount: acc.currentCount,
        budgetLimit,
        budgetUsagePct:
          budgetLimit > 0
            ? Number(((acc.currentAmt / budgetLimit) * 100).toFixed(1))
            : 0,
      };
    })
    .sort((a, b) => b.currentMonthAmount - a.currentMonthAmount);

  const overBudgetCategories = currentStats
    .filter((c) => c.budgetLimit > 0 && c.currentMonthAmount > c.budgetLimit)
    .map((c) => ({
      category: c.category,
      spent: c.currentMonthAmount,
      limit: c.budgetLimit,
      overPct: Number((((c.currentMonthAmount - c.budgetLimit) / c.budgetLimit) * 100).toFixed(1)),
    }));

  const totalCurrentIncome = Math.round(monthlyIncomeMap.get(analysisMonthYM) || 0);
  const totalCurrentSaving = Math.max(0, Math.round(monthlySavingMap.get(analysisMonthYM) || 0));
  const savingsRatePct =
    totalCurrentIncome > 0
      ? Number(((totalCurrentSaving / totalCurrentIncome) * 100).toFixed(1))
      : 0;
  const expenseChangePct =
    totalPrevExpense > 0
      ? Number((((totalCurrentExpense - totalPrevExpense) / totalPrevExpense) * 100).toFixed(1))
      : 0;

  const activeGoals = (savingsGoals || []).filter(
    (g) => g && Number(g.targetAmount) > 0 && (g.currentAmount || 0) < (g.targetAmount || 0)
  );
  const totalGoalRemaining = activeGoals.reduce(
    (sum, g) => sum + Math.max(0, (g.targetAmount || 0) - (g.currentAmount || 0)),
    0
  );
  const nearestGoal = [...activeGoals].sort((a, b) =>
    String(a.targetDate || '9999-12-31').localeCompare(String(b.targetDate || '9999-12-31'))
  )[0];

  const signature = `${analysisMonthYM}|${Math.round(totalCurrentExpense)}|${Math.round(totalCurrentIncome)}|${Math.round(totalCurrentSaving)}|${currentStats
    .slice(0, 6)
    .map((c) => `${c.category}:${c.currentMonthAmount}:${c.budgetLimit}`)
    .join(';')}|${activeGoals.length}:${Math.round(totalGoalRemaining)}`;

  return {
    hasData: operatingExpenses.length > 0 && totalCurrentExpense > 0,
    analysisMonthYM,
    analysisMonthLabel: formatLongMonthID(analysisMonthYM),
    prevMonthLabel: formatLongMonthID(prevMonthYM),
    totalCurrentExpense: Math.round(totalCurrentExpense),
    totalPrevExpense: Math.round(totalPrevExpense),
    expenseChangePct,
    totalCurrentIncome,
    totalCurrentSaving,
    savingsRatePct,
    topCategories: currentStats.slice(0, 8),
    overBudgetCategories: overBudgetCategories.slice(0, 4),
    activeGoalsCount: activeGoals.length,
    totalGoalRemaining: Math.round(totalGoalRemaining),
    nearestGoalTitle: nearestGoal ? nearestGoal.title : '',
    signature,
  };
}

// ============================================================================
// 2. HIERARCHICAL EXPENSE TREEMAP BUILDER (Main Group -> Sub-Category)
// ============================================================================

export interface ExpenseTreemapSubNode {
  name: string;
  parentGroup: string;
  amount: number;
  txCount: number;
  shareOfParentPct: number;
  shareOfTotalPct: number;
  color: string;
}

export interface ExpenseTreemapGroupNode {
  name: string;
  totalAmount: number;
  txCount: number;
  sharePct: number;
  color: string;
  children: ExpenseTreemapSubNode[];
}

export interface ExpenseHierarchyTreemapResult {
  periodMonths: 1 | 3 | 6;
  periodLabel: string;
  totalExpense: number;
  totalTxCount: number;
  groups: ExpenseTreemapGroupNode[];
}

export function buildExpenseHierarchyTreemapData(params: {
  transactions: Transaction[];
  masterCategories?: CategoryNode[];
  periodMonths?: 1 | 3 | 6;
}): ExpenseHierarchyTreemapResult {
  const { transactions, masterCategories = [], periodMonths = 1 } = params;
  const todayYM = toLocalYYYYMMDD().slice(0, 7);
  const categoryToMainGroup = buildCategoryToMainGroupMap(masterCategories);

  const parsedExpenses: Array<{
    ym: string;
    category: string;
    amount: number;
  }> = [];
  const monthSet = new Set<string>();

  for (const tx of transactions || []) {
    const opExp = tx ? getOperatingExpenseDetail(tx) : null;
    if (!opExp || opExp.amount <= 0) continue;
    const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
    if (!normDate || normDate.length < 7) continue;
    const ym = normDate.slice(0, 7);
    parsedExpenses.push({
      ym,
      category: opExp.category,
      amount: opExp.amount,
    });
    monthSet.add(ym);
  }

  const sortedMonths = Array.from(monthSet).sort();
  const anchorYM = monthSet.has(todayYM)
    ? todayYM
    : sortedMonths[sortedMonths.length - 1] || todayYM;

  const allowedMonths = new Set<string>();
  for (let offset = periodMonths - 1; offset >= 0; offset--) {
    allowedMonths.add(shiftYYYYMM(anchorYM, -offset));
  }

  const startYM = shiftYYYYMM(anchorYM, -(periodMonths - 1));
  const periodLabel =
    periodMonths === 1
      ? formatLongMonthID(anchorYM)
      : `${formatShortMonthID(startYM)} – ${formatShortMonthID(anchorYM)}`;

  interface SubAcc {
    name: string;
    amount: number;
    txCount: number;
  }
  interface GroupAcc {
    name: string;
    totalAmount: number;
    txCount: number;
    subs: Map<string, SubAcc>;
  }

  const groupMap = new Map<string, GroupAcc>();
  let totalExpense = 0;
  let totalTxCount = 0;

  for (const item of parsedExpenses) {
    if (!allowedMonths.has(item.ym)) continue;
    const lowerCat = item.category.toLowerCase();
    const resolvedGroup = categoryToMainGroup.get(lowerCat) || 'Kategori Lainnya';

    let grp = groupMap.get(resolvedGroup);
    if (!grp) {
      grp = {
        name: resolvedGroup,
        totalAmount: 0,
        txCount: 0,
        subs: new Map(),
      };
      groupMap.set(resolvedGroup, grp);
    }

    grp.totalAmount += item.amount;
    grp.txCount += 1;

    let sub = grp.subs.get(lowerCat);
    if (!sub) {
      sub = {
        name: item.category,
        amount: 0,
        txCount: 0,
      };
      grp.subs.set(lowerCat, sub);
    }
    sub.amount += item.amount;
    sub.txCount += 1;

    totalExpense += item.amount;
    totalTxCount += 1;
  }

  const sortedGroups = Array.from(groupMap.values()).sort(
    (a, b) => b.totalAmount - a.totalAmount
  );

  const groups: ExpenseTreemapGroupNode[] = sortedGroups.map((grp, idx) => {
    const baseColor = TREEMAP_PALETTE[idx % TREEMAP_PALETTE.length];
    const children: ExpenseTreemapSubNode[] = Array.from(grp.subs.values())
      .sort((a, b) => b.amount - a.amount)
      .map((sub, subIdx) => ({
        name: sub.name,
        parentGroup: grp.name,
        amount: Math.round(sub.amount),
        txCount: sub.txCount,
        shareOfParentPct:
          grp.totalAmount > 0
            ? Number(((sub.amount / grp.totalAmount) * 100).toFixed(1))
            : 0,
        shareOfTotalPct:
          totalExpense > 0
            ? Number(((sub.amount / totalExpense) * 100).toFixed(1))
            : 0,
        color:
          subIdx === 0
            ? baseColor
            : TREEMAP_PALETTE[(idx + subIdx) % TREEMAP_PALETTE.length],
      }));

    return {
      name: grp.name,
      totalAmount: Math.round(grp.totalAmount),
      txCount: grp.txCount,
      sharePct:
        totalExpense > 0
          ? Number(((grp.totalAmount / totalExpense) * 100).toFixed(1))
          : 0,
      color: baseColor,
      children,
    };
  });

  return {
    periodMonths,
    periodLabel,
    totalExpense: Math.round(totalExpense),
    totalTxCount,
    groups,
  };
}

// ============================================================================
// 3. AI FINANCIAL GOAL TRACKER EVALUATOR
// ============================================================================

export type GoalTrackerStatus = 'completed' | 'on_track' | 'behind' | 'overdue';

export interface EvaluatedFinancialGoal {
  id: string;
  title: string;
  goalKind: 'saving' | 'investment';
  category: string;
  targetAmount: number;
  currentAmount: number;
  remainingAmount: number;
  progressPct: number;
  targetDate: string;
  monthsRemaining: number;
  isOverdue: boolean;
  requiredMonthlySaving: number;
  actualMonthlySavingRate: number;
  monthlyGap: number;
  projectedMonthsAtCurrentRate: number | null;
  status: GoalTrackerStatus;
  existingMonthlyBudgetLimit: number;
}

export interface GoalTrackerEvaluationSummary {
  goals: EvaluatedFinancialGoal[];
  totalTargetAmount: number;
  totalCurrentAmount: number;
  totalRemainingAmount: number;
  behindOrOverdueCount: number;
  avgMonthlySavingRate3M: number;
  avgMonthlyInvestmentRate3M: number;
  avgMonthlyIncome3M: number;
  avgMonthlyExpense3M: number;
  avgMonthlyFreeSurplus: number;
  trimCandidateCategories: Array<{
    category: string;
    avgMonthlySpend: number;
    budgetLimit: number;
  }>;
  signature: string;
}

function computeCalendarMonthsRemaining(todayStr: string, targetDateStr: string): {
  monthsRemaining: number;
  isOverdue: boolean;
} {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDateStr)) {
    return { monthsRemaining: 12, isOverdue: false };
  }
  const todayDt = new Date(`${todayStr}T00:00:00`);
  const targetDt = new Date(`${targetDateStr}T00:00:00`);
  const diffDays = Math.ceil(
    (targetDt.getTime() - todayDt.getTime()) / (1000 * 60 * 60 * 24)
  );
  if (diffDays < 0) {
    return { monthsRemaining: 1, isOverdue: true };
  }
  const approxMonths = Math.max(1, Math.ceil(diffDays / 30.4375));
  return { monthsRemaining: approxMonths, isOverdue: false };
}

export function buildGoalTrackerEvaluation(params: {
  transactions: Transaction[];
  budgets: CategoryBudget[];
  savingsGoals?: SavingsGoal[];
  investmentGoals?: InvestmentGoal[];
  debts?: Debt[];
  accounts?: Account[];
}): GoalTrackerEvaluationSummary {
  const {
    transactions = [],
    budgets = [],
    savingsGoals = [],
    investmentGoals = [],
    debts = [],
    accounts = [],
  } = params;

  const todayStr = toLocalYYYYMMDD();
  const todayYM = todayStr.slice(0, 7);

  // Measure trailing 3 active months (or last 3 calendar months including current if active)
  const monthExpenseSet = new Set<string>();
  for (const tx of transactions) {
    if (!tx) continue;
    const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
    if (normDate && normDate.length >= 7) monthExpenseSet.add(normDate.slice(0, 7));
  }
  const sortedMonths = Array.from(monthExpenseSet).sort();
  const anchorYM = monthExpenseSet.has(todayYM)
    ? todayYM
    : sortedMonths[sortedMonths.length - 1] || todayYM;
  const window3M = new Set([
    shiftYYYYMM(anchorYM, -2),
    shiftYYYYMM(anchorYM, -1),
    anchorYM,
  ]);

  let totalIncome3M = 0;
  let totalExpense3M = 0;
  let totalSaving3M = 0;
  let totalInvestment3M = 0;
  const activeMonthsInWindow = new Set<string>();
  const expenseCat3M = new Map<string, { name: string; total: number }>();

  for (const tx of transactions) {
    if (!tx) continue;
    const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
    if (!normDate || normDate.length < 7) continue;
    const ym = normDate.slice(0, 7);
    if (!window3M.has(ym)) continue;
    const amt = normalizeAbsAmount(tx.amount);
    if (amt <= 0) continue;

    const opExp = getOperatingExpenseDetail(tx);
    const nature = classifyTransaction(tx);

    if (!tx.isAdjustment && isOperatingIncome(tx)) {
      totalIncome3M += amt;
      activeMonthsInWindow.add(ym);
    } else if (opExp) {
      totalExpense3M += opExp.amount;
      activeMonthsInWindow.add(ym);
      const lower = opExp.category.toLowerCase();
      const prev = expenseCat3M.get(lower);
      if (prev) {
        prev.total += opExp.amount;
      } else {
        expenseCat3M.set(lower, { name: opExp.category, total: opExp.amount });
      }
    } else if (!tx.isAdjustment && nature === 'emergency_fund_transfer') {
      totalSaving3M += tx.type === 'income' ? -amt : amt;
      activeMonthsInWindow.add(ym);
    } else if (!tx.isAdjustment && nature === 'investment_buy') {
      totalInvestment3M += amt;
      activeMonthsInWindow.add(ym);
    }
  }

  const activeDivisor = Math.max(1, activeMonthsInWindow.size);
  const avgMonthlyIncome3M = Math.round(totalIncome3M / activeDivisor);
  const avgMonthlyExpense3M = Math.round(totalExpense3M / activeDivisor);
  const avgMonthlySavingRate3M = Math.max(0, Math.round(totalSaving3M / activeDivisor));
  const avgMonthlyInvestmentRate3M = Math.max(0, Math.round(totalInvestment3M / activeDivisor));
  const monthlyDebtService = calculateMonthlyDebtService(accounts, debts);
  const avgMonthlyFreeSurplus = Math.max(
    0,
    avgMonthlyIncome3M - avgMonthlyExpense3M - monthlyDebtService
  );

  const budgetByLower = new Map<string, CategoryBudget>();
  for (const b of budgets) {
    if (!b) continue;
    const key = String(b.category || '').trim().toLowerCase();
    if (key) budgetByLower.set(key, b);
  }

  const trimCandidateCategories = Array.from(expenseCat3M.values())
    .sort((a, b) => b.total - a.total)
    .slice(0, 8)
    .map((item) => {
      const budget = budgetByLower.get(item.name.toLowerCase());
      return {
        category: item.name,
        avgMonthlySpend: Math.round(item.total / activeDivisor),
        budgetLimit: budget ? Math.round(Number(budget.limit) || 0) : 0,
      };
    });

  // Allocate saving rate proportionally across active savings goals by remaining need
  const validSavingsGoals = (savingsGoals || []).filter(
    (g) => g && Number(g.targetAmount) > 0
  );
  const validInvestmentGoals = (investmentGoals || []).filter(
    (g) => g && Number(g.targetAmount) > 0
  );

  const totalIncompleteSavingRemaining = validSavingsGoals.reduce(
    (sum, g) => sum + Math.max(0, (g.targetAmount || 0) - (g.currentAmount || 0)),
    0
  );
  const totalIncompleteInvestmentRemaining = validInvestmentGoals.reduce(
    (sum, g) => sum + Math.max(0, (g.targetAmount || 0) - (g.currentAmount || 0)),
    0
  );

  const evaluatedSavings: EvaluatedFinancialGoal[] = validSavingsGoals.map((g) => {
    const targetAmount = Math.max(0, Number(g.targetAmount) || 0);
    const currentAmount = Math.max(0, Number(g.currentAmount) || 0);
    const remainingAmount = Math.max(0, targetAmount - currentAmount);
    const progressPct =
      targetAmount > 0
        ? Math.min(100, Number(((currentAmount / targetAmount) * 100).toFixed(1)))
        : 0;

    const { monthsRemaining, isOverdue } = computeCalendarMonthsRemaining(
      todayStr,
      g.targetDate
    );
    const requiredMonthlySaving =
      remainingAmount > 0 ? Math.ceil(remainingAmount / monthsRemaining) : 0;

    const catName = String(g.category || '').trim() || 'Tabungan Berjangka';
    const existingBudget = budgetByLower.get(catName.toLowerCase());
    const existingMonthlyBudgetLimit =
      existingBudget && existingBudget.type === 'saving'
        ? Math.round(Number(existingBudget.limit) || 0)
        : 0;

    const shareWeight =
      totalIncompleteSavingRemaining > 0 && remainingAmount > 0
        ? remainingAmount / totalIncompleteSavingRemaining
        : 1 / Math.max(1, validSavingsGoals.length);

    const estimatedRateFromHistory = Math.round(avgMonthlySavingRate3M * shareWeight);
    const actualMonthlySavingRate = estimatedRateFromHistory;

    const displayRequiredMonthly = roundTo10k(requiredMonthlySaving) || requiredMonthlySaving;
    const monthlyGap = Math.max(0, displayRequiredMonthly - actualMonthlySavingRate);
    const projectedMonthsAtCurrentRate =
      remainingAmount === 0
        ? 0
        : actualMonthlySavingRate > 0
        ? Math.ceil(remainingAmount / actualMonthlySavingRate)
        : null;

    let status: GoalTrackerStatus = 'on_track';
    if (remainingAmount === 0) {
      status = 'completed';
    } else if (isOverdue) {
      status = 'overdue';
    } else if (actualMonthlySavingRate + 1000 < displayRequiredMonthly) {
      status = 'behind';
    }

    return {
      id: g.id,
      title: g.title,
      goalKind: 'saving',
      category: catName,
      targetAmount: Math.round(targetAmount),
      currentAmount: Math.round(currentAmount),
      remainingAmount: Math.round(remainingAmount),
      progressPct,
      targetDate: g.targetDate,
      monthsRemaining,
      isOverdue,
      requiredMonthlySaving: displayRequiredMonthly,
      actualMonthlySavingRate,
      monthlyGap,
      projectedMonthsAtCurrentRate,
      status,
      existingMonthlyBudgetLimit,
    };
  });

  const evaluatedInvestments: EvaluatedFinancialGoal[] = validInvestmentGoals.map((g) => {
    const targetAmount = Math.max(0, Number(g.targetAmount) || 0);
    const currentAmount = Math.max(0, Number(g.currentAmount) || 0);
    const remainingAmount = Math.max(0, targetAmount - currentAmount);
    const progressPct =
      targetAmount > 0
        ? Math.min(100, Number(((currentAmount / targetAmount) * 100).toFixed(1)))
        : 0;

    const { monthsRemaining, isOverdue } = computeCalendarMonthsRemaining(
      todayStr,
      g.targetDate
    );
    const requiredMonthlySaving =
      remainingAmount > 0 ? Math.ceil(remainingAmount / monthsRemaining) : 0;

    const catName = String(g.category || '').trim() || 'Investasi Rutin';
    const existingBudget = budgetByLower.get(catName.toLowerCase());
    const existingMonthlyBudgetLimit =
      existingBudget && existingBudget.type === 'investment'
        ? Math.round(Number(existingBudget.limit) || 0)
        : 0;

    const shareWeight =
      totalIncompleteInvestmentRemaining > 0 && remainingAmount > 0
        ? remainingAmount / totalIncompleteInvestmentRemaining
        : 1 / Math.max(1, validInvestmentGoals.length);

    const historyRate = Math.round(avgMonthlyInvestmentRate3M * shareWeight);
    const configuredMonthly = Math.max(0, Math.round(Number(g.monthlyContribution) || 0));
    const actualMonthlySavingRate =
      historyRate > 0 ? historyRate : configuredMonthly;

    const displayRequiredMonthly = roundTo10k(requiredMonthlySaving) || requiredMonthlySaving;
    const monthlyGap = Math.max(0, displayRequiredMonthly - actualMonthlySavingRate);
    const projectedMonthsAtCurrentRate =
      remainingAmount === 0
        ? 0
        : actualMonthlySavingRate > 0
        ? Math.ceil(remainingAmount / actualMonthlySavingRate)
        : null;

    let status: GoalTrackerStatus = 'on_track';
    if (remainingAmount === 0) {
      status = 'completed';
    } else if (isOverdue) {
      status = 'overdue';
    } else if (actualMonthlySavingRate + 1000 < displayRequiredMonthly) {
      status = 'behind';
    }

    return {
      id: g.id,
      title: g.title,
      goalKind: 'investment',
      category: catName,
      targetAmount: Math.round(targetAmount),
      currentAmount: Math.round(currentAmount),
      remainingAmount: Math.round(remainingAmount),
      progressPct,
      targetDate: g.targetDate,
      monthsRemaining,
      isOverdue,
      requiredMonthlySaving: displayRequiredMonthly,
      actualMonthlySavingRate,
      monthlyGap,
      projectedMonthsAtCurrentRate,
      status,
      existingMonthlyBudgetLimit,
    };
  });

  const goals = [...evaluatedSavings, ...evaluatedInvestments].sort((a, b) => {
    const rank = (s: GoalTrackerStatus) =>
      s === 'overdue' ? 0 : s === 'behind' ? 1 : s === 'on_track' ? 2 : 3;
    if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
    return a.monthsRemaining - b.monthsRemaining;
  });

  const totalTargetAmount = goals.reduce((s, g) => s + g.targetAmount, 0);
  const totalCurrentAmount = goals.reduce((s, g) => s + g.currentAmount, 0);
  const totalRemainingAmount = goals.reduce((s, g) => s + g.remainingAmount, 0);
  const behindOrOverdueCount = goals.filter(
    (g) => g.status === 'behind' || g.status === 'overdue'
  ).length;

  const signature = `${anchorYM}|${goals
    .map(
      (g) =>
        `${g.id}:${g.currentAmount}:${g.targetAmount}:${g.targetDate}:${g.actualMonthlySavingRate}`
    )
    .join(';')}|${avgMonthlyIncome3M}:${avgMonthlyExpense3M}:${avgMonthlySavingRate3M}`;

  return {
    goals,
    totalTargetAmount,
    totalCurrentAmount,
    totalRemainingAmount,
    behindOrOverdueCount,
    avgMonthlySavingRate3M,
    avgMonthlyInvestmentRate3M,
    avgMonthlyIncome3M,
    avgMonthlyExpense3M,
    avgMonthlyFreeSurplus,
    trimCandidateCategories,
    signature,
  };
}
