import { AppUiMode } from '../types';

export const PRIMARY_MOBILE_TAB_IDS = ['dashboard', 'transactions', 'accounts'] as const;
export type PrimaryMobileTabId = (typeof PRIMARY_MOBILE_TAB_IDS)[number];

export interface UiModeCopy {
  isPersonal: boolean;
  modeShortLabel: string;
  modeFullLabel: string;
  modeSwitchTooltip: string;
  showCoaBadges: boolean;
  showAccountingDiagnostics: boolean;
  accountHistoryHeadingPrefix: string;
  reportsSubtitle: string;
  balanceSheetFormatLabel: string;
  categorySuggestionHeading: string;
}

export function isSecondaryMobileTab(activeTab: string): boolean {
  return !(PRIMARY_MOBILE_TAB_IDS as readonly string[]).includes(activeTab);
}

export function getUiModeCopy(uiMode: AppUiMode): UiModeCopy {
  const isPersonal = uiMode === 'personal';
  return {
    isPersonal,
    modeShortLabel: isPersonal ? 'Ringkas' : 'Akuntansi',
    modeFullLabel: isPersonal ? 'Mode Ringkas (Personal)' : 'Mode Akuntansi Lanjutan',
    modeSwitchTooltip: isPersonal
      ? 'Sedang di Mode Ringkas (Personal, tanpa kode COA/PSAK). Klik untuk mengaktifkan Mode Akuntansi Lanjutan.'
      : 'Sedang di Mode Akuntansi Lanjutan (lengkap dengan COA, Buku Besar, dan Tutup Buku). Klik untuk kembali ke Mode Ringkas.',
    showCoaBadges: !isPersonal,
    showAccountingDiagnostics: !isPersonal,
    accountHistoryHeadingPrefix: isPersonal ? 'Riwayat Mutasi' : 'Histori Jurnal',
    reportsSubtitle: isPersonal
      ? 'Lihat ringkasan arus kas, posisi kekayaan bersih, dan perbandingan anggaran bulanan Anda.'
      : 'Lihat laporan arus kas, neraca, daftar akun (COA), dan perbandingan anggaran terhadap pengeluaran Anda.',
    balanceSheetFormatLabel: isPersonal ? 'Ringkasan Pribadi' : 'Format Standar PSAK',
    categorySuggestionHeading: isPersonal ? 'Saran Kategori' : 'Saran Kategori & COA',
  };
}

/**
 * Strips parenthetical COA / OCI codes such as "(COA 1150)" or "(COA 3300 OCI)"
 * when viewing in Personal Mode so financial reports stay calm and jargon-free.
 */
export function stripCoaParenthetical(label: string, uiMode: AppUiMode): string {
  if (uiMode !== 'personal') return label;
  return label.replace(/\s*\(COA[^)]*\)/gi, '').trim();
}
