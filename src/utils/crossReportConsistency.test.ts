import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  Account,
  CategoryBudget,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  Transaction,
} from '../types';
import {
  DEFAULT_CATEGORY_HIERARCHY,
  renameCategoryNode,
} from '../categoryHierarchy';
import {
  calculateBalanceSheet,
  calculateCFPFinancialHealthRatios,
  calculateIncomeStatementSummary,
  calculateMonthlyIncomeStatementSeries,
  toLocalYYYYMMDD,
} from './accountingEngine';
import { calculateCategoryLedgerBalances } from './categoryLedgerBalances';
import { buildCurrentMonthSpendingBreakdown } from './spendingBreakdown';
import { aggregatePeriodCashFlow } from './cashFlowSankey';
import { computeMonthlyBudgetPacing } from './budgetBurnRateEngine';
import { computeMonthlyClosingSnapshot } from './monthlyClosingAudit';
import { buildMonthlyBalanceAndIncomeSummary } from './exportFinancialReports';
import {
  buildCompleteExcelWorkbook,
  buildSptTahunanSummary,
} from './excelAndSptExporter';
import { migrateWorkspaceToCategorySingleReference } from './categoryMigrationEngine';

test('Cross-Report Consistency: Balance Sheet, CFP Ratios, SPT, Category Ledger, PDF Summary, & Excel reconcile to Rp 0 without COA', () => {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const todayStr = toLocalYYYYMMDD(now);

  // Realistic mixed legacy + live data fixture
  // Bank BCA: starting 50M + 20M gaji - 2.5M makan - 5M KPR (2M pokok + 3M bunga) - 1M talangan pending + 3M uang muka klien + 4.95M jual saham - 1M transfer ke cash = 68,450,000
  // Cash: starting 1M + 1M transfer dari BCA - 500k transport = 1,500,000
  // CC: limit 10M, initialDebt 0, belanja 1.5M -> currentBalance 8.5M, usedLimit 1.5M
  const accounts: Account[] = [
    {
      id: 'acc-bca',
      name: 'Bank BCA',
      type: 'bank',
      startingBalance: 50_000_000,
      currentBalance: 68_450_000,
      openingDate: `${year}-01-01`,
    },
    {
      id: 'acc-cash',
      name: 'Dompet Tunai',
      type: 'cash',
      startingBalance: 1_000_000,
      currentBalance: 1_500_000,
      openingDate: `${year}-01-01`,
    },
    {
      id: 'acc-cc',
      name: 'BCA Visa',
      type: 'credit-card',
      startingBalance: 10_000_000,
      creditLimit: 10_000_000,
      usedLimit: 1_500_000,
      currentBalance: 8_500_000,
      openingDate: `${year}-01-01`,
    },
  ];

  const emergencyTransactions: EmergencyFundTransaction[] = [
    {
      id: 'ef-1',
      date: `${ym}-01`,
      type: 'addition',
      amount: 15_000_000,
      location: 'Rekening Dana Darurat',
      description: 'Saldo awal dana darurat',
    },
  ];

  const debts: Debt[] = [
    {
      id: 'debt-kpr-1',
      name: 'KPR Mandiri',
      balance: 400_000_000,
      interestRate: 8.5,
      minPayment: 5_000_000,
      purpose: 'productive',
      category: 'KPR / Properti',
      kprScheme: 'annuity',
      propertyPrice: 600_000_000,
      downPayment: 150_000_000,
      startDate: `${year}-01-01`,
    },
  ];

  const fixedAssets: FixedAsset[] = [
    {
      id: 'fa-laptop',
      name: 'MacBook Pro',
      category: 'Elektronik & Gadget',
      purchasePrice: 20_000_000,
      acquisitionDate: todayStr,
      annualRatePct: 0,
      fundingMode: 'direct_record',
      manualAdjustments: [],
    },
  ];

  const investments: InvestmentAsset[] = [
    {
      id: 'inv-gold',
      name: 'Emas Antam 10g',
      category: 'Logam Mulia (Emas)',
      balance: 16_000_000,
      initialCapital: 14_000_000,
      units: 10,
      quantity: 10,
      unitName: 'Gram',
      purchaseUnitPrice: 1_400_000,
      marketBuyPrice: 1_750_000,
      currentUnitPrice: 1_600_000,
      unitPrice: 1_600_000,
      dateAdded: `${year}-01-05`,
    },
  ];

  // Raw legacy transactions (some missing categoryId, some with [5810] bracket tag)
  const rawTransactions: Transaction[] = [
    {
      id: 'tx-inc-1',
      date: `${ym}-01`,
      accountId: 'acc-bca',
      type: 'income',
      category: 'Gaji Utama',
      description: 'Gaji Bulanan',
      amount: 20_000_000,
    },
    {
      id: 'tx-exp-food',
      date: `${ym}-02`,
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Makanan',
      description: 'Belanja dapur & makan',
      amount: 2_500_000,
    },
    {
      id: 'tx-exp-cc',
      date: `${ym}-03`,
      accountId: 'acc-cc',
      type: 'expense',
      category: 'Belanja Online',
      description: 'Kebutuhan rumah tangga CC',
      amount: 1_500_000,
    },
    {
      id: 'tx-kpr-pay',
      date: `${ym}-05`,
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Cicilan KPR',
      description: 'Angsuran KPR bulanan',
      amount: 5_000_000,
      linkedDebtId: 'debt-kpr-1',
      linkedDebtAction: 'pay',
      linkedKprBreakdown: {
        principalPart: 2_000_000,
        interestPart: 3_000_000,
        interestCategory: 'Beban Bunga KPR [5810]',
      },
    },
    {
      id: 'tx-talangan-pending',
      date: `${ym}-06`,
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Makanan',
      description: 'Talangan makan klien',
      amount: 1_000_000,
      isReimbursable: true,
      reimbursementStatus: 'pending',
      reimbursementCounterparty: 'PT Mitra',
    },
    {
      id: 'tx-cust-adv',
      date: `${ym}-07`,
      accountId: 'acc-bca',
      type: 'income',
      receiptType: 'customer_advance',
      category: 'Pendapatan Freelance',
      description: 'DP proyek desain',
      amount: 3_000_000,
    },
    {
      id: 'tx-inv-sell',
      date: `${ym}-08`,
      accountId: 'acc-bca',
      type: 'income',
      category: 'Penjualan Investasi',
      description: 'Jual sebagian saham',
      amount: 4_950_000,
      linkedInvestmentId: 'inv-sold',
      linkedInvestmentAction: 'sell',
      investmentCostBasis: 4_000_000,
      investmentFeeOrTax: 50_000,
    },
    {
      id: 'tx-trf-out',
      date: `${ym}-09`,
      accountId: 'acc-bca',
      linkedAccountId: 'acc-cash',
      type: 'expense',
      category: 'Mutasi Keluar',
      description: 'Tarik tunai',
      amount: 1_000_000,
    },
    {
      id: 'tx-trf-in',
      date: `${ym}-09`,
      accountId: 'acc-cash',
      linkedAccountId: 'acc-bca',
      type: 'income',
      category: 'Mutasi Masuk',
      description: 'Tarik tunai',
      amount: 1_000_000,
    },
    {
      id: 'tx-cash-transport',
      date: `${ym}-10`,
      accountId: 'acc-cash',
      type: 'expense',
      category: 'Transportasi',
      description: 'Bensin & tol',
      amount: 500_000,
    },
    {
      id: 'tx-adj-dep',
      date: `${ym}-11`,
      accountId: '',
      type: 'expense',
      category: 'Penyusutan Aset Tetap',
      description: 'Penyusutan bulanan',
      amount: 200_000,
      isAdjustment: true,
      adjustmentType: 'fixed_asset_depreciation',
      coaDebitCode: '5960',
      coaCreditCode: '1690',
    },
  ];

  const rawBudgets: CategoryBudget[] = [
    { category: 'Makanan', type: 'expense', limit: 3_000_000 },
    { category: 'Transportasi', type: 'expense', limit: 1_000_000 },
  ];

  // Step A: Run idempotent legacy migration engine
  const mig1 = migrateWorkspaceToCategorySingleReference({
    masterCategories: DEFAULT_CATEGORY_HIERARCHY,
    transactions: rawTransactions,
    budgets: rawBudgets,
    recurringTransactions: [],
    savingsGoals: [],
  });
  assert.equal(mig1.report.changed, true);
  assert.equal(mig1.migrationVersion, 1);

  // Re-running migration MUST be a strict no-op
  const mig2 = migrateWorkspaceToCategorySingleReference({
    masterCategories: mig1.masterCategories,
    transactions: mig1.transactions,
    budgets: mig1.budgets,
    recurringTransactions: mig1.recurringTransactions,
    savingsGoals: mig1.savingsGoals,
  });
  assert.equal(mig2.report.changed, false);

  const txs = mig1.transactions;
  const budgets = mig1.budgets;
  const cats = mig1.masterCategories;

  // Step B: Verify Balance Sheet === CFP === SPT === Category Ledger === PDF Summary === Excel to Rp 0
  const bs = calculateBalanceSheet(accounts, emergencyTransactions, investments, debts, fixedAssets, txs);
  const cfp = calculateCFPFinancialHealthRatios(txs, accounts, debts, investments, emergencyTransactions, fixedAssets, cats);
  const spt = buildSptTahunanSummary({
    taxYear: year,
    accounts,
    investments,
    fixedAssets,
    debts,
    emergencyTransactions,
    transactions: txs,
  });
  const catLedger = calculateCategoryLedgerBalances({
    transactions: txs,
    accounts,
    debts,
    investments,
    fixedAssets,
    emergencyBalance: bs.emergencyAssets,
    masterCategories: cats,
  });
  const pdfSummary = buildMonthlyBalanceAndIncomeSummary({
    month,
    year,
    transactions: txs,
    accounts,
    debts,
    investments,
    emergencyTransactions,
    fixedAssets,
    masterCategories: cats,
  });
  const excelWb = buildCompleteExcelWorkbook({
    ownerName: 'Test Owner',
    taxYear: year,
    transactions: txs,
    accounts,
    masterCategories: cats,
    budgets,
    debts,
    investments,
    fixedAssets,
    emergencyTransactions,
  });

  // All wallets reconciled honestly (Rp 0 discrepancy)
  assert.equal(bs.isBalanced, true);
  assert.equal(catLedger.isReconciled, true);

  // Balance Sheet Equity === CFP Net Worth === SPT Net Harta === Category Ledger Net Equity === PDF Balance Sheet Equity
  assert.equal(cfp.totalAssets, bs.totalAssets);
  assert.equal(cfp.totalLiabilities, bs.totalLiabilities);
  assert.equal(cfp.netWorth, bs.equity);
  assert.equal(spt.netHartaSpt, Math.round(bs.equity));
  assert.equal(catLedger.totalAssets, bs.totalAssets);
  assert.equal(catLedger.totalLiabilities, bs.totalLiabilities);
  assert.equal(catLedger.netEquity, bs.equity);
  assert.equal(pdfSummary.balanceSheet.equity, bs.equity);

  // Check Excel Neraca Keuangan Ekuitas matches to Rp 0
  const neracaSheet = excelWb.sheets.find((s) => s.name === 'Neraca Keuangan');
  assert.ok(neracaSheet);
  const equityRow = neracaSheet.data.find((row) => row[1]?.value === 'EKUITAS BERSIH (NET WORTH)');
  assert.equal(equityRow?.[2]?.value, Math.round(bs.equity));

  // Step C: Verify Income Statement === Monthly Series === Category Ledger === Monthly Closing === PDF Summary to Rp 0
  const incSummary = calculateIncomeStatementSummary(txs, cats);
  const expectedIncome = incSummary.operatingIncome + incSummary.investmentDisposalGain;
  const expectedExpense =
    incSummary.operatingExpense +
    incSummary.investmentDisposalLoss +
    incSummary.nonCashDepreciation +
    incSummary.nonCashAccruedInterest;
  const expectedNet = expectedIncome - expectedExpense;

  const monthlySeries = calculateMonthlyIncomeStatementSeries(txs, undefined, 1, undefined, cats);
  const currentMonthPt = monthlySeries.months[0];
  assert.equal(currentMonthPt.totalIncome, expectedIncome);
  assert.equal(currentMonthPt.totalExpense, expectedExpense);
  assert.equal(currentMonthPt.netProfitLoss, expectedNet);

  // Verify sum of category rows inside monthlySeries equals exact totals (Rp 0 discrepancy)
  const sumSeriesIncomeCats = currentMonthPt.incomeCategories.reduce((s, c) => s + c.amount, 0);
  const sumSeriesExpenseCats = currentMonthPt.expenseCategories.reduce((s, c) => s + c.amount, 0);
  assert.equal(sumSeriesIncomeCats, currentMonthPt.totalIncome);
  assert.equal(sumSeriesExpenseCats, currentMonthPt.totalExpense);

  // Verify zero legacy COA bracket tags in any report label
  for (const c of [...currentMonthPt.incomeCategories, ...currentMonthPt.expenseCategories]) {
    assert.equal(/\[\d{4}/.test(c.category), false, `Found legacy COA bracket in label: ${c.category}`);
  }

  assert.equal(catLedger.totalIncome, expectedIncome);
  assert.equal(catLedger.totalExpense, expectedExpense);
  assert.equal(catLedger.netOperatingResult, expectedNet);

  const closingSnap = computeMonthlyClosingSnapshot({
    periodKey: ym,
    transactions: txs,
    accounts,
    debts,
    investments,
    fixedAssets,
    masterCategories: cats,
  });
  assert.equal(closingSnap.revenue, expectedIncome);
  assert.equal(closingSnap.netProfitLoss, expectedNet);
  assert.equal(closingSnap.receivablesOutstanding, bs.receivablesAssets);
  assert.equal(closingSnap.trialBalanceBalanced, true);

  assert.equal(pdfSummary.totalIncome, expectedIncome);
  assert.equal(pdfSummary.totalExpense, expectedExpense);
  assert.equal(pdfSummary.netSurplus, expectedNet);

  // Step D: Rename category 'Makanan' -> 'Kuliner Harian' and verify live propagation with Rp 0 change in totals
  const renamedCats = renameCategoryNode(cats, 'item-makanan', 'Kuliner Harian');

  const seriesAfterRename = calculateMonthlyIncomeStatementSeries(txs, undefined, 1, undefined, renamedCats);
  assert.equal(seriesAfterRename.months[0].totalExpense, expectedExpense);
  assert.ok(seriesAfterRename.months[0].expenseCategories.some((c) => c.category === 'Kuliner Harian' && c.amount === 2_500_000));
  assert.equal(seriesAfterRename.months[0].expenseCategories.some((c) => c.category === 'Makanan'), false);

  const breakdownAfterRename = buildCurrentMonthSpendingBreakdown(txs, undefined, now, renamedCats);
  assert.ok(breakdownAfterRename.categories.some((c) => c.name === 'Kuliner Harian' && c.amount === 2_500_000));

  const sankeyAfterRename = aggregatePeriodCashFlow(txs, debts, renamedCats);
  assert.equal(sankeyAfterRename.expenseCategoryMap['Kuliner Harian']?.total, 2_500_000);

  const budgetPacingAfterRename = computeMonthlyBudgetPacing(budgets, txs, ym, now, renamedCats);
  const foodEnvelope = budgetPacingAfterRename.envelopes.find((e) => e.category === 'Kuliner Harian');
  assert.ok(foodEnvelope, 'Budget envelope should show renamed live category name');
  assert.equal(foodEnvelope.spent, 2_500_000, 'Talangan Rp 1M must stay excluded while Rp 2.5M food spend stays matched by categoryId');
});
