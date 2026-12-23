import {
  Debt,
  FixedAsset,
  FixedAssetAdjustment,
  InvestmentAsset,
  Transaction,
} from '../../types';
import { CategoryNode, resolveCategoryIdByName } from '../../categoryHierarchy';
import { normalizeAbsAmount, toLocalYYYYMMDD } from '../dateAndAmountUtils';
import { normalizeLedgerDateYYYYMMDD } from './ledgerDateUtils';
import { calculateTotalInvestments } from './accountBalanceEngine';

export function isKprDebtRecord(
  debt?: Pick<Debt, 'category' | 'kprScheme' | 'name'> | null
): boolean {
  if (!debt) return false;
  return (
    debt.category === 'KPR / Properti' ||
    Boolean(debt.kprScheme) ||
    /\bkpr\b/i.test(debt.name || '')
  );
}

export function getKprPropertyGrossPrice(
  debt: Pick<Debt, 'propertyPrice' | 'balance' | 'downPayment'>
): number {
  const explicitPrice = normalizeAbsAmount(debt.propertyPrice);
  if (explicitPrice > 0) return explicitPrice;
  return normalizeAbsAmount(debt.balance) + normalizeAbsAmount(debt.downPayment);
}

/**
 * Menyelaraskan daftar KPR di modul Hutang menjadi entri Aset Tetap terhubung.
 * - Saat KPR aktif: aset tetap mengikuti harga properti dengan ekuitas pokok lunas bertahap.
 * - Saat KPR lunas (balance === 0): status terkunci sebagai Aset Tetap Penuh (100% Lunas)
 *   dan tetap dipertahankan meskipun riwayat utang KPR dihapus/diarsipkan.
 */
export function syncKprDebtsToFixedAssets(
  fixedAssets: FixedAsset[],
  debts: Debt[],
  todayStr?: string
): FixedAsset[] {
  const safeFixedAssets = Array.isArray(fixedAssets) ? fixedAssets : [];
  const safeDebts = Array.isArray(debts) ? debts : [];
  const defaultDate = normalizeLedgerDateYYYYMMDD(todayStr) || toLocalYYYYMMDD();

  const kprDebts = safeDebts.filter((d) => isKprDebtRecord(d));
  const kprDebtMap = new Map<string, Debt>();
  kprDebts.forEach((d) => kprDebtMap.set(d.id, d));

  const nextAssets: FixedAsset[] = [];
  const handledDebtIds = new Set<string>();

  for (const asset of safeFixedAssets) {
    if (!asset.isKprLinked || !asset.linkedDebtId) {
      nextAssets.push(asset);
      continue;
    }

    const matchedDebt = kprDebtMap.get(asset.linkedDebtId);
    if (matchedDebt) {
      handledDebtIds.add(matchedDebt.id);
      const grossPrice = Math.max(
        normalizeAbsAmount(asset.purchasePrice),
        getKprPropertyGrossPrice(matchedDebt)
      );
      const remBalance = Math.max(0, normalizeAbsAmount(matchedDebt.balance));
      const isPaidOff = remBalance <= 0;

      nextAssets.push({
        ...asset,
        purchasePrice: grossPrice,
        kprIsPaidOff: isPaidOff || Boolean(asset.kprIsPaidOff),
        kprPaidPrincipalLock:
          isPaidOff || asset.kprIsPaidOff ? grossPrice : asset.kprPaidPrincipalLock,
      });
    } else if (asset.kprIsPaidOff || (asset.kprPaidPrincipalLock || 0) > 0) {
      const lockedVal = asset.kprPaidPrincipalLock || normalizeAbsAmount(asset.purchasePrice);
      nextAssets.push({
        ...asset,
        purchasePrice: Math.max(normalizeAbsAmount(asset.purchasePrice), lockedVal),
        kprIsPaidOff: true,
        kprPaidPrincipalLock: Math.max(normalizeAbsAmount(asset.purchasePrice), lockedVal),
      });
    }
  }

  for (const debt of kprDebts) {
    if (handledDebtIds.has(debt.id)) continue;
    const grossPrice = getKprPropertyGrossPrice(debt);
    if (grossPrice <= 0) continue;
    const remBalance = Math.max(0, normalizeAbsAmount(debt.balance));
    const isPaidOff = remBalance <= 0;
    const acqDate = normalizeLedgerDateYYYYMMDD(debt.startDate) || defaultDate;

    nextAssets.push({
      id: `fa-kpr-${debt.id}`,
      name: debt.name.replace(/^kpr\s+/i, 'Properti ').trim() || `Properti KPR: ${debt.name}`,
      category: 'Properti & Tanah',
      purchasePrice: grossPrice,
      acquisitionDate: acqDate,
      annualRatePct: 5,
      rateEffectiveDate: acqDate,
      fundingMode: 'kpr_linked',
      linkedDebtId: debt.id,
      isKprLinked: true,
      kprIsPaidOff: isPaidOff,
      kprPaidPrincipalLock: isPaidOff ? grossPrice : undefined,
      manualAdjustments: [],
      notes: 'Tersinkronisasi otomatis dari fasilitas KPR (bertahap sesuai porsi pokok lunas).',
    });
  }

  return nextAssets;
}

export interface FixedAssetValuationResult {
  assetId: string;
  fullAcquisitionValue: number;
  basisValue: number;
  kprPaidPrincipal: number;
  homeEquityValue: number;
  remainingKprPrincipal: number;
  ownershipRatio: number;
  ownershipPct: number;
  isKprActive: boolean;
  isPaidOff: boolean;
  elapsedDays: number;
  annualRatePct: number;
  autoAdjustment: number;
  manualAppreciation: number;
  manualDepreciation: number;
  manualNetAdjustment: number;
  totalNetValueChange: number;
  currentBookValue: number;
}

export function calculateFixedAssetValuation(
  asset: FixedAsset,
  debts: Debt[] = [],
  asOfDateStr?: string
): FixedAssetValuationResult {
  const safeAsOfStr = normalizeLedgerDateYYYYMMDD(asOfDateStr) || toLocalYYYYMMDD();
  const linkedDebt = asset.linkedDebtId
    ? (debts || []).find((d) => d.id === asset.linkedDebtId)
    : undefined;

  let fullAcquisitionValue = normalizeAbsAmount(asset.purchasePrice);
  let remainingKprPrincipal = 0;
  let kprPaidPrincipal = fullAcquisitionValue;
  let isPaidOff = true;
  let isKprActive = false;

  if (asset.isKprLinked) {
    if (linkedDebt) {
      fullAcquisitionValue = Math.max(fullAcquisitionValue, getKprPropertyGrossPrice(linkedDebt));
      remainingKprPrincipal = Math.max(0, normalizeAbsAmount(linkedDebt.balance));
      isPaidOff = remainingKprPrincipal <= 0;
      isKprActive = !isPaidOff;
      kprPaidPrincipal = isPaidOff
        ? fullAcquisitionValue
        : Math.max(0, fullAcquisitionValue - remainingKprPrincipal);
    } else {
      isPaidOff = true;
      isKprActive = false;
      kprPaidPrincipal =
        asset.kprPaidPrincipalLock !== undefined
          ? Math.max(0, normalizeAbsAmount(asset.kprPaidPrincipalLock))
          : fullAcquisitionValue;
    }
  }

  const basisValue = fullAcquisitionValue;
  const ownershipRatio =
    fullAcquisitionValue > 0 ? Math.min(1, Math.max(0, kprPaidPrincipal / fullAcquisitionValue)) : 1;
  const ownershipPct = ownershipRatio * 100;

  const effectiveStartStr =
    normalizeLedgerDateYYYYMMDD(asset.rateEffectiveDate || asset.acquisitionDate) || safeAsOfStr;
  const asOfMs = Date.parse(`${safeAsOfStr}T00:00:00Z`);
  const startMs = Date.parse(`${effectiveStartStr}T00:00:00Z`);
  const elapsedDays =
    Number.isFinite(asOfMs) && Number.isFinite(startMs)
      ? Math.max(0, Math.floor((asOfMs - startMs) / 86400000))
      : 0;

  let manualAppreciation = 0;
  let manualDepreciation = 0;
  (asset.manualAdjustments || []).forEach((adj) => {
    if (!adj) return;
    const amt = normalizeAbsAmount(adj.amount);
    if (adj.type === 'appreciation') manualAppreciation += amt;
    else manualDepreciation += amt;
  });

  const manualNetAdjustment = manualAppreciation - manualDepreciation;

  const rawRate = Number(asset.annualRatePct);
  const annualRatePct = Number.isFinite(rawRate) ? rawRate : 0;
  const rawAutoAdjustment =
    basisValue > 0 && annualRatePct !== 0 && elapsedDays > 0
      ? Math.round(basisValue * (annualRatePct / 100) * (elapsedDays / 365))
      : 0;
  const maxAllowableNegativeAuto = Math.max(0, basisValue + manualNetAdjustment);
  const autoAdjustment =
    rawAutoAdjustment < 0
      ? -Math.min(Math.abs(rawAutoAdjustment), maxAllowableNegativeAuto)
      : rawAutoAdjustment;

  const totalNetValueChange = autoAdjustment + manualNetAdjustment;
  const currentBookValue = Math.max(0, Math.round(basisValue + totalNetValueChange));
  const homeEquityValue = Math.max(0, Math.round(currentBookValue - remainingKprPrincipal));

  return {
    assetId: asset.id,
    fullAcquisitionValue,
    basisValue,
    kprPaidPrincipal,
    homeEquityValue,
    remainingKprPrincipal,
    ownershipRatio,
    ownershipPct,
    isKprActive,
    isPaidOff,
    elapsedDays,
    annualRatePct,
    autoAdjustment,
    manualAppreciation,
    manualDepreciation,
    manualNetAdjustment,
    totalNetValueChange,
    currentBookValue,
  };
}

export interface FixedAssetDepreciationResult {
  assetId: string;
  isDepreciable: boolean;
  annualRatePct: number;
  depreciationBase: number;
  currentBookValueBefore: number;
  elapsedDays: number;
  annualDepreciationAmount: number;
  proratedDepreciationAmount: number;
  cappedDepreciationAmount: number;
  projectedBookValueAfter: number;
  effectiveStartDate: string;
  asOfDate: string;
  draftAdjustment: FixedAssetAdjustment | null;
}

export interface CalculateAssetDepreciationOptions {
  periodDaysOverride?: number;
  periodKey?: string;
  isAutoYearEnd?: boolean;
  note?: string;
  adjustmentId?: string;
}

export interface BatchFixedAssetDepreciationDraftEntry {
  assetId: string;
  assetName: string;
  adjustment: FixedAssetAdjustment;
  depreciationAmount: number;
  elapsedDays: number;
}

export interface BatchFixedAssetDepreciationResult {
  items: FixedAssetDepreciationResult[];
  draftAdjustments: BatchFixedAssetDepreciationDraftEntry[];
  totalDepreciationAmount: number;
  pendingCount: number;
  eligibleCount: number;
  asOfDate: string;
}

function calculateSingleAssetDepreciation(
  asset: FixedAsset,
  debts: Debt[] = [],
  asOfDateStr?: string,
  periodDaysOrOptions?: number | CalculateAssetDepreciationOptions
): FixedAssetDepreciationResult {
  const safeAsOfStr = normalizeLedgerDateYYYYMMDD(asOfDateStr) || toLocalYYYYMMDD();
  const valuation = calculateFixedAssetValuation(asset, debts, safeAsOfStr);
  const effectiveStartDate =
    normalizeLedgerDateYYYYMMDD(asset.rateEffectiveDate || asset.acquisitionDate) || safeAsOfStr;

  const opts: CalculateAssetDepreciationOptions =
    typeof periodDaysOrOptions === 'number'
      ? { periodDaysOverride: periodDaysOrOptions }
      : periodDaysOrOptions || {};

  const isDepreciable = valuation.annualRatePct < 0 && valuation.basisValue > 0;
  const annualRatePct = isDepreciable ? Math.abs(valuation.annualRatePct) : 0;
  const depreciationBase = valuation.basisValue;
  const currentBookValueBefore = Math.max(
    0,
    Math.round(valuation.basisValue + valuation.manualNetAdjustment)
  );

  let elapsedDays = valuation.elapsedDays;
  if (opts.periodDaysOverride !== undefined && Number.isFinite(opts.periodDaysOverride)) {
    elapsedDays = Math.max(0, Math.floor(opts.periodDaysOverride));
  }

  const annualDepreciationAmount =
    isDepreciable && depreciationBase > 0
      ? Math.round(depreciationBase * (annualRatePct / 100))
      : 0;

  const proratedDepreciationAmount =
    isDepreciable && elapsedDays > 0 && depreciationBase > 0
      ? Math.round(depreciationBase * (annualRatePct / 100) * (elapsedDays / 365))
      : 0;

  const cappedDepreciationAmount = Math.min(
    currentBookValueBefore,
    Math.max(0, proratedDepreciationAmount)
  );
  const projectedBookValueAfter = Math.max(0, currentBookValueBefore - cappedDepreciationAmount);

  const resolvedPeriodKey = opts.periodKey || safeAsOfStr.slice(0, 7);
  const resolvedId =
    opts.adjustmentId ||
    (opts.isAutoYearEnd
      ? `fa-yearend-${asset.id}-${safeAsOfStr.slice(0, 4)}`
      : `fa-sync-${asset.id}-${safeAsOfStr}`);

  const draftAdjustment: FixedAssetAdjustment | null =
    isDepreciable && cappedDepreciationAmount > 0
      ? {
          id: resolvedId,
          date: safeAsOfStr,
          type: 'depreciation',
          amount: cappedDepreciationAmount,
          note:
            opts.note ||
            (opts.isAutoYearEnd
              ? `Penyusutan Otomatis Akhir Tahun ${safeAsOfStr.slice(0, 4)} (${annualRatePct}%/thn · ${elapsedDays} hr)`
              : `Sinkronisasi Penyusutan (${annualRatePct}%/thn · ${elapsedDays} hr s.d. ${safeAsOfStr})`),
          ...(opts.isAutoYearEnd ? { isAutoYearEnd: true } : {}),
          periodKey: resolvedPeriodKey,
        }
      : null;

  return {
    assetId: asset.id,
    isDepreciable,
    annualRatePct,
    depreciationBase,
    currentBookValueBefore,
    elapsedDays,
    annualDepreciationAmount,
    proratedDepreciationAmount,
    cappedDepreciationAmount,
    projectedBookValueAfter,
    effectiveStartDate,
    asOfDate: safeAsOfStr,
    draftAdjustment,
  };
}

export function calculateAssetDepreciation(
  asset: FixedAsset,
  debts?: Debt[],
  asOfDateStr?: string,
  periodDaysOrOptions?: number | CalculateAssetDepreciationOptions
): FixedAssetDepreciationResult;
export function calculateAssetDepreciation(
  assets: FixedAsset[],
  debts?: Debt[],
  asOfDateStr?: string,
  periodDaysOrOptions?: number | CalculateAssetDepreciationOptions
): BatchFixedAssetDepreciationResult;
export function calculateAssetDepreciation(
  assetOrAssets: FixedAsset | FixedAsset[],
  debts: Debt[] = [],
  asOfDateStr?: string,
  periodDaysOrOptions?: number | CalculateAssetDepreciationOptions
): FixedAssetDepreciationResult | BatchFixedAssetDepreciationResult {
  if (Array.isArray(assetOrAssets)) {
    const safeAsOfStr = normalizeLedgerDateYYYYMMDD(asOfDateStr) || toLocalYYYYMMDD();
    const items: FixedAssetDepreciationResult[] = [];
    const draftAdjustments: BatchFixedAssetDepreciationDraftEntry[] = [];
    let totalDepreciationAmount = 0;

    for (const asset of assetOrAssets) {
      if (
        !asset ||
        !Number.isFinite(Number(asset.annualRatePct)) ||
        Number(asset.annualRatePct) >= 0
      ) {
        continue;
      }
      const res = calculateSingleAssetDepreciation(asset, debts, safeAsOfStr, periodDaysOrOptions);
      if (!res.isDepreciable) continue;
      items.push(res);
      if (res.draftAdjustment && res.cappedDepreciationAmount > 0) {
        draftAdjustments.push({
          assetId: asset.id,
          assetName: asset.name,
          adjustment: res.draftAdjustment,
          depreciationAmount: res.cappedDepreciationAmount,
          elapsedDays: res.elapsedDays,
        });
        totalDepreciationAmount += res.cappedDepreciationAmount;
      }
    }

    return {
      items,
      draftAdjustments,
      totalDepreciationAmount,
      pendingCount: draftAdjustments.length,
      eligibleCount: items.length,
      asOfDate: safeAsOfStr,
    };
  }

  return calculateSingleAssetDepreciation(assetOrAssets, debts, asOfDateStr, periodDaysOrOptions);
}

export interface FixedAssetLifecycleMetrics {
  assetId: string;
  isDepreciable: boolean;
  annualRatePct: number;
  annualRatePctAbs: number;
  acquisitionDate: string;
  asOfDate: string;
  totalAgeDays: number;
  elapsedAgeYears: number;
  estimatedUsefulLifeYears: number;
  estimatedUsefulLifeDays: number;
  remainingLifeDays: number;
  remainingLifeYears: number;
  ageProgressPct: number;
  bookValueRemainingPct: number;
  accumulatedDepreciationRecorded: number;
  pendingDepreciationAmount: number;
  annualDepreciationAmount: number;
  monthlyDepreciationAmount: number;
  projectedBookValueAfterSync: number;
  lifecycleStatus:
    | 'Habis Masa Manfaat'
    | 'Mendekati Akhir Manfaat'
    | 'Aktif Menyusut'
    | 'Apresiasi / Non-Susut';
}

export function calculateFixedAssetLifecycleMetrics(
  asset: FixedAsset,
  valuation: FixedAssetValuationResult,
  depreciation?: FixedAssetDepreciationResult,
  asOfDateStr?: string
): FixedAssetLifecycleMetrics {
  const safeAsOfStr =
    normalizeLedgerDateYYYYMMDD(asOfDateStr) || depreciation?.asOfDate || toLocalYYYYMMDD();
  const safeAcqStr = normalizeLedgerDateYYYYMMDD(asset.acquisitionDate) || safeAsOfStr;

  const asOfMs = Date.parse(`${safeAsOfStr}T00:00:00Z`);
  const acqMs = Date.parse(`${safeAcqStr}T00:00:00Z`);
  const totalAgeDays =
    Number.isFinite(asOfMs) && Number.isFinite(acqMs)
      ? Math.max(0, Math.floor((asOfMs - acqMs) / 86400000))
      : valuation.elapsedDays;
  const elapsedAgeYears = totalAgeDays / 365;

  const isDepreciable = valuation.annualRatePct < 0 && valuation.basisValue > 0;
  const annualRatePctAbs = Math.abs(valuation.annualRatePct);
  const estimatedUsefulLifeYears =
    isDepreciable && annualRatePctAbs > 0 ? 100 / annualRatePctAbs : 0;
  const estimatedUsefulLifeDays =
    estimatedUsefulLifeYears > 0 ? Math.round(estimatedUsefulLifeYears * 365) : 0;

  const remainingLifeDays =
    estimatedUsefulLifeDays > 0 ? Math.max(0, estimatedUsefulLifeDays - totalAgeDays) : 0;
  const remainingLifeYears = remainingLifeDays / 365;
  const ageProgressPct =
    estimatedUsefulLifeDays > 0
      ? Math.min(100, Math.max(0, (totalAgeDays / estimatedUsefulLifeDays) * 100))
      : asset.isKprLinked
      ? Math.min(100, Math.max(0, valuation.ownershipPct))
      : 0;

  const bookValueRemainingPct =
    valuation.basisValue > 0
      ? Math.min(100, Math.max(0, (valuation.currentBookValue / valuation.basisValue) * 100))
      : 0;

  const annualDepreciationAmount =
    depreciation?.annualDepreciationAmount ??
    (isDepreciable ? Math.round(valuation.basisValue * (annualRatePctAbs / 100)) : 0);
  const monthlyDepreciationAmount = Math.round(annualDepreciationAmount / 12);
  const pendingDepreciationAmount = depreciation?.cappedDepreciationAmount ?? 0;
  const projectedBookValueAfterSync =
    depreciation?.projectedBookValueAfter ??
    Math.max(0, valuation.currentBookValue - pendingDepreciationAmount);

  let lifecycleStatus: FixedAssetLifecycleMetrics['lifecycleStatus'] = 'Apresiasi / Non-Susut';
  if (isDepreciable) {
    if (valuation.currentBookValue <= 0 || ageProgressPct >= 100) {
      lifecycleStatus = 'Habis Masa Manfaat';
    } else if (ageProgressPct >= 80) {
      lifecycleStatus = 'Mendekati Akhir Manfaat';
    } else {
      lifecycleStatus = 'Aktif Menyusut';
    }
  }

  return {
    assetId: asset.id,
    isDepreciable,
    annualRatePct: valuation.annualRatePct,
    annualRatePctAbs,
    acquisitionDate: safeAcqStr,
    asOfDate: safeAsOfStr,
    totalAgeDays,
    elapsedAgeYears,
    estimatedUsefulLifeYears,
    estimatedUsefulLifeDays,
    remainingLifeDays,
    remainingLifeYears,
    ageProgressPct,
    bookValueRemainingPct,
    accumulatedDepreciationRecorded: valuation.manualDepreciation,
    pendingDepreciationAmount,
    annualDepreciationAmount,
    monthlyDepreciationAmount,
    projectedBookValueAfterSync,
    lifecycleStatus,
  };
}

export interface SyncedFixedAssetDepreciationResult {
  updatedAsset: FixedAsset;
  adjustment: FixedAssetAdjustment | null;
  adjustingTransaction: Transaction | null;
  depreciation: FixedAssetDepreciationResult;
  applied: boolean;
}

/**
 * Menghasilkan sekaligus menerapkan penyesuaian penyusutan aset tetap beserta
 * transaksi penyesuaian non-kas terkait dan memajukan rateEffectiveDate agar
 * penyusutan periode tersebut tidak dihitung dua kali.
 */
export function buildSyncedFixedAssetDepreciationAdjustment(
  asset: FixedAsset,
  debts: Debt[] = [],
  asOfDateStr?: string,
  options?: CalculateAssetDepreciationOptions & {
    existingTransactions?: Transaction[];
    masterCategories?: CategoryNode[];
  }
): SyncedFixedAssetDepreciationResult {
  const dep = calculateAssetDepreciation(asset, debts, asOfDateStr, options);
  const existingAdjustments = Array.isArray(asset.manualAdjustments)
    ? asset.manualAdjustments
    : [];
  const existingTxs = Array.isArray(options?.existingTransactions)
    ? options.existingTransactions
    : [];

  if (!dep.isDepreciable || dep.cappedDepreciationAmount <= 0 || !dep.draftAdjustment) {
    return {
      updatedAsset: asset,
      adjustment: null,
      adjustingTransaction: null,
      depreciation: dep,
      applied: false,
    };
  }

  const adj = dep.draftAdjustment;
  const alreadyInAsset = existingAdjustments.some(
    (item) =>
      item.id === adj.id ||
      (Boolean(adj.isAutoYearEnd) &&
        Boolean(item.isAutoYearEnd) &&
        item.periodKey === adj.periodKey)
  );
  const alreadyPostedTx = existingTxs.some(
    (tx) =>
      tx.isAdjustment &&
      tx.adjustmentType === 'fixed_asset_depreciation' &&
      tx.linkedFixedAssetId === asset.id &&
      (tx.linkedFixedAssetAdjustmentId === adj.id ||
        (Boolean(adj.isAutoYearEnd) && tx.adjustmentPeriodKey === adj.periodKey))
  );

  if (alreadyInAsset || alreadyPostedTx) {
    return {
      updatedAsset: asset,
      adjustment: null,
      adjustingTransaction: null,
      depreciation: dep,
      applied: false,
    };
  }

  const yearLabel = dep.asOfDate.slice(0, 4);
  const txId = options?.isAutoYearEnd
    ? `tx-adj-fa-${asset.id}-${yearLabel}`
    : `tx-adj-fa-sync-${asset.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

  const depCategoryId = options?.masterCategories
    ? resolveCategoryIdByName('Penyusutan Aset Tetap', options.masterCategories, 'expense')
    : undefined;

  const adjustingTransaction: Transaction = {
    id: txId,
    date: dep.asOfDate,
    accountId: '',
    type: 'expense',
    category: 'Penyusutan Aset Tetap',
    ...(depCategoryId ? { categoryId: depCategoryId } : {}),
    financialImpact: 'expense',
    description: options?.isAutoYearEnd
      ? `[Penyesuaian Akhir Tahun ${yearLabel}] Penyusutan ${asset.name} (${dep.elapsedDays} hr @ ${dep.annualRatePct}%/thn)`
      : `[Sinkronisasi Penyusutan] ${asset.name} (${dep.elapsedDays} hr @ ${dep.annualRatePct}%/thn)`,
    amount: dep.cappedDepreciationAmount,
    isAdjustment: true,
    adjustmentType: 'fixed_asset_depreciation',
    adjustmentPeriodKey: adj.periodKey || dep.asOfDate.slice(0, 7),
    adjustmentRatePct: dep.annualRatePct,
    adjustmentDurationDays: dep.elapsedDays,
    linkedFixedAssetId: asset.id,
    linkedFixedAssetAdjustmentId: adj.id,
    previousRateEffectiveDate: dep.effectiveStartDate,
  };

  const updatedAsset: FixedAsset = {
    ...asset,
    manualAdjustments: [adj, ...existingAdjustments],
    rateEffectiveDate: dep.asOfDate,
  };

  return {
    updatedAsset,
    adjustment: adj,
    adjustingTransaction,
    depreciation: dep,
    applied: true,
  };
}

export interface BatchSyncedFixedAssetDepreciationResult {
  updatedAssets: FixedAsset[];
  newAdjustingTransactions: Transaction[];
  appliedCount: number;
  totalDepreciationPosted: number;
}

export function buildBatchSyncedFixedAssetDepreciationAdjustments(
  assets: FixedAsset[] = [],
  debts: Debt[] = [],
  asOfDateStr?: string,
  options?: CalculateAssetDepreciationOptions & {
    existingTransactions?: Transaction[];
  }
): BatchSyncedFixedAssetDepreciationResult {
  const safeAssets = Array.isArray(assets) ? assets : [];
  const runningTxs = Array.isArray(options?.existingTransactions)
    ? [...options.existingTransactions]
    : [];
  const newAdjustingTransactions: Transaction[] = [];
  let appliedCount = 0;
  let totalDepreciationPosted = 0;

  const updatedAssets = safeAssets.map((asset) => {
    if (
      !asset ||
      !Number.isFinite(Number(asset.annualRatePct)) ||
      Number(asset.annualRatePct) >= 0
    ) {
      return asset;
    }
    const synced = buildSyncedFixedAssetDepreciationAdjustment(asset, debts, asOfDateStr, {
      ...options,
      existingTransactions: runningTxs,
    });
    if (!synced.applied || !synced.adjustingTransaction || !synced.adjustment) {
      return asset;
    }
    runningTxs.push(synced.adjustingTransaction);
    newAdjustingTransactions.push(synced.adjustingTransaction);
    appliedCount += 1;
    totalDepreciationPosted += synced.adjustment.amount;
    return synced.updatedAsset;
  });

  return {
    updatedAssets,
    newAdjustingTransactions,
    appliedCount,
    totalDepreciationPosted,
  };
}

export interface PendingYearEndDepreciationResult {
  newAdjustingTransactions: Transaction[];
  updatedFixedAssets: FixedAsset[];
  postedCount: number;
  totalDepreciationPosted: number;
}

export function computePendingYearEndFixedAssetDepreciations(
  fixedAssets: FixedAsset[] = [],
  debts: Debt[] = [],
  transactions: Transaction[] = [],
  todayStr?: string
): PendingYearEndDepreciationResult {
  const safeTodayStr = normalizeLedgerDateYYYYMMDD(todayStr) || toLocalYYYYMMDD();
  const currentYear = parseInt(safeTodayStr.slice(0, 4), 10);
  if (!Number.isFinite(currentYear)) {
    return {
      newAdjustingTransactions: [],
      updatedFixedAssets: fixedAssets,
      postedCount: 0,
      totalDepreciationPosted: 0,
    };
  }

  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const safeAssets = Array.isArray(fixedAssets) ? fixedAssets : [];
  const newAdjustingTransactions: Transaction[] = [];
  let hasAnyAssetChange = false;
  let totalDepreciationPosted = 0;

  const updatedFixedAssets = safeAssets.map((asset) => {
    if (
      !asset ||
      !Number.isFinite(Number(asset.annualRatePct)) ||
      Number(asset.annualRatePct) >= 0
    ) {
      return asset;
    }

    const baseAcqDate = normalizeLedgerDateYYYYMMDD(asset.acquisitionDate) || safeTodayStr;
    let workingEffectiveDate =
      normalizeLedgerDateYYYYMMDD(asset.rateEffectiveDate || asset.acquisitionDate) || safeTodayStr;
    const startYear = parseInt(workingEffectiveDate.slice(0, 4), 10);
    if (!Number.isFinite(startYear) || startYear > currentYear) {
      return asset;
    }

    let workingAsset: FixedAsset = {
      ...asset,
      manualAdjustments: Array.isArray(asset.manualAdjustments) ? [...asset.manualAdjustments] : [],
    };
    let assetChanged = false;

    for (let year = startYear; year <= currentYear; year++) {
      const yearEndStr = `${year}-12-31`;
      if (safeTodayStr < yearEndStr) {
        break;
      }

      if (workingEffectiveDate >= yearEndStr) {
        continue;
      }

      const periodKey = `${year}-12`;
      const alreadyPostedTx = safeTxs.some(
        (tx) =>
          tx.isAdjustment &&
          tx.adjustmentType === 'fixed_asset_depreciation' &&
          tx.linkedFixedAssetId === workingAsset.id &&
          tx.adjustmentPeriodKey === periodKey
      );
      const alreadyInAsset = (workingAsset.manualAdjustments || []).some(
        (adj) => adj.isAutoYearEnd && adj.periodKey === periodKey
      );

      if (alreadyPostedTx || alreadyInAsset) {
        if (workingEffectiveDate < yearEndStr) {
          workingEffectiveDate = yearEndStr;
          workingAsset.rateEffectiveDate = yearEndStr;
          assetChanged = true;
        }
        continue;
      }

      let periodDays = 0;
      const prevYearEndStr = `${year - 1}-12-31`;
      const yearStartStr = `${year}-01-01`;
      if (workingEffectiveDate === prevYearEndStr || workingEffectiveDate <= yearStartStr) {
        periodDays = 365;
      } else {
        const startMs = Date.parse(`${workingEffectiveDate}T00:00:00Z`);
        const endMs = Date.parse(`${yearEndStr}T00:00:00Z`);
        if (Number.isFinite(startMs) && Number.isFinite(endMs) && endMs >= startMs) {
          const rawDiff = Math.floor((endMs - startMs) / 86400000);
          const includesAcqDay = workingEffectiveDate === baseAcqDate ? 1 : 0;
          periodDays = Math.min(365, Math.max(1, rawDiff + includesAcqDay));
        }
      }

      if (periodDays <= 0) {
        continue;
      }

      const synced = buildSyncedFixedAssetDepreciationAdjustment(workingAsset, debts, yearEndStr, {
        periodDaysOverride: periodDays,
        periodKey,
        isAutoYearEnd: true,
        existingTransactions: safeTxs,
      });

      if (!synced.applied || !synced.adjustingTransaction) {
        continue;
      }

      newAdjustingTransactions.push(synced.adjustingTransaction);
      workingAsset = synced.updatedAsset;
      workingEffectiveDate = yearEndStr;
      assetChanged = true;
      totalDepreciationPosted += synced.depreciation.cappedDepreciationAmount;
    }

    if (assetChanged) {
      hasAnyAssetChange = true;
      return workingAsset;
    }
    return asset;
  });

  return {
    newAdjustingTransactions,
    updatedFixedAssets: hasAnyAssetChange ? updatedFixedAssets : safeAssets,
    postedCount: newAdjustingTransactions.length,
    totalDepreciationPosted,
  };
}

export function calculateTotalFixedAssets(
  fixedAssets: FixedAsset[] = [],
  debts: Debt[] = [],
  asOfDateStr?: string
): number {
  const synced = syncKprDebtsToFixedAssets(fixedAssets, debts, asOfDateStr);
  return synced.reduce(
    (sum, asset) => sum + calculateFixedAssetValuation(asset, debts, asOfDateStr).currentBookValue,
    0
  );
}

export interface CombinedPortfolioWealthSummary {
  totalInvestmentValue: number;
  totalInvestmentCost: number;
  totalInvestmentGain: number;
  totalFixedAssetBookValue: number;
  totalFixedAssetBasis: number;
  totalFixedAssetAppreciation: number;
  totalFixedAssetDepreciation: number;
  totalFixedAssetNetChange: number;
  totalCombinedWealth: number;
  investmentSharePct: number;
  fixedAssetSharePct: number;
  activeKprAssetCount: number;
  paidOffKprAssetCount: number;
  directFixedAssetCount: number;
}

export function calculateCombinedPortfolioWealth(
  investments: InvestmentAsset[] = [],
  fixedAssets: FixedAsset[] = [],
  debts: Debt[] = [],
  asOfDateStr?: string
): CombinedPortfolioWealthSummary {
  const totalInvestmentValue = calculateTotalInvestments(investments);
  const totalInvestmentCost = (investments || []).reduce(
    (sum, inv) => sum + (inv.initialCapital !== undefined ? inv.initialCapital : inv.balance || 0),
    0
  );
  const totalInvestmentGain = totalInvestmentValue - totalInvestmentCost;

  const synced = syncKprDebtsToFixedAssets(fixedAssets, debts, asOfDateStr);
  let totalFixedAssetBookValue = 0;
  let totalFixedAssetBasis = 0;
  let totalFixedAssetAppreciation = 0;
  let totalFixedAssetDepreciation = 0;
  let activeKprAssetCount = 0;
  let paidOffKprAssetCount = 0;
  let directFixedAssetCount = 0;

  synced.forEach((asset) => {
    const val = calculateFixedAssetValuation(asset, debts, asOfDateStr);
    totalFixedAssetBookValue += val.currentBookValue;
    totalFixedAssetBasis += val.basisValue;
    if (val.autoAdjustment > 0) totalFixedAssetAppreciation += val.autoAdjustment;
    if (val.autoAdjustment < 0) totalFixedAssetDepreciation += Math.abs(val.autoAdjustment);
    totalFixedAssetAppreciation += val.manualAppreciation;
    totalFixedAssetDepreciation += val.manualDepreciation;

    if (asset.isKprLinked) {
      if (val.isPaidOff) paidOffKprAssetCount += 1;
      else activeKprAssetCount += 1;
    } else {
      directFixedAssetCount += 1;
    }
  });

  const totalFixedAssetNetChange = totalFixedAssetAppreciation - totalFixedAssetDepreciation;
  const totalCombinedWealth = totalInvestmentValue + totalFixedAssetBookValue;
  const investmentSharePct =
    totalCombinedWealth > 0 ? (totalInvestmentValue / totalCombinedWealth) * 100 : 0;
  const fixedAssetSharePct =
    totalCombinedWealth > 0 ? (totalFixedAssetBookValue / totalCombinedWealth) * 100 : 0;

  return {
    totalInvestmentValue,
    totalInvestmentCost,
    totalInvestmentGain,
    totalFixedAssetBookValue,
    totalFixedAssetBasis,
    totalFixedAssetAppreciation,
    totalFixedAssetDepreciation,
    totalFixedAssetNetChange,
    totalCombinedWealth,
    investmentSharePct,
    fixedAssetSharePct,
    activeKprAssetCount,
    paidOffKprAssetCount,
    directFixedAssetCount,
  };
}
