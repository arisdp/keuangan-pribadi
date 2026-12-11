import test from 'node:test';
import assert from 'node:assert/strict';
import { Account, CategoryBudget, Transaction } from '../types';
import {
  buildCurrentMonthTransactionsSummaryCSV,
  escapeCsvCell,
} from './exportMonthlyTransactionsCsv';
import { buildSixMonthSpendingVsBudget } from './spendingTrends';
import {
  calculateCFPFinancialHealthRatios,
  calculateWeeklyFinancialPriorities,
  getOperatingExpenseDetail,
} from './accountingEngine';
import { buildGoalTrackerEvaluation } from './aiInsightsAndGoals';
import { buildBudgetProjectionBaseline } from './budgetProjection';

test('escapeCsvCell protects against CSV formula injection and escapes quotes/commas', () => {
  assert.equal(escapeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(escapeCsvCell('+12345'), "'+12345");
  assert.equal(escapeCsvCell('-100'), "'-100");
  assert.equal(escapeCsvCell('@cmd'), "'@cmd");
  assert.equal(escapeCsvCell('Makan, Minum "Siang"'), '"Makan, Minum ""Siang"""');
  assert.equal(escapeCsvCell(150000), '150000');
});

test('buildCurrentMonthTransactionsSummaryCSV filters strictly to current month and summarizes by category and account', () => {
  const accounts: Account[] = [
    { id: 'acc-bca', name: 'Bank BCA', type: 'bank', startingBalance: 5000000, currentBalance: 8000000 },
    { id: 'acc-gopay', name: 'GoPay', type: 'e-wallet', startingBalance: 500000, currentBalance: 300000 },
  ];

  const transactions: Transaction[] = [
    // Current month (December 2026)
    {
      id: 'tx-1',
      date: '2026-12-01',
      type: 'income',
      category: 'Gaji Pokok',
      description: 'Gaji Desember',
      amount: 10000000,
      accountId: 'acc-bca',
    },
    {
      id: 'tx-2',
      date: '2026-12-02',
      type: 'expense',
      category: 'Makan & Minum',
      description: 'Makan siang, tim',
      amount: 250000,
      accountId: 'acc-gopay',
    },
    {
      id: 'tx-3',
      date: '2026-12-02',
      type: 'expense',
      category: 'Makan & Minum',
      description: '=HYPERLINK("http://evil.test","Kopi")',
      amount: 50000,
      accountId: 'acc-gopay',
    },
    {
      id: 'tx-4',
      date: '2026-12-03',
      type: 'saving',
      category: 'Dana Darurat',
      description: 'Setor rutin',
      amount: 1000000,
      accountId: 'acc-bca',
    },
    // Prior month (November 2026) — MUST be excluded
    {
      id: 'tx-old',
      date: '2026-11-28',
      type: 'expense',
      category: 'Tagihan Listrik',
      description: 'Listrik November',
      amount: 750000,
      accountId: 'acc-bca',
    },
  ];

  const refDate = new Date(2026, 11, 2); // 2026-12-02 local
  const result = buildCurrentMonthTransactionsSummaryCSV(transactions, accounts, refDate);

  assert.equal(result.monthKey, '2026-12');
  assert.equal(result.periodLabel, 'Desember 2026');
  assert.equal(result.filename, 'Ringkasan_Transaksi_2026-12.csv');
  assert.equal(result.transactionCount, 4);
  assert.equal(result.totalOperatingIncome, 10000000);
  assert.equal(result.totalOperatingExpense, 300000);
  assert.equal(result.totalSaving, 1000000);
  assert.equal(result.netOperatingSurplus, 9700000);

  // Category grouping combines both Makan & Minum rows
  const foodRow = result.categoryRows.find((r) => r.category === 'Makan & Minum');
  assert.ok(foodRow);
  assert.equal(foodRow.count, 2);
  assert.equal(foodRow.total, 300000);
  assert.equal(foodRow.sharePct, 100);

  // UTF-8 BOM + excluded old transaction + sanitized formula injection
  assert.ok(result.csvContent.startsWith('\uFEFF'));
  assert.ok(!result.csvContent.includes('Listrik November'));
  assert.ok(result.csvContent.includes('"\'=HYPERLINK(""http://evil.test"",""Kopi"")"'));
  assert.ok(result.csvContent.includes('"Makan siang, tim"'));
});

test('buildSixMonthSpendingVsBudget computes 6-month window, budget compliance, and trend direction accurately', () => {
  const budgets: CategoryBudget[] = [
    { category: 'Makan & Minum', type: 'expense', limit: 2000000 },
    { category: 'Transportasi', type: 'expense', limit: 1000000 },
    // Saving & investment budgets must NOT inflate expense spending budget
    { category: 'Dana Darurat', type: 'saving', limit: 1500000 },
    { category: 'Reksa Dana', type: 'investment', limit: 2000000 },
  ];

  const transactions: Transaction[] = [
    // Jul 2026: 2.0M (under 3M)
    { id: 't1', date: '2026-07-10', type: 'expense', category: 'Makan & Minum', description: 'Jul', amount: 2000000, accountId: 'a1' },
    // Aug 2026: 2.7M (90% -> near)
    { id: 't2', date: '2026-08-12', type: 'expense', category: 'Makan & Minum', description: 'Aug', amount: 2700000, accountId: 'a1' },
    // Sep 2026: 2.3M (under)
    { id: 't3', date: '2026-09-15', type: 'expense', category: 'Makan & Minum', description: 'Sep', amount: 2300000, accountId: 'a1' },
    // Oct 2026: 3.5M (over)
    { id: 't4', date: '2026-10-05', type: 'expense', category: 'Makan & Minum', description: 'Oct', amount: 3500000, accountId: 'a1' },
    // Nov 2026: 3.2M (over) + non-operating transfer that MUST NOT count as spending
    { id: 't5', date: '2026-11-11', type: 'expense', category: 'Makan & Minum', description: 'Nov', amount: 3200000, accountId: 'a1' },
    { id: 't5b', date: '2026-11-12', type: 'expense', category: 'Mutasi Keluar', description: 'Transfer internal', amount: 5000000, accountId: 'a1' },
    // Dec 2026: 2.4M (under)
    { id: 't6', date: '2026-12-01', type: 'expense', category: 'Makan & Minum', description: 'Dec', amount: 2400000, accountId: 'a1' },
    // Older than 6 months (June 2026) — MUST be excluded
    { id: 't0', date: '2026-06-20', type: 'expense', category: 'Makan & Minum', description: 'Jun', amount: 9000000, accountId: 'a1' },
  ];

  const refDate = new Date(2026, 11, 2); // Dec 2026
  const summary = buildSixMonthSpendingVsBudget(transactions, budgets, refDate);

  assert.equal(summary.months.length, 6);
  assert.deepEqual(
    summary.months.map((m) => m.monthKey),
    ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']
  );
  assert.equal(summary.monthlyBudgetTarget, 3000000);
  assert.equal(summary.hasBudgetConfigured, true);
  assert.equal(summary.monthsOverBudget, 2);
  assert.equal(summary.monthsOnTrack, 4);

  // Check individual statuses
  assert.equal(summary.months[0].status, 'under');
  assert.equal(summary.months[1].status, 'near');
  assert.equal(summary.months[3].status, 'over');
  assert.equal(summary.months[4].spending, 3200000); // Transfer excluded
  assert.equal(summary.months[5].isCurrentMonth, true);

  // Prior 3 months = 2.0 + 2.7 + 2.3 = 7.0M; Recent 3 months = 3.5 + 3.2 + 2.4 = 9.1M -> +30.0% rising
  assert.equal(summary.trendDirection, 'rising');
  assert.equal(summary.recentVsPriorTrendPct, 30);
  assert.equal(summary.highestSpendingMonth?.monthKey, '2026-10');
});

test('v2.4 Decision & Accounting alignment: operating impact, 30% CFP DTI, active-month divisors, and actual saving pace', () => {
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const prevD = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const prevYm = `${prevD.getFullYear()}-${String(prevD.getMonth() + 1).padStart(2, '0')}`;
  const todayStr = `${ym}-${String(Math.min(28, now.getDate())).padStart(2, '0')}`;

  // 1. getOperatingExpenseDetail captures KPR interest ONLY (excluding principal) and investment sell fee
  const kprDetail = getOperatingExpenseDetail({
    id: 'kpr-1',
    date: todayStr,
    accountId: 'a1',
    type: 'expense',
    category: 'Cicilan KPR',
    description: 'KPR',
    amount: 5_000_000,
    linkedDebtAction: 'pay',
    linkedKprBreakdown: {
      principalPart: 2_000_000,
      interestPart: 3_000_000,
      principalCoaCode: '2310',
      interestCoaCode: '5810',
      interestCategory: 'Beban Bunga KPR',
    },
  });
  assert.equal(kprDetail?.amount, 3_000_000);
  assert.equal(kprDetail?.isKprInterest, true);

  const sellFeeDetail = getOperatingExpenseDetail({
    id: 'sell-1',
    date: todayStr,
    accountId: 'a1',
    type: 'income',
    category: 'Penjualan Investasi',
    description: 'Jual Saham',
    amount: 4_900_000,
    linkedInvestmentAction: 'sell',
    investmentFeeOrTax: 100_000,
  });
  assert.equal(sellFeeDetail?.amount, 100_000);

  // 2. Weekly priorities: 32% DTI triggers prio-dti-high (>30% CFP threshold) and suppresses idle-cash invest when emergency < target
  const txs: Transaction[] = [
    { id: 'inc-1', date: `${ym}-01`, accountId: 'a1', type: 'income', category: 'Gaji Utama', description: 'Gaji', amount: 10_000_000 },
    { id: 'exp-1', date: todayStr, accountId: 'a1', type: 'expense', category: 'Makanan', description: 'Makan', amount: 1_500_000 },
  ];
  const accounts: Account[] = [
    { id: 'a1', name: 'Bank', type: 'bank', startingBalance: 25_000_000, currentBalance: 25_000_000 },
  ];
  const prios = calculateWeeklyFinancialPriorities({
    transactions: txs,
    accounts,
    budgets: [],
    debts: [
      { id: 'd1', name: 'KTA', balance: 50_000_000, interestRate: 12, minPayment: 3_200_000, purpose: 'consumptive', category: 'Pinjaman Bank / KTA', dueDay: 28 },
    ],
    investments: [],
    emergencyTransactions: [],
    systemTodayStr: todayStr,
    emergencyConfig: { jobStability: 'medium', dependents: 0, monthlyExpense: 4_000_000 },
  });
  assert.equal(prios.thisWeekExpense, 1_500_000);
  assert.ok(prios.priorities.some((p) => p.id === 'prio-dti-high' || p.id === 'prio-debt-due'));
  assert.equal(prios.priorities.some((p) => p.id === 'prio-idle-cash'), false);

  // 3. Budget projection uses active months (1 active month = 1x, NOT /3)
  const budgetProj = buildBudgetProjectionBaseline(
    [{ id: 'b-exp', date: `${prevYm}-10`, accountId: 'a1', type: 'expense', category: 'Makanan', description: 'Makan', amount: 1_800_000 }],
    [{ category: 'Makanan', type: 'expense', limit: 2_000_000 }]
  );
  assert.equal(budgetProj.categories[0]?.threeMonthAvg, 1_800_000);

  // 4. Goal Tracker uses actual saving pace (0 when no saving tx) even if CategoryBudget limit exists, and deducts debt service from surplus
  const goalEval = buildGoalTrackerEvaluation({
    transactions: txs,
    budgets: [{ category: 'Tabungan Darurat', type: 'saving', limit: 2_000_000 }],
    savingsGoals: [
      { id: 'g1', title: 'Dana Liburan', targetAmount: 12_000_000, currentAmount: 0, targetDate: '2027-12-31', category: 'Tabungan Darurat' },
    ],
    debts: [
      { id: 'd1', name: 'KTA', balance: 20_000_000, interestRate: 12, minPayment: 3_000_000, purpose: 'consumptive', category: 'Pinjaman Bank / KTA' },
    ],
    accounts,
  });
  assert.equal(goalEval.avgMonthlyIncome3M, 10_000_000);
  assert.equal(goalEval.avgMonthlyFreeSurplus, 10_000_000 - 1_500_000 - 3_000_000);
  assert.equal(goalEval.goals[0]?.actualMonthlySavingRate, 0);

  // 5. CFP savingsRatio early-month before payday falls back cleanly to prior-month operating income
  const earlyMonthCfp = calculateCFPFinancialHealthRatios(
    [
      { id: 'prev-inc', date: `${prevYm}-25`, accountId: 'a1', type: 'income', category: 'Gaji Utama', description: 'Gaji lalu', amount: 10_000_000 },
      { id: 'cur-sav', date: `${ym}-02`, accountId: 'a1', type: 'saving', category: 'Tabungan Darurat', description: 'Setor rutin', amount: 2_000_000 },
    ],
    accounts,
    [],
    []
  );
  assert.equal(Math.round(earlyMonthCfp.savingsRatio), 20);
  assert.equal(earlyMonthCfp.savingsStatus, 'ideal');
});
