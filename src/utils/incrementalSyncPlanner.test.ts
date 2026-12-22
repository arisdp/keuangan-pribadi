import assert from 'node:assert/strict';
import test from 'node:test';
import type { Transaction } from '../types';
import {
  detectSinglePlainTransactionDelta,
  isPlainIncrementalTransaction,
} from './incrementalSyncPlanner';

const baseTx: Transaction = {
  id: 'tx-1',
  date: '2026-03-10',
  accountId: 'acc-bca',
  type: 'expense',
  category: 'Makan & Minum',
  categoryId: 'cat-makan',
  financialImpact: 'expense',
  description: 'Makan siang',
  amount: 45_000,
};

test('detectSinglePlainTransactionDelta detects single plain create, update, and delete', () => {
  const createdTx: Transaction = { ...baseTx, id: 'tx-2', amount: 30_000, description: 'Kopi' };
  const createDelta = detectSinglePlainTransactionDelta(
    [baseTx],
    [baseTx, createdTx],
    ['transactions', 'accounts']
  );
  assert.deepEqual(createDelta, { kind: 'create', tx: createdTx });

  const updatedTx: Transaction = {
    ...baseTx,
    amount: 55_000,
    receiptStorageKey: 'rcpt-123',
    receiptStorageProvider: 'server_blob',
  };
  const updateDelta = detectSinglePlainTransactionDelta(
    [baseTx],
    [updatedTx],
    ['transactions', 'accounts']
  );
  assert.deepEqual(updateDelta, { kind: 'update', tx: updatedTx });

  const deleteDelta = detectSinglePlainTransactionDelta(
    [baseTx, createdTx],
    [baseTx],
    ['transactions', 'accounts']
  );
  assert.deepEqual(deleteDelta, { kind: 'delete', id: 'tx-2' });
});

test('detectSinglePlainTransactionDelta falls back to selective sync for multi-domain or linked transactions', () => {
  const createdTx: Transaction = { ...baseTx, id: 'tx-2', amount: 30_000 };

  // Debt or budget changed alongside transaction -> must NOT use single-row endpoint
  assert.equal(
    detectSinglePlainTransactionDelta([baseTx], [baseTx, createdTx], ['transactions', 'accounts', 'debts']),
    null
  );
  assert.equal(
    detectSinglePlainTransactionDelta([baseTx], [baseTx, createdTx], ['transactions', 'budgets']),
    null
  );

  // Linked transfer / debt / adjustment / FX / inline base64 receipt -> fallback to selective sync
  const linkedTransfer: Transaction = { ...createdTx, linkedAccountId: 'acc-mandiri' };
  assert.equal(isPlainIncrementalTransaction(linkedTransfer), false);
  assert.equal(
    detectSinglePlainTransactionDelta([baseTx], [baseTx, linkedTransfer], ['transactions', 'accounts']),
    null
  );

  const debtPayment: Transaction = { ...createdTx, linkedDebtId: 'debt-kpr' };
  assert.equal(isPlainIncrementalTransaction(debtPayment), false);

  const adjustment: Transaction = { ...createdTx, isAdjustment: true, accountId: '' };
  assert.equal(isPlainIncrementalTransaction(adjustment), false);

  // Bulk insert (2+ transactions) -> fallback to selective sync
  const bulk2: Transaction = { ...baseTx, id: 'tx-3', amount: 15_000 };
  assert.equal(
    detectSinglePlainTransactionDelta([baseTx], [baseTx, createdTx, bulk2], ['transactions', 'accounts']),
    null
  );
});
