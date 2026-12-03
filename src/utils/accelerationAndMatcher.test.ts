import test from 'node:test';
import assert from 'node:assert/strict';
import { Transaction } from '../types';
import {
  AccelerationDebtInput,
  buildDebtPayoffCalendar,
  resolveDebtDueDay,
  simulateDebtAcceleration,
} from './debtAcceleration';
import {
  computeDescriptionSimilarity,
  isUnlabeledCategory,
  proposeCategoriesBySimilarity,
} from './categorySimilarityMatcher';

test('simulateDebtAcceleration calculates interest savings, reduced payoff time, and Avalanche vs Snowball trade-offs', () => {
  const debts: AccelerationDebtInput[] = [
    {
      id: 'd-small',
      name: 'PayLater Gadget',
      balance: 3000000,
      interestRate: 12, // lower APR, smaller balance (Snowball #1)
      minPayment: 350000,
    },
    {
      id: 'd-high-apr',
      name: 'Kartu Kredit Bank',
      balance: 12000000,
      interestRate: 24, // higher APR, larger balance (Avalanche #1)
      minPayment: 650000,
    },
  ];

  const refDate = new Date(2026, 11, 1); // Dec 2026
  const sim = simulateDebtAcceleration(debts, 1000000, 'avalanche', refDate);

  assert.equal(sim.hasActiveDebts, true);
  assert.equal(sim.activeDebtCount, 2);
  assert.equal(sim.totalStartingBalance, 15000000);
  assert.equal(sim.totalMinPayment, 1000000);
  assert.equal(sim.newMonthlyPayment, 2000000);

  // Adding Rp 1M/mo extra MUST reduce payoff time and save substantial interest
  assert.ok(sim.avalanche.monthsToPayoff < sim.baseline.monthsToPayoff);
  assert.ok(sim.avalanche.monthsSaved > 0);
  assert.ok(sim.avalanche.interestSaved > 0);
  assert.ok(sim.snowball.monthsToPayoff < sim.baseline.monthsToPayoff);
  assert.ok(sim.snowball.interestSaved > 0);

  // Avalanche must pay <= total interest than Snowball here (since high APR debt is larger)
  assert.ok(sim.avalanche.totalInterest <= sim.snowball.totalInterest);
  assert.ok(sim.avalancheVsSnowballInterestDiff >= 0);

  // Snowball clears the smaller first debt earlier than Avalanche
  assert.ok(
    sim.snowball.firstDebtPayoffMonth !== null &&
      sim.avalanche.firstDebtPayoffMonth !== null &&
      sim.snowball.firstDebtPayoffMonth < sim.avalanche.firstDebtPayoffMonth
  );

  // Timeline starts at full balance and finishes at 0
  assert.equal(sim.chartTimeline[0].baselineBalance, 15000000);
  assert.equal(sim.chartTimeline[0].acceleratedBalance, 15000000);
  assert.equal(
    sim.chartTimeline[sim.chartTimeline.length - 1].acceleratedBalance,
    0
  );
});

test('simulateDebtAcceleration handles zero active debts cleanly', () => {
  const sim = simulateDebtAcceleration([], 500000, 'snowball');
  assert.equal(sim.hasActiveDebts, false);
  assert.equal(sim.totalStartingBalance, 0);
  assert.equal(sim.selectedResult.monthsToPayoff, 0);
  assert.equal(sim.selectedResult.interestSaved, 0);
  assert.equal(sim.chartTimeline[0].cumulativeInterestSaved, 0);

  const cal = buildDebtPayoffCalendar(sim, new Date(2026, 11, 2));
  assert.equal(cal.totalProjectedEvents, 0);
  assert.equal(cal.milestones.length, 0);
});

test('simulateDebtAcceleration tracks cumulative interest avoided over full baseline lifetime', () => {
  const debts: AccelerationDebtInput[] = [
    {
      id: 'd-cc',
      name: 'Kartu Kredit Utama',
      balance: 10000000,
      interestRate: 24,
      minPayment: 500000,
      dueDay: 15,
    },
    {
      id: 'd-kta',
      name: 'KTA Bank',
      balance: 8000000,
      interestRate: 15,
      minPayment: 450000,
      dueDay: 28,
    },
  ];

  const refDate = new Date(2026, 11, 2); // Dec 2, 2026
  const sim = simulateDebtAcceleration(debts, 800000, 'avalanche', refDate);

  assert.equal(sim.chartTimeline[0].baselineCumulativeInterest, 0);
  assert.equal(sim.chartTimeline[0].acceleratedCumulativeInterest, 0);
  assert.equal(sim.chartTimeline[0].cumulativeInterestSaved, 0);

  // Verify monotonic cumulative interest and exact savings identity at every timeline point
  for (let i = 1; i < sim.chartTimeline.length; i += 1) {
    const prev = sim.chartTimeline[i - 1];
    const curr = sim.chartTimeline[i];
    assert.ok(curr.baselineCumulativeInterest >= prev.baselineCumulativeInterest);
    assert.ok(curr.acceleratedCumulativeInterest >= prev.acceleratedCumulativeInterest);
    assert.ok(curr.cumulativeInterestSaved >= prev.cumulativeInterestSaved);
    assert.equal(
      curr.cumulativeInterestSaved,
      Math.max(0, curr.baselineCumulativeInterest - curr.acceleratedCumulativeInterest)
    );
  }

  // Final timeline point matches full lifetime interest saved
  const lastPoint = sim.chartTimeline[sim.chartTimeline.length - 1];
  assert.equal(lastPoint.baselineCumulativeInterest, sim.baseline.totalInterest);
  assert.equal(lastPoint.acceleratedCumulativeInterest, sim.selectedResult.totalInterest);
  assert.equal(lastPoint.cumulativeInterestSaved, sim.selectedResult.interestSaved);
  assert.ok(lastPoint.cumulativeInterestSaved > 0);
});

test('buildDebtPayoffCalendar projects due dates, clamps month-end days, and highlights payoff milestones', () => {
  assert.deepEqual(resolveDebtDueDay({ dueDay: 31 }), { dueDay: 31, isDefault: false });
  assert.deepEqual(resolveDebtDueDay({ dueDate: '2026-12-18' }), { dueDay: 18, isDefault: false });
  assert.deepEqual(resolveDebtDueDay({}), { dueDay: 25, isDefault: true });

  const debts: AccelerationDebtInput[] = [
    {
      id: 'd-end-of-month',
      name: 'Pinjaman Akhir Bulan',
      balance: 2000000,
      interestRate: 18,
      minPayment: 400000,
      dueDay: 31, // Must clamp to Feb 28 in 2027
    },
    {
      id: 'd-default-day',
      name: 'PayLater Tanpa Tanggal',
      balance: 1200000,
      interestRate: 12,
      minPayment: 300000,
      // No dueDay or dueDate -> default day 25
    },
  ];

  // Reference date: Jan 10, 2027 -> both day 31 and day 25 fall in Jan 2027 for month 1
  const refDate = new Date(2027, 0, 10);
  const sim = simulateDebtAcceleration(debts, 500000, 'avalanche', refDate);
  const cal = buildDebtPayoffCalendar(sim, refDate);

  // Month 1 (Jan 2027): d-end-of-month on 2027-01-31, d-default-day on 2027-01-25
  assert.ok(cal.eventsByDate['2027-01-31']?.some((e) => e.debtId === 'd-end-of-month'));
  const defaultDayEvent = cal.eventsByDate['2027-01-25']?.find(
    (e) => e.debtId === 'd-default-day'
  );
  assert.ok(defaultDayEvent);
  assert.equal(defaultDayEvent.isDefaultDueDay, true);

  // Month 2 (Feb 2027, non-leap): dueDay 31 must clamp cleanly to 2027-02-28
  assert.ok(cal.eventsByDate['2027-02-28']?.some((e) => e.debtId === 'd-end-of-month'));

  // Avalanche targets higher APR debt first (d-end-of-month at 18%)
  const janPriorityEvent = cal.eventsByDate['2027-01-31']?.find(
    (e) => e.debtId === 'd-end-of-month'
  );
  assert.equal(janPriorityEvent?.isPriorityTarget, true);
  assert.ok((janPriorityEvent?.extraPaymentApplied || 0) > 0);

  // Both debts must produce payoff milestones with remainingBalanceAfter === 0 on their milestone date
  assert.equal(cal.milestones.length, 2);
  cal.milestones.forEach((m) => {
    const milestoneEvent = cal.eventsByDate[m.dateKey]?.find((e) => e.debtId === m.debtId);
    assert.ok(milestoneEvent);
    assert.equal(milestoneEvent.isPayoffMilestone, true);
    assert.equal(milestoneEvent.remainingBalanceAfter, 0);
  });
});

test('categorySimilarityMatcher detects unlabeled categories and computes strong similarity scores', () => {
  assert.equal(isUnlabeledCategory('Tanpa Kategori'), true);
  assert.equal(isUnlabeledCategory(''), true);
  assert.equal(isUnlabeledCategory('Lainnya'), true);
  assert.equal(isUnlabeledCategory('Makanan & Minuman'), false);

  const highSim = computeDescriptionSimilarity(
    'Kopi Kenangan Sudirman',
    'Bayar QRIS Kopi Kenangan Senayan'
  );
  const lowSim = computeDescriptionSimilarity(
    'Kopi Kenangan Sudirman',
    'Tagihan Listrik PLN Pascabayar'
  );

  assert.ok(highSim > 0.55, `Expected high similarity, got ${highSim}`);
  assert.ok(lowSim < 0.2, `Expected low similarity, got ${lowSim}`);
});

test('proposeCategoriesBySimilarity matches unlabeled transactions against same-type historical descriptions', () => {
  const transactions: Transaction[] = [
    // Historical labeled corpus
    {
      id: 'h-1',
      date: '2026-11-05',
      type: 'expense',
      category: 'Makanan & Minuman',
      description: 'Kopi Kenangan Sudirman',
      amount: 35000,
      accountId: 'acc-1',
    },
    {
      id: 'h-2',
      date: '2026-11-12',
      type: 'expense',
      category: 'Makanan & Minuman',
      description: 'Kopi Kenangan Grand Indonesia',
      amount: 42000,
      accountId: 'acc-1',
    },
    {
      id: 'h-3',
      date: '2026-11-15',
      type: 'expense',
      category: 'Utilitas & Tagihan',
      description: 'Tagihan Listrik PLN Rumah',
      amount: 650000,
      accountId: 'acc-1',
    },
    {
      id: 'h-4',
      date: '2026-11-25',
      type: 'income',
      category: 'Gaji Utama',
      description: 'Gaji Bulanan PT Nusantara',
      amount: 12000000,
      accountId: 'acc-1',
    },
    // Unlabeled transactions to classify
    {
      id: 'u-1',
      date: '2026-12-01',
      type: 'expense',
      category: 'Tanpa Kategori',
      description: 'Bayar Kopi Kenangan Thamrin',
      amount: 38000,
      accountId: 'acc-1',
    },
    {
      id: 'u-2',
      date: '2026-12-02',
      type: 'expense',
      category: 'Lainnya',
      description: 'Pembayaran Listrik PLN Desember',
      amount: 620000,
      accountId: 'acc-1',
    },
    {
      id: 'u-3',
      date: '2026-12-02',
      type: 'income',
      category: '',
      description: 'Gaji PT Nusantara',
      amount: 12000000,
      accountId: 'acc-1',
    },
    {
      id: 'u-4',
      date: '2026-12-02',
      type: 'expense',
      category: 'Tanpa Kategori',
      description: 'Zxyqwr Unknown Merchant',
      amount: 50000,
      accountId: 'acc-1',
    },
  ];

  const result = proposeCategoriesBySimilarity(transactions);

  assert.equal(result.totalUnlabeled, 4);
  assert.equal(result.matchedCount, 3);

  const p1 = result.proposals.find((p) => p.transactionId === 'u-1');
  assert.ok(p1);
  assert.equal(p1.proposedCategory, 'Makanan & Minuman');
  assert.ok(p1.confidencePct >= 55);
  assert.equal(p1.matchCount, 2);

  const p2 = result.proposals.find((p) => p.transactionId === 'u-2');
  assert.ok(p2);
  assert.equal(p2.proposedCategory, 'Utilitas & Tagihan');

  const p3 = result.proposals.find((p) => p.transactionId === 'u-3');
  assert.ok(p3);
  assert.equal(p3.proposedCategory, 'Gaji Utama');
  assert.equal(p3.confidenceLevel, 'high');

  const p4 = result.proposals.find((p) => p.transactionId === 'u-4');
  assert.ok(p4);
  assert.equal(p4.proposedCategory, null);
  assert.equal(p4.confidencePct, 0);
});
