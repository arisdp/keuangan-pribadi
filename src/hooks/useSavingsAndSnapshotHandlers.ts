import type React from 'react';
import { useEffect, useMemo } from 'react';
import {
  Account,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  SavingsGoal,
} from '../types';
import {
  calculateCombinedPortfolioWealth,
  calculateTotalDebts,
  calculateTotalEmergencyFund,
  calculateTotalLiquidCash,
  syncKprDebtsToFixedAssets,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import { formatCurrencyIDR } from '../utils/formatters';
import {
  applyBatchInvestmentPriceUpdates,
  BatchPriceUpdateInput,
  deleteNetWorthSnapshot,
  loadNetWorthSnapshots,
  NetWorthSnapshot,
  recordNetWorthSnapshot,
  saveNetWorthSnapshots,
} from '../utils/portfolioValuationEngine';
import { showToast } from '../utils/toast';

export interface UseSavingsAndSnapshotHandlersParams {
  username?: string;
  accounts: Account[];
  emergencyTransactions: EmergencyFundTransaction[];
  fixedAssets: FixedAsset[];
  debts: Debt[];
  investments: InvestmentAsset[];
  setInvestments: React.Dispatch<React.SetStateAction<InvestmentAsset[]>>;
  setNetWorthSnapshots: React.Dispatch<React.SetStateAction<NetWorthSnapshot[]>>;
  setSavingsGoals: React.Dispatch<React.SetStateAction<SavingsGoal[]>>;
  requireWritePermission: (actionDesc: string) => boolean;
}

export function useSavingsAndSnapshotHandlers({
  username,
  accounts,
  emergencyTransactions,
  fixedAssets,
  debts,
  investments,
  setInvestments,
  setNetWorthSnapshots,
  setSavingsGoals,
  requireWritePermission,
}: UseSavingsAndSnapshotHandlersParams) {
  useEffect(() => {
    setNetWorthSnapshots(loadNetWorthSnapshots(username));
  }, [username, setNetWorthSnapshots]);

  const computeCurrentWealthSnapshotValues = (overrideInvestments?: InvestmentAsset[]) => {
    const todayStr = toLocalYYYYMMDD();
    const effInvestments = overrideInvestments ?? investments;
    const liquidCash = calculateTotalLiquidCash(accounts);
    const emergencyFundValue = calculateTotalEmergencyFund(emergencyTransactions);
    const syncedFixed = syncKprDebtsToFixedAssets(fixedAssets, debts, todayStr);
    const combinedPortfolio = calculateCombinedPortfolioWealth(
      effInvestments,
      syncedFixed,
      debts,
      todayStr
    );
    const investmentValue = combinedPortfolio.totalInvestmentValue;
    const fixedAssetValue = combinedPortfolio.totalFixedAssetBookValue;
    const totalAssets = liquidCash + emergencyFundValue + investmentValue + fixedAssetValue;
    const totalDebtsVal = calculateTotalDebts(accounts, debts);
    const netWorth = totalAssets - totalDebtsVal;
    return {
      date: todayStr,
      liquidCash,
      emergencyFundValue,
      investmentValue,
      fixedAssetValue,
      totalAssets,
      totalDebts: totalDebtsVal,
      netWorth,
    };
  };

  const currentNetWorthForValuation = useMemo(() => {
    return computeCurrentWealthSnapshotValues().netWorth;
  }, [accounts, emergencyTransactions, fixedAssets, debts, investments]);

  const handleCaptureNetWorthSnapshot = (options?: {
    source?: 'manual' | 'batch_price_update';
    date?: string;
    note?: string;
    overrideInvestments?: InvestmentAsset[];
    silent?: boolean;
  }) => {
    if (!requireWritePermission('mencatat snapshot kekayaan bersih')) return;
    const metrics = computeCurrentWealthSnapshotValues(options?.overrideInvestments);
    const snapDate = options?.date || metrics.date;
    setNetWorthSnapshots((prev) => {
      const next = recordNetWorthSnapshot(prev, {
        date: snapDate,
        netWorth: metrics.netWorth,
        totalAssets: metrics.totalAssets,
        totalDebts: metrics.totalDebts,
        liquidCash: metrics.liquidCash,
        investmentValue: metrics.investmentValue,
        fixedAssetValue: metrics.fixedAssetValue,
        emergencyFundValue: metrics.emergencyFundValue,
        source: options?.source || 'manual',
        note: options?.note,
      });
      saveNetWorthSnapshots(username, next);
      return next;
    });
    if (!options?.silent) {
      showToast({
        type: 'success',
        title: 'Snapshot Kekayaan Bersih Tercatat',
        message: `Valuasi tanggal ${snapDate}: ${formatCurrencyIDR(metrics.netWorth)}.`,
        duration: 3400,
      });
    }
  };

  const handleDeleteNetWorthSnapshot = (id: string) => {
    if (!requireWritePermission('menghapus snapshot kekayaan bersih')) return;
    setNetWorthSnapshots((prev) => {
      const next = deleteNetWorthSnapshot(prev, id);
      saveNetWorthSnapshots(username, next);
      return next;
    });
    showToast({
      type: 'info',
      title: 'Snapshot Dihapus',
      message: 'Titik snapshot valuasi berhasil dihapus dari riwayat.',
      duration: 2400,
    });
  };

  const handleBatchUpdateInvestmentPrices = (
    updates: BatchPriceUpdateInput[],
    options: { date: string; note: string; recordNetWorthSnapshot: boolean }
  ) => {
    if (!requireWritePermission('memperbarui harga aset investasi')) return;
    const result = applyBatchInvestmentPriceUpdates(investments, updates, {
      date: options.date,
      note: options.note,
    });
    if (result.updatedCount === 0) return;

    setInvestments(result.updatedInvestments);

    if (options.recordNetWorthSnapshot) {
      handleCaptureNetWorthSnapshot({
        source: 'batch_price_update',
        date: options.date,
        note: options.note || `Update harga ${result.updatedCount} aset`,
        overrideInvestments: result.updatedInvestments,
        silent: true,
      });
    }

    const deltaSign = result.totalDeltaValue >= 0 ? '+' : '';
    showToast({
      type: 'success',
      title: `${result.updatedCount} Harga Aset Diperbarui`,
      message: `Perubahan valuasi portofolio: ${deltaSign}${formatCurrencyIDR(result.totalDeltaValue)}${options.recordNetWorthSnapshot ? ' · Snapshot kekayaan bersih tersimpan.' : '.'}`,
      duration: 4200,
    });
  };

  const handleAddSavingsGoal = (newGoal: Omit<SavingsGoal, 'id'>) => {
    if (!requireWritePermission('menambah target tabungan')) return;
    const goal: SavingsGoal = {
      ...newGoal,
      id: `goal-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    };
    setSavingsGoals((prev) => [goal, ...prev]);
  };

  const handleUpdateSavingsGoal = (id: string, updated: Partial<SavingsGoal>) => {
    if (!requireWritePermission('mengubah target tabungan')) return;
    setSavingsGoals((prev) =>
      prev.map((g) => (g.id === id ? { ...g, ...updated } : g))
    );
  };

  const handleDeleteSavingsGoal = (id: string) => {
    if (!requireWritePermission('menghapus target tabungan')) return;
    setSavingsGoals((prev) => prev.filter((g) => g.id !== id));
  };

  const handleDepositSavingsGoal = (id: string, amount: number) => {
    if (!requireWritePermission('menyetor ke target tabungan')) return;
    setSavingsGoals((prev) =>
      prev.map((g) =>
        g.id === id ? { ...g, currentAmount: g.currentAmount + amount } : g
      )
    );
  };

  return {
    currentNetWorthForValuation,
    handleCaptureNetWorthSnapshot,
    handleDeleteNetWorthSnapshot,
    handleBatchUpdateInvestmentPrices,
    handleAddSavingsGoal,
    handleUpdateSavingsGoal,
    handleDeleteSavingsGoal,
    handleDepositSavingsGoal,
  };
}
