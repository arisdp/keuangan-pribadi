import {
  AdminFeeMode,
  DEFAULT_LOAN_PROVIDER_PRESETS_DATA,
  LoanProviderTenorRuleEntry,
  SerializableLoanProviderPreset,
} from './masterReferenceCatalog';

export type { AdminFeeMode, LoanProviderTenorRuleEntry, SerializableLoanProviderPreset };

export type LoanProviderPresetId =
  | 'spinjam'
  | 'spaylater'
  | 'gopay-pinjam'
  | 'kredivo'
  | 'kta-bank'
  | 'custom'
  | (string & {});

export interface LoanProviderTenorRule {
  monthlyFlatRatePct: number;
  adminFeePct: number;
  adminFeeMode: AdminFeeMode;
}

export interface LoanProviderPreset {
  id: LoanProviderPresetId;
  label: string;
  shortLabel: string;
  defaultName: string;
  defaultCategory: string;
  defaultPurpose: 'productive' | 'consumptive';
  tenors: number[];
  defaultTenor: number;
  ruleSummary: string;
  tenorRules: LoanProviderTenorRuleEntry[];
  getRuleForTenor: (tenorMonths: number) => LoanProviderTenorRule;
}

export interface LoanRuleCalculationResult {
  providerId: LoanProviderPresetId;
  providerLabel: string;
  principal: number;
  tenorMonths: number;
  monthlyFlatRatePct: number;
  adminFeePct: number;
  adminFeeMode: AdminFeeMode;
  adminFeeAmount: number;
  totalInterest: number;
  /** Total kewajiban yang harus dibayar (pokok + bunga tenor + biaya admin jika dibebankan ke tagihan) */
  totalObligation: number;
  /** Cicilan tetap per bulan = Math.ceil(totalObligation / tenorMonths) */
  monthlyInstallment: number;
  /** Dana cair bersih yang diterima ke rekening bank/dompet (setelah potongan admin jika deduct_disbursement) */
  netDisbursedAmount: number;
  /** Bunga flat disetahunkan (monthlyFlatRatePct * 12) */
  flatAnnualRatePct: number;
  /** Ekuivalen suku bunga efektif tahunan (APR) untuk peringkat Avalanche & analisis AI */
  effectiveApr: number;
}

export function resolveRuleFromTenorRules(
  tenorRules: LoanProviderTenorRuleEntry[],
  tenorMonths: number
): LoanProviderTenorRule {
  const safeTenor = Math.max(1, Math.round(Number(tenorMonths) || 1));
  const matched = (tenorRules || []).find((rule) => {
    const minOk = rule.minTenor === undefined || safeTenor >= rule.minTenor;
    const maxOk = rule.maxTenor === undefined || safeTenor <= rule.maxTenor;
    return minOk && maxOk;
  });
  const fallback = matched || tenorRules?.[0] || {
    monthlyFlatRatePct: 1.0,
    adminFeePct: 0,
    adminFeeMode: 'deduct_disbursement' as AdminFeeMode,
  };
  return {
    monthlyFlatRatePct: fallback.monthlyFlatRatePct,
    adminFeePct: fallback.adminFeePct,
    adminFeeMode: fallback.adminFeeMode,
  };
}

export function toLoanProviderPreset(item: SerializableLoanProviderPreset): LoanProviderPreset {
  return {
    ...item,
    id: item.id as LoanProviderPresetId,
    getRuleForTenor: (tenorMonths: number) => resolveRuleFromTenorRules(item.tenorRules, tenorMonths),
  };
}

export function toLoanProviderPresets(
  items?: SerializableLoanProviderPreset[] | null
): LoanProviderPreset[] {
  const source = Array.isArray(items) && items.length > 0 ? items : DEFAULT_LOAN_PROVIDER_PRESETS_DATA;
  return source.map(toLoanProviderPreset);
}

export const LOAN_PROVIDER_PRESETS: LoanProviderPreset[] = toLoanProviderPresets(
  DEFAULT_LOAN_PROVIDER_PRESETS_DATA
);

export function getLoanProviderPreset(
  id?: string,
  customPresets?: SerializableLoanProviderPreset[] | LoanProviderPreset[]
): LoanProviderPreset {
  const list: LoanProviderPreset[] =
    Array.isArray(customPresets) && customPresets.length > 0
      ? customPresets.map((item) =>
          'getRuleForTenor' in item ? item : toLoanProviderPreset(item)
        )
      : LOAN_PROVIDER_PRESETS;
  return list.find((preset) => preset.id === id) || list[list.length - 1];
}

export function calculateLoanFromProviderRule(params: {
  providerId: LoanProviderPresetId;
  principal: number;
  tenorMonths: number;
  monthlyFlatRatePct: number;
  adminFeePct: number;
  adminFeeMode?: AdminFeeMode;
  customPresets?: SerializableLoanProviderPreset[] | LoanProviderPreset[];
}): LoanRuleCalculationResult {
  const preset = getLoanProviderPreset(params.providerId, params.customPresets);
  const safeTenor = Math.max(1, Math.min(120, Math.round(Number(params.tenorMonths) || 1)));
  const defaultRule = preset.getRuleForTenor(safeTenor);

  const safePrincipal = Math.max(0, Math.round(Number(params.principal) || 0));
  const safeMonthlyRate = Math.max(0, Number(params.monthlyFlatRatePct) || 0);
  const safeAdminPct = Math.max(0, Number(params.adminFeePct) || 0);
  const adminFeeMode: AdminFeeMode = params.adminFeeMode || defaultRule.adminFeeMode;

  const adminFeeAmount = Math.round(safePrincipal * (safeAdminPct / 100));
  const totalInterest = Math.round(safePrincipal * (safeMonthlyRate / 100) * safeTenor);

  const totalObligation =
    adminFeeMode === 'add_to_bill'
      ? safePrincipal + totalInterest + adminFeeAmount
      : safePrincipal + totalInterest;

  const netDisbursedAmount =
    adminFeeMode === 'deduct_disbursement'
      ? Math.max(0, safePrincipal - adminFeeAmount)
      : safePrincipal;

  const monthlyInstallment = totalObligation > 0 ? Math.ceil(totalObligation / safeTenor) : 0;
  const flatAnnualRatePct = Number((safeMonthlyRate * 12).toFixed(2));

  // Exact actuarial effective APR (IRR) from actual net disbursed cash vs monthly installments,
  // accurately capturing both flat-to-effective compounding and upfront/add-to-bill admin fees.
  let effectiveApr = 0;
  if (netDisbursedAmount > 0 && totalObligation > netDisbursedAmount) {
    if (safeTenor === 1) {
      const monthlyEff = (totalObligation - netDisbursedAmount) / netDisbursedAmount;
      effectiveApr = Number((monthlyEff * 12 * 100).toFixed(2));
    } else {
      const exactPmt = totalObligation / safeTenor;
      let lo = 1e-9;
      let hi = 2.0; // up to 2400% APR
      for (let iter = 0; iter < 60; iter++) {
        const mid = (lo + hi) / 2;
        const pv = exactPmt * ((1 - Math.pow(1 + mid, -safeTenor)) / mid);
        if (pv > netDisbursedAmount) lo = mid;
        else hi = mid;
      }
      effectiveApr = Number((((lo + hi) / 2) * 12 * 100).toFixed(2));
    }
  }

  return {
    providerId: preset.id,
    providerLabel: preset.label,
    principal: safePrincipal,
    tenorMonths: safeTenor,
    monthlyFlatRatePct: Number(safeMonthlyRate.toFixed(2)),
    adminFeePct: Number(safeAdminPct.toFixed(2)),
    adminFeeMode,
    adminFeeAmount,
    totalInterest,
    totalObligation,
    monthlyInstallment,
    netDisbursedAmount,
    flatAnnualRatePct,
    effectiveApr,
  };
}
