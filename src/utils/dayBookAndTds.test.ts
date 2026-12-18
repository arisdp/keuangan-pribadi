import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_COA_LIST } from '../coaUtils';
import { Account, DayBookEntry, Debt, FixedAsset, TdsBookingRecord, Transaction } from '../types';
import {
  calculateAccountGLBalance,
  calculateBalanceSheet,
  calculateCFPFinancialHealthRatios,
  calculateFixedAssetValuation,
  calculateIncomeStatementSummary,
  calculateKprInstallmentBreakdown,
  calculateMonthlyDebtService,
  classifyTransaction,
  reconcileDebtAndPaymentBreakdown,
} from './accountingEngine';
import { buildJournalLedger, buildTransactionJournal } from './accountingLedger';
import { buildBalanceSheetLiabilityGroups } from './balanceSheetLiabilities';
import { computeEffectiveAprForDebt } from './debtStrategyAnalytics';
import {
  DAY_BOOK_CSV_HEADERS,
  TDS_REGISTER_CSV_HEADERS,
  buildDailyCashBankBook,
  buildDayBookCSV,
  buildMonthlyDayBookSummary,
  buildNextTdsRecordNumber,
  buildTdsRegisterCSV,
  calculateTdsAmounts,
  computeTdsPeriodSummary,
  evaluateDayBookDoneGate,
  evaluateDayBookReconciliation,
  evaluateTdsRecordCompliance,
} from './dayBookAndTds';

const cashAcc: Account = {
  id: 'acc-cash',
  name: 'Dompet Tunai',
  type: 'cash',
  startingBalance: 500_000,
  currentBalance: 500_000,
  coaCode: '1100',
};

const bankAcc: Account = {
  id: 'acc-bank',
  name: 'Bank BCA',
  type: 'bank',
  startingBalance: 10_000_000,
  currentBalance: 10_000_000,
  coaCode: '1200',
};

const ewalletAcc: Account = {
  id: 'acc-ewallet',
  name: 'GoPay',
  type: 'e-wallet',
  startingBalance: 200_000,
  currentBalance: 200_000,
  coaCode: '1300',
};

const ccAcc: Account = {
  id: 'acc-cc',
  name: 'Kartu Kredit',
  type: 'credit-card',
  startingBalance: 15_000_000,
  creditLimit: 15_000_000,
  currentBalance: 14_970_000,
  usedLimit: 30_000,
  coaCode: '2100',
};

// ============================================================================
// PART A: REGRESSION TESTS FOR VERIFIED CALCULATION AUDIT FIXES
// ============================================================================

test('Journal Balance Sheet subtracts contra-asset accounts (1590/1690) and remains balanced', () => {
  const lines = [
    { id: 'l1', journalEntryId: 'e1', lineNumber: 1, coaCode: '1200', debit: 10_000_000, credit: 0 },
    { id: 'l2', journalEntryId: 'e1', lineNumber: 2, coaCode: '3100', debit: 0, credit: 10_000_000 },
    { id: 'l3', journalEntryId: 'e2', lineNumber: 1, coaCode: '1610', debit: 6_000_000, credit: 0 },
    { id: 'l4', journalEntryId: 'e2', lineNumber: 2, coaCode: '1200', debit: 0, credit: 6_000_000 },
    // Depreciation: Dr 5960 Expense 1M / Cr 1690 Accumulated Depreciation (Asset, normal Kredit) 1M
    { id: 'l5', journalEntryId: 'e3', lineNumber: 1, coaCode: '5960', debit: 1_000_000, credit: 0 },
    { id: 'l6', journalEntryId: 'e3', lineNumber: 2, coaCode: '1690', debit: 0, credit: 1_000_000 },
    // Investment impairment: Dr 5950 Expense 500k / Cr 1590 Contra Investment (Asset, normal Kredit) 500k
    { id: 'l7', journalEntryId: 'e4', lineNumber: 1, coaCode: '1500', debit: 2_000_000, credit: 0 },
    { id: 'l8', journalEntryId: 'e4', lineNumber: 2, coaCode: '1200', debit: 0, credit: 2_000_000 },
    { id: 'l9', journalEntryId: 'e5', lineNumber: 1, coaCode: '5950', debit: 500_000, credit: 0 },
    { id: 'l10', journalEntryId: 'e5', lineNumber: 2, coaCode: '1590', debit: 0, credit: 500_000 },
  ];

  const bs = calculateBalanceSheet([], [], [], [], [], lines, DEFAULT_COA_LIST);
  assert.equal(bs.liquidAssets, 2_000_000);
  assert.equal(bs.investmentAssets, 1_500_000);
  assert.equal(bs.fixedAssetsBasis, 6_000_000);
  assert.equal(bs.fixedAssetsNetAdjustment, -1_000_000);
  assert.equal(bs.fixedAssetsValue, 5_000_000);
  assert.equal(bs.totalAssets, 8_500_000);
  assert.equal(bs.equity, 8_500_000);
  assert.equal(bs.isBalanced, true);
});

test('KPR Fixed Asset values property gross in Assets so Net Worth never double-deducts KPR principal', () => {
  const kprDebt: Debt = {
    id: 'kpr-home',
    name: 'KPR Rumah',
    balance: 800_000_000,
    interestRate: 8,
    minPayment: 7_000_000,
    purpose: 'productive',
    category: 'KPR / Properti',
    propertyPrice: 1_000_000_000,
    downPayment: 200_000_000,
    startDate: '2026-01-01',
  };
  const kprAsset: FixedAsset = {
    id: 'fa-kpr-home',
    name: 'Properti KPR Rumah',
    category: 'Properti & Tanah',
    purchasePrice: 1_000_000_000,
    acquisitionDate: '2026-01-01',
    rateEffectiveDate: '2026-01-01',
    annualRatePct: 0,
    fundingMode: 'kpr_linked',
    isKprLinked: true,
    linkedDebtId: 'kpr-home',
    manualAdjustments: [],
  };

  const val = calculateFixedAssetValuation(kprAsset, [kprDebt], '2026-01-01');
  assert.equal(val.basisValue, 1_000_000_000);
  assert.equal(val.currentBookValue, 1_000_000_000);
  assert.equal(val.kprPaidPrincipal, 200_000_000);
  assert.equal(val.homeEquityValue, 200_000_000);
  assert.equal(val.ownershipPct, 20);

  // Non-journal Balance Sheet: Asset 1B - KPR Liability 800M = +200M Net Worth (not -600M!)
  const bs = calculateBalanceSheet([], [], [], [kprDebt], [kprAsset]);
  assert.equal(bs.totalAssets, 1_000_000_000);
  assert.equal(bs.totalLiabilities, 800_000_000);
  assert.equal(bs.equity, 200_000_000);

  // Negative autoAdjustment on fully-depreciated laptop is clamped at -basisValue (never exceeds -100%)
  const oldLaptop: FixedAsset = {
    id: 'fa-laptop',
    name: 'Laptop 6 Tahun',
    category: 'Elektronik & Perangkat',
    purchasePrice: 10_000_000,
    acquisitionDate: '2020-01-01',
    rateEffectiveDate: '2020-01-01',
    annualRatePct: -20,
    fundingMode: 'direct_record',
    manualAdjustments: [],
  };
  const laptopVal = calculateFixedAssetValuation(oldLaptop, [], '2026-06-01');
  assert.equal(laptopVal.autoAdjustment, -10_000_000);
  assert.equal(laptopVal.currentBookValue, 0);
});

test('Flat KPR reads contract fixedRate without double-converting pre-converted effective interestRate', () => {
  const flatKprSavedByDebtTab: Debt = {
    id: 'kpr-flat',
    name: 'KPR Subsidi Flat 5%',
    balance: 200_000_000,
    interestRate: 9.25, // pre-converted effective APR saved by DebtTab
    fixedRate: 5, // actual contract flat rate
    minPayment: 2_500_000,
    purpose: 'productive',
    category: 'KPR / Properti',
    kprScheme: 'flat',
    tenorMonths: 120,
    propertyPrice: 250_000_000,
    downPayment: 50_000_000,
  };

  const eff = computeEffectiveAprForDebt(flatKprSavedByDebtTab);
  // True actuarial IRR for 5% flat over 120 months is ~8.69% (NOT double-converting 9.25%!)
  assert.ok(eff.effectiveApr > 8.4 && eff.effectiveApr < 9.0);

  const split = calculateKprInstallmentBreakdown({
    debt: flatKprSavedByDebtTab,
    paymentAmount: 2_500_000,
    paymentDate: '2026-06-01',
  });
  assert.equal(split.activeAnnualRate, 5);
  assert.equal(split.interestPart, Math.round(200_000_000 * (5 / 100 / 12)));
});

test('BTN FLPP Annual-Rest KPR computes exact Rp 666,666 interest and Rp 617,934 principal in Year 1 and rolls over in Year 2', () => {
  // Exact real-world BTN KPR Subsidi FLPP (166M property, 6M DP -> 160M loan, 5% fixed, 15y, 1,284,600/mo)
  // After Month 1 principal payment, pure principal before Dec 8 payment is 159,382,067
  const btnKpr: Debt = {
    id: 'kpr-btn-flpp',
    name: 'KPR Subsidi BTN FLPP',
    balance: 159_382_067,
    interestRate: 5,
    fixedRate: 5,
    minPayment: 1_284_600,
    purpose: 'productive',
    category: 'KPR / Properti',
    kprScheme: 'annuity',
    // Intentionally omit kprAnnuityMethod to also test backward-compatible auto-detection for saved BTN debts
    tenorMonths: 180,
    propertyPrice: 166_000_000,
    downPayment: 6_000_000,
  };

  const splitMonth2 = calculateKprInstallmentBreakdown({
    debt: btnKpr,
    paymentAmount: 1_284_600,
    paymentDate: '2026-12-08',
  });
  assert.equal(splitMonth2.phaseLabel, 'Anuitas Tahunan (FLPP)');
  assert.equal(splitMonth2.interestPart, 666_666);
  assert.equal(splitMonth2.principalPart, 617_934);
  assert.equal(splitMonth2.remainingBalanceAfter, 158_764_133);

  // Explicit kprAnnuityMethod: 'annual' at start of Year 2 (152,584,792) resets annual-rest interest base
  const splitYear2 = calculateKprInstallmentBreakdown({
    debt: {
      ...btnKpr,
      kprAnnuityMethod: 'annual',
      balance: 152_584_792,
    },
    paymentAmount: 1_284_600,
    paymentDate: '2027-11-08',
  });
  assert.equal(splitYear2.interestPart, 635_769);
  assert.equal(splitYear2.principalPart, 648_831);
  assert.equal(splitYear2.remainingBalanceAfter, 151_935_961);

  // Regular monthly annuity KPR (minPayment 1,265,270) stays on standard monthly-rest formula
  const monthlyKpr: Debt = {
    ...btnKpr,
    kprAnnuityMethod: 'monthly',
    minPayment: 1_265_270,
  };
  const splitMonthly = calculateKprInstallmentBreakdown({
    debt: monthlyKpr,
    paymentAmount: 1_265_270,
    paymentDate: '2026-12-08',
  });
  assert.equal(splitMonthly.phaseLabel, 'Anuitas');
  assert.equal(splitMonthly.interestPart, Math.round(159_382_067 * (5 / 100 / 12)));
});

test('reconcileDebtAndPaymentBreakdown fixes existing BTN KPR balance and Dec 8 payment split with zero bank drift and balanced GL', () => {
  const existingDebt: Debt = {
    id: 'kpr-btn-existing',
    name: 'KPR Subsidi BTN',
    balance: 159_426_085,
    interestRate: 5,
    fixedRate: 5,
    minPayment: 1_284_600,
    purpose: 'productive',
    category: 'KPR / Properti',
    kprScheme: 'annuity',
    tenorMonths: 180,
    propertyPrice: 166_000_000,
    downPayment: 6_000_000,
  };

  const dec8Tx: Transaction = {
    id: 'tx-kpr-dec8',
    date: '2026-12-08',
    accountId: bankAcc.id,
    type: 'expense',
    category: 'Cicilan KPR',
    description: 'Pembayaran AGF KPR BTN',
    amount: 1_284_600,
    linkedDebtId: existingDebt.id,
    linkedDebtAction: 'pay',
    linkedKprBreakdown: {
      principalPart: 617_751,
      interestPart: 666_849,
      principalCoaCode: '2300',
      interestCoaCode: '5810',
      interestCategory: 'Beban Bunga Pinjaman / KPR',
    },
  };

  const bankBalanceBefore = calculateAccountGLBalance(bankAcc, [dec8Tx]);

  const reconciled = reconcileDebtAndPaymentBreakdown({
    debt: existingDebt,
    transactions: [dec8Tx],
    targetBalance: 158_764_133,
    kprAnnuityMethod: 'annual',
    kprInitialPrincipal: 160_000_000,
    paymentCorrection: {
      transactionId: dec8Tx.id,
      interestPart: 666_666,
    },
  });

  assert.equal(reconciled.updatedDebt.balance, 158_764_133);
  assert.equal(reconciled.updatedDebt.kprAnnuityMethod, 'annual');
  assert.equal(reconciled.balanceDelta, 158_764_133 - 159_426_085);
  assert.ok(reconciled.correctedTransaction);
  assert.equal(reconciled.correctedTransaction.amount, 1_284_600);
  assert.equal(reconciled.correctedTransaction.linkedKprBreakdown?.interestPart, 666_666);
  assert.equal(reconciled.correctedTransaction.linkedKprBreakdown?.principalPart, 617_934);

  // Bank account GL balance MUST NOT shift by even Rp 1
  const bankBalanceAfter = calculateAccountGLBalance(bankAcc, reconciled.updatedTransactions);
  assert.deepEqual(bankBalanceAfter, bankBalanceBefore);
  assert.equal(bankBalanceAfter.glCalculatedBalance, 8_715_400);

  // Double-entry journal for the corrected KPR payment must stay 100% balanced
  const journal = buildTransactionJournal(reconciled.correctedTransaction, [bankAcc]);
  const totalDebit = journal.lines.reduce((s, l) => s + l.debit, 0);
  const totalCredit = journal.lines.reduce((s, l) => s + l.credit, 0);
  assert.equal(totalDebit, 1_284_600);
  assert.equal(totalCredit, 1_284_600);
  assert.equal(
    journal.lines.find((l) => l.coaCode === '2300')?.debit,
    617_934
  );
  assert.equal(
    journal.lines.find((l) => l.coaCode === '5810')?.debit,
    666_666
  );

  // Next month (Jan 2027) automatic breakdown uses exact Annual-Rest BTN FLPP split
  const nextMonthSplit = calculateKprInstallmentBreakdown({
    debt: reconciled.updatedDebt,
    paymentAmount: 1_284_600,
    paymentDate: '2027-01-08',
  });
  assert.equal(nextMonthSplit.interestPart, 666_666);
  assert.equal(nextMonthSplit.principalPart, 617_934);
  assert.equal(nextMonthSplit.remainingBalanceAfter, 158_146_199);
});

test('classifyTransaction & accountingLedger accurately classify DP KPR, CC payments, transfers, sells, and emergency withdrawals', () => {
  assert.equal(
    classifyTransaction({ type: 'expense', category: 'Uang Muka (DP) KPR' }),
    'fixed_asset_buy'
  );
  assert.equal(
    classifyTransaction({ type: 'expense', category: 'Perolehan Properti & KPR' }),
    'fixed_asset_buy'
  );
  assert.equal(
    classifyTransaction({ type: 'expense', category: 'Pembayaran Kartu Kredit' }),
    'debt_principal_pay'
  );
  assert.equal(
    classifyTransaction({ type: 'expense', category: 'Transfer Antar Akun' }),
    'internal_transfer'
  );
  assert.equal(
    classifyTransaction({ type: 'investment', category: 'Saham', linkedInvestmentAction: 'sell' }),
    'investment_sell'
  );

  // Emergency withdrawal with variant wording posts credit to 1400 (not 4400)
  const withdrawalJournal = buildTransactionJournal(
    {
      id: 'tx-ef-out',
      date: '2026-03-01',
      accountId: bankAcc.id,
      type: 'income',
      category: 'Penarikan Dana Darurat',
      description: 'Tarik darurat',
      amount: 1_000_000,
    },
    [bankAcc]
  );
  assert.deepEqual(
    withdrawalJournal.lines.map((l) => l.coaCode),
    ['1200', '1400']
  );

  // Unconfirmed reconciliation adjustment is NOT counted in operating income
  const unconfirmedRecon: Transaction = {
    id: 'tx-recon-unconf',
    date: '2026-03-01',
    accountId: bankAcc.id,
    type: 'income',
    category: 'Penyesuaian',
    description: 'Belum dikonfirmasi',
    amount: 500_000,
    isAdjustment: true,
    adjustmentType: 'reconciliation',
  };
  assert.equal(calculateIncomeStatementSummary([unconfirmedRecon]).operatingIncome, 0);
});

test('CFP ratios handle zero-income debt, zero-cash liquidity, insolvency, and capped credit-card minPayment', () => {
  // Credit card bill 30k -> minPayment capped at 30k (not 50k floor)
  assert.equal(calculateMonthlyDebtService([ccAcc], []), 30_000);

  const paidOffCard: Account = {
    ...ccAcc,
    id: 'acc-cc-paid',
    usedLimit: 0,
    currentBalance: 15_000_000,
    minPayment: 200_000,
  };
  const liabGroups = buildBalanceSheetLiabilityGroups({
    accounts: [paidOffCard, ccAcc],
    debts: [],
    transactions: [],
    ledgerCreditBillsTotal: 30_000,
    ledgerActiveLoansTotal: 0,
  });
  const paidRow = liabGroups.creditCards.rows.find((r) => r.id === 'acc-cc-paid');
  const activeRow = liabGroups.creditCards.rows.find((r) => r.id === 'acc-cc');
  assert.equal(paidRow?.monthlyInstallment, 0);
  assert.equal(activeRow?.monthlyInstallment, 30_000);

  // Zero income + active debt -> DTI = 100% (danger), zero assets + debt -> solvency = -100%
  const zeroAssetAcc: Account = { ...bankAcc, currentBalance: 0, startingBalance: 0 };
  const ratios = calculateCFPFinancialHealthRatios(
    [],
    [zeroAssetAcc],
    [
      {
        id: 'd1',
        name: 'KTA',
        balance: 5_000_000,
        interestRate: 12,
        minPayment: 500_000,
        purpose: 'consumptive',
        category: 'Pinjaman Bank / KTA',
      },
    ],
    []
  );
  assert.equal(ratios.dtiRatio, 100);
  assert.equal(ratios.dtiStatus, 'danger');
  assert.equal(ratios.liquidityRatio, 0);
  assert.equal(ratios.liquidityStatus, 'warning');
  assert.equal(ratios.solvencyRatio, -100);
});

// ============================================================================
// PART B: DAY BOOK ENGINE TESTS (day-book skill — 31 Columns)
// ============================================================================

test('Day Book computes exact Opening + In - Out = Closing per book, detects duplicates, and excludes CC/adjustments', () => {
  const txs: Transaction[] = [
    // Prior day movement shifts opening balances for 2026-04-10
    {
      id: 'tx-prev',
      date: '2026-04-09',
      accountId: cashAcc.id,
      type: 'expense',
      category: 'Makan',
      description: 'Makan malam',
      amount: 100_000,
    },
    // Target day movements on 2026-04-10
    {
      id: 'tx-d1',
      date: '2026-04-10',
      accountId: bankAcc.id,
      type: 'income',
      category: 'Gaji',
      description: 'Gaji freelance',
      amount: 5_000_000,
    },
    {
      id: 'tx-d2',
      date: '2026-04-10',
      accountId: ewalletAcc.id,
      type: 'expense',
      category: 'Transportasi',
      description: 'Gojek',
      amount: 50_000,
    },
    // Duplicate of tx-d2 on same day
    {
      id: 'tx-d3',
      date: '2026-04-10',
      accountId: ewalletAcc.id,
      type: 'expense',
      category: 'Transportasi',
      description: 'Gojek',
      amount: 50_000,
    },
    // Credit card & non-cash adjustment MUST be excluded from liquid Day Book
    {
      id: 'tx-cc',
      date: '2026-04-10',
      accountId: ccAcc.id,
      type: 'expense',
      category: 'Belanja',
      description: 'Belanja CC',
      amount: 300_000,
    },
    {
      id: 'tx-adj',
      date: '2026-04-10',
      accountId: bankAcc.id,
      type: 'expense',
      category: 'Penyusutan Aset Tetap',
      description: 'Depresiasi',
      amount: 200_000,
      isAdjustment: true,
    },
  ];

  const book = buildDailyCashBankBook({
    date: '2026-04-10',
    transactions: txs,
    accounts: [cashAcc, bankAcc, ewalletAcc, ccAcc],
  });

  // Opening Cash = 500k - 100k = 400k
  assert.equal(book.summary.openingCashBalance, 400_000);
  assert.equal(book.summary.cashClosingBalance, 400_000);
  assert.equal(book.summary.openingBankBalance, 10_000_000);
  assert.equal(book.summary.bankIn, 5_000_000);
  assert.equal(book.summary.bankClosingBalance, 15_000_000);
  assert.equal(book.summary.openingDigitalBalance, 200_000);
  assert.equal(book.summary.digitalOut, 100_000);
  assert.equal(book.summary.digitalClosingBalance, 100_000);
  assert.equal(book.movements.length, 3);
  assert.equal(book.summary.duplicateCheck, 'Checked - Duplicate Found');
  assert.equal(book.duplicateTransactionIds.length, 2);
  // Uncounted day MUST have null difference & Unknown status (NEVER 0!)
  assert.equal(book.summary.balanceDifference, null);
  assert.equal(book.summary.reconciliationStatus, 'Unknown');
  assert.equal(book.gate.canMarkDone, false);

  // CSV export must have exact 31 columns and blank Balance Difference when uncounted
  const csv = buildDayBookCSV([...book.movements, book.summary]);
  const lines = csv.split('\n');
  assert.equal(lines[0].split(',').length, 31);
  assert.equal(DAY_BOOK_CSV_HEADERS.length, 31);
});

test('Day Book enforces worst-book reconciliation, signed difference, and Done verification gate', () => {
  // Cash short by 15k (book 400k, counted 385k -> -15k), Bank exact, Digital uncounted -> Needs Review (worst)
  const recon1 = evaluateDayBookReconciliation({
    bookCashClosing: 400_000,
    bookBankClosing: 15_000_000,
    bookDigitalClosing: 100_000,
    countedCashBalance: 385_000,
    countedBankBalance: 15_000_000,
    countedDigitalBalance: null,
  });
  assert.equal(recon1.cashDiff, -15_000);
  assert.equal(recon1.bankDiff, 0);
  assert.equal(recon1.digitalDiff, null);
  assert.equal(recon1.totalBalanceDifference, -15_000);
  assert.equal(recon1.overallStatus, 'Needs Review');

  // Cash & Bank agree, Digital uncounted -> overall Unknown (never Reconciled!)
  const recon2 = evaluateDayBookReconciliation({
    bookCashClosing: 400_000,
    bookBankClosing: 15_000_000,
    bookDigitalClosing: 100_000,
    countedCashBalance: 400_000,
    countedBankBalance: 15_000_000,
    countedDigitalBalance: null,
  });
  assert.equal(recon2.overallStatus, 'Unknown');

  // All three agree -> Reconciled
  const recon3 = evaluateDayBookReconciliation({
    bookCashClosing: 400_000,
    bookBankClosing: 15_000_000,
    bookDigitalClosing: 100_000,
    countedCashBalance: 400_000,
    countedBankBalance: 15_000_000,
    countedDigitalBalance: 100_000,
  });
  assert.equal(recon3.overallStatus, 'Reconciled');
  assert.equal(recon3.totalBalanceDifference, 0);

  // Done gate checks
  assert.equal(
    evaluateDayBookDoneGate({
      duplicateCheck: 'Checked - Clear',
      reconciliationStatus: 'Reconciled',
    }).canMarkDone,
    true
  );
  assert.equal(
    evaluateDayBookDoneGate({
      duplicateCheck: 'Not Checked',
      reconciliationStatus: 'Reconciled',
    }).canMarkDone,
    false
  );
  assert.equal(
    evaluateDayBookDoneGate({
      duplicateCheck: 'Checked - Clear',
      reconciliationStatus: 'Unknown',
    }).canMarkDone,
    false
  );

  // Monthly summary rolls up active days
  const savedDay: DayBookEntry = {
    id: 'db-sum-2026-04-10',
    entryNumber: 'DB-20260410-SUM',
    entryDate: '2026-04-10',
    rowType: 'Day Summary',
    bookSection: 'All Books',
    cashIn: 0,
    cashOut: 0,
    openingCashBalance: 500_000,
    cashClosingBalance: 500_000,
    bankIn: 0,
    bankOut: 0,
    openingBankBalance: 10_000_000,
    bankClosingBalance: 10_000_000,
    digitalIn: 0,
    digitalOut: 0,
    openingDigitalBalance: 200_000,
    digitalClosingBalance: 200_000,
    countedCashBalance: 500_000,
    countedBankBalance: 10_000_000,
    countedDigitalBalance: 200_000,
    debitCreditPresentation: 'Standard',
    duplicateCheck: 'Checked - Clear',
    balanceDifference: 0,
    reconciliationStatus: 'Reconciled',
    entryVerified: 'Done',
  };
  const monthly = buildMonthlyDayBookSummary({
    periodKey: '2026-04',
    transactions: [],
    accounts: [cashAcc, bankAcc, ewalletAcc],
    savedEntries: [savedDay],
  });
  assert.equal(monthly.activeDaysCount, 1);
  assert.equal(monthly.reconciledDaysCount, 1);
  assert.equal(monthly.verifiedDoneDaysCount, 1);
});

// ============================================================================
// PART C: TDS BOOKING & PAYMENT ENGINE TESTS (tds-booking-payment — 25 Columns)
// ============================================================================

test('TDS register enforces variance safety gate, deposit/challan requirement for Done, and 25-column CSV export', () => {
  const calc = calculateTdsAmounts({
    grossPaymentBase: 10_000_000,
    tdsRatePct: 2,
    amountDeposited: 150_000,
  });
  assert.equal(calc.tdsDeducted, 200_000);
  assert.equal(calc.varianceAmount, 50_000);
  assert.equal(calc.suggestedReconciliation, 'Variance');

  // Non-zero variance MUST NOT allow Reconciled or Done
  const withVariance = evaluateTdsRecordCompliance({
    tdsDeducted: 200_000,
    amountDeposited: 150_000,
    varianceAmount: 50_000,
    depositDate: '2026-04-15',
    challanBankReference: 'NTPN-123456',
    ledgerReconciliation: 'Reconciled', // invalid claim
    status: 'Done',
  });
  assert.equal(withVariance.effectiveLedgerReconciliation, 'Variance');
  assert.equal(withVariance.canMarkDone, false);

  // Zero variance without NTPN / deposit date MUST NOT allow Done
  const missingChallan = evaluateTdsRecordCompliance({
    tdsDeducted: 200_000,
    amountDeposited: 200_000,
    varianceAmount: 0,
    depositDate: '',
    challanBankReference: '',
    ledgerReconciliation: 'Reconciled',
    status: 'Done',
  });
  assert.equal(missingChallan.canMarkDone, false);

  // Fully deposited + NTPN + 0 variance + Reconciled -> Done allowed
  const cleanCompliance = evaluateTdsRecordCompliance({
    tdsDeducted: 200_000,
    amountDeposited: 200_000,
    varianceAmount: 0,
    depositDate: '2026-04-15',
    challanBankReference: 'NTPN-998877',
    ledgerReconciliation: 'Reconciled',
    status: 'Done',
  });
  assert.equal(cleanCompliance.canMarkDone, true);

  const rec1: TdsBookingRecord = {
    id: 'tds-1',
    tdsRecordNumber: 'TDS-2026-0001',
    taxPeriod: '2026-04',
    natureOfPayment: 'Jasa Profesional / Freelance (PPh 21/23)',
    payeeName: 'Studio Kreatif',
    payeePan: '09.123.456.7-012.000',
    paymentDate: '2026-04-10',
    grossPaymentBase: 10_000_000,
    tdsRatePct: 2,
    tdsDeducted: 200_000,
    tdsPayableLedger: 'Utang Pajak / PPh (2400)',
    depositDate: '2026-04-15',
    challanBankReference: 'NTPN-998877',
    amountDeposited: 200_000,
    returnFiledDate: '2026-04-20',
    returnReference: 'BPE-2026-04-001',
    ledgerReconciliation: 'Reconciled',
    varianceAmount: 0,
    reconciliationFrequency: 'Monthly',
    status: 'Done',
  };

  assert.equal(buildNextTdsRecordNumber([rec1], 2026), 'TDS-2026-0002');
  const summary = computeTdsPeriodSummary([rec1], '2026-04');
  assert.equal(summary.totalDeducted, 200_000);
  assert.equal(summary.totalDeposited, 200_000);
  assert.equal(summary.totalVariance, 0);
  assert.equal(summary.allReconciled, true);
  assert.equal(summary.doneCount, 1);

  const csv = buildTdsRegisterCSV([rec1]);
  assert.equal(TDS_REGISTER_CSV_HEADERS.length, 25);
  assert.equal(csv.split('\n')[0].split(',').length, 25);

  // Cross-month TDS scoping: explicit taxPeriod '2026-01' paid in '2026-02' must ONLY count in '2026-01'
  const crossMonthTds: TdsBookingRecord = {
    ...rec1,
    id: 'tds-cross',
    taxPeriod: '2026-01',
    paymentDate: '2026-02-02',
    tdsDeducted: 500_000,
    amountDeposited: 500_000,
  };
  assert.equal(computeTdsPeriodSummary([crossMonthTds], '2026-01').recordCount, 1);
  assert.equal(computeTdsPeriodSummary([crossMonthTds], '2026-02').recordCount, 0);
});
