import { useEffect, useRef } from 'react';
import type { Dispatch, MutableRefObject, SetStateAction } from 'react';
import { fetchSyncRevisionPostgres } from '../api/syncApi';
import {
  Account,
  AccountType,
  CategorizationRule,
  CategoryBudget,
  CurrencyCode,
  InvestmentGoal,
  MonthlyClosingStatement,
  RecurringTransaction,
  Transaction,
  User,
} from '../types';
import type { MasterReferenceCatalog } from '../utils/masterReferenceCatalog';
import type { CategoryNode } from '../categoryHierarchy';
import { resolveCategoryIdByName } from '../categoryHierarchy';
import {
  createAccountRecord,
  updateAccountMetadataAndStartingBalance,
} from '../utils/accountingEngine';
import { applyCategorizationRulesToTransactions } from '../utils/smartWorkflowEngine';
import { normalizeFxRates, revalueForeignCurrencyAccounts } from '../utils/currencyFxEngine';
import {
  flushOfflineTransactionQueue,
  loadOfflineTransactionQueue,
} from '../utils/offlineQueueEngine';
import { resolveUserStorageScope, writeScopedLocalStorage } from '../utils/userStorageScope';
import { findLockedClosingForDate } from '../utils/periodLockGuard';
import { recordAuditEvent } from '../utils/auditLogger';
import { formatCurrencyIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import type { WorkspacePermissionAction } from '../utils/workspaceEntityEngine';

interface UseWorkspaceAccountAndRuleHandlersParams {
  currentUser: User | null;
  accounts: Account[];
  transactions: Transaction[];
  categorizationRules: CategorizationRule[];
  masterCategories: CategoryNode[];
  monthlyClosings: MonthlyClosingStatement[];
  setAccounts: Dispatch<SetStateAction<Account[]>>;
  setTransactions: Dispatch<SetStateAction<Transaction[]>>;
  setBudgets: Dispatch<SetStateAction<CategoryBudget[]>>;
  setRecurringTransactions: Dispatch<SetStateAction<RecurringTransaction[]>>;
  setInvestmentGoals: Dispatch<SetStateAction<InvestmentGoal[]>>;
  setReferenceCatalog: Dispatch<SetStateAction<MasterReferenceCatalog>>;
  setCategorizationRules: Dispatch<SetStateAction<CategorizationRule[]>>;
  setFxRates: Dispatch<SetStateAction<Record<string, number>>>;
  setOfflinePendingCount: Dispatch<SetStateAction<number>>;
  handleAddTransaction: (tx: Omit<Transaction, 'id'> & { id?: string }) => boolean;
  canPerform: (action: WorkspacePermissionAction) => boolean;
  requireWritePermission: (actionDesc: string) => boolean;
  generateUniqueId: (prefix: string) => string;
  syncRevisionRef?: MutableRefObject<number | null>;
  onOfflineRevisionAhead?: (info: { localRevision: number | null; remoteRevision: number }) => void;
}

export function useWorkspaceAccountAndRuleHandlers({
  currentUser,
  accounts,
  transactions,
  categorizationRules,
  masterCategories,
  monthlyClosings,
  setAccounts,
  setTransactions,
  setBudgets,
  setRecurringTransactions,
  setInvestmentGoals,
  setReferenceCatalog,
  setCategorizationRules,
  setFxRates,
  setOfflinePendingCount,
  handleAddTransaction,
  canPerform,
  requireWritePermission,
  generateUniqueId,
  syncRevisionRef,
  onOfflineRevisionAhead,
}: UseWorkspaceAccountAndRuleHandlersParams) {
  const handleUpdateAccountBalance = (
    accountId: string,
    newStartingBalance: number,
    newName?: string
  ) => {
    if (!requireWritePermission('mengubah saldo awal atau detail rekening')) return;
    const existing = accounts.find((acc) => acc.id === accountId);
    const hasLockedClosing = monthlyClosings.some(
      (mc) => mc.status === 'Done' && mc.isPeriodLocked !== false
    );
    if (
      existing &&
      hasLockedClosing &&
      Math.abs((Number(existing.startingBalance) || 0) - (Number(newStartingBalance) || 0)) >= 0.01
    ) {
      showToast({
        type: 'warning',
        title: 'Saldo Awal Terkunci Oleh Tutup Buku',
        message:
          'Saldo awal rekening tidak dapat diubah saat masih ada periode tutup buku terkunci. Gunakan Jurnal Penyesuaian berbukti atau buka kembali periode terlebih dahulu.',
        duration: 6000,
      });
      return;
    }
    setAccounts((prev) =>
      prev.map((acc) =>
        acc.id === accountId
          ? updateAccountMetadataAndStartingBalance(acc, newStartingBalance, newName)
          : acc
      )
    );
    recordAuditEvent({
      domain: 'account',
      action: 'account.updated',
      summary: `Memperbarui akun "${newName || existing?.name || accountId}" dengan saldo awal ${formatCurrencyIDR(newStartingBalance)}.`,
      entityId: accountId,
      metadata: {
        previousStartingBalance: existing?.startingBalance,
        newStartingBalance,
      },
    });
  };

  const handleUpdateAccountIcon = (accountId: string, iconKey: string | undefined) => {
    const cleaned = iconKey?.trim() || undefined;
    setReferenceCatalog((prev) => {
      const nextIcons = { ...(prev.accountIcons || {}) };
      if (cleaned) {
        nextIcons[accountId] = cleaned;
      } else {
        delete nextIcons[accountId];
      }
      return {
        ...prev,
        accountIcons: nextIcons,
      };
    });
    setAccounts((prev) =>
      prev.map((acc) => (acc.id === accountId ? { ...acc, iconKey: cleaned } : acc))
    );
  };

  const handleUpdateAccountNumber = (accountId: string, nextAccountNumber: string | undefined) => {
    const cleaned = nextAccountNumber?.trim() || undefined;
    setAccounts((prev) =>
      prev.map((acc) => (acc.id === accountId ? { ...acc, accountNumber: cleaned } : acc))
    );
  };

  const handleUpdateCategorizationRules = (nextRules: CategorizationRule[]) => {
    setCategorizationRules(nextRules);
    const scope = resolveUserStorageScope(currentUser);
    if (scope) {
      writeScopedLocalStorage(
        'fin_auto_rules_',
        scope,
        JSON.stringify(nextRules),
        currentUser?.username
      );
    }
  };

  const handleApplyRulesRetroactively = (): number => {
    const res = applyCategorizationRulesToTransactions(transactions, categorizationRules, {
      masterCategories,
    });
    if (res.updatedCount > 0) {
      setTransactions(res.transactions);
    }
    return res.updatedCount;
  };

  const handleUpdateFxRates = (nextRates: Record<string, number>, revalueWallets = true) => {
    const normalized = normalizeFxRates(nextRates);
    setFxRates(normalized);
    const scope = resolveUserStorageScope(currentUser);
    if (scope) {
      writeScopedLocalStorage(
        'fin_fx_rates_',
        scope,
        JSON.stringify(normalized),
        currentUser?.username
      );
    }
    if (revalueWallets) {
      setAccounts((prev) => revalueForeignCurrencyAccounts(prev, normalized).accounts);
    }
  };

  const runRevisionAwareOfflineFlush = async (isAutoBackOnline: boolean) => {
    const scope = resolveUserStorageScope(currentUser);
    if (!scope) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (!isAutoBackOnline) {
        showToast({
          type: 'warning',
          title: 'Masih Offline',
          message: 'Tunggu koneksi internet kembali untuk menyinkronkan antrean transaksi.',
        });
      }
      return;
    }

    const queued = loadOfflineTransactionQueue(scope, undefined, currentUser?.username);
    if (queued.length === 0) return;

    // Pre-check server syncRevision before replaying queued offline writes to prevent stale overwrites
    if (syncRevisionRef && typeof syncRevisionRef.current === 'number') {
      try {
        const probe = await fetchSyncRevisionPostgres();
        if (
          probe.ok &&
          typeof probe.syncRevision === 'number' &&
          probe.syncRevision > syncRevisionRef.current
        ) {
          onOfflineRevisionAhead?.({
            localRevision: syncRevisionRef.current,
            remoteRevision: probe.syncRevision,
          });
          showToast({
            type: 'warning',
            title: 'Versi Server Lebih Baru',
            message:
              'Data server diperbarui dari perangkat lain saat Anda offline. Memuat versi terbaru terlebih dahulu sebelum mengirim antrean offline.',
            duration: 6000,
          });
          return;
        }
      } catch {
        // Proceed with local flush if revision probe fails transiently
      }
    }

    const res = flushOfflineTransactionQueue(
      scope,
      (payload) => latestAddTxRef.current(payload),
      undefined,
      currentUser?.username
    );
    setOfflinePendingCount(res.remainingCount);
    if (res.flushedCount > 0) {
      showToast({
        type: 'success',
        title: isAutoBackOnline
          ? 'Koneksi Kembali: Antrean Disinkronkan'
          : 'Antrean Offline Tersinkron',
        message: `${res.flushedCount} transaksi offline berhasil diposting ke buku besar.`,
      });
    }
  };

  const handleFlushOfflineQueue = () => {
    void runRevisionAwareOfflineFlush(false);
  };

  const latestAddTxRef = useRef(handleAddTransaction);
  latestAddTxRef.current = handleAddTransaction;
  const latestFlushRef = useRef(runRevisionAwareOfflineFlush);
  latestFlushRef.current = runRevisionAwareOfflineFlush;

  useEffect(() => {
    const onBackOnline = () => {
      void latestFlushRef.current(true);
    };
    window.addEventListener('online', onBackOnline);
    return () => window.removeEventListener('online', onBackOnline);
  }, [currentUser?.uid, currentUser?.id, currentUser?.username, monthlyClosings, setOfflinePendingCount]);

  const handleAddAccount = (
    name: string,
    type: AccountType,
    startingBalance: number,
    accountNumber?: string,
    initialDebt: number = 0,
    dueDay?: number,
    interestRate?: number,
    minPayment?: number,
    openingDate?: string,
    iconKey?: string,
    currencyMeta?: { currency: CurrencyCode; foreignBalance?: number; fxRateToIdr?: number }
  ) => {
    if (!canPerform('write_transaction')) {
      showToast({
        type: 'warning',
        title: 'Mode Auditor (Hanya Baca)',
        message: 'Peran Auditor tidak diizinkan menambah rekening baru.',
        duration: 4500,
      });
      return;
    }
    const newAcc = createAccountRecord({
      id: generateUniqueId('acc'),
      name,
      type,
      startingBalance,
      accountNumber,
      initialDebt,
      dueDay,
      interestRate,
      minPayment,
      openingDate,
    });
    const cleanedIcon = iconKey?.trim() || undefined;
    const enrichedAcc: Account = {
      ...newAcc,
      ...(cleanedIcon ? { iconKey: cleanedIcon } : {}),
      ...(currencyMeta?.currency ? { currency: currencyMeta.currency } : {}),
      ...(currencyMeta?.foreignBalance !== undefined ? { foreignBalance: currencyMeta.foreignBalance } : {}),
      ...(currencyMeta?.fxRateToIdr !== undefined ? { fxRateToIdr: currencyMeta.fxRateToIdr } : {}),
    };
    setAccounts((prev) => [...prev, enrichedAcc]);
    if (cleanedIcon) {
      setReferenceCatalog((prev) => ({
        ...prev,
        accountIcons: {
          ...(prev.accountIcons || {}),
          [newAcc.id]: cleanedIcon,
        },
      }));
    }
    recordAuditEvent({
      domain: 'account',
      action: 'account.created',
      summary: `Menambahkan akun ${type} "${name}" dengan saldo awal ${formatCurrencyIDR(startingBalance)}.`,
      entityId: newAcc.id,
      metadata: { type, startingBalance, initialDebt, currency: currencyMeta?.currency || 'IDR' },
    });
  };

  const handleDeleteAccount = (id: string) => {
    if (!requireWritePermission('menghapus rekening')) return;
    const targetAcc = accounts.find((acc) => acc.id === id);
    setAccounts((prev) => prev.filter((acc) => acc.id !== id));
    setTransactions((prev) => prev.filter((tx) => tx.accountId !== id));
    setReferenceCatalog((prev) => {
      if (!prev.accountIcons || !(id in prev.accountIcons)) return prev;
      const nextIcons = { ...prev.accountIcons };
      delete nextIcons[id];
      return { ...prev, accountIcons: nextIcons };
    });
    recordAuditEvent({
      domain: 'account',
      action: 'account.deleted',
      severity: 'warning',
      summary: `Menghapus akun "${targetAcc?.name || id}" beserta transaksi terkait.`,
      entityId: id,
    });
  };

  const handleApplyBudgetSuggestion = (category: string, recommendedLimit: number) => {
    const resolvedCatId = resolveCategoryIdByName(category, masterCategories, 'expense');
    setBudgets((prev) => {
      const exists = prev.some(
        (b) =>
          (resolvedCatId && b.categoryId && b.categoryId === resolvedCatId) ||
          b.category.toLowerCase() === category.toLowerCase()
      );
      if (exists) {
        return prev.map((b) =>
          (resolvedCatId && b.categoryId && b.categoryId === resolvedCatId) ||
          b.category.toLowerCase() === category.toLowerCase()
            ? { ...b, limit: recommendedLimit, ...(resolvedCatId ? { categoryId: resolvedCatId } : {}) }
            : b
        );
      }
      return [
        ...prev,
        { category, ...(resolvedCatId ? { categoryId: resolvedCatId } : {}), type: 'expense', limit: recommendedLimit },
      ];
    });
  };

  const handleBatchApplyBudgetSuggestions = (
    items: Array<{ category: string; limit: number }>
  ) => {
    if (!Array.isArray(items) || items.length === 0) return;
    setBudgets((prev) => {
      const next = [...prev];
      const indexByLower = new Map<string, number>();
      next.forEach((b, idx) => {
        indexByLower.set(String(b.category || '').trim().toLowerCase(), idx);
      });

      items.forEach((item) => {
        const cleanCat = String(item.category || '').trim();
        const cleanLimit = Math.max(0, Math.round(Number(item.limit) || 0));
        if (!cleanCat || cleanLimit <= 0) return;
        const lower = cleanCat.toLowerCase();
        const existingIdx = indexByLower.get(lower);
        if (existingIdx !== undefined) {
          next[existingIdx] = { ...next[existingIdx], limit: cleanLimit };
        } else {
          const sugCatId = resolveCategoryIdByName(cleanCat, masterCategories, 'expense');
          indexByLower.set(lower, next.length);
          next.push({
            category: cleanCat,
            ...(sugCatId ? { categoryId: sugCatId } : {}),
            type: 'expense',
            limit: cleanLimit,
          });
        }
      });

      return next;
    });
  };

  const handleApplyGoalAllocation = (params: {
    category: string;
    monthlyLimit: number;
    budgetType: 'saving' | 'investment';
    investmentGoalId?: string;
    goalTitle: string;
  }) => {
    const cleanCat = String(params.category || '').trim() || 'Tabungan Berjangka';
    const cleanLimit = Math.max(0, Math.round(Number(params.monthlyLimit) || 0));
    if (cleanLimit <= 0) return;

    setBudgets((prev) => {
      const lower = cleanCat.toLowerCase();
      const exists = prev.some((b) => String(b.category || '').trim().toLowerCase() === lower);
      if (exists) {
        return prev.map((b) =>
          String(b.category || '').trim().toLowerCase() === lower
            ? { ...b, limit: cleanLimit, type: params.budgetType }
            : b
        );
      }
      const goalCatId = resolveCategoryIdByName(cleanCat, masterCategories, params.budgetType);
      return [
        ...prev,
        {
          category: cleanCat,
          ...(goalCatId ? { categoryId: goalCatId } : {}),
          type: params.budgetType,
          limit: cleanLimit,
        },
      ];
    });

    if (params.investmentGoalId) {
      setInvestmentGoals((prev) =>
        prev.map((g) =>
          g.id === params.investmentGoalId
            ? { ...g, monthlyContribution: cleanLimit }
            : g
        )
      );
    }
  };

  const handleConsolidateCategories = (sourceCategories: string[], targetCategory: string) => {
    const cleanTarget = targetCategory.trim();
    if (!cleanTarget || !Array.isArray(sourceCategories) || sourceCategories.length === 0) return;

    const sourceLowerSet = new Set(
      sourceCategories
        .map((s) => String(s || '').trim().toLowerCase())
        .filter((s) => s && s !== cleanTarget.toLowerCase())
    );

    if (sourceLowerSet.size === 0) return;

    const affectedTxCount = transactions.filter(
      (t) =>
        sourceLowerSet.has(String(t.category || '').trim().toLowerCase()) &&
        !findLockedClosingForDate(t.date, monthlyClosings)
    ).length;

    const changedAt = new Date().toISOString();
    setTransactions((prev) =>
      prev.map((t) => {
        if (findLockedClosingForDate(t.date, monthlyClosings)) return t;
        const oldCat = String(t.category || '').trim();
        if (!sourceLowerSet.has(oldCat.toLowerCase())) return t;
        const nextHistory = [
          ...(Array.isArray(t.categoryHistory) ? t.categoryHistory : []),
          {
            fromCategory: oldCat || 'Tanpa Kategori',
            toCategory: cleanTarget,
            changedAt,
            source: 'Penggabungan Kategori AI',
          },
        ];
        const nextTargetId = resolveCategoryIdByName(cleanTarget, masterCategories, t.type);
        return {
          ...t,
          category: cleanTarget,
          ...(nextTargetId ? { categoryId: nextTargetId } : {}),
          categoryHistory: nextHistory,
        };
      })
    );

    setBudgets((prev) => {
      let extraLimit = 0;
      let inferredType: CategoryBudget['type'] = 'expense';

      const remaining = prev.filter((b) => {
        const lowerCat = String(b.category || '').trim().toLowerCase();
        if (sourceLowerSet.has(lowerCat)) {
          extraLimit += Number(b.limit) || 0;
          inferredType = b.type;
          return false;
        }
        return true;
      });

      const targetLower = cleanTarget.toLowerCase();
      const targetBudgetCatId = resolveCategoryIdByName(cleanTarget, masterCategories, inferredType);
      const hasTarget = remaining.some((b) => String(b.category || '').trim().toLowerCase() === targetLower);

      if (hasTarget) {
        return remaining.map((b) =>
          String(b.category || '').trim().toLowerCase() === targetLower
            ? {
                ...b,
                limit: (Number(b.limit) || 0) + extraLimit,
                ...(targetBudgetCatId ? { categoryId: targetBudgetCatId } : {}),
              }
            : b
        );
      }

      if (extraLimit > 0) {
        return [
          ...remaining,
          {
            category: cleanTarget,
            ...(targetBudgetCatId ? { categoryId: targetBudgetCatId } : {}),
            type: inferredType,
            limit: extraLimit,
          },
        ];
      }

      return remaining;
    });

    setRecurringTransactions((prev) =>
      prev.map((r) => {
        if (!sourceLowerSet.has(String(r.category || '').trim().toLowerCase())) return r;
        const nextCatId = resolveCategoryIdByName(cleanTarget, masterCategories, r.type);
        return {
          ...r,
          category: cleanTarget,
          ...(nextCatId ? { categoryId: nextCatId } : {}),
        };
      })
    );

    showToast({
      type: 'success',
      title: 'Kategori Berhasil Digabungkan',
      message: `${sourceLowerSet.size} kategori (${affectedTxCount} transaksi) digabungkan ke kategori master "${cleanTarget}".`,
      duration: 4500,
    });
  };

  const handleReassignTransactionCategories = (
    transactionIds: string[],
    targetCategory: string
  ) => {
    const cleanTarget = targetCategory.trim();
    if (!cleanTarget || !Array.isArray(transactionIds) || transactionIds.length === 0) return;

    const idSet = new Set(transactionIds);
    const matchedCount = transactions.filter(
      (t) =>
        idSet.has(t.id) &&
        String(t.category || '').trim() !== cleanTarget &&
        !findLockedClosingForDate(t.date, monthlyClosings)
    ).length;

    if (matchedCount === 0) return;

    const changedAt = new Date().toISOString();
    setTransactions((prev) =>
      prev.map((t) => {
        if (!idSet.has(t.id) || findLockedClosingForDate(t.date, monthlyClosings)) return t;
        const oldCat = String(t.category || '').trim() || 'Tanpa Kategori';
        if (oldCat === cleanTarget) return t;
        const nextHistory = [
          ...(Array.isArray(t.categoryHistory) ? t.categoryHistory : []),
          {
            fromCategory: oldCat,
            toCategory: cleanTarget,
            changedAt,
            source: 'Smart Cleanup',
          },
        ];
        const nextCatId = resolveCategoryIdByName(cleanTarget, masterCategories, t.type);
        return {
          ...t,
          category: cleanTarget,
          ...(nextCatId ? { categoryId: nextCatId } : {}),
          categoryHistory: nextHistory,
        };
      })
    );

    showToast({
      type: 'success',
      title: 'Smart Cleanup Diterapkan',
      message: `${matchedCount} transaksi pemicu berhasil dipindahkan ke kategori "${cleanTarget}".`,
      duration: 4500,
    });
  };

  const handleBatchReassignTransactionCategories = (
    assignments: Array<{ transactionIds: string[]; targetCategory: string }>
  ) => {
    if (!Array.isArray(assignments) || assignments.length === 0) return;

    const txIdToTarget = new Map<string, string>();
    const targetCategorySet = new Set<string>();

    assignments.forEach((item) => {
      const cleanTarget = String(item.targetCategory || '').trim();
      if (!cleanTarget || !Array.isArray(item.transactionIds)) return;
      item.transactionIds.forEach((id) => {
        txIdToTarget.set(id, cleanTarget);
      });
    });

    if (txIdToTarget.size === 0) return;

    let movedCount = 0;
    transactions.forEach((t) => {
      if (findLockedClosingForDate(t.date, monthlyClosings)) return;
      const nextTarget = txIdToTarget.get(t.id);
      if (nextTarget && String(t.category || '').trim() !== nextTarget) {
        movedCount += 1;
        targetCategorySet.add(nextTarget);
      }
    });

    if (movedCount === 0) return;

    const changedAt = new Date().toISOString();
    setTransactions((prev) =>
      prev.map((t) => {
        if (findLockedClosingForDate(t.date, monthlyClosings)) return t;
        const nextTarget = txIdToTarget.get(t.id);
        if (!nextTarget) return t;
        const oldCat = String(t.category || '').trim() || 'Tanpa Kategori';
        if (oldCat === nextTarget) return t;
        const nextHistory = [
          ...(Array.isArray(t.categoryHistory) ? t.categoryHistory : []),
          {
            fromCategory: oldCat,
            toCategory: nextTarget,
            changedAt,
            source: 'Smart Cleanup Massal',
          },
        ];
        const nextCatId = resolveCategoryIdByName(nextTarget, masterCategories, t.type);
        return {
          ...t,
          category: nextTarget,
          ...(nextCatId ? { categoryId: nextCatId } : {}),
          categoryHistory: nextHistory,
        };
      })
    );

    showToast({
      type: 'success',
      title: 'Smart Cleanup Massal Diterapkan',
      message: `${movedCount} transaksi pemicu dipindahkan ke ${targetCategorySet.size} kategori budget tujuan.`,
      duration: 4500,
    });
  };

  return {
    handleUpdateAccountBalance,
    handleUpdateAccountIcon,
    handleUpdateAccountNumber,
    handleUpdateCategorizationRules,
    handleApplyRulesRetroactively,
    handleUpdateFxRates,
    handleFlushOfflineQueue,
    handleAddAccount,
    handleDeleteAccount,
    handleApplyBudgetSuggestion,
    handleBatchApplyBudgetSuggestions,
    handleApplyGoalAllocation,
    handleConsolidateCategories,
    handleReassignTransactionCategories,
    handleBatchReassignTransactionCategories,
  };
}
