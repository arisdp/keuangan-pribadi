import test from 'node:test';
import assert from 'node:assert/strict';
import { computePaginationSlice } from '../components/ui/TablePaginationBar';
import { hashAiPayload } from './aiClientCache';
import { runGlobalSearch } from './globalSearchEngine';
import { DEFAULT_COA_LIST } from '../coaUtils';
import { Account, Transaction } from '../types';

test('computePaginationSlice slices pages safely and clamps out-of-range page numbers', () => {
  const items = Array.from({ length: 23 }, (_, i) => i + 1);

  const page1 = computePaginationSlice(items, 1, 10);
  assert.equal(page1.totalPages, 3);
  assert.equal(page1.safePage, 1);
  assert.deepEqual(page1.pageItems, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  const page3 = computePaginationSlice(items, 99, 10);
  assert.equal(page3.safePage, 3);
  assert.equal(page3.startIndex, 20);
  assert.equal(page3.endIndex, 23);
  assert.deepEqual(page3.pageItems, [21, 22, 23]);

  const empty = computePaginationSlice([], 2, 10);
  assert.equal(empty.totalPages, 1);
  assert.equal(empty.safePage, 1);
  assert.deepEqual(empty.pageItems, []);
});

test('hashAiPayload produces stable deterministic hash for identical payloads and changes on mutation', () => {
  const base = { income: 12000000, expense: 7500000, month: '2026-12' };
  const h1 = hashAiPayload(base);
  const h2 = hashAiPayload({ ...base });
  const h3 = hashAiPayload({ ...base, expense: 7600000 });

  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.ok(h1.length > 0);
});

test('runGlobalSearch finds quick actions, reports, accounts, COA codes, and transactions', () => {
  const accounts: Account[] = [
    {
      id: 'acc-bca',
      name: 'Tabungan BCA Utama',
      type: 'bank',
      startingBalance: 25000000,
      currentBalance: 25000000,
    },
  ];
  const transactions: Transaction[] = [
    {
      id: 'tx-kopi',
      date: '2026-12-10',
      description: 'Kopi Kenangan Sudirman',
      category: 'Makan & Minum',
      type: 'expense',
      amount: 45000,
      accountId: 'acc-bca',
    },
  ];

  const defaultResults = runGlobalSearch('', {
    transactions,
    accounts,
    coaList: DEFAULT_COA_LIST,
  });
  assert.ok(defaultResults.some((r) => r.group === 'quick-action'));
  assert.ok(defaultResults.some((r) => r.group === 'menu'));

  const txResults = runGlobalSearch('kenangan', {
    transactions,
    accounts,
    coaList: DEFAULT_COA_LIST,
  });
  assert.equal(txResults.filter((r) => r.group === 'transaction').length, 1);
  assert.equal(txResults.find((r) => r.group === 'transaction')?.payload.kind, 'open-transaction');

  const coaResults = runGlobalSearch('1100', {
    transactions,
    accounts,
    coaList: DEFAULT_COA_LIST,
  });
  assert.ok(coaResults.some((r) => r.group === 'coa' && r.meta === '1100'));

  const accResults = runGlobalSearch('bca utama', {
    transactions,
    accounts,
    coaList: DEFAULT_COA_LIST,
  });
  assert.ok(accResults.some((r) => r.group === 'account' && r.title === 'Tabungan BCA Utama'));
});
