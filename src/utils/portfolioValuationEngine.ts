import { Account, InvestmentAsset, InvestmentPriceHistory, Transaction } from '../types';
import {
  classifyTransaction,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  toLocalYYYYMMDD,
} from './accountingEngine';
import { getGoldPricingMetrics, isGoldInvestmentAsset } from './goldPricing';

export interface BatchPriceDraft {
  unitPrice: number;
  marketBuyPrice?: number;
}

export interface BatchPriceUpdateInput {
  id: string;
  newUnitPrice: number;
  newMarketBuyPrice?: number;
}

export interface BatchPricePreviewRow {
  asset: InvestmentAsset;
  isGold: boolean;
  units: number;
  unitName: string;
  oldUnitPrice: number;
  newUnitPrice: number;
  oldMarketBuyPrice?: number;
  newMarketBuyPrice?: number;
  oldValuation: number;
  newValuation: number;
  deltaValue: number;
  deltaPct: number;
  hasChanged: boolean;
  lastUpdatedDate?: string;
}

export interface BatchPricePreviewSummary {
  rows: BatchPricePreviewRow[];
  changedCount: number;
  totalOldValuation: number;
  totalNewValuation: number;
  totalDeltaValue: number;
  totalDeltaPct: number;
}

export interface NetWorthSnapshot {
  id: string;
  date: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  netWorth: number;
  totalAssets: number;
  totalDebts: number;
  liquidCash: number;
  investmentValue: number;
  fixedAssetValue: number;
  emergencyFundValue: number;
  /** Optional total IDR balance of non-IDR wallets at snapshot time for FX roll-forward reconciliation */
  foreignCurrencyExposureIdr?: number;
  /** Optional FX rates to IDR captured for held non-IDR currencies at snapshot time */
  fxSnapshotRates?: Record<string, number>;
  source: 'manual' | 'batch_price_update';
  note?: string;
}

export interface NetWorthHistoryPoint {
  monthKey: string;
  label: string;
  netWorth: number;
  totalAssets: number;
  totalDebts: number;
  momDeltaAmount: number;
  momDeltaPct: number;
  hasRecordedSnapshot: boolean;
  snapshotDate?: string;
  snapshotSource?: 'manual' | 'batch_price_update';
  snapshotNote?: string;
}

export interface NetWorthHistorySeriesResult {
  points: NetWorthHistoryPoint[];
  periodDeltaAmount: number;
  periodDeltaPct: number;
  averageMonthlyGrowth: number;
  recordedSnapshotMonths: number;
  bestMonth: NetWorthHistoryPoint | null;
}

const SNAPSHOT_STORAGE_PREFIX = 'nw_net_worth_snapshots_v1_';
const MONTH_LABELS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function getSnapshotStorageKey(userId?: string): string {
  const safeUser = (userId || 'default').trim() || 'default';
  return `${SNAPSHOT_STORAGE_PREFIX}${safeUser}`;
}

export function loadNetWorthSnapshots(userId?: string): NetWorthSnapshot[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(getSnapshotStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is NetWorthSnapshot =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.date === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
          Number.isFinite(Number(item.netWorth))
      )
      .map((item) => ({
        ...item,
        monthKey: item.date.slice(0, 7),
        netWorth: Number(item.netWorth) || 0,
        totalAssets: Number(item.totalAssets) || 0,
        totalDebts: Number(item.totalDebts) || 0,
        liquidCash: Number(item.liquidCash) || 0,
        investmentValue: Number(item.investmentValue) || 0,
        fixedAssetValue: Number(item.fixedAssetValue) || 0,
        emergencyFundValue: Number(item.emergencyFundValue) || 0,
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  } catch {
    return [];
  }
}

export function saveNetWorthSnapshots(
  userId: string | undefined,
  snapshots: NetWorthSnapshot[]
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(
      getSnapshotStorageKey(userId),
      JSON.stringify(snapshots)
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function clearLegacyNetWorthSnapshotsLocal(userId?: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage || !userId) return;
    window.localStorage.removeItem(getSnapshotStorageKey(userId));
  } catch {
    // Ignore storage access errors cleanly
  }
}

export function recordNetWorthSnapshot(
  existing: NetWorthSnapshot[],
  draft: Omit<NetWorthSnapshot, 'id' | 'monthKey'>
): NetWorthSnapshot[] {
  const cleanDate = normalizeLedgerDateYYYYMMDD(draft.date) || toLocalYYYYMMDD();
  const nextEntry: NetWorthSnapshot = {
    ...draft,
    id: `nws-${cleanDate}`,
    date: cleanDate,
    monthKey: cleanDate.slice(0, 7),
    netWorth: Math.round(Number(draft.netWorth) || 0),
    totalAssets: Math.round(Number(draft.totalAssets) || 0),
    totalDebts: Math.round(Number(draft.totalDebts) || 0),
    liquidCash: Math.round(Number(draft.liquidCash) || 0),
    investmentValue: Math.round(Number(draft.investmentValue) || 0),
    fixedAssetValue: Math.round(Number(draft.fixedAssetValue) || 0),
    emergencyFundValue: Math.round(Number(draft.emergencyFundValue) || 0),
  };

  const withoutSameDate = existing.filter((s) => s.date !== cleanDate);
  return [...withoutSameDate, nextEntry].sort((a, b) => a.date.localeCompare(b.date));
}

export function deleteNetWorthSnapshot(
  existing: NetWorthSnapshot[],
  id: string
): NetWorthSnapshot[] {
  return existing.filter((s) => s.id !== id);
}

export function getActivePortfolioAssets(investments: InvestmentAsset[]): InvestmentAsset[] {
  return investments.filter((inv) => {
    const qty = inv.quantity ?? inv.units ?? 0;
    return inv.balance > 0 || qty > 0;
  });
}

export function computeBatchPricePreview(
  investments: InvestmentAsset[],
  drafts: Record<string, BatchPriceDraft>
): BatchPricePreviewSummary {
  const activeAssets = getActivePortfolioAssets(investments);
  let changedCount = 0;
  let totalOldValuation = 0;
  let totalNewValuation = 0;

  const rows: BatchPricePreviewRow[] = activeAssets.map((asset) => {
    const metrics = getGoldPricingMetrics(asset);
    const oldUnitPrice = Math.round(metrics.buybackPrice);
    const oldMarketBuyPrice = metrics.marketBuyPrice
      ? Math.round(metrics.marketBuyPrice)
      : undefined;

    const draft = drafts[asset.id];
    const newUnitPrice =
      draft && Number.isFinite(draft.unitPrice) && draft.unitPrice > 0
        ? draft.unitPrice
        : oldUnitPrice;
    const newMarketBuyPrice =
      metrics.isGold && draft && draft.marketBuyPrice !== undefined && draft.marketBuyPrice > 0
        ? draft.marketBuyPrice
        : oldMarketBuyPrice;

    const oldValuation = Math.round(metrics.currentValuation);
    const effectiveUnits = metrics.units > 0 ? metrics.units : 1;
    const newValuation = Math.round(effectiveUnits * newUnitPrice);
    const deltaValue = newValuation - oldValuation;
    const deltaPct = oldValuation > 0 ? (deltaValue / oldValuation) * 100 : 0;

    const unitPriceChanged = Math.abs(newUnitPrice - oldUnitPrice) >= 0.01;
    const marketBuyChanged =
      metrics.isGold &&
      newMarketBuyPrice !== undefined &&
      Math.abs(newMarketBuyPrice - (oldMarketBuyPrice || 0)) >= 0.01;
    const hasChanged = unitPriceChanged || marketBuyChanged;

    if (hasChanged) changedCount += 1;
    totalOldValuation += oldValuation;
    totalNewValuation += newValuation;

    const sortedHist = [...(asset.priceHistory || [])].sort((a, b) =>
      b.date.localeCompare(a.date)
    );
    const lastUpdatedDate = sortedHist[0]?.date || asset.dateAdded;

    return {
      asset,
      isGold: metrics.isGold,
      units: metrics.units,
      unitName: metrics.unitName,
      oldUnitPrice,
      newUnitPrice,
      oldMarketBuyPrice,
      newMarketBuyPrice,
      oldValuation,
      newValuation,
      deltaValue,
      deltaPct,
      hasChanged,
      lastUpdatedDate,
    };
  });

  const totalDeltaValue = totalNewValuation - totalOldValuation;
  const totalDeltaPct =
    totalOldValuation > 0 ? (totalDeltaValue / totalOldValuation) * 100 : 0;

  return {
    rows,
    changedCount,
    totalOldValuation,
    totalNewValuation,
    totalDeltaValue,
    totalDeltaPct,
  };
}

export function applyBatchInvestmentPriceUpdates(
  investments: InvestmentAsset[],
  updates: BatchPriceUpdateInput[],
  options?: { date?: string; note?: string }
): {
  updatedInvestments: InvestmentAsset[];
  updatedCount: number;
  totalDeltaValue: number;
} {
  const evalDate = normalizeLedgerDateYYYYMMDD(options?.date) || toLocalYYYYMMDD();
  const customNote = (options?.note || '').trim();
  const updateMap = new Map(updates.map((u) => [u.id, u]));

  let updatedCount = 0;
  let totalDeltaValue = 0;

  const updatedInvestments = investments.map((inv) => {
    const upd = updateMap.get(inv.id);
    if (!upd) return inv;

    const metrics = getGoldPricingMetrics(inv);
    const isGold = isGoldInvestmentAsset(inv);
    const oldPrice = metrics.buybackPrice;
    const newPrice = normalizeAbsAmount(upd.newUnitPrice);
    if (newPrice <= 0) return inv;

    const oldMarketBuy = inv.marketBuyPrice ?? 0;
    const nextMarketBuy =
      isGold && upd.newMarketBuyPrice && upd.newMarketBuyPrice > 0
        ? normalizeAbsAmount(upd.newMarketBuyPrice)
        : inv.marketBuyPrice;

    const priceChanged = Math.abs(newPrice - oldPrice) >= 0.01;
    const marketBuyChanged =
      isGold &&
      nextMarketBuy !== undefined &&
      Math.abs(nextMarketBuy - oldMarketBuy) >= 0.01;

    if (!priceChanged && !marketBuyChanged) return inv;

    const effectiveUnits = metrics.units > 0 ? metrics.units : 1;
    const oldVal = Math.round(metrics.currentValuation);
    const newVal = Math.round(effectiveUnits * newPrice);
    totalDeltaValue += newVal - oldVal;
    updatedCount += 1;

    const existingHistory = inv.priceHistory || [];
    const seededHistory: InvestmentPriceHistory[] =
      existingHistory.length === 0 && oldPrice > 0 && inv.dateAdded && inv.dateAdded < evalDate
        ? [
            {
              id: `ph-base-${inv.id}`,
              assetId: inv.id,
              assetName: inv.name,
              date: inv.dateAdded,
              unitPrice: oldPrice,
              ...(isGold && (oldMarketBuy > 0 || inv.purchaseUnitPrice)
                ? { buyUnitPrice: oldMarketBuy > 0 ? oldMarketBuy : inv.purchaseUnitPrice }
                : {}),
              note: isGold ? 'Harga Awal Emas Tercatat' : 'Harga Awal Tercatat',
            },
          ]
        : existingHistory;

    const changePct = oldPrice > 0 ? ((newPrice - oldPrice) / oldPrice) * 100 : 0;
    const defaultNote = isGold
      ? 'Update Harga Massal (Buyback & Harga Beli Emas)'
      : 'Update Harga Pasar Massal';

    const newEntry: InvestmentPriceHistory = {
      id: `ph-batch-${inv.id}-${evalDate}-${Date.now()}`,
      assetId: inv.id,
      assetName: inv.name,
      date: evalDate,
      unitPrice: newPrice,
      ...(isGold && nextMarketBuy && nextMarketBuy > 0 ? { buyUnitPrice: nextMarketBuy } : {}),
      previousUnitPrice: oldPrice > 0 ? oldPrice : undefined,
      changePercentage: oldPrice > 0 ? Number(changePct.toFixed(2)) : undefined,
      note: customNote || defaultNote,
    };

    const nextHistory = [
      ...seededHistory.filter((ph) => ph.date !== evalDate),
      newEntry,
    ].sort((a, b) => a.date.localeCompare(b.date));

    return {
      ...inv,
      unitPrice: newPrice,
      currentUnitPrice: newPrice,
      ...(isGold && nextMarketBuy !== undefined ? { marketBuyPrice: nextMarketBuy } : {}),
      balance: newVal,
      priceHistory: nextHistory,
    };
  });

  return {
    updatedInvestments,
    updatedCount,
    totalDeltaValue,
  };
}

export function buildNetWorthHistorySeries(params: {
  transactions: Transaction[];
  accounts: Account[];
  currentAssets: number;
  currentDebts: number;
  snapshots?: NetWorthSnapshot[];
  systemTodayStr?: string;
  months?: 6 | 12;
}): NetWorthHistorySeriesResult {
  const {
    transactions,
    currentAssets,
    currentDebts,
    snapshots = [],
    systemTodayStr,
    months = 6,
  } = params;

  const safeTodayStr = normalizeLedgerDateYYYYMMDD(systemTodayStr) || toLocalYYYYMMDD();
  const [todayYear, todayMonth] = safeTodayStr.split('-').map((n) => parseInt(n, 10));
  const monthCount = months === 12 ? 12 : 6;

  // Build ordered month keys from oldest to current month
  const monthKeys: string[] = [];
  for (let i = monthCount - 1; i >= 0; i--) {
    const d = new Date(todayYear, (todayMonth || 1) - 1 - i, 1);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    monthKeys.push(`${y}-${m}`);
  }

  // Group net operating cashflow & debt movements by month to walk backwards from current balances
  const monthlyNetFlow = new Map<string, number>();
  const monthlyDebtFlow = new Map<string, number>();
  for (const tx of transactions || []) {
    if (!tx || tx.isAdjustment) continue;
    const normDate = normalizeLedgerDateYYYYMMDD(tx.date);
    if (!normDate || normDate > safeTodayStr) continue;
    const mKey = normDate.slice(0, 7);
    const amt = normalizeAbsAmount(tx.amount);
    if (amt <= 0) continue;

    const nature = classifyTransaction(tx);
    if (nature === 'operating_income') {
      monthlyNetFlow.set(mKey, (monthlyNetFlow.get(mKey) || 0) + amt);
    } else if (nature === 'operating_expense') {
      monthlyNetFlow.set(mKey, (monthlyNetFlow.get(mKey) || 0) - amt);
    } else if (tx.linkedDebtAction === 'pay') {
      monthlyDebtFlow.set(mKey, (monthlyDebtFlow.get(mKey) || 0) - amt);
    } else if (tx.linkedDebtAction === 'create') {
      monthlyDebtFlow.set(mKey, (monthlyDebtFlow.get(mKey) || 0) + amt);
    }
  }

  // Index latest snapshot per monthKey
  const latestSnapshotByMonth = new Map<string, NetWorthSnapshot>();
  for (const snap of snapshots) {
    const prev = latestSnapshotByMonth.get(snap.monthKey);
    if (!prev || snap.date >= prev.date) {
      latestSnapshotByMonth.set(snap.monthKey, snap);
    }
  }

  // Walk backwards from current month to compute reconstructed monthly points
  const rawPoints: Array<{
    monthKey: string;
    label: string;
    netWorth: number;
    totalAssets: number;
    totalDebts: number;
    hasRecordedSnapshot: boolean;
    snapshotDate?: string;
    snapshotSource?: 'manual' | 'batch_price_update';
    snapshotNote?: string;
  }> = new Array(monthKeys.length);

  let rollingNetWorth = Math.round(currentAssets - currentDebts);
  let rollingDebts = Math.round(Math.max(0, currentDebts));

  for (let i = monthKeys.length - 1; i >= 0; i--) {
    const mKey = monthKeys[i];
    const [yStr, mStr] = mKey.split('-');
    const mIdx = Math.max(0, Math.min(11, parseInt(mStr, 10) - 1));
    const label = `${MONTH_LABELS_ID[mIdx]} ${yStr.slice(2)}`;

    const snap = latestSnapshotByMonth.get(mKey);
    const isCurrentMonth = i === monthKeys.length - 1;

    let ptNetWorth = rollingNetWorth;
    let ptDebts = Math.max(0, rollingDebts);
    let ptAssets = Math.max(0, ptNetWorth + ptDebts);

    if (snap && !isCurrentMonth) {
      ptNetWorth = snap.netWorth;
      ptDebts = Math.max(0, snap.totalDebts);
      ptAssets = Math.max(0, snap.totalAssets);
    } else if (isCurrentMonth) {
      ptAssets = Math.round(Math.max(0, currentAssets));
      ptDebts = Math.round(Math.max(0, currentDebts));
      ptNetWorth = ptAssets - ptDebts;
    }

    rawPoints[i] = {
      monthKey: mKey,
      label,
      netWorth: ptNetWorth,
      totalAssets: ptAssets,
      totalDebts: ptDebts,
      hasRecordedSnapshot: Boolean(snap),
      snapshotDate: snap?.date,
      snapshotSource: snap?.source,
      snapshotNote: snap?.note,
    };

    // Undo this month's net cashflow & debt change to step back to the prior month
    const flowThisMonth = monthlyNetFlow.get(mKey) || 0;
    const debtDeltaThisMonth = monthlyDebtFlow.get(mKey) || 0;
    rollingNetWorth = Math.round(ptNetWorth - flowThisMonth);
    rollingDebts = Math.max(0, Math.round(ptDebts - debtDeltaThisMonth));
  }

  let bestMonth: NetWorthHistoryPoint | null = null;
  let recordedSnapshotMonths = 0;

  const points: NetWorthHistoryPoint[] = rawPoints.map((pt, idx) => {
    const prev = idx > 0 ? rawPoints[idx - 1] : null;
    const momDeltaAmount = prev ? pt.netWorth - prev.netWorth : 0;
    const momDeltaPct =
      prev && Math.abs(prev.netWorth) > 0
        ? (momDeltaAmount / Math.abs(prev.netWorth)) * 100
        : 0;

    if (pt.hasRecordedSnapshot) recordedSnapshotMonths += 1;

    const fullPoint: NetWorthHistoryPoint = {
      ...pt,
      momDeltaAmount,
      momDeltaPct,
    };

    if (idx > 0 && (!bestMonth || fullPoint.momDeltaAmount > bestMonth.momDeltaAmount)) {
      bestMonth = fullPoint;
    }

    return fullPoint;
  });

  const first = points[0];
  const last = points[points.length - 1];
  const periodDeltaAmount = first && last ? last.netWorth - first.netWorth : 0;
  const periodDeltaPct =
    first && Math.abs(first.netWorth) > 0
      ? (periodDeltaAmount / Math.abs(first.netWorth)) * 100
      : 0;
  const stepCount = Math.max(1, points.length - 1);
  const averageMonthlyGrowth = Math.round(periodDeltaAmount / stepCount);

  return {
    points,
    periodDeltaAmount,
    periodDeltaPct,
    averageMonthlyGrowth,
    recordedSnapshotMonths,
    bestMonth,
  };
}
