import jsPDF from 'jspdf';
import {
  Account,
  CategoryBudget,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  Transaction,
} from '../types';
import {
  CategoryNode,
  resolveDisplayCategoryName,
} from '../categoryHierarchy';
import {
  calculateBalanceSheet,
  calculateCashFlowStatement,
  calculateCustomerAdvancesLiability,
  calculateFixedAssetValuation,
  calculatePendingReceivables,
  classifyTransaction,
  isOperatingExpense,
  isOperatingIncome,
  normalizeAbsAmount,
  syncKprDebtsToFixedAssets,
  toLocalYYYYMMDD,
} from './accountingEngine';
import { calculateCategoryLedgerBalances } from './categoryLedgerBalances';
import { getInvestmentEffectiveMarketValue } from './goldPricing';
import { formatterIDR } from './formatters';

export interface SptAssetRow {
  kodeHarta: string;
  namaHarta: string;
  tahunPerolehan: string;
  hargaPerolehan: number;
  nilaiSaatIni: number;
  keterangan: string;
}

export interface SptLiabilityRow {
  kodeUtang: string;
  namaPemberiPinjaman: string;
  alamatPemberiPinjaman: string;
  tahunPeminjaman: string;
  jumlahUtangAkhirTahun: number;
  keterangan: string;
}

export interface SptTahunanSummary {
  taxYear: number;
  assets: SptAssetRow[];
  liabilities: SptLiabilityRow[];
  totalHargaPerolehanHarta: number;
  totalNilaiSaatIniHarta: number;
  totalUtangAkhirTahun: number;
  netHartaSpt: number;
  estimatedAnnualOperatingIncome: number;
  estimatedAnnualOperatingExpense: number;
}

export interface CompleteExcelWorkbookInput {
  ownerName: string;
  taxYear?: number;
  transactions: Transaction[];
  accounts: Account[];
  masterCategories?: CategoryNode[];
  /** @deprecated Legacy optional parameter retained for backward compatibility; ignored in Category-only engine */
  journalLines?: unknown[];
  /** @deprecated Legacy optional parameter retained for backward compatibility; ignored in Category-only engine */
  coaList?: unknown[];
  budgets: CategoryBudget[];
  debts: Debt[];
  investments: InvestmentAsset[];
  fixedAssets: FixedAsset[];
  emergencyTransactions: EmergencyFundTransaction[];
}

function extractYear(dateStr?: string, fallbackYear: number = new Date().getFullYear()): string {
  const m = /^(\d{4})/.exec((dateStr || '').trim());
  return m ? m[1] : String(fallbackYear);
}

function mapAccountToDjpKodeHarta(acc: Account): string {
  if (acc.type === 'cash') return '011 - Uang Tunai';
  if (acc.type === 'e-wallet') return '013 - Giro / E-Wallet';
  return '012 - Tabungan';
}

function mapInvestmentToDjpKodeHarta(inv: InvestmentAsset): string {
  const cat = (inv.category || '').toLowerCase();
  if (cat.includes('emas') || cat.includes('logam mulia') || cat.includes('gold')) {
    return '051 - Logam Mulia (Emas)';
  }
  if (cat.includes('saham') || cat.includes('stock') || cat.includes('equity')) {
    return '031 - Saham yang Dibeli untuk Dijual Kembali';
  }
  if (cat.includes('reksa') || cat.includes('mutual') || cat.includes('etf')) {
    return '036 - Reksa Dana';
  }
  if (cat.includes('obligasi') || cat.includes('sbn') || cat.includes('ori') || cat.includes('sukuk')) {
    return '033 - Obligasi Pemerintah / SBN';
  }
  if (cat.includes('deposito')) {
    return '014 - Deposito';
  }
  return '039 - Investasi Lainnya';
}

function mapFixedAssetToDjpKodeHarta(fa: FixedAsset): string {
  const cat = (fa.category || '').toLowerCase();
  if (cat.includes('properti') || cat.includes('tanah') || cat.includes('rumah') || cat.includes('apartemen')) {
    return '061 - Tanah dan/atau Bangunan untuk Tempat Tinggal';
  }
  if (cat.includes('kendaraan') || cat.includes('mobil') || cat.includes('motor')) {
    return '043 - Mobil / Kendaraan Bermotor';
  }
  if (cat.includes('elektronik')) {
    return '055 - Peralatan Elektronik / Furnitur';
  }
  if (cat.includes('mesin') || cat.includes('usaha')) {
    return '049 - Alat Transportasi / Mesin Usaha Lainnya';
  }
  return '059 - Harta Bergerak Lainnya';
}

function mapDebtToDjpKodeUtang(debt: Debt): string {
  const cat = `${debt.category || ''} ${debt.name || ''}`.toLowerCase();
  if (cat.includes('kpr') || cat.includes('bank') || cat.includes('kta') || cat.includes('kkb')) {
    return '101 - Utang Bank / Lembaga Keuangan Bukan Bank (KPR/KTA)';
  }
  if (cat.includes('kartu kredit') || cat.includes('credit') || cat.includes('paylater') || cat.includes('spaylater') || cat.includes('kredivo')) {
    return '102 - Kartu Kredit / PayLater';
  }
  if (cat.includes('keluarga') || cat.includes('teman') || cat.includes('pribadi')) {
    return '103 - Utang Afiliasi / Pribadi';
  }
  return '109 - Utang Lainnya';
}

/**
 * Builds Indonesian DJP SPT Tahunan (Lampiran IV: Daftar Harta & Daftar Utang) summary
 * directly from live Nusantara Wealth data.
 */
export function buildSptTahunanSummary(params: {
  taxYear?: number;
  accounts: Account[];
  investments: InvestmentAsset[];
  fixedAssets: FixedAsset[];
  debts: Debt[];
  emergencyTransactions: EmergencyFundTransaction[];
  transactions: Transaction[];
}): SptTahunanSummary {
  const taxYear = params.taxYear || new Date().getFullYear();
  const assets: SptAssetRow[] = [];
  const liabilities: SptLiabilityRow[] = [];

  // 1. Liquid Accounts (Cash, Bank, E-Wallet) & Credit Cards/PayLater liabilities
  (params.accounts || []).forEach((acc) => {
    const isCredit = acc.type === 'credit-card' || acc.type === 'paylater';
    if (isCredit) {
      const owed = Math.max(0, Number(acc.usedLimit || 0));
      if (owed > 0) {
        liabilities.push({
          kodeUtang: '102 - Kartu Kredit / PayLater',
          namaPemberiPinjaman: acc.name,
          alamatPemberiPinjaman: 'Indonesia',
          tahunPeminjaman: extractYear(acc.openingDate, taxYear),
          jumlahUtangAkhirTahun: Math.round(owed),
          keterangan: `Limit ${formatterIDR.format(acc.creditLimit || 0)}${acc.accountNumber ? ` · No: ${acc.accountNumber}` : ''}`,
        });
      }
      return;
    }

    const bal = Math.max(0, Number(acc.currentBalance || 0));
    if (bal > 0) {
      const fxNote =
        acc.currency && acc.currency !== 'IDR' && acc.foreignBalance !== undefined
          ? ` · Valas ${acc.currency} ${acc.foreignBalance}`
          : '';
      assets.push({
        kodeHarta: mapAccountToDjpKodeHarta(acc),
        namaHarta: acc.name,
        tahunPerolehan: extractYear(acc.openingDate, taxYear),
        hargaPerolehan: Math.round(bal),
        nilaiSaatIni: Math.round(bal),
        keterangan: `${acc.type.toUpperCase()}${acc.accountNumber ? ` · Rek ${acc.accountNumber}` : ''}${fxNote}`,
      });
    }
  });

  // 2. Emergency Fund Liquid Balance
  const emergencyBalance = (params.emergencyTransactions || []).reduce(
    (sum, et) => sum + (et.type === 'addition' ? normalizeAbsAmount(et.amount) : -normalizeAbsAmount(et.amount)),
    0
  );
  if (emergencyBalance > 0) {
    assets.push({
      kodeHarta: '014 - Deposito / Dana Darurat Likuid',
      namaHarta: 'Dana Darurat Likuid',
      tahunPerolehan: String(taxYear),
      hargaPerolehan: Math.round(emergencyBalance),
      nilaiSaatIni: Math.round(emergencyBalance),
      keterangan: 'Akumulasi tabungan dana darurat likuid',
    });
  }

  // 2b. Pending Receivables / Talangan (synchronized 1:1 with Balance Sheet)
  const pendingReceivables = Math.round(calculatePendingReceivables(params.transactions || []));
  if (pendingReceivables > 0) {
    assets.push({
      kodeHarta: '021 - Piutang',
      namaHarta: 'Piutang & Talangan Belum Diganti',
      tahunPerolehan: String(taxYear),
      hargaPerolehan: pendingReceivables,
      nilaiSaatIni: pendingReceivables,
      keterangan: 'Akumulasi transaksi talangan/reimburse berstatus menunggu penggantian',
    });
  }

  // 3. Investments
  (params.investments || []).forEach((inv) => {
    const marketVal = Math.max(0, Math.round(getInvestmentEffectiveMarketValue(inv)));
    const costBasis = Math.max(0, Math.round(inv.initialCapital ?? inv.balance ?? marketVal));
    if (marketVal > 0 || costBasis > 0) {
      const qtyNote =
        inv.units && inv.unitName ? `${inv.units} ${inv.unitName}` : inv.category;
      assets.push({
        kodeHarta: mapInvestmentToDjpKodeHarta(inv),
        namaHarta: inv.name,
        tahunPerolehan: extractYear(inv.dateAdded, taxYear),
        hargaPerolehan: costBasis,
        nilaiSaatIni: marketVal,
        keterangan: `${inv.category} (${qtyNote})`,
      });
    }
  });

  // 4. Fixed Assets (including synced KPR properties)
  const syncedFixedAssets = syncKprDebtsToFixedAssets(params.fixedAssets || [], params.debts || []);
  syncedFixedAssets.forEach((fa) => {
    const val = calculateFixedAssetValuation(fa, params.debts || []);
    const cost = Math.max(0, Math.round(fa.purchasePrice || val.basisValue || 0));
    const currentBook = Math.max(0, Math.round(val.currentBookValue || 0));
    if (cost > 0 || currentBook > 0) {
      assets.push({
        kodeHarta: mapFixedAssetToDjpKodeHarta(fa),
        namaHarta: fa.name,
        tahunPerolehan: extractYear(fa.acquisitionDate, taxYear),
        hargaPerolehan: cost,
        nilaiSaatIni: currentBook,
        keterangan: fa.isKprLinked
          ? `Properti KPR · Ekuitas/Nilai Buku ${formatterIDR.format(currentBook)}`
          : fa.notes || fa.category,
      });
    }
  });

  // 5. Active Debts & KPR
  (params.debts || []).forEach((debt) => {
    const rem = Math.max(0, Math.round(debt.balance || 0));
    if (rem > 0) {
      liabilities.push({
        kodeUtang: mapDebtToDjpKodeUtang(debt),
        namaPemberiPinjaman: debt.name,
        alamatPemberiPinjaman: 'Indonesia',
        tahunPeminjaman: extractYear(debt.startDate, taxYear),
        jumlahUtangAkhirTahun: rem,
        keterangan: `${debt.category || 'Pinjaman'} · Bunga ${debt.interestRate || 0}% p.a.`,
      });
    }
  });

  // 5b. Customer Advances / Kewajiban Lancar Lainnya (synchronized 1:1 with Balance Sheet)
  const customerAdvances = Math.round(calculateCustomerAdvancesLiability(params.transactions || []));
  if (customerAdvances > 0) {
    liabilities.push({
      kodeUtang: '109 - Utang Lainnya',
      namaPemberiPinjaman: 'Uang Muka Diterima',
      alamatPemberiPinjaman: 'Indonesia',
      tahunPeminjaman: String(taxYear),
      jumlahUtangAkhirTahun: customerAdvances,
      keterangan: 'Uang muka pelanggan / pihak lain yang belum diakui sebagai pendapatan',
    });
  }

  // 6. Annual operating income & expense for taxYear
  const yearPrefix = `${taxYear}-`;
  let estimatedAnnualOperatingIncome = 0;
  let estimatedAnnualOperatingExpense = 0;
  (params.transactions || []).forEach((tx) => {
    if (!tx.date || !tx.date.startsWith(yearPrefix) || tx.isAdjustment) return;
    const amt = normalizeAbsAmount(tx.amount);
    if (isOperatingIncome(tx)) estimatedAnnualOperatingIncome += amt;
    else if (isOperatingExpense(tx)) estimatedAnnualOperatingExpense += amt;
  });

  const totalHargaPerolehanHarta = assets.reduce((s, r) => s + r.hargaPerolehan, 0);
  const totalNilaiSaatIniHarta = assets.reduce((s, r) => s + r.nilaiSaatIni, 0);
  const totalUtangAkhirTahun = liabilities.reduce((s, r) => s + r.jumlahUtangAkhirTahun, 0);

  return {
    taxYear,
    assets,
    liabilities,
    totalHargaPerolehanHarta,
    totalNilaiSaatIniHarta,
    totalUtangAkhirTahun,
    netHartaSpt: totalNilaiSaatIniHarta - totalUtangAkhirTahun,
    estimatedAnnualOperatingIncome,
    estimatedAnnualOperatingExpense,
  };
}

export type ExcelCell =
  | { value: string; fontWeight?: 'bold'; type: StringConstructor }
  | { value: number; fontWeight?: 'bold'; type: NumberConstructor }
  | { value: boolean; fontWeight?: 'bold'; type: BooleanConstructor };

export interface ExcelSheetDefinition {
  name: string;
  columns: Array<{ width: number }>;
  data: ExcelCell[][];
}

export interface ExcelWorkbookDefinition {
  SheetNames: string[];
  sheets: ExcelSheetDefinition[];
}

function autoFitColumns(rows: Array<Record<string, unknown>>): Array<{ width: number }> {
  if (!rows || rows.length === 0) return [{ width: 24 }];
  const headers = Object.keys(rows[0]);
  return headers.map((header) => {
    const maxLen = Math.max(
      header.length,
      ...rows.slice(0, 200).map((r) => String(r[header] ?? '').length)
    );
    return { width: Math.min(Math.max(maxLen + 3, 12), 46) };
  });
}

function appendJsonSheet(
  wb: ExcelWorkbookDefinition,
  sheetName: string,
  rows: Array<Record<string, unknown>>
): void {
  const safeRows = rows.length > 0 ? rows : [{ Info: 'Belum ada data tercatat pada sheet ini.' }];
  const headers = Object.keys(safeRows[0]);
  const headerRow: ExcelCell[] = headers.map((h) => ({
    value: h,
    fontWeight: 'bold',
    type: String,
  }));
  const bodyRows: ExcelCell[][] = safeRows.map((row) =>
    headers.map((h) => {
      const raw = row[h];
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        return { value: raw, type: Number };
      }
      if (typeof raw === 'boolean') {
        return { value: raw, type: Boolean };
      }
      return { value: raw === null || raw === undefined ? '' : String(raw), type: String };
    })
  );
  const safeName = sheetName.slice(0, 31);
  wb.SheetNames.push(safeName);
  wb.sheets.push({
    name: safeName,
    columns: autoFitColumns(safeRows),
    data: [headerRow, ...bodyRows],
  });
}

/**
 * Builds the 8-sheet Category-native Excel workbook definition (zero COA columns/sheets).
 */
export function buildCompleteExcelWorkbook(input: CompleteExcelWorkbookInput): ExcelWorkbookDefinition {
  const wb: ExcelWorkbookDefinition = { SheetNames: [], sheets: [] };
  const accNameMap = new Map((input.accounts || []).map((a) => [a.id, a.name]));

  const balanceSheet = calculateBalanceSheet(
    input.accounts,
    input.emergencyTransactions,
    input.investments,
    input.debts,
    input.fixedAssets,
    input.transactions
  );
  const cashFlow = calculateCashFlowStatement(
    input.transactions,
    input.accounts,
    input.masterCategories
  );
  const categoryLedger = calculateCategoryLedgerBalances({
    transactions: input.transactions,
    accounts: input.accounts,
    debts: input.debts,
    investments: input.investments,
    fixedAssets: input.fixedAssets,
    emergencyBalance: balanceSheet.emergencyAssets,
    masterCategories: input.masterCategories,
  });
  const spt = buildSptTahunanSummary({
    taxYear: input.taxYear,
    accounts: input.accounts,
    investments: input.investments,
    fixedAssets: input.fixedAssets,
    debts: input.debts,
    emergencyTransactions: input.emergencyTransactions,
    transactions: input.transactions,
  });

  // Sheet 1: Ringkasan Eksekutif
  const summaryRows = [
    { Indikator: 'Pemilik Pembukuan', Nilai: input.ownerName, Keterangan: 'Nusantara Wealth' },
    { Indikator: 'Tanggal Ekspor', Nilai: toLocalYYYYMMDD(), Keterangan: 'Format ISO YYYY-MM-DD' },
    { Indikator: 'Total Aset (Neraca)', Nilai: Math.round(balanceSheet.totalAssets), Keterangan: 'Kas + Dana Darurat + Piutang + Investasi + Aset Tetap' },
    { Indikator: 'Total Kewajiban (Utang & CC)', Nilai: Math.round(balanceSheet.totalLiabilities), Keterangan: 'Tagihan Kartu Kredit/PayLater + Pinjaman/KPR + Kewajiban Lancar' },
    { Indikator: 'Kekayaan Bersih (Ekuitas)', Nilai: Math.round(balanceSheet.equity), Keterangan: 'Total Aset - Total Kewajiban' },
    { Indikator: 'Kas & Bank Likuid', Nilai: Math.round(balanceSheet.liquidAssets), Keterangan: 'Saldo dompet tunai, bank, e-wallet' },
    { Indikator: 'Piutang / Talangan Aktif', Nilai: Math.round(balanceSheet.receivablesAssets || 0), Keterangan: 'Piutang usaha & talangan reimburse belum diganti' },
    { Indikator: 'Arus Kas Operasional Bersih', Nilai: Math.round(cashFlow.netOperating), Keterangan: 'Penerimaan kas operasional - pengeluaran kas operasional' },
    { Indikator: 'Arus Kas Investasi Bersih', Nilai: Math.round(cashFlow.netInvesting), Keterangan: 'Penjualan aset - pembelian investasi & aset tetap' },
    { Indikator: 'Arus Kas Pendanaan Bersih', Nilai: Math.round(cashFlow.netFinancing), Keterangan: 'Pencairan pinjaman/modal - pembayaran pokok utang' },
    { Indikator: 'Total Transaksi Tercatat', Nilai: input.transactions.length, Keterangan: 'Seluruh transaksi aktif & penyesuaian non-kas' },
    { Indikator: 'Total Kategori Beraktivitas', Nilai: categoryLedger.categoryRows.length, Keterangan: 'Rekap 1-to-1 berbasis Master Kategori (Single Source of Truth)' },
    {
      Indikator: 'Status Rekonsiliasi Dompet',
      Nilai: categoryLedger.isReconciled ? 'COCOK (Rp 0 Selisih)' : `SELISIH ${Math.round(categoryLedger.totalWalletVariance)}`,
      Keterangan: `${categoryLedger.walletReconciliations.length - categoryLedger.unreconciledWalletCount}/${categoryLedger.walletReconciliations.length} dompet cocok terhadap mutasi`,
    },
  ];
  appendJsonSheet(wb, 'Ringkasan Eksekutif', summaryRows);

  // Sheet 2: Transaksi
  const txRows = [...(input.transactions || [])]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((tx) => ({
      Tanggal: tx.date,
      Tipe: tx.type,
      Sifat_Transaksi: classifyTransaction(tx, input.masterCategories),
      Dompet: accNameMap.get(tx.accountId) || tx.accountId,
      Kategori: input.masterCategories
        ? resolveDisplayCategoryName(tx.categoryId, tx.category, input.masterCategories)
        : tx.category,
      ID_Kategori: tx.categoryId || '',
      Deskripsi: tx.description,
      Nominal_IDR: Math.round(normalizeAbsAmount(tx.amount)),
      Mata_Uang_Asal: tx.originalCurrency || 'IDR',
      Nominal_Asal: tx.originalAmount ?? Math.round(normalizeAbsAmount(tx.amount)),
      Kurs_Valas: tx.fxRateToIdr ?? 1,
      Talangan_Reimburse: tx.isReimbursable
        ? `${tx.reimbursementStatus === 'reimbursed' ? 'Sudah Diganti' : 'Menunggu'} (${tx.reimbursementCounterparty || '-'})`
        : 'Tidak',
      Bukti_Struk: tx.receiptImageDataUrl ? tx.receiptFileName || 'Terlampir' : 'Belum Ada',
    }));
  appendJsonSheet(wb, 'Transaksi', txRows);

  // Sheet 3: Rekap Kategori (Pengganti Buku Besar GL — 100% Kategori)
  const categorySummaryRows = categoryLedger.categoryRows.map((row) => ({
    Kelompok: row.section,
    Kategori: row.label,
    ID_Kategori: row.categoryId || '',
    Jumlah_Transaksi: row.txCount,
    Arus_Masuk_IDR: Math.round(row.inflow),
    Arus_Keluar_IDR: Math.round(row.outflow),
    Total_Bersih_IDR: Math.round(row.amount),
    Masuk_Laba_Rugi: row.affectsProfitLoss ? 'Ya' : 'Tidak (Alokasi Aset/Utang)',
  }));
  appendJsonSheet(wb, 'Rekap Kategori', categorySummaryRows);

  // Sheet 4: Rekonsiliasi Dompet (Verifikasi Saldo Kas/Bank/Kredit Jujur)
  const walletReconRows = categoryLedger.walletReconciliations.map((w) => ({
    Nama_Dompet: w.accountName,
    Tipe: w.accountType,
    Saldo_Awal_IDR: Math.round(w.startingBalance),
    Total_Masuk_IDR: Math.round(w.totalIn),
    Total_Keluar_IDR: Math.round(w.totalOut),
    Saldo_Terhitung_IDR: Math.round(w.calculatedBalance),
    Saldo_Tercatat_IDR: Math.round(w.recordedBalance),
    Selisih_IDR: Math.round(w.variance),
    Status: w.isReconciled ? 'COCOK' : 'PERLU CEK',
    Jumlah_Transaksi: w.txCount,
  }));
  appendJsonSheet(wb, 'Rekonsiliasi Dompet', walletReconRows);

  // Sheet 5: Neraca Keuangan
  const neracaRows = [
    { Kelompok: 'ASET', Pos_Neraca: 'Kas & Bank Likuid', Nilai_IDR: Math.round(balanceSheet.liquidAssets) },
    { Kelompok: 'ASET', Pos_Neraca: 'Dana Darurat Likuid', Nilai_IDR: Math.round(balanceSheet.emergencyAssets) },
    { Kelompok: 'ASET', Pos_Neraca: 'Piutang & Talangan Aktif', Nilai_IDR: Math.round(balanceSheet.receivablesAssets || 0) },
    { Kelompok: 'ASET', Pos_Neraca: 'Portofolio Investasi', Nilai_IDR: Math.round(balanceSheet.investmentAssets) },
    { Kelompok: 'ASET', Pos_Neraca: 'Aset Tetap & Properti KPR', Nilai_IDR: Math.round(balanceSheet.fixedAssetsValue || 0) },
    { Kelompok: 'ASET', Pos_Neraca: 'TOTAL ASET', Nilai_IDR: Math.round(balanceSheet.totalAssets) },
    { Kelompok: 'KEWAJIBAN', Pos_Neraca: 'Tagihan Kartu Kredit & PayLater', Nilai_IDR: Math.round(balanceSheet.creditCardPaylaterBills) },
    { Kelompok: 'KEWAJIBAN', Pos_Neraca: 'Kewajiban Lancar Lainnya (Uang Muka Diterima)', Nilai_IDR: Math.round(balanceSheet.otherCurrentLiabilities || 0) },
    { Kelompok: 'KEWAJIBAN', Pos_Neraca: 'Sisa Pinjaman & KPR Aktif', Nilai_IDR: Math.round(balanceSheet.activeDebtsBalance) },
    { Kelompok: 'KEWAJIBAN', Pos_Neraca: 'TOTAL KEWAJIBAN', Nilai_IDR: Math.round(balanceSheet.totalLiabilities) },
    { Kelompok: 'EKUITAS', Pos_Neraca: 'EKUITAS BERSIH (NET WORTH)', Nilai_IDR: Math.round(balanceSheet.equity) },
  ];
  appendJsonSheet(wb, 'Neraca Keuangan', neracaRows);

  // Sheet 5: Portofolio & Aset Tetap
  const portfolioRows = [
    ...(input.investments || []).map((inv) => ({
      Jenis: 'Investasi',
      Nama_Aset: inv.name,
      Kategori: inv.category,
      Tanggal_Perolehan: inv.dateAdded || '-',
      Unit: inv.units ?? 1,
      Satuan: inv.unitName || 'Unit',
      Modal_Awal_IDR: Math.round(inv.initialCapital ?? inv.balance ?? 0),
      Nilai_Pasar_IDR: Math.round(getInvestmentEffectiveMarketValue(inv)),
      Mata_Uang: inv.currency || 'IDR',
    })),
    ...syncKprDebtsToFixedAssets(input.fixedAssets || [], input.debts || []).map((fa) => {
      const val = calculateFixedAssetValuation(fa, input.debts || []);
      return {
        Jenis: 'Aset Tetap',
        Nama_Aset: fa.name,
        Kategori: fa.category,
        Tanggal_Perolehan: fa.acquisitionDate || '-',
        Unit: 1,
        Satuan: 'Aset',
        Modal_Awal_IDR: Math.round(fa.purchasePrice || 0),
        Nilai_Pasar_IDR: Math.round(val.currentBookValue || 0),
        Mata_Uang: 'IDR',
      };
    }),
  ];
  appendJsonSheet(wb, 'Portofolio & Aset', portfolioRows);

  // Sheet 6: Utang & KPR
  const debtRows = [
    ...(input.debts || []).map((d) => ({
      Jenis: d.kprScheme ? `KPR (${d.kprScheme})` : 'Pinjaman / Utang',
      Nama_Kewajiban: d.name,
      Kategori: d.category || '-',
      Sisa_Saldo_IDR: Math.round(d.balance || 0),
      Bunga_Tahunan_Pct: d.interestRate || 0,
      Cicilan_Minimum_IDR: Math.round(d.minPayment || 0),
      Jatuh_Tempo: d.dueDate || (d.dueDay ? `Tgl ${d.dueDay}` : '-'),
    })),
    ...(input.accounts || [])
      .filter((a) => (a.type === 'credit-card' || a.type === 'paylater') && (a.usedLimit || 0) > 0)
      .map((a) => ({
        Jenis: a.type === 'credit-card' ? 'Kartu Kredit' : 'PayLater',
        Nama_Kewajiban: a.name,
        Kategori: 'Kewajiban Lancar',
        Sisa_Saldo_IDR: Math.round(a.usedLimit || 0),
        Bunga_Tahunan_Pct: a.interestRate || 0,
        Cicilan_Minimum_IDR: Math.round(a.minPayment || 0),
        Jatuh_Tempo: a.dueDay ? `Tgl ${a.dueDay}` : '-',
      })),
  ];
  appendJsonSheet(wb, 'Utang & KPR', debtRows);

  // Sheet 7: SPT Tahunan Harta & Utang (Format DJP)
  const sptRows = [
    ...spt.assets.map((a) => ({
      Bagian: 'HARTA (Lampiran IV-A)',
      Kode_DJP: a.kodeHarta,
      Nama_Item_atau_Pemberi_Pinjaman: a.namaHarta,
      Tahun: a.tahunPerolehan,
      Harga_Perolehan_IDR: a.hargaPerolehan,
      Nilai_Akhir_Tahun_IDR: a.nilaiSaatIni,
      Keterangan: a.keterangan,
    })),
    ...spt.liabilities.map((l) => ({
      Bagian: 'UTANG (Lampiran IV-B)',
      Kode_DJP: l.kodeUtang,
      Nama_Item_atau_Pemberi_Pinjaman: l.namaPemberiPinjaman,
      Tahun: l.tahunPeminjaman,
      Harga_Perolehan_IDR: l.jumlahUtangAkhirTahun,
      Nilai_Akhir_Tahun_IDR: l.jumlahUtangAkhirTahun,
      Keterangan: l.keterangan,
    })),
  ];
  appendJsonSheet(wb, `SPT ${spt.taxYear} Harta Utang`, sptRows);

  return wb;
}

export async function exportCompleteExcelWorkbook(input: CompleteExcelWorkbookInput): Promise<void> {
  const wb = buildCompleteExcelWorkbook(input);
  const fileName = `Nusantara_Wealth_Lengkap_${toLocalYYYYMMDD()}.xlsx`;
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  await writeXlsxFile(
    wb.sheets.map((s) => ({
      sheet: s.name,
      data: s.data,
      columns: s.columns,
    }))
  ).toFile(fileName);
}

export async function exportSptTahunanExcel(summary: SptTahunanSummary, ownerName: string): Promise<void> {
  const wb: ExcelWorkbookDefinition = { SheetNames: [], sheets: [] };
  appendJsonSheet(wb, 'Ringkasan SPT', [
    { Field: 'Wajib Pajak / Pemilik', Nilai: ownerName },
    { Field: 'Tahun Pajak', Nilai: summary.taxYear },
    { Field: 'Total Harga Perolehan Harta (DJP)', Nilai: summary.totalHargaPerolehanHarta },
    { Field: 'Total Nilai Pasar/Buku Harta', Nilai: summary.totalNilaiSaatIniHarta },
    { Field: 'Total Utang Akhir Tahun', Nilai: summary.totalUtangAkhirTahun },
    { Field: 'Harta Bersih (Aset - Utang)', Nilai: summary.netHartaSpt },
    { Field: `Estimasi Pemasukan Operasional ${summary.taxYear}`, Nilai: summary.estimatedAnnualOperatingIncome },
    { Field: `Estimasi Pengeluaran Operasional ${summary.taxYear}`, Nilai: summary.estimatedAnnualOperatingExpense },
  ]);
  appendJsonSheet(
    wb,
    'Daftar Harta DJP',
    summary.assets.map((a) => ({
      Kode_Harta: a.kodeHarta,
      Nama_Harta: a.namaHarta,
      Tahun_Perolehan: a.tahunPerolehan,
      Harga_Perolehan_IDR: a.hargaPerolehan,
      Nilai_Saat_Ini_IDR: a.nilaiSaatIni,
      Keterangan: a.keterangan,
    }))
  );
  appendJsonSheet(
    wb,
    'Daftar Utang DJP',
    summary.liabilities.map((l) => ({
      Kode_Utang: l.kodeUtang,
      Nama_Pemberi_Pinjaman: l.namaPemberiPinjaman,
      Alamat: l.alamatPemberiPinjaman,
      Tahun_Peminjaman: l.tahunPeminjaman,
      Jumlah_Utang_Akhir_Tahun_IDR: l.jumlahUtangAkhirTahun,
      Keterangan: l.keterangan,
    }))
  );
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  await writeXlsxFile(
    wb.sheets.map((s) => ({
      sheet: s.name,
      data: s.data,
      columns: s.columns,
    }))
  ).toFile(`SPT_Tahunan_${summary.taxYear}_Daftar_Harta_Utang.xlsx`);
}

export function exportSptTahunanPdf(summary: SptTahunanSummary, ownerName: string): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  let y = 18;

  const ensureSpace = (needed: number) => {
    if (y + needed > 278) {
      doc.addPage();
      y = 18;
    }
  };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`RINGKASAN DAFTAR HARTA & UTANG SPT TAHUNAN ${summary.taxYear}`, 14, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`Pemilik: ${ownerName} · Dicetak: ${toLocalYYYYMMDD()} · Sumber: Nusantara Wealth`, 14, y);
  y += 8;

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text(`Total Harta (Harga Perolehan): ${formatterIDR.format(summary.totalHargaPerolehanHarta)}`, 14, y);
  y += 5.5;
  doc.text(`Total Utang Akhir Tahun: ${formatterIDR.format(summary.totalUtangAkhirTahun)}`, 14, y);
  y += 5.5;
  doc.text(`Harta Bersih (Nilai Saat Ini - Utang): ${formatterIDR.format(summary.netHartaSpt)}`, 14, y);
  y += 9;

  doc.setFontSize(11);
  doc.text(`A. Daftar Harta (${summary.assets.length} item)`, 14, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  summary.assets.forEach((a, idx) => {
    ensureSpace(8);
    const line = `${idx + 1}. [${a.kodeHarta.slice(0, 3)}] ${a.namaHarta} (${a.tahunPerolehan}) — Perolehan ${formatterIDR.format(a.hargaPerolehan)}`;
    doc.text(line.slice(0, 105), 14, y);
    y += 5;
  });

  y += 5;
  ensureSpace(14);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text(`B. Daftar Utang (${summary.liabilities.length} item)`, 14, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  if (summary.liabilities.length === 0) {
    doc.text('Tidak ada saldo utang aktif pada akhir periode.', 14, y);
  } else {
    summary.liabilities.forEach((l, idx) => {
      ensureSpace(8);
      const line = `${idx + 1}. [${l.kodeUtang.slice(0, 3)}] ${l.namaPemberiPinjaman} (${l.tahunPeminjaman}) — Sisa ${formatterIDR.format(l.jumlahUtangAkhirTahun)}`;
      doc.text(line.slice(0, 105), 14, y);
      y += 5;
    });
  }

  doc.save(`SPT_Tahunan_${summary.taxYear}_Harta_Utang.pdf`);
}
