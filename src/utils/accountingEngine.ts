import {
  Account,
  AccountType,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  FixedAssetAdjustment,
  InvestmentAsset,
  Transaction,
} from '../types';
import {
  CategoryNode,
  resolveCategoryIdByName,
  resolveCategoryReference,
  resolveDisplayCategoryName,
} from '../categoryHierarchy';
import { getInvestmentEffectiveMarketValue } from './goldPricing';
import {
  auditMultiCurrencyExposure,
  type MultiCurrencyExposureSummary,
} from './netWorthRollForwardAudit';
import {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  toLocalYYYYMMDD,
} from './dateAndAmountUtils';
export {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  toLocalYYYYMMDD,
} from './dateAndAmountUtils';
export {
  ENGINE_DEFAULT_KPR_COA_MAPPING,
  resolveEffectiveKprCoaForEngine,
  isAnnualRestAnnuityDebt,
  resolveAnnualRestYearStartBalance,
  calculateKprInstallmentBreakdown,
  resolveDebtInstallmentAccounting,
  reconcileDebtAndPaymentBreakdown,
} from './kprReconciliationEngine';
export type {
  KprInstallmentSplitResult,
  DebtReconciliationPaymentPatch,
  DebtReconciliationPayload,
} from './kprReconciliationEngine';

export function parseLocalDate(rawDate: unknown): Date | null {
  if (rawDate instanceof Date) {
    return Number.isNaN(rawDate.getTime())
      ? null
      : new Date(rawDate.getFullYear(), rawDate.getMonth(), rawDate.getDate());
  }
  const normalized = normalizeLedgerDateYYYYMMDD(rawDate);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized)) {
    return null;
  }
  const [y, m, d] = normalized.split('-').map((n) => parseInt(n, 10));
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/**
 * Klasifikasi sifat akuntansi transaksi agar Laba Rugi Operasional terpisah
 * dari pembayaran pokok utang, pencairan pinjaman, mutasi internal, dan swap aset.
 */
export type TransactionAccountingNature =
  | 'operating_income'
  | 'operating_expense'
  | 'internal_transfer'
  | 'debt_principal_pay'
  | 'debt_proceeds'
  | 'emergency_fund_transfer'
  | 'investment_buy'
  | 'investment_sell'
  | 'fixed_asset_buy'
  | 'equity_injection'
  | 'receivable_collection'
  | 'reimbursable_advance'
  | 'customer_advance'
  | 'non_cash_adjustment';

const DEBT_PAY_CATEGORIES = new Set([
  'cicilan / pelunasan utang',
  'cicilan kpr',
  'pelunasan utang',
  'pembayaran utang',
  'bayar cicilan',
  'bayar hutang',
  'pembayaran kpr',
  'pembayaran pokok kpr',
  'pembayaran kartu kredit',
  'pelunasan kartu kredit',
  'pembayaran paylater',
  'pelunasan paylater',
  'pelunasan pokok pinjaman / kta',
]);

const FIXED_ASSET_BUY_CATEGORIES = new Set([
  'pembelian aset tetap',
  'uang muka (dp) kpr',
  'perolehan properti & kpr',
  'dp kpr',
]);

const DEBT_PROCEEDS_CATEGORIES = new Set([
  'penerimaan utang baru',
  'pengeluaran pencairan pinjaman',
  'pencairan utang',
  'pencairan pinjaman',
  'pencairan kpr',
]);

const EMERGENCY_CATEGORIES = new Set([
  'tabungan darurat',
  'pencairan dana darurat',
  'penarikan dana darurat',
]);

const EQUITY_CATEGORIES = new Set([
  'modal awal keuangan',
  'modal awal',
]);

export function isCreditAccount(acc?: Pick<Account, 'type'> | null): boolean {
  if (!acc) return false;
  return acc.type === 'credit-card' || acc.type === 'paylater';
}

export function getLiquidAccounts(accounts: Account[]): Account[] {
  return (accounts || []).filter((a) => !isCreditAccount(a));
}

export function getCreditAccounts(accounts: Account[]): Account[] {
  return (accounts || []).filter((a) => isCreditAccount(a));
}

export function getAccountCreditBill(acc: Account): number {
  if (!isCreditAccount(acc)) return 0;
  if (typeof acc.usedLimit === 'number' && Number.isFinite(acc.usedLimit)) {
    return Math.max(0, acc.usedLimit);
  }
  const limit = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance ?? 0);
  const rawCur = Number(acc.currentBalance);
  const curBal = Number.isFinite(rawCur) ? rawCur : 0;
  return Math.max(0, limit - curBal);
}

export function getCreditOverlimitAmount(acc?: Pick<Account, 'type' | 'currentBalance'> | null): number {
  if (!acc || !isCreditAccount(acc)) return 0;
  const rawCur = Number(acc.currentBalance);
  if (!Number.isFinite(rawCur) || rawCur >= 0) return 0;
  return Math.abs(rawCur);
}

export function calculateTotalLiquidCash(accounts: Account[]): number {
  return getLiquidAccounts(accounts).reduce((sum, a) => sum + (a.currentBalance || 0), 0);
}

export function calculateCreditPaylaterBills(accounts: Account[]): number {
  return getCreditAccounts(accounts).reduce((sum, a) => sum + getAccountCreditBill(a), 0);
}

export function calculateTotalEmergencyFund(
  emergencyTransactions: EmergencyFundTransaction[]
): number {
  return (emergencyTransactions || []).reduce((sum, tx) => {
    const amt = normalizeAbsAmount(tx.amount);
    return tx.type === 'addition' ? sum + amt : sum - amt;
  }, 0);
}

export function calculateTotalInvestments(investments: InvestmentAsset[]): number {
  return (investments || []).reduce((sum, inv) => sum + getInvestmentEffectiveMarketValue(inv), 0);
}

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
  const defaultDate =
    normalizeLedgerDateYYYYMMDD(todayStr) || toLocalYYYYMMDD();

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
      // KPR sudah lunas (atau memiliki porsi lunas terkunci) dan utang diarsipkan: pertahankan sebagai Aset Tetap Penuh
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
      annualRatePct: 5, // Default apresiasi properti konservatif 5%/tahun (dapat disesuaikan pengguna)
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
  basisValue: number; // Nilai perolehan bruto aset (KPR dinilai bruto; sisa pokok KPR dicatat di Liabilitas agar tidak double-deduction)
  kprPaidPrincipal: number; // Porsi pokok properti KPR yang sudah dibayar (DP + cicilan pokok)
  homeEquityValue: number; // Ekuitas bersih aset setelah dikurangi sisa pokok KPR terkait
  remainingKprPrincipal: number;
  ownershipRatio: number; // 0..1
  ownershipPct: number; // 0..100
  isKprActive: boolean;
  isPaidOff: boolean;
  elapsedDays: number;
  annualRatePct: number;
  autoAdjustment: number; // + apresiasi otomatis, - penyusutan otomatis (terbatas s.d. nilai buku Rp 0)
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
  const safeAsOfStr =
    normalizeLedgerDateYYYYMMDD(asOfDateStr) || toLocalYYYYMMDD();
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

  // Sesuai standar Neraca (Balance Sheet): properti KPR dicatat pada nilai perolehan bruto di sisi Aset,
  // sedangkan sisa pokok KPR dicatat penuh di sisi Liabilitas sehingga Kekayaan Bersih = Aset - Liabilitas tidak memotong KPR dua kali.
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
  // Batasi penyusutan otomatis agar tidak melampaui sisa nilai buku (mencegah distorsi totalFixedAssetNetChange)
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
  annualRatePct: number; // Besaran % penyusutan tahunan (positif)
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
  const safeAsOfStr =
    normalizeLedgerDateYYYYMMDD(asOfDateStr) || toLocalYYYYMMDD();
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

/**
 * Menghitung penyusutan tahunan berbasis persentase untuk satu FixedAsset atau seluruh daftar FixedAsset[].
 * Hanya aset dengan annualRatePct < 0 dan basis nilai > 0 yang diproses serta menghasilkan draft FixedAssetAdjustment
 * yang valid dan siap diposting sebagai jurnal penyesuaian non-kas.
 */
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
    const safeAsOfStr =
      normalizeLedgerDateYYYYMMDD(asOfDateStr) || toLocalYYYYMMDD();
    const items: FixedAssetDepreciationResult[] = [];
    const draftAdjustments: BatchFixedAssetDepreciationDraftEntry[] = [];
    let totalDepreciationAmount = 0;

    for (const asset of assetOrAssets) {
      if (!asset || !Number.isFinite(Number(asset.annualRatePct)) || Number(asset.annualRatePct) >= 0) {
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

/**
 * Menghitung metrik masa pakai berjalan vs estimasi umur ekonomis aset tetap
 * serta rincian penyusutan untuk ditampilkan pada panel detail aset.
 */
export function calculateFixedAssetLifecycleMetrics(
  asset: FixedAsset,
  valuation: FixedAssetValuationResult,
  depreciation?: FixedAssetDepreciationResult,
  asOfDateStr?: string
): FixedAssetLifecycleMetrics {
  const safeAsOfStr =
    normalizeLedgerDateYYYYMMDD(asOfDateStr) ||
    depreciation?.asOfDate ||
    toLocalYYYYMMDD();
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
 * Menghasilkan sekaligus menerapkan FixedAssetAdjustment tersinkronisasi dari
 * calculateAssetDepreciation beserta jurnal penyesuaian non-kas berpasangan (Dr 5960 / Cr 1690)
 * dan memajukan rateEffectiveDate agar penyusutan periode tersebut tidak dihitung dua kali.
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
      (Boolean(adj.isAutoYearEnd) && Boolean(item.isAutoYearEnd) && item.periodKey === adj.periodKey)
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

/**
 * Memproses seluruh aset tetap dengan annualRatePct < 0 secara atomik untuk posting
 * jurnal penyesuaian non-kas serentak tanpa hitung ganda.
 */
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
    if (!asset || !Number.isFinite(Number(asset.annualRatePct)) || Number(asset.annualRatePct) >= 0) {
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

/**
 * Memeriksa periode tutup buku akhir tahun (31 Desember) sejak tanggal acuan aset tetap
 * hingga tanggal hari ini. Menghasilkan jurnal penyesuaian non-kas (Dr 5960 / Cr 1690)
 * beserta pembaruan acuan nilai aset tanpa hitung ganda.
 */
export function computePendingYearEndFixedAssetDepreciations(
  fixedAssets: FixedAsset[] = [],
  debts: Debt[] = [],
  transactions: Transaction[] = [],
  todayStr?: string
): PendingYearEndDepreciationResult {
  const safeTodayStr =
    normalizeLedgerDateYYYYMMDD(todayStr) || toLocalYYYYMMDD();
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
    if (!asset || !Number.isFinite(Number(asset.annualRatePct)) || Number(asset.annualRatePct) >= 0) {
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

      const synced = buildSyncedFixedAssetDepreciationAdjustment(
        workingAsset,
        debts,
        yearEndStr,
        {
          periodDaysOverride: periodDays,
          periodKey,
          isAutoYearEnd: true,
          existingTransactions: safeTxs,
        }
      );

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

export function calculateTotalDebts(accounts: Account[], debts: Debt[]): number {
  const loanDebts = (debts || []).reduce((sum, d) => sum + Math.max(0, d.balance || 0), 0);
  return loanDebts + calculateCreditPaylaterBills(accounts);
}

export function calculateMonthlyDebtService(accounts: Account[], debts: Debt[]): number {
  const loanMin = (debts || [])
    .filter((d) => (d.balance || 0) > 0)
    .reduce((sum, d) => sum + Math.max(0, d.minPayment || 0), 0);

  const creditMin = getCreditAccounts(accounts).reduce((sum, acc) => {
    const bill = getAccountCreditBill(acc);
    if (bill <= 0) return sum;
    if (typeof acc.minPayment === 'number' && acc.minPayment >= 0) {
      return sum + Math.min(bill, acc.minPayment);
    }
    return sum + Math.min(bill, Math.max(bill * 0.1, 50000));
  }, 0);

  return loanMin + creditMin;
}

export function getTransactionAccountDelta(
  tx: Pick<Transaction, 'type' | 'amount' | 'isAdjustment' | 'linkedDebtAction' | 'debtDisbursementMode'>
): number {
  if (!tx || tx.isAdjustment) return 0;
  if (
    tx.linkedDebtAction === 'create' &&
    (tx.debtDisbursementMode === 'direct_asset' || tx.debtDisbursementMode === 'direct_expense')
  ) return 0;
  const amount = normalizeAbsAmount(tx.amount);
  if (amount === 0) return 0;
  return tx.type === 'income' ? amount : -amount;
}

export function applyAccountBalanceChange(acc: Account, delta: number): Account {
  const safeDelta = Number.isFinite(delta) ? delta : 0;
  const rawCurrentBalance = Number(acc?.currentBalance);
  const baseBalance = Number.isFinite(rawCurrentBalance) ? rawCurrentBalance : 0;
  const nextBalance = baseBalance + safeDelta;
  if (!isCreditAccount(acc)) {
    return {
      ...acc,
      currentBalance: nextBalance,
    };
  }

  const limit = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance ?? 0);
  return {
    ...acc,
    currentBalance: nextBalance,
    usedLimit: Math.max(0, limit - nextBalance),
  };
}

/**
 * Menetapkan saldo absolut rekening (mis. saat rekonsiliasi GL) sekaligus
 * menyinkronkan usedLimit kartu kredit/PayLater secara terpusat.
 */
export function setAccountTargetBalance(acc: Account, targetBalance: number): Account {
  const safeTarget = Number.isFinite(targetBalance) ? targetBalance : 0;
  const rawCurrent = Number(acc?.currentBalance);
  const currentBalance = Number.isFinite(rawCurrent) ? rawCurrent : 0;
  const delta = safeTarget - currentBalance;
  return applyAccountBalanceChange(acc, delta);
}

/**
 * Memperbarui saldo awal / batas limit serta nama rekening secara seragam
 * melalui mesin perubahan saldo terpusat.
 */
export function updateAccountMetadataAndStartingBalance(
  acc: Account,
  newStartingBalance: number,
  newName?: string
): Account {
  const safeStart = normalizeAbsAmount(newStartingBalance);
  const oldStart = normalizeAbsAmount(
    isCreditAccount(acc) ? (acc?.creditLimit ?? acc?.startingBalance) : acc?.startingBalance
  );
  const diff = safeStart - oldStart;
  const updatedBase: Account = {
    ...acc,
    name: newName !== undefined ? newName : acc.name,
    startingBalance: safeStart,
    creditLimit: isCreditAccount(acc) ? safeStart : acc.creditLimit,
  };
  return applyAccountBalanceChange(updatedBase, diff);
}

/**
 * Menerapkan atau membalikkan kumpulan transaksi ke daftar rekening
 * menggunakan getTransactionAccountDelta dan applyAccountBalanceChange.
 */
export function applyTransactionsToAccounts(
  accounts: Account[],
  txs: Pick<Transaction, 'accountId' | 'type' | 'amount' | 'isAdjustment'>[],
  mode: 'apply' | 'revert' = 'apply'
): Account[] {
  if (!txs || txs.length === 0) return accounts;
  const sign = mode === 'revert' ? -1 : 1;
  const deltaByAccount = new Map<string, number>();

  txs.forEach((tx) => {
    if (!tx || !tx.accountId) return;
    const delta = getTransactionAccountDelta(tx) * sign;
    if (delta === 0) return;
    deltaByAccount.set(tx.accountId, (deltaByAccount.get(tx.accountId) || 0) + delta);
  });

  if (deltaByAccount.size === 0) return accounts;

  return accounts.map((acc) => {
    const netDelta = deltaByAccount.get(acc.id);
    if (!netDelta) return acc;
    return applyAccountBalanceChange(acc, netDelta);
  });
}

/**
 * Menerapkan atau membalikkan pembayaran tagihan rekening kredit / PayLater
 * melalui getTransactionAccountDelta dan applyAccountBalanceChange secara seragam.
 */
export function applyCreditBillPayment(
  acc: Account,
  paymentAmount: number,
  mode: 'pay' | 'revert' = 'pay'
): Account {
  const safePayment = normalizeAbsAmount(paymentAmount);
  const delta = getTransactionAccountDelta({
    type: mode === 'pay' ? 'income' : 'expense',
    amount: safePayment,
  });
  return applyAccountBalanceChange(acc, delta);
}

/**
 * Membentuk objek rekening baru dengan saldo awal, limit kredit, dan usedLimit
 * yang konsisten melalui mesin perubahan saldo terpusat.
 */
export function createAccountRecord(params: {
  id: string;
  name: string;
  type: AccountType;
  startingBalance: number;
  accountNumber?: string;
  initialDebt?: number;
  dueDay?: number;
  interestRate?: number;
  minPayment?: number;
  openingDate?: string;
}): Account {
  const safeStart = normalizeAbsAmount(params.startingBalance);
  const creditAccount = isCreditAccount({ type: params.type });
  const safeInitialDebt = creditAccount ? normalizeAbsAmount(params.initialDebt) : undefined;

  const baseAccount: Account = {
    id: params.id,
    name: params.name,
    type: params.type,
    startingBalance: safeStart,
    currentBalance: safeStart,
    accountNumber: params.accountNumber,
    creditLimit: creditAccount ? safeStart : undefined,
    usedLimit: creditAccount ? 0 : undefined,
    initialDebt: safeInitialDebt,
    openingDate: params.openingDate || toLocalYYYYMMDD(),
    openingBalanceEntryId: `opening-${params.id}`,
    dueDay: creditAccount ? params.dueDay : undefined,
    interestRate: creditAccount ? params.interestRate : undefined,
    minPayment: creditAccount ? params.minPayment : undefined,
  };

  if (creditAccount && safeInitialDebt && safeInitialDebt > 0) {
    const debtDelta = getTransactionAccountDelta({ type: 'expense', amount: safeInitialDebt });
    return applyAccountBalanceChange(baseAccount, debtDelta);
  }

  return baseAccount;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatValidDateParts(year: number, month: number, day: number): string | null {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) {
    return null;
  }
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return null;
  }
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (
    probe.getUTCFullYear() !== year ||
    probe.getUTCMonth() + 1 !== month ||
    probe.getUTCDate() !== day
  ) {
    return null;
  }
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

const MAX_LEDGER_DATE_CACHE_SIZE = 4096;
const normalizedLedgerDateCache = new Map<string, string>();
const STRICT_YYYY_MM_DD_RE = /^\d{4}-\d{2}-\d{2}$/;

function storeLedgerDateCache(key: string, value: string): string {
  if (normalizedLedgerDateCache.size >= MAX_LEDGER_DATE_CACHE_SIZE) {
    const oldestKey = normalizedLedgerDateCache.keys().next().value;
    if (oldestKey !== undefined) {
      normalizedLedgerDateCache.delete(oldestKey);
    }
  }
  normalizedLedgerDateCache.set(key, value);
  return value;
}

/**
 * Menormalkan berbagai format tanggal transaksi (ISO timestamp, YYYY-MM-DD,
 * YYYY/MM/DD, DD/MM/YYYY, dan DD-MM-YYYY) menjadi format kanonis YYYY-MM-DD.
 * Menggunakan bounded Map cache & fast-path YYYY-MM-DD untuk menjaga performa dataset besar.
 */
export function normalizeLedgerDateYYYYMMDD(rawDate: unknown): string {
  if (typeof rawDate !== 'string') return '';
  const trimmed = rawDate.trim();
  if (!trimmed) return '';

  const cached = normalizedLedgerDateCache.get(trimmed);
  if (cached !== undefined) {
    return cached;
  }

  // 0. Fast-path tanpa alokasi regex kompleks & Date untuk tanggal kanonis YYYY-MM-DD
  if (
    trimmed.length === 10 &&
    trimmed.charCodeAt(4) === 45 &&
    trimmed.charCodeAt(7) === 45 &&
    STRICT_YYYY_MM_DD_RE.test(trimmed)
  ) {
    const year = Number(trimmed.slice(0, 4));
    const month = Number(trimmed.slice(5, 7));
    const day = Number(trimmed.slice(8, 10));
    if (year >= 1900 && year <= 2100 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      if (day <= 28) {
        return storeLedgerDateCache(trimmed, trimmed);
      }
      const verified = formatValidDateParts(year, month, day);
      if (verified) {
        return storeLedgerDateCache(trimmed, verified);
      }
    }
  }

  // 1. YYYY-MM-DD atau ISO 8601 (2026-11-18T10:30:00Z)
  const isoMatch = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T|\s)/);
  if (isoMatch) {
    const formatted = formatValidDateParts(
      Number(isoMatch[1]),
      Number(isoMatch[2]),
      Number(isoMatch[3])
    );
    if (formatted) return storeLedgerDateCache(trimmed, formatted);
  }

  // 2. YYYY/MM/DD atau YYYY/M/D (termasuk opsional waktu)
  const slashYearFirstMatch = trimmed.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:$|T|\s)/);
  if (slashYearFirstMatch) {
    const formatted = formatValidDateParts(
      Number(slashYearFirstMatch[1]),
      Number(slashYearFirstMatch[2]),
      Number(slashYearFirstMatch[3])
    );
    if (formatted) return storeLedgerDateCache(trimmed, formatted);
  }

  // 3. DD/MM/YYYY atau DD-MM-YYYY (termasuk D/M/YYYY, D-M-YYYY, dan opsional waktu)
  const dayFirstMatch = trimmed.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:$|T|\s)/);
  if (dayFirstMatch) {
    const formatted = formatValidDateParts(
      Number(dayFirstMatch[3]),
      Number(dayFirstMatch[2]),
      Number(dayFirstMatch[1])
    );
    if (formatted) return storeLedgerDateCache(trimmed, formatted);
  }

  // 4. Fallback parser standar Date jika format teks lain valid
  const parsedMs = Date.parse(trimmed);
  if (!Number.isNaN(parsedMs)) {
    const dt = new Date(parsedMs);
    const formatted = formatValidDateParts(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
    if (formatted) return storeLedgerDateCache(trimmed, formatted);
  }

  return storeLedgerDateCache(trimmed, trimmed);
}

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

/**
 * Memeriksa integritas referensi akun dan potensi data ganda di buku besar:
 * 1) Transaksi non-penyesuaian tanpa accountId atau accountId tidak terdaftar di Master Akun.
 * 2) ID transaksi yang muncul lebih dari satu kali.
 * 3) Entri identik di hari yang sama (tanggal dinormalisasi YYYY-MM-DD, akun, tipe, kategori, nominal, dan deskripsi sama).
 */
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

    // 1. Cek referensi akun valid untuk seluruh transaksi selain jurnal penyesuaian non-kas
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

    // 2. Kumpulkan berdasarkan ID transaksi
    const txId = (tx.id || '').trim();
    if (txId) {
      const arr = byId.get(txId) || [];
      arr.push({ transaction: tx, index });
      byId.set(txId, arr);
    }

    // 3. Kumpulkan berdasarkan sidik jari entri identik pada hari yang sama (normalisasi YYYY-MM-DD)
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
      // Hindari penghitungan ganda apabila salinan identik sudah ditandai sebagai ID duplikat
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
  const totalSameDayDuplicateRows = sameDayDuplicateGroups.reduce((s, g) => s + g.duplicateIndices.length, 0);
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
        calculatedDelta += tx.type === 'income'
          ? normalizeAbsAmount(tx.amount)
          : -normalizeAbsAmount(tx.amount);
      } else if (
        tx.adjustmentType === 'subledger_posting' &&
        tx.accountId === acc.id
      ) {
        if (tx.financialImpact) {
          txCount += 1;
          calculatedDelta += tx.type === 'income'
            ? normalizeAbsAmount(tx.amount)
            : -normalizeAbsAmount(tx.amount);
        } else if (tx.coaDebitCode || tx.coaCreditCode) {
          const accCoa = acc.coaCode || (acc.type === 'cash' ? '1100' : acc.type === 'e-wallet' ? '1300' : '1200');
          if (tx.coaDebitCode === accCoa || tx.coaCreditCode === accCoa) {
            txCount += 1;
            calculatedDelta += tx.coaDebitCode === accCoa
              ? normalizeAbsAmount(tx.amount)
              : -normalizeAbsAmount(tx.amount);
          }
        } else {
          txCount += 1;
          calculatedDelta += tx.type === 'income'
            ? normalizeAbsAmount(tx.amount)
            : -normalizeAbsAmount(tx.amount);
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

/**
 * Mengalihkan transaksi yatim ke rekening valid sekaligus menyinkronkan saldo rekening tujuan
 * menggunakan getTransactionAccountDelta dan applyAccountBalanceChange.
 */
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

/**
 * Menghapus baris transaksi ganda pada indeks terpilih sekaligus membalikkan dampak saldonya
 * secara aman hanya jika saldo rekening tercatat masih memuat dampak entri ganda tersebut.
 */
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

    // Jika saldo tercatat sebelumnya sudah mengecualikan baris duplikat, jangan kurangi lagi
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

/**
 * Mensimulasikan sekaligus mengeksekusi pembersihan baris duplikat dan perbaikan transaksi yatim
 * secara aman, menghasilkan pratinjau total dampak saldo per rekening sebelum eksekusi.
 */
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
    (params.orphanIndicesToDelete || []).filter((i) => i >= 0 && i < safeTxs.length && !dupSet.has(i))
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

  // 1. Terapkan pengalihan transaksi yatim ke daftar transaksi kerja & hitung delta pengalihan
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

  // 2. Hitung dampak penghapusan baris duplikat (dan orphan yang dihapus jika sempat merujuk akun)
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
        touchedCountByAccount.set(
          tx.accountId,
          (touchedCountByAccount.get(tx.accountId) || 0) + 1
        );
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

  // 3. Simulasikan saldo akhir setiap rekening dengan aturan proteksi GL aman
  const accountImpacts: AccountCleanupImpactPreview[] = [];
  const updatedAccounts = safeAccounts.map((acc) => {
    const orphanDelta = orphanDeltaByAccount.get(acc.id) || 0;
    const hasDupRemoval = duplicateRowCountByAccount.has(acc.id);
    const hasOrphanChange = orphanDelta !== 0 || touchedCountByAccount.has(acc.id);

    if (!hasDupRemoval && !hasOrphanChange) return acc;

    let workingAcc = acc;
    let glAlreadyExcludedCount = 0;

    if (hasDupRemoval) {
      // Gunakan perbandingan GL pada baseline transaksi sebelum pengalihan agar akurat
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

export function classifyTransaction(
  tx: Pick<
    Transaction,
    | 'type'
    | 'receiptType'
    | 'category'
    | 'categoryId'
    | 'linkedDebtAction'
    | 'linkedInvestmentAction'
    | 'linkedFixedAssetAction'
    | 'linkedFixedAssetId'
    | 'isAdjustment'
    | 'adjustmentType'
    | 'isReimbursable'
  >,
  masterCategories?: CategoryNode[]
): TransactionAccountingNature {
  const catLower = (tx.category || '').trim().toLowerCase();

  if (
    tx.isAdjustment ||
    catLower === 'depresiasi aset investasi' ||
    catLower === 'penyusutan aset tetap' ||
    catLower === 'akrual bunga utang'
  ) {
    return 'non_cash_adjustment';
  }

  // Reimbursable / Talangan expense posts as pending receivable instead of inflating operating expense
  if (tx.type === 'expense' && tx.isReimbursable) {
    return 'reimbursable_advance';
  }

  // AC6 (SOP Trap #1 — receipt-accounting): A cash receipt is NOT automatically sales/operating income
  if (tx.type === 'income' && tx.receiptType && tx.receiptType !== 'operating_income') {
    if (tx.receiptType === 'receivable_collection') return 'receivable_collection';
    if (tx.receiptType === 'customer_advance') return 'customer_advance';
    if (tx.receiptType === 'loan_proceeds') return 'debt_proceeds';
    if (tx.receiptType === 'capital_injection') return 'equity_injection';
  }

  // Explicit domain linkage flags always take precedence over category labels
  if (tx.linkedDebtAction === 'pay') return 'debt_principal_pay';
  if (tx.linkedDebtAction === 'create') return 'debt_proceeds';
  if (tx.linkedFixedAssetAction === 'buy' || Boolean(tx.linkedFixedAssetId)) return 'fixed_asset_buy';
  if (tx.linkedInvestmentAction === 'sell') return 'investment_sell';
  if (tx.linkedInvestmentAction === 'buy') return 'investment_buy';

  // Category Single Reference: resolve durable systemRole from masterCategories (survives category renames)
  if (masterCategories && masterCategories.length > 0) {
    const resolved = resolveCategoryReference(
      { categoryId: tx.categoryId, category: tx.category, type: tx.type },
      masterCategories
    );
    const role = resolved.isMatched ? resolved.systemRole : undefined;
    if (role) {
      switch (role) {
        case 'internal_transfer':
        case 'internal_transfer_in':
        case 'internal_transfer_out':
          return 'internal_transfer';
        case 'debt_principal_pay':
          return 'debt_principal_pay';
        case 'debt_proceeds':
          return 'debt_proceeds';
        case 'opening_equity':
          return 'equity_injection';
        case 'emergency_fund_add':
        case 'emergency_fund_withdraw':
          return 'emergency_fund_transfer';
        case 'fixed_asset_buy':
          return 'fixed_asset_buy';
        case 'investment_sell':
          return 'investment_sell';
        case 'investment_buy':
          return 'investment_buy';
        case 'fixed_asset_depreciation':
        case 'investment_depreciation':
        case 'debt_interest_accrual':
        case 'reconciliation_adjustment':
          return 'non_cash_adjustment';
        case 'reimbursable_advance':
          return tx.type === 'expense' ? 'reimbursable_advance' : 'operating_income';
        case 'receivable_collection':
          return tx.type === 'income' ? 'receivable_collection' : 'operating_expense';
        case 'debt_interest_expense':
        case 'investment_fee':
        case 'investment_loss':
          return 'operating_expense';
        case 'investment_gain':
          return 'operating_income';
      }
    }
  }

  if (
    catLower === 'mutasi masuk' ||
    catLower === 'mutasi keluar' ||
    catLower === 'transfer antar akun' ||
    catLower.startsWith('mutasi ')
  ) {
    return 'internal_transfer';
  }

  if (DEBT_PAY_CATEGORIES.has(catLower)) {
    return 'debt_principal_pay';
  }

  if (DEBT_PROCEEDS_CATEGORIES.has(catLower)) {
    return 'debt_proceeds';
  }

  if (EQUITY_CATEGORIES.has(catLower)) {
    return 'equity_injection';
  }

  if (tx.type === 'saving' || EMERGENCY_CATEGORIES.has(catLower)) {
    return 'emergency_fund_transfer';
  }

  if (FIXED_ASSET_BUY_CATEGORIES.has(catLower)) {
    return 'fixed_asset_buy';
  }

  if (catLower === 'penjualan investasi') {
    return 'investment_sell';
  }

  if (tx.type === 'investment') {
    return 'investment_buy';
  }

  return tx.type === 'income' ? 'operating_income' : 'operating_expense';
}

export function isOperatingIncome(tx: Transaction, masterCategories?: CategoryNode[]): boolean {
  return classifyTransaction(tx, masterCategories) === 'operating_income';
}

export function isOperatingExpense(tx: Transaction, masterCategories?: CategoryNode[]): boolean {
  return classifyTransaction(tx, masterCategories) === 'operating_expense';
}

export interface TransactionOperatingExpenseDetail {
  amount: number;
  category: string;
  categoryId?: string;
  isKprInterest: boolean;
}

/**
 * Menghitung kontribusi biaya operasional bersih suatu transaksi agar KPR bunga,
 * pencairan utang langsung beban, fee jual investasi, dan penyesuaian rekonsiliasi
 * terkonfirmasi ikut tercatat seragam di seluruh dasbor, proyeksi, dan penasihat AI.
 */
export function getOperatingExpenseDetail(
  tx: Transaction,
  kprInterestCategoryFallback: string = 'Beban Bunga KPR',
  masterCategories?: CategoryNode[]
): TransactionOperatingExpenseDetail | null {
  if (!tx) return null;
  const amt = normalizeAbsAmount(tx.amount);
  const nature = classifyTransaction(tx, masterCategories);

  if (nature === 'operating_expense') {
    if (amt <= 0) return null;
    const displayCat = masterCategories
      ? resolveDisplayCategoryName(tx.categoryId, tx.category || 'Lainnya', masterCategories)
      : String(tx.category || '').trim() || 'Lainnya';
    return {
      amount: amt,
      category: displayCat || 'Lainnya',
      categoryId: tx.categoryId,
      isKprInterest: false,
    };
  }
  if (nature === 'debt_principal_pay' && tx.linkedKprBreakdown) {
    const { interestPart } = normalizeDebtPaymentBreakdown(amt, tx.linkedKprBreakdown);
    if (interestPart <= 0) return null;
    const rawIntCat = String(tx.linkedKprBreakdown.interestCategory || kprInterestCategoryFallback).trim() || 'Beban Bunga KPR';
    const displayCat = masterCategories
      ? resolveDisplayCategoryName(tx.linkedKprBreakdown.interestCategoryId, rawIntCat, masterCategories)
      : rawIntCat;
    return {
      amount: interestPart,
      category: displayCat || 'Beban Bunga KPR',
      categoryId: tx.linkedKprBreakdown.interestCategoryId,
      isKprInterest: true,
    };
  }
  if (nature === 'debt_proceeds' && tx.debtDisbursementMode === 'direct_expense') {
    if (amt <= 0) return null;
    const rawCat = String(tx.category || 'Beban Dibiayai Pinjaman').trim() || 'Beban Dibiayai Pinjaman';
    const displayCat = masterCategories
      ? resolveDisplayCategoryName(tx.categoryId, rawCat, masterCategories)
      : rawCat;
    return {
      amount: amt,
      category: displayCat,
      categoryId: tx.categoryId,
      isKprInterest: false,
    };
  }
  if (nature === 'investment_sell') {
    const sellFee = normalizeAbsAmount(tx.investmentFeeOrTax);
    if (sellFee <= 0) return null;
    return {
      amount: sellFee,
      category: 'Biaya Broker & Pajak Investasi',
      isKprInterest: false,
    };
  }
  if (
    nature === 'non_cash_adjustment' &&
    tx.adjustmentType === 'reconciliation' &&
    tx.type !== 'income' &&
    Boolean(tx.reconciliationEvidenceReference?.trim()) &&
    Boolean(tx.reconciliationEvidenceConfirmedAt)
  ) {
    if (amt <= 0) return null;
    const rawCat = String(tx.category || 'Penyesuaian Rekonsiliasi').trim() || 'Penyesuaian Rekonsiliasi';
    const displayCat = masterCategories
      ? resolveDisplayCategoryName(tx.categoryId, rawCat, masterCategories)
      : rawCat;
    return {
      amount: amt,
      category: displayCat,
      categoryId: tx.categoryId,
      isKprInterest: false,
    };
  }
  return null;
}

export function isInternalTransfer(
  tx: Pick<Transaction, 'category' | 'categoryId' | 'type' | 'linkedDebtAction' | 'linkedInvestmentAction'>,
  masterCategories?: CategoryNode[]
): boolean {
  return classifyTransaction(tx, masterCategories) === 'internal_transfer';
}

export interface IncomeStatementSummary {
  operatingIncome: number;
  operatingExpense: number;
  netOperatingProfit: number;
  investmentDisposalGain: number;
  investmentDisposalLoss: number;
  investmentSellFees: number;
  debtPrincipalPayments: number;
  debtProceedsIn: number;
  debtProceedsOut: number;
  investmentPurchases: number;
  investmentSales: number;
  fixedAssetPurchases: number;
  emergencyAdditions: number;
  emergencyWithdrawals: number;
  nonCashAdjustments: number;
  nonCashDepreciation: number;
  nonCashAccruedInterest: number;
  kprInterestExpense: number;
}

export function calculateIncomeStatementSummary(
  transactions: Transaction[],
  masterCategories?: CategoryNode[]
): IncomeStatementSummary {
  let operatingIncome = 0;
  let operatingExpense = 0;
  let investmentDisposalGain = 0;
  let investmentDisposalLoss = 0;
  let investmentSellFees = 0;
  let debtPrincipalPayments = 0;
  let debtProceedsIn = 0;
  let debtProceedsOut = 0;
  let investmentPurchases = 0;
  let investmentSales = 0;
  let fixedAssetPurchases = 0;
  let emergencyAdditions = 0;
  let emergencyWithdrawals = 0;
  let nonCashAdjustments = 0;
  let nonCashDepreciation = 0;
  let nonCashAccruedInterest = 0;
  let kprInterestExpense = 0;

  (transactions || []).forEach((tx) => {
    const amt = normalizeAbsAmount(tx.amount);
    const nature = classifyTransaction(tx, masterCategories);
    switch (nature) {
      case 'operating_income':
        operatingIncome += amt;
        break;
      case 'operating_expense':
        operatingExpense += amt;
        break;
      case 'debt_principal_pay':
        if (tx.linkedKprBreakdown) {
          const { principalPart, interestPart } = normalizeDebtPaymentBreakdown(amt, tx.linkedKprBreakdown);
          operatingExpense += interestPart;
          kprInterestExpense += interestPart;
          debtPrincipalPayments += principalPart;
        } else {
          debtPrincipalPayments += amt;
        }
        break;
      case 'debt_proceeds':
        if (tx.debtDisbursementMode === 'direct_expense') {
          operatingExpense += amt;
        } else if (tx.debtDisbursementMode !== 'direct_asset') {
          if (tx.type === 'income') debtProceedsIn += amt;
          else debtProceedsOut += amt;
        }
        break;
      case 'investment_buy':
        investmentPurchases += amt;
        break;
      case 'investment_sell': {
        investmentSales += amt;
        const sellFee = normalizeAbsAmount(tx.investmentFeeOrTax);
        if (sellFee > 0) {
          investmentSellFees += sellFee;
          operatingExpense += sellFee;
        }
        if (tx.investmentCostBasis !== undefined) {
          const grossProceeds = amt + sellFee;
          investmentDisposalGain += Math.max(0, grossProceeds - normalizeAbsAmount(tx.investmentCostBasis));
          investmentDisposalLoss += Math.max(0, normalizeAbsAmount(tx.investmentCostBasis) - grossProceeds);
        }
        break;
      }
      case 'fixed_asset_buy':
        fixedAssetPurchases += amt;
        break;
      case 'emergency_fund_transfer':
        if (tx.type === 'income') emergencyWithdrawals += amt;
        else emergencyAdditions += amt;
        break;
      case 'non_cash_adjustment':
        if (
          tx.adjustmentType === 'reconciliation' &&
          Boolean(tx.reconciliationEvidenceReference?.trim()) &&
          Boolean(tx.reconciliationEvidenceConfirmedAt)
        ) {
          if (tx.type === 'income') operatingIncome += amt;
          else operatingExpense += amt;
        } else if (
          tx.adjustmentType === 'fixed_asset_depreciation' ||
          tx.adjustmentType === 'investment_depreciation'
        ) {
          nonCashDepreciation += amt;
          nonCashAdjustments += amt;
        } else if (tx.adjustmentType === 'debt_interest_accrual') {
          nonCashAccruedInterest += amt;
          nonCashAdjustments += amt;
        } else if (tx.adjustmentType === 'subledger_posting') {
          if (tx.financialImpact === 'expense') {
            operatingExpense += amt;
          } else if (tx.financialImpact === 'expense_reversal') {
            operatingExpense -= amt;
          } else if (tx.financialImpact === 'income') {
            operatingIncome += amt;
          } else if (tx.financialImpact === 'income_reversal') {
            operatingIncome -= amt;
          } else if (tx.financialImpact) {
            nonCashAdjustments += amt;
          } else {
            // Backward-compatible fallback for legacy unmigrated subledger objects
            const debitStarts5 = (tx.coaDebitCode || '').startsWith('5');
            const creditStarts4 = (tx.coaCreditCode || '').startsWith('4');
            const debitStarts4 = (tx.coaDebitCode || '').startsWith('4');
            const creditStarts5 = (tx.coaCreditCode || '').startsWith('5');
            if (debitStarts5) operatingExpense += amt;
            else if (creditStarts5) operatingExpense -= amt;
            if (creditStarts4) operatingIncome += amt;
            else if (debitStarts4) operatingIncome -= amt;
            if (!debitStarts5 && !creditStarts4 && !debitStarts4 && !creditStarts5) {
              nonCashAdjustments += amt;
            }
          }
        } else if (tx.adjustmentType === 'reversal') {
          const catLowerRev = (tx.category || '').toLowerCase();
          const descLowerRev = (tx.description || '').toLowerCase();
          const isDepReversal =
            tx.coaCreditCode === '5950' ||
            tx.coaCreditCode === '5960' ||
            catLowerRev.includes('penyusutan') ||
            catLowerRev.includes('depresiasi') ||
            descLowerRev.includes('penyusutan') ||
            descLowerRev.includes('depresiasi');
          const isAccruedInterestReversal =
            tx.coaCreditCode === '5810' ||
            catLowerRev.includes('akrual bunga') ||
            descLowerRev.includes('akrual bunga');

          if (isDepReversal) {
            nonCashDepreciation -= amt;
          } else if (isAccruedInterestReversal) {
            nonCashAccruedInterest -= amt;
          } else if (
            tx.financialImpact === 'expense_reversal' ||
            (!tx.financialImpact && (tx.coaCreditCode || '').startsWith('5'))
          ) {
            operatingExpense -= amt;
          } else if (
            tx.financialImpact === 'income_reversal' ||
            (!tx.financialImpact && (tx.coaDebitCode || '').startsWith('4'))
          ) {
            operatingIncome -= amt;
          }
          nonCashAdjustments -= amt;
        } else if (tx.adjustmentType !== 'year_end_closing') {
          nonCashAdjustments += amt;
        }
        break;
      default:
        break;
    }
  });

  return {
    operatingIncome,
    operatingExpense,
    netOperatingProfit: operatingIncome - operatingExpense,
    investmentDisposalGain,
    investmentDisposalLoss,
    investmentSellFees,
    debtPrincipalPayments,
    debtProceedsIn,
    debtProceedsOut,
    investmentPurchases,
    investmentSales,
    fixedAssetPurchases,
    emergencyAdditions,
    emergencyWithdrawals,
    nonCashAdjustments,
    nonCashDepreciation,
    nonCashAccruedInterest,
    kprInterestExpense,
  };
}

export interface CashFlowSummary {
  operatingInflows: number;
  operatingOutflows: number;
  netOperating: number;
  investmentInflows: number;
  investmentOutflows: number;
  fixedAssetOutflows: number;
  savingInflows: number;
  savingOutflows: number;
  netInvesting: number;
  financingInflows: number;
  financingOutflows: number;
  debtPaymentOutflows: number;
  debtProceedsInflows: number;
  equityInflows: number;
  nonCashCreditOutflows: number;
  netFinancing: number;
  netCashChange: number;
}

export function calculateCashFlowStatement(
  transactions: Transaction[],
  accounts: Account[] = [],
  masterCategories?: CategoryNode[]
): CashFlowSummary {
  const creditAccountIds = new Set(getCreditAccounts(accounts).map((a) => a.id));

  let operatingInflows = 0;
  let operatingOutflows = 0;
  let investmentInflows = 0;
  let investmentOutflows = 0;
  let fixedAssetOutflows = 0;
  let savingInflows = 0;
  let savingOutflows = 0;
  let debtProceedsInflows = 0;
  let equityInflows = 0;
  let debtPaymentOutflows = 0;
  let nonCashCreditOutflows = 0;

  (transactions || []).forEach((tx) => {
    const amt = normalizeAbsAmount(tx.amount);
    const nature = classifyTransaction(tx, masterCategories);
    const isCreditCharge = Boolean(tx.accountId && creditAccountIds.has(tx.accountId));
    const catLower = (tx.category || '').trim().toLowerCase();

    switch (nature) {
      case 'operating_income':
      case 'receivable_collection':
      case 'customer_advance':
        if (!isCreditCharge) operatingInflows += amt;
        break;
      case 'operating_expense':
      case 'reimbursable_advance':
        if (isCreditCharge) nonCashCreditOutflows += amt;
        else operatingOutflows += amt;
        break;
      case 'internal_transfer':
        // Mutasi antara rekening kas likuid dan kartu kredit/paylater memengaruhi kas riil (pembayaran/penarikan tagihan kredit)
        if (!isCreditCharge && tx.linkedAccountId && creditAccountIds.has(tx.linkedAccountId)) {
          if (tx.type === 'expense' || catLower === 'mutasi keluar') {
            debtPaymentOutflows += amt;
          } else if (tx.type === 'income' || catLower === 'mutasi masuk') {
            debtProceedsInflows += amt;
          }
        }
        break;
      case 'equity_injection':
        if (!isCreditCharge && tx.type === 'income') {
          equityInflows += amt;
        }
        break;
      case 'debt_principal_pay':
        if (tx.linkedKprBreakdown) {
          const { principalPart, interestPart } = normalizeDebtPaymentBreakdown(amt, tx.linkedKprBreakdown);
          if (isCreditCharge) {
            nonCashCreditOutflows += amt;
          } else {
            operatingOutflows += interestPart;
            debtPaymentOutflows += principalPart;
          }
        } else {
          if (isCreditCharge) nonCashCreditOutflows += amt;
          else debtPaymentOutflows += amt;
        }
        break;
      case 'debt_proceeds':
        if (tx.debtDisbursementMode === 'direct_asset' || tx.debtDisbursementMode === 'direct_expense') {
          break;
        }
        if (tx.type === 'income') {
          if (!isCreditCharge) debtProceedsInflows += amt;
        } else if (!isCreditCharge) debtPaymentOutflows += amt;
        break;
      case 'investment_buy':
        if (isCreditCharge) nonCashCreditOutflows += amt;
        else investmentOutflows += amt;
        break;
      case 'investment_sell':
        if (!isCreditCharge) investmentInflows += amt;
        break;
      case 'fixed_asset_buy':
        if (isCreditCharge) nonCashCreditOutflows += amt;
        else fixedAssetOutflows += amt;
        break;
      case 'emergency_fund_transfer':
        if (tx.type === 'income') {
          if (!isCreditCharge) savingInflows += amt;
        } else {
          if (isCreditCharge) nonCashCreditOutflows += amt;
          else savingOutflows += amt;
        }
        break;
      default:
        break;
    }
  });

  const netOperating = operatingInflows - operatingOutflows;
  const netInvesting =
    investmentInflows + savingInflows - (investmentOutflows + fixedAssetOutflows + savingOutflows);
  const financingInflows = debtProceedsInflows + equityInflows;
  const financingOutflows = debtPaymentOutflows;
  const netFinancing = financingInflows - financingOutflows;
  const netCashChange = netOperating + netInvesting + netFinancing;

  return {
    operatingInflows,
    operatingOutflows,
    netOperating,
    investmentInflows,
    investmentOutflows,
    fixedAssetOutflows,
    savingInflows,
    savingOutflows,
    netInvesting,
    financingInflows,
    financingOutflows,
    debtPaymentOutflows,
    debtProceedsInflows,
    equityInflows,
    nonCashCreditOutflows,
    netFinancing,
    netCashChange,
  };
}

export interface BalanceSheetSummary {
  liquidAssets: number;
  receivablesAssets?: number;
  otherAssets?: number;
  emergencyAssets: number;
  investmentAssets: number;
  investmentHistoricalCost?: number;
  investmentFairValueAdjustment?: number;
  investmentUnrealizedOci?: number;
  fixedAssetsBasis: number;
  fixedAssetsNetAdjustment: number;
  fixedAssetsValue: number;
  combinedInvestmentAndFixedAssets: number;
  totalAssets: number;
  creditCardPaylaterBills: number;
  otherCurrentLiabilities?: number;
  activeDebtsBalance: number;
  totalLiabilities: number;
  equity: number;
  isBalanced: boolean | null;
  totalDebits?: number;
  totalCredits?: number;
  fxExposure?: MultiCurrencyExposureSummary;
}

/**
 * Menghitung saldo Piutang / Talangan aktif langsung dari transaksi domain
 * tanpa bergantung pada COA 1150.
 */
export function calculatePendingReceivables(transactions: Transaction[] = []): number {
  let pendingReimbursable = 0;
  let unlinkedCollection = 0;
  const reimbursedSourceIds = new Set<string>();

  for (const tx of transactions || []) {
    if (!tx || tx.isAdjustment) continue;
    if (tx.type === 'expense' && tx.isReimbursable) {
      if (tx.reimbursementStatus === 'reimbursed') {
        reimbursedSourceIds.add(tx.id);
      } else {
        pendingReimbursable += normalizeAbsAmount(tx.amount);
      }
    }
  }

  for (const tx of transactions || []) {
    if (!tx || tx.isAdjustment) continue;
    if (tx.type === 'income' && tx.receiptType === 'receivable_collection') {
      if (tx.linkedReimbursementSourceTxId && reimbursedSourceIds.has(tx.linkedReimbursementSourceTxId)) {
        continue;
      }
      unlinkedCollection += normalizeAbsAmount(tx.amount);
    }
  }

  return Math.max(0, Math.round((pendingReimbursable - unlinkedCollection) * 100) / 100);
}

/**
 * Menghitung kewajiban Uang Muka Pelanggan / Pihak Lain langsung dari transaksi domain
 * tanpa bergantung pada COA 2190.
 */
export function calculateCustomerAdvancesLiability(transactions: Transaction[] = []): number {
  let total = 0;
  for (const tx of transactions || []) {
    if (!tx || tx.isAdjustment) continue;
    if (tx.type === 'income' && tx.receiptType === 'customer_advance') {
      total += normalizeAbsAmount(tx.amount);
    }
  }
  return Math.round(total * 100) / 100;
}

/**
 * Unified domain-native Balance Sheet engine (100% Category/Domain — zero COA).
 * Menjamin angka Neraca di Dashboard, Laporan Neraca, Rasio CFP, SPT, PDF, & Excel
 * identik hingga Rp 0 tanpa percabangan COA.
 */
export function calculateBalanceSheet(
  accounts: Account[],
  emergencyTransactions: EmergencyFundTransaction[],
  investments: InvestmentAsset[],
  debts: Debt[],
  fixedAssets: FixedAsset[] = [],
  transactions?: Transaction[],
  fxRates?: Record<string, number>
): BalanceSheetSummary {
  const liquidAssets = calculateTotalLiquidCash(accounts);
  const receivablesAssets = transactions ? calculatePendingReceivables(transactions) : 0;
  const emergencyAssets = calculateTotalEmergencyFund(emergencyTransactions);
  const combinedWealth = calculateCombinedPortfolioWealth(investments, fixedAssets, debts);
  const investmentAssets = combinedWealth.totalInvestmentValue;
  const investmentHistoricalCost = combinedWealth.totalInvestmentCost;
  const investmentFairValueAdjustment = combinedWealth.totalInvestmentGain;
  const investmentUnrealizedOci = combinedWealth.totalInvestmentGain;
  const fixedAssetsBasis = combinedWealth.totalFixedAssetBasis;
  const fixedAssetsNetAdjustment = combinedWealth.totalFixedAssetNetChange;
  const fixedAssetsValue = combinedWealth.totalFixedAssetBookValue;
  const combinedInvestmentAndFixedAssets = combinedWealth.totalCombinedWealth;
  const totalAssets =
    liquidAssets + receivablesAssets + emergencyAssets + investmentAssets + fixedAssetsValue;

  const creditCardPaylaterBills = calculateCreditPaylaterBills(accounts);
  const otherCurrentLiabilities = transactions
    ? calculateCustomerAdvancesLiability(transactions)
    : 0;
  const activeDebtsBalance = (debts || []).reduce((sum, d) => sum + Math.max(0, d.balance || 0), 0);
  const totalLiabilities = creditCardPaylaterBills + otherCurrentLiabilities + activeDebtsBalance;

  const equity = totalAssets - totalLiabilities;

  // Honest wallet reconciliation check: verified ONLY when transactions are supplied
  const isBalanced: boolean | null =
    transactions !== undefined
      ? (accounts || []).every(
          (acc) => Math.abs(calculateAccountGLBalance(acc, transactions).difference) < 1
        )
      : null;

  const fxExposure = auditMultiCurrencyExposure(accounts, fxRates);

  return {
    liquidAssets,
    receivablesAssets,
    otherAssets: 0,
    emergencyAssets,
    investmentAssets,
    investmentHistoricalCost,
    investmentFairValueAdjustment,
    investmentUnrealizedOci,
    fixedAssetsBasis,
    fixedAssetsNetAdjustment,
    fixedAssetsValue,
    combinedInvestmentAndFixedAssets,
    totalAssets,
    creditCardPaylaterBills,
    otherCurrentLiabilities,
    activeDebtsBalance,
    totalLiabilities,
    equity,
    isBalanced,
    ...(fxExposure.hasForeignAccounts ? { fxExposure } : {}),
  };
}

export {
  auditNetWorthRollForward,
  auditMultiCurrencyExposure,
} from './netWorthRollForwardAudit';
export type {
  NetWorthRollForwardInput,
  NetWorthRollForwardResult,
  MultiCurrencyAccountAuditItem,
  MultiCurrencyExposureSummary,
} from './netWorthRollForwardAudit';

export {
  calculateNetWorthHistory30Days,
  calculateNetWorthHistory6Months,
  calculateNetWorthTrendWithProjection,
} from './netWorthTrendEngine';
export type {
  NetWorthHistoryPoint,
  NetWorthMonthlyTrendPoint,
  NetWorthCombinedTrendPoint,
  NetWorthTrendWithProjectionResult,
} from './netWorthTrendEngine';

export interface CFPHealthRatiosResult {
  monthlyIncome: number;
  monthlyExpense: number;
  monthlySavingsAndInvest: number;
  monthlyDebtService: number;
  liquidCash: number;
  emergencyBalance: number;
  totalInvestmentValue: number;
  totalFixedAssetValue: number;
  totalAssets: number;
  totalLiabilities: number;
  currentLiabilities: number;
  netWorth: number;
  dtiRatio: number;
  dtiStatus: 'ideal' | 'warning' | 'danger';
  savingsRatio: number;
  savingsStatus: 'ideal' | 'warning' | 'danger';
  emergencyMonths: number;
  emergencyStatus: 'ideal' | 'warning' | 'danger';
  liquidityRatio: number;
  isLiquidityInfinite: boolean;
  liquidityStatus: 'ideal' | 'warning' | 'danger';
  solvencyRatio: number;
  healthScore: number;
}

export function calculateCFPFinancialHealthRatios(
  transactions: Transaction[],
  accounts: Account[],
  debts: Debt[],
  investments: InvestmentAsset[],
  emergencyTransactions: EmergencyFundTransaction[] = [],
  fixedAssets: FixedAsset[] = [],
  masterCategories?: CategoryNode[]
): CFPHealthRatiosResult {
  const now = new Date();
  const currentYM = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const monthTxs = (transactions || []).filter((tx) => {
    const normalized = normalizeLedgerDateYYYYMMDD(tx.date);
    return Boolean(normalized && normalized.startsWith(currentYM));
  });
  const incSummary = calculateIncomeStatementSummary(monthTxs, masterCategories);

  const monthlyIncome = incSummary.operatingIncome;
  const monthlyExpense = incSummary.operatingExpense;
  // Hitung tabungan & investasi BERSIH (kurangi penarikan dana darurat & pencairan investasi)
  const monthlySavingsAndInvest = Math.max(
    0,
    incSummary.emergencyAdditions -
      incSummary.emergencyWithdrawals +
      incSummary.investmentPurchases -
      incSummary.investmentSales
  );

  // Fallback beban & pendapatan bulanan dari 3 bulan terakhir bila awal bulan berjalan masih 0
  let effectiveMonthlyExpense = monthlyExpense;
  let effectiveMonthlyIncome = monthlyIncome;
  if (effectiveMonthlyExpense <= 0 || effectiveMonthlyIncome <= 0) {
    const prev3YMs: string[] = [];
    for (let i = 1; i <= 3; i++) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      prev3YMs.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    }
    const prevSummaries = prev3YMs.map((ym) => {
      const txs = (transactions || []).filter((tx) => {
        const normalized = normalizeLedgerDateYYYYMMDD(tx.date);
        return Boolean(normalized && normalized.startsWith(ym));
      });
      return calculateIncomeStatementSummary(txs);
    });
    if (effectiveMonthlyExpense <= 0) {
      const prevMonthExpenses = prevSummaries.map((s) => s.operatingExpense).filter((v) => v > 0);
      if (prevMonthExpenses.length > 0) {
        effectiveMonthlyExpense =
          prevMonthExpenses.reduce((s, v) => s + v, 0) / prevMonthExpenses.length;
      }
    }
    if (effectiveMonthlyIncome <= 0) {
      const latestPrevIncome = prevSummaries.find((s) => s.operatingIncome > 0)?.operatingIncome || 0;
      if (latestPrevIncome > 0) {
        effectiveMonthlyIncome = latestPrevIncome;
      }
    }
  }

  const monthlyDebtService = calculateMonthlyDebtService(accounts, debts);

  const bs = calculateBalanceSheet(
    accounts,
    emergencyTransactions,
    investments,
    debts,
    fixedAssets,
    transactions
  );
  const liquidCash = bs.liquidAssets;
  const emergencyBalance = bs.emergencyAssets;
  const totalInvestmentValue = bs.investmentAssets;
  const totalFixedAssetValue = bs.fixedAssetsValue;
  const totalAssets = bs.totalAssets;

  const creditLiabilities = bs.creditCardPaylaterBills;
  const totalLiabilities = bs.totalLiabilities;
  const currentLiabilities = creditLiabilities + (bs.otherCurrentLiabilities || 0);

  const netWorth = bs.equity;

  // Jika ada kewajiban cicilan bulanan namun pendapatan 0 (termasuk 3 bulan terakhir), DTI berada pada zona bahaya (100%)
  const dtiRatio =
    effectiveMonthlyIncome > 0
      ? (monthlyDebtService / effectiveMonthlyIncome) * 100
      : monthlyDebtService > 0
      ? 100
      : 0;
  let dtiStatus: 'ideal' | 'warning' | 'danger' = 'ideal';
  if (dtiRatio > 40) dtiStatus = 'danger';
  else if (dtiRatio > 30) dtiStatus = 'warning';

  const savingsRatioDenominator =
    monthlyIncome > 0
      ? monthlyIncome
      : monthlySavingsAndInvest > 0 && effectiveMonthlyIncome > 0
      ? effectiveMonthlyIncome
      : 0;
  const savingsRatio =
    savingsRatioDenominator > 0 ? (monthlySavingsAndInvest / savingsRatioDenominator) * 100 : 0;
  let savingsStatus: 'ideal' | 'warning' | 'danger' = 'ideal';
  if (savingsRatio < 10) savingsStatus = 'danger';
  else if (savingsRatio < 20) savingsStatus = 'warning';

  const totalLiquidReserve = liquidCash + emergencyBalance;
  const emergencyMonths =
    effectiveMonthlyExpense > 0
      ? totalLiquidReserve / effectiveMonthlyExpense
      : totalLiquidReserve > 0
      ? 12
      : 0;
  let emergencyStatus: 'ideal' | 'warning' | 'danger' = 'ideal';
  if (emergencyMonths < 3) emergencyStatus = 'danger';
  else if (emergencyMonths < 6) emergencyStatus = 'warning';

  // Jika tidak ada utang lancar DAN kas likuid 0, rasio likuiditas adalah 0 (waspada), bukan 99/ideal
  const isLiquidityInfinite = currentLiabilities <= 0 && totalLiquidReserve > 0;
  const liquidityRatio =
    currentLiabilities > 0
      ? totalLiquidReserve / currentLiabilities
      : isLiquidityInfinite
      ? 99
      : 0;
  let liquidityStatus: 'ideal' | 'warning' | 'danger' = 'ideal';
  if (currentLiabilities <= 0 && totalLiquidReserve <= 0) {
    liquidityStatus = 'warning';
  } else if (liquidityRatio < 1.0) {
    liquidityStatus = 'danger';
  } else if (liquidityRatio < 1.5) {
    liquidityStatus = 'warning';
  }

  // Jika total aset 0 sementara utang masih ada, solvabilitas adalah -100% (insolven), bukan +100%
  const solvencyRatio =
    totalAssets > 0
      ? (netWorth / totalAssets) * 100
      : totalLiabilities > 0
      ? -100
      : 100;

  let score = 100;
  if (dtiStatus === 'danger') score -= 25;
  else if (dtiStatus === 'warning') score -= 12;

  if (savingsStatus === 'danger') score -= 25;
  else if (savingsStatus === 'warning') score -= 12;

  if (emergencyStatus === 'danger') score -= 25;
  else if (emergencyStatus === 'warning') score -= 12;

  if (liquidityStatus === 'danger') score -= 25;
  else if (liquidityStatus === 'warning') score -= 12;

  const healthScore = Math.max(0, Math.min(100, score));

  return {
    monthlyIncome,
    monthlyExpense,
    monthlySavingsAndInvest,
    monthlyDebtService,
    liquidCash,
    emergencyBalance,
    totalInvestmentValue,
    totalFixedAssetValue,
    totalAssets,
    totalLiabilities,
    currentLiabilities,
    netWorth,
    dtiRatio,
    dtiStatus,
    savingsRatio,
    savingsStatus,
    emergencyMonths,
    emergencyStatus,
    liquidityRatio,
    isLiquidityInfinite,
    liquidityStatus,
    solvencyRatio,
    healthScore,
  };
}

export {
  calculateWeeklyFinancialPriorities,
} from './weeklyFinancialPrioritiesEngine';
export type {
  WeeklyPrioritySeverity,
  WeeklyFinancialPriorityItem,
  WeeklyFinancialPrioritiesResult,
} from './weeklyFinancialPrioritiesEngine';

export {
  calculateMonthlyIncomeStatementSeries,
} from './monthlyIncomeSeriesEngine';
export type {
  MonthlyCategoryTransactionItem,
  MonthlyIncomeCategoryBreakdown,
  MonthlyIncomeStatementPoint,
  MonthlyIncomeStatementSeriesResult,
} from './monthlyIncomeSeriesEngine';

export interface AdjustmentAccrualWindow {
  effectiveStartDate: string;
  durationDays: number;
  previousAdjustmentDate: string | null;
}

export function computeAdjustmentAccrualWindow(params: {
  assetStartDate?: string;
  cutoffDate: string;
  periodKey: string;
  previousPostedDates: string[];
}): AdjustmentAccrualWindow {
  const { assetStartDate, cutoffDate, periodKey, previousPostedDates } = params;
  const cutoffObj = parseLocalDate(cutoffDate);
  const monthStart = periodKey && periodKey.length >= 7 ? `${periodKey.slice(0, 7)}-01` : cutoffDate;

  const priorDates = (previousPostedDates || [])
    .filter((d) => Boolean(d) && d < cutoffDate && d.slice(0, 7) !== periodKey)
    .sort();
  const previousAdjustmentDate = priorDates.length > 0 ? priorDates[priorDates.length - 1] : null;

  let effectiveStartDate = monthStart;
  if (previousAdjustmentDate) {
    const prevObj = parseLocalDate(previousAdjustmentDate);
    if (prevObj) {
      prevObj.setDate(prevObj.getDate() + 1);
      const nextDayStr = toLocalYYYYMMDD(prevObj);
      effectiveStartDate =
        assetStartDate && assetStartDate > nextDayStr ? assetStartDate : nextDayStr;
    }
  } else if (assetStartDate && assetStartDate > monthStart) {
    effectiveStartDate = assetStartDate;
  }

  const startObj = parseLocalDate(effectiveStartDate);
  if (!startObj || !cutoffObj || startObj.getTime() > cutoffObj.getTime()) {
    return {
      effectiveStartDate,
      durationDays: 0,
      previousAdjustmentDate,
    };
  }

  const durationDays = Math.max(
    1,
    Math.floor((cutoffObj.getTime() - startObj.getTime()) / (1000 * 60 * 60 * 24)) + 1
  );

  return {
    effectiveStartDate,
    durationDays,
    previousAdjustmentDate,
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



