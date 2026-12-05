import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDebtToIncomeImpact,
  computeSimulatorDtiProjection,
  simulateAlternativeStrategyComparison,
} from './debtAlternativeAndDti';
import { AccelerationDebtInput } from './debtAcceleration';
import { Debt, Transaction } from '../types';

const REF_DATE = new Date(2026, 11, 3); // Dec 3, 2026

describe('simulateAlternativeStrategyComparison', () => {
  const sampleDebts: AccelerationDebtInput[] = [
    {
      id: 'cc-1',
      name: 'Kartu Kredit',
      balance: 10_000_000,
      interestRate: 24,
      minPayment: 500_000,
      category: 'Kartu Kredit',
    },
    {
      id: 'kta-1',
      name: 'KTA Bank',
      balance: 20_000_000,
      interestRate: 14,
      minPayment: 1_000_000,
      category: 'Pinjaman Bank / KTA',
    },
  ];

  it('shows additional interest savings and faster payoff when applying a lump-sum windfall over the current plan', () => {
    const result = simulateAlternativeStrategyComparison({
      debts: sampleDebts,
      currentStrategy: 'avalanche',
      currentExtraMonthly: 500_000,
      alternative: {
        strategy: 'avalanche',
        enableExtraMonthly: true,
        extraMonthlyPayment: 500_000,
        enableLumpSum: true,
        lumpSumAmount: 5_000_000,
        lumpSumMonth: 1,
        enableAnnualStepUp: false,
        annualStepUpAmount: 0,
      },
      referenceDate: REF_DATE,
    });

    assert.equal(result.hasActiveDebts, true);
    assert.ok(result.additionalInterestSavedVsCurrent > 0);
    assert.ok(result.additionalMonthsSavedVsCurrent > 0);
    assert.ok(result.alternativePlan.totalInterest < result.currentPlan.totalInterest);
    assert.ok(result.currentPlan.totalInterest < result.minimumBaseline.totalInterest);
    assert.equal(result.barComparison.length, 3);
    assert.ok(result.timelineComparison.length >= 2);
  });

  it('produces greater interest savings for an earlier windfall (month 1) than a delayed windfall (month 6)', () => {
    const immediate = simulateAlternativeStrategyComparison({
      debts: sampleDebts,
      currentStrategy: 'avalanche',
      currentExtraMonthly: 0,
      alternative: {
        strategy: 'avalanche',
        enableExtraMonthly: false,
        extraMonthlyPayment: 0,
        enableLumpSum: true,
        lumpSumAmount: 6_000_000,
        lumpSumMonth: 1,
        enableAnnualStepUp: false,
        annualStepUpAmount: 0,
      },
      referenceDate: REF_DATE,
    });

    const delayed = simulateAlternativeStrategyComparison({
      debts: sampleDebts,
      currentStrategy: 'avalanche',
      currentExtraMonthly: 0,
      alternative: {
        strategy: 'avalanche',
        enableExtraMonthly: false,
        extraMonthlyPayment: 0,
        enableLumpSum: true,
        lumpSumAmount: 6_000_000,
        lumpSumMonth: 6,
        enableAnnualStepUp: false,
        annualStepUpAmount: 0,
      },
      referenceDate: REF_DATE,
    });

    assert.ok(immediate.alternativePlan.totalInterest < delayed.alternativePlan.totalInterest);
    assert.ok(immediate.additionalInterestSavedVsCurrent > delayed.additionalInterestSavedVsCurrent);
  });

  it('respects disabled toggles so turning off extra monthly & windfall matches zero-extra schedule', () => {
    const result = simulateAlternativeStrategyComparison({
      debts: sampleDebts,
      currentStrategy: 'avalanche',
      currentExtraMonthly: 1_000_000,
      alternative: {
        strategy: 'avalanche',
        enableExtraMonthly: false,
        extraMonthlyPayment: 2_000_000,
        enableLumpSum: false,
        lumpSumAmount: 10_000_000,
        lumpSumMonth: 1,
        enableAnnualStepUp: false,
        annualStepUpAmount: 500_000,
      },
      referenceDate: REF_DATE,
    });

    assert.equal(result.effectiveExtraMonthly, 0);
    assert.equal(result.effectiveLumpSum, 0);
    assert.ok(result.additionalInterestSavedVsCurrent < 0); // worse than current Rp 1jt/mo plan
  });
});

describe('computeDebtToIncomeImpact', () => {
  it('calculates live DTI ratio, detects historical DTI improvement from paid-off debts, and projects payoff impact', () => {
    const allDebts: Array<Debt & { isAccount?: boolean }> = [
      {
        id: 'd-active-1',
        name: 'KPR Rumah',
        balance: 250_000_000,
        interestRate: 8.5,
        minPayment: 3_000_000,
        purpose: 'productive',
        category: 'KPR / Properti',
      },
      {
        id: 'd-active-2',
        name: 'Kartu Kredit',
        balance: 5_000_000,
        interestRate: 21,
        minPayment: 1_500_000,
        purpose: 'consumptive',
        category: 'Kartu Kredit',
        isAccount: true,
      },
      {
        id: 'd-paid-1',
        name: 'PayLater Lunas',
        balance: 0,
        interestRate: 24,
        minPayment: 1_500_000,
        purpose: 'consumptive',
        category: 'PayLater / Fintech',
      },
    ];

    const transactions: Transaction[] = [
      {
        id: 'tx-pay-recent',
        date: '2026-11-20',
        type: 'expense',
        category: 'Cicilan Utang',
        amount: 1_500_000,
        description: 'Pelunasan PayLater',
        accountId: 'bank-1',
        linkedDebtId: 'd-paid-1',
        linkedDebtAction: 'pay',
      },
    ];

    const impact = computeDebtToIncomeImpact({
      allDebts,
      transactions,
      effectiveMonthlyIncome: 15_000_000,
      nextTargetDebtId: 'd-active-2',
      simulatedPaidOffIds: ['d-active-2'],
      referenceDate: REF_DATE,
    });

    // Current active obligations = 4.5M / 15M = 30.0%
    assert.equal(impact.totalMonthlyDebtObligations, 4_500_000);
    assert.equal(impact.currentDtiRatio, 30.0);
    assert.equal(impact.tier, 'healthy');

    // Paid-off debt freed 1.5M/mo -> previous DTI was 6M / 15M = 40.0% -> improved by 10.0 pts
    assert.equal(impact.paidOffDebtCount, 1);
    assert.equal(impact.freedMonthlyFromPaidOffDebts, 1_500_000);
    assert.equal(impact.estimatedPreviousDtiBeforePayoffs, 40.0);
    assert.equal(impact.historicalDtiImprovementPoints, 10.0);

    // Paying off d-active-2 drops DTI from 30.0% -> 20.0% (very-healthy)
    assert.equal(impact.nextTargetDebtName, 'Kartu Kredit');
    assert.equal(impact.projectedDtiAfterNextPayoff, 20.0);
    assert.equal(impact.nextPayoffDtiDropPoints, 10.0);
    assert.equal(impact.simulatedDtiRatio, 20.0);
    assert.equal(impact.simulatedTier, 'very-healthy');
  });

  it('tracks recent new debt transactions and raises DTI tier automatically', () => {
    const impact = computeDebtToIncomeImpact({
      allDebts: [
        {
          id: 'new-loan',
          name: 'Pinjaman Baru',
          balance: 40_000_000,
          interestRate: 18,
          minPayment: 4_500_000,
          purpose: 'consumptive',
          category: 'Pinjaman Bank / KTA',
        },
      ],
      transactions: [
        {
          id: 'tx-create-1',
          date: '2026-11-25',
          type: 'income',
          category: 'Pencairan Pinjaman',
          amount: 40_000_000,
          description: 'Pinjaman Baru',
          accountId: 'bank-1',
          linkedDebtId: 'new-loan',
          linkedDebtAction: 'create',
        },
      ],
      effectiveMonthlyIncome: 10_000_000,
      referenceDate: REF_DATE,
    });

    assert.equal(impact.currentDtiRatio, 45.0);
    assert.equal(impact.tier, 'danger');
    assert.equal(impact.recentNewDebtCount, 1);
    assert.equal(impact.recentNewDebtAmount, 40_000_000);
    assert.equal(impact.excessOverHealthy, 1_500_000);
  });

  it('projects live DTI milestones and windfall clearances from Alternative Strategy Simulator', () => {
    const comparison = simulateAlternativeStrategyComparison({
      debts: [
        { id: 'cc-small', name: 'Kartu Kredit', balance: 4_000_000, interestRate: 24, minPayment: 1_500_000 },
        { id: 'kta-big', name: 'KTA Bank', balance: 24_000_000, interestRate: 14, minPayment: 2_500_000 },
      ],
      currentStrategy: 'avalanche',
      currentExtraMonthly: 0,
      alternative: {
        strategy: 'avalanche',
        enableExtraMonthly: true,
        extraMonthlyPayment: 1_000_000,
        enableLumpSum: true,
        lumpSumAmount: 5_000_000,
        lumpSumMonth: 1,
        enableAnnualStepUp: false,
        annualStepUpAmount: 0,
      },
      referenceDate: REF_DATE,
    });

    const dtiProj = computeSimulatorDtiProjection({
      comparison,
      effectiveMonthlyIncome: 10_000_000,
    });

    // Starting DTI = 4M / 10M = 40.0%. Month-1 Rp 5M windfall immediately clears cc-small (1.5M/mo) -> Month-1 DTI drops to 25.0%
    assert.equal(dtiProj.currentDtiRatio, 40.0);
    assert.deepEqual(dtiProj.immediateWindfallPaidOffIds, ['cc-small']);
    assert.equal(dtiProj.projectedDtiMonth1, 25.0);
    assert.equal(dtiProj.monthsToHealthyDti, 1);
    assert.ok(dtiProj.projectedDtiMonth12 <= 25.0);
    assert.ok(dtiProj.monthlyCashFreedMonth12 >= 1_500_000);
  });

  it('guards against negative amortization explosion and reflects 0% DTI on Month-1 full windfall payoff', () => {
    // 1) Negative amortization input (150k/mo < 200k/mo first-month interest) must not explode to billions
    const negAmort = simulateAlternativeStrategyComparison({
      debts: [
        { id: 'd-neg', name: 'Pinjaman Tinggi', balance: 10_000_000, interestRate: 24, minPayment: 150_000 },
      ],
      currentStrategy: 'avalanche',
      currentExtraMonthly: 0,
      alternative: {
        strategy: 'avalanche',
        enableExtraMonthly: true,
        extraMonthlyPayment: 100_000,
        enableLumpSum: false,
        lumpSumAmount: 0,
        lumpSumMonth: 1,
        enableAnnualStepUp: false,
        annualStepUpAmount: 0,
      },
      referenceDate: REF_DATE,
    });
    assert.ok(negAmort.minimumBaseline.totalInterest < 1_000_000_000);

    // 2) Full Month-1 windfall clearance must drop Month-1/6/12 DTI to 0.0%
    const fullClear = simulateAlternativeStrategyComparison({
      debts: [
        { id: 'd-full', name: 'Utang Tunggal', balance: 10_000_000, interestRate: 18, minPayment: 2_000_000 },
      ],
      currentStrategy: 'avalanche',
      currentExtraMonthly: 0,
      alternative: {
        strategy: 'avalanche',
        enableExtraMonthly: false,
        extraMonthlyPayment: 0,
        enableLumpSum: true,
        lumpSumAmount: 10_000_000,
        lumpSumMonth: 1,
        enableAnnualStepUp: false,
        annualStepUpAmount: 0,
      },
      referenceDate: REF_DATE,
    });
    const proj = computeSimulatorDtiProjection({
      comparison: fullClear,
      effectiveMonthlyIncome: 10_000_000,
    });
    assert.equal(proj.currentDtiRatio, 20.0);
    assert.equal(proj.projectedDtiMonth1, 0);
    assert.equal(proj.projectedDtiMonth6, 0);
    assert.equal(proj.projectedDtiMonth12, 0);
  });
});
