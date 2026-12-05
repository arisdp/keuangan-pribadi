export type RefinancingMarketBucket =
  | 'kpr'
  | 'credit-card'
  | 'paylater'
  | 'personal-loan'
  | 'vehicle-loan'
  | 'business-loan'
  | 'other';

export type RefinancingEligibilityStatus =
  | 'highly-eligible'
  | 'consider'
  | 'keep-current';

export type RefinancingRepaymentMode = 'same-term' | 'keep-payment';

export interface RefinancingDebtInput {
  id: string;
  name: string;
  category?: string;
  balance: number;
  interestRate: number;
  minPayment: number;
  tenorMonths?: number;
  isAccount?: boolean;
}

export interface MarketRateBenchmark {
  bucket: RefinancingMarketBucket;
  label: string;
  typicalRateLow: number;
  typicalRateHigh: number;
  suggestedRefiApr: number;
  typicalFeePct: number;
  productExample: string;
  notes: string;
}

export interface DebtRefinancingOptionOverride {
  targetApr?: number;
  feePct?: number;
  refinancingOption?: string;
  rationale?: string;
}

export interface DebtRefinancingAnalysisItem {
  debtId: string;
  debtName: string;
  category: string;
  bucket: RefinancingMarketBucket;
  bucketLabel: string;
  balance: number;
  currentApr: number;
  marketApr: number;
  marketRangeLow: number;
  marketRangeHigh: number;
  rateSpreadPct: number;
  estimatedRemainingMonths: number;
  refinancedMonths: number;
  monthsSaved: number;
  currentMonthlyPayment: number;
  refinancedMonthlyPayment: number;
  monthlyCashflowSavings: number;
  currentTotalInterest: number;
  refinancedTotalInterest: number;
  grossInterestSavings: number;
  refinancingFeePct: number;
  refinancingFeeAmount: number;
  netSavings: number;
  breakEvenMonths: number | null;
  eligibilityStatus: RefinancingEligibilityStatus;
  eligibilityLabel: string;
  eligibilityReason: string;
  productExample: string;
  refinancingOption: string;
  rationale: string;
  isCustomOverride: boolean;
}

export interface RefinancingPortfolioSummary {
  items: DebtRefinancingAnalysisItem[];
  totalActiveCount: number;
  highlyEligibleCount: number;
  considerCount: number;
  keepCurrentCount: number;
  eligibleOrConsiderCount: number;
  totalActiveBalance: number;
  totalEligibleBalance: number;
  totalPotentialGrossInterestSavings: number;
  totalPotentialRefiFees: number;
  totalPotentialNetSavings: number;
  totalMonthlyCashflowSavings: number;
  weightedAvgCurrentApr: number;
  weightedAvgMarketApr: number;
  topOpportunity: DebtRefinancingAnalysisItem | null;
}

export const MARKET_BUCKET_LABELS: Record<RefinancingMarketBucket, string> = {
  kpr: 'KPR / Take Over Properti',
  'credit-card': 'Kartu Kredit / Balance Transfer',
  paylater: 'PayLater / Pinjaman Digital',
  'personal-loan': 'KTA / Pinjaman Pribadi',
  'vehicle-loan': 'Kredit Kendaraan (KKB)',
  'business-loan': 'Pinjaman Usaha / KUR',
  other: 'Pinjaman Lainnya',
};

export const DEFAULT_REFI_FEE_PCT_BY_BUCKET: Record<RefinancingMarketBucket, number> = {
  kpr: 1.5,
  'credit-card': 0,
  paylater: 0.5,
  'personal-loan': 1.0,
  'vehicle-loan': 1.0,
  'business-loan': 1.0,
  other: 1.0,
};

/**
 * Classifies a debt into a standardized Indonesian lending product bucket
 * for grounded market rate lookup.
 */
export function classifyDebtMarketBucket(
  category?: string,
  name?: string
): RefinancingMarketBucket {
  const combined = `${category || ''} ${name || ''}`.toLowerCase();

  if (
    /\b(kpr|properti|rumah|apartemen|mortgage|take\s*over\s*rumah)\b/.test(combined)
  ) {
    return 'kpr';
  }
  if (/\b(kartu\s*kredit|credit\s*card|\bcc\b|visa|mastercard|jcb)\b/.test(combined)) {
    return 'credit-card';
  }
  if (
    /\b(paylater|spaylater|spinjam|kredivo|akulaku|gopay\s*later|fintech|pinjol|indodana|atome|dana\s*cicil)\b/.test(
      combined
    )
  ) {
    return 'paylater';
  }
  if (/\b(kendaraan|mobil|motor|kkb|kpm|leasing|otomotif|bpkb)\b/.test(combined)) {
    return 'vehicle-loan';
  }
  if (/\b(usaha|bisnis|kur|modal\s*kerja|umkm|produktif)\b/.test(combined)) {
    return 'business-loan';
  }
  if (/\b(kta|pribadi|personal|konsumtif|multiguna|pinjaman|cicilan)\b/.test(combined)) {
    return 'personal-loan';
  }
  return 'other';
}

interface AmortizationScheduleSummary {
  months: number;
  monthlyPayment: number;
  totalInterest: number;
  cumulativeInterestByMonth: number[];
}

function computeAnnuityPayment(principal: number, monthlyRate: number, months: number): number {
  const safePrincipal = Math.max(0, principal);
  const safeMonths = Math.max(1, Math.round(months));
  if (safePrincipal <= 0) return 0;
  if (monthlyRate <= 0) return safePrincipal / safeMonths;
  const factor = Math.pow(1 + monthlyRate, safeMonths);
  return (safePrincipal * monthlyRate * factor) / (factor - 1);
}

/**
 * Simulates a single debt's amortization schedule month-by-month (up to 480 months).
 */
export function simulateSingleDebtAmortization(params: {
  balance: number;
  annualRatePct: number;
  monthlyPayment: number;
  maxMonths?: number;
}): AmortizationScheduleSummary {
  const balanceStart = Math.max(0, Number(params.balance) || 0);
  const annualRate = Math.max(0, Number(params.annualRatePct) || 0);
  const monthlyRate = annualRate / 100 / 12;
  const maxMonths = Math.max(1, Math.min(480, params.maxMonths ?? 480));

  if (balanceStart <= 0) {
    return {
      months: 0,
      monthlyPayment: 0,
      totalInterest: 0,
      cumulativeInterestByMonth: [],
    };
  }

  // Only override payment when it fails to cover first-month interest (negative amortization guard);
  // never force a 0.5%/mo principal floor that distorts legitimate 15–20 year KPR amortization schedules.
  const firstMonthInterest = balanceStart * monthlyRate;
  const rawPayment = Number(params.monthlyPayment) || 0;
  const fallbackMinPayment = firstMonthInterest + Math.max(10000, balanceStart * 0.001);
  const effectivePayment =
    rawPayment > firstMonthInterest && rawPayment > 0 ? rawPayment : fallbackMinPayment;

  let remaining = balanceStart;
  let month = 0;
  let totalInterest = 0;
  const cumulativeInterestByMonth: number[] = [];

  while (remaining > 0.5 && month < maxMonths) {
    month += 1;
    const interest = remaining * monthlyRate;
    const principalPaid = Math.min(remaining, Math.max(1, effectivePayment - interest));
    remaining = Math.max(0, remaining - principalPaid);
    totalInterest += interest;
    cumulativeInterestByMonth.push(totalInterest);
  }

  return {
    months: month,
    monthlyPayment: Math.round(effectivePayment),
    totalInterest: Math.round(totalInterest),
    cumulativeInterestByMonth,
  };
}

/**
 * Evaluates refinancing eligibility, net savings, monthly cashflow reduction,
 * and break-even horizon for a single liability against a grounded market benchmark.
 */
export function evaluateDebtRefinancing(params: {
  debt: RefinancingDebtInput;
  benchmark: MarketRateBenchmark;
  repaymentMode?: RefinancingRepaymentMode;
  globalFeeOverridePct?: number | null;
  debtOverride?: DebtRefinancingOptionOverride;
}): DebtRefinancingAnalysisItem {
  const { debt, benchmark } = params;
  const repaymentMode: RefinancingRepaymentMode = params.repaymentMode || 'same-term';
  const bucket = benchmark.bucket || classifyDebtMarketBucket(debt.category, debt.name);
  const bucketLabel = benchmark.label || MARKET_BUCKET_LABELS[bucket];

  const balance = Math.max(0, Math.round(Number(debt.balance) || 0));
  const currentApr = Math.max(0, Number((Number(debt.interestRate) || 0).toFixed(2)));

  const hasCustomApr =
    typeof params.debtOverride?.targetApr === 'number' &&
    Number.isFinite(params.debtOverride.targetApr);
  const marketApr = Math.max(
    0,
    Math.min(
      100,
      Number(
        (hasCustomApr
          ? params.debtOverride!.targetApr!
          : benchmark.suggestedRefiApr
        ).toFixed(2)
      )
    )
  );

  const marketRangeLow = Math.max(0, Number((benchmark.typicalRateLow ?? marketApr).toFixed(2)));
  const marketRangeHigh = Math.max(
    marketRangeLow,
    Number((benchmark.typicalRateHigh ?? marketApr).toFixed(2))
  );

  const rateSpreadPct = Number((currentApr - marketApr).toFixed(2));

  // Estimate current schedule
  const currentMonthlyRate = currentApr / 100 / 12;
  const fallbackPaymentFromTenor =
    debt.tenorMonths && debt.tenorMonths > 0
      ? computeAnnuityPayment(balance, currentMonthlyRate, debt.tenorMonths)
      : 0;
  const baseMonthlyPayment =
    debt.minPayment > 0
      ? debt.minPayment
      : fallbackPaymentFromTenor > 0
      ? fallbackPaymentFromTenor
      : computeAnnuityPayment(balance, currentMonthlyRate, 24);

  const currentSchedule = simulateSingleDebtAmortization({
    balance,
    annualRatePct: currentApr,
    monthlyPayment: baseMonthlyPayment,
  });

  const targetMonths = Math.max(1, currentSchedule.months);
  const newMonthlyRate = marketApr / 100 / 12;

  const refiPaymentInput =
    repaymentMode === 'keep-payment'
      ? currentSchedule.monthlyPayment
      : computeAnnuityPayment(balance, newMonthlyRate, targetMonths);

  const refiSchedule = simulateSingleDebtAmortization({
    balance,
    annualRatePct: marketApr,
    monthlyPayment: refiPaymentInput,
  });

  const resolvedFeePct =
    typeof params.debtOverride?.feePct === 'number' && Number.isFinite(params.debtOverride.feePct)
      ? Math.max(0, Math.min(20, params.debtOverride.feePct))
      : typeof params.globalFeeOverridePct === 'number' &&
        Number.isFinite(params.globalFeeOverridePct)
      ? Math.max(0, Math.min(20, params.globalFeeOverridePct))
      : Math.max(
          0,
          Math.min(
            20,
            Number(
              (benchmark.typicalFeePct ?? DEFAULT_REFI_FEE_PCT_BY_BUCKET[bucket]).toFixed(2)
            )
          )
        );

  const refinancingFeeAmount = Math.round(balance * (resolvedFeePct / 100));
  const grossInterestSavings = Math.max(
    0,
    currentSchedule.totalInterest - refiSchedule.totalInterest
  );
  const netSavings = grossInterestSavings - refinancingFeeAmount;
  const monthlyCashflowSavings =
    repaymentMode === 'same-term'
      ? Math.max(0, currentSchedule.monthlyPayment - refiSchedule.monthlyPayment)
      : 0;
  const monthsSaved = Math.max(0, currentSchedule.months - refiSchedule.months);

  // Calculate exact break-even month where cumulative interest savings recoups refinancing fee
  let breakEvenMonths: number | null = null;
  if (grossInterestSavings > 0 && netSavings > 0) {
    if (refinancingFeeAmount <= 0) {
      breakEvenMonths = 1;
    } else {
      const totalHorizon = Math.max(currentSchedule.months, refiSchedule.months);
      for (let m = 1; m <= totalHorizon; m += 1) {
        const cumBase =
          currentSchedule.cumulativeInterestByMonth[
            Math.min(m - 1, currentSchedule.cumulativeInterestByMonth.length - 1)
          ] ?? currentSchedule.totalInterest;
        const cumRefi =
          refiSchedule.cumulativeInterestByMonth[
            Math.min(m - 1, refiSchedule.cumulativeInterestByMonth.length - 1)
          ] ?? refiSchedule.totalInterest;
        if (cumBase - cumRefi >= refinancingFeeAmount) {
          breakEvenMonths = m;
          break;
        }
      }
    }
  }

  let eligibilityStatus: RefinancingEligibilityStatus = 'keep-current';
  let eligibilityLabel = 'Pertahankan Saat Ini';
  let eligibilityReason = '';

  if (currentApr <= 0) {
    eligibilityStatus = 'keep-current';
    eligibilityLabel = 'Sudah Bebas Bunga';
    eligibilityReason = 'Kewajiban ini berbunga 0%, tidak perlu refinancing.';
  } else if (rateSpreadPct <= 0.1) {
    eligibilityStatus = 'keep-current';
    eligibilityLabel = 'Bunga Kompetitif';
    eligibilityReason = `APR saat ini (${currentApr.toFixed(1)}%) sudah setara atau lebih rendah dari patokan pasar (${marketApr.toFixed(1)}%).`;
  } else if (netSavings <= 0) {
    eligibilityStatus = 'keep-current';
    eligibilityLabel = 'Biaya Melebihi Hemat';
    eligibilityReason = `Selisih bunga ${rateSpreadPct.toFixed(1)}% belum cukup menutup estimasi biaya refinancing (${resolvedFeePct.toFixed(1)}%) pada sisa tenor ${currentSchedule.months} bulan.`;
  } else if (
    rateSpreadPct >= 2.0 &&
    netSavings >= 250000 &&
    (breakEvenMonths === null || breakEvenMonths <= Math.max(18, Math.ceil(currentSchedule.months * 0.6)))
  ) {
    eligibilityStatus = 'highly-eligible';
    eligibilityLabel = 'Sangat Layak';
    eligibilityReason = `Selisih bunga ${rateSpreadPct.toFixed(1)}% lebih tinggi dari pasar dengan potensi penghematan bersih signifikan${breakEvenMonths ? ` (balik modal dalam ${breakEvenMonths} bln)` : ''}.`;
  } else if (rateSpreadPct >= 0.75 && netSavings > 0) {
    eligibilityStatus = 'consider';
    eligibilityLabel = 'Layak Dipertimbangkan';
    eligibilityReason = `Bunga lebih tinggi ${rateSpreadPct.toFixed(1)}% dari pasar dan masih menghasilkan penghematan bersih positif setelah biaya take-over/admin.`;
  } else {
    eligibilityStatus = 'keep-current';
    eligibilityLabel = 'Selisih Tipis';
    eligibilityReason = `Selisih bunga hanya ${rateSpreadPct.toFixed(1)}%; manfaat refinancing relatif kecil dibanding upaya administrasi.`;
  }

  return {
    debtId: debt.id,
    debtName: debt.name,
    category: debt.category || 'Pinjaman',
    bucket,
    bucketLabel,
    balance,
    currentApr,
    marketApr,
    marketRangeLow,
    marketRangeHigh,
    rateSpreadPct,
    estimatedRemainingMonths: currentSchedule.months,
    refinancedMonths: refiSchedule.months,
    monthsSaved,
    currentMonthlyPayment: currentSchedule.monthlyPayment,
    refinancedMonthlyPayment: refiSchedule.monthlyPayment,
    monthlyCashflowSavings,
    currentTotalInterest: currentSchedule.totalInterest,
    refinancedTotalInterest: refiSchedule.totalInterest,
    grossInterestSavings,
    refinancingFeePct: resolvedFeePct,
    refinancingFeeAmount,
    netSavings,
    breakEvenMonths,
    eligibilityStatus,
    eligibilityLabel,
    eligibilityReason,
    productExample: benchmark.productExample || bucketLabel,
    refinancingOption:
      params.debtOverride?.refinancingOption ||
      benchmark.productExample ||
      `Refinancing / Take-Over ${bucketLabel}`,
    rationale: params.debtOverride?.rationale || benchmark.notes || eligibilityReason,
    isCustomOverride: hasCustomApr,
  };
}

/**
 * Evaluates the full portfolio of active debts against search-grounded market benchmarks.
 */
export function evaluatePortfolioRefinancing(params: {
  debts: RefinancingDebtInput[];
  benchmarks: MarketRateBenchmark[];
  debtRecommendations?: Array<{
    debtId: string;
    suggestedMarketApr?: number;
    refinancingOption?: string;
    rationale?: string;
  }>;
  repaymentMode?: RefinancingRepaymentMode;
  globalFeeOverridePct?: number | null;
  customTargetAprByDebtId?: Record<string, number>;
}): RefinancingPortfolioSummary {
  const activeDebts = params.debts.filter((d) => Number(d.balance) > 0);
  const benchmarkByBucket = new Map<RefinancingMarketBucket, MarketRateBenchmark>();
  for (const b of params.benchmarks) {
    benchmarkByBucket.set(b.bucket, b);
  }
  const recByDebtId = new Map<
    string,
    { suggestedMarketApr?: number; refinancingOption?: string; rationale?: string }
  >();
  for (const r of params.debtRecommendations || []) {
    if (r && r.debtId) {
      recByDebtId.set(r.debtId, r);
    }
  }

  const items: DebtRefinancingAnalysisItem[] = activeDebts.map((debt) => {
    const bucket = classifyDebtMarketBucket(debt.category, debt.name);
    const rec = recByDebtId.get(debt.id);
    const matchedBenchmark = benchmarkByBucket.get(bucket) || {
        bucket,
        label: MARKET_BUCKET_LABELS[bucket],
        typicalRateLow: debt.interestRate,
        typicalRateHigh: debt.interestRate,
        suggestedRefiApr: debt.interestRate,
        typicalFeePct: DEFAULT_REFI_FEE_PCT_BY_BUCKET[bucket],
        productExample: MARKET_BUCKET_LABELS[bucket],
        notes: '',
      };

    const customApr = params.customTargetAprByDebtId?.[debt.id];
    const effectiveBenchmark: MarketRateBenchmark =
      typeof rec?.suggestedMarketApr === 'number' &&
      Number.isFinite(rec.suggestedMarketApr) &&
      rec.suggestedMarketApr >= 0
        ? {
            ...matchedBenchmark,
            suggestedRefiApr: rec.suggestedMarketApr,
          }
        : matchedBenchmark;

    return evaluateDebtRefinancing({
      debt,
      benchmark: effectiveBenchmark,
      repaymentMode: params.repaymentMode,
      globalFeeOverridePct: params.globalFeeOverridePct,
      debtOverride: {
        targetApr: typeof customApr === 'number' && Number.isFinite(customApr) ? customApr : undefined,
        refinancingOption: rec?.refinancingOption,
        rationale: rec?.rationale,
      },
    });
  });

  // Sort: highly-eligible first, then consider, then keep-current; within each, highest netSavings first
  const statusRank: Record<RefinancingEligibilityStatus, number> = {
    'highly-eligible': 0,
    consider: 1,
    'keep-current': 2,
  };
  items.sort(
    (a, b) =>
      statusRank[a.eligibilityStatus] - statusRank[b.eligibilityStatus] ||
      b.netSavings - a.netSavings ||
      b.rateSpreadPct - a.rateSpreadPct
  );

  const highlyEligibleCount = items.filter((i) => i.eligibilityStatus === 'highly-eligible').length;
  const considerCount = items.filter((i) => i.eligibilityStatus === 'consider').length;
  const keepCurrentCount = items.filter((i) => i.eligibilityStatus === 'keep-current').length;

  const beneficialItems = items.filter(
    (i) => i.eligibilityStatus !== 'keep-current' && i.netSavings > 0
  );

  const totalActiveBalance = items.reduce((sum, i) => sum + i.balance, 0);
  const totalEligibleBalance = beneficialItems.reduce((sum, i) => sum + i.balance, 0);
  const totalPotentialGrossInterestSavings = beneficialItems.reduce(
    (sum, i) => sum + i.grossInterestSavings,
    0
  );
  const totalPotentialRefiFees = beneficialItems.reduce(
    (sum, i) => sum + i.refinancingFeeAmount,
    0
  );
  const totalPotentialNetSavings = beneficialItems.reduce((sum, i) => sum + i.netSavings, 0);
  const totalMonthlyCashflowSavings = beneficialItems.reduce(
    (sum, i) => sum + i.monthlyCashflowSavings,
    0
  );

  const weightedAvgCurrentApr =
    totalActiveBalance > 0
      ? Number(
          (
            items.reduce((sum, i) => sum + i.currentApr * i.balance, 0) / totalActiveBalance
          ).toFixed(2)
        )
      : 0;
  const weightedAvgMarketApr =
    totalActiveBalance > 0
      ? Number(
          (
            items.reduce((sum, i) => {
              const targetApr =
                i.eligibilityStatus !== 'keep-current' ? i.marketApr : i.currentApr;
              return sum + targetApr * i.balance;
            }, 0) / totalActiveBalance
          ).toFixed(2)
        )
      : 0;

  return {
    items,
    totalActiveCount: items.length,
    highlyEligibleCount,
    considerCount,
    keepCurrentCount,
    eligibleOrConsiderCount: highlyEligibleCount + considerCount,
    totalActiveBalance,
    totalEligibleBalance,
    totalPotentialGrossInterestSavings,
    totalPotentialRefiFees,
    totalPotentialNetSavings,
    totalMonthlyCashflowSavings,
    weightedAvgCurrentApr,
    weightedAvgMarketApr,
    topOpportunity: beneficialItems[0] || null,
  };
}

/**
 * Robustly extracts a JSON object from a grounded Gemini text response
 * (which may include markdown code fences or leading/trailing prose).
 */
export function extractJsonObjectFromGroundedText<T = Record<string, unknown>>(
  rawText: string
): T | null {
  const trimmed = (rawText || '').trim();
  if (!trimmed) return null;

  // 1. Direct parse attempt
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') return parsed as T;
  } catch {
    // Fall through
  }

  // 2. Markdown ```json ... ``` fenced block
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch && fencedMatch[1]) {
    try {
      const parsed = JSON.parse(fencedMatch[1].trim());
      if (parsed && typeof parsed === 'object') return parsed as T;
    } catch {
      // Fall through
    }
  }

  // 3. First balanced outer { ... } substring
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(trimmed.slice(firstBrace, lastBrace + 1));
      if (parsed && typeof parsed === 'object') return parsed as T;
    } catch {
      return null;
    }
  }

  return null;
}
