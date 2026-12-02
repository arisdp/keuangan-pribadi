import test from 'node:test';
import assert from 'node:assert/strict';
import { CategoryNode } from '../categoryHierarchy';
import { CategoryBudget, Transaction } from '../types';
import {
  buildCurrentMonthSpendingBreakdown,
  getUnbudgetedCategorySuggestions,
} from './spendingBreakdown';

test('buildCurrentMonthSpendingBreakdown aggregates current-month operating expenses and KPR interest while excluding transfers and prior months', () => {
  const transactions: Transaction[] = [
    // Current month operating expenses (Dec 2026)
    {
      id: 'tx-1',
      date: '2026-12-01',
      type: 'expense',
      category: 'Makan & Minum',
      description: 'Groceries',
      amount: 1200000,
      accountId: 'acc-1',
    },
    {
      id: 'tx-2',
      date: '2026-12-02',
      type: 'expense',
      category: 'makan & minum', // case-insensitive merge
      description: 'Lunch',
      amount: 300000,
      accountId: 'acc-1',
    },
    {
      id: 'tx-3',
      date: '2026-12-03',
      type: 'expense',
      category: 'Transportasi',
      description: 'BBM',
      amount: 500000,
      accountId: 'acc-1',
    },
    // KPR installment with interest split: only interestPart (1,000,000) counts as expense
    {
      id: 'tx-kpr',
      date: '2026-12-05',
      type: 'expense',
      category: 'Cicilan KPR',
      description: 'Angsuran KPR',
      amount: 3500000,
      accountId: 'acc-1',
      linkedDebtAction: 'pay',
      linkedKprBreakdown: {
        principalPart: 2500000,
        interestPart: 1000000,
        interestCategory: 'Beban Bunga KPR',
      },
    },
    // Internal transfer MUST be excluded
    {
      id: 'tx-transfer',
      date: '2026-12-04',
      type: 'expense',
      category: 'Mutasi Keluar',
      description: 'Pindah rekening',
      amount: 4000000,
      accountId: 'acc-1',
    },
    // Prior month MUST be excluded
    {
      id: 'tx-nov',
      date: '2026-11-29',
      type: 'expense',
      category: 'Hiburan',
      description: 'Bioskop Nov',
      amount: 900000,
      accountId: 'acc-1',
    },
  ];

  const refDate = new Date(2026, 11, 2); // Dec 2026
  const breakdown = buildCurrentMonthSpendingBreakdown(transactions, undefined, refDate);

  assert.equal(breakdown.monthKey, '2026-12');
  assert.equal(breakdown.periodLabel, 'Desember 2026');
  assert.equal(breakdown.totalExpenses, 3000000); // 1.5M + 0.5M + 1.0M
  assert.equal(breakdown.categories.length, 3);
  assert.equal(breakdown.chartSlices.length, 3);

  assert.equal(breakdown.categories[0].name, 'Makan & Minum');
  assert.equal(breakdown.categories[0].amount, 1500000);
  assert.equal(breakdown.categories[0].percentage, 50);
  assert.equal(breakdown.categories[0].transactionCount, 2);

  assert.equal(breakdown.categories[1].name, 'Beban Bunga KPR');
  assert.equal(breakdown.categories[1].amount, 1000000);
});

test('buildCurrentMonthSpendingBreakdown groups categories beyond top 7 into an Others slice while keeping all categories listed', () => {
  const transactions: Transaction[] = Array.from({ length: 10 }, (_, idx) => ({
    id: `tx-${idx}`,
    date: '2026-12-02',
    type: 'expense',
    category: `Kategori ${idx + 1}`,
    description: `Item ${idx + 1}`,
    amount: (10 - idx) * 100000,
    accountId: 'acc-1',
  }));

  const refDate = new Date(2026, 11, 2);
  const breakdown = buildCurrentMonthSpendingBreakdown(transactions, undefined, refDate);

  assert.equal(breakdown.categories.length, 10);
  assert.equal(breakdown.chartSlices.length, 8); // Top 7 + Lainnya (3 kategori)
  const othersSlice = breakdown.chartSlices[7];
  assert.equal(othersSlice.isOthersGroup, true);
  assert.equal(othersSlice.groupedCategoryCount, 3);
  assert.equal(othersSlice.amount, 300000 + 200000 + 100000);
  assert.equal(breakdown.categories[8].chartSliceIndex, 7);
  assert.equal(breakdown.categories[8].isGroupedInOthers, true);
});

test('getUnbudgetedCategorySuggestions excludes existing budgets and enriches unbudgeted categories with recent monthly averages', () => {
  const masterCategories: CategoryNode[] = [
    {
      id: 'type-expense',
      name: 'Beban & Pengeluaran',
      type: 'type',
      transactionType: 'expense',
      children: [
        { id: 'c1', name: 'Makan & Minum', type: 'item', transactionType: 'expense' },
        { id: 'c2', name: 'Pendidikan', type: 'item', transactionType: 'expense' },
        { id: 'c3', name: 'Kesehatan', type: 'item', transactionType: 'expense' },
      ],
    },
    {
      id: 'type-saving',
      name: 'Tabungan',
      type: 'type',
      transactionType: 'saving',
      children: [
        { id: 's1', name: 'Dana Darurat', type: 'item', transactionType: 'saving' },
      ],
    },
  ];

  const existingBudgets: CategoryBudget[] = [
    { category: 'Makan & Minum', type: 'expense', limit: 2500000 },
  ];

  const transactions: Transaction[] = [
    { id: 't1', date: '2026-11-10', type: 'expense', category: 'Kesehatan', description: 'Klinik', amount: 400000, accountId: 'a1' },
    { id: 't2', date: '2026-12-01', type: 'expense', category: 'Kesehatan', description: 'Apotek', amount: 600000, accountId: 'a1' },
    { id: 't3', date: '2026-12-02', type: 'expense', category: 'Hobi Fotografi', description: 'Lensa', amount: 900000, accountId: 'a1' },
  ];

  const refDate = new Date(2026, 11, 2);
  const suggestions = getUnbudgetedCategorySuggestions(
    masterCategories,
    transactions,
    existingBudgets,
    'expense',
    refDate
  );

  const names = suggestions.map((s) => s.name);
  // Already budgeted category MUST be excluded, saving category MUST be excluded
  assert.ok(!names.includes('Makan & Minum'));
  assert.ok(!names.includes('Dana Darurat'));
  // Both master and history unbudgeted expense categories MUST be present
  assert.ok(names.includes('Pendidikan'));
  assert.ok(names.includes('Kesehatan'));
  assert.ok(names.includes('Hobi Fotografi'));

  const kesehatan = suggestions.find((s) => s.name === 'Kesehatan');
  assert.ok(kesehatan);
  assert.equal(kesehatan.recentMonthlyAvg, 500000); // (400k + 600k) / 2 active months
  assert.equal(kesehatan.currentMonthSpent, 600000);
});
