import { Debt, Transaction } from '../types';
import {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  normalizeLedgerDateYYYYMMDD,
  parseLocalDate,
  toLocalYYYYMMDD,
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

export interface DebtCyclePaymentStatus {
  debtId: string;
  isPaidForCycle: boolean;
  isPartiallyPaid: boolean;
  paidBeforeDueDate: boolean;
  totalPaidInCycle: number;
  expectedInstallment: number;
  lastPaidDate: string | null;
  cycleDueDate: string | null;
  nextDueDate: string | null;
  daysUntilNextDue: number | null;
  statusLabel: string;
}

function buildClampedMonthlyDate(year: number, monthIndex0: number, dayOfMonth: number): Date {
  const safeDay = Math.max(1, Math.min(31, Math.round(dayOfMonth)));
  const lastDay = new Date(year, monthIndex0 + 1, 0).getDate();
  const d = new Date(year, monthIndex0, Math.min(safeDay, lastDay));
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * Checks whether a debt (or credit-card/PayLater account) has already been paid
 * for its current billing cycle — including early payments made BEFORE the due date.
 */
export function computeDebtCyclePaymentStatus(
  debt: Pick<Debt, 'id' | 'balance' | 'minPayment' | 'dueDay' | 'dueDate' | 'category'> & {
    isAccount?: boolean;
  },
  transactions: Transaction[] = [],
  referenceDate: Date = new Date()
): DebtCyclePaymentStatus {
  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  today.setHours(0, 0, 0, 0);

  const currentBalance = normalizeAbsAmount(debt.balance);
  const expectedInstallment =
    normalizeAbsAmount(debt.minPayment) > 0
      ? Math.min(normalizeAbsAmount(debt.minPayment), currentBalance > 0 ? currentBalance : normalizeAbsAmount(debt.minPayment))
      : 0;

  if (currentBalance <= 0) {
    return {
      debtId: debt.id,
      isPaidForCycle: true,
      isPartiallyPaid: false,
      paidBeforeDueDate: false,
      totalPaidInCycle: 0,
      expectedInstallment: 0,
      lastPaidDate: null,
      cycleDueDate: null,
      nextDueDate: null,
      daysUntilNextDue: null,
      statusLabel: 'Lunas',
    };
  }

  // 1. Determine current cycle due date
  let cycleDue: Date | null = null;
  let hasMonthlyDueDay = false;

  if (debt.dueDate) {
    const parsed = parseLocalDate(debt.dueDate);
    if (parsed) {
      parsed.setHours(0, 0, 0, 0);
      cycleDue = parsed;
    }
  } else if (debt.dueDay && debt.dueDay >= 1 && debt.dueDay <= 31) {
    hasMonthlyDueDay = true;
    const thisMonthDue = buildClampedMonthlyDate(today.getFullYear(), today.getMonth(), debt.dueDay);
    const diffDays = Math.round((thisMonthDue.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
    // If this month's due date passed more than 5 days ago, inspect next month's cycle unless paid in this month
    cycleDue =
      diffDays < -5
        ? buildClampedMonthlyDate(today.getFullYear(), today.getMonth() + 1, debt.dueDay)
        : thisMonthDue;
  }

  // 2. Match payment transactions linked to this debt
  const isCredit = isCreditDebtLike(debt as Debt & { isAccount?: boolean });
  const rawAccId = debt.id.startsWith('acc-debt-')
    ? debt.id.slice('acc-debt-'.length)
    : debt.id;
  const creditLinkedId = debt.id.startsWith('acc-debt-')
    ? debt.id
    : `acc-debt-${debt.id}`;

  const cycleDueMonthPrefix = cycleDue
    ? `${cycleDue.getFullYear()}-${String(cycleDue.getMonth() + 1).padStart(2, '0')}`
    : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

  // Billing window: same calendar month as cycleDue, OR up to 20 days before cycleDue (early cross-month payment)
  const windowStartMs = cycleDue
    ? cycleDue.getTime() - 20 * 24 * 60 * 60 * 1000
    : new Date(today.getFullYear(), today.getMonth(), 1).getTime();
  const windowEndMs = cycleDue
    ? Math.max(today.getTime(), cycleDue.getTime() + 5 * 24 * 60 * 60 * 1000)
    : new Date(today.getFullYear(), today.getMonth() + 1, 0).getTime();

  let totalPaidInCycle = 0;
  let lastPaidDate: string | null = null;

  for (const tx of transactions) {
    if (!tx) continue;
    const isLinkedMatch =
      tx.linkedDebtId === debt.id || (isCredit && tx.linkedDebtId === creditLinkedId);
    const isDirectCreditMatch = isCredit && tx.accountId === rawAccId && !tx.isAdjustment;

    const isPaymentTx =
      (isLinkedMatch && tx.linkedDebtAction === 'pay') ||
      (isDirectCreditMatch && !tx.linkedDebtId && tx.type === 'income');

    if (!isPaymentTx) continue;

    const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
    if (!normDate) continue;
    const txDate = parseLocalDate(normDate);
    if (!txDate) continue;
    txDate.setHours(0, 0, 0, 0);

    const txMs = txDate.getTime();
    const inSameCycleMonth = normDate.startsWith(cycleDueMonthPrefix);
    const inEarlyWindow = txMs >= windowStartMs && txMs <= windowEndMs;

    if (!inSameCycleMonth && !inEarlyWindow) continue;

    const paidAmount = normalizeAbsAmount(tx.amount);
    if (paidAmount <= 0) continue;

    totalPaidInCycle += paidAmount;
    if (!lastPaidDate || normDate > lastPaidDate) {
      lastPaidDate = normDate;
    }
  }

  // Allow 1% tolerance (or Rp 500) for minor rounding differences on installment payment
  const requiredForFull =
    expectedInstallment > 0 ? Math.max(0, expectedInstallment - Math.max(500, expectedInstallment * 0.01)) : 1;
  const isPaidForCycle = totalPaidInCycle >= requiredForFull && totalPaidInCycle > 0;
  const isPartiallyPaid = !isPaidForCycle && totalPaidInCycle > 0;

  const cycleDueStr = cycleDue ? toLocalYYYYMMDD(cycleDue) : null;
  const paidBeforeDueDate = Boolean(
    isPaidForCycle && lastPaidDate && cycleDueStr && lastPaidDate < cycleDueStr
  );

  // Roll nextDueDate forward to the following month once current cycle is paid
  let nextDue: Date | null = cycleDue;
  if (isPaidForCycle && hasMonthlyDueDay && debt.dueDay && cycleDue) {
    nextDue = buildClampedMonthlyDate(cycleDue.getFullYear(), cycleDue.getMonth() + 1, debt.dueDay);
  }
  const nextDueStr = nextDue ? toLocalYYYYMMDD(nextDue) : null;
  const daysUntilNextDue = nextDue
    ? Math.round((nextDue.getTime() - today.getTime()) / (1000 * 60 * 60 * 24))
    : null;

  const statusLabel = isPaidForCycle
    ? paidBeforeDueDate
      ? 'Sudah Dibayar Lebih Awal'
      : 'Sudah Dibayar Bulan Ini'
    : isPartiallyPaid
      ? 'Dibayar Sebagian'
      : 'Belum Dibayar';

  return {
    debtId: debt.id,
    isPaidForCycle,
    isPartiallyPaid,
    paidBeforeDueDate,
    totalPaidInCycle: Math.round(totalPaidInCycle),
    expectedInstallment: Math.round(expectedInstallment),
    lastPaidDate,
    cycleDueDate: cycleDueStr,
    nextDueDate: nextDueStr,
    daysUntilNextDue,
    statusLabel,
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
