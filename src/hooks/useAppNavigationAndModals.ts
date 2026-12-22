import { useCallback, useEffect, useState, type RefObject } from 'react';
import type { TransactionEntryIntent } from '../components/transactions/TransactionsTab';
import type { QuickAddMode } from '../utils/quickAddEngine';
import type { SyncConflictInfo } from './usePostgresDebouncedSync';
import {
  buildAppHashRoute,
  isValidAppTab,
  isValidReportId,
  parseAppHashRoute,
} from '../utils/appRouting';

export interface UseAppNavigationAndModalsParams {
  isAuthenticated: boolean;
  mobileMenuTriggerRef: RefObject<HTMLButtonElement | null>;
}

/**
 * Consolidates URL-hash-synced workspace navigation, cross-tab jump intents,
 * keyboard shortcuts (Ctrl/Cmd+K, Alt+N, Escape), and modal visibility states
 * extracted from App.tsx.
 */
export function useAppNavigationAndModals({
  isAuthenticated,
  mobileMenuTriggerRef,
}: UseAppNavigationAndModalsParams) {
  const initialRoute =
    typeof window !== 'undefined'
      ? parseAppHashRoute(window.location.hash)
      : { tab: 'dashboard' as const, reportId: null };

  const [activeTab, setActiveTabState] = useState<string>(initialRoute.tab);
  const [activeReportSubTab, setActiveReportSubTab] = useState<string | null>(
    initialRoute.reportId
  );
  const [pendingReportId, setPendingReportId] = useState<string | null>(initialRoute.reportId);

  const syncWindowHash = useCallback((tab: string, reportId?: string | null) => {
    if (typeof window === 'undefined') return;
    const nextHash = buildAppHashRoute(tab, reportId);
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  }, []);

  const setActiveTab = useCallback(
    (nextTab: string) => {
      const safeTab = isValidAppTab(nextTab) ? nextTab : 'dashboard';
      setActiveTabState(safeTab);
      if (safeTab !== 'reports') {
        syncWindowHash(safeTab, null);
      } else {
        syncWindowHash(safeTab, activeReportSubTab);
      }
    },
    [activeReportSubTab, syncWindowHash]
  );

  const handleReportSubTabChange = useCallback(
    (reportId: string) => {
      if (!isValidReportId(reportId)) return;
      setActiveReportSubTab(reportId);
      if (activeTab === 'reports') {
        syncWindowHash('reports', reportId);
      }
    },
    [activeTab, syncWindowHash]
  );

  // Sync browser Back/Forward navigation and manual URL hash changes into React state
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleHashChange = () => {
      const parsed = parseAppHashRoute(window.location.hash);
      setActiveTabState(parsed.tab);
      if (parsed.tab === 'reports' && parsed.reportId) {
        setActiveReportSubTab(parsed.reportId);
        setPendingReportId(parsed.reportId);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Ensure authenticated sessions expose a clean hash URL on initial load
  useEffect(() => {
    if (!isAuthenticated || typeof window === 'undefined') return;
    if (!window.location.hash || window.location.hash === '#') {
      const targetHash = buildAppHashRoute(activeTab, activeReportSubTab);
      window.history.replaceState(null, '', targetHash);
    }
  }, [isAuthenticated, activeTab, activeReportSubTab]);

  // Cross-tab jump intents
  const [transactionEntryIntent, setTransactionEntryIntent] =
    useState<TransactionEntryIntent | null>(null);
  const [pendingTransactionSearch, setPendingTransactionSearch] = useState<string | null>(null);
  const [pendingFocusAccountId, setPendingFocusAccountId] = useState<string | null>(null);
  const [pendingCoaSearch, setPendingCoaSearch] = useState<string | null>(null);
  const [pendingPayDebtId, setPendingPayDebtId] = useState<string | null>(null);

  // Navigation drawer & sidebar group collapse state
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);
  const [openNavGroups, setOpenNavGroups] = useState<Record<string, boolean>>({
    'Utama & Harian': true,
    'Anggaran & Kekayaan': true,
    'Laporan & Analisis': true,
    'Pengaturan & Audit': true,
  });

  const toggleNavGroup = useCallback((groupName: string) => {
    setOpenNavGroups((prev) => ({
      ...prev,
      [groupName]: !prev[groupName],
    }));
  }, []);

  // Modals & overlays
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [showQuickAddModal, setShowQuickAddModal] = useState(false);
  const [isBatchPriceModalOpen, setIsBatchPriceModalOpen] = useState(false);
  const [syncConflict, setSyncConflict] = useState<SyncConflictInfo | null>(null);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState<boolean>(false);
  const [showResetDataModal, setShowResetDataModal] = useState<boolean>(false);
  const [resetConfirmText, setResetConfirmText] = useState<string>('');
  const [isResettingData, setIsResettingData] = useState<boolean>(false);
  const [showBackupModal, setShowBackupModal] = useState<boolean>(false);
  const [showIntegrityModal, setShowIntegrityModal] = useState<boolean>(false);
  const [showSecurityModal, setShowSecurityModal] = useState<boolean>(false);
  const [showAuditLogModal, setShowAuditLogModal] = useState<boolean>(false);

  const openTransactionEntry = useCallback(
    (mode: QuickAddMode = 'expense', detailExpanded = false) => {
      setMobileMenuOpen(false);
      setActiveTab('transactions');
      setTransactionEntryIntent({
        mode,
        detailExpanded,
        nonce: Date.now(),
      });
    },
    [setActiveTab]
  );

  // Escape closes mobile drawer and restores focus cleanly
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        mobileMenuTriggerRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [mobileMenuOpen, mobileMenuTriggerRef]);

  // Global keyboard shortcuts: Ctrl/Cmd+K opens Global Search; Alt+N opens Catat Cepat
  useEffect(() => {
    if (!isAuthenticated) return;
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isCmdOrCtrlK = (event.metaKey || event.ctrlKey) && !event.altKey && key === 'k';
      const isAltN = event.altKey && !event.ctrlKey && !event.metaKey && key === 'n';
      if (!isCmdOrCtrlK && !isAltN) return;

      const target = event.target as HTMLElement | null;
      const isEditable =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isAltN && isEditable) return;

      event.preventDefault();
      if (isCmdOrCtrlK) {
        setIsGlobalSearchOpen((prev) => !prev);
      } else {
        setShowQuickAddModal(true);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [isAuthenticated]);

  return {
    activeTab,
    setActiveTab,
    activeReportSubTab,
    handleReportSubTabChange,
    pendingReportId,
    setPendingReportId,
    transactionEntryIntent,
    setTransactionEntryIntent,
    openTransactionEntry,
    pendingTransactionSearch,
    setPendingTransactionSearch,
    pendingFocusAccountId,
    setPendingFocusAccountId,
    pendingCoaSearch,
    setPendingCoaSearch,
    pendingPayDebtId,
    setPendingPayDebtId,
    mobileMenuOpen,
    setMobileMenuOpen,
    openNavGroups,
    toggleNavGroup,
    isGlobalSearchOpen,
    setIsGlobalSearchOpen,
    showQuickAddModal,
    setShowQuickAddModal,
    isBatchPriceModalOpen,
    setIsBatchPriceModalOpen,
    syncConflict,
    setSyncConflict,
    isResolvingConflict,
    setIsResolvingConflict,
    showLogoutModal,
    setShowLogoutModal,
    showResetDataModal,
    setShowResetDataModal,
    resetConfirmText,
    setResetConfirmText,
    isResettingData,
    setIsResettingData,
    showBackupModal,
    setShowBackupModal,
    showIntegrityModal,
    setShowIntegrityModal,
    showSecurityModal,
    setShowSecurityModal,
    showAuditLogModal,
    setShowAuditLogModal,
  };
}
