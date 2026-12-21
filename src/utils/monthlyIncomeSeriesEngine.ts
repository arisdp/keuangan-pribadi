import { KprCoaMappingConfig, Transaction } from '../types';
import {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
} from './dateAndAmountUtils';
import {
  calculateIncomeStatementSummary,
  classifyTransaction,
  isOperatingExpense,
  isOperatingIncome,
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
 * menggunakan klasifikasi operasional standar (memisahkan transfer internal & pokok utang,
 * serta memasukkan porsi bunga KPR sebagai beban operasional).
 */
export function calculateMonthlyIncomeStatementSeries(
  transactions: Transaction[],
  kprCoaMapping?: KprCoaMappingConfig,
  monthsBack: number = 6,
  preIndexedByMonth?: Map<string, ReadonlyArray<{ tx: Transaction }>>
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

  const months: MonthlyIncomeStatementPoint[] = orderedSlots.map((slot) => {
    const monthTxs = bucketMap.get(slot.monthKey) || [];
    const summary = calculateIncomeStatementSummary(monthTxs);

    const incomeMap: Record<string, number> = {};
    const expenseMap: Record<string, number> = {};
    const incomeTxMap: Record<string, MonthlyCategoryTransactionItem[]> = {};
    const expenseTxMap: Record<string, MonthlyCategoryTransactionItem[]> = {};

    for (const tx of monthTxs) {
      const amt = normalizeAbsAmount(tx.amount);
      const normDate = normalizeLedgerDateYYYYMMDD(tx.date) || tx.date;
      if (isOperatingIncome(tx)) {
        const cat = tx.category || 'Pendapatan Lainnya';
        incomeMap[cat] = (incomeMap[cat] || 0) + amt;
        if (!incomeTxMap[cat]) incomeTxMap[cat] = [];
        incomeTxMap[cat].push({
          id: tx.id,
          date: normDate,
          description: tx.description || cat,
          accountId: tx.accountId,
          amount: amt,
          isAdjustment: tx.isAdjustment,
        });
      } else if (isOperatingExpense(tx)) {
        const cat = tx.category || 'Pengeluaran Lainnya';
        expenseMap[cat] = (expenseMap[cat] || 0) + amt;
        if (!expenseTxMap[cat]) expenseTxMap[cat] = [];
        expenseTxMap[cat].push({
          id: tx.id,
          date: normDate,
          description: tx.description || cat,
          accountId: tx.accountId,
          amount: amt,
          isAdjustment: tx.isAdjustment,
        });
      } else if (classifyTransaction(tx) === 'debt_principal_pay' && tx.linkedKprBreakdown) {
        const { interestPart } = normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown);
        if (interestPart > 0) {
          const coaCode =
            tx.linkedKprBreakdown.interestCoaCode || kprCoaMapping?.interestExpenseCode || '5810';
          const baseCat =
            tx.linkedKprBreakdown.interestCategory ||
            kprCoaMapping?.interestExpenseCategory ||
            'Beban Bunga KPR';
          const interestCat = `${baseCat} [${coaCode}]`;
          expenseMap[interestCat] = (expenseMap[interestCat] || 0) + interestPart;
          if (!expenseTxMap[interestCat]) expenseTxMap[interestCat] = [];
          expenseTxMap[interestCat].push({
            id: `${tx.id}-kpr-int`,
            date: normDate,
            description: tx.description ? `${tx.description} (Porsi Bunga)` : `${baseCat} (Porsi Bunga)`,
            accountId: tx.accountId,
            amount: interestPart,
            isKprInterestSplit: true,
          });
        }
      } else if (classifyTransaction(tx) === 'debt_proceeds' && tx.debtDisbursementMode === 'direct_expense') {
        const cat = tx.category || 'Beban Dibiayai Pinjaman';
        expenseMap[cat] = (expenseMap[cat] || 0) + amt;
        if (!expenseTxMap[cat]) expenseTxMap[cat] = [];
        expenseTxMap[cat].push({
          id: tx.id,
          date: normDate,
          description: tx.description || cat,
          accountId: tx.accountId,
          amount: amt,
          isAdjustment: tx.isAdjustment,
        });
      } else if (
        classifyTransaction(tx) === 'non_cash_adjustment' &&
        tx.adjustmentType === 'reconciliation' &&
        Boolean(tx.reconciliationEvidenceReference?.trim()) &&
        Boolean(tx.reconciliationEvidenceConfirmedAt)
      ) {
        const cat = tx.category || 'Penyesuaian Rekonsiliasi Terkonfirmasi';
        const targetMap = tx.type === 'income' ? incomeMap : expenseMap;
        const targetTxMap = tx.type === 'income' ? incomeTxMap : expenseTxMap;
        targetMap[cat] = (targetMap[cat] || 0) + amt;
        if (!targetTxMap[cat]) targetTxMap[cat] = [];
        targetTxMap[cat].push({
          id: tx.id,
          date: normDate,
          description: tx.description || cat,
          accountId: tx.accountId,
          amount: amt,
          isAdjustment: true,
        });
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
      incomeMap['Keuntungan Pelepasan Investasi [4320]'] =
        (incomeMap['Keuntungan Pelepasan Investasi [4320]'] || 0) + summary.investmentDisposalGain;
    }
    if (summary.investmentDisposalLoss > 0) {
      expenseMap['Kerugian Pelepasan Investasi [5970]'] =
        (expenseMap['Kerugian Pelepasan Investasi [5970]'] || 0) + summary.investmentDisposalLoss;
    }
    if (summary.investmentSellFees > 0) {
      expenseMap['Biaya Broker & Pajak Penjualan Investasi [5910]'] =
        (expenseMap['Biaya Broker & Pajak Penjualan Investasi [5910]'] || 0) + summary.investmentSellFees;
    }
    if (Math.abs(netNonCashDep) > 0.005) {
      expenseMap['Penyusutan & Penyesuaian Non-Kas [5950/5960]'] =
        (expenseMap['Penyusutan & Penyesuaian Non-Kas [5950/5960]'] || 0) + netNonCashDep;
    }
    if (Math.abs(netNonCashAccruedInt) > 0.005) {
      expenseMap['Akrual Bunga Pinjaman [5810]'] =
        (expenseMap['Akrual Bunga Pinjaman [5810]'] || 0) + netNonCashAccruedInt;
    }
    const netProfitLoss = totalIncome - totalExpense;
    const marginPct = totalIncome > 0 ? (netProfitLoss / totalIncome) * 100 : 0;

    const sortByDateDesc = (a: MonthlyCategoryTransactionItem, b: MonthlyCategoryTransactionItem) =>
      b.date.localeCompare(a.date);

    const incomeCategories: MonthlyIncomeCategoryBreakdown[] = Object.entries(incomeMap)
      .map(([category, amount]) => ({
        category,
        amount,
        percentage: totalIncome > 0 ? (amount / totalIncome) * 100 : 0,
        transactions: (incomeTxMap[category] || []).slice().sort(sortByDateDesc),
      }))
      .sort((a, b) => b.amount - a.amount);

    const expenseCategories: MonthlyIncomeCategoryBreakdown[] = Object.entries(expenseMap)
      .map(([category, amount]) => ({
        category,
        amount,
        percentage: totalExpense > 0 ? (amount / totalExpense) * 100 : 0,
        transactions: (expenseTxMap[category] || []).slice().sort(sortByDateDesc),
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
