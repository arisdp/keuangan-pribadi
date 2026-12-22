import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_COA_LIST, mergeMissingDefaultCoas } from '../coaUtils';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  mergeMasterReferenceCatalog,
} from './masterReferenceCatalog';
import { Account, Debt, Transaction } from '../types';
import {
  calculateAccountGLBalance,
  calculateBalanceSheet,
  calculateCashFlowStatement,
  calculateIncomeStatementSummary,
  classifyTransaction,
  getTransactionAccountDelta,
  normalizeDebtPaymentBreakdown,
} from './accountingEngine';
import {
  areJournalLinesBalanced,
  buildJournalLedger,
  buildTransactionJournal,
  calculateCoaLedgerBalances,
  computeAdjustmentAccrualWindow,
  reconcileCreditAccountBalances,
  TRANSFER_CLEARING_CODE,
} from './accountingLedger';
import { reviewAccountingHistory } from './accountingHistoryReview';
import {
  analyzeMonthlyCashflowForDebtAllocation,
  buildActiveLoansBalanceTimeline,
  buildDebtCategoryComposition,
  categorizeActiveDebtsByEffectiveInterest,
  computeEffectiveAprForDebt,
  simulateKprInterestRateWhatIf,
} from './debtStrategyAnalytics';
import {
  calculateLoanFromProviderRule,
  getLoanProviderPreset,
  toLoanProviderPresets,
} from './loanProviderPresets';
import {
  buildBalanceSheetLiabilityGroups,
  filterLiabilityRowsByStatus,
} from './balanceSheetLiabilities';

const bank: Account = {
  id: 'bank-1',
  name: 'Bank',
  type: 'bank',
  startingBalance: 0,
  currentBalance: 0,
  coaCode: '1200',
};

const transaction = (overrides: Partial<Transaction>): Transaction => ({
  id: 'tx-1',
  date: '2025-01-01',
  accountId: bank.id,
  type: 'expense',
  category: 'Belanja',
  description: 'Test',
  amount: 100,
  ...overrides,
});

test('posts ordinary income and expenses as balanced two-line journal entries with category-specific COA mapping', () => {
  const expense = buildTransactionJournal(transaction({ category: 'Belanja' }), [bank]);
  assert.equal(expense.entries.length, 1);
  assert.equal(expense.lines.length, 2);
  assert.deepEqual(expense.lines.map((line) => [line.coaCode, line.debit, line.credit]), [
    ['5200', 100, 0],
    ['1200', 0, 100],
  ]);
  assert.equal(areJournalLinesBalanced(expense.lines), true);

  const fallbackExpense = buildTransactionJournal(transaction({ category: 'Keperluan Khusus Lainnya' }), [bank]);
  assert.deepEqual(fallbackExpense.lines.map((line) => [line.coaCode, line.debit, line.credit]), [
    ['5900', 100, 0],
    ['1200', 0, 100],
  ]);

  const salaryIncome = buildTransactionJournal(transaction({ type: 'income', category: 'Gaji Bulanan' }), [bank]);
  assert.deepEqual(salaryIncome.lines.map((line) => [line.coaCode, line.debit, line.credit]), [
    ['1200', 100, 0],
    ['4100', 0, 100],
  ]);

  const fallbackIncome = buildTransactionJournal(transaction({ type: 'income', category: 'Hadiah' }), [bank]);
  assert.deepEqual(fallbackIncome.lines.map((line) => [line.coaCode, line.debit, line.credit]), [
    ['1200', 100, 0],
    ['4400', 0, 100],
  ]);
});

test('posts a loan disbursement to cash or directly to the selected asset or expense account', () => {
  const cashLoan = buildTransactionJournal(transaction({
    linkedDebtAction: 'create',
    category: 'Pinjaman Baru',
    debtDisbursementMode: 'cash',
  }), [bank]);
  assert.deepEqual(cashLoan.lines.map((line) => line.coaCode), ['1200', '2300']);
  assert.equal(getTransactionAccountDelta(transaction({
    type: 'income',
    linkedDebtAction: 'create',
    debtDisbursementMode: 'cash',
  })), 100);

  const directAssetLoan = buildTransactionJournal(transaction({
    linkedDebtAction: 'create',
    category: 'Pinjaman Baru',
    debtDisbursementMode: 'direct_asset',
    debtDisbursementCoaCode: '1610',
  }), [bank]);
  assert.deepEqual(directAssetLoan.lines.map((line) => line.coaCode), ['1610', '2300']);

  const directExpenseLoan = buildTransactionJournal(transaction({
    linkedDebtAction: 'create',
    category: 'Pinjaman Baru',
    debtDisbursementMode: 'direct_expense',
    debtDisbursementCoaCode: '5900',
  }), [bank]);
  assert.deepEqual(directExpenseLoan.lines.map((line) => line.coaCode), ['5900', '2300']);
  assert.equal(getTransactionAccountDelta(transaction({
    linkedDebtAction: 'create',
    debtDisbursementMode: 'direct_expense',
  })), 0);

  const directExpense = transaction({
    linkedDebtAction: 'create',
    category: 'Pinjaman Baru',
    debtDisbursementMode: 'direct_expense',
  });
  assert.equal(calculateIncomeStatementSummary([directExpense]).operatingExpense, 100);
  assert.equal(calculateCashFlowStatement([directExpense], [bank]).netCashChange, 0);

  const directAsset = transaction({
    linkedDebtAction: 'create',
    category: 'Pinjaman Baru',
    debtDisbursementMode: 'direct_asset',
    debtDisbursementCoaCode: '1610',
  });
  assert.equal(calculateIncomeStatementSummary([directAsset]).debtProceedsIn, 0);
  assert.equal(calculateCashFlowStatement([directAsset], [bank]).netCashChange, 0);

  const mappedKpr = buildTransactionJournal(transaction({
    linkedDebtAction: 'create',
    category: 'KPR / Properti',
    coaCreditCode: '2390',
  }), [bank]);
  assert.deepEqual(mappedKpr.lines.map((line) => line.coaCode), ['1200', '2390']);
});

test('posts opening credit-card debt separately from its available limit', () => {
  const creditAccount: Account = {
    id: 'card-1',
    name: 'Card',
    type: 'credit-card',
    startingBalance: 50000,
    currentBalance: 35000,
    initialDebt: 15000,
    usedLimit: 15000,
    openingDate: '2025-01-01',
    openingBalanceEntryId: 'opening-card-1',
    coaCode: '2100',
  };
  const ledger = buildJournalLedger([], [creditAccount]);
  assert.equal(ledger.entries[0].date, '2025-01-01');
  assert.deepEqual(ledger.lines.map((line) => [line.coaCode, line.debit, line.credit]), [
    ['3100', 15000, 0],
    ['2100', 0, 15000],
  ]);
});

test('allocates the full installment amount between principal and interest', () => {
  const installment = transaction({
    amount: 1000,
    linkedDebtAction: 'pay',
    linkedKprBreakdown: {
      principalPart: 600,
      interestPart: 300,
      principalCoaCode: '2310',
      interestCoaCode: '5810',
    },
  });
  const journal = buildTransactionJournal(installment, [bank]);
  assert.deepEqual(normalizeDebtPaymentBreakdown(1000, installment.linkedKprBreakdown), {
    principalPart: 700,
    interestPart: 300,
  });
  assert.equal(areJournalLinesBalanced(journal.lines), true);
  assert.equal(journal.lines.reduce((sum, line) => sum + line.credit, 0), 1000);
  assert.equal(calculateIncomeStatementSummary([installment]).debtPrincipalPayments, 700);
  assert.equal(calculateIncomeStatementSummary([installment]).kprInterestExpense, 300);
});

test('records investment disposal at cost and recognizes realized gain or loss', () => {
  const gain = buildTransactionJournal(transaction({
    type: 'income',
    amount: 1200,
    linkedInvestmentAction: 'sell',
    investmentCostBasis: 1000,
  }), [bank]);
  assert.deepEqual(gain.lines.map((line) => [line.coaCode, line.debit, line.credit]), [
    ['1200', 1200, 0],
    ['1500', 0, 1000],
    ['4320', 0, 200],
  ]);
  assert.equal(areJournalLinesBalanced(gain.lines), true);
  assert.equal(calculateIncomeStatementSummary([transaction({
    type: 'income',
    amount: 1200,
    linkedInvestmentAction: 'sell',
    investmentCostBasis: 1000,
  })]).investmentDisposalGain, 200);

  const loss = buildTransactionJournal(transaction({
    type: 'income',
    amount: 800,
    linkedInvestmentAction: 'sell',
    investmentCostBasis: 1000,
  }), [bank]);
  assert.deepEqual(loss.lines.map((line) => [line.coaCode, line.debit, line.credit]), [
    ['1200', 800, 0],
    ['1500', 0, 1000],
    ['5970', 200, 0],
  ]);
  assert.equal(areJournalLinesBalanced(loss.lines), true);
  assert.equal(calculateIncomeStatementSummary([transaction({
    type: 'income',
    amount: 800,
    linkedInvestmentAction: 'sell',
    investmentCostBasis: 1000,
  })]).investmentDisposalLoss, 200);
});

test('requires confirmed evidence before posting a reconciliation adjustment', () => {
  const pending = buildTransactionJournal(transaction({
    isAdjustment: true,
    adjustmentType: 'reconciliation',
    coaDebitCode: '1200',
    coaCreditCode: '4400',
  }), [bank]);
  assert.deepEqual(pending, { entries: [], lines: [] });

  const unconfirmed = buildTransactionJournal(transaction({
    isAdjustment: true,
    adjustmentType: 'reconciliation',
    reconciliationEvidenceReference: 'Reviewed statement',
    coaDebitCode: '1200',
    coaCreditCode: '4400',
  }), [bank]);
  assert.deepEqual(unconfirmed, { entries: [], lines: [] });

  const confirmed = buildTransactionJournal(transaction({
    isAdjustment: true,
    adjustmentType: 'reconciliation',
    reconciliationEvidenceReference: 'Reviewed statement',
    reconciliationEvidenceConfirmedAt: '2025-01-02T00:00:00.000Z',
    reconciliationActualBalance: 125,
    coaDebitCode: '1200',
    coaCreditCode: '4400',
  }), [bank]);
  assert.equal(confirmed.entries[0].evidenceReference, 'Reviewed statement');
  assert.equal(confirmed.entries[0].evidenceConfirmedAt, '2025-01-02T00:00:00.000Z');
  assert.equal(confirmed.entries[0].reconciliationActualBalance, 125);
  assert.equal(areJournalLinesBalanced(confirmed.lines), true);

  const reconciliationTransaction = transaction({
    type: 'income',
    isAdjustment: true,
    adjustmentType: 'reconciliation',
    reconciliationEvidenceReference: 'Reviewed statement',
    reconciliationEvidenceConfirmedAt: '2025-01-02T00:00:00.000Z',
  });
  const accountGl = calculateAccountGLBalance(bank, [reconciliationTransaction]);
  assert.equal(accountGl.glCalculatedBalance, 100);
  assert.equal(accountGl.recordedBalance, 0);
  assert.equal(getTransactionAccountDelta(reconciliationTransaction), 0);
  assert.equal(calculateIncomeStatementSummary([reconciliationTransaction]).operatingIncome, 100);
  assert.equal(calculateCashFlowStatement([reconciliationTransaction], [bank]).netCashChange, 0);
});

test('calculates balances using each COA normal balance and checks total debit against credit', () => {
  const lines = [
    { id: '1', journalEntryId: 'e1', lineNumber: 1 as const, coaCode: '1200', debit: 250, credit: 0 },
    { id: '2', journalEntryId: 'e1', lineNumber: 2 as const, coaCode: '2300', debit: 0, credit: 250 },
  ];
  const balances = calculateCoaLedgerBalances(lines, DEFAULT_COA_LIST);
  assert.equal(balances.find((balance) => balance.coaCode === '1200')?.balance, 250);
  assert.equal(balances.find((balance) => balance.coaCode === '2300')?.balance, 250);
  assert.equal(areJournalLinesBalanced(lines), true);
});

test('checks journal balance independently for each entry', () => {
  const globallyBalancedButInvalid = [
    { id: '1', journalEntryId: 'e1', lineNumber: 1, coaCode: '1200', debit: 100, credit: 0 },
    { id: '2', journalEntryId: 'e1', lineNumber: 2, coaCode: '4400', debit: 0, credit: 90 },
    { id: '3', journalEntryId: 'e2', lineNumber: 1, coaCode: '1200', debit: 90, credit: 0 },
    { id: '4', journalEntryId: 'e2', lineNumber: 2, coaCode: '4400', debit: 0, credit: 100 },
  ];
  assert.equal(areJournalLinesBalanced(globallyBalancedButInvalid), false);
});

test('does not claim aggregate balance is verified without journal lines', () => {
  const summary = calculateBalanceSheet([], [], [], []);
  assert.equal(summary.isBalanced, null);
});

test('flags old investment sales without cost basis and only reconciles debt with complete history', () => {
  const review = reviewAccountingHistory(
    [
      transaction({
        id: 'legacy-sale',
        linkedInvestmentId: 'inv-1',
        linkedInvestmentAction: 'sell',
        type: 'income',
        amount: 150,
      }),
      transaction({
        id: 'loan-open',
        linkedDebtId: 'debt-1',
        linkedDebtAction: 'create',
        amount: 1000,
      }),
      transaction({
        id: 'loan-payment',
        linkedDebtId: 'debt-1',
        linkedDebtAction: 'pay',
        amount: 300,
      }),
      transaction({
        id: 'loan-open-2',
        linkedDebtId: 'debt-2',
        linkedDebtAction: 'create',
        amount: 1000,
      }),
      transaction({
        id: 'loan-payment-2',
        linkedDebtId: 'debt-2',
        linkedDebtAction: 'pay',
        amount: 300,
        linkedKprBreakdown: { principalPart: 200, interestPart: 100 },
      }),
    ],
    [
      { id: 'debt-1', name: 'Tanpa bunga', balance: 700, interestRate: 0, minPayment: 0, purpose: 'consumptive', category: 'Pinjaman' },
      { id: 'debt-2', name: 'Berbunga', balance: 800, interestRate: 12, minPayment: 0, purpose: 'consumptive', category: 'Pinjaman' },
      { id: 'debt-3', name: 'Tanpa transaksi pembukaan', balance: 500, interestRate: 0, minPayment: 0, purpose: 'consumptive', category: 'Pinjaman' },
    ]
  );
  assert.deepEqual(review.legacyInvestmentSales.map((sale) => sale.transactionId), ['legacy-sale']);
  assert.deepEqual(review.debtBalances.map(({ status, expectedBalance }) => [status, expectedBalance]), [
    ['matches_history', 700],
    ['matches_history', 800],
    ['unverifiable', null],
  ]);
});

test('marks interest-bearing debt history unverifiable when payment split is missing', () => {
  const review = reviewAccountingHistory(
    [
      transaction({ linkedDebtId: 'debt-1', linkedDebtAction: 'create', amount: 1000 }),
      transaction({ linkedDebtId: 'debt-1', linkedDebtAction: 'pay', amount: 300 }),
    ],
    [{ id: 'debt-1', name: 'Pinjaman', balance: 700, interestRate: 10, minPayment: 0, purpose: 'consumptive', category: 'Pinjaman' }]
  );
  assert.equal(review.debtBalances[0].status, 'unverifiable');
});

test('syncs unlinked KPR and personal loan debts into journal ledger and balance sheet totals', () => {
  const kprDebt: Debt = {
    id: 'kpr-1',
    name: 'KPR Rumah Utama',
    balance: 450_000_000,
    interestRate: 8.5,
    minPayment: 4_500_000,
    purpose: 'productive',
    category: 'KPR / Properti',
    startDate: '2025-01-01',
    propertyPrice: 550_000_000,
    downPayment: 100_000_000,
  };
  const bankLoan: Debt = {
    id: 'loan-2',
    name: 'KTA Bank Mandiri',
    balance: 25_000_000,
    interestRate: 12,
    minPayment: 1_500_000,
    purpose: 'consumptive',
    category: 'Pinjaman Bank',
    startDate: '2025-01-10',
  };
  const paidOffLoan: Debt = {
    id: 'loan-3',
    name: 'Pinjaman Lama Lunas',
    balance: 0,
    interestRate: 0,
    minPayment: 0,
    purpose: 'consumptive',
    category: 'Pinjaman Personal',
  };

  const bankWithOpening: Account = {
    ...bank,
    startingBalance: 100_000_000,
    currentBalance: 94_000_000,
    openingDate: '2025-01-01',
  };

  const kprPayment = transaction({
    id: 'tx-kpr-pay-1',
    date: '2025-02-01',
    accountId: bankWithOpening.id,
    type: 'expense',
    category: 'Cicilan KPR',
    description: 'Angsuran KPR bulan 1',
    amount: 6_000_000,
    linkedDebtId: kprDebt.id,
    linkedDebtAction: 'pay',
    linkedKprBreakdown: {
      principalPart: 2_000_000,
      interestPart: 4_000_000,
      principalCoaCode: '2310',
      interestCoaCode: '5810',
    },
  });

  const ledger = buildJournalLedger(
    [kprPayment],
    [bankWithOpening],
    DEFAULT_COA_LIST,
    [kprDebt, bankLoan, paidOffLoan]
  );

  assert.equal(areJournalLinesBalanced(ledger.lines), true);

  const coaBalances = calculateCoaLedgerBalances(ledger.lines, DEFAULT_COA_LIST);
  assert.equal(coaBalances.find((b) => b.coaCode === '2310')?.balance, 450_000_000);
  assert.equal(coaBalances.find((b) => b.coaCode === '2300')?.balance, 25_000_000);

  const summary = calculateBalanceSheet(
    [bankWithOpening],
    [],
    [],
    [kprDebt, bankLoan, paidOffLoan],
    [],
    [kprPayment]
  );
  assert.equal(summary.activeDebtsBalance, 475_000_000);
  assert.equal(summary.totalLiabilities, 475_000_000);
  assert.equal(summary.isBalanced, true);
});

test('categorizes active debts by effective interest rate including flat KPR conversion and tiered KPR', () => {
  const flatLoan: Debt = {
    id: 'flat-1',
    name: 'KPR Subsidi Flat',
    balance: 100_000_000,
    interestRate: 7,
    minPayment: 2_500_000,
    purpose: 'productive',
    category: 'KPR / Properti',
    kprScheme: 'flat',
    tenorMonths: 120,
  };
  const tieredKpr: Debt = {
    id: 'tiered-1',
    name: 'KPR Komersial Tiered',
    balance: 300_000_000,
    interestRate: 5,
    minPayment: 3_500_000,
    purpose: 'productive',
    category: 'KPR / Properti',
    kprScheme: 'tiered',
    fixedRate: 5,
    fixedYears: 3,
    floatingRate: 12,
    tenorMonths: 180,
  };
  const creditCard: Debt = {
    id: 'cc-1',
    name: 'Kartu Kredit Utama',
    balance: 12_000_000,
    interestRate: 21,
    minPayment: 1_200_000,
    purpose: 'consumptive',
    category: 'Kartu Kredit',
  };
  const paidOff: Debt = {
    id: 'paid-1',
    name: 'Pinjaman Lunas',
    balance: 0,
    interestRate: 30,
    minPayment: 0,
    purpose: 'consumptive',
    category: 'PayLater',
  };

  const flatEff = computeEffectiveAprForDebt(flatLoan);
  // True actuarial IRR for 7% flat over 120 months is ~11.67% (vs rough 2n/(n+1)=13.88%)
  assert.ok(flatEff.effectiveApr > 11.4 && flatEff.effectiveApr < 12.0);

  const summary = categorizeActiveDebtsByEffectiveInterest([
    flatLoan,
    tieredKpr,
    creditCard,
    paidOff,
  ]);
  assert.equal(summary.assessments.length, 3);
  assert.equal(summary.highestEffectiveDebt?.id, 'cc-1');
  assert.equal(summary.assessments[0].interestTier, 'high');
  assert.equal(summary.assessments[1].id, 'flat-1');
  assert.equal(summary.assessments[1].interestTier, 'medium');
  assert.equal(summary.assessments[2].id, 'tiered-1');
  assert.equal(summary.highCount, 1);
  assert.equal(summary.mediumCount, 2);
  assert.equal(summary.lowCount, 0);
});

test('builds combined historical and projected declining balance timeline for active loans', () => {
  const now = new Date();
  const prevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 15);
  const prevDateStr = `${prevMonth.getFullYear()}-${String(prevMonth.getMonth() + 1).padStart(2, '0')}-15`;
  const curDateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-05`;

  const activeLoan: Debt = {
    id: 'loan-trend-1',
    name: 'KTA Aktif',
    balance: 10_000_000,
    interestRate: 12,
    minPayment: 2_000_000,
    purpose: 'consumptive',
    category: 'Pinjaman Bank',
    startDate: prevDateStr,
  };

  const txs: Transaction[] = [
    transaction({
      id: 'tx-pay-cur',
      date: curDateStr,
      type: 'expense',
      amount: 2_000_000,
      linkedDebtId: 'loan-trend-1',
      linkedDebtAction: 'pay',
      linkedKprBreakdown: {
        principalPart: 1_900_000,
        interestPart: 100_000,
      },
    }),
  ];

  const timeline = buildActiveLoansBalanceTimeline({
    activeDebts: [activeLoan],
    transactions: txs,
    horizonMode: 'payoff',
    scenario: 'whatif',
    extraMonthly: 1_000_000,
    strategy: 'avalanche',
  });

  assert.equal(timeline.series.length, 1);
  assert.equal(timeline.hasHistoricalTransactions, true);
  assert.ok(timeline.points.some((p) => p.phase === 'history'));
  assert.ok(timeline.points.some((p) => p.phase === 'current'));
  assert.ok(timeline.points.some((p) => p.phase === 'projection'));

  const key = timeline.series[0].key;
  const histPoint = timeline.points.find((p) => p.phase === 'history');
  const curPoint = timeline.points.find((p) => p.phase === 'current');
  const lastPoint = timeline.points[timeline.points.length - 1];

  assert.equal(Number(histPoint?.[key]), 11_900_000);
  assert.equal(Number(curPoint?.[key]), 10_000_000);
  assert.equal(Number(lastPoint?.[key]), 0);
});

test('aggregates combined loans, credit cards, and paylater balances into normalized category pie slices', () => {
  const debtsList: Debt[] = [
    {
      id: 'kpr-a',
      name: 'KPR Rumah',
      balance: 300_000_000,
      interestRate: 8.5,
      minPayment: 3_200_000,
      purpose: 'productive',
      category: 'KPR / Properti',
    },
    {
      id: 'cc-a',
      name: 'Kartu Kredit BCA',
      balance: 15_000_000,
      interestRate: 21,
      minPayment: 1_500_000,
      purpose: 'consumptive',
      category: 'Kartu Kredit',
    },
    {
      id: 'cc-b',
      name: 'Kartu Kredit Mandiri',
      balance: 5_000_000,
      interestRate: 21,
      minPayment: 500_000,
      purpose: 'consumptive',
      category: 'Kartu Kredit',
    },
    {
      id: 'pl-a',
      name: 'Shopee PayLater',
      balance: 10_000_000,
      interestRate: 24,
      minPayment: 1_000_000,
      purpose: 'consumptive',
      category: 'PayLater / Fintech',
    },
    {
      id: 'kta-a',
      name: 'KTA Bank',
      balance: 70_000_000,
      interestRate: 12,
      minPayment: 2_500_000,
      purpose: 'consumptive',
      category: 'Pinjaman Bank / KTA',
    },
    {
      id: 'lunas-a',
      name: 'Pinjaman Lunas',
      balance: 0,
      interestRate: 15,
      minPayment: 0,
      purpose: 'consumptive',
      category: 'Pinjaman Bank / KTA',
    },
  ];

  const comp = buildDebtCategoryComposition(debtsList);
  assert.equal(comp.totalBalance, 400_000_000);
  assert.equal(comp.totalCount, 5);
  assert.equal(comp.slices.length, 4);
  assert.equal(comp.slices[0].category, 'KPR / Properti');
  assert.equal(comp.slices[0].percentage, 75);
  assert.equal(comp.slices[1].category, 'Pinjaman Bank / KTA');
  assert.equal(comp.slices[1].percentage, 17.5);
  assert.equal(comp.slices[2].category, 'Kartu Kredit');
  assert.equal(comp.slices[2].count, 2);
  assert.equal(comp.slices[2].percentage, 5);
  assert.equal(comp.slices[3].category, 'PayLater');
  assert.equal(comp.slices[3].percentage, 2.5);
});

test('simulates KPR interest rate hikes, rate cuts, fixed-tenor mode, and negative amortization accurately', () => {
  const rateHikeFixedPay = simulateKprInterestRateWhatIf({
    principal: 400_000_000,
    baselineAnnualRate: 8,
    baselineTenorMonths: 180,
    newAnnualRate: 10,
    lockMode: 'fixed-payment',
  });
  assert.equal(rateHikeFixedPay.isNegativeAmortization, false);
  assert.ok(rateHikeFixedPay.simulatedMonths > rateHikeFixedPay.baselineMonths);
  assert.ok(rateHikeFixedPay.interestDelta > 0);
  assert.equal(rateHikeFixedPay.monthlyPaymentDelta, 0);

  const rateCutFixedPay = simulateKprInterestRateWhatIf({
    principal: 400_000_000,
    baselineAnnualRate: 10,
    baselineTenorMonths: 180,
    newAnnualRate: 7.5,
    lockMode: 'fixed-payment',
  });
  assert.equal(rateCutFixedPay.isNegativeAmortization, false);
  assert.ok(rateCutFixedPay.simulatedMonths < rateCutFixedPay.baselineMonths);
  assert.ok(rateCutFixedPay.interestDelta < 0);

  const negAmort = simulateKprInterestRateWhatIf({
    principal: 400_000_000,
    baselineAnnualRate: 6,
    baselineTenorMonths: 180,
    newAnnualRate: 15,
    lockMode: 'fixed-payment',
  });
  assert.equal(negAmort.isNegativeAmortization, true);
  assert.ok(negAmort.minViableMonthlyPayment > negAmort.baselineMonthlyPayment);

  const rateHikeFixedTenor = simulateKprInterestRateWhatIf({
    principal: 400_000_000,
    baselineAnnualRate: 8,
    baselineTenorMonths: 180,
    newAnnualRate: 11,
    lockMode: 'fixed-tenor',
  });
  assert.equal(rateHikeFixedTenor.simulatedMonths, rateHikeFixedTenor.baselineMonths);
  assert.ok(rateHikeFixedTenor.monthlyPaymentDelta > 0);
  assert.ok(rateHikeFixedTenor.interestDelta > 0);
});

test('separates Balance Sheet liabilities into Credit Cards, PayLater, and Bank/KPR groups with available limits and global status filtering', () => {
  const ccActive: Account = {
    id: 'cc-1',
    name: 'BCA Card Platinum',
    type: 'credit-card',
    startingBalance: 20_000_000,
    creditLimit: 20_000_000,
    currentBalance: 14_000_000,
    usedLimit: 6_000_000,
    coaCode: '2100',
  };
  const ccPaid: Account = {
    id: 'cc-2',
    name: 'Mandiri Signature',
    type: 'credit-card',
    startingBalance: 15_000_000,
    creditLimit: 15_000_000,
    currentBalance: 15_000_000,
    usedLimit: 0,
    coaCode: '2100',
  };
  const plActive: Account = {
    id: 'pl-1',
    name: 'GoPayLater',
    type: 'paylater',
    startingBalance: 5_000_000,
    creditLimit: 5_000_000,
    currentBalance: 3_500_000,
    usedLimit: 1_500_000,
    coaCode: '2200',
  };
  const kprActive: Debt = {
    id: 'kpr-1',
    name: 'KPR Rumah',
    balance: 350_000_000,
    interestRate: 8.5,
    minPayment: 3_500_000,
    purpose: 'productive',
    category: 'KPR / Properti',
    propertyPrice: 500_000_000,
    downPayment: 100_000_000,
  };
  const bankPaid: Debt = {
    id: 'loan-paid',
    name: 'KTA Selesai',
    balance: 0,
    interestRate: 12,
    minPayment: 0,
    purpose: 'consumptive',
    category: 'Pinjaman Bank / KTA',
  };

  const structured = buildBalanceSheetLiabilityGroups({
    accounts: [bank, ccActive, ccPaid, plActive],
    debts: [kprActive, bankPaid],
    transactions: [
      transaction({ id: 't-cc', accountId: 'cc-1', amount: 1_000_000 }),
      transaction({ id: 't-pl', accountId: 'pl-1', amount: 500_000 }),
    ],
    ledgerCreditBillsTotal: 7_500_000,
    ledgerActiveLoansTotal: 350_000_000,
  });

  assert.equal(structured.creditCards.rows.length, 2);
  assert.equal(structured.creditCards.activeCount, 1);
  assert.equal(structured.creditCards.paidCount, 1);
  assert.equal(structured.creditCards.rows[0].remainingAmount, 6_000_000);
  assert.equal(structured.creditCards.rows[0].availableLimit, 14_000_000);
  assert.equal(structured.creditCards.rows[0].status, 'active');
  assert.equal(structured.creditCards.rows[1].availableLimit, 15_000_000);
  assert.equal(structured.creditCards.rows[1].status, 'paid');

  assert.equal(structured.paylaters.rows.length, 1);
  assert.equal(structured.paylaters.rows[0].remainingAmount, 1_500_000);
  assert.equal(structured.paylaters.rows[0].availableLimit, 3_500_000);

  assert.equal(structured.bankLoans.rows.length, 2);
  assert.equal(structured.bankLoans.rows[0].originalPlafon, 400_000_000);
  assert.equal(structured.bankLoans.rows[0].status, 'active');
  assert.equal(structured.bankLoans.rows[1].status, 'paid');

  assert.equal(structured.totalCount, 5);
  assert.equal(structured.totalActiveCount, 3);
  assert.equal(structured.totalPaidCount, 2);
  assert.equal(structured.creditJournalDelta, 0);
  assert.equal(structured.loanJournalDelta, 0);

  assert.equal(filterLiabilityRowsByStatus(structured.creditCards.rows, 'active').length, 1);
  assert.equal(filterLiabilityRowsByStatus(structured.creditCards.rows, 'paid').length, 1);
  assert.equal(filterLiabilityRowsByStatus(structured.bankLoans.rows, 'paid').length, 1);
});

test('Loan provider preset engine calculates SPinjam, SPayLater, GoPay Pinjam, Kredivo, and KTA Bank accurately', () => {
  // 1. SPinjam: Rp 3.000.000, 6x, 1.95%/bln flat, 1% admin deduct_disbursement
  const spinjamPreset = getLoanProviderPreset('spinjam');
  const spinjamRule = spinjamPreset.getRuleForTenor(6);
  const spinjam = calculateLoanFromProviderRule({
    providerId: 'spinjam',
    principal: 3_000_000,
    tenorMonths: 6,
    ...spinjamRule,
  });
  assert.equal(spinjam.adminFeeAmount, 30_000);
  assert.equal(spinjam.netDisbursedAmount, 2_970_000);
  assert.equal(spinjam.totalInterest, 351_000);
  assert.equal(spinjam.totalObligation, 3_351_000);
  assert.equal(spinjam.monthlyInstallment, 558_500);
  assert.ok(spinjam.effectiveApr > 35 && spinjam.effectiveApr < 45);

  // 2. SPayLater 1x (0% interest, 1% handling fee added to bill) vs 6x (2.95%/bln)
  const spaylaterPreset = getLoanProviderPreset('spaylater');
  const spay1x = calculateLoanFromProviderRule({
    providerId: 'spaylater',
    principal: 1_000_000,
    tenorMonths: 1,
    ...spaylaterPreset.getRuleForTenor(1),
  });
  assert.equal(spay1x.totalInterest, 0);
  assert.equal(spay1x.adminFeeAmount, 10_000);
  assert.equal(spay1x.totalObligation, 1_010_000);
  assert.equal(spay1x.monthlyInstallment, 1_010_000);

  const spay6x = calculateLoanFromProviderRule({
    providerId: 'spaylater',
    principal: 1_000_000,
    tenorMonths: 6,
    ...spaylaterPreset.getRuleForTenor(6),
  });
  assert.equal(spay6x.totalInterest, 177_000);
  assert.equal(spay6x.totalObligation, 1_187_000);
  assert.equal(spay6x.monthlyInstallment, Math.ceil(1_187_000 / 6));

  // 3. Kredivo 1x (0% + 1% add_to_bill) vs 6x (2.6%/bln + 3% deduct_disbursement)
  const kredivoPreset = getLoanProviderPreset('kredivo');
  const kredivo1x = calculateLoanFromProviderRule({
    providerId: 'kredivo',
    principal: 2_000_000,
    tenorMonths: 1,
    ...kredivoPreset.getRuleForTenor(1),
  });
  assert.equal(kredivo1x.totalObligation, 2_020_000);
  assert.equal(kredivo1x.netDisbursedAmount, 2_000_000);

  const kredivo6x = calculateLoanFromProviderRule({
    providerId: 'kredivo',
    principal: 2_000_000,
    tenorMonths: 6,
    ...kredivoPreset.getRuleForTenor(6),
  });
  assert.equal(kredivo6x.adminFeeAmount, 60_000);
  assert.equal(kredivo6x.netDisbursedAmount, 1_940_000);
  assert.equal(kredivo6x.totalObligation, 2_312_000);

  // 4. KTA Bank 12x (1%/bln + 1.5% deduct_disbursement)
  const ktaPreset = getLoanProviderPreset('kta-bank');
  const kta12 = calculateLoanFromProviderRule({
    providerId: 'kta-bank',
    principal: 10_000_000,
    tenorMonths: 12,
    ...ktaPreset.getRuleForTenor(12),
  });
  assert.equal(kta12.adminFeeAmount, 150_000);
  assert.equal(kta12.netDisbursedAmount, 9_850_000);
  assert.equal(kta12.totalInterest, 1_200_000);
  assert.equal(kta12.totalObligation, 11_200_000);

  // 5. SPinjam real annuity (2-decimal effective rate): Rp 1.200.000, 6x, 3.95%/bln -> Rp 247.419/bln
  const spinjamReal = calculateLoanFromProviderRule({
    providerId: 'spinjam',
    principal: 1_200_000,
    tenorMonths: 6,
    monthlyFlatRatePct: 3.95,
    adminFeePct: 1.0,
    adminFeeMode: 'deduct_disbursement',
    calculationMethod: 'effective_annuity_2dec',
  });
  assert.equal(spinjamReal.effectiveMonthlyRatePct, 6.44);
  assert.equal(spinjamReal.monthlyInstallment, 247_419);
  assert.equal(spinjamReal.totalObligation, 1_484_514);
  assert.equal(spinjamReal.totalInterest, 284_514);
  assert.equal(spinjamReal.netDisbursedAmount, 1_188_000);
  assert.equal(spinjamReal.isInstallmentOverridden, false);
  assert.ok(spinjamReal.effectiveApr > 77 && spinjamReal.effectiveApr < 85);

  // 6. Optional actual installment override reconciles exact total obligation & IRR APR
  const spinjamOverride = calculateLoanFromProviderRule({
    providerId: 'spinjam',
    principal: 1_200_000,
    tenorMonths: 6,
    monthlyFlatRatePct: 3.95,
    adminFeePct: 1.0,
    adminFeeMode: 'deduct_disbursement',
    overrideMonthlyInstallment: 247_500,
  });
  assert.equal(spinjamOverride.isInstallmentOverridden, true);
  assert.equal(spinjamOverride.monthlyInstallment, 247_500);
  assert.equal(spinjamOverride.totalObligation, 1_485_000);
  assert.equal(spinjamOverride.totalInterest, 285_000);
  assert.ok(spinjamOverride.effectiveApr > spinjamReal.effectiveApr);
});

test('Monthly cash flow analyzer reserves adaptive safety buffer and allocates extra funds to highest-interest debt', () => {
  const sampleTxs: Transaction[] = [
    transaction({ id: 'inc-1', date: '2026-09-01', type: 'income', category: 'Gaji', amount: 15_000_000 }),
    transaction({ id: 'exp-1', date: '2026-09-05', type: 'expense', category: 'Makanan & Minuman', amount: 4_500_000 }),
    transaction({ id: 'exp-2', date: '2026-09-10', type: 'expense', category: 'Transportasi', amount: 1_500_000 }),
    transaction({
      id: 'pay-debt-1',
      date: '2026-09-12',
      type: 'expense',
      category: 'Bayar Hutang',
      amount: 2_000_000,
      linkedDebtId: 'd-high',
      linkedDebtAction: 'pay',
    }),
    transaction({ id: 'inc-2', date: '2026-10-01', type: 'income', category: 'Gaji', amount: 15_000_000 }),
    transaction({ id: 'exp-3', date: '2026-10-05', type: 'expense', category: 'Makanan & Minuman', amount: 5_000_000 }),
    transaction({ id: 'exp-4', date: '2026-10-10', type: 'expense', category: 'Transportasi', amount: 1_000_000 }),
  ];

  const activeDebts: Debt[] = [
    {
      id: 'd-high',
      name: 'SPinjam Shopee',
      balance: 12_000_000,
      interestRate: 36,
      minPayment: 1_200_000,
      purpose: 'consumptive',
      category: 'PayLater / Fintech',
      loanProviderId: 'spinjam',
      monthlyFlatRatePct: 1.95,
      tenorMonths: 12,
    },
    {
      id: 'd-low',
      name: 'KPR Rumah',
      balance: 120_000_000,
      interestRate: 8.5,
      minPayment: 1_800_000,
      purpose: 'productive',
      category: 'KPR / Properti',
    },
  ];

  // Emergency fund adequate -> smaller buffer
  const adequateRes = analyzeMonthlyCashflowForDebtAllocation({
    transactions: sampleTxs,
    activeDebts,
    emergencyConfig: { jobStability: 'high', dependents: 0, monthlyExpense: 6_000_000 },
    emergencyBalance: 25_000_000,
  });

  // Operating expense excludes linkedDebtAction='pay', so avg operating expense = 6_000_000
  assert.equal(adequateRes.monthsAnalyzed, 2);
  assert.equal(adequateRes.avgMonthlyIncome, 15_000_000);
  assert.equal(adequateRes.avgMonthlyOperatingExpense, 6_000_000);
  assert.equal(adequateRes.totalMinDebtPayment, 3_000_000);
  assert.equal(adequateRes.rawMonthlySurplus, 6_000_000);
  assert.equal(adequateRes.cashflowStatus, 'surplus');
  assert.equal(adequateRes.highestInterestDebt?.id, 'd-high');
  assert.ok(adequateRes.safetyBufferAmount >= 600_000);
  assert.ok(
    adequateRes.posturePlans.conservative.recommendedExtraMonthly <
      adequateRes.posturePlans.balanced.recommendedExtraMonthly
  );
  assert.ok(
    adequateRes.posturePlans.balanced.recommendedExtraMonthly <
      adequateRes.posturePlans.aggressive.recommendedExtraMonthly
  );
  assert.ok(adequateRes.posturePlans.balanced.monthsSaved > 0);
  assert.ok(adequateRes.posturePlans.balanced.interestSaved > 0);

  // Underfunded emergency fund -> larger safety buffer than adequate case
  const underfundedRes = analyzeMonthlyCashflowForDebtAllocation({
    transactions: sampleTxs,
    activeDebts,
    emergencyConfig: { jobStability: 'medium', dependents: 1, monthlyExpense: 6_000_000 },
    emergencyBalance: 5_000_000,
  });
  assert.equal(underfundedRes.isEmergencyFundAdequate, false);
  assert.ok(underfundedRes.safetyBufferAmount > adequateRes.safetyBufferAmount);

  // Deficit cash flow -> extra allocation locked to Rp 0
  const deficitRes = analyzeMonthlyCashflowForDebtAllocation({
    transactions: [
      transaction({ id: 'inc-def', date: '2026-10-01', type: 'income', category: 'Gaji', amount: 4_000_000 }),
      transaction({ id: 'exp-def', date: '2026-10-05', type: 'expense', category: 'Belanja', amount: 3_500_000 }),
    ],
    activeDebts,
  });
  assert.equal(deficitRes.cashflowStatus, 'deficit');
  assert.equal(deficitRes.posturePlans.balanced.recommendedExtraMonthly, 0);
  assert.equal(deficitRes.posturePlans.aggressive.recommendedExtraMonthly, 0);
});

test('internal transfers never inflate 4400/5900 and deduplicate paired linked legs cleanly', () => {
  const ewallet: Account = {
    id: 'ewallet-1',
    name: 'GoPay',
    type: 'e-wallet',
    startingBalance: 0,
    currentBalance: 0,
    coaCode: '1300',
  };

  // 1. Linked paired transfer (from handleTransferFunds)
  const linkedTransferTxs: Transaction[] = [
    transaction({
      id: 'tx-t-out',
      date: '2026-02-10',
      accountId: bank.id,
      linkedAccountId: ewallet.id,
      type: 'expense',
      category: 'Mutasi Keluar',
      description: 'Topup GoPay',
      amount: 1_000_000,
    }),
    transaction({
      id: 'tx-t-in',
      date: '2026-02-10',
      accountId: ewallet.id,
      linkedAccountId: bank.id,
      type: 'income',
      category: 'Mutasi Masuk',
      description: 'Topup GoPay',
      amount: 1_000_000,
    }),
  ];

  const linkedLedger = buildJournalLedger(linkedTransferTxs, [bank, ewallet], DEFAULT_COA_LIST);
  assert.equal(linkedLedger.entries.length, 1);
  assert.equal(areJournalLinesBalanced(linkedLedger.lines), true);
  const linkedBalances = calculateCoaLedgerBalances(linkedLedger.lines, DEFAULT_COA_LIST);
  assert.equal(linkedBalances.find((b) => b.coaCode === '1300')?.balance, 1_000_000);
  assert.equal(linkedBalances.find((b) => b.coaCode === '1200')?.balance, -1_000_000);
  assert.equal(linkedBalances.find((b) => b.coaCode === '4400'), undefined);
  assert.equal(linkedBalances.find((b) => b.coaCode === '5900'), undefined);

  // 2. Legacy unlinked transfer pair -> routes via clearing account 1190 netting to 0
  const legacyTransferTxs: Transaction[] = [
    transaction({
      id: 'tx-leg-out',
      date: '2026-02-12',
      accountId: bank.id,
      type: 'expense',
      category: 'Mutasi Keluar',
      amount: 500_000,
    }),
    transaction({
      id: 'tx-leg-in',
      date: '2026-02-12',
      accountId: ewallet.id,
      type: 'income',
      category: 'Mutasi Masuk',
      amount: 500_000,
    }),
  ];
  const legacyLedger = buildJournalLedger(legacyTransferTxs, [bank, ewallet], DEFAULT_COA_LIST);
  assert.equal(areJournalLinesBalanced(legacyLedger.lines), true);
  const legacyBalances = calculateCoaLedgerBalances(legacyLedger.lines, DEFAULT_COA_LIST);
  assert.equal(legacyBalances.find((b) => b.coaCode === TRANSFER_CLEARING_CODE)?.balance, 0);
  assert.equal(legacyBalances.find((b) => b.coaCode === '1300')?.balance, 500_000);
  assert.equal(legacyBalances.find((b) => b.coaCode === '1200')?.balance, -500_000);
  assert.equal(legacyBalances.find((b) => b.coaCode === '4400'), undefined);
  assert.equal(legacyBalances.find((b) => b.coaCode === '5900'), undefined);
});

test('computeAdjustmentAccrualWindow prevents monthly over-accrual across consecutive closing periods', () => {
  // Month 1: loan started 2026-01-01, closing on 2026-01-31 -> 31 days
  const jan = computeAdjustmentAccrualWindow({
    assetStartDate: '2026-01-01',
    cutoffDate: '2026-01-31',
    periodKey: '2026-01',
    previousPostedDates: [],
  });
  assert.equal(jan.effectiveStartDate, '2026-01-01');
  assert.equal(jan.durationDays, 31);

  // Month 2: closing on 2026-02-28 after Jan 31 was posted -> 28 days (Feb 1..28), NOT 59 days
  const feb = computeAdjustmentAccrualWindow({
    assetStartDate: '2026-01-01',
    cutoffDate: '2026-02-28',
    periodKey: '2026-02',
    previousPostedDates: ['2026-01-31'],
  });
  assert.equal(feb.effectiveStartDate, '2026-02-01');
  assert.equal(feb.durationDays, 28);
  assert.equal(feb.previousAdjustmentDate, '2026-01-31');

  // Asset opened years ago (2024-01-01) with no prior adjustment closing for 2026-11-30 -> current month only (30 days)
  const nov = computeAdjustmentAccrualWindow({
    assetStartDate: '2024-01-01',
    cutoffDate: '2026-11-30',
    periodKey: '2026-11',
    previousPostedDates: [],
  });
  assert.equal(nov.effectiveStartDate, '2026-11-01');
  assert.equal(nov.durationDays, 30);

  // Mid-month opening (2026-11-15) closing 2026-11-30 -> 16 days
  const midMonth = computeAdjustmentAccrualWindow({
    assetStartDate: '2026-11-15',
    cutoffDate: '2026-11-30',
    periodKey: '2026-11',
    previousPostedDates: [],
  });
  assert.equal(midMonth.effectiveStartDate, '2026-11-15');
  assert.equal(midMonth.durationDays, 16);
});

test('reviewAccountingHistory reconciles debt balances cleanly when debt_interest_accrual adjustments exist', () => {
  const txs: Transaction[] = [
    transaction({
      id: 'loan-open',
      date: '2026-01-01',
      linkedDebtId: 'debt-accrual-1',
      linkedDebtAction: 'create',
      debtDisbursementMode: 'cash',
      type: 'income',
      amount: 10_000_000,
    }),
    transaction({
      id: 'loan-accrual-jan',
      date: '2026-01-31',
      accountId: '',
      type: 'expense',
      category: 'Akrual Bunga Utang',
      isAdjustment: true,
      adjustmentType: 'debt_interest_accrual',
      adjustmentPeriodKey: '2026-01',
      linkedDebtId: 'debt-accrual-1',
      coaDebitCode: '5810',
      coaCreditCode: '2390',
      amount: 100_000,
    }),
  ];

  const review = reviewAccountingHistory(txs, [
    {
      id: 'debt-accrual-1',
      name: 'KTA Bank',
      balance: 10_100_000,
      interestRate: 12,
      minPayment: 500_000,
      purpose: 'productive',
      category: 'Pinjaman Bank / KTA',
    },
  ]);

  assert.equal(review.debtBalances[0].status, 'matches_history');
  assert.equal(review.debtBalances[0].expectedPrincipal, 10_000_000);
  assert.equal(review.debtBalances[0].accruedInterest, 100_000);
  assert.equal(review.debtBalances[0].expectedBalance, 10_100_000);
  assert.equal(review.debtBalances[0].variance, 0);
});

test('reconcileCreditAccountBalances tracks sub-ledger liability per card when multiple cards share COA 2100', () => {
  const cardA: Account = {
    id: 'cc-bca',
    name: 'Kartu Kredit BCA',
    type: 'credit-card',
    startingBalance: 20_000_000,
    creditLimit: 20_000_000,
    initialDebt: 1_000_000,
    usedLimit: 1_500_000,
    currentBalance: 18_500_000,
    openingDate: '2026-01-01',
    openingBalanceEntryId: 'opening-cc-bca',
    coaCode: '2100',
  };
  const cardB: Account = {
    id: 'cc-mandiri',
    name: 'Kartu Kredit Mandiri',
    type: 'credit-card',
    startingBalance: 15_000_000,
    creditLimit: 15_000_000,
    initialDebt: 500_000,
    usedLimit: 800_000,
    currentBalance: 14_200_000,
    openingDate: '2026-01-01',
    openingBalanceEntryId: 'opening-cc-mandiri',
    coaCode: '2100',
  };

  const txs: Transaction[] = [
    transaction({ id: 'tx-cc-a-spend', date: '2026-01-05', accountId: cardA.id, type: 'expense', category: 'Makanan', amount: 1_000_000 }),
    transaction({
      id: 'tx-cc-a-pay',
      date: '2026-01-20',
      accountId: bank.id,
      type: 'expense',
      category: 'Pelunasan Kartu Kredit',
      linkedDebtId: `acc-debt-${cardA.id}`,
      linkedDebtAction: 'pay',
      amount: 500_000,
    }),
    transaction({ id: 'tx-cc-b-spend', date: '2026-01-10', accountId: cardB.id, type: 'expense', category: 'Transportasi', amount: 300_000 }),
  ];

  const ledger = buildJournalLedger(txs, [bank, cardA, cardB], DEFAULT_COA_LIST);
  const reconA = reconcileCreditAccountBalances(cardA, ledger.lines, txs);
  const reconB = reconcileCreditAccountBalances(cardB, ledger.lines, txs);

  assert.equal(reconA.ledgerLiability, 1_500_000);
  assert.equal(reconA.usedLimit, 1_500_000);
  assert.equal(reconA.coaControlLiability, 2_300_000);

  assert.equal(reconB.ledgerLiability, 800_000);
  assert.equal(reconB.usedLimit, 800_000);
  assert.equal(reconB.coaControlLiability, 2_300_000);
});

test('maps ordinary categories and savings to specific COA codes in Trial Balance', () => {
  const txs: Transaction[] = [
    transaction({ id: 't-gaji', type: 'income', category: 'Gaji Bulanan', amount: 12_000_000 }),
    transaction({ id: 't-makan', type: 'expense', category: 'Makanan & Minuman', amount: 2_000_000 }),
    transaction({ id: 't-trans', type: 'expense', category: 'Transportasi', amount: 1_000_000 }),
    transaction({ id: 't-sav', type: 'saving', category: 'Tabungan Berjangka', amount: 3_000_000 }),
  ];
  const ledger = buildJournalLedger(txs, [bank], DEFAULT_COA_LIST);
  assert.equal(areJournalLinesBalanced(ledger.lines), true);
  const balances = calculateCoaLedgerBalances(ledger.lines, DEFAULT_COA_LIST);
  assert.equal(balances.find((b) => b.coaCode === '4100')?.balance, 12_000_000);
  assert.equal(balances.find((b) => b.coaCode === '5100')?.balance, 2_000_000);
  assert.equal(balances.find((b) => b.coaCode === '5400')?.balance, 1_000_000);
  assert.equal(balances.find((b) => b.coaCode === '1400')?.balance, 3_000_000);
  assert.equal(balances.find((b) => b.coaCode === '4400'), undefined);
  assert.equal(balances.find((b) => b.coaCode === '5900'), undefined);
});

test('mergeMissingDefaultCoas backfills new system COAs like 1190 without overwriting user custom names', () => {
  const legacyDbCoas = [
    { code: '1100', name: 'Kas Dompet Utama (Custom)', category: 'Asset' as const, normalBalance: 'Debet' as const, description: 'Kas kustom' },
    { code: '1200', name: 'Bank BCA Pribadi', category: 'Asset' as const, normalBalance: 'Debet' as const, description: 'Rekening BCA' },
    { code: '9900', name: 'Akun Khusus Kustom', category: 'Expense' as const, normalBalance: 'Debet' as const, description: 'Beban kustom' },
  ];

  const merged = mergeMissingDefaultCoas(legacyDbCoas);

  assert.equal(merged.find((c) => c.code === '1100')?.name, 'Kas Dompet Utama (Custom)');
  assert.equal(merged.find((c) => c.code === '9900')?.name, 'Akun Khusus Kustom');
  assert.ok(merged.some((c) => c.code === TRANSFER_CLEARING_CODE));
  assert.ok(merged.length >= DEFAULT_COA_LIST.length + 1);
});

test('mergeMasterReferenceCatalog preserves DB custom master items and powers custom loan provider calculations', () => {
  const merged = mergeMasterReferenceCatalog({
    debtCategories: ['Pinjaman Koperasi', 'KPR / Properti'],
    fixedAssetCategories: [{ name: 'Koleksi Jam Tangan', defaultAnnualRatePct: 4 }],
    loanProviderPresets: [
      {
        id: 'koperasi-karyawan',
        label: 'Koperasi Karyawan',
        shortLabel: 'Koperasi',
        defaultName: 'Pinjaman Koperasi',
        defaultCategory: 'Pinjaman Koperasi',
        defaultPurpose: 'productive',
        tenors: [6, 12],
        defaultTenor: 12,
        ruleSummary: 'Bunga flat 0.8%/bln, admin 1% potong cair.',
        tenorRules: [
          { maxTenor: 6, monthlyFlatRatePct: 0.7, adminFeePct: 1, adminFeeMode: 'deduct_disbursement' },
          { minTenor: 7, monthlyFlatRatePct: 0.8, adminFeePct: 1, adminFeeMode: 'deduct_disbursement' },
        ],
      },
    ],
    taxConfig: {
      ...DEFAULT_MASTER_REFERENCE_CATALOG.taxConfig,
      umkmFinalRatePct: 0.5,
      umkmNonTaxableThreshold: 600_000_000,
    },
  });

  assert.deepEqual(merged.debtCategories, ['Pinjaman Koperasi', 'KPR / Properti']);
  assert.equal(merged.fixedAssetCategories[0].name, 'Koleksi Jam Tangan');
  assert.equal(merged.taxConfig.umkmNonTaxableThreshold, 600_000_000);
  // Fallback lists remain populated when omitted in partial DB payload
  assert.equal(
    merged.investmentCategories.length,
    DEFAULT_MASTER_REFERENCE_CATALOG.investmentCategories.length
  );
  // Always guarantees 'custom' fallback loan preset is available
  assert.ok(merged.loanProviderPresets.some((p) => p.id === 'custom'));

  const runtimePresets = toLoanProviderPresets(merged.loanProviderPresets);
  const customPreset = getLoanProviderPreset('koperasi-karyawan', runtimePresets);
  const calc = calculateLoanFromProviderRule({
    providerId: 'koperasi-karyawan',
    principal: 10_000_000,
    tenorMonths: 12,
    ...customPreset.getRuleForTenor(12),
    customPresets: runtimePresets,
  });

  assert.equal(calc.adminFeeAmount, 100_000);
  assert.equal(calc.netDisbursedAmount, 9_900_000);
  assert.equal(calc.totalInterest, 960_000);
  assert.equal(calc.totalObligation, 10_960_000);
});

test('AC6 (SOP Trap #1): non-income Receipt Types are excluded from operating income and post to Balance Sheet COAs 1150/2190/3100', () => {
  const txReceivable = transaction({
    id: 'rcpt-ar',
    date: '2026-03-05',
    accountId: bank.id,
    type: 'income',
    receiptType: 'receivable_collection',
    category: 'Pelunasan Piutang',
    description: 'Bayar piutang klien A',
    amount: 3_000_000,
  });
  const txAdvance = transaction({
    id: 'rcpt-adv',
    date: '2026-03-06',
    accountId: bank.id,
    type: 'income',
    receiptType: 'customer_advance',
    category: 'Uang Muka Proyek',
    description: 'DP proyek belum dikerjakan',
    amount: 2_000_000,
  });
  const txCapital = transaction({
    id: 'rcpt-cap',
    date: '2026-03-07',
    accountId: bank.id,
    type: 'income',
    receiptType: 'capital_injection',
    category: 'Setoran Modal',
    description: 'Setoran modal pribadi',
    amount: 5_000_000,
  });

  assert.equal(classifyTransaction(txReceivable), 'receivable_collection');
  assert.equal(classifyTransaction(txAdvance), 'customer_advance');
  assert.equal(classifyTransaction(txCapital), 'equity_injection');

  const ledger = buildJournalLedger([txReceivable, txAdvance, txCapital], [bank], DEFAULT_COA_LIST);
  assert.equal(areJournalLinesBalanced(ledger.lines), true);

  const arLines = ledger.lines.filter((l) => l.transactionId === 'rcpt-ar');
  assert.ok(arLines.some((l) => l.coaCode === '1200' && l.debit === 3_000_000));
  assert.ok(arLines.some((l) => l.coaCode === '1150' && l.credit === 3_000_000));

  const advLines = ledger.lines.filter((l) => l.transactionId === 'rcpt-adv');
  assert.ok(advLines.some((l) => l.coaCode === '2190' && l.credit === 2_000_000));

  const capLines = ledger.lines.filter((l) => l.transactionId === 'rcpt-cap');
  assert.ok(capLines.some((l) => l.coaCode === '3100' && l.credit === 5_000_000));
});

test('Paket A: Investment opening balance (1500/3100) and Mark-to-Market fair value (1580/3300 OCI) keep Balance Sheet 100% synced & balanced without polluting P&L', () => {
  const bankAcc: Account = {
    id: 'bank-mtm',
    name: 'Bank Utama',
    type: 'bank',
    startingBalance: 20_000_000,
    currentBalance: 20_000_000,
    coaCode: '1200',
  };
  const gold: import('../types').InvestmentAsset = {
    id: 'inv-gold',
    name: 'Emas Antam',
    category: 'Logam Mulia (Emas)',
    balance: 18_000_000, // Market value went up +3M
    initialCapital: 15_000_000, // Cost basis (no buy tx -> opening investment)
    dateAdded: '2026-01-01',
    quantity: 10,
    units: 10,
    purchaseUnitPrice: 1_500_000,
    unitPrice: 1_800_000,
    currentUnitPrice: 1_800_000,
    unitName: 'Gram',
  };
  const crypto: import('../types').InvestmentAsset = {
    id: 'inv-btc',
    name: 'Bitcoin',
    category: 'Cryptocurrency',
    balance: 4_000_000, // Unrealized loss -1M
    initialCapital: 5_000_000,
    dateAdded: '2026-01-05',
    quantity: 0.005,
    units: 0.005,
    purchaseUnitPrice: 1_000_000_000,
    unitPrice: 800_000_000,
    currentUnitPrice: 800_000_000,
    unitName: 'Koin',
  };

  const ledger = buildJournalLedger([], [bankAcc], DEFAULT_COA_LIST, [], undefined, [gold, crypto]);
  assert.equal(areJournalLinesBalanced(ledger.lines), true);

  const bs = calculateBalanceSheet([bankAcc], [], [gold, crypto], [], [], []);
  assert.equal(bs.isBalanced, true);
  // Balance Sheet investmentAssets MUST match sum(inv.balance) = 22M
  assert.equal(bs.investmentAssets, 22_000_000);
  assert.equal(bs.investmentHistoricalCost, 20_000_000);
  assert.equal(bs.investmentFairValueAdjustment, 2_000_000);
  assert.equal(bs.investmentUnrealizedOci, 2_000_000);
  assert.equal(bs.totalAssets, 42_000_000);
  assert.equal(bs.equity, 42_000_000);

  // Unrealized MTM MUST NOT touch 4xxx Income or 5xxx Expense
  const coaBals = calculateCoaLedgerBalances(ledger.lines, DEFAULT_COA_LIST);
  assert.equal(coaBals.filter((c) => c.coaCode.startsWith('4') || c.coaCode.startsWith('5')).length, 0);
});

test('Paket A: Investment sell with broker fee & PPh Final posts balanced 4-line journal and matches Income Statement', () => {
  const buyTx = transaction({
    id: 'inv-buy-1',
    date: '2026-02-01',
    accountId: bank.id,
    type: 'investment',
    category: 'Investasi',
    description: 'Beli BBCA',
    amount: 8_000_000,
    linkedInvestmentId: 'inv-bbca',
    linkedInvestmentAction: 'buy',
    units: 1000,
    unitPrice: 8_000,
  });
  const sellTx = transaction({
    id: 'inv-sell-1',
    date: '2026-03-10',
    accountId: bank.id,
    type: 'income',
    category: 'Penjualan Investasi',
    description: 'Jual BBCA',
    amount: 9_965_000, // Net proceeds after Rp 35.000 broker fee & PPh Final 0.1%
    linkedInvestmentId: 'inv-bbca',
    linkedInvestmentAction: 'sell',
    investmentCostBasis: 8_000_000,
    investmentFeeOrTax: 35_000,
    units: 1000,
    unitPrice: 10_000,
  });

  const ledger = buildJournalLedger([buyTx, sellTx], [bank], DEFAULT_COA_LIST);
  assert.equal(areJournalLinesBalanced(ledger.lines), true);

  const sellLines = ledger.lines.filter((l) => l.transactionId === 'inv-sell-1');
  assert.ok(sellLines.some((l) => l.coaCode === '1200' && l.debit === 9_965_000));
  assert.ok(sellLines.some((l) => l.coaCode === '5910' && l.debit === 35_000));
  assert.ok(sellLines.some((l) => l.coaCode === '1500' && l.credit === 8_000_000));
  assert.ok(sellLines.some((l) => l.coaCode === '4320' && l.credit === 2_000_000));

  const pnl = calculateIncomeStatementSummary([buyTx, sellTx]);
  assert.equal(pnl.investmentDisposalGain, 2_000_000);
  assert.equal(pnl.investmentSellFees, 35_000);
  assert.equal(pnl.operatingExpense, 35_000);
});

test('Paket A: Legacy investment depreciation (1590) is cleanly offset by MTM when asset is fully sold', () => {
  const soldOut: import('../types').InvestmentAsset = {
    id: 'inv-old',
    name: 'Saham Lama',
    category: 'Saham',
    balance: 0,
    initialCapital: 0,
    dateAdded: '2026-01-01',
    quantity: 0,
    units: 0,
  };
  const legacyDep = transaction({
    id: 'adj-legacy-dep',
    date: '2026-01-31',
    accountId: '',
    type: 'expense',
    category: 'Depresiasi Aset Investasi',
    description: 'Legacy Dep',
    amount: 500_000,
    isAdjustment: true,
    adjustmentType: 'investment_depreciation',
    linkedInvestmentId: 'inv-old',
    coaDebitCode: '5950',
    coaCreditCode: '1590',
  });
  const ledger = buildJournalLedger([legacyDep], [bank], DEFAULT_COA_LIST, [], undefined, [soldOut]);
  assert.equal(areJournalLinesBalanced(ledger.lines), true);
  const bs = calculateBalanceSheet([bank], [], [soldOut], [], [], [legacyDep]);
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.investmentAssets, 0);
});

test('Audit v2.2: unified calculateBalanceSheet computes pending reimbursable AR & customer advances directly from domain transactions without COA', () => {
  const bankWithTxs: Account = {
    ...bank,
    startingBalance: 10_000_000,
    currentBalance: 13_000_000, // 10M + 5M advance - 2M talangan = 13M
  };
  const advanceTx = transaction({
    id: 'tx-adv-1',
    date: '2026-04-01',
    accountId: bankWithTxs.id,
    type: 'income',
    receiptType: 'customer_advance',
    category: 'Uang Muka Klien',
    description: 'DP Proyek Web',
    amount: 5_000_000,
  });
  const talanganTx = transaction({
    id: 'tx-ar-1',
    date: '2026-04-02',
    accountId: bankWithTxs.id,
    type: 'expense',
    category: 'Makanan',
    description: 'Talangan Klien #101',
    amount: 2_000_000,
    isReimbursable: true,
    reimbursementStatus: 'pending',
    reimbursementCounterparty: 'PT Klien',
  });

  const bs = calculateBalanceSheet([bankWithTxs], [], [], [], [], [advanceTx, talanganTx]);
  assert.equal(bs.isBalanced, true);
  assert.equal(bs.receivablesAssets, 2_000_000);
  assert.equal(bs.otherCurrentLiabilities, 5_000_000);
  assert.equal(bs.activeDebtsBalance, 0);
  // Net Worth remains 10M: 13M cash + 2M AR - 5M customer advance = 10M!
  assert.equal(bs.equity, 10_000_000);

  // Cash flow statement includes customer_advance in operatingInflows & talangan in operatingOutflows
  const cf = calculateCashFlowStatement([advanceTx, talanganTx], [bankWithTxs]);
  assert.equal(cf.operatingInflows, 5_000_000);
  assert.equal(cf.operatingOutflows, 2_000_000);
  assert.equal(cf.netCashChange, 3_000_000);
});

test('Audit v2.2: mergeMissingDefaultCoas upgrades legacy 1500/1590 system labels while preserving custom renames', () => {
  const legacyCoas = [
    {
      code: '1500',
      name: 'Portofolio Investasi (Saham/Emas/Reksadana)',
      category: 'Asset' as const,
      normalBalance: 'Debet' as const,
      description: 'Old desc',
    },
    {
      code: '1590',
      name: 'Akumulasi Penyesuaian Nilai Investasi',
      category: 'Asset' as const,
      normalBalance: 'Kredit' as const,
      description: 'Old desc',
    },
    {
      code: '1200',
      name: 'Rekening Bank Pribadi Custom',
      category: 'Asset' as const,
      normalBalance: 'Debet' as const,
      description: 'User custom description',
    },
  ];
  const merged = mergeMissingDefaultCoas(legacyCoas);
  assert.equal(merged.length, DEFAULT_COA_LIST.length);
  assert.equal(
    merged.find((c) => c.code === '1500')?.name,
    'Portofolio Investasi (Harga Perolehan / Cost Basis)'
  );
  assert.equal(
    merged.find((c) => c.code === '1590')?.name,
    'Akumulasi Penyesuaian Nilai Investasi (Historis)'
  );
  // Custom rename on 1200 MUST be preserved
  assert.equal(merged.find((c) => c.code === '1200')?.name, 'Rekening Bank Pribadi Custom');
});






