import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_COA_LIST } from '../coaUtils';
import { Account, Debt, Transaction } from '../types';
import {
  calculateAccountGLBalance,
  calculateBalanceSheet,
  calculateCashFlowStatement,
  calculateIncomeStatementSummary,
  getTransactionAccountDelta,
  normalizeDebtPaymentBreakdown,
} from './accountingEngine';
import {
  areJournalLinesBalanced,
  buildJournalLedger,
  buildTransactionJournal,
  calculateCoaLedgerBalances,
} from './accountingLedger';
import { reviewAccountingHistory } from './accountingHistoryReview';
import {
  buildActiveLoansBalanceTimeline,
  categorizeActiveDebtsByEffectiveInterest,
  computeEffectiveAprForDebt,
} from './debtStrategyAnalytics';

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

test('posts ordinary income and expenses as balanced two-line journal entries', () => {
  const expense = buildTransactionJournal(transaction({}), [bank]);
  assert.equal(expense.entries.length, 1);
  assert.equal(expense.lines.length, 2);
  assert.deepEqual(expense.lines.map((line) => [line.coaCode, line.debit, line.credit]), [
    ['5900', 100, 0],
    ['1200', 0, 100],
  ]);
  assert.equal(areJournalLinesBalanced(expense.lines), true);

  const income = buildTransactionJournal(transaction({ type: 'income' }), [bank]);
  assert.deepEqual(income.lines.map((line) => [line.coaCode, line.debit, line.credit]), [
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
    ledger.lines,
    DEFAULT_COA_LIST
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
  assert.ok(flatEff.effectiveApr > 13 && flatEff.effectiveApr < 14.5);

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


