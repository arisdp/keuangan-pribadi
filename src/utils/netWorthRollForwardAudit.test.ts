import assert from 'node:assert/strict';
import test from 'node:test';
import type { Account, Debt, InvestmentAsset, Transaction } from '../types';
import type { NetWorthSnapshot } from './portfolioValuationEngine';
import {
  auditMultiCurrencyExposure,
  auditNetWorthRollForward,
  calculateBalanceSheet,
} from './accountingEngine';

test('Net Worth Roll-Forward: consistent when income, expense, debt payment, and investment valuation match transactions', () => {
  const baselineSnapshot: NetWorthSnapshot = {
    id: 'nws-2026-01-31',
    date: '2026-01-31',
    monthKey: '2026-01',
    netWorth: 70_000_000,
    totalAssets: 120_000_000,
    totalDebts: 50_000_000,
    liquidCash: 20_000_000,
    investmentValue: 100_000_000,
    fixedAssetValue: 0,
    emergencyFundValue: 0,
    source: 'manual',
  };

  // Period Feb 2026:
  // +15M salary income
  // -5M living expense
  // -5M loan installment (4M principal + 1M interest) -> cash -5M, debt -4M, interest expense 1M
  // Investment market price appreciated from 100M -> 108M (+8M unrealized)
  // Expected ending cash: 20M + 15M - 5M - 5M = 25M
  // Expected ending debt: 50M - 4M = 46M
  // Expected ending net worth: 25M + 108M - 46M = 87M (Delta = +17M = +9M operating surplus + 8M valuation)
  const accounts: Account[] = [
    {
      id: 'acc-bca',
      name: 'BCA Utama',
      type: 'bank',
      startingBalance: 20_000_000,
      currentBalance: 25_000_000,
    },
  ];
  const debts: Debt[] = [
    {
      id: 'debt-loan',
      name: 'Pinjaman Multiguna',
      category: 'Pinjaman Bank',
      balance: 46_000_000,
      interestRate: 7,
      minPayment: 5_000_000,
      purpose: 'productive',
    },
  ];
  const investments: InvestmentAsset[] = [
    {
      id: 'inv-bbca',
      name: 'Saham BBCA',
      category: 'Saham',
      balance: 108_000_000,
      initialCapital: 100_000_000,
      dateAdded: '2025-12-01',
    },
  ];
  const transactions: Transaction[] = [
    {
      id: 'tx-1',
      date: '2026-02-05',
      accountId: 'acc-bca',
      type: 'income',
      category: 'Gaji & Tunjangan',
      description: 'Gaji Februari',
      amount: 15_000_000,
    },
    {
      id: 'tx-2',
      date: '2026-02-10',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Makan & Minum',
      description: 'Kebutuhan Februari',
      amount: 5_000_000,
    },
    {
      id: 'tx-3',
      date: '2026-02-15',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Cicilan KPR',
      description: 'Cicilan KPR Feb',
      amount: 5_000_000,
      linkedDebtId: 'debt-kpr',
      linkedKprBreakdown: {
        principalPart: 4_000_000,
        interestPart: 1_000_000,
      },
    },
  ];

  const result = auditNetWorthRollForward({
    accounts,
    transactions,
    debts,
    investments,
    snapshots: [baselineSnapshot],
    asOfDate: '2026-02-28',
  });

  assert.equal(result.hasSnapshotBaseline, true);
  assert.equal(result.status, 'consistent');
  assert.equal(result.isConsistent, true);
  assert.equal(result.observedNetWorthChange, 17_000_000);
  assert.equal(result.operatingSurplus, 9_000_000);
  assert.equal(result.valuationDelta, 8_000_000);
  assert.equal(result.unexplainedVariance, 0);
});

test('Net Worth Roll-Forward: detects unexplained jump when debt is manually reduced without a transaction', () => {
  const baselineSnapshot: NetWorthSnapshot = {
    id: 'nws-2026-01-31',
    date: '2026-01-31',
    monthKey: '2026-01',
    netWorth: 50_000_000,
    totalAssets: 100_000_000,
    totalDebts: 50_000_000,
    liquidCash: 100_000_000,
    investmentValue: 0,
    fixedAssetValue: 0,
    emergencyFundValue: 0,
    source: 'manual',
  };

  // User manually edited debt from 50M -> 20M without recording any transaction
  const accounts: Account[] = [
    {
      id: 'acc-bca',
      name: 'BCA Utama',
      type: 'bank',
      startingBalance: 100_000_000,
      currentBalance: 100_000_000,
    },
  ];
  const debts: Debt[] = [
    {
      id: 'debt-kta',
      name: 'KTA Bank',
      category: 'KTA',
      balance: 20_000_000,
      interestRate: 12,
      minPayment: 2_000_000,
      purpose: 'consumptive',
    },
  ];

  const result = auditNetWorthRollForward({
    accounts,
    transactions: [],
    debts,
    investments: [],
    snapshots: [baselineSnapshot],
    asOfDate: '2026-02-28',
  });

  assert.equal(result.status, 'discrepancy');
  assert.equal(result.isConsistent, false);
  assert.equal(result.observedNetWorthChange, 30_000_000);
  assert.equal(result.expectedNetWorthChange, 0);
  assert.equal(result.unexplainedVariance, 30_000_000);
  assert.ok(result.possibleCauses.some((c) => c.toLowerCase().includes('utang')));
});

test('Net Worth Roll-Forward: returns baseline_needed when no prior snapshot exists', () => {
  const result = auditNetWorthRollForward({
    accounts: [
      {
        id: 'acc-cash',
        name: 'Dompet Tunai',
        type: 'cash',
        startingBalance: 2_000_000,
        currentBalance: 2_000_000,
      },
    ],
    transactions: [],
    debts: [],
    investments: [],
    snapshots: [],
    asOfDate: '2026-02-28',
  });

  assert.equal(result.hasSnapshotBaseline, false);
  assert.equal(result.status, 'baseline_needed');
  assert.equal(result.isConsistent, true);
});

test('Multi-Currency FX Exposure Audit: flags stale FX balance drift and attaches fxExposure to Balance Sheet', () => {
  const accounts: Account[] = [
    {
      id: 'acc-idr',
      name: 'BCA IDR',
      type: 'bank',
      startingBalance: 10_000_000,
      currentBalance: 10_000_000,
      currency: 'IDR',
    },
    {
      id: 'acc-usd',
      name: 'Tabungan USD',
      type: 'bank',
      startingBalance: 15_000_000,
      currentBalance: 15_000_000, // Recorded at old rate 15,000
      currency: 'USD',
      foreignBalance: 1000,
      fxRateToIdr: 15_000,
    },
  ];

  const liveFxRates = { USD: 16_500 };
  const fxAudit = auditMultiCurrencyExposure(accounts, liveFxRates);
  assert.equal(fxAudit.hasForeignAccounts, true);
  assert.equal(fxAudit.foreignAccountCount, 1);
  assert.equal(fxAudit.totalForeignExposureIdr, 15_000_000);
  assert.equal(fxAudit.totalExpectedExposureIdr, 16_500_000);
  assert.equal(fxAudit.totalFxRevaluationDrift, 1_500_000);
  assert.equal(fxAudit.unrevaluedAccounts.length, 1);

  const bs = calculateBalanceSheet(accounts, [], [], [], [], [], liveFxRates);
  assert.ok(bs.fxExposure);
  assert.equal(bs.fxExposure?.unrevaluedAccounts.length, 1);
  assert.equal(bs.fxExposure?.totalFxRevaluationDrift, 1_500_000);
});

test('Net Worth Roll-Forward: tracks explicit fxRevaluationDelta without triggering false unexplained variance', () => {
  const baselineSnapshot: NetWorthSnapshot = {
    id: 'nws-fx-2026-01-31',
    date: '2026-01-31',
    monthKey: '2026-01',
    netWorth: 25_000_000,
    totalAssets: 25_000_000,
    totalDebts: 0,
    liquidCash: 25_000_000,
    investmentValue: 0,
    fixedAssetValue: 0,
    emergencyFundValue: 0,
    foreignCurrencyExposureIdr: 15_000_000, // 1,000 USD @ 15,000
    fxSnapshotRates: { USD: 15_000 },
    source: 'manual',
  };

  // USD strengthens 15,000 -> 16,500 (+1.5M) AND user receives $200 income at 16,000 (+3.2M),
  // then revalues total $1,200 to 16,500 = 19,800,000 (+100k more FX gain -> total FX gain +1.6M)
  const accounts: Account[] = [
    {
      id: 'acc-idr',
      name: 'BCA IDR',
      type: 'bank',
      startingBalance: 10_000_000,
      currentBalance: 10_000_000,
      currency: 'IDR',
    },
    {
      id: 'acc-usd',
      name: 'Tabungan USD',
      type: 'bank',
      startingBalance: 15_000_000,
      currentBalance: 19_800_000,
      currency: 'USD',
      foreignBalance: 1200,
      fxRateToIdr: 16_500,
    },
  ];
  const transactions: Transaction[] = [
    {
      id: 'tx-usd-inc',
      date: '2026-02-10',
      accountId: 'acc-usd',
      type: 'income',
      category: 'Sampingan',
      description: 'Honor Klien USD',
      amount: 3_200_000,
      originalCurrency: 'USD',
      originalAmount: 200,
      fxRateToIdr: 16_000,
    },
  ];

  const result = auditNetWorthRollForward({
    accounts,
    transactions,
    debts: [],
    investments: [],
    snapshots: [baselineSnapshot],
    fxRates: { USD: 16_500 },
    asOfDate: '2026-02-28',
  });

  assert.equal(result.status, 'consistent');
  assert.equal(result.isConsistent, true);
  assert.equal(result.operatingSurplus, 3_200_000);
  assert.equal(result.fxRevaluationDelta, 1_600_000);
  assert.equal(result.observedNetWorthChange, 4_800_000);
  assert.equal(result.expectedNetWorthChange, 4_800_000);
  assert.equal(result.unexplainedVariance, 0);
});
