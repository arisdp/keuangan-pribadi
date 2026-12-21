import test from 'node:test';
import assert from 'node:assert/strict';
import { reconcileDebtAndPaymentBreakdown } from './kprReconciliationEngine';
import { Debt, Transaction } from '../types';

test('reconcileDebtAndPaymentBreakdown posts balanced non-cash GL adjustment (Dr 2310 / Cr 3100) for historical KPR balance reduction', () => {
  const debt: Debt = {
    id: 'kpr-btn-1',
    name: 'KPR Subsidi FLPP BTN',
    balance: 158_661_952,
    interestRate: 5,
    minPayment: 1_284_600,
    purpose: 'productive',
    category: 'KPR / Properti',
    kprScheme: 'annuity',
    kprAnnuityMethod: 'annual',
    propertyPrice: 166_000_000,
    downPayment: 6_000_000,
    tenorMonths: 180,
  };

  const result = reconcileDebtAndPaymentBreakdown({
    debt,
    transactions: [],
    targetBalance: 158_000_000, // -Rp 661.952 historical reconciliation delta
    adjustmentDate: '2026-12-21',
  });

  assert.equal(result.updatedDebt.balance, 158_000_000);
  assert.equal(result.balanceDelta, -661_952);
  assert.ok(result.glAdjustmentTransaction, 'Expected automatic non-cash GL adjustment entry');
  assert.equal(result.glAdjustmentTransaction.isAdjustment, true);
  assert.equal(result.glAdjustmentTransaction.adjustmentType, 'reconciliation');
  assert.equal(result.glAdjustmentTransaction.accountId, '');
  assert.equal(result.glAdjustmentTransaction.amount, 661_952);
  assert.equal(result.glAdjustmentTransaction.coaDebitCode, '2310');
  assert.equal(result.glAdjustmentTransaction.coaCreditCode, '3100');
  assert.equal(result.updatedTransactions.length, 1);
});

test('reconcileDebtAndPaymentBreakdown skips GL adjustment when postGlAdjustment is false or delta is 0', () => {
  const debt: Debt = {
    id: 'spinjam-1',
    name: 'SPinjam',
    balance: 1_200_000,
    interestRate: 77.28,
    minPayment: 247_419,
    purpose: 'consumptive',
    category: 'PayLater / Fintech',
  };

  const noDelta = reconcileDebtAndPaymentBreakdown({
    debt,
    transactions: [],
    targetBalance: 1_200_000,
  });
  assert.equal(noDelta.glAdjustmentTransaction, null);

  const disabled = reconcileDebtAndPaymentBreakdown({
    debt,
    transactions: [],
    targetBalance: 1_100_000,
    postGlAdjustment: false,
  });
  assert.equal(disabled.glAdjustmentTransaction, null);
});
