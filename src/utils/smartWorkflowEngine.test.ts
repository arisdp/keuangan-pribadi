import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBulkEditToTransactions,
  applyCategorizationRulesToTransactions,
  buildReimbursementSettlement,
  buildReimbursementSummary,
  matchCategorizationRule,
  validateReceiptDataUrl,
} from './smartWorkflowEngine';
import { classifyTransaction, isOperatingExpense } from './accountingEngine';
import { buildJournalLedger } from './accountingLedger';
import { computeExpenseSpentForBudget } from './budgetBurnRateEngine';
import { Account, CategorizationRule, Transaction } from '../types';

const SAMPLE_ACCOUNTS: Account[] = [
  { id: 'acc-bca', name: 'Bank BCA', type: 'bank', startingBalance: 10_000_000, currentBalance: 10_000_000 },
];

const SAMPLE_RULES: CategorizationRule[] = [
  {
    id: 'r1',
    name: 'Listrik PLN',
    pattern: 'PLN|TOKEN LISTRIK',
    matchMode: 'contains',
    applyToType: 'expense',
    targetCategory: 'Tagihan & Utilitas',
    targetAccountId: 'acc-bca',
    isActive: true,
    priority: 10,
    createdAt: '2026-01-01',
  },
  {
    id: 'r2',
    name: 'Dinas Kantor',
    pattern: 'DINAS KANTOR|TIKET PROYEK',
    matchMode: 'contains',
    applyToType: 'expense',
    targetCategory: 'Perjalanan Dinas',
    isReimbursableDefault: true,
    reimbursableCounterpartyDefault: 'Kantor PT Nusantara',
    isActive: true,
    priority: 5,
    createdAt: '2026-01-01',
  },
];

test('matchCategorizationRule respects priority and pipe-separated keywords', () => {
  const m1 = matchCategorizationRule('Bayar Token Listrik Rumah', 'expense', SAMPLE_RULES);
  assert.equal(m1?.rule.id, 'r1');
  assert.equal(m1?.matchedKeyword, 'token listrik');

  const m2 = matchCategorizationRule('Tiket Proyek Surabaya', 'expense', SAMPLE_RULES);
  assert.equal(m2?.rule.id, 'r2');
  assert.equal(m2?.rule.isReimbursableDefault, true);

  const m3 = matchCategorizationRule('Bayar Token Listrik', 'income', SAMPLE_RULES);
  assert.equal(m3, null);
});

test('applyCategorizationRulesToTransactions updates category & records history', () => {
  const txs: Transaction[] = [
    {
      id: 't1',
      date: '2026-05-05',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Lainnya',
      description: 'Beli Token Listrik Mei',
      amount: 350_000,
    },
    {
      id: 't2',
      date: '2026-05-06',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Transportasi',
      description: 'Dinas Kantor ke Bandung',
      amount: 800_000,
    },
  ];

  const res = applyCategorizationRulesToTransactions(txs, SAMPLE_RULES);
  assert.equal(res.updatedCount, 2);
  assert.equal(res.transactions[0].category, 'Tagihan & Utilitas');
  assert.equal(res.transactions[0].categoryHistory?.length, 1);
  assert.equal(res.transactions[1].isReimbursable, true);
  assert.equal(res.transactions[1].reimbursementCounterparty, 'Kantor PT Nusantara');
});

test('applyBulkEditToTransactions updates selected rows and preserves audit history', () => {
  const txs: Transaction[] = [
    { id: 't1', date: '2026-05-01', accountId: 'acc-bca', type: 'expense', category: 'Lainnya', description: 'A', amount: 50_000 },
    { id: 't2', date: '2026-05-02', accountId: 'acc-bca', type: 'expense', category: 'Lainnya', description: 'B', amount: 75_000 },
    { id: 't3', date: '2026-05-03', accountId: 'acc-bca', type: 'expense', category: 'Makan', description: 'C', amount: 30_000 },
  ];

  const res = applyBulkEditToTransactions(txs, ['t1', 't2'], {
    category: 'Operasional',
    isReimbursable: true,
    reimbursementCounterparty: 'Tim Proyek',
  });

  assert.equal(res.updatedCount, 2);
  assert.equal(res.transactions[0].category, 'Operasional');
  assert.equal(res.transactions[0].isReimbursable, true);
  assert.equal(res.transactions[0].reimbursementCounterparty, 'Tim Proyek');
  assert.equal(res.transactions[2].category, 'Makan');
  assert.equal(res.transactions[2].isReimbursable, undefined);
});

test('reimbursable talangan posts Dr 1150 Piutang, is excluded from operating expense & budget burn, and settles cleanly', () => {
  const talanganTx: Transaction = {
    id: 'tx-talangan-1',
    date: '2026-05-10',
    accountId: 'acc-bca',
    type: 'expense',
    category: 'Makanan & Minuman',
    description: 'Makan Siang Klien',
    amount: 450_000,
    isReimbursable: true,
    reimbursementStatus: 'pending',
    reimbursementCounterparty: 'PT Klien',
  };

  assert.equal(classifyTransaction(talanganTx), 'reimbursable_advance');
  assert.equal(isOperatingExpense(talanganTx), false);
  assert.equal(computeExpenseSpentForBudget('Makanan & Minuman', [talanganTx], '2026-05'), 0);

  const ledger = buildJournalLedger([talanganTx], SAMPLE_ACCOUNTS);
  const txLines = ledger.lines.filter((l) => l.transactionId === 'tx-talangan-1');
  const debitLine = txLines.find((l) => l.debit > 0);
  assert.equal(debitLine?.coaCode, '1150');
  assert.equal(debitLine?.debit, 450_000);

  const summary = buildReimbursementSummary([talanganTx]);
  assert.equal(summary.totalPendingAmount, 450_000);
  assert.equal(summary.byCounterparty.length, 1);

  const settlement = buildReimbursementSettlement(talanganTx, 'acc-bca', '2026-05-15');
  assert.equal(settlement.settlementTransaction.receiptType, 'receivable_collection');
  assert.equal(settlement.settlementTransaction.coaCreditCode, '1150');
  assert.equal(settlement.updatedSourcePatch.reimbursementStatus, 'reimbursed');
});

test('validateReceiptDataUrl accepts valid base64 image and rejects invalid or oversized payloads', () => {
  assert.equal(validateReceiptDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg==').valid, true);
  assert.equal(validateReceiptDataUrl('https://evil.example/a.jpg').valid, false);
  assert.equal(validateReceiptDataUrl('data:image/png;base64,' + 'A'.repeat(400_000)).valid, false);
});
