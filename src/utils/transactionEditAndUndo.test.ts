import assert from 'node:assert/strict';
import test from 'node:test';
import { Account, Debt, EmergencyFundTransaction, Transaction } from '../types';
import {
  applyCompensatingUndoToState,
  applySingleTransactionDelete,
  applySingleTransactionEdit,
  computeCompensatingUndoPatchFromBeforeAfter,
  isTransactionDirectlyEditable,
  LedgerDomainState,
} from './transactionEditAndUndo';
import {
  applyAccountBalanceChange,
  calculateAccountGLBalance,
  getTransactionAccountDelta,
} from './accountingEngine';
import { calculateCategoryLedgerBalances } from './categoryLedgerBalances';

function createBaseState(): LedgerDomainState {
  const accounts: Account[] = [
    {
      id: 'acc-bca',
      name: 'BCA Utama',
      type: 'bank',
      startingBalance: 10_000_000,
      currentBalance: 14_500_000, // 10M + 5M income - 500k expense
      coaCode: '1200',
    },
    {
      id: 'acc-gopay',
      name: 'GoPay',
      type: 'e-wallet',
      startingBalance: 1_000_000,
      currentBalance: 1_000_000,
      coaCode: '1300',
    },
    {
      id: 'acc-cc',
      name: 'Kartu Kredit Mandiri',
      type: 'credit-card',
      startingBalance: 10_000_000,
      creditLimit: 10_000_000,
      initialDebt: 1_500_000,
      currentBalance: 8_500_000, // available limit (1.5M usedLimit)
      usedLimit: 1_500_000,
      coaCode: '2100',
    },
  ];

  const debts: Debt[] = [
    {
      id: 'debt-kpr',
      name: 'KPR Rumah',
      category: 'KPR / Properti',
      purpose: 'productive',
      balance: 100_000_000,
      interestRate: 8,
      minPayment: 3_000_000,
    },
  ];

  const emergencyTransactions: EmergencyFundTransaction[] = [
    {
      id: 'em-1',
      date: '2026-03-05',
      type: 'addition',
      amount: 1_000_000,
      location: 'Rekening Dana Darurat',
      description: 'Setor Dana Darurat Maret',
      linkedTransactionId: 'tx-em-1',
    },
  ];

  const transactions: Transaction[] = [
    {
      id: 'tx-inc-1',
      date: '2026-03-01',
      description: 'Gaji Bulanan',
      category: 'Gaji / Upah',
      type: 'income',
      amount: 5_000_000,
      accountId: 'acc-bca',
    },
    {
      id: 'tx-exp-1',
      date: '2026-03-03',
      description: 'Belanja Groceries',
      category: 'Makanan & Minuman',
      type: 'expense',
      amount: 500_000,
      accountId: 'acc-bca',
    },
  ];

  return {
    transactions,
    accounts,
    debts,
    investments: [],
    emergencyTransactions,
    fixedAssets: [],
  };
}

test('isTransactionDirectlyEditable guards adjustments, paired transfers, and investment buy/sell rows', () => {
  const normalTx: Transaction = {
    id: 't1',
    date: '2026-03-01',
    description: 'Kopi',
    category: 'Makanan & Minuman',
    type: 'expense',
    amount: 35_000,
    accountId: 'acc-bca',
  };
  assert.equal(isTransactionDirectlyEditable(normalTx).editable, true);

  assert.equal(
    isTransactionDirectlyEditable({ ...normalTx, isAdjustment: true }).editable,
    false
  );
  assert.equal(
    isTransactionDirectlyEditable({ ...normalTx, category: 'Mutasi Keluar' }).editable,
    false
  );
  assert.equal(
    isTransactionDirectlyEditable({ ...normalTx, category: 'Mutasi Masuk' }).editable,
    false
  );
  assert.equal(
    isTransactionDirectlyEditable({ ...normalTx, type: 'investment', linkedInvestmentAction: 'buy' }).editable,
    false
  );
});

test('applySingleTransactionEdit reconciles balances across account reassignment, linked debt, credit bill, and emergency fund', () => {
  const state = createBaseState();

  const debtPayTx: Transaction = {
    id: 'tx-debt-pay',
    date: '2026-03-04',
    description: 'Cicilan KPR',
    category: 'Pembayaran Hutang / Cicilan',
    type: 'expense',
    amount: 3_000_000,
    accountId: 'acc-bca',
    linkedDebtId: 'debt-kpr',
    linkedDebtAction: 'pay',
  };
  const ccPayTx: Transaction = {
    id: 'tx-cc-pay',
    date: '2026-03-04',
    description: 'Bayar Tagihan CC',
    category: 'Pembayaran Hutang / Cicilan',
    type: 'expense',
    amount: 500_000,
    accountId: 'acc-bca',
    linkedDebtId: 'acc-debt-acc-cc',
    linkedDebtAction: 'pay',
  };
  const emTx: Transaction = {
    id: 'tx-em-1',
    date: '2026-03-05',
    description: 'Setor Dana Darurat Maret',
    category: 'Tabungan Darurat',
    type: 'saving',
    amount: 1_000_000,
    accountId: 'acc-bca',
    linkedEmergencyTxId: 'em-1',
  };

  state.transactions = [debtPayTx, ccPayTx, emTx, ...state.transactions];

  // 1. Edit groceries from 500k on BCA to 750k on GoPay
  const editRes = applySingleTransactionEdit(state, 'tx-exp-1', {
    date: '2026-03-03',
    description: 'Belanja Groceries Bulanan',
    category: 'Makanan & Minuman',
    type: 'expense',
    amount: 750_000,
    accountId: 'acc-gopay',
  });
  assert.equal(editRes.ok, true);
  assert.ok(editRes.nextState);
  const bcaAfter1 = editRes.nextState.accounts.find((a) => a.id === 'acc-bca')!;
  const gopayAfter1 = editRes.nextState.accounts.find((a) => a.id === 'acc-gopay')!;
  assert.equal(bcaAfter1.currentBalance, 15_000_000); // +500k reverted
  assert.equal(gopayAfter1.currentBalance, 250_000); // 1M - 750k

  // 2. Edit linked KPR payment from 3M to 3.5M -> debt balance decreases by additional 500k
  const editDebtRes = applySingleTransactionEdit(editRes.nextState, 'tx-debt-pay', {
    date: '2026-03-04',
    description: 'Cicilan KPR + Ekstra Pokok',
    category: 'Pembayaran Hutang / Cicilan',
    type: 'expense',
    amount: 3_500_000,
    accountId: 'acc-bca',
  });
  assert.equal(editDebtRes.ok, true);
  assert.ok(editDebtRes.nextState);
  assert.equal(
    editDebtRes.nextState.debts.find((d) => d.id === 'debt-kpr')!.balance,
    99_500_000
  );
  assert.equal(
    editDebtRes.nextState.accounts.find((a) => a.id === 'acc-bca')!.currentBalance,
    14_500_000 // 15M - 500k extra paid
  );

  // 3. Edit linked Credit Card bill payment from 500k to 800k -> CC available limit rises +300k & usedLimit drops -300k
  const editCcRes = applySingleTransactionEdit(editDebtRes.nextState, 'tx-cc-pay', {
    date: '2026-03-04',
    description: 'Bayar Tagihan CC Tambahan',
    category: 'Pembayaran Hutang / Cicilan',
    type: 'expense',
    amount: 800_000,
    accountId: 'acc-bca',
  });
  assert.equal(editCcRes.ok, true);
  assert.ok(editCcRes.nextState);
  const ccAfter = editCcRes.nextState.accounts.find((a) => a.id === 'acc-cc')!;
  assert.equal(ccAfter.currentBalance, 8_800_000); // 8.5M + 300k available limit restored
  assert.equal(ccAfter.usedLimit, 1_200_000); // 1.5M - 300k remaining debt

  // 4. Edit linked emergency fund saving from 1M to 1.25M -> emergency record updates too
  const editEmRes = applySingleTransactionEdit(editCcRes.nextState, 'tx-em-1', {
    date: '2026-03-06',
    description: 'Setor Dana Darurat Direvisi',
    category: 'Tabungan Darurat',
    type: 'saving',
    amount: 1_250_000,
    accountId: 'acc-bca',
  });
  assert.equal(editEmRes.ok, true);
  assert.ok(editEmRes.nextState);
  const emAfter = editEmRes.nextState.emergencyTransactions.find((e) => e.id === 'em-1')!;
  assert.equal(emAfter.amount, 1_250_000);
  assert.equal(emAfter.date, '2026-03-06');
  assert.equal(emAfter.description, 'Setor Dana Darurat Direvisi');
});

test('Integration smoke flow: Edit -> Delete -> Concurrent Tx during Undo window -> Compensating Undo preserves both & GL remains balanced', () => {
  const initialState = createBaseState();

  // Step 1: Edit tx-exp-1 (500k -> 400k on BCA, so BCA goes 14.5M -> 14.6M)
  const edited = applySingleTransactionEdit(initialState, 'tx-exp-1', {
    date: '2026-03-03',
    description: 'Belanja Groceries Hemat',
    category: 'Makanan & Minuman',
    type: 'expense',
    amount: 400_000,
    accountId: 'acc-bca',
  });
  assert.equal(edited.ok, true);
  const stateAfterEdit = edited.nextState!;
  assert.equal(
    stateAfterEdit.accounts.find((a) => a.id === 'acc-bca')!.currentBalance,
    14_600_000
  );

  // Step 2: Delete tx-exp-1 -> BCA reverts +400k to 15.0M
  const delRes = applySingleTransactionDelete(stateAfterEdit, 'tx-exp-1');
  assert.equal(delRes.deleted, true);
  const stateAfterDelete = delRes.nextState;
  assert.equal(
    stateAfterDelete.accounts.find((a) => a.id === 'acc-bca')!.currentBalance,
    15_000_000
  );
  assert.equal(stateAfterDelete.transactions.length, 1);

  // Compute concurrency-safe compensating Undo patch
  const undoPatch = computeCompensatingUndoPatchFromBeforeAfter(stateAfterEdit, stateAfterDelete);
  assert.equal(undoPatch.removedTransactions.length, 1);
  assert.equal(undoPatch.accountUndoDeltas['acc-bca'], -400_000);

  // Step 3: BEFORE clicking Undo, user records a brand new concurrent transaction (-200k on BCA)
  const concurrentTx: Transaction = {
    id: 'tx-concurrent-new',
    date: '2026-03-07',
    description: 'Bensin Motor',
    category: 'Transportasi',
    type: 'expense',
    amount: 200_000,
    accountId: 'acc-bca',
  };
  const liveStateBeforeUndo: LedgerDomainState = {
    ...stateAfterDelete,
    transactions: [concurrentTx, ...stateAfterDelete.transactions],
    accounts: stateAfterDelete.accounts.map((acc) =>
      acc.id === 'acc-bca'
        ? applyAccountBalanceChange(acc, getTransactionAccountDelta(concurrentTx))
        : acc
    ),
  };
  assert.equal(
    liveStateBeforeUndo.accounts.find((a) => a.id === 'acc-bca')!.currentBalance,
    14_800_000
  );

  // Step 4: User clicks Undo! Compensating patch MUST restore tx-exp-1 AND keep tx-concurrent-new intact
  const stateAfterUndo = applyCompensatingUndoToState(liveStateBeforeUndo, undoPatch);
  const txIds = new Set(stateAfterUndo.transactions.map((t) => t.id));
  assert.equal(txIds.has('tx-inc-1'), true);
  assert.equal(txIds.has('tx-exp-1'), true);
  assert.equal(txIds.has('tx-concurrent-new'), true);
  // Balance: 10M starting + 5M income - 400k restored expense - 200k concurrent expense = 14.4M
  assert.equal(
    stateAfterUndo.accounts.find((a) => a.id === 'acc-bca')!.currentBalance,
    14_400_000
  );

  // Step 5: Verify wallet GL reconciliation & Category-native Neraca Saldo remain 100% balanced
  const bcaAfterUndo = stateAfterUndo.accounts.find((a) => a.id === 'acc-bca')!;
  const glCheck = calculateAccountGLBalance(bcaAfterUndo, stateAfterUndo.transactions);
  assert.equal(glCheck.difference, 0, 'BCA wallet recorded balance must match startingBalance + mutations');

  const ledgerSummary = calculateCategoryLedgerBalances({
    transactions: stateAfterUndo.transactions,
    accounts: stateAfterUndo.accounts,
    debts: stateAfterUndo.debts,
    investments: stateAfterUndo.investments,
    fixedAssets: stateAfterUndo.fixedAssets,
    emergencyBalance: 0,
  });
  assert.equal(
    ledgerSummary.isReconciled,
    true,
    'Category-native wallets must stay 100% reconciled'
  );
  assert.equal(ledgerSummary.totalTrialDebit, ledgerSummary.totalTrialCredit);
});

test('Bulk delete with paired Mutasi Keluar/Masuk transfer + compensating Undo restores all legs and exact balances', () => {
  const state = createBaseState();

  // Add paired transfer: 250k from BCA -> GoPay
  const transferOut: Transaction = {
    id: 'tx-trf-out',
    date: '2026-03-08',
    description: 'Topup GoPay',
    category: 'Mutasi Keluar',
    type: 'expense',
    amount: 250_000,
    accountId: 'acc-bca',
    linkedAccountId: 'acc-gopay',
  };
  const transferIn: Transaction = {
    id: 'tx-trf-in',
    date: '2026-03-08',
    description: 'Topup GoPay',
    category: 'Mutasi Masuk',
    type: 'income',
    amount: 250_000,
    accountId: 'acc-gopay',
    linkedAccountId: 'acc-bca',
  };

  const beforeBulk: LedgerDomainState = {
    ...state,
    transactions: [transferOut, transferIn, ...state.transactions],
    accounts: state.accounts.map((acc) => {
      if (acc.id === 'acc-bca') return { ...acc, currentBalance: acc.currentBalance - 250_000 };
      if (acc.id === 'acc-gopay') return { ...acc, currentBalance: acc.currentBalance + 250_000 };
      return acc;
    }),
  };

  // Bulk delete tx-trf-out (should auto-remove paired tx-trf-in too) AND tx-exp-1
  let working = beforeBulk;
  for (const id of ['tx-trf-out', 'tx-exp-1']) {
    const res = applySingleTransactionDelete(working, id);
    if (res.deleted) working = res.nextState;
  }

  // Only tx-inc-1 should remain
  assert.deepEqual(
    working.transactions.map((t) => t.id),
    ['tx-inc-1']
  );
  assert.equal(working.accounts.find((a) => a.id === 'acc-bca')!.currentBalance, 15_000_000);
  assert.equal(working.accounts.find((a) => a.id === 'acc-gopay')!.currentBalance, 1_000_000);

  // Compensating Undo restores all 3 removed rows and original balances
  const bulkUndoPatch = computeCompensatingUndoPatchFromBeforeAfter(beforeBulk, working);
  assert.equal(bulkUndoPatch.removedTransactions.length, 3);
  const restored = applyCompensatingUndoToState(working, bulkUndoPatch);

  assert.equal(restored.transactions.length, 4);
  assert.equal(restored.accounts.find((a) => a.id === 'acc-bca')!.currentBalance, 14_250_000);
  assert.equal(restored.accounts.find((a) => a.id === 'acc-gopay')!.currentBalance, 1_250_000);
});
