import { Account, Transaction } from '../types';
import {
  getLiquidAccounts,
  getTransactionAccountDelta,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  toLocalYYYYMMDD,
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

export interface CashBankMonthlyTrendPoint {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g., "Des '26"
  fullMonthLabel: string; // e.g., "Desember 2026"
  cutoffDate: string; // YYYY-MM-DD
  cashBalance: number;
  bankBalance: number;
  eWalletBalance: number;
  totalBalance: number;
  monthlyInflow: number;
  monthlyOutflow: number;
  monthlyNetFlow: number;
  deltaFromPrev: number;
  deltaPctFromPrev: number | null;
  transactionCount: number;
}

export interface CashBankTrend6MonthsResult {
  points: CashBankMonthlyTrendPoint[];
  hasLiquidAccounts: boolean;
  hasCashAccounts: boolean;
  hasBankAccounts: boolean;
  hasEWalletAccounts: boolean;
  cashAccountCount: number;
  bankAccountCount: number;
  eWalletAccountCount: number;
  totalLiquidAccountCount: number;
  currentTotalBalance: number;
  currentCashBalance: number;
  currentBankBalance: number;
  currentEWalletBalance: number;
  sixMonthDelta: number;
  sixMonthDeltaPct: number | null;
  momDelta: number;
  momDeltaPct: number | null;
  averageTotalBalance: number;
  highestPoint: CashBankMonthlyTrendPoint | null;
  lowestPoint: CashBankMonthlyTrendPoint | null;
  hasNegativeValues: boolean;
  totalTransactionsInWindow: number;
}

function normalizeDateYYYYMMDD(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const normalized = normalizeLedgerDateYYYYMMDD(raw);
  return /^\d{4}-\d{2}-\d{2}$/.test(normalized) ? normalized : null;
}

function safeNumber(val: unknown): number {
  const num = Number(val);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Menghitung tren saldo penutupan bulanan Kas Tunai, Rekening Bank, dan Dompet Digital
 * selama 6 bulan terakhir menggunakan mekanisme rollback transaksi dari saldo aktual saat ini
 * agar 100% sinkron dengan saldo rekening likuid aktif di Neraca.
 */
export function calculateCashAndBankTrend6Months(
  accounts: Account[],
  transactions: Transaction[],
  systemTodayStr?: string
): CashBankTrend6MonthsResult {
  const safeTodayStr = normalizeDateYYYYMMDD(systemTodayStr) || toLocalYYYYMMDD();
  const baseYear = parseInt(safeTodayStr.slice(0, 4), 10);
  const baseMonth = parseInt(safeTodayStr.slice(5, 7), 10); // 1..12

  const liquidAccounts = getLiquidAccounts(accounts || []);
  const accountById = new Map<string, Account>();

  let currentCashBalance = 0;
  let currentBankBalance = 0;
  let currentEWalletBalance = 0;
  let cashAccountCount = 0;
  let bankAccountCount = 0;
  let eWalletAccountCount = 0;

  for (const acc of liquidAccounts) {
    accountById.set(acc.id, acc);
    const bal = safeNumber(acc.currentBalance);
    if (acc.type === 'cash') {
      currentCashBalance += bal;
      cashAccountCount += 1;
    } else if (acc.type === 'e-wallet') {
      currentEWalletBalance += bal;
      eWalletAccountCount += 1;
    } else {
      currentBankBalance += bal;
      bankAccountCount += 1;
    }
  }

  const normalizedTxs: Array<{
    date: string;
    monthKey: string;
    accountType: 'cash' | 'bank' | 'e-wallet';
    delta: number;
  }> = [];

  for (const tx of transactions || []) {
    if (!tx || !tx.accountId) continue;
    const acc = accountById.get(tx.accountId);
    if (!acc) continue;
    const txDate = normalizeDateYYYYMMDD(tx.date);
    if (!txDate || txDate > safeTodayStr) continue;
    let delta = getTransactionAccountDelta(tx);
    if (
      delta === 0 &&
      tx.isAdjustment &&
      tx.adjustmentType === 'reconciliation' &&
      Boolean(tx.reconciliationEvidenceReference?.trim()) &&
      Boolean(tx.reconciliationEvidenceConfirmedAt)
    ) {
      const reconAmt = normalizeAbsAmount(tx.amount);
      delta = tx.type === 'income' ? reconAmt : -reconAmt;
    }
    if (delta === 0) continue;

    const accountType: 'cash' | 'bank' | 'e-wallet' =
      acc.type === 'cash' ? 'cash' : acc.type === 'e-wallet' ? 'e-wallet' : 'bank';

    normalizedTxs.push({
      date: txDate,
      monthKey: txDate.slice(0, 7),
      accountType,
      delta,
    });
  }

  const points: CashBankMonthlyTrendPoint[] = [];
  let totalTransactionsInWindow = 0;

  for (let i = 5; i >= 0; i--) {
    const refDate = new Date(baseYear, baseMonth - 1 - i, 1);
    const year = refDate.getFullYear();
    const monthIdx = refDate.getMonth(); // 0..11
    const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
    const monthLabel = `${SHORT_MONTHS_ID[monthIdx]} '${String(year).slice(-2)}`;
    const fullMonthLabel = `${FULL_MONTHS_ID[monthIdx]} ${year}`;

    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    const monthEndStr = `${monthKey}-${String(lastDay).padStart(2, '0')}`;
    const cutoffDate =
      i === 0 ? safeTodayStr : monthEndStr < safeTodayStr ? monthEndStr : safeTodayStr;

    let cashBalance = currentCashBalance;
    let bankBalance = currentBankBalance;
    let eWalletBalance = currentEWalletBalance;
    let monthlyInflow = 0;
    let monthlyOutflow = 0;
    let transactionCount = 0;

    for (const tx of normalizedTxs) {
      if (tx.date > cutoffDate && tx.date <= safeTodayStr) {
        if (tx.accountType === 'cash') {
          cashBalance -= tx.delta;
        } else if (tx.accountType === 'e-wallet') {
          eWalletBalance -= tx.delta;
        } else {
          bankBalance -= tx.delta;
        }
      }

      if (tx.monthKey === monthKey && tx.date <= cutoffDate) {
        transactionCount += 1;
        if (tx.delta > 0) {
          monthlyInflow += tx.delta;
        } else {
          monthlyOutflow += Math.abs(tx.delta);
        }
      }
    }

    totalTransactionsInWindow += transactionCount;
    const totalBalance = cashBalance + bankBalance + eWalletBalance;
    const monthlyNetFlow = monthlyInflow - monthlyOutflow;

    const prevPoint = points.length > 0 ? points[points.length - 1] : null;
    const deltaFromPrev = prevPoint ? totalBalance - prevPoint.totalBalance : 0;
    const deltaPctFromPrev =
      prevPoint && Math.abs(prevPoint.totalBalance) > 0
        ? (deltaFromPrev / Math.abs(prevPoint.totalBalance)) * 100
        : null;

    points.push({
      monthKey,
      monthLabel,
      fullMonthLabel,
      cutoffDate,
      cashBalance,
      bankBalance,
      eWalletBalance,
      totalBalance,
      monthlyInflow,
      monthlyOutflow,
      monthlyNetFlow,
      deltaFromPrev,
      deltaPctFromPrev,
      transactionCount,
    });
  }

  const currentTotalBalance =
    currentCashBalance + currentBankBalance + currentEWalletBalance;
  const firstPoint = points[0] || null;
  const latestPoint = points[points.length - 1] || null;
  const prevMonthPoint = points.length >= 2 ? points[points.length - 2] : null;

  const sixMonthDelta =
    firstPoint && latestPoint
      ? latestPoint.totalBalance - firstPoint.totalBalance
      : 0;
  const sixMonthDeltaPct =
    firstPoint && Math.abs(firstPoint.totalBalance) > 0
      ? (sixMonthDelta / Math.abs(firstPoint.totalBalance)) * 100
      : null;

  const momDelta =
    prevMonthPoint && latestPoint
      ? latestPoint.totalBalance - prevMonthPoint.totalBalance
      : 0;
  const momDeltaPct =
    prevMonthPoint && Math.abs(prevMonthPoint.totalBalance) > 0
      ? (momDelta / Math.abs(prevMonthPoint.totalBalance)) * 100
      : null;

  const averageTotalBalance =
    points.length > 0
      ? points.reduce((sum, p) => sum + p.totalBalance, 0) / points.length
      : 0;

  let highestPoint: CashBankMonthlyTrendPoint | null = null;
  let lowestPoint: CashBankMonthlyTrendPoint | null = null;
  for (const p of points) {
    if (!highestPoint || p.totalBalance > highestPoint.totalBalance) {
      highestPoint = p;
    }
    if (!lowestPoint || p.totalBalance < lowestPoint.totalBalance) {
      lowestPoint = p;
    }
  }

  const hasNegativeValues = points.some(
    (p) =>
      p.totalBalance < 0 ||
      p.cashBalance < 0 ||
      p.bankBalance < 0 ||
      p.eWalletBalance < 0
  );

  return {
    points,
    hasLiquidAccounts: liquidAccounts.length > 0,
    hasCashAccounts: cashAccountCount > 0,
    hasBankAccounts: bankAccountCount > 0,
    hasEWalletAccounts: eWalletAccountCount > 0,
    cashAccountCount,
    bankAccountCount,
    eWalletAccountCount,
    totalLiquidAccountCount: liquidAccounts.length,
    currentTotalBalance,
    currentCashBalance,
    currentBankBalance,
    currentEWalletBalance,
    sixMonthDelta,
    sixMonthDeltaPct,
    momDelta,
    momDeltaPct,
    averageTotalBalance,
    highestPoint,
    lowestPoint,
    hasNegativeValues,
    totalTransactionsInWindow,
  };
}
