import test from 'node:test';
import assert from 'node:assert/strict';
import { Account, Debt } from '../types';
import {
  buildCreditAccountVirtualDebts,
  buildUnifiedDebts,
  stripVirtualCreditDebtPrefix,
  toVirtualCreditDebtId,
} from './unifiedDebts';

const sampleAccounts: Account[] = [
  {
    id: 'acc-bca',
    name: 'Bank BCA',
    type: 'bank',
    startingBalance: 10000000,
    currentBalance: 10000000,
  },
  {
    id: 'acc-cc-1',
    name: 'BCA Everyday Card',
    type: 'credit-card',
    startingBalance: 15000000,
    creditLimit: 15000000,
    currentBalance: 12000000, // 3,000,000 bill
    interestRate: 21,
    dueDay: 15,
  },
  {
    id: 'acc-pl-zero',
    name: 'SPayLater Nihil',
    type: 'paylater',
    startingBalance: 5000000,
    creditLimit: 5000000,
    currentBalance: 5000000, // 0 bill
    dueDay: 5,
  },
];

const sampleDebts: Debt[] = [
  {
    id: 'debt-kpr-1',
    name: 'KPR Rumah',
    balance: 250000000,
    interestRate: 8.5,
    minPayment: 2800000,
    purpose: 'productive',
    category: 'KPR / Properti',
    dueDay: 10,
  },
];

test('buildUnifiedDebts deduplicates acc-debt-* and raw credit account IDs without double counting', () => {
  const preMergedDebts: Debt[] = [
    ...sampleDebts,
    {
      id: toVirtualCreditDebtId('acc-cc-1'),
      name: 'BCA Everyday Card',
      balance: 3000000,
      interestRate: 21,
      minPayment: 300000,
      purpose: 'consumptive',
      category: 'Kartu Kredit',
      dueDay: 15,
    },
  ];

  const unified = buildUnifiedDebts(preMergedDebts, sampleAccounts, { activeOnly: true });
  const ids = unified.map((d) => d.id);
  assert.equal(new Set(ids).size, ids.length, 'Every debt ID must be unique');
  assert.equal(unified.length, 2, 'Should contain KPR + 1 deduplicated credit card bill');
  assert.equal(
    unified.reduce((sum, d) => sum + d.balance, 0),
    253000000,
    'Total liability balance must not double-count the credit card'
  );
});

test('buildUnifiedDebts with useRawAccountId deduplicates against acc-debt-* in debts array', () => {
  const debtsWithPrefixed: Debt[] = [
    {
      id: 'acc-debt-acc-cc-1',
      name: 'BCA Everyday Card',
      balance: 3000000,
      interestRate: 21,
      minPayment: 300000,
      purpose: 'consumptive',
      category: 'Kartu Kredit',
    },
  ];
  const unified = buildUnifiedDebts(debtsWithPrefixed, sampleAccounts, {
    useRawAccountId: true,
    activeOnly: false,
  });
  const matchingCc = unified.filter(
    (d) => stripVirtualCreditDebtPrefix(d.id) === 'acc-cc-1'
  );
  assert.equal(matchingCc.length, 1);
  // Zero-bill PayLater is still included when activeOnly=false
  assert.equal(unified.some((d) => d.id === 'acc-pl-zero' && d.balance === 0), true);
});

test('buildCreditAccountVirtualDebts extracts bill, availableLimit, and respects activeOnly', () => {
  const activeOnly = buildCreditAccountVirtualDebts(sampleAccounts, {
    activeOnly: true,
    appendBillSuffix: true,
  });
  assert.equal(activeOnly.length, 1);
  assert.equal(activeOnly[0].id, 'acc-debt-acc-cc-1');
  assert.equal(activeOnly[0].name, 'BCA Everyday Card (Tagihan)');
  assert.equal(activeOnly[0].balance, 3000000);
  assert.equal(activeOnly[0].availableLimit, 12000000);
  assert.equal(activeOnly[0].isAccount, true);
});
