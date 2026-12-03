import { Account, Debt, Transaction } from '../types';
import {
  getAccountCreditBill,
  getCreditOverlimitAmount,
  isKprDebtRecord,
  normalizeAbsAmount,
} from './accountingEngine';

export type LiabilityStatusFilter = 'all' | 'active' | 'paid';
export type LiabilityStatus = 'active' | 'paid';

export interface BalanceSheetLiabilityRow {
  id: string;
  name: string;
  group: 'credit-card' | 'paylater' | 'bank-loan';
  typeLabel: string;
  remainingAmount: number;
  creditLimit: number | null;
  availableLimit: number | null;
  overlimitAmount: number;
  utilizationPct: number | null;
  txCount: number;
  isMostUsed: boolean;
  status: LiabilityStatus;
  statusLabel: string;
  isKpr: boolean;
  apr: number;
  monthlyInstallment: number;
  originalPlafon: number | null;
}

export interface BalanceSheetLiabilityGroup {
  key: 'credit-card' | 'paylater' | 'bank-loan';
  title: string;
  rows: BalanceSheetLiabilityRow[];
  activeCount: number;
  paidCount: number;
  subtotalRemaining: number;
  subtotalLimit: number;
  subtotalAvailableLimit: number;
}

export interface BalanceSheetLiabilitiesStructured {
  creditCards: BalanceSheetLiabilityGroup;
  paylaters: BalanceSheetLiabilityGroup;
  bankLoans: BalanceSheetLiabilityGroup;
  totalCount: number;
  totalActiveCount: number;
  totalPaidCount: number;
  creditJournalDelta: number;
  loanJournalDelta: number;
}

export function filterLiabilityRowsByStatus<T extends { status: LiabilityStatus }>(
  rows: T[],
  filter: LiabilityStatusFilter
): T[] {
  if (filter === 'all') return rows;
  return rows.filter((row) => row.status === filter);
}

function buildCreditGroupRows(
  accounts: Account[],
  groupKey: 'credit-card' | 'paylater',
  usageCountMap: Map<string, number>
): BalanceSheetLiabilityRow[] {
  const matching = accounts.filter((acc) => acc.type === groupKey);
  const raw = matching.map((acc) => {
    const bill = Math.max(0, getAccountCreditBill(acc));
    const limit = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance);
    const overlimitAmount = Math.max(0, getCreditOverlimitAmount(acc));
    const availableLimit = limit > 0 ? Math.max(0, limit - bill) : null;
    const utilizationPct = limit > 0 ? Number(Math.min(999, (bill / limit) * 100).toFixed(1)) : null;
    const txCount = usageCountMap.get(acc.id) || 0;
    const status: LiabilityStatus = bill > 0 ? 'active' : 'paid';

    return {
      id: acc.id,
      name: acc.name,
      group: groupKey,
      typeLabel: groupKey === 'credit-card' ? 'Kartu Kredit' : 'PayLater',
      remainingAmount: Math.round(bill),
      creditLimit: limit > 0 ? Math.round(limit) : null,
      availableLimit: availableLimit !== null ? Math.round(availableLimit) : null,
      overlimitAmount: Math.round(overlimitAmount),
      utilizationPct,
      txCount,
      isMostUsed: false,
      status,
      statusLabel: status === 'active' ? 'Aktif' : 'Lunas / Nihil',
      isKpr: false,
      apr: Number(acc.interestRate ?? (groupKey === 'credit-card' ? 21 : 24)),
      monthlyInstallment:
        bill <= 0
          ? 0
          : Math.round(
              Math.min(
                bill,
                typeof acc.minPayment === 'number' && acc.minPayment >= 0
                  ? acc.minPayment
                  : Math.max(bill * 0.1, 50000)
              )
            ),
      originalPlafon: limit > 0 ? Math.round(limit) : null,
    };
  });

  let topUsedId: string | null = null;
  let bestTx = 0;
  let bestBill = -1;
  raw.forEach((item) => {
    if (
      item.txCount > bestTx ||
      (item.txCount === bestTx && item.txCount > 0 && item.remainingAmount > bestBill)
    ) {
      bestTx = item.txCount;
      bestBill = item.remainingAmount;
      topUsedId = item.id;
    }
  });

  return raw
    .map((item) => ({
      ...item,
      isMostUsed: Boolean(topUsedId && item.id === topUsedId && bestTx > 0),
    }))
    .sort(
      (a, b) =>
        b.remainingAmount - a.remainingAmount ||
        b.txCount - a.txCount ||
        a.name.localeCompare(b.name)
    );
}

export function buildBalanceSheetLiabilityGroups(params: {
  accounts: Account[];
  debts: Debt[];
  transactions: Transaction[];
  ledgerCreditBillsTotal: number;
  ledgerActiveLoansTotal: number;
}): BalanceSheetLiabilitiesStructured {
  const {
    accounts = [],
    debts = [],
    transactions = [],
    ledgerCreditBillsTotal = 0,
    ledgerActiveLoansTotal = 0,
  } = params;

  const creditUsageCountMap = new Map<string, number>();
  const loanPaymentCountMap = new Map<string, number>();

  transactions.forEach((tx) => {
    if (!tx) return;
    if (tx.accountId && !tx.isAdjustment && tx.linkedDebtAction !== 'pay') {
      creditUsageCountMap.set(tx.accountId, (creditUsageCountMap.get(tx.accountId) || 0) + 1);
    }
    if (tx.linkedDebtAction === 'pay' && tx.linkedDebtId) {
      loanPaymentCountMap.set(
        tx.linkedDebtId,
        (loanPaymentCountMap.get(tx.linkedDebtId) || 0) + 1
      );
    }
  });

  const ccRows = buildCreditGroupRows(accounts, 'credit-card', creditUsageCountMap);
  const plRows = buildCreditGroupRows(accounts, 'paylater', creditUsageCountMap);

  const loanRows: BalanceSheetLiabilityRow[] = debts
    .map((debt) => {
      const remaining = Math.max(0, Math.round(normalizeAbsAmount(debt.balance)));
      const status: LiabilityStatus = remaining > 0 ? 'active' : 'paid';
      const isKpr = isKprDebtRecord(debt);
      const originalPlafon =
        debt.propertyPrice && debt.downPayment !== undefined
          ? Math.max(0, Math.round(debt.propertyPrice - debt.downPayment))
          : null;

      return {
        id: debt.id,
        name: debt.name,
        group: 'bank-loan' as const,
        typeLabel: isKpr ? 'KPR / Properti' : debt.category || 'Pinjaman Bank / Personal',
        remainingAmount: remaining,
        creditLimit: originalPlafon,
        availableLimit: null,
        overlimitAmount: 0,
        utilizationPct: null,
        txCount: loanPaymentCountMap.get(debt.id) || 0,
        isMostUsed: false,
        status,
        statusLabel: status === 'active' ? 'Aktif' : 'Lunas',
        isKpr,
        apr: Number(debt.interestRate) || 0,
        monthlyInstallment: Math.round(normalizeAbsAmount(debt.minPayment)),
        originalPlafon,
      };
    })
    .sort(
      (a, b) =>
        Number(a.status === 'paid') - Number(b.status === 'paid') ||
        Number(b.isKpr) - Number(a.isKpr) ||
        b.remainingAmount - a.remainingAmount ||
        a.name.localeCompare(b.name)
    );

  const makeGroup = (
    key: BalanceSheetLiabilityGroup['key'],
    title: string,
    rows: BalanceSheetLiabilityRow[]
  ): BalanceSheetLiabilityGroup => ({
    key,
    title,
    rows,
    activeCount: rows.filter((r) => r.status === 'active').length,
    paidCount: rows.filter((r) => r.status === 'paid').length,
    subtotalRemaining: rows.reduce((s, r) => s + r.remainingAmount, 0),
    subtotalLimit: rows.reduce((s, r) => s + (r.creditLimit || 0), 0),
    subtotalAvailableLimit: rows.reduce((s, r) => s + (r.availableLimit || 0), 0),
  });

  const creditCards = makeGroup('credit-card', 'A. Kartu Kredit', ccRows);
  const paylaters = makeGroup('paylater', 'B. PayLater', plRows);
  const bankLoans = makeGroup('bank-loan', 'C. Pinjaman Bank / Personal / KPR', loanRows);

  const creditBillsCombined = creditCards.subtotalRemaining + paylaters.subtotalRemaining;
  const creditJournalDelta = Math.round(ledgerCreditBillsTotal - creditBillsCombined);
  const loanJournalDelta = Math.round(ledgerActiveLoansTotal - bankLoans.subtotalRemaining);

  const totalCount =
    creditCards.rows.length + paylaters.rows.length + bankLoans.rows.length;
  const totalActiveCount =
    creditCards.activeCount + paylaters.activeCount + bankLoans.activeCount;
  const totalPaidCount =
    creditCards.paidCount + paylaters.paidCount + bankLoans.paidCount;

  return {
    creditCards,
    paylaters,
    bankLoans,
    totalCount,
    totalActiveCount,
    totalPaidCount,
    creditJournalDelta,
    loanJournalDelta,
  };
}
