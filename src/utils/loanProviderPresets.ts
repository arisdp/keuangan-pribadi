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

export type LoanCalculationMethod = 'flat' | 'effective_annuity_2dec';

export interface LoanRuleCalculationResult {
  providerId: LoanProviderPresetId;
  providerLabel: string;
  principal: number;
  tenorMonths: number;
  monthlyFlatRatePct: number;
  calculationMethod: LoanCalculationMethod;
  /** Suku bunga efektif bulanan (%) hasil konversi IRR atau pembulatan 2 desimal anuitas */
  effectiveMonthlyRatePct: number;
  /** True jika pengguna memasukkan nominal cicilan aktual secara manual */
  isInstallmentOverridden: boolean;
  adminFeePct: number;
  adminFeeMode: AdminFeeMode;
  adminFeeAmount: number;
  totalInterest: number;
  /** Total cicilan sampai lunas (pokok + bunga tenor + biaya admin jika dibebankan ke tagihan) */
  totalObligation: number;
  /** Cicilan tetap per bulan */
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

function solveMonthlyIrrFromCashflow(presentValue: number, monthlyPayment: number, tenorMonths: number): number {
  if (presentValue <= 0 || monthlyPayment <= 0 || tenorMonths <= 0) return 0;
  const totalPaid = monthlyPayment * tenorMonths;
  if (totalPaid <= presentValue) return 0;
  if (tenorMonths === 1) {
    return (totalPaid - presentValue) / presentValue;
  }
  let lo = 1e-9;
  let hi = 2.0; // up to 2400% APR
  for (let iter = 0; iter < 60; iter++) {
    const mid = (lo + hi) / 2;
    const pv = monthlyPayment * ((1 - Math.pow(1 + mid, -tenorMonths)) / mid);
    if (pv > presentValue) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export function getDefaultLoanCalculationMethod(providerId?: string): LoanCalculationMethod {
  return providerId === 'spinjam' ? 'effective_annuity_2dec' : 'flat';
}

export function calculateLoanFromProviderRule(params: {
  providerId: LoanProviderPresetId;
  principal: number;
  tenorMonths: number;
  monthlyFlatRatePct: number;
  adminFeePct: number;
  adminFeeMode?: AdminFeeMode;
  calculationMethod?: LoanCalculationMethod;
  overrideMonthlyInstallment?: number;
  customPresets?: SerializableLoanProviderPreset[] | LoanProviderPreset[];
}): LoanRuleCalculationResult {
  const preset = getLoanProviderPreset(params.providerId, params.customPresets);
  const safeTenor = Math.max(1, Math.min(120, Math.round(Number(params.tenorMonths) || 1)));
  const defaultRule = preset.getRuleForTenor(safeTenor);

  const safePrincipal = Math.max(0, Math.round(Number(params.principal) || 0));
  const safeMonthlyRate = Math.max(0, Number(params.monthlyFlatRatePct) || 0);
  const safeAdminPct = Math.max(0, Number(params.adminFeePct) || 0);
  const adminFeeMode: AdminFeeMode = params.adminFeeMode || defaultRule.adminFeeMode;
  const calculationMethod: LoanCalculationMethod = params.calculationMethod || 'flat';

  const adminFeeAmount = Math.round(safePrincipal * (safeAdminPct / 100));
  const financedBase =
    adminFeeMode === 'add_to_bill' ? safePrincipal + adminFeeAmount : safePrincipal;
  const netDisbursedAmount =
    adminFeeMode === 'deduct_disbursement'
      ? Math.max(0, safePrincipal - adminFeeAmount)
      : safePrincipal;

  const rawOverride = Math.round(Number(params.overrideMonthlyInstallment) || 0);
  const isInstallmentOverridden = rawOverride > 0 && safePrincipal > 0;

  let totalInterest = 0;
  let totalObligation = 0;
  let monthlyInstallment = 0;
  let effectiveMonthlyRatePct = 0;

  if (isInstallmentOverridden) {
    monthlyInstallment = rawOverride;
    totalObligation = monthlyInstallment * safeTenor;
    totalInterest = Math.max(0, totalObligation - financedBase);
    const irrOnPrincipal = solveMonthlyIrrFromCashflow(financedBase, monthlyInstallment, safeTenor);
    effectiveMonthlyRatePct = Number((irrOnPrincipal * 100).toFixed(2));
  } else if (calculationMethod === 'effective_annuity_2dec' && safePrincipal > 0 && safeMonthlyRate > 0 && safeTenor > 1) {
    // SPinjam core billing method: convert displayed monthly flat rate to monthly effective IRR,
    // round to 2 decimal places (e.g. 3.95% flat over 6m -> 6.437541% -> 6.44%/bln),
    // then compute standard annuity installment PMT = P * r / (1 - (1 + r)^-n).
    const flatTotal = financedBase + financedBase * (safeMonthlyRate / 100) * safeTenor;
    const flatPmt = flatTotal / safeTenor;
    const irrMonthly = solveMonthlyIrrFromCashflow(financedBase, flatPmt, safeTenor);
    const roundedMonthlyPct = Math.round(irrMonthly * 10000) / 100;
    const rEff = roundedMonthlyPct / 100;
    const exactAnnuityPmt = (financedBase * rEff) / (1 - Math.pow(1 + rEff, -safeTenor));

    effectiveMonthlyRatePct = Number(roundedMonthlyPct.toFixed(2));
    monthlyInstallment = Math.round(exactAnnuityPmt);
    totalObligation = monthlyInstallment * safeTenor;
    totalInterest = Math.max(0, totalObligation - financedBase);
  } else {
    totalInterest = Math.round(safePrincipal * (safeMonthlyRate / 100) * safeTenor);
    totalObligation = financedBase + totalInterest;
    monthlyInstallment = totalObligation > 0 ? Math.ceil(totalObligation / safeTenor) : 0;
    const irrOnBase =
      safePrincipal > 0
        ? solveMonthlyIrrFromCashflow(financedBase, totalObligation / safeTenor, safeTenor)
        : 0;
    effectiveMonthlyRatePct = Number((irrOnBase * 100).toFixed(2));
  }

  const flatAnnualRatePct = Number((safeMonthlyRate * 12).toFixed(2));

  // Exact actuarial effective APR (IRR) from actual net disbursed cash vs monthly installments,
  // accurately capturing both flat-to-effective compounding and upfront/add-to-bill admin fees.
  const exactPmtForApr = isInstallmentOverridden || calculationMethod === 'effective_annuity_2dec'
    ? monthlyInstallment
    : totalObligation / safeTenor;
  const irrNetMonthly =
    netDisbursedAmount > 0 && totalObligation > netDisbursedAmount
      ? solveMonthlyIrrFromCashflow(netDisbursedAmount, exactPmtForApr, safeTenor)
      : 0;
  const effectiveApr = Number((irrNetMonthly * 12 * 100).toFixed(2));

  return {
    providerId: preset.id,
    providerLabel: preset.label,
    principal: safePrincipal,
    tenorMonths: safeTenor,
    monthlyFlatRatePct: Number(safeMonthlyRate.toFixed(2)),
    calculationMethod,
    effectiveMonthlyRatePct,
    isInstallmentOverridden,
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
