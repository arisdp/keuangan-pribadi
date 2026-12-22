import type { Transaction } from '../types';

export type IncrementalTxDelta =
  | { kind: 'create'; tx: Transaction }
  | { kind: 'update'; tx: Transaction }
  | { kind: 'delete'; id: string }
  | null;

const TRANSACTION_ONLY_DOMAINS = new Set([
  'transactions',
  'accounts',
  'journalEntries',
  'journalLines',
]);

/**
 * Checks whether a transaction can be safely persisted via the single-row
 * incremental CRUD endpoints (POST/PATCH/DELETE /api/db/transactions) without
 * requiring multi-table domain synchronization.
 */
export function isPlainIncrementalTransaction(tx: Transaction): boolean {
  return Boolean(
    tx &&
      tx.id &&
      tx.accountId &&
      ['income', 'expense', 'saving', 'investment'].includes(tx.type) &&
      !tx.isAdjustment &&
      !tx.reversalOfTxId &&
      !tx.debtDisbursementMode &&
      !tx.linkedDebtId &&
      !tx.linkedInvestmentId &&
      !tx.linkedFixedAssetId &&
      !tx.linkedEmergencyTxId &&
      !tx.linkedAccountId &&
      !tx.isReimbursable &&
      !tx.linkedReimbursementSourceTxId &&
      !tx.receiptImageDataUrl &&
      !tx.originalCurrency
  );
}

/**
 * Detects if a state change consists strictly of a single plain transaction
 * create, update, or delete (with no side-effect edits to debts, budgets,
 * investments, fixed assets, or master configs).
 */
export function detectSinglePlainTransactionDelta(
  prevList: Transaction[] | null,
  nextList: Transaction[],
  dirtyDomains: string[]
): IncrementalTxDelta {
  if (!prevList || dirtyDomains.length === 0) return null;
  if (!dirtyDomains.every((d) => TRANSACTION_ONLY_DOMAINS.has(d))) return null;

  const prevMap = new Map(prevList.map((t) => [t.id, t]));
  const nextMap = new Map(nextList.map((t) => [t.id, t]));

  const added: Transaction[] = [];
  const removed: Transaction[] = [];
  const modified: Transaction[] = [];

  for (const [id, tx] of nextMap.entries()) {
    const old = prevMap.get(id);
    if (!old) {
      added.push(tx);
    } else if (
      old.date !== tx.date ||
      old.amount !== tx.amount ||
      old.category !== tx.category ||
      old.categoryId !== tx.categoryId ||
      old.financialImpact !== tx.financialImpact ||
      old.description !== tx.description ||
      old.type !== tx.type ||
      old.accountId !== tx.accountId ||
      old.receiptType !== tx.receiptType ||
      old.receiptStorageKey !== tx.receiptStorageKey ||
      old.receiptStorageProvider !== tx.receiptStorageProvider
    ) {
      modified.push(tx);
    }
  }
  for (const [id, old] of prevMap.entries()) {
    if (!nextMap.has(id)) removed.push(old);
  }

  if (added.length === 1 && removed.length === 0 && modified.length === 0) {
    return isPlainIncrementalTransaction(added[0]) ? { kind: 'create', tx: added[0] } : null;
  }
  if (removed.length === 1 && added.length === 0 && modified.length === 0) {
    return isPlainIncrementalTransaction(removed[0]) ? { kind: 'delete', id: removed[0].id } : null;
  }
  if (modified.length === 1 && added.length === 0 && removed.length === 0) {
    const prevTx = prevMap.get(modified[0].id);
    return prevTx &&
      isPlainIncrementalTransaction(prevTx) &&
      isPlainIncrementalTransaction(modified[0])
      ? { kind: 'update', tx: modified[0] }
      : null;
  }
  return null;
}
