export type LoanProviderPresetId =
  | 'spinjam'
  | 'spaylater'
  | 'gopay-pinjam'
  | 'kredivo'
  | 'kta-bank'
  | 'custom';

export type AdminFeeMode = 'deduct_disbursement' | 'add_to_bill';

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

export const LOAN_PROVIDER_PRESETS: LoanProviderPreset[] = [
  {
    id: 'spinjam',
    label: 'SPinjam',
    shortLabel: 'SPinjam',
    defaultName: 'SPinjam Shopee',
    defaultCategory: 'PayLater / Fintech',
    defaultPurpose: 'consumptive',
    tenors: [2, 3, 6, 9, 12],
    defaultTenor: 6,
    ruleSummary: 'Bunga flat mulai 1,95%/bln · Biaya pencairan 1% dipotong saat cair',
    getRuleForTenor: () => ({
      monthlyFlatRatePct: 1.95,
      adminFeePct: 1.0,
      adminFeeMode: 'deduct_disbursement',
    }),
  },
  {
    id: 'spaylater',
    label: 'SPayLater',
    shortLabel: 'SPayLater',
    defaultName: 'SPayLater Shopee',
    defaultCategory: 'PayLater / Fintech',
    defaultPurpose: 'consumptive',
    tenors: [1, 3, 6, 12, 24],
    defaultTenor: 3,
    ruleSummary: 'Tenor 1x 0% · Cicilan 3–24x ~2,95%/bln · Biaya penanganan 1% ke tagihan',
    getRuleForTenor: (tenor) => ({
      monthlyFlatRatePct: tenor <= 1 ? 0 : 2.95,
      adminFeePct: 1.0,
      adminFeeMode: 'add_to_bill',
    }),
  },
  {
    id: 'gopay-pinjam',
    label: 'GoPay Pinjam',
    shortLabel: 'GoPay Pinjam',
    defaultName: 'GoPay Pinjam',
    defaultCategory: 'PayLater / Fintech',
    defaultPurpose: 'consumptive',
    tenors: [1, 2, 3, 6, 12],
    defaultTenor: 6,
    ruleSummary: 'Bunga flat ~2,25%/bln · Biaya provisi/layanan 2% dipotong saat cair',
    getRuleForTenor: () => ({
      monthlyFlatRatePct: 2.25,
      adminFeePct: 2.0,
      adminFeeMode: 'deduct_disbursement',
    }),
  },
  {
    id: 'kredivo',
    label: 'Kredivo',
    shortLabel: 'Kredivo',
    defaultName: 'Kredivo',
    defaultCategory: 'PayLater / Fintech',
    defaultPurpose: 'consumptive',
    tenors: [1, 3, 6, 9, 12],
    defaultTenor: 3,
    ruleSummary: 'Bayar 30 hari 0% (layanan 1%) · Cicilan 3–12x ~2,6%/bln (admin 3% potong cair)',
    getRuleForTenor: (tenor) =>
      tenor <= 1
        ? {
            monthlyFlatRatePct: 0,
            adminFeePct: 1.0,
            adminFeeMode: 'add_to_bill',
          }
        : {
            monthlyFlatRatePct: 2.6,
            adminFeePct: 3.0,
            adminFeeMode: 'deduct_disbursement',
          },
  },
  {
    id: 'kta-bank',
    label: 'KTA Bank',
    shortLabel: 'KTA Bank',
    defaultName: 'KTA Bank',
    defaultCategory: 'Pinjaman Bank / KTA',
    defaultPurpose: 'consumptive',
    tenors: [6, 12, 18, 24, 36],
    defaultTenor: 12,
    ruleSummary: 'Bunga flat ~1,0%/bln · Biaya provisi 1,5% dipotong saat pencairan',
    getRuleForTenor: () => ({
      monthlyFlatRatePct: 1.0,
      adminFeePct: 1.5,
      adminFeeMode: 'deduct_disbursement',
    }),
  },
  {
    id: 'custom',
    label: 'Custom / Manual',
    shortLabel: 'Custom',
    defaultName: '',
    defaultCategory: 'Pinjaman Bank / KTA',
    defaultPurpose: 'consumptive',
    tenors: [3, 6, 12, 24],
    defaultTenor: 12,
    ruleSummary: 'Input manual saldo hutang, bunga APR tahunan, dan cicilan minimum seperti biasa',
    getRuleForTenor: () => ({
      monthlyFlatRatePct: 1.0,
      adminFeePct: 0,
      adminFeeMode: 'deduct_disbursement',
    }),
  },
];

export function getLoanProviderPreset(id?: string): LoanProviderPreset {
  return (
    LOAN_PROVIDER_PRESETS.find((preset) => preset.id === id) ||
    LOAN_PROVIDER_PRESETS[LOAN_PROVIDER_PRESETS.length - 1]
  );
}

export function calculateLoanFromProviderRule(params: {
  providerId: LoanProviderPresetId;
  principal: number;
  tenorMonths: number;
  monthlyFlatRatePct: number;
  adminFeePct: number;
  adminFeeMode?: AdminFeeMode;
}): LoanRuleCalculationResult {
  const preset = getLoanProviderPreset(params.providerId);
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

  // Equivalent effective APR so Avalanche & AI Strategy accurately rank flat-rate fintech loans
  let effectiveApr = 0;
  if (safeTenor === 1) {
    const oneMonthCostPct = safeMonthlyRate + (adminFeeMode === 'add_to_bill' ? safeAdminPct : 0);
    effectiveApr = Number((oneMonthCostPct * 12).toFixed(2));
  } else if (flatAnnualRatePct > 0) {
    effectiveApr = Number(((2 * safeTenor * flatAnnualRatePct) / (safeTenor + 1)).toFixed(2));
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
