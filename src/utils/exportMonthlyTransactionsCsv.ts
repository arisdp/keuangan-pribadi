import { Account, Transaction } from '../types';
import {
  calculateIncomeStatementSummary,
  isInternalTransfer,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  toLocalYYYYMMDD,
} from './accountingEngine';

const INDONESIAN_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const TYPE_LABELS: Record<string, string> = {
  income: 'Pemasukan',
  expense: 'Pengeluaran',
  saving: 'Tabungan',
  investment: 'Investasi',
  transfer: 'Transfer Internal',
};

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  cash: 'Kas Tunai',
  bank: 'Rekening Bank',
  'e-wallet': 'E-Wallet',
  'credit-card': 'Kartu Kredit',
  paylater: 'PayLater',
};

/**
 * Escapes a single CSV cell value and neutralizes spreadsheet formula injection
 * (cells starting with =, +, -, @, tab, or carriage return).
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }

  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export interface MonthlyTransactionsSummaryResult {
  monthKey: string;
  periodLabel: string;
  filename: string;
  transactionCount: number;
  totalOperatingIncome: number;
  totalOperatingExpense: number;
  totalSaving: number;
  totalInvestment: number;
  totalInternalTransfer: number;
  netOperatingSurplus: number;
  categoryRows: {
    typeKey: string;
    typeLabel: string;
    category: string;
    count: number;
    total: number;
    sharePct: number;
  }[];
  accountRows: {
    accountId: string;
    accountName: string;
    accountType: string;
    count: number;
    totalIn: number;
    totalOut: number;
    netChange: number;
  }[];
  csvContent: string;
}

/**
 * Builds a structured, summarized CSV report of all transactions belonging
 * to the current calendar month (or the month of `referenceDate`).
 */
export function buildCurrentMonthTransactionsSummaryCSV(
  transactions: Transaction[],
  accounts: Account[] = [],
  referenceDate: Date = new Date()
): MonthlyTransactionsSummaryResult {
  const year = referenceDate.getFullYear();
  const monthIdx = referenceDate.getMonth();
  const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  const periodLabel = `${INDONESIAN_MONTH_NAMES[monthIdx]} ${year}`;
  const exportDateStr = toLocalYYYYMMDD(referenceDate);

  const accountMap = new Map<string, Account>();
  accounts.forEach((acc) => accountMap.set(acc.id, acc));

  // Filter transactions strictly matching the target YYYY-MM local calendar month
  const currentMonthTxs = (transactions || [])
    .filter((tx) => {
      if (!tx || !tx.date) return false;
      const normalized = normalizeLedgerDateYYYYMMDD(tx.date);
      return normalized.slice(0, 7) === monthKey;
    })
    .sort((a, b) => {
      const dateA = normalizeLedgerDateYYYYMMDD(a.date);
      const dateB = normalizeLedgerDateYYYYMMDD(b.date);
      if (dateA !== dateB) return dateA.localeCompare(dateB);
      return String(a.id || '').localeCompare(String(b.id || ''));
    });

  const incomeSummary = calculateIncomeStatementSummary(currentMonthTxs);

  let totalSaving = 0;
  let totalInvestment = 0;
  let totalInternalTransfer = 0;

  // Group by (typeKey, category)
  const categoryBucket = new Map<
    string,
    { typeKey: string; category: string; count: number; total: number }
  >();
  const typeTotals = new Map<string, number>();

  // Group by account
  const accountBucket = new Map<
    string,
    { accountId: string; count: number; totalIn: number; totalOut: number }
  >();

  currentMonthTxs.forEach((tx) => {
    const amount = normalizeAbsAmount(tx.amount);
    const isTransfer = isInternalTransfer(tx);
    const typeKey = isTransfer ? 'transfer' : tx.type || 'expense';
    const categoryName = (tx.category || 'Lainnya').trim() || 'Lainnya';

    if (isTransfer) {
      totalInternalTransfer += amount;
    } else if (tx.type === 'saving') {
      totalSaving += amount;
    } else if (tx.type === 'investment') {
      totalInvestment += amount;
    }

    const catKey = `${typeKey}::${categoryName.toLowerCase()}`;
    const existingCat = categoryBucket.get(catKey);
    if (existingCat) {
      existingCat.count += 1;
      existingCat.total += amount;
    } else {
      categoryBucket.set(catKey, {
        typeKey,
        category: categoryName,
        count: 1,
        total: amount,
      });
    }
    typeTotals.set(typeKey, (typeTotals.get(typeKey) || 0) + amount);

    const accId = tx.accountId || 'unassigned';
    const accEntry = accountBucket.get(accId) || {
      accountId: accId,
      count: 0,
      totalIn: 0,
      totalOut: 0,
    };
    accEntry.count += 1;
    if (tx.type === 'income') {
      accEntry.totalIn += amount;
    } else {
      accEntry.totalOut += amount;
    }
    accountBucket.set(accId, accEntry);
  });

  const typeOrder: Record<string, number> = {
    income: 1,
    expense: 2,
    saving: 3,
    investment: 4,
    transfer: 5,
  };

  const categoryRows = Array.from(categoryBucket.values())
    .map((entry) => {
      const denom = typeTotals.get(entry.typeKey) || 0;
      const sharePct = denom > 0 ? Math.round((entry.total / denom) * 1000) / 10 : 0;
      return {
        typeKey: entry.typeKey,
        typeLabel: TYPE_LABELS[entry.typeKey] || entry.typeKey,
        category: entry.category,
        count: entry.count,
        total: entry.total,
        sharePct,
      };
    })
    .sort((a, b) => {
      const orderDiff = (typeOrder[a.typeKey] || 99) - (typeOrder[b.typeKey] || 99);
      if (orderDiff !== 0) return orderDiff;
      return b.total - a.total;
    });

  const accountRows = Array.from(accountBucket.values())
    .map((entry) => {
      const acc = accountMap.get(entry.accountId);
      return {
        accountId: entry.accountId,
        accountName: acc ? acc.name : 'Rekening Tidak Diketahui',
        accountType: acc ? ACCOUNT_TYPE_LABELS[acc.type] || acc.type : '-',
        count: entry.count,
        totalIn: entry.totalIn,
        totalOut: entry.totalOut,
        netChange: entry.totalIn - entry.totalOut,
      };
    })
    .sort((a, b) => b.count - a.count || b.totalOut - a.totalOut);

  const netOperatingSurplus = incomeSummary.operatingIncome - incomeSummary.operatingExpense;

  const lines: string[] = [];
  const pushRow = (cells: (string | number | null | undefined)[]) => {
    lines.push(cells.map(escapeCsvCell).join(','));
  };

  // Section 1: Header & High-Level Monthly Summary
  pushRow(['RINGKASAN TRANSAKSI BULAN BERJALAN - NUSANTARA WEALTH']);
  pushRow(['Periode', periodLabel]);
  pushRow(['Kode Bulan', monthKey]);
  pushRow(['Tanggal Ekspor', exportDateStr]);
  pushRow(['Total Jumlah Transaksi', currentMonthTxs.length]);
  lines.push('');

  pushRow(['RINGKASAN KEUANGAN BULANAN', 'NOMINAL (IDR)']);
  pushRow(['Total Pemasukan Operasional', incomeSummary.operatingIncome]);
  pushRow(['Total Pengeluaran Operasional', incomeSummary.operatingExpense]);
  pushRow(['Surplus / Defisit Operasional Bersih', netOperatingSurplus]);
  pushRow(['Total Alokasi Tabungan', totalSaving]);
  pushRow(['Total Alokasi Investasi', totalInvestment]);
  pushRow(['Total Transfer Internal', totalInternalTransfer]);
  lines.push('');

  // Section 2: Summary by Type & Category
  pushRow(['RINGKASAN PER KATEGORI']);
  pushRow(['Tipe', 'Kategori', 'Jumlah Transaksi', 'Total Nominal (IDR)', 'Porsi dari Tipe (%)']);
  if (categoryRows.length === 0) {
    pushRow(['-', 'Belum ada transaksi pada bulan ini', 0, 0, '0.0']);
  } else {
    categoryRows.forEach((row) => {
      pushRow([row.typeLabel, row.category, row.count, row.total, row.sharePct.toFixed(1)]);
    });
  }
  lines.push('');

  // Section 3: Summary by Account
  pushRow(['RINGKASAN PER REKENING']);
  pushRow([
    'Rekening',
    'Tipe Rekening',
    'Jumlah Transaksi',
    'Total Masuk (IDR)',
    'Total Keluar (IDR)',
    'Perubahan Bersih (IDR)',
  ]);
  if (accountRows.length === 0) {
    pushRow(['-', '-', 0, 0, 0, 0]);
  } else {
    accountRows.forEach((row) => {
      pushRow([
        row.accountName,
        row.accountType,
        row.count,
        row.totalIn,
        row.totalOut,
        row.netChange,
      ]);
    });
  }
  lines.push('');

  // Section 4: Itemized Current-Month Ledger
  pushRow(['RINCIAN TRANSAKSI BULAN BERJALAN']);
  pushRow(['Tanggal', 'Tipe', 'Kategori', 'Rekening', 'Deskripsi', 'Nominal (IDR)']);
  if (currentMonthTxs.length === 0) {
    pushRow(['-', '-', '-', '-', 'Belum ada catatan transaksi pada bulan ini', 0]);
  } else {
    currentMonthTxs.forEach((tx) => {
      const acc = accountMap.get(tx.accountId);
      const typeKey = isInternalTransfer(tx) ? 'transfer' : tx.type || 'expense';
      pushRow([
        normalizeLedgerDateYYYYMMDD(tx.date),
        TYPE_LABELS[typeKey] || typeKey,
        tx.category || 'Lainnya',
        acc ? acc.name : '-',
        tx.description || '-',
        normalizeAbsAmount(tx.amount),
      ]);
    });
  }

  // UTF-8 BOM ensures Excel opens Indonesian text cleanly
  const csvContent = `\uFEFF${lines.join('\r\n')}\r\n`;
  const filename = `Ringkasan_Transaksi_${monthKey}.csv`;

  return {
    monthKey,
    periodLabel,
    filename,
    transactionCount: currentMonthTxs.length,
    totalOperatingIncome: incomeSummary.operatingIncome,
    totalOperatingExpense: incomeSummary.operatingExpense,
    totalSaving,
    totalInvestment,
    totalInternalTransfer,
    netOperatingSurplus,
    categoryRows,
    accountRows,
    csvContent,
  };
}

/**
 * Generates the current month's summarized CSV and triggers a browser file download.
 */
export function downloadCurrentMonthTransactionsSummaryCSV(
  transactions: Transaction[],
  accounts: Account[] = [],
  referenceDate: Date = new Date()
): MonthlyTransactionsSummaryResult {
  const result = buildCurrentMonthTransactionsSummaryCSV(transactions, accounts, referenceDate);

  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const blob = new Blob([result.csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = result.filename;
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return result;
}
