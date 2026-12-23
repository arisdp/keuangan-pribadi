import {
  Account,
  AccountType,
  Debt,
  EmergencyFundTransaction,
  InvestmentAsset,
  Transaction,
} from '../../types';
import { getInvestmentEffectiveMarketValue } from '../goldPricing';
import { normalizeAbsAmount, toLocalYYYYMMDD } from '../dateAndAmountUtils';

export function isCreditAccount(acc?: Pick<Account, 'type'> | null): boolean {
  if (!acc) return false;
  return acc.type === 'credit-card' || acc.type === 'paylater';
}

export function getLiquidAccounts(accounts: Account[]): Account[] {
  return (accounts || []).filter((a) => !isCreditAccount(a));
}

export function getCreditAccounts(accounts: Account[]): Account[] {
  return (accounts || []).filter((a) => isCreditAccount(a));
}

export function getAccountCreditBill(acc: Account): number {
  if (!isCreditAccount(acc)) return 0;
  if (typeof acc.usedLimit === 'number' && Number.isFinite(acc.usedLimit)) {
    return Math.max(0, acc.usedLimit);
  }
  const limit = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance ?? 0);
  const rawCur = Number(acc.currentBalance);
  const curBal = Number.isFinite(rawCur) ? rawCur : 0;
  return Math.max(0, limit - curBal);
}

export function getCreditOverlimitAmount(
  acc?: Pick<Account, 'type' | 'currentBalance'> | null
): number {
  if (!acc || !isCreditAccount(acc)) return 0;
  const rawCur = Number(acc.currentBalance);
  if (!Number.isFinite(rawCur) || rawCur >= 0) return 0;
  return Math.abs(rawCur);
}

export function calculateTotalLiquidCash(accounts: Account[]): number {
  return getLiquidAccounts(accounts).reduce((sum, a) => sum + (a.currentBalance || 0), 0);
}

export function calculateCreditPaylaterBills(accounts: Account[]): number {
  return getCreditAccounts(accounts).reduce((sum, a) => sum + getAccountCreditBill(a), 0);
}

export function calculateTotalEmergencyFund(
  emergencyTransactions: EmergencyFundTransaction[]
): number {
  return (emergencyTransactions || []).reduce((sum, tx) => {
    const amt = normalizeAbsAmount(tx.amount);
    return tx.type === 'addition' ? sum + amt : sum - amt;
  }, 0);
}

export function calculateTotalInvestments(investments: InvestmentAsset[]): number {
  return (investments || []).reduce((sum, inv) => sum + getInvestmentEffectiveMarketValue(inv), 0);
}

export function calculateTotalDebts(accounts: Account[], debts: Debt[]): number {
  const loanDebts = (debts || []).reduce((sum, d) => sum + Math.max(0, d.balance || 0), 0);
  return loanDebts + calculateCreditPaylaterBills(accounts);
}

export function calculateMonthlyDebtService(accounts: Account[], debts: Debt[]): number {
  const loanMin = (debts || [])
    .filter((d) => (d.balance || 0) > 0)
    .reduce((sum, d) => sum + Math.max(0, d.minPayment || 0), 0);

  const creditMin = getCreditAccounts(accounts).reduce((sum, acc) => {
    const bill = getAccountCreditBill(acc);
    if (bill <= 0) return sum;
    if (typeof acc.minPayment === 'number' && acc.minPayment >= 0) {
      return sum + Math.min(bill, acc.minPayment);
    }
    return sum + Math.min(bill, Math.max(bill * 0.1, 50000));
  }, 0);

  return loanMin + creditMin;
}

export function getTransactionAccountDelta(
  tx: Pick<
    Transaction,
    'type' | 'amount' | 'isAdjustment' | 'linkedDebtAction' | 'debtDisbursementMode'
  >
): number {
  if (!tx || tx.isAdjustment) return 0;
  if (
    tx.linkedDebtAction === 'create' &&
    (tx.debtDisbursementMode === 'direct_asset' || tx.debtDisbursementMode === 'direct_expense')
  ) {
    return 0;
  }
  const amount = normalizeAbsAmount(tx.amount);
  if (amount === 0) return 0;
  return tx.type === 'income' ? amount : -amount;
}

export function applyAccountBalanceChange(acc: Account, delta: number): Account {
  const safeDelta = Number.isFinite(delta) ? delta : 0;
  const rawCurrentBalance = Number(acc?.currentBalance);
  const baseBalance = Number.isFinite(rawCurrentBalance) ? rawCurrentBalance : 0;
  const nextBalance = baseBalance + safeDelta;
  if (!isCreditAccount(acc)) {
    return {
      ...acc,
      currentBalance: nextBalance,
    };
  }

  const limit = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance ?? 0);
  return {
    ...acc,
    currentBalance: nextBalance,
    usedLimit: Math.max(0, limit - nextBalance),
  };
}

export function setAccountTargetBalance(acc: Account, targetBalance: number): Account {
  const safeTarget = Number.isFinite(targetBalance) ? targetBalance : 0;
  const rawCurrent = Number(acc?.currentBalance);
  const currentBalance = Number.isFinite(rawCurrent) ? rawCurrent : 0;
  const delta = safeTarget - currentBalance;
  return applyAccountBalanceChange(acc, delta);
}

export function updateAccountMetadataAndStartingBalance(
  acc: Account,
  newStartingBalance: number,
  newName?: string
): Account {
  const safeStart = normalizeAbsAmount(newStartingBalance);
  const oldStart = normalizeAbsAmount(
    isCreditAccount(acc) ? (acc?.creditLimit ?? acc?.startingBalance) : acc?.startingBalance
  );
  const diff = safeStart - oldStart;
  const updatedBase: Account = {
    ...acc,
    name: newName !== undefined ? newName : acc.name,
    startingBalance: safeStart,
    creditLimit: isCreditAccount(acc) ? safeStart : acc.creditLimit,
  };
  return applyAccountBalanceChange(updatedBase, diff);
}

export function applyTransactionsToAccounts(
  accounts: Account[],
  txs: Pick<Transaction, 'accountId' | 'type' | 'amount' | 'isAdjustment'>[],
  mode: 'apply' | 'revert' = 'apply'
): Account[] {
  if (!txs || txs.length === 0) return accounts;
  const sign = mode === 'revert' ? -1 : 1;
  const deltaByAccount = new Map<string, number>();

  txs.forEach((tx) => {
    if (!tx || !tx.accountId) return;
    const delta = getTransactionAccountDelta(tx) * sign;
    if (delta === 0) return;
    deltaByAccount.set(tx.accountId, (deltaByAccount.get(tx.accountId) || 0) + delta);
  });

  if (deltaByAccount.size === 0) return accounts;

  return accounts.map((acc) => {
    const netDelta = deltaByAccount.get(acc.id);
    if (!netDelta) return acc;
    return applyAccountBalanceChange(acc, netDelta);
  });
}

export function applyCreditBillPayment(
  acc: Account,
  paymentAmount: number,
  mode: 'pay' | 'revert' = 'pay'
): Account {
  const safePayment = normalizeAbsAmount(paymentAmount);
  const delta = getTransactionAccountDelta({
    type: mode === 'pay' ? 'income' : 'expense',
    amount: safePayment,
  });
  return applyAccountBalanceChange(acc, delta);
}

export function createAccountRecord(params: {
  id: string;
  name: string;
  type: AccountType;
  startingBalance: number;
  accountNumber?: string;
  initialDebt?: number;
  dueDay?: number;
  interestRate?: number;
  minPayment?: number;
  openingDate?: string;
}): Account {
  const safeStart = normalizeAbsAmount(params.startingBalance);
  const creditAccount = isCreditAccount({ type: params.type });
  const safeInitialDebt = creditAccount ? normalizeAbsAmount(params.initialDebt) : undefined;

  const baseAccount: Account = {
    id: params.id,
    name: params.name,
    type: params.type,
    startingBalance: safeStart,
    currentBalance: safeStart,
    accountNumber: params.accountNumber,
    creditLimit: creditAccount ? safeStart : undefined,
    usedLimit: creditAccount ? 0 : undefined,
    initialDebt: safeInitialDebt,
    openingDate: params.openingDate || toLocalYYYYMMDD(),
    openingBalanceEntryId: `opening-${params.id}`,
    dueDay: creditAccount ? params.dueDay : undefined,
    interestRate: creditAccount ? params.interestRate : undefined,
    minPayment: creditAccount ? params.minPayment : undefined,
  };

  if (creditAccount && safeInitialDebt && safeInitialDebt > 0) {
    const debtDelta = getTransactionAccountDelta({ type: 'expense', amount: safeInitialDebt });
    return applyAccountBalanceChange(baseAccount, debtDelta);
  }

  return baseAccount;
}
