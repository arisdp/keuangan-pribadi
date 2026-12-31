import React from 'react';
import {
  ArrowRightLeft,
  CreditCard,
  LayoutDashboard,
  Menu,
  Plus,
  X,
} from 'lucide-react';
import { isSecondaryMobileTab } from '../../utils/navigationAndMode';

export interface MobileBottomNavProps {
  activeTab: string;
  isDrawerOpen: boolean;
  urgentBillsCount?: number;
  onSelectTab: (tabId: string) => void;
  onOpenQuickAdd: () => void;
  onToggleDrawer: () => void;
}

export const MobileBottomNav: React.FC<MobileBottomNavProps> = ({
  activeTab,
  isDrawerOpen,
  urgentBillsCount = 0,
  onSelectTab,
  onOpenQuickAdd,
  onToggleDrawer,
}) => {
  const isMoreActive = isDrawerOpen || isSecondaryMobileTab(activeTab);

  const navItemClass = (active: boolean) =>
    `relative flex flex-col items-center justify-center min-h-[48px] px-1 py-1.5 rounded-lg transition-colors duration-state-change cursor-pointer ${
      active
        ? 'text-light-primary font-semibold'
        : 'text-light-on-surface-variant hover:text-light-on-surface font-medium'
    }`;

  return (
    <nav
      aria-label="Navigasi bawah mobile"
      className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-light-surface-container-lowest/95 backdrop-blur-md border-t border-light-outline-variant pb-[env(safe-area-inset-bottom)]"
    >
      <div className="grid grid-cols-5 items-center h-16 px-1.5 gap-0.5 max-w-lg mx-auto">
        {/* 1. Ringkasan */}
        <button
          type="button"
          aria-current={!isDrawerOpen && activeTab === 'dashboard' ? 'page' : undefined}
          onClick={() => onSelectTab('dashboard')}
          className={navItemClass(!isDrawerOpen && activeTab === 'dashboard')}
        >
          {!isDrawerOpen && activeTab === 'dashboard' && (
            <span
              aria-hidden="true"
              className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-light-primary"
            />
          )}
          <LayoutDashboard className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-xs leading-tight mt-0.5 whitespace-nowrap">Ringkasan</span>
        </button>

        {/* 2. Transaksi */}
        <button
          type="button"
          aria-current={!isDrawerOpen && activeTab === 'transactions' ? 'page' : undefined}
          onClick={() => onSelectTab('transactions')}
          className={navItemClass(!isDrawerOpen && activeTab === 'transactions')}
        >
          {!isDrawerOpen && activeTab === 'transactions' && (
            <span
              aria-hidden="true"
              className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-light-primary"
            />
          )}
          <ArrowRightLeft className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-xs leading-tight mt-0.5 whitespace-nowrap">Transaksi</span>
        </button>

        {/* 3. Center Primary Action: Catat di Jurnal & Transaksi */}
        <div className="flex items-center justify-center px-0.5">
          <button
            type="button"
            onClick={onOpenQuickAdd}
            aria-label="Buka Jurnal dan Transaksi Mode Cepat untuk mencatat transaksi, transfer, atau bayar tagihan"
            className="w-full min-h-[48px] px-2 py-1.5 rounded-lg bg-light-primary hover:bg-light-primary-container active:scale-95 text-light-on-primary flex flex-col items-center justify-center transition-all duration-state-change cursor-pointer shadow-xs"
          >
            <span className="inline-flex items-center gap-0.5">
              <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
              {urgentBillsCount > 0 && (
                <span className="text-xs font-mono tabular-nums font-bold leading-none">
                  {urgentBillsCount}
                </span>
              )}
            </span>
            <span className="text-xs font-semibold leading-tight mt-0.5 whitespace-nowrap">
              Catat
            </span>
          </button>
        </div>

        {/* 4. Dompet / Rekening */}
        <button
          type="button"
          aria-current={!isDrawerOpen && activeTab === 'accounts' ? 'page' : undefined}
          onClick={() => onSelectTab('accounts')}
          className={navItemClass(!isDrawerOpen && activeTab === 'accounts')}
        >
          {!isDrawerOpen && activeTab === 'accounts' && (
            <span
              aria-hidden="true"
              className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-light-primary"
            />
          )}
          <CreditCard className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span className="text-xs leading-tight mt-0.5 whitespace-nowrap">Dompet</span>
        </button>

        {/* 5. Lainnya (Drawer trigger for Anggaran, Investasi, Utang, Laporan, Pengaturan) */}
        <button
          type="button"
          aria-expanded={isDrawerOpen}
          aria-controls="mobile-nav-drawer"
          onClick={onToggleDrawer}
          className={navItemClass(isMoreActive)}
        >
          {isMoreActive && (
            <span
              aria-hidden="true"
              className="absolute top-0 left-3 right-3 h-0.5 rounded-full bg-light-primary"
            />
          )}
          {isDrawerOpen ? (
            <X className="h-5 w-5 shrink-0" aria-hidden="true" />
          ) : (
            <Menu className="h-5 w-5 shrink-0" aria-hidden="true" />
          )}
          <span className="text-xs leading-tight mt-0.5 whitespace-nowrap">
            {isDrawerOpen ? 'Tutup' : 'Lainnya'}
          </span>
        </button>
      </div>
    </nav>
  );
};
