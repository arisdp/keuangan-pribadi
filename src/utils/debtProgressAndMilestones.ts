import { Debt, Transaction } from '../types';
import {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
} from './accountingEngine';
import {
  DebtPayoffStrategy,
  formatDurationMonths,
} from './debtAcceleration';
import { formatterIDR } from './formatters';

export const SIX_MONTH_MILESTONE_LIMIT = 6;

export interface DebtPaidProgressSummary {
  debtId: string;
  originalAmount: number;
  currentBalance: number;
  paidAmount: number;
  percentagePaid: number; // 0..100 (1 decimal)
  isPaidOff: boolean;
  hasPaymentProgress: boolean;
  source: 'loan-principal' | 'kpr-principal' | 'transactions' | 'current-balance';
}

function isCreditDebtLike(debt: Debt & { isAccount?: boolean }): boolean {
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

/**
 * Computes percentage paid relative to the original loan/obligation amount for an individual debt,
 * combining explicit principal metadata (loanPrincipal, KPR propertyPrice - downPayment) with
 * recorded debt creation & payment transactions.
 */
export function computeDebtPaidProgress(
  debt: Debt & { isAccount?: boolean },
  transactions: Transaction[] = []
): DebtPaidProgressSummary {
  const currentBalance = normalizeAbsAmount(debt.balance);
  const isCredit = isCreditDebtLike(debt);
  const rawAccId = debt.id.startsWith('acc-debt-')
    ? debt.id.slice('acc-debt-'.length)
    : debt.id;
  const creditLinkedId = debt.id.startsWith('acc-debt-')
    ? debt.id
    : `acc-debt-${debt.id}`;

  let totalPrincipalPaid = 0;
  let totalCreatedFromTx = 0;

  for (const tx of transactions) {
    if (!tx) continue;
    const isLinkedMatch =
      tx.linkedDebtId === debt.id || (isCredit && tx.linkedDebtId === creditLinkedId);
    const isDirectCreditMatch = isCredit && tx.accountId === rawAccId && !tx.isAdjustment;

    if (!isLinkedMatch && !isDirectCreditMatch) continue;

    if (tx.linkedDebtAction === 'pay') {
      const principal = tx.linkedKprBreakdown
        ? normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown).principalPart
        : normalizeAbsAmount(tx.amount);
      totalPrincipalPaid += principal;
    } else if (tx.linkedDebtAction === 'create') {
      totalCreatedFromTx += normalizeAbsAmount(tx.amount);
    } else if (isDirectCreditMatch && !tx.linkedDebtId && tx.type === 'income') {
      // Repayment/credit-in directly posted to the credit card/PayLater account
      totalPrincipalPaid += normalizeAbsAmount(tx.amount);
    }
  }

  const explicitLoanPrincipal = normalizeAbsAmount(debt.loanPrincipal);
  const propPrice = normalizeAbsAmount(debt.propertyPrice);
  const downPay = normalizeAbsAmount(debt.downPayment);
  const explicitKprPrincipal = propPrice > downPay ? propPrice - downPay : 0;

  const reconstructedOriginal = currentBalance + totalPrincipalPaid;

  let originalAmount = currentBalance;
  let source: DebtPaidProgressSummary['source'] = 'current-balance';

  if (explicitKprPrincipal > 0 && explicitKprPrincipal >= reconstructedOriginal) {
    originalAmount = explicitKprPrincipal;
    source = 'kpr-principal';
  } else if (explicitLoanPrincipal > 0 && explicitLoanPrincipal >= reconstructedOriginal) {
    originalAmount = explicitLoanPrincipal;
    source = 'loan-principal';
  } else if (totalCreatedFromTx > 0 && totalCreatedFromTx >= reconstructedOriginal) {
    originalAmount = totalCreatedFromTx;
    source = 'transactions';
  } else if (reconstructedOriginal > currentBalance) {
    originalAmount = reconstructedOriginal;
    source = 'transactions';
  } else if (explicitKprPrincipal > 0) {
    originalAmount = Math.max(explicitKprPrincipal, currentBalance);
    source = 'kpr-principal';
  } else if (explicitLoanPrincipal > 0) {
    originalAmount = Math.max(explicitLoanPrincipal, currentBalance);
    source = 'loan-principal';
  }

  originalAmount = Math.round(originalAmount);
  const roundedBalance = Math.round(currentBalance);

  if (roundedBalance <= 0) {
    const resolvedOriginal =
      originalAmount > 0 ? originalAmount : Math.round(totalPrincipalPaid);
    return {
      debtId: debt.id,
      originalAmount: resolvedOriginal,
      currentBalance: 0,
      paidAmount: resolvedOriginal,
      percentagePaid: 100,
      isPaidOff: true,
      hasPaymentProgress: true,
      source: resolvedOriginal > 0 ? source : 'current-balance',
    };
  }

  const paidAmount = Math.max(0, originalAmount - roundedBalance);
  const percentagePaid =
    originalAmount > 0
      ? Number(Math.min(100, Math.max(0, (paidAmount / originalAmount) * 100)).toFixed(1))
      : 0;

  return {
    debtId: debt.id,
    originalAmount,
    currentBalance: roundedBalance,
    paidAmount,
    percentagePaid,
    isPaidOff: false,
    hasPaymentProgress: paidAmount > 0,
    source,
  };
}

export interface SixMonthMilestoneAlert {
  isQualified: boolean;
  milestoneKey: string;
  context: 'active-plan' | 'alternative-simulator';
  strategy: DebtPayoffStrategy;
  strategyLabel: string;
  monthsToPayoff: number;
  payoffDateLabel: string;
  interestSaved: number;
  toastTitle: string;
  toastMessage: string;
}

/**
 * Evaluates whether a debt payoff strategy projects full debt clearance within
 * the next 6 months and builds a celebratory milestone toast payload + deduplication key.
 */
export function evaluateSixMonthClearanceMilestone(params: {
  context: 'active-plan' | 'alternative-simulator';
  hasActiveDebts: boolean;
  strategy: DebtPayoffStrategy;
  monthsToPayoff: number;
  payoffDateLabel: string;
  interestSaved: number;
  capped?: boolean;
  maxMonthsThreshold?: number;
}): SixMonthMilestoneAlert {
  const {
    context,
    hasActiveDebts,
    strategy,
    monthsToPayoff,
    payoffDateLabel,
    interestSaved,
    capped = false,
    maxMonthsThreshold = SIX_MONTH_MILESTONE_LIMIT,
  } = params;

  const strategyLabel = strategy === 'snowball' ? 'Snowball' : 'Avalanche';
  const safeMonths = Math.max(0, Math.round(monthsToPayoff));
  const safeSaved = Math.max(0, Math.round(interestSaved));

  const isQualified =
    hasActiveDebts &&
    !capped &&
    safeMonths >= 0 &&
    safeMonths <= maxMonthsThreshold;

  const milestoneKey = isQualified
    ? `${context}:${strategy}:${safeMonths}:${payoffDateLabel}`
    : '';

  const contextPrefix =
    context === 'alternative-simulator'
      ? `Skenario Alternatif (${strategyLabel})`
      : `Strategi ${strategyLabel}`;

  const savingsNote =
    safeSaved > 0
      ? ` dengan penghematan bunga ${formatterIDR.format(safeSaved)}.`
      : '.';

  const toastTitle =
    safeMonths <= 1
      ? `Garis Finis Bebas Utang! Lunas ${payoffDateLabel}`
      : `Milestone Bebas Utang ≤ 6 Bulan! (${formatDurationMonths(safeMonths)})`;

  const toastMessage = `${contextPrefix} memproyeksikan seluruh utang Anda lunas penuh pada ${payoffDateLabel} (${formatDurationMonths(safeMonths)})${savingsNote}`;

  return {
    isQualified,
    milestoneKey,
    context,
    strategy,
    strategyLabel,
    monthsToPayoff: safeMonths,
    payoffDateLabel,
    interestSaved: safeSaved,
    toastTitle,
    toastMessage,
  };
}
