import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { Account, InvestmentAsset, Transaction } from '../types';
import {
  applyBatchInvestmentPriceUpdates,
  buildNetWorthHistorySeries,
  computeBatchPricePreview,
  deleteNetWorthSnapshot,
  NetWorthSnapshot,
  recordNetWorthSnapshot,
} from './portfolioValuationEngine';

const sampleInvestments: InvestmentAsset[] = [
  {
    id: 'inv-gold',
    name: 'Emas Antam 24K',
    category: 'Logam Mulia (Emas)',
    balance: 15000000,
    initialCapital: 14000000,
    dateAdded: '2026-06-01',
    quantity: 10,
    units: 10,
    unitName: 'Gram',
    purchaseUnitPrice: 1400000,
    currentUnitPrice: 1500000,
    unitPrice: 1500000,
    marketBuyPrice: 1620000,
  },
  {
    id: 'inv-bbca',
    name: 'Saham BBCA',
    category: 'Saham',
    balance: 20000000,
    initialCapital: 18500000,
    dateAdded: '2026-07-10',
    quantity: 2000,
    units: 2000,
    unitName: 'Lembar',
    purchaseUnitPrice: 9250,
    currentUnitPrice: 10000,
    unitPrice: 10000,
  },
  {
    id: 'inv-sold',
    name: 'Aset Terjual',
    category: 'Reksadana',
    balance: 0,
    quantity: 0,
    units: 0,
    dateAdded: '2026-01-01',
  },
];

describe('portfolioValuationEngine', () => {
  it('computes accurate batch price preview with gold buyback valuation and excludes sold assets', () => {
    const preview = computeBatchPricePreview(sampleInvestments, {
      'inv-gold': { unitPrice: 1580000, marketBuyPrice: 1700000 },
      'inv-bbca': { unitPrice: 10500 },
    });

    assert.equal(preview.rows.length, 2);
    assert.equal(preview.changedCount, 2);
    assert.equal(preview.totalOldValuation, 35000000);
    // Gold: 10 * 1,580,000 = 15,800,000; BBCA: 2000 * 10,500 = 21,000,000 -> total 36,800,000
    assert.equal(preview.totalNewValuation, 36800000);
    assert.equal(preview.totalDeltaValue, 1800000);
    assert.equal(preview.rows[0].isGold, true);
    assert.equal(preview.rows[0].newMarketBuyPrice, 1700000);
  });

  it('applies batch investment updates atomically and appends baseline + new price history entries', () => {
    const result = applyBatchInvestmentPriceUpdates(
      sampleInvestments,
      [
        { id: 'inv-gold', newUnitPrice: 1580000, newMarketBuyPrice: 1700000 },
        { id: 'inv-bbca', newUnitPrice: 10500 },
      ],
      { date: '2026-12-17', note: 'Evaluasi Mingguan' }
    );

    assert.equal(result.updatedCount, 2);
    assert.equal(result.totalDeltaValue, 1800000);

    const updatedGold = result.updatedInvestments.find((i) => i.id === 'inv-gold')!;
    assert.equal(updatedGold.balance, 15800000);
    assert.equal(updatedGold.currentUnitPrice, 1580000);
    assert.equal(updatedGold.marketBuyPrice, 1700000);
    assert.equal(updatedGold.priceHistory?.length, 2); // baseline 2026-06-01 + new 2026-12-17
    assert.equal(updatedGold.priceHistory?.[1].note, 'Evaluasi Mingguan');
    assert.equal(updatedGold.priceHistory?.[1].buyUnitPrice, 1700000);
  });

  it('records, deduplicates same-day snapshots, and deletes snapshots cleanly', () => {
    let snaps: NetWorthSnapshot[] = [];
    snaps = recordNetWorthSnapshot(snaps, {
      date: '2026-11-30',
      netWorth: 120000000,
      totalAssets: 150000000,
      totalDebts: 30000000,
      liquidCash: 50000000,
      investmentValue: 100000000,
      fixedAssetValue: 0,
      emergencyFundValue: 0,
      source: 'manual',
      note: 'Tutup bulan Nov',
    });
    snaps = recordNetWorthSnapshot(snaps, {
      date: '2026-11-30',
      netWorth: 122500000,
      totalAssets: 152500000,
      totalDebts: 30000000,
      liquidCash: 50000000,
      investmentValue: 102500000,
      fixedAssetValue: 0,
      emergencyFundValue: 0,
      source: 'batch_price_update',
      note: 'Update harga Nov',
    });

    assert.equal(snaps.length, 1);
    assert.equal(snaps[0].netWorth, 122500000);
    assert.equal(snaps[0].monthKey, '2026-11');

    const afterDelete = deleteNetWorthSnapshot(snaps, snaps[0].id);
    assert.equal(afterDelete.length, 0);
  });

  it('builds 6M and 12M net worth history series overlaying recorded snapshots and MoM deltas', () => {
    const accounts: Account[] = [
      {
        id: 'acc-1',
        name: 'BCA',
        type: 'bank',
        startingBalance: 20000000,
        currentBalance: 45000000,
      },
    ];
    const txs: Transaction[] = [
      {
        id: 't1',
        date: '2026-12-05',
        accountId: 'acc-1',
        type: 'income',
        category: 'Gaji Bulanan',
        description: 'Gaji Des',
        amount: 15000000,
      },
      {
        id: 't2',
        date: '2026-12-10',
        accountId: 'acc-1',
        type: 'expense',
        category: 'Makan & Minum',
        description: 'Belanja bulanan',
        amount: 5000000,
      },
    ];
    const snaps: NetWorthSnapshot[] = [
      {
        id: 'nws-2026-10-31',
        date: '2026-10-31',
        monthKey: '2026-10',
        netWorth: 85000000,
        totalAssets: 100000000,
        totalDebts: 15000000,
        liquidCash: 30000000,
        investmentValue: 70000000,
        fixedAssetValue: 0,
        emergencyFundValue: 0,
        source: 'manual',
      },
    ];

    const series6 = buildNetWorthHistorySeries({
      transactions: txs,
      accounts,
      currentAssets: 120000000,
      currentDebts: 15000000,
      snapshots: snaps,
      systemTodayStr: '2026-12-17',
      months: 6,
    });

    assert.equal(series6.points.length, 6);
    const dec = series6.points[5];
    const nov = series6.points[4];
    const oct = series6.points[3];
    assert.equal(dec.monthKey, '2026-12');
    assert.equal(dec.netWorth, 105000000);
    // Dec net cashflow = +10,000,000 -> Nov reconstructed netWorth = 95,000,000
    assert.equal(nov.netWorth, 95000000);
    assert.equal(dec.momDeltaAmount, 10000000);
    // Oct has a real snapshot of 85,000,000
    assert.equal(oct.hasRecordedSnapshot, true);
    assert.equal(oct.netWorth, 85000000);
    assert.equal(series6.recordedSnapshotMonths, 1);

    const series12 = buildNetWorthHistorySeries({
      transactions: txs,
      accounts,
      currentAssets: 120000000,
      currentDebts: 15000000,
      snapshots: snaps,
      systemTodayStr: '2026-12-17',
      months: 12,
    });
    assert.equal(series12.points.length, 12);
  });
});
