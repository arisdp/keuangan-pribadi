import { Account, Transaction } from '../types';
import { AccountCOA } from '../coaUtils';
import { formatCurrencyIDR } from './formatters';

export type GlobalSearchResultGroup =
  | 'quick-action'
  | 'menu'
  | 'account'
  | 'coa'
  | 'transaction';

export type GlobalSearchActionPayload =
  | { kind: 'quick-entry'; mode: 'expense' | 'income' | 'transfer' | 'bills' }
  | { kind: 'navigate-tab'; tab: string }
  | { kind: 'open-report'; reportId: string }
  | { kind: 'open-account'; accountId: string }
  | { kind: 'open-coa'; coaCode: string }
  | { kind: 'open-transaction'; transactionId: string; searchTerm: string };

export interface GlobalSearchResultItem {
  id: string;
  group: GlobalSearchResultGroup;
  title: string;
  subtitle: string;
  meta?: string;
  payload: GlobalSearchActionPayload;
}

interface MenuShortcutItem {
  id: string;
  title: string;
  subtitle: string;
  keywords: string;
  payload: GlobalSearchActionPayload;
}

const MENU_AND_REPORT_SHORTCUTS: MenuShortcutItem[] = [
  {
    id: 'menu-dashboard',
    title: 'Ringkasan Keuangan (Dashboard)',
    subtitle: 'Menu Utama · Kekayaan bersih, arus kas, dan status anggaran',
    keywords: 'dashboard beranda ringkasan kekayaan bersih net worth',
    payload: { kind: 'navigate-tab', tab: 'dashboard' },
  },
  {
    id: 'menu-transactions',
    title: 'Jurnal & Transaksi',
    subtitle: 'Menu Utama · Catat transaksi, mutasi, transfer, dan tagihan',
    keywords: 'transaksi jurnal mutasi pengeluaran pemasukan catat',
    payload: { kind: 'navigate-tab', tab: 'transactions' },
  },
  {
    id: 'menu-accounts',
    title: 'Rekening & Dompet',
    subtitle: 'Menu Utama · Bank, E-Wallet, Tunai, Kartu Kredit & PayLater',
    keywords: 'rekening dompet bank ewallet kartu kredit paylater saldo',
    payload: { kind: 'navigate-tab', tab: 'accounts' },
  },
  {
    id: 'menu-budget',
    title: 'Anggaran Bulanan',
    subtitle: 'Menu Utama · Amplop anggaran, batas pengeluaran & target',
    keywords: 'anggaran budget amplop batas pengeluaran target',
    payload: { kind: 'navigate-tab', tab: 'budget' },
  },
  {
    id: 'menu-emergency',
    title: 'Dana Darurat',
    subtitle: 'Menu Utama · Simulasi & tabungan dana darurat',
    keywords: 'dana darurat emergency fund tabungan cadangan',
    payload: { kind: 'navigate-tab', tab: 'emergency-fund' },
  },
  {
    id: 'menu-debts',
    title: 'Utang & Cicilan KPR',
    subtitle: 'Menu Utama · Daftar utang, strategi Avalanche/Snowball & KPR',
    keywords: 'utang hutang cicilan kpr pinjaman snowball avalanche',
    payload: { kind: 'navigate-tab', tab: 'debts' },
  },
  {
    id: 'menu-investments',
    title: 'Investasi & Portofolio',
    subtitle: 'Menu Utama · Saham, Reksa Dana, Emas, Kripto & Aset Tetap',
    keywords: 'investasi portofolio saham emas reksadana aset tetap roi',
    payload: { kind: 'navigate-tab', tab: 'investments' },
  },
  {
    id: 'menu-ai',
    title: 'Analisis Pengeluaran & AI',
    subtitle: 'Menu Utama · Deteksi anomali, audit pengeluaran & strategi utang',
    keywords: 'analisis ai anomali kesehatan keuangan',
    payload: { kind: 'navigate-tab', tab: 'ai-analysis' },
  },
  {
    id: 'menu-master-coa',
    title: 'Master Kategori',
    subtitle: 'Pengaturan · Hirarki kategori pemasukan, pengeluaran, aset & kewajiban',
    keywords: 'master kategori hierarki pengaturan grup pos',
    payload: { kind: 'navigate-tab', tab: 'master-categories' },
  },
  {
    id: 'report-income-statement',
    title: 'Laporan Laba-Rugi',
    subtitle: 'Laporan Keuangan · Pendapatan vs beban operasional & surplus bersih',
    keywords: 'laporan laba rugi income statement profit loss surplus',
    payload: { kind: 'open-report', reportId: 'income-statement' },
  },
  {
    id: 'report-balance-sheet',
    title: 'Laporan Neraca & Rekonsiliasi Dompet',
    subtitle: 'Laporan Keuangan · Posisi aset, liabilitas, ekuitas & rekap kategori',
    keywords: 'laporan neraca balance sheet aktiva pasiva ekuitas rekonsiliasi dompet',
    payload: { kind: 'open-report', reportId: 'balance-sheet' },
  },
  {
    id: 'report-cashflow',
    title: 'Laporan Arus Kas',
    subtitle: 'Laporan Keuangan · Arus kas operasi, investasi, dan pendanaan',
    keywords: 'laporan arus kas cashflow kas masuk keluar',
    payload: { kind: 'open-report', reportId: 'cashflow' },
  },
  {
    id: 'report-budget-realization',
    title: 'Laporan Budget vs Realisasi',
    subtitle: 'Laporan · Perbandingan anggaran vs realisasi bulanan',
    keywords: 'laporan budget realisasi varian penyerapan anggaran',
    payload: { kind: 'open-report', reportId: 'budget-realization' },
  },
  {
    id: 'report-tax',
    title: 'Estimasi Pajak (PPh 21) & Zakat',
    subtitle: 'Laporan · Kalkulator SPT tahunan & zakat maal/profesi',
    keywords: 'pajak pph 21 spt zakat kalkulator',
    payload: { kind: 'open-report', reportId: 'tax-calculator' },
  },
  {
    id: 'report-closing',
    title: 'Tutup Buku & Paket Audit',
    subtitle: 'Laporan · Penguncian periode bulanan & dokumen audit',
    keywords: 'tutup buku closing audit pack periode terkunci',
    payload: { kind: 'open-report', reportId: 'monthly-closing' },
  },
];

export interface GlobalSearchDataset {
  transactions: Transaction[];
  accounts: Account[];
  coaList: AccountCOA[];
}

export function runGlobalSearch(
  rawQuery: string,
  dataset: GlobalSearchDataset,
  limits?: {
    maxMenu?: number;
    maxAccounts?: number;
    maxCoa?: number;
    maxTransactions?: number;
  }
): GlobalSearchResultItem[] {
  const query = rawQuery.trim().toLowerCase();
  const maxMenu = limits?.maxMenu ?? 6;
  const maxAccounts = limits?.maxAccounts ?? 5;
  const maxCoa = limits?.maxCoa ?? 6;
  const maxTransactions = limits?.maxTransactions ?? 8;

  const results: GlobalSearchResultItem[] = [];

  // 1. Quick Actions
  const quickActions: Array<GlobalSearchResultItem & { keywords: string }> = [
    {
      id: 'qa-new-expense',
      group: 'quick-action',
      title: 'Catat Pengeluaran / Transaksi Baru',
      subtitle: 'Buka form cepat di Jurnal & Transaksi (Alt+N)',
      meta: 'Aksi Cepat',
      keywords: 'catat tambah baru pengeluaran transaksi belanja bayar',
      payload: { kind: 'quick-entry', mode: 'expense' },
    },
    {
      id: 'qa-new-income',
      group: 'quick-action',
      title: 'Catat Pemasukan Baru',
      subtitle: 'Catat gaji, bonus, atau pendapatan lain',
      meta: 'Aksi Cepat',
      keywords: 'catat tambah pemasukan gaji bonus pendapatan income',
      payload: { kind: 'quick-entry', mode: 'income' },
    },
    {
      id: 'qa-new-transfer',
      group: 'quick-action',
      title: 'Mutasi / Transfer Antar Rekening',
      subtitle: 'Pindahkan saldo antar bank, e-wallet, atau tunai',
      meta: 'Aksi Cepat',
      keywords: 'transfer mutasi pindah saldo top up topup',
      payload: { kind: 'quick-entry', mode: 'transfer' },
    },
  ];

  for (const qa of quickActions) {
    if (!query || qa.title.toLowerCase().includes(query) || qa.keywords.includes(query)) {
      results.push({
        id: qa.id,
        group: qa.group,
        title: qa.title,
        subtitle: qa.subtitle,
        meta: qa.meta,
        payload: qa.payload,
      });
    }
  }

  // 2. Menu & Reports
  const matchedMenus = MENU_AND_REPORT_SHORTCUTS.filter((item) => {
    if (!query) return true;
    return (
      item.title.toLowerCase().includes(query) ||
      item.subtitle.toLowerCase().includes(query) ||
      item.keywords.includes(query)
    );
  }).slice(0, query ? maxMenu : 5);

  for (const item of matchedMenus) {
    results.push({
      id: item.id,
      group: 'menu',
      title: item.title,
      subtitle: item.subtitle,
      meta: item.payload.kind === 'open-report' ? 'Laporan' : 'Menu',
      payload: item.payload,
    });
  }

  if (!query) {
    return results;
  }

  // 3. Accounts & Wallets
  const matchedAccounts = dataset.accounts
    .filter((acc) => {
      const haystack = `${acc.name} ${acc.type} ${acc.currency || 'IDR'}`.toLowerCase();
      return haystack.includes(query);
    })
    .slice(0, maxAccounts);

  for (const acc of matchedAccounts) {
    results.push({
      id: `acc-${acc.id}`,
      group: 'account',
      title: acc.name,
      subtitle: `Rekening (${acc.type}) · ${acc.currency || 'IDR'}`,
      meta: formatCurrencyIDR(acc.currentBalance),
      payload: { kind: 'open-account', accountId: acc.id },
    });
  }

  // 4. Standard COA Codes
  const matchedCoa = dataset.coaList
    .filter((coa) => {
      const haystack = `${coa.code} ${coa.name} ${coa.category} ${coa.normalBalance}`.toLowerCase();
      return haystack.includes(query);
    })
    .slice(0, maxCoa);

  for (const coa of matchedCoa) {
    results.push({
      id: `coa-${coa.code}`,
      group: 'coa',
      title: `${coa.code} — ${coa.name}`,
      subtitle: `COA ${coa.category} · Saldo Normal ${coa.normalBalance}`,
      meta: coa.code,
      payload: { kind: 'open-coa', coaCode: coa.code },
    });
  }

  // 5. Transactions (newest first)
  const matchedTxs = [...dataset.transactions]
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .filter((tx) => {
      const amountDigits = String(Math.round(Math.abs(tx.amount || 0)));
      const haystack = `${tx.description || ''} ${tx.category || ''} ${tx.date || ''} ${amountDigits}`.toLowerCase();
      return haystack.includes(query);
    })
    .slice(0, maxTransactions);

  for (const tx of matchedTxs) {
    const sign = tx.type === 'income' ? '+' : '-';
    results.push({
      id: `tx-${tx.id}`,
      group: 'transaction',
      title: tx.description || tx.category || 'Transaksi',
      subtitle: `${tx.date} · ${tx.category}`,
      meta: `${sign}${formatCurrencyIDR(Math.abs(tx.amount || 0))}`,
      payload: {
        kind: 'open-transaction',
        transactionId: tx.id,
        searchTerm: tx.description || tx.category || query,
      },
    });
  }

  return results;
}
