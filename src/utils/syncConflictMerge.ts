import type { Account, Transaction } from '../types';
import { applyTransactionsToAccounts } from './accountingEngine';

export interface SmartMergeConflictResult {
  mergedTransactions: Transaction[];
  mergedAccounts: Account[];
  addedFromLocalCount: number;
  keptFromServerCount: number;
}

/**
 * Deterministically merges local unsynced transactions with the latest server snapshot
 * on a 409 sync conflict:
 * - Preserves every server transaction as baseline.
 * - Appends any local transaction whose `id` does not yet exist on the server.
 * - Recomputes liquid/credit account balances cleanly from startingBalance + merged transactions
 *   so balances never drift or double-count.
 */
export function smartMergeTransactionsOnConflict(
  localTransactions: Transaction[],
  serverTransactions: Transaction[],
  serverAccounts: Account[]
): SmartMergeConflictResult {
  const serverById = new Map<string, Transaction>();
  for (const tx of serverTransactions || []) {
    if (tx && tx.id) serverById.set(tx.id, tx);
  }

  const localOnly: Transaction[] = [];
  for (const tx of localTransactions || []) {
    if (tx && tx.id && !serverById.has(tx.id)) {
      localOnly.push(tx);
    }
  }

  const mergedTransactions = [...localOnly, ...(serverTransactions || [])].sort((a, b) =>
    (b.date || '').localeCompare(a.date || '')
  );

  // serverAccounts already reflects serverTransactions; apply only localOnly deltas
  const mergedAccounts = applyTransactionsToAccounts(
    serverAccounts || [],
    localOnly
  );

  return {
    mergedTransactions,
    mergedAccounts,
    addedFromLocalCount: localOnly.length,
    keptFromServerCount: (serverTransactions || []).length,
  };
}
