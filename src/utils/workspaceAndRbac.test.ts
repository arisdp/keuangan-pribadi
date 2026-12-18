import test from 'node:test';
import assert from 'node:assert/strict';
import {
  auditCrossEntityLeakage,
  canRolePerformAction,
  filterRecordsByEntity,
} from './workspaceEntityEngine';
import {
  auditInlineBase64ReceiptBloat,
  buildReceiptObjectStorageKey,
} from './receiptStorageAdapter';
import { Account, Transaction } from '../types';

test('RBAC permission matrix enforces owner, finance, and read-only auditor boundaries', () => {
  assert.equal(canRolePerformAction('owner', 'delete_account'), true);
  assert.equal(canRolePerformAction('owner', 'reopen_period'), true);

  assert.equal(canRolePerformAction('finance', 'write_transaction'), true);
  assert.equal(canRolePerformAction('finance', 'close_period'), true);
  assert.equal(canRolePerformAction('finance', 'reopen_period'), false);
  assert.equal(canRolePerformAction('finance', 'delete_account'), false);

  assert.equal(canRolePerformAction('auditor', 'read'), true);
  assert.equal(canRolePerformAction('auditor', 'export_audit'), true);
  assert.equal(canRolePerformAction('auditor', 'write_transaction'), false);
  assert.equal(canRolePerformAction('auditor', 'manage_master'), false);
});

test('Multi-Entity engine isolates personal vs business records and detects cross-entity leakage', () => {
  const accounts: Array<Account & { entityId?: 'personal' | 'business' }> = [
    { id: 'acc-p', name: 'BCA Pribadi', type: 'bank', startingBalance: 0, currentBalance: 5_000_000, entityId: 'personal' },
    { id: 'acc-b', name: 'Mandiri Usaha', type: 'bank', startingBalance: 0, currentBalance: 25_000_000, entityId: 'business' },
  ];
  const txs: Transaction[] = [
    { id: 't-p', date: '2026-12-18', accountId: 'acc-p', type: 'expense', category: 'Makanan', description: 'Makan', amount: 50_000, entityId: 'personal' },
    { id: 't-b', date: '2026-12-18', accountId: 'acc-b', type: 'income', category: 'Penjualan', description: 'Invoice #1', amount: 2_000_000, entityId: 'business' },
    { id: 't-leak', date: '2026-12-18', accountId: 'acc-b', type: 'expense', category: 'Belanja Pribadi', description: 'Campur', amount: 300_000, entityId: 'personal' },
  ];

  assert.equal(filterRecordsByEntity(txs, 'personal').length, 2);
  assert.equal(filterRecordsByEntity(txs, 'business').length, 1);

  const leaks = auditCrossEntityLeakage(txs, accounts);
  assert.equal(leaks.length, 1);
  assert.equal(leaks[0].transactionId, 't-leak');
  assert.equal(leaks[0].transactionEntityId, 'personal');
  assert.equal(leaks[0].accountEntityId, 'business');
});

test('Receipt storage adapter builds safe R2/S3 keys and flags oversized inline Base64 bloat', () => {
  const key = buildReceiptObjectStorageKey('user-ariesd', 'tx-100', 'Struk BCA #12.jpg');
  assert.equal(key, 'receipts/user-ariesd/tx-100/Struk_BCA__12.jpg');

  const bigBase64 = 'data:image/jpeg;base64,' + 'A'.repeat(300_000);
  const txs: Transaction[] = [
    {
      id: 'tx-big',
      date: '2026-12-18',
      accountId: 'acc-1',
      type: 'expense',
      category: 'Operasional',
      description: 'Struk besar',
      amount: 100_000,
      receiptImageDataUrl: bigBase64,
    },
    {
      id: 'tx-r2',
      date: '2026-12-18',
      accountId: 'acc-1',
      type: 'expense',
      category: 'Operasional',
      description: 'Struk R2',
      amount: 100_000,
      receiptStorageKey: key,
      receiptStorageProvider: 'r2',
    },
  ];

  const report = auditInlineBase64ReceiptBloat(txs);
  assert.equal(report.totalAttachedReceipts, 2);
  assert.equal(report.inlineBase64Count, 1);
  assert.equal(report.objectStorageCount, 1);
  assert.deepEqual(report.oversizedTransactionIds, ['tx-big']);
  assert.equal(report.needsObjectStorageMigration, true);
});
