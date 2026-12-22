import { CategoryBudget, Transaction } from '../types';
import {
  CategoryNode,
  resolveDisplayCategoryName,
} from '../categoryHierarchy';
import {
  classifyTransaction,
  isInternalTransfer,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  normalizeLedgerDateYYYYMMDD,
} from './accountingEngine';

export type BudgetPacingStatus =
  | 'on_track'
  | 'caution'
  | 'overpace'
  | 'overbudget'
  | 'unset';

export type EnvelopePacingStatus =
  | 'overbudget'
  | 'overpace'
  | 'on_track'
  | 'surplus'
  | 'unset';

export interface EnvelopePacingItem {
  category: string;
  limit: number;
  spent: number;
  remaining: number;
  spentPct: number;
  burnRateRatio: number;
  safeDailyAllowance: number;
  projectedMonthEnd: number;
  pacingStatus: EnvelopePacingStatus;
  rebalanceableSurplus: number;
  deficitNeeded: number;
}

export interface MonthlyBudgetPacingSummary {
  monthStr: string;
  monthRelation: 'current' | 'past' | 'future';
  daysInMonth: number;
  daysElapsed: number;
  daysRemaining: number;
  monthProgressPct: number;
  totalBudgetLimit: number;
  totalSpent: number;
  totalRemaining: number;
  spentPct: number;
  idealSpendToDate: number;
  paceVariance: number;
  burnRateRatio: number;
  averageDailySpend: number;
  safeToSpendToday: number;
  projectedMonthEndSpend: number;
  projectedMonthEndDelta: number;
  pacingStatus: BudgetPacingStatus;
  envelopes: EnvelopePacingItem[];
}

export interface EnvelopeTransferProposal {
  id: string;
  fromCategory: string;
  toCategory: string;
  amount: number;
  fromBeforeLimit: number;
  fromAfterLimit: number;
  toBeforeLimit: number;
  toAfterLimit: number;
  deficitType: 'overbudget' | 'overpace';
  reason: string;
}

export interface EnvelopeTransferInput {
  fromCategory: string;
  toCategory: string;
  amount: number;
}

export interface PaydayCashSufficiencyResult {
  liquidCash: number;
  remainingExpenseBudget: number;
  upcomingBillsTotal: number;
  totalCommitments: number;
  cashBuffer: number;
  coveragePct: number;
  status: 'sufficient' | 'tight' | 'shortfall';
}

function roundToStep(value: number, step: number): number {
  if (step <= 0) return Math.round(value);
  return Math.round(value / step) * step;
}

function ceilToStep(value: number, step: number): number {
  if (step <= 0) return Math.ceil(value);
  return Math.ceil(value / step) * step;
}

function floorToStep(value: number, step: number): number {
  if (step <= 0) return Math.floor(value);
  return Math.floor(value / step) * step;
}

function parseMonthYear(monthStr: string, fallbackDate: Date): { year: number; month: number } {
  const match = /^(\d{4})-(\d{2})$/.exec((monthStr || '').trim());
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (year >= 1970 && month >= 1 && month <= 12) {
      return { year, month };
    }
  }
  return {
    year: fallbackDate.getFullYear(),
    month: fallbackDate.getMonth() + 1,
  };
}

export function computeExpenseSpentForBudget(
  category: string,
  transactions: Transaction[],
  monthStr: string,
  categoryId?: string,
  masterCategories?: CategoryNode[]
): number {
  const resolvedTargetName =
    masterCategories && masterCategories.length > 0
      ? resolveDisplayCategoryName(categoryId, category, masterCategories)
      : category;
  const targetCat = resolvedTargetName.trim().toLowerCase();
  const rawTargetCat = category.trim().toLowerCase();

  return transactions
    .filter((t) => {
      if (t.isAdjustment || isInternalTransfer(t, masterCategories) || t.isReimbursable) return false;
      const nature = classifyTransaction(t, masterCategories);
      if (nature === 'debt_proceeds' || nature === 'reimbursable_advance') return false;
      const txDisplayCat = (
        masterCategories && masterCategories.length > 0
          ? resolveDisplayCategoryName(t.categoryId, t.category || '', masterCategories)
          : t.category || ''
      )
        .trim()
        .toLowerCase();
      const matchesCategory =
        Boolean(categoryId && t.categoryId && t.categoryId === categoryId) ||
        txDisplayCat === targetCat ||
        (t.category || '').trim().toLowerCase() === rawTargetCat;

      if (nature === 'debt_principal_pay' && !t.linkedKprBreakdown && !matchesCategory) {
        return false;
      }
      if (t.type !== 'expense') return false;
      if (!matchesCategory) return false;
      const normDate = normalizeLedgerDateYYYYMMDD(t.date);
      return monthStr ? Boolean(normDate && normDate.startsWith(monthStr)) : true;
    })
    .reduce((sum, t) => {
      const amt = normalizeAbsAmount(t.amount);
      if (t.linkedKprBreakdown) {
        return sum + normalizeDebtPaymentBreakdown(amt, t.linkedKprBreakdown).interestPart;
      }
      return sum + amt;
    }, 0);
}

export function computeMonthlyBudgetPacing(
  budgets: CategoryBudget[],
  transactions: Transaction[],
  selectedMonthStr: string,
  todayDate: Date = new Date(),
  masterCategories?: CategoryNode[]
): MonthlyBudgetPacingSummary {
  const { year, month } = parseMonthYear(selectedMonthStr, todayDate);
  const normalizedMonthStr = `${year}-${String(month).padStart(2, '0')}`;
  const daysInMonth = new Date(year, month, 0).getDate();

  const todayYear = todayDate.getFullYear();
  const todayMonth = todayDate.getMonth() + 1;
  const todayDay = todayDate.getDate();

  let monthRelation: 'current' | 'past' | 'future' = 'current';
  let daysElapsed = Math.min(daysInMonth, Math.max(1, todayDay));
  let daysRemaining = Math.max(1, daysInMonth - daysElapsed + 1);

  if (year < todayYear || (year === todayYear && month < todayMonth)) {
    monthRelation = 'past';
    daysElapsed = daysInMonth;
    daysRemaining = 0;
  } else if (year > todayYear || (year === todayYear && month > todayMonth)) {
    monthRelation = 'future';
    daysElapsed = 0;
    daysRemaining = daysInMonth;
  }

  const monthProgressPct =
    daysInMonth > 0 ? Math.min(100, Math.max(0, (daysElapsed / daysInMonth) * 100)) : 0;

  const expenseBudgets = budgets.filter((b) => b.type === 'expense');

  const envelopes: EnvelopePacingItem[] = expenseBudgets.map((b) => {
    const limit = Math.max(0, Number(b.limit) || 0);
    const displayCategory =
      masterCategories && masterCategories.length > 0
        ? resolveDisplayCategoryName(b.categoryId, b.category, masterCategories)
        : b.category;
    const spent = computeExpenseSpentForBudget(
      b.category,
      transactions,
      normalizedMonthStr,
      b.categoryId,
      masterCategories
    );
    const remaining = limit - spent;
    const spentPct = limit > 0 ? (spent / limit) * 100 : 0;
    const idealCategorySpend =
      daysInMonth > 0 ? limit * (daysElapsed / daysInMonth) : 0;
    const burnRateRatio =
      limit > 0 && daysElapsed > 0 && idealCategorySpend > 0
        ? spent / idealCategorySpend
        : 0;
    const safeDailyAllowance =
      daysRemaining > 0 ? Math.max(0, remaining / daysRemaining) : 0;
    const projectedMonthEnd =
      daysElapsed > 0 ? (spent / daysElapsed) * daysInMonth : spent;

    let pacingStatus: EnvelopePacingStatus = 'on_track';
    if (limit <= 0) {
      pacingStatus = 'unset';
    } else if (spent > limit) {
      pacingStatus = 'overbudget';
    } else if (
      monthRelation === 'current' &&
      ((daysElapsed >= 4 && burnRateRatio >= 1.2) ||
        (spentPct >= 85 && spentPct - monthProgressPct >= 15))
    ) {
      pacingStatus = 'overpace';
    } else if (
      remaining > 0 &&
      (monthRelation === 'past' ||
        spentPct <= Math.max(55, monthProgressPct - 10))
    ) {
      pacingStatus = 'surplus';
    }

    // Donor reserve keeps at least 15% headroom above spent or Rp 50.000 cushion (whichever is smaller than remaining)
    const protectiveReserve =
      limit > 0 ? Math.max(50000, Math.round(spent * 0.15)) : 0;
    const rawSurplus = Math.max(0, remaining - protectiveReserve);
    const rebalanceableSurplus =
      pacingStatus === 'overbudget' || pacingStatus === 'overpace' || limit <= 0
        ? 0
        : floorToStep(rawSurplus, 10000);

    let deficitNeeded = 0;
    if (spent > limit) {
      deficitNeeded = ceilToStep(spent - limit, 10000);
    } else if (pacingStatus === 'overpace' && projectedMonthEnd > limit) {
      const projectedGap = Math.min(projectedMonthEnd - limit, limit * 0.35);
      deficitNeeded = Math.max(0, ceilToStep(projectedGap, 10000));
    }

    return {
      category: displayCategory,
      limit,
      spent,
      remaining,
      spentPct,
      burnRateRatio,
      safeDailyAllowance,
      projectedMonthEnd,
      pacingStatus,
      rebalanceableSurplus,
      deficitNeeded,
    };
  });

  const totalBudgetLimit = envelopes.reduce((sum, e) => sum + e.limit, 0);
  const totalSpent = envelopes.reduce((sum, e) => sum + e.spent, 0);
  const totalRemaining = totalBudgetLimit - totalSpent;
  const spentPct = totalBudgetLimit > 0 ? (totalSpent / totalBudgetLimit) * 100 : 0;
  const idealSpendToDate =
    daysInMonth > 0 ? totalBudgetLimit * (daysElapsed / daysInMonth) : 0;
  const paceVariance = totalSpent - idealSpendToDate;
  const burnRateRatio =
    totalBudgetLimit > 0 && daysElapsed > 0 && idealSpendToDate > 0
      ? totalSpent / idealSpendToDate
      : 0;
  const averageDailySpend = daysElapsed > 0 ? totalSpent / daysElapsed : 0;
  const safeToSpendToday =
    daysRemaining > 0 ? Math.max(0, totalRemaining / daysRemaining) : 0;
  const projectedMonthEndSpend =
    daysElapsed > 0 ? averageDailySpend * daysInMonth : totalSpent;
  const projectedMonthEndDelta = totalBudgetLimit - projectedMonthEndSpend;

  let pacingStatus: BudgetPacingStatus = 'on_track';
  if (totalBudgetLimit <= 0) {
    pacingStatus = 'unset';
  } else if (totalSpent > totalBudgetLimit) {
    pacingStatus = 'overbudget';
  } else if (
    monthRelation === 'current' &&
    (burnRateRatio >= 1.15 || projectedMonthEndSpend > totalBudgetLimit * 1.1)
  ) {
    pacingStatus = 'overpace';
  } else if (
    monthRelation === 'current' &&
    (burnRateRatio >= 1.03 || spentPct >= 85)
  ) {
    pacingStatus = 'caution';
  }

  return {
    monthStr: normalizedMonthStr,
    monthRelation,
    daysInMonth,
    daysElapsed,
    daysRemaining,
    monthProgressPct,
    totalBudgetLimit,
    totalSpent,
    totalRemaining,
    spentPct,
    idealSpendToDate,
    paceVariance,
    burnRateRatio,
    averageDailySpend,
    safeToSpendToday,
    projectedMonthEndSpend,
    projectedMonthEndDelta,
    pacingStatus,
    envelopes,
  };
}

export function buildEnvelopeRebalanceProposals(
  envelopes: EnvelopePacingItem[]
): EnvelopeTransferProposal[] {
  const needy = envelopes
    .filter(
      (e) =>
        (e.pacingStatus === 'overbudget' || e.pacingStatus === 'overpace') &&
        e.deficitNeeded >= 10000
    )
    .sort((a, b) => {
      if (a.pacingStatus === 'overbudget' && b.pacingStatus !== 'overbudget') return -1;
      if (b.pacingStatus === 'overbudget' && a.pacingStatus !== 'overbudget') return 1;
      return b.deficitNeeded - a.deficitNeeded;
    });

  const donors = envelopes
    .filter((e) => e.rebalanceableSurplus >= 10000)
    .map((e) => ({
      category: e.category,
      currentLimit: e.limit,
      available: e.rebalanceableSurplus,
    }))
    .sort((a, b) => b.available - a.available);

  if (needy.length === 0 || donors.length === 0) return [];

  const proposals: EnvelopeTransferProposal[] = [];

  for (const target of needy) {
    let remainingNeed = target.deficitNeeded;
    let runningTargetLimit = target.limit;

    for (const donor of donors) {
      if (remainingNeed < 10000) break;
      if (donor.category === target.category || donor.available < 10000) continue;

      const transferAmt = floorToStep(Math.min(remainingNeed, donor.available), 10000);
      if (transferAmt < 10000) continue;

      const fromBeforeLimit = donor.currentLimit;
      const fromAfterLimit = donor.currentLimit - transferAmt;
      const toBeforeLimit = runningTargetLimit;
      const toAfterLimit = runningTargetLimit + transferAmt;

      proposals.push({
        id: `rebal-${donor.category}-${target.category}-${proposals.length}`,
        fromCategory: donor.category,
        toCategory: target.category,
        amount: transferAmt,
        fromBeforeLimit,
        fromAfterLimit,
        toBeforeLimit,
        toAfterLimit,
        deficitType: target.pacingStatus === 'overbudget' ? 'overbudget' : 'overpace',
        reason:
          target.pacingStatus === 'overbudget'
            ? `Menutup defisit ${target.category} dari sisa aman ${donor.category} tanpa menambah total anggaran.`
            : `Menahan laju pengeluaran ${target.category} agar aman sampai akhir bulan dari surplus ${donor.category}.`,
      });

      donor.currentLimit = fromAfterLimit;
      donor.available -= transferAmt;
      runningTargetLimit = toAfterLimit;
      remainingNeed -= transferAmt;
    }
  }

  return proposals;
}

export function applyEnvelopeTransfer(
  budgets: CategoryBudget[],
  fromCategory: string,
  toCategory: string,
  amount: number
): { ok: boolean; error?: string; nextBudgets: CategoryBudget[]; appliedAmount: number } {
  const cleanAmount = roundToStep(Number(amount) || 0, 1);
  if (cleanAmount <= 0) {
    return {
      ok: false,
      error: 'Nominal perpindahan amplop harus lebih besar dari Rp 0.',
      nextBudgets: budgets,
      appliedAmount: 0,
    };
  }

  const fromIdx = budgets.findIndex(
    (b) => b.category.toLowerCase() === fromCategory.trim().toLowerCase()
  );
  const toIdx = budgets.findIndex(
    (b) => b.category.toLowerCase() === toCategory.trim().toLowerCase()
  );

  if (fromIdx === -1 || toIdx === -1) {
    return {
      ok: false,
      error: 'Kategori amplop sumber atau tujuan tidak ditemukan.',
      nextBudgets: budgets,
      appliedAmount: 0,
    };
  }

  if (fromIdx === toIdx) {
    return {
      ok: false,
      error: 'Amplop sumber dan tujuan harus berbeda.',
      nextBudgets: budgets,
      appliedAmount: 0,
    };
  }

  const source = budgets[fromIdx];
  if (source.limit < cleanAmount) {
    return {
      ok: false,
      error: `Limit amplop ${source.category} tidak cukup untuk digeser sebesar nominal tersebut.`,
      nextBudgets: budgets,
      appliedAmount: 0,
    };
  }

  const nextBudgets = budgets.map((b, idx) => {
    if (idx === fromIdx) return { ...b, limit: Math.max(0, b.limit - cleanAmount) };
    if (idx === toIdx) return { ...b, limit: b.limit + cleanAmount };
    return b;
  });

  return {
    ok: true,
    nextBudgets,
    appliedAmount: cleanAmount,
  };
}

export function applyBatchEnvelopeTransfers(
  budgets: CategoryBudget[],
  transfers: EnvelopeTransferInput[]
): { nextBudgets: CategoryBudget[]; appliedCount: number; totalMoved: number } {
  let working = budgets;
  let appliedCount = 0;
  let totalMoved = 0;

  for (const t of transfers) {
    const res = applyEnvelopeTransfer(working, t.fromCategory, t.toCategory, t.amount);
    if (res.ok) {
      working = res.nextBudgets;
      appliedCount += 1;
      totalMoved += res.appliedAmount;
    }
  }

  return {
    nextBudgets: working,
    appliedCount,
    totalMoved,
  };
}

export function evaluatePaydayCashSufficiency(
  liquidCash: number,
  remainingExpenseBudget: number,
  upcomingBillsTotal: number
): PaydayCashSufficiencyResult {
  const safeLiquid = Math.max(0, Number(liquidCash) || 0);
  const safeRemainingBudget = Math.max(0, Number(remainingExpenseBudget) || 0);
  const safeUpcomingBills = Math.max(0, Number(upcomingBillsTotal) || 0);
  const totalCommitments = safeRemainingBudget + safeUpcomingBills;
  const cashBuffer = safeLiquid - totalCommitments;
  const coveragePct =
    totalCommitments > 0 ? Math.min(999, Math.round((safeLiquid / totalCommitments) * 100)) : 100;

  let status: 'sufficient' | 'tight' | 'shortfall' = 'sufficient';
  if (cashBuffer < 0) {
    status = 'shortfall';
  } else if (totalCommitments > 0 && cashBuffer < totalCommitments * 0.15) {
    status = 'tight';
  }

  return {
    liquidCash: safeLiquid,
    remainingExpenseBudget: safeRemainingBudget,
    upcomingBillsTotal: safeUpcomingBills,
    totalCommitments,
    cashBuffer,
    coveragePct,
    status,
  };
}
