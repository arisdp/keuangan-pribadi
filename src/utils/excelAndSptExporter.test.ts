import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCompleteExcelWorkbook, buildSptTahunanSummary } from './excelAndSptExporter';
import { Account, Debt, FixedAsset, InvestmentAsset, Transaction } from '../types';

const ACCOUNTS: Account[] = [
  { id: 'acc-1', name: 'Bank BCA', type: 'bank', startingBalance: 25_000_000, currentBalance: 25_000_000, openingDate: '2024-01-01' },
  { id: 'acc-cc', name: 'BCA Visa', type: 'credit-card', startingBalance: 0, currentBalance: 0, creditLimit: 20_000_000, usedLimit: 3_500_000 },
];

const INVESTMENTS: InvestmentAsset[] = [
  { id: 'inv-1', name: 'Emas Antam 10g', category: 'Emas / Logam Mulia', balance: 15_000_000, initialCapital: 12_000_000, units: 10, unitName: 'Gram', currentUnitPrice: 1_500_000, dateAdded: '2025-03-10' },
];

const FIXED_ASSETS: FixedAsset[] = [
  { id: 'fa-1', name: 'Rumah BSD', category: 'Properti & Tanah', purchasePrice: 900_000_000, acquisitionDate: '2023-06-01', annualRatePct: 4, fundingMode: 'direct_record', isKprLinked: true, linkedDebtId: 'd-1' },
];

const DEBTS: Debt[] = [
  { id: 'd-1', name: 'KPR Bank Mandiri', balance: 500_000_000, interestRate: 8.5, minPayment: 6_500_000, purpose: 'productive', category: 'KPR', startDate: '2023-06-01' },
];

const TXS: Transaction[] = [
  { id: 't-1', date: '2026-04-01', accountId: 'acc-1', type: 'income', category: 'Gaji', description: 'Gaji April', amount: 20_000_000 },
  { id: 't-2', date: '2026-04-05', accountId: 'acc-1', type: 'expense', category: 'Makanan & Minuman', description: 'Belanja Bulanan', amount: 3_000_000 },
];

test('buildSptTahunanSummary maps assets and liabilities to official DJP Kode Harta & Kode Utang', () => {
  const spt = buildSptTahunanSummary({
    taxYear: 2026,
    accounts: ACCOUNTS,
    investments: INVESTMENTS,
    fixedAssets: FIXED_ASSETS,
    debts: DEBTS,
    emergencyTransactions: [],
    transactions: TXS,
  });

  assert.equal(spt.assets.length, 3);
  assert.ok(spt.assets.some((a) => a.kodeHarta.startsWith('012')));
  assert.ok(spt.assets.some((a) => a.kodeHarta.startsWith('051')));
  assert.ok(spt.assets.some((a) => a.kodeHarta.startsWith('061')));
  assert.equal(spt.liabilities.length, 2);
  assert.ok(spt.liabilities.some((l) => l.kodeUtang.startsWith('101')));
  assert.ok(spt.liabilities.some((l) => l.kodeUtang.startsWith('102')));
  assert.equal(spt.totalUtangAkhirTahun, 503_500_000);
  assert.equal(spt.estimatedAnnualOperatingIncome, 20_000_000);
  assert.equal(spt.estimatedAnnualOperatingExpense, 3_000_000);
});

test('buildCompleteExcelWorkbook builds all 8 Category-native sheets cleanly without COA', () => {
  const wb = buildCompleteExcelWorkbook({
    ownerName: 'Ardian',
    taxYear: 2026,
    transactions: TXS,
    accounts: ACCOUNTS,
    budgets: [],
    debts: DEBTS,
    investments: INVESTMENTS,
    fixedAssets: FIXED_ASSETS,
    emergencyTransactions: [],
  });

  assert.equal(wb.SheetNames.length, 8);
  assert.ok(wb.SheetNames.includes('Ringkasan Eksekutif'));
  assert.ok(wb.SheetNames.includes('Transaksi'));
  assert.ok(wb.SheetNames.includes('Rekap Kategori'));
  assert.ok(wb.SheetNames.includes('Rekonsiliasi Dompet'));
  assert.ok(wb.SheetNames.includes('Neraca Keuangan'));
  assert.ok(wb.SheetNames.includes('Portofolio & Aset'));
  assert.ok(wb.SheetNames.includes('Utang & KPR'));
  assert.ok(wb.SheetNames.includes('SPT 2026 Harta Utang'));
});
