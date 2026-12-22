import type React from 'react';
import {
  Account,
  CategoryBudget,
  EmergencyFundConfig,
  EmergencyFundTransaction,
  MonthlyClosingStatement,
  Transaction,
} from '../types';
import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  resolveCategoryIdByName,
} from '../categoryHierarchy';
import { getLiquidAccounts } from '../utils/accountingEngine';
import { recordAuditEvent } from '../utils/auditLogger';
import {
  applyBatchEnvelopeTransfers,
  applyEnvelopeTransfer,
  EnvelopeTransferInput,
} from '../utils/budgetBurnRateEngine';
import { formatCurrencyIDR } from '../utils/formatters';
import { findLockedClosingForDate } from '../utils/monthlyClosingAudit';
import { showToast } from '../utils/toast';

export interface UseBudgetAndEmergencyHandlersParams {
  budgets: CategoryBudget[];
  setBudgets: React.Dispatch<React.SetStateAction<CategoryBudget[]>>;
  masterCategories?: CategoryNode[];
  accounts: Account[];
  transactions: Transaction[];
  monthlyClosings: MonthlyClosingStatement[];
  emergencyTransactions: EmergencyFundTransaction[];
  setEmergencyConfig: React.Dispatch<React.SetStateAction<EmergencyFundConfig>>;
  setEmergencyTransactions: React.Dispatch<React.SetStateAction<EmergencyFundTransaction[]>>;
  handleAddTransaction: (tx: Omit<Transaction, 'id'>) => boolean;
  handleDeleteTransaction: (id: string) => boolean;
  generateUniqueId: (prefix: string) => string;
  requireWritePermission: (actionDesc: string) => boolean;
}

export function useBudgetAndEmergencyHandlers({
  budgets,
  setBudgets,
  masterCategories = DEFAULT_CATEGORY_HIERARCHY,
  accounts,
  transactions,
  monthlyClosings,
  emergencyTransactions,
  setEmergencyConfig,
  setEmergencyTransactions,
  handleAddTransaction,
  handleDeleteTransaction,
  generateUniqueId,
  requireWritePermission,
}: UseBudgetAndEmergencyHandlersParams) {
  const handleUpdateBudgetLimit = (category: string, newLimit: number) => {
    if (!requireWritePermission('mengubah batas anggaran')) return;
    setBudgets((prev) =>
      prev.map((b) => (b.category === category ? { ...b, limit: newLimit } : b))
    );
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.limit_updated',
      summary: `Batas anggaran "${category}" diperbarui menjadi ${formatCurrencyIDR(newLimit)}.`,
      metadata: { category, newLimit },
    });
  };

  const handleRebalanceBudgetEnvelope = (
    fromCategory: string,
    toCategory: string,
    amount: number
  ) => {
    if (!requireWritePermission('menggeser amplop anggaran')) return;
    const prevBudgets = budgets;
    const result = applyEnvelopeTransfer(budgets, fromCategory, toCategory, amount);
    if (!result.ok) {
      showToast({
        type: 'warning',
        title: 'Gagal Geser Amplop',
        message: result.error || 'Periksa kembali kategori sumber dan nominal amplop.',
      });
      return;
    }

    setBudgets(result.nextBudgets);
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.envelope_rebalanced',
      summary: `Geser amplop ${formatCurrencyIDR(result.appliedAmount)} dari "${fromCategory}" ke "${toCategory}".`,
      metadata: { fromCategory, toCategory, amount: result.appliedAmount },
    });
    showToast({
      type: 'success',
      title: 'Amplop Anggaran Digeser',
      message: `${formatCurrencyIDR(result.appliedAmount)} dipindahkan dari ${fromCategory} ke ${toCategory} tanpa mengubah total anggaran.`,
      duration: 6000,
      action: {
        label: 'Urungkan (Undo)',
        onClick: () => {
          setBudgets(prevBudgets);
          recordAuditEvent({
            domain: 'budget',
            action: 'budget.envelope_rebalance_undone',
            summary: `Membatalkan geser amplop ${formatCurrencyIDR(result.appliedAmount)} dari "${fromCategory}" ke "${toCategory}".`,
          });
          showToast({
            type: 'info',
            title: 'Pergeseran Amplop Dibatalkan',
            message: 'Batas amplop anggaran telah dikembalikan seperti semula.',
          });
        },
      },
    });
  };

  const handleBatchRebalanceEnvelopes = (transfers: EnvelopeTransferInput[]) => {
    if (!requireWritePermission('menyeimbangkan amplop anggaran')) return;
    if (transfers.length === 0) return;
    const prevBudgets = budgets;
    const result = applyBatchEnvelopeTransfers(budgets, transfers);
    if (result.appliedCount === 0) {
      showToast({
        type: 'warning',
        title: 'Tidak Ada Perpindahan Diterapkan',
        message: 'Limit amplop sumber tidak mencukupi untuk menerapkan saran.',
      });
      return;
    }

    setBudgets(result.nextBudgets);
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.envelope_batch_rebalanced',
      summary: `Menerapkan ${result.appliedCount} geser amplop (total ${formatCurrencyIDR(result.totalMoved)}).`,
      metadata: {
        appliedCount: result.appliedCount,
        totalMoved: result.totalMoved,
      },
    });
    showToast({
      type: 'success',
      title: 'Rebalance Amplop Selesai',
      message: `${result.appliedCount} perpindahan amplop (${formatCurrencyIDR(result.totalMoved)}) berhasil diterapkan.`,
      duration: 6000,
      action: {
        label: 'Urungkan (Undo)',
        onClick: () => {
          setBudgets(prevBudgets);
          recordAuditEvent({
            domain: 'budget',
            action: 'budget.envelope_batch_rebalance_undone',
            summary: `Membatalkan ${result.appliedCount} geser amplop (${formatCurrencyIDR(result.totalMoved)}).`,
          });
          showToast({
            type: 'info',
            title: 'Rebalance Amplop Dibatalkan',
            message: 'Batas semua amplop anggaran telah dikembalikan seperti semula.',
          });
        },
      },
    });
  };

  const handleAddBudgetCategory = (
    category: string,
    type: 'expense' | 'saving' | 'investment',
    limit: number
  ) => {
    if (!requireWritePermission('menambahkan kategori anggaran')) return;
    const resolvedCatId = resolveCategoryIdByName(category, masterCategories, type);
    const isExist = budgets.some(
      (b) =>
        (resolvedCatId && b.categoryId && b.categoryId === resolvedCatId) ||
        b.category.toLowerCase() === category.toLowerCase()
    );
    if (isExist) {
      showToast({
        type: 'warning',
        title: 'Kategori Sudah Terdaftar',
        message: `Kategori anggaran "${category}" sudah ada dalam daftar Anda.`,
      });
      return;
    }
    setBudgets((prev) => [
      ...prev,
      { category, ...(resolvedCatId ? { categoryId: resolvedCatId } : {}), type, limit },
    ]);
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.created',
      summary: `Menambahkan anggaran ${type} "${category}" (${formatCurrencyIDR(limit)}).`,
      metadata: { category, type, limit },
    });
  };

  const handleDeleteBudgetCategory = (category: string) => {
    if (!requireWritePermission('menghapus kategori anggaran')) return;
    setBudgets((prev) => prev.filter((b) => b.category !== category));
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.deleted',
      severity: 'warning',
      summary: `Menghapus kategori anggaran "${category}".`,
      metadata: { category },
    });
  };

  const handleUpdateEmergencyConfig = (config: EmergencyFundConfig) => {
    if (!requireWritePermission('memperbarui target dana darurat')) return;
    setEmergencyConfig(config);
    recordAuditEvent({
      domain: 'emergency_fund',
      action: 'emergency_fund.config_updated',
      summary: `Target dana darurat diperbarui (stabilitas: ${config.jobStability}, tanggungan: ${config.dependents}).`,
      metadata: {
        jobStability: config.jobStability,
        dependents: config.dependents,
        monthlyExpense: config.monthlyExpense,
      },
    });
    showToast({
      type: 'success',
      title: 'Target Dana Darurat Diperbarui',
      message: 'Kalkulasi target dana darurat Anda berhasil disimpan.',
    });
  };

  const handleAddEmergencyTx = (newEtx: Omit<EmergencyFundTransaction, 'id'>) => {
    if (!requireWritePermission('mencatat mutasi dana darurat')) return;
    const lockedPeriod = findLockedClosingForDate(newEtx.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Mutasi dana darurat bertanggal ${newEtx.date} diblokir karena periode ${lockedPeriod.periodKey} sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }
    const matchedAccount = getLiquidAccounts(accounts)[0] || accounts[0];
    if (matchedAccount) {
      handleAddTransaction({
        date: newEtx.date,
        accountId: matchedAccount.id,
        type: newEtx.type === 'addition' ? 'saving' : 'income',
        category: newEtx.type === 'addition' ? 'Tabungan Darurat' : 'Pencairan Dana Darurat',
        description: newEtx.description,
        amount: newEtx.amount,
      });
    } else {
      const etx: EmergencyFundTransaction = {
        ...newEtx,
        id: generateUniqueId('etx'),
      };
      setEmergencyTransactions((prev) => [...prev, etx]);
    }
  };

  const handleDeleteEmergencyTx = (id: string) => {
    if (!requireWritePermission('menghapus mutasi dana darurat')) return;
    const targetEtx = emergencyTransactions.find((et) => et.id === id);
    if (!targetEtx) return;

    const lockedPeriod = findLockedClosingForDate(targetEtx.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Mutasi dana darurat bertanggal ${targetEtx.date} tidak dapat dihapus karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }

    const linkedTx = transactions.find(
      (t) =>
        (targetEtx.linkedTransactionId && t.id === targetEtx.linkedTransactionId) ||
        t.linkedEmergencyTxId === id ||
        (!targetEtx.linkedTransactionId &&
          (t.category === 'Tabungan Darurat' || t.category === 'Pencairan Dana Darurat') &&
          t.amount === targetEtx.amount &&
          t.date === targetEtx.date)
    );

    if (linkedTx) {
      const deleted = handleDeleteTransaction(linkedTx.id);
      if (!deleted) return;
    } else {
      setEmergencyTransactions((prev) => prev.filter((et) => et.id !== id));
    }

    showToast({
      type: 'info',
      title: 'Mutasi Dana Darurat Dihapus',
      message: 'Catatan dana darurat dan jurnal rekening terkait telah dibatalkan.',
    });
  };

  return {
    handleUpdateBudgetLimit,
    handleRebalanceBudgetEnvelope,
    handleBatchRebalanceEnvelopes,
    handleAddBudgetCategory,
    handleDeleteBudgetCategory,
    handleUpdateEmergencyConfig,
    handleAddEmergencyTx,
    handleDeleteEmergencyTx,
  };
}
