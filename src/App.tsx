import { syncToPostgres, syncFromPostgres, logoutUserPostgres } from './apiClient';
import { GlobalToastContainer } from './components/layout/GlobalToastContainer';
import { showToast } from './utils/toast';
import {
  clearAuditEvents,
  recordAuditEvent,
  setAuditActiveUser,
} from './utils/auditLogger';
import { formatCurrencyIDR } from './utils/formatters';
import type { ImportedTransactionInput } from './components/modals/BankStatementImportModal';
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
  hydrateOfflineQueueFromIndexedDb,
  loadOfflineTransactionQueue,
} from './utils/offlineQueueEngine';
import { OfflineQueueIndicator } from './components/layout/OfflineQueueIndicator';
import { AppSidebar } from './components/layout/AppSidebar';
import { AppHeaderAndMobileDrawer } from './components/layout/AppHeaderAndMobileDrawer';
import { AppConfirmModals } from './components/layout/AppConfirmModals';
import type { BackupRestorePayload } from './components/modals/BackupDataModal';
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
  resolveCategoryIdByName,
  saveStoredCategories
} from './categoryHierarchy';
import {
  CURRENT_CATEGORY_MIGRATION_VERSION,
  migrateWorkspaceToCategorySingleReference,
} from './utils/categoryMigrationEngine';

const LoginScreen = lazy(() =>
  import('./components/layout/LoginScreen').then((m) => ({ default: m.LoginScreen }))
);
const PostgresHydrationScreen = lazy(() =>
  import('./components/layout/PostgresHydrationScreen').then((m) => ({
    default: m.PostgresHydrationScreen,
  }))
);
import type { AdjustingEntryDraft } from './components/reports/AdjustingEntriesPanel';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { MobileBottomNav } from './components/layout/MobileBottomNav';
import type { TransactionEntryIntent } from './components/transactions/TransactionsTab';

const DashboardTab = lazy(() =>
  import('./components/dashboard/DashboardTab').then((m) => ({ default: m.DashboardTab }))
);
const OnboardingModal = lazy(() =>
  import('./components/modals/OnboardingModal').then((m) => ({ default: m.OnboardingModal }))
);
const BackupDataModal = lazy(() =>
  import('./components/modals/BackupDataModal').then((m) => ({ default: m.BackupDataModal }))
);
const AccountingIntegrityModal = lazy(() =>
  import('./components/modals/AccountingIntegrityModal').then((m) => ({ default: m.AccountingIntegrityModal }))
);
const AccountSecurityModal = lazy(() =>
  import('./components/modals/AccountSecurityModal').then((m) => ({ default: m.AccountSecurityModal }))
);
const AuditLogModal = lazy(() =>
  import('./components/modals/AuditLogModal').then((m) => ({ default: m.AuditLogModal }))
);
const BatchInvestmentPriceModal = lazy(() =>
  import('./components/modals/BatchInvestmentPriceModal').then((m) => ({ default: m.BatchInvestmentPriceModal }))
);
const GlobalSearchModal = lazy(() =>
  import('./components/modals/GlobalSearchModal').then((m) => ({ default: m.GlobalSearchModal }))
);
const QuickTransactionModal = lazy(() =>
  import('./components/modals/QuickTransactionModal').then((m) => ({ default: m.QuickTransactionModal }))
);
import { buildUnifiedDebts } from './utils/unifiedDebts';
import { smartMergeTransactionsOnConflict } from './utils/syncConflictMerge';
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
import { PENDING_INITIAL_SEED_STORAGE_KEY } from './utils/authSessionConstants';

const TransactionsTab = lazy(() =>
  import('./components/transactions/TransactionsTab').then((m) => ({ default: m.TransactionsTab }))
);
const BudgetTab = lazy(() =>
  import('./components/budget/BudgetTab').then((m) => ({ default: m.BudgetTab }))
);
const EmergencyFundTab = lazy(() =>
  import('./components/budget/EmergencyFundTab').then((m) => ({ default: m.EmergencyFundTab }))
);
const DebtTab = lazy(() =>
  import('./components/debt/DebtTab').then((m) => ({ default: m.DebtTab }))
);
const AiAnalysisTab = lazy(() =>
  import('./components/ai/AiAnalysisTab').then((m) => ({ default: m.AiAnalysisTab }))
);
const AccountsTab = lazy(() =>
  import('./components/master/AccountsTab').then((m) => ({ default: m.AccountsTab }))
);
const InvestmentTab = lazy(() =>
  import('./components/investments/InvestmentTab').then((m) => ({ default: m.InvestmentTab }))
);
const ReportsTab = lazy(() =>
  import('./components/reports/ReportsTab').then((m) => ({ default: m.ReportsTab }))
);
const MasterCategoryManager = lazy(() =>
  import('./components/master/MasterCategoryManager').then((m) => ({ default: m.MasterCategoryManager }))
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
import { DEFAULT_INVESTMENT_GOALS } from './components/investments/InvestmentGoalSection';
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
  const [showQuickAddModal, setShowQuickAddModal] = useState(false);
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
  const [categoryMigrationVersion, setCategoryMigrationVersion] = useState<number>(
    CURRENT_CATEGORY_MIGRATION_VERSION
  );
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
      void hydrateOfflineQueueFromIndexedDb(uname).then((items) => {
        setOfflinePendingCount(items.length);
      });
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
        setShowQuickAddModal(true);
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
  const [includeAllHistory, setIncludeAllHistory] = useState<boolean>(false);
  const [pgSyncMeta, setPgSyncMeta] = useState<{
    totalTransactionCount: number;
    loadedTransactionCount: number;
    truncated: boolean;
    windowSinceDate?: string | null;
    hasOlderHistory?: boolean;
  } | null>(null);
  const prefersReducedMotion = useReducedMotion();
  const pendingInitialSeedRef = useRef<'empty' | 'sample' | null>(null);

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
        const recCatId =
          rec.categoryId || resolveCategoryIdByName(rec.category, masterCategories, rec.type);
        const newTx: Transaction = {
          id: `tx-rec-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          date: txDate,
          accountId: rec.accountId,
          type: rec.type,
          category: rec.category,
          ...(recCatId ? { categoryId: recCatId } : {}),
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
            label: uiMode === 'personal' ? 'Transaksi & Mutasi' : 'Jurnal & Transaksi',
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
        items: [
          {
            id: 'master-categories',
            label: 'Master Kategori',
            icon: FolderTree,
          },
        ],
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
    showToast({
      type: 'info',
      title: nextMode === 'personal' ? 'Mode Ringkas (Personal) Aktif' : 'Mode Akuntansi Lanjutan Aktif',
      message:
        nextMode === 'personal'
          ? 'Tampilan fokus pada Kategori saja; pemetaan akuntansi (COA) berjalan otomatis di belakang layar.'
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

  // Sync centralized audit logger active tenant scope
  useEffect(() => {
    const activeUserId = currentUser
      ? currentUser.uid || currentUser.id || `user-${currentUser.username}`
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

  const handleRestoreData = (restoredData: BackupRestorePayload) => {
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

    const rawRestoredCategories = Array.isArray(restoredData.masterCategories)
      ? mergeMissingDefaultCategories(restoredData.masterCategories)
      : masterCategories;
    const migratedRestore = migrateWorkspaceToCategorySingleReference({
      masterCategories: rawRestoredCategories,
      transactions: Array.isArray(restoredData.transactions)
        ? restoredData.transactions
        : transactions,
      budgets: Array.isArray(restoredData.budgets) ? restoredData.budgets : budgets,
      recurringTransactions: Array.isArray(restoredData.recurringTransactions)
        ? restoredData.recurringTransactions
        : recurringTransactions,
      savingsGoals: Array.isArray(restoredData.savingsGoals)
        ? restoredData.savingsGoals
        : savingsGoals,
      categorizationRules: Array.isArray(restoredData.categorizationRules)
        ? restoredData.categorizationRules
        : categorizationRules,
    });

    if (Array.isArray(restoredData.transactions)) {
      setTransactions(migratedRestore.transactions);
    }
    if (Array.isArray(restoredData.accounts)) {
      setAccounts(restoredData.accounts);
    }
    if (Array.isArray(restoredData.budgets)) {
      setBudgets(migratedRestore.budgets);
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
    if (Array.isArray(restoredData.masterCategories) || migratedRestore.report.changed) {
      setMasterCategories(migratedRestore.masterCategories);
      saveStoredCategories(migratedRestore.masterCategories);
    }
    if (Array.isArray(restoredData.recurringTransactions)) {
      setRecurringTransactions(migratedRestore.recurringTransactions);
    }
    if (Array.isArray(restoredData.savingsGoals)) {
      setSavingsGoals(migratedRestore.savingsGoals);
    }
    setCategoryMigrationVersion(migratedRestore.migrationVersion);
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
      setCategorizationRules(migratedRestore.categorizationRules);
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
    const rawTransactions = Array.isArray(pkg.transactions) ? pkg.transactions : [];
    const rawAccounts = Array.isArray(pkg.accounts) ? pkg.accounts : [];
    const rawBudgets = Array.isArray(pkg.budgets) ? pkg.budgets : [];
    const nextDebts = Array.isArray(pkg.debts) ? pkg.debts : [];
    const nextInvestments = Array.isArray(pkg.investments) ? pkg.investments : [];
    const nextFixedAssets = syncKprDebtsToFixedAssets(
      Array.isArray(pkg.fixedAssets) ? pkg.fixedAssets : [],
      nextDebts
    );
    const nextEmergencyConfig = pkg.emergencyConfig || { jobStability: 'medium', dependents: 0, monthlyExpense: 0 };
    const nextEmergencyTxs = Array.isArray(pkg.emergencyTransactions) ? pkg.emergencyTransactions : [];
    const rawRecurring = Array.isArray(pkg.recurringTransactions) ? pkg.recurringTransactions : [];
    const rawSavingsGoals = Array.isArray(pkg.savingsGoals) ? pkg.savingsGoals : [];

    const rawMasterCategories =
      Array.isArray(pkg.masterCategories) && pkg.masterCategories.length > 0
        ? mergeMissingDefaultCategories(pkg.masterCategories)
        : DEFAULT_CATEGORY_HIERARCHY;
    const rawCategorizationRules: CategorizationRule[] = Array.isArray(pkg.categorizationRules)
      ? pkg.categorizationRules
      : categorizationRules;

    // Idempotent Category-First Single Reference migration (backfills categoryId & financialImpact for existing DB data)
    const migration = migrateWorkspaceToCategorySingleReference({
      masterCategories: rawMasterCategories,
      transactions: rawTransactions,
      budgets: rawBudgets,
      recurringTransactions: rawRecurring,
      savingsGoals: rawSavingsGoals,
      categorizationRules: rawCategorizationRules,
    });
    const nextTransactions = migration.transactions;
    const nextBudgets = migration.budgets;
    const nextRecurring = migration.recurringTransactions;
    const nextSavingsGoals = migration.savingsGoals;
    const nextMasterCategories = migration.masterCategories;
    const migratedCategorizationRules = migration.categorizationRules;
    const incomingMigrationVer = Number(pkg.categoryMigrationVersion ?? 0);
    const needsCategoryMigrationSync =
      migration.report.changed || incomingMigrationVer < CURRENT_CATEGORY_MIGRATION_VERSION;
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
    const nextCategorizationRules: CategorizationRule[] = migratedCategorizationRules;
    const nextFxRates: Record<string, number> =
      pkg.fxRates && typeof pkg.fxRates === 'object'
        ? normalizeFxRates(pkg.fxRates)
        : fxRates;
    const nextUiMode: AppUiMode =
      pkg.uiMode === 'personal' || pkg.uiMode === 'advanced' ? pkg.uiMode : uiMode;
    setCategoryMigrationVersion(CURRENT_CATEGORY_MIGRATION_VERSION);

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
      categoryMigrationVersion: CURRENT_CATEGORY_MIGRATION_VERSION,
      _needsCategoryMigrationSync: needsCategoryMigrationSync,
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

    const activeUserId = currentUser.uid || `user-${currentUser.username}`;
    let cancelled = false;

    const loadPgData = async () => {
      setLoadingPg(true);
      setIsPgHydrated(false);
      setPgHydrationError(null);

      try {
        const pgData = await syncFromPostgres(
          activeUserId,
          includeAllHistory ? { includeAll: true } : undefined
        );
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
          const syncErrText =
            typeof pgData?._syncErrorMessage === 'string' && pgData._syncErrorMessage.trim()
              ? pgData._syncErrorMessage
              : '';
          recordAuditEvent({
            domain: 'sync',
            action: 'sync.hydration_failed',
            severity: 'critical',
            summary: syncErrText || 'Gagal memuat data awal dari PostgreSQL.',
          });
          setPgHydrationError(
            syncErrText || 'Gagal terhubung ke database PostgreSQL untuk memuat data keuangan Anda.'
          );
          return;
        }

        syncRevisionRef.current =
          typeof pgData.syncRevision === 'number' ? pgData.syncRevision : null;
        const rawSyncMeta =
          pgData.syncMeta && typeof pgData.syncMeta === 'object'
            ? (pgData.syncMeta as Record<string, unknown>)
            : null;
        setPgSyncMeta(
          rawSyncMeta
            ? {
                totalTransactionCount: Number(rawSyncMeta.totalTransactionCount || 0),
                loadedTransactionCount: Number(rawSyncMeta.loadedTransactionCount || 0),
                truncated: Boolean(rawSyncMeta.truncated),
                windowSinceDate:
                  typeof rawSyncMeta.windowSinceDate === 'string'
                    ? rawSyncMeta.windowSinceDate
                    : null,
                hasOlderHistory: Boolean(rawSyncMeta.hasOlderHistory ?? rawSyncMeta.truncated),
              }
            : null
        );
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

          const { _needsCategoryMigrationSync: _ignoreSeedMig, ...applied } = applySyncPackage(starterPkg);
          const payloadToSave = {
            ...applied,
            userFullName: currentUser.fullName,
            username: currentUser.username,
          };
          lastPgSyncSignatureRef.current = `${activeUserId}:${computeSyncDomainFingerprints(payloadToSave).compactSignature}`;
          const seedRes = await syncToPostgres(
            {
              ...payloadToSave,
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
        const { _needsCategoryMigrationSync, ...appliedSyncData } = applied;
        const hydratedPayload = {
          ...appliedSyncData,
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
        } else if (_needsCategoryMigrationSync) {
          pendingLegacyLocalMigrationRef.current = null;
          if (localMigration.hadLegacyLocalVault) {
            clearLegacyLocalAccountNumberVault(activeUserId);
          }
          // Persist one-time idempotent categoryId & financialImpact backfill to PostgreSQL
          lastPgSyncSignatureRef.current = '';
        } else {
          pendingLegacyLocalMigrationRef.current = null;
          if (localMigration.hadLegacyLocalVault) {
            // DB already holds authoritative encrypted numbers; clear stale local vault
            clearLegacyLocalAccountNumberVault(activeUserId);
          }
          lastPgSyncSignatureRef.current = `${activeUserId}:${computeSyncDomainFingerprints(hydratedPayload).compactSignature}`;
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
      } catch (err: unknown) {
        if (!cancelled) {
          const errMessage = err instanceof Error ? err.message : 'Kesalahan tak terduga saat memuat data PostgreSQL.';
          recordAuditEvent({
            domain: 'sync',
            action: 'sync.hydration_error',
            severity: 'critical',
            summary: errMessage,
          });
          setPgHydrationError(errMessage || 'Terjadi kesalahan saat memuat data dari PostgreSQL.');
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
  }, [currentUser, pgReloadCounter, includeAllHistory]);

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
      categoryMigrationVersion,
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
      categoryMigrationVersion,
      currentUser,
    ]
  );

  usePostgresDebouncedSync({
    currentUser,
    loadingPg,
    isPgHydrated,
    pgHydrationError,
    payload: syncPayloadMemo,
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
    syncWindowSinceDate: pgSyncMeta?.truncated ? (pgSyncMeta.windowSinceDate ?? null) : null,
    debounceMs: 450,
  });

  const handleReloadLatestFromServer = () => {
    setSyncConflict(null);
    setPgReloadCounter((prev) => prev + 1);
  };

  const handleSmartMergeConflict = async () => {
    if (!currentUser || isResolvingConflict) return;
    const activeUserId = currentUser.uid || currentUser.id || `user-${currentUser.username}`;
    setIsResolvingConflict(true);
    try {
      const serverSnapshot = await syncFromPostgres(activeUserId, { includeAll: includeAllHistory });
      if (!serverSnapshot) {
        showToast({
          type: 'error',
          title: 'Gagal Memuat Versi Server',
          message: 'Tidak dapat mengambil data terbaru dari server untuk digabungkan.',
        });
        return;
      }
      const serverTxs = Array.isArray(serverSnapshot.transactions) ? serverSnapshot.transactions : [];
      const serverAccounts = Array.isArray(serverSnapshot.accounts) ? serverSnapshot.accounts : accounts;
      const merged = smartMergeTransactionsOnConflict(transactions, serverTxs, serverAccounts);

      setTransactions(merged.mergedTransactions);
      setAccounts(merged.mergedAccounts);
      if (typeof serverSnapshot.syncRevision === 'number') {
        syncRevisionRef.current = serverSnapshot.syncRevision;
      }
      setSyncConflict(null);
      showToast({
        type: 'success',
        title: 'Data Berhasil Digabungkan',
        message: `${merged.addedFromLocalCount} transaksi lokal baru digabungkan dengan ${merged.keptFromServerCount} transaksi server tanpa kehilangan data.`,
        duration: 5000,
      });
    } catch {
      showToast({
        type: 'error',
        title: 'Gagal Menggabungkan Data',
        message: 'Terjadi kendala saat menggabungkan data. Anda dapat mencoba muat ulang.',
      });
    } finally {
      setIsResolvingConflict(false);
    }
  };

  const handleLoadAllHistory = () => {
    setIncludeAllHistory(true);
    setPgReloadCounter((prev) => prev + 1);
  };

  const handleForceOverwriteServer = async () => {
    if (!currentUser || isResolvingConflict) return;
    const activeUserId = currentUser.uid || `user-${currentUser.username}`;
    setIsResolvingConflict(true);
    try {
      const res = await syncToPostgres(
        {
          ...syncPayloadMemo,
          ...(pgSyncMeta?.truncated && pgSyncMeta.windowSinceDate
            ? { syncWindowSinceDate: pgSyncMeta.windowSinceDate }
            : {}),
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
    masterCategories,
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

      const importedCatId = resolveCategoryIdByName(row.category, masterCategories, row.type);
      const tx: Transaction = {
        id: txId,
        date: row.date,
        accountId: row.accountId,
        type: row.type,
        category: row.category,
        ...(importedCatId ? { categoryId: importedCatId } : {}),
        description: row.description.trim() || row.category,
        amount: amt,
        ...(linkedEmergencyTxId ? { linkedEmergencyTxId } : {}),
        ...(row.isReimbursable ? { isReimbursable: true } : {}),
        ...(row.reimbursementStatus ? { reimbursementStatus: row.reimbursementStatus } : {}),
        ...(row.reimbursementCounterparty ? { reimbursementCounterparty: row.reimbursementCounterparty } : {}),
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

    const res = applySingleTransactionEdit(currentState, txId, patch, masterCategories);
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

    const transferCatId = resolveCategoryIdByName('Transfer Antar Akun', masterCategories, 'asset');
    const outTx: Transaction = {
      id: outTxId,
      date: dateStr,
      accountId: fromAccountId,
      linkedAccountId: toAccountId,
      type: 'expense',
      category: 'Mutasi Keluar',
      ...(transferCatId ? { categoryId: transferCatId } : {}),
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
      ...(transferCatId ? { categoryId: transferCatId } : {}),
      description: `${description} (Dari ${fromAcc.name})`,
      amount: normalizedTransferAmt,
    };

    const createdTxs: Transaction[] = [outTx, inTx];
    if (normalizedAdminFee > 0) {
      const feeCatId = resolveCategoryIdByName('Biaya Admin', masterCategories, 'expense');
      const feeTx: Transaction = {
        id: `${generateUniqueId('tx')}-fee`,
        date: dateStr,
        accountId: fromAccountId,
        type: 'expense',
        category: 'Biaya Admin',
        ...(feeCatId ? { categoryId: feeCatId } : {}),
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
    const recCatId =
      recData.categoryId ||
      resolveCategoryIdByName(recData.category, masterCategories, recData.type);
    const newRec: RecurringTransaction = {
      ...recData,
      ...(recCatId ? { categoryId: recCatId } : {}),
      id: generateUniqueId('rec'),
    };
    setRecurringTransactions((prev) => [...prev, newRec]);
  };

  const handleUpdateRecurringTransaction = (updatedRec: RecurringTransaction) => {
    const recCatId =
      updatedRec.categoryId ||
      resolveCategoryIdByName(updatedRec.category, masterCategories, updatedRec.type);
    const enriched = recCatId ? { ...updatedRec, categoryId: recCatId } : updatedRec;
    setRecurringTransactions((prev) =>
      prev.map((r) => (r.id === updatedRec.id ? enriched : r))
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

    const recPayCatId =
      target.categoryId ||
      resolveCategoryIdByName(target.category, masterCategories, target.type);
    const newTx: Transaction = {
      id: generateUniqueId('tx-rec'),
      date: dateStr,
      accountId: effectiveAccountId,
      type: target.type,
      category: target.category,
      ...(recPayCatId ? { categoryId: recPayCatId } : {}),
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
          const nextCatId = resolveCategoryIdByName(newCat, masterCategories, tx.type);
          return { ...tx, category: newCat, ...(nextCatId ? { categoryId: nextCatId } : {}) };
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
    const res = applyCategorizationRulesToTransactions(transactions, categorizationRules, {
      masterCategories,
    });
    if (res.updatedCount > 0) {
      setTransactions(res.transactions);
    }
    return res.updatedCount;
  };

  const handleBulkEditTransactions = (
    selectedIds: string[],
    patch: BulkEditTransactionPatch
  ): number => {
    const res = applyBulkEditToTransactions(
      transactions,
      selectedIds,
      patch,
      new Date().toISOString(),
      masterCategories
    );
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
    const built = buildReimbursementSettlement(
      sourceTx,
      receivingAccountId,
      toLocalYYYYMMDD(),
      masterCategories
    );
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
        message: `Penggantian ${formatCurrencyIDR(Math.abs(sourceTx.amount))} masuk ke dompet (Piutang Talangan Lunas).`,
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
            title: 'Koneksi Kembali: Antrean Disinkronkan',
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
    masterCategories,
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
    masterCategories,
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
    masterCategories,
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
    masterCategories,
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
    const resolvedCatId = resolveCategoryIdByName(category, masterCategories, 'expense');
    setBudgets((prev) => {
      const exists = prev.some(
        (b) =>
          (resolvedCatId && b.categoryId && b.categoryId === resolvedCatId) ||
          b.category.toLowerCase() === category.toLowerCase()
      );
      if (exists) {
        return prev.map((b) =>
          (resolvedCatId && b.categoryId && b.categoryId === resolvedCatId) ||
          b.category.toLowerCase() === category.toLowerCase()
            ? { ...b, limit: recommendedLimit, ...(resolvedCatId ? { categoryId: resolvedCatId } : {}) }
            : b
        );
      } else {
        return [
          ...prev,
          { category, ...(resolvedCatId ? { categoryId: resolvedCatId } : {}), type: 'expense', limit: recommendedLimit },
        ];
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
          const sugCatId = resolveCategoryIdByName(cleanCat, masterCategories, 'expense');
          indexByLower.set(lower, next.length);
          next.push({
            category: cleanCat,
            ...(sugCatId ? { categoryId: sugCatId } : {}),
            type: 'expense',
            limit: cleanLimit,
          });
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
      const goalCatId = resolveCategoryIdByName(cleanCat, masterCategories, params.budgetType);
      return [
        ...prev,
        {
          category: cleanCat,
          ...(goalCatId ? { categoryId: goalCatId } : {}),
          type: params.budgetType,
          limit: cleanLimit,
        },
      ];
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
        const nextTargetId = resolveCategoryIdByName(cleanTarget, masterCategories, t.type);
        return {
          ...t,
          category: cleanTarget,
          ...(nextTargetId ? { categoryId: nextTargetId } : {}),
          categoryHistory: nextHistory,
        };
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
      const targetBudgetCatId = resolveCategoryIdByName(cleanTarget, masterCategories, inferredType);
      const hasTarget = remaining.some((b) => String(b.category || '').trim().toLowerCase() === targetLower);

      if (hasTarget) {
        return remaining.map((b) =>
          String(b.category || '').trim().toLowerCase() === targetLower
            ? {
                ...b,
                limit: (Number(b.limit) || 0) + extraLimit,
                ...(targetBudgetCatId ? { categoryId: targetBudgetCatId } : {}),
              }
            : b
        );
      }

      if (extraLimit > 0) {
        return [
          ...remaining,
          {
            category: cleanTarget,
            ...(targetBudgetCatId ? { categoryId: targetBudgetCatId } : {}),
            type: inferredType,
            limit: extraLimit,
          },
        ];
      }

      return remaining;
    });

    setRecurringTransactions((prev) =>
      prev.map((r) => {
        if (!sourceLowerSet.has(String(r.category || '').trim().toLowerCase())) return r;
        const nextCatId = resolveCategoryIdByName(cleanTarget, masterCategories, r.type);
        return {
          ...r,
          category: cleanTarget,
          ...(nextCatId ? { categoryId: nextCatId } : {}),
        };
      })
    );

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
        const nextCatId = resolveCategoryIdByName(cleanTarget, masterCategories, t.type);
        return {
          ...t,
          category: cleanTarget,
          ...(nextCatId ? { categoryId: nextCatId } : {}),
          categoryHistory: nextHistory,
        };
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
        const nextCatId = resolveCategoryIdByName(nextTarget, masterCategories, t.type);
        return {
          ...t,
          category: nextTarget,
          ...(nextCatId ? { categoryId: nextCatId } : {}),
          categoryHistory: nextHistory,
        };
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
        const activeUserId = currentUser.uid || currentUser.id || `user-${currentUser.username}`;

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
    const activeUserId = user.uid || user.id || `user-${user.username}`;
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
      ? currentUser.uid || currentUser.id || `user-${currentUser.username}`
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
    return (
      <Suspense fallback={<div className="min-h-dvh bg-slate-50" />}>
        <LoginScreen onLoginSuccess={handleLoginSuccess} />
      </Suspense>
    );
  }

  if (!isPgHydrated) {
    return (
      <Suspense
        fallback={
          <div className="min-h-dvh bg-slate-950 text-slate-200 flex items-center justify-center text-sm font-medium">
            Menyiapkan sinkronisasi data...
          </div>
        }
      >
        <PostgresHydrationScreen
          currentUser={currentUser}
          pgHydrationError={pgHydrationError}
          pgReloadCounter={pgReloadCounter}
          onRetryHydration={() => setPgReloadCounter((c) => c + 1)}
          onLogout={executeLogout}
          accounts={accounts}
          transactions={transactions}
          budgets={budgets}
          debts={debts}
          investments={investments}
          fixedAssets={fixedAssets}
          emergencyTransactions={emergencyTransactions}
          savingsGoals={savingsGoals}
          totalEmergencyBalance={totalEmergencyBalance}
          formatCurrencyIDR={formatCurrencyIDR}
        />
      </Suspense>
    );
  }

  const totalSyncedIssues =
    coaScanResult.totalLedgerAnomalies +
    coaScanResult.totalDuplicates +
    glAccountMismatchCount;

  return (
    <div className="min-h-dvh lg:h-dvh lg:overflow-hidden bg-slate-50 grid grid-cols-1 lg:grid-cols-[minmax(240px,260px)_minmax(0,1fr)] font-sans text-slate-900">
      <AppSidebar
        navGroups={NAV_GROUPS}
        openNavGroups={openNavGroups}
        toggleNavGroup={toggleNavGroup}
        activeTab={activeTab}
        onSelectTab={(tabId) => {
          setActiveTab(tabId);
          scrollWorkspaceToTop();
        }}
        uiMode={uiMode}
        uiModeShortLabel={uiModeCopy.modeShortLabel}
        onChangeUiMode={handleChangeUiMode}
        anomalyDetectionResult={anomalyDetectionResult}
        aiNavTooltipPos={aiNavTooltipPos}
        setAiNavTooltipPos={setAiNavTooltipPos}
        totalSyncedIssues={totalSyncedIssues}
        glAccountMismatchCount={glAccountMismatchCount}
        currentUser={currentUser}
        onOpenIntegrityModal={() => setShowIntegrityModal(true)}
        onOpenAuditLogModal={() => setShowAuditLogModal(true)}
        onOpenSecurityModal={() => setShowSecurityModal(true)}
        onOpenBackupModal={() => setShowBackupModal(true)}
        onOpenOnboarding={() => setShowOnboarding(true)}
        onLogout={handleLogout}
      />

      <div className="grid grid-rows-[auto_minmax(0,1fr)_auto] min-h-dvh lg:min-h-0 lg:h-full min-w-0 w-full">
        <AppHeaderAndMobileDrawer
          activeTab={activeTab}
          uiMode={uiMode}
          uiModeFullLabel={uiModeCopy.modeFullLabel}
          onChangeUiMode={handleChangeUiMode}
          activeWorkspaceRole={activeWorkspaceRole}
          canWriteTransaction={canPerform('write_transaction')}
          totalLiquidCashFormatted={formatCurrencyIDR(calculateTotalLiquidCash(accounts))}
          mobileMenuOpen={mobileMenuOpen}
          setMobileMenuOpen={setMobileMenuOpen}
          mobileMenuTriggerRef={mobileMenuTriggerRef}
          navGroups={NAV_GROUPS}
          onSelectTab={(tabId) => {
            setActiveTab(tabId);
            scrollWorkspaceToTop();
          }}
          anomalyDetectionResult={anomalyDetectionResult}
          showMobileAiTooltip={showMobileAiTooltip}
          setShowMobileAiTooltip={setShowMobileAiTooltip}
          totalSyncedIssues={totalSyncedIssues}
          currentUser={currentUser}
          onOpenQuickAdd={() => setShowQuickAddModal(true)}
          onOpenGlobalSearch={() => setIsGlobalSearchOpen(true)}
          onOpenIntegrityModal={() => setShowIntegrityModal(true)}
          onOpenAuditLogModal={() => setShowAuditLogModal(true)}
          onOpenSecurityModal={() => setShowSecurityModal(true)}
          onOpenBackupModal={() => setShowBackupModal(true)}
          onOpenOnboarding={() => setShowOnboarding(true)}
          onLogout={handleLogout}
        />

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
                      Konflik Revisi Data Terdeteksi: Sinkronisasi Otomatis Dijeda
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
                    onClick={handleSmartMergeConflict}
                    className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Gabungkan Data (Smart Merge)
                  </button>
                  <button
                    type="button"
                    disabled={isResolvingConflict}
                    onClick={handleReloadLatestFromServer}
                    className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Muat Ulang Data Terbaru
                  </button>
                  <button
                    type="button"
                    disabled={isResolvingConflict}
                    onClick={handleForceOverwriteServer}
                    className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border border-amber-400 bg-white hover:bg-amber-100 text-amber-950 text-xs font-bold transition cursor-pointer disabled:opacity-60"
                  >
                    {isResolvingConflict ? 'Menyimpan...' : 'Timpa Server dengan Data Layar Ini'}
                  </button>
                </div>
              </div>
            )}
            {pgSyncMeta?.truncated && (
              <div
                role="status"
                className="mb-4 rounded-xl border border-blue-200 bg-blue-50/90 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs text-blue-950"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Database className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>
                    Menampilkan <strong className="font-bold tabular-nums">{pgSyncMeta.loadedTransactionCount.toLocaleString('id-ID')}</strong> dari{' '}
                    <strong className="font-bold tabular-nums">{pgSyncMeta.totalTransactionCount.toLocaleString('id-ID')}</strong> transaksi terbaru
                    {pgSyncMeta.windowSinceDate ? ` (sejak ${pgSyncMeta.windowSinceDate})` : ''} agar aplikasi tetap ringan. Riwayat lama tetap aman di database.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleLoadAllHistory}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition cursor-pointer shrink-0 self-start sm:self-auto"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Muat Semua Riwayat
                </button>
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
                  <ErrorBoundary
                    key={`tab-boundary-${activeTab}`}
                    fallbackTitle={
                      activeTab === 'dashboard'
                        ? 'Ringkasan Dashboard Keuangan'
                        : activeTab === 'transactions'
                        ? 'Buku Kas & Transaksi'
                        : activeTab === 'accounts'
                        ? 'Daftar Dompet & Rekening'
                        : activeTab === 'budget'
                        ? 'Perencanaan Anggaran'
                        : activeTab === 'emergency-fund'
                        ? 'Dana Darurat'
                        : activeTab === 'debts'
                        ? 'Utang, Cicilan & KPR'
                        : activeTab === 'investments'
                        ? 'Investasi & Aset Tetap'
                        : activeTab === 'master-categories'
                        ? 'Master Data Kategori & COA'
                        : activeTab === 'reports'
                        ? 'Laporan Keuangan & Audit'
                        : 'Analisis AI Keuangan'
                    }
                  >
                  {activeTab === 'dashboard' && (
                  <DashboardTab
                    transactions={transactions}
                    accounts={accountsWithIcons}
                    budgets={budgets}
                    debts={debts}
                    recurringTransactions={recurringTransactions}
                    onRunRecurringNow={handleManualRunRecurringTransaction}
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
                    onOpenQuickAdd={
                      canPerform('write_transaction') ? () => setShowQuickAddModal(true) : undefined
                    }
                    onChangeUiMode={handleChangeUiMode}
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
                    journalLines={[]}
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
                        prev.map((t) => {
                          if (t.id !== txId) return t;
                          const nextCatId = resolveCategoryIdByName(
                            newCategory,
                            masterCategories,
                            t.type
                          );
                          return {
                            ...t,
                            category: newCategory,
                            ...(nextCatId ? { categoryId: nextCatId } : {}),
                          };
                        })
                      );
                    }}
                    onBulkMoveTransactions={(sourceCategories, targetCategory) => {
                      const sourceSet = new Set(sourceCategories.map((c) => c.trim().toLowerCase()));
                      setTransactions((prev) =>
                        prev.map((t) => {
                          if (!sourceSet.has((t.category || '').trim().toLowerCase())) return t;
                          const nextCatId = resolveCategoryIdByName(
                            targetCategory,
                            masterCategories,
                            t.type
                          );
                          return {
                            ...t,
                            category: targetCategory,
                            ...(nextCatId ? { categoryId: nextCatId } : {}),
                          };
                        })
                      );
                      setBudgets((prev) =>
                        prev.map((b) => {
                          if (!sourceSet.has((b.category || '').trim().toLowerCase())) return b;
                          const nextCatId = resolveCategoryIdByName(
                            targetCategory,
                            masterCategories,
                            b.type
                          );
                          return {
                            ...b,
                            category: targetCategory,
                            ...(nextCatId ? { categoryId: nextCatId } : {}),
                          };
                        })
                      );
                      setRecurringTransactions((prev) =>
                        prev.map((r) => {
                          if (!sourceSet.has((r.category || '').trim().toLowerCase())) return r;
                          const nextCatId = resolveCategoryIdByName(
                            targetCategory,
                            masterCategories,
                            r.type
                          );
                          return {
                            ...r,
                            category: targetCategory,
                            ...(nextCatId ? { categoryId: nextCatId } : {}),
                          };
                        })
                      );
                    }}
                  />
                )}

                {activeTab === 'reports' && (
                  <ReportsTab
                    transactions={transactions}
                    accounts={accountsWithIcons}
                    journalLines={[]}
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
                    pgSyncMeta={
                      pgSyncMeta
                        ? {
                            truncated: pgSyncMeta.truncated,
                            totalTransactionsOnServer: pgSyncMeta.totalTransactionCount,
                            loadedTransactions: pgSyncMeta.loadedTransactionCount,
                          }
                        : undefined
                    }
                    onLoadAllHistory={handleLoadAllHistory}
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
                    onChangeUiMode={handleChangeUiMode}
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
                  </ErrorBoundary>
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

        <AppConfirmModals
          currentUser={currentUser}
          showLogoutModal={showLogoutModal}
          onCancelLogout={() => setShowLogoutModal(false)}
          onConfirmLogout={executeLogout}
          showResetDataModal={showResetDataModal}
          resetConfirmText={resetConfirmText}
          setResetConfirmText={setResetConfirmText}
          isResettingData={isResettingData}
          onCancelResetData={() => {
            setShowResetDataModal(false);
            setResetConfirmText('');
          }}
          onConfirmResetData={executeResetData}
        />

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
                  ? currentUser.uid || currentUser.id || `user-${currentUser.username}`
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
                journalEntries: [],
                journalLines: [],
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
          {showQuickAddModal && canPerform('write_transaction') && (
            <QuickTransactionModal
              isOpen={showQuickAddModal}
              onClose={() => setShowQuickAddModal(false)}
              accounts={accountsWithIcons}
              masterCategories={masterCategories}
              recentTransactions={transactions}
              onAddTransaction={handleAddTransaction}
              onTransferFunds={handleTransferFunds}
              onOpenFullForm={() => openTransactionEntry('expense', true)}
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
            if (canPerform('write_transaction')) {
              setShowQuickAddModal(true);
            } else {
              openTransactionEntry('expense', false);
            }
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

