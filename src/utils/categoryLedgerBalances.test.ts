import test from 'node:test';
import assert from 'node:assert/strict';
import type { Account, Debt, Transaction } from '../types';
import { DEFAULT_CATEGORY_HIERARCHY, renameCategoryNode } from '../categoryHierarchy';
import { calculateCategoryLedgerBalances } from './categoryLedgerBalances';
import { calculateBalanceSheet, calculateIncomeStatementSummary } from './accountingEngine';

test('calculateCategoryLedgerBalances separates distinct categories 1-to-1, reconciles wallets honestly, and matches Income Statement & Balance Sheet to Rp 0', () => {
  const accounts: Account[] = [
    {
      id: 'acc-bca',
      name: 'BCA Tabungan',
      type: 'bank',
      startingBalance: 5_000_000,
      currentBalance: 9_925_000, // 5M + 5M - 25k - 50k = 9,925,000 (reconciled!)
    },
  ];

  const transactions: Transaction[] = [
    {
      id: 'tx-1',
      date: '2026-12-01',
      type: 'income',
      category: 'Gaji Bulanan',
      amount: 5_000_000,
      description: 'Gaji Desember',
      accountId: 'acc-bca',
    },
    {
      id: 'tx-2',
      date: '2026-12-02',
      type: 'expense',
      category: 'Kopi Pagi',
      amount: 25_000,
      description: 'Kopi susu',
      accountId: 'acc-bca',
    },
    {
      id: 'tx-3',
      date: '2026-12-03',
      type: 'expense',
      category: 'Makan Siang',
      amount: 50_000,
      description: 'Nasi padang',
      accountId: 'acc-bca',
    },
  ];

  const debts: Debt[] = [
    {
      id: 'debt-1',
      name: 'SPinjam',
      category: 'Pinjaman',
      purpose: 'consumptive',
      balance: 1_000_000,
      interestRate: 3.95,
      minPayment: 247_419,
      dueDate: '2026-12-15',
    },
  ];

  const ledger = calculateCategoryLedgerBalances({
    transactions,
    accounts,
    debts,
    masterCategories: DEFAULT_CATEGORY_HIERARCHY,
  });

  // Honest wallet reconciliation: 5M + 5M - 75k === 9,925,000 -> variance Rp 0
  assert.equal(ledger.isReconciled, true);
  assert.equal(ledger.allWalletsReconciled, true);
  assert.equal(ledger.unreconciledWalletCount, 0);
  assert.equal(ledger.totalWalletVariance, 0);

  // Category rows separated 1-to-1
  const kopiRow = ledger.categoryRows.find((r) => r.label === 'Kopi Pagi');
  const makanRow = ledger.categoryRows.find((r) => r.label === 'Makan Siang');
  const gajiRow = ledger.categoryRows.find((r) => r.label === 'Gaji Bulanan');
  assert.ok(kopiRow && kopiRow.amount === 25_000 && kopiRow.section === 'Pengeluaran');
  assert.ok(makanRow && makanRow.amount === 50_000 && makanRow.section === 'Pengeluaran');
  assert.ok(gajiRow && gajiRow.amount === 5_000_000 && gajiRow.section === 'Pemasukan');

  // Exact Rp 0 match with Income Statement & Balance Sheet
  const pnl = calculateIncomeStatementSummary(transactions, DEFAULT_CATEGORY_HIERARCHY);
  assert.equal(ledger.totalIncome, pnl.operatingIncome);
  assert.equal(ledger.totalExpense, pnl.operatingExpense);
  assert.equal(ledger.netOperatingResult, pnl.netOperatingProfit);

  const bs = calculateBalanceSheet(accounts, [], [], debts, [], transactions);
  assert.equal(ledger.totalAssets, bs.totalAssets);
  assert.equal(ledger.totalLiabilities, bs.totalLiabilities);
  assert.equal(ledger.netEquity, bs.equity);

  // Classical accounting Trial Balance (Neraca Saldo) balances Debit === Credit purely from Categories
  assert.ok(ledger.trialBalanceRows.length >= 6);
  assert.equal(ledger.totalTrialDebit, ledger.totalTrialCredit);
  assert.ok(ledger.trialBalanceRows.some((r) => r.group === 'Aset'));
  assert.ok(ledger.trialBalanceRows.some((r) => r.group === 'Kewajiban'));
  assert.ok(ledger.trialBalanceRows.some((r) => r.group === 'Ekuitas'));
  assert.ok(ledger.trialBalanceRows.some((r) => r.group === 'Pemasukan' && r.label === 'Gaji Bulanan'));
  assert.ok(ledger.trialBalanceRows.some((r) => r.group === 'Pengeluaran' && r.label === 'Kopi Pagi'));
});

test('calculateCategoryLedgerBalances surfaces wallet discrepancy honestly instead of hiding it with a plug', () => {
  const accounts: Account[] = [
    {
      id: 'acc-bca',
      name: 'BCA Tabungan',
      type: 'bank',
      startingBalance: 5_000_000,
      currentBalance: 4_500_000, // Missing Rp 500k with no transactions!
    },
  ];

  const ledger = calculateCategoryLedgerBalances({
    transactions: [],
    accounts,
  });

  assert.equal(ledger.isReconciled, false);
  assert.equal(ledger.unreconciledWalletCount, 1);
  assert.equal(ledger.totalWalletVariance, 500_000);
  assert.equal(ledger.walletReconciliations[0].variance, -500_000);
  assert.equal(ledger.walletReconciliations[0].isReconciled, false);
});

test('calculateCategoryLedgerBalances resolves renamed categories by durable categoryId without splitting rows', () => {
  const renamedTree = renameCategoryNode(DEFAULT_CATEGORY_HIERARCHY, 'item-makanan', 'Kuliner & Jajan');
  const accounts: Account[] = [
    {
      id: 'acc-1',
      name: 'Dompet',
      type: 'cash',
      startingBalance: 1_000_000,
      currentBalance: 850_000,
    },
  ];
  const txs: Transaction[] = [
    {
      id: 'tx-old',
      date: '2026-12-01',
      type: 'expense',
      category: 'Makanan',
      categoryId: 'item-makanan',
      amount: 100_000,
      description: 'Makan lama',
      accountId: 'acc-1',
    },
    {
      id: 'tx-new',
      date: '2026-12-02',
      type: 'expense',
      category: 'Kuliner & Jajan',
      categoryId: 'item-makanan',
      amount: 50_000,
      description: 'Makan baru',
      accountId: 'acc-1',
    },
  ];

  const ledger = calculateCategoryLedgerBalances({
    transactions: txs,
    accounts,
    masterCategories: renamedTree,
  });

  const mergedRows = ledger.categoryRows.filter((r) => r.section === 'Pengeluaran');
  assert.equal(mergedRows.length, 1);
  assert.equal(mergedRows[0].label, 'Kuliner & Jajan');
  assert.equal(mergedRows[0].amount, 150_000);
  assert.equal(mergedRows[0].txCount, 2);
});
