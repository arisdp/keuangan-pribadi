import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyBatchEnvelopeTransfers,
  applyEnvelopeTransfer,
  buildEnvelopeRebalanceProposals,
  computeMonthlyBudgetPacing,
  evaluatePaydayCashSufficiency,
} from './budgetBurnRateEngine';
import { CategoryBudget, Transaction } from '../types';

const SAMPLE_BUDGETS: CategoryBudget[] = [
  { category: 'Makan & Minum', type: 'expense', limit: 2000000 },
  { category: 'Transportasi', type: 'expense', limit: 1000000 },
  { category: 'Hiburan', type: 'expense', limit: 1500000 },
  { category: 'Dana Darurat', type: 'saving', limit: 1000000 },
];

const makeTx = (
  id: string,
  date: string,
  category: string,
  amount: number
): Transaction => ({
  id,
  date,
  description: `Belanja ${category}`,
  amount,
  type: 'expense',
  category,
  accountId: 'acc-bca',
});

describe('budgetBurnRateEngine', () => {
  it('computes accurate mid-month burn-rate, safe-to-spend-today, and projected month-end spend', () => {
    // 2026-06 has 30 days. On June 15 -> 15 elapsed (50%), 16 remaining inclusive of today.
    const today = new Date(2026, 5, 15);
    const txs: Transaction[] = [
      makeTx('t1', '2026-06-05', 'Makan & Minum', 2200000), // overbudget by 200k
      makeTx('t2', '2026-06-10', 'Transportasi', 450000), // on track
      makeTx('t3', '2026-06-12', 'Hiburan', 200000), // big surplus
      {
        id: 't4',
        date: '2026-06-12',
        description: 'Transfer Internal',
        amount: 500000,
        type: 'expense',
        category: 'Transfer',
        accountId: 'acc-bca',
      },
    ];

    const summary = computeMonthlyBudgetPacing(SAMPLE_BUDGETS, txs, '2026-06', today);

    assert.equal(summary.monthRelation, 'current');
    assert.equal(summary.daysInMonth, 30);
    assert.equal(summary.daysElapsed, 15);
    assert.equal(summary.daysRemaining, 16);
    assert.equal(summary.monthProgressPct, 50);
    // Excludes 'Dana Darurat' (saving) from expense burn-rate
    assert.equal(summary.totalBudgetLimit, 4500000);
    assert.equal(summary.totalSpent, 2850000);
    assert.equal(summary.totalRemaining, 1650000);
    assert.equal(Math.round(summary.safeToSpendToday), Math.round(1650000 / 16));
    assert.equal(summary.pacingStatus, 'overpace');

    const food = summary.envelopes.find((e) => e.category === 'Makan & Minum');
    const fun = summary.envelopes.find((e) => e.category === 'Hiburan');
    assert.equal(food?.pacingStatus, 'overbudget');
    assert.equal(food?.deficitNeeded, 200000);
    assert.equal(fun?.pacingStatus, 'surplus');
    assert.ok((fun?.rebalanceableSurplus ?? 0) >= 1000000);
  });

  it('generates zero-sum envelope rebalance proposals from surplus to overbudget categories', () => {
    const today = new Date(2026, 5, 15);
    const txs: Transaction[] = [
      makeTx('t1', '2026-06-05', 'Makan & Minum', 2250000), // deficit 250k
      makeTx('t2', '2026-06-12', 'Hiburan', 150000), // surplus
    ];

    const summary = computeMonthlyBudgetPacing(SAMPLE_BUDGETS, txs, '2026-06', today);
    const proposals = buildEnvelopeRebalanceProposals(summary.envelopes);

    assert.ok(proposals.length >= 1);
    const first = proposals[0];
    assert.equal(first.fromCategory, 'Hiburan');
    assert.equal(first.toCategory, 'Makan & Minum');
    assert.equal(first.amount, 250000);
    assert.equal(first.fromAfterLimit, 1250000);
    assert.equal(first.toAfterLimit, 2250000);

    const beforeTotal = SAMPLE_BUDGETS.reduce((s, b) => s + b.limit, 0);
    const batch = applyBatchEnvelopeTransfers(SAMPLE_BUDGETS, proposals);
    const afterTotal = batch.nextBudgets.reduce((s, b) => s + b.limit, 0);

    assert.equal(batch.appliedCount, proposals.length);
    assert.equal(afterTotal, beforeTotal);
  });

  it('validates and applies atomic single envelope transfers without altering total budget', () => {
    const invalidSame = applyEnvelopeTransfer(SAMPLE_BUDGETS, 'Hiburan', 'Hiburan', 100000);
    assert.equal(invalidSame.ok, false);

    const invalidExceed = applyEnvelopeTransfer(SAMPLE_BUDGETS, 'Transportasi', 'Hiburan', 2000000);
    assert.equal(invalidExceed.ok, false);

    const res = applyEnvelopeTransfer(SAMPLE_BUDGETS, 'Hiburan', 'Makan & Minum', 300000);
    assert.equal(res.ok, true);
    assert.equal(res.appliedAmount, 300000);
    assert.equal(
      res.nextBudgets.find((b) => b.category === 'Hiburan')?.limit,
      1200000
    );
    assert.equal(
      res.nextBudgets.find((b) => b.category === 'Makan & Minum')?.limit,
      2300000
    );
  });

  it('evaluates payday cash sufficiency against remaining budget and upcoming bills', () => {
    const sufficient = evaluatePaydayCashSufficiency(12000000, 3000000, 4000000);
    assert.equal(sufficient.status, 'sufficient');
    assert.equal(sufficient.cashBuffer, 5000000);

    const tight = evaluatePaydayCashSufficiency(7500000, 3000000, 4000000);
    assert.equal(tight.status, 'tight');
    assert.equal(tight.cashBuffer, 500000);

    const shortfall = evaluatePaydayCashSufficiency(5000000, 3000000, 4000000);
    assert.equal(shortfall.status, 'shortfall');
    assert.equal(shortfall.cashBuffer, -2000000);
  });
});
