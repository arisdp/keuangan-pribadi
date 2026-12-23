import { filterSensitiveLogText } from '../utils/logger';
import { apiFetchJson, isDatabaseOrSystemError } from './httpCore';

export interface DebtInterestSavingsTipDebtInput {
  id: string;
  name: string;
  category: string;
  balance: number;
  effectiveApr: number;
  minPayment: number;
  monthlyInterestCost: number;
}

export interface DebtInterestSavingsTipRequest {
  debts: DebtInterestSavingsTipDebtInput[];
  currentStrategy: 'avalanche' | 'snowball';
  extraMonthly: number;
  simulationSummary: {
    baselineTotalInterest: number;
    baselineMonthsToPayoff: number;
    avalancheTotalInterest: number;
    avalancheInterestSaved: number;
    avalancheMonthsToPayoff: number;
    avalancheMonthsSaved: number;
    snowballTotalInterest: number;
    snowballInterestSaved: number;
    snowballMonthsToPayoff: number;
    snowballMonthsSaved: number;
  };
}

export interface DebtInterestSavingsTipResponse {
  targetDebtId: string;
  targetDebtName: string;
  targetDebtCategory: string;
  targetDebtBalance: number;
  targetDebtApr: number;
  targetDebtMonthlyInterest: number;
  headline: string;
  recommendedStrategy: 'avalanche' | 'snowball';
  rationale: string;
  impactSummary: string;
  estimatedInterestImpactText: string;
  actionSteps: string[];
  generatedAt: string;
}

export const fetchDebtInterestSavingsTip = async (
  payload: DebtInterestSavingsTipRequest
): Promise<DebtInterestSavingsTipResponse> => {
  const result = await apiFetchJson<DebtInterestSavingsTipResponse & { error?: string }>(
    '/api/debt-interest-savings-tip',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
    'Gagal memuat rekomendasi target utang dari Gemini.'
  );

  if (!result.ok || !result.data || !result.data.targetDebtId) {
    const serverMsg =
      typeof result.data?.error === 'string' &&
      result.data.error.trim() &&
      !isDatabaseOrSystemError(result.data.error)
        ? filterSensitiveLogText(result.data.error.trim())
        : null;
    const errorMessage =
      serverMsg ||
      result.error?.userMessage ||
      'Gagal memuat rekomendasi penghematan bunga dari layanan Gemini.';
    throw new Error(errorMessage);
  }

  return result.data;
};

export interface DebtRefinancingRateDebtInput {
  id: string;
  name: string;
  category: string;
  balance: number;
  effectiveApr: number;
  minPayment: number;
}

export interface DebtRefinancingRatesRequest {
  debts: DebtRefinancingRateDebtInput[];
  region?: string;
}

export interface DebtRefinancingBenchmark {
  bucket:
    | 'kpr'
    | 'credit-card'
    | 'paylater'
    | 'personal-loan'
    | 'vehicle-loan'
    | 'business-loan'
    | 'other';
  label: string;
  typicalRateLow: number;
  typicalRateHigh: number;
  suggestedRefiApr: number;
  typicalFeePct: number;
  productExample: string;
  notes: string;
}

export interface DebtRefinancingGroundingSource {
  title: string;
  uri: string;
}

export interface DebtRefinancingDebtRecommendation {
  debtId: string;
  suggestedMarketApr?: number;
  refinancingOption?: string;
  rationale?: string;
}

export interface DebtRefinancingRatesResponse {
  marketOverview: string;
  asOfDate: string;
  region: string;
  benchmarks: DebtRefinancingBenchmark[];
  debtRecommendations: DebtRefinancingDebtRecommendation[];
  groundingSources: DebtRefinancingGroundingSource[];
  searchQueries: string[];
  fetchedAt: string;
}

export const fetchDebtRefinancingRates = async (
  payload: DebtRefinancingRatesRequest
): Promise<DebtRefinancingRatesResponse> => {
  const result = await apiFetchJson<DebtRefinancingRatesResponse & { error?: string }>(
    '/api/debt-refinancing-rates',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
    'Gagal mengambil suku bunga pasar melalui Search Grounding.'
  );

  if (!result.ok || !result.data || !Array.isArray(result.data.benchmarks)) {
    const serverMsg =
      typeof result.data?.error === 'string' &&
      result.data.error.trim() &&
      !isDatabaseOrSystemError(result.data.error)
        ? filterSensitiveLogText(result.data.error.trim())
        : null;
    const errorMessage =
      serverMsg ||
      result.error?.userMessage ||
      'Gagal mengambil suku bunga pasar untuk kalkulator refinancing.';
    throw new Error(errorMessage);
  }

  return result.data;
};
