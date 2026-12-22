import React from 'react';
import {
  AlertTriangle,
  HelpCircle,
  LogOut,
  Menu,
  Plus,
  ScrollText,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AppUiMode, User, WorkspaceRole } from '../../types';
import { PWAInstallButton } from './PWAInstallButton';
import { AnomalyTopSummaryTooltip } from '../ai/AnomalyTopSummaryTooltip';
import type { CategoryAnomalyDetectionResult } from '../../utils/anomalyDetection';
import type { AppNavGroup } from './AppSidebar';

export interface AppHeaderAndMobileDrawerProps {
  activeTab: string;
  uiMode: AppUiMode;
  uiModeFullLabel: string;
  onChangeUiMode: (mode: AppUiMode) => void;
  activeWorkspaceRole: WorkspaceRole;
  canWriteTransaction: boolean;
  totalLiquidCashFormatted: string;
  mobileMenuOpen: boolean;
  setMobileMenuOpen: (open: boolean) => void;
  mobileMenuTriggerRef: React.RefObject<HTMLButtonElement | null>;
  navGroups: AppNavGroup[];
  onSelectTab: (tabId: string) => void;
  anomalyDetectionResult: CategoryAnomalyDetectionResult;
  showMobileAiTooltip: boolean;
  setShowMobileAiTooltip: (show: boolean) => void;
  totalSyncedIssues: number;
  currentUser: User | null;
  onOpenQuickAdd: () => void;
  onOpenGlobalSearch: () => void;
  onOpenIntegrityModal: () => void;
  onOpenAuditLogModal: () => void;
  onOpenSecurityModal: () => void;
  onOpenBackupModal: () => void;
  onOpenOnboarding: () => void;
  onLogout: () => void;
}

export const AppHeaderAndMobileDrawer: React.FC<AppHeaderAndMobileDrawerProps> = ({
  activeTab,
  uiMode,
  uiModeFullLabel,
  onChangeUiMode,
  activeWorkspaceRole,
  canWriteTransaction,
  totalLiquidCashFormatted,
  mobileMenuOpen,
  setMobileMenuOpen,
  mobileMenuTriggerRef,
  navGroups,
  onSelectTab,
  anomalyDetectionResult,
  showMobileAiTooltip,
  setShowMobileAiTooltip,
  totalSyncedIssues,
  currentUser,
  onOpenQuickAdd,
  onOpenGlobalSearch,
  onOpenIntegrityModal,
  onOpenAuditLogModal,
  onOpenSecurityModal,
  onOpenBackupModal,
  onOpenOnboarding,
  onLogout,
}) => {
  return (
    <>
      <header className="min-h-14 sm:min-h-16 bg-white border-b border-slate-200 flex items-center justify-between px-3 sm:px-6 lg:px-8 py-1.5 sm:py-2 shrink-0 sticky top-0 z-20 gap-2 sm:gap-3">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            ref={mobileMenuTriggerRef}
            type="button"
            aria-expanded={mobileMenuOpen}
            aria-controls="mobile-nav-drawer"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="lg:hidden inline-flex items-center justify-center min-h-[44px] min-w-[44px] px-2.5 py-2 bg-slate-100 rounded-lg text-slate-800 hover:bg-slate-200 border border-slate-200 shrink-0 text-xs font-semibold cursor-pointer"
            aria-label={mobileMenuOpen ? 'Tutup menu navigasi' : 'Buka menu navigasi'}
          >
            {mobileMenuOpen ? (
              <X className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Menu className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <h1 className="text-sm sm:text-base lg:text-lg font-bold text-slate-900 tracking-tight truncate">
            {activeTab === 'dashboard' && 'Ringkasan Keuangan'}
            {activeTab === 'transactions' && 'Transaksi & Mutasi'}
            {activeTab === 'accounts' && 'Rekening & Dompet'}
            {activeTab === 'budget' && 'Anggaran Bulanan'}
            {activeTab === 'emergency-fund' && 'Dana Darurat'}
            {activeTab === 'debts' && 'Utang & Cicilan KPR'}
            {activeTab === 'investments' && 'Investasi & Portofolio'}
            {activeTab === 'reports' &&
              (uiMode === 'personal' ? 'Laporan Keuangan Pribadi' : 'Laporan Keuangan (PSAK)')}
            {activeTab === 'ai-analysis' && 'Analisis Pengeluaran'}
            {activeTab === 'master-categories' &&
              (uiMode === 'personal' ? 'Master Kategori' : 'Master Kategori & COA')}
          </h1>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {activeWorkspaceRole === 'auditor' && (
            <span
              title="Akun ini memiliki peran Auditor / Peninjau (hanya-baca)"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 text-white text-xs font-bold"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-amber-300 shrink-0" />
              <span className="hidden md:inline">Mode Hanya-Baca</span>
            </span>
          )}

          {canWriteTransaction && (
            <button
              type="button"
              onClick={onOpenQuickAdd}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] min-w-[44px] sm:min-h-[36px] sm:min-w-0 px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition cursor-pointer whitespace-nowrap"
              title="Catat transaksi baru secara cepat (Alt+N)"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Catat Cepat</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenGlobalSearch}
            aria-label="Buka pencarian global (Ctrl+K)"
            className="inline-flex items-center justify-center gap-2 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 transition text-xs font-semibold cursor-pointer"
          >
            <Search className="h-3.5 w-3.5 text-slate-500 shrink-0" />
            <span className="hidden md:inline">
              {uiMode === 'personal'
                ? 'Cari transaksi, dompet, laporan...'
                : 'Cari transaksi, COA, laporan...'}
            </span>
            <span className="md:hidden">Cari</span>
            <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-xs font-semibold text-slate-500">
              Ctrl K
            </kbd>
          </button>

          <div className="text-right">
            <p className="text-xs text-slate-600 font-medium leading-tight">Total Kas &amp; Bank</p>
            <p className="text-xs sm:text-sm font-bold text-blue-700 font-mono tabular-nums">
              {totalLiquidCashFormatted}
            </p>
          </div>
        </div>
      </header>

      {mobileMenuOpen && (
        <div className="lg:hidden fixed inset-x-0 top-14 sm:top-16 bottom-16 z-30 flex flex-col">
          <div
            className="fixed inset-x-0 top-14 sm:top-16 bottom-16 bg-slate-950/50"
            aria-hidden="true"
            onClick={() => {
              setMobileMenuOpen(false);
              mobileMenuTriggerRef.current?.focus();
            }}
          />
          <div
            id="mobile-nav-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="Menu navigasi utama"
            className="sidebar-scroll relative z-10 bg-slate-900 text-white p-4 space-y-4 border-b border-slate-800 shadow-lg max-h-[calc(100dvh-7.5rem)] overflow-y-auto"
          >
            <div className="rounded-lg bg-slate-800/80 border border-slate-700/60 p-2">
              <div className="flex items-center justify-between px-1 pb-1.5">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Mode Tampilan
                </span>
                <span className="text-xs font-semibold text-blue-300">{uiModeFullLabel}</span>
              </div>
              <div
                className="grid grid-cols-2 gap-1.5"
                role="group"
                aria-label="Pilih mode tampilan aplikasi"
              >
                <button
                  type="button"
                  aria-pressed={uiMode === 'personal'}
                  onClick={() => uiMode !== 'personal' && onChangeUiMode('personal')}
                  className={`min-h-[44px] px-2.5 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                    uiMode === 'personal'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-300 hover:text-white hover:bg-slate-700/70'
                  }`}
                >
                  Mode Ringkas
                </button>
                <button
                  type="button"
                  aria-pressed={uiMode === 'advanced'}
                  onClick={() => uiMode !== 'advanced' && onChangeUiMode('advanced')}
                  className={`min-h-[44px] px-2.5 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                    uiMode === 'advanced'
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-300 hover:text-white hover:bg-slate-700/70'
                  }`}
                >
                  Mode Akuntansi
                </button>
              </div>
            </div>

            {navGroups.map((group) => (
              <div key={group.groupName} className="space-y-1">
                <div className="px-2 py-1 text-xs font-extrabold text-slate-400 uppercase tracking-wider border-b border-slate-800/80 mb-1">
                  {group.displayLabel}
                </div>
                {group.items.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;
                  return (
                    <div key={tab.id} className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          onSelectTab(tab.id);
                          setShowMobileAiTooltip(false);
                          setMobileMenuOpen(false);
                        }}
                        onMouseEnter={() => {
                          if (tab.id === 'ai-analysis' && anomalyDetectionResult.anomalies.length > 0) {
                            setShowMobileAiTooltip(true);
                          }
                        }}
                        onMouseLeave={() => {
                          if (tab.id === 'ai-analysis') setShowMobileAiTooltip(false);
                        }}
                        onFocus={() => {
                          if (tab.id === 'ai-analysis' && anomalyDetectionResult.anomalies.length > 0) {
                            setShowMobileAiTooltip(true);
                          }
                        }}
                        onBlur={() => {
                          if (tab.id === 'ai-analysis') setShowMobileAiTooltip(false);
                        }}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-bold transition ${
                          isActive
                            ? 'bg-blue-600 text-white shadow-sm'
                            : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive
                                ? 'text-white'
                                : tab.isAi
                                  ? 'text-blue-400'
                                  : 'text-slate-400'
                            }`}
                          />
                          <span className="truncate">{tab.label}</span>
                        </div>
                        {tab.id === 'ai-analysis' && anomalyDetectionResult.anomalies.length > 0 && (
                          <span
                            className={`px-1.5 py-0.5 text-xs font-bold rounded whitespace-nowrap shrink-0 ${
                              isActive
                                ? 'bg-amber-300 text-slate-950'
                                : 'bg-amber-500/20 text-amber-200'
                            }`}
                          >
                            {anomalyDetectionResult.anomalies.length}
                          </span>
                        )}
                      </button>

                      {tab.id === 'ai-analysis' &&
                        showMobileAiTooltip &&
                        anomalyDetectionResult.anomalies.length > 0 && (
                          <div className="mt-1.5 z-40">
                            <AnomalyTopSummaryTooltip detectionResult={anomalyDetectionResult} />
                          </div>
                        )}
                    </div>
                  );
                })}

                {group.groupName === 'Pengaturan & Audit' && (
                  <>
                    {uiMode === 'advanced' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onOpenIntegrityModal();
                        }}
                        className="w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer"
                      >
                        <span className="flex items-center gap-2.5">
                          {totalSyncedIssues > 0 ? (
                            <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                          ) : (
                            <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                          )}
                          <span>Audit Akuntansi</span>
                        </span>
                        {totalSyncedIssues > 0 ? (
                          <span className="font-mono tabular-nums text-rose-400">
                            {totalSyncedIssues}
                          </span>
                        ) : (
                          <span className="text-xs text-emerald-400">OK</span>
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenAuditLogModal();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer"
                    >
                      <ScrollText className="h-4 w-4 text-slate-400 shrink-0" />
                      <span>Log Audit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenSecurityModal();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer"
                    >
                      <Settings className="h-4 w-4 text-slate-400 shrink-0" />
                      <span>Akun &amp; Keamanan</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenBackupModal();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer"
                    >
                      <Shield className="h-4 w-4 text-blue-400 shrink-0" />
                      <span>Backup &amp; Restore</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onOpenOnboarding();
                      }}
                      className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer"
                    >
                      <HelpCircle className="h-4 w-4 text-slate-400 shrink-0" />
                      <span>Panduan Nusantara Wealth</span>
                    </button>
                  </>
                )}
              </div>
            ))}

            <div className="pt-3 border-t border-slate-800 space-y-2.5">
              <PWAInstallButton variant="drawer" />
              <div className="flex items-center gap-3 px-3 py-2 bg-slate-800/60 rounded-xl border border-slate-800">
                <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white font-extrabold text-xs shrink-0">
                  {currentUser?.fullName ? currentUser.fullName.charAt(0).toUpperCase() : 'U'}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-100 truncate">
                    {currentUser?.fullName || 'Pengguna'}
                  </p>
                  <p className="text-xs text-slate-400 truncate">
                    @{currentUser?.username || 'user'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onLogout();
                }}
                className="w-full min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-semibold text-rose-200 hover:text-white bg-rose-500/15 hover:bg-rose-700 border border-rose-500/30 transition"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Keluar</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
