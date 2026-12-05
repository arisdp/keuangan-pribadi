import { InvestmentAsset } from '../types';

const GOLD_CATEGORY_PATTERN = /emas|logam\s*mulia|gold|bullion|antam|ubs|galeri\s*24|pegadaian/i;
const GOLD_NAME_PATTERN = /\b(emas|antam|ubs|galeri\s*24|logam\s*mulia|gold|bullion|lm)\b/i;

/**
 * Detects whether an investment asset is Gold / Precious Metal (Logam Mulia / Emas)
 * which uses dual pricing: Harga Beli (ask/offer) vs Harga Jual / Buyback (bid/exit).
 */
export function isGoldInvestmentAsset(
  input?: { category?: string; name?: string; unitName?: string } | null
): boolean {
  if (!input) return false;
  const category = String(input.category || '').trim();
  const name = String(input.name || '').trim();
  if (category && GOLD_CATEGORY_PATTERN.test(category)) return true;
  if (name && GOLD_NAME_PATTERN.test(name)) return true;
  return false;
}

export interface GoldPricingMetrics {
  isGold: boolean;
  units: number;
  unitName: string;
  avgBuyPrice: number;
  buybackPrice: number;
  marketBuyPrice?: number;
  totalCostBasis: number;
  currentValuation: number;
  unrealizedGainLoss: number;
  unrealizedRoiPct: number;
  unitGainLoss: number;
  unitGainLossPct: number;
  spreadPerUnit: number | null;
  spreadPct: number | null;
  gapToBreakEvenPerUnit: number;
  isBreakEvenReached: boolean;
  needsBuybackSetup: boolean;
}

/**
 * Computes canonical personal investment metrics with Gold dual-price semantics:
 * - Harga Beli Rata-Rata (avgBuyPrice) is strictly calculated from Harga Beli (initialCapital / units).
 * - Valuasi & Kenaikan Pasti (balance / unrealizedGainLoss / ROI) is strictly calculated from
 *   Harga Jual / Buyback (currentUnitPrice / unitPrice) so gains reflect true Net Realizable Value.
 */
export function getGoldPricingMetrics(inv: InvestmentAsset): GoldPricingMetrics {
  const isGold = isGoldInvestmentAsset(inv);
  const rawUnits = inv.quantity ?? inv.units ?? 0;
  const units = rawUnits > 0 ? rawUnits : inv.balance > 0 ? 1 : 0;
  const unitName = inv.unitName || (isGold ? 'Gram' : 'Unit');

  const totalCostBasis =
    inv.initialCapital !== undefined ? Math.max(0, Number(inv.initialCapital) || 0) : Math.max(0, Number(inv.balance) || 0);

  const avgBuyPrice =
    inv.purchaseUnitPrice !== undefined && inv.purchaseUnitPrice > 0
      ? Number(inv.purchaseUnitPrice)
      : units > 0
      ? totalCostBasis / units
      : 0;

  const buybackPrice =
    inv.currentUnitPrice !== undefined && inv.currentUnitPrice > 0
      ? Number(inv.currentUnitPrice)
      : inv.unitPrice !== undefined && inv.unitPrice > 0
      ? Number(inv.unitPrice)
      : units > 0
      ? Math.max(0, Number(inv.balance) || 0) / units
      : 0;

  const marketBuyPrice =
    inv.marketBuyPrice !== undefined && inv.marketBuyPrice > 0
      ? Number(inv.marketBuyPrice)
      : undefined;

  const hasExplicitBuyback =
    (inv.currentUnitPrice !== undefined && inv.currentUnitPrice > 0) ||
    (inv.unitPrice !== undefined && inv.unitPrice > 0);
  const currentValuation =
    isGold && rawUnits > 0 && hasExplicitBuyback
      ? rawUnits * buybackPrice
      : Math.max(0, Number(inv.balance) || 0);
  const unrealizedGainLoss = currentValuation - totalCostBasis;
  const unrealizedRoiPct = totalCostBasis > 0 ? (unrealizedGainLoss / totalCostBasis) * 100 : 0;

  const unitGainLoss = buybackPrice - avgBuyPrice;
  const unitGainLossPct = avgBuyPrice > 0 ? (unitGainLoss / avgBuyPrice) * 100 : 0;

  const spreadPerUnit =
    isGold && marketBuyPrice !== undefined && marketBuyPrice > 0 && buybackPrice > 0
      ? marketBuyPrice - buybackPrice
      : null;
  const spreadPct =
    spreadPerUnit !== null && marketBuyPrice && marketBuyPrice > 0
      ? (spreadPerUnit / marketBuyPrice) * 100
      : null;

  const gapToBreakEvenPerUnit = Math.max(0, avgBuyPrice - buybackPrice);
  const isBreakEvenReached = avgBuyPrice > 0 && buybackPrice >= avgBuyPrice;
  const needsBuybackSetup =
    isGold &&
    units > 0 &&
    marketBuyPrice === undefined &&
    avgBuyPrice > 0 &&
    Math.abs(buybackPrice - avgBuyPrice) < 0.01;

  return {
    isGold,
    units,
    unitName,
    avgBuyPrice,
    buybackPrice,
    marketBuyPrice,
    totalCostBasis,
    currentValuation,
    unrealizedGainLoss,
    unrealizedRoiPct,
    unitGainLoss,
    unitGainLossPct,
    spreadPerUnit,
    spreadPct,
    gapToBreakEvenPerUnit,
    isBreakEvenReached,
    needsBuybackSetup,
  };
}

export interface GoldAwareBuyUpdateResult {
  isGold: boolean;
  newQty: number;
  newInitialCapital: number;
  newAvgBuyPrice: number;
  effectiveValuationUnitPrice: number;
  nextMarketBuyPrice?: number;
  newBalance: number;
  shouldRecordValuationHistory: boolean;
}

/**
 * Pure accounting updater for initial purchase or DCA top-up of an investment asset.
 * For Gold:
 * - Average Buy Price (purchaseUnitPrice) is strictly weighted from Harga Beli (buyAmount / units).
 * - Valuation price (currentUnitPrice / unitPrice) uses explicit buybackUnitPrice if provided,
 *   or preserves the existing buyback price on DCA top-ups (NEVER overwritten by retail buy price).
 * - marketBuyPrice is updated to the latest buyUnitPrice.
 */
export function computeGoldAwareBuyUpdate(params: {
  existing?: InvestmentAsset | null;
  name: string;
  category: string;
  unitName?: string;
  buyAmount: number;
  addedQty: number;
  buyUnitPrice: number;
  buybackUnitPrice?: number;
}): GoldAwareBuyUpdateResult {
  const { existing, name, category, unitName, buyAmount, addedQty, buyUnitPrice, buybackUnitPrice } = params;
  const isGold = isGoldInvestmentAsset({
    category: existing?.category || category,
    name: existing?.name || name,
    unitName: unitName || existing?.unitName,
  });

  const safeBuyAmount = Math.max(0, Number(buyAmount) || 0);
  const safeAddedQty = Math.max(0, Number(addedQty) || 0);
  const safeBuyPrice = Math.max(0, Number(buyUnitPrice) || 0);
  const safeBuybackInput =
    buybackUnitPrice !== undefined && Number(buybackUnitPrice) > 0
      ? Number(buybackUnitPrice)
      : undefined;

  if (!existing) {
    const newQty = safeAddedQty > 0 ? safeAddedQty : 1;
    const newInitialCapital = safeBuyAmount;
    const newAvgBuyPrice = newQty > 0 ? newInitialCapital / newQty : safeBuyPrice;

    if (isGold) {
      const valuationPrice = safeBuybackInput ?? (safeBuyPrice > 0 ? safeBuyPrice : newAvgBuyPrice);
      return {
        isGold: true,
        newQty,
        newInitialCapital,
        newAvgBuyPrice,
        effectiveValuationUnitPrice: valuationPrice,
        nextMarketBuyPrice: safeBuyPrice > 0 ? safeBuyPrice : newAvgBuyPrice,
        newBalance: newQty * valuationPrice,
        shouldRecordValuationHistory: true,
      };
    }

    const valuationPrice = safeBuyPrice > 0 ? safeBuyPrice : newAvgBuyPrice;
    return {
      isGold: false,
      newQty,
      newInitialCapital,
      newAvgBuyPrice,
      effectiveValuationUnitPrice: valuationPrice,
      newBalance: safeBuyAmount,
      shouldRecordValuationHistory: true,
    };
  }

  const currentCap = existing.initialCapital !== undefined ? existing.initialCapital : existing.balance;
  const currentQty = existing.quantity ?? existing.units ?? 0;
  const isRebuyFromZero = currentQty <= 1e-6;
  const oldAvgBuy =
    !isRebuyFromZero && existing.purchaseUnitPrice
      ? existing.purchaseUnitPrice
      : currentQty > 0
      ? currentCap / currentQty
      : safeBuyPrice;
  const existingValuationPrice =
    existing.currentUnitPrice && existing.currentUnitPrice > 0
      ? existing.currentUnitPrice
      : existing.unitPrice && existing.unitPrice > 0
      ? existing.unitPrice
      : currentQty > 0
      ? existing.balance / currentQty
      : oldAvgBuy;

  const newQty = (isRebuyFromZero ? 0 : currentQty) + safeAddedQty;
  const newInitialCapital = (isRebuyFromZero ? 0 : currentCap) + safeBuyAmount;
  const newAvgBuyPrice = newQty > 0 ? newInitialCapital / newQty : oldAvgBuy;

  if (isGold) {
    // CRITICAL:
    // - On fresh re-buy from 0 units, never reuse a stale old buyback price; default to explicit buyback or new buy price.
    // - On DCA buy of existing gold (> 0 units), keep existing buyback price unless explicitly updated!
    const valuationPrice = isRebuyFromZero
      ? safeBuybackInput ?? (safeBuyPrice > 0 ? safeBuyPrice : existingValuationPrice)
      : safeBuybackInput !== undefined
      ? safeBuybackInput
      : existingValuationPrice > 0
      ? existingValuationPrice
      : safeBuyPrice;
    const buybackChanged =
      isRebuyFromZero ||
      (safeBuybackInput !== undefined && Math.abs(safeBuybackInput - existingValuationPrice) >= 0.01);
    return {
      isGold: true,
      newQty,
      newInitialCapital,
      newAvgBuyPrice,
      effectiveValuationUnitPrice: valuationPrice,
      nextMarketBuyPrice: safeBuyPrice > 0 ? safeBuyPrice : existing.marketBuyPrice,
      newBalance: newQty * valuationPrice,
      shouldRecordValuationHistory: buybackChanged,
    };
  }

  const valuationPrice = safeBuyPrice > 0 ? safeBuyPrice : existingValuationPrice;
  return {
    isGold: false,
    newQty,
    newInitialCapital,
    newAvgBuyPrice,
    effectiveValuationUnitPrice: valuationPrice,
    newBalance: newQty * valuationPrice,
    shouldRecordValuationHistory: true,
  };
}

/**
 * Single source of truth for an investment asset's effective market value:
 * - For Gold (dual-priced), always evaluates at buyback/exit price (units * currentUnitPrice).
 * - For all other assets, evaluates via getGoldPricingMetrics(asset).currentValuation with safe >= 0 guard.
 */
export function getInvestmentEffectiveMarketValue(asset: InvestmentAsset): number {
  if (!asset) return 0;
  return Math.max(0, getGoldPricingMetrics(asset).currentValuation);
}
