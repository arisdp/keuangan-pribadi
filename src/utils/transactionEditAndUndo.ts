import {
  Account,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  Transaction,
} from '../types';
import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  resolveCategoryIdByName,
} from '../categoryHierarchy';
import {
  applyAccountBalanceChange,
  applyCreditBillPayment,
  getTransactionAccountDelta,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
} from './accountingEngine';

export interface LedgerDomainState {
  transactions: Transaction[];
  accounts: Account[];
  debts: Debt[];
  investments: InvestmentAsset[];
  emergencyTransactions: EmergencyFundTransaction[];
  fixedAssets: FixedAsset[];
}

export interface TransactionEditPatch {
  date: string;
  description: string;
  category: string;
  categoryId?: string;
  type: 'income' | 'expense' | 'saving';
  amount: number;
  accountId?: string;
}

export interface TransactionEditResult {
  ok: boolean;
  error?: string;
  previousTx?: Transaction;
  updatedTx?: Transaction;
  nextState?: LedgerDomainState;
}

export function isTransactionDirectlyEditable(tx: Transaction): {
  editable: boolean;
  reason?: string;
} {
  if (tx.isAdjustment) {
    return {
      editable: false,
      reason: 'Jurnal penyesuaian (Adjusting Entry) harus dibatalkan lewat panel Adjusting Entries agar jejak audit tetap utuh.',
    };
  }
  const catLower = (tx.category || '').trim().toLowerCase();
  if (catLower === 'mutasi keluar' || catLower === 'mutasi masuk') {
    return {
      editable: false,
      reason: 'Transaksi mutasi berpasangan sebaiknya dihapus (dengan Undo) lalu dicatat ulang agar kedua rekening tetap sinkron.',
    };
  }
  if (tx.type === 'investment' || tx.linkedInvestmentAction === 'buy' || tx.linkedInvestmentAction === 'sell') {
    return {
      editable: false,
      reason: 'Transaksi jual/beli unit investasi memengaruhi harga beli rata-rata (DCA); ubah lewat menu Investasi atau hapus & catat ulang.',
    };
  }
  return { editable: true };
}

/**
 * Atomically edits a single transaction and reconciles account balances,
 * linked debt payments, and linked emergency fund entries.
 */
export function applySingleTransactionEdit(
  state: LedgerDomainState,
  txId: string,
  patch: TransactionEditPatch,
  masterCategories: CategoryNode[] = DEFAULT_CATEGORY_HIERARCHY
): TransactionEditResult {
  const existing = state.transactions.find((t) => t.id === txId);
  if (!existing) {
    return { ok: false, error: 'Transaksi tidak ditemukan.' };
  }

  const eligibility = isTransactionDirectlyEditable(existing);
  if (!eligibility.editable) {
    return { ok: false, error: eligibility.reason };
  }

  const nextAmount = normalizeAbsAmount(patch.amount);
  if (!Number.isFinite(nextAmount) || nextAmount <= 0) {
    return { ok: false, error: 'Nominal transaksi harus lebih besar dari 0.' };
  }

  const trimmedDesc = patch.description.trim();
  const trimmedCategory = patch.category.trim();
  const trimmedDate = patch.date.trim();
  if (!trimmedDate) {
    return { ok: false, error: 'Tanggal transaksi wajib diisi.' };
  }
  if (!trimmedCategory) {
    return { ok: false, error: 'Kategori transaksi wajib dipilih.' };
  }

  const nextAccountId = patch.accountId ?? existing.accountId;
  const resolvedCategoryId =
    patch.categoryId ||
    resolveCategoryIdByName(trimmedCategory, masterCategories, patch.type) ||
    (trimmedCategory.toLowerCase() === (existing.category || '').trim().toLowerCase()
      ? existing.categoryId
      : undefined);

  const updatedTx: Transaction = {
    ...existing,
    date: trimmedDate,
    description: trimmedDesc || trimmedCategory,
    category: trimmedCategory,
    categoryId: resolvedCategoryId,
    type: patch.type,
    amount: nextAmount,
    accountId: nextAccountId,
  };

  // 1. Reconcile account balance delta (revert old effect, apply new effect)
  const oldDelta = getTransactionAccountDelta(existing);
  const newDelta = getTransactionAccountDelta(updatedTx);

  let nextAccounts = state.accounts.map((acc) => {
    let cur = acc;
    if (existing.accountId && cur.id === existing.accountId) {
      cur = applyAccountBalanceChange(cur, -oldDelta);
    }
    if (updatedTx.accountId && cur.id === updatedTx.accountId) {
      cur = applyAccountBalanceChange(cur, newDelta);
    }
    return cur;
  });

  // 2. Reconcile linked debt payment if amount changed
  let nextDebts = state.debts;
  const oldAbs = normalizeAbsAmount(existing.amount);
  const amountDiff = nextAmount - oldAbs;

  if (Math.abs(amountDiff) > 0.0001 && existing.linkedDebtId && existing.linkedDebtAction === 'pay') {
    if (existing.linkedDebtId.startsWith('acc-debt-')) {
      const targetAccId = existing.linkedDebtId.slice('acc-debt-'.length);
      nextAccounts = nextAccounts.map((acc) => {
        if (acc.id !== targetAccId) return acc;
        if (amountDiff > 0) {
          return applyCreditBillPayment(acc, amountDiff, 'pay');
        }
        return applyCreditBillPayment(acc, Math.abs(amountDiff), 'revert');
      });
    } else {
      const oldPrincipal = existing.linkedKprBreakdown
        ? normalizeDebtPaymentBreakdown(existing.amount, existing.linkedKprBreakdown).principalPart
        : oldAbs;
      const newPrincipal = existing.linkedKprBreakdown
        ? normalizeDebtPaymentBreakdown(nextAmount, existing.linkedKprBreakdown).principalPart
        : nextAmount;
      const principalDiff = newPrincipal - oldPrincipal;
      nextDebts = state.debts.map((d) =>
        d.id === existing.linkedDebtId
          ? { ...d, balance: Math.max(0, d.balance - principalDiff) }
          : d
      );
    }
  }

  // 3. Reconcile linked emergency fund transaction if present
  const nextEmergencyTransactions = state.emergencyTransactions.map((etx) => {
    const isLinked =
      (existing.linkedEmergencyTxId && etx.id === existing.linkedEmergencyTxId) ||
      etx.linkedTransactionId === existing.id;
    if (!isLinked) return etx;
    return {
      ...etx,
      date: updatedTx.date,
      amount: nextAmount,
      description: updatedTx.description,
    };
  });

  const nextTransactions = state.transactions.map((t) => (t.id === txId ? updatedTx : t));

  return {
    ok: true,
    previousTx: existing,
    updatedTx,
    nextState: {
      transactions: nextTransactions,
      accounts: nextAccounts,
      debts: nextDebts,
      investments: state.investments,
      emergencyTransactions: nextEmergencyTransactions,
      fixedAssets: state.fixedAssets,
    },
  };
}

/**
 * Compensating delete patch: captures ONLY the exact removed entities and per-entity balance deltas.
 * Unlike full-array snapshots, applying this Undo patch preserves any concurrent transactions,
 * edits, or balance updates that occurred during the 6-second Undo window.
 */
export interface CompensatingDeleteUndoPatch {
  removedTransactions: Transaction[];
  /** Per-account delta to ADD BACK on Undo (inverse of what deletion did) */
  accountUndoDeltas: Record<string, number>;
  /** Per-credit-account bill payment amounts to RE-APPLY on Undo */
  creditBillPaymentUndo: Array<{ accountId: string; amount: number }>;
  /** Per-debt balance delta to ADD BACK on Undo (negative means subtract back from debt balance) */
  debtUndoBalanceDeltas: Record<string, number>;
  /** Full Debt records deleted when deleting a debt-creation tx */
  removedDebts: Debt[];
  /** Full EmergencyFundTransaction records removed during delete */
  removedEmergencyTransactions: EmergencyFundTransaction[];
  /** Full FixedAsset records removed during delete */
  removedFixedAssets: FixedAsset[];
  /** Investment before/after snapshots ONLY for investments touched by this deletion */
  touchedInvestmentsBefore: InvestmentAsset[];
}

export function computeCompensatingUndoPatchFromBeforeAfter(
  before: LedgerDomainState,
  after: LedgerDomainState
): CompensatingDeleteUndoPatch {
  const afterTxIds = new Set(after.transactions.map((t) => t.id));
  const removedTransactions = before.transactions.filter((t) => !afterTxIds.has(t.id));

  const accountUndoDeltas: Record<string, number> = {};
  const beforeAccMap = new Map(before.accounts.map((a) => [a.id, a]));
  for (const afterAcc of after.accounts) {
    const beforeAcc = beforeAccMap.get(afterAcc.id);
    if (!beforeAcc) continue;
    const diff = beforeAcc.currentBalance - afterAcc.currentBalance;
    if (Math.abs(diff) > 0.0001) {
      accountUndoDeltas[afterAcc.id] = diff;
    }
  }

  const afterDebtIds = new Set(after.debts.map((d) => d.id));
  const removedDebts = before.debts.filter((d) => !afterDebtIds.has(d.id));
  const debtUndoBalanceDeltas: Record<string, number> = {};
  const beforeDebtMap = new Map(before.debts.map((d) => [d.id, d]));
  for (const afterDebt of after.debts) {
    const beforeDebt = beforeDebtMap.get(afterDebt.id);
    if (!beforeDebt) continue;
    const diff = beforeDebt.balance - afterDebt.balance;
    if (Math.abs(diff) > 0.0001) {
      debtUndoBalanceDeltas[afterDebt.id] = diff;
    }
  }

  const afterEmIds = new Set(after.emergencyTransactions.map((e) => e.id));
  const removedEmergencyTransactions = before.emergencyTransactions.filter(
    (e) => !afterEmIds.has(e.id)
  );

  const afterFaIds = new Set(after.fixedAssets.map((f) => f.id));
  const removedFixedAssets = before.fixedAssets.filter((f) => !afterFaIds.has(f.id));

  const afterInvMap = new Map(after.investments.map((i) => [i.id, i]));
  const touchedInvestmentsBefore = before.investments.filter((beforeInv) => {
    const afterInv = afterInvMap.get(beforeInv.id);
    if (!afterInv) return true;
    return (
      Math.abs(beforeInv.balance - afterInv.balance) > 0.0001 ||
      Math.abs((beforeInv.initialCapital ?? 0) - (afterInv.initialCapital ?? 0)) > 0.0001 ||
      Math.abs((beforeInv.dividendsOrInterest ?? 0) - (afterInv.dividendsOrInterest ?? 0)) > 0.0001
    );
  });

  return {
    removedTransactions,
    accountUndoDeltas,
    creditBillPaymentUndo: [],
    debtUndoBalanceDeltas,
    removedDebts,
    removedEmergencyTransactions,
    removedFixedAssets,
    touchedInvestmentsBefore,
  };
}

/**
 * Applies a compensating Undo patch onto the LIVE current state without overwriting
 * unrelated transactions, accounts, debts, or edits made after the deletion.
 */
export function applyCompensatingUndoToState(
  current: LedgerDomainState,
  patch: CompensatingDeleteUndoPatch
): LedgerDomainState {
  const existingTxIds = new Set(current.transactions.map((t) => t.id));
  const toRestoreTxs = patch.removedTransactions.filter((t) => !existingTxIds.has(t.id));

  // Preserve chronological descending feel while keeping any newly added items at top
  const nextTransactions = [...current.transactions, ...toRestoreTxs];

  const nextAccounts = current.accounts.map((acc) => {
    const delta = patch.accountUndoDeltas[acc.id];
    if (!delta) return acc;
    return {
      ...acc,
      currentBalance: acc.currentBalance + delta,
    };
  });

  const existingDebtIds = new Set(current.debts.map((d) => d.id));
  const restoredDebts = patch.removedDebts.filter((d) => !existingDebtIds.has(d.id));
  const nextDebts = [
    ...current.debts.map((d) => {
      const delta = patch.debtUndoBalanceDeltas[d.id];
      if (!delta) return d;
      return {
        ...d,
        balance: Math.max(0, d.balance + delta),
      };
    }),
    ...restoredDebts,
  ];

  const existingEmIds = new Set(current.emergencyTransactions.map((e) => e.id));
  const nextEmergencyTransactions = [
    ...current.emergencyTransactions,
    ...patch.removedEmergencyTransactions.filter((e) => !existingEmIds.has(e.id)),
  ];

  const existingFaIds = new Set(current.fixedAssets.map((f) => f.id));
  const nextFixedAssets = [
    ...current.fixedAssets,
    ...patch.removedFixedAssets.filter((f) => !existingFaIds.has(f.id)),
  ];

  let nextInvestments = current.investments;
  if (patch.touchedInvestmentsBefore.length > 0) {
    const touchedMap = new Map(patch.touchedInvestmentsBefore.map((i) => [i.id, i]));
    const presentIds = new Set(current.investments.map((i) => i.id));
    nextInvestments = [
      ...current.investments.map((inv) => touchedMap.get(inv.id) ?? inv),
      ...patch.touchedInvestmentsBefore.filter((inv) => !presentIds.has(inv.id)),
    ];
  }

  return {
    transactions: nextTransactions,
    accounts: nextAccounts,
    debts: nextDebts,
    investments: nextInvestments,
    emergencyTransactions: nextEmergencyTransactions,
    fixedAssets: nextFixedAssets,
  };
}

export interface SingleDeleteResult {
  deleted: boolean;
  targetTx?: Transaction;
  pairedTransferTx?: Transaction;
  nextState: LedgerDomainState;
}

/**
 * Pure atomic deletion of a single transaction (including paired Mutasi Keluar/Masuk transfers,
 * adjustments, emergency fund, debts/credit cards, investments, and fixed assets).
 */
export function applySingleTransactionDelete(
  state: LedgerDomainState,
  id: string
): SingleDeleteResult {
  const targetTx = state.transactions.find((t) => t.id === id);
  if (!targetTx) {
    return { deleted: false, nextState: state };
  }

  const safeTxAmount = normalizeAbsAmount(targetTx.amount);
  const targetCatLower = (targetTx.category || '').trim().toLowerCase();
  const pairedTransferTx =
    !targetTx.isAdjustment &&
    targetTx.linkedAccountId &&
    (targetCatLower === 'mutasi keluar' || targetCatLower === 'mutasi masuk')
      ? state.transactions.find(
          (cand) =>
            cand.id !== targetTx.id &&
            !cand.isAdjustment &&
            cand.accountId === targetTx.linkedAccountId &&
            cand.linkedAccountId === targetTx.accountId &&
            cand.date === targetTx.date &&
            Math.abs(normalizeAbsAmount(cand.amount) - safeTxAmount) < 0.005 &&
            ((targetCatLower === 'mutasi keluar' &&
              (cand.category || '').trim().toLowerCase() === 'mutasi masuk') ||
              (targetCatLower === 'mutasi masuk' &&
                (cand.category || '').trim().toLowerCase() === 'mutasi keluar'))
        )
      : undefined;

  const deletedIds = new Set<string>([id, ...(pairedTransferTx ? [pairedTransferTx.id] : [])]);
  const nextTransactions = state.transactions.filter((t) => !deletedIds.has(t.id));
  let nextAccounts = state.accounts;
  let nextDebts = state.debts;
  let nextInvestments = state.investments;
  let nextEmergencyTransactions = state.emergencyTransactions;
  let nextFixedAssets = state.fixedAssets;

  if (targetTx.isAdjustment) {
    if (targetTx.adjustmentType === 'investment_depreciation' && targetTx.linkedInvestmentId) {
      nextInvestments = state.investments.map((inv) => {
        if (inv.id === targetTx.linkedInvestmentId) {
          const restoredBal = inv.balance + safeTxAmount;
          const qty = inv.quantity ?? inv.units ?? 0;
          const nextUnitPrice = qty > 0 ? restoredBal / qty : inv.currentUnitPrice ?? inv.unitPrice;
          return {
            ...inv,
            balance: restoredBal,
            ...(qty > 0 ? { unitPrice: nextUnitPrice, currentUnitPrice: nextUnitPrice } : {}),
          };
        }
        return inv;
      });
    } else if (targetTx.adjustmentType === 'debt_interest_accrual' && targetTx.linkedDebtId) {
      nextDebts = state.debts.map((d) =>
        d.id === targetTx.linkedDebtId
          ? { ...d, balance: Math.max(0, d.balance - safeTxAmount) }
          : d
      );
    } else if (targetTx.adjustmentType === 'fixed_asset_depreciation' && targetTx.linkedFixedAssetId) {
      nextFixedAssets = state.fixedAssets.map((fa) => {
        if (fa.id !== targetTx.linkedFixedAssetId) return fa;
        const remainingAdjustments = (fa.manualAdjustments || []).filter(
          (adj) =>
            adj.id !== targetTx.linkedFixedAssetAdjustmentId &&
            !(
              adj.isAutoYearEnd &&
              targetTx.adjustmentPeriodKey &&
              adj.periodKey === targetTx.adjustmentPeriodKey
            )
        );
        const restoredRateEffectiveDate =
          fa.rateEffectiveDate === targetTx.date
            ? targetTx.previousRateEffectiveDate || fa.acquisitionDate
            : fa.rateEffectiveDate;
        return {
          ...fa,
          manualAdjustments: remainingAdjustments,
          rateEffectiveDate: restoredRateEffectiveDate,
        };
      });
    } else if (
      targetTx.adjustmentType === 'reconciliation' &&
      Boolean(targetTx.reconciliationEvidenceReference?.trim()) &&
      Boolean(targetTx.reconciliationEvidenceConfirmedAt) &&
      targetTx.accountId
    ) {
      const reconDelta = targetTx.type === 'income' ? safeTxAmount : -safeTxAmount;
      nextAccounts = state.accounts.map((acc) =>
        acc.id === targetTx.accountId ? applyAccountBalanceChange(acc, -reconDelta) : acc
      );
    }

    return {
      deleted: true,
      targetTx,
      pairedTransferTx,
      nextState: {
        transactions: nextTransactions,
        accounts: nextAccounts,
        debts: nextDebts,
        investments: nextInvestments,
        emergencyTransactions: nextEmergencyTransactions,
        fixedAssets: nextFixedAssets,
      },
    };
  }

  // Standard cash/credit account reversal
  nextAccounts = state.accounts.map((acc) => {
    let updated = acc;
    if (updated.id === targetTx.accountId) {
      updated = applyAccountBalanceChange(updated, -getTransactionAccountDelta(targetTx));
    }
    if (pairedTransferTx && updated.id === pairedTransferTx.accountId) {
      updated = applyAccountBalanceChange(updated, -getTransactionAccountDelta(pairedTransferTx));
    }
    return updated;
  });

  // 1. Emergency Fund revert
  if (
    targetTx.linkedEmergencyTxId ||
    targetTx.category === 'Tabungan Darurat' ||
    targetTx.category === 'Pencairan Dana Darurat'
  ) {
    if (targetTx.linkedEmergencyTxId) {
      nextEmergencyTransactions = state.emergencyTransactions.filter(
        (etx) =>
          etx.id !== targetTx.linkedEmergencyTxId && etx.linkedTransactionId !== targetTx.id
      );
    } else if (state.emergencyTransactions.some((etx) => etx.linkedTransactionId === targetTx.id)) {
      nextEmergencyTransactions = state.emergencyTransactions.filter(
        (etx) => etx.linkedTransactionId !== targetTx.id
      );
    } else {
      let removedOne = false;
      nextEmergencyTransactions = state.emergencyTransactions.filter((etx) => {
        if (!removedOne && etx.amount === targetTx.amount && etx.date === targetTx.date) {
          removedOne = true;
          return false;
        }
        return true;
      });
    }
  }

  // 2. Debt revert
  if (targetTx.linkedDebtId && targetTx.linkedDebtAction === 'pay') {
    if (targetTx.linkedDebtId.startsWith('acc-debt-')) {
      const targetAccId = targetTx.linkedDebtId.replace('acc-debt-', '');
      nextAccounts = nextAccounts.map((acc) =>
        acc.id === targetAccId ? applyCreditBillPayment(acc, safeTxAmount, 'revert') : acc
      );
    } else {
      const principalPayAmt = targetTx.linkedKprBreakdown
        ? normalizeDebtPaymentBreakdown(targetTx.amount, targetTx.linkedKprBreakdown).principalPart
        : safeTxAmount;
      nextDebts = state.debts.map((d) =>
        d.id === targetTx.linkedDebtId ? { ...d, balance: d.balance + principalPayAmt } : d
      );
    }
  } else if (targetTx.linkedDebtAction === 'create') {
    nextDebts = state.debts.filter((d) =>
      targetTx.linkedDebtId
        ? d.id !== targetTx.linkedDebtId
        : !(d.balance === targetTx.amount && d.name === targetTx.description)
    );
  }

  // 3. Investment revert
  if (targetTx.linkedInvestmentAction === 'buy') {
    nextInvestments = state.investments
      .map((inv) => {
        const isMatched = targetTx.linkedInvestmentId
          ? inv.id === targetTx.linkedInvestmentId
          : targetTx.description.toLowerCase().includes(inv.name.toLowerCase().trim());
        if (!isMatched) return inv;

        const currentCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
        const currentQty = inv.quantity ?? inv.units ?? 0;
        const unitPx =
          targetTx.unitPrice ||
          inv.purchaseUnitPrice ||
          inv.marketBuyPrice ||
          inv.unitPrice ||
          inv.currentUnitPrice ||
          0;
        const qtyToRemove =
          targetTx.units && targetTx.units > 0
            ? targetTx.units
            : unitPx > 0
              ? targetTx.amount / unitPx
              : inv.balance > 0 && currentQty > 0
                ? (currentQty * targetTx.amount) / inv.balance
                : 0;
        const newQty = Math.max(0, currentQty - qtyToRemove);
        const newCap = Math.max(0, currentCap - targetTx.amount);
        const effectiveCurrentPrice =
          inv.currentUnitPrice ||
          inv.unitPrice ||
          (currentQty > 0 ? inv.balance / currentQty : unitPx);
        const newBal = newQty > 0 ? Math.max(0, newQty * effectiveCurrentPrice) : 0;
        const nextAvgBuyPrice = newQty > 0 ? newCap / newQty : inv.purchaseUnitPrice;
        const nextPriceHistory = (inv.priceHistory || []).filter(
          (ph) => ph.id !== `ph-buy-${targetTx.id}`
        );

        return {
          ...inv,
          quantity: newQty,
          units: newQty,
          balance: newBal,
          initialCapital: newCap,
          priceHistory: nextPriceHistory,
          ...(nextAvgBuyPrice !== undefined ? { purchaseUnitPrice: nextAvgBuyPrice } : {}),
        };
      })
      .filter((inv) => inv.balance > 0 || (inv.quantity ?? inv.units ?? 0) > 0);
  } else if (targetTx.linkedInvestmentAction === 'sell') {
    nextInvestments = state.investments.map((inv) => {
      const isMatched = targetTx.linkedInvestmentId
        ? inv.id === targetTx.linkedInvestmentId
        : targetTx.description.toLowerCase().includes(inv.name.toLowerCase().trim());
      if (!isMatched) return inv;

      const currentCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
      const currentQty = inv.quantity ?? inv.units ?? 0;
      const unitPx = targetTx.unitPrice || inv.unitPrice || inv.currentUnitPrice || 0;
      const qtyToRestore =
        targetTx.units && targetTx.units > 0
          ? targetTx.units
          : unitPx > 0
            ? (targetTx.amount + normalizeAbsAmount(targetTx.investmentFeeOrTax)) / unitPx
            : inv.balance > 0 && currentQty > 0
              ? (currentQty * targetTx.amount) / inv.balance
              : 0;
      const avgBuy =
        inv.purchaseUnitPrice && inv.purchaseUnitPrice > 0
          ? inv.purchaseUnitPrice
          : currentQty > 0
            ? currentCap / currentQty
            : unitPx;
      const capToRestore =
        targetTx.investmentCostBasis !== undefined
          ? normalizeAbsAmount(targetTx.investmentCostBasis)
          : qtyToRestore > 0 && avgBuy > 0
            ? qtyToRestore * avgBuy
            : targetTx.amount;
      const restoredQty = currentQty + qtyToRestore;
      const effectiveCurrentPrice =
        inv.currentUnitPrice ||
        inv.unitPrice ||
        (currentQty > 0 ? inv.balance / currentQty : unitPx);
      const restoredBal =
        restoredQty > 0 && effectiveCurrentPrice > 0
          ? restoredQty * effectiveCurrentPrice
          : inv.balance + targetTx.amount;
      const restoredCap = currentCap + capToRestore;
      const nextPriceHistory = (inv.priceHistory || []).filter(
        (ph) => ph.id !== `ph-sell-${targetTx.id}`
      );

      return {
        ...inv,
        quantity: restoredQty,
        units: restoredQty,
        balance: restoredBal,
        initialCapital: restoredCap,
        priceHistory: nextPriceHistory,
        ...(restoredQty > 0 ? { purchaseUnitPrice: restoredCap / restoredQty } : {}),
      };
    });
  } else if (
    targetTx.type === 'income' &&
    targetTx.linkedInvestmentId &&
    !targetTx.linkedInvestmentAction
  ) {
    nextInvestments = state.investments.map((inv) =>
      inv.id === targetTx.linkedInvestmentId
        ? {
            ...inv,
            dividendsOrInterest: Math.max(0, (inv.dividendsOrInterest || 0) - targetTx.amount),
          }
        : inv
    );
  }

  // 4. Fixed Asset revert
  if (targetTx.linkedFixedAssetAction === 'buy' || targetTx.linkedFixedAssetId) {
    nextFixedAssets = state.fixedAssets.filter(
      (fa) => fa.id !== targetTx.linkedFixedAssetId && fa.linkedTransactionId !== targetTx.id
    );
  }

  return {
    deleted: true,
    targetTx,
    pairedTransferTx,
    nextState: {
      transactions: nextTransactions,
      accounts: nextAccounts,
      debts: nextDebts,
      investments: nextInvestments,
      emergencyTransactions: nextEmergencyTransactions,
      fixedAssets: nextFixedAssets,
    },
  };
}

