import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildInterestBearingDebtPayoffTrends } from './debtPayoffTrends';
import { Debt, Transaction } from '../types';

const REF_DATE = new Date(2026, 11, 3); // Dec 3, 2026 (2026-12)

describe('buildInterestBearingDebtPayoffTrends', () => {
  it('excludes zero-interest debts and tracks loans, credit cards, and PayLater with APR > 0', () => {
    const debts: Array<Debt & { isAccount?: boolean }> = [
      {
        id: 'loan-1',
        name: 'KTA Bank',
        balance: 7_000_000,
        interestRate: 18,
        minPayment: 1_000_000,
        purpose: 'consumptive',
        category: 'Pinjaman Bank / KTA',
        startDate: '2026-09-01',
      },
      {
        id: 'cc-1',
        name: 'Kartu Kredit BCA',
        balance: 2_000_000,
        interestRate: 21,
        minPayment: 200_000,
        purpose: 'consumptive',
        category: 'Kartu Kredit',
        isAccount: true,
      },
      {
        id: 'zero-apr',
        name: 'Pinjaman Keluarga 0%',
        balance: 5_000_000,
        interestRate: 0,
        minPayment: 500_000,
        purpose: 'consumptive',
        category: 'Pinjaman Lainnya',
      },
    ];

    const transactions: Transaction[] = [
      // Oct 2026: paid 1.5M principal on loan-1
      {
        id: 'tx-1',
        date: '2026-10-10',
        type: 'expense',
        category: 'Cicilan Utang',
        amount: 1_500_000,
        description: 'Bayar KTA Okt',
        accountId: 'bank-1',
        linkedDebtId: 'loan-1',
        linkedDebtAction: 'pay',
      },
      // Nov 2026: paid 1.5M principal on loan-1 and 1M on credit card cc-1
      {
        id: 'tx-2',
        date: '2026-11-10',
        type: 'expense',
        category: 'Cicilan Utang',
        amount: 1_500_000,
        description: 'Bayar KTA Nov',
        accountId: 'bank-1',
        linkedDebtId: 'loan-1',
        linkedDebtAction: 'pay',
      },
      {
        id: 'tx-3',
        date: '2026-11-15',
        type: 'expense',
        category: 'Cicilan Utang',
        amount: 1_000_000,
        description: 'Bayar Kartu Kredit Nov',
        accountId: 'bank-1',
        linkedDebtId: 'acc-debt-cc-1',
        linkedDebtAction: 'pay',
      },
    ];

    const result = buildInterestBearingDebtPayoffTrends({
      debts,
      transactions,
      lookback: '12m',
      referenceDate: REF_DATE,
    });

    assert.equal(result.hasInterestBearingDebts, true);
    assert.equal(result.activeInterestBearingCount, 2);
    // Current total excludes zero-apr loan: 7M + 2M = 9M
    assert.equal(result.currentBalance, 9_000_000);
    // Initial balance in Sep 2026 (before Oct 1.5M, Nov 1.5M, Nov 1M payments): 9M + 4M = 13M
    assert.equal(result.initialBalance, 13_000_000);
    assert.equal(result.totalReduction, 4_000_000);
    assert.equal(result.reductionPct, 30.8);
    assert.equal(result.monthsTracked, 4); // Sep, Oct, Nov, Dec 2026
    assert.equal(result.points[0].monthKey, '2026-09');
    assert.equal(result.points[0].totalBalance, 13_000_000);
    assert.equal(result.points[1].monthKey, '2026-10');
    assert.equal(result.points[1].totalBalance, 11_500_000);
    assert.equal(result.points[1].momDelta, -1_500_000);
    assert.equal(result.points[2].monthKey, '2026-11');
    assert.equal(result.points[2].totalBalance, 9_000_000);
    assert.equal(result.points[2].momDelta, -2_500_000);
    assert.equal(result.points[3].monthKey, '2026-12');
    assert.equal(result.points[3].totalBalance, 9_000_000);
    assert.equal(result.points[3].cumulativeReduction, 4_000_000);
  });

  it('includes recently paid-off interest-bearing debts so historical payoff progress is preserved', () => {
    const debts: Array<Debt & { isAccount?: boolean }> = [
      {
        id: 'paylater-1',
        name: 'SPayLater',
        balance: 0,
        interestRate: 24,
        minPayment: 0,
        purpose: 'consumptive',
        category: 'PayLater / Fintech',
        isAccount: true,
      },
      {
        id: 'loan-2',
        name: 'Pinjaman Mobil',
        balance: 10_000_000,
        interestRate: 12,
        minPayment: 2_000_000,
        purpose: 'consumptive',
        category: 'Cicilan Kendaraan',
      },
    ];

    const transactions: Transaction[] = [
      {
        id: 'tx-payoff',
        date: '2026-11-20',
        type: 'expense',
        category: 'Pelunasan',
        amount: 3_000_000,
        description: 'Lunasi SPayLater',
        accountId: 'bank-1',
        linkedDebtId: 'acc-debt-paylater-1',
        linkedDebtAction: 'pay',
      },
    ];

    const result = buildInterestBearingDebtPayoffTrends({
      debts,
      transactions,
      lookback: '6m',
      referenceDate: REF_DATE,
    });

    assert.equal(result.activeInterestBearingCount, 1);
    assert.equal(result.paidOffInterestBearingCount, 1);
    assert.equal(result.initialBalance, 13_000_000);
    assert.equal(result.currentBalance, 10_000_000);
    assert.equal(result.totalReduction, 3_000_000);
  });

  it('respects KPR principal/interest breakdown and ignores interest portion when computing principal decrease', () => {
    const debts: Debt[] = [
      {
        id: 'kpr-1',
        name: 'KPR Rumah',
        balance: 298_000_000,
        interestRate: 8.5,
        minPayment: 4_000_000,
        purpose: 'productive',
        category: 'KPR / Properti',
        kprScheme: 'annuity',
      },
    ];

    const transactions: Transaction[] = [
      {
        id: 'tx-kpr-1',
        date: '2026-11-10',
        type: 'expense',
        category: 'KPR',
        amount: 4_000_000,
        description: 'Cicilan KPR Nov',
        accountId: 'bank-1',
        linkedDebtId: 'kpr-1',
        linkedDebtAction: 'pay',
        linkedKprBreakdown: {
          principalPart: 2_000_000,
          interestPart: 2_000_000,
        },
      },
    ];

    const result = buildInterestBearingDebtPayoffTrends({
      debts,
      transactions,
      lookback: '6m',
      referenceDate: REF_DATE,
    });

    assert.equal(result.initialBalance, 300_000_000);
    assert.equal(result.currentBalance, 298_000_000);
    assert.equal(result.totalReduction, 2_000_000);
  });

  it('anchors initial state to known loanPrincipal when current balance is lower without prior transactions', () => {
    const debts: Debt[] = [
      {
        id: 'loan-meta',
        name: 'KTA Payroll',
        balance: 6_000_000,
        loanPrincipal: 10_000_000,
        interestRate: 15,
        minPayment: 1_000_000,
        purpose: 'consumptive',
        category: 'Pinjaman Bank / KTA',
      },
    ];

    const result = buildInterestBearingDebtPayoffTrends({
      debts,
      transactions: [],
      lookback: '12m',
      referenceDate: REF_DATE,
    });

    assert.equal(result.initialBalance, 10_000_000);
    assert.equal(result.currentBalance, 6_000_000);
    assert.equal(result.totalReduction, 4_000_000);
    assert.equal(result.reductionPct, 40);
  });

  it('returns empty state cleanly when there are no interest-bearing debts', () => {
    const result = buildInterestBearingDebtPayoffTrends({
      debts: [
        {
          id: 'zero-1',
          name: 'Cicilan 0%',
          balance: 1_500_000,
          interestRate: 0,
          minPayment: 500_000,
          purpose: 'consumptive',
          category: 'Pinjaman Lainnya',
        },
      ],
      transactions: [],
      referenceDate: REF_DATE,
    });

    assert.equal(result.hasInterestBearingDebts, false);
    assert.equal(result.points.length, 0);
    assert.equal(result.currentBalance, 0);
  });
});
