import { Account, Debt } from '../types';
import {
  getAccountCreditBill,
  getCreditOverlimitAmount,
  isCreditAccount,
  normalizeAbsAmount,
} from './accountingEngine';

export const VIRTUAL_CREDIT_DEBT_PREFIX = 'acc-debt-';

export function toVirtualCreditDebtId(accountId: string): string {
  return accountId.startsWith(VIRTUAL_CREDIT_DEBT_PREFIX)
    ? accountId
    : `${VIRTUAL_CREDIT_DEBT_PREFIX}${accountId}`;
}

export function stripVirtualCreditDebtPrefix(debtId: string): string {
  return debtId.startsWith(VIRTUAL_CREDIT_DEBT_PREFIX)
    ? debtId.slice(VIRTUAL_CREDIT_DEBT_PREFIX.length)
    : debtId;
}

export interface UnifiedDebtItem extends Debt {
  isAccount: boolean;
  sourceAccountId?: string;
  creditLimit?: number;
  availableLimit?: number;
  overlimitAmount?: number;
  remainingLimit?: number;
}

export interface BuildUnifiedDebtsOptions {
  /** Only include credit accounts / debts with balance > 0 */
  activeOnly?: boolean;
  /** Keep raw account.id as item.id (used by DebtTab which prefixes on navigation) instead of acc-debt-<id> */
  useRawAccountId?: boolean;
  /** Append " (Tagihan)" to virtual credit account debt names */
  appendBillSuffix?: boolean;
}

export function buildCreditAccountVirtualDebts(
  accounts: readonly Account[],
  options: BuildUnifiedDebtsOptions = {}
): UnifiedDebtItem[] {
  const { activeOnly = false, useRawAccountId = false, appendBillSuffix = false } = options;

  return accounts
    .filter((acc) => {
      if (!isCreditAccount(acc)) return false;
      if (activeOnly && getAccountCreditBill(acc) <= 0) return false;
      return true;
    })
    .map((acc) => {
      const defaultAPR = acc.type === 'credit-card' ? 21 : 24;
      const rate = acc.interestRate !== undefined ? acc.interestRate : defaultAPR;
      const bill = getAccountCreditBill(acc);
      const limit = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance);
      const availableLimit =
        limit > 0 ? Math.max(0, limit - bill) : Math.max(0, acc.currentBalance);
      const overlimitAmount = getCreditOverlimitAmount(acc);
      const calculatedMin = bill > 0 ? Math.min(bill, Math.max(Math.round(bill * 0.1), 50000)) : 0;
      const minPayment =
        bill <= 0
          ? 0
          : acc.minPayment !== undefined
          ? Math.min(bill, Math.max(0, acc.minPayment))
          : calculatedMin;

      return {
        id: useRawAccountId ? acc.id : toVirtualCreditDebtId(acc.id),
        name: appendBillSuffix ? `${acc.name} (Tagihan)` : acc.name,
        balance: bill,
        interestRate: rate,
        minPayment,
        purpose: 'consumptive',
        category: acc.type === 'credit-card' ? 'Kartu Kredit' : 'PayLater / Fintech',
        dueDay: acc.dueDay,
        isAccount: true,
        sourceAccountId: acc.id,
        creditLimit: limit,
        availableLimit,
        overlimitAmount,
        remainingLimit: acc.currentBalance,
      };
    });
}

/**
 * Single Source of Truth for merging explicit debts with virtual Credit Card / PayLater account bills.
 * Guarantees ID deduplication across raw account IDs and `acc-debt-*` virtual IDs so lists and React keys
 * never duplicate or double-count liabilities.
 */
export function buildUnifiedDebts(
  debts: readonly Debt[],
  accounts: readonly Account[],
  options: BuildUnifiedDebtsOptions = {}
): UnifiedDebtItem[] {
  const { activeOnly = false } = options;
  const virtualAccountDebts = buildCreditAccountVirtualDebts(accounts, options);

  const seenCanonicalIds = new Set<string>();
  const result: UnifiedDebtItem[] = [];

  for (const debt of debts) {
    if (activeOnly && debt.balance <= 0) continue;
    const rawId = stripVirtualCreditDebtPrefix(debt.id);
    const virtualId = toVirtualCreditDebtId(rawId);
    if (seenCanonicalIds.has(debt.id) || seenCanonicalIds.has(rawId) || seenCanonicalIds.has(virtualId)) {
      continue;
    }
    seenCanonicalIds.add(debt.id);
    seenCanonicalIds.add(rawId);
    seenCanonicalIds.add(virtualId);
    result.push({
      ...debt,
      isAccount: debt.id.startsWith(VIRTUAL_CREDIT_DEBT_PREFIX),
      ...(debt.id.startsWith(VIRTUAL_CREDIT_DEBT_PREFIX) ? { sourceAccountId: rawId } : {}),
    });
  }

  for (const accDebt of virtualAccountDebts) {
    const rawId = accDebt.sourceAccountId || stripVirtualCreditDebtPrefix(accDebt.id);
    const virtualId = toVirtualCreditDebtId(rawId);
    if (seenCanonicalIds.has(accDebt.id) || seenCanonicalIds.has(rawId) || seenCanonicalIds.has(virtualId)) {
      continue;
    }
    seenCanonicalIds.add(accDebt.id);
    seenCanonicalIds.add(rawId);
    seenCanonicalIds.add(virtualId);
    result.push(accDebt);
  }

  return result;
}
