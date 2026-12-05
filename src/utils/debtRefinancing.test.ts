import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyDebtMarketBucket,
  evaluateDebtRefinancing,
  evaluatePortfolioRefinancing,
  extractJsonObjectFromGroundedText,
  MarketRateBenchmark,
} from './debtRefinancing';

describe('classifyDebtMarketBucket', () => {
  it('maps Indonesian debt categories and names to accurate lending buckets', () => {
    assert.equal(classifyDebtMarketBucket('KPR / Properti', 'KPR Rumah BSD'), 'kpr');
    assert.equal(classifyDebtMarketBucket('Kartu Kredit', 'BCA Visa Platinum'), 'credit-card');
    assert.equal(classifyDebtMarketBucket('PayLater / Fintech', 'SPayLater Cicilan'), 'paylater');
    assert.equal(classifyDebtMarketBucket('Kredit Kendaraan', 'KKB Mobil'), 'vehicle-loan');
    assert.equal(classifyDebtMarketBucket('Pinjaman Usaha', 'KUR Modal Kerja'), 'business-loan');
    assert.equal(classifyDebtMarketBucket('KTA', 'Pinjaman Pribadi Bank'), 'personal-loan');
  });
});

describe('evaluateDebtRefinancing', () => {
  it('flags a high-APR KPR as highly-eligible with positive net savings and break-even timeline', () => {
    const kprBenchmark: MarketRateBenchmark = {
      bucket: 'kpr',
      label: 'KPR / Take Over Properti',
      typicalRateLow: 5.5,
      typicalRateHigh: 7.5,
      suggestedRefiApr: 6.5,
      typicalFeePct: 1.5,
      productExample: 'KPR Take Over Fixed 3–5 Tahun',
      notes: 'Promo take over bank BUMN & swasta utama',
    };

    const result = evaluateDebtRefinancing({
      debt: {
        id: 'kpr-1',
        name: 'KPR Rumah Floating',
        category: 'KPR / Properti',
        balance: 300_000_000,
        interestRate: 12.0,
        minPayment: 4_300_000,
      },
      benchmark: kprBenchmark,
      repaymentMode: 'same-term',
    });

    assert.equal(result.eligibilityStatus, 'highly-eligible');
    assert.equal(result.rateSpreadPct, 5.5);
    assert.ok(result.grossInterestSavings > result.refinancingFeeAmount);
    assert.ok(result.netSavings > 0);
    assert.ok(result.monthlyCashflowSavings > 0);
    assert.ok(result.breakEvenMonths !== null && result.breakEvenMonths > 0);
  });

  it('marks debt as keep-current when refinancing fee outweighs interest savings', () => {
    const benchmark: MarketRateBenchmark = {
      bucket: 'personal-loan',
      label: 'KTA / Pinjaman Pribadi',
      typicalRateLow: 10,
      typicalRateHigh: 12,
      suggestedRefiApr: 11.2,
      typicalFeePct: 5.0,
      productExample: 'KTA Bank',
      notes: 'Biaya provisi tinggi',
    };

    const result = evaluateDebtRefinancing({
      debt: {
        id: 'kta-short',
        name: 'KTA Sisa 6 Bulan',
        category: 'KTA',
        balance: 10_000_000,
        interestRate: 12.0,
        minPayment: 1_750_000,
      },
      benchmark,
    });

    assert.equal(result.eligibilityStatus, 'keep-current');
    assert.ok(result.netSavings <= 0);
  });

  it('marks 0% APR or below-market debts as keep-current', () => {
    const benchmark: MarketRateBenchmark = {
      bucket: 'credit-card',
      label: 'Kartu Kredit',
      typicalRateLow: 12,
      typicalRateHigh: 18,
      suggestedRefiApr: 15,
      typicalFeePct: 0,
      productExample: 'Cicilan Balance Transfer',
      notes: 'Promo ubah cicilan',
    };

    const zeroApr = evaluateDebtRefinancing({
      debt: {
        id: 'cc-0',
        name: 'Cicilan 0% Laptop',
        category: 'Kartu Kredit',
        balance: 6_000_000,
        interestRate: 0,
        minPayment: 1_000_000,
      },
      benchmark,
    });
    assert.equal(zeroApr.eligibilityStatus, 'keep-current');
    assert.equal(zeroApr.netSavings, 0);
  });

  it('calculates faster payoff months in keep-payment mode', () => {
    const benchmark: MarketRateBenchmark = {
      bucket: 'paylater',
      label: 'PayLater / Pinjaman Digital',
      typicalRateLow: 10,
      typicalRateHigh: 14,
      suggestedRefiApr: 12,
      typicalFeePct: 1,
      productExample: 'KTA Konsolidasi Bunga Rendah',
      notes: 'Konsolidasi bunga fintech ke bank',
    };

    const result = evaluateDebtRefinancing({
      debt: {
        id: 'pl-1',
        name: 'SPinjam',
        category: 'PayLater / Fintech',
        balance: 20_000_000,
        interestRate: 30,
        minPayment: 1_200_000,
      },
      benchmark,
      repaymentMode: 'keep-payment',
    });

    assert.equal(result.eligibilityStatus, 'highly-eligible');
    assert.ok(result.monthsSaved > 0);
    assert.ok(result.netSavings > 0);
  });
});

describe('evaluatePortfolioRefinancing', () => {
  it('aggregates eligible count, total net savings, weighted APRs, and ranks top opportunity first', () => {
    const benchmarks: MarketRateBenchmark[] = [
      {
        bucket: 'kpr',
        label: 'KPR / Take Over Properti',
        typicalRateLow: 6,
        typicalRateHigh: 8,
        suggestedRefiApr: 7,
        typicalFeePct: 1.5,
        productExample: 'KPR Take Over',
        notes: 'Suku bunga take over promo',
      },
      {
        bucket: 'paylater',
        label: 'PayLater / Fintech',
        typicalRateLow: 10,
        typicalRateHigh: 14,
        suggestedRefiApr: 12,
        typicalFeePct: 1,
        productExample: 'KTA Konsolidasi',
        notes: 'Konsolidasi bunga lebih rendah',
      },
    ];

    const summary = evaluatePortfolioRefinancing({
      debts: [
        {
          id: 'd-kpr',
          name: 'KPR Floating',
          category: 'KPR / Properti',
          balance: 250_000_000,
          interestRate: 11.5,
          minPayment: 3_500_000,
        },
        {
          id: 'd-pl',
          name: 'Fintech 36%',
          category: 'PayLater / Fintech',
          balance: 15_000_000,
          interestRate: 36,
          minPayment: 1_000_000,
        },
        {
          id: 'd-paid',
          name: 'Utang Lunas',
          category: 'KTA',
          balance: 0,
          interestRate: 15,
          minPayment: 0,
        },
      ],
      benchmarks,
    });

    assert.equal(summary.totalActiveCount, 2);
    assert.equal(summary.highlyEligibleCount, 2);
    assert.ok(summary.totalPotentialNetSavings > 0);
    assert.ok(summary.weightedAvgCurrentApr > summary.weightedAvgMarketApr);
    assert.equal(summary.topOpportunity?.debtId, 'd-kpr');
  });

  it('preserves true 15-year KPR amortization schedule without artificial 0.5%/mo principal floor', () => {
    const kprBenchmark: MarketRateBenchmark = {
      bucket: 'kpr',
      label: 'KPR Take Over',
      typicalRateLow: 6.5,
      typicalRateHigh: 8.5,
      suggestedRefiApr: 7.5,
      typicalFeePct: 1.5,
      productExample: 'KPR Fixed Take Over',
      notes: 'Benchmark KPR',
    };
    // Rp 400M @ 11.5% APR, 15 yrs -> true annuity payment Rp 4,672,759/mo, 180 months, total interest ~Rp 441.1M
    const res = evaluateDebtRefinancing({
      debt: {
        id: 'kpr-15y',
        name: 'KPR 15 Tahun',
        category: 'KPR / Properti',
        balance: 400_000_000,
        interestRate: 11.5,
        minPayment: 4_672_759,
      },
      benchmark: kprBenchmark,
      repaymentMode: 'same-term',
    });
    assert.ok(res.estimatedRemainingMonths >= 178 && res.estimatedRemainingMonths <= 182);
    assert.ok(res.currentTotalInterest >= 435_000_000 && res.currentTotalInterest <= 448_000_000);
  });
});

describe('extractJsonObjectFromGroundedText', () => {
  it('parses fenced markdown JSON and prose-wrapped JSON cleanly', () => {
    const fenced = 'Berikut hasil riset pasar:\n```json\n{"marketOverview":"Stabil","benchmarks":[]}\n```';
    const parsedFenced = extractJsonObjectFromGroundedText<{ marketOverview: string }>(fenced);
    assert.equal(parsedFenced?.marketOverview, 'Stabil');

    const wrapped = 'Ringkasan: {"asOfDate":"Desember 2026","benchmarks":[]} selesai.';
    const parsedWrapped = extractJsonObjectFromGroundedText<{ asOfDate: string }>(wrapped);
    assert.equal(parsedWrapped?.asOfDate, 'Desember 2026');

    assert.equal(extractJsonObjectFromGroundedText('bukan json sama sekali'), null);
  });
});
