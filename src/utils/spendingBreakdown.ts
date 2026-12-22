import {
  CategoryNode,
  flattenCategoryHierarchy,
  resolveCategoryReference,
  resolveDisplayCategoryName,
  stripLegacyCoaBracket,
} from '../categoryHierarchy';
import { CategoryBudget, KprCoaMappingConfig, Transaction } from '../types';
import {
  classifyTransaction,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  normalizeLedgerDateYYYYMMDD,
} from './accountingEngine';

const INDONESIAN_MONTH_NAMES = [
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

/**
 * Curated 8-color editorial palette with strong perceptual separation
 * (avoids neon / generic purple gradient clichés).
 */
export const SPENDING_BREAKDOWN_PALETTE = [
  '#0f766e', // Deep Teal
  '#2563eb', // Royal Blue
  '#d97706', // Amber
  '#e11d48', // Crimson Rose
  '#4f46e5', // Indigo
  '#059669', // Emerald
  '#0891b2', // Cyan Slate
  '#475569', // Slate
] as const;

export const OTHERS_SLICE_COLOR = '#94a3b8';

export interface SpendingBreakdownCategoryItem {
  name: string;
  amount: number;
  percentage: number;
  transactionCount: number;
  color: string;
  /** Index in `chartSlices` that represents this category (either its own slice or the grouped "Lainnya" slice). */
  chartSliceIndex: number;
  isGroupedInOthers: boolean;
}

export interface SpendingBreakdownChartSlice {
  name: string;
  amount: number;
  percentage: number;
  transactionCount: number;
  color: string;
  isOthersGroup: boolean;
  groupedCategoryCount: number;
}

export interface CurrentMonthSpendingBreakdown {
  monthKey: string;
  periodLabel: string;
  totalExpenses: number;
  totalTransactions: number;
  categories: SpendingBreakdownCategoryItem[];
  chartSlices: SpendingBreakdownChartSlice[];
}

const MAX_DISTINCT_DONUT_SLICES = 7;

/**
 * Aggregates all operating expenses for the current local calendar month
 * (or the calendar month of `referenceDate`), grouped by category.
 *
 * Consistent with the app's AccountingEngine:
 * - Includes `operating_expense` transactions
 * - Includes KPR/loan interest components on `debt_principal_pay` (`linkedKprBreakdown.interestPart`)
 * - Includes `debt_proceeds` disbursed directly as an expense (`debtDisbursementMode === 'direct_expense'`)
 * - Excludes internal transfers, debt principal repayments, investments, savings, and non-cash adjustments
 */
export function buildCurrentMonthSpendingBreakdown(
  transactions: Transaction[],
  kprCoaMapping?: KprCoaMappingConfig,
  referenceDate: Date = new Date(),
  masterCategories?: CategoryNode[]
): CurrentMonthSpendingBreakdown {
  const year = referenceDate.getFullYear();
  const monthIdx = referenceDate.getMonth();
  const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  const periodLabel = `${INDONESIAN_MONTH_NAMES[monthIdx]} ${year}`;

  const bucketMap = new Map<
    string,
    { displayName: string; amount: number; transactionCount: number }
  >();

  let totalTransactions = 0;

  const addExpenseEntry = (
    rawCategory: string,
    amount: number,
    rawCategoryId?: string
  ) => {
    if (amount <= 0) return;
    const cleaned = stripLegacyCoaBracket(rawCategory || '') || 'Lainnya';
    let displayName = cleaned;
    let key = cleaned.toLowerCase();

    if (masterCategories && masterCategories.length > 0) {
      const resolved = resolveCategoryReference(
        { categoryId: rawCategoryId, category: cleaned, type: 'expense' },
        masterCategories
      );
      if (resolved.isMatched && resolved.categoryId) {
        displayName = resolved.displayName;
        key = `id:${resolved.categoryId}`;
      } else {
        displayName = resolveDisplayCategoryName(rawCategoryId, cleaned, masterCategories);
        key = `name:${displayName.toLowerCase()}`;
      }
    } else if (rawCategoryId) {
      key = `id:${rawCategoryId}`;
    }

    const existing = bucketMap.get(key);
    if (existing) {
      existing.amount += amount;
      existing.transactionCount += 1;
    } else {
      bucketMap.set(key, {
        displayName,
        amount,
        transactionCount: 1,
      });
    }
    totalTransactions += 1;
  };

  (transactions || []).forEach((tx) => {
    if (!tx || !tx.date) return;
    const txMonthKey = normalizeLedgerDateYYYYMMDD(tx.date).slice(0, 7);
    if (txMonthKey !== monthKey) return;

    const amt = normalizeAbsAmount(tx.amount);
    if (amt <= 0) return;

    const nature = classifyTransaction(tx, masterCategories);

    if (nature === 'operating_expense') {
      addExpenseEntry(tx.category || 'Lainnya', amt, tx.categoryId);
    } else if (nature === 'debt_principal_pay' && tx.linkedKprBreakdown) {
      const { interestPart } = normalizeDebtPaymentBreakdown(amt, tx.linkedKprBreakdown);
      if (interestPart > 0) {
        const interestCat =
          tx.linkedKprBreakdown.interestCategory ||
          kprCoaMapping?.interestExpenseCategory ||
          'Beban Bunga KPR';
        addExpenseEntry(interestCat, interestPart, tx.linkedKprBreakdown.interestCategoryId);
      }
    } else if (nature === 'debt_proceeds' && tx.debtDisbursementMode === 'direct_expense') {
      addExpenseEntry(tx.category || 'Beban Pinjaman', amt, tx.categoryId);
    } else if (nature === 'investment_sell') {
      const sellFee = normalizeAbsAmount(tx.investmentFeeOrTax);
      if (sellFee > 0) {
        addExpenseEntry('Biaya Transaksi & Pajak Investasi', sellFee);
      }
    } else if (
      nature === 'non_cash_adjustment' &&
      tx.adjustmentType === 'reconciliation' &&
      tx.type !== 'income' &&
      Boolean(tx.reconciliationEvidenceReference?.trim()) &&
      Boolean(tx.reconciliationEvidenceConfirmedAt)
    ) {
      addExpenseEntry(tx.category || 'Penyesuaian Rekonsiliasi', amt, tx.categoryId);
    }
  });

  const sortedRaw = Array.from(bucketMap.values()).sort(
    (a, b) => b.amount - a.amount || a.displayName.localeCompare(b.displayName)
  );

  const totalExpenses = Math.round(
    sortedRaw.reduce((sum, item) => sum + item.amount, 0)
  );

  const shouldGroupTail = sortedRaw.length > MAX_DISTINCT_DONUT_SLICES + 1;
  const distinctCount = shouldGroupTail ? MAX_DISTINCT_DONUT_SLICES : sortedRaw.length;

  const categories: SpendingBreakdownCategoryItem[] = sortedRaw.map((entry, idx) => {
    const roundedAmount = Math.round(entry.amount);
    const percentage =
      totalExpenses > 0 ? Math.round((roundedAmount / totalExpenses) * 1000) / 10 : 0;
    const isGroupedInOthers = shouldGroupTail && idx >= distinctCount;
    const color = isGroupedInOthers
      ? OTHERS_SLICE_COLOR
      : SPENDING_BREAKDOWN_PALETTE[idx % SPENDING_BREAKDOWN_PALETTE.length];

    return {
      name: entry.displayName,
      amount: roundedAmount,
      percentage,
      transactionCount: entry.transactionCount,
      color,
      chartSliceIndex: isGroupedInOthers ? distinctCount : idx,
      isGroupedInOthers,
    };
  });

  const chartSlices: SpendingBreakdownChartSlice[] = categories
    .slice(0, distinctCount)
    .map((cat) => ({
      name: cat.name,
      amount: cat.amount,
      percentage: cat.percentage,
      transactionCount: cat.transactionCount,
      color: cat.color,
      isOthersGroup: false,
      groupedCategoryCount: 1,
    }));

  if (shouldGroupTail) {
    const tailItems = categories.slice(distinctCount);
    const tailAmount = tailItems.reduce((sum, item) => sum + item.amount, 0);
    const tailTxCount = tailItems.reduce((sum, item) => sum + item.transactionCount, 0);
    const tailPct =
      totalExpenses > 0 ? Math.round((tailAmount / totalExpenses) * 1000) / 10 : 0;

    chartSlices.push({
      name: `Lainnya (${tailItems.length} kategori)`,
      amount: tailAmount,
      percentage: tailPct,
      transactionCount: tailTxCount,
      color: OTHERS_SLICE_COLOR,
      isOthersGroup: true,
      groupedCategoryCount: tailItems.length,
    });
  }

  return {
    monthKey,
    periodLabel,
    totalExpenses,
    totalTransactions,
    categories,
    chartSlices,
  };
}

export interface UnbudgetedCategorySuggestion {
  name: string;
  source: 'master' | 'history';
  recentMonthlyAvg: number;
  currentMonthSpent: number;
}

/**
 * Returns a deduplicated list of categories matching `budgetType` that do not yet
 * have an entry in `budgets`, enriched with recent monthly spending/activity hints
 * so users can pick an existing category or type a custom name in the Add Budget modal.
 */
export function getUnbudgetedCategorySuggestions(
  masterCategories: CategoryNode[],
  transactions: Transaction[],
  budgets: CategoryBudget[],
  budgetType: 'expense' | 'saving' | 'investment' = 'expense',
  referenceDate: Date = new Date()
): UnbudgetedCategorySuggestion[] {
  const existingBudgetKeys = new Set(
    (budgets || []).map((b) =>
      resolveDisplayCategoryName(b.categoryId, b.category || '', masterCategories)
        .trim()
        .toLowerCase()
    )
  );
  const existingBudgetCategoryIds = new Set(
    (budgets || []).map((b) => b.categoryId).filter((id): id is string => Boolean(id))
  );

  // Build 3-month window for reference average + current month total
  const refYear = referenceDate.getFullYear();
  const refMonthIdx = referenceDate.getMonth();
  const currentMonthKey = `${refYear}-${String(refMonthIdx + 1).padStart(2, '0')}`;
  const recent3MonthKeys = new Set<string>();
  for (let i = 0; i < 3; i++) {
    const d = new Date(refYear, refMonthIdx - i, 1);
    recent3MonthKeys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }

  const candidateMap = new Map<
    string,
    {
      name: string;
      source: 'master' | 'history';
      monthTotals: Map<string, number>;
      currentMonthSpent: number;
    }
  >();

  // 1. Collect from master category hierarchy matching the selected budgetType (excluding archived items)
  if (masterCategories && masterCategories.length > 0) {
    const flatNodes = flattenCategoryHierarchy(masterCategories);
    flatNodes.forEach((node) => {
      if (!node || !node.name || node.isArchived) return;
      if (node.type === 'type') return;
      if (node.transactionType && node.transactionType !== budgetType) return;
      if (!node.transactionType && budgetType !== 'expense') return;

      const trimmed = node.name.trim();
      const key = trimmed.toLowerCase();
      if (
        !trimmed ||
        existingBudgetKeys.has(key) ||
        existingBudgetCategoryIds.has(node.id) ||
        candidateMap.has(key)
      ) {
        return;
      }

      candidateMap.set(key, {
        name: trimmed,
        source: 'master',
        monthTotals: new Map(),
        currentMonthSpent: 0,
      });
    });
  }

  // 2. Enrich with real transaction history & discover unbudgeted categories from history
  (transactions || []).forEach((tx) => {
    if (!tx || !tx.category || !tx.date) return;
    const nature = classifyTransaction(tx, masterCategories);
    if (nature === 'internal_transfer' || nature === 'non_cash_adjustment') return;

    const matchesType =
      (budgetType === 'expense' && nature === 'operating_expense') ||
      (budgetType === 'saving' && tx.type === 'saving') ||
      (budgetType === 'investment' && tx.type === 'investment');

    if (!matchesType) return;

    const displayName = resolveDisplayCategoryName(
      tx.categoryId,
      tx.category,
      masterCategories
    ).trim();
    const key = displayName.toLowerCase();
    if (
      !displayName ||
      existingBudgetKeys.has(key) ||
      (tx.categoryId && existingBudgetCategoryIds.has(tx.categoryId))
    ) {
      return;
    }

    let entry = candidateMap.get(key);
    if (!entry) {
      entry = {
        name: displayName,
        source: 'history',
        monthTotals: new Map(),
        currentMonthSpent: 0,
      };
      candidateMap.set(key, entry);
    }

    const amt = normalizeAbsAmount(tx.amount);
    const txMonthKey = normalizeLedgerDateYYYYMMDD(tx.date).slice(0, 7);
    if (recent3MonthKeys.has(txMonthKey)) {
      entry.monthTotals.set(txMonthKey, (entry.monthTotals.get(txMonthKey) || 0) + amt);
    }
    if (txMonthKey === currentMonthKey) {
      entry.currentMonthSpent += amt;
    }
  });

  return Array.from(candidateMap.values())
    .map((entry) => {
      const activeMonths = entry.monthTotals.size;
      const sum3Months = Array.from(entry.monthTotals.values()).reduce((s, v) => s + v, 0);
      const recentMonthlyAvg = activeMonths > 0 ? Math.round(sum3Months / activeMonths) : 0;
      return {
        name: entry.name,
        source: entry.source,
        recentMonthlyAvg,
        currentMonthSpent: Math.round(entry.currentMonthSpent),
      };
    })
    .sort((a, b) => {
      // Prioritize categories with actual recent activity first, then alphabetical
      if (b.recentMonthlyAvg !== a.recentMonthlyAvg) {
        return b.recentMonthlyAvg - a.recentMonthlyAvg;
      }
      return a.name.localeCompare(b.name, 'id-ID');
    });
}
