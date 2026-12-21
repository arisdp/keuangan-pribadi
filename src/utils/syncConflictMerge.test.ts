import test from 'node:test';
import assert from 'node:assert/strict';
import type { Account, Transaction } from '../types';
import { smartMergeTransactionsOnConflict } from './syncConflictMerge';

test('smartMergeTransactionsOnConflict preserves server rows and appends local-only transactions without double counting', () => {
  const serverAccounts: Account[] = [
    {
      id: 'acc-1',
      name: 'BCA',
      type: 'bank',
      startingBalance: 1_000_000,
      currentBalance: 900_000,
    },
  ];

  const serverTransactions: Transaction[] = [
    {
      id: 'tx-server-1',
      date: '2026-12-20',
      type: 'expense',
      category: 'Makan & Minum',
      amount: 100_000,
      description: 'Makan di laptop',
      accountId: 'acc-1',
    },
  ];

  const localTransactions: Transaction[] = [
    {
      id: 'tx-local-1',
      date: '2026-12-21',
      type: 'expense',
      category: 'Makan & Minum',
      amount: 25_000,
      description: 'Kopi di HP',
      accountId: 'acc-1',
    },
    // Duplicate ID already on server must not be duplicated
    serverTransactions[0],
  ];

  const merged = smartMergeTransactionsOnConflict(
    localTransactions,
    serverTransactions,
    serverAccounts
  );

  assert.equal(merged.addedFromLocalCount, 1);
  assert.equal(merged.keptFromServerCount, 1);
  assert.equal(merged.mergedTransactions.length, 2);
  assert.equal(merged.mergedTransactions[0].id, 'tx-local-1');
  assert.equal(merged.mergedAccounts[0].currentBalance, 875_000);
});
