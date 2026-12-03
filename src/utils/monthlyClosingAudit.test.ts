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
