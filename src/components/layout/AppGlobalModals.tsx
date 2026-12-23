import React, { lazy, Suspense } from 'react';
import type { CategoryNode } from '../../categoryHierarchy';
import type {
  Account,
  AppUiMode,
  AuditPreparationItem,
  CategorizationRule,
  CategoryBudget,
  Debt,
  EmergencyFundConfig,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  InvestmentGoal,
  KprCoaMappingConfig,
  KprPreset,
  MonthlyClosingStatement,
  RecurringTransaction,
  SavingsGoal,
  SourceDocumentRecord,
  Transaction,
  User,
} from '../../types';
import {
  applyTransactionsToAccounts,
  LedgerAnomalyScanResult,
  normalizeAbsAmount,
} from '../../utils/accountingEngine';
import { recordAuditEvent } from '../../utils/auditLogger';
import type { MasterReferenceCatalog } from '../../utils/masterReferenceCatalog';
import type { BatchPriceUpdateInput } from '../../utils/portfolioValuationEngine';
import type { QuickAddTemplate } from '../../utils/quickAddEngine';
import { showToast } from '../../utils/toast';
import type { BackupRestorePayload } from '../modals/BackupDataModal';
import type { GlobalSearchActionPayload } from '../../utils/globalSearchEngine';

const OnboardingModal = lazy(() =>
  import('../modals/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
const BackupDataModal = lazy(() =>
  import('../modals/BackupDataModal').then((m) => ({ default: m.BackupDataModal }))
);
const AccountingIntegrityModal = lazy(() =>
  import('../modals/AccountingIntegrityModal').then((m) => ({
    default: m.AccountingIntegrityModal,
  }))
);
const AccountSecurityModal = lazy(() =>
  import('../modals/AccountSecurityModal').then((m) => ({ default: m.AccountSecurityModal }))
);
const AuditLogModal = lazy(() =>
  import('../modals/AuditLogModal').then((m) => ({ default: m.AuditLogModal }))
);
const BatchInvestmentPriceModal = lazy(() =>
  import('../modals/BatchInvestmentPriceModal').then((m) => ({
    default: m.BatchInvestmentPriceModal,
  }))
);
const GlobalSearchModal = lazy(() =>
  import('../modals/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);
const QuickTransactionModal = lazy(() =>
  import('../modals/QuickTransactionModal').then((m) => ({ default: m.QuickTransactionModal }))
);

export interface AppGlobalModalsProps {
  currentUser: User | null;
  canWrite: boolean;
  showOnboarding: boolean;
  onCloseOnboarding: () => void;
  showSecurityModal: boolean;
  onCloseSecurityModal: () => void;
  onAccountDeleted: () => void;
  showAuditLogModal: boolean;
  onCloseAuditLogModal: () => void;
  showBackupModal: boolean;
  onCloseBackupModal: () => void;
  showIntegrityModal: boolean;
  onCloseIntegrityModal: () => void;
  isBatchPriceModalOpen: boolean;
  onCloseBatchPriceModal: () => void;
  isGlobalSearchOpen: boolean;
  onCloseGlobalSearch: () => void;
  showQuickAddModal: boolean;
  onCloseQuickAddModal: () => void;
  transactions: Transaction[];
  accounts: Account[];
  accountsWithIcons: Account[];
  budgets: CategoryBudget[];
  debts: Debt[];
  investments: InvestmentAsset[];
  fixedAssets: FixedAsset[];
  emergencyConfig: EmergencyFundConfig;
  emergencyTransactions: EmergencyFundTransaction[];
  masterCategories: CategoryNode[];
  recurringTransactions: RecurringTransaction[];
  savingsGoals: SavingsGoal[];
  kprPresets: KprPreset[];
  kprCoaMapping: KprCoaMappingConfig;
  investmentGoals: InvestmentGoal[];
  referenceCatalog: MasterReferenceCatalog;
  monthlyClosings: MonthlyClosingStatement[];
  sourceDocuments: SourceDocumentRecord[];
  auditPreparationItems: AuditPreparationItem[];
  categorizationRules: CategorizationRule[];
  fxRates: Record<string, number>;
  uiMode: AppUiMode;
  quickAddPresets: QuickAddTemplate[];
  ledgerScanResult: LedgerAnomalyScanResult;
  currentNetWorthForValuation: number;
  onRestoreData: (restoredData: BackupRestorePayload) => void;
  onOpenResetModal: () => void;
  onRescanLedger: () => LedgerAnomalyScanResult;
  onUpdateAccounts: React.Dispatch<React.SetStateAction<Account[]>>;
  onUpdateTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>;
  onUpdateMasterCategories: (next: CategoryNode[]) => void;
  onApplyBatchUpdates: (
    updates: BatchPriceUpdateInput[],
    options: { date: string; note: string; recordNetWorthSnapshot: boolean }
  ) => void;
  onNavigateToInvestments: () => void;
  onSelectGlobalSearchResult: (payload: GlobalSearchActionPayload) => void;
  onUpdateQuickAddPresets: (presets: QuickAddTemplate[]) => void;
  onAddTransaction: (tx: Omit<Transaction, 'id'> & { id?: string }) => boolean;
  onTransferFunds: (
    amount: number,
    fromAccountId: string,
    toAccountId: string,
    description: string,
    options?: { adminFee?: number; date?: string }
  ) => boolean | void;
  onOpenFullTransactionForm: () => void;
}

export const AppGlobalModals: React.FC<AppGlobalModalsProps> = ({
  currentUser,
  canWrite,
  showOnboarding,
  onCloseOnboarding,
  showSecurityModal,
  onCloseSecurityModal,
  onAccountDeleted,
  showAuditLogModal,
  onCloseAuditLogModal,
  showBackupModal,
  onCloseBackupModal,
  showIntegrityModal,
  onCloseIntegrityModal,
  isBatchPriceModalOpen,
  onCloseBatchPriceModal,
  isGlobalSearchOpen,
  onCloseGlobalSearch,
  showQuickAddModal,
  onCloseQuickAddModal,
  transactions,
  accounts,
  accountsWithIcons,
  budgets,
  debts,
  investments,
  fixedAssets,
  emergencyConfig,
  emergencyTransactions,
  masterCategories,
  recurringTransactions,
  savingsGoals,
  kprPresets,
  kprCoaMapping,
  investmentGoals,
  referenceCatalog,
  monthlyClosings,
  sourceDocuments,
  auditPreparationItems,
  categorizationRules,
  fxRates,
  uiMode,
  quickAddPresets,
  ledgerScanResult,
  currentNetWorthForValuation,
  onRestoreData,
  onOpenResetModal,
  onRescanLedger,
  onUpdateAccounts,
  onUpdateTransactions,
  onUpdateMasterCategories,
  onApplyBatchUpdates,
  onNavigateToInvestments,
  onSelectGlobalSearchResult,
  onUpdateQuickAddPresets,
  onAddTransaction,
  onTransferFunds,
  onOpenFullTransactionForm,
}) => {
  return (
    <Suspense fallback={null}>
      {showOnboarding && (
        <OnboardingModal
          isOpen={showOnboarding}
          onClose={onCloseOnboarding}
          username={currentUser ? currentUser.fullName : ''}
        />
      )}

      {showSecurityModal && (
        <AccountSecurityModal
          isOpen={showSecurityModal}
          onClose={onCloseSecurityModal}
          currentUser={currentUser}
          onAccountDeleted={onAccountDeleted}
        />
      )}

      {showAuditLogModal && (
        <AuditLogModal
          isOpen={showAuditLogModal}
          onClose={onCloseAuditLogModal}
          userId={
            currentUser
              ? currentUser.uid || currentUser.id || `user-${currentUser.username}`
              : 'anonymous'
          }
          userDisplayName={currentUser?.fullName || currentUser?.username}
        />
      )}

      {showBackupModal && (
        <BackupDataModal
          isOpen={showBackupModal}
          onClose={onCloseBackupModal}
          currentUser={currentUser}
          appData={{
            transactions,
            accounts,
            budgets,
            debts,
            investments,
            fixedAssets,
            emergencyConfig,
            emergencyTransactions,
            journalEntries: [],
            journalLines: [],
            masterCategories,
            recurringTransactions,
            savingsGoals,
            kprPresets,
            kprCoaMapping,
            investmentGoals,
            referenceCatalog,
            monthlyClosings,
            sourceDocuments,
            auditPreparationItems,
            categorizationRules,
            fxRates,
            uiMode,
          }}
          onRestoreData={onRestoreData}
          onOpenResetModal={onOpenResetModal}
        />
      )}

      {showIntegrityModal && (
        <AccountingIntegrityModal
          isOpen={showIntegrityModal}
          onClose={onCloseIntegrityModal}
          accounts={accounts}
          transactions={transactions}
          masterCategories={masterCategories}
          ledgerScanResult={ledgerScanResult}
          onRescanLedger={onRescanLedger}
          onUpdateAccounts={(updatedAccs) => onUpdateAccounts(updatedAccs)}
          onUpdateTransactions={(updatedTxs) => onUpdateTransactions(updatedTxs)}
          onHarmonize={(_updatedAccs, missingCategories) => {
            if (missingCategories.length > 0) {
              const updatedTree = JSON.parse(JSON.stringify(masterCategories)) as CategoryNode[];
              const expGroup = updatedTree.find(
                (n) => n.id === 'cat-exp' || n.name.toLowerCase().includes('pengeluaran')
              );
              if (expGroup && expGroup.children) {
                const otherGroup = expGroup.children.find((c) =>
                  c.name.toLowerCase().includes('lain')
                );
                missingCategories.forEach((catName) => {
                  const newNode: CategoryNode = {
                    id: `cat-auto-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
                    name: catName,
                    type: 'item',
                    transactionType: 'expense',
                  };
                  if (otherGroup && otherGroup.children) {
                    otherGroup.children.push(newNode);
                  } else if (expGroup.children) {
                    expGroup.children.push(newNode);
                  }
                });
                onUpdateMasterCategories(updatedTree);
              }
            }
            onRescanLedger();
            recordAuditEvent({
              domain: 'master_data',
              action: 'master_data.harmonized',
              summary: `Penyelarasan kategori selesai (${missingCategories.length} kategori baru ditambahkan).`,
              metadata: { addedCategories: missingCategories.length },
            });
            onCloseIntegrityModal();
            showToast({
              type: 'success',
              title: 'Kategori Diselaraskan',
              message: 'Master Kategori dan relasi transaksi berhasil diselaraskan.',
            });
          }}
          onApplyAdjustmentEntries={(adjEntries) => {
            const newTransactions: Transaction[] = adjEntries.map((e, idx) => ({
              ...e,
              amount: normalizeAbsAmount(e.amount),
              id: `tx-adj-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
            }));

            onUpdateTransactions((prev) => [...prev, ...newTransactions]);
            onUpdateAccounts((prevAccounts) =>
              applyTransactionsToAccounts(prevAccounts, newTransactions, 'apply')
            );
          }}
        />
      )}

      {isBatchPriceModalOpen && (
        <BatchInvestmentPriceModal
          isOpen={isBatchPriceModalOpen}
          onClose={onCloseBatchPriceModal}
          investments={investments}
          currentNetWorth={currentNetWorthForValuation}
          onApplyBatchUpdates={onApplyBatchUpdates}
          onNavigateToInvestments={onNavigateToInvestments}
        />
      )}

      {isGlobalSearchOpen && (
        <GlobalSearchModal
          isOpen={isGlobalSearchOpen}
          onClose={onCloseGlobalSearch}
          transactions={transactions}
          accounts={accountsWithIcons}
          onSelectResult={onSelectGlobalSearchResult}
        />
      )}

      {showQuickAddModal && canWrite && (
        <QuickTransactionModal
          isOpen={showQuickAddModal}
          onClose={onCloseQuickAddModal}
          accounts={accountsWithIcons}
          masterCategories={masterCategories}
          recentTransactions={transactions}
          quickAddPresets={quickAddPresets}
          onUpdateQuickAddPresets={onUpdateQuickAddPresets}
          onAddTransaction={onAddTransaction}
          onTransferFunds={onTransferFunds}
          onOpenFullForm={onOpenFullTransactionForm}
        />
      )}
    </Suspense>
  );
};
