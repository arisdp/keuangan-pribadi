import type { Dispatch, SetStateAction } from 'react';
import type {
  Account,
  Debt,
  FixedAsset,
  FixedAssetAdjustment,
  FixedAssetCategory,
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
import {
  buildBatchSyncedFixedAssetDepreciationAdjustments,
  buildSyncedFixedAssetDepreciationAdjustment,
  isCreditAccount,
  normalizeAbsAmount,
  syncKprDebtsToFixedAssets,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import { isGoldInvestmentAsset } from '../utils/goldPricing';
import { findLockedClosingForDate } from '../utils/monthlyClosingAudit';
import { formatCurrencyIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';

export interface AddFixedAssetPayload {
  name: string;
  category: FixedAssetCategory;
  purchasePrice: number;
  acquisitionDate: string;
  annualRatePct: number;
  fundingMode: 'account_deduction' | 'direct_record';
  linkedAccountId?: string;
  notes?: string;
}

export interface UseInvestmentAndAssetHandlersParams {
  accounts: Account[];
  debts: Debt[];
  transactions: Transaction[];
  fixedAssets: FixedAsset[];
  masterCategories?: CategoryNode[];
  coaList: AccountCOA[];
  monthlyClosings: MonthlyClosingStatement[];
  setInvestments: Dispatch<SetStateAction<InvestmentAsset[]>>;
  setFixedAssets: Dispatch<SetStateAction<FixedAsset[]>>;
  setTransactions: Dispatch<SetStateAction<Transaction[]>>;
  handleAddTransaction: (
    newTx: Omit<Transaction, 'id'> & {
      id?: string;
      linkedFixedAssetId?: string;
      linkedFixedAssetAction?: 'buy';
    }
  ) => boolean;
  requireWritePermission: (actionLabel: string) => boolean;
  generateUniqueId: (prefix: string) => string;
}

export function useInvestmentAndAssetHandlers({
  accounts,
  debts,
  transactions,
  fixedAssets,
  masterCategories = DEFAULT_CATEGORY_HIERARCHY,
  coaList: _coaList,
  monthlyClosings,
  setInvestments,
  setFixedAssets,
  setTransactions,
  handleAddTransaction,
  requireWritePermission,
  generateUniqueId,
}: UseInvestmentAndAssetHandlersParams) {
  // Investment handlers (auto-appends priceHistory when market unit price changes)
  const handleUpdateInvestment = (id: string, updatedFields: Partial<InvestmentAsset>) => {
    if (!requireWritePermission('memperbarui portofolio investasi')) return;
    const today = toLocalYYYYMMDD();
    setInvestments((prev) =>
      prev.map((inv) => {
        if (inv.id === id) {
          const oldPrice = inv.currentUnitPrice ?? inv.unitPrice ?? 0;
          const merged = { ...inv, ...updatedFields };
          if (updatedFields.quantity !== undefined) {
            merged.units = updatedFields.quantity;
          } else if (updatedFields.units !== undefined) {
            merged.quantity = updatedFields.units;
          }
          if (updatedFields.unitPrice !== undefined) {
            merged.currentUnitPrice = updatedFields.unitPrice;
          } else if (updatedFields.currentUnitPrice !== undefined) {
            merged.unitPrice = updatedFields.currentUnitPrice;
          }
          const newPrice = merged.currentUnitPrice ?? merged.unitPrice ?? 0;
          const oldMarketBuy = inv.marketBuyPrice ?? 0;
          const newMarketBuy = merged.marketBuyPrice ?? 0;
          const isGold = isGoldInvestmentAsset(merged);
          const priceChanged = Math.abs(newPrice - oldPrice) >= 0.01;
          const marketBuyChanged = isGold && Math.abs(newMarketBuy - oldMarketBuy) >= 0.01;

          if (
            updatedFields.priceHistory === undefined &&
            newPrice > 0 &&
            (priceChanged || marketBuyChanged)
          ) {
            const existingHistory = inv.priceHistory || [];
            const changePct = oldPrice > 0 ? ((newPrice - oldPrice) / oldPrice) * 100 : 0;
            const seededHistory =
              existingHistory.length === 0 && oldPrice > 0 && inv.dateAdded && inv.dateAdded < today
                ? [
                    {
                      id: `ph-base-${inv.id}`,
                      assetId: inv.id,
                      assetName: merged.name,
                      date: inv.dateAdded,
                      unitPrice: oldPrice,
                      ...(isGold && (oldMarketBuy > 0 || inv.purchaseUnitPrice)
                        ? { buyUnitPrice: oldMarketBuy > 0 ? oldMarketBuy : inv.purchaseUnitPrice }
                        : {}),
                      note: isGold ? 'Harga Awal Emas Tercatat' : 'Harga Awal Tercatat',
                    },
                  ]
                : existingHistory;
            merged.priceHistory = [
              ...seededHistory.filter((ph) => ph.date !== today),
              {
                id: `ph-upd-${Date.now()}`,
                assetId: inv.id,
                assetName: merged.name,
                date: today,
                unitPrice: newPrice,
                ...(isGold && newMarketBuy > 0 ? { buyUnitPrice: newMarketBuy } : {}),
                previousUnitPrice: oldPrice > 0 ? oldPrice : undefined,
                changePercentage: oldPrice > 0 ? Number(changePct.toFixed(2)) : undefined,
                note: isGold
                  ? 'Update Harga Emas (Buyback & Harga Beli)'
                  : 'Update Harga Pasar (Mark-to-Market)',
              },
            ].sort((a, b) => a.date.localeCompare(b.date));
          }
          return merged;
        }
        return inv;
      })
    );
  };

  // Fixed Assets & KPR Equity Handlers
  const handleAddFixedAsset = (payload: AddFixedAssetPayload): boolean => {
    const normalizedPrice = normalizeAbsAmount(payload.purchasePrice);
    if (!payload.name.trim() || normalizedPrice <= 0) return false;

    const lockedPeriod = findLockedClosingForDate(payload.acquisitionDate, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Pembelian/pencatatan aset tetap bertanggal ${payload.acquisitionDate} diblokir karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return false;
    }

    const fixedAssetId = generateUniqueId('fa');
    let linkedTxId: string | undefined;

    if (payload.fundingMode === 'account_deduction') {
      const sourceAcc = accounts.find((a) => a.id === payload.linkedAccountId);
      if (!sourceAcc) {
        showToast({
          type: 'error',
          title: 'Rekening Tidak Ditemukan',
          message: 'Pilih rekening sumber dana yang valid untuk mencatat pembelian aset tetap.',
        });
        return false;
      }
      if (!isCreditAccount(sourceAcc) && sourceAcc.currentBalance < normalizedPrice) {
        showToast({
          type: 'error',
          title: 'Saldo Rekening Tidak Mencukupi',
          message: `Saldo ${sourceAcc.name} (${formatCurrencyIDR(sourceAcc.currentBalance)}) kurang dari harga beli ${formatCurrencyIDR(normalizedPrice)}.`,
        });
        return false;
      }

      const preTxId = generateUniqueId('tx-fa');
      const faCategory = 'Pembelian Aset Tetap';
      const faCategoryId = resolveCategoryIdByName(faCategory, masterCategories, 'expense');
      const ok = handleAddTransaction({
        id: preTxId,
        date: payload.acquisitionDate || toLocalYYYYMMDD(),
        accountId: sourceAcc.id,
        type: 'expense',
        category: faCategory,
        ...(faCategoryId ? { categoryId: faCategoryId } : {}),
        financialImpact: 'asset',
        description: `Pembelian Aset Tetap: ${payload.name.trim()}`,
        amount: normalizedPrice,
        linkedFixedAssetId: fixedAssetId,
        linkedFixedAssetAction: 'buy',
      });
      if (!ok) return false;
      linkedTxId = preTxId;
    }

    const newAsset: FixedAsset = {
      id: fixedAssetId,
      name: payload.name.trim(),
      category: payload.category,
      purchasePrice: normalizedPrice,
      acquisitionDate: payload.acquisitionDate || toLocalYYYYMMDD(),
      annualRatePct: Number.isFinite(payload.annualRatePct) ? payload.annualRatePct : 0,
      rateEffectiveDate: payload.acquisitionDate || toLocalYYYYMMDD(),
      fundingMode: payload.fundingMode,
      linkedAccountId: payload.fundingMode === 'account_deduction' ? payload.linkedAccountId : undefined,
      linkedTransactionId: linkedTxId,
      isKprLinked: false,
      manualAdjustments: [],
      notes: payload.notes,
    };

    setFixedAssets((prev) => [newAsset, ...prev]);
    showToast({
      type: 'success',
      title: 'Aset Tetap Ditambahkan',
      message:
        payload.fundingMode === 'account_deduction'
          ? `Aset "${newAsset.name}" (${formatCurrencyIDR(normalizedPrice)}) berhasil dicatat dan dipotong dari saldo rekening.`
          : `Aset "${newAsset.name}" (${formatCurrencyIDR(normalizedPrice)}) berhasil dicatat langsung ke daftar aset tetap.`,
    });
    return true;
  };

  const handleUpdateFixedAsset = (id: string, updated: Partial<FixedAsset>) => {
    setFixedAssets((prev) =>
      prev.map((asset) => (asset.id === id ? { ...asset, ...updated } : asset))
    );
  };

  const handleDeleteFixedAsset = (id: string) => {
    setFixedAssets((prev) => prev.filter((asset) => asset.id !== id));
    showToast({
      type: 'info',
      title: 'Aset Tetap Dihapus',
      message: 'Data aset tetap telah dihapus dari daftar kepemilikan.',
    });
  };

  const handleAddFixedAssetAdjustment = (
    assetId: string,
    adjustment: Omit<FixedAssetAdjustment, 'id'>
  ) => {
    const lockedPeriod = findLockedClosingForDate(adjustment.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Penyesuaian aset bertanggal ${adjustment.date} diblokir karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }
    const newAdj: FixedAssetAdjustment = {
      ...adjustment,
      amount: normalizeAbsAmount(adjustment.amount),
      id: generateUniqueId('fa-adj'),
    };
    setFixedAssets((prev) =>
      prev.map((asset) =>
        asset.id === assetId
          ? {
              ...asset,
              manualAdjustments: [newAdj, ...(asset.manualAdjustments || [])],
            }
          : asset
      )
    );
    showToast({
      type: 'success',
      title: 'Penyesuaian Nilai Tercatat',
      message: `${adjustment.type === 'appreciation' ? 'Penambahan nilai' : 'Penyusutan'} sebesar ${formatCurrencyIDR(newAdj.amount)} berhasil disimpan.`,
    });
  };

  const handleDeleteFixedAssetAdjustment = (assetId: string, adjustmentId: string) => {
    const targetAsset = fixedAssets.find((a) => a.id === assetId);
    const targetAdj = targetAsset?.manualAdjustments?.find((adj) => adj.id === adjustmentId);
    if (targetAdj) {
      const lockedPeriod = findLockedClosingForDate(targetAdj.date, monthlyClosings);
      if (lockedPeriod) {
        showToast({
          type: 'warning',
          title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
          message: `Penyesuaian aset bertanggal ${targetAdj.date} tidak dapat dihapus karena periode sudah ditutup (Done).`,
          duration: 5000,
        });
        return;
      }
    }
    setFixedAssets((prev) =>
      prev.map((asset) =>
        asset.id === assetId
          ? {
              ...asset,
              manualAdjustments: (asset.manualAdjustments || []).filter(
                (adj) => adj.id !== adjustmentId
              ),
            }
          : asset
      )
    );
  };

  const handleSyncFixedAssetDepreciation = (assetId: string) => {
    const target =
      fixedAssets.find((fa) => fa.id === assetId) ||
      syncKprDebtsToFixedAssets(fixedAssets, debts).find((fa) => fa.id === assetId);
    if (!target) return;

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const synced = buildSyncedFixedAssetDepreciationAdjustment(target, debts, todayStr, {
      existingTransactions: transactions,
    });

    if (!synced.applied || !synced.adjustingTransaction || !synced.adjustment) {
      showToast({
        type: 'info',
        title: 'Tidak Ada Penyusutan Tertunda',
        message: `Penyusutan untuk "${target.name}" sudah tersinkronisasi sampai tanggal ${todayStr}.`,
      });
      return;
    }

    const lockedPeriod = findLockedClosingForDate(synced.adjustingTransaction.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Posting penyusutan bertanggal ${synced.adjustingTransaction.date} diblokir karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }

    setFixedAssets((prev) =>
      prev.some((fa) => fa.id === assetId)
        ? prev.map((fa) => (fa.id === assetId ? synced.updatedAsset : fa))
        : [...prev, synced.updatedAsset]
    );
    setTransactions((prev) => {
      if (prev.some((t) => t.id === synced.adjustingTransaction!.id)) return prev;
      return [synced.adjustingTransaction!, ...prev];
    });
    showToast({
      type: 'success',
      title: 'Penyusutan Aset Tetap Disinkronkan',
      message: `Penyusutan "${target.name}" sebesar ${formatCurrencyIDR(synced.adjustment.amount)} (${synced.depreciation.elapsedDays} hr) telah dicatat ke riwayat aset & jurnal penyesuaian.`,
      duration: 4500,
    });
  };

  const handleSyncAllFixedAssetDepreciations = () => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const syncedList = syncKprDebtsToFixedAssets(fixedAssets, debts, todayStr);
    const batch = buildBatchSyncedFixedAssetDepreciationAdjustments(syncedList, debts, todayStr, {
      existingTransactions: transactions,
    });

    if (batch.appliedCount === 0 || batch.newAdjustingTransactions.length === 0) {
      showToast({
        type: 'info',
        title: 'Semua Penyusutan Sudah Sinkron',
        message: `Tidak ada penyusutan tertunda untuk aset tetap bersaldo susut sampai tanggal ${todayStr}.`,
      });
      return;
    }

    const updatedById = new Map<string, FixedAsset>();
    batch.updatedAssets.forEach((asset) => {
      updatedById.set(asset.id, asset);
    });
    const modifiedIds = new Set<string>(
      batch.newAdjustingTransactions
        .map((tx) => tx.linkedFixedAssetId)
        .filter((id): id is string => Boolean(id))
    );

    setFixedAssets((prev) => {
      const existingIds = new Set(prev.map((a) => a.id));
      const merged = prev.map((a) => (modifiedIds.has(a.id) ? updatedById.get(a.id) || a : a));
      batch.updatedAssets.forEach((a) => {
        if (modifiedIds.has(a.id) && !existingIds.has(a.id)) {
          merged.push(a);
        }
      });
      return merged;
    });

    setTransactions((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const toAdd = batch.newAdjustingTransactions.filter((t) => !existingIds.has(t.id));
      return toAdd.length > 0 ? [...toAdd, ...prev] : prev;
    });

    showToast({
      type: 'success',
      title: `${batch.appliedCount} Jurnal Penyusutan Diposting`,
      message: `Total penyusutan sebesar ${formatCurrencyIDR(batch.totalDepreciationPosted)} telah dicatat ke jurnal non-kas (Dr 5960 / Cr 1690) dan nilai buku diperbarui.`,
      duration: 5000,
    });
  };

  return {
    handleUpdateInvestment,
    handleAddFixedAsset,
    handleUpdateFixedAsset,
    handleDeleteFixedAsset,
    handleAddFixedAssetAdjustment,
    handleDeleteFixedAssetAdjustment,
    handleSyncFixedAssetDepreciation,
    handleSyncAllFixedAssetDepreciations,
  };
}
