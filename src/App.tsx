import { syncToPostgres, syncFromPostgres, logoutUserPostgres } from './apiClient';
import { GlobalToastContainer } from './components/GlobalToastContainer';
import { showToast } from './utils/toast';
import {
  clearAuditEvents,
  recordAuditEvent,
  setAuditActiveUser,
} from './utils/auditLogger';
import { formatCurrencyIDR } from './utils/formatters';
import type { ImportedTransactionInput } from './components/BankStatementImportModal';
import type { ResolvedStatementFormat } from './utils/statementImporter';
import {
  applyAccountBalanceChange,
  applyCreditBillPayment,
  applyTransactionsToAccounts,
  buildBatchSyncedFixedAssetDepreciationAdjustments,
  buildSyncedFixedAssetDepreciationAdjustment,
  calculateAccountGLBalance,
  calculateCombinedPortfolioWealth,
  calculateTotalDebts,
  calculateTotalEmergencyFund,
  calculateTotalLiquidCash,
  computePendingYearEndFixedAssetDepreciations,
  createAccountRecord,
  DebtReconciliationPayload,
  getAccountCreditBill,
  getLiquidAccounts,
  getTransactionAccountDelta,
  isCreditAccount,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  reconcileDebtAndPaymentBreakdown,
  resolveDebtInstallmentAccounting,
  syncKprDebtsToFixedAssets,
  toLocalYYYYMMDD,
  updateAccountMetadataAndStartingBalance,
} from './utils/accountingEngine';
import { computeGoldAwareBuyUpdate, isGoldInvestmentAsset } from './utils/goldPricing';
import { secureStorage } from './utils/secureStorage';
import {
  clearLegacyLocalAccountNumberVault,
  mergeLegacyLocalNumbersForDbMigration,
} from './utils/localAccountNumberVault';

import {
  detect7DayFrequencyVelocityAlerts,
  detectCategorySpendingAnomalies,
} from './utils/anomalyDetection';
import {
  applyBulkEditToTransactions,
  applyCategorizationRulesToTransactions,
  buildReimbursementSettlement,
  BulkEditTransactionPatch,
  DEFAULT_STARTER_CATEGORIZATION_RULES,
} from './utils/smartWorkflowEngine';
import {
  DEFAULT_FX_RATES_TO_IDR,
  normalizeFxRates,
  revalueForeignCurrencyAccounts,
} from './utils/currencyFxEngine';
import {
  enqueueOfflineTransaction,
  flushOfflineTransactionQueue,
  loadOfflineTransactionQueue,
} from './utils/offlineQueueEngine';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineQueueIndicator } from './components/OfflineQueueIndicator';
import { AnomalyTopSummaryTooltip } from './components/AnomalyTopSummaryTooltip';
import {
  BackupDetailsDrawer,
  FinancialSummaryModalButton,
  MiniSparklineStatsRow,
  SpringGlowCard,
} from './components/SpringGlowCard';
import { useState, useEffect, useRef, useMemo, lazy, Suspense } from 'react';
import {
  AppUiMode,
  Transaction,
  Account,
  AccountType,
  CategorizationRule,
  CategoryBudget,
  CurrencyCode,
  Debt,
  EmergencyFundConfig,
  EmergencyFundTransaction,
  FixedAsset,
  FixedAssetAdjustment,
  FixedAssetCategory,
  InvestmentAsset,
  InvestmentGoal,
  User,
  RecurringTransaction,
  SavingsGoal,
  KprPreset,
  KprCoaMappingConfig,
  MonthlyClosingStatement,
  SourceDocumentRecord,
  AuditPreparationItem,
  WorkspaceRole,
} from './types';
import { getUiModeCopy } from './utils/navigationAndMode';
import { buildJournalLedger } from './utils/accountingLedger';
import { findLockedClosingForDate } from './utils/monthlyClosingAudit';
import {
  DEFAULT_KPR_COA_MAPPING,
  DEFAULT_KPR_PRESETS,
  saveStoredKprPresets,
  resetStoredKprPresets,
  saveStoredKprCoaMapping,
  resetStoredKprCoaMapping,
  resolveEffectiveKprCoaMapping,
} from './utils/kprPresets';
import {
  INITIAL_ACCOUNTS,
  INITIAL_BUDGETS,
  INITIAL_TRANSACTIONS,
  INITIAL_DEBTS,
  INITIAL_EMERGENCY_CONFIG,
  INITIAL_EMERGENCY_TXS,
  INITIAL_INVESTMENTS,
  INITIAL_RECURRING_TRANSACTIONS
} from './initialData';
import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  mergeMissingDefaultCategories,
  normalizeCanonicalCategoryName,
  saveStoredCategories
} from './categoryHierarchy';

import { LoginScreen } from './components/LoginScreen';
import type { AdjustingEntryDraft } from './components/AdjustingEntriesPanel';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MobileBottomNav } from './components/MobileBottomNav';
import type { TransactionEntryIntent } from './components/TransactionsTab';

const DashboardTab = lazy(() =>
  import('./components/DashboardTab').then((m) => ({ default: m.DashboardTab }))
);
const OnboardingModal = lazy(() =>
  import('./components/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
const BackupDataModal = lazy(() =>
  import('./components/BackupDataModal').then((m) => ({ default: m.BackupDataModal }))
);
const AccountingIntegrityModal = lazy(() =>
  import('./components/AccountingIntegrityModal').then((m) => ({ default: m.AccountingIntegrityModal }))
);
const AccountSecurityModal = lazy(() =>
  import('./components/AccountSecurityModal').then((m) => ({ default: m.AccountSecurityModal }))
);
const AuditLogModal = lazy(() =>
  import('./components/AuditLogModal').then((m) => ({ default: m.AuditLogModal }))
);
const BatchInvestmentPriceModal = lazy(() =>
  import('./components/BatchInvestmentPriceModal').then((m) => ({ default: m.BatchInvestmentPriceModal }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);
import { buildUnifiedDebts } from './utils/unifiedDebts';
import type { GlobalSearchActionPayload } from './utils/globalSearchEngine';
import {
  applyCompensatingUndoToState,
  applySingleTransactionDelete,
  applySingleTransactionEdit,
  computeCompensatingUndoPatchFromBeforeAfter,
  LedgerDomainState,
  TransactionEditPatch,
} from './utils/transactionEditAndUndo';
import {
  computeSyncDomainFingerprints,
  rehydrateOffloadedReceipts,
} from './utils/syncDirtyTracker';
import { usePostgresDebouncedSync, SyncConflictInfo } from './hooks/usePostgresDebouncedSync';
import { useBudgetAndEmergencyHandlers } from './hooks/useBudgetAndEmergencyHandlers';
import { useSavingsAndSnapshotHandlers } from './hooks/useSavingsAndSnapshotHandlers';
import { useInvestmentAndAssetHandlers } from './hooks/useInvestmentAndAssetHandlers';
import { useDebtAndKprHandlers } from './hooks/useDebtAndKprHandlers';
import { useAdjustingEntryHandlers } from './hooks/useAdjustingEntryHandlers';
import { useTransactionCreationHandler } from './hooks/useTransactionCreationHandler';
import {
  canRolePerformAction,
  WorkspacePermissionAction,
} from './utils/workspaceEntityEngine';
import { PENDING_INITIAL_SEED_STORAGE_KEY } from './AppShell';

const TransactionsTab = lazy(() =>
  import('./components/TransactionsTab').then((m) => ({ default: m.TransactionsTab }))
);
const BudgetTab = lazy(() =>
  import('./components/BudgetTab').then((m) => ({ default: m.BudgetTab }))
);
const EmergencyFundTab = lazy(() =>
  import('./components/EmergencyFundTab').then((m) => ({ default: m.EmergencyFundTab }))
);
const DebtTab = lazy(() =>
  import('./components/DebtTab').then((m) => ({ default: m.DebtTab }))
);
const AiAnalysisTab = lazy(() =>
  import('./components/AiAnalysisTab').then((m) => ({ default: m.AiAnalysisTab }))
);
const AccountsTab = lazy(() =>
  import('./components/AccountsTab').then((m) => ({ default: m.AccountsTab }))
);
const InvestmentTab = lazy(() =>
  import('./components/InvestmentTab').then((m) => ({ default: m.InvestmentTab }))
);
const ReportsTab = lazy(() =>
  import('./components/ReportsTab').then((m) => ({ default: m.ReportsTab }))
);
const MasterCategoryManager = lazy(() =>
  import('./components/MasterCategoryManager').then((m) => ({ default: m.MasterCategoryManager }))
);
import {
  applyBatchEnvelopeTransfers,
  applyEnvelopeTransfer,
  EnvelopeTransferInput,
} from './utils/budgetBurnRateEngine';
import { buildUpcomingObligations, QuickAddMode } from './utils/quickAddEngine';
import {
  applyBatchInvestmentPriceUpdates,
  BatchPriceUpdateInput,
  deleteNetWorthSnapshot,
  loadNetWorthSnapshots,
  NetWorthSnapshot,
  recordNetWorthSnapshot,
  saveNetWorthSnapshots,
} from './utils/portfolioValuationEngine';
import { DEFAULT_INVESTMENT_GOALS } from './components/InvestmentGoalSection';
import {
  validateMasterIntegrityOnLoad,
  getStoredCoaList,
  getAccountCoaMapping,
  factoryResetMasterData,
  DEFAULT_COA_LIST,
  mergeMissingDefaultCoas,
  scanCoaDuplicatesAndUnused,
  CoaScanResult,
  AccountCOA,
  MasterChangeLog,
  getMasterChangeLogs,
  hydrateMasterCoaAndLogs,
  subscribeMasterConfigUpdates,
} from './coaUtils';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  MasterReferenceCatalog,
  mergeMasterReferenceCatalog,
} from './utils/masterReferenceCatalog';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import { useTheme } from './ThemeContext';

import {
  TrendingUp,
  TrendingDown,
  LayoutDashboard,
  ArrowRightLeft,
  Settings,
  PiggyBank,
  Activity,
  Coins,
  Menu,
  X,
  CreditCard,
  LogOut,
  HelpCircle,
  Shield,
  ShieldCheck,
  BookOpen,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  FolderTree,
  Database,
  RefreshCw,
  ScrollText,
  Copy,
  Check,
  Home,
  Car,
  Plus,
  Search,
  ShieldAlert
} from 'lucide-react';

const generateUniqueId = (prefix: string): string => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch { }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export default function App({ onLogout }: { onLogout?: () => void } = {}) {
  const { theme, toggleTheme } = useTheme();
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [transactionEntryIntent, setTransactionEntryIntent] = useState<TransactionEntryIntent | null>(null);
  const [pendingTransactionSearch, setPendingTransactionSearch] = useState<string | null>(null);
  const [pendingFocusAccountId, setPendingFocusAccountId] = useState<string | null>(null);
  const [pendingCoaSearch, setPendingCoaSearch] = useState<string | null>(null);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [isBatchPriceModalOpen, setIsBatchPriceModalOpen] = useState(false);
  const [netWorthSnapshots, setNetWorthSnapshots] = useState<NetWorthSnapshot[]>([]);
  const [syncConflict, setSyncConflict] = useState<SyncConflictInfo | null>(null);
  const [isResolvingConflict, setIsResolvingConflict] = useState(false);

  const openTransactionEntry = (mode: QuickAddMode = 'expense', detailExpanded = false) => {
    setMobileMenuOpen(false);
    setActiveTab('transactions');
    setTransactionEntryIntent({
      mode,
      detailExpanded,
      nonce: Date.now(),
    });
  };

  const scrollWorkspaceToTop = () => {
    mainScrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Current user session
  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    const saved = secureStorage.getItem('fin_current_user');
    return saved ? JSON.parse(saved) : null;
  });
  const [workspaceRole, setWorkspaceRole] = useState<WorkspaceRole>(() => {
    const saved = secureStorage.getItem('fin_current_user');
    try {
      const parsed = saved ? JSON.parse(saved) : null;
      if (parsed?.role === 'finance' || parsed?.role === 'auditor' || parsed?.role === 'owner') {
        return parsed.role;
      }
    } catch { }
    return 'owner';
  });

  // Core domain states hydrated from PostgreSQL
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [budgets, setBudgets] = useState<CategoryBudget[]>([]);
  const [debts, setDebts] = useState<Debt[]>([]);
  const [investments, setInvestments] = useState<InvestmentAsset[]>([]);
  const [fixedAssets, setFixedAssets] = useState<FixedAsset[]>([]);
  const [emergencyConfig, setEmergencyConfig] = useState<EmergencyFundConfig>({
    jobStability: 'medium',
    dependents: 0,
    monthlyExpense: 0,
  });
  const [emergencyTransactions, setEmergencyTransactions] = useState<EmergencyFundTransaction[]>([]);

  // Master data and configuration states
  const [masterCategories, setMasterCategories] = useState<CategoryNode[]>(DEFAULT_CATEGORY_HIERARCHY);
  const [coaList, setCoaList] = useState<AccountCOA[]>(() => [...DEFAULT_COA_LIST]);
  const [masterChangeLogs, setMasterChangeLogs] = useState<MasterChangeLog[]>([]);
  const [kprPresets, setKprPresets] = useState<KprPreset[]>(DEFAULT_KPR_PRESETS);
  const [kprCoaMapping, setKprCoaMapping] = useState<KprCoaMappingConfig>(DEFAULT_KPR_COA_MAPPING);
  const [investmentGoals, setInvestmentGoals] = useState<InvestmentGoal[]>([]);
  const [referenceCatalog, setReferenceCatalog] = useState<MasterReferenceCatalog>(
    DEFAULT_MASTER_REFERENCE_CATALOG
  );
  const accountsWithIcons = useMemo(() => {
    const iconMap = referenceCatalog.accountIcons;
    if (!iconMap || Object.keys(iconMap).length === 0) return accounts;
    return accounts.map((acc) => {
      const override = iconMap[acc.id];
      return override ? { ...acc, iconKey: override } : acc;
    });
  }, [accounts, referenceCatalog.accountIcons]);
  const [monthlyClosings, setMonthlyClosings] = useState<MonthlyClosingStatement[]>([]);
  const [sourceDocuments, setSourceDocuments] = useState<SourceDocumentRecord[]>([]);
  const [auditPreparationItems, setAuditPreparationItems] = useState<AuditPreparationItem[]>([]);
  const [categorizationRules, setCategorizationRules] = useState<CategorizationRule[]>(
    DEFAULT_STARTER_CATEGORIZATION_RULES
  );
  const [fxRates, setFxRates] = useState<Record<string, number>>(DEFAULT_FX_RATES_TO_IDR);
  const [uiMode, setUiMode] = useState<AppUiMode>('personal');
  const [offlinePendingCount, setOfflinePendingCount] = useState<number>(0);

  // Hydrate user-scoped preferences (local cache before Postgres authoritative hydration) and offline queue
  useEffect(() => {
    const uname = currentUser?.username;
    if (!uname) return;
    try {
      const savedRules = window.localStorage.getItem(`fin_auto_rules_${uname}`);
      if (savedRules) {
        const parsed = JSON.parse(savedRules);
        if (Array.isArray(parsed)) setCategorizationRules(parsed);
      }
      const savedFx = window.localStorage.getItem(`fin_fx_rates_${uname}`);
      if (savedFx) {
        const parsedFx = JSON.parse(savedFx);
        if (parsedFx && typeof parsedFx === 'object') {
          setFxRates(normalizeFxRates(parsedFx));
        }
      }
      const savedUiMode = window.localStorage.getItem(`fin_ui_mode_${uname}`);
      if (savedUiMode === 'personal' || savedUiMode === 'advanced') {
        setUiMode(savedUiMode);
      }
      setOfflinePendingCount(loadOfflineTransactionQueue(uname).length);
    } catch {
      // Ignore localStorage parse errors safely
    }
  }, [currentUser?.username]);

  const canPerform = (action: WorkspacePermissionAction) =>
    canRolePerformAction(workspaceRole, action);
  const activeWorkspaceRole = workspaceRole;

  const requireWritePermission = (actionDesc: string): boolean => {
    if (canPerform('write_transaction')) return true;
    showToast({
      type: 'warning',
      title: 'Mode Peninjau / Auditor (Hanya Baca)',
      message: `Akun berstatus hanya-baca tidak diizinkan ${actionDesc}.`,
      duration: 4500,
    });
    return false;
  };

  useEffect(() => {
    saveStoredCategories(masterCategories);
  }, [masterCategories]);

  useEffect(() => {
    saveStoredKprPresets(kprPresets);
  }, [kprPresets]);

  useEffect(() => {
    saveStoredKprCoaMapping(kprCoaMapping);
  }, [kprCoaMapping]);

  useEffect(() => {
    const unsubscribe = subscribeMasterConfigUpdates(() => {
      const latestCoas = getStoredCoaList();
      setCoaList((prev) => (JSON.stringify(prev) === JSON.stringify(latestCoas) ? prev : latestCoas));
      const latestLogs = getMasterChangeLogs();
      setMasterChangeLogs((prev) => (JSON.stringify(prev) === JSON.stringify(latestLogs) ? prev : latestLogs));
    });
    return unsubscribe;
  }, []);

  // Recurring transactions
  const [recurringTransactions, setRecurringTransactions] = useState<RecurringTransaction[]>([]);

  const urgentQuickAddBillsCount = useMemo(
    () =>
      buildUpcomingObligations({
        recurringTransactions,
        accounts,
        debts,
        transactions,
        urgentHorizonDays: 14,
        maxHorizonDays: 14,
      }).length,
    [recurringTransactions, accounts, debts, transactions]
  );

  // Savings goals
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);

  const {
    currentNetWorthForValuation,
    handleCaptureNetWorthSnapshot,
    handleDeleteNetWorthSnapshot,
    handleBatchUpdateInvestmentPrices,
    handleAddSavingsGoal,
    handleUpdateSavingsGoal,
    handleDeleteSavingsGoal,
    handleDepositSavingsGoal,
  } = useSavingsAndSnapshotHandlers({
    username: currentUser?.username,
    accounts,
    emergencyTransactions,
    fixedAssets,
    debts,
    investments,
    setInvestments,
    setNetWorthSnapshots,
    setSavingsGoals,
    requireWritePermission,
  });

  // Global keyboard shortcuts: Ctrl/Cmd+K opens Global Search; Alt+N jumps directly to Catat Transaksi
  useEffect(() => {
    if (!currentUser) return;
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      const isCmdOrCtrlK = (event.metaKey || event.ctrlKey) && !event.altKey && key === 'k';
      const isAltN = event.altKey && !event.ctrlKey && !event.metaKey && key === 'n';
      if (!isCmdOrCtrlK && !isAltN) return;

      const target = event.target as HTMLElement | null;
      const isEditable =
        Boolean(target) &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (isAltN && isEditable) return;

      event.preventDefault();
      if (isCmdOrCtrlK) {
        setIsGlobalSearchOpen((prev) => !prev);
      } else {
        openTransactionEntry('expense', false);
      }
    };
    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [currentUser]);

  // Sync recurring transactions to Service Worker (sw.js) for local push notifications (due <= 3 days)
  useEffect(() => {
    if ('serviceWorker' in navigator && recurringTransactions && recurringTransactions.length > 0) {
      const notifySW = () => {
        const payload = {
          type: 'CHECK_RECURRING_DUE',
          recurringTransactions
        };
        if (navigator.serviceWorker.controller) {
          navigator.serviceWorker.controller.postMessage(payload);
        } else {
          navigator.serviceWorker.ready.then((reg) => {
            reg.active?.postMessage(payload);
          }).catch(() => { });
        }
      };

      notifySW();

      const handleFocus = () => notifySW();
      window.addEventListener('focus', handleFocus);
      return () => window.removeEventListener('focus', handleFocus);
    }
  }, [recurringTransactions]);

  // PostgreSQL sync state
  const [loadingPg, setLoadingPg] = useState<boolean>(false);
  const [isPgHydrated, setIsPgHydrated] = useState<boolean>(false);
  const [pgHydrationError, setPgHydrationError] = useState<string | null>(null);
  const [pgReloadCounter, setPgReloadCounter] = useState<number>(0);
  const [showPgCardMetadata, setShowPgCardMetadata] = useState<boolean>(false);
  const prefersReducedMotion = useReducedMotion();
  const [pgCardStatus, setPgCardStatus] = useState<'Aktif' | 'Tertunda' | 'Selesai'>('Aktif');
  const [pgAssetSubCategory, setPgAssetSubCategory] = useState<'all' | 'properti' | 'kendaraan'>('all');
  const [pgCardNote, setPgCardNote] = useState<string>('');
  const [pgNoteSaveState, setPgNoteSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const pgNoteSaveTimerRef = useRef<number | null>(null);
  const pgNoteIdleTimerRef = useRef<number | null>(null);
  const [pgMetadataCopied, setPgMetadataCopied] = useState<boolean>(false);
  const [showPgStatusMenu, setShowPgStatusMenu] = useState<boolean>(false);
  const pgStatusMenuRef = useRef<HTMLDivElement | null>(null);
  const pendingInitialSeedRef = useRef<'empty' | 'sample' | null>(null);

  useEffect(() => {
    if (!currentUser?.username) return;
    try {
      const saved = window.localStorage.getItem(`fin_pg_card_note_${currentUser.username}`);
      if (saved !== null) setPgCardNote(saved);
    } catch {
      // Ignore storage access errors
    }
  }, [currentUser?.username]);

  useEffect(() => {
    return () => {
      if (pgNoteSaveTimerRef.current !== null) window.clearTimeout(pgNoteSaveTimerRef.current);
      if (pgNoteIdleTimerRef.current !== null) window.clearTimeout(pgNoteIdleTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!showPgStatusMenu) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (pgStatusMenuRef.current && !pgStatusMenuRef.current.contains(event.target as Node)) {
        setShowPgStatusMenu(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setShowPgStatusMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [showPgStatusMenu]);

  // Automatic scheduled transaction processing after PostgreSQL hydration
  useEffect(() => {
    if (!currentUser || loadingPg || !isPgHydrated || recurringTransactions.length === 0) return;

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth() + 1;
    const currentDay = now.getDate();
    const currentYM = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;

    let newTxsToAdd: Transaction[] = [];
    let updatedAccounts = [...accounts];
    let updatedRecurring = [...recurringTransactions];
    let hasChanges = false;

    updatedRecurring = updatedRecurring.map((rec) => {
      if (!rec.isActive) return rec;

      const isProcessedThisMonth = rec.lastProcessedDate && rec.lastProcessedDate.startsWith(currentYM);
      if (isProcessedThisMonth) return rec;

      if (currentDay >= rec.dayOfMonth) {
        const scheduledDayStr = String(Math.min(rec.dayOfMonth, 28)).padStart(2, '0');
        const txDate = `${currentYM}-${scheduledDayStr}`;

        const normalizedRecAmt = normalizeAbsAmount(rec.amount);
        const newTx: Transaction = {
          id: `tx-rec-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          date: txDate,
          accountId: rec.accountId,
          type: rec.type,
          category: rec.category,
          description: `[Jadwal Otomatis] ${rec.title}${rec.description ? ` - ${rec.description}` : ''}`,
          amount: normalizedRecAmt,
        };

        newTxsToAdd.push(newTx);

        // Adjust target account balance using centralized accounting engine
        updatedAccounts = updatedAccounts.map((acc) => {
          if (acc.id === rec.accountId) {
            return applyAccountBalanceChange(acc, getTransactionAccountDelta(newTx));
          }
          return acc;
        });

        hasChanges = true;
        return {
          ...rec,
          lastProcessedDate: txDate,
        };
      }

      return rec;
    });

    if (hasChanges && newTxsToAdd.length > 0) {
      setTransactions((prev) => [...newTxsToAdd, ...prev]);
      setAccounts(updatedAccounts);
      setRecurringTransactions(updatedRecurring);
    }
  }, [currentUser, loadingPg, isPgHydrated]);

  const uiModeCopy = useMemo(() => getUiModeCopy(uiMode), [uiMode]);

  // Streamlined 4-Group Navigation adapted cleanly between Personal Ringkas & Akuntansi Lanjutan
  const NAV_GROUPS = useMemo(
    () => [
      {
        groupName: 'Utama & Harian',
        displayLabel: 'Utama & Harian',
        items: [
          { id: 'dashboard', label: 'Dashboard Utama', icon: LayoutDashboard },
          {
            id: 'transactions',
            label: uiMode === 'personal' ? 'Catat & Riwayat' : 'Jurnal & Transaksi',
            icon: ArrowRightLeft,
          },
          { id: 'accounts', label: 'Dompet & Rekening', icon: Coins },
        ],
      },
      {
        groupName: 'Anggaran & Kekayaan',
        displayLabel: 'Anggaran & Kekayaan',
        items: [
          { id: 'budget', label: 'Anggaran Bulanan', icon: Settings },
          { id: 'emergency-fund', label: 'Dana Darurat', icon: PiggyBank },
          { id: 'investments', label: 'Investasi & Portofolio', icon: TrendingUp },
          { id: 'debts', label: 'Utang & Cicilan KPR', icon: CreditCard },
        ],
      },
      {
        groupName: 'Laporan & Analisis',
        displayLabel: 'Laporan & Analisis',
        items: [
          {
            id: 'reports',
            label: uiMode === 'personal' ? 'Laporan Keuangan' : 'Laporan & Pembukuan',
            icon: BookOpen,
          },
          { id: 'ai-analysis', label: 'Analisis Pengeluaran', icon: Activity, isAi: true },
        ],
      },
      {
        groupName: 'Pengaturan & Audit',
        displayLabel: uiMode === 'personal' ? 'Pengaturan & Data' : 'Pengaturan & Audit',
        items:
          uiMode === 'advanced'
            ? [{ id: 'master-categories', label: 'Master Kategori & COA', icon: FolderTree }]
            : [],
      },
    ],
    [uiMode]
  );

  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const handleChangeUiMode = (nextMode: AppUiMode) => {
    setUiMode(nextMode);
    if (currentUser?.username) {
      try {
        window.localStorage.setItem(`fin_ui_mode_${currentUser.username}`, nextMode);
      } catch {
        // Ignore storage quota errors
      }
    }
    if (nextMode === 'personal' && activeTab === 'master-categories') {
      setActiveTab('dashboard');
    }
    showToast({
      type: 'info',
      title: nextMode === 'personal' ? 'Mode Ringkas (Personal) Aktif' : 'Mode Akuntansi Lanjutan Aktif',
      message:
        nextMode === 'personal'
          ? 'Tampilan disederhanakan untuk pembukuan pribadi harian. Fitur COA & audit tetap tersedia kapan saja lewat tombol mode.'
          : 'Fitur lengkap Akuntansi PSAK, Master COA, Buku Besar, dan Audit Integritas kini ditampilkan.',
      duration: 4000,
    });
  };
  const [pendingPayDebtId, setPendingPayDebtId] = useState<string | null>(null);
  const [pendingReportId, setPendingReportId] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState<boolean>(false);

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
  }, [mobileMenuOpen]);
  const [openNavGroups, setOpenNavGroups] = useState<Record<string, boolean>>({
    'Utama & Harian': true,
    'Anggaran & Kekayaan': true,
    'Laporan & Analisis': true,
    'Pengaturan & Audit': true,
  });

  const toggleNavGroup = (groupName: string) => {
    setOpenNavGroups((prev) => ({
      ...prev,
      [groupName]: !prev[groupName],
    }));
  };

  // Modals for Logout, Reset Data, and Encrypted Backup
  const [showLogoutModal, setShowLogoutModal] = useState<boolean>(false);
  const [showResetDataModal, setShowResetDataModal] = useState<boolean>(false);
  const [resetConfirmText, setResetConfirmText] = useState<string>('');
  const [isResettingData, setIsResettingData] = useState<boolean>(false);
  const [showBackupModal, setShowBackupModal] = useState<boolean>(false);
  const [showIntegrityModal, setShowIntegrityModal] = useState<boolean>(false);
  const [showSecurityModal, setShowSecurityModal] = useState<boolean>(false);
  const [showAuditLogModal, setShowAuditLogModal] = useState<boolean>(false);

  // Lazy General Ledger computation: only build full double-entry journal lines when viewing Reports,
  // Advanced Accounts GL, Accounting Integrity Audit, or Backup export — zero cost on Dashboard/Transactions.
  const computeFreshJournalLedger = () =>
    buildJournalLedger(transactions, accounts, coaList, debts, masterCategories, investments);

  const needsUiJournalLedger =
    activeTab === 'reports' ||
    (activeTab === 'accounts' && uiMode === 'advanced') ||
    showIntegrityModal ||
    showBackupModal;

  const journalLedger = useMemo(
    () =>
      needsUiJournalLedger
        ? buildJournalLedger(transactions, accounts, coaList, debts, masterCategories, investments)
        : { entries: [], lines: [] },
    [needsUiJournalLedger, transactions, accounts, coaList, debts, masterCategories, investments]
  );

  // Sync centralized audit logger active tenant scope
  useEffect(() => {
    const activeUserId = currentUser
      ? currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`
      : null;
    setAuditActiveUser(activeUserId);
  }, [currentUser]);

  // Track user workspace navigation activity after PostgreSQL hydration
  useEffect(() => {
    if (!currentUser || !isPgHydrated) return;
    recordAuditEvent({
      domain: 'navigation',
      action: 'navigation.tab_changed',
      summary: `Membuka halaman "${activeTab}".`,
      metadata: { tab: activeTab },
    });
  }, [activeTab, currentUser, isPgHydrated]);

  // A1 Hardening: Continuous global GL vs Account Balance mismatch check
  const glAccountMismatchCount = useMemo(() => {
    if (!accounts || accounts.length === 0) return 0;
    return accounts.filter(
      (acc) => Math.abs(calculateAccountGLBalance(acc, transactions).difference) >= 0.01
    ).length;
  }, [accounts, transactions]);
  const startupIntegrityCheckedUserRef = useRef<string | null>(null);

  // Centralized COA and ledger anomaly scan state
  const [coaScanResult, setCoaScanResult] = useState<CoaScanResult>(() =>
    scanCoaDuplicatesAndUnused(DEFAULT_COA_LIST, [], [])
  );

  const handleRescanCoa = (): CoaScanResult => {
    const freshScan = scanCoaDuplicatesAndUnused(coaList, accounts, transactions);
    setCoaScanResult(freshScan);
    return freshScan;
  };

  useEffect(() => {
    setCoaScanResult(scanCoaDuplicatesAndUnused(coaList, accounts, transactions));
  }, [coaList, accounts, transactions, showIntegrityModal, activeTab]);

  // Validate data integrity quietly after PostgreSQL hydration (results surfaced via Audit Akuntansi badge without arrival popup)
  useEffect(() => {
    if (!currentUser || !isPgHydrated || (accounts.length === 0 && transactions.length === 0)) return;
    if (startupIntegrityCheckedUserRef.current === currentUser.username) return;
    startupIntegrityCheckedUserRef.current = currentUser.username;
    validateMasterIntegrityOnLoad(accounts, coaList, transactions);
  }, [currentUser, isPgHydrated, accounts, transactions, coaList]);

  const handleRestoreData = (restoredData: any) => {
    if (!currentUser) return;

    recordAuditEvent({
      domain: 'backup_reset',
      action: 'backup.restored',
      severity: 'warning',
      summary: 'Memulihkan dataset finansial dari berkas backup terenkripsi.',
      metadata: {
        transactions: Array.isArray(restoredData.transactions) ? restoredData.transactions.length : 0,
        accounts: Array.isArray(restoredData.accounts) ? restoredData.accounts.length : 0,
        debts: Array.isArray(restoredData.debts) ? restoredData.debts.length : 0,
      },
    });

    if (Array.isArray(restoredData.transactions)) {
      setTransactions(restoredData.transactions);
    }
    if (Array.isArray(restoredData.accounts)) {
      setAccounts(restoredData.accounts);
    }
    if (Array.isArray(restoredData.budgets)) {
      setBudgets(restoredData.budgets);
    }
    if (Array.isArray(restoredData.debts)) {
      setDebts(restoredData.debts);
    }
    if (Array.isArray(restoredData.investments)) {
      setInvestments(restoredData.investments);
    }
    if (Array.isArray(restoredData.fixedAssets)) {
      setFixedAssets(restoredData.fixedAssets);
    }
    if (restoredData.emergencyConfig) {
      setEmergencyConfig(restoredData.emergencyConfig);
    }
    if (Array.isArray(restoredData.emergencyTransactions)) {
      setEmergencyTransactions(restoredData.emergencyTransactions);
    }
    if (Array.isArray(restoredData.masterCategories)) {
      const mergedCats = mergeMissingDefaultCategories(restoredData.masterCategories);
      setMasterCategories(mergedCats);
      saveStoredCategories(mergedCats);
    }
    if (Array.isArray(restoredData.recurringTransactions)) {
      setRecurringTransactions(restoredData.recurringTransactions);
    }
    if (Array.isArray(restoredData.savingsGoals)) {
      setSavingsGoals(restoredData.savingsGoals);
    }
    if (Array.isArray(restoredData.coaList)) {
      hydrateMasterCoaAndLogs(
        mergeMissingDefaultCoas(restoredData.coaList),
        restoredData.masterChangeLogs || masterChangeLogs,
        true
      );
      setCoaList(getStoredCoaList());
    }
    if (Array.isArray(restoredData.kprPresets)) {
      setKprPresets(restoredData.kprPresets);
    }
    if (restoredData.kprCoaMapping && typeof restoredData.kprCoaMapping === 'object') {
      setKprCoaMapping({ ...DEFAULT_KPR_COA_MAPPING, ...restoredData.kprCoaMapping });
    }
    if (Array.isArray(restoredData.investmentGoals)) {
      setInvestmentGoals(restoredData.investmentGoals);
    }
    if (restoredData.referenceCatalog && typeof restoredData.referenceCatalog === 'object') {
      setReferenceCatalog(mergeMasterReferenceCatalog(restoredData.referenceCatalog));
    }
    if (Array.isArray(restoredData.monthlyClosings)) {
      setMonthlyClosings(restoredData.monthlyClosings);
    }
    if (Array.isArray(restoredData.sourceDocuments)) {
      setSourceDocuments(restoredData.sourceDocuments);
    }
    if (Array.isArray(restoredData.auditPreparationItems)) {
      setAuditPreparationItems(restoredData.auditPreparationItems);
    }
    if (Array.isArray(restoredData.categorizationRules)) {
      setCategorizationRules(restoredData.categorizationRules);
    }
    if (restoredData.fxRates && typeof restoredData.fxRates === 'object') {
      setFxRates(normalizeFxRates(restoredData.fxRates));
    }
    if (restoredData.uiMode === 'personal' || restoredData.uiMode === 'advanced') {
      setUiMode(restoredData.uiMode);
    }
  };

  // Onboarding Tutorial State
  const [showOnboarding, setShowOnboarding] = useState<boolean>(false);

  useEffect(() => {
    if (currentUser) {
      const seen = secureStorage.getItem(`fin_${currentUser.username}_onboarding_seen`);
      if (!seen) {
        setShowOnboarding(true);
      }
    }
  }, [currentUser]);

  const applySyncPackage = (pkg: Record<string, any>) => {
    const nextTransactions = Array.isArray(pkg.transactions) ? pkg.transactions : [];
    const rawAccounts = Array.isArray(pkg.accounts) ? pkg.accounts : [];
    const nextBudgets = Array.isArray(pkg.budgets) ? pkg.budgets : [];
    const nextDebts = Array.isArray(pkg.debts) ? pkg.debts : [];
    const nextInvestments = Array.isArray(pkg.investments) ? pkg.investments : [];
    const nextFixedAssets = syncKprDebtsToFixedAssets(
      Array.isArray(pkg.fixedAssets) ? pkg.fixedAssets : [],
      nextDebts
    );
    const nextEmergencyConfig = pkg.emergencyConfig || { jobStability: 'medium', dependents: 0, monthlyExpense: 0 };
    const nextEmergencyTxs = Array.isArray(pkg.emergencyTransactions) ? pkg.emergencyTransactions : [];
    const nextRecurring = Array.isArray(pkg.recurringTransactions) ? pkg.recurringTransactions : [];
    const nextSavingsGoals = Array.isArray(pkg.savingsGoals) ? pkg.savingsGoals : [];

    const nextMasterCategories =
      Array.isArray(pkg.masterCategories) && pkg.masterCategories.length > 0
        ? mergeMissingDefaultCategories(pkg.masterCategories)
        : DEFAULT_CATEGORY_HIERARCHY;
    const nextKprPresets =
      Array.isArray(pkg.kprPresets) && pkg.kprPresets.length > 0
        ? pkg.kprPresets
        : DEFAULT_KPR_PRESETS;
    const nextKprCoaMapping =
      pkg.kprCoaMapping && typeof pkg.kprCoaMapping === 'object'
        ? { ...DEFAULT_KPR_COA_MAPPING, ...pkg.kprCoaMapping }
        : DEFAULT_KPR_COA_MAPPING;
    const nextCoaList =
      Array.isArray(pkg.coaList) && pkg.coaList.length > 0
        ? mergeMissingDefaultCoas(pkg.coaList)
        : [...DEFAULT_COA_LIST];
    const nextReferenceCatalog = mergeMasterReferenceCatalog(pkg.referenceCatalog);
    const earliestTransactionDateByAccount = new Map<string, string>();
    nextTransactions.forEach((transaction) => {
      if (!transaction.accountId || !transaction.date) return;
      const current = earliestTransactionDateByAccount.get(transaction.accountId);
      if (!current || transaction.date < current) {
        earliestTransactionDateByAccount.set(transaction.accountId, transaction.date);
      }
    });
    const nextAccounts = rawAccounts.map((account) => {
      const openingMetadata = {
        openingDate:
          account.openingDate ||
          earliestTransactionDateByAccount.get(account.id) ||
          toLocalYYYYMMDD(),
        openingBalanceEntryId: account.openingBalanceEntryId || `opening-${account.id}`,
      };
      if (!isCreditAccount(account)) return { ...account, ...openingMetadata };
      const currentBalance = Number(account.currentBalance);
      const limit = normalizeAbsAmount(account.creditLimit ?? account.startingBalance);
      const recordedAvailableLimit = Number.isFinite(currentBalance)
        ? currentBalance
        : Math.max(0, limit - normalizeAbsAmount(account.usedLimit));
      const historicalBalanceMovement = nextTransactions.reduce((movement, transaction) => {
        if (transaction.accountId === account.id) {
          return movement + getTransactionAccountDelta(transaction);
        }
        if (
          transaction.linkedDebtAction === 'pay' &&
          transaction.linkedDebtId === `acc-debt-${account.id}`
        ) {
          return movement + getTransactionAccountDelta({ type: 'income', amount: transaction.amount });
        }
        return movement;
      }, 0);
      const legacyInitialDebt = Math.max(0, limit + historicalBalanceMovement - recordedAvailableLimit);
      return {
        ...account,
        ...openingMetadata,
        initialDebt:
          account.initialDebt != null && Number.isFinite(Number(account.initialDebt))
            ? normalizeAbsAmount(account.initialDebt)
            : legacyInitialDebt,
        usedLimit: Math.max(0, limit - recordedAvailableLimit),
      };
    });
    const nextChangeLogs = Array.isArray(pkg.masterChangeLogs) ? pkg.masterChangeLogs : [];
    const nextInvestmentGoals = Array.isArray(pkg.investmentGoals) ? pkg.investmentGoals : [];
    const nextMonthlyClosings = Array.isArray(pkg.monthlyClosings) ? pkg.monthlyClosings : [];
    const nextSourceDocuments = Array.isArray(pkg.sourceDocuments) ? pkg.sourceDocuments : [];
    const nextAuditPreparationItems = Array.isArray(pkg.auditPreparationItems) ? pkg.auditPreparationItems : [];
    const nextCategorizationRules: CategorizationRule[] = Array.isArray(pkg.categorizationRules)
      ? pkg.categorizationRules
      : categorizationRules;
    const nextFxRates: Record<string, number> =
      pkg.fxRates && typeof pkg.fxRates === 'object'
        ? normalizeFxRates(pkg.fxRates)
        : fxRates;
    const nextUiMode: AppUiMode =
      pkg.uiMode === 'personal' || pkg.uiMode === 'advanced' ? pkg.uiMode : uiMode;

    setTransactions(nextTransactions);
    setAccounts(nextAccounts);
    setBudgets(nextBudgets);
    setDebts(nextDebts);
    setInvestments(nextInvestments);
    setFixedAssets(nextFixedAssets);
    setEmergencyConfig(nextEmergencyConfig);
    setEmergencyTransactions(nextEmergencyTxs);
    setRecurringTransactions(nextRecurring);
    setSavingsGoals(nextSavingsGoals);

    setMasterCategories(nextMasterCategories);
    saveStoredCategories(nextMasterCategories);
    setKprPresets(nextKprPresets);
    saveStoredKprPresets(nextKprPresets);
    setKprCoaMapping(nextKprCoaMapping);
    saveStoredKprCoaMapping(nextKprCoaMapping);

    hydrateMasterCoaAndLogs(nextCoaList, nextChangeLogs, false);
    setCoaList(getStoredCoaList());
    setMasterChangeLogs(getMasterChangeLogs());
    setInvestmentGoals(nextInvestmentGoals);
    setReferenceCatalog(nextReferenceCatalog);
    setMonthlyClosings(nextMonthlyClosings);
    setSourceDocuments(nextSourceDocuments);
    setAuditPreparationItems(nextAuditPreparationItems);
    setCategorizationRules(nextCategorizationRules);
    setFxRates(nextFxRates);
    setUiMode(nextUiMode);
    if (currentUser?.username) {
      try {
        window.localStorage.setItem(
          `fin_auto_rules_${currentUser.username}`,
          JSON.stringify(nextCategorizationRules)
        );
        window.localStorage.setItem(
          `fin_fx_rates_${currentUser.username}`,
          JSON.stringify(nextFxRates)
        );
        window.localStorage.setItem(`fin_ui_mode_${currentUser.username}`, nextUiMode);
      } catch {
        // Ignore storage quota errors
      }
    }

    return {
      transactions: nextTransactions,
      accounts: nextAccounts,
      budgets: nextBudgets,
      debts: nextDebts,
      investments: nextInvestments,
      fixedAssets: nextFixedAssets,
      recurringTransactions: nextRecurring,
      savingsGoals: nextSavingsGoals,
      emergencyConfig: nextEmergencyConfig,
      emergencyTransactions: nextEmergencyTxs,
      coaList: getStoredCoaList(),
      masterCategories: nextMasterCategories,
      kprPresets: nextKprPresets,
      kprCoaMapping: nextKprCoaMapping,
      masterChangeLogs: getMasterChangeLogs(),
      investmentGoals: nextInvestmentGoals,
      referenceCatalog: nextReferenceCatalog,
      monthlyClosings: nextMonthlyClosings,
      sourceDocuments: nextSourceDocuments,
      auditPreparationItems: nextAuditPreparationItems,
      categorizationRules: nextCategorizationRules,
      fxRates: nextFxRates,
      uiMode: nextUiMode,
    };
  };

  const lastPgSyncSignatureRef = useRef<string>('');
  const syncRevisionRef = useRef<number | null>(null);
  const pendingLegacyLocalMigrationRef = useRef<{ userId: string; migratedCount: number } | null>(null);
  const transactionsRef = useRef<Transaction[]>(transactions);
  transactionsRef.current = transactions;

  // Authoritative Download from PostgreSQL on login / reload (NEVER loads browser financial cache or overwrites with sample)
  useEffect(() => {
    if (!currentUser) {
      setIsPgHydrated(false);
      setPgHydrationError(null);
      return;
    }

    const activeUserId = currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`;
    let cancelled = false;

    const loadPgData = async () => {
      setLoadingPg(true);
      setIsPgHydrated(false);
      setPgHydrationError(null);

      try {
        const pgData = await syncFromPostgres(activeUserId);
        if (cancelled) return;

        if (!pgData || pgData._syncError) {
          if (pgData?._unauthorized) {
            recordAuditEvent({
              domain: 'auth',
              action: 'auth.session_expired',
              severity: 'warning',
              summary: 'Sesi PostgreSQL berakhir (401) saat hidrasi awal.',
            });
            syncRevisionRef.current = null;
            lastPgSyncSignatureRef.current = '';
            secureStorage.removeItem('fin_current_user');
            setCurrentUser(null);
            onLogout?.();
            showToast({
              type: 'warning',
              title: 'Sesi Login Berakhir',
              message: 'Sesi aman Anda telah berakhir atau belum terverifikasi. Silakan login kembali.',
              duration: 5000,
            });
            return;
          }
          recordAuditEvent({
            domain: 'sync',
            action: 'sync.hydration_failed',
            severity: 'critical',
            summary: pgData?._syncErrorMessage || 'Gagal memuat data awal dari PostgreSQL.',
          });
          setPgHydrationError(
            pgData?._syncErrorMessage || 'Gagal terhubung ke database PostgreSQL untuk memuat data keuangan Anda.'
          );
          return;
        }

        syncRevisionRef.current =
          typeof pgData.syncRevision === 'number' ? pgData.syncRevision : null;
        setSyncConflict(null);

        if (pgData.role === 'owner' || pgData.role === 'finance' || pgData.role === 'auditor') {
          setWorkspaceRole(pgData.role);
          try {
            const rawSaved = secureStorage.getItem('fin_current_user');
            if (rawSaved) {
              const parsedSaved = JSON.parse(rawSaved);
              if (parsedSaved && parsedSaved.role !== pgData.role) {
                secureStorage.setItem(
                  'fin_current_user',
                  JSON.stringify({ ...parsedSaved, role: pgData.role })
                );
              }
            }
          } catch { }
        }

        let pendingSeed = pendingInitialSeedRef.current;
        pendingInitialSeedRef.current = null;
        if (!pendingSeed) {
          try {
            const shellSeed = window.sessionStorage.getItem(PENDING_INITIAL_SEED_STORAGE_KEY);
            const legacySeed = window.sessionStorage.getItem('nw_pending_sample_seed');
            if (shellSeed === 'sample' || shellSeed === 'empty') {
              pendingSeed = shellSeed;
            } else if (legacySeed === '1') {
              pendingSeed = 'sample';
            }
            window.sessionStorage.removeItem(PENDING_INITIAL_SEED_STORAGE_KEY);
            window.sessionStorage.removeItem('nw_pending_sample_seed');
          } catch {
            // Ignore sessionStorage restrictions
          }
        }

        // Seed ONLY during brand-new account registration when PostgreSQL has no saved state yet
        if (pendingSeed && !pgData.hasSavedState) {
          const starterPkg =
            pendingSeed === 'sample'
              ? {
                transactions: INITIAL_TRANSACTIONS,
                accounts: INITIAL_ACCOUNTS,
                budgets: INITIAL_BUDGETS,
                debts: INITIAL_DEBTS,
                investments: INITIAL_INVESTMENTS,
                fixedAssets: syncKprDebtsToFixedAssets([], INITIAL_DEBTS),
                recurringTransactions: INITIAL_RECURRING_TRANSACTIONS,
                savingsGoals: [
                  {
                    id: 'goal-1',
                    title: 'Dana Liburan Akhir Tahun',
                    targetAmount: 15000000,
                    currentAmount: 6500000,
                    targetDate: '2026-12-25',
                    category: 'Liburan',
                    notes: 'Target menabung bulanan Rp 1.500.000'
                  },
                  {
                    id: 'goal-2',
                    title: 'DP Rumah Impian',
                    targetAmount: 100000000,
                    currentAmount: 42000000,
                    targetDate: '2028-06-01',
                    category: 'Rumah',
                    notes: 'Alokasi dari bonus tahunan & simpanan rutin'
                  }
                ],
                emergencyConfig: INITIAL_EMERGENCY_CONFIG,
                emergencyTransactions: INITIAL_EMERGENCY_TXS,
                coaList: [...DEFAULT_COA_LIST],
                masterCategories: DEFAULT_CATEGORY_HIERARCHY,
                kprPresets: DEFAULT_KPR_PRESETS,
                kprCoaMapping: DEFAULT_KPR_COA_MAPPING,
                masterChangeLogs: [],
                investmentGoals: DEFAULT_INVESTMENT_GOALS,
                referenceCatalog: DEFAULT_MASTER_REFERENCE_CATALOG,
              }
              : (() => {
                const { cleanAccounts, cleanBudgets, cleanEmergencyConfig } = getDefaultCleanStarterData();
                return {
                  transactions: [],
                  accounts: cleanAccounts,
                  budgets: cleanBudgets,
                  debts: [],
                  investments: [],
                  fixedAssets: [],
                  recurringTransactions: [],
                  savingsGoals: [],
                  emergencyConfig: cleanEmergencyConfig,
                  emergencyTransactions: [],
                  coaList: [...DEFAULT_COA_LIST],
                  masterCategories: DEFAULT_CATEGORY_HIERARCHY,
                  kprPresets: DEFAULT_KPR_PRESETS,
                  kprCoaMapping: DEFAULT_KPR_COA_MAPPING,
                  masterChangeLogs: [],
                  investmentGoals: [],
                  referenceCatalog: DEFAULT_MASTER_REFERENCE_CATALOG,
                };
              })();

          const applied = applySyncPackage(starterPkg);
          const payloadToSave = {
            ...applied,
            userFullName: currentUser.fullName,
            username: currentUser.username,
          };
          const initialLedger = buildJournalLedger(
            applied.transactions,
            applied.accounts,
            applied.coaList,
            applied.debts,
            applied.masterCategories,
            applied.investments
          );
          lastPgSyncSignatureRef.current = `${activeUserId}:${computeSyncDomainFingerprints(payloadToSave).compactSignature}`;
          const seedRes = await syncToPostgres(
            {
              ...payloadToSave,
              journalEntries: initialLedger.entries,
              journalLines: initialLedger.lines,
              ...(syncRevisionRef.current !== null ? { expectedRevision: syncRevisionRef.current } : {}),
            },
            activeUserId
          );
          if (typeof seedRes?.syncRevision === 'number') {
            syncRevisionRef.current = seedRes.syncRevision;
          }
          clearLegacyLocalAccountNumberVault(activeUserId);
          if (!cancelled) {
            setIsPgHydrated(true);
          }
          return;
        }

        // Authoritative hydration from PostgreSQL (encrypted at rest) + one-time migration of legacy local vault numbers
        const localMigration = mergeLegacyLocalNumbersForDbMigration(
          activeUserId,
          Array.isArray(pgData.accounts) ? pgData.accounts : []
        );
        const rehydratedTxs = Array.isArray(pgData.transactions)
          ? rehydrateOffloadedReceipts(pgData.transactions, activeUserId)
          : pgData.transactions;
        const applied = applySyncPackage({
          ...pgData,
          transactions: rehydratedTxs,
          accounts: localMigration.accounts,
        });
        const hydratedPayload = {
          ...applied,
          userFullName: currentUser.fullName,
          username: currentUser.username,
        };

        if (localMigration.needsServerSync) {
          pendingLegacyLocalMigrationRef.current = {
            userId: activeUserId,
            migratedCount: localMigration.migratedFromLocalIds.length,
          };
          // Leave signature empty so the debounced sync uploads merged numbers encrypted to PostgreSQL immediately
          lastPgSyncSignatureRef.current = '';
        } else {
          pendingLegacyLocalMigrationRef.current = null;
          if (localMigration.hadLegacyLocalVault) {
            // DB already holds authoritative encrypted numbers; clear stale local vault
            clearLegacyLocalAccountNumberVault(activeUserId);
          }
          lastPgSyncSignatureRef.current =
            Array.isArray(pgData.journalEntries) && Array.isArray(pgData.journalLines)
              ? `${activeUserId}:${computeSyncDomainFingerprints(hydratedPayload).compactSignature}`
              : '';
        }
        setIsPgHydrated(true);

        recordAuditEvent({
          domain: 'sync',
          action: 'sync.hydrated',
          summary: 'Data finansial dan konfigurasi master berhasil dimuat dari PostgreSQL.',
          metadata: {
            syncRevision: syncRevisionRef.current,
            transactions: applied.transactions.length,
            accounts: applied.accounts.length,
            debts: applied.debts.length,
          },
        });
      } catch (err: any) {
        if (!cancelled) {
          recordAuditEvent({
            domain: 'sync',
            action: 'sync.hydration_error',
            severity: 'critical',
            summary: err?.message || 'Kesalahan tak terduga saat memuat data PostgreSQL.',
          });
          setPgHydrationError(err?.message || 'Terjadi kesalahan saat memuat data dari PostgreSQL.');
        }
      } finally {
        if (!cancelled) {
          setLoadingPg(false);
        }
      }
    };

    loadPgData();
    return () => {
      cancelled = true;
    };
  }, [currentUser, pgReloadCounter]);

  // Debounced PostgreSQL sync extracted into dedicated hook with O(1) dirty-domain fingerprinting, lazy GL & receipt budget guard
  const syncPayloadMemo = useMemo(
    () => ({
      transactions,
      accounts,
      budgets,
      debts,
      investments,
      fixedAssets,
      recurringTransactions,
      savingsGoals,
      emergencyConfig,
      emergencyTransactions,
      coaList,
      masterCategories,
      kprPresets,
      kprCoaMapping,
      masterChangeLogs,
      investmentGoals,
      referenceCatalog,
      monthlyClosings,
      sourceDocuments,
      auditPreparationItems,
      categorizationRules,
      fxRates,
      uiMode,
      userFullName: currentUser?.fullName || '',
      username: currentUser?.username || '',
    }),
    [
      transactions,
      accounts,
      budgets,
      debts,
      investments,
      fixedAssets,
      recurringTransactions,
      savingsGoals,
      emergencyConfig,
      emergencyTransactions,
      coaList,
      masterCategories,
      kprPresets,
      kprCoaMapping,
      masterChangeLogs,
      investmentGoals,
      referenceCatalog,
      monthlyClosings,
      sourceDocuments,
      auditPreparationItems,
      categorizationRules,
      fxRates,
      uiMode,
      currentUser,
    ]
  );

  usePostgresDebouncedSync({
    currentUser,
    loadingPg,
    isPgHydrated,
    pgHydrationError,
    payload: syncPayloadMemo,
    getJournalLedger: computeFreshJournalLedger,
    lastPgSyncSignatureRef,
    syncRevisionRef,
    pendingLegacyLocalMigrationRef,
    syncPaused: Boolean(syncConflict),
    isReadOnlyRole: !canPerform('write_transaction'),
    onSessionExpired: () => {
      setCurrentUser(null);
      onLogout?.();
    },
    onSyncConflict: (info) => {
      setSyncConflict(info);
    },
    debounceMs: 450,
  });

  const handleReloadLatestFromServer = () => {
    setSyncConflict(null);
    setPgReloadCounter((prev) => prev + 1);
  };

  const handleForceOverwriteServer = async () => {
    if (!currentUser || isResolvingConflict) return;
    const activeUserId = currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`;
    setIsResolvingConflict(true);
    try {
      const freshLedger = computeFreshJournalLedger();
      const res = await syncToPostgres(
        {
          ...syncPayloadMemo,
          journalEntries: freshLedger.entries,
          journalLines: freshLedger.lines,
          forceOverwrite: true,
          forceFullSync: true,
        },
        activeUserId
      );
      if (res.success) {
        if (typeof res.syncRevision === 'number') {
          syncRevisionRef.current = res.syncRevision;
        }
        lastPgSyncSignatureRef.current = `${activeUserId}:${computeSyncDomainFingerprints(syncPayloadMemo).compactSignature}`;
        setSyncConflict(null);
        showToast({
          type: 'success',
          title: 'Data Layar Ini Disimpan ke Server',
          message: 'Versi di layar ini telah menimpa revisi server dan sinkronisasi otomatis dilanjutkan.',
          duration: 4500,
        });
      }
    } finally {
      setIsResolvingConflict(false);
    }
  };

  // Always points to latest live ledger slices so compensating Undo never clobbers concurrent actions
  const liveLedgerStateRef = useRef<LedgerDomainState>({
    transactions,
    accounts,
    debts,
    investments,
    emergencyTransactions,
    fixedAssets,
  });
  liveLedgerStateRef.current = {
    transactions,
    accounts,
    debts,
    investments,
    emergencyTransactions,
    fixedAssets,
  };

  const applyLedgerState = (next: LedgerDomainState) => {
    liveLedgerStateRef.current = next;
    setTransactions(next.transactions);
    setAccounts(next.accounts);
    setDebts(next.debts);
    setInvestments(next.investments);
    setEmergencyTransactions(next.emergencyTransactions);
    setFixedAssets(next.fixedAssets);
  };

  // Sinkronisasi otomatis fasilitas KPR di modul Utang ke daftar Aset Tetap
  useEffect(() => {
    setFixedAssets((prev) => {
      const next = syncKprDebtsToFixedAssets(prev, debts);
      return JSON.stringify(prev) === JSON.stringify(next) ? prev : next;
    });
  }, [debts]);

  // Penyesuaian penyusutan aset tetap otomatis jika tanggal mencapai akhir tahun (setelah hidrasi PostgreSQL selesai)
  useEffect(() => {
    if (!currentUser || loadingPg || !isPgHydrated || fixedAssets.length === 0) return;

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const result = computePendingYearEndFixedAssetDepreciations(
      fixedAssets,
      debts,
      transactionsRef.current,
      todayStr
    );

    if (result.postedCount > 0) {
      setTransactions((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const uniqueNewTxs = result.newAdjustingTransactions.filter((t) => !existingIds.has(t.id));
        return uniqueNewTxs.length > 0 ? [...uniqueNewTxs, ...prev] : prev;
      });
      setFixedAssets(result.updatedFixedAssets);
      showToast({
        type: 'info',
        title: 'Penyusutan Akhir Tahun Otomatis Diterapkan',
        message: `${result.postedCount} jurnal penyesuaian penyusutan aset tetap (total ${formatCurrencyIDR(result.totalDepreciationPosted)}) diposting dan nilai buku disinkronkan.`,
        duration: 5000,
      });
    }
  }, [currentUser, loadingPg, isPgHydrated, fixedAssets, debts]);

  // Core action handlers

  // Add a standard log transaction (extracted into dedicated modular hook)
  const { handleAddTransaction } = useTransactionCreationHandler({
    currentUser,
    accounts,
    debts,
    investments,
    coaList,
    kprCoaMapping,
    monthlyClosings,
    canPerform,
    setTransactions,
    setAccounts,
    setEmergencyTransactions,
    setDebts,
    setInvestments,
    setOfflinePendingCount,
  });

  // Batch import bank / e-money statement rows atomically with period-lock protection
  const handleBatchImportTransactions = (
    rows: ImportedTransactionInput[],
    meta: { sourceFormat: ResolvedStatementFormat; accountId: string }
  ): { importedCount: number; blockedCount: number } => {
    const nowTs = Date.now();
    const createdTxs: Transaction[] = [];
    const createdEmergencyTxs: EmergencyFundTransaction[] = [];
    const deltaByAccount = new Map<string, number>();
    let blockedCount = 0;

    rows.forEach((row, idx) => {
      const amt = normalizeAbsAmount(row.amount);
      if (amt <= 0 || !row.date || !row.accountId) return;

      const lockedPeriod = findLockedClosingForDate(row.date, monthlyClosings);
      if (lockedPeriod) {
        blockedCount++;
        return;
      }

      const txId = `tx-imp-${nowTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      const isEmergencyAddition =
        row.category === 'Tabungan Darurat' && row.type === 'saving';
      const isEmergencyReduction = row.category === 'Pencairan Dana Darurat';
      const linkedEmergencyTxId =
        isEmergencyAddition || isEmergencyReduction
          ? `etx-imp-${nowTs}-${idx}-${Math.random().toString(36).slice(2, 6)}`
          : undefined;

      const tx: Transaction = {
        id: txId,
        date: row.date,
        accountId: row.accountId,
        type: row.type,
        category: row.category,
        description: row.description.trim() || row.category,
        amount: amt,
        ...(linkedEmergencyTxId ? { linkedEmergencyTxId } : {}),
        ...(row.isReimbursable ? { isReimbursable: true } : {}),
        ...(row.reimbursementStatus ? { reimbursementStatus: row.reimbursementStatus } : {}),
        ...(row.reimbursementCounterparty ? { reimbursementCounterparty: row.reimbursementCounterparty } : {}),
        ...(row.coaDebitCode ? { coaDebitCode: row.coaDebitCode } : {}),
        ...(row.coaCreditCode ? { coaCreditCode: row.coaCreditCode } : {}),
        ...(row.matchedRuleId ? { matchedRuleId: row.matchedRuleId } : {}),
      };

      createdTxs.push(tx);
      const delta = getTransactionAccountDelta(tx);
      deltaByAccount.set(tx.accountId, (deltaByAccount.get(tx.accountId) || 0) + delta);

      if (linkedEmergencyTxId && (isEmergencyAddition || isEmergencyReduction)) {
        const sourceAcc = accounts.find((a) => a.id === tx.accountId);
        createdEmergencyTxs.push({
          id: linkedEmergencyTxId,
          date: tx.date,
          type: isEmergencyAddition ? 'addition' : 'reduction',
          amount: tx.amount,
          location: sourceAcc ? sourceAcc.name : 'Rekening Utama',
          description: tx.description,
          linkedTransactionId: tx.id,
        });
      }
    });

    if (createdTxs.length > 0) {
      setTransactions((prev) => [...createdTxs, ...prev]);

      setAccounts((prevAccounts) =>
        prevAccounts.map((acc) => {
          const totalDelta = deltaByAccount.get(acc.id);
          if (!totalDelta) return acc;
          return applyAccountBalanceChange(acc, totalDelta);
        })
      );

      if (createdEmergencyTxs.length > 0) {
        setEmergencyTransactions((prev) => [...prev, ...createdEmergencyTxs]);
      }

      const targetAcc = accounts.find((a) => a.id === meta.accountId);
      recordAuditEvent({
        domain: 'transaction',
        action: 'statement.batch_import',
        severity: 'info',
        summary: `Impor mutasi (${meta.sourceFormat}): ${createdTxs.length} transaksi ditambahkan ke ${targetAcc?.name || meta.accountId}.`,
        metadata: {
          sourceFormat: meta.sourceFormat,
          accountId: meta.accountId,
          importedCount: createdTxs.length,
          blockedCount,
        },
      });

      showToast({
        type: blockedCount > 0 ? 'warning' : 'success',
        title: `${createdTxs.length} Transaksi Mutasi Diimpor`,
        message:
          blockedCount > 0
            ? `${createdTxs.length} transaksi berhasil masuk jurnal ${targetAcc?.name || ''}, ${blockedCount} baris dilewati karena periode terkunci.`
            : `Seluruh ${createdTxs.length} transaksi berhasil ditambahkan ke jurnal dan saldo ${targetAcc?.name || 'rekening'} telah diperbarui.`,
        duration: 5500,
      });
    } else if (blockedCount > 0) {
      showToast({
        type: 'warning',
        title: 'Impor Diblokir Periode Terkunci',
        message: `${blockedCount} baris tidak dapat diimpor karena berada pada periode tutup buku yang terkunci.`,
        duration: 6000,
      });
    }

    return { importedCount: createdTxs.length, blockedCount };
  };

  // Edit a single transaction atomically and reconcile account/debt/emergency balances
  const handleEditTransaction = (
    txId: string,
    patch: TransactionEditPatch
  ): { ok: boolean; error?: string } => {
    if (!canPerform('write_transaction')) {
      const msg = 'Peran Auditor (hanya-baca) tidak diizinkan mengubah transaksi.';
      showToast({ type: 'warning', title: 'Mode Auditor (Hanya Baca)', message: msg, duration: 4500 });
      return { ok: false, error: msg };
    }
    const currentState = liveLedgerStateRef.current;
    const existing = currentState.transactions.find((t) => t.id === txId);
    if (!existing) return { ok: false, error: 'Transaksi tidak ditemukan.' };

    const oldLocked = findLockedClosingForDate(existing.date, monthlyClosings);
    const newLocked = findLockedClosingForDate(patch.date, monthlyClosings);
    const locked = oldLocked || newLocked;
    if (locked) {
      const msg = `Periode ${locked.closingNumber} (${locked.periodKey}) sudah ditutup (Done). Buka kembali periode di Tutup Buku untuk mengedit transaksi ini.`;
      showToast({
        type: 'warning',
        title: `Periode ${locked.closingNumber} Terkunci`,
        message: msg,
        duration: 6000,
      });
      return { ok: false, error: msg };
    }

    const res = applySingleTransactionEdit(currentState, txId, patch);
    if (!res.ok || !res.nextState || !res.updatedTx) {
      return { ok: false, error: res.error || 'Gagal memperbarui transaksi.' };
    }

    applyLedgerState(res.nextState);
    recordAuditEvent({
      domain: 'transaction',
      action: 'transaction.edited',
      severity: 'info',
      summary: `Mengedit transaksi "${res.updatedTx.description}" (${formatCurrencyIDR(res.updatedTx.amount)}).`,
      entityId: txId,
      metadata: {
        oldAmount: res.previousTx?.amount,
        newAmount: res.updatedTx.amount,
        oldDate: res.previousTx?.date,
        newDate: res.updatedTx.date,
        oldCategory: res.previousTx?.category,
        newCategory: res.updatedTx.category,
      },
    });
    showToast({
      type: 'success',
      title: 'Transaksi Diperbarui',
      message: `"${res.updatedTx.description}" (${formatCurrencyIDR(res.updatedTx.amount)}) berhasil disimpan dan saldo terkait telah disesuaikan.`,
    });
    return { ok: true };
  };

  // Delete transaction atomically with concurrency-safe compensating Undo (6s)
  const handleDeleteTransaction = (
    id: string,
    options?: { silentUndoToast?: boolean }
  ): boolean => {
    if (!canPerform('write_transaction')) {
      showToast({
        type: 'warning',
        title: 'Mode Auditor (Hanya Baca)',
        message: 'Peran Auditor tidak diizinkan menghapus transaksi.',
        duration: 4500,
      });
      return false;
    }
    const beforeState = liveLedgerStateRef.current;
    const targetTx = beforeState.transactions.find((t) => t.id === id);
    if (!targetTx) return false;

    const lockedPeriod = findLockedClosingForDate(targetTx.date, monthlyClosings);
    if (lockedPeriod) {
      recordAuditEvent({
        domain: 'closing_audit',
        action: 'period_lock.blocked_delete',
        severity: 'warning',
        summary: `Penghapusan transaksi ${targetTx.date} diblokir oleh periode terkunci ${lockedPeriod.closingNumber}.`,
        entityId: id,
        metadata: { date: targetTx.date, closingNumber: lockedPeriod.closingNumber },
      });
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Transaksi bertanggal ${targetTx.date} tidak dapat dihapus karena periode ${lockedPeriod.periodKey} sudah ditutup (Done). Buka kembali periode di Tutup Buku & Paket Audit untuk melakukan koreksi.`,
        duration: 6000,
      });
      return false;
    }

    const deleteRes = applySingleTransactionDelete(beforeState, id);
    if (!deleteRes.deleted) return false;

    const safeTxAmount = normalizeAbsAmount(targetTx.amount);
    const undoPatch = computeCompensatingUndoPatchFromBeforeAfter(beforeState, deleteRes.nextState);
    applyLedgerState(deleteRes.nextState);

    recordAuditEvent({
      domain: 'transaction',
      action: 'transaction.deleted',
      severity: 'warning',
      summary: `Menghapus transaksi ${targetTx.type} (${targetTx.category}) sebesar ${formatCurrencyIDR(safeTxAmount)}.`,
      entityId: id,
      metadata: {
        type: targetTx.type,
        category: targetTx.category,
        amount: safeTxAmount,
        date: targetTx.date,
      },
    });

    if (!options?.silentUndoToast) {
      showToast({
        type: 'info',
        title: 'Transaksi Dihapus',
        message: `${targetTx.description || targetTx.category} (${formatCurrencyIDR(safeTxAmount)}) berhasil dihapus.`,
        duration: 6000,
        action: {
          label: 'Urungkan (Undo)',
          onClick: () => {
            const restored = applyCompensatingUndoToState(liveLedgerStateRef.current, undoPatch);
            applyLedgerState(restored);
            recordAuditEvent({
              domain: 'transaction',
              action: 'transaction.delete_undone',
              severity: 'info',
              summary: `Membatalkan penghapusan transaksi ${targetTx.category} (${formatCurrencyIDR(safeTxAmount)}) dengan kompensasi aman.`,
              entityId: targetTx.id,
            });
            showToast({
              type: 'success',
              title: 'Penghapusan Dibatalkan',
              message: `Transaksi "${targetTx.description || targetTx.category}" dan saldo terkait telah dipulihkan tanpa menimpa perubahan lain.`,
            });
          },
        },
      });
    }

    return true;
  };

  // Perform transfer (Mutasi Dana) between two accounts with optional BI-FAST / e-money top-up admin fee
  const handleTransferFunds = (
    amount: number,
    fromAccountId: string,
    toAccountId: string,
    description: string,
    options?: {
      adminFee?: number;
      date?: string;
    }
  ): boolean => {
    const dateStr = options?.date || toLocalYYYYMMDD();

    const lockedPeriod = findLockedClosingForDate(dateStr, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Mutasi dana bertanggal ${dateStr} diblokir karena periode ${lockedPeriod.periodKey} sudah ditutup (Done).`,
        duration: 5000,
      });
      return false;
    }

    const outTxId = `${generateUniqueId('tx')}-out`;
    const inTxId = `${generateUniqueId('tx')}-in`;

    const fromAcc = accounts.find((a) => a.id === fromAccountId);
    const toAcc = accounts.find((a) => a.id === toAccountId);

    const rawTransferAmt = Number(amount);
    const normalizedTransferAmt = Number.isFinite(rawTransferAmt) ? Math.abs(rawTransferAmt) : 0;
    const rawFee = Number(options?.adminFee || 0);
    const normalizedAdminFee = Number.isFinite(rawFee) && rawFee > 0 ? Math.abs(rawFee) : 0;
    if (!fromAcc || !toAcc || normalizedTransferAmt <= 0) return false;

    const outTx: Transaction = {
      id: outTxId,
      date: dateStr,
      accountId: fromAccountId,
      linkedAccountId: toAccountId,
      type: 'expense',
      category: 'Mutasi Keluar',
      description: `${description} (Ke ${toAcc.name})`,
      amount: normalizedTransferAmt,
    };

    const inTx: Transaction = {
      id: inTxId,
      date: dateStr,
      accountId: toAccountId,
      linkedAccountId: fromAccountId,
      type: 'income',
      category: 'Mutasi Masuk',
      description: `${description} (Dari ${fromAcc.name})`,
      amount: normalizedTransferAmt,
    };

    const createdTxs: Transaction[] = [outTx, inTx];
    if (normalizedAdminFee > 0) {
      const feeTx: Transaction = {
        id: `${generateUniqueId('tx')}-fee`,
        date: dateStr,
        accountId: fromAccountId,
        type: 'expense',
        category: 'Biaya Admin',
        description: `Biaya Admin ${description} (Ke ${toAcc.name})`,
        amount: normalizedAdminFee,
      };
      createdTxs.push(feeTx);
    }

    setTransactions((prev) => [...createdTxs, ...prev]);

    setAccounts((prevAccounts) => applyTransactionsToAccounts(prevAccounts, createdTxs, 'apply'));
    return true;
  };

  // Handlers for Recurring Transactions
  const handleAddRecurringTransaction = (recData: Omit<RecurringTransaction, 'id'>) => {
    const newRec: RecurringTransaction = {
      ...recData,
      id: generateUniqueId('rec'),
    };
    setRecurringTransactions((prev) => [...prev, newRec]);
  };

  const handleUpdateRecurringTransaction = (updatedRec: RecurringTransaction) => {
    setRecurringTransactions((prev) =>
      prev.map((r) => (r.id === updatedRec.id ? updatedRec : r))
    );
  };

  const handleDeleteRecurringTransaction = (id: string) => {
    setRecurringTransactions((prev) => prev.filter((r) => r.id !== id));
  };

  const handleToggleRecurringTransaction = (id: string) => {
    setRecurringTransactions((prev) =>
      prev.map((r) => (r.id === id ? { ...r, isActive: !r.isActive } : r))
    );
  };

  const handleManualRunRecurringTransaction = (id: string) => {
    const target = recurringTransactions.find((r) => r.id === id);
    if (!target) return;

    const dateStr = toLocalYYYYMMDD();
    const lockedPeriod = findLockedClosingForDate(dateStr, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Transaksi berulang bertanggal ${dateStr} tidak dapat dijalankan karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }

    const newTx: Transaction = {
      id: generateUniqueId('tx-rec'),
      date: dateStr,
      accountId: target.accountId,
      type: target.type,
      category: target.category,
      description: `[Jadwal Otomatis] ${target.title}${target.description ? ` - ${target.description}` : ''}`,
      amount: normalizeAbsAmount(target.amount),
    };

    setTransactions((prev) => [newTx, ...prev]);

    setAccounts((prevAccounts) =>
      prevAccounts.map((acc) => {
        if (acc.id === target.accountId) {
          return applyAccountBalanceChange(acc, getTransactionAccountDelta(newTx));
        }
        return acc;
      })
    );

    setRecurringTransactions((prev) =>
      prev.map((r) => (r.id === id ? { ...r, lastProcessedDate: dateStr } : r))
    );
  };

  const handleSettleRecurringBill = (
    id: string,
    overrides?: { amount?: number; accountId?: string; date?: string }
  ): boolean => {
    const target = recurringTransactions.find((r) => r.id === id);
    if (!target) return false;

    const dateStr = overrides?.date || toLocalYYYYMMDD();
    const lockedPeriod = findLockedClosingForDate(dateStr, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Tagihan rutin bertanggal ${dateStr} tidak dapat dibayar karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return false;
    }

    const effectiveAccountId = overrides?.accountId || target.accountId;
    const effectiveAmount = normalizeAbsAmount(
      overrides?.amount !== undefined ? overrides.amount : target.amount
    );
    if (effectiveAmount <= 0) return false;

    const newTx: Transaction = {
      id: generateUniqueId('tx-rec'),
      date: dateStr,
      accountId: effectiveAccountId,
      type: target.type,
      category: target.category,
      description: `[Jadwal Otomatis] ${target.title}${target.description ? ` - ${target.description}` : ''}`,
      amount: effectiveAmount,
    };

    setTransactions((prev) => [newTx, ...prev]);
    setAccounts((prevAccounts) =>
      prevAccounts.map((acc) => {
        if (acc.id === effectiveAccountId) {
          return applyAccountBalanceChange(acc, getTransactionAccountDelta(newTx));
        }
        return acc;
      })
    );
    setRecurringTransactions((prev) =>
      prev.map((r) => (r.id === id ? { ...r, lastProcessedDate: dateStr } : r))
    );
    return true;
  };

  // Batch update transaction categories while respecting Period Lock AC3
  const handleBatchUpdateCategories = (updates: { id: string; category: string }[]) => {
    if (!updates || updates.length === 0) return;
    const updateMap = new Map(updates.map(u => [u.id, u.category]));
    let skippedLocked = 0;
    setTransactions((prev) =>
      prev.map((tx) => {
        const newCat = updateMap.get(tx.id);
        if (newCat) {
          if (findLockedClosingForDate(tx.date, monthlyClosings)) {
            skippedLocked += 1;
            return tx;
          }
          return { ...tx, category: newCat };
        }
        return tx;
      })
    );
    if (skippedLocked > 0) {
      showToast({
        type: 'warning',
        title: 'Sebagian Transaksi Dilewati (Periode Terkunci)',
        message: `${skippedLocked} transaksi berada di bulan yang sudah ditutup (Done) sehingga kategorinya tetap dipertahankan.`,
        duration: 5000,
      });
    }
  };

  // Update account details via accounting engine; protects startingBalance when closed periods exist (AC3)
  const handleUpdateAccountBalance = (accountId: string, newStartingBalance: number, newName?: string) => {
    if (!requireWritePermission('mengubah saldo awal atau detail rekening')) return;
    const existing = accounts.find((acc) => acc.id === accountId);
    const hasLockedClosing = monthlyClosings.some(
      (mc) => mc.status === 'Done' && mc.isPeriodLocked !== false
    );
    if (
      existing &&
      hasLockedClosing &&
      Math.abs((Number(existing.startingBalance) || 0) - (Number(newStartingBalance) || 0)) >= 0.01
    ) {
      showToast({
        type: 'warning',
        title: 'Saldo Awal Terkunci Oleh Tutup Buku',
        message:
          'Saldo awal rekening tidak dapat diubah saat masih ada periode tutup buku terkunci. Gunakan Jurnal Penyesuaian berbukti atau buka kembali periode terlebih dahulu.',
        duration: 6000,
      });
      return;
    }
    setAccounts((prev) =>
      prev.map((acc) =>
        acc.id === accountId
          ? updateAccountMetadataAndStartingBalance(acc, newStartingBalance, newName)
          : acc
      )
    );
    recordAuditEvent({
      domain: 'account',
      action: 'account.updated',
      summary: `Memperbarui akun "${newName || existing?.name || accountId}" dengan saldo awal ${formatCurrencyIDR(newStartingBalance)}.`,
      entityId: accountId,
      metadata: {
        previousStartingBalance: existing?.startingBalance,
        newStartingBalance,
      },
    });
  };

  const handleUpdateAccountIcon = (accountId: string, iconKey: string | undefined) => {
    const cleaned = iconKey?.trim() || undefined;
    setReferenceCatalog((prev) => {
      const nextIcons = { ...(prev.accountIcons || {}) };
      if (cleaned) {
        nextIcons[accountId] = cleaned;
      } else {
        delete nextIcons[accountId];
      }
      return {
        ...prev,
        accountIcons: nextIcons,
      };
    });
    setAccounts((prev) =>
      prev.map((acc) => (acc.id === accountId ? { ...acc, iconKey: cleaned } : acc))
    );
  };

  const handleUpdateAccountNumber = (accountId: string, nextAccountNumber: string | undefined) => {
    const cleaned = nextAccountNumber?.trim() || undefined;
    setAccounts((prev) =>
      prev.map((acc) => (acc.id === accountId ? { ...acc, accountNumber: cleaned } : acc))
    );
  };

  const handleUpdateCategorizationRules = (nextRules: CategorizationRule[]) => {
    setCategorizationRules(nextRules);
    if (currentUser?.username) {
      try {
        window.localStorage.setItem(`fin_auto_rules_${currentUser.username}`, JSON.stringify(nextRules));
      } catch {
        // Ignore storage quota errors
      }
    }
  };

  const handleApplyRulesRetroactively = (): number => {
    const res = applyCategorizationRulesToTransactions(transactions, categorizationRules);
    if (res.updatedCount > 0) {
      setTransactions(res.transactions);
    }
    return res.updatedCount;
  };

  const handleBulkEditTransactions = (
    selectedIds: string[],
    patch: BulkEditTransactionPatch
  ): number => {
    const res = applyBulkEditToTransactions(transactions, selectedIds, patch);
    if (res.updatedCount > 0) {
      setTransactions(res.transactions);
      // If accountId changed on any selected row, recompute account balances cleanly
      if (patch.accountId) {
        setAccounts((prev) => applyTransactionsToAccounts(prev, res.transactions));
      }
    }
    return res.updatedCount;
  };

  const handleBulkDeleteTransactions = (selectedIds: string[]): number => {
    if (!canPerform('write_transaction')) {
      showToast({
        type: 'warning',
        title: 'Mode Auditor (Hanya Baca)',
        message: 'Peran Auditor tidak diizinkan menghapus transaksi.',
        duration: 4500,
      });
      return 0;
    }
    const beforeState = liveLedgerStateRef.current;
    let workingState = beforeState;
    let deleted = 0;

    for (const id of selectedIds) {
      const tx = workingState.transactions.find((t) => t.id === id);
      if (!tx) continue;
      if (findLockedClosingForDate(tx.date, monthlyClosings)) continue;
      const res = applySingleTransactionDelete(workingState, id);
      if (res.deleted) {
        workingState = res.nextState;
        deleted += 1;
      }
    }

    if (deleted > 0) {
      const undoPatch = computeCompensatingUndoPatchFromBeforeAfter(beforeState, workingState);
      applyLedgerState(workingState);
      recordAuditEvent({
        domain: 'transaction',
        action: 'transaction.bulk_deleted',
        severity: 'warning',
        summary: `Menghapus massal ${deleted} transaksi sekaligus.`,
        metadata: { deletedCount: deleted },
      });
      showToast({
        type: 'info',
        title: `${deleted} Transaksi Dihapus`,
        message: 'Saldo rekening dan entitas terkait telah direkonsiliasi.',
        duration: 6000,
        action: {
          label: 'Urungkan (Undo)',
          onClick: () => {
            const restored = applyCompensatingUndoToState(liveLedgerStateRef.current, undoPatch);
            applyLedgerState(restored);
            recordAuditEvent({
              domain: 'transaction',
              action: 'transaction.bulk_delete_undone',
              severity: 'info',
              summary: `Membatalkan penghapusan massal ${deleted} transaksi.`,
              metadata: { restoredCount: deleted },
            });
            showToast({
              type: 'success',
              title: 'Hapus Massal Dibatalkan',
              message: `${deleted} transaksi dan seluruh saldo terkait berhasil dipulihkan.`,
            });
          },
        },
      });
    }

    return deleted;
  };

  const handleSettleReimbursement = (sourceTx: Transaction, receivingAccountId: string) => {
    const built = buildReimbursementSettlement(sourceTx, receivingAccountId);
    const settlementId = generateUniqueId('tx-reimb');
    const ok = handleAddTransaction({
      id: settlementId,
      ...built.settlementTransaction,
    });
    if (ok) {
      setTransactions((prev) =>
        prev.map((tx) =>
          tx.id === sourceTx.id
            ? {
                ...tx,
                ...built.updatedSourcePatch,
                reimbursedTransactionId: settlementId,
              }
            : tx
        )
      );
      showToast({
        type: 'success',
        title: 'Talangan Lunas & Dicatat',
        message: `Penggantian ${formatCurrencyIDR(Math.abs(sourceTx.amount))} masuk ke dompet (Cr 1150 Piutang).`,
      });
    }
  };

  const handleSaveTransactionReceipt = (
    txId: string,
    receipt: {
      receiptImageDataUrl?: string;
      receiptStorageKey?: string;
      receiptStorageProvider?: 'inline_base64' | 'server_blob' | 'r2' | 's3' | 'local_encrypted';
      receiptFileName?: string;
      receiptAttachedAt?: string;
      receiptNote?: string;
    }
  ) => {
    if (!requireWritePermission('mengubah bukti struk transaksi')) return;
    setTransactions((prev) =>
      prev.map((tx) =>
        tx.id === txId
          ? {
              ...tx,
              receiptImageDataUrl: receipt.receiptImageDataUrl,
              receiptStorageKey: receipt.receiptStorageKey,
              receiptStorageProvider: receipt.receiptStorageProvider,
              receiptFileName: receipt.receiptFileName,
              receiptAttachedAt: receipt.receiptAttachedAt,
              receiptNote: receipt.receiptNote,
            }
          : tx
      )
    );
  };

  const handleUpdateFxRates = (nextRates: Record<string, number>, revalueWallets = true) => {
    const normalized = normalizeFxRates(nextRates);
    setFxRates(normalized);
    if (currentUser?.username) {
      try {
        window.localStorage.setItem(`fin_fx_rates_${currentUser.username}`, JSON.stringify(normalized));
      } catch {
        // Ignore storage quota errors
      }
    }
    if (revalueWallets) {
      setAccounts((prev) => revalueForeignCurrencyAccounts(prev, normalized).accounts);
    }
  };

  const handleFlushOfflineQueue = () => {
    const uname = currentUser?.username;
    if (!uname) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      showToast({
        type: 'warning',
        title: 'Masih Offline',
        message: 'Tunggu koneksi internet kembali untuk menyinkronkan antrean transaksi.',
      });
      return;
    }
    const res = flushOfflineTransactionQueue(uname, (payload) => handleAddTransaction(payload));
    setOfflinePendingCount(res.remainingCount);
    if (res.flushedCount > 0) {
      showToast({
        type: 'success',
        title: 'Antrean Offline Tersinkron',
        message: `${res.flushedCount} transaksi offline berhasil diposting ke buku besar.`,
      });
    }
  };

  useEffect(() => {
    const onBackOnline = () => {
      const uname = currentUser?.username;
      if (!uname) return;
      const queued = loadOfflineTransactionQueue(uname);
      if (queued.length > 0) {
        const res = flushOfflineTransactionQueue(uname, (payload) => handleAddTransaction(payload));
        setOfflinePendingCount(res.remainingCount);
        if (res.flushedCount > 0) {
          showToast({
            type: 'success',
            title: 'Koneksi Kembali — Antrean Disinkronkan',
            message: `${res.flushedCount} transaksi offline otomatis dicatat ke buku besar.`,
          });
        }
      }
    };
    window.addEventListener('online', onBackOnline);
    return () => window.removeEventListener('online', onBackOnline);
  }, [currentUser?.username, monthlyClosings]);

  const handleAddAccount = (
    name: string,
    type: AccountType,
    startingBalance: number,
    accountNumber?: string,
    initialDebt: number = 0,
    dueDay?: number,
    interestRate?: number,
    minPayment?: number,
    openingDate?: string,
    iconKey?: string,
    currencyMeta?: { currency: CurrencyCode; foreignBalance?: number; fxRateToIdr?: number }
  ) => {
    if (!canPerform('write_transaction')) {
      showToast({
        type: 'warning',
        title: 'Mode Auditor (Hanya Baca)',
        message: 'Peran Auditor tidak diizinkan menambah rekening baru.',
        duration: 4500,
      });
      return;
    }
    const newAcc = createAccountRecord({
      id: generateUniqueId('acc'),
      name,
      type,
      startingBalance,
      accountNumber,
      initialDebt,
      dueDay,
      interestRate,
      minPayment,
      openingDate,
    });
    const cleanedIcon = iconKey?.trim() || undefined;
    const enrichedAcc: Account = {
      ...newAcc,
      ...(cleanedIcon ? { iconKey: cleanedIcon } : {}),
      ...(currencyMeta?.currency ? { currency: currencyMeta.currency } : {}),
      ...(currencyMeta?.foreignBalance !== undefined ? { foreignBalance: currencyMeta.foreignBalance } : {}),
      ...(currencyMeta?.fxRateToIdr !== undefined ? { fxRateToIdr: currencyMeta.fxRateToIdr } : {}),
    };
    setAccounts((prev) => [...prev, enrichedAcc]);
    if (cleanedIcon) {
      setReferenceCatalog((prev) => ({
        ...prev,
        accountIcons: {
          ...(prev.accountIcons || {}),
          [newAcc.id]: cleanedIcon,
        },
      }));
    }
    recordAuditEvent({
      domain: 'account',
      action: 'account.created',
      summary: `Menambahkan akun ${type} "${name}" dengan saldo awal ${formatCurrencyIDR(startingBalance)}.`,
      entityId: newAcc.id,
      metadata: { type, startingBalance, initialDebt, currency: currencyMeta?.currency || 'IDR' },
    });
  };

  const handleDeleteAccount = (id: string) => {
    if (!requireWritePermission('menghapus rekening')) return;
    const targetAcc = accounts.find((acc) => acc.id === id);
    setAccounts((prev) => prev.filter((acc) => acc.id !== id));
    setTransactions((prev) => prev.filter((tx) => tx.accountId !== id));
    setReferenceCatalog((prev) => {
      if (!prev.accountIcons || !(id in prev.accountIcons)) return prev;
      const nextIcons = { ...prev.accountIcons };
      delete nextIcons[id];
      return { ...prev, accountIcons: nextIcons };
    });
    recordAuditEvent({
      domain: 'account',
      action: 'account.deleted',
      severity: 'warning',
      summary: `Menghapus akun "${targetAcc?.name || id}" beserta transaksi terkait.`,
      entityId: id,
    });
  };

  const {
    handleUpdateBudgetLimit,
    handleRebalanceBudgetEnvelope,
    handleBatchRebalanceEnvelopes,
    handleAddBudgetCategory,
    handleDeleteBudgetCategory,
    handleUpdateEmergencyConfig,
    handleAddEmergencyTx,
    handleDeleteEmergencyTx,
  } = useBudgetAndEmergencyHandlers({
    budgets,
    setBudgets,
    accounts,
    transactions,
    monthlyClosings,
    emergencyTransactions,
    setEmergencyConfig,
    setEmergencyTransactions,
    handleAddTransaction,
    handleDeleteTransaction,
    generateUniqueId,
    requireWritePermission,
  });

  // Investment & Fixed Asset handlers (extracted to modular domain hook)
  const {
    handleUpdateInvestment,
    handleAddFixedAsset,
    handleUpdateFixedAsset,
    handleDeleteFixedAsset,
    handleAddFixedAssetAdjustment,
    handleDeleteFixedAssetAdjustment,
    handleSyncFixedAssetDepreciation,
    handleSyncAllFixedAssetDepreciations,
  } = useInvestmentAndAssetHandlers({
    accounts,
    debts,
    transactions,
    fixedAssets,
    coaList,
    monthlyClosings,
    setInvestments,
    setFixedAssets,
    setTransactions,
    handleAddTransaction,
    requireWritePermission,
    generateUniqueId,
  });

  // Debt, Credit Account & KPR Reconciliation handlers (extracted to modular domain hook)
  const {
    handleUpdateCreditAccountDetails,
    handleAddDebt,
    handleDeleteDebt,
    handleReconcileDebt,
  } = useDebtAndKprHandlers({
    accounts,
    debts,
    transactions,
    coaList,
    kprCoaMapping,
    monthlyClosings,
    setAccounts,
    setDebts,
    setTransactions,
    requireWritePermission,
    generateUniqueId,
  });

  // Adjusting Entry & Immutable Reversal handlers (extracted to modular domain hook)
  const {
    handleApplyAdjustingEntries,
    handleReverseAdjustingEntry,
    handlePostAuditJournalTransaction,
  } = useAdjustingEntryHandlers({
    accounts,
    transactions,
    coaList,
    monthlyClosings,
    setAccounts,
    setTransactions,
    setInvestments,
    setDebts,
    setFixedAssets,
    generateUniqueId,
  });

  // AI suggestion application handler
  const handleApplyBudgetSuggestion = (category: string, recommendedLimit: number) => {
    setBudgets((prev) => {
      const exists = prev.some((b) => b.category.toLowerCase() === category.toLowerCase());
      if (exists) {
        return prev.map((b) =>
          b.category.toLowerCase() === category.toLowerCase() ? { ...b, limit: recommendedLimit } : b
        );
      } else {
        // Add if not exist
        return [...prev, { category, type: 'expense', limit: recommendedLimit }];
      }
    });
  };

  // Batch AI budget projection application handler
  const handleBatchApplyBudgetSuggestions = (
    items: Array<{ category: string; limit: number }>
  ) => {
    if (!Array.isArray(items) || items.length === 0) return;
    setBudgets((prev) => {
      const next = [...prev];
      const indexByLower = new Map<string, number>();
      next.forEach((b, idx) => {
        indexByLower.set(String(b.category || '').trim().toLowerCase(), idx);
      });

      items.forEach((item) => {
        const cleanCat = String(item.category || '').trim();
        const cleanLimit = Math.max(0, Math.round(Number(item.limit) || 0));
        if (!cleanCat || cleanLimit <= 0) return;
        const lower = cleanCat.toLowerCase();
        const existingIdx = indexByLower.get(lower);
        if (existingIdx !== undefined) {
          next[existingIdx] = { ...next[existingIdx], limit: cleanLimit };
        } else {
          indexByLower.set(lower, next.length);
          next.push({ category: cleanCat, type: 'expense', limit: cleanLimit });
        }
      });

      return next;
    });
  };

  // AI Goal Tracker allocation handler (updates saving/investment budget & optional investment goal monthlyContribution)
  const handleApplyGoalAllocation = (params: {
    category: string;
    monthlyLimit: number;
    budgetType: 'saving' | 'investment';
    investmentGoalId?: string;
    goalTitle: string;
  }) => {
    const cleanCat = String(params.category || '').trim() || 'Tabungan Berjangka';
    const cleanLimit = Math.max(0, Math.round(Number(params.monthlyLimit) || 0));
    if (cleanLimit <= 0) return;

    setBudgets((prev) => {
      const lower = cleanCat.toLowerCase();
      const exists = prev.some((b) => String(b.category || '').trim().toLowerCase() === lower);
      if (exists) {
        return prev.map((b) =>
          String(b.category || '').trim().toLowerCase() === lower
            ? { ...b, limit: cleanLimit, type: params.budgetType }
            : b
        );
      }
      return [...prev, { category: cleanCat, type: params.budgetType, limit: cleanLimit }];
    });

    if (params.investmentGoalId) {
      setInvestmentGoals((prev) =>
        prev.map((g) =>
          g.id === params.investmentGoalId
            ? { ...g, monthlyContribution: cleanLimit }
            : g
        )
      );
    }
  };

  // AI category consolidation handler: merges overly-specific transaction categories into a master category
  const handleConsolidateCategories = (sourceCategories: string[], targetCategory: string) => {
    const cleanTarget = targetCategory.trim();
    if (!cleanTarget || !Array.isArray(sourceCategories) || sourceCategories.length === 0) return;

    const sourceLowerSet = new Set(
      sourceCategories
        .map((s) => String(s || '').trim().toLowerCase())
        .filter((s) => s && s !== cleanTarget.toLowerCase())
    );

    if (sourceLowerSet.size === 0) return;

    const affectedTxCount = transactions.filter(
      (t) =>
        sourceLowerSet.has(String(t.category || '').trim().toLowerCase()) &&
        !findLockedClosingForDate(t.date, monthlyClosings)
    ).length;

    const changedAt = new Date().toISOString();
    setTransactions((prev) =>
      prev.map((t) => {
        if (findLockedClosingForDate(t.date, monthlyClosings)) return t;
        const oldCat = String(t.category || '').trim();
        if (!sourceLowerSet.has(oldCat.toLowerCase())) return t;
        const nextHistory = [
          ...(Array.isArray(t.categoryHistory) ? t.categoryHistory : []),
          {
            fromCategory: oldCat || 'Tanpa Kategori',
            toCategory: cleanTarget,
            changedAt,
            source: 'Penggabungan Kategori AI',
          },
        ];
        return { ...t, category: cleanTarget, categoryHistory: nextHistory };
      })
    );

    setBudgets((prev) => {
      let extraLimit = 0;
      let inferredType: CategoryBudget['type'] = 'expense';

      const remaining = prev.filter((b) => {
        const lowerCat = String(b.category || '').trim().toLowerCase();
        if (sourceLowerSet.has(lowerCat)) {
          extraLimit += Number(b.limit) || 0;
          inferredType = b.type;
          return false;
        }
        return true;
      });

      const targetLower = cleanTarget.toLowerCase();
      const hasTarget = remaining.some((b) => String(b.category || '').trim().toLowerCase() === targetLower);

      if (hasTarget) {
        return remaining.map((b) =>
          String(b.category || '').trim().toLowerCase() === targetLower
            ? { ...b, limit: (Number(b.limit) || 0) + extraLimit }
            : b
        );
      }

      if (extraLimit > 0) {
        return [...remaining, { category: cleanTarget, type: inferredType, limit: extraLimit }];
      }

      return remaining;
    });

    showToast({
      type: 'success',
      title: 'Kategori Berhasil Digabungkan',
      message: `${sourceLowerSet.size} kategori (${affectedTxCount} transaksi) digabungkan ke kategori master "${cleanTarget}".`,
      duration: 4500,
    });
  };

  // Shared >30% category spending anomaly alert state for Dashboard & AI navigation indicator
  const anomalyDetectionResult = useMemo(
    () =>
      detectCategorySpendingAnomalies({
        transactions,
        budgets,
        accounts,
        masterCategories,
      }),
    [transactions, budgets, accounts, masterCategories]
  );

  const [dismissedAnomalyKeys, setDismissedAnomalyKeys] = useState<Set<string>>(() => new Set());
  const [dismissed7dAlertKeys, setDismissed7dAlertKeys] = useState<Set<string>>(() => new Set());
  const [pendingSmartCleanupTarget, setPendingSmartCleanupTarget] = useState<{
    category?: string;
    startDate?: string;
    endDate?: string;
    nonce: number;
  } | null>(null);
  const [pendingDebtStrategyConfig, setPendingDebtStrategyConfig] = useState<{
    strategy: 'avalanche' | 'snowball';
    extraMonthly?: number;
    targetDebtId?: string;
    nonce: number;
  } | null>(null);

  const handleApplyAiDebtStrategy = (params: {
    strategy: 'avalanche' | 'snowball';
    extraMonthly: number;
    targetPriorityName?: string;
    navigateToDebtsTab?: boolean;
  }) => {
    setPendingDebtStrategyConfig({
      strategy: params.strategy,
      extraMonthly: Math.max(0, params.extraMonthly),
      targetDebtId: 'all',
      nonce: Date.now(),
    });
    const methodLabel = params.strategy === 'avalanche' ? 'Debt Avalanche' : 'Debt Snowball';
    const targetInfo = params.targetPriorityName ? ` · Prioritas #1: ${params.targetPriorityName}` : '';
    showToast({
      type: 'success',
      title: `Strategi ${methodLabel} Diterapkan`,
      message: `Disinkronkan ke Urutan Prioritas & Simulator What-If${targetInfo}.`,
    });
    if (params.navigateToDebtsTab) {
      setActiveTab('debts');
      scrollWorkspaceToTop();
    }
  };

  const undismissedAnomalies = useMemo(
    () =>
      anomalyDetectionResult.anomalies.filter(
        (anom) => !dismissedAnomalyKeys.has(anom.anomalyKey)
      ),
    [anomalyDetectionResult.anomalies, dismissedAnomalyKeys]
  );

  const handleDismissAnomalies = () => {
    setDismissedAnomalyKeys((prev) => {
      const next = new Set(prev);
      anomalyDetectionResult.anomalies.forEach((anom) => {
        next.add(anom.anomalyKey);
      });
      return next;
    });
  };

  const sevenDayVelocityResult = useMemo(
    () => detect7DayFrequencyVelocityAlerts({ transactions }),
    [transactions]
  );

  const undismissed7dAlerts = useMemo(
    () =>
      sevenDayVelocityResult.alerts.filter(
        (item) => !dismissed7dAlertKeys.has(item.alertKey)
      ),
    [sevenDayVelocityResult.alerts, dismissed7dAlertKeys]
  );

  const handleDismiss7dAlerts = () => {
    setDismissed7dAlertKeys((prev) => {
      const next = new Set(prev);
      sevenDayVelocityResult.alerts.forEach((item) => {
        next.add(item.alertKey);
      });
      return next;
    });
  };

  const handleOpenAiSmartCleanup = (target?: {
    category?: string;
    startDate?: string;
    endDate?: string;
  }) => {
    if (target && (target.category || (target.startDate && target.endDate))) {
      setPendingSmartCleanupTarget({
        category: target.category,
        startDate: target.startDate,
        endDate: target.endDate,
        nonce: Date.now(),
      });
    } else {
      setPendingSmartCleanupTarget({
        category: undefined,
        nonce: Date.now(),
      });
    }
    setActiveTab('ai-analysis');
    setMobileMenuOpen(false);
    window.setTimeout(() => {
      const targetEl = document.getElementById('anomaly-smart-cleanup-section');
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 260);
  };

  // Targeted Smart Cleanup handler: moves only selected trigger transactions into a target budgeted category
  const handleReassignTransactionCategories = (
    transactionIds: string[],
    targetCategory: string
  ) => {
    const cleanTarget = targetCategory.trim();
    if (!cleanTarget || !Array.isArray(transactionIds) || transactionIds.length === 0) return;

    const idSet = new Set(transactionIds);
    const matchedCount = transactions.filter(
      (t) =>
        idSet.has(t.id) &&
        String(t.category || '').trim() !== cleanTarget &&
        !findLockedClosingForDate(t.date, monthlyClosings)
    ).length;

    if (matchedCount === 0) return;

    const changedAt = new Date().toISOString();
    setTransactions((prev) =>
      prev.map((t) => {
        if (!idSet.has(t.id) || findLockedClosingForDate(t.date, monthlyClosings)) return t;
        const oldCat = String(t.category || '').trim() || 'Tanpa Kategori';
        if (oldCat === cleanTarget) return t;
        const nextHistory = [
          ...(Array.isArray(t.categoryHistory) ? t.categoryHistory : []),
          {
            fromCategory: oldCat,
            toCategory: cleanTarget,
            changedAt,
            source: 'Smart Cleanup',
          },
        ];
        return { ...t, category: cleanTarget, categoryHistory: nextHistory };
      })
    );

    showToast({
      type: 'success',
      title: 'Smart Cleanup Diterapkan',
      message: `${matchedCount} transaksi pemicu berhasil dipindahkan ke kategori "${cleanTarget}".`,
      duration: 4500,
    });
  };

  // Atomic cross-category batch Smart Cleanup handler
  const handleBatchReassignTransactionCategories = (
    assignments: Array<{ transactionIds: string[]; targetCategory: string }>
  ) => {
    if (!Array.isArray(assignments) || assignments.length === 0) return;

    const txIdToTarget = new Map<string, string>();
    const targetCategorySet = new Set<string>();

    assignments.forEach((item) => {
      const cleanTarget = String(item.targetCategory || '').trim();
      if (!cleanTarget || !Array.isArray(item.transactionIds)) return;
      item.transactionIds.forEach((id) => {
        txIdToTarget.set(id, cleanTarget);
      });
    });

    if (txIdToTarget.size === 0) return;

    let movedCount = 0;
    transactions.forEach((t) => {
      if (findLockedClosingForDate(t.date, monthlyClosings)) return;
      const nextTarget = txIdToTarget.get(t.id);
      if (nextTarget && String(t.category || '').trim() !== nextTarget) {
        movedCount += 1;
        targetCategorySet.add(nextTarget);
      }
    });

    if (movedCount === 0) return;

    const changedAt = new Date().toISOString();
    setTransactions((prev) =>
      prev.map((t) => {
        if (findLockedClosingForDate(t.date, monthlyClosings)) return t;
        const nextTarget = txIdToTarget.get(t.id);
        if (!nextTarget) return t;
        const oldCat = String(t.category || '').trim() || 'Tanpa Kategori';
        if (oldCat === nextTarget) return t;
        const nextHistory = [
          ...(Array.isArray(t.categoryHistory) ? t.categoryHistory : []),
          {
            fromCategory: oldCat,
            toCategory: nextTarget,
            changedAt,
            source: 'Smart Cleanup Massal',
          },
        ];
        return { ...t, category: nextTarget, categoryHistory: nextHistory };
      })
    );

    showToast({
      type: 'success',
      title: 'Smart Cleanup Massal Diterapkan',
      message: `${movedCount} transaksi pemicu dipindahkan ke ${targetCategorySet.size} kategori budget tujuan.`,
      duration: 4500,
    });
  };

  const [aiNavTooltipPos, setAiNavTooltipPos] = useState<{ top: number; left: number } | null>(null);
  const [showMobileAiTooltip, setShowMobileAiTooltip] = useState(false);

  const getDefaultCleanStarterData = () => {
    const cleanAccounts: Account[] = [
      { id: 'acc-1', name: 'Dompet Tunai', type: 'cash', startingBalance: 0, currentBalance: 0, coaCode: '1100' },
      { id: 'acc-2', name: 'Rekening Bank', type: 'bank', startingBalance: 0, currentBalance: 0, coaCode: '1200' },
      { id: 'acc-3', name: 'Gopay / E-Wallet', type: 'e-wallet', startingBalance: 0, currentBalance: 0, coaCode: '1300' },
    ];
    const cleanBudgets: CategoryBudget[] = [
      { category: 'Makanan', type: 'expense', limit: 0 },
      { category: 'Transportasi', type: 'expense', limit: 0 },
      { category: 'Hiburan', type: 'expense', limit: 0 },
      { category: 'Utilitas & Tagihan', type: 'expense', limit: 0 },
      { category: 'Belanja Bulanan', type: 'expense', limit: 0 },
      { category: 'Tabungan Darurat', type: 'saving', limit: 0 },
      { category: 'Investasi Saham', type: 'investment', limit: 0 },
    ];
    const cleanEmergencyConfig: EmergencyFundConfig = {
      jobStability: 'medium',
      dependents: 0,
      monthlyExpense: 0,
    };
    return { cleanAccounts, cleanBudgets, cleanEmergencyConfig };
  };

  // Reset to clean starting state (Delete all old transactions & user records, keep only clean default data with 0 balances)
  const handleResetData = () => {
    setResetConfirmText('');
    setShowResetDataModal(true);
  };

  const executeResetData = async () => {
    if (resetConfirmText.trim() !== 'HAPUS' || isResettingData) return;

    setIsResettingData(true);
    try {
      const { cleanAccounts, cleanBudgets, cleanEmergencyConfig } = getDefaultCleanStarterData();

      // 1. Wipe all historical/transactional states and restore only clean default starter data
      setTransactions([]);
      setAccounts(cleanAccounts);
      setBudgets(cleanBudgets);
      setDebts([]);
      setInvestments([]);
      setFixedAssets([]);
      setRecurringTransactions([]);
      setSavingsGoals([]);
      setEmergencyConfig(cleanEmergencyConfig);
      setEmergencyTransactions([]);
      setMasterCategories(DEFAULT_CATEGORY_HIERARCHY);
      setKprPresets(DEFAULT_KPR_PRESETS);
      setKprCoaMapping(DEFAULT_KPR_COA_MAPPING);
      setInvestmentGoals([]);
      setReferenceCatalog(DEFAULT_MASTER_REFERENCE_CATALOG);
      setMonthlyClosings([]);
      setSourceDocuments([]);
      setAuditPreparationItems([]);
      setCategorizationRules(DEFAULT_STARTER_CATEGORIZATION_RULES);
      setFxRates(DEFAULT_FX_RATES_TO_IDR);
      setActiveTab('dashboard');

      // 2. Reset auxiliary master COA, logs, and investment goals back to clean default state
      hydrateMasterCoaAndLogs(DEFAULT_COA_LIST, [], true);
      saveStoredCategories(DEFAULT_CATEGORY_HIERARCHY);
      saveStoredKprPresets(DEFAULT_KPR_PRESETS);
      saveStoredKprCoaMapping(DEFAULT_KPR_COA_MAPPING);
      setCoaList([...DEFAULT_COA_LIST]);
      setMasterChangeLogs([]);
      window.dispatchEvent(new CustomEvent('nusantara:data-reset'));

      // 3. Immediately persist clean state to PostgreSQL (single source of truth)
      if (currentUser) {
        const activeUserId = currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`;

        const cleanPayload = {
          transactions: [],
          accounts: cleanAccounts,
          budgets: cleanBudgets,
          debts: [],
          investments: [],
          fixedAssets: [],
          recurringTransactions: [],
          savingsGoals: [],
          emergencyConfig: cleanEmergencyConfig,
          emergencyTransactions: [],
          coaList: [...DEFAULT_COA_LIST],
          masterCategories: DEFAULT_CATEGORY_HIERARCHY,
          kprPresets: DEFAULT_KPR_PRESETS,
          kprCoaMapping: DEFAULT_KPR_COA_MAPPING,
          masterChangeLogs: [],
          investmentGoals: [],
          referenceCatalog: DEFAULT_MASTER_REFERENCE_CATALOG,
          monthlyClosings: [],
          sourceDocuments: [],
          auditPreparationItems: [],
          categorizationRules: DEFAULT_STARTER_CATEGORIZATION_RULES,
          fxRates: DEFAULT_FX_RATES_TO_IDR,
          uiMode,
          userFullName: currentUser.fullName,
          username: currentUser.username
        };

        lastPgSyncSignatureRef.current = `${activeUserId}:${computeSyncDomainFingerprints(cleanPayload).compactSignature}`;
        const resetRes = await syncToPostgres(
          {
            ...cleanPayload,
            allowLockedPeriodReset: true,
            ...(syncRevisionRef.current !== null ? { expectedRevision: syncRevisionRef.current } : {}),
          },
          activeUserId
        );
        if (typeof resetRes?.syncRevision === 'number') {
          syncRevisionRef.current = resetRes.syncRevision;
        }
      }

      setShowResetDataModal(false);
      setResetConfirmText('');
      recordAuditEvent({
        domain: 'backup_reset',
        action: 'backup_reset.factory_reset',
        severity: 'critical',
        summary: 'Melakukan reset seluruh data finansial ke kondisi awal Rp 0 di PostgreSQL.',
      });
      showToast({
        type: 'success',
        title: 'Data Berhasil Direset ke Awal',
        message: 'Seluruh transaksi lama, utang, investasi, dan target telah dihapus di PostgreSQL. Hanya data default (saldo Rp 0) yang dipertahankan.',
        duration: 5000
      });
    } finally {
      setIsResettingData(false);
    }
  };

  const handleLoginSuccess = (
    user: User,
    dataChoice: 'empty' | 'sample',
    isNewRegistration = false
  ) => {
    const activeUserId = user.uid || (user as any).id || `user-${user.username}`;
    setAuditActiveUser(activeUserId);
    recordAuditEvent({
      domain: 'auth',
      action: isNewRegistration ? 'auth.registered' : 'auth.login',
      userId: activeUserId,
      summary: isNewRegistration
        ? `Pendaftaran akun baru berhasil (mode awal: ${dataChoice}).`
        : 'Login sesi PostgreSQL berhasil.',
      metadata: { dataChoice, isNewRegistration },
    });
    pendingInitialSeedRef.current = isNewRegistration ? dataChoice : null;
    lastPgSyncSignatureRef.current = '';
    syncRevisionRef.current = null;
    startupIntegrityCheckedUserRef.current = null;
    setIsPgHydrated(false);
    setPgHydrationError(null);
    setCurrentUser(user);
    secureStorage.setItem('fin_current_user', JSON.stringify(user));
    setActiveTab('dashboard');
  };

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  const executeLogout = () => {
    const exitingUserId = currentUser
      ? currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`
      : undefined;
    if (exitingUserId) {
      clearAuditEvents(exitingUserId);
    }
    setAuditActiveUser(null);
    logoutUserPostgres().catch(() => { });
    startupIntegrityCheckedUserRef.current = null;
    pendingInitialSeedRef.current = null;
    lastPgSyncSignatureRef.current = '';
    syncRevisionRef.current = null;
    setIsPgHydrated(false);
    setPgHydrationError(null);
    setCurrentUser(null);
    secureStorage.removeItem('fin_current_user');
    setTransactions([]);
    setAccounts([]);
    setBudgets([]);
    setDebts([]);
    setInvestments([]);
    setFixedAssets([]);
    setRecurringTransactions([]);
    setSavingsGoals([]);
    setEmergencyConfig({ jobStability: 'medium', dependents: 0, monthlyExpense: 0 });
    setEmergencyTransactions([]);
    setMasterCategories(DEFAULT_CATEGORY_HIERARCHY);
    setKprPresets(DEFAULT_KPR_PRESETS);
    setKprCoaMapping(DEFAULT_KPR_COA_MAPPING);
    setInvestmentGoals([]);
    setReferenceCatalog(DEFAULT_MASTER_REFERENCE_CATALOG);
    setMonthlyClosings([]);
    setSourceDocuments([]);
    setAuditPreparationItems([]);
    setCategorizationRules(DEFAULT_STARTER_CATEGORIZATION_RULES);
    setFxRates(DEFAULT_FX_RATES_TO_IDR);
    setUiMode('personal');
    hydrateMasterCoaAndLogs(DEFAULT_COA_LIST, [], false);
    setCoaList([...DEFAULT_COA_LIST]);
    setMasterChangeLogs([]);
    setShowLogoutModal(false);
    setMobileMenuOpen(false);
    setSyncConflict(null);
    onLogout?.();
  };

  const handleCloseOnboarding = () => {
    if (currentUser) {
      secureStorage.setItem(`fin_${currentUser.username}_onboarding_seen`, 'true');
    }
    setShowOnboarding(false);
  };

  // Helper calculation for total Emergency balance
  const totalEmergencyBalance = calculateTotalEmergencyFund(emergencyTransactions);

  // Single source of truth for merging explicit debts + virtual credit/PayLater bills
  const combinedDebtsForAi = useMemo(
    () => buildUnifiedDebts(debts, accounts),
    [debts, accounts]
  );

  const handleGlobalSearchSelect = (payload: GlobalSearchActionPayload) => {
    setMobileMenuOpen(false);
    if (payload.kind === 'quick-entry') {
      openTransactionEntry(payload.mode, false);
      return;
    }
    if (payload.kind === 'navigate-tab') {
      setActiveTab(payload.tab as typeof activeTab);
      scrollWorkspaceToTop();
      return;
    }
    if (payload.kind === 'open-report') {
      setPendingReportId(payload.reportId);
      setActiveTab('reports');
      scrollWorkspaceToTop();
      return;
    }
    if (payload.kind === 'open-account') {
      setPendingFocusAccountId(payload.accountId);
      setActiveTab('accounts');
      scrollWorkspaceToTop();
      return;
    }
    if (payload.kind === 'open-coa') {
      setPendingCoaSearch(payload.coaCode);
      setActiveTab('master-categories');
      scrollWorkspaceToTop();
      return;
    }
    if (payload.kind === 'open-transaction') {
      setPendingTransactionSearch(payload.searchTerm);
      setActiveTab('transactions');
      scrollWorkspaceToTop();
    }
  };

  if (!currentUser) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  if (!isPgHydrated) {
    const syncUserId = currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`;
    const statusOptions: Array<{
      value: 'Aktif' | 'Tertunda' | 'Selesai';
      badgeClass: string;
      dotClass: string;
      optionDotClass: string;
    }> = [
        {
          value: 'Aktif',
          badgeClass: 'bg-blue-500/10 border-blue-500/30 text-blue-300 hover:bg-blue-500/15 hover:border-blue-400/50',
          dotClass: 'bg-blue-400 animate-pulse',
          optionDotClass: 'bg-blue-400',
        },
        {
          value: 'Tertunda',
          badgeClass: 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/15 hover:border-amber-400/50',
          dotClass: 'bg-amber-400',
          optionDotClass: 'bg-amber-400',
        },
        {
          value: 'Selesai',
          badgeClass: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15 hover:border-emerald-400/50',
          dotClass: 'bg-emerald-400',
          optionDotClass: 'bg-emerald-400',
        },
      ];
    const activeStatusMeta = statusOptions.find((opt) => opt.value === pgCardStatus) || statusOptions[0];
    const propertyAssets = fixedAssets.filter(
      (asset) =>
        asset.category === 'Properti & Tanah' ||
        asset.category.toLowerCase().includes('properti') ||
        asset.category.toLowerCase().includes('tanah')
    );
    const vehicleAssets = fixedAssets.filter(
      (asset) =>
        asset.category === 'Kendaraan' ||
        asset.category.toLowerCase().includes('kendaraan')
    );
    const propertyAssetsCount = propertyAssets.length;
    const vehicleAssetsCount = vehicleAssets.length;
    const propertyAssetsTotal = propertyAssets.reduce(
      (sum, asset) => sum + (Number.isFinite(asset.purchasePrice) ? asset.purchasePrice : 0),
      0
    );
    const vehicleAssetsTotal = vehicleAssets.reduce(
      (sum, asset) => sum + (Number.isFinite(asset.purchasePrice) ? asset.purchasePrice : 0),
      0
    );
    const selectedAssetSubCategoryLabel =
      pgAssetSubCategory === 'properti'
        ? 'Properti & Tanah'
        : pgAssetSubCategory === 'kendaraan'
          ? 'Kendaraan'
          : 'Semua Aset';
    const selectedAssetSubCategoryItems =
      pgAssetSubCategory === 'properti'
        ? propertyAssets
        : pgAssetSubCategory === 'kendaraan'
          ? vehicleAssets
          : fixedAssets;
    const selectedAssetSubCategoryCount = selectedAssetSubCategoryItems.length;
    const selectedAssetSubCategoryTotal =
      pgAssetSubCategory === 'properti'
        ? propertyAssetsTotal
        : pgAssetSubCategory === 'kendaraan'
          ? vehicleAssetsTotal
          : fixedAssets.reduce(
            (sum, asset) => sum + (Number.isFinite(asset.purchasePrice) ? asset.purchasePrice : 0),
            0
          );

    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4 sm:p-6 md:p-8 font-sans">
        <SpringGlowCard
          accent="blue"
          className="max-w-2xl md:max-w-3xl lg:max-w-4xl w-full md:p-8 lg:p-9 text-left"
        >

          {/* Card Header Bar: Identity on left, interactive status selector on top right */}
          <div className="flex items-start justify-between gap-4 pb-5 mb-6 md:pb-6 md:mb-7 border-b border-slate-800/80">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-blue-600/20 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                {pgHydrationError ? (
                  <AlertTriangle className="h-5 w-5 text-rose-400" />
                ) : (
                  <Database className="h-5 w-5 animate-pulse" />
                )}
              </div>
              <div className="min-w-0">
                <h2 className="text-base md:text-lg font-extrabold text-white leading-snug">
                  {pgHydrationError
                    ? 'Gagal Memuat Data dari PostgreSQL'
                    : 'Menyinkronkan Ledger PostgreSQL...'}
                </h2>
                <p className="text-xs font-medium text-slate-400 mt-0.5 truncate">
                  PostgreSQL Single Source of Truth · @{currentUser.username}
                </p>
              </div>
            </div>

            {/* Interactive top-right status badge & dropdown selector */}
            <div ref={pgStatusMenuRef} className="relative z-20 shrink-0">
              <button
                type="button"
                aria-haspopup="listbox"
                aria-expanded={showPgStatusMenu}
                onClick={() => setShowPgStatusMenu((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-semibold tracking-wide transition-colors duration-150 cursor-pointer ${activeStatusMeta.badgeClass}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${activeStatusMeta.dotClass}`} />
                <span>{pgCardStatus}</span>
                <ChevronDown
                  className={`h-3 w-3 opacity-80 transition-transform duration-150 ${showPgStatusMenu ? 'rotate-180' : ''
                    }`}
                />
              </button>

              <div
                role="listbox"
                aria-label="Pilih status kartu"
                className={`absolute right-0 mt-1.5 w-36 rounded-xl bg-slate-900/95 backdrop-blur-md border border-slate-700/80 shadow-xl p-1 text-left origin-top-right transition-all duration-150 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none ${showPgStatusMenu
                    ? 'opacity-100 scale-100 translate-y-0 pointer-events-auto'
                    : 'opacity-0 scale-95 -translate-y-1 pointer-events-none'
                  }`}
              >
                {statusOptions.map((option) => {
                  const isSelected = pgCardStatus === option.value;
                  return (
                    <button
                      key={option.value}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        setPgCardStatus(option.value);
                        setShowPgStatusMenu(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${isSelected
                          ? 'bg-slate-800 text-white'
                          : 'text-slate-300 hover:bg-slate-800/70 hover:text-white'
                        }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span className={`h-1.5 w-1.5 rounded-full ${option.optionDotClass}`} />
                        <span>{option.value}</span>
                      </span>
                      {isSelected && <span className="text-xs text-blue-400 font-bold">✓</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Symmetric two-column internal layout calibrated for balanced proportions on tablet & desktop */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-8 lg:gap-10 items-stretch">
            {/* Left Column: Sync status details, primary actions & session summary */}
            <div className="flex flex-col justify-between gap-4 md:gap-5 min-w-0">
              <div className="p-4 md:p-5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-3.5">
                {pgHydrationError ? (
                  <>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Untuk menjaga konsistensi saldo dan mencegah perbedaan data antar komputer, aplikasi hanya memuat data langsung dari PostgreSQL.
                    </p>
                    <div className="p-3 bg-rose-950/60 border border-rose-800/60 rounded-xl text-xs font-mono text-rose-300 break-words">
                      {pgHydrationError}
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={() => setPgReloadCounter((c) => c + 1)}
                        className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold rounded-xl transition cursor-pointer flex items-center justify-center gap-2"
                      >
                        <RefreshCw className="h-4 w-4" />
                        <span>Coba Muat Ulang</span>
                      </button>
                      <button
                        type="button"
                        onClick={executeLogout}
                        className="py-2.5 px-4 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl border border-slate-700 transition cursor-pointer"
                      >
                        Keluar Akun
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Mengambil data rekening, transaksi, Master COA, kategori, dan portofolio aset terbaru untuk{' '}
                      <strong className="text-white">{currentUser.fullName || currentUser.username}</strong>.
                    </p>
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-500/10 border border-blue-500/25 text-xs font-semibold text-blue-300">
                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-blue-400" />
                      <span>Sinkronisasi aktif dengan database</span>
                    </div>
                  </>
                )}
              </div>

              <div className="p-4 md:p-5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-800/70">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Ringkasan Sesi
                  </span>
                  <span className="font-mono text-xs tabular-nums text-slate-400">
                    Muat #{pgReloadCounter + 1}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">Pengguna</span>
                  <span className="font-semibold text-slate-200 truncate">
                    @{currentUser.username}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">Standar Pembukuan</span>
                  <span className="font-semibold text-blue-300">
                    Lengkap (COA &amp; PSAK)
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-slate-400">Total Aset Tetap</span>
                  <span className="font-mono tabular-nums font-semibold text-slate-200">
                    {fixedAssets.length} item
                  </span>
                </div>
              </div>
            </div>

            {/* Right Column: Asset sub-categories (Properti & Kendaraan) & expandable metadata drawer */}
            <div className="flex flex-col justify-between gap-4 md:gap-5 min-w-0">
              {/* Sub-Kategori Aset: Properti & Kendaraan */}
              <div className="p-4 md:p-5 rounded-xl bg-slate-950/60 border border-slate-800/80 space-y-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Sub-Kategori Aset
                  </span>
                  {pgAssetSubCategory !== 'all' ? (
                    <button
                      type="button"
                      onClick={() => setPgAssetSubCategory('all')}
                      className="text-xs font-semibold text-blue-400 hover:text-blue-300 transition-colors cursor-pointer"
                    >
                      Tampilkan Semua
                    </button>
                  ) : (
                    <span className="text-xs text-slate-500">Properti &amp; Kendaraan</span>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 md:gap-3.5">
                  <motion.button
                    type="button"
                    aria-pressed={pgAssetSubCategory === 'properti'}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                    onClick={() =>
                      setPgAssetSubCategory((prev) => (prev === 'properti' ? 'all' : 'properti'))
                    }
                    className={`flex items-start gap-2.5 p-3 md:p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${pgAssetSubCategory === 'properti'
                        ? 'bg-blue-500/15 border-blue-500/60 text-blue-100 ring-1 ring-blue-500/30 shadow-sm'
                        : 'bg-slate-900/85 border-slate-800 text-slate-300 hover:bg-slate-800/80 hover:border-slate-700'
                      }`}
                  >
                    <span
                      className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${pgAssetSubCategory === 'properti'
                          ? 'bg-blue-500/20 text-blue-300'
                          : 'bg-slate-800 text-slate-400'
                        }`}
                    >
                      <Home className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold leading-tight truncate">
                        Properti
                      </span>
                      <span className="block text-xs font-mono tabular-nums text-slate-400 mt-1">
                        {propertyAssetsCount} aset
                      </span>
                      <span className="block text-[9.5px] font-mono tabular-nums text-slate-500 truncate mt-0.5">
                        {formatCurrencyIDR(propertyAssetsTotal)}
                      </span>
                    </span>
                  </motion.button>

                  <motion.button
                    type="button"
                    aria-pressed={pgAssetSubCategory === 'kendaraan'}
                    whileTap={prefersReducedMotion ? undefined : { scale: 0.97 }}
                    onClick={() =>
                      setPgAssetSubCategory((prev) => (prev === 'kendaraan' ? 'all' : 'kendaraan'))
                    }
                    className={`flex items-start gap-2.5 p-3 md:p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${pgAssetSubCategory === 'kendaraan'
                        ? 'bg-amber-500/15 border-amber-500/60 text-amber-100 ring-1 ring-amber-500/30 shadow-sm'
                        : 'bg-slate-900/85 border-slate-800 text-slate-300 hover:bg-slate-800/80 hover:border-slate-700'
                      }`}
                  >
                    <span
                      className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${pgAssetSubCategory === 'kendaraan'
                          ? 'bg-amber-500/20 text-amber-300'
                          : 'bg-slate-800 text-slate-400'
                        }`}
                    >
                      <Car className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs font-bold leading-tight truncate">
                        Kendaraan
                      </span>
                      <span className="block text-xs font-mono tabular-nums text-slate-400 mt-1">
                        {vehicleAssetsCount} aset
                      </span>
                      <span className="block text-[9.5px] font-mono tabular-nums text-slate-500 truncate mt-0.5">
                        {formatCurrencyIDR(vehicleAssetsTotal)}
                      </span>
                    </span>
                  </motion.button>
                </div>

                <div className="pt-2.5 border-t border-slate-800/70 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-400">
                      Filter:{' '}
                      <strong className="font-semibold text-slate-200">
                        {selectedAssetSubCategoryLabel}
                      </strong>
                    </span>
                    <span className="font-mono tabular-nums text-slate-300">
                      {selectedAssetSubCategoryCount} · {formatCurrencyIDR(selectedAssetSubCategoryTotal)}
                    </span>
                  </div>
                  {selectedAssetSubCategoryItems.length > 0 ? (
                    <div className="space-y-1 pt-0.5">
                      {selectedAssetSubCategoryItems.slice(0, 2).map((asset) => (
                        <div
                          key={asset.id}
                          className="flex items-center justify-between gap-2 text-xs px-2 py-1 rounded-lg bg-slate-900/70 border border-slate-800/70"
                        >
                          <span className="text-slate-300 truncate">{asset.name}</span>
                          <span className="font-mono tabular-nums text-slate-400 shrink-0">
                            {formatCurrencyIDR(asset.purchasePrice)}
                          </span>
                        </div>
                      ))}
                      {selectedAssetSubCategoryItems.length > 2 && (
                        <p className="text-[9.5px] text-slate-500 text-right">
                          +{selectedAssetSubCategoryItems.length - 2} aset lainnya
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">
                      Belum ada aset terdaftar pada kategori {selectedAssetSubCategoryLabel.toLowerCase()}.
                    </p>
                  )}
                </div>
              </div>

              {/* Expandable additional metadata toggle with enhanced spring physics animation */}
              <div>
                <motion.button
                  type="button"
                  aria-expanded={showPgCardMetadata}
                  aria-controls="pg-card-metadata-panel"
                  whileTap={prefersReducedMotion ? undefined : { scale: 0.98 }}
                  transition={{ type: 'spring', stiffness: 520, damping: 28, mass: 0.7 }}
                  onClick={() => setShowPgCardMetadata((prev) => !prev)}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-950/40 border border-slate-800/80 text-xs font-semibold text-slate-300 hover:text-white hover:bg-slate-800/60 transition-colors cursor-pointer"
                >
                  <span>{showPgCardMetadata ? 'Sembunyikan Detail Metadata' : 'Lihat Detail Metadata'}</span>
                  <motion.span
                    className="inline-flex items-center justify-center"
                    animate={{
                      rotate: showPgCardMetadata ? 180 : 0,
                      scale: showPgCardMetadata ? 1.08 : 1,
                    }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { type: 'spring', stiffness: 440, damping: 19, mass: 0.65 }
                    }
                  >
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                  </motion.span>
                </motion.button>

                <AnimatePresence initial={false}>
                  {showPgCardMetadata && (
                    <motion.div
                      id="pg-card-metadata-panel"
                      key="pg-card-metadata-panel"
                      initial={
                        prefersReducedMotion
                          ? { height: 'auto', opacity: 1, marginTop: 8 }
                          : { height: 0, opacity: 0, marginTop: 0 }
                      }
                      animate={{
                        height: 'auto',
                        opacity: 1,
                        marginTop: 8,
                        transition: prefersReducedMotion
                          ? { duration: 0 }
                          : {
                            height: { type: 'spring', stiffness: 280, damping: 21, mass: 0.9 },
                            marginTop: { type: 'spring', stiffness: 280, damping: 21, mass: 0.9 },
                            opacity: { duration: 0.2, ease: 'easeOut' },
                          },
                      }}
                      exit={
                        prefersReducedMotion
                          ? { height: 0, opacity: 0, marginTop: 0, transition: { duration: 0 } }
                          : {
                            height: 0,
                            opacity: 0,
                            marginTop: 0,
                            transition: {
                              height: { type: 'spring', stiffness: 360, damping: 28, mass: 0.8 },
                              marginTop: { type: 'spring', stiffness: 360, damping: 28, mass: 0.8 },
                              opacity: { duration: 0.16, ease: 'easeIn' },
                            },
                          }
                      }
                      className="overflow-hidden"
                    >
                      <motion.div
                        initial="collapsed"
                        animate="expanded"
                        exit="collapsed"
                        variants={{
                          collapsed: {
                            y: prefersReducedMotion ? 0 : -12,
                            scale: prefersReducedMotion ? 1 : 0.965,
                            opacity: 0,
                            transition: prefersReducedMotion
                              ? { duration: 0 }
                              : {
                                y: { type: 'spring', stiffness: 380, damping: 29, mass: 0.78 },
                                scale: { type: 'spring', stiffness: 380, damping: 29, mass: 0.78 },
                                opacity: { duration: 0.15, ease: 'easeIn' },
                                staggerChildren: 0.025,
                                staggerDirection: -1,
                              },
                          },
                          expanded: {
                            y: 0,
                            scale: 1,
                            opacity: 1,
                            transition: prefersReducedMotion
                              ? { duration: 0 }
                              : {
                                y: { type: 'spring', stiffness: 320, damping: 20, mass: 0.85 },
                                scale: { type: 'spring', stiffness: 320, damping: 20, mass: 0.85 },
                                opacity: { duration: 0.22, ease: 'easeOut' },
                                staggerChildren: 0.045,
                                delayChildren: 0.03,
                              },
                          },
                        }}
                        className="origin-top p-4 rounded-xl bg-slate-950/75 border border-slate-800/90 text-left space-y-2.5 text-xs"
                      >
                        <motion.div
                          variants={{
                            collapsed: { opacity: 0, y: prefersReducedMotion ? 0 : -6 },
                            expanded: {
                              opacity: 1,
                              y: 0,
                              transition: prefersReducedMotion
                                ? { duration: 0 }
                                : { type: 'spring', stiffness: 360, damping: 22, mass: 0.75 },
                            },
                          }}
                          className="space-y-2"
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-slate-400">Status Kartu</span>
                            <span className="font-semibold text-slate-200">{pgCardStatus}</span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-slate-400">Sub-Kategori Aset</span>
                            <span className="font-semibold text-slate-200">{selectedAssetSubCategoryLabel}</span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-slate-400">Akun Aktif</span>
                            <span className="font-semibold text-slate-200 truncate">
                              {currentUser.fullName || currentUser.username} (@{currentUser.username})
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-slate-400">ID Pengguna</span>
                            <span className="font-mono text-xs text-slate-300 truncate max-w-[190px]" title={syncUserId}>
                              {syncUserId}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-slate-400">Sumber Data</span>
                            <span className="font-mono text-xs text-blue-300">PostgreSQL Ledger</span>
                          </div>
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-slate-400">Percobaan Muat</span>
                            <span className="font-mono tabular-nums text-slate-300">#{pgReloadCounter + 1}</span>
                          </div>
                        </motion.div>

                        {/* Custom notes input field with inline auto-save persistence indicator */}
                        <motion.div
                          variants={{
                            collapsed: { opacity: 0, y: prefersReducedMotion ? 0 : -6 },
                            expanded: {
                              opacity: 1,
                              y: 0,
                              transition: prefersReducedMotion
                                ? { duration: 0 }
                                : { type: 'spring', stiffness: 360, damping: 22, mass: 0.75 },
                            },
                          }}
                          className="pt-2.5 mt-2 border-t border-slate-800/80 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <label
                              htmlFor="pg-card-custom-note"
                              className="text-xs font-semibold uppercase tracking-wider text-slate-400"
                            >
                              Catatan Kustom
                            </label>
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs tabular-nums text-slate-500">
                                {pgCardNote.length}/200
                              </span>
                              {pgCardNote.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (pgNoteSaveTimerRef.current !== null) {
                                      window.clearTimeout(pgNoteSaveTimerRef.current);
                                    }
                                    if (pgNoteIdleTimerRef.current !== null) {
                                      window.clearTimeout(pgNoteIdleTimerRef.current);
                                    }
                                    setPgCardNote('');
                                    try {
                                      window.localStorage.removeItem(`fin_pg_card_note_${currentUser.username}`);
                                    } catch {
                                      // Ignore storage access errors
                                    }
                                    setPgNoteSaveState('saved');
                                    pgNoteIdleTimerRef.current = window.setTimeout(() => {
                                      setPgNoteSaveState('idle');
                                    }, 1500);
                                  }}
                                  className="text-xs font-semibold text-slate-400 hover:text-rose-300 transition-colors cursor-pointer"
                                >
                                  Hapus
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="relative">
                            <textarea
                              id="pg-card-custom-note"
                              rows={2}
                              maxLength={200}
                              value={pgCardNote}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                setPgCardNote(nextVal);
                                setPgNoteSaveState('saving');
                                if (pgNoteSaveTimerRef.current !== null) {
                                  window.clearTimeout(pgNoteSaveTimerRef.current);
                                }
                                if (pgNoteIdleTimerRef.current !== null) {
                                  window.clearTimeout(pgNoteIdleTimerRef.current);
                                }
                                pgNoteSaveTimerRef.current = window.setTimeout(() => {
                                  try {
                                    if (nextVal.length > 0) {
                                      window.localStorage.setItem(`fin_pg_card_note_${currentUser.username}`, nextVal);
                                    } else {
                                      window.localStorage.removeItem(`fin_pg_card_note_${currentUser.username}`);
                                    }
                                  } catch {
                                    // Ignore storage access errors
                                  }
                                  setPgNoteSaveState('saved');
                                  pgNoteIdleTimerRef.current = window.setTimeout(() => {
                                    setPgNoteSaveState('idle');
                                  }, 1800);
                                }, 320);
                              }}
                              placeholder="Tambahkan catatan kustom untuk kartu ini..."
                              className="w-full rounded-lg bg-slate-900/90 border border-slate-700/80 px-2.5 pt-2 pb-6 text-xs text-slate-100 placeholder:text-slate-500 leading-relaxed resize-none focus:outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500/60 transition"
                            />
                            <div
                              aria-live="polite"
                              className="pointer-events-none absolute bottom-1.5 right-2 flex items-center"
                            >
                              <AnimatePresence mode="wait" initial={false}>
                                {pgNoteSaveState === 'saving' ? (
                                  <motion.span
                                    key="note-saving"
                                    initial={{ opacity: 0, y: 2 }}
                                    animate={{ opacity: 1, y: 0 }}
                                    exit={{ opacity: 0, y: -2 }}
                                    transition={{ duration: prefersReducedMotion ? 0 : 0.14 }}
                                    className="inline-flex items-center gap-1 text-[9.5px] font-medium text-blue-300"
                                  >
                                    <RefreshCw className="h-2.5 w-2.5 animate-spin text-blue-400" />
                                    <span>Menyimpan...</span>
                                  </motion.span>
                                ) : pgNoteSaveState === 'saved' ? (
                                  <motion.span
                                    key="note-saved"
                                    initial={{ opacity: 0, scale: 0.92 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    exit={{ opacity: 0, y: -2 }}
                                    transition={
                                      prefersReducedMotion
                                        ? { duration: 0 }
                                        : { type: 'spring', stiffness: 460, damping: 24 }
                                    }
                                    className="inline-flex items-center gap-1 text-[9.5px] font-semibold text-emerald-300"
                                  >
                                    <Check className="h-2.5 w-2.5 text-emerald-400" />
                                    <span>Tersimpan</span>
                                  </motion.span>
                                ) : pgCardNote.length > 0 ? (
                                  <motion.span
                                    key="note-persisted"
                                    initial={{ opacity: 0 }}
                                    animate={{ opacity: 1 }}
                                    exit={{ opacity: 0 }}
                                    transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
                                    className="inline-flex items-center gap-1 text-[9.5px] font-medium text-slate-500"
                                  >
                                    <Check className="h-2.5 w-2.5 text-slate-500" />
                                    <span>Tersimpan otomatis</span>
                                  </motion.span>
                                ) : null}
                              </AnimatePresence>
                            </div>
                          </div>
                        </motion.div>

                        {/* Quick action shortcut buttons */}
                        <motion.div
                          variants={{
                            collapsed: { opacity: 0, y: prefersReducedMotion ? 0 : -6 },
                            expanded: {
                              opacity: 1,
                              y: 0,
                              transition: prefersReducedMotion
                                ? { duration: 0 }
                                : { type: 'spring', stiffness: 360, damping: 22, mass: 0.75 },
                            },
                          }}
                          className="pt-2.5 mt-2 border-t border-slate-800/80 space-y-1.5"
                        >
                          <span className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                            Pintasan Cepat
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            <motion.button
                              type="button"
                              whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                              onClick={() => {
                                const summary = [
                                  `Status: ${pgCardStatus}`,
                                  `Akun: ${currentUser.fullName || currentUser.username} (@${currentUser.username})`,
                                  `ID: ${syncUserId}`,
                                  `Standar: Lengkap (COA & PSAK)`,
                                  `Percobaan: #${pgReloadCounter + 1}`,
                                  pgCardNote.trim() ? `Catatan: ${pgCardNote.trim()}` : '',
                                ]
                                  .filter(Boolean)
                                  .join('\n');
                                if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
                                  navigator.clipboard.writeText(summary).catch(() => { });
                                }
                                setPgMetadataCopied(true);
                                window.setTimeout(() => setPgMetadataCopied(false), 1800);
                              }}
                              className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${pgMetadataCopied
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                                  : 'bg-slate-900/90 border-slate-700/80 text-slate-200 hover:bg-slate-800 hover:border-slate-600'
                                }`}
                            >
                              {pgMetadataCopied ? (
                                <Check className="h-3 w-3 shrink-0" />
                              ) : (
                                <Copy className="h-3 w-3 shrink-0 text-slate-400" />
                              )}
                              <span>{pgMetadataCopied ? 'Tersalin' : 'Salin Info'}</span>
                            </motion.button>

                            <motion.button
                              type="button"
                              whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                              onClick={() => setPgReloadCounter((c) => c + 1)}
                              className="inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg bg-slate-900/90 border border-slate-700/80 text-slate-200 hover:bg-blue-500/15 hover:border-blue-500/40 hover:text-blue-200 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
                            >
                              <RefreshCw className="h-3 w-3 shrink-0 text-blue-400" />
                              <span>Muat Ulang</span>
                            </motion.button>

                            <motion.button
                              type="button"
                              whileTap={prefersReducedMotion ? undefined : { scale: 0.96 }}
                              onClick={() =>
                                setPgCardStatus((prev) => (prev === 'Selesai' ? 'Aktif' : 'Selesai'))
                              }
                              className={`inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${pgCardStatus === 'Selesai'
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/20'
                                  : 'bg-slate-900/90 border-slate-700/80 text-slate-200 hover:bg-emerald-500/15 hover:border-emerald-500/40 hover:text-emerald-200'
                                }`}
                            >
                              <Check className="h-3 w-3 shrink-0 text-emerald-400" />
                              <span>{pgCardStatus === 'Selesai' ? 'Aktifkan' : 'Selesai'}</span>
                            </motion.button>
                          </div>
                        </motion.div>
                      </motion.div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>

          <MiniSparklineStatsRow
            className="mt-6 pt-5 border-t border-slate-800/80"
            items={(() => {
              const now = new Date();
              const monthKeys: string[] = [];
              for (let i = 5; i >= 0; i--) {
                const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
                monthKeys.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
              }
              const txCountByMonth = new Map<string, number>(monthKeys.map((k) => [k, 0]));
              const incomeByMonth = new Map<string, number>(monthKeys.map((k) => [k, 0]));

              transactions.forEach((tx) => {
                const ym = String(tx.date || '').slice(0, 7);
                if (!txCountByMonth.has(ym)) return;
                txCountByMonth.set(ym, (txCountByMonth.get(ym) || 0) + 1);
                if (tx.type === 'income') {
                  incomeByMonth.set(
                    ym,
                    (incomeByMonth.get(ym) || 0) + Math.abs(Number(tx.amount) || 0)
                  );
                }
              });

              const txSeries = monthKeys.map((k) => txCountByMonth.get(k) || 0);
              const incomeSeries = monthKeys.map((k) => incomeByMonth.get(k) || 0);

              // Cumulative emergency balance curve across recent movements
              const sortedEf = [...emergencyTransactions].sort((a, b) =>
                String(a.date || '').localeCompare(String(b.date || ''))
              );
              const efCumulative: number[] = [];
              let runningEf = 0;
              sortedEf.forEach((entry) => {
                const amt = Math.abs(Number(entry.amount) || 0);
                runningEf += entry.type === 'reduction' ? -amt : amt;
                efCumulative.push(Math.max(0, runningEf));
              });
              const efSeries =
                efCumulative.length >= 2
                  ? efCumulative.slice(-6)
                  : [0, Math.max(0, totalEmergencyBalance)];

              return [
                {
                  label: 'Aktivitas Ledger',
                  value: `${transactions.length} transaksi`,
                  deltaLabel: '6 bln',
                  tone: 'blue' as const,
                  series: txSeries,
                },
                {
                  label: 'Arus Masuk Bulan Ini',
                  value: formatCurrencyIDR(incomeSeries[incomeSeries.length - 1] || 0),
                  deltaLabel: `${accounts.length} rek`,
                  tone: 'emerald' as const,
                  series: incomeSeries,
                },
                {
                  label: 'Tren Dana Darurat',
                  value: formatCurrencyIDR(totalEmergencyBalance),
                  deltaLabel: `${emergencyTransactions.length} mutasi`,
                  tone: 'amber' as const,
                  series: efSeries,
                },
              ];
            })()}
          />

          <BackupDetailsDrawer
            accent="blue"
            className="mt-3"
            title="Rincian Data Cadangan"
            summaryBadge={`${accounts.length} Rek · ${transactions.length} Tx`}
            metrics={[
              {
                label: 'Rekening & Transaksi',
                value: `${accounts.length} rek · ${transactions.length} tx`,
                hint: `${budgets.length} pos anggaran · ${debts.length} utang`,
              },
              {
                label: 'Dana Darurat & Target',
                value: formatCurrencyIDR(totalEmergencyBalance),
                hint: `${emergencyTransactions.length} mutasi · ${savingsGoals.length} target`,
              },
              {
                label: 'Portofolio & Aset Tetap',
                value: `${investments.length} inv · ${fixedAssets.length} aset`,
                hint: pgHydrationError ? 'Menunggu sinkronisasi ulang' : 'Cadangan cloud aktif',
              },
            ]}
            footerNote="Snapshot data cadangan terverifikasi otomatis bersama akun Anda dan siap dipulihkan kapan saja."
          />

          {(() => {
            const liquidCash = accounts
              .filter((a) => a.type !== 'credit-card' && a.type !== 'paylater')
              .reduce((sum, a) => sum + Math.max(0, Number(a.currentBalance) || 0), 0);
            const totalInvestments = investments.reduce(
              (sum, inv) => sum + Math.max(0, Number(inv.balance) || 0),
              0
            );
            const totalDebt = debts.reduce(
              (sum, d) => sum + Math.max(0, Number(d.balance) || 0),
              0
            );
            const totalFixedAssetCost = fixedAssets.reduce(
              (sum, asset) => sum + Math.max(0, Number(asset.purchasePrice) || 0),
              0
            );
            const netEstimate = liquidCash + totalEmergencyBalance + totalInvestments + totalFixedAssetCost - totalDebt;

            return (
              <FinancialSummaryModalButton
                accent="blue"
                className="mt-2.5"
                buttonLabel="Buka Ringkasan Data Finansial"
                buttonBadge={`${accounts.length} Rek · ${transactions.length} Tx`}
                modalTitle="Ringkasan Data Finansial Akun"
                modalSubtitle="Ikhtisar posisi kas likuid, dana darurat, portofolio investasi, aset tetap, dan kewajiban tersimpan."
                highlights={[
                  {
                    label: 'Estimasi Kekayaan Bersih',
                    value: formatCurrencyIDR(netEstimate),
                    note: 'Akumulasi kas, darurat, investasi & aset dikurangi utang',
                    tone: netEstimate >= 0 ? 'emerald' : 'rose',
                  },
                  {
                    label: 'Total Kas Likuid',
                    value: formatCurrencyIDR(liquidCash),
                    note: `${accounts.length} rekening terdaftar pada buku besar`,
                    tone: 'blue',
                  },
                  {
                    label: 'Saldo Dana Darurat',
                    value: formatCurrencyIDR(totalEmergencyBalance),
                    note: `${emergencyTransactions.length} catatan mutasi dana darurat`,
                    tone: 'amber',
                  },
                  {
                    label: 'Total Kewajiban Utang',
                    value: formatCurrencyIDR(totalDebt),
                    note: `${debts.length} fasilitas utang terdata`,
                    tone: totalDebt > 0 ? 'rose' : 'emerald',
                  },
                ]}
                breakdownTitle="Komponen Data Finansial Tersimpan"
                breakdownRows={[
                  {
                    label: 'Portofolio Investasi',
                    value: formatCurrencyIDR(totalInvestments),
                    meta: `${investments.length} instrumen investasi`,
                  },
                  {
                    label: 'Nilai Perolehan Aset Tetap',
                    value: formatCurrencyIDR(totalFixedAssetCost),
                    meta: `${fixedAssets.length} aset tetap terdaftar`,
                  },
                  {
                    label: 'Catatan Transaksi & Anggaran',
                    value: `${transactions.length} transaksi`,
                    meta: `${budgets.length} pos anggaran · ${savingsGoals.length} target tabungan`,
                  },
                ]}
                footerNote="Ringkasan mencerminkan data aktual akun Anda yang sedang disinkronkan."
              />
            );
          })()}
        </SpringGlowCard>
      </div>
    );
  }

  return (
    <div className="min-h-dvh lg:h-dvh lg:overflow-hidden bg-slate-50 grid grid-cols-1 lg:grid-cols-[minmax(240px,260px)_minmax(0,1fr)] font-sans text-slate-900">

      <aside aria-label="Navigasi samping" className="hidden lg:flex lg:h-full w-full min-w-0 bg-slate-900 text-white flex-col border-r border-slate-800/80 overflow-hidden">
        <div className="p-6 flex items-center gap-3 border-b border-slate-800 shrink-0">
          <div className="w-8 h-8 bg-blue-600 rounded-md flex items-center justify-center font-bold text-white">N</div>
          <span className="text-lg font-bold tracking-tight text-white">Nusantara Wealth</span>
        </div>

        <nav aria-label="Menu utama" className="sidebar-scroll flex-1 min-h-0 pl-3 pr-1.5 py-4 space-y-4 overflow-y-auto">
          {NAV_GROUPS.map((group) => {
            const isOpen = openNavGroups[group.groupName] ?? true;
            const isAuditGroup = group.groupName === 'Pengaturan & Audit';
            const totalSyncedIssues =
              coaScanResult.totalLedgerAnomalies +
              coaScanResult.totalDuplicates +
              glAccountMismatchCount;

            return (
              <div key={group.groupName} className={`space-y-1 ${isAuditGroup ? 'pt-2 border-t border-slate-800/80' : ''}`}>
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleNavGroup(group.groupName)}
                  className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-semibold text-slate-400 uppercase tracking-wide hover:text-slate-200 transition group cursor-pointer"
                >
                  <span className="truncate">{group.displayLabel}</span>
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-200 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400 group-hover:text-slate-200 shrink-0" aria-hidden="true" />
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
                            setActiveTab(tab.id);
                            setAiNavTooltipPos(null);
                            scrollWorkspaceToTop();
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
                          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-medium transition-colors duration-150 text-left cursor-pointer ${isActive
                              ? 'bg-blue-600 text-white font-semibold'
                              : 'text-slate-300 hover:text-white hover:bg-slate-800'
                            }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${isActive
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
                              className={`px-1.5 py-0.5 text-xs font-bold rounded whitespace-nowrap shrink-0 ${isActive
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
                            onClick={() => setShowIntegrityModal(true)}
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
                          onClick={() => setShowAuditLogModal(true)}
                          title="Buka Log Audit Aktivitas & Perubahan State Finansial (Ekspor JSON/CSV)"
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                        >
                          <ScrollText className="h-4 w-4 text-slate-400 shrink-0" />
                          <span className="truncate">Log Audit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setShowSecurityModal(true)}
                          title="Keamanan Akun: Ganti Kata Sandi, Kebijakan Privasi & Hapus Akun (UU PDP)"
                          className="w-full flex items-center gap-2.5 px-3.5 py-2 rounded-lg text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800/80 transition-colors cursor-pointer text-left"
                        >
                          <Settings className="h-4 w-4 text-slate-400 shrink-0" />
                          <span className="truncate">Akun &amp; Keamanan</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setShowBackupModal(true)}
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
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Mode Tampilan
              </span>
              <span className="text-[10px] font-semibold text-blue-300">
                {uiModeCopy.modeShortLabel}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1" role="group" aria-label="Pilih mode tampilan aplikasi">
              <button
                type="button"
                aria-pressed={uiMode === 'personal'}
                onClick={() => uiMode !== 'personal' && handleChangeUiMode('personal')}
                className={`px-2 py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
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
                onClick={() => uiMode !== 'advanced' && handleChangeUiMode('advanced')}
                className={`px-2 py-1.5 rounded-md text-[11px] font-bold transition cursor-pointer ${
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
            onClick={() => setShowOnboarding(true)}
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
            onClick={handleLogout}
            title="Keluar (Logout)"
            className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs font-bold text-rose-300 hover:text-white bg-rose-500/10 hover:bg-rose-600 border border-rose-500/20 hover:border-rose-500 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      <div className="grid grid-rows-[auto_minmax(0,1fr)_auto] min-h-dvh lg:min-h-0 lg:h-full min-w-0 w-full">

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
              {mobileMenuOpen ? <X className="h-4 w-4" aria-hidden="true" /> : <Menu className="h-4 w-4" aria-hidden="true" />}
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
              {activeTab === 'master-categories' && 'Master Kategori & COA'}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {activeWorkspaceRole === 'auditor' && (
              <span
                title="Akun ini memiliki peran Auditor / Peninjau (hanya-baca)"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900 text-white text-[11px] font-bold"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                <span className="hidden md:inline">Mode Hanya-Baca</span>
              </span>
            )}

            {canPerform('write_transaction') && (
              <button
                type="button"
                onClick={() => openTransactionEntry('expense', false)}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-sm transition cursor-pointer whitespace-nowrap"
                title="Catat transaksi baru secara cepat (Alt+N)"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Catat Cepat</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => setIsGlobalSearchOpen(true)}
              aria-label="Buka pencarian global (Ctrl+K)"
              className="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 transition text-xs font-semibold cursor-pointer"
            >
              <Search className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              <span className="hidden md:inline">
                {uiMode === 'personal' ? 'Cari transaksi, dompet, laporan...' : 'Cari transaksi, COA, laporan...'}
              </span>
              <span className="md:hidden">Cari</span>
              <kbd className="hidden sm:inline-block px-1.5 py-0.5 rounded bg-white border border-slate-200 font-mono text-[10px] font-bold text-slate-500">
                Ctrl K
              </kbd>
            </button>

            <div className="text-right">
              <p className="text-xs text-slate-600 font-medium leading-tight">
                Total Kas &amp; Bank
              </p>
              <p className="text-xs sm:text-sm font-bold text-blue-700 font-mono tabular-nums">
                {formatCurrencyIDR(calculateTotalLiquidCash(accounts))}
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
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Mode Tampilan
                  </span>
                  <span className="text-[11px] font-semibold text-blue-300">
                    {uiModeCopy.modeFullLabel}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Pilih mode tampilan aplikasi">
                  <button
                    type="button"
                    aria-pressed={uiMode === 'personal'}
                    onClick={() => uiMode !== 'personal' && handleChangeUiMode('personal')}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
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
                    onClick={() => uiMode !== 'advanced' && handleChangeUiMode('advanced')}
                    className={`min-h-[38px] px-2.5 py-1.5 rounded-md text-xs font-bold transition cursor-pointer ${
                      uiMode === 'advanced'
                        ? 'bg-blue-600 text-white shadow-sm'
                        : 'text-slate-300 hover:text-white hover:bg-slate-700/70'
                    }`}
                  >
                    Mode Akuntansi
                  </button>
                </div>
              </div>

              {NAV_GROUPS.map((group) => (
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
                            setActiveTab(tab.id);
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
                          className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-lg text-xs font-bold transition ${isActive
                              ? 'bg-blue-600 text-white shadow-sm'
                              : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                            }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-white' : tab.isAi ? 'text-blue-400' : 'text-slate-400'}`} />
                            <span className="truncate">{tab.label}</span>
                          </div>
                          {tab.id === 'ai-analysis' && anomalyDetectionResult.anomalies.length > 0 && (
                            <span
                              className={`px-1.5 py-0.5 text-xs font-bold rounded whitespace-nowrap shrink-0 ${isActive ? 'bg-amber-300 text-slate-950' : 'bg-amber-500/20 text-amber-200'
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

                  {group.groupName === 'Pengaturan & Audit' && (() => {
                    const totalSyncedIssues =
                      coaScanResult.totalLedgerAnomalies +
                      coaScanResult.totalDuplicates +
                      glAccountMismatchCount;
                    return (
                      <>
                        {uiMode === 'advanced' && (
                          <button
                            type="button"
                            onClick={() => {
                              setMobileMenuOpen(false);
                              setShowIntegrityModal(true);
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
                            setShowAuditLogModal(true);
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
                            setShowSecurityModal(true);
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
                            setShowBackupModal(true);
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
                            setShowOnboarding(true);
                          }}
                          className="w-full min-h-[44px] flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg text-xs font-bold text-slate-300 hover:bg-slate-800 hover:text-white transition cursor-pointer"
                        >
                          <HelpCircle className="h-4 w-4 text-slate-400 shrink-0" />
                          <span>Panduan Nusantara Wealth</span>
                        </button>
                      </>
                    );
                  })()}
                </div>
              ))}

              <div className="pt-3 border-t border-slate-800 space-y-2.5">
                <PWAInstallButton variant="drawer" />
                <div className="flex items-center gap-3 px-3 py-2 bg-slate-800/60 rounded-xl border border-slate-800">
                  <div className="w-8 h-8 rounded-full bg-blue-600 flex items-center justify-center text-white font-extrabold text-xs shrink-0">
                    {currentUser?.fullName ? currentUser.fullName.charAt(0).toUpperCase() : 'U'}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-100 truncate">{currentUser?.fullName || 'Pengguna'}</p>
                    <p className="text-xs text-slate-400 truncate">@{currentUser?.username || 'user'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    handleLogout();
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

        <main
          ref={mainScrollRef}
          className="workspace-scroll min-h-0 min-w-0 overflow-y-auto overflow-x-hidden px-3 pt-4 pb-24 sm:px-5 sm:pt-6 lg:px-7 lg:py-7 xl:px-8 bg-slate-50"
        >
          <div className="w-full max-w-[1440px] mx-auto">
            {activeWorkspaceRole === 'auditor' && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-slate-300 bg-slate-900 text-slate-100 px-4 py-3 flex items-center gap-2.5 text-xs"
              >
                <ShieldAlert className="h-4 w-4 text-amber-300 shrink-0" />
                <span>
                  <strong className="font-bold text-white">Mode Hanya-Baca (Auditor / Peninjau):</strong>{' '}
                  Anda dapat menelusuri seluruh laporan dan mengekspor paket audit, tetapi seluruh perubahan data dinonaktifkan di layar maupun server.
                </span>
              </div>
            )}
            {syncConflict && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-amber-300 bg-amber-50 p-4 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <h2 className="text-xs sm:text-sm font-extrabold text-amber-950">
                      Konflik Revisi Data Terdeteksi — Sinkronisasi Otomatis Dijeda
                    </h2>
                    <p className="text-xs text-amber-900 mt-0.5 leading-relaxed">
                      Data di server sudah diperbarui dari tab atau perangkat lain
                      {typeof syncConflict.currentRevision === 'number'
                        ? ` (revisi server #${syncConflict.currentRevision})`
                        : ''}
                      . Pilih cara penyelesaian agar perubahan Anda tidak tertimpa secara diam-diam.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isResolvingConflict}
                    onClick={handleReloadLatestFromServer}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Muat Ulang Data Terbaru
                  </button>
                  <button
                    type="button"
                    disabled={isResolvingConflict}
                    onClick={handleForceOverwriteServer}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 text-xs font-bold transition cursor-pointer disabled:opacity-60"
                  >
                    {isResolvingConflict ? 'Menyimpan...' : 'Timpa Server dengan Data Layar Ini'}
                  </button>
                </div>
              </div>
            )}
            <Suspense
              fallback={
                <div
                  role="status"
                  aria-label="Memuat modul"
                  className="space-y-4 py-2"
                >
                  <div className="h-28 rounded-xl bg-white border border-slate-200" />
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="h-44 rounded-xl bg-white border border-slate-200" />
                    <div className="h-44 rounded-xl bg-white border border-slate-200" />
                  </div>
                </div>
              }
            >
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: -8 }}
                  transition={{ duration: prefersReducedMotion ? 0 : 0.16, ease: 'easeInOut' }}
                  className="min-w-0 w-full"
                >
                  {activeTab === 'dashboard' && (
                  <DashboardTab
                    transactions={transactions}
                    accounts={accountsWithIcons}
                    budgets={budgets}
                    debts={debts}
                    masterCategories={masterCategories}
                    coaList={coaList}
                    emergencyConfig={emergencyConfig}
                    emergencyTransactions={emergencyTransactions}
                    investments={investments}
                    fixedAssets={fixedAssets}
                    savingsGoals={savingsGoals}
                    savingsGoalCategories={referenceCatalog.savingsGoalCategories}
                    taxConfig={referenceCatalog.taxConfig}
                    uiMode={uiMode}
                    onAddSavingsGoal={handleAddSavingsGoal}
                    onUpdateSavingsGoal={handleUpdateSavingsGoal}
                    onDeleteSavingsGoal={handleDeleteSavingsGoal}
                    onDepositSavingsGoal={handleDepositSavingsGoal}
                    onSyncFixedAssetDepreciation={handleSyncFixedAssetDepreciation}
                    onSyncAllFixedAssetDepreciations={handleSyncAllFixedAssetDepreciations}
                    anomalyDetection={anomalyDetectionResult}
                    hasUndismissedAnomalies={undismissedAnomalies.length > 0}
                    onDismissAnomalies={handleDismissAnomalies}
                    sevenDayVelocityResult={sevenDayVelocityResult}
                    hasUndismissed7dAlerts={undismissed7dAlerts.length > 0}
                    onDismiss7dAlerts={handleDismiss7dAlerts}
                    onOpenSmartCleanup={handleOpenAiSmartCleanup}
                    onOpenReport={(reportId) => {
                      setPendingReportId(reportId);
                      setActiveTab('reports');
                      scrollWorkspaceToTop();
                    }}
                    onQuickAction={(tab) => {
                      setActiveTab(tab);
                      scrollWorkspaceToTop();
                    }}
                    netWorthSnapshots={netWorthSnapshots}
                    onCaptureNetWorthSnapshot={() => handleCaptureNetWorthSnapshot({ source: 'manual' })}
                    onDeleteNetWorthSnapshot={handleDeleteNetWorthSnapshot}
                    onOpenBatchPriceUpdater={() => setIsBatchPriceModalOpen(true)}
                  />
                )}

                {activeTab === 'transactions' && (
                  <TransactionsTab
                    transactions={transactions}
                    accounts={accountsWithIcons}
                    budgets={budgets}
                    debts={debts}
                    investments={investments}
                    recurringTransactions={recurringTransactions}
                    masterCategories={masterCategories}
                    coaList={coaList}
                    referenceCatalog={referenceCatalog}
                    kprCoaMapping={kprCoaMapping}
                    preselectedPayDebtId={pendingPayDebtId}
                    onClearPreselectedPayDebt={() => setPendingPayDebtId(null)}
                    entryIntent={transactionEntryIntent}
                    onClearEntryIntent={() => setTransactionEntryIntent(null)}
                    initialSearchQuery={pendingTransactionSearch}
                    onClearInitialSearchQuery={() => setPendingTransactionSearch(null)}
                    fxRates={fxRates}
                    uiMode={uiMode}
                    onAddTransaction={handleAddTransaction}
                    onBatchImportTransactions={handleBatchImportTransactions}
                    onDeleteTransaction={handleDeleteTransaction}
                    onEditTransaction={handleEditTransaction}
                    onTransferFunds={handleTransferFunds}
                    onSettleRecurringBill={handleSettleRecurringBill}
                    onAddRecurringTransaction={handleAddRecurringTransaction}
                    onUpdateRecurringTransaction={handleUpdateRecurringTransaction}
                    onDeleteRecurringTransaction={handleDeleteRecurringTransaction}
                    onToggleRecurringTransaction={handleToggleRecurringTransaction}
                    onManualRunRecurring={handleManualRunRecurringTransaction}
                    onBatchUpdateCategories={handleBatchUpdateCategories}
                    categorizationRules={categorizationRules}
                    onUpdateCategorizationRules={handleUpdateCategorizationRules}
                    onApplyRulesRetroactively={handleApplyRulesRetroactively}
                    onBulkEditTransactions={handleBulkEditTransactions}
                    onBulkDeleteTransactions={handleBulkDeleteTransactions}
                    onSettleReimbursement={handleSettleReimbursement}
                    onSaveTransactionReceipt={handleSaveTransactionReceipt}
                  />
                )}

                {activeTab === 'accounts' && (
                  <AccountsTab
                    accounts={accountsWithIcons}
                    transactions={transactions}
                    journalLines={journalLedger.lines}
                    coaList={coaList}
                    onUpdateAccounts={setAccounts}
                    uiMode={uiMode}
                    onUpdateAccountBalance={handleUpdateAccountBalance}
                    onUpdateAccountIcon={handleUpdateAccountIcon}
                    onUpdateAccountNumber={handleUpdateAccountNumber}
                    onUpdateCreditAccountDetails={handleUpdateCreditAccountDetails}
                    onAddAccountWithNumber={handleAddAccount}
                    onDeleteAccount={handleDeleteAccount}
                    onTransferFunds={handleTransferFunds}
                    onAddTransaction={handleAddTransaction}
                    fxRates={fxRates}
                    onUpdateFxRates={handleUpdateFxRates}
                    initialFocusAccountId={pendingFocusAccountId}
                    onClearInitialFocusAccount={() => setPendingFocusAccountId(null)}
                  />
                )}

                {activeTab === 'budget' && (
                  <BudgetTab
                    accounts={accountsWithIcons}
                    budgets={budgets}
                    transactions={transactions}
                    debts={debts}
                    recurringTransactions={recurringTransactions}
                    masterCategories={masterCategories}
                    onUpdateBudgetLimit={handleUpdateBudgetLimit}
                    onRebalanceBudgetEnvelope={handleRebalanceBudgetEnvelope}
                    onBatchRebalanceEnvelopes={handleBatchRebalanceEnvelopes}
                    onAddBudgetCategory={handleAddBudgetCategory}
                    onDeleteBudgetCategory={handleDeleteBudgetCategory}
                    onNavigateToAccounts={() => {
                      setActiveTab('accounts');
                      scrollWorkspaceToTop();
                    }}
                    onOpenQuickAddBills={() => openTransactionEntry('bills', false)}
                  />
                )}

                {activeTab === 'emergency-fund' && (
                  <EmergencyFundTab
                    config={emergencyConfig}
                    transactions={emergencyTransactions}
                    onUpdateConfig={handleUpdateEmergencyConfig}
                    onAddTransaction={handleAddEmergencyTx}
                    onDeleteTransaction={handleDeleteEmergencyTx}
                  />
                )}

                {activeTab === 'debts' && (
                  <DebtTab
                    debts={debts}
                    accounts={accountsWithIcons}
                    transactions={transactions}
                    coaList={coaList}
                    debtCategories={referenceCatalog.debtCategories}
                    loanProviderPresets={referenceCatalog.loanProviderPresets}
                    kprPresets={kprPresets}
                    kprCoaMapping={kprCoaMapping}
                    externalStrategyConfig={pendingDebtStrategyConfig}
                    onAddDebt={handleAddDebt}
                    onDeleteDebt={handleDeleteDebt}
                    onReconcileDebt={handleReconcileDebt}
                    onNavigateToPayDebt={(debtId) => {
                      setPendingPayDebtId(debtId || '__choose__');
                      setActiveTab('transactions');
                      scrollWorkspaceToTop();
                    }}
                  />
                )}

                {activeTab === 'investments' && (
                  <InvestmentTab
                    investments={investments}
                    transactions={transactions}
                    accounts={accountsWithIcons}
                    fixedAssets={fixedAssets}
                    debts={debts}
                    investmentGoals={investmentGoals}
                    referenceCatalog={referenceCatalog}
                    onUpdateInvestmentGoals={setInvestmentGoals}
                    onUpdateInvestment={handleUpdateInvestment}
                    onOpenBatchPriceUpdater={() => setIsBatchPriceModalOpen(true)}
                    onAddFixedAsset={handleAddFixedAsset}
                    onUpdateFixedAsset={handleUpdateFixedAsset}
                    onDeleteFixedAsset={handleDeleteFixedAsset}
                    onAddFixedAssetAdjustment={handleAddFixedAssetAdjustment}
                    onDeleteFixedAssetAdjustment={handleDeleteFixedAssetAdjustment}
                    onSyncFixedAssetDepreciation={handleSyncFixedAssetDepreciation}
                    onAddTransaction={handleAddTransaction}
                  />
                )}

                {activeTab === 'master-categories' && (
                  <ErrorBoundary fallbackTitle="Master Data Kategori & COA">
                    <MasterCategoryManager
                      categories={masterCategories}
                      accounts={accountsWithIcons}
                      transactions={transactions}
                      kprPresets={kprPresets}
                      kprCoaMapping={kprCoaMapping}
                      referenceCatalog={referenceCatalog}
                      onUpdateReferenceCatalog={(updated) => setReferenceCatalog(updated)}
                      onResetReferenceCatalog={() => setReferenceCatalog(DEFAULT_MASTER_REFERENCE_CATALOG)}
                      onUpdateKprPresets={(updated) => setKprPresets(updated)}
                      onResetKprPresets={() => setKprPresets(resetStoredKprPresets())}
                      onUpdateKprCoaMapping={(updated) => setKprCoaMapping(updated)}
                      onResetKprCoaMapping={() => setKprCoaMapping(resetStoredKprCoaMapping())}
                      onUpdateCategories={(newCats) => setMasterCategories(newCats)}
                      onResetToDefault={() => {
                        setMasterCategories(DEFAULT_CATEGORY_HIERARCHY);
                        setTransactions((prev) =>
                          prev.map((t) => {
                            const nextCat = normalizeCanonicalCategoryName(t.category);
                            return nextCat && nextCat !== t.category ? { ...t, category: nextCat } : t;
                          })
                        );
                        setRecurringTransactions((prev) =>
                          prev.map((r) => {
                            const nextCat = normalizeCanonicalCategoryName(r.category);
                            return nextCat && nextCat !== r.category ? { ...r, category: nextCat } : r;
                          })
                        );
                      }}
                      onOpenBackupModal={() => setShowBackupModal(true)}
                      onUpdateAccounts={(updated) => setAccounts(updated)}
                      uiMode={uiMode}
                      initialCoaSearch={pendingCoaSearch}
                      onClearInitialCoaSearch={() => setPendingCoaSearch(null)}
                      onFactoryReset={() => {
                        const { resetAccounts } = factoryResetMasterData();
                        setAccounts(resetAccounts);
                        setMasterCategories(DEFAULT_CATEGORY_HIERARCHY);
                        setKprPresets(resetStoredKprPresets());
                        setKprCoaMapping(resetStoredKprCoaMapping());
                        setReferenceCatalog(DEFAULT_MASTER_REFERENCE_CATALOG);
                      }}
                      onReassignTransactionCategory={(txId, newCategory) => {
                        setTransactions((prev) =>
                          prev.map((t) => (t.id === txId ? { ...t, category: newCategory } : t))
                        );
                      }}
                      onBulkMoveTransactions={(sourceCategories, targetCategory) => {
                        setTransactions((prev) =>
                          prev.map((t) =>
                            sourceCategories.includes(t.category)
                              ? { ...t, category: targetCategory }
                              : t
                          )
                        );
                      }}
                    />
                  </ErrorBoundary>
                )}

                {activeTab === 'reports' && (
                  <ReportsTab
                    transactions={transactions}
                    accounts={accountsWithIcons}
                    journalLines={journalLedger.lines}
                    coaList={coaList}
                    budgets={budgets}
                    debts={debts}
                    investments={investments}
                    emergencyTransactions={emergencyTransactions}
                    fixedAssets={fixedAssets}
                    masterCategories={masterCategories}
                    kprCoaMapping={kprCoaMapping}
                    taxConfig={referenceCatalog.taxConfig}
                    referenceCatalog={referenceCatalog}
                    currentUserName={currentUser?.fullName || currentUser?.username}
                    monthlyClosings={monthlyClosings}
                    sourceDocuments={sourceDocuments}
                    auditPreparationItems={auditPreparationItems}
                    onUpdateMonthlyClosings={setMonthlyClosings}
                    onUpdateSourceDocuments={setSourceDocuments}
                    onUpdateAuditPreparationItems={setAuditPreparationItems}
                    onPostAuditJournalTransaction={handlePostAuditJournalTransaction}
                    onUpdateMasterCategories={(newCats) => setMasterCategories(newCats)}
                    onResetMasterCategories={() => {
                      setMasterCategories(DEFAULT_CATEGORY_HIERARCHY);
                      setTransactions((prev) =>
                        prev.map((t) => {
                          const nextCat = normalizeCanonicalCategoryName(t.category);
                          return nextCat && nextCat !== t.category ? { ...t, category: nextCat } : t;
                        })
                      );
                      setRecurringTransactions((prev) =>
                        prev.map((r) => {
                          const nextCat = normalizeCanonicalCategoryName(r.category);
                          return nextCat && nextCat !== r.category ? { ...r, category: nextCat } : r;
                        })
                      );
                    }}
                    onUpdateAccounts={(updated) => setAccounts(updated)}
                    onUpdateTransactions={(updated) => setTransactions(updated)}
                    onUpdateInvestments={(updated) => setInvestments(updated)}
                    onApplyAdjustments={handleApplyAdjustingEntries}
                    onReverseAdjustment={handleReverseAdjustingEntry}
                    onOpenIntegrityModal={() => setShowIntegrityModal(true)}
                    coaScanResult={coaScanResult}
                    onRescanCoa={handleRescanCoa}
                    initialReport={pendingReportId}
                    onConsumeInitialReport={() => setPendingReportId(null)}
                    uiMode={uiMode}
                  />
                )}

                {activeTab === 'ai-analysis' && (
                  <AiAnalysisTab
                    transactions={transactions}
                    budgets={budgets}
                    accounts={accountsWithIcons}
                    recurringTransactions={recurringTransactions}
                    debts={combinedDebtsForAi}
                    emergencyConfig={emergencyConfig}
                    emergencyBalance={totalEmergencyBalance}
                    investments={investments}
                    masterCategories={masterCategories}
                    savingsGoals={savingsGoals}
                    investmentGoals={investmentGoals}
                    uiMode={uiMode}
                    externalCleanupTarget={pendingSmartCleanupTarget}
                    onApplyBudgetSuggestion={handleApplyBudgetSuggestion}
                    onBatchApplyBudgets={handleBatchApplyBudgetSuggestions}
                    onApplyGoalAllocation={handleApplyGoalAllocation}
                    onConsolidateCategories={handleConsolidateCategories}
                    onReassignTransactionCategories={handleReassignTransactionCategories}
                    onBatchReassignTransactionCategories={handleBatchReassignTransactionCategories}
                    onApplyDebtStrategy={handleApplyAiDebtStrategy}
                  />
                )}
                </motion.div>
              </AnimatePresence>
            </Suspense>
          </div>
        </main>

        <footer className="hidden lg:block bg-white border-t border-slate-200 py-3 text-center text-xs text-slate-500 font-medium shrink-0">
          <p>
            {uiMode === 'personal'
              ? 'Nusantara Wealth · Pembukuan Keuangan Pribadi'
              : 'Nusantara Wealth · Manajemen Keuangan Pribadi & Pembukuan PSAK'}
          </p>
        </footer>

        {/* Onboarding Tutorial Modal (Lazy-Loaded On-Demand) */}
        <Suspense fallback={null}>
          {showOnboarding && (
            <OnboardingModal
              isOpen={showOnboarding}
              onClose={handleCloseOnboarding}
              username={currentUser ? currentUser.fullName : ''}
            />
          )}
        </Suspense>

        {showLogoutModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fadeIn">
            <div role="dialog" aria-modal="true" aria-label="Konfirmasi Keluar" className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-lg space-y-5">
              <div className="flex items-center gap-3.5">
                <div className="p-3 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl shrink-0">
                  <LogOut className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Konfirmasi Keluar</h3>
                  <p className="text-xs text-slate-600 font-medium">
                    Apakah Anda yakin ingin keluar dari akun Nusantara Wealth?
                  </p>
                </div>
              </div>

              <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-600">
                Pengguna saat ini: <strong className="text-slate-900 font-bold">{currentUser?.fullName || currentUser?.username}</strong>
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLogoutModal(false)}
                  className="px-4 py-2.5 min-h-[44px] rounded-lg border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-100 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={executeLogout}
                  className="px-4 py-2.5 min-h-[44px] rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold text-xs transition cursor-pointer flex items-center gap-2"
                >
                  <LogOut className="h-4 w-4" />
                  Ya, Keluar Akun
                </button>
              </div>
            </div>
          </div>
        )}

        {showResetDataModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fadeIn">
            <div role="dialog" aria-modal="true" aria-label="Reset Seluruh Data Keuangan" className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-lg space-y-5">
              <div className="flex items-center gap-3.5">
                <div className="p-3 bg-amber-50 text-amber-700 border border-amber-200 rounded-xl shrink-0">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-base">Reset Seluruh Data Keuangan</h3>
                  <p className="text-xs text-slate-600 font-medium">
                    Menghapus seluruh transaksi lama, utang, investasi, transaksi berulang, dan target, serta menyisakan data default awal (saldo Rp 0).
                  </p>
                </div>
              </div>

              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 space-y-1">
                <p className="font-bold text-slate-800">Yang akan dipertahankan (kondisi awal Rp 0):</p>
                <p>• Akun default (Dompet Tunai, Rekening Bank, Gopay / E-Wallet) saldo Rp 0</p>
                <p>• Kategori master, COA standar, &amp; anggaran default limit Rp 0</p>
              </div>

              <div className="space-y-3">
                <p className="text-xs text-slate-600 leading-relaxed font-medium">
                  Untuk mengonfirmasi penghapusan permanen (lokal &amp; cloud), ketik kata <strong className="text-rose-700 font-bold">HAPUS</strong> di bawah ini:
                </p>
                <input
                  type="text"
                  placeholder="Ketik HAPUS"
                  value={resetConfirmText}
                  onChange={(e) => setResetConfirmText(e.target.value)}
                  disabled={isResettingData}
                  className="w-full px-3.5 py-2.5 min-h-[44px] bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 uppercase focus:outline-none focus:ring-2 focus:ring-rose-500/50"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowResetDataModal(false);
                    setResetConfirmText('');
                  }}
                  disabled={isResettingData}
                  className="px-4 py-2.5 min-h-[44px] rounded-lg border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-100 transition cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={resetConfirmText.trim() !== 'HAPUS' || isResettingData}
                  onClick={executeResetData}
                  className="px-4 py-2.5 min-h-[44px] rounded-lg bg-rose-700 hover:bg-rose-800 disabled:bg-slate-300 text-white font-semibold text-xs transition cursor-pointer disabled:cursor-not-allowed"
                >
                  {isResettingData ? 'Mereset Data...' : 'Reset Semua Data'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* LAZY-LOADED SYSTEM & AUDIT MODALS (Loaded Only When Opened) */}
        <Suspense fallback={null}>
          {showSecurityModal && (
            <AccountSecurityModal
              isOpen={showSecurityModal}
              onClose={() => setShowSecurityModal(false)}
              currentUser={currentUser}
              onAccountDeleted={executeLogout}
            />
          )}

          {showAuditLogModal && (
            <AuditLogModal
              isOpen={showAuditLogModal}
              onClose={() => setShowAuditLogModal(false)}
              userId={
                currentUser
                  ? currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`
                  : 'anonymous'
              }
              userDisplayName={currentUser?.fullName || currentUser?.username}
            />
          )}

          {showBackupModal && (
            <BackupDataModal
              isOpen={showBackupModal}
              onClose={() => setShowBackupModal(false)}
              currentUser={currentUser}
              appData={{
                transactions,
                accounts,
                budgets,
                debts,
                investments,
                fixedAssets,
                emergencyConfig,
                emergencyTransactions,
                journalEntries: journalLedger.entries,
                journalLines: journalLedger.lines,
                masterCategories,
                recurringTransactions,
                savingsGoals,
                coaList,
                kprPresets,
                kprCoaMapping,
                investmentGoals,
                referenceCatalog,
                monthlyClosings,
                sourceDocuments,
                auditPreparationItems,
                categorizationRules,
                fxRates,
                uiMode,
              }}
              onRestoreData={handleRestoreData}
              onOpenResetModal={handleResetData}
            />
          )}

          {showIntegrityModal && (
            <AccountingIntegrityModal
              isOpen={showIntegrityModal}
              onClose={() => setShowIntegrityModal(false)}
              accounts={accounts}
              transactions={transactions}
              masterCategories={masterCategories}
              coaScanResult={coaScanResult}
              onRescanCoa={handleRescanCoa}
              onUpdateAccounts={(updatedAccs) => setAccounts(updatedAccs)}
              onUpdateTransactions={(updatedTxs) => setTransactions(updatedTxs)}
              onHarmonize={(updatedAccs, missingCategories) => {
                if (missingCategories.length > 0) {
                  const updatedTree = JSON.parse(JSON.stringify(masterCategories)) as CategoryNode[];
                  const expGroup = updatedTree.find((n) => n.id === 'cat-exp' || n.name.toLowerCase().includes('pengeluaran'));
                  if (expGroup && expGroup.children) {
                    const otherGroup = expGroup.children.find((c) => c.name.toLowerCase().includes('lain'));
                    missingCategories.forEach((catName) => {
                      const newNode: CategoryNode = {
                        id: `cat-auto-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
                        name: catName,
                        type: 'item',
                        transactionType: 'expense',
                      };
                      if (otherGroup && otherGroup.children) {
                        otherGroup.children.push(newNode);
                      } else if (expGroup.children) {
                        expGroup.children.push(newNode);
                      }
                    });
                    setMasterCategories(updatedTree);
                  }
                }
                handleRescanCoa();
                recordAuditEvent({
                  domain: 'master_data',
                  action: 'master_data.harmonized',
                  summary: `Harmonisasi COA & kategori selesai (${missingCategories.length} kategori baru ditambahkan).`,
                  metadata: { addedCategories: missingCategories.length },
                });
                setShowIntegrityModal(false);
                showToast({
                  type: 'success',
                  title: 'Sistem Akuntansi Diharmoniskan',
                  message: 'Chart of Accounts (COA) dan relasi akun berhasil diharmoniskan.',
                });
              }}
              onApplyAdjustmentEntries={(adjEntries) => {
                const newTransactions: Transaction[] = adjEntries.map((e, idx) => ({
                  ...e,
                  amount: normalizeAbsAmount(e.amount),
                  id: `tx-adj-${Date.now()}-${idx}-${Math.random().toString(36).substring(2, 6)}`,
                }));

                const updatedTxList = [...transactions, ...newTransactions];
                setTransactions(updatedTxList);

                setAccounts((prevAccounts) =>
                  applyTransactionsToAccounts(prevAccounts, newTransactions, 'apply')
                );
              }}
            />
          )}

          {isBatchPriceModalOpen && (
            <BatchInvestmentPriceModal
              isOpen={isBatchPriceModalOpen}
              onClose={() => setIsBatchPriceModalOpen(false)}
              investments={investments}
              currentNetWorth={currentNetWorthForValuation}
              onApplyBatchUpdates={handleBatchUpdateInvestmentPrices}
              onNavigateToInvestments={() => {
                setActiveTab('investments');
                scrollWorkspaceToTop();
              }}
            />
          )}
          {isGlobalSearchOpen && (
            <GlobalSearchModal
              isOpen={isGlobalSearchOpen}
              onClose={() => setIsGlobalSearchOpen(false)}
              transactions={transactions}
              accounts={accountsWithIcons}
              coaList={coaList}
              onSelectResult={handleGlobalSearchSelect}
            />
          )}
        </Suspense>

        {/* FIXED 5-ITEM MOBILE BOTTOM NAVIGATION BAR (THUMB ZONE) */}
        <MobileBottomNav
          activeTab={activeTab}
          isDrawerOpen={mobileMenuOpen}
          urgentBillsCount={urgentQuickAddBillsCount}
          onSelectTab={(tabId) => {
            setActiveTab(tabId as typeof activeTab);
            setShowMobileAiTooltip(false);
            setMobileMenuOpen(false);
            scrollWorkspaceToTop();
          }}
          onOpenQuickAdd={() => {
            openTransactionEntry('expense', false);
          }}
          onToggleDrawer={() => setMobileMenuOpen((v) => !v)}
        />

        {/* OFFLINE CAPTURE QUEUE INDICATOR */}
        <OfflineQueueIndicator
          pendingCount={offlinePendingCount}
          onSyncNow={handleFlushOfflineQueue}
        />

        {/* GLOBAL TOAST NOTIFICATIONS */}
        <GlobalToastContainer />

      </div>
    </div>
  );
};

