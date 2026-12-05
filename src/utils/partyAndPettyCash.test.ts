import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PARTY_RECON_CSV_HEADERS,
  PETTY_CASH_CSV_HEADERS,
  buildPartyReconCSV,
  buildPettyCashCSV,
  computePartyDifference,
  computePartyReconSummary,
  computePettyCashSummary,
  evaluatePartyReconCompliance,
  evaluatePettyCashCompliance,
  evaluatePettyCashCount,
  recomputePettyCashRunningBalances,
  suggestPartyLedgerItems,
} from './partyAndPettyCash';
import type { Account, Debt, PartyLedgerReconciliationRecord, PettyCashEntryRecord } from '../types';

test('Party Ledger Reconciliation: 27 canonical CSV headers & difference arithmetic', () => {
  assert.equal(PARTY_RECON_CSV_HEADERS.length, 27);
  assert.equal(computePartyDifference(15_000_000, 14_750_000), 250_000);
  assert.equal(computePartyDifference(5_000_000, 5_000_000), 0);

  const row: PartyLedgerReconciliationRecord = {
    id: 'plr-1',
    reconciliationNumber: 'PLR-2026-03-001',
    periodStart: '2026-03-01',
    periodEnd: '2026-03-31',
    partyType: 'Bank',
    partyName: 'Bank BCA',
    ledgerBalance: 10_000_000,
    statementBalance: 10_000_000,
    difference: 0,
    confirmationSent: 'Yes',
    confirmationDate: '2026-03-31',
    confirmationStatus: 'Confirmed',
    adjustmentRequired: 'No',
    reconciliationFrequency: 'Monthly',
    status: 'Done',
  };

  const csv = buildPartyReconCSV([row]).replace(/^\uFEFF/, '');
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[0].split(',').length, 27);
});

test('Party Ledger Reconciliation: strict Done gate blocks Disputed, unexplained diff, and missing adjustment ref', () => {
  const disputed = evaluatePartyReconCompliance({
    ledgerBalance: 1_000_000,
    statementBalance: 1_000_000,
    confirmationSent: 'Yes',
    confirmationDate: '2026-03-31',
    confirmationStatus: 'Disputed',
    adjustmentRequired: 'No',
    status: 'In progress',
  });
  assert.equal(disputed.canMarkDone, false);
  assert.ok(disputed.blockers.some((b) => b.includes('Disputed')));

  const unadjustedDiff = evaluatePartyReconCompliance({
    ledgerBalance: 1_500_000,
    statementBalance: 1_200_000,
    confirmationSent: 'Yes',
    confirmationDate: '2026-03-31',
    confirmationStatus: 'Pending',
    differenceReason: 'Biaya admin belum dicatat',
    adjustmentRequired: 'Yes',
    adjustmentEntry: '',
    adjustmentDate: '',
    status: 'In progress',
  });
  assert.equal(unadjustedDiff.canMarkDone, false);
  assert.equal(unadjustedDiff.difference, 300_000);
  assert.ok(unadjustedDiff.blockers.some((b) => b.includes('Adjustment Entry')));

  const clean = evaluatePartyReconCompliance({
    ledgerBalance: 1_500_000,
    statementBalance: 1_200_000,
    confirmationSent: 'Yes',
    confirmationDate: '2026-03-31',
    confirmationStatus: 'Confirmed',
    differenceReason: 'Biaya admin dicatat via ADJ-01',
    adjustmentRequired: 'Yes',
    adjustmentEntry: 'ADJ-2026-03-01',
    adjustmentDate: '2026-03-31',
    status: 'In progress',
  });
  assert.equal(clean.canMarkDone, true);
});

test('Party Ledger Reconciliation: auto-suggest extracts active debts, bank accounts, and credit card bills without duplicates', () => {
  const debts: Debt[] = [
    {
      id: 'd1',
      name: 'KPR Mandiri',
      category: 'KPR / Properti',
      purpose: 'productive',
      balance: 420_000_000,
      interestRate: 7,
      minPayment: 4_500_000,
      dueDay: 15,
    },
  ];
  const accounts: Account[] = [
    { id: 'a1', name: 'BCA Utama', type: 'bank', startingBalance: 0, currentBalance: 25_000_000 },
    {
      id: 'a2',
      name: 'CC BCA',
      type: 'credit-card',
      startingBalance: 20_000_000,
      creditLimit: 20_000_000,
      currentBalance: 17_500_000,
      usedLimit: 2_500_000,
    },
  ];

  const firstRun = suggestPartyLedgerItems('2026-03', debts, accounts, []);
  assert.equal(firstRun.length, 3);
  assert.equal(firstRun[0].partyName, 'KPR Mandiri');
  assert.equal(firstRun[0].ledgerBalance, 420_000_000);
  assert.equal(firstRun[2].ledgerBalance, 2_500_000);

  // Second run skips already-existing rows
  const secondRun = suggestPartyLedgerItems('2026-03', debts, accounts, firstRun);
  assert.equal(secondRun.length, 0);

  const sum = computePartyReconSummary(firstRun, '2026-03');
  assert.equal(sum.totalParties, 3);
  assert.equal(sum.doneCount, 0);
});

test('Petty Cash Management: blank physical count stays null / Not counted and NEVER invents 0', () => {
  const uncounted = evaluatePettyCashCount(1_250_000, null);
  assert.equal(uncounted.physicalCount, null);
  assert.equal(uncounted.countVariance, null);
  assert.equal(uncounted.varianceStatus, 'Not counted');

  const uncountedUndef = evaluatePettyCashCount(1_250_000, undefined);
  assert.equal(uncountedUndef.physicalCount, null);
  assert.equal(uncountedUndef.countVariance, null);
  assert.equal(uncountedUndef.varianceStatus, 'Not counted');

  // Explicit 0 physical count IS Short by 1,250,000
  const explicitZero = evaluatePettyCashCount(1_250_000, 0);
  assert.equal(explicitZero.physicalCount, 0);
  assert.equal(explicitZero.countVariance, 1_250_000);
  assert.equal(explicitZero.varianceStatus, 'Short');

  // Physical count > book => Over (negative variance)
  const over = evaluatePettyCashCount(1_000_000, 1_050_000);
  assert.equal(over.countVariance, -50_000);
  assert.equal(over.varianceStatus, 'Over');

  // Exact match => Matched
  const matched = evaluatePettyCashCount(1_000_000, 1_000_000);
  assert.equal(matched.countVariance, 0);
  assert.equal(matched.varianceStatus, 'Matched');
});

test('Petty Cash Management: chronological running balance, Within Limit, 24-col CSV, and compliance gate', () => {
  assert.equal(PETTY_CASH_CSV_HEADERS.length, 24);

  const rawEntries: PettyCashEntryRecord[] = [
    {
      id: 'pc-2',
      entryNumber: 'PC-2026-03-002',
      entryDate: '2026-03-05',
      entryType: 'Payment',
      payee: 'Toko ATK',
      purpose: 'Beli materai & kertas',
      cashOut: 150_000,
      cashIn: 0,
      runningCashBalance: 0,
      cashLimit: 2_000_000,
      withinLimit: 'Yes',
      custodian: 'Budi',
      supportingDocument: 'Receipt Note',
      documentReference: 'STRUK-01',
      physicalCount: null,
      countVariance: null,
      varianceStatus: 'Not counted',
      ledgerAccount: '1110 - Kas Kecil',
      entryVerified: 'Yes',
    },
    {
      id: 'pc-1',
      entryNumber: 'PC-2026-03-001',
      entryDate: '2026-03-01',
      entryType: 'Replenishment',
      payee: 'Kas Utama',
      purpose: 'Pengisian awal kas kecil Maret',
      cashOut: 0,
      cashIn: 2_000_000,
      runningCashBalance: 0,
      cashLimit: 2_000_000,
      withinLimit: 'Yes',
      custodian: 'Budi',
      physicalCount: null,
      countVariance: null,
      varianceStatus: 'Not counted',
      ledgerAccount: '1110 - Kas Kecil',
      entryVerified: 'Yes',
    },
    {
      id: 'pc-3',
      entryNumber: 'PC-2026-03-003',
      entryDate: '2026-03-31',
      entryType: 'Count',
      payee: 'Budi',
      purpose: 'Opname kas akhir Maret',
      cashOut: 0,
      cashIn: 0,
      runningCashBalance: 0,
      cashLimit: 2_000_000,
      withinLimit: 'Yes',
      custodian: 'Budi',
      physicalCountDate: '2026-03-31',
      physicalCount: 1_800_000, // Short 50,000 vs 1,850,000
      countVariance: null,
      varianceStatus: 'Not counted',
      ledgerAccount: '1110 - Kas Kecil',
      entryVerified: 'No',
    },
  ];

  const recomputed = recomputePettyCashRunningBalances(rawEntries, 0);
  assert.equal(recomputed[0].entryNumber, 'PC-2026-03-001');
  assert.equal(recomputed[0].runningCashBalance, 2_000_000);
  assert.equal(recomputed[0].withinLimit, 'Yes');
  assert.equal(recomputed[0].physicalCount, null);
  assert.equal(recomputed[0].varianceStatus, 'Not counted');

  assert.equal(recomputed[1].runningCashBalance, 1_850_000);
  assert.equal(recomputed[2].runningCashBalance, 1_850_000);
  assert.equal(recomputed[2].countVariance, 50_000);
  assert.equal(recomputed[2].varianceStatus, 'Short');

  // Short count without investigation notes MUST fail compliance gate
  const gateShort = evaluatePettyCashCompliance(recomputed[2]);
  assert.equal(gateShort.canVerify, false);
  assert.ok(gateShort.blockers.some((b) => b.includes('Investigation Notes')));

  // Adding investigation notes clears the blocker
  const gateResolved = evaluatePettyCashCompliance({
    ...recomputed[2],
    investigationNotes: 'Selisih Rp 50.000 parkir tanpa struk telah diganti custodian',
  });
  assert.equal(gateResolved.canVerify, true);

  // CSV keeps blank cells (not 0.00) for uncounted rows
  const csv = buildPettyCashCSV(recomputed, 0).replace(/^\uFEFF/, '');
  const csvLines = csv.split('\r\n');
  assert.equal(csvLines.length, 4);
  assert.equal(csvLines[0].split(',').length, 24);
  const firstRowCols = csvLines[1].split(',');
  assert.equal(firstRowCols[16], ''); // Physical Count blank
  assert.equal(firstRowCols[17], ''); // Count Variance blank
  assert.equal(firstRowCols[18], 'Not counted');

  const summary = computePettyCashSummary(recomputed, '2026-03', 0);
  assert.equal(summary.closingBalance, 1_850_000);
  assert.equal(summary.totalCashIn, 2_000_000);
  assert.equal(summary.totalCashOut, 150_000);
  assert.equal(summary.countedCount, 1);
  assert.equal(summary.uncountedCount, 2);
  assert.equal(summary.latestVarianceStatus, 'Short');

  // Carry-forward: empty next period (2026-04) must retain closing balance 1,850,000 & limit 2,000,000 from March
  const aprilSummary = computePettyCashSummary(recomputed, '2026-04', 0);
  assert.equal(aprilSummary.totalEntries, 0);
  assert.equal(aprilSummary.closingBalance, 1_850_000);
  assert.equal(aprilSummary.cashLimit, 2_000_000);
});
