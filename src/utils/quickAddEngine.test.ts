import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Account, Debt, RecurringTransaction, Transaction } from '../types';
import {
  buildUpcomingObligations,
  bumpTemplateUsage,
  computeMonthlyDueDate,
  evaluateCashSufficiency,
  extractFrequentTransactionSuggestions,
  formatDueCountdownLabel,
  isEmoneyOrEwalletAccount,
  QuickAddTemplate,
  removeQuickAddTemplate,
  suggestDefaultTransferPair,
  togglePinQuickAddTemplate,
  upsertQuickAddTemplate,
} from './quickAddEngine';

const sampleAccounts: Account[] = [
  {
    id: 'acc-bca',
    name: 'Bank BCA Utama',
    type: 'bank',
    startingBalance: 10000000,
    currentBalance: 8500000,
  },
  {
    id: 'acc-flazz',
    name: 'BCA Flazz Card',
    type: 'e-wallet',
    startingBalance: 200000,
    currentBalance: 120000,
    iconKey: 'emoney_flazz',
  },
  {
    id: 'acc-cc',
    name: 'Kartu Kredit Mandiri',
    type: 'credit-card',
    startingBalance: 0,
    currentBalance: -2400000,
    creditLimit: 15000000,
    usedLimit: 2400000,
    dueDay: 20,
    minPayment: 240000,
  },
];

describe('quickAddEngine', () => {
  it('detects Indonesian e-money and e-wallet accounts accurately', () => {
    assert.equal(isEmoneyOrEwalletAccount(sampleAccounts[0]), false);
    assert.equal(isEmoneyOrEwalletAccount(sampleAccounts[1]), true);
    assert.equal(
      isEmoneyOrEwalletAccount({
        type: 'cash',
        name: 'Mandiri e-Money Tol',
        iconKey: 'emoney_mandiri',
      }),
      true
    );
  });

  it('suggests bank-to-emoney default transfer pair and respects remembered pair', () => {
    const defaultPair = suggestDefaultTransferPair(sampleAccounts, {});
    assert.deepEqual(defaultPair, {
      fromAccountId: 'acc-bca',
      toAccountId: 'acc-flazz',
    });

    const rememberedPair = suggestDefaultTransferPair(sampleAccounts, {
      lastTransferFromAccountId: 'acc-flazz',
      lastTransferToAccountId: 'acc-bca',
    });
    assert.deepEqual(rememberedPair, {
      fromAccountId: 'acc-flazz',
      toAccountId: 'acc-bca',
    });
  });

  it('upserts, pins, bumps usage, and removes saved templates', () => {
    let list: QuickAddTemplate[] = [];
    list = upsertQuickAddTemplate(list, {
      label: 'Kopi Pagi',
      mode: 'expense',
      amount: 28000,
      accountId: 'acc-bca',
      category: 'Makan & Minum',
      description: 'Kopi susu',
      pinned: false,
    });
    list = upsertQuickAddTemplate(list, {
      label: 'Top-Up Flazz',
      mode: 'transfer',
      amount: 100000,
      accountId: 'acc-bca',
      toAccountId: 'acc-flazz',
      adminFee: 1500,
      pinned: true,
    });

    assert.equal(list.length, 2);
    assert.equal(list[0].label, 'Top-Up Flazz');

    list = togglePinQuickAddTemplate(list, list[1].id);
    list = bumpTemplateUsage(list, list[1].id);
    assert.ok((list[0].usageCount || 0) >= 1);

    const removed = removeQuickAddTemplate(list, list[0].id);
    assert.equal(removed.length, 1);
  });

  it('extracts frequent real-history suggestions while ignoring transfers and adjustments', () => {
    const txs: Transaction[] = [
      {
        id: 't1',
        date: '2026-12-10',
        accountId: 'acc-bca',
        type: 'expense',
        category: 'Makan & Minum',
        description: 'Kopi Kenangan',
        amount: 25000,
      },
      {
        id: 't2',
        date: '2026-12-12',
        accountId: 'acc-bca',
        type: 'expense',
        category: 'Makan & Minum',
        description: 'Kopi Kenangan',
        amount: 29000,
      },
      {
        id: 't3',
        date: '2026-12-13',
        accountId: 'acc-bca',
        type: 'expense',
        category: 'Mutasi Keluar',
        description: 'Transfer ke Flazz',
        amount: 100000,
      },
      {
        id: 't4',
        date: '2026-12-14',
        accountId: 'acc-bca',
        type: 'expense',
        category: 'Depresiasi',
        description: 'Penyesuaian',
        amount: 500000,
        isAdjustment: true,
      },
    ];

    const suggestions = extractFrequentTransactionSuggestions(txs, sampleAccounts, 5);
    assert.equal(suggestions.length, 1);
    assert.equal(suggestions[0].label, 'Kopi Kenangan');
    assert.equal(suggestions[0].occurrences, 2);
  });

  it('clamps monthly due dates cleanly for shorter months like February', () => {
    const febDate = computeMonthlyDueDate(31, new Date(2026, 1, 10), false);
    assert.equal(febDate.getFullYear(), 2026);
    assert.equal(febDate.getMonth(), 1);
    assert.equal(febDate.getDate(), 28);
  });

  it('builds unified upcoming obligations across recurring bills, credit cards, and KPR debts and evaluates cash sufficiency', () => {
    const refDate = new Date(2026, 11, 17);
    const recurring: RecurringTransaction[] = [
      {
        id: 'rec-1',
        title: 'Internet Rumah Biznet',
        type: 'expense',
        category: 'Utilitas & Tagihan',
        amount: 425000,
        accountId: 'acc-bca',
        frequency: 'monthly',
        dayOfMonth: 19,
        isActive: true,
      },
      {
        id: 'rec-paid',
        title: 'Listrik PLN',
        type: 'expense',
        category: 'Utilitas & Tagihan',
        amount: 600000,
        accountId: 'acc-bca',
        frequency: 'monthly',
        dayOfMonth: 15,
        isActive: true,
        lastProcessedDate: '2026-12-15',
      },
    ];

    const debts: Debt[] = [
      {
        id: 'debt-kpr',
        name: 'KPR Rumah BCA',
        balance: 450000000,
        interestRate: 7.5,
        minPayment: 6500000,
        purpose: 'productive',
        category: 'KPR / Properti',
        dueDay: 25,
        kprScheme: 'tiered',
      },
    ];

    const obligations = buildUpcomingObligations({
      recurringTransactions: recurring,
      accounts: sampleAccounts,
      debts,
      transactions: [],
      referenceDate: refDate,
      urgentHorizonDays: 14,
      maxHorizonDays: 31,
    });

    const urgent = obligations.filter((o) => o.isUrgent);
    assert.deepEqual(
      urgent.map((o) => o.sourceId),
      ['rec-1', 'acc-cc', 'debt-kpr']
    );
    assert.equal(urgent[0].daysUntilDue, 2);
    assert.equal(urgent[2].isKpr, true);

    const cashCheck = evaluateCashSufficiency(obligations, sampleAccounts, 'acc-bca');
    assert.equal(cashCheck.totalUrgentAmount, 9325000);
    assert.equal(cashCheck.totalLiquidCash, 8620000);
    assert.equal(cashCheck.isLiquidCashSufficient, false);
    assert.equal(cashCheck.shortfallLiquid, 705000);
    assert.equal(formatDueCountdownLabel(-2), 'Lewat 2 hari');
    assert.equal(formatDueCountdownLabel(0), 'Jatuh tempo hari ini');
  });
});
