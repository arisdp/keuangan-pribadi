import test from 'node:test';
import assert from 'node:assert/strict';
import type {
  Account,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  Transaction,
} from '../types';
import { DEFAULT_CATEGORY_HIERARCHY } from '../categoryHierarchy';
import {
  calculateBalanceSheet,
  calculateCashFlowStatement,
  calculateIncomeStatementSummary,
} from './accountingEngine';
import {
  buildMonthlyBalanceAndIncomeSummary,
  exportBalanceSheetToCSV,
  exportBudgetRealizationToCSV,
  exportCashFlowToCSV,
  exportIncomeStatementToCSV,
} from './exportFinancialReports';

function createFixtureDataset() {
  const accounts: Account[] = [
    {
      id: 'acc-bca',
      name: 'Bank BCA',
      type: 'bank',
      startingBalance: 20_000_000,
      currentBalance: 30_750_000,
    },
    {
      id: 'acc-gopay',
      name: 'GoPay',
      type: 'e-wallet',
      startingBalance: 1_000_000,
      currentBalance: 3_000_000,
    },
    {
      id: 'acc-cc',
      name: 'Kartu Kredit Mandiri',
      type: 'credit-card',
      startingBalance: 15_000_000,
      creditLimit: 15_000_000,
      currentBalance: 13_500_000,
      usedLimit: 1_500_000,
      initialDebt: 0,
    },
  ];

  const debts: Debt[] = [
    {
      id: 'debt-kpr-1',
      name: 'KPR Rumah BSD',
      balance: 400_000_000,
      interestRate: 7.5,
      minPayment: 4_200_000,
      purpose: 'productive',
      category: 'KPR / Properti',
      propertyPrice: 600_000_000,
      downPayment: 150_000_000,
      startDate: '2024-01-15',
      kprScheme: 'tiered',
    },
  ];

  const fixedAssets: FixedAsset[] = [
    {
      id: 'fa-laptop',
      name: 'MacBook Pro',
      category: 'Elektronik & Kerja',
      purchasePrice: 25_000_000,
      acquisitionDate: '2026-01-01',
      annualRatePct: 0,
      fundingMode: 'direct_record',
      manualAdjustments: [],
    },
  ];

  const investments: InvestmentAsset[] = [
    {
      id: 'inv-bbca',
      name: 'Saham BBCA',
      category: 'Saham',
      balance: 18_000_000,
      initialCapital: 15_000_000,
      dateAdded: '2025-06-01',
    },
  ];

  const emergencyTransactions: EmergencyFundTransaction[] = [
    {
      id: 'ef-1',
      date: '2026-01-10',
      type: 'addition',
      amount: 12_000_000,
      location: 'Rekening Darurat',
      description: 'Alokasi dana darurat',
    },
  ];

  const transactions: Transaction[] = [
    {
      id: 'tx-salary',
      date: '2026-03-01',
      accountId: 'acc-bca',
      type: 'income',
      category: 'Gaji Utama',
      description: 'Gaji Maret 2026',
      amount: 18_000_000,
    },
    {
      id: 'tx-food',
      date: '2026-03-05',
      accountId: 'acc-bca',
      type: 'expense',
      category: '[5100] Makanan & Minuman',
      description: 'Belanja dapur dan makan siang',
      amount: 2_500_000,
    },
    {
      id: 'tx-kpr-pay',
      date: '2026-03-10',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Cicilan KPR',
      description: 'Cicilan KPR Maret',
      amount: 4_200_000,
      linkedDebtId: 'debt-kpr-1',
      linkedDebtAction: 'pay',
      linkedKprBreakdown: {
        principalPart: 1_700_000,
        interestPart: 2_500_000,
        interestCategory: 'Beban Bunga KPR',
      },
    },
    {
      id: 'tx-transfer-out',
      date: '2026-03-12',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Mutasi Keluar',
      description: 'Topup GoPay',
      amount: 2_000_000,
      linkedAccountId: 'acc-gopay',
    },
    {
      id: 'tx-transfer-in',
      date: '2026-03-12',
      accountId: 'acc-gopay',
      type: 'income',
      category: 'Mutasi Masuk',
      description: 'Topup dari BCA',
      amount: 2_000_000,
      linkedAccountId: 'acc-bca',
    },
    {
      id: 'tx-inv-sell',
      date: '2026-03-18',
      accountId: 'acc-bca',
      type: 'income',
      category: 'Penjualan Investasi',
      description: 'Jual sebagian reksadana',
      amount: 1_450_000,
      linkedInvestmentId: 'inv-bbca',
      linkedInvestmentAction: 'sell',
      investmentCostBasis: 1_200_000,
      investmentFeeOrTax: 50_000,
    },
    {
      id: 'tx-other-month',
      date: '2026-02-20',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Transportasi',
      description: 'Bensin Februari (harus di luar laporan Maret)',
      amount: 900_000,
    },
  ];

  return {
    accounts,
    debts,
    fixedAssets,
    investments,
    emergencyTransactions,
    transactions,
  };
}

async function captureCsvDownload(trigger: () => void): Promise<{ filename: string; content: string }> {
  let capturedBlob: Blob | null = null;
  let capturedFilename = '';

  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;
  const origDocument = (globalThis as { document?: unknown }).document;

  URL.createObjectURL = ((blob: Blob) => {
    capturedBlob = blob;
    return 'blob:unit-test-csv';
  }) as typeof URL.createObjectURL;
  URL.revokeObjectURL = (() => {}) as typeof URL.revokeObjectURL;

  const anchor = {
    href: '',
    download: '',
    click() {
      capturedFilename = this.download;
    },
  };

  (globalThis as { document?: unknown }).document = {
    createElement: () => anchor,
    body: {
      appendChild: () => {},
      removeChild: () => {},
    },
  };

  try {
    trigger();
  } finally {
    URL.createObjectURL = origCreateObjectURL;
    URL.revokeObjectURL = origRevokeObjectURL;
    if (origDocument === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = origDocument;
    }
  }

  assert.ok(capturedBlob, 'Expected export function to create a downloadable Blob');
  const content = await (capturedBlob as Blob).text();
  return { filename: capturedFilename, content };
}

test('buildMonthlyBalanceAndIncomeSummary aligns 1-to-1 with accountingEngine BalanceSheet and IncomeStatement', () => {
  const fx = createFixtureDataset();

  const summary = buildMonthlyBalanceAndIncomeSummary({
    month: 3,
    year: 2026,
    transactions: fx.transactions,
    accounts: fx.accounts,
    debts: fx.debts,
    investments: fx.investments,
    emergencyTransactions: fx.emergencyTransactions,
    fixedAssets: fx.fixedAssets,
    masterCategories: DEFAULT_CATEGORY_HIERARCHY,
  });

  const expectedBs = calculateBalanceSheet(
    fx.accounts,
    fx.emergencyTransactions,
    fx.investments,
    fx.debts,
    fx.fixedAssets,
    fx.transactions
  );

  const marchTxs = fx.transactions.filter((t) => t.date.startsWith('2026-03'));
  const expectedInc = calculateIncomeStatementSummary(marchTxs, DEFAULT_CATEGORY_HIERARCHY);

  assert.equal(summary.periodLabel, 'Maret 2026');
  assert.equal(summary.monthTxCount, 6);

  // Balance Sheet 1-to-1 identity
  assert.equal(summary.balanceSheet.totalAssets, expectedBs.totalAssets);
  assert.equal(summary.balanceSheet.totalLiabilities, expectedBs.totalLiabilities);
  assert.equal(summary.balanceSheet.equity, expectedBs.equity);
  assert.equal(
    summary.balanceSheet.totalAssets - summary.balanceSheet.totalLiabilities,
    summary.balanceSheet.equity
  );

  // Income statement alignment (operating income + realized gain; operating expense including KPR interest + sell fee)
  assert.equal(
    summary.totalIncome,
    expectedInc.operatingIncome + expectedInc.investmentDisposalGain
  );
  assert.equal(summary.totalExpense, expectedInc.operatingExpense);
  assert.equal(summary.netSurplus, summary.totalIncome - summary.totalExpense);

  // Internal transfers & other month must NOT leak into operating categories
  assert.ok(!summary.expenseCategories.some((c) => c.category.toLowerCase().includes('mutasi')));
  assert.ok(!summary.expenseCategories.some((c) => c.category === 'Transportasi'));
  // Legacy bracket prefix [5100] must be stripped cleanly
  assert.ok(summary.expenseCategories.some((c) => c.category === 'Makanan & Minuman'));
  assert.ok(!summary.expenseCategories.some((c) => c.category.includes('[5100]')));
  assert.ok(Number.isFinite(summary.operatingMarginPct));
});

test('CSV export builders generate valid, NaN-free CSVs with stripped legacy brackets and exact totals', async () => {
  const fx = createFixtureDataset();
  const marchTxs = fx.transactions.filter((t) => t.date.startsWith('2026-03'));
  const bs = calculateBalanceSheet(
    fx.accounts,
    fx.emergencyTransactions,
    fx.investments,
    fx.debts,
    fx.fixedAssets,
    fx.transactions
  );
  const cf = calculateCashFlowStatement(marchTxs, fx.accounts, DEFAULT_CATEGORY_HIERARCHY);

  const incomeCsv = await captureCsvDownload(() => {
    exportIncomeStatementToCSV(marchTxs, 'Maret 2026', undefined, DEFAULT_CATEGORY_HIERARCHY);
  });
  assert.match(incomeCsv.filename, /^Laporan_Laba_Rugi_\d{4}-\d{2}-\d{2}\.csv$/);
  assert.ok(incomeCsv.content.includes('LAPORAN LABA RUGI'));
  assert.ok(incomeCsv.content.includes('"Makanan & Minuman",2500000'));
  assert.ok(incomeCsv.content.includes('"Beban Bunga KPR",2500000'));
  assert.ok(!incomeCsv.content.includes('[5100]'));
  assert.ok(!incomeCsv.content.includes('NaN'));

  const bsCsv = await captureCsvDownload(() => {
    exportBalanceSheetToCSV(bs, fx.accounts, fx.debts, fx.investments, fx.fixedAssets);
  });
  assert.match(bsCsv.filename, /^Laporan_Neraca_\d{4}-\d{2}-\d{2}\.csv$/);
  assert.ok(bsCsv.content.includes(`TOTAL ASET,${bs.totalAssets}`));
  assert.ok(bsCsv.content.includes(`TOTAL KEWAJIBAN,${bs.totalLiabilities}`));
  assert.ok(bsCsv.content.includes(`EKUITAS BERSIH (NET WORTH = ASET - KEWAJIBAN),${bs.equity}`));
  assert.ok(!bsCsv.content.includes('NaN'));

  const cfCsv = await captureCsvDownload(() => {
    exportCashFlowToCSV(cf);
  });
  assert.match(cfCsv.filename, /^Laporan_Arus_Kas_\d{4}-\d{2}-\d{2}\.csv$/);
  assert.ok(cfCsv.content.includes(`ARUS KAS BERSIH OPERASIONAL,${cf.netOperating}`));
  assert.ok(cfCsv.content.includes(`PERUBAHAN BERSIH KAS (NET CASH CHANGE),${cf.netCashChange}`));
  assert.ok(!cfCsv.content.includes('NaN'));

  const budgetCsv = await captureCsvDownload(() => {
    exportBudgetRealizationToCSV([
      {
        category: 'Makanan & Minuman',
        limit: 3_000_000,
        actual: 2_500_000,
        variance: 500_000,
        usagePercent: 83.3,
        status: 'Aman',
      },
    ]);
  });
  assert.match(budgetCsv.filename, /^Analisis_Budget_vs_Realisasi_\d{4}-\d{2}-\d{2}\.csv$/);
  assert.ok(budgetCsv.content.includes('"Makanan & Minuman",3000000,2500000,500000,83.3%,"Aman"'));
  assert.ok(!budgetCsv.content.includes('NaN'));
});
