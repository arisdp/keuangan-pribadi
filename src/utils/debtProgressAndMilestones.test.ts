import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDebtCyclePaymentStatus,
  computeDebtPaidProgress,
  evaluateSixMonthClearanceMilestone,
} from './debtProgressAndMilestones';
import { Debt, Transaction } from '../types';

describe('computeDebtPaidProgress', () => {
  it('calculates percentage paid from explicit KPR original principal (propertyPrice - downPayment)', () => {
    const kpr: Debt = {
      id: 'kpr-1',
      name: 'KPR Rumah',
      balance: 300_000_000,
      propertyPrice: 500_000_000,
      downPayment: 100_000_000,
      interestRate: 8.5,
      minPayment: 4_000_000,
      purpose: 'productive',
      category: 'KPR / Properti',
      kprScheme: 'annuity',
    };

    const progress = computeDebtPaidProgress(kpr, []);
    assert.equal(progress.originalAmount, 400_000_000);
    assert.equal(progress.paidAmount, 100_000_000);
    assert.equal(progress.percentagePaid, 25);
    assert.equal(progress.isPaidOff, false);
    assert.equal(progress.source, 'kpr-principal');
  });

  it('reconstructs original loan amount from recorded payment transactions when loanPrincipal is absent', () => {
    const loan: Debt = {
      id: 'loan-1',
      name: 'KTA Bank',
      balance: 6_000_000,
      interestRate: 18,
      minPayment: 1_000_000,
      purpose: 'consumptive',
      category: 'Pinjaman Bank / KTA',
    };

    const txs: Transaction[] = [
      {
        id: 'tx-1',
        date: '2026-10-10',
        type: 'expense',
        category: 'Cicilan Utang',
        amount: 2_000_000,
        description: 'Cicilan Okt',
        accountId: 'bank-1',
        linkedDebtId: 'loan-1',
        linkedDebtAction: 'pay',
      },
      {
        id: 'tx-2',
        date: '2026-11-10',
        type: 'expense',
        category: 'Cicilan Utang',
        amount: 2_000_000,
        description: 'Cicilan Nov',
        accountId: 'bank-1',
        linkedDebtId: 'loan-1',
        linkedDebtAction: 'pay',
      },
    ];

    const progress = computeDebtPaidProgress(loan, txs);
    assert.equal(progress.originalAmount, 10_000_000);
    assert.equal(progress.paidAmount, 4_000_000);
    assert.equal(progress.percentagePaid, 40);
    assert.equal(progress.source, 'transactions');
  });

  it('returns 100% paid for cleared liabilities with zero remaining balance', () => {
    const paidDebt: Debt = {
      id: 'paid-1',
      name: 'PayLater Lunas',
      balance: 0,
      loanPrincipal: 3_500_000,
      interestRate: 24,
      minPayment: 0,
      purpose: 'consumptive',
      category: 'PayLater / Fintech',
    };

    const progress = computeDebtPaidProgress(paidDebt, []);
    assert.equal(progress.isPaidOff, true);
    assert.equal(progress.percentagePaid, 100);
    assert.equal(progress.paidAmount, 3_500_000);
  });

  it('returns 0% paid for a newly created loan with no payments yet', () => {
    const newLoan: Debt = {
      id: 'new-1',
      name: 'Pinjaman Baru',
      balance: 12_000_000,
      interestRate: 15,
      minPayment: 1_200_000,
      purpose: 'consumptive',
      category: 'Pinjaman Bank / KTA',
    };

    const progress = computeDebtPaidProgress(newLoan, []);
    assert.equal(progress.originalAmount, 12_000_000);
    assert.equal(progress.paidAmount, 0);
    assert.equal(progress.percentagePaid, 0);
  });
});

describe('evaluateSixMonthClearanceMilestone', () => {
  it('qualifies and builds a celebratory toast payload when full debt clearance is projected within 6 months', () => {
    const milestone = evaluateSixMonthClearanceMilestone({
      context: 'active-plan',
      hasActiveDebts: true,
      strategy: 'avalanche',
      monthsToPayoff: 5,
      payoffDateLabel: 'Mei 2027',
      interestSaved: 1_250_000,
    });

    assert.equal(milestone.isQualified, true);
    assert.equal(milestone.milestoneKey, 'active-plan:avalanche:5:Mei 2027');
    assert.match(milestone.toastTitle, /≤ 6 Bulan/);
    assert.match(milestone.toastMessage, /Avalanche/);
    assert.match(milestone.toastMessage, /Mei 2027/);
  });

  it('does not qualify when projected payoff exceeds 6 months or there are no active debts', () => {
    const overSix = evaluateSixMonthClearanceMilestone({
      context: 'active-plan',
      hasActiveDebts: true,
      strategy: 'snowball',
      monthsToPayoff: 7,
      payoffDateLabel: 'Jul 2027',
      interestSaved: 500_000,
    });
    assert.equal(overSix.isQualified, false);
    assert.equal(overSix.milestoneKey, '');

    const noDebts = evaluateSixMonthClearanceMilestone({
      context: 'active-plan',
      hasActiveDebts: false,
      strategy: 'avalanche',
      monthsToPayoff: 0,
      payoffDateLabel: 'Des 2026',
      interestSaved: 0,
    });
    assert.equal(noDebts.isQualified, false);
  });

  it('distinguishes alternative-simulator context from active-plan context', () => {
    const alt = evaluateSixMonthClearanceMilestone({
      context: 'alternative-simulator',
      hasActiveDebts: true,
      strategy: 'snowball',
      monthsToPayoff: 4,
      payoffDateLabel: 'Apr 2027',
      interestSaved: 900_000,
    });

    assert.equal(alt.isQualified, true);
    assert.equal(alt.milestoneKey, 'alternative-simulator:snowball:4:Apr 2027');
    assert.match(alt.toastMessage, /Skenario Alternatif \(Snowball\)/);
  });
});

describe('computeDebtCyclePaymentStatus', () => {
  it('marks debt as paid early when payment is recorded BEFORE the due date in the same month', () => {
    const debt: Debt = {
      id: 'spinjam-1',
      name: 'SPinjam Shopee',
      balance: 1_200_000,
      interestRate: 77.28,
      minPayment: 247_419,
      dueDay: 25,
      purpose: 'consumptive',
      category: 'PayLater / Fintech',
    };
    const txs: Transaction[] = [
      {
        id: 'tx-pay-early',
        date: '2026-12-18',
        type: 'expense',
        category: 'Cicilan Utang',
        description: 'Bayar SPinjam',
        amount: 247_419,
        accountId: 'acc-bank',
        linkedDebtId: 'spinjam-1',
        linkedDebtAction: 'pay',
      },
    ];

    const status = computeDebtCyclePaymentStatus(debt, txs, new Date(2026, 11, 20));
    assert.equal(status.isPaidForCycle, true);
    assert.equal(status.paidBeforeDueDate, true);
    assert.equal(status.lastPaidDate, '2026-12-18');
    assert.equal(status.cycleDueDate, '2026-12-25');
    assert.equal(status.nextDueDate, '2027-01-25');
    assert.equal(status.statusLabel, 'Sudah Dibayar Lebih Awal');
  });

  it('marks debt as paid early even when paid in the previous month for an early-month due day', () => {
    const debt: Debt = {
      id: 'kpr-early',
      name: 'KPR Subsidi',
      balance: 150_000_000,
      interestRate: 5,
      minPayment: 1_284_600,
      dueDay: 3,
      purpose: 'productive',
      category: 'KPR / Properti',
    };
    const txs: Transaction[] = [
      {
        id: 'tx-pay-cross-month',
        date: '2026-11-28',
        type: 'expense',
        category: 'Cicilan KPR',
        description: 'Bayar KPR Desember',
        amount: 1_284_600,
        accountId: 'acc-bank',
        linkedDebtId: 'kpr-early',
        linkedDebtAction: 'pay',
      },
    ];

    const status = computeDebtCyclePaymentStatus(debt, txs, new Date(2026, 11, 1));
    assert.equal(status.isPaidForCycle, true);
    assert.equal(status.paidBeforeDueDate, true);
    assert.equal(status.nextDueDate, '2027-01-03');
  });

  it('distinguishes partial payment from full cycle payment', () => {
    const debt: Debt = {
      id: 'kta-1',
      name: 'KTA Bank',
      balance: 10_000_000,
      interestRate: 18,
      minPayment: 1_000_000,
      dueDay: 25,
      purpose: 'consumptive',
      category: 'Pinjaman Bank / KTA',
    };
    const txs: Transaction[] = [
      {
        id: 'tx-pay-partial',
        date: '2026-12-15',
        type: 'expense',
        category: 'Cicilan Utang',
        description: 'Cicilan sebagian',
        amount: 400_000,
        accountId: 'acc-bank',
        linkedDebtId: 'kta-1',
        linkedDebtAction: 'pay',
      },
    ];

    const status = computeDebtCyclePaymentStatus(debt, txs, new Date(2026, 11, 18));
    assert.equal(status.isPaidForCycle, false);
    assert.equal(status.isPartiallyPaid, true);
    assert.equal(status.totalPaidInCycle, 400_000);
  });
});
