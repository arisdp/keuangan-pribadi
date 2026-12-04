import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_COA_LIST } from '../coaUtils';
import { Account, AuditPreparationItem, Debt, MonthlyClosingStatement, SourceDocumentRecord, Transaction } from '../types';
import {
  buildAuditPreparationCSV,
  buildDocumentIndexKey,
  buildMonthlyClosingCSV,
  buildNextDocumentReference,
  buildSourceDocumentsCSV,
  buildYearEndClosingDraft,
  computeAuditDaysPending,
  computeMonthlyClosingSnapshot,
  createDraftMonthlyClosing,
  createStandardPersonalAuditChecklist,
  evaluateMonthlyClosingGates,
  findLockedClosingForDate,
  getPeriodBounds,
  summarizeAuditReadiness,
  validateAuditItemCompletion,
  validateSourceDocumentVerification,
} from './monthlyClosingAudit';

const sampleBank: Account = {
  id: 'acc-bank',
  name: 'Bank BCA',
  type: 'bank',
  startingBalance: 20_000_000,
  currentBalance: 28_000_000,
  coaCode: '1200',
};

const sampleCard: Account = {
  id: 'acc-cc',
  name: 'CC Mandiri',
  type: 'credit-card',
  startingBalance: 10_000_000,
  creditLimit: 10_000_000,
  usedLimit: 2_000_000,
  currentBalance: 8_000_000,
  coaCode: '2100',
};

test('getPeriodBounds handles leap years and computeMonthlyClosingSnapshot computes period figures, MoM delta, working capital, and document coverage', () => {
  const leap = getPeriodBounds('2028-02');
  assert.equal(leap.periodStart, '2028-02-01');
  assert.equal(leap.periodEnd, '2028-02-29');

  const txs: Transaction[] = [
    // Previous month (2026-10): +10M income, -4M expense -> +6M net
    { id: 't-oct-1', date: '2026-10-01', accountId: 'acc-bank', type: 'income', category: 'Gaji Bulanan', description: 'Gaji Okt', amount: 10_000_000 },
    { id: 't-oct-2', date: '2026-10-10', accountId: 'acc-bank', type: 'expense', category: 'Makanan', description: 'Makan Okt', amount: 4_000_000 },
    // Target month (2026-11): +12M income, -3M cash expense, -500k depreciation -> +8.5M net (MoM +2.5M)
    { id: 't-nov-1', date: '2026-11-01', accountId: 'acc-bank', type: 'income', category: 'Gaji Bulanan', description: 'Gaji Nov', amount: 12_000_000 },
    { id: 't-nov-2', date: '2026-11-12', accountId: 'acc-bank', type: 'expense', category: 'Makanan', description: 'Makan Nov', amount: 3_000_000 },
    {
      id: 't-nov-dep',
      date: '2026-11-30',
      accountId: '',
      type: 'expense',
      category: 'Penyusutan Aset Tetap',
      description: 'Depresiasi Laptop',
      amount: 500_000,
      isAdjustment: true,
      adjustmentType: 'fixed_asset_depreciation',
      coaDebitCode: '5960',
      coaCreditCode: '1690',
    },
  ];

  const debts: Debt[] = [
    { id: 'd-1', name: 'KTA', balance: 5_000_000, interestRate: 12, minPayment: 1_000_000, purpose: 'consumptive', category: 'Pinjaman Bank / KTA' },
  ];

  const docs: SourceDocumentRecord[] = [
    {
      id: 'doc-1',
      documentReference: 'DOC-2026-0001',
      documentType: 'Salary Sheet',
      documentNumber: 'SLIP-11',
      documentDate: '2026-11-01',
      partyName: 'PT Nusantara',
      amount: 12_000_000,
      currency: 'IDR',
      sourceDepartment: 'Payroll',
      indexKey: '2026/11/PT_NUSANTARA',
      storageLocation: 'Drive/2026/11',
      retentionPeriod: '10 tahun',
      linkedTransactionId: 't-nov-1',
      documentAvailability: 'Original on file',
      verificationStatus: 'Done',
    },
  ];

  const snap = computeMonthlyClosingSnapshot({
    periodKey: '2026-11',
    transactions: txs,
    accounts: [sampleBank, sampleCard],
    debts,
    coaList: DEFAULT_COA_LIST,
    sourceDocuments: docs,
  });

  assert.equal(snap.revenue, 12_000_000);
  assert.equal(snap.cashOperatingExpenses, 3_000_000);
  assert.equal(snap.depreciationRecorded, 500_000);
  assert.equal(snap.grossProfit, 9_000_000);
  assert.equal(snap.netProfitLoss, 8_500_000);
  assert.equal(snap.previousNetProfitLoss, 6_000_000);
  assert.equal(snap.momNetProfitDelta, 2_500_000);
  assert.equal(snap.payablesOutstanding, 7_000_000); // 5M KTA + 2M CC
  assert.equal(snap.shortTermPayables, 3_000_000); // 2M CC + 1M min payment
  assert.equal(snap.workingCapital, 25_000_000); // 28M cash - 3M short-term payables
  assert.equal(snap.trialBalanceBalanced, true);
  assert.equal(snap.documentCoveragePct, 50); // 1 of 2 non-adjustment txs linked
});

test('evaluateMonthlyClosingGates enforces every reconciliation gate before Done and findLockedClosingForDate enforces period lock', () => {
  const snap = computeMonthlyClosingSnapshot({
    periodKey: '2026-11',
    transactions: [],
    accounts: [sampleBank],
    debts: [],
    coaList: DEFAULT_COA_LIST,
  });

  const draft = createDraftMonthlyClosing({
    periodKey: '2026-11',
    snapshot: snap,
    preparedBy: 'Aries',
  });

  // Draft with Pending gates must NOT be closable
  const initialEval = evaluateMonthlyClosingGates(draft, { trialBalanceBalanced: true });
  assert.equal(initialEval.canClose, false);
  assert.ok(initialEval.blockers.length >= 13);

  // Pass all gates
  const ready: MonthlyClosingStatement = {
    ...draft,
    entriesCompleted: 'Complete',
    cashReconciled: 'Yes',
    bankReconciled: 'Yes',
    partyLedgersReconciled: 'Yes',
    inventoryReconciled: 'Yes',
    tdsReconciled: 'Yes',
    otherStatutoryLiabilitiesReconciled: 'Yes',
    receivablesReviewed: 'Yes',
    payablesReviewed: 'Yes',
    accrualsPrepaymentsReviewed: 'Yes',
    vatTaxAccountReviewed: 'Yes',
    trialBalancePrepared: 'Yes',
    financialStatementsPrepared: 'Yes',
    openAdjustments: 0,
    financialPosition: 'Solven & surplus bersih meningkat.',
  };

  assert.equal(evaluateMonthlyClosingGates(ready, { trialBalanceBalanced: true }).canClose, true);
  // Must block if trial balance is unbalanced or openAdjustments > 0
  assert.equal(evaluateMonthlyClosingGates(ready, { trialBalanceBalanced: false }).canClose, false);
  assert.equal(
    evaluateMonthlyClosingGates({ ...ready, openAdjustments: 2 }, { trialBalanceBalanced: true }).canClose,
    false
  );

  const locked: MonthlyClosingStatement = { ...ready, status: 'Done', isPeriodLocked: true, closingDate: '2026-12-01' };
  const unlocked: MonthlyClosingStatement = { ...ready, status: 'In progress', isPeriodLocked: false };

  assert.equal(findLockedClosingForDate('2026-11-15', [locked])?.closingNumber, 'CL-2026-11');
  assert.equal(findLockedClosingForDate('2026-12-01', [locked]), null);
  assert.equal(findLockedClosingForDate('2026-11-15', [unlocked]), null);
});

test('source document indexing, verification guard, 10-section audit checklist, and skill-schema CSV exports work accurately', () => {
  assert.equal(buildDocumentIndexKey('2026-11-14', 'Bank BCA (Utama)'), '2026/11/BANK_BCA_UTAMA');
  assert.equal(buildNextDocumentReference([], '2026'), 'DOC-2026-0001');

  assert.equal(
    validateSourceDocumentVerification({
      documentAvailability: 'Awaiting from party',
      verificationStatus: 'Done',
    }).valid,
    false
  );
  assert.equal(
    validateSourceDocumentVerification({
      documentAvailability: 'Original on file',
      verificationStatus: 'Done',
    }).valid,
    true
  );

  const checklist = createStandardPersonalAuditChecklist('2026', '2026-11-01', 'Aries');
  const uniqueSections = new Set(checklist.map((i) => i.section));
  assert.equal(uniqueSections.size, 10);
  assert.equal(computeAuditDaysPending('2026-11-01', '2026-11-10'), 9);

  // Cannot mark Done without receivedDate, unresolved query, or unapplied adjustment
  assert.equal(
    validateAuditItemCompletion({
      status: 'Done',
      receivedDate: '',
      queryRaised: 'No',
      adjustmentRequired: 'No',
      adjusted: 'Not Required',
    }).valid,
    false
  );
  assert.equal(
    validateAuditItemCompletion({
      status: 'Done',
      receivedDate: '2026-11-05',
      queryRaised: 'Yes',
      auditorNote: '',
      adjustmentRequired: 'No',
      adjusted: 'Not Required',
    }).valid,
    false
  );
  assert.equal(
    validateAuditItemCompletion({
      status: 'Done',
      receivedDate: '2026-11-05',
      queryRaised: 'Yes',
      auditorNote: 'Sudah diklarifikasi dengan rekening koran asli.',
      adjustmentRequired: 'Yes',
      adjusted: 'No',
    }).valid,
    false
  );
  assert.equal(
    validateAuditItemCompletion({
      status: 'Done',
      receivedDate: '2026-11-05',
      queryRaised: 'Yes',
      auditorNote: 'Sudah diklarifikasi.',
      adjustmentRequired: 'Yes',
      adjusted: 'Yes',
    }).valid,
    true
  );

  const updatedChecklist: AuditPreparationItem[] = checklist.map((item, idx) =>
    idx < 3 ? { ...item, receivedDate: '2026-11-04', status: 'Done' } : item
  );
  const readiness = summarizeAuditReadiness(updatedChecklist, '2026-11-10');
  assert.equal(readiness.done, 3);
  assert.equal(readiness.total, checklist.length);
  assert.equal(readiness.readinessPct, Math.round((3 / checklist.length) * 100));

  // Verify exact skill CSV header column counts & formula injection escaping
  const closingCsv = buildMonthlyClosingCSV([
    {
      ...createDraftMonthlyClosing({
        periodKey: '2026-11',
        snapshot: computeMonthlyClosingSnapshot({ periodKey: '2026-11', transactions: [], accounts: [], debts: [] }),
        preparedBy: '=HYPERLINK("evil")',
      }),
    },
  ]);
  const closingLines = closingCsv.split('\r\n');
  assert.equal(closingLines[0].split(',').length, 32);
  assert.ok(closingLines[1].includes("'=HYPERLINK"));

  const docCsv = buildSourceDocumentsCSV([]);
  assert.equal(docCsv.split(',').length, 22);

  const auditCsv = buildAuditPreparationCSV(updatedChecklist, '2026-11-10');
  assert.equal(auditCsv.split('\r\n')[0].split(',').length, 19);
});

test('AC1: computeMonthlyClosingSnapshot reconstructs historical AS-OF periodEnd cash, debt & working capital', () => {
  // Current account balance in March 2026 is 40M AFTER a +15M salary on 2026-02-01 and -5M expense on 2026-03-01
  const accNow: Account = {
    id: 'acc-1',
    name: 'Bank BCA',
    type: 'bank',
    startingBalance: 10_000_000,
    currentBalance: 40_000_000,
    coaCode: '1200',
  };
  // Current KTA debt in March 2026 is 3M AFTER a 2M principal payment on 2026-02-15
  const debtNow: Debt = {
    id: 'd-kta',
    name: 'KTA BCA',
    balance: 3_000_000,
    interestRate: 12,
    minPayment: 1_000_000,
    purpose: 'consumptive',
    category: 'Pinjaman Bank / KTA',
  };
  const txs: Transaction[] = [
    { id: 't-jan', date: '2026-01-10', accountId: 'acc-1', type: 'income', category: 'Gaji', description: 'Gaji Jan', amount: 20_000_000 },
    { id: 't-feb-sal', date: '2026-02-01', accountId: 'acc-1', type: 'income', category: 'Gaji', description: 'Gaji Feb', amount: 15_000_000 },
    { id: 't-feb-debt', date: '2026-02-15', accountId: 'acc-1', type: 'expense', category: 'Cicilan Utang', description: 'Bayar KTA', amount: 2_000_000, linkedDebtId: 'd-kta', linkedDebtAction: 'pay' },
    { id: 't-mar-exp', date: '2026-03-01', accountId: 'acc-1', type: 'expense', category: 'Makanan', description: 'Belanja Mar', amount: 3_000_000 },
  ];

  // Snapshot for 2026-01 MUST revert all Feb & Mar transactions (+15M - 2M - 3M = +10M net after Jan)
  // => Historical cash on 2026-01-31 = 40M - 10M = 30M; historical debt = 3M + 2M = 5M!
  const janSnap = computeMonthlyClosingSnapshot({
    periodKey: '2026-01',
    transactions: txs,
    accounts: [accNow],
    debts: [debtNow],
    coaList: DEFAULT_COA_LIST,
  });

  assert.equal(janSnap.liquidCash, 30_000_000);
  assert.equal(janSnap.payablesOutstanding, 5_000_000);
  assert.equal(janSnap.shortTermPayables, 1_000_000);
  assert.equal(janSnap.workingCapital, 29_000_000);
});

test('AC2: evaluateMonthlyClosingGates automatically blocks Done when any of the 4 operational sub-ledgers has open issues', () => {
  const snap = computeMonthlyClosingSnapshot({
    periodKey: '2026-11',
    transactions: [],
    accounts: [sampleBank],
    debts: [],
    coaList: DEFAULT_COA_LIST,
  });
  const ready: MonthlyClosingStatement = {
    ...createDraftMonthlyClosing({ periodKey: '2026-11', snapshot: snap, preparedBy: 'Aries' }),
    entriesCompleted: 'Complete',
    cashReconciled: 'Yes',
    bankReconciled: 'Yes',
    partyLedgersReconciled: 'Yes',
    inventoryReconciled: 'Yes',
    tdsReconciled: 'Yes',
    otherStatutoryLiabilitiesReconciled: 'Yes',
    receivablesReviewed: 'Yes',
    payablesReviewed: 'Yes',
    accrualsPrepaymentsReviewed: 'Yes',
    vatTaxAccountReviewed: 'Yes',
    trialBalancePrepared: 'Yes',
    financialStatementsPrepared: 'Yes',
    openAdjustments: 0,
    financialPosition: 'Solven & rapi.',
  };

  // Disputed Party Recon MUST block closing even when all manual switches say Yes
  const blockedByParty = evaluateMonthlyClosingGates(ready, {
    trialBalanceBalanced: true,
    partyReconSummary: {
      totalParties: 2,
      doneCount: 1,
      confirmedCount: 1,
      disputedCount: 1,
      unreconciledCount: 1,
      totalAbsDifference: 250_000,
      allDone: false,
    },
  });
  assert.equal(blockedByParty.canClose, false);
  assert.ok(blockedByParty.blockers.some((b) => b.includes('Disputed')));

  // Petty Cash Short variance MUST block closing
  const blockedByPettyCash = evaluateMonthlyClosingGates(ready, {
    trialBalanceBalanced: true,
    pettyCashSummary: {
      totalEntries: 3,
      totalCashIn: 2_000_000,
      totalCashOut: 500_000,
      closingBalance: 1_500_000,
      cashLimit: 2_000_000,
      withinLimit: true,
      verifiedCount: 2,
      countedCount: 1,
      uncountedCount: 2,
      varianceCount: 1,
      latestCountDate: '2026-11-30',
      latestCountVariance: 50_000,
      latestVarianceStatus: 'Short',
    },
  });
  assert.equal(blockedByPettyCash.canClose, false);
  assert.ok(blockedByPettyCash.blockers.some((b) => b.includes('Kas Kecil')));

  // Clean sub-ledgers pass cleanly
  const cleanEval = evaluateMonthlyClosingGates(ready, {
    trialBalanceBalanced: true,
    partyReconSummary: {
      totalParties: 2,
      doneCount: 2,
      confirmedCount: 2,
      disputedCount: 0,
      unreconciledCount: 0,
      totalAbsDifference: 0,
      allDone: true,
    },
  });
  assert.equal(cleanEval.canClose, true);
});

test('AC5: buildYearEndClosingDraft computes annual 4xxx vs 5xxx net surplus and builds balanced closing entry to COA 3200', () => {
  const txs: Transaction[] = [
    { id: 'y-1', date: '2026-03-01', accountId: 'acc-bank', type: 'income', category: 'Gaji Utama', description: 'Gaji', amount: 100_000_000 },
    { id: 'y-2', date: '2026-06-01', accountId: 'acc-bank', type: 'expense', category: 'Makanan', description: 'Makan', amount: 35_000_000 },
  ];
  const draft = buildYearEndClosingDraft({
    fiscalYear: '2026',
    transactions: txs,
    accounts: [sampleBank],
    coaList: DEFAULT_COA_LIST,
  });

  assert.equal(draft.alreadyClosed, false);
  assert.equal(draft.totalRevenue, 100_000_000);
  assert.equal(draft.totalExpense, 35_000_000);
  assert.equal(draft.netSurplus, 65_000_000);
  assert.ok(draft.closingEntryTransaction);
  assert.equal(draft.closingEntryTransaction.coaDebitCode, '4400');
  assert.equal(draft.closingEntryTransaction.coaCreditCode, '3200');
  assert.equal(draft.closingEntryTransaction.amount, 65_000_000);
});

test('Paket C: evaluateMonthlyClosingGates in personal mode validates 6 personal gates without corporate sub-ledger blockers', () => {
  const snapshot = computeMonthlyClosingSnapshot({
    periodKey: '2026-11',
    transactions: [],
    accounts: [sampleBank],
    debts: [],
  });
  const personalReady = createDraftMonthlyClosing({
    periodKey: '2026-11',
    snapshot,
    preparedBy: 'Andi',
  });
  personalReady.entriesCompleted = 'Complete';
  personalReady.cashReconciled = 'Yes';
  personalReady.bankReconciled = 'Yes';
  personalReady.inventoryReconciled = 'Yes';
  personalReady.payablesReviewed = 'Yes';
  personalReady.trialBalancePrepared = 'Yes';
  personalReady.financialStatementsPrepared = 'Yes';
  personalReady.openAdjustments = 0;
  personalReady.financialPosition = 'Kas dan investasi pribadi sudah cocok.';

  const pendingTdsSummary = {
    recordCount: 1,
    totalGrossBase: 10_000_000,
    totalDeducted: 500_000,
    totalDeposited: 0,
    totalVariance: 500_000,
    reconciledCount: 0,
    varianceCount: 1,
    pendingCount: 1,
    doneCount: 0,
    filedCount: 0,
    allReconciled: false,
  };

  // Corporate-only gates remain Pending (tdsReconciled, partyLedgersReconciled, etc.)
  const personalEval = evaluateMonthlyClosingGates(personalReady, {
    mode: 'personal',
    trialBalanceBalanced: true,
    tdsSummary: pendingTdsSummary,
  });
  assert.equal(personalEval.canClose, true);
  assert.equal(personalEval.totalGates, 10);
  assert.equal(personalEval.passedGates, 10);

  // Advanced mode MUST still block when corporate gates or TDS are incomplete
  const advancedEval = evaluateMonthlyClosingGates(personalReady, {
    mode: 'advanced',
    trialBalanceBalanced: true,
    tdsSummary: pendingTdsSummary,
  });
  assert.equal(advancedEval.canClose, false);
  assert.ok(advancedEval.blockers.some((b) => b.includes('TDS')));
});
