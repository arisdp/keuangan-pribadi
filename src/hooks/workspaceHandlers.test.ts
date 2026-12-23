import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type {
  Account,
  EmergencyFundTransaction,
  MonthlyClosingStatement,
  RecurringTransaction,
  Transaction,
} from '../types';
import { DEFAULT_CATEGORY_HIERARCHY } from '../categoryHierarchy';
import { DEFAULT_MASTER_REFERENCE_CATALOG } from '../utils/masterReferenceCatalog';
import { formatterIDR } from '../utils/formatters';
import type { LedgerDomainState } from '../utils/transactionEditAndUndo';
import { createWorkspaceTransactionWorkflowHandlers } from './useWorkspaceTransactionWorkflowHandlers';
import {
  WorkspaceProvider,
  useOptionalWorkspaceData,
  useWorkspaceActions,
  useWorkspaceData,
} from '../context/WorkspaceContext';
import { AccountSecurityModal } from '../components/modals/AccountSecurityModal';

function createWorkflowHarness(options?: {
  canWrite?: boolean;
  monthlyClosings?: MonthlyClosingStatement[];
}) {
  let state: LedgerDomainState = {
    accounts: [
      {
        id: 'acc-bca',
        name: 'Bank BCA',
        type: 'bank',
        startingBalance: 10_000_000,
        currentBalance: 10_000_000,
      },
      {
        id: 'acc-ovo',
        name: 'OVO',
        type: 'e-wallet',
        startingBalance: 500_000,
        currentBalance: 500_000,
      },
    ],
    transactions: [
      {
        id: 'tx-1',
        date: '2026-03-10',
        accountId: 'acc-bca',
        type: 'expense',
        category: 'Makanan & Minuman',
        description: 'Makan siang',
        amount: 100_000,
      },
      {
        id: 'tx-reimb',
        date: '2026-03-12',
        accountId: 'acc-bca',
        type: 'expense',
        category: 'Transportasi',
        description: 'Talangan taksi kantor',
        amount: 250_000,
        isReimbursable: true,
        reimbursementStatus: 'pending',
        reimbursementCounterparty: 'PT Nusantara',
      },
    ],
    debts: [],
    investments: [],
    fixedAssets: [],
    emergencyTransactions: [],
  };

  let recurringTransactions: RecurringTransaction[] = [];
  const liveLedgerStateRef = { current: state };
  const canWrite = options?.canWrite ?? true;
  let idSeq = 1;

  const syncRef = () => {
    liveLedgerStateRef.current = state;
  };

  const applyLedgerState = (next: LedgerDomainState) => {
    state = next;
    syncRef();
  };

  const setTransactions: React.Dispatch<React.SetStateAction<Transaction[]>> = (updater) => {
    const next = typeof updater === 'function' ? updater(state.transactions) : updater;
    state = { ...state, transactions: next };
    syncRef();
  };

  const setAccounts: React.Dispatch<React.SetStateAction<Account[]>> = (updater) => {
    const next = typeof updater === 'function' ? updater(state.accounts) : updater;
    state = { ...state, accounts: next };
    syncRef();
  };

  const setEmergencyTransactions: React.Dispatch<
    React.SetStateAction<EmergencyFundTransaction[]>
  > = (updater) => {
    const next = typeof updater === 'function' ? updater(state.emergencyTransactions) : updater;
    state = { ...state, emergencyTransactions: next };
    syncRef();
  };

  const setRecurringTransactions: React.Dispatch<
    React.SetStateAction<RecurringTransaction[]>
  > = (updater) => {
    recurringTransactions =
      typeof updater === 'function' ? updater(recurringTransactions) : updater;
  };

  const addedTransactions: Array<Omit<Transaction, 'id'> & { id?: string }> = [];
  const handleAddTransaction = (tx: Omit<Transaction, 'id'> & { id?: string }): boolean => {
    if (!canWrite) return false;
    const id = tx.id || `tx-added-${idSeq++}`;
    addedTransactions.push({ ...tx, id });
    state = {
      ...state,
      transactions: [{ ...tx, id } as Transaction, ...state.transactions],
      accounts: state.accounts.map((acc) =>
        acc.id === tx.accountId
          ? {
              ...acc,
              currentBalance:
                acc.currentBalance + (tx.type === 'income' ? tx.amount : -tx.amount),
            }
          : acc
      ),
    };
    syncRef();
    return true;
  };

  const handlers = createWorkspaceTransactionWorkflowHandlers({
    accounts: state.accounts,
    transactions: state.transactions,
    recurringTransactions,
    masterCategories: DEFAULT_CATEGORY_HIERARCHY,
    monthlyClosings: options?.monthlyClosings || [],
    liveLedgerStateRef,
    applyLedgerState,
    setTransactions,
    setAccounts,
    setEmergencyTransactions,
    setRecurringTransactions,
    handleAddTransaction,
    canPerform: () => canWrite,
    requireWritePermission: () => canWrite,
    generateUniqueId: (prefix) => `${prefix}-${idSeq++}`,
  });

  return {
    getState: () => state,
    getRecurring: () => recurringTransactions,
    addedTransactions,
    handlers,
  };
}

test('handleBatchImportTransactions imports valid rows, blocks locked periods, and updates balances & emergency fund', () => {
  const lockedClosing: MonthlyClosingStatement = {
    id: 'mc-2026-02',
    closingNumber: 'CL-2026-02',
    periodKey: '2026-02',
    periodStart: '2026-02-01',
    periodEnd: '2026-02-28',
    entriesCompleted: 'Complete',
    cashReconciled: 'Yes',
    bankReconciled: 'Yes',
    partyLedgersReconciled: 'Yes',
    inventoryReconciled: 'Yes',
    tdsReconciled: 'Yes',
    otherStatutoryLiabilitiesReconciled: 'Yes',
    receivablesReviewed: 'Yes',
    payablesReviewed: 'Yes',
    depreciationRecorded: 0,
    accrualsPrepaymentsReviewed: 'Yes',
    vatTaxAccountReviewed: 'Yes',
    trialBalancePrepared: 'Yes',
    financialStatementsPrepared: 'Yes',
    revenue: 0,
    grossProfit: 0,
    netProfitLoss: 0,
    receivablesOutstanding: 0,
    payablesOutstanding: 0,
    workingCapital: 0,
    cashFlowPosition: 0,
    financialPosition: '',
    openAdjustments: 0,
    preparedBy: 'Owner',
    reviewedBy: 'Owner',
    status: 'Done',
    isPeriodLocked: true,
    notes: '',
    updatedAt: '2026-03-01T00:00:00Z',
  };

  const harness = createWorkflowHarness({ monthlyClosings: [lockedClosing] });
  const result = harness.handlers.handleBatchImportTransactions(
    [
      {
        date: '2026-02-14',
        accountId: 'acc-bca',
        type: 'expense',
        category: 'Makanan & Minuman',
        description: 'Blocked locked month row',
        amount: 500_000,
      },
      {
        date: '2026-03-15',
        accountId: 'acc-bca',
        type: 'income',
        category: 'Gaji Utama',
        description: 'Bonus Maret',
        amount: 3_000_000,
      },
      {
        date: '2026-03-16',
        accountId: 'acc-bca',
        type: 'saving',
        category: 'Tabungan Darurat',
        description: 'Topup dana darurat',
        amount: 1_000_000,
      },
    ],
    { sourceFormat: 'bca', accountId: 'acc-bca' }
  );

  assert.equal(result.blockedCount, 1);
  assert.equal(result.importedCount, 2);

  const next = harness.getState();
  const bca = next.accounts.find((a) => a.id === 'acc-bca');
  assert.equal(bca?.currentBalance, 12_000_000); // 10M + 3M - 1M
  assert.equal(next.emergencyTransactions.length, 1);
  assert.equal(next.emergencyTransactions[0].amount, 1_000_000);
});

test('handleEditTransaction, handleDeleteTransaction, and handleTransferFunds keep account balances accurate', () => {
  const harness = createWorkflowHarness();

  // Edit tx-1 amount from 100k -> 250k (additional -150k delta on Bank BCA)
  const edited = harness.handlers.handleEditTransaction('tx-1', {
    date: '2026-03-10',
    accountId: 'acc-bca',
    type: 'expense',
    category: 'Makanan & Minuman',
    amount: 250_000,
    description: 'Makan siang tim',
  });
  assert.equal(edited.ok, true);
  assert.equal(
    harness.getState().accounts.find((a) => a.id === 'acc-bca')?.currentBalance,
    9_850_000
  );

  // Transfer 1,500,000 from BCA to OVO -> net total liquid cash must stay identical
  const sumBeforeTransfer = harness
    .getState()
    .accounts.reduce((s, a) => s + a.currentBalance, 0);
  const transferOk = harness.handlers.handleTransferFunds(
    1_500_000,
    'acc-bca',
    'acc-ovo',
    'Topup OVO',
    { date: '2026-03-18' }
  );
  assert.equal(transferOk, true);
  const sumAfterTransfer = harness
    .getState()
    .accounts.reduce((s, a) => s + a.currentBalance, 0);
  assert.equal(sumAfterTransfer, sumBeforeTransfer);
  assert.equal(
    harness.getState().accounts.find((a) => a.id === 'acc-ovo')?.currentBalance,
    2_000_000
  );

  // Delete tx-1 -> reverts 250k back to Bank BCA
  const bcaBeforeDelete =
    harness.getState().accounts.find((a) => a.id === 'acc-bca')?.currentBalance ?? 0;
  harness.handlers.handleDeleteTransaction('tx-1');
  const bcaAfterDelete =
    harness.getState().accounts.find((a) => a.id === 'acc-bca')?.currentBalance ?? 0;
  assert.equal(bcaAfterDelete, bcaBeforeDelete + 250_000);
  assert.ok(!harness.getState().transactions.some((t) => t.id === 'tx-1'));
});

test('read-only role blocks write handlers and handleSettleReimbursement settles pending advances', () => {
  const readOnlyHarness = createWorkflowHarness({ canWrite: false });
  const editBlocked = readOnlyHarness.handlers.handleEditTransaction('tx-1', {
    date: '2026-03-10',
    accountId: 'acc-bca',
    type: 'expense',
    category: 'Makanan & Minuman',
    amount: 500_000,
    description: 'Blocked edit',
  });
  assert.equal(editBlocked.ok, false);
  assert.equal(readOnlyHarness.getState().transactions[0].amount, 100_000);

  const writableHarness = createWorkflowHarness({ canWrite: true });
  const reimbTx = writableHarness.getState().transactions.find((t) => t.id === 'tx-reimb');
  assert.ok(reimbTx);
  writableHarness.handlers.handleSettleReimbursement(reimbTx, 'acc-bca');
  const next = writableHarness.getState();
  const settledSource = next.transactions.find((t) => t.id === 'tx-reimb');
  assert.equal(settledSource?.reimbursementStatus, 'reimbursed');
  assert.equal(
    next.accounts.find((a) => a.id === 'acc-bca')?.currentBalance,
    10_250_000
  );
});

test('WorkspaceProvider delivers workspace data and actions to consumers and AccountSecurityModal renders session revocation UI', () => {
  const OutsideProbe: React.FC = () => {
    const opt = useOptionalWorkspaceData();
    return React.createElement('span', null, opt ? 'HAS_CTX' : 'NO_CTX');
  };
  assert.equal(renderToStaticMarkup(React.createElement(OutsideProbe)), '<span>NO_CTX</span>');

  const InsideProbe: React.FC = () => {
    const data = useWorkspaceData();
    const actions = useWorkspaceActions();
    return React.createElement(
      'div',
      null,
      `${data.userRole}|${data.activeTab}|${data.uiMode}|${typeof actions.openReport}`
    );
  };

  const rendered = renderToStaticMarkup(
    React.createElement(
      WorkspaceProvider,
      {
        data: {
          currentUser: { username: 'owner', fullName: 'Pemilik Akun', role: 'owner' },
          userRole: 'owner',
          canPerform: () => true,
          activeTab: 'reports',
          uiMode: 'advanced',
          accounts: [],
          transactions: [],
          budgets: [],
          debts: [],
          investments: [],
          fixedAssets: [],
          emergencyConfig: { jobStability: 'medium', dependents: 0, monthlyExpense: 0 },
          emergencyTransactions: [],
          recurringTransactions: [],
          savingsGoals: [],
          investmentGoals: [],
          masterCategories: DEFAULT_CATEGORY_HIERARCHY,
          referenceCatalog: DEFAULT_MASTER_REFERENCE_CATALOG,
          fxRates: { IDR: 1 },
          formatterIDR,
        },
        actions: {
          setActiveTab: () => {},
          openReport: () => {},
          openQuickAdd: () => {},
          openIntegrityModal: () => {},
          openBackupModal: () => {},
          openSecurityModal: () => {},
          changeUiMode: () => {},
        },
      },
      React.createElement(InsideProbe)
    )
  );
  assert.equal(rendered, '<div>owner|reports|advanced|function</div>');

  const modalHtml = renderToStaticMarkup(
    React.createElement(AccountSecurityModal, {
      isOpen: true,
      onClose: () => {},
      currentUser: { username: 'budi', fullName: 'Budi Santoso', role: 'owner' },
      onAccountDeleted: () => {},
    })
  );
  assert.ok(modalHtml.includes('Keluar dari Semua Perangkat Lain'));
  assert.ok(modalHtml.includes('Keamanan Akun'));
});
