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
    modeShortLabel: isPersonal ? 'Ringkas' : 'Lengkap',
    modeFullLabel: isPersonal ? 'Mode Ringkas (Personal)' : 'Mode Lengkap (Analisis & Audit)',
    modeSwitchTooltip: isPersonal
      ? 'Sedang di Mode Ringkas (fokus laporan utama). Klik untuk membuka Mode Lengkap (Pivot, Rasio CFP, Penyesuaian & Tutup Buku).'
      : 'Sedang di Mode Lengkap (Pivot, Rasio CFP, Penyesuaian, Rekonsiliasi & Tutup Buku). Klik untuk kembali ke Mode Ringkas.',
    showCoaBadges: false,
    showAccountingDiagnostics: !isPersonal,
    accountHistoryHeadingPrefix: 'Riwayat Mutasi',
    reportsSubtitle: isPersonal
      ? 'Lihat ringkasan arus kas, posisi kekayaan bersih, dan perbandingan anggaran bulanan Anda.'
      : 'Lihat laporan arus kas, neraca, rekap per kategori, rekonsiliasi dompet, dan perbandingan anggaran Anda.',
    balanceSheetFormatLabel: isPersonal ? 'Ringkasan Pribadi' : 'Neraca Lengkap Berbasis Kategori',
    categorySuggestionHeading: 'Saran Kategori',
  };
}

/**
 * Strips legacy parenthetical COA / OCI codes such as "(COA 1150)" or "(COA 3300 OCI)"
 * across all UI modes so financial reports remain 100% Category-based and jargon-free.
 */
export function stripCoaParenthetical(label: string, _uiMode?: AppUiMode): string {
  return label.replace(/\s*\(COA[^)]*\)/gi, '').trim();
}
