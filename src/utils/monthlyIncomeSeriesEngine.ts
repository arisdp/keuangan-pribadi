import { KprCoaMappingConfig, Transaction } from '../types';
import {
  CategoryNode,
  resolveCategoryReference,
  resolveDisplayCategoryName,
  stripLegacyCoaBracket,
} from '../categoryHierarchy';
import {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
} from './dateAndAmountUtils';
import {
  calculateIncomeStatementSummary,
  classifyTransaction,
  normalizeLedgerDateYYYYMMDD,
} from './accountingEngine';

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

const FULL_MONTHS_ID = [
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

export interface MonthlyCategoryTransactionItem {
  id: string;
  date: string;
  description: string;
  accountId: string;
  amount: number;
  isKprInterestSplit?: boolean;
  isAdjustment?: boolean;
}

export interface MonthlyIncomeCategoryBreakdown {
  categoryId?: string;
  category: string;
  amount: number;
  percentage: number;
  transactions: MonthlyCategoryTransactionItem[];
}

export interface MonthlyIncomeStatementPoint {
  monthKey: string;
  month: number;
  year: number;
  monthLabel: string;
  fullMonthLabel: string;
  totalIncome: number;
  totalExpense: number;
  netProfitLoss: number;
  marginPct: number;
  kprInterestExpense: number;
  txCount: number;
  incomeCategories: MonthlyIncomeCategoryBreakdown[];
  expenseCategories: MonthlyIncomeCategoryBreakdown[];
}

export interface MonthlyIncomeStatementSeriesResult {
  months: MonthlyIncomeStatementPoint[];
  totalIncome6M: number;
  totalExpense6M: number;
  netProfitLoss6M: number;
  avgMarginPct6M: number;
  surplusMonthsCount: number;
  deficitMonthsCount: number;
}

/**
 * Menghitung Laporan Laba-Rugi bulanan selama N bulan terakhir (default 6 bulan)
 * 100% berbasis Kategori (durable `categoryId` + `masterCategories`) tanpa label kode COA.
 * Menjamin Σ incomeCategories === totalIncome dan Σ expenseCategories === totalExpense hingga Rp 0.
 */
export function calculateMonthlyIncomeStatementSeries(
  transactions: Transaction[],
  kprCoaMapping?: KprCoaMappingConfig,
  monthsBack: number = 6,
  preIndexedByMonth?: Map<string, ReadonlyArray<{ tx: Transaction }>>,
  masterCategories?: CategoryNode[]
): MonthlyIncomeStatementSeriesResult {
  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const count = Math.max(1, Math.min(24, Math.round(monthsBack)));
  const now = new Date();
  const baseYear = now.getFullYear();
  const baseMonth = now.getMonth();

  const bucketMap = new Map<string, Transaction[]>();
  const orderedSlots: Array<{
    monthKey: string;
    month: number;
    year: number;
    monthLabel: string;
    fullMonthLabel: string;
  }> = [];

  for (let i = count - 1; i >= 0; i--) {
    const dt = new Date(baseYear, baseMonth - i, 1);
    const y = dt.getFullYear();
    const mIdx = dt.getMonth();
    const monthKey = `${y}-${String(mIdx + 1).padStart(2, '0')}`;
    orderedSlots.push({
      monthKey,
      month: mIdx + 1,
      year: y,
      monthLabel: `${SHORT_MONTHS_ID[mIdx]} '${String(y).slice(-2)}`,
      fullMonthLabel: `${FULL_MONTHS_ID[mIdx]} ${y}`,
    });
    if (preIndexedByMonth) {
      const preEntries = preIndexedByMonth.get(monthKey);
      bucketMap.set(
        monthKey,
        preEntries ? preEntries.map((entry) => entry.tx) : []
      );
    } else {
      bucketMap.set(monthKey, []);
    }
  }

  if (!preIndexedByMonth) {
    for (const tx of safeTxs) {
      if (!tx || !tx.date) continue;
      const norm = normalizeLedgerDateYYYYMMDD(tx.date);
      if (!norm) continue;
      const mKey = norm.slice(0, 7);
      const bucket = bucketMap.get(mKey);
      if (bucket) {
        bucket.push(tx);
      }
    }
  }

  const resolveBucketKey = (
    rawCategoryId: string | undefined,
    rawCategoryName: string | undefined,
    txTypeHint: 'income' | 'expense',
    fallbackLabel: string
  ): { key: string; categoryId?: string; label: string } => {
    const cleaned = stripLegacyCoaBracket(rawCategoryName || '') || fallbackLabel;
    if (masterCategories && masterCategories.length > 0) {
      const resolved = resolveCategoryReference(
        { categoryId: rawCategoryId, category: cleaned, type: txTypeHint },
        masterCategories
      );
      if (resolved.isMatched && resolved.categoryId) {
        return {
          key: `id:${resolved.categoryId}`,
          categoryId: resolved.categoryId,
          label: resolved.displayName,
        };
      }
      const displayName = resolveDisplayCategoryName(
        rawCategoryId,
        cleaned,
        masterCategories
      );
      return {
        key: `name:${displayName.toLowerCase()}`,
        categoryId: rawCategoryId,
        label: displayName,
      };
    }
    return {
      key: rawCategoryId ? `id:${rawCategoryId}` : `name:${cleaned.toLowerCase()}`,
      categoryId: rawCategoryId,
      label: cleaned,
    };
  };

  const months: MonthlyIncomeStatementPoint[] = orderedSlots.map((slot) => {
    const monthTxs = bucketMap.get(slot.monthKey) || [];
    const summary = calculateIncomeStatementSummary(monthTxs, masterCategories);

    const incomeBuckets = new Map<
      string,
      { categoryId?: string; label: string; amount: number; transactions: MonthlyCategoryTransactionItem[] }
    >();
    const expenseBuckets = new Map<
      string,
      { categoryId?: string; label: string; amount: number; transactions: MonthlyCategoryTransactionItem[] }
    >();

    const addBucketItem = (
      side: 'income' | 'expense',
      rawCategoryId: string | undefined,
      rawCategoryName: string | undefined,
      fallbackLabel: string,
      signedAmount: number,
      item?: MonthlyCategoryTransactionItem
    ) => {
      if (Math.abs(signedAmount) < 0.005) return;
      const { key, categoryId, label } = resolveBucketKey(
        rawCategoryId,
        rawCategoryName,
        side,
        fallbackLabel
      );
      const targetMap = side === 'income' ? incomeBuckets : expenseBuckets;
      let bucket = targetMap.get(key);
      if (!bucket) {
        bucket = { categoryId, label, amount: 0, transactions: [] };
        targetMap.set(key, bucket);
      }
      bucket.amount += signedAmount;
      if (item) bucket.transactions.push(item);
    };

    for (const tx of monthTxs) {
      const amt = normalizeAbsAmount(tx.amount);
      if (amt <= 0) continue;
      const normDate = normalizeLedgerDateYYYYMMDD(tx.date) || tx.date;
      const nature = classifyTransaction(tx, masterCategories);

      if (nature === 'operating_income') {
        addBucketItem(
          'income',
          tx.categoryId,
          tx.category,
          'Pendapatan Lainnya',
          amt,
          {
            id: tx.id,
            date: normDate,
            description: tx.description || tx.category || 'Pendapatan',
            accountId: tx.accountId,
            amount: amt,
            isAdjustment: tx.isAdjustment,
          }
        );
      } else if (nature === 'operating_expense') {
        addBucketItem(
          'expense',
          tx.categoryId,
          tx.category,
          'Pengeluaran Lainnya',
          amt,
          {
            id: tx.id,
            date: normDate,
            description: tx.description || tx.category || 'Pengeluaran',
            accountId: tx.accountId,
            amount: amt,
            isAdjustment: tx.isAdjustment,
          }
        );
      } else if (nature === 'debt_principal_pay' && tx.linkedKprBreakdown) {
        const { interestPart } = normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown);
        if (interestPart > 0) {
          const baseCat =
            tx.linkedKprBreakdown.interestCategory ||
            kprCoaMapping?.interestExpenseCategory ||
            'Beban Bunga KPR';
          addBucketItem(
            'expense',
            tx.linkedKprBreakdown.interestCategoryId,
            baseCat,
            'Beban Bunga KPR',
            interestPart,
            {
              id: `${tx.id}-kpr-int`,
              date: normDate,
              description: tx.description
                ? `${tx.description} (Porsi Bunga)`
                : `${stripLegacyCoaBracket(baseCat)} (Porsi Bunga)`,
              accountId: tx.accountId,
              amount: interestPart,
              isKprInterestSplit: true,
            }
          );
        }
      } else if (nature === 'debt_proceeds' && tx.debtDisbursementMode === 'direct_expense') {
        addBucketItem(
          'expense',
          tx.categoryId,
          tx.category,
          'Beban Dibiayai Pinjaman',
          amt,
          {
            id: tx.id,
            date: normDate,
            description: tx.description || tx.category || 'Beban Dibiayai Pinjaman',
            accountId: tx.accountId,
            amount: amt,
            isAdjustment: tx.isAdjustment,
          }
        );
      } else if (nature === 'non_cash_adjustment') {
        if (
          tx.adjustmentType === 'reconciliation' &&
          Boolean(tx.reconciliationEvidenceReference?.trim()) &&
          Boolean(tx.reconciliationEvidenceConfirmedAt)
        ) {
          addBucketItem(
            tx.type === 'income' ? 'income' : 'expense',
            tx.categoryId,
            tx.category,
            'Penyesuaian Rekonsiliasi Terkonfirmasi',
            amt,
            {
              id: tx.id,
              date: normDate,
              description: tx.description || tx.category || 'Penyesuaian Rekonsiliasi',
              accountId: tx.accountId,
              amount: amt,
              isAdjustment: true,
            }
          );
        } else if (tx.adjustmentType === 'subledger_posting') {
          if (tx.financialImpact === 'expense' || (!tx.financialImpact && (tx.coaDebitCode || '').startsWith('5'))) {
            addBucketItem('expense', tx.categoryId, tx.category, 'Koreksi Beban', amt, {
              id: tx.id,
              date: normDate,
              description: tx.description || tx.category,
              accountId: tx.accountId,
              amount: amt,
              isAdjustment: true,
            });
          } else if (tx.financialImpact === 'expense_reversal' || (!tx.financialImpact && (tx.coaCreditCode || '').startsWith('5'))) {
            addBucketItem('expense', tx.categoryId, tx.category, 'Koreksi Pengurang Beban', -amt, {
              id: tx.id,
              date: normDate,
              description: tx.description || tx.category,
              accountId: tx.accountId,
              amount: -amt,
              isAdjustment: true,
            });
          } else if (tx.financialImpact === 'income' || (!tx.financialImpact && (tx.coaCreditCode || '').startsWith('4'))) {
            addBucketItem('income', tx.categoryId, tx.category, 'Koreksi Pemasukan', amt, {
              id: tx.id,
              date: normDate,
              description: tx.description || tx.category,
              accountId: tx.accountId,
              amount: amt,
              isAdjustment: true,
            });
          } else if (tx.financialImpact === 'income_reversal' || (!tx.financialImpact && (tx.coaDebitCode || '').startsWith('4'))) {
            addBucketItem('income', tx.categoryId, tx.category, 'Koreksi Pengurang Pemasukan', -amt, {
              id: tx.id,
              date: normDate,
              description: tx.description || tx.category,
              accountId: tx.accountId,
              amount: -amt,
              isAdjustment: true,
            });
          }
        } else if (tx.adjustmentType === 'reversal') {
          const catLowerRev = (tx.category || '').toLowerCase();
          const descLowerRev = (tx.description || '').toLowerCase();
          const isDepOrAccrual =
            tx.coaCreditCode === '5950' ||
            tx.coaCreditCode === '5960' ||
            tx.coaCreditCode === '5810' ||
            catLowerRev.includes('penyusutan') ||
            catLowerRev.includes('depresiasi') ||
            catLowerRev.includes('akrual bunga') ||
            descLowerRev.includes('penyusutan') ||
            descLowerRev.includes('depresiasi') ||
            descLowerRev.includes('akrual bunga');
          // Non-cash dep & accrual reversals are reflected cleanly via netNonCashDep / netNonCashAccruedInt below
          if (!isDepOrAccrual) {
            if (tx.financialImpact === 'expense_reversal' || (!tx.financialImpact && (tx.coaCreditCode || '').startsWith('5'))) {
              addBucketItem('expense', tx.categoryId, tx.category, 'Pembalik Beban', -amt, {
                id: tx.id,
                date: normDate,
                description: tx.description || tx.category,
                accountId: tx.accountId,
                amount: -amt,
                isAdjustment: true,
              });
            } else if (tx.financialImpact === 'income_reversal' || (!tx.financialImpact && (tx.coaDebitCode || '').startsWith('4'))) {
              addBucketItem('income', tx.categoryId, tx.category, 'Pembalik Pemasukan', -amt, {
                id: tx.id,
                date: normDate,
                description: tx.description || tx.category,
                accountId: tx.accountId,
                amount: -amt,
                isAdjustment: true,
              });
            }
          }
        }
      }
    }

    const netNonCashDep = summary.nonCashDepreciation;
    const netNonCashAccruedInt = summary.nonCashAccruedInterest;
    const totalIncome = summary.operatingIncome + summary.investmentDisposalGain;
    const totalExpense =
      summary.operatingExpense +
      summary.investmentDisposalLoss +
      netNonCashDep +
      netNonCashAccruedInt;

    if (summary.investmentDisposalGain > 0) {
      addBucketItem('income', undefined, 'Keuntungan Pelepasan Investasi', 'Keuntungan Pelepasan Investasi', summary.investmentDisposalGain);
    }
    if (summary.investmentDisposalLoss > 0) {
      addBucketItem('expense', undefined, 'Kerugian Pelepasan Investasi', 'Kerugian Pelepasan Investasi', summary.investmentDisposalLoss);
    }
    if (summary.investmentSellFees > 0) {
      addBucketItem('expense', undefined, 'Biaya Broker & Pajak Penjualan Investasi', 'Biaya Broker & Pajak Penjualan Investasi', summary.investmentSellFees);
    }
    if (Math.abs(netNonCashDep) > 0.005) {
      addBucketItem('expense', undefined, 'Penyusutan & Penyesuaian Non-Kas', 'Penyusutan & Penyesuaian Non-Kas', netNonCashDep);
    }
    if (Math.abs(netNonCashAccruedInt) > 0.005) {
      addBucketItem('expense', undefined, 'Akrual Bunga Pinjaman', 'Akrual Bunga Pinjaman', netNonCashAccruedInt);
    }

    const netProfitLoss = totalIncome - totalExpense;
    const marginPct = totalIncome > 0 ? (netProfitLoss / totalIncome) * 100 : 0;

    const sortByDateDesc = (a: MonthlyCategoryTransactionItem, b: MonthlyCategoryTransactionItem) =>
      b.date.localeCompare(a.date);

    const incomeCategories: MonthlyIncomeCategoryBreakdown[] = Array.from(incomeBuckets.values())
      .filter((b) => Math.abs(b.amount) > 0.005)
      .map((b) => ({
        categoryId: b.categoryId,
        category: b.label,
        amount: b.amount,
        percentage: totalIncome > 0 ? (b.amount / totalIncome) * 100 : 0,
        transactions: b.transactions.slice().sort(sortByDateDesc),
      }))
      .sort((a, b) => b.amount - a.amount);

    const expenseCategories: MonthlyIncomeCategoryBreakdown[] = Array.from(expenseBuckets.values())
      .filter((b) => Math.abs(b.amount) > 0.005)
      .map((b) => ({
        categoryId: b.categoryId,
        category: b.label,
        amount: b.amount,
        percentage: totalExpense > 0 ? (b.amount / totalExpense) * 100 : 0,
        transactions: b.transactions.slice().sort(sortByDateDesc),
      }))
      .sort((a, b) => b.amount - a.amount);

    return {
      monthKey: slot.monthKey,
      month: slot.month,
      year: slot.year,
      monthLabel: slot.monthLabel,
      fullMonthLabel: slot.fullMonthLabel,
      totalIncome,
      totalExpense,
      netProfitLoss,
      marginPct,
      kprInterestExpense: summary.kprInterestExpense,
      txCount: monthTxs.length,
      incomeCategories,
      expenseCategories,
    };
  });

  const totalIncome6M = months.reduce((s, m) => s + m.totalIncome, 0);
  const totalExpense6M = months.reduce((s, m) => s + m.totalExpense, 0);
  const netProfitLoss6M = totalIncome6M - totalExpense6M;
  const avgMarginPct6M = totalIncome6M > 0 ? (netProfitLoss6M / totalIncome6M) * 100 : 0;
  const surplusMonthsCount = months.filter((m) => m.netProfitLoss > 0).length;
  const deficitMonthsCount = months.filter((m) => m.netProfitLoss < 0).length;

  return {
    months,
    totalIncome6M,
    totalExpense6M,
    netProfitLoss6M,
    avgMarginPct6M,
    surplusMonthsCount,
    deficitMonthsCount,
  };
}
