import { Account, AccountType, Transaction } from '../../types';
import { normalizeAbsAmount } from '../dateAndAmountUtils';
import { normalizeLedgerDateYYYYMMDD } from './ledgerDateUtils';
import {
  applyAccountBalanceChange,
  getTransactionAccountDelta,
  isCreditAccount,
} from './accountBalanceEngine';

export interface OrphanTransactionIssue {
  transaction: Transaction;
  index: number;
  reason: 'missing_account_id' | 'account_not_found';
}

export interface DuplicateTransactionGroup {
  groupKey: string;
  kind: 'duplicate_id' | 'same_day_identical';
  keepIndex: number;
  duplicateIndices: number[];
  items: Array<{ transaction: Transaction; index: number }>;
  fingerprintLabel: string;
}

export interface LedgerIntegrityAuditResult {
  orphanTransactions: OrphanTransactionIssue[];
  duplicateIdGroups: DuplicateTransactionGroup[];
  sameDayDuplicateGroups: DuplicateTransactionGroup[];
  totalOrphans: number;
  totalDuplicateIdRows: number;
  totalSameDayDuplicateRows: number;
  totalIssues: number;
  isLedgerClean: boolean;
}

export function auditLedgerIntegrity(
  transactions: Transaction[],
  accounts: Account[]
): LedgerIntegrityAuditResult {
  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const safeAccounts = Array.isArray(accounts) ? accounts : [];
  const validAccountIds = new Set(safeAccounts.filter((a) => a && a.id).map((a) => a.id));

  const orphanTransactions: OrphanTransactionIssue[] = [];
  const byId = new Map<string, Array<{ transaction: Transaction; index: number }>>();
  const bySameDaySignature = new Map<string, Array<{ transaction: Transaction; index: number }>>();

  safeTxs.forEach((tx, index) => {
    if (!tx) return;

    if (!tx.isAdjustment) {
      const trimmedAccId = (tx.accountId || '').trim();
      if (!trimmedAccId) {
        orphanTransactions.push({
          transaction: tx,
          index,
          reason: 'missing_account_id',
        });
      } else if (!validAccountIds.has(trimmedAccId)) {
        orphanTransactions.push({
          transaction: tx,
          index,
          reason: 'account_not_found',
        });
      }
    }

    const txId = (tx.id || '').trim();
    if (txId) {
      const arr = byId.get(txId) || [];
      arr.push({ transaction: tx, index });
      byId.set(txId, arr);
    }

    const datePart = normalizeLedgerDateYYYYMMDD(tx.date);
    const accPart = (tx.accountId || '').trim();
    const typePart = tx.type || 'expense';
    const catPart = (tx.category || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const amtPart = Math.round(normalizeAbsAmount(tx.amount) * 100);
    const descPart = (tx.description || '').trim().replace(/\s+/g, ' ').toLowerCase();
    const adjPart = tx.isAdjustment ? 'adj' : 'std';
    const sig = `${datePart}|${accPart}|${typePart}|${catPart}|${amtPart}|${descPart}|${adjPart}`;
    const sigArr = bySameDaySignature.get(sig) || [];
    sigArr.push({ transaction: tx, index });
    bySameDaySignature.set(sig, sigArr);
  });

  const duplicateIdGroups: DuplicateTransactionGroup[] = [];
  const duplicateIdRowIndices = new Set<number>();

  byId.forEach((items, id) => {
    if (items.length > 1) {
      const keepIndex = items[0].index;
      const duplicateIndices = items.slice(1).map((it) => it.index);
      duplicateIndices.forEach((idx) => duplicateIdRowIndices.add(idx));
      const sample = items[0].transaction;
      const normalizedSampleDate = normalizeLedgerDateYYYYMMDD(sample.date) || sample.date;
      duplicateIdGroups.push({
        groupKey: `dup-id-${id}`,
        kind: 'duplicate_id',
        keepIndex,
        duplicateIndices,
        items,
        fingerprintLabel: `ID "${id}" · ${normalizedSampleDate} · ${sample.description || sample.category}`,
      });
    }
  });

  const sameDayDuplicateGroups: DuplicateTransactionGroup[] = [];
  bySameDaySignature.forEach((items, sig) => {
    if (items.length > 1) {
      const nonIdDupItems = items.filter((it) => !duplicateIdRowIndices.has(it.index));
      if (nonIdDupItems.length > 1) {
        const keepIndex = nonIdDupItems[0].index;
        const duplicateIndices = nonIdDupItems.slice(1).map((it) => it.index);
        const sample = nonIdDupItems[0].transaction;
        const normalizedSampleDate = normalizeLedgerDateYYYYMMDD(sample.date) || sample.date;
        sameDayDuplicateGroups.push({
          groupKey: `dup-sameday-${sig}`,
          kind: 'same_day_identical',
          keepIndex,
          duplicateIndices,
          items: nonIdDupItems,
          fingerprintLabel: `${normalizedSampleDate} · ${sample.category} · ${sample.description || sample.category}`,
        });
      }
    }
  });

  const totalOrphans = orphanTransactions.length;
  const totalDuplicateIdRows = duplicateIdGroups.reduce((s, g) => s + g.duplicateIndices.length, 0);
  const totalSameDayDuplicateRows = sameDayDuplicateGroups.reduce(
    (s, g) => s + g.duplicateIndices.length,
    0
  );
  const totalIssues = totalOrphans + totalDuplicateIdRows + totalSameDayDuplicateRows;

  return {
    orphanTransactions,
    duplicateIdGroups,
    sameDayDuplicateGroups,
    totalOrphans,
    totalDuplicateIdRows,
    totalSameDayDuplicateRows,
    totalIssues,
    isLedgerClean: totalIssues === 0,
  };
}

export function calculateAccountGLBalance(
  acc: Account,
  transactions: Transaction[]
): {
  startingBal: number;
  initialDebt: number;
  calculatedDelta: number;
  glCalculatedBalance: number;
  recordedBalance: number;
  difference: number;
  txCount: number;
} {
  let calculatedDelta = 0;
  let txCount = 0;

  (transactions || []).forEach((tx) => {
    if (!tx) return;
    if (tx.isAdjustment) {
      if (
        tx.adjustmentType === 'reconciliation' &&
        tx.accountId === acc.id &&
        tx.reconciliationEvidenceReference?.trim() &&
        tx.reconciliationEvidenceConfirmedAt?.trim()
      ) {
        txCount += 1;
        calculatedDelta +=
          tx.type === 'income' ? normalizeAbsAmount(tx.amount) : -normalizeAbsAmount(tx.amount);
      } else if (tx.adjustmentType === 'subledger_posting' && tx.accountId === acc.id) {
        if (tx.financialImpact) {
          txCount += 1;
          calculatedDelta +=
            tx.type === 'income' ? normalizeAbsAmount(tx.amount) : -normalizeAbsAmount(tx.amount);
        } else if (tx.coaDebitCode || tx.coaCreditCode) {
          const accCoa =
            acc.coaCode ||
            (acc.type === 'cash' ? '1100' : acc.type === 'e-wallet' ? '1300' : '1200');
          if (tx.coaDebitCode === accCoa || tx.coaCreditCode === accCoa) {
            txCount += 1;
            calculatedDelta +=
              tx.coaDebitCode === accCoa
                ? normalizeAbsAmount(tx.amount)
                : -normalizeAbsAmount(tx.amount);
          }
        } else {
          txCount += 1;
          calculatedDelta +=
            tx.type === 'income' ? normalizeAbsAmount(tx.amount) : -normalizeAbsAmount(tx.amount);
        }
      }
      return;
    }
    if (tx.accountId === acc.id) {
      txCount += 1;
      calculatedDelta += getTransactionAccountDelta(tx);
    } else if (
      isCreditAccount(acc) &&
      tx.linkedDebtAction === 'pay' &&
      tx.linkedDebtId === `acc-debt-${acc.id}`
    ) {
      txCount += 1;
      calculatedDelta += getTransactionAccountDelta({ type: 'income', amount: tx.amount });
    }
  });

  const rawStart = Number(acc?.startingBalance);
  const startingBal = Number.isFinite(rawStart) ? rawStart : 0;
  const initialDebt = isCreditAccount(acc) ? normalizeAbsAmount(acc?.initialDebt) : 0;
  const glCalculatedBalance = startingBal - initialDebt + calculatedDelta;
  const rawRecorded = Number(acc?.currentBalance);
  const recordedBalance = Number.isFinite(rawRecorded) ? rawRecorded : 0;
  const difference = recordedBalance - glCalculatedBalance;

  return {
    startingBal,
    initialDebt,
    calculatedDelta,
    glCalculatedBalance,
    recordedBalance,
    difference,
    txCount,
  };
}

export function reassignOrphanTransactionWithBalanceSync(
  transactions: Transaction[],
  accounts: Account[],
  txIndex: number,
  targetAccountId: string
): { updatedTransactions: Transaction[]; updatedAccounts: Account[]; changed: boolean } {
  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const safeAccounts = Array.isArray(accounts) ? accounts : [];
  const targetTx = safeTxs[txIndex];
  const targetAcc = safeAccounts.find((a) => a.id === targetAccountId);

  if (!targetTx || !targetAcc || targetTx.accountId === targetAccountId) {
    return { updatedTransactions: safeTxs, updatedAccounts: safeAccounts, changed: false };
  }

  const updatedTransactions = safeTxs.map((tx, idx) =>
    idx === txIndex ? { ...tx, accountId: targetAccountId } : tx
  );

  const delta = getTransactionAccountDelta(targetTx);
  if (delta === 0) {
    return { updatedTransactions, updatedAccounts: safeAccounts, changed: true };
  }

  const updatedAccounts = safeAccounts.map((acc) => {
    if (acc.id !== targetAccountId) return acc;
    return applyAccountBalanceChange(acc, delta);
  });

  return { updatedTransactions, updatedAccounts, changed: true };
}

export function removeDuplicateTransactionsWithBalanceSync(
  transactions: Transaction[],
  accounts: Account[],
  indicesToRemove: number[]
): { updatedTransactions: Transaction[]; updatedAccounts: Account[]; removedCount: number } {
  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const safeAccounts = Array.isArray(accounts) ? accounts : [];
  const removeSet = new Set(indicesToRemove.filter((i) => i >= 0 && i < safeTxs.length));

  if (removeSet.size === 0) {
    return { updatedTransactions: safeTxs, updatedAccounts: safeAccounts, removedCount: 0 };
  }

  const removedTxs = safeTxs.filter((_, idx) => removeSet.has(idx));
  const updatedTransactions = safeTxs.filter((_, idx) => !removeSet.has(idx));

  const affectedAccountIds = new Set<string>();
  removedTxs.forEach((t) => {
    if (!t || t.isAdjustment) return;
    if (t.accountId) affectedAccountIds.add(t.accountId);
    if (t.linkedDebtAction === 'pay' && t.linkedDebtId?.startsWith('acc-debt-')) {
      const linkedCreditAccId = t.linkedDebtId.replace('acc-debt-', '');
      if (linkedCreditAccId) affectedAccountIds.add(linkedCreditAccId);
    }
  });

  const updatedAccounts = safeAccounts.map((acc) => {
    if (!affectedAccountIds.has(acc.id)) return acc;
    const glBefore = calculateAccountGLBalance(acc, safeTxs);
    const glAfter = calculateAccountGLBalance(acc, updatedTransactions);

    if (Math.abs((acc.currentBalance || 0) - glAfter.glCalculatedBalance) < 1) {
      return acc;
    }

    const revertDelta = glAfter.glCalculatedBalance - glBefore.glCalculatedBalance;
    if (revertDelta === 0) return acc;
    return applyAccountBalanceChange(acc, revertDelta);
  });

  return {
    updatedTransactions,
    updatedAccounts,
    removedCount: removedTxs.length,
  };
}

export interface AccountCleanupImpactPreview {
  accountId: string;
  accountName: string;
  accountType: AccountType;
  currentBalance: number;
  netBalanceDelta: number;
  projectedBalance: number;
  affectedRowCount: number;
  glAlreadyExcludedCount: number;
}

export interface AnomalyCleanupPreviewResult {
  updatedTransactions: Transaction[];
  updatedAccounts: Account[];
  accountImpacts: AccountCleanupImpactPreview[];
  removedDuplicateCount: number;
  reassignedOrphanCount: number;
  deletedOrphanCount: number;
  totalAffectedRows: number;
}

export function previewSafeAnomalyCleanupImpact(
  transactions: Transaction[],
  accounts: Account[],
  params: {
    duplicateIndicesToRemove?: number[];
    orphanReassignments?: Array<{ txIndex: number; targetAccountId: string }>;
    orphanIndicesToDelete?: number[];
  }
): AnomalyCleanupPreviewResult {
  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const safeAccounts = Array.isArray(accounts) ? accounts : [];

  const dupSet = new Set(
    (params.duplicateIndicesToRemove || []).filter((i) => i >= 0 && i < safeTxs.length)
  );
  const delOrphanSet = new Set(
    (params.orphanIndicesToDelete || []).filter(
      (i) => i >= 0 && i < safeTxs.length && !dupSet.has(i)
    )
  );
  const reassignMap = new Map<number, string>();
  (params.orphanReassignments || []).forEach(({ txIndex, targetAccountId }) => {
    if (
      txIndex >= 0 &&
      txIndex < safeTxs.length &&
      !dupSet.has(txIndex) &&
      !delOrphanSet.has(txIndex) &&
      safeAccounts.some((a) => a.id === targetAccountId)
    ) {
      reassignMap.set(txIndex, targetAccountId);
    }
  });

  const removeCombinedSet = new Set<number>([...dupSet, ...delOrphanSet]);

  const orphanDeltaByAccount = new Map<string, number>();
  const touchedCountByAccount = new Map<string, number>();

  const txsWithReassign = safeTxs.map((tx, idx) => {
    const newAccId = reassignMap.get(idx);
    if (!newAccId || !tx || tx.accountId === newAccId) return tx;
    const delta = getTransactionAccountDelta(tx);
    if (delta !== 0) {
      orphanDeltaByAccount.set(newAccId, (orphanDeltaByAccount.get(newAccId) || 0) + delta);
    }
    touchedCountByAccount.set(newAccId, (touchedCountByAccount.get(newAccId) || 0) + 1);
    return { ...tx, accountId: newAccId };
  });

  const finalTransactions = txsWithReassign.filter((_, idx) => !removeCombinedSet.has(idx));
  const duplicateRowCountByAccount = new Map<string, number>();

  safeTxs.forEach((tx, idx) => {
    if (!tx || tx.isAdjustment) return;
    if (dupSet.has(idx)) {
      if (tx.accountId) {
        duplicateRowCountByAccount.set(
          tx.accountId,
          (duplicateRowCountByAccount.get(tx.accountId) || 0) + 1
        );
        touchedCountByAccount.set(tx.accountId, (touchedCountByAccount.get(tx.accountId) || 0) + 1);
      }
      if (tx.linkedDebtAction === 'pay' && tx.linkedDebtId?.startsWith('acc-debt-')) {
        const linkedCreditAccId = tx.linkedDebtId.replace('acc-debt-', '');
        if (linkedCreditAccId && linkedCreditAccId !== tx.accountId) {
          duplicateRowCountByAccount.set(
            linkedCreditAccId,
            (duplicateRowCountByAccount.get(linkedCreditAccId) || 0) + 1
          );
          touchedCountByAccount.set(
            linkedCreditAccId,
            (touchedCountByAccount.get(linkedCreditAccId) || 0) + 1
          );
        }
      }
    }
  });

  const accountImpacts: AccountCleanupImpactPreview[] = [];
  const updatedAccounts = safeAccounts.map((acc) => {
    const orphanDelta = orphanDeltaByAccount.get(acc.id) || 0;
    const hasDupRemoval = duplicateRowCountByAccount.has(acc.id);
    const hasOrphanChange = orphanDelta !== 0 || touchedCountByAccount.has(acc.id);

    if (!hasDupRemoval && !hasOrphanChange) return acc;

    let workingAcc = acc;
    let glAlreadyExcludedCount = 0;

    if (hasDupRemoval) {
      const glBefore = calculateAccountGLBalance(acc, safeTxs);
      const txsAfterDupRemovalOnly = safeTxs.filter((_, idx) => !dupSet.has(idx));
      const glAfterDupOnly = calculateAccountGLBalance(acc, txsAfterDupRemovalOnly);

      if (Math.abs((acc.currentBalance || 0) - glAfterDupOnly.glCalculatedBalance) < 1) {
        glAlreadyExcludedCount = duplicateRowCountByAccount.get(acc.id) || 0;
      } else {
        const revertDelta = glAfterDupOnly.glCalculatedBalance - glBefore.glCalculatedBalance;
        if (revertDelta !== 0) {
          workingAcc = applyAccountBalanceChange(workingAcc, revertDelta);
        }
      }
    }

    if (orphanDelta !== 0) {
      workingAcc = applyAccountBalanceChange(workingAcc, orphanDelta);
    }

    const rawCur = Number(acc?.currentBalance);
    const currentBalance = Number.isFinite(rawCur) ? rawCur : 0;
    const rawProj = Number(workingAcc?.currentBalance);
    const projectedBalance = Number.isFinite(rawProj) ? rawProj : 0;
    const netBalanceDelta = projectedBalance - currentBalance;
    const affectedRowCount = touchedCountByAccount.get(acc.id) || 0;

    if (affectedRowCount > 0 || netBalanceDelta !== 0) {
      accountImpacts.push({
        accountId: acc.id,
        accountName: acc.name,
        accountType: acc.type,
        currentBalance,
        netBalanceDelta,
        projectedBalance,
        affectedRowCount,
        glAlreadyExcludedCount,
      });
    }

    return workingAcc;
  });

  return {
    updatedTransactions: finalTransactions,
    updatedAccounts,
    accountImpacts,
    removedDuplicateCount: dupSet.size,
    reassignedOrphanCount: reassignMap.size,
    deletedOrphanCount: delOrphanSet.size,
    totalAffectedRows: dupSet.size + reassignMap.size + delOrphanSet.size,
  };
}

export interface ScannedLedgerAnomalyRow {
  rowKey: string;
  txIndex: number;
  transaction: Transaction;
  normalizedDate: string;
  kind: 'duplicate_id' | 'same_day_identical' | 'orphan_transaction';
  groupKey?: string;
  groupSize?: number;
  keepTxIndex?: number;
  orphanReason?: 'missing_account_id' | 'account_not_found';
  issueSummary: string;
}

export interface LedgerAnomalyScanResult {
  ledgerDuplicateIdGroups: DuplicateTransactionGroup[];
  ledgerSameDayDuplicateGroups: DuplicateTransactionGroup[];
  ledgerOrphanTransactions: OrphanTransactionIssue[];
  ledgerAnomalies: ScannedLedgerAnomalyRow[];
  totalLedgerDuplicates: number;
  totalLedgerOrphans: number;
  totalLedgerAnomalies: number;
  scannedAt: string;
}

export function scanLedgerAnomalies(
  transactions: Transaction[],
  accounts: Account[]
): LedgerAnomalyScanResult {
  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const ledgerAudit = auditLedgerIntegrity(safeTxs, accounts);
  const ledgerAnomalies: ScannedLedgerAnomalyRow[] = [];

  ledgerAudit.duplicateIdGroups.forEach((group) => {
    group.duplicateIndices.forEach((idx) => {
      const tx = safeTxs[idx];
      if (!tx) return;
      ledgerAnomalies.push({
        rowKey: `dup-id-${group.groupKey}-${idx}`,
        txIndex: idx,
        transaction: tx,
        normalizedDate: normalizeLedgerDateYYYYMMDD(tx.date) || tx.date,
        kind: 'duplicate_id',
        groupKey: group.groupKey,
        groupSize: group.items.length,
        keepTxIndex: group.keepIndex,
        issueSummary: `ID transaksi ganda (${tx.id})`,
      });
    });
  });

  ledgerAudit.sameDayDuplicateGroups.forEach((group) => {
    group.duplicateIndices.forEach((idx) => {
      const tx = safeTxs[idx];
      if (!tx) return;
      ledgerAnomalies.push({
        rowKey: `dup-sameday-${group.groupKey}-${idx}`,
        txIndex: idx,
        transaction: tx,
        normalizedDate: normalizeLedgerDateYYYYMMDD(tx.date) || tx.date,
        kind: 'same_day_identical',
        groupKey: group.groupKey,
        groupSize: group.items.length,
        keepTxIndex: group.keepIndex,
        issueSummary: 'Transaksi identik pada hari dan rekening yang sama',
      });
    });
  });

  ledgerAudit.orphanTransactions.forEach((orphan) => {
    const tx = orphan.transaction;
    ledgerAnomalies.push({
      rowKey: `orphan-${orphan.index}-${tx.id || 'noid'}`,
      txIndex: orphan.index,
      transaction: tx,
      normalizedDate: normalizeLedgerDateYYYYMMDD(tx.date) || tx.date,
      kind: 'orphan_transaction',
      orphanReason: orphan.reason,
      issueSummary:
        orphan.reason === 'missing_account_id'
          ? 'Rekening transaksi kosong'
          : `Rekening (${tx.accountId}) tidak ditemukan`,
    });
  });

  return {
    ledgerDuplicateIdGroups: ledgerAudit.duplicateIdGroups,
    ledgerSameDayDuplicateGroups: ledgerAudit.sameDayDuplicateGroups,
    ledgerOrphanTransactions: ledgerAudit.orphanTransactions,
    ledgerAnomalies,
    totalLedgerDuplicates:
      ledgerAudit.totalDuplicateIdRows + ledgerAudit.totalSameDayDuplicateRows,
    totalLedgerOrphans: ledgerAudit.totalOrphans,
    totalLedgerAnomalies: ledgerAnomalies.length,
    scannedAt: new Date().toLocaleTimeString('id-ID'),
  };
}
