import { CategoryNode, flattenCategoryHierarchy } from '../categoryHierarchy';
import { AccountCOA } from '../coaUtils';
import {
  FixedAssetCategoryMaster,
  MasterReferenceCatalog,
} from './masterReferenceCatalog';

export type SetupSheetSection =
  | 'income'
  | 'expense'
  | 'saving'
  | 'investment'
  | 'asset'
  | 'liability'
  | 'debt-category';

export interface SetupReferenceCoaItem {
  code: string;
  name: string;
  category: AccountCOA['category'];
  normalBalance: AccountCOA['normalBalance'];
  description: string;
  sourceSheet: string;
}

export interface SetupReferenceCategoryItem {
  id: string;
  name: string;
  section: SetupSheetSection;
  transactionType: NonNullable<CategoryNode['transactionType']>;
  targetParentId: string;
  targetParentLabel: string;
  coaCode: string;
  reportExplanation: string;
  sourceSheet: string;
  /** Optional checkbox state when parsed from Google Sheets Setup tab */
  checkedInSheet?: boolean;
}

export interface SetupReferenceCatalogAdditions {
  debtCategories: string[];
  investmentCategories: string[];
  fixedAssetCategories: FixedAssetCategoryMaster[];
}

export interface ParsedSetupSheetResult {
  sourceName: string;
  detectedFormat: 'pwm-setup-grid' | 'tabular-csv' | 'readme-guide' | 'unknown';
  isReadmeOnly: boolean;
  notice?: string;
  coas: SetupReferenceCoaItem[];
  categories: SetupReferenceCategoryItem[];
  catalogAdditions: SetupReferenceCatalogAdditions;
}

/**
 * Curated strictly-additive reference pack derived from the Personal Wealth Management
 * template (⚙️ Setup, Assets: Liquid/Non-liquid/Variable/Fixed/Business, Debt Payoff, Emergency Fund).
 * All COA codes are guaranteed non-conflicting with DEFAULT_COA_LIST core codes.
 */
export const PWM_SETUP_REFERENCE_COAS: SetupReferenceCoaItem[] = [
  {
    code: '1250',
    name: 'Piutang Usaha & Personal',
    category: 'Asset',
    normalBalance: 'Debet',
    description: 'Tagihan piutang kepada pihak lain yang dapat dicairkan (Sheet Assets: Liquid)',
    sourceSheet: 'Assets: Liquid',
  },
  {
    code: '1510',
    name: 'Investasi Pendapatan Variabel (Saham/Reksadana/Crypto/Emas)',
    category: 'Asset',
    normalBalance: 'Debet',
    description: 'Penempatan dana pada instrumen pasar dengan imbal hasil fluktuatif (Sheet Variable Income)',
    sourceSheet: 'Assets: Variable Income',
  },
  {
    code: '1520',
    name: 'Investasi Pendapatan Tetap (Obligasi/Deposito/P2P)',
    category: 'Asset',
    normalBalance: 'Debet',
    description: 'Penempatan dana pada Obligasi/SBN, Deposito Berjangka, dan P2P Lending (Sheet Fixed Income)',
    sourceSheet: 'Assets: Fixed Income',
  },
  {
    code: '1530',
    name: 'Investasi Bisnis Riil',
    category: 'Asset',
    normalBalance: 'Debet',
    description: 'Penyertaan modal langsung pada usaha kecil, menengah, atau bisnis pribadi (Sheet Business Investment)',
    sourceSheet: 'Assets: Business Investment',
  },
  {
    code: '1620',
    name: 'Aset Personal & Peralatan (Non-Liquid)',
    category: 'Asset',
    normalBalance: 'Debet',
    description: 'Aset non-likuid seperti peralatan kerja dan aset personal dengan penyusutan garis lurus',
    sourceSheet: 'Assets: Non-liquid',
  },
  {
    code: '2320',
    name: 'Utang Multifinance & Leasing',
    category: 'Liability',
    normalBalance: 'Kredit',
    description: 'Kewajiban pembiayaan kendaraan atau barang melalui lembaga multifinance (Sheet Setup · Debt Payoff)',
    sourceSheet: '⚙️ Setup · Debt Payoff',
  },
  {
    code: '2330',
    name: 'Utang Personal & Keluarga',
    category: 'Liability',
    normalBalance: 'Kredit',
    description: 'Pinjaman non-bank kepada perorangan atau keluarga (Sheet Setup · Debt Payoff)',
    sourceSheet: '⚙️ Setup · Debt Payoff',
  },
  {
    code: '4330',
    name: 'Pendapatan Kupon Obligasi, Deposito & P2P',
    category: 'Income',
    normalBalance: 'Kredit',
    description: 'Imbal hasil bunga tetap dari SBN/Obligasi, Deposito Berjangka, dan P2P Lending',
    sourceSheet: 'Assets: Fixed Income',
  },
  {
    code: '4340',
    name: 'Bagi Hasil Investasi Bisnis Riil',
    category: 'Income',
    normalBalance: 'Kredit',
    description: 'Pendapatan dividen atau pembagian keuntungan dari kepemilikan bisnis riil',
    sourceSheet: 'Assets: Business Investment',
  },
  {
    code: '5250',
    name: 'Beban Pakaian & Penampilan',
    category: 'Expense',
    normalBalance: 'Debet',
    description: 'Pengeluaran sandang, pakaian kerja, dan perlengkapan pribadi (Referensi Setup & Emergency Fund)',
    sourceSheet: '⚙️ Setup · Expense',
  },
  {
    code: '5350',
    name: 'Beban Perumahan & Sewa Tempat Tinggal',
    category: 'Expense',
    normalBalance: 'Debet',
    description: 'Biaya sewa rumah/kos, kontrakan, dan pemeliharaan hunian rutin (Referensi Setup & Emergency Fund)',
    sourceSheet: '⚙️ Setup · Expense',
  },
  {
    code: '5650',
    name: 'Beban Asuransi Jiwa & Umum',
    category: 'Expense',
    normalBalance: 'Debet',
    description: 'Pembayaran premi asuransi kesehatan, jiwa, dan perlindungan risiko (Referensi Setup & Emergency Fund)',
    sourceSheet: '⚙️ Setup · Expense',
  },
];

export const PWM_SETUP_REFERENCE_CATEGORIES: SetupReferenceCategoryItem[] = [
  // Income
  {
    id: 'pwm-inc-bonus',
    name: 'Bonus & Tunjangan',
    section: 'income',
    transactionType: 'income',
    targetParentId: 'grp-pendapatan-tetap',
    targetParentLabel: 'Pendapatan > Pendapatan Tetap',
    coaCode: '4100',
    reportExplanation: 'Masuk ke pos Pendapatan Gaji Utama (4100) pada Laporan Laba-Rugi.',
    sourceSheet: '⚙️ Setup · Income',
  },
  {
    id: 'pwm-inc-kupon',
    name: 'Kupon Obligasi & Bunga Deposito',
    section: 'income',
    transactionType: 'income',
    targetParentId: 'subgrp-pendapatan-bank',
    targetParentLabel: 'Pendapatan > Pendapatan Tidak Tetap > Pendapatan Bank',
    coaCode: '4330',
    reportExplanation: 'Pendapatan bunga tetap dari Obligasi/SBN & Deposito Berjangka (4330) di Laporan Laba-Rugi.',
    sourceSheet: 'Assets: Fixed Income',
  },
  {
    id: 'pwm-inc-p2p',
    name: 'Imbal Hasil P2P Lending',
    section: 'income',
    transactionType: 'income',
    targetParentId: 'subgrp-pendapatan-bank',
    targetParentLabel: 'Pendapatan > Pendapatan Tidak Tetap > Pendapatan Bank',
    coaCode: '4330',
    reportExplanation: 'Imbal hasil pendanaan P2P Lending (4330) pada Laporan Laba-Rugi.',
    sourceSheet: 'Assets: Fixed Income',
  },
  {
    id: 'pwm-inc-bisnis',
    name: 'Bagi Hasil Bisnis Riil',
    section: 'income',
    transactionType: 'income',
    targetParentId: 'subgrp-pendapatan-lainnya',
    targetParentLabel: 'Pendapatan > Pendapatan Tidak Tetap > Pendapatan Lainnya',
    coaCode: '4340',
    reportExplanation: 'Pembagian profit dari investasi bisnis riil (4340) pada Laporan Laba-Rugi.',
    sourceSheet: 'Assets: Business Investment',
  },
  // Expense (from Setup & Emergency Fund essential expenses list)
  {
    id: 'pwm-exp-perumahan',
    name: 'Perumahan & Sewa',
    section: 'expense',
    transactionType: 'expense',
    targetParentId: 'grp-kebutuhan-rumah-tangga',
    targetParentLabel: 'Pengeluaran > Kebutuhan Rumah Tangga',
    coaCode: '5350',
    reportExplanation: 'Biaya perumahan, sewa/kontrakan, dan kebutuhan tempat tinggal (5350) pada Laporan Laba-Rugi.',
    sourceSheet: '⚙️ Setup · Expense',
  },
  {
    id: 'pwm-exp-pakaian',
    name: 'Pakaian & Penampilan',
    section: 'expense',
    transactionType: 'expense',
    targetParentId: 'grp-kebutuhan-pribadi',
    targetParentLabel: 'Pengeluaran > Kebutuhan Pribadi',
    coaCode: '5250',
    reportExplanation: 'Belanja pakaian dan kebutuhan sandang (5250) pada Laporan Laba-Rugi.',
    sourceSheet: '⚙️ Setup · Expense',
  },
  {
    id: 'pwm-exp-asuransi',
    name: 'Asuransi Jiwa & Kesehatan',
    section: 'expense',
    transactionType: 'expense',
    targetParentId: 'grp-kesehatan',
    targetParentLabel: 'Pengeluaran > Kesehatan',
    coaCode: '5650',
    reportExplanation: 'Premi asuransi kesehatan, jiwa, dan proteksi rutin (5650) pada Laporan Laba-Rugi.',
    sourceSheet: '⚙️ Setup · Expense',
  },
  {
    id: 'pwm-exp-pajak-inv',
    name: 'Pajak Investasi (Obligasi/Deposito/P2P)',
    section: 'expense',
    transactionType: 'expense',
    targetParentId: 'grp-bank-finansial',
    targetParentLabel: 'Pengeluaran > Bank dan Finansial',
    coaCode: '5910',
    reportExplanation: 'Potongan pajak final imbal hasil Bonds 10%, Deposito 20%, atau P2P 15% pada pos COA 5910.',
    sourceSheet: 'Assets: Fixed Income',
  },
  // Saving / Emergency Fund
  {
    id: 'pwm-sav-ef-bank',
    name: 'Dana Darurat (Rekening Bank)',
    section: 'saving',
    transactionType: 'saving',
    targetParentId: 'grp-dana-darurat',
    targetParentLabel: 'Aset & Alokasi Kekayaan > Tabungan & Dana Darurat',
    coaCode: '1400',
    reportExplanation: 'Alokasi dana darurat pada rekening bank/dompet likuid (1400) di Neraca.',
    sourceSheet: '⚙️ Setup · Saving',
  },
  {
    id: 'pwm-sav-ef-inv',
    name: 'Dana Darurat (Instrumen Likuid)',
    section: 'saving',
    transactionType: 'saving',
    targetParentId: 'grp-dana-darurat',
    targetParentLabel: 'Aset & Alokasi Kekayaan > Tabungan & Dana Darurat',
    coaCode: '1400',
    reportExplanation: 'Penempatan dana darurat pada reksadana pasar uang/deposito likuid (1400) di Neraca.',
    sourceSheet: 'Emergency Fund Tracker',
  },
  // Investments
  {
    id: 'pwm-inv-crypto',
    name: 'Cryptocurrency',
    section: 'investment',
    transactionType: 'investment',
    targetParentId: 'grp-investasi-aset',
    targetParentLabel: 'Aset & Alokasi Kekayaan > Portofolio Investasi',
    coaCode: '1510',
    reportExplanation: 'Pembelian aset kripto pada pos Investasi Pendapatan Variabel (1510) di Neraca.',
    sourceSheet: 'Assets: Variable Income',
  },
  {
    id: 'pwm-inv-obligasi',
    name: 'Obligasi / SBN (Fixed Income)',
    section: 'investment',
    transactionType: 'investment',
    targetParentId: 'grp-investasi-aset',
    targetParentLabel: 'Aset & Alokasi Kekayaan > Portofolio Investasi',
    coaCode: '1520',
    reportExplanation: 'Pembelian surat berharga/obligasi pada pos Investasi Pendapatan Tetap (1520) di Neraca.',
    sourceSheet: 'Assets: Fixed Income',
  },
  {
    id: 'pwm-inv-deposito',
    name: 'Deposito Berjangka',
    section: 'investment',
    transactionType: 'investment',
    targetParentId: 'grp-investasi-aset',
    targetParentLabel: 'Aset & Alokasi Kekayaan > Portofolio Investasi',
    coaCode: '1520',
    reportExplanation: 'Penempatan deposito berjangka bank pada pos Investasi Pendapatan Tetap (1520) di Neraca.',
    sourceSheet: 'Assets: Fixed Income',
  },
  {
    id: 'pwm-inv-p2p',
    name: 'P2P Lending',
    section: 'investment',
    transactionType: 'investment',
    targetParentId: 'grp-investasi-aset',
    targetParentLabel: 'Aset & Alokasi Kekayaan > Portofolio Investasi',
    coaCode: '1520',
    reportExplanation: 'Pendanaan P2P Lending (Consumer/Productive) pada pos Investasi Pendapatan Tetap (1520) di Neraca.',
    sourceSheet: 'Assets: Fixed Income',
  },
  {
    id: 'pwm-inv-bisnis',
    name: 'Investasi Bisnis Riil',
    section: 'investment',
    transactionType: 'investment',
    targetParentId: 'grp-investasi-aset',
    targetParentLabel: 'Aset & Alokasi Kekayaan > Portofolio Investasi',
    coaCode: '1530',
    reportExplanation: 'Penyertaan modal langsung pada bisnis riil (1530) di Neraca.',
    sourceSheet: 'Assets: Business Investment',
  },
  // Liquid & Non-Liquid Assets
  {
    id: 'pwm-ast-piutang',
    name: 'Piutang Personal / Usaha',
    section: 'asset',
    transactionType: 'asset',
    targetParentId: 'grp-kas-bank',
    targetParentLabel: 'Aset & Alokasi Kekayaan > Kas, Bank & Transfer Internal',
    coaCode: '1250',
    reportExplanation: 'Mencatat piutang aktif kepada pihak lain pada pos Piutang (1250) di Neraca.',
    sourceSheet: 'Assets: Liquid',
  },
  {
    id: 'pwm-ast-personal',
    name: 'Aset Personal & Peralatan',
    section: 'asset',
    transactionType: 'asset',
    targetParentId: 'grp-aset-tetap',
    targetParentLabel: 'Aset & Alokasi Kekayaan > Aset Tetap & Properti',
    coaCode: '1620',
    reportExplanation: 'Kapitalisasi peralatan & aset personal non-likuid (1620) dengan penyusutan garis lurus di Neraca.',
    sourceSheet: 'Assets: Non-liquid',
  },
  // Liabilities (Debt Payoff types from Setup)
  {
    id: 'pwm-lia-multifinance',
    name: 'Pelunasan Utang Multifinance',
    section: 'liability',
    transactionType: 'liability',
    targetParentId: 'grp-kewajiban-jangka-panjang',
    targetParentLabel: 'Kewajiban & Utang > Pinjaman & Pokok KPR',
    coaCode: '2320',
    reportExplanation: 'Mengurangi saldo Utang Multifinance & Leasing (2320) di Neraca.',
    sourceSheet: '⚙️ Setup · Debt Payoff',
  },
  {
    id: 'pwm-lia-personal',
    name: 'Pelunasan Utang Personal',
    section: 'liability',
    transactionType: 'liability',
    targetParentId: 'grp-kewajiban-jangka-panjang',
    targetParentLabel: 'Kewajiban & Utang > Pinjaman & Pokok KPR',
    coaCode: '2330',
    reportExplanation: 'Mengurangi saldo Utang Personal & Keluarga (2330) di Neraca.',
    sourceSheet: '⚙️ Setup · Debt Payoff',
  },
];

export const PWM_SETUP_CATALOG_ADDITIONS: SetupReferenceCatalogAdditions = {
  debtCategories: ['Utang Multifinance / Leasing', 'Utang Personal'],
  investmentCategories: ['Deposito Berjangka', 'P2P Lending'],
  fixedAssetCategories: [
    { name: 'Aset Personal & Peralatan', defaultAnnualRatePct: -15 },
  ],
};

export function getBuiltInPwmSetupReferencePack(): ParsedSetupSheetResult {
  return {
    sourceName: 'Template Personal Wealth Management (Referensi ⚙️ Setup)',
    detectedFormat: 'pwm-setup-grid',
    isReadmeOnly: false,
    coas: PWM_SETUP_REFERENCE_COAS.map((c) => ({ ...c })),
    categories: PWM_SETUP_REFERENCE_CATEGORIES.map((c) => ({ ...c })),
    catalogAdditions: {
      debtCategories: [...PWM_SETUP_CATALOG_ADDITIONS.debtCategories],
      investmentCategories: [...PWM_SETUP_CATALOG_ADDITIONS.investmentCategories],
      fixedAssetCategories: PWM_SETUP_CATALOG_ADDITIONS.fixedAssetCategories.map((f) => ({ ...f })),
    },
  };
}

/**
 * RFC-4180 compliant CSV / TSV parser supporting multiline quoted cells and auto delimiter detection.
 */
export function parseDelimitedRows(rawText: string): string[][] {
  const clean = (rawText || '').replace(/^\uFEFF/, '');
  if (!clean.trim()) return [];

  // Auto-detect delimiter from first non-empty line outside quotes
  const sampleLine = clean.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
  const tabCount = (sampleLine.match(/\t/g) || []).length;
  const semiCount = (sampleLine.match(/;/g) || []).length;
  const commaCount = (sampleLine.match(/,/g) || []).length;
  const delimiter =
    tabCount > commaCount && tabCount >= semiCount
      ? '\t'
      : semiCount > commaCount
      ? ';'
      : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    const next = clean[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows;
}

function inferCategoryPlacement(
  section: SetupSheetSection,
  itemName: string,
  explicitCoaCode?: string
): {
  transactionType: NonNullable<CategoryNode['transactionType']>;
  targetParentId: string;
  targetParentLabel: string;
  coaCode: string;
  reportExplanation: string;
} {
  const lower = itemName.toLowerCase();
  const cleanCoa =
    explicitCoaCode && /^\d{4}$/.test(explicitCoaCode.trim())
      ? explicitCoaCode.trim()
      : undefined;

  if (section === 'income') {
    const isFixed = /\b(gaji|salary|tunjangan|thr|pensiun)\b/.test(lower);
    const isInv = /\b(dividen|kupon|bunga|deposito|p2p|saham|reksadana|invest)\b/.test(lower);
    const isBiz = /\b(bisnis|usaha|freelance|proyek|komisi|side)\b/.test(lower);
    return {
      transactionType: 'income',
      targetParentId: isFixed
        ? 'grp-pendapatan-tetap'
        : isInv
        ? 'subgrp-pendapatan-bank'
        : 'subgrp-pendapatan-lainnya',
      targetParentLabel: isFixed
        ? 'Pendapatan > Pendapatan Tetap'
        : isInv
        ? 'Pendapatan > Pendapatan Tidak Tetap > Pendapatan Bank'
        : 'Pendapatan > Pendapatan Tidak Tetap > Pendapatan Lainnya',
      coaCode: cleanCoa || (isFixed ? '4100' : isInv ? '4300' : isBiz ? '4200' : '4400'),
      reportExplanation: 'Kategori pemasukan tambahan dari sheet Setup yang masuk ke Laporan Laba-Rugi.',
    };
  }

  if (section === 'saving') {
    return {
      transactionType: 'saving',
      targetParentId: 'grp-dana-darurat',
      targetParentLabel: 'Aset & Alokasi Kekayaan > Tabungan & Dana Darurat',
      coaCode: cleanCoa || '1400',
      reportExplanation: 'Alokasi tabungan tambahan dari sheet Setup pada pos Tabungan/Dana Darurat (1400) di Neraca.',
    };
  }

  if (section === 'investment') {
    const isFixedInc = /\b(obligasi|sbn|bond|deposito|deposit|p2p)\b/.test(lower);
    const isBiz = /\b(bisnis|usaha|business)\b/.test(lower);
    return {
      transactionType: 'investment',
      targetParentId: 'grp-investasi-aset',
      targetParentLabel: 'Aset & Alokasi Kekayaan > Portofolio Investasi',
      coaCode: cleanCoa || (isFixedInc ? '1520' : isBiz ? '1530' : '1500'),
      reportExplanation: 'Instrumen investasi tambahan dari sheet Setup pada pos Portofolio Investasi di Neraca.',
    };
  }

  if (section === 'asset') {
    const isPiutang = /\b(piutang|receivable)\b/.test(lower);
    return {
      transactionType: 'asset',
      targetParentId: isPiutang ? 'grp-kas-bank' : 'grp-aset-tetap',
      targetParentLabel: isPiutang
        ? 'Aset & Alokasi Kekayaan > Kas, Bank & Transfer Internal'
        : 'Aset & Alokasi Kekayaan > Aset Tetap & Properti',
      coaCode: cleanCoa || (isPiutang ? '1250' : '1610'),
      reportExplanation: 'Kategori aset tambahan dari sheet Setup pada Neraca.',
    };
  }

  if (section === 'liability' || section === 'debt-category') {
    const isCc = /\b(kartu\s*kredit|credit\s*card|cc)\b/.test(lower);
    const isPl = /\b(paylater|fintech|pinjol|kredivo|akulaku|spaylater|spinjam)\b/.test(lower);
    const isMulti = /\b(multifinance|leasing|kendaraan|mobil|motor)\b/.test(lower);
    const isPersonal = /\b(personal|keluarga|teman)\b/.test(lower);
    return {
      transactionType: 'liability',
      targetParentId: isCc || isPl ? 'grp-kewajiban-lancar' : 'grp-kewajiban-jangka-panjang',
      targetParentLabel:
        isCc || isPl
          ? 'Kewajiban & Utang > Kartu Kredit & PayLater'
          : 'Kewajiban & Utang > Pinjaman & Pokok KPR',
      coaCode:
        cleanCoa ||
        (isCc ? '2100' : isPl ? '2200' : isMulti ? '2320' : isPersonal ? '2330' : '2300'),
      reportExplanation: 'Kewajiban tambahan dari sheet Setup pada pos Utang di Neraca.',
    };
  }

  // Expense classification
  if (/\b(makan|minum|kopi|kuliner|food|grocer|dapur)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-kebutuhan-pribadi',
      targetParentLabel: 'Pengeluaran > Kebutuhan Pribadi',
      coaCode: cleanCoa || '5100',
      reportExplanation: 'Beban konsumsi tambahan dari sheet Setup (5100) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(rumah|sewa|kos|kontrak|housing|rent|properti|ipl)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-kebutuhan-rumah-tangga',
      targetParentLabel: 'Pengeluaran > Kebutuhan Rumah Tangga',
      coaCode: cleanCoa || '5350',
      reportExplanation: 'Beban perumahan & hunian dari sheet Setup (5350) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(listrik|air|internet|wifi|pulsa|utilitas|utilities|tagihan|bill)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-kebutuhan-rumah-tangga',
      targetParentLabel: 'Pengeluaran > Kebutuhan Rumah Tangga',
      coaCode: cleanCoa || '5300',
      reportExplanation: 'Beban utilitas & tagihan dari sheet Setup (5300) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(transport|bensin|bbm|tol|parkir|ojek|commute|kendaraan|servis)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-transportasi',
      targetParentLabel: 'Pengeluaran > Transportasi',
      coaCode: cleanCoa || '5400',
      reportExplanation: 'Beban transportasi dari sheet Setup (5400) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(asuransi|insurance|proteksi|premi)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-kesehatan',
      targetParentLabel: 'Pengeluaran > Kesehatan',
      coaCode: cleanCoa || '5650',
      reportExplanation: 'Beban premi asuransi dari sheet Setup (5650) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(kesehatan|dokter|obat|medis|health|rs|klinik|gym|olahraga)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-kesehatan',
      targetParentLabel: 'Pengeluaran > Kesehatan',
      coaCode: cleanCoa || '5600',
      reportExplanation: 'Beban kesehatan & medis dari sheet Setup (5600) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(pakaian|baju|fashion|apparel|clothing|sepatu|grooming|skincare)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-kebutuhan-pribadi',
      targetParentLabel: 'Pengeluaran > Kebutuhan Pribadi',
      coaCode: cleanCoa || '5250',
      reportExplanation: 'Beban pakaian & penampilan dari sheet Setup (5250) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(hiburan|entertainment|streaming|hobi|libur|travel|nonton|game)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-kebutuhan-pribadi',
      targetParentLabel: 'Pengeluaran > Kebutuhan Pribadi',
      coaCode: cleanCoa || '5500',
      reportExplanation: 'Beban hiburan & gaya hidup dari sheet Setup (5500) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(pendidikan|education|kursus|sekolah|kuliah|buku|seminar|les)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-sosial',
      targetParentLabel: 'Pengeluaran > Sosial & Pendidikan',
      coaCode: cleanCoa || '5700',
      reportExplanation: 'Beban pendidikan & pengembangan diri dari sheet Setup (5700) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(sosial|zakat|donasi|sedekah|amal|charity|hadiah|orang\s*tua|keluarga)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-sosial',
      targetParentLabel: 'Pengeluaran > Sosial & Pendidikan',
      coaCode: cleanCoa || '5750',
      reportExplanation: 'Beban sosial, zakat & donasi dari sheet Setup (5750) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(utang|hutang|cicilan|kredit|debt|angsuran|bunga)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-pengeluaran-lainnya',
      targetParentLabel: 'Pengeluaran > Pengeluaran Lainnya',
      coaCode: cleanCoa || '5800',
      reportExplanation: 'Beban angsuran/bunga utang dari sheet Setup (5800) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(admin|pajak|bank|fee|transfer)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-bank-finansial',
      targetParentLabel: 'Pengeluaran > Bank dan Finansial',
      coaCode: cleanCoa || '5910',
      reportExplanation: 'Biaya bank/administrasi dari sheet Setup (5910) di Laporan Laba-Rugi.',
    };
  }
  if (/\b(belanja|shopping|rumah\s*tangga|kebutuhan)\b/.test(lower)) {
    return {
      transactionType: 'expense',
      targetParentId: 'grp-belanja-online',
      targetParentLabel: 'Pengeluaran > Belanja Online',
      coaCode: cleanCoa || '5200',
      reportExplanation: 'Beban belanja harian/rumah tangga dari sheet Setup (5200) di Laporan Laba-Rugi.',
    };
  }

  return {
    transactionType: 'expense',
    targetParentId: 'grp-pengeluaran-lainnya',
    targetParentLabel: 'Pengeluaran > Pengeluaran Lainnya',
    coaCode: cleanCoa || '5900',
    reportExplanation: 'Beban operasional tambahan dari sheet Setup (5900) di Laporan Laba-Rugi.',
  };
}

function mapHeaderToSection(headerText: string): SetupSheetSection | null {
  const h = headerText
    .replace(/[⚙️📌📋💰💳🏦📊]+/g, '')
    .toLowerCase()
    .trim();
  if (!h || h.length > 36) return null;
  if (
    /^(income|expected\s+income|income\s+categor(y|ies)|pemasukan|pendapatan|kategori\s+pemasukan|kategori\s+pendapatan)$/.test(
      h
    )
  ) {
    return 'income';
  }
  if (
    /^(expense|expenses|expense\s+categor(y|ies)|pengeluaran|beban|kategori\s+pengeluaran)$/.test(
      h
    )
  ) {
    return 'expense';
  }
  if (
    /^(saving|savings|saving\s+categor(y|ies)|savings\s+categor(y|ies)|tabungan|kategori\s+tabungan)$/.test(
      h
    )
  ) {
    return 'saving';
  }
  if (
    /^(investment|investments|investment\s+categor(y|ies)|investasi|kategori\s+investasi)$/.test(
      h
    )
  ) {
    return 'investment';
  }
  if (
    /^(debt|debts|debt\s+payoff|debt\s+categor(y|ies)|liability|liabilities|utang|hutang|kewajiban|kategori\s+utang)$/.test(
      h
    )
  ) {
    return 'liability';
  }
  if (
    /^(asset|assets|asset\s+categor(y|ies)|aset|kategori\s+aset)$/.test(h)
  ) {
    return 'asset';
  }
  return null;
}

function isCheckboxToken(val: string): boolean {
  const upper = val.trim().toUpperCase();
  return upper === 'TRUE' || upper === 'FALSE' || upper === '☑' || upper === '☐' || upper === 'YES' || upper === 'NO';
}

function isIgnoredSetupCell(val: string): boolean {
  const clean = val.trim();
  if (!clean || clean.length < 2 || clean.length > 64) return true;
  if (isCheckboxToken(clean)) return true;
  if (/^[\d.,\sRp%+-]+$/.test(clean)) return true;
  const lower = clean.toLowerCase();
  const noiseLabels = new Set([
    'category',
    'kategori',
    'active',
    'aktif',
    'status',
    'type',
    'tipe',
    'name',
    'nama',
    'account',
    'akun',
    'starting balance',
    'provider',
    'description',
    'keterangan',
    'notes',
    'catatan',
    'add manually',
    'manual',
    'total',
    'income',
    'expense',
    'expenses',
    'saving',
    'savings',
    'investment',
    'investments',
    'debt payoff',
    'debts',
    'debt',
    'setup',
    '⚙️ setup',
  ]);
  return noiseLabels.has(lower);
}

/**
 * Parses an exported CSV/TSV from the user's Google Sheets `⚙️ Setup` tab
 * (supporting both side-by-side multi-column Setup layouts with TRUE/FALSE checkboxes
 * and standard vertical tabular CSVs), or detects if the file is the READ-ME tab.
 */
export function parseSetupSheetCsvText(
  rawText: string,
  sourceName = 'Sheet Setup'
): ParsedSetupSheetResult {
  const rows = parseDelimitedRows(rawText);
  if (rows.length === 0) {
    return {
      sourceName,
      detectedFormat: 'unknown',
      isReadmeOnly: false,
      notice: 'File kosong atau tidak berisi baris data yang dapat dibaca.',
      coas: [],
      categories: [],
      catalogAdditions: { debtCategories: [], investmentCategories: [], fixedAssetCategories: [] },
    };
  }

  // Detect if user uploaded the READ-ME guide sheet (single-tab CSV export of sheet 1)
  const joinedPreview = rows
    .slice(0, 12)
    .flat()
    .join(' ')
    .toLowerCase();
  if (
    joinedPreview.includes('read-me') &&
    joinedPreview.includes('personal wealth management') &&
    joinedPreview.includes('make your own editable copy')
  ) {
    const builtIn = getBuiltInPwmSetupReferencePack();
    return {
      ...builtIn,
      sourceName,
      detectedFormat: 'readme-guide',
      isReadmeOnly: true,
      notice:
        'File CSV yang diunggah berisi tab "READ-ME" (Google Sheets hanya mengekspor 1 tab aktif saat diunduh sebagai CSV). Referensi struktur ⚙️ Setup bawaan template Personal Wealth Management telah disiapkan di bawah, atau Anda dapat mengekspor tab "⚙️ Setup" langsung sebagai CSV untuk memuat baris kustom Anda.',
    };
  }

  // Case 1: Check for standard vertical tabular CSV (Type/Section, Category/Name, optional COA Code)
  const headerIdx = rows.findIndex((r) => {
    const lowerCells = r.map((c) => c.toLowerCase().trim());
    const hasCat = lowerCells.some((c) =>
      ['category', 'kategori', 'nama kategori', 'name', 'nama', 'coa name', 'nama akun'].includes(c)
    );
    const hasTypeOrCode = lowerCells.some((c) =>
      ['type', 'tipe', 'section', 'bagian', 'jenis', 'code', 'kode', 'coa', 'coa code', 'kode coa'].includes(c)
    );
    return hasCat && hasTypeOrCode;
  });

  if (headerIdx !== -1) {
    const header = rows[headerIdx].map((c) => c.toLowerCase().trim());
    const codeCol = header.findIndex((c) =>
      ['code', 'kode', 'coa', 'coa code', 'kode coa'].includes(c)
    );
    const nameCol = header.findIndex((c) =>
      ['category', 'kategori', 'nama kategori', 'name', 'nama', 'coa name', 'nama akun'].includes(c)
    );
    const typeCol = header.findIndex((c) =>
      ['type', 'tipe', 'section', 'bagian', 'jenis'].includes(c)
    );
    const descCol = header.findIndex((c) =>
      ['description', 'deskripsi', 'keterangan', 'notes'].includes(c)
    );
    const activeCol = header.findIndex((c) =>
      ['active', 'aktif', 'enabled', 'checked', 'status'].includes(c)
    );

    const parsedCoas: SetupReferenceCoaItem[] = [];
    const parsedCats: SetupReferenceCategoryItem[] = [];
    const seenCatNames = new Set<string>();
    const seenCoaCodes = new Set<string>();

    const isCoaTable =
      codeCol !== -1 &&
      header.some((c) => ['coa name', 'nama akun', 'normal balance', 'saldo normal'].includes(c));

    for (let r = headerIdx + 1; r < rows.length; r += 1) {
      const row = rows[r];
      const rawName = nameCol !== -1 ? (row[nameCol] || '').trim() : '';
      if (!rawName || isIgnoredSetupCell(rawName)) continue;

      const rawCode = codeCol !== -1 ? (row[codeCol] || '').trim() : '';
      const rawType = typeCol !== -1 ? (row[typeCol] || '').trim() : '';
      const rawDesc = descCol !== -1 ? (row[descCol] || '').trim() : '';
      const rawActive = activeCol !== -1 ? (row[activeCol] || '').trim().toUpperCase() : '';
      const checkedInSheet = rawActive ? rawActive === 'TRUE' || rawActive === 'YES' || rawActive === '1' || rawActive === 'AKTIF' : true;

      if (isCoaTable && /^\d{4}$/.test(rawCode)) {
        if (seenCoaCodes.has(rawCode)) continue;
        seenCoaCodes.add(rawCode);
        const firstDigit = rawCode[0];
        const category: AccountCOA['category'] =
          firstDigit === '1'
            ? 'Asset'
            : firstDigit === '2'
            ? 'Liability'
            : firstDigit === '3'
            ? 'Equity'
            : firstDigit === '4'
            ? 'Income'
            : 'Expense';
        const normalBalance: AccountCOA['normalBalance'] =
          category === 'Asset' || category === 'Expense' ? 'Debet' : 'Kredit';
        parsedCoas.push({
          code: rawCode,
          name: rawName,
          category,
          normalBalance,
          description: rawDesc || `Akun COA tambahan dari ${sourceName}`,
          sourceSheet: sourceName,
        });
      } else {
        const section: SetupSheetSection =
          mapHeaderToSection(rawType) || 'expense';
        const norm = rawName.toLowerCase();
        if (seenCatNames.has(norm)) continue;
        seenCatNames.add(norm);

        const placement = inferCategoryPlacement(section, rawName, rawCode);
        parsedCats.push({
          id: `csv-cat-${r}-${norm.replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
          name: rawName,
          section,
          transactionType: placement.transactionType,
          targetParentId: placement.targetParentId,
          targetParentLabel: placement.targetParentLabel,
          coaCode: placement.coaCode,
          reportExplanation: rawDesc || placement.reportExplanation,
          sourceSheet: sourceName,
          checkedInSheet,
        });
      }
    }

    if (parsedCoas.length > 0 || parsedCats.length > 0) {
      return {
        sourceName,
        detectedFormat: 'tabular-csv',
        isReadmeOnly: false,
        coas: parsedCoas,
        categories: parsedCats,
        catalogAdditions: {
          debtCategories: parsedCats
            .filter((c) => c.section === 'liability')
            .map((c) => c.name),
          investmentCategories: parsedCats
            .filter((c) => c.section === 'investment')
            .map((c) => c.name),
          fixedAssetCategories: [],
        },
      };
    }
  }

  // Case 2: Side-by-side Google Sheets `⚙️ Setup` layout
  // Detect columns whose header cells match Income / Expense / Saving / Investment / Debt Payoff / Asset
  const sectionColumns: Array<{
    headerRow: number;
    colIndex: number;
    section: SetupSheetSection;
    checkboxColIndex: number | null;
  }> = [];

  for (let r = 0; r < Math.min(rows.length, 30); r += 1) {
    const row = rows[r];
    for (let c = 0; c < row.length; c += 1) {
      const mapped = mapHeaderToSection(row[c] || '');
      if (!mapped) continue;
      // Avoid duplicating the exact same column
      if (sectionColumns.some((sc) => sc.colIndex === c)) continue;

      // Check whether column c-1 or c+1 holds TRUE/FALSE checkboxes in subsequent rows
      let checkboxColIndex: number | null = null;
      const sampleRows = rows.slice(r + 1, Math.min(rows.length, r + 15));
      const leftChecks = sampleRows.filter((sr) => isCheckboxToken(sr[c - 1] || '')).length;
      const rightChecks = sampleRows.filter((sr) => isCheckboxToken(sr[c + 1] || '')).length;
      const selfChecks = sampleRows.filter((sr) => isCheckboxToken(sr[c] || '')).length;

      let valueColIndex = c;
      if (selfChecks >= 2 && sampleRows.some((sr) => !isIgnoredSetupCell(sr[c + 1] || ''))) {
        checkboxColIndex = c;
        valueColIndex = c + 1;
      } else if (leftChecks >= 2) {
        checkboxColIndex = c - 1;
      } else if (rightChecks >= 2) {
        checkboxColIndex = c + 1;
      }

      sectionColumns.push({
        headerRow: r,
        colIndex: valueColIndex,
        section: mapped,
        checkboxColIndex,
      });
    }
  }

  if (sectionColumns.length > 0) {
    const parsedCats: SetupReferenceCategoryItem[] = [];
    const seenNames = new Set<string>();
    const neededCoaCodes = new Set<string>();

    for (const sc of sectionColumns) {
      for (let r = sc.headerRow + 1; r < rows.length; r += 1) {
        const row = rows[r];
        const rawVal = (row[sc.colIndex] || '').trim();
        if (isIgnoredSetupCell(rawVal)) continue;

        // Stop scanning column if another section header begins below it (never break on checkboxed data rows)
        const hasRowCheckbox =
          sc.checkboxColIndex !== null &&
          isCheckboxToken(row[sc.checkboxColIndex] || '');
        if (!hasRowCheckbox && mapHeaderToSection(rawVal)) break;

        const norm = rawVal.toLowerCase();
        if (seenNames.has(norm)) continue;
        seenNames.add(norm);

        let checkedInSheet = true;
        if (sc.checkboxColIndex !== null) {
          const checkCell = (row[sc.checkboxColIndex] || '').trim().toUpperCase();
          if (checkCell === 'FALSE' || checkCell === '☐' || checkCell === 'NO') {
            checkedInSheet = false;
          }
        }

        const placement = inferCategoryPlacement(sc.section, rawVal);
        neededCoaCodes.add(placement.coaCode);

        parsedCats.push({
          id: `setup-${sc.section}-${r}-${norm.replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`,
          name: rawVal,
          section: sc.section,
          transactionType: placement.transactionType,
          targetParentId: placement.targetParentId,
          targetParentLabel: placement.targetParentLabel,
          coaCode: placement.coaCode,
          reportExplanation: placement.reportExplanation,
          sourceSheet: `${sourceName} · ${sc.section}`,
          checkedInSheet,
        });
      }
    }

    // Include matching additive COAs from our PWM pack when referenced by parsed items
    const matchingCoas = PWM_SETUP_REFERENCE_COAS.filter((c) =>
      neededCoaCodes.has(c.code)
    );

    if (parsedCats.length > 0) {
      return {
        sourceName,
        detectedFormat: 'pwm-setup-grid',
        isReadmeOnly: false,
        coas: matchingCoas,
        categories: parsedCats,
        catalogAdditions: {
          debtCategories: parsedCats
            .filter((c) => c.section === 'liability')
            .map((c) => c.name),
          investmentCategories: parsedCats
            .filter((c) => c.section === 'investment')
            .map((c) => c.name),
          fixedAssetCategories: [],
        },
      };
    }
  }

  return {
    sourceName,
    detectedFormat: 'unknown',
    isReadmeOnly: false,
    notice:
      'Kolom standar sheet Setup (Income, Expense, Saving, Investment, Debt Payoff, atau Type/Category) belum terdeteksi di file ini. Pastikan Anda mengekspor tab "⚙️ Setup" ke format CSV/TSV.',
    coas: [],
    categories: [],
    catalogAdditions: { debtCategories: [], investmentCategories: [], fixedAssetCategories: [] },
  };
}

/**
 * Strictly additive COA merge: NEVER edits, renames, or deletes existing COA records.
 */
export function mergeAdditiveCoaList(
  currentCoaList: AccountCOA[],
  candidates: SetupReferenceCoaItem[]
): {
  nextCoaList: AccountCOA[];
  addedItems: AccountCOA[];
  skippedItems: SetupReferenceCoaItem[];
} {
  const existingCodes = new Set(currentCoaList.map((c) => c.code.trim()));
  const existingNames = new Set(
    currentCoaList.map((c) => c.name.toLowerCase().trim())
  );

  const addedItems: AccountCOA[] = [];
  const skippedItems: SetupReferenceCoaItem[] = [];

  for (const cand of candidates) {
    const cleanCode = String(cand.code || '').trim();
    const cleanName = String(cand.name || '').trim();
    if (!/^\d{4}$/.test(cleanCode) || !cleanName) {
      skippedItems.push(cand);
      continue;
    }
    if (existingCodes.has(cleanCode) || existingNames.has(cleanName.toLowerCase())) {
      skippedItems.push(cand);
      continue;
    }

    const newEntry: AccountCOA = {
      code: cleanCode,
      name: cleanName,
      category: cand.category,
      normalBalance: cand.normalBalance,
      description: cand.description.trim() || `Referensi tambahan dari ${cand.sourceSheet}`,
    };
    addedItems.push(newEntry);
    existingCodes.add(cleanCode);
    existingNames.add(cleanName.toLowerCase());
  }

  const nextCoaList =
    addedItems.length > 0
      ? [...currentCoaList, ...addedItems].sort((a, b) => a.code.localeCompare(b.code))
      : currentCoaList;

  return { nextCoaList, addedItems, skippedItems };
}

function findRootFallbackId(
  txType: NonNullable<CategoryNode['transactionType']>
): string {
  switch (txType) {
    case 'income':
      return 'type-income';
    case 'expense':
      return 'type-expense';
    case 'liability':
      return 'type-liability';
    case 'equity':
      return 'type-equity';
    case 'saving':
    case 'investment':
    case 'asset':
    default:
      return 'type-asset';
  }
}

function insertNodeUnderParent(
  nodes: CategoryNode[],
  parentId: string,
  newNode: CategoryNode
): { updated: CategoryNode[]; inserted: boolean } {
  let inserted = false;
  const updated = nodes.map((node) => {
    if (node.id === parentId) {
      inserted = true;
      return {
        ...node,
        children: [...(node.children || []), newNode],
      };
    }
    if (node.children && node.children.length > 0) {
      const childRes = insertNodeUnderParent(node.children, parentId, newNode);
      if (childRes.inserted) {
        inserted = true;
        return { ...node, children: childRes.updated };
      }
    }
    return node;
  });
  return { updated, inserted };
}

/**
 * Strictly additive Category Hierarchy merge: NEVER alters, renames, or deletes existing nodes.
 * Inserts only new items (checked case-insensitively across the entire hierarchy) under their
 * matched parent group or root type node.
 */
export function mergeAdditiveCategories(
  currentCategories: CategoryNode[],
  candidates: SetupReferenceCategoryItem[]
): {
  nextCategories: CategoryNode[];
  addedItems: SetupReferenceCategoryItem[];
  skippedItems: SetupReferenceCategoryItem[];
} {
  const flatExisting = flattenCategoryHierarchy(currentCategories);
  const existingNames = new Set(
    flatExisting.map((n) => n.name.toLowerCase().trim())
  );

  let workingTree: CategoryNode[] = JSON.parse(JSON.stringify(currentCategories));
  const addedItems: SetupReferenceCategoryItem[] = [];
  const skippedItems: SetupReferenceCategoryItem[] = [];

  for (const cand of candidates) {
    const cleanName = String(cand.name || '').trim();
    if (!cleanName || existingNames.has(cleanName.toLowerCase())) {
      skippedItems.push(cand);
      continue;
    }

    const newNode: CategoryNode = {
      id: `cat-ref-${cand.id.replace(/[^a-z0-9-]/gi, '').slice(0, 28)}-${Math.random()
        .toString(36)
        .substring(2, 6)}`,
      name: cleanName,
      type: 'item',
      transactionType: cand.transactionType,
      coaCode: cand.coaCode,
      reportExplanation: cand.reportExplanation,
      parentId: cand.targetParentId,
    };

    let attempt = insertNodeUnderParent(workingTree, cand.targetParentId, newNode);
    if (!attempt.inserted) {
      const fallbackParentId = findRootFallbackId(cand.transactionType);
      newNode.parentId = fallbackParentId;
      attempt = insertNodeUnderParent(workingTree, fallbackParentId, newNode);
    }

    if (attempt.inserted) {
      workingTree = attempt.updated;
      existingNames.add(cleanName.toLowerCase());
      addedItems.push(cand);
    } else {
      skippedItems.push(cand);
    }
  }

  return {
    nextCategories: addedItems.length > 0 ? workingTree : currentCategories,
    addedItems,
    skippedItems,
  };
}

/**
 * Strictly additive merge for MasterReferenceCatalog (debt, investment, fixed-asset categories).
 */
export function mergeAdditiveReferenceCatalog(
  currentCatalog: MasterReferenceCatalog,
  additions: SetupReferenceCatalogAdditions
): {
  nextCatalog: MasterReferenceCatalog;
  addedCount: number;
} {
  let addedCount = 0;

  const existingDebt = new Set(currentCatalog.debtCategories.map((d) => d.toLowerCase().trim()));
  const newDebts = additions.debtCategories
    .map((d) => d.trim())
    .filter((d) => d && !existingDebt.has(d.toLowerCase()));
  addedCount += newDebts.length;

  const existingInv = new Set(
    currentCatalog.investmentCategories.map((i) => i.toLowerCase().trim())
  );
  const newInvs = additions.investmentCategories
    .map((i) => i.trim())
    .filter((i) => i && !existingInv.has(i.toLowerCase()));
  addedCount += newInvs.length;

  const existingFixed = new Set(
    currentCatalog.fixedAssetCategories.map((f) => f.name.toLowerCase().trim())
  );
  const newFixed = additions.fixedAssetCategories.filter(
    (f) => f.name.trim() && !existingFixed.has(f.name.toLowerCase().trim())
  );
  addedCount += newFixed.length;

  if (addedCount === 0) {
    return { nextCatalog: currentCatalog, addedCount: 0 };
  }

  return {
    nextCatalog: {
      ...currentCatalog,
      debtCategories: [...currentCatalog.debtCategories, ...newDebts],
      investmentCategories: [...currentCatalog.investmentCategories, ...newInvs],
      fixedAssetCategories: [...currentCatalog.fixedAssetCategories, ...newFixed],
    },
    addedCount,
  };
}
