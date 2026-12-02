import { Debt, Transaction } from '../types';
import { normalizeAbsAmount, normalizeDebtPaymentBreakdown } from './accountingEngine';

export interface LegacyInvestmentSaleReview {
  transactionId: string;
  investmentId?: string;
  date: string;
  description: string;
  proceeds: number;
}

export interface DebtBalanceReview {
  debtId: string;
  debtName: string;
  storedBalance: number;
  expectedBalance: number | null;
  expectedPrincipal?: number | null;
  accruedInterest?: number;
  variance: number | null;
  status: 'matches_history' | 'variance' | 'unverifiable';
  reason?: string;
}

export interface AccountingHistoryReview {
  legacyInvestmentSales: LegacyInvestmentSaleReview[];
  debtBalances: DebtBalanceReview[];
}

export function reviewAccountingHistory(
  transactions: Transaction[],
  debts: Debt[]
): AccountingHistoryReview {
  const safeTransactions = Array.isArray(transactions) ? transactions.filter(Boolean) : [];
  const safeDebts = Array.isArray(debts) ? debts.filter(Boolean) : [];
  const legacyInvestmentSales = safeTransactions
    .filter((tx) => tx.linkedInvestmentAction === 'sell' && tx.investmentCostBasis === undefined)
    .map((tx) => ({
      transactionId: tx.id,
      investmentId: tx.linkedInvestmentId,
      date: tx.date,
      description: tx.description || tx.category,
      proceeds: normalizeAbsAmount(tx.amount),
    }));

  const debtBalances = safeDebts.map((debt): DebtBalanceReview => {
    const debtTransactions = safeTransactions.filter((tx) => tx.linkedDebtId === debt.id);
    const openings = debtTransactions.filter((tx) => tx.linkedDebtAction === 'create');
    const payments = debtTransactions.filter((tx) => tx.linkedDebtAction === 'pay');
    const storedBalance = normalizeAbsAmount(debt.balance);

    if (openings.length === 0) {
      return {
        debtId: debt.id,
        debtName: debt.name,
        storedBalance,
        expectedBalance: null,
        variance: null,
        status: 'unverifiable',
        reason: 'Tidak ditemukan transaksi pembukaan utang; saldo awal harus dibuktikan dari dokumen.',
      };
    }

    if (
      (debt.interestRate > 0 || debt.kprScheme) &&
      payments.some((tx) => !tx.linkedKprBreakdown)
    ) {
      return {
        debtId: debt.id,
        debtName: debt.name,
        storedBalance,
        expectedBalance: null,
        variance: null,
        status: 'unverifiable',
        reason: 'Ada pembayaran berbunga tanpa pemisahan pokok/bunga historis yang tersimpan.',
      };
    }

    const totalOpened = openings.reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0);
    const principalRepaid = payments.reduce((sum, tx) => {
      if (tx.linkedKprBreakdown) {
        return sum + normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown).principalPart;
      }
      return sum + normalizeAbsAmount(tx.amount);
    }, 0);
    const accruedInterest = debtTransactions.reduce((sum, tx) => {
      if (tx.isAdjustment && tx.adjustmentType === 'debt_interest_accrual') {
        return sum + normalizeAbsAmount(tx.amount);
      }
      return sum;
    }, 0);
    const expectedPrincipal = totalOpened - principalRepaid;
    const expectedBalance = expectedPrincipal + accruedInterest;
    const variance = storedBalance - expectedBalance;

    return {
      debtId: debt.id,
      debtName: debt.name,
      storedBalance,
      expectedBalance,
      expectedPrincipal,
      accruedInterest,
      variance,
      status: Math.abs(variance) < 0.01 ? 'matches_history' : 'variance',
      ...(Math.abs(variance) < 0.01
        ? {}
        : { reason: 'Saldo tersimpan berbeda dari pembukaan dikurangi pembayaran pokok ditambah akrual bunga yang tercatat.' }),
    };
  });

  return { legacyInvestmentSales, debtBalances };
}
