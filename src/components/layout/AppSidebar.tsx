import React from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  HelpCircle,
  LogOut,
  ScrollText,
  Settings,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { AppUiMode, User } from '../../types';
import { PWAInstallButton } from './PWAInstallButton';
import { AnomalyTopSummaryTooltip } from '../ai/AnomalyTopSummaryTooltip';
import type { CategoryAnomalyDetectionResult } from '../../utils/anomalyDetection';

export interface AppNavItem {
  id: string;
  label: string;
  icon: LucideIcon;
  isAi?: boolean;
}

export interface AppNavGroup {
  groupName: string;
  displayLabel: string;
  items: AppNavItem[];
}

export interface AppSidebarProps {
  navGroups: AppNavGroup[];
  openNavGroups: Record<string, boolean>;
  toggleNavGroup: (groupName: string) => void;
  activeTab: string;
  onSelectTab: (tabId: string) => void;
  uiMode: AppUiMode;
  uiModeShortLabel: string;
  onChangeUiMode: (mode: AppUiMode) => void;
  anomalyDetectionResult: CategoryAnomalyDetectionResult;
  aiNavTooltipPos: { top: number; left: number } | null;
  setAiNavTooltipPos: (pos: { top: number; left: number } | null) => void;
  totalSyncedIssues: number;
  glAccountMismatchCount: number;
  currentUser: User | null;
  onOpenIntegrityModal: () => void;
  onOpenAuditLogModal: () => void;
  onOpenSecurityModal: () => void;
  onOpenBackupModal: () => void;
  onOpenOnboarding: () => void;
  onLogout: () => void;
}

export const AppSidebar: React.FC<AppSidebarProps> = ({
  navGroups,
  openNavGroups,
  toggleNavGroup,
  activeTab,
  onSelectTab,
  uiMode,
  uiModeShortLabel,
  onChangeUiMode,
  anomalyDetectionResult,
  aiNavTooltipPos,
  setAiNavTooltipPos,
  totalSyncedIssues,
  glAccountMismatchCount,
  currentUser,
  onOpenIntegrityModal,
  onOpenAuditLogModal,
  onOpenSecurityModal,
  onOpenBackupModal,
  onOpenOnboarding,
  onLogout,
}) => {
  return (
    <aside
      aria-label="Navigasi samping"
      className="hidden lg:flex lg:h-full w-full min-w-0 bg-slate-900 text-white flex-col border-r border-slate-800/80 overflow-hidden"
    >
      <div className="p-6 flex items-center gap-3 border-b border-slate-800 shrink-0">
        <div className="w-8 h-8 bg-blue-600 rounded-md flex items-center justify-center font-bold text-white">
          N
        </div>
        <span className="text-lg font-bold tracking-tight text-white">Nusantara Wealth</span>
      </div>

      <nav
        aria-label="Menu utama"
        className="sidebar-scroll flex-1 min-h-0 pl-3 pr-1.5 py-4 space-y-4 overflow-y-auto"
      >
        {navGroups.map((group) => {
          const isOpen = openNavGroups[group.groupName] ?? true;
          const isAuditGroup = group.groupName === 'Pengaturan & Audit';

          return (
            <div
              key={group.groupName}
              className={`space-y-1 ${isAuditGroup ? 'pt-2 border-t border-slate-800/80' : ''}`}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => toggleNavGroup(group.groupName)}
                className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-semibold text-slate-400 uppercase tracking-wide hover:text-slate-200 transition group cursor-pointer"
              >
                <span className="truncate">{group.displayLabel}</span>
                {isOpen ? (
                  <ChevronDown
                    className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-200 shrink-0"
                    aria-hidden="true"
                  />
                ) : (
                  <ChevronRight
                    className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-200 shrink-0"
                    aria-hidden="true"
                  />
                )}
              </button>

              {isOpen && (
                <div className="space-y-0.5 pl-1">
                  {group.items.map((tab) => {
                    const Icon = tab.icon;
                    const isActive = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        aria-current={isActive ? 'page' : undefined}
                        onClick={() => {
                          onSelectTab(tab.id);
                          setAiNavTooltipPos(null);
                        }}
                        onMouseEnter={(e) => {
                          if (tab.id === 'ai-analysis' && anomalyDetectionResult.anomalies.length > 0) {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setAiNavTooltipPos({
                              top: Math.min(rect.top, window.innerHeight - 260),
                              left: rect.right + 10,
                            });
                          }
                        }}
                        onMouseLeave={() => {
                          if (tab.id === 'ai-analysis') {
                            setAiNavTooltipPos(null);
                          }
                        }}
                        onFocus={(e) => {
                          if (tab.id === 'ai-analysis' && anomalyDetectionResult.anomalies.length > 0) {
                            const rect = e.currentTarget.getBoundingClientRect();
                            setAiNavTooltipPos({
                              top: Math.min(rect.top, window.innerHeight - 260),
                              left: rect.right + 10,
                            });
                          }
                        }}
                        onBlur={() => {
                          if (tab.id === 'ai-analysis') {
                            setAiNavTooltipPos(null);
                          }
                        }}
                        className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors duration-150 text-left cursor-pointer ${
                          isActive
                            ? 'bg-blue-600 text-white font-semibold'
                            : 'text-slate-300 hover:text-white hover:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`h-4 w-4 shrink-0 ${
                              isActive
                                ? 'text-white'
                                : tab.isAi
                                  ? 'text-blue-300'
                                  : 'text-slate-400'
                            }`}
                            aria-hidden="true"
                          />
                          <span className="truncate">{tab.label}</span>
                        </div>
                        {tab.id === 'ai-analysis' && anomalyDetectionResult.anomalies.length > 0 && (
                          <span
                            className={`px-1.5 py-0.5 text-xs font-bold rounded whitespace-nowrap shrink-0 ${
                              isActive
                                ? 'bg-amber-300 text-slate-950'
                                : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                            }`}
                          >
                            {anomalyDetectionResult.anomalies.length}
                          </span>
                        )}
                      </button>
                    );
                  })}

                  {isAuditGroup && (
                    <>
                      {uiMode === 'advanced' && (
                        <button
                          type="button"
                          onClick={onOpenIntegrityModal}
                          title={
                            glAccountMismatchCount > 0
                              ? `Terdapat ${glAccountMismatchCount} rekening dengan selisih saldo vs Buku Besar (GL). Klik untuk audit.`
                              : 'Pemeriksaan Integritas Akuntansi & Dual-Entry Ledger'
                          }
                          className="w-full flex items-center justify-between px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                        >
                          <span className="flex items-center gap-2.5 min-w-0">
                            {totalSyncedIssues > 0 ? (
                              <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" />
                            ) : (
                              <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                            )}
                            <span className="truncate">Audit Akuntansi</span>
                          </span>
                          {totalSyncedIssues > 0 ? (
                            <span className="text-xs font-mono tabular-nums font-bold text-rose-400 shrink-0">
                              {totalSyncedIssues}
                            </span>
                          ) : (
                            <span className="text-xs font-semibold text-emerald-400/90 shrink-0">
                              OK
                            </span>
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={onOpenAuditLogModal}
                        title="Buka Log Audit Aktivitas & Perubahan State Finansial (Ekspor JSON/CSV)"
                        className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                      >
                        <ScrollText className="h-4 w-4 text-slate-400 shrink-0" />
                        <span className="truncate">Log Audit</span>
                      </button>

                      <button
                        type="button"
                        onClick={onOpenSecurityModal}
                        title="Keamanan Akun: Ganti Kata Sandi, Kebijakan Privasi & Hapus Akun (UU PDP)"
                        className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                      >
                        <Settings className="h-4 w-4 text-slate-400 shrink-0" />
                        <span className="truncate">Akun &amp; Keamanan</span>
                      </button>

                      <button
                        type="button"
                        onClick={onOpenBackupModal}
                        title="Cadangkan Seluruh Data Aplikasi ke File JSON Terenkripsi"
                        className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                      >
                        <Shield className="h-4 w-4 text-blue-400 shrink-0" />
                        <span className="truncate">Backup &amp; Restore</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {aiNavTooltipPos && anomalyDetectionResult.anomalies.length > 0 && (
        <div
          className="fixed z-50"
          style={{ top: aiNavTooltipPos.top, left: aiNavTooltipPos.left }}
        >
          <AnomalyTopSummaryTooltip detectionResult={anomalyDetectionResult} />
        </div>
      )}

      {/* Mode Tampilan (Ringkas Personal vs Akuntansi Lanjutan) & Help Trigger */}
      <div className="px-3.5 pb-2.5 pt-1 space-y-2 shrink-0">
        <div className="rounded-lg bg-slate-800/80 border border-slate-700/60 p-1.5">
          <div className="flex items-center justify-between px-1.5 pb-1">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Mode Tampilan
            </span>
            <span className="text-xs font-semibold text-blue-300">
              {uiModeShortLabel}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1" role="group" aria-label="Pilih mode tampilan aplikasi">
            <button
              type="button"
              aria-pressed={uiMode === 'personal'}
              onClick={() => uiMode !== 'personal' && onChangeUiMode('personal')}
              className={`px-2 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                uiMode === 'personal'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/70'
              }`}
            >
              Ringkas
            </button>
            <button
              type="button"
              aria-pressed={uiMode === 'advanced'}
              onClick={() => uiMode !== 'advanced' && onChangeUiMode('advanced')}
              className={`px-2 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                uiMode === 'advanced'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700/70'
              }`}
            >
              Akuntansi
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenOnboarding}
          className="w-full flex items-center justify-center gap-2 py-2 px-3 rounded-lg bg-slate-800/90 text-xs font-semibold text-slate-200 hover:text-white hover:bg-slate-700/80 transition-colors cursor-pointer border border-slate-700/50 whitespace-nowrap"
        >
          <HelpCircle className="h-3.5 w-3.5 shrink-0" />
          <span>Panduan Nusantara Wealth</span>
        </button>
      </div>

      {/* User Profile & Logout Footer */}
      <div className="p-3.5 border-t border-slate-800 space-y-2.5 shrink-0">
        <div
          className="flex items-center gap-3 px-2.5 py-2 rounded-xl bg-slate-800/50 border border-slate-800/80"
          title={`Masuk sebagai ${currentUser?.fullName || 'Pengguna'} (@${currentUser?.username || 'user'})`}
        >
          <div className="w-9 h-9 rounded-full bg-blue-600 flex items-center justify-center text-white font-extrabold text-sm shadow-inner shrink-0">
            {currentUser?.fullName ? currentUser.fullName.charAt(0).toUpperCase() : 'U'}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-slate-100 truncate">
              {currentUser?.fullName || 'Pengguna'}
            </p>
            <p className="text-xs text-slate-400 font-medium truncate">
              @{currentUser?.username || 'user'}
            </p>
          </div>
        </div>

        <PWAInstallButton variant="sidebar" />

        <button
          type="button"
          onClick={onLogout}
          title="Keluar (Logout)"
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-bold text-rose-300 hover:text-white bg-rose-500/10 hover:bg-rose-600 border border-rose-500/20 hover:border-rose-500 transition-colors cursor-pointer whitespace-nowrap"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" />
          <span>Keluar</span>
        </button>
      </div>
    </aside>
  );
};
