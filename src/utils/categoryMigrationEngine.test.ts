import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_CATEGORY_HIERARCHY,
  renameCategoryNode,
  resolveCategoryIdByName,
  resolveDisplayCategoryName,
} from '../categoryHierarchy';
import type { CategoryBudget, RecurringTransaction, Transaction } from '../types';
import {
  CURRENT_CATEGORY_MIGRATION_VERSION,
  migrateWorkspaceToCategorySingleReference,
} from './categoryMigrationEngine';

test('migrateWorkspaceToCategorySingleReference backfills legacy rows idempotently with zero orphans', () => {
  const legacyTransactions: Transaction[] = [
    {
      id: 'tx-1',
      date: '2026-10-01',
      accountId: 'acc-1',
      type: 'income',
      category: 'Gaji Utama',
      description: 'Gaji Oktober',
      amount: 12_000_000,
    },
    {
      id: 'tx-2',
      date: '2026-10-03',
      accountId: 'acc-1',
      type: 'expense',
      category: 'Servis Sepeda Kustom',
      description: 'Ganti rantai',
      amount: 175_000,
    },
    {
      id: 'tx-3',
      date: '2026-10-05',
      accountId: 'acc-1',
      type: 'expense',
      category: 'Beban Bunga KPR [5810]',
      description: 'Bunga KPR Oktober',
      amount: 1_500_000,
    },
    {
      id: 'tx-4',
      date: '2026-10-31',
      accountId: '',
      type: 'expense',
      category: 'Penyesuaian Beban Sub-Ledger',
      description: 'Koreksi subledger',
      amount: 250_000,
      isAdjustment: true,
      adjustmentType: 'subledger_posting',
      coaDebitCode: '5900',
      coaCreditCode: '2150',
    },
    {
      id: 'tx-5',
      date: '2026-10-31',
      accountId: '',
      type: 'income',
      category: 'Koreksi Beban',
      description: 'Pembalik beban 5xxx',
      amount: 100_000,
      isAdjustment: true,
      adjustmentType: 'reversal',
      coaDebitCode: '1200',
      coaCreditCode: '5900',
    },
  ];

  const legacyBudgets: CategoryBudget[] = [
    { category: 'Makanan', type: 'expense', limit: 2_000_000 },
    { category: 'Servis Sepeda Kustom', type: 'expense', limit: 300_000 },
  ];

  const legacyRecurring: RecurringTransaction[] = [
    {
      id: 'rec-1',
      title: 'Internet Rumah',
      type: 'expense',
      category: 'Internet',
      amount: 350_000,
      accountId: 'acc-1',
      frequency: 'monthly',
      dayOfMonth: 5,
      isActive: true,
    },
  ];

  const firstPass = migrateWorkspaceToCategorySingleReference({
    masterCategories: DEFAULT_CATEGORY_HIERARCHY,
    transactions: legacyTransactions,
    budgets: legacyBudgets,
    recurringTransactions: legacyRecurring,
  });

  assert.equal(firstPass.migrationVersion, CURRENT_CATEGORY_MIGRATION_VERSION);
  assert.equal(firstPass.report.changed, true);
  assert.ok(firstPass.report.createdCategories.includes('Servis Sepeda Kustom'));

  // Every transaction now has a durable categoryId
  for (const tx of firstPass.transactions) {
    assert.ok(tx.categoryId, `Transaction ${tx.id} must have categoryId`);
  }

  // Legacy bracket tag `[5810]` stripped cleanly
  const tx3 = firstPass.transactions.find((t) => t.id === 'tx-3')!;
  assert.equal(tx3.category.includes('[5810]'), false);

  // Legacy COA adjustments converted to explicit financialImpact
  const tx4 = firstPass.transactions.find((t) => t.id === 'tx-4')!;
  assert.equal(tx4.financialImpact, 'expense');
  const tx5 = firstPass.transactions.find((t) => t.id === 'tx-5')!;
  assert.equal(tx5.financialImpact, 'expense_reversal');

  // Budgets & recurring match the exact same categoryId
  const customTx = firstPass.transactions.find((t) => t.id === 'tx-2')!;
  const customBudget = firstPass.budgets.find((b) => b.category === 'Servis Sepeda Kustom')!;
  assert.equal(customBudget.categoryId, customTx.categoryId);
  assert.ok(firstPass.recurringTransactions[0].categoryId);

  // Second pass must be 100% idempotent (zero changes, identical IDs)
  const secondPass = migrateWorkspaceToCategorySingleReference({
    masterCategories: firstPass.masterCategories,
    transactions: firstPass.transactions,
    budgets: firstPass.budgets,
    recurringTransactions: firstPass.recurringTransactions,
  });
  assert.equal(secondPass.report.changed, false);
  assert.equal(secondPass.report.createdCategories.length, 0);
  assert.equal(secondPass.report.backfilledTransactions, 0);
  assert.equal(secondPass.report.convertedAdjustments, 0);
});

test('renameCategoryNode preserves old name as alias and keeps categoryId resolution intact', () => {
  const makananId = resolveCategoryIdByName('Makanan', DEFAULT_CATEGORY_HIERARCHY, 'expense');
  assert.ok(makananId);

  const renamedTree = renameCategoryNode(DEFAULT_CATEGORY_HIERARCHY, makananId!, 'Kuliner & Makan');
  assert.equal(resolveDisplayCategoryName(makananId, 'Makanan', renamedTree), 'Kuliner & Makan');
  // Historical bank import or legacy string "Makanan" still resolves to the renamed node's ID via alias
  assert.equal(resolveCategoryIdByName('Makanan', renamedTree, 'expense'), makananId);
});
