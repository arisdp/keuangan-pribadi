import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGoldAwareBuyUpdate,
  getGoldPricingMetrics,
  getInvestmentEffectiveMarketValue,
  isGoldInvestmentAsset,
} from './goldPricing';
import { buildJournalLedger, calculateCoaLedgerBalances, areJournalLinesBalanced } from './accountingLedger';
import { DEFAULT_COA_LIST } from '../coaUtils';
import { Account, InvestmentAsset, Transaction } from '../types';

test('isGoldInvestmentAsset detects gold categories and names accurately without false positives', () => {
  assert.equal(isGoldInvestmentAsset({ category: 'Logam Mulia (Emas)', name: 'Antam 10g' }), true);
  assert.equal(isGoldInvestmentAsset({ category: 'Lainnya', name: 'Emas Pegadaian Digital' }), true);
  assert.equal(isGoldInvestmentAsset({ category: 'Lainnya', name: 'UBS Gold 5g' }), true);
  assert.equal(isGoldInvestmentAsset({ category: 'Saham', name: 'BBCA' }), false);
  assert.equal(isGoldInvestmentAsset({ category: 'Reksadana', name: 'Sucorinvest Money Market' }), false);
});

test('Gold dual pricing: initial purchase uses Harga Beli for Avg Price and Harga Jual (Buyback) for valuation & gain/loss', () => {
  const initUpdate = computeGoldAwareBuyUpdate({
    existing: null,
    name: 'Emas Antam 24K',
    category: 'Logam Mulia (Emas)',
    unitName: 'Gram',
    buyAmount: 7_500_000, // 5g x Rp 1.500.000 (Harga Beli)
    addedQty: 5,
    buyUnitPrice: 1_500_000,
    buybackUnitPrice: 1_380_000, // Harga Jual / Buyback hari itu
  });

  assert.equal(initUpdate.isGold, true);
  assert.equal(initUpdate.newQty, 5);
  assert.equal(initUpdate.newInitialCapital, 7_500_000);
  assert.equal(initUpdate.newAvgBuyPrice, 1_500_000); // Harga Beli Rata-Rata dari Harga Beli
  assert.equal(initUpdate.nextMarketBuyPrice, 1_500_000);
  assert.equal(initUpdate.effectiveValuationUnitPrice, 1_380_000); // Valuasi pakai Harga Jual (Buyback)
  assert.equal(initUpdate.newBalance, 6_900_000);

  const goldAsset: InvestmentAsset = {
    id: 'inv-gold-1',
    name: 'Emas Antam 24K',
    category: 'Logam Mulia (Emas)',
    dateAdded: '2026-01-15',
    quantity: initUpdate.newQty,
    units: initUpdate.newQty,
    unitName: 'Gram',
    initialCapital: initUpdate.newInitialCapital,
    purchaseUnitPrice: initUpdate.newAvgBuyPrice,
    currentUnitPrice: initUpdate.effectiveValuationUnitPrice,
    unitPrice: initUpdate.effectiveValuationUnitPrice,
    marketBuyPrice: initUpdate.nextMarketBuyPrice,
    balance: initUpdate.newBalance,
  };

  const metrics = getGoldPricingMetrics(goldAsset);
  assert.equal(metrics.avgBuyPrice, 1_500_000);
  assert.equal(metrics.buybackPrice, 1_380_000);
  assert.equal(metrics.marketBuyPrice, 1_500_000);
  assert.equal(metrics.unrealizedGainLoss, -600_000);
  assert.equal(Number(metrics.unrealizedRoiPct.toFixed(2)), -8.0);
  assert.equal(metrics.spreadPerUnit, 120_000);
  assert.equal(Number((metrics.spreadPct ?? 0).toFixed(2)), 8.0);
  assert.equal(metrics.isBreakEvenReached, false);
  assert.equal(metrics.gapToBreakEvenPerUnit, 120_000);
});

test('Gold DCA Top-Up calculates weighted Avg Buy Price from Harga Beli and NEVER overwrites Buyback price', () => {
  const existingGold: InvestmentAsset = {
    id: 'inv-gold-1',
    name: 'Emas Antam 24K',
    category: 'Logam Mulia (Emas)',
    dateAdded: '2026-01-15',
    quantity: 5,
    units: 5,
    unitName: 'Gram',
    initialCapital: 7_500_000,
    purchaseUnitPrice: 1_500_000,
    currentUnitPrice: 1_380_000, // Buyback existing
    unitPrice: 1_380_000,
    marketBuyPrice: 1_500_000,
    balance: 6_900_000,
  };

  // Top up 5g @ Harga Beli 1.600.000 WITHOUT overriding buyback
  const dcaWithoutBuyback = computeGoldAwareBuyUpdate({
    existing: existingGold,
    name: existingGold.name,
    category: existingGold.category,
    unitName: 'Gram',
    buyAmount: 8_000_000,
    addedQty: 5,
    buyUnitPrice: 1_600_000,
  });

  assert.equal(dcaWithoutBuyback.newQty, 10);
  assert.equal(dcaWithoutBuyback.newInitialCapital, 15_500_000);
  assert.equal(dcaWithoutBuyback.newAvgBuyPrice, 1_550_000); // (7.5M + 8.0M) / 10
  assert.equal(dcaWithoutBuyback.nextMarketBuyPrice, 1_600_000);
  assert.equal(dcaWithoutBuyback.effectiveValuationUnitPrice, 1_380_000); // Preserved buyback!
  assert.equal(dcaWithoutBuyback.newBalance, 13_800_000);
  assert.equal(dcaWithoutBuyback.shouldRecordValuationHistory, false);

  // Top up 5g @ Harga Beli 1.600.000 WITH updated buyback 1.480.000
  const dcaWithBuyback = computeGoldAwareBuyUpdate({
    existing: existingGold,
    name: existingGold.name,
    category: existingGold.category,
    unitName: 'Gram',
    buyAmount: 8_000_000,
    addedQty: 5,
    buyUnitPrice: 1_600_000,
    buybackUnitPrice: 1_480_000,
  });

  assert.equal(dcaWithBuyback.newAvgBuyPrice, 1_550_000);
  assert.equal(dcaWithBuyback.effectiveValuationUnitPrice, 1_480_000);
  assert.equal(dcaWithBuyback.newBalance, 14_800_000);
  assert.equal(dcaWithBuyback.shouldRecordValuationHistory, true);

  // Later: Buyback rises to 1.720.000 -> Certain profit above Avg Buy Price (1.550.000)
  const appreciatedGold: InvestmentAsset = {
    ...existingGold,
    quantity: 10,
    units: 10,
    initialCapital: 15_500_000,
    purchaseUnitPrice: 1_550_000,
    currentUnitPrice: 1_720_000,
    unitPrice: 1_720_000,
    marketBuyPrice: 1_850_000,
    balance: 17_200_000,
  };
  const profitMetrics = getGoldPricingMetrics(appreciatedGold);
  assert.equal(profitMetrics.isBreakEvenReached, true);
  assert.equal(profitMetrics.gapToBreakEvenPerUnit, 0);
  assert.equal(profitMetrics.unrealizedGainLoss, 1_700_000);
  assert.equal(Number(profitMetrics.unrealizedRoiPct.toFixed(2)), 10.97);
  assert.equal(profitMetrics.spreadPerUnit, 130_000);
});

test('Gold Buyback valuation reconciles cleanly with double-entry COA 1500 / 1580 / 3300 OCI', () => {
  const bank: Account = {
    id: 'acc-bank',
    name: 'Bank BCA',
    type: 'bank',
    startingBalance: 20_000_000,
    currentBalance: 12_500_000,
    coaCode: '1200',
  };
  const gold: InvestmentAsset = {
    id: 'inv-gold-1',
    name: 'Emas Antam 24K',
    category: 'Logam Mulia (Emas)',
    dateAdded: '2026-02-01',
    quantity: 5,
    units: 5,
    unitName: 'Gram',
    initialCapital: 7_500_000, // 5g x 1.500.000 (Harga Beli)
    purchaseUnitPrice: 1_500_000,
    currentUnitPrice: 1_380_000, // Harga Jual / Buyback
    unitPrice: 1_380_000,
    marketBuyPrice: 1_500_000,
    balance: 6_900_000, // 5g x 1.380.000
  };
  const buyTx: Transaction = {
    id: 'tx-gold-buy',
    date: '2026-02-01',
    accountId: 'acc-bank',
    type: 'investment',
    category: 'Logam Mulia (Emas)',
    description: 'Beli Emas Antam 5g',
    amount: 7_500_000,
    linkedInvestmentId: 'inv-gold-1',
    linkedInvestmentAction: 'buy',
    unitPrice: 1_500_000,
    units: 5,
    unitName: 'Gram',
  };

  const ledger = buildJournalLedger([buyTx], [bank], DEFAULT_COA_LIST, [], undefined, [gold]);
  assert.equal(areJournalLinesBalanced(ledger.lines), true);

  const balances = calculateCoaLedgerBalances(ledger.lines, DEFAULT_COA_LIST);
  const coa1500 = balances.find((b) => b.coaCode === '1500')?.balance ?? 0;
  const coa1580 = balances.find((b) => b.coaCode === '1580')?.balance ?? 0;
  const coa3300 = balances.find((b) => b.coaCode === '3300')?.balance ?? 0;

  assert.equal(coa1500, 7_500_000); // Cost basis at Harga Beli
  assert.equal(coa1580, -600_000); // Buyback spread MTM adjustment
  assert.equal(coa1500 + coa1580, 6_900_000); // Net Balance Sheet value = Buyback NRV!
  assert.equal(coa3300, -600_000); // Unrealized OCI reserve (does NOT pollute 4xxx/5xxx P&L)
});

test('Re-buying a sold-out gold asset resets stale buyback price & getInvestmentEffectiveMarketValue uses buyback', () => {
  const soldOutGold: InvestmentAsset = {
    id: 'inv-gold-old',
    name: 'Emas Antam',
    category: 'Logam Mulia (Emas)',
    dateAdded: '2025-01-10',
    quantity: 0,
    units: 0,
    unitName: 'Gram',
    initialCapital: 0,
    purchaseUnitPrice: 1_500_000,
    currentUnitPrice: 1_380_000, // Stale old buyback from 2025
    unitPrice: 1_380_000,
    balance: 0,
  };

  const rebuy = computeGoldAwareBuyUpdate({
    existing: soldOutGold,
    name: soldOutGold.name,
    category: soldOutGold.category,
    unitName: 'Gram',
    buyAmount: 10_000_000,
    addedQty: 5,
    buyUnitPrice: 2_000_000,
  });

  assert.equal(rebuy.newQty, 5);
  assert.equal(rebuy.newAvgBuyPrice, 2_000_000);
  assert.equal(rebuy.effectiveValuationUnitPrice, 2_000_000);
  assert.equal(rebuy.newBalance, 10_000_000);
  assert.equal(rebuy.shouldRecordValuationHistory, true);

  const liveGold: InvestmentAsset = {
    ...soldOutGold,
    quantity: 5,
    units: 5,
    initialCapital: 10_000_000,
    purchaseUnitPrice: 2_000_000,
    currentUnitPrice: 1_880_000,
    unitPrice: 1_880_000,
    marketBuyPrice: 2_000_000,
    balance: 10_000_000,
  };
  assert.equal(getInvestmentEffectiveMarketValue(liveGold), 9_400_000);
});
