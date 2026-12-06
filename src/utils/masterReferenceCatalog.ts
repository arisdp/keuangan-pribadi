export type AdminFeeMode = 'deduct_disbursement' | 'add_to_bill';

export interface LoanProviderTenorRuleEntry {
  minTenor?: number;
  maxTenor?: number;
  monthlyFlatRatePct: number;
  adminFeePct: number;
  adminFeeMode: AdminFeeMode;
}

export interface SerializableLoanProviderPreset {
  id: string;
  label: string;
  shortLabel: string;
  defaultName: string;
  defaultCategory: string;
  defaultPurpose: 'productive' | 'consumptive';
  tenors: number[];
  defaultTenor: number;
  ruleSummary: string;
  tenorRules: LoanProviderTenorRuleEntry[];
}

export interface FixedAssetCategoryMaster {
  name: string;
  defaultAnnualRatePct: number;
}

export interface LabeledOption {
  value: string;
  label: string;
}

export interface MasterPtkpOption {
  code: string;
  label: string;
  value: number;
}

export interface MasterTaxBracket {
  upTo: number | null;
  ratePct: number;
  label: string;
}

export interface MasterTaxConfig {
  taxYearLabel: string;
  jabatanRatePct: number;
  jabatanMaxAnnual: number;
  umkmFinalRatePct: number;
  umkmNonTaxableThreshold: number;
  freelanceNormPct: number;
  ptkpList: MasterPtkpOption[];
  progressiveBrackets: MasterTaxBracket[];
}

export interface MasterReferenceCatalog {
  debtCategories: string[];
  investmentCategories: string[];
  investmentUnits: LabeledOption[];
  fixedAssetCategories: FixedAssetCategoryMaster[];
  savingsGoalCategories: LabeledOption[];
  loanProviderPresets: SerializableLoanProviderPreset[];
  taxConfig: MasterTaxConfig;
  documentTypes?: string[];
  documentDepartments?: string[];
  auditSections?: string[];
  tdsPaymentNatures?: string[];
  dayBookModes?: string[];
  partyTypes?: string[];
  pettyCashSupportingDocs?: string[];
  accountIcons?: Record<string, string>;
}

export const DEFAULT_LOAN_PROVIDER_PRESETS_DATA: SerializableLoanProviderPreset[] = [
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
    tenorRules: [
      { monthlyFlatRatePct: 1.95, adminFeePct: 1.0, adminFeeMode: 'deduct_disbursement' },
    ],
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
    tenorRules: [
      { maxTenor: 1, monthlyFlatRatePct: 0, adminFeePct: 1.0, adminFeeMode: 'add_to_bill' },
      { minTenor: 2, monthlyFlatRatePct: 2.95, adminFeePct: 1.0, adminFeeMode: 'add_to_bill' },
    ],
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
    tenorRules: [
      { monthlyFlatRatePct: 2.25, adminFeePct: 2.0, adminFeeMode: 'deduct_disbursement' },
    ],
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
    tenorRules: [
      { maxTenor: 1, monthlyFlatRatePct: 0, adminFeePct: 1.0, adminFeeMode: 'add_to_bill' },
      { minTenor: 2, monthlyFlatRatePct: 2.6, adminFeePct: 3.0, adminFeeMode: 'deduct_disbursement' },
    ],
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
    tenorRules: [
      { monthlyFlatRatePct: 1.0, adminFeePct: 1.5, adminFeeMode: 'deduct_disbursement' },
    ],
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
    tenorRules: [
      { monthlyFlatRatePct: 1.0, adminFeePct: 0, adminFeeMode: 'deduct_disbursement' },
    ],
  },
];

export const DEFAULT_TAX_CONFIG: MasterTaxConfig = {
  taxYearLabel: 'UU HPP & PP 55/2022',
  jabatanRatePct: 5,
  jabatanMaxAnnual: 6_000_000,
  umkmFinalRatePct: 0.5,
  umkmNonTaxableThreshold: 500_000_000,
  freelanceNormPct: 50,
  ptkpList: [
    { code: 'TK/0', label: 'TK/0 - Tidak Kawin, 0 Tanggungan (Rp 54 Juta)', value: 54_000_000 },
    { code: 'TK/1', label: 'TK/1 - Tidak Kawin, 1 Tanggungan (Rp 58,5 Juta)', value: 58_500_000 },
    { code: 'TK/2', label: 'TK/2 - Tidak Kawin, 2 Tanggungan (Rp 63 Juta)', value: 63_000_000 },
    { code: 'TK/3', label: 'TK/3 - Tidak Kawin, 3 Tanggungan (Rp 67,5 Juta)', value: 67_500_000 },
    { code: 'K/0', label: 'K/0 - Kawin, 0 Tanggungan (Rp 58,5 Juta)', value: 58_500_000 },
    { code: 'K/1', label: 'K/1 - Kawin, 1 Tanggungan (Rp 63 Juta)', value: 63_000_000 },
    { code: 'K/2', label: 'K/2 - Kawin, 2 Tanggungan (Rp 67,5 Juta)', value: 67_500_000 },
    { code: 'K/3', label: 'K/3 - Kawin, 3 Tanggungan (Rp 72 Juta)', value: 72_000_000 },
  ],
  progressiveBrackets: [
    { upTo: 60_000_000, ratePct: 5, label: 'Lapisan 1 (s.d. Rp 60 Juta)' },
    { upTo: 250_000_000, ratePct: 15, label: 'Lapisan 2 (Rp 60 Jt – Rp 250 Jt)' },
    { upTo: 500_000_000, ratePct: 25, label: 'Lapisan 3 (Rp 250 Jt – Rp 500 Jt)' },
    { upTo: 5_000_000_000, ratePct: 30, label: 'Lapisan 4 (Rp 500 Jt – Rp 5 Miliar)' },
    { upTo: null, ratePct: 35, label: 'Lapisan 5 (> Rp 5 Miliar)' },
  ],
};

export const DEFAULT_DOCUMENT_TYPES: string[] = [
  'Bank Statement',
  'Receipt',
  'Payment Voucher',
  'Expense Bill',
  'Salary Sheet',
  'Tax Document',
  'TDS Document',
  'Fixed Asset Invoice',
  'Contract/Agreement',
  'Purchase Invoice',
  'Sales Invoice',
  'Other',
];

export const DEFAULT_DOCUMENT_DEPARTMENTS: string[] = [
  'Finance',
  'Accounts',
  'Payroll',
  'Purchase',
  'Sales',
  'Admin',
];

export const DEFAULT_AUDIT_SECTIONS: string[] = [
  'Financial Information',
  'Permanent Company Documents',
  'Revenue & Receivable Documents',
  'Purchase & Payable Documents',
  'Banking & Financing',
  'Payroll',
  'Fixed Assets',
  'Tax & Statutory Documents',
  'Other Supporting Documents',
  'Audit Working Papers',
];

export const DEFAULT_TDS_PAYMENT_NATURES: string[] = [
  'Gaji / PPh 21 (1721-A1)',
  'Jasa Profesional / Freelance (PPh 21/23)',
  'Sewa Tanah / Bangunan (PPh Final 4(2))',
  'Bunga Deposito / Obligasi / SBN (PPh 4(2))',
  'Dividen Saham / Reksadana',
  'Komisi / Honorarium',
  'Kontraktor / Jasa Konstruksi',
  'PPh Final UMKM (0.5%)',
  'Lainnya',
];

export const DEFAULT_DAY_BOOK_MODES: string[] = [
  'Cash',
  'Bank Transfer',
  'QRIS / E-Wallet',
  'Virtual Account',
  'Debit Card',
  'Auto-Debit',
  'Mixed',
];

export const DEFAULT_PARTY_TYPES: string[] = [
  'Customer/Debtor',
  'Supplier/Creditor',
  'Employee',
  'Bank',
  'Other',
];

export const DEFAULT_PETTY_CASH_SUPPORTING_DOCS: string[] = [
  'Bill/Invoice',
  'Receipt Note',
  'Wage Sheet',
  'Rent Record',
  'Payment Voucher',
  'Other',
];

export const DEFAULT_MASTER_REFERENCE_CATALOG: MasterReferenceCatalog = {
  debtCategories: [
    'KPR / Properti',
    'Pinjaman Bank / KTA',
    'Cicilan Kendaraan',
    'Kartu Kredit',
    'PayLater / Fintech',
    'Pinjaman Keluarga / Lainnya',
  ],
  investmentCategories: [
    'Logam Mulia (Emas)',
    'Saham',
    'Reksadana',
    'Obligasi / SBN',
    'Cryptocurrency',
    'Bisnis Riil',
    'Properti / Lahan',
    'Lainnya',
  ],
  investmentUnits: [
    { value: 'Lot', label: 'Lot (1 Lot = 100 Lembar)' },
    { value: 'Lembar', label: 'Lembar' },
    { value: 'Gram', label: 'Gram' },
    { value: 'Unit', label: 'Unit' },
    { value: 'Koin', label: 'Koin / Token' },
    { value: 'Paket', label: 'Paket / Porsi' },
    { value: 'Lainnya', label: 'Lainnya' },
  ],
  fixedAssetCategories: [
    { name: 'Properti & Tanah', defaultAnnualRatePct: 5 },
    { name: 'Kendaraan', defaultAnnualRatePct: -10 },
    { name: 'Elektronik & Perangkat', defaultAnnualRatePct: -20 },
    { name: 'Mesin & Usaha', defaultAnnualRatePct: -10 },
    { name: 'Barang Berharga & Koleksi', defaultAnnualRatePct: 3 },
    { name: 'Lainnya', defaultAnnualRatePct: 0 },
  ],
  savingsGoalCategories: [
    { value: 'Liburan', label: 'Liburan' },
    { value: 'DP Rumah', label: 'DP Rumah / Properti' },
    { value: 'Gadget', label: 'Gadget & Elektronik' },
    { value: 'Mobil/Motor', label: 'Kendaraan' },
    { value: 'Pendidikan', label: 'Pendidikan' },
    { value: 'Dana Darurat', label: 'Dana Darurat' },
    { value: 'Pernikahan', label: 'Pernikahan' },
    { value: 'Lainnya', label: 'Lainnya' },
  ],
  loanProviderPresets: DEFAULT_LOAN_PROVIDER_PRESETS_DATA,
  taxConfig: DEFAULT_TAX_CONFIG,
  documentTypes: [...DEFAULT_DOCUMENT_TYPES],
  documentDepartments: [...DEFAULT_DOCUMENT_DEPARTMENTS],
  auditSections: [...DEFAULT_AUDIT_SECTIONS],
  tdsPaymentNatures: [...DEFAULT_TDS_PAYMENT_NATURES],
  dayBookModes: [...DEFAULT_DAY_BOOK_MODES],
  partyTypes: [...DEFAULT_PARTY_TYPES],
  pettyCashSupportingDocs: [...DEFAULT_PETTY_CASH_SUPPORTING_DOCS],
};

export function mergeMasterReferenceCatalog(
  saved?: Partial<MasterReferenceCatalog> | null
): MasterReferenceCatalog {
  if (!saved || typeof saved !== 'object') {
    return {
      ...DEFAULT_MASTER_REFERENCE_CATALOG,
      debtCategories: [...DEFAULT_MASTER_REFERENCE_CATALOG.debtCategories],
      investmentCategories: [...DEFAULT_MASTER_REFERENCE_CATALOG.investmentCategories],
      investmentUnits: DEFAULT_MASTER_REFERENCE_CATALOG.investmentUnits.map((u) => ({ ...u })),
      fixedAssetCategories: DEFAULT_MASTER_REFERENCE_CATALOG.fixedAssetCategories.map((c) => ({ ...c })),
      savingsGoalCategories: DEFAULT_MASTER_REFERENCE_CATALOG.savingsGoalCategories.map((c) => ({ ...c })),
      loanProviderPresets: DEFAULT_MASTER_REFERENCE_CATALOG.loanProviderPresets.map((p) => ({
        ...p,
        tenors: [...p.tenors],
        tenorRules: p.tenorRules.map((r) => ({ ...r })),
      })),
      taxConfig: {
        ...DEFAULT_TAX_CONFIG,
        ptkpList: DEFAULT_TAX_CONFIG.ptkpList.map((p) => ({ ...p })),
        progressiveBrackets: DEFAULT_TAX_CONFIG.progressiveBrackets.map((b) => ({ ...b })),
      },
      documentTypes: [...DEFAULT_DOCUMENT_TYPES],
      documentDepartments: [...DEFAULT_DOCUMENT_DEPARTMENTS],
      auditSections: [...DEFAULT_AUDIT_SECTIONS],
      tdsPaymentNatures: [...DEFAULT_TDS_PAYMENT_NATURES],
      dayBookModes: [...DEFAULT_DAY_BOOK_MODES],
      partyTypes: [...DEFAULT_PARTY_TYPES],
      pettyCashSupportingDocs: [...DEFAULT_PETTY_CASH_SUPPORTING_DOCS],
    };
  }

  const savedTax = saved.taxConfig;
  return {
    debtCategories:
      Array.isArray(saved.debtCategories) && saved.debtCategories.length > 0
        ? saved.debtCategories.map((c) => String(c).trim()).filter(Boolean)
        : [...DEFAULT_MASTER_REFERENCE_CATALOG.debtCategories],
    investmentCategories:
      Array.isArray(saved.investmentCategories) && saved.investmentCategories.length > 0
        ? saved.investmentCategories.map((c) => String(c).trim()).filter(Boolean)
        : [...DEFAULT_MASTER_REFERENCE_CATALOG.investmentCategories],
    investmentUnits:
      Array.isArray(saved.investmentUnits) && saved.investmentUnits.length > 0
        ? saved.investmentUnits
            .filter((u) => u && String(u.value || '').trim())
            .map((u) => ({ value: String(u.value).trim(), label: String(u.label || u.value).trim() }))
        : DEFAULT_MASTER_REFERENCE_CATALOG.investmentUnits.map((u) => ({ ...u })),
    fixedAssetCategories:
      Array.isArray(saved.fixedAssetCategories) && saved.fixedAssetCategories.length > 0
        ? saved.fixedAssetCategories
            .filter((c) => c && String(c.name || '').trim())
            .map((c) => ({
              name: String(c.name).trim(),
              defaultAnnualRatePct: Number.isFinite(Number(c.defaultAnnualRatePct))
                ? Number(c.defaultAnnualRatePct)
                : 0,
            }))
        : DEFAULT_MASTER_REFERENCE_CATALOG.fixedAssetCategories.map((c) => ({ ...c })),
    savingsGoalCategories:
      Array.isArray(saved.savingsGoalCategories) && saved.savingsGoalCategories.length > 0
        ? saved.savingsGoalCategories
            .filter((c) => c && String(c.value || '').trim())
            .map((c) => ({ value: String(c.value).trim(), label: String(c.label || c.value).trim() }))
        : DEFAULT_MASTER_REFERENCE_CATALOG.savingsGoalCategories.map((c) => ({ ...c })),
    loanProviderPresets: (() => {
      const customDefault = DEFAULT_LOAN_PROVIDER_PRESETS_DATA.find((p) => p.id === 'custom');
      const normalized =
        Array.isArray(saved.loanProviderPresets) && saved.loanProviderPresets.length > 0
          ? saved.loanProviderPresets.map((p) => ({
              id: String(p.id || 'custom').trim(),
              label: String(p.label || p.id || 'Custom').trim(),
              shortLabel: String(p.shortLabel || p.label || p.id || 'Custom').trim(),
              defaultName: String(p.defaultName || ''),
              defaultCategory: String(p.defaultCategory || 'Pinjaman Bank / KTA'),
              defaultPurpose: (p.defaultPurpose === 'productive' ? 'productive' : 'consumptive') as 'productive' | 'consumptive',
              tenors:
                Array.isArray(p.tenors) && p.tenors.length > 0
                  ? p.tenors.map((t) => Math.max(1, Math.round(Number(t) || 1)))
                  : [3, 6, 12],
              defaultTenor: Math.max(1, Math.round(Number(p.defaultTenor) || 6)),
              ruleSummary: String(p.ruleSummary || ''),
              tenorRules:
                Array.isArray(p.tenorRules) && p.tenorRules.length > 0
                  ? p.tenorRules.map((r) => ({
                      ...(r.minTenor !== undefined ? { minTenor: Number(r.minTenor) } : {}),
                      ...(r.maxTenor !== undefined ? { maxTenor: Number(r.maxTenor) } : {}),
                      monthlyFlatRatePct: Math.max(0, Number(r.monthlyFlatRatePct) || 0),
                      adminFeePct: Math.max(0, Number(r.adminFeePct) || 0),
                      adminFeeMode: (r.adminFeeMode === 'add_to_bill' ? 'add_to_bill' : 'deduct_disbursement') as 'add_to_bill' | 'deduct_disbursement',
                    }))
                  : [{ monthlyFlatRatePct: 1.5, adminFeePct: 0, adminFeeMode: 'deduct_disbursement' as const }],
            }))
          : DEFAULT_MASTER_REFERENCE_CATALOG.loanProviderPresets.map((p) => ({
              ...p,
              tenors: [...p.tenors],
              tenorRules: p.tenorRules.map((r) => ({ ...r })),
            }));
      if (customDefault && !normalized.some((p) => p.id === 'custom')) {
        normalized.push({
          ...customDefault,
          tenors: [...customDefault.tenors],
          tenorRules: customDefault.tenorRules.map((r) => ({ ...r })),
        });
      }
      return normalized;
    })(),
    taxConfig: savedTax && typeof savedTax === 'object'
      ? {
          taxYearLabel: String(savedTax.taxYearLabel || DEFAULT_TAX_CONFIG.taxYearLabel),
          jabatanRatePct: Number.isFinite(Number(savedTax.jabatanRatePct))
            ? Number(savedTax.jabatanRatePct)
            : DEFAULT_TAX_CONFIG.jabatanRatePct,
          jabatanMaxAnnual: Number.isFinite(Number(savedTax.jabatanMaxAnnual))
            ? Number(savedTax.jabatanMaxAnnual)
            : DEFAULT_TAX_CONFIG.jabatanMaxAnnual,
          umkmFinalRatePct: Number.isFinite(Number(savedTax.umkmFinalRatePct))
            ? Number(savedTax.umkmFinalRatePct)
            : DEFAULT_TAX_CONFIG.umkmFinalRatePct,
          umkmNonTaxableThreshold: Number.isFinite(Number(savedTax.umkmNonTaxableThreshold))
            ? Number(savedTax.umkmNonTaxableThreshold)
            : DEFAULT_TAX_CONFIG.umkmNonTaxableThreshold,
          freelanceNormPct: Number.isFinite(Number(savedTax.freelanceNormPct))
            ? Number(savedTax.freelanceNormPct)
            : DEFAULT_TAX_CONFIG.freelanceNormPct,
          ptkpList:
            Array.isArray(savedTax.ptkpList) && savedTax.ptkpList.length > 0
              ? savedTax.ptkpList.map((p) => ({
                  code: String(p.code || '').trim(),
                  label: String(p.label || p.code || '').trim(),
                  value: Math.max(0, Number(p.value) || 0),
                }))
              : DEFAULT_TAX_CONFIG.ptkpList.map((p) => ({ ...p })),
          progressiveBrackets:
            Array.isArray(savedTax.progressiveBrackets) && savedTax.progressiveBrackets.length > 0
              ? savedTax.progressiveBrackets.map((b) => ({
                  upTo: b.upTo === null || b.upTo === undefined ? null : Math.max(0, Number(b.upTo) || 0),
                  ratePct: Math.max(0, Number(b.ratePct) || 0),
                  label: String(b.label || '').trim(),
                }))
              : DEFAULT_TAX_CONFIG.progressiveBrackets.map((b) => ({ ...b })),
        }
      : {
          ...DEFAULT_TAX_CONFIG,
          ptkpList: DEFAULT_TAX_CONFIG.ptkpList.map((p) => ({ ...p })),
          progressiveBrackets: DEFAULT_TAX_CONFIG.progressiveBrackets.map((b) => ({ ...b })),
        },
    documentTypes:
      Array.isArray(saved.documentTypes) && saved.documentTypes.length > 0
        ? saved.documentTypes.map((d) => String(d).trim()).filter(Boolean)
        : [...DEFAULT_DOCUMENT_TYPES],
    documentDepartments:
      Array.isArray(saved.documentDepartments) && saved.documentDepartments.length > 0
        ? saved.documentDepartments.map((d) => String(d).trim()).filter(Boolean)
        : [...DEFAULT_DOCUMENT_DEPARTMENTS],
    auditSections:
      Array.isArray(saved.auditSections) && saved.auditSections.length > 0
        ? saved.auditSections.map((s) => String(s).trim()).filter(Boolean)
        : [...DEFAULT_AUDIT_SECTIONS],
    tdsPaymentNatures:
      Array.isArray(saved.tdsPaymentNatures) && saved.tdsPaymentNatures.length > 0
        ? saved.tdsPaymentNatures.map((s) => String(s).trim()).filter(Boolean)
        : [...DEFAULT_TDS_PAYMENT_NATURES],
    dayBookModes:
      Array.isArray(saved.dayBookModes) && saved.dayBookModes.length > 0
        ? saved.dayBookModes.map((s) => String(s).trim()).filter(Boolean)
        : [...DEFAULT_DAY_BOOK_MODES],
    partyTypes:
      Array.isArray(saved.partyTypes) && saved.partyTypes.length > 0
        ? saved.partyTypes.map((s) => String(s).trim()).filter(Boolean)
        : [...DEFAULT_PARTY_TYPES],
    pettyCashSupportingDocs:
      Array.isArray(saved.pettyCashSupportingDocs) && saved.pettyCashSupportingDocs.length > 0
        ? saved.pettyCashSupportingDocs.map((s) => String(s).trim()).filter(Boolean)
        : [...DEFAULT_PETTY_CASH_SUPPORTING_DOCS],
    accountIcons:
      saved.accountIcons && typeof saved.accountIcons === 'object' && !Array.isArray(saved.accountIcons)
        ? Object.fromEntries(
            Object.entries(saved.accountIcons)
              .map(([k, v]) => [String(k).trim(), String(v || '').trim()])
              .filter(([k, v]) => Boolean(k) && Boolean(v))
          )
        : {},
  };
}
