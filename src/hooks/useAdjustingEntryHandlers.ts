import type { Dispatch, SetStateAction } from 'react';
import type {
  Account,
  Debt,
  FixedAsset,
  InvestmentAsset,
  MonthlyClosingStatement,
  Transaction,
} from '../types';
import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  resolveCategoryIdByName,
} from '../categoryHierarchy';
import type { AccountCOA } from '../coaUtils';
import type { AdjustingEntryDraft } from '../components/reports/AdjustingEntriesPanel';
import {
  applyAccountBalanceChange,
  normalizeAbsAmount,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import { findLockedClosingForDate } from '../utils/monthlyClosingAudit';
import { showToast } from '../utils/toast';

export interface UseAdjustingEntryHandlersParams {
  accounts: Account[];
  transactions: Transaction[];
  masterCategories?: CategoryNode[];
  coaList: AccountCOA[];
  monthlyClosings: MonthlyClosingStatement[];
  setAccounts: Dispatch<SetStateAction<Account[]>>;
  setTransactions: Dispatch<SetStateAction<Transaction[]>>;
  setInvestments: Dispatch<SetStateAction<InvestmentAsset[]>>;
  setDebts: Dispatch<SetStateAction<Debt[]>>;
  setFixedAssets: Dispatch<SetStateAction<FixedAsset[]>>;
  generateUniqueId: (prefix: string) => string;
}

export function useAdjustingEntryHandlers({
  accounts,
  transactions,
  masterCategories = DEFAULT_CATEGORY_HIERARCHY,
  coaList: _coaList,
  monthlyClosings,
  setAccounts,
  setTransactions,
  setInvestments,
  setDebts,
  setFixedAssets,
  generateUniqueId,
}: UseAdjustingEntryHandlersParams) {
  // Adjusting entries handlers with Period Lock AC3 and immutable reversal
  const handleApplyAdjustingEntries = (entries: AdjustingEntryDraft[]) => {
    if (!entries || entries.length === 0) return;

    const newTxs: Transaction[] = [];
    const invDepTotals = new Map<string, number>();
    const debtInterestTotals = new Map<string, number>();
    let blockedLockedCount = 0;

    entries.forEach((entry) => {
      const normalizedAdjAmt = normalizeAbsAmount(entry.adjustmentAmount);
      if (normalizedAdjAmt <= 0) return;
      if (findLockedClosingForDate(entry.cutoffDate, monthlyClosings)) {
        blockedLockedCount += 1;
        return;
      }
      const isDep = entry.type === 'investment_depreciation';
      const adjCategory = isDep ? 'Depresiasi Aset Investasi' : 'Akrual Bunga Utang';
      const adjCategoryId = resolveCategoryIdByName(adjCategory, masterCategories, 'expense');

      newTxs.push({
        id: generateUniqueId('tx-adj'),
        date: entry.cutoffDate,
        accountId: '',
        type: 'expense',
        category: adjCategory,
        ...(adjCategoryId ? { categoryId: adjCategoryId } : {}),
        financialImpact: 'expense',
        description: isDep
          ? `[Penyesuaian Non-Kas] Depresiasi ${entry.targetName} (${entry.durationDays} hr @ ${entry.annualRatePct}%/thn)`
          : `[Penyesuaian Non-Kas] Akrual Bunga ${entry.targetName} (${entry.durationDays} hr @ ${entry.annualRatePct}% APR)`,
        amount: normalizedAdjAmt,
        isAdjustment: true,
        adjustmentType: entry.type,
        adjustmentPeriodKey: entry.periodKey,
        adjustmentRatePct: entry.annualRatePct,
        adjustmentDurationDays: entry.durationDays,
        ...(isDep
          ? { linkedInvestmentId: entry.targetId }
          : { linkedDebtId: entry.targetId }),
      });

      if (isDep) {
        invDepTotals.set(entry.targetId, (invDepTotals.get(entry.targetId) || 0) + normalizedAdjAmt);
      } else {
        debtInterestTotals.set(entry.targetId, (debtInterestTotals.get(entry.targetId) || 0) + normalizedAdjAmt);
      }
    });

    if (blockedLockedCount > 0) {
      showToast({
        type: 'warning',
        title: 'Penyesuaian di Periode Terkunci Diblokir',
        message: `${blockedLockedCount} entri penyesuaian jatuh pada periode yang sudah ditutup (Done). Buka kembali periode terlebih dahulu untuk mempostingnya.`,
        duration: 6000,
      });
    }

    if (newTxs.length === 0) return;

    setTransactions((prev) => [...newTxs, ...prev]);

    if (invDepTotals.size > 0) {
      setInvestments((prevInv) =>
        prevInv.map((inv) => {
          const depAmt = invDepTotals.get(inv.id);
          if (!depAmt) return inv;
          const nextBal = Math.max(0, inv.balance - depAmt);
          const qty = inv.quantity ?? inv.units ?? 0;
          const nextUnitPrice = qty > 0 ? nextBal / qty : inv.currentUnitPrice ?? inv.unitPrice;
          return {
            ...inv,
            balance: nextBal,
            ...(qty > 0 ? { unitPrice: nextUnitPrice, currentUnitPrice: nextUnitPrice } : {}),
          };
        })
      );
    }

    if (debtInterestTotals.size > 0) {
      setDebts((prevDebts) =>
        prevDebts.map((debt) => {
          const accAmt = debtInterestTotals.get(debt.id);
          if (!accAmt) return debt;
          return {
            ...debt,
            balance: debt.balance + accAmt,
          };
        })
      );
    }

    showToast({
      type: 'success',
      title: 'Jurnal Penyesuaian Diterapkan',
      message: `${newTxs.length} jurnal non-kas berhasil diposting dan nilai aset investasi / utang pada Neraca telah disinkronkan.`,
      duration: 4500,
    });
  };

  /**
   * AC3 Audit-Grade Immutable Reversing Entry:
   * Never deletes the original adjusting entry; posts a balanced reversing journal instead
   * entry with swapped COA Debit/Credit codes and restores the linked asset/debt balance.
   */
  const handleReverseAdjustingEntry = (txId: string) => {
    const target = transactions.find((t) => t.id === txId && t.isAdjustment);
    if (!target) return;

    if (target.adjustmentType === 'reversal') {
      showToast({
        type: 'warning',
        title: 'Sudah Berupa Jurnal Pembalik',
        message: 'Entri ini adalah jurnal pembalik yang bersifat permanen demi jejak audit.',
      });
      return;
    }

    const alreadyReversed = transactions.some((t) => t.reversalOfTxId === target.id);
    if (alreadyReversed) {
      showToast({
        type: 'info',
        title: 'Sudah Pernah Dibalikkan',
        message: 'Jurnal penyesuaian ini sudah memiliki jurnal pembalik aktif di buku besar.',
      });
      return;
    }

    // If original period is locked, date the reversing entry in the current open period (today)
    const todayStr = toLocalYYYYMMDD();
    const targetIsLocked = Boolean(findLockedClosingForDate(target.date, monthlyClosings));
    const reversalDate = targetIsLocked ? todayStr : target.date;
    const lockedReversalPeriod = findLockedClosingForDate(reversalDate, monthlyClosings);
    if (lockedReversalPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedReversalPeriod.closingNumber} Terkunci`,
        message: `Tidak dapat memposting jurnal pembalik bertanggal ${reversalDate} karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }

    const safeAmt = normalizeAbsAmount(target.amount);
    const reversalImpact: Transaction['financialImpact'] =
      target.financialImpact === 'income' || target.type === 'income'
        ? 'income_reversal'
        : 'expense_reversal';

    const reversingTx: Transaction = {
      id: generateUniqueId('tx-rev'),
      date: reversalDate,
      accountId: target.accountId || '',
      type: target.type === 'expense' ? 'income' : 'expense',
      category: `Pembalik: ${target.category}`,
      ...(target.categoryId ? { categoryId: target.categoryId } : {}),
      financialImpact: reversalImpact,
      description: `[Jurnal Pembalik atas ${target.id}] ${target.description}`,
      amount: safeAmt,
      isAdjustment: true,
      adjustmentType: 'reversal',
      reversalOfTxId: target.id,
      adjustmentPeriodKey: reversalDate.slice(0, 7),
      ...(target.linkedInvestmentId ? { linkedInvestmentId: target.linkedInvestmentId } : {}),
      ...(target.linkedDebtId ? { linkedDebtId: target.linkedDebtId } : {}),
    };

    setTransactions((prev) => [reversingTx, ...prev]);

    if (target.adjustmentType === 'investment_depreciation' && target.linkedInvestmentId) {
      setInvestments((prevInv) =>
        prevInv.map((inv) => {
          if (inv.id !== target.linkedInvestmentId) return inv;
          const restoredBal = inv.balance + safeAmt;
          const qty = inv.quantity ?? inv.units ?? 0;
          const nextUnitPrice = qty > 0 ? restoredBal / qty : inv.currentUnitPrice ?? inv.unitPrice;
          return {
            ...inv,
            balance: restoredBal,
            ...(qty > 0 ? { unitPrice: nextUnitPrice, currentUnitPrice: nextUnitPrice } : {}),
          };
        })
      );
    } else if (target.adjustmentType === 'debt_interest_accrual' && target.linkedDebtId) {
      setDebts((prevDebts) =>
        prevDebts.map((d) =>
          d.id === target.linkedDebtId
            ? { ...d, balance: Math.max(0, d.balance - safeAmt) }
            : d
        )
      );
    } else if (target.adjustmentType === 'fixed_asset_depreciation' && target.linkedFixedAssetId) {
      setFixedAssets((prevAssets) =>
        prevAssets.map((fa) => {
          if (fa.id !== target.linkedFixedAssetId) return fa;
          const remainingAdjustments = (fa.manualAdjustments || []).filter(
            (adj) =>
              adj.id !== target.linkedFixedAssetAdjustmentId &&
              !(
                adj.isAutoYearEnd &&
                target.adjustmentPeriodKey &&
                adj.periodKey === target.adjustmentPeriodKey
              )
          );
          const restoredRateEffectiveDate =
            fa.rateEffectiveDate === target.date
              ? target.previousRateEffectiveDate || fa.acquisitionDate
              : fa.rateEffectiveDate;
          return {
            ...fa,
            manualAdjustments: remainingAdjustments,
            rateEffectiveDate: restoredRateEffectiveDate,
          };
        })
      );
    } else if (
      target.adjustmentType === 'reconciliation' &&
      Boolean(target.reconciliationEvidenceReference?.trim()) &&
      Boolean(target.reconciliationEvidenceConfirmedAt) &&
      target.accountId
    ) {
      const reconDelta = target.type === 'income' ? safeAmt : -safeAmt;
      setAccounts((prevAccounts) =>
        prevAccounts.map((acc) =>
          acc.id === target.accountId
            ? applyAccountBalanceChange(acc, -reconDelta)
            : acc
        )
      );
    }

    showToast({
      type: 'info',
      title: 'Penyesuaian Pembalik Diposting (Immutable)',
      message: `Entri pembalik bertanggal ${reversalDate} diposting untuk membalikkan "${target.description}" tanpa menghapus jejak audit asli.`,
      duration: 5000,
    });
  };

  const handlePostAuditJournalTransaction = (txData: Omit<Transaction, 'id'>): boolean => {
    const lockedPeriod = findLockedClosingForDate(txData.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Penyesuaian bertanggal ${txData.date} diblokir karena periode ${lockedPeriod.periodKey} sudah ditutup (Done).`,
        duration: 5000,
      });
      return false;
    }
    const resolvedCatId =
      txData.categoryId || resolveCategoryIdByName(txData.category, masterCategories, txData.type);
    const resolvedImpact: Transaction['financialImpact'] =
      txData.financialImpact ||
      (txData.adjustmentType === 'year_end_closing'
        ? 'neutral'
        : txData.type === 'income'
          ? 'income'
          : 'expense');
    const newTx: Transaction = {
      ...txData,
      id: generateUniqueId('tx-audit'),
      amount: normalizeAbsAmount(txData.amount),
      ...(resolvedCatId ? { categoryId: resolvedCatId } : {}),
      financialImpact: resolvedImpact,
    };
    setTransactions((prev) => [newTx, ...prev]);
    // If subledger/reconciliation posting targets a wallet directly, keep wallet balance in sync
    if (newTx.adjustmentType === 'subledger_posting' && newTx.accountId) {
      const matchedAcc = accounts.find((a) => a.id === newTx.accountId);
      if (matchedAcc) {
        const delta = newTx.type === 'income' ? newTx.amount : -newTx.amount;
        setAccounts((prevAccounts) =>
          prevAccounts.map((acc) =>
            acc.id === matchedAcc.id ? applyAccountBalanceChange(acc, delta) : acc
          )
        );
      }
    }
    return true;
  };

  return {
    handleApplyAdjustingEntries,
    handleReverseAdjustingEntry,
    handlePostAuditJournalTransaction,
  };
}
