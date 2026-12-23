import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import {
  Account,
  EmergencyFundTransaction,
  MonthlyClosingStatement,
  RecurringTransaction,
  Transaction,
} from '../types';
import type { CategoryNode } from '../categoryHierarchy';
import { resolveCategoryIdByName } from '../categoryHierarchy';
import type { ImportedTransactionInput } from '../components/modals/BankStatementImportModal';
import type { ResolvedStatementFormat } from '../utils/statementImporter';
import {
  applyAccountBalanceChange,
  applyTransactionsToAccounts,
  getTransactionAccountDelta,
  normalizeAbsAmount,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import {
  applyCompensatingUndoToState,
  applySingleTransactionDelete,
  applySingleTransactionEdit,
  computeCompensatingUndoPatchFromBeforeAfter,
  LedgerDomainState,
  TransactionEditPatch,
} from '../utils/transactionEditAndUndo';
import {
  applyBulkEditToTransactions,
  buildReimbursementSettlement,
  BulkEditTransactionPatch,
} from '../utils/smartWorkflowEngine';
import { findLockedClosingForDate } from '../utils/periodLockGuard';
import { recordAuditEvent } from '../utils/auditLogger';
import { formatCurrencyIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import type { WorkspacePermissionAction } from '../utils/workspaceEntityEngine';

interface UseWorkspaceTransactionWorkflowHandlersParams {
  accounts: Account[];
  transactions: Transaction[];
  recurringTransactions: RecurringTransaction[];
  masterCategories: CategoryNode[];
  monthlyClosings: MonthlyClosingStatement[];
  liveLedgerStateRef: MutableRefObject<LedgerDomainState>;
  applyLedgerState: (next: LedgerDomainState) => void;
  setTransactions: Dispatch<SetStateAction<Transaction[]>>;
  setAccounts: Dispatch<SetStateAction<Account[]>>;
  setEmergencyTransactions: Dispatch<SetStateAction<EmergencyFundTransaction[]>>;
  setRecurringTransactions: Dispatch<SetStateAction<RecurringTransaction[]>>;
  handleAddTransaction: (tx: Omit<Transaction, 'id'> & { id?: string }) => boolean;
  canPerform: (action: WorkspacePermissionAction) => boolean;
  requireWritePermission: (actionDesc: string) => boolean;
  generateUniqueId: (prefix: string) => string;
}

export function createWorkspaceTransactionWorkflowHandlers({
  accounts,
  transactions,
  recurringTransactions,
  masterCategories,
  monthlyClosings,
  liveLedgerStateRef,
  applyLedgerState,
  setTransactions,
  setAccounts,
  setEmergencyTransactions,
  setRecurringTransactions,
  handleAddTransaction,
  canPerform,
  requireWritePermission,
  generateUniqueId,
}: UseWorkspaceTransactionWorkflowHandlersParams) {
  const handleBatchImportTransactions = (
    rows: ImportedTransactionInput[],
    meta: { sourceFormat: ResolvedStatementFormat; accountId: string }
  ): { importedCount: number; blockedCount: number } => {
    const nowTs = Date.now();
    const createdTxs: Transaction[] = [];
    const createdEmergencyTxs: EmergencyFundTransaction[] = [];
    const deltaByAccount = new Map<string, number>();
    let blockedCount = 0;

    rows.forEach((row, idx) => {
      const amt = normalizeAbsAmount(row.amount);
      if (amt <= 0 || !row.date || !row.accountId) return;

      const lockedPeriod = findLockedClosingForDate(row.date, monthlyClosings);
      if (lockedPeriod) {
        blockedCount++;
        return;
      }

      const txId = `tx-imp-${nowTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      const isEmergencyAddition =
        row.category === 'Tabungan Darurat' && row.type === 'saving';
      const isEmergencyReduction = row.category === 'Pencairan Dana Darurat';
      const linkedEmergencyTxId =
        isEmergencyAddition || isEmergencyReduction
          ? `etx-imp-${nowTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`
          : undefined;

      const importedCatId = resolveCategoryIdByName(row.category, masterCategories, row.type);
      const tx: Transaction = {
        id: txId,
        date: row.date,
        accountId: row.accountId,
        type: row.type,
        category: row.category,
        ...(importedCatId ? { categoryId: importedCatId } : {}),
        description: row.description.trim() || row.category,
        amount: amt,
        ...(linkedEmergencyTxId ? { linkedEmergencyTxId } : {}),
        ...(row.isReimbursable ? { isReimbursable: true } : {}),
        ...(row.reimbursementStatus ? { reimbursementStatus: row.reimbursementStatus } : {}),
        ...(row.reimbursementCounterparty ? { reimbursementCounterparty: row.reimbursementCounterparty } : {}),
        ...(row.matchedRuleId ? { matchedRuleId: row.matchedRuleId } : {}),
      };

      createdTxs.push(tx);
      const delta = getTransactionAccountDelta(tx);
      deltaByAccount.set(tx.accountId, (deltaByAccount.get(tx.accountId) || 0) + delta);

      if (linkedEmergencyTxId && (isEmergencyAddition || isEmergencyReduction)) {
        const sourceAcc = accounts.find((a) => a.id === tx.accountId);
        createdEmergencyTxs.push({
          id: linkedEmergencyTxId,
          date: tx.date,
          type: isEmergencyAddition ? 'addition' : 'reduction',
          amount: tx.amount,
          location: sourceAcc ? sourceAcc.name : 'Rekening Utama',
          description: tx.description,
          linkedTransactionId: tx.id,
        });
      }
    });

    if (createdTxs.length > 0) {
      setTransactions((prev) => [...createdTxs, ...prev]);

      setAccounts((prevAccounts) =>
        prevAccounts.map((acc) => {
          const totalDelta = deltaByAccount.get(acc.id);
          if (!totalDelta) return acc;
          return applyAccountBalanceChange(acc, totalDelta);
        })
      );

      if (createdEmergencyTxs.length > 0) {
        setEmergencyTransactions((prev) => [...prev, ...createdEmergencyTxs]);
      }

      const targetAcc = accounts.find((a) => a.id === meta.accountId);
      recordAuditEvent({
        domain: 'transaction',
        action: 'statement.batch_import',
        severity: 'info',
        summary: `Impor mutasi (${meta.sourceFormat}): ${createdTxs.length} transaksi ditambahkan ke ${targetAcc?.name || meta.accountId}.`,
        metadata: {
          sourceFormat: meta.sourceFormat,
          accountId: meta.accountId,
          importedCount: createdTxs.length,
          blockedCount,
        },
      });

      showToast({
        type: blockedCount > 0 ? 'warning' : 'success',
        title: `${createdTxs.length} Transaksi Mutasi Diimpor`,
        message:
          blockedCount > 0
            ? `${createdTxs.length} transaksi berhasil masuk jurnal ${targetAcc?.name || ''}, ${blockedCount} baris dilewati karena periode terkunci.`
            : `Seluruh ${createdTxs.length} transaksi berhasil ditambahkan ke jurnal dan saldo ${targetAcc?.name || 'rekening'} telah diperbarui.`,
        duration: 5500,
      });
    } else if (blockedCount > 0) {
      showToast({
        type: 'warning',
        title: 'Impor Diblokir Periode Terkunci',
        message: `${blockedCount} baris tidak dapat diimpor karena berada pada periode tutup buku yang terkunci.`,
        duration: 6000,
      });
    }

    return { importedCount: createdTxs.length, blockedCount };
  };

  const handleEditTransaction = (
    txId: string,
    patch: TransactionEditPatch
  ): { ok: boolean; error?: string } => {
    if (!canPerform('write_transaction')) {
      const msg = 'Peran Auditor (hanya-baca) tidak diizinkan mengubah transaksi.';
      showToast({ type: 'warning', title: 'Mode Auditor (Hanya Baca)', message: msg, duration: 4500 });
      return { ok: false, error: msg };
    }
    const currentState = liveLedgerStateRef.current;
    const existing = currentState.transactions.find((t) => t.id === txId);
    if (!existing) return { ok: false, error: 'Transaksi tidak ditemukan.' };

    const oldLocked = findLockedClosingForDate(existing.date, monthlyClosings);
    const newLocked = findLockedClosingForDate(patch.date, monthlyClosings);
    const locked = oldLocked || newLocked;
    if (locked) {
      const msg = `Periode ${locked.closingNumber} (${locked.periodKey}) sudah ditutup (Done). Buka kembali periode di Tutup Buku untuk mengedit transaksi ini.`;
      showToast({
        type: 'warning',
        title: `Periode ${locked.closingNumber} Terkunci`,
        message: msg,
        duration: 6000,
      });
      return { ok: false, error: msg };
    }

    const res = applySingleTransactionEdit(currentState, txId, patch, masterCategories);
    if (!res.ok || !res.nextState || !res.updatedTx) {
      return { ok: false, error: res.error || 'Gagal memperbarui transaksi.' };
    }

    applyLedgerState(res.nextState);
    recordAuditEvent({
      domain: 'transaction',
      action: 'transaction.edited',
      severity: 'info',
      summary: `Mengedit transaksi "${res.updatedTx.description}" (${formatCurrencyIDR(res.updatedTx.amount)}).`,
      entityId: txId,
      metadata: {
        oldAmount: res.previousTx?.amount,
        newAmount: res.updatedTx.amount,
        oldDate: res.previousTx?.date,
        newDate: res.updatedTx.date,
        oldCategory: res.previousTx?.category,
        newCategory: res.updatedTx.category,
      },
    });
    showToast({
      type: 'success',
      title: 'Transaksi Diperbarui',
      message: `"${res.updatedTx.description}" (${formatCurrencyIDR(res.updatedTx.amount)}) berhasil disimpan dan saldo terkait telah disesuaikan.`,
    });
    return { ok: true };
  };

  const handleDeleteTransaction = (
    id: string,
    options?: { silentUndoToast?: boolean }
  ): boolean => {
    if (!canPerform('write_transaction')) {
      showToast({
        type: 'warning',
        title: 'Mode Auditor (Hanya Baca)',
        message: 'Peran Auditor tidak diizinkan menghapus transaksi.',
        duration: 4500,
      });
      return false;
    }
    const beforeState = liveLedgerStateRef.current;
    const targetTx = beforeState.transactions.find((t) => t.id === id);
    if (!targetTx) return false;

    const lockedPeriod = findLockedClosingForDate(targetTx.date, monthlyClosings);
    if (lockedPeriod) {
      recordAuditEvent({
        domain: 'closing_audit',
        action: 'period_lock.blocked_delete',
        severity: 'warning',
        summary: `Penghapusan transaksi ${targetTx.date} diblokir oleh periode terkunci ${lockedPeriod.closingNumber}.`,
        entityId: id,
        metadata: { date: targetTx.date, closingNumber: lockedPeriod.closingNumber },
      });
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Transaksi bertanggal ${targetTx.date} tidak dapat dihapus karena periode ${lockedPeriod.periodKey} sudah ditutup (Done). Buka kembali periode di Tutup Buku & Paket Audit untuk melakukan koreksi.`,
        duration: 6000,
      });
      return false;
    }

    const deleteRes = applySingleTransactionDelete(beforeState, id);
    if (!deleteRes.deleted) return false;

    const safeTxAmount = normalizeAbsAmount(targetTx.amount);
    const undoPatch = computeCompensatingUndoPatchFromBeforeAfter(beforeState, deleteRes.nextState);
    applyLedgerState(deleteRes.nextState);

    recordAuditEvent({
      domain: 'transaction',
      action: 'transaction.deleted',
      severity: 'warning',
      summary: `Menghapus transaksi ${targetTx.type} (${targetTx.category}) sebesar ${formatCurrencyIDR(safeTxAmount)}.`,
      entityId: id,
      metadata: {
        type: targetTx.type,
        category: targetTx.category,
        amount: safeTxAmount,
        date: targetTx.date,
      },
    });

    if (!options?.silentUndoToast) {
      showToast({
        type: 'info',
        title: 'Transaksi Dihapus',
        message: `${targetTx.description || targetTx.category} (${formatCurrencyIDR(safeTxAmount)}) berhasil dihapus.`,
        duration: 6000,
        action: {
          label: 'Urungkan (Undo)',
          onClick: () => {
            const restored = applyCompensatingUndoToState(liveLedgerStateRef.current, undoPatch);
            applyLedgerState(restored);
            recordAuditEvent({
              domain: 'transaction',
              action: 'transaction.delete_undone',
              severity: 'info',
              summary: `Membatalkan penghapusan transaksi ${targetTx.category} (${formatCurrencyIDR(safeTxAmount)}) dengan kompensasi aman.`,
              entityId: targetTx.id,
            });
            showToast({
              type: 'success',
              title: 'Penghapusan Dibatalkan',
              message: `Transaksi "${targetTx.description || targetTx.category}" dan saldo terkait telah dipulihkan tanpa menimpa perubahan lain.`,
            });
          },
        },
      });
    }

    return true;
  };

  const handleTransferFunds = (
    amount: number,
    fromAccountId: string,
    toAccountId: string,
    description: string,
    options?: {
      adminFee?: number;
      date?: string;
    }
  ): boolean => {
    const dateStr = options?.date || toLocalYYYYMMDD();

    const lockedPeriod = findLockedClosingForDate(dateStr, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Mutasi dana bertanggal ${dateStr} diblokir karena periode ${lockedPeriod.periodKey} sudah ditutup (Done).`,
        duration: 5000,
      });
      return false;
    }

    const outTxId = `${generateUniqueId('tx')}-out`;
    const inTxId = `${generateUniqueId('tx')}-in`;

    const fromAcc = accounts.find((a) => a.id === fromAccountId);
    const toAcc = accounts.find((a) => a.id === toAccountId);

    const rawTransferAmt = Number(amount);
    const normalizedTransferAmt = Number.isFinite(rawTransferAmt) ? Math.abs(rawTransferAmt) : 0;
    const rawFee = Number(options?.adminFee || 0);
    const normalizedAdminFee = Number.isFinite(rawFee) && rawFee > 0 ? Math.abs(rawFee) : 0;
    if (!fromAcc || !toAcc || normalizedTransferAmt <= 0) return false;

    const transferCatId = resolveCategoryIdByName('Transfer Antar Akun', masterCategories, 'asset');
    const outTx: Transaction = {
      id: outTxId,
      date: dateStr,
      accountId: fromAccountId,
      linkedAccountId: toAccountId,
      type: 'expense',
      category: 'Mutasi Keluar',
      ...(transferCatId ? { categoryId: transferCatId } : {}),
      description: `${description} (Ke ${toAcc.name})`,
      amount: normalizedTransferAmt,
    };

    const inTx: Transaction = {
      id: inTxId,
      date: dateStr,
      accountId: toAccountId,
      linkedAccountId: fromAccountId,
      type: 'income',
      category: 'Mutasi Masuk',
      ...(transferCatId ? { categoryId: transferCatId } : {}),
      description: `${description} (Dari ${fromAcc.name})`,
      amount: normalizedTransferAmt,
    };

    const createdTxs: Transaction[] = [outTx, inTx];
    if (normalizedAdminFee > 0) {
      const feeCatId = resolveCategoryIdByName('Biaya Admin', masterCategories, 'expense');
      const feeTx: Transaction = {
        id: `${generateUniqueId('tx')}-fee`,
        date: dateStr,
        accountId: fromAccountId,
        type: 'expense',
        category: 'Biaya Admin',
        ...(feeCatId ? { categoryId: feeCatId } : {}),
        description: `Biaya Admin ${description} (Ke ${toAcc.name})`,
        amount: normalizedAdminFee,
      };
      createdTxs.push(feeTx);
    }

    setTransactions((prev) => [...createdTxs, ...prev]);
    setAccounts((prevAccounts) => applyTransactionsToAccounts(prevAccounts, createdTxs, 'apply'));
    return true;
  };

  const handleAddRecurringTransaction = (recData: Omit<RecurringTransaction, 'id'>) => {
    const recCatId =
      recData.categoryId ||
      resolveCategoryIdByName(recData.category, masterCategories, recData.type);
    const newRec: RecurringTransaction = {
      ...recData,
      ...(recCatId ? { categoryId: recCatId } : {}),
      id: generateUniqueId('rec'),
    };
    setRecurringTransactions((prev) => [...prev, newRec]);
  };

  const handleUpdateRecurringTransaction = (updatedRec: RecurringTransaction) => {
    const recCatId =
      updatedRec.categoryId ||
      resolveCategoryIdByName(updatedRec.category, masterCategories, updatedRec.type);
    const enriched = recCatId ? { ...updatedRec, categoryId: recCatId } : updatedRec;
    setRecurringTransactions((prev) =>
      prev.map((r) => (r.id === updatedRec.id ? enriched : r))
    );
  };

  const handleDeleteRecurringTransaction = (id: string) => {
    setRecurringTransactions((prev) => prev.filter((r) => r.id !== id));
  };

  const handleToggleRecurringTransaction = (id: string) => {
    setRecurringTransactions((prev) =>
      prev.map((r) => (r.id === id ? { ...r, isActive: !r.isActive } : r))
    );
  };

  const handleManualRunRecurringTransaction = (id: string) => {
    const target = recurringTransactions.find((r) => r.id === id);
    if (!target) return;

    const dateStr = toLocalYYYYMMDD();
    const lockedPeriod = findLockedClosingForDate(dateStr, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Transaksi berulang bertanggal ${dateStr} tidak dapat dijalankan karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }

    const newTx: Transaction = {
      id: generateUniqueId('tx-rec'),
      date: dateStr,
      accountId: target.accountId,
      type: target.type,
      category: target.category,
      description: `[Jadwal Otomatis] ${target.title}${target.description ? ` - ${target.description}` : ''}`,
      amount: normalizeAbsAmount(target.amount),
    };

    setTransactions((prev) => [newTx, ...prev]);

    setAccounts((prevAccounts) =>
      prevAccounts.map((acc) => {
        if (acc.id === target.accountId) {
          return applyAccountBalanceChange(acc, getTransactionAccountDelta(newTx));
        }
        return acc;
      })
    );

    setRecurringTransactions((prev) =>
      prev.map((r) => (r.id === id ? { ...r, lastProcessedDate: dateStr } : r))
    );
  };

  const handleSettleRecurringBill = (
    id: string,
    overrides?: { amount?: number; accountId?: string; date?: string }
  ): boolean => {
    const target = recurringTransactions.find((r) => r.id === id);
    if (!target) return false;

    const dateStr = overrides?.date || toLocalYYYYMMDD();
    const lockedPeriod = findLockedClosingForDate(dateStr, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Tagihan rutin bertanggal ${dateStr} tidak dapat dibayar karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return false;
    }

    const effectiveAccountId = overrides?.accountId || target.accountId;
    const effectiveAmount = normalizeAbsAmount(
      overrides?.amount !== undefined ? overrides.amount : target.amount
    );
    if (effectiveAmount <= 0) return false;

    const recPayCatId =
      target.categoryId ||
      resolveCategoryIdByName(target.category, masterCategories, target.type);
    const newTx: Transaction = {
      id: generateUniqueId('tx-rec'),
      date: dateStr,
      accountId: effectiveAccountId,
      type: target.type,
      category: target.category,
      ...(recPayCatId ? { categoryId: recPayCatId } : {}),
      description: `[Jadwal Otomatis] ${target.title}${target.description ? ` - ${target.description}` : ''}`,
      amount: effectiveAmount,
    };

    setTransactions((prev) => [newTx, ...prev]);
    setAccounts((prevAccounts) =>
      prevAccounts.map((acc) => {
        if (acc.id === effectiveAccountId) {
          return applyAccountBalanceChange(acc, getTransactionAccountDelta(newTx));
        }
        return acc;
      })
    );
    setRecurringTransactions((prev) =>
      prev.map((r) => (r.id === id ? { ...r, lastProcessedDate: dateStr } : r))
    );
    return true;
  };

  const handleBatchUpdateCategories = (updates: { id: string; category: string }[]) => {
    if (!updates || updates.length === 0) return;
    const updateMap = new Map(updates.map((u) => [u.id, u.category]));
    let skippedLocked = 0;
    setTransactions((prev) =>
      prev.map((tx) => {
        const newCat = updateMap.get(tx.id);
        if (newCat) {
          if (findLockedClosingForDate(tx.date, monthlyClosings)) {
            skippedLocked += 1;
            return tx;
          }
          const nextCatId = resolveCategoryIdByName(newCat, masterCategories, tx.type);
          return { ...tx, category: newCat, ...(nextCatId ? { categoryId: nextCatId } : {}) };
        }
        return tx;
      })
    );
    if (skippedLocked > 0) {
      showToast({
        type: 'warning',
        title: 'Sebagian Transaksi Dilewati (Periode Terkunci)',
        message: `${skippedLocked} transaksi berada di bulan yang sudah ditutup (Done) sehingga kategorinya tetap dipertahankan.`,
        duration: 5000,
      });
    }
  };

  const handleBulkEditTransactions = (
    selectedIds: string[],
    patch: BulkEditTransactionPatch
  ): number => {
    const res = applyBulkEditToTransactions(
      transactions,
      selectedIds,
      patch,
      new Date().toISOString(),
      masterCategories
    );
    if (res.updatedCount > 0) {
      setTransactions(res.transactions);
      if (patch.accountId) {
        setAccounts((prev) => applyTransactionsToAccounts(prev, res.transactions));
      }
    }
    return res.updatedCount;
  };

  const handleBulkDeleteTransactions = (selectedIds: string[]): number => {
    if (!canPerform('write_transaction')) {
      showToast({
        type: 'warning',
        title: 'Mode Auditor (Hanya Baca)',
        message: 'Peran Auditor tidak diizinkan menghapus transaksi.',
        duration: 4500,
      });
      return 0;
    }
    const beforeState = liveLedgerStateRef.current;
    let workingState = beforeState;
    let deleted = 0;

    for (const id of selectedIds) {
      const tx = workingState.transactions.find((t) => t.id === id);
      if (!tx) continue;
      if (findLockedClosingForDate(tx.date, monthlyClosings)) continue;
      const res = applySingleTransactionDelete(workingState, id);
      if (res.deleted) {
        workingState = res.nextState;
        deleted += 1;
      }
    }

    if (deleted > 0) {
      const undoPatch = computeCompensatingUndoPatchFromBeforeAfter(beforeState, workingState);
      applyLedgerState(workingState);
      recordAuditEvent({
        domain: 'transaction',
        action: 'transaction.bulk_deleted',
        severity: 'warning',
        summary: `Menghapus massal ${deleted} transaksi sekaligus.`,
        metadata: { deletedCount: deleted },
      });
      showToast({
        type: 'info',
        title: `${deleted} Transaksi Dihapus`,
        message: 'Saldo rekening dan entitas terkait telah direkonsiliasi.',
        duration: 6000,
        action: {
          label: 'Urungkan (Undo)',
          onClick: () => {
            const restored = applyCompensatingUndoToState(liveLedgerStateRef.current, undoPatch);
            applyLedgerState(restored);
            recordAuditEvent({
              domain: 'transaction',
              action: 'transaction.bulk_delete_undone',
              severity: 'info',
              summary: `Membatalkan penghapusan massal ${deleted} transaksi.`,
              metadata: { restoredCount: deleted },
            });
            showToast({
              type: 'success',
              title: 'Hapus Massal Dibatalkan',
              message: `${deleted} transaksi dan seluruh saldo terkait berhasil dipulihkan.`,
            });
          },
        },
      });
    }

    return deleted;
  };

  const handleSettleReimbursement = (sourceTx: Transaction, receivingAccountId: string) => {
    const built = buildReimbursementSettlement(
      sourceTx,
      receivingAccountId,
      toLocalYYYYMMDD(),
      masterCategories
    );
    const settlementId = generateUniqueId('tx-reimb');
    const ok = handleAddTransaction({
      id: settlementId,
      ...built.settlementTransaction,
    });
    if (ok) {
      setTransactions((prev) =>
        prev.map((tx) =>
          tx.id === sourceTx.id
            ? {
                ...tx,
                ...built.updatedSourcePatch,
                reimbursedTransactionId: settlementId,
              }
            : tx
        )
      );
      showToast({
        type: 'success',
        title: 'Talangan Lunas & Dicatat',
        message: `Penggantian ${formatCurrencyIDR(Math.abs(sourceTx.amount))} masuk ke dompet (Piutang Talangan Lunas).`,
      });
    }
  };

  const handleSaveTransactionReceipt = (
    txId: string,
    receipt: {
      receiptImageDataUrl?: string;
      receiptStorageKey?: string;
      receiptStorageProvider?: 'inline_base64' | 'server_blob' | 'r2' | 's3' | 'local_encrypted';
      receiptFileName?: string;
      receiptAttachedAt?: string;
      receiptNote?: string;
    }
  ) => {
    if (!requireWritePermission('mengubah bukti struk transaksi')) return;
    setTransactions((prev) =>
      prev.map((tx) =>
        tx.id === txId
          ? {
              ...tx,
              receiptImageDataUrl: receipt.receiptImageDataUrl,
              receiptStorageKey: receipt.receiptStorageKey,
              receiptStorageProvider: receipt.receiptStorageProvider,
              receiptFileName: receipt.receiptFileName,
              receiptAttachedAt: receipt.receiptAttachedAt,
              receiptNote: receipt.receiptNote,
            }
          : tx
      )
    );
  };

  return {
    handleBatchImportTransactions,
    handleEditTransaction,
    handleDeleteTransaction,
    handleTransferFunds,
    handleAddRecurringTransaction,
    handleUpdateRecurringTransaction,
    handleDeleteRecurringTransaction,
    handleToggleRecurringTransaction,
    handleManualRunRecurringTransaction,
    handleSettleRecurringBill,
    handleBatchUpdateCategories,
    handleBulkEditTransactions,
    handleBulkDeleteTransactions,
    handleSettleReimbursement,
    handleSaveTransactionReceipt,
  };
}

export const useWorkspaceTransactionWorkflowHandlers = createWorkspaceTransactionWorkflowHandlers;
