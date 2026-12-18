import { syncToPostgres, syncFromPostgres, logoutUserPostgres } from './apiClient';
import { GlobalToastContainer } from './components/GlobalToastContainer';
import { showToast } from './utils/toast';
import {
  clearAuditEvents,
  recordAuditEvent,
  setAuditActiveUser,
} from './utils/auditLogger';
import { formatCurrencyIDR } from './utils/formatters';
import { ImportedTransactionInput } from './components/BankStatementImportModal';
import { ResolvedStatementFormat } from './utils/statementImporter';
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
  getAccountCreditBill,
  getLiquidAccounts,
  getTransactionAccountDelta,
  isCreditAccount,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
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
  DayBookEntry,
  TdsBookingRecord,
  PartyLedgerReconciliationRecord,
  PettyCashEntryRecord,
} from './types';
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
  Search
} from 'lucide-react';

const generateUniqueId = (prefix: string): string => {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}-${crypto.randomUUID()}`;
    }
  } catch { }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export default function App() {
  const { theme, toggleTheme } = useTheme();
  const mainScrollRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const [transactionEntryIntent, setTransactionEntryIntent] = useState<TransactionEntryIntent | null>(null);
  const [pendingTransactionSearch, setPendingTransactionSearch] = useState<string | null>(null);
  const [isGlobalSearchOpen, setIsGlobalSearchOpen] = useState(false);
  const [isBatchPriceModalOpen, setIsBatchPriceModalOpen] = useState(false);
  const [netWorthSnapshots, setNetWorthSnapshots] = useState<NetWorthSnapshot[]>([]);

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
  const [dayBookEntries, setDayBookEntries] = useState<DayBookEntry[]>([]);
  const [tdsBookingPayments, setTdsBookingPayments] = useState<TdsBookingRecord[]>([]);
  const [partyReconciliations, setPartyReconciliations] = useState<PartyLedgerReconciliationRecord[]>([]);
  const [pettyCashEntries, setPettyCashEntries] = useState<PettyCashEntryRecord[]>([]);
  const [categorizationRules, setCategorizationRules] = useState<CategorizationRule[]>(
    DEFAULT_STARTER_CATEGORIZATION_RULES
  );
  const [fxRates, setFxRates] = useState<Record<string, number>>(DEFAULT_FX_RATES_TO_IDR);
  const [offlinePendingCount, setOfflinePendingCount] = useState<number>(0);

  // Hydrate user-scoped categorization rules, FX rates, and offline queue from localStorage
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
      setOfflinePendingCount(loadOfflineTransactionQueue(uname).length);
    } catch {
      // Ignore localStorage parse errors safely
    }
  }, [currentUser?.username]);

  const journalLedger = useMemo(
    () => buildJournalLedger(transactions, accounts, coaList, debts, masterCategories, investments),
    [transactions, accounts, coaList, debts, masterCategories, investments]
  );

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

  // Hydrate per-user Net Worth Valuation Snapshots
  useEffect(() => {
    setNetWorthSnapshots(loadNetWorthSnapshots(currentUser?.username));
  }, [currentUser?.username]);

  const computeCurrentWealthSnapshotValues = (overrideInvestments?: InvestmentAsset[]) => {
    const todayStr = toLocalYYYYMMDD();
    const effInvestments = overrideInvestments ?? investments;
    const liquidCash = calculateTotalLiquidCash(accounts);
    const emergencyFundValue = calculateTotalEmergencyFund(emergencyTransactions);
    const syncedFixed = syncKprDebtsToFixedAssets(fixedAssets, debts, todayStr);
    const combinedPortfolio = calculateCombinedPortfolioWealth(
      effInvestments,
      syncedFixed,
      debts,
      todayStr
    );
    const investmentValue = combinedPortfolio.totalInvestmentValue;
    const fixedAssetValue = combinedPortfolio.totalFixedAssetBookValue;
    const totalAssets = liquidCash + emergencyFundValue + investmentValue + fixedAssetValue;
    const totalDebtsVal = calculateTotalDebts(accounts, debts);
    const netWorth = totalAssets - totalDebtsVal;
    return {
      date: todayStr,
      liquidCash,
      emergencyFundValue,
      investmentValue,
      fixedAssetValue,
      totalAssets,
      totalDebts: totalDebtsVal,
      netWorth,
    };
  };

  const currentNetWorthForValuation = useMemo(() => {
    return computeCurrentWealthSnapshotValues().netWorth;
  }, [accounts, emergencyTransactions, fixedAssets, debts, investments]);

  const handleCaptureNetWorthSnapshot = (options?: {
    source?: 'manual' | 'batch_price_update';
    date?: string;
    note?: string;
    overrideInvestments?: InvestmentAsset[];
    silent?: boolean;
  }) => {
    const metrics = computeCurrentWealthSnapshotValues(options?.overrideInvestments);
    const snapDate = options?.date || metrics.date;
    setNetWorthSnapshots((prev) => {
      const next = recordNetWorthSnapshot(prev, {
        date: snapDate,
        netWorth: metrics.netWorth,
        totalAssets: metrics.totalAssets,
        totalDebts: metrics.totalDebts,
        liquidCash: metrics.liquidCash,
        investmentValue: metrics.investmentValue,
        fixedAssetValue: metrics.fixedAssetValue,
        emergencyFundValue: metrics.emergencyFundValue,
        source: options?.source || 'manual',
        note: options?.note,
      });
      saveNetWorthSnapshots(currentUser?.username, next);
      return next;
    });
    if (!options?.silent) {
      showToast({
        type: 'success',
        title: 'Snapshot Kekayaan Bersih Tercatat',
        message: `Valuasi tanggal ${snapDate}: ${formatCurrencyIDR(metrics.netWorth)}.`,
        duration: 3400,
      });
    }
  };

  const handleDeleteNetWorthSnapshot = (id: string) => {
    setNetWorthSnapshots((prev) => {
      const next = deleteNetWorthSnapshot(prev, id);
      saveNetWorthSnapshots(currentUser?.username, next);
      return next;
    });
    showToast({
      type: 'info',
      title: 'Snapshot Dihapus',
      message: 'Titik snapshot valuasi berhasil dihapus dari riwayat.',
      duration: 2400,
    });
  };

  const handleBatchUpdateInvestmentPrices = (
    updates: BatchPriceUpdateInput[],
    options: { date: string; note: string; recordNetWorthSnapshot: boolean }
  ) => {
    const result = applyBatchInvestmentPriceUpdates(investments, updates, {
      date: options.date,
      note: options.note,
    });
    if (result.updatedCount === 0) return;

    setInvestments(result.updatedInvestments);

    if (options.recordNetWorthSnapshot) {
      handleCaptureNetWorthSnapshot({
        source: 'batch_price_update',
        date: options.date,
        note: options.note || `Update harga ${result.updatedCount} aset`,
        overrideInvestments: result.updatedInvestments,
        silent: true,
      });
    }

    const deltaSign = result.totalDeltaValue >= 0 ? '+' : '';
    showToast({
      type: 'success',
      title: `${result.updatedCount} Harga Aset Diperbarui`,
      message: `Perubahan valuasi portofolio: ${deltaSign}${formatCurrencyIDR(result.totalDeltaValue)}${options.recordNetWorthSnapshot ? ' · Snapshot kekayaan bersih tersimpan.' : '.'}`,
      duration: 4200,
    });
  };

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

  // Savings goals
  const [savingsGoals, setSavingsGoals] = useState<SavingsGoal[]>([]);

  const handleAddSavingsGoal = (newGoal: Omit<SavingsGoal, 'id'>) => {
    const goal: SavingsGoal = {
      ...newGoal,
      id: `goal-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    };
    setSavingsGoals((prev) => [goal, ...prev]);
  };

  const handleUpdateSavingsGoal = (id: string, updated: Partial<SavingsGoal>) => {
    setSavingsGoals((prev) =>
      prev.map((g) => (g.id === id ? { ...g, ...updated } : g))
    );
  };

  const handleDeleteSavingsGoal = (id: string) => {
    setSavingsGoals((prev) => prev.filter((g) => g.id !== id));
  };

  const handleDepositSavingsGoal = (id: string, amount: number) => {
    setSavingsGoals((prev) =>
      prev.map((g) =>
        g.id === id ? { ...g, currentAmount: g.currentAmount + amount } : g
      )
    );
  };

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

  // Streamlined 4-Group Navigation (full accounting & personal capabilities, zero clutter)
  const NAV_GROUPS = [
    {
      groupName: 'Utama & Harian',
      items: [
        { id: 'dashboard', label: 'Dashboard Utama', icon: LayoutDashboard },
        { id: 'transactions', label: 'Jurnal & Transaksi', icon: ArrowRightLeft },
        { id: 'accounts', label: 'Dompet & Rekening', icon: Coins },
      ],
    },
    {
      groupName: 'Anggaran & Kekayaan',
      items: [
        { id: 'budget', label: 'Anggaran Bulanan', icon: Settings },
        { id: 'emergency-fund', label: 'Dana Darurat', icon: PiggyBank },
        { id: 'investments', label: 'Investasi & Portofolio', icon: TrendingUp },
        { id: 'debts', label: 'Utang & Cicilan KPR', icon: CreditCard },
      ],
    },
    {
      groupName: 'Laporan & Analisis',
      items: [
        { id: 'reports', label: 'Laporan & Pembukuan', icon: BookOpen },
        { id: 'ai-analysis', label: 'Analisis Pengeluaran', icon: Activity, isAi: true },
      ],
    },
    {
      groupName: 'Pengaturan & Audit',
      items: [
        { id: 'master-categories', label: 'Master Kategori & COA', icon: FolderTree },
      ],
    },
  ];

  const [activeTab, setActiveTab] = useState<string>('dashboard');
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
    if (Array.isArray(restoredData.dayBookEntries)) {
      setDayBookEntries(restoredData.dayBookEntries);
    }
    if (Array.isArray(restoredData.tdsBookingPayments)) {
      setTdsBookingPayments(restoredData.tdsBookingPayments);
    }
    if (Array.isArray(restoredData.partyReconciliations)) {
      setPartyReconciliations(restoredData.partyReconciliations);
    }
    if (Array.isArray(restoredData.pettyCashEntries)) {
      setPettyCashEntries(restoredData.pettyCashEntries);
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
    const nextJournalLedger = buildJournalLedger(
      nextTransactions,
      nextAccounts,
      nextCoaList,
      nextDebts,
      nextMasterCategories,
      nextInvestments
    );
    const nextChangeLogs = Array.isArray(pkg.masterChangeLogs) ? pkg.masterChangeLogs : [];
    const nextInvestmentGoals = Array.isArray(pkg.investmentGoals) ? pkg.investmentGoals : [];
    const nextMonthlyClosings = Array.isArray(pkg.monthlyClosings) ? pkg.monthlyClosings : [];
    const nextSourceDocuments = Array.isArray(pkg.sourceDocuments) ? pkg.sourceDocuments : [];
    const nextAuditPreparationItems = Array.isArray(pkg.auditPreparationItems) ? pkg.auditPreparationItems : [];
    const nextDayBookEntries = Array.isArray(pkg.dayBookEntries) ? pkg.dayBookEntries : [];
    const nextTdsBookingPayments = Array.isArray(pkg.tdsBookingPayments) ? pkg.tdsBookingPayments : [];
    const nextPartyReconciliations = Array.isArray(pkg.partyReconciliations) ? pkg.partyReconciliations : [];
    const nextPettyCashEntries = Array.isArray(pkg.pettyCashEntries) ? pkg.pettyCashEntries : [];
    const nextCategorizationRules = Array.isArray((pkg as any).categorizationRules)
      ? (pkg as any).categorizationRules
      : null;
    const nextFxRates =
      (pkg as any).fxRates && typeof (pkg as any).fxRates === 'object'
        ? normalizeFxRates((pkg as any).fxRates)
        : null;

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
    setDayBookEntries(nextDayBookEntries);
    setTdsBookingPayments(nextTdsBookingPayments);
    setPartyReconciliations(nextPartyReconciliations);
    setPettyCashEntries(nextPettyCashEntries);
    if (nextCategorizationRules) setCategorizationRules(nextCategorizationRules);
    if (nextFxRates) setFxRates(nextFxRates);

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
      dayBookEntries: nextDayBookEntries,
      tdsBookingPayments: nextTdsBookingPayments,
      partyReconciliations: nextPartyReconciliations,
      pettyCashEntries: nextPettyCashEntries,
      journalEntries: nextJournalLedger.entries,
      journalLines: nextJournalLedger.lines,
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

        const pendingSeed = pendingInitialSeedRef.current;
        pendingInitialSeedRef.current = null;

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
          lastPgSyncSignatureRef.current = `${activeUserId}:${JSON.stringify(payloadToSave)}`;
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
        const applied = applySyncPackage({
          ...pgData,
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
              ? `${activeUserId}:${JSON.stringify(hydratedPayload)}`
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

  // Debounced upload to PostgreSQL on state change + signature deduplication
  useEffect(() => {
    if (!currentUser || loadingPg || !isPgHydrated || pgHydrationError) return;
    const activeUserId = currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`;
    const timer = setTimeout(() => {
      const payload = {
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
        dayBookEntries,
        tdsBookingPayments,
        partyReconciliations,
        pettyCashEntries,
        categorizationRules,
        fxRates,
        journalEntries: journalLedger.entries,
        journalLines: journalLedger.lines,
        userFullName: currentUser.fullName,
        username: currentUser.username
      };
      const signature = `${activeUserId}:${JSON.stringify(payload)}`;
      if (signature === lastPgSyncSignatureRef.current) return;
      lastPgSyncSignatureRef.current = signature;

      const syncBody = {
        ...payload,
        ...(syncRevisionRef.current !== null ? { expectedRevision: syncRevisionRef.current } : {}),
      };

      syncToPostgres(syncBody, activeUserId).then((res) => {
        if (res?.success) {
          if (typeof res.syncRevision === 'number') {
            syncRevisionRef.current = res.syncRevision;
          }
          if (
            pendingLegacyLocalMigrationRef.current &&
            pendingLegacyLocalMigrationRef.current.userId === activeUserId
          ) {
            const migratedCount = pendingLegacyLocalMigrationRef.current.migratedCount;
            pendingLegacyLocalMigrationRef.current = null;
            clearLegacyLocalAccountNumberVault(activeUserId);
            recordAuditEvent({
              domain: 'account',
              action: 'account.sensitive_numbers_migrated_encrypted_db',
              summary: `${migratedCount} nomor rekening/kartu dari brankas lokal lama berhasil dienkripsi dan dipindahkan ke database server.`,
              metadata: { migratedCount },
            });
            showToast({
              type: 'success',
              title: 'Sinkronisasi Terenkripsi Aktif',
              message: `${migratedCount} nomor rekening/kartu lama berhasil dienkripsi ke database server sehingga kini sinkron di seluruh perangkat Anda.`,
              duration: 5500,
            });
          }
          recordAuditEvent({
            domain: 'sync',
            action: 'sync.saved',
            summary: `Sinkronisasi atomik terenkripsi ke PostgreSQL berhasil (rev #${syncRevisionRef.current ?? '-'}).`,
            metadata: {
              syncRevision: syncRevisionRef.current,
              transactions: transactions.length,
              accounts: accounts.length,
              journalEntries: journalLedger.entries.length,
            },
          });
          return;
        }
        lastPgSyncSignatureRef.current = '';
        if (res?.isUnauthorized) {
          recordAuditEvent({
            domain: 'auth',
            action: 'auth.session_expired_on_sync',
            severity: 'warning',
            summary: 'Sesi kedaluwarsa (401) saat menyimpan ke PostgreSQL.',
          });
          syncRevisionRef.current = null;
          secureStorage.removeItem('fin_current_user');
          setCurrentUser(null);
          showToast({
            type: 'warning',
            title: 'Sesi Login Berakhir',
            message: 'Sesi Anda telah kedaluwarsa. Silakan login kembali untuk melanjutkan.',
            duration: 5000,
          });
        } else if (res?.isConflict) {
          recordAuditEvent({
            domain: 'sync',
            action: 'sync.conflict_409',
            severity: 'warning',
            summary: 'Konflik revisi sinkronisasi (409); memuat ulang versi terbaru dari PostgreSQL.',
            metadata: { expectedRevision: syncRevisionRef.current },
          });
          setPgReloadCounter((prev) => prev + 1);
        } else {
          recordAuditEvent({
            domain: 'sync',
            action: 'sync.save_failed',
            severity: 'critical',
            summary: 'Sinkronisasi ke PostgreSQL gagal diproses.',
          });
        }
      }).catch(() => {
        lastPgSyncSignatureRef.current = '';
        recordAuditEvent({
          domain: 'sync',
          action: 'sync.network_error',
          severity: 'critical',
          summary: 'Kegagalan jaringan saat mengirim pembaruan ke PostgreSQL.',
        });
      });
    }, 450);

    return () => clearTimeout(timer);
  }, [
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
    dayBookEntries,
    tdsBookingPayments,
    partyReconciliations,
    pettyCashEntries,
    categorizationRules,
    fxRates,
    journalLedger,
    currentUser,
    loadingPg,
    isPgHydrated,
    pgHydrationError
  ]);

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

  // Add a standard log transaction
  const handleAddTransaction = (newTx: Omit<Transaction, 'id'> & {
    id?: string;
    linkedDebtId?: string;
    linkedDebtAction?: 'create' | 'pay';
    linkedInvestmentId?: string;
    linkedInvestmentAction?: 'buy' | 'sell';
    linkedFixedAssetId?: string;
    linkedFixedAssetAction?: 'buy';
    unitPrice?: number;
    units?: number;
    unitName?: string;
    newDebtDetails?: {
      name: string;
      interestRate: number;
      minPayment: number;
      purpose: 'productive' | 'consumptive';
      category: string;
      disbursementMode: 'cash' | 'direct_asset' | 'direct_expense';
      disbursementCoaCode?: string;
    };
    newInvestmentDetails?: {
      name: string;
      category: string;
      unitPrice?: number;
      buybackUnitPrice?: number;
      units?: number;
      unitName?: string;
    };
  }): boolean => {
    // Offline capture queue: when browser has no connectivity, save transaction locally and replay once back online
    if (typeof navigator !== 'undefined' && !navigator.onLine && currentUser?.username) {
      enqueueOfflineTransaction(currentUser.username, newTx);
      setOfflinePendingCount(loadOfflineTransactionQueue(currentUser.username).length);
      showToast({
        type: 'info',
        title: 'Disimpan di Antrean Offline',
        message: `"${newTx.description || newTx.category}" tersimpan secara lokal dan otomatis disinkronkan saat koneksi kembali.`,
        duration: 4500,
      });
      return true;
    }

    // Period Lock Guard: block creating entries inside a closed & locked monthly period
    const lockedPeriod = findLockedClosingForDate(newTx.date, monthlyClosings);
    if (lockedPeriod) {
      recordAuditEvent({
        domain: 'closing_audit',
        action: 'period_lock.blocked_create',
        severity: 'warning',
        summary: `Penambahan transaksi ${newTx.date} diblokir oleh periode terkunci ${lockedPeriod.closingNumber}.`,
        metadata: { date: newTx.date, closingNumber: lockedPeriod.closingNumber },
      });
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Transaksi bertanggal ${newTx.date} tidak dapat ditambahkan karena periode ${lockedPeriod.periodKey} sudah ditutup (Done). Buka kembali periode di Laporan -> Tutup Buku & Paket Audit bila diperlukan.`,
        duration: 6000,
      });
      return false;
    }

    // Normalisasi Math.abs sejak gerbang masuk agar validasi & delta saldo selalu konsisten
    const normalizedAmount = normalizeAbsAmount(newTx.amount);

    // Protection & validation for unified Debt / KPR installment payment or payoff
    let payTargetLabel = '';
    let isFullDebtPayoff = false;
    let resolvedDebtAccounting: ReturnType<typeof resolveDebtInstallmentAccounting> | null = null;
    if (newTx.linkedDebtAction === 'pay') {
      if (!newTx.linkedDebtId) {
        showToast({
          type: 'warning',
          title: 'Pilih Target Hutang / KPR',
          message: 'Silakan pilih hutang atau cicilan KPR yang ingin dibayar terlebih dahulu.',
          duration: 4500,
        });
        return false;
      }

      if (normalizedAmount <= 0) {
        showToast({
          type: 'warning',
          title: 'Nominal Tidak Valid',
          message: 'Masukkan nominal pembayaran cicilan yang lebih besar dari Rp 0.',
          duration: 4500,
        });
        return false;
      }

      const paymentSource = accounts.find((a) => a.id === newTx.accountId);
      if (!paymentSource) {
        showToast({
          type: 'error',
          title: 'Akun Sumber Tidak Valid',
          message: 'Silakan pilih rekening sumber dana yang valid untuk membayar cicilan.',
          duration: 5000,
        });
        return false;
      }

      if (paymentSource.currentBalance < normalizedAmount) {
        showToast({
          type: 'error',
          title: 'Dana Tidak Mencukupi',
          message: `Saldo ${paymentSource.name} (${formatCurrencyIDR(paymentSource.currentBalance)}) tidak cukup untuk membayar cicilan sebesar ${formatCurrencyIDR(normalizedAmount)}.`,
          duration: 6000,
        });
        return false;
      }

      if (newTx.linkedDebtId.startsWith('acc-debt-')) {
        const targetAccId = newTx.linkedDebtId.replace('acc-debt-', '');
        if (targetAccId === paymentSource.id) {
          showToast({
            type: 'warning',
            title: 'Rekening Pembayar Sama',
            message: 'Pilih rekening kas/bank lain sebagai sumber dana pembayaran tagihan ini.',
            duration: 5000,
          });
          return false;
        }
        const targetDebtAcc = accounts.find((a) => a.id === targetAccId);
        if (!targetDebtAcc) {
          showToast({
            type: 'error',
            title: 'Tagihan Tidak Ditemukan',
            message: 'Data tagihan kartu kredit/paylater tidak ditemukan.',
            duration: 5000,
          });
          return false;
        }
        const currentDebtBal = getAccountCreditBill(targetDebtAcc);
        if (normalizedAmount > currentDebtBal) {
          showToast({
            type: 'warning',
            title: 'Nominal Melebihi Sisa Tagihan',
            message: `Nominal bayar (${formatCurrencyIDR(normalizedAmount)}) melebihi sisa tagihan "${targetDebtAcc.name}" (${formatCurrencyIDR(currentDebtBal)}).`,
            duration: 5000,
          });
          return false;
        }
        payTargetLabel = targetDebtAcc.name;
        isFullDebtPayoff = currentDebtBal - normalizedAmount <= 0;
      } else {
        const matchedDebt = debts.find((d) => d.id === newTx.linkedDebtId);
        if (!matchedDebt) {
          showToast({
            type: 'error',
            title: 'Hutang Tidak Ditemukan',
            message: 'Data hutang atau KPR yang dipilih tidak tersedia atau sudah dihapus.',
            duration: 5000,
          });
          return false;
        }
        const bankCoa = getAccountCoaMapping(paymentSource, coaList);
        resolvedDebtAccounting = resolveDebtInstallmentAccounting({
          tx: {
            amount: normalizedAmount,
            date: newTx.date,
            coaDebitCode: newTx.coaDebitCode,
            coaCreditCode: newTx.coaCreditCode,
            linkedKprBreakdown: newTx.linkedKprBreakdown,
          },
          debt: matchedDebt,
          baseCoaMapping: kprCoaMapping,
          sourceAccountCoaCode: bankCoa.code,
        });
        const principalPayAmt = resolvedDebtAccounting.principalPayAmount;
        const uncappedPrincipalPay = Math.max(
          0,
          normalizedAmount - resolvedDebtAccounting.interestExpenseAmount
        );
        if (uncappedPrincipalPay > matchedDebt.balance + 0.01 || principalPayAmt > matchedDebt.balance + 0.01) {
          showToast({
            type: 'warning',
            title: 'Pokok Melebihi Sisa Hutang',
            message: `Porsi pokok pembayaran (${formatCurrencyIDR(uncappedPrincipalPay)}) melebihi sisa pokok "${matchedDebt.name}" (${formatCurrencyIDR(matchedDebt.balance)}).`,
            duration: 5000,
          });
          return false;
        }
        payTargetLabel = matchedDebt.name;
        isFullDebtPayoff = matchedDebt.balance - principalPayAmt <= 0;
      }
    }

    const txUnitPrice = newTx.unitPrice || newTx.newInvestmentDetails?.unitPrice;
    const txUnits = newTx.units || newTx.newInvestmentDetails?.units;
    const txUnitName = newTx.unitName || newTx.newInvestmentDetails?.unitName;

    const txId = newTx.id || `tx-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;

    // Pre-generate linked entity IDs so tx carries exact two-way references
    let resolvedDebtId = newTx.linkedDebtId;
    if (newTx.linkedDebtAction === 'create' && newTx.newDebtDetails && !resolvedDebtId) {
      resolvedDebtId = `debt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    }

    let resolvedInvestmentId = newTx.linkedInvestmentId;
    if (newTx.linkedInvestmentAction === 'buy' && newTx.newInvestmentDetails && !resolvedInvestmentId) {
      const nameLower = newTx.newInvestmentDetails.name.toLowerCase().trim();
      const existingInv = investments.find((inv) => inv.name.toLowerCase().trim() === nameLower);
      resolvedInvestmentId = existingInv
        ? existingInv.id
        : `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    }

    const isEmergencyAddition =
      newTx.category === 'Tabungan Darurat' && newTx.type === 'saving';
    const isEmergencyReduction = newTx.category === 'Pencairan Dana Darurat';
    const resolvedEmergencyTxId =
      isEmergencyAddition || isEmergencyReduction
        ? `etx-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`
        : undefined;

    let resolvedCoaDebitCode = resolvedDebtAccounting?.coaDebitCode || newTx.coaDebitCode;
    let resolvedCoaCreditCode = resolvedDebtAccounting?.coaCreditCode || newTx.coaCreditCode;
    if ((!resolvedCoaDebitCode || !resolvedCoaCreditCode) && newTx.linkedDebtAction === 'pay' && resolvedDebtId && !resolvedDebtId.startsWith('acc-debt-')) {
      const targetDebt = debts.find((d) => d.id === resolvedDebtId);
      const isKprDebt = Boolean(targetDebt && (targetDebt.category === 'KPR / Properti' || Boolean(targetDebt.kprScheme)));
      if (isKprDebt && targetDebt) {
        const payAcc = accounts.find((a) => a.id === newTx.accountId);
        const bankCoa = payAcc ? getAccountCoaMapping(payAcc, coaList) : { code: '1200', name: 'Bank' };
        const effKpr = resolveEffectiveKprCoaMapping(kprCoaMapping, targetDebt.kprCoaSnapshot);
        resolvedCoaDebitCode = effKpr.principalLiabilityCode;
        resolvedCoaCreditCode = bankCoa.code;
      }
    }

    const resolvedKprBreakdown = resolvedDebtAccounting?.linkedKprBreakdown ?? newTx.linkedKprBreakdown;
    if (
      newTx.linkedDebtAction === 'create' &&
      /kpr|properti/i.test(newTx.newDebtDetails?.category || newTx.category)
    ) {
      resolvedCoaCreditCode = resolvedCoaCreditCode || kprCoaMapping.principalLiabilityCode;
    }

    const soldInvestment = newTx.linkedInvestmentAction === 'sell'
      ? investments.find((investment) => investment.id === resolvedInvestmentId)
      : undefined;
    const soldInvestmentQuantity = soldInvestment?.quantity ?? soldInvestment?.units ?? 0;
    const sellFeeOrTax =
      newTx.linkedInvestmentAction === 'sell' ? normalizeAbsAmount(newTx.investmentFeeOrTax) : 0;
    const soldInvestmentPrice =
      txUnitPrice ||
      soldInvestment?.unitPrice ||
      soldInvestment?.currentUnitPrice ||
      (soldInvestmentQuantity > 0 ? soldInvestment.balance / soldInvestmentQuantity : 0);
    const soldQuantity = txUnits && txUnits > 0
      ? txUnits
      : soldInvestmentPrice > 0
        ? (normalizedAmount + sellFeeOrTax) / soldInvestmentPrice
        : 0;
    if (
      newTx.linkedInvestmentAction === 'sell' &&
      soldInvestment &&
      soldInvestmentQuantity > 0 &&
      soldQuantity > soldInvestmentQuantity + 1e-6
    ) {
      showToast({
        type: 'warning',
        title: 'Unit Penjualan Melebihi Kepemilikan',
        message: `Jumlah jual (${Number(soldQuantity.toFixed(4))} ${soldInvestment.unitName || 'Unit'}) melebihi kepemilikan "${soldInvestment.name}" (${Number(soldInvestmentQuantity.toFixed(4))} ${soldInvestment.unitName || 'Unit'}).`,
        duration: 5000,
      });
      return false;
    }
    const avgCostPerUnit =
      soldInvestment && soldInvestment.purchaseUnitPrice !== undefined && soldInvestment.purchaseUnitPrice > 0
        ? normalizeAbsAmount(soldInvestment.purchaseUnitPrice)
        : soldInvestment && soldInvestmentQuantity > 0
          ? normalizeAbsAmount(soldInvestment.initialCapital ?? soldInvestment.balance) / soldInvestmentQuantity
          : 0;
    const isFullLiquidation =
      Boolean(soldInvestment) &&
      soldInvestmentQuantity > 0 &&
      soldQuantity >= soldInvestmentQuantity - 1e-6;
    const investmentCostBasis = soldInvestment && soldQuantity > 0
      ? isFullLiquidation
        ? normalizeAbsAmount(soldInvestment.initialCapital ?? soldInvestment.balance)
        : Math.min(
          normalizeAbsAmount(soldInvestment.initialCapital ?? soldInvestment.balance),
          soldQuantity * avgCostPerUnit
        )
      : undefined;

    const tx: Transaction = {
      id: txId,
      date: newTx.date,
      accountId: newTx.accountId,
      type: newTx.type,
      ...(newTx.receiptType ? { receiptType: newTx.receiptType } : {}),
      category: newTx.category,
      description: newTx.description,
      amount: normalizedAmount,
      ...(resolvedCoaDebitCode ? { coaDebitCode: resolvedCoaDebitCode } : {}),
      ...(resolvedCoaCreditCode ? { coaCreditCode: resolvedCoaCreditCode } : {}),
      ...(resolvedKprBreakdown ? { linkedKprBreakdown: resolvedKprBreakdown } : {}),
      linkedDebtId: resolvedDebtId,
      linkedDebtAction: newTx.linkedDebtAction,
      linkedInvestmentId: resolvedInvestmentId,
      linkedInvestmentAction: newTx.linkedInvestmentAction,
      linkedFixedAssetId: newTx.linkedFixedAssetId,
      linkedFixedAssetAction: newTx.linkedFixedAssetAction,
      linkedEmergencyTxId: resolvedEmergencyTxId,
      debtDisbursementMode: newTx.debtDisbursementMode,
      debtDisbursementCoaCode: newTx.debtDisbursementCoaCode,
      unitPrice: txUnitPrice,
      units: txUnits,
      unitName: txUnitName,
      ...(sellFeeOrTax > 0 ? { investmentFeeOrTax: sellFeeOrTax } : {}),
      ...(newTx.investmentTaxTreatment ? { investmentTaxTreatment: newTx.investmentTaxTreatment } : {}),
      ...(investmentCostBasis !== undefined ? { investmentCostBasis } : {}),
      ...(newTx.isReimbursable ? { isReimbursable: true } : {}),
      ...(newTx.reimbursementStatus ? { reimbursementStatus: newTx.reimbursementStatus } : {}),
      ...(newTx.reimbursementCounterparty ? { reimbursementCounterparty: newTx.reimbursementCounterparty } : {}),
      ...(newTx.linkedReimbursementSourceTxId ? { linkedReimbursementSourceTxId: newTx.linkedReimbursementSourceTxId } : {}),
      ...(newTx.receiptImageDataUrl ? { receiptImageDataUrl: newTx.receiptImageDataUrl } : {}),
      ...(newTx.receiptFileName ? { receiptFileName: newTx.receiptFileName } : {}),
      ...(newTx.receiptAttachedAt ? { receiptAttachedAt: newTx.receiptAttachedAt } : {}),
      ...(newTx.receiptNote ? { receiptNote: newTx.receiptNote } : {}),
      ...(newTx.originalCurrency ? { originalCurrency: newTx.originalCurrency } : {}),
      ...(newTx.originalAmount !== undefined ? { originalAmount: newTx.originalAmount } : {}),
      ...(newTx.fxRateToIdr !== undefined ? { fxRateToIdr: newTx.fxRateToIdr } : {}),
      ...(newTx.matchedRuleId ? { matchedRuleId: newTx.matchedRuleId } : {}),
    };

    setTransactions((prev) => [tx, ...prev]);

    // Update the associated account balance via unified engine
    setAccounts((prevAccounts) =>
      prevAccounts.map((acc) => {
        if (acc.id === tx.accountId) {
          return applyAccountBalanceChange(acc, getTransactionAccountDelta(tx));
        }
        return acc;
      })
    );

    // Interconnected accounting handlers

    // 1. DANA DARURAT Integration (Single entry with bidirectional link)
    if (resolvedEmergencyTxId && (isEmergencyAddition || isEmergencyReduction)) {
      const sourceAcc = accounts.find((a) => a.id === tx.accountId);
      const etx: EmergencyFundTransaction = {
        id: resolvedEmergencyTxId,
        date: tx.date,
        type: isEmergencyAddition ? 'addition' : 'reduction',
        amount: tx.amount,
        location: sourceAcc ? sourceAcc.name : 'Rekening Utama',
        description:
          tx.description ||
          (isEmergencyAddition ? 'Penyisihan Dana Darurat Bulanan' : 'Pencairan Dana Darurat'),
        linkedTransactionId: tx.id,
      };
      setEmergencyTransactions((prev) => [...prev, etx]);
    }

    // 2. HUTANG Integration
    if (newTx.linkedDebtAction === 'pay' && resolvedDebtId) {
      if (resolvedDebtId.startsWith('acc-debt-')) {
        const targetAccId = resolvedDebtId.replace('acc-debt-', '');
        setAccounts((prevAccounts) =>
          prevAccounts.map((acc) => {
            if (acc.id === targetAccId) {
              return applyCreditBillPayment(acc, tx.amount, 'pay');
            }
            return acc;
          })
        );
      } else {
        const principalPayAmt = tx.linkedKprBreakdown
          ? normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown).principalPart
          : (resolvedDebtAccounting?.principalPayAmount ?? tx.amount);
        setDebts((prevDebts) =>
          prevDebts.map((d) => {
            if (d.id === resolvedDebtId) {
              return {
                ...d,
                balance: Math.max(0, d.balance - principalPayAmt),
              };
            }
            return d;
          })
        );
      }

      if (payTargetLabel) {
        showToast({
          type: 'success',
          title: isFullDebtPayoff ? 'Pelunasan Hutang / KPR Berhasil' : 'Pembayaran Cicilan Berhasil',
          message: isFullDebtPayoff
            ? `"${payTargetLabel}" sebesar ${formatCurrencyIDR(tx.amount)} telah lunas dan tercatat di Jurnal Transaksi.`
            : `Cicilan ${formatCurrencyIDR(tx.amount)} untuk "${payTargetLabel}" berhasil dicatat dan saldo hutang diperbarui.`,
          duration: 4500,
        });
      }
    } else if (newTx.linkedDebtAction === 'create' && newTx.newDebtDetails && resolvedDebtId) {
      const d: Debt = {
        id: resolvedDebtId,
        name: newTx.newDebtDetails.name,
        balance: tx.amount,
        interestRate: newTx.newDebtDetails.interestRate,
        minPayment: newTx.newDebtDetails.minPayment,
        purpose: newTx.newDebtDetails.purpose,
        category: newTx.newDebtDetails.category,
        dueDay: 15,
      };
      setDebts((prev) => [...prev, d]);
    }

    // 3. INVESTASI Integration
    if (newTx.linkedInvestmentAction === 'buy' && newTx.newInvestmentDetails) {
      setInvestments((prevInv) => {
        const nameLower = newTx.newInvestmentDetails!.name.toLowerCase().trim();
        const existingIndex = prevInv.findIndex(
          (inv) =>
            (resolvedInvestmentId && inv.id === resolvedInvestmentId) ||
            inv.name.toLowerCase().trim() === nameLower
        );

        let addedQty = 1;
        let buyUnitPrice = tx.amount;

        if (txUnits && txUnits > 0 && txUnitPrice && txUnitPrice > 0) {
          addedQty = txUnits;
          buyUnitPrice = txUnitPrice;
        } else if (txUnitPrice && txUnitPrice > 0) {
          buyUnitPrice = txUnitPrice;
          addedQty = tx.amount / txUnitPrice;
        } else if (txUnits && txUnits > 0) {
          addedQty = txUnits;
          buyUnitPrice = tx.amount / txUnits;
        }

        if (existingIndex > -1) {
          return prevInv.map((inv, idx) => {
            if (idx === existingIndex) {
              const buyUpdate = computeGoldAwareBuyUpdate({
                existing: inv,
                name: newTx.newInvestmentDetails!.name,
                category: newTx.newInvestmentDetails!.category,
                unitName: txUnitName || inv.unitName,
                buyAmount: tx.amount,
                addedQty,
                buyUnitPrice,
                buybackUnitPrice: newTx.newInvestmentDetails?.buybackUnitPrice,
              });
              const prevPrice = inv.currentUnitPrice ?? inv.unitPrice ?? buyUpdate.newAvgBuyPrice;
              const changePct =
                prevPrice > 0
                  ? ((buyUpdate.effectiveValuationUnitPrice - prevPrice) / prevPrice) * 100
                  : 0;
              const existingHist = inv.priceHistory || [];
              const nextHist = buyUpdate.shouldRecordValuationHistory
                ? [
                  ...existingHist.filter((ph) => ph.date !== tx.date),
                  {
                    id: `ph-buy-${tx.id}`,
                    assetId: inv.id,
                    assetName: inv.name,
                    date: tx.date,
                    unitPrice: buyUpdate.effectiveValuationUnitPrice,
                    ...(buyUpdate.isGold && buyUpdate.nextMarketBuyPrice
                      ? { buyUnitPrice: buyUpdate.nextMarketBuyPrice }
                      : {}),
                    previousUnitPrice: prevPrice,
                    changePercentage: Number(changePct.toFixed(2)),
                    note: buyUpdate.isGold
                      ? `Top Up DCA Emas (+${addedQty} ${txUnitName || inv.unitName || 'Gram'} · Update Buyback)`
                      : `Top Up DCA (+${addedQty} ${txUnitName || inv.unitName || 'Unit'})`,
                  },
                ].sort((a, b) => a.date.localeCompare(b.date))
                : existingHist;

              return {
                ...inv,
                quantity: buyUpdate.newQty,
                units: buyUpdate.newQty,
                initialCapital: buyUpdate.newInitialCapital,
                purchaseUnitPrice: buyUpdate.newAvgBuyPrice,
                unitPrice: buyUpdate.effectiveValuationUnitPrice,
                currentUnitPrice: buyUpdate.effectiveValuationUnitPrice,
                ...(buyUpdate.isGold && buyUpdate.nextMarketBuyPrice !== undefined
                  ? { marketBuyPrice: buyUpdate.nextMarketBuyPrice }
                  : {}),
                balance: buyUpdate.newBalance,
                unitName: txUnitName || inv.unitName || (buyUpdate.isGold ? 'Gram' : 'Unit'),
                priceHistory: nextHist,
              };
            }
            return inv;
          });
        } else {
          const newInvId = resolvedInvestmentId || `inv-${Date.now()}`;
          const buyUpdate = computeGoldAwareBuyUpdate({
            existing: null,
            name: newTx.newInvestmentDetails!.name,
            category: newTx.newInvestmentDetails!.category,
            unitName: txUnitName,
            buyAmount: tx.amount,
            addedQty,
            buyUnitPrice,
            buybackUnitPrice: newTx.newInvestmentDetails?.buybackUnitPrice,
          });
          const invAsset: InvestmentAsset = {
            id: newInvId,
            name: newTx.newInvestmentDetails!.name,
            category: newTx.newInvestmentDetails!.category,
            balance: buyUpdate.newBalance,
            initialCapital: buyUpdate.newInitialCapital,
            dateAdded: tx.date,
            quantity: buyUpdate.newQty,
            units: buyUpdate.newQty,
            unitPrice: buyUpdate.effectiveValuationUnitPrice,
            currentUnitPrice: buyUpdate.effectiveValuationUnitPrice,
            purchaseUnitPrice: buyUpdate.newAvgBuyPrice,
            ...(buyUpdate.isGold && buyUpdate.nextMarketBuyPrice !== undefined
              ? { marketBuyPrice: buyUpdate.nextMarketBuyPrice }
              : {}),
            unitName: txUnitName || (buyUpdate.isGold ? 'Gram' : 'Unit'),
            priceHistory: [
              {
                id: `ph-init-${tx.id}`,
                assetId: newInvId,
                assetName: newTx.newInvestmentDetails!.name,
                date: tx.date,
                unitPrice: buyUpdate.effectiveValuationUnitPrice,
                ...(buyUpdate.isGold && buyUpdate.nextMarketBuyPrice
                  ? { buyUnitPrice: buyUpdate.nextMarketBuyPrice }
                  : {}),
                note: buyUpdate.isGold
                  ? newTx.newInvestmentDetails?.buybackUnitPrice
                    ? 'Pembelian Awal Emas (Harga Buyback Tercatat)'
                    : 'Pembelian Awal Emas'
                  : 'Pembelian Awal',
              },
            ],
          };
          return [...prevInv, invAsset];
        }
      });
    } else if (newTx.linkedInvestmentAction === 'sell' && newTx.linkedInvestmentId) {
      setInvestments((prevInv) =>
        prevInv.map((inv) => {
          if (inv.id === newTx.linkedInvestmentId) {
            const currentCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
            const currentQty = inv.quantity ?? inv.units ?? 0;
            const effectivePrice =
              txUnitPrice || inv.unitPrice || inv.currentUnitPrice || (currentQty > 0 ? inv.balance / currentQty : 0);
            const avgBuy =
              inv.purchaseUnitPrice && inv.purchaseUnitPrice > 0
                ? inv.purchaseUnitPrice
                : currentQty > 0
                  ? currentCap / currentQty
                  : 0;

            const soldQty =
              txUnits && txUnits > 0
                ? txUnits
                : effectivePrice > 0
                  ? (tx.amount + sellFeeOrTax) / effectivePrice
                  : 0;
            const newQty = Math.max(0, currentQty - soldQty);
            const removedCap = investmentCostBasis !== undefined ? investmentCostBasis : soldQty * avgBuy;
            const newCap = newQty <= 0.000001 ? 0 : Math.max(0, currentCap - removedCap);
            const newBalance = newQty <= 0.000001 ? 0 : Math.max(0, newQty * effectivePrice);
            const prevPrice = inv.currentUnitPrice ?? inv.unitPrice ?? effectivePrice;
            const changePct = prevPrice > 0 ? ((effectivePrice - prevPrice) / prevPrice) * 100 : 0;
            const existingHist = inv.priceHistory || [];
            const sameDayExisting = existingHist.find((ph) => ph.date === tx.date);
            const nextHist =
              effectivePrice > 0
                ? [
                  ...existingHist.filter((ph) => ph.date !== tx.date),
                  {
                    id: `ph-sell-${tx.id}`,
                    assetId: inv.id,
                    assetName: inv.name,
                    date: tx.date,
                    unitPrice: effectivePrice,
                    ...(sameDayExisting?.buyUnitPrice !== undefined
                      ? { buyUnitPrice: sameDayExisting.buyUnitPrice }
                      : inv.marketBuyPrice !== undefined
                        ? { buyUnitPrice: inv.marketBuyPrice }
                        : {}),
                    previousUnitPrice: prevPrice,
                    changePercentage: Number(changePct.toFixed(2)),
                    note: `Penjualan (-${Number(soldQty.toFixed(4))} ${inv.unitName || 'Unit'})`,
                  },
                ].sort((a, b) => a.date.localeCompare(b.date))
                : existingHist;

            return {
              ...inv,
              quantity: newQty <= 0.000001 ? 0 : newQty,
              units: newQty <= 0.000001 ? 0 : newQty,
              initialCapital: newCap,
              balance: newBalance,
              currentUnitPrice: effectivePrice,
              unitPrice: effectivePrice,
              priceHistory: nextHist,
            };
          }
          return inv;
        })
      );
    } else if (tx.type === 'income' && resolvedInvestmentId && !newTx.linkedInvestmentAction) {
      setInvestments((prevInv) =>
        prevInv.map((inv) =>
          inv.id === resolvedInvestmentId
            ? { ...inv, dividendsOrInterest: (inv.dividendsOrInterest || 0) + tx.amount }
            : inv
        )
      );
    }

    recordAuditEvent({
      domain: 'transaction',
      action: 'transaction.created',
      summary: `Mencatat transaksi ${tx.type} (${tx.category}) sebesar ${formatCurrencyIDR(tx.amount)}.`,
      entityId: tx.id,
      metadata: {
        type: tx.type,
        category: tx.category,
        amount: tx.amount,
        date: tx.date,
        accountId: tx.accountId,
      },
    });

    return true;
  };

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

  // Delete transaction and reverse balance & interconnected entities atomically (with 6s Undo)
  const handleDeleteTransaction = (
    id: string,
    options?: { silentUndoToast?: boolean }
  ): boolean => {
    const targetTx = transactions.find((t) => t.id === id);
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

    const undoSnapshot = {
      transactions,
      accounts,
      debts,
      investments,
      emergencyTransactions,
      fixedAssets,
    };

    const safeTxAmount = normalizeAbsAmount(targetTx.amount);

    // Detect paired transfer leg (Mutasi Keluar <-> Mutasi Masuk) so deleting one leg
    // atomically removes & reverts both legs without creating phantom money or GL drift.
    const targetCatLower = (targetTx.category || '').trim().toLowerCase();
    const pairedTransferTx =
      !targetTx.isAdjustment &&
        targetTx.linkedAccountId &&
        (targetCatLower === 'mutasi keluar' || targetCatLower === 'mutasi masuk')
        ? transactions.find(
          (cand) =>
            cand.id !== targetTx.id &&
            !cand.isAdjustment &&
            cand.accountId === targetTx.linkedAccountId &&
            cand.linkedAccountId === targetTx.accountId &&
            cand.date === targetTx.date &&
            Math.abs(normalizeAbsAmount(cand.amount) - safeTxAmount) < 0.005 &&
            ((targetCatLower === 'mutasi keluar' &&
              (cand.category || '').trim().toLowerCase() === 'mutasi masuk') ||
              (targetCatLower === 'mutasi masuk' &&
                (cand.category || '').trim().toLowerCase() === 'mutasi keluar'))
        )
        : undefined;

    const deletedIds = new Set<string>([id, ...(pairedTransferTx ? [pairedTransferTx.id] : [])]);
    setTransactions((prev) => prev.filter((t) => !deletedIds.has(t.id)));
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

    // If Non-Cash Adjusting Entry, reverse asset depreciation or debt interest accrual without touching cash accounts
    if (targetTx.isAdjustment) {
      if (targetTx.adjustmentType === 'investment_depreciation' && targetTx.linkedInvestmentId) {
        setInvestments((prevInv) =>
          prevInv.map((inv) => {
            if (inv.id === targetTx.linkedInvestmentId) {
              const restoredBal = inv.balance + safeTxAmount;
              const qty = inv.quantity ?? inv.units ?? 0;
              const nextUnitPrice = qty > 0 ? restoredBal / qty : inv.currentUnitPrice ?? inv.unitPrice;
              return {
                ...inv,
                balance: restoredBal,
                ...(qty > 0 ? { unitPrice: nextUnitPrice, currentUnitPrice: nextUnitPrice } : {}),
              };
            }
            return inv;
          })
        );
      } else if (targetTx.adjustmentType === 'debt_interest_accrual' && targetTx.linkedDebtId) {
        setDebts((prevDebts) =>
          prevDebts.map((d) => {
            if (d.id === targetTx.linkedDebtId) {
              return {
                ...d,
                balance: Math.max(0, d.balance - safeTxAmount),
              };
            }
            return d;
          })
        );
      } else if (targetTx.adjustmentType === 'fixed_asset_depreciation' && targetTx.linkedFixedAssetId) {
        setFixedAssets((prevAssets) =>
          prevAssets.map((fa) => {
            if (fa.id !== targetTx.linkedFixedAssetId) return fa;
            const remainingAdjustments = (fa.manualAdjustments || []).filter(
              (adj) =>
                adj.id !== targetTx.linkedFixedAssetAdjustmentId &&
                !(adj.isAutoYearEnd && targetTx.adjustmentPeriodKey && adj.periodKey === targetTx.adjustmentPeriodKey)
            );
            const restoredRateEffectiveDate =
              fa.rateEffectiveDate === targetTx.date
                ? targetTx.previousRateEffectiveDate || fa.acquisitionDate
                : fa.rateEffectiveDate;
            return {
              ...fa,
              manualAdjustments: remainingAdjustments,
              rateEffectiveDate: restoredRateEffectiveDate,
            };
          })
        );
      } else if (
        targetTx.adjustmentType === 'reconciliation' &&
        Boolean(targetTx.reconciliationEvidenceReference?.trim()) &&
        Boolean(targetTx.reconciliationEvidenceConfirmedAt) &&
        targetTx.accountId
      ) {
        const reconDelta = targetTx.type === 'income' ? safeTxAmount : -safeTxAmount;
        setAccounts((prevAccounts) =>
          prevAccounts.map((acc) =>
            acc.id === targetTx.accountId
              ? applyAccountBalanceChange(acc, -reconDelta)
              : acc
          )
        );
      }
      return true;
    }

    setAccounts((prevAccounts) =>
      prevAccounts.map((acc) => {
        let updated = acc;
        if (updated.id === targetTx.accountId) {
          updated = applyAccountBalanceChange(updated, -getTransactionAccountDelta(targetTx));
        }
        if (pairedTransferTx && updated.id === pairedTransferTx.accountId) {
          updated = applyAccountBalanceChange(updated, -getTransactionAccountDelta(pairedTransferTx));
        }
        return updated;
      })
    );

    // 1. Dana Darurat Revert (exact linked ID first, single-match fallback for legacy rows)
    if (
      targetTx.linkedEmergencyTxId ||
      targetTx.category === 'Tabungan Darurat' ||
      targetTx.category === 'Pencairan Dana Darurat'
    ) {
      setEmergencyTransactions((prev) => {
        if (targetTx.linkedEmergencyTxId) {
          return prev.filter(
            (etx) =>
              etx.id !== targetTx.linkedEmergencyTxId &&
              etx.linkedTransactionId !== targetTx.id
          );
        }
        const byLinkedTx = prev.some((etx) => etx.linkedTransactionId === targetTx.id);
        if (byLinkedTx) {
          return prev.filter((etx) => etx.linkedTransactionId !== targetTx.id);
        }
        let removedOne = false;
        return prev.filter((etx) => {
          if (!removedOne && etx.amount === targetTx.amount && etx.date === targetTx.date) {
            removedOne = true;
            return false;
          }
          return true;
        });
      });
    }

    // 2. Debt Revert
    if (targetTx.linkedDebtId && targetTx.linkedDebtAction === 'pay') {
      if (targetTx.linkedDebtId.startsWith('acc-debt-')) {
        const targetAccId = targetTx.linkedDebtId.replace('acc-debt-', '');
        setAccounts((prevAccounts) =>
          prevAccounts.map((acc) => {
            if (acc.id === targetAccId) {
              return applyCreditBillPayment(acc, safeTxAmount, 'revert');
            }
            return acc;
          })
        );
      } else {
        const principalPayAmt = targetTx.linkedKprBreakdown
          ? normalizeDebtPaymentBreakdown(targetTx.amount, targetTx.linkedKprBreakdown).principalPart
          : safeTxAmount;
        setDebts((prevDebts) =>
          prevDebts.map((d) => {
            if (d.id === targetTx.linkedDebtId) {
              return {
                ...d,
                balance: d.balance + principalPayAmt,
              };
            }
            return d;
          })
        );
      }
    } else if (targetTx.linkedDebtAction === 'create') {
      setDebts((prev) =>
        prev.filter((d) =>
          targetTx.linkedDebtId
            ? d.id !== targetTx.linkedDebtId
            : !(d.balance === targetTx.amount && d.name === targetTx.description)
        )
      );
    }

    // 3. Investment Revert (by linkedInvestmentId first, preserving unit quantities & market valuation)
    if (targetTx.linkedInvestmentAction === 'buy') {
      setInvestments((prevInv) =>
        prevInv
          .map((inv) => {
            const isMatched = targetTx.linkedInvestmentId
              ? inv.id === targetTx.linkedInvestmentId
              : targetTx.description.toLowerCase().includes(inv.name.toLowerCase().trim());

            if (isMatched) {
              const currentCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
              const currentQty = inv.quantity ?? inv.units ?? 0;
              const unitPx =
                targetTx.unitPrice ||
                inv.purchaseUnitPrice ||
                inv.marketBuyPrice ||
                inv.unitPrice ||
                inv.currentUnitPrice ||
                0;
              const qtyToRemove =
                targetTx.units && targetTx.units > 0
                  ? targetTx.units
                  : unitPx > 0
                    ? targetTx.amount / unitPx
                    : inv.balance > 0 && currentQty > 0
                      ? (currentQty * targetTx.amount) / inv.balance
                      : 0;

              const newQty = Math.max(0, currentQty - qtyToRemove);
              const newCap = Math.max(0, currentCap - targetTx.amount);
              const effectiveCurrentPrice =
                inv.currentUnitPrice ||
                inv.unitPrice ||
                (currentQty > 0 ? inv.balance / currentQty : unitPx);
              const newBal = newQty > 0 ? Math.max(0, newQty * effectiveCurrentPrice) : 0;
              const nextAvgBuyPrice =
                newQty > 0 ? newCap / newQty : inv.purchaseUnitPrice;
              const nextPriceHistory = (inv.priceHistory || []).filter(
                (ph) => ph.id !== `ph-buy-${targetTx.id}`
              );

              return {
                ...inv,
                quantity: newQty,
                units: newQty,
                balance: newBal,
                initialCapital: newCap,
                priceHistory: nextPriceHistory,
                ...(nextAvgBuyPrice !== undefined ? { purchaseUnitPrice: nextAvgBuyPrice } : {}),
              };
            }
            return inv;
          })
          .filter((inv) => inv.balance > 0 || (inv.quantity ?? inv.units ?? 0) > 0)
      );
    } else if (targetTx.linkedInvestmentAction === 'sell') {
      setInvestments((prevInv) =>
        prevInv.map((inv) => {
          const isMatched = targetTx.linkedInvestmentId
            ? inv.id === targetTx.linkedInvestmentId
            : targetTx.description.toLowerCase().includes(inv.name.toLowerCase().trim());

          if (isMatched) {
            const currentCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
            const currentQty = inv.quantity ?? inv.units ?? 0;
            const unitPx = targetTx.unitPrice || inv.unitPrice || inv.currentUnitPrice || 0;
            const qtyToRestore =
              targetTx.units && targetTx.units > 0
                ? targetTx.units
                : unitPx > 0
                  ? (targetTx.amount + normalizeAbsAmount(targetTx.investmentFeeOrTax)) / unitPx
                  : inv.balance > 0 && currentQty > 0
                    ? (currentQty * targetTx.amount) / inv.balance
                    : 0;
            const avgBuy =
              inv.purchaseUnitPrice && inv.purchaseUnitPrice > 0
                ? inv.purchaseUnitPrice
                : currentQty > 0
                  ? currentCap / currentQty
                  : unitPx;
            const capToRestore =
              targetTx.investmentCostBasis !== undefined
                ? normalizeAbsAmount(targetTx.investmentCostBasis)
                : qtyToRestore > 0 && avgBuy > 0
                  ? qtyToRestore * avgBuy
                  : targetTx.amount;
            const restoredQty = currentQty + qtyToRestore;
            const effectiveCurrentPrice =
              inv.currentUnitPrice ||
              inv.unitPrice ||
              (currentQty > 0 ? inv.balance / currentQty : unitPx);
            const restoredBal =
              restoredQty > 0 && effectiveCurrentPrice > 0
                ? restoredQty * effectiveCurrentPrice
                : inv.balance + targetTx.amount;
            const restoredCap = currentCap + capToRestore;
            const nextPriceHistory = (inv.priceHistory || []).filter(
              (ph) => ph.id !== `ph-sell-${targetTx.id}`
            );

            return {
              ...inv,
              quantity: restoredQty,
              units: restoredQty,
              balance: restoredBal,
              initialCapital: restoredCap,
              priceHistory: nextPriceHistory,
              ...(restoredQty > 0 ? { purchaseUnitPrice: restoredCap / restoredQty } : {}),
            };
          }
          return inv;
        })
      );
    } else if (
      targetTx.type === 'income' &&
      targetTx.linkedInvestmentId &&
      !targetTx.linkedInvestmentAction
    ) {
      setInvestments((prevInv) =>
        prevInv.map((inv) =>
          inv.id === targetTx.linkedInvestmentId
            ? {
              ...inv,
              dividendsOrInterest: Math.max(0, (inv.dividendsOrInterest || 0) - targetTx.amount),
            }
            : inv
        )
      );
    }

    // 4. Fixed Asset Revert
    if (targetTx.linkedFixedAssetAction === 'buy' || targetTx.linkedFixedAssetId) {
      setFixedAssets((prevFa) =>
        prevFa.filter(
          (fa) =>
            fa.id !== targetTx.linkedFixedAssetId &&
            fa.linkedTransactionId !== targetTx.id
        )
      );
    }

    if (!options?.silentUndoToast) {
      showToast({
        type: 'info',
        title: 'Transaksi Dihapus',
        message: `${targetTx.description || targetTx.category} (${formatCurrencyIDR(safeTxAmount)}) berhasil dihapus.`,
        duration: 6000,
        action: {
          label: 'Urungkan (Undo)',
          onClick: () => {
            setTransactions(undoSnapshot.transactions);
            setAccounts(undoSnapshot.accounts);
            setDebts(undoSnapshot.debts);
            setInvestments(undoSnapshot.investments);
            setEmergencyTransactions(undoSnapshot.emergencyTransactions);
            setFixedAssets(undoSnapshot.fixedAssets);
            recordAuditEvent({
              domain: 'transaction',
              action: 'transaction.delete_undone',
              severity: 'info',
              summary: `Membatalkan penghapusan transaksi ${targetTx.category} (${formatCurrencyIDR(safeTxAmount)}).`,
              entityId: targetTx.id,
            });
            showToast({
              type: 'success',
              title: 'Penghapusan Dibatalkan',
              message: `Transaksi "${targetTx.description || targetTx.category}" dan saldo terkait telah dipulihkan.`,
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
    let deleted = 0;
    selectedIds.forEach((id) => {
      if (handleDeleteTransaction(id, { silentUndoToast: true })) deleted += 1;
    });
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
      receiptFileName?: string;
      receiptAttachedAt?: string;
      receiptNote?: string;
    }
  ) => {
    setTransactions((prev) =>
      prev.map((tx) =>
        tx.id === txId
          ? {
              ...tx,
              receiptImageDataUrl: receipt.receiptImageDataUrl,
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

  // Update category budget ceilings
  const handleUpdateBudgetLimit = (category: string, newLimit: number) => {
    setBudgets((prev) =>
      prev.map((b) => (b.category === category ? { ...b, limit: newLimit } : b))
    );
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.limit_updated',
      summary: `Batas anggaran "${category}" diperbarui menjadi ${formatCurrencyIDR(newLimit)}.`,
      metadata: { category, newLimit },
    });
  };

  const handleRebalanceBudgetEnvelope = (
    fromCategory: string,
    toCategory: string,
    amount: number
  ) => {
    const prevBudgets = budgets;
    const result = applyEnvelopeTransfer(budgets, fromCategory, toCategory, amount);
    if (!result.ok) {
      showToast({
        type: 'warning',
        title: 'Gagal Geser Amplop',
        message: result.error || 'Periksa kembali kategori sumber dan nominal amplop.',
      });
      return;
    }

    setBudgets(result.nextBudgets);
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.envelope_rebalanced',
      summary: `Geser amplop ${formatCurrencyIDR(result.appliedAmount)} dari "${fromCategory}" ke "${toCategory}".`,
      metadata: { fromCategory, toCategory, amount: result.appliedAmount },
    });
    showToast({
      type: 'success',
      title: 'Amplop Anggaran Digeser',
      message: `${formatCurrencyIDR(result.appliedAmount)} dipindahkan dari ${fromCategory} ke ${toCategory} tanpa mengubah total anggaran.`,
      duration: 6000,
      action: {
        label: 'Urungkan (Undo)',
        onClick: () => {
          setBudgets(prevBudgets);
          recordAuditEvent({
            domain: 'budget',
            action: 'budget.envelope_rebalance_undone',
            summary: `Membatalkan geser amplop ${formatCurrencyIDR(result.appliedAmount)} dari "${fromCategory}" ke "${toCategory}".`,
          });
          showToast({
            type: 'info',
            title: 'Pergeseran Amplop Dibatalkan',
            message: 'Batas amplop anggaran telah dikembalikan seperti semula.',
          });
        },
      },
    });
  };

  const handleBatchRebalanceEnvelopes = (transfers: EnvelopeTransferInput[]) => {
    if (transfers.length === 0) return;
    const prevBudgets = budgets;
    const result = applyBatchEnvelopeTransfers(budgets, transfers);
    if (result.appliedCount === 0) {
      showToast({
        type: 'warning',
        title: 'Tidak Ada Perpindahan Diterapkan',
        message: 'Limit amplop sumber tidak mencukupi untuk menerapkan saran.',
      });
      return;
    }

    setBudgets(result.nextBudgets);
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.envelope_batch_rebalanced',
      summary: `Menerapkan ${result.appliedCount} geser amplop (total ${formatCurrencyIDR(result.totalMoved)}).`,
      metadata: {
        appliedCount: result.appliedCount,
        totalMoved: result.totalMoved,
      },
    });
    showToast({
      type: 'success',
      title: 'Rebalance Amplop Selesai',
      message: `${result.appliedCount} perpindahan amplop (${formatCurrencyIDR(result.totalMoved)}) berhasil diterapkan.`,
      duration: 6000,
      action: {
        label: 'Urungkan (Undo)',
        onClick: () => {
          setBudgets(prevBudgets);
          recordAuditEvent({
            domain: 'budget',
            action: 'budget.envelope_batch_rebalance_undone',
            summary: `Membatalkan ${result.appliedCount} geser amplop (${formatCurrencyIDR(result.totalMoved)}).`,
          });
          showToast({
            type: 'info',
            title: 'Rebalance Amplop Dibatalkan',
            message: 'Batas semua amplop anggaran telah dikembalikan seperti semula.',
          });
        },
      },
    });
  };

  const handleAddBudgetCategory = (
    category: string,
    type: 'expense' | 'saving' | 'investment',
    limit: number
  ) => {
    const isExist = budgets.some((b) => b.category.toLowerCase() === category.toLowerCase());
    if (isExist) {
      showToast({
        type: 'warning',
        title: 'Kategori Sudah Terdaftar',
        message: `Kategori anggaran "${category}" sudah ada dalam daftar Anda.`,
      });
      return;
    }
    setBudgets((prev) => [...prev, { category, type, limit }]);
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.created',
      summary: `Menambahkan anggaran ${type} "${category}" (${formatCurrencyIDR(limit)}).`,
      metadata: { category, type, limit },
    });
  };

  const handleDeleteBudgetCategory = (category: string) => {
    setBudgets((prev) => prev.filter((b) => b.category !== category));
    recordAuditEvent({
      domain: 'budget',
      action: 'budget.deleted',
      severity: 'warning',
      summary: `Menghapus kategori anggaran "${category}".`,
      metadata: { category },
    });
  };

  // Emergency Fund configs
  const handleUpdateEmergencyConfig = (config: EmergencyFundConfig) => {
    setEmergencyConfig(config);
    recordAuditEvent({
      domain: 'emergency_fund',
      action: 'emergency_fund.config_updated',
      summary: `Target dana darurat diperbarui (stabilitas: ${config.jobStability}, tanggungan: ${config.dependents}).`,
      metadata: {
        jobStability: config.jobStability,
        dependents: config.dependents,
        monthlyExpense: config.monthlyExpense,
      },
    });
    showToast({
      type: 'success',
      title: 'Target Dana Darurat Diperbarui',
      message: 'Kalkulasi target dana darurat Anda berhasil disimpan.',
    });
  };

  const handleAddEmergencyTx = (newEtx: Omit<EmergencyFundTransaction, 'id'>) => {
    const lockedPeriod = findLockedClosingForDate(newEtx.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Mutasi dana darurat bertanggal ${newEtx.date} diblokir karena periode ${lockedPeriod.periodKey} sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }
    const matchedAccount = getLiquidAccounts(accounts)[0] || accounts[0];
    if (matchedAccount) {
      // Single-source entry through handleAddTransaction so no duplicate emergency row is created
      handleAddTransaction({
        date: newEtx.date,
        accountId: matchedAccount.id,
        type: newEtx.type === 'addition' ? 'saving' : 'income',
        category: newEtx.type === 'addition' ? 'Tabungan Darurat' : 'Pencairan Dana Darurat',
        description: newEtx.description,
        amount: newEtx.amount,
      });
    } else {
      const etx: EmergencyFundTransaction = {
        ...newEtx,
        id: generateUniqueId('etx'),
      };
      setEmergencyTransactions((prev) => [...prev, etx]);
    }
  };

  const handleDeleteEmergencyTx = (id: string) => {
    const targetEtx = emergencyTransactions.find((et) => et.id === id);
    if (!targetEtx) return;

    const lockedPeriod = findLockedClosingForDate(targetEtx.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Mutasi dana darurat bertanggal ${targetEtx.date} tidak dapat dihapus karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }

    const linkedTx = transactions.find(
      (t) =>
        (targetEtx.linkedTransactionId && t.id === targetEtx.linkedTransactionId) ||
        t.linkedEmergencyTxId === id ||
        (!targetEtx.linkedTransactionId &&
          (t.category === 'Tabungan Darurat' || t.category === 'Pencairan Dana Darurat') &&
          t.amount === targetEtx.amount &&
          t.date === targetEtx.date)
    );

    if (linkedTx) {
      const deleted = handleDeleteTransaction(linkedTx.id);
      if (!deleted) return;
    } else {
      setEmergencyTransactions((prev) => prev.filter((et) => et.id !== id));
    }

    showToast({
      type: 'info',
      title: 'Mutasi Dana Darurat Dihapus',
      message: 'Catatan dana darurat dan jurnal rekening terkait telah dibatalkan.',
    });
  };

  // Investment handlers (auto-appends priceHistory when market unit price changes)
  const handleUpdateInvestment = (id: string, updatedFields: Partial<InvestmentAsset>) => {
    const today = toLocalYYYYMMDD();
    setInvestments((prev) =>
      prev.map((inv) => {
        if (inv.id === id) {
          const oldPrice = inv.currentUnitPrice ?? inv.unitPrice ?? 0;
          const merged = { ...inv, ...updatedFields };
          if (updatedFields.quantity !== undefined) {
            merged.units = updatedFields.quantity;
          } else if (updatedFields.units !== undefined) {
            merged.quantity = updatedFields.units;
          }
          if (updatedFields.unitPrice !== undefined) {
            merged.currentUnitPrice = updatedFields.unitPrice;
          } else if (updatedFields.currentUnitPrice !== undefined) {
            merged.unitPrice = updatedFields.currentUnitPrice;
          }
          const newPrice = merged.currentUnitPrice ?? merged.unitPrice ?? 0;
          const oldMarketBuy = inv.marketBuyPrice ?? 0;
          const newMarketBuy = merged.marketBuyPrice ?? 0;
          const isGold = isGoldInvestmentAsset(merged);
          const priceChanged = Math.abs(newPrice - oldPrice) >= 0.01;
          const marketBuyChanged = isGold && Math.abs(newMarketBuy - oldMarketBuy) >= 0.01;

          if (
            updatedFields.priceHistory === undefined &&
            newPrice > 0 &&
            (priceChanged || marketBuyChanged)
          ) {
            const existingHistory = inv.priceHistory || [];
            const changePct = oldPrice > 0 ? ((newPrice - oldPrice) / oldPrice) * 100 : 0;
            const seededHistory =
              existingHistory.length === 0 && oldPrice > 0 && inv.dateAdded && inv.dateAdded < today
                ? [
                  {
                    id: `ph-base-${inv.id}`,
                    assetId: inv.id,
                    assetName: merged.name,
                    date: inv.dateAdded,
                    unitPrice: oldPrice,
                    ...(isGold && (oldMarketBuy > 0 || inv.purchaseUnitPrice)
                      ? { buyUnitPrice: oldMarketBuy > 0 ? oldMarketBuy : inv.purchaseUnitPrice }
                      : {}),
                    note: isGold ? 'Harga Awal Emas Tercatat' : 'Harga Awal Tercatat',
                  },
                ]
                : existingHistory;
            merged.priceHistory = [
              ...seededHistory.filter((ph) => ph.date !== today),
              {
                id: `ph-upd-${Date.now()}`,
                assetId: inv.id,
                assetName: merged.name,
                date: today,
                unitPrice: newPrice,
                ...(isGold && newMarketBuy > 0 ? { buyUnitPrice: newMarketBuy } : {}),
                previousUnitPrice: oldPrice > 0 ? oldPrice : undefined,
                changePercentage: oldPrice > 0 ? Number(changePct.toFixed(2)) : undefined,
                note: isGold
                  ? 'Update Harga Emas (Buyback & Harga Beli)'
                  : 'Update Harga Pasar (Mark-to-Market)',
              },
            ].sort((a, b) => a.date.localeCompare(b.date));
          }
          return merged;
        }
        return inv;
      })
    );
  };

  // Fixed Assets & KPR Equity Handlers
  const handleAddFixedAsset = (payload: {
    name: string;
    category: FixedAssetCategory;
    purchasePrice: number;
    acquisitionDate: string;
    annualRatePct: number;
    fundingMode: 'account_deduction' | 'direct_record';
    linkedAccountId?: string;
    notes?: string;
  }): boolean => {
    const normalizedPrice = normalizeAbsAmount(payload.purchasePrice);
    if (!payload.name.trim() || normalizedPrice <= 0) return false;

    const lockedPeriod = findLockedClosingForDate(payload.acquisitionDate, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Pembelian/pencatatan aset tetap bertanggal ${payload.acquisitionDate} diblokir karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return false;
    }

    const fixedAssetId = generateUniqueId('fa');
    let linkedTxId: string | undefined;

    if (payload.fundingMode === 'account_deduction') {
      const sourceAcc = accounts.find((a) => a.id === payload.linkedAccountId);
      if (!sourceAcc) {
        showToast({
          type: 'error',
          title: 'Rekening Tidak Ditemukan',
          message: 'Pilih rekening sumber dana yang valid untuk mencatat pembelian aset tetap.',
        });
        return false;
      }
      if (!isCreditAccount(sourceAcc) && sourceAcc.currentBalance < normalizedPrice) {
        showToast({
          type: 'error',
          title: 'Saldo Rekening Tidak Mencukupi',
          message: `Saldo ${sourceAcc.name} (${formatCurrencyIDR(sourceAcc.currentBalance)}) kurang dari harga beli ${formatCurrencyIDR(normalizedPrice)}.`,
        });
        return false;
      }

      const preTxId = generateUniqueId('tx-fa');
      const bankCoa = getAccountCoaMapping(sourceAcc, coaList);
      const ok = handleAddTransaction({
        id: preTxId,
        date: payload.acquisitionDate || toLocalYYYYMMDD(),
        accountId: sourceAcc.id,
        type: 'expense',
        category: 'Pembelian Aset Tetap',
        description: `Pembelian Aset Tetap: ${payload.name.trim()}`,
        amount: normalizedPrice,
        coaDebitCode: '1610',
        coaCreditCode: bankCoa.code,
        linkedFixedAssetId: fixedAssetId,
        linkedFixedAssetAction: 'buy',
      });
      if (!ok) return false;
      linkedTxId = preTxId;
    }

    const newAsset: FixedAsset = {
      id: fixedAssetId,
      name: payload.name.trim(),
      category: payload.category,
      purchasePrice: normalizedPrice,
      acquisitionDate: payload.acquisitionDate || toLocalYYYYMMDD(),
      annualRatePct: Number.isFinite(payload.annualRatePct) ? payload.annualRatePct : 0,
      rateEffectiveDate: payload.acquisitionDate || toLocalYYYYMMDD(),
      fundingMode: payload.fundingMode,
      linkedAccountId: payload.fundingMode === 'account_deduction' ? payload.linkedAccountId : undefined,
      linkedTransactionId: linkedTxId,
      isKprLinked: false,
      manualAdjustments: [],
      notes: payload.notes,
    };

    setFixedAssets((prev) => [newAsset, ...prev]);
    showToast({
      type: 'success',
      title: 'Aset Tetap Ditambahkan',
      message:
        payload.fundingMode === 'account_deduction'
          ? `Aset "${newAsset.name}" (${formatCurrencyIDR(normalizedPrice)}) berhasil dicatat dan dipotong dari saldo rekening.`
          : `Aset "${newAsset.name}" (${formatCurrencyIDR(normalizedPrice)}) berhasil dicatat langsung ke daftar aset tetap.`,
    });
    return true;
  };

  const handleUpdateFixedAsset = (id: string, updated: Partial<FixedAsset>) => {
    setFixedAssets((prev) =>
      prev.map((asset) => (asset.id === id ? { ...asset, ...updated } : asset))
    );
  };

  const handleDeleteFixedAsset = (id: string) => {
    setFixedAssets((prev) => prev.filter((asset) => asset.id !== id));
    showToast({
      type: 'info',
      title: 'Aset Tetap Dihapus',
      message: 'Data aset tetap telah dihapus dari daftar kepemilikan.',
    });
  };

  const handleAddFixedAssetAdjustment = (
    assetId: string,
    adjustment: Omit<FixedAssetAdjustment, 'id'>
  ) => {
    const lockedPeriod = findLockedClosingForDate(adjustment.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Penyesuaian aset bertanggal ${adjustment.date} diblokir karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }
    const newAdj: FixedAssetAdjustment = {
      ...adjustment,
      amount: normalizeAbsAmount(adjustment.amount),
      id: generateUniqueId('fa-adj'),
    };
    setFixedAssets((prev) =>
      prev.map((asset) =>
        asset.id === assetId
          ? {
            ...asset,
            manualAdjustments: [newAdj, ...(asset.manualAdjustments || [])],
          }
          : asset
      )
    );
    showToast({
      type: 'success',
      title: 'Penyesuaian Nilai Tercatat',
      message: `${adjustment.type === 'appreciation' ? 'Penambahan nilai' : 'Penyusutan'} sebesar ${formatCurrencyIDR(newAdj.amount)} berhasil disimpan.`,
    });
  };

  const handleDeleteFixedAssetAdjustment = (assetId: string, adjustmentId: string) => {
    const targetAsset = fixedAssets.find((a) => a.id === assetId);
    const targetAdj = targetAsset?.manualAdjustments?.find((adj) => adj.id === adjustmentId);
    if (targetAdj) {
      const lockedPeriod = findLockedClosingForDate(targetAdj.date, monthlyClosings);
      if (lockedPeriod) {
        showToast({
          type: 'warning',
          title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
          message: `Penyesuaian aset bertanggal ${targetAdj.date} tidak dapat dihapus karena periode sudah ditutup (Done).`,
          duration: 5000,
        });
        return;
      }
    }
    setFixedAssets((prev) =>
      prev.map((asset) =>
        asset.id === assetId
          ? {
            ...asset,
            manualAdjustments: (asset.manualAdjustments || []).filter(
              (adj) => adj.id !== adjustmentId
            ),
          }
          : asset
      )
    );
  };

  const handleSyncFixedAssetDepreciation = (assetId: string) => {
    const target =
      fixedAssets.find((fa) => fa.id === assetId) ||
      syncKprDebtsToFixedAssets(fixedAssets, debts).find((fa) => fa.id === assetId);
    if (!target) return;

    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const synced = buildSyncedFixedAssetDepreciationAdjustment(target, debts, todayStr, {
      existingTransactions: transactions,
    });

    if (!synced.applied || !synced.adjustingTransaction || !synced.adjustment) {
      showToast({
        type: 'info',
        title: 'Tidak Ada Penyusutan Tertunda',
        message: `Penyusutan untuk "${target.name}" sudah tersinkronisasi sampai tanggal ${todayStr}.`,
      });
      return;
    }

    const lockedPeriod = findLockedClosingForDate(synced.adjustingTransaction.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Posting penyusutan bertanggal ${synced.adjustingTransaction.date} diblokir karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }

    setFixedAssets((prev) =>
      prev.some((fa) => fa.id === assetId)
        ? prev.map((fa) => (fa.id === assetId ? synced.updatedAsset : fa))
        : [...prev, synced.updatedAsset]
    );
    setTransactions((prev) => {
      if (prev.some((t) => t.id === synced.adjustingTransaction!.id)) return prev;
      return [synced.adjustingTransaction!, ...prev];
    });
    showToast({
      type: 'success',
      title: 'Penyusutan Aset Tetap Disinkronkan',
      message: `Penyusutan "${target.name}" sebesar ${formatCurrencyIDR(synced.adjustment.amount)} (${synced.depreciation.elapsedDays} hr) telah dicatat ke riwayat aset & jurnal penyesuaian.`,
      duration: 4500,
    });
  };

  const handleSyncAllFixedAssetDepreciations = () => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const syncedList = syncKprDebtsToFixedAssets(fixedAssets, debts, todayStr);
    const batch = buildBatchSyncedFixedAssetDepreciationAdjustments(syncedList, debts, todayStr, {
      existingTransactions: transactions,
    });

    if (batch.appliedCount === 0 || batch.newAdjustingTransactions.length === 0) {
      showToast({
        type: 'info',
        title: 'Semua Penyusutan Sudah Sinkron',
        message: `Tidak ada penyusutan tertunda untuk aset tetap bersaldo susut sampai tanggal ${todayStr}.`,
      });
      return;
    }

    const updatedById = new Map<string, FixedAsset>();
    batch.updatedAssets.forEach((asset) => {
      updatedById.set(asset.id, asset);
    });
    const modifiedIds = new Set<string>(
      batch.newAdjustingTransactions
        .map((tx) => tx.linkedFixedAssetId)
        .filter((id): id is string => Boolean(id))
    );

    setFixedAssets((prev) => {
      const existingIds = new Set(prev.map((a) => a.id));
      const merged = prev.map((a) => (modifiedIds.has(a.id) ? updatedById.get(a.id) || a : a));
      batch.updatedAssets.forEach((a) => {
        if (modifiedIds.has(a.id) && !existingIds.has(a.id)) {
          merged.push(a);
        }
      });
      return merged;
    });

    setTransactions((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const toAdd = batch.newAdjustingTransactions.filter((t) => !existingIds.has(t.id));
      return toAdd.length > 0 ? [...toAdd, ...prev] : prev;
    });

    showToast({
      type: 'success',
      title: `${batch.appliedCount} Jurnal Penyusutan Diposting`,
      message: `Total penyusutan sebesar ${formatCurrencyIDR(batch.totalDepreciationPosted)} telah dicatat ke jurnal non-kas (Dr 5960 / Cr 1690) dan nilai buku diperbarui.`,
      duration: 5000,
    });
  };

  // Debt tracker handlers

  const handleUpdateCreditAccountDetails = (
    accountId: string,
    updates: { startingBalance?: number; initialDebt?: number; openingDate?: string; name?: string }
  ) => {
    setAccounts((prev) =>
      prev.map((acc) => {
        if (acc.id !== accountId) return acc;
        const safeStart = updates.startingBalance !== undefined ? normalizeAbsAmount(updates.startingBalance) : acc.startingBalance;
        const safeDebt = updates.initialDebt !== undefined ? normalizeAbsAmount(updates.initialDebt) : acc.initialDebt;
        const safeDate = updates.openingDate !== undefined ? updates.openingDate : acc.openingDate;
        const safeName = updates.name !== undefined ? updates.name : acc.name;
        const creditAccount = isCreditAccount(acc);
        const prevStart = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance);
        const prevInitDebt = normalizeAbsAmount(acc.initialDebt ?? 0);
        const nextInitDebt = creditAccount ? normalizeAbsAmount(safeDebt ?? prevInitDebt) : 0;
        const deltaStart = safeStart - prevStart;
        const deltaInitDebt = nextInitDebt - prevInitDebt;
        const nextCurrentBalance = creditAccount
          ? acc.currentBalance + deltaStart - deltaInitDebt
          : acc.currentBalance + deltaStart;
        const nextUsedLimit = creditAccount
          ? Math.max(0, safeStart - nextCurrentBalance)
          : acc.usedLimit;
        return {
          ...acc,
          name: safeName,
          startingBalance: safeStart,
          currentBalance: nextCurrentBalance,
          creditLimit: creditAccount ? safeStart : acc.creditLimit,
          initialDebt: creditAccount ? nextInitDebt : acc.initialDebt,
          usedLimit: nextUsedLimit,
          openingDate: safeDate,
          openingBalanceEntryId: acc.openingBalanceEntryId || `opening-${acc.id}`,
        };
      })
    );
  };

  const handleAddDebt = (
    newDebt: Omit<Debt, 'id'>,
    bankLink?:
      | string
      | {
        accountId: string;
        linkAccount?: boolean;
        disbursementMode?: 'cash' | 'direct_asset' | 'direct_expense';
        disbursementCoaCode?: string;
        transactionType?: 'income' | 'expense';
        postKprInitialCostsToJournal?: boolean;
        disbursementCashAmount?: number;
      }
  ) => {
    const normalizedDebtBalance = normalizeAbsAmount(newDebt.balance);
    const normalizedDebtMinPayment = normalizeAbsAmount(newDebt.minPayment);
    const normalizedDownPayment = normalizeAbsAmount(newDebt.downPayment);
    const debtStartDate = newDebt.startDate || toLocalYYYYMMDD();
    const lockedDebtPeriod = findLockedClosingForDate(debtStartDate, monthlyClosings);
    if (lockedDebtPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedDebtPeriod.closingNumber} Terkunci`,
        message: `Pencatatan utang baru bertanggal ${debtStartDate} diblokir karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }
    const debtId = generateUniqueId('debt');
    recordAuditEvent({
      domain: 'debt',
      action: 'debt.created',
      summary: `Mencatat fasilitas utang "${newDebt.name}" sebesar ${formatCurrencyIDR(normalizedDebtBalance)}.`,
      entityId: debtId,
      metadata: {
        category: newDebt.category,
        balance: normalizedDebtBalance,
        interestRate: newDebt.interestRate,
      },
    });
    const d: Debt = {
      ...newDebt,
      balance: normalizedDebtBalance,
      minPayment: normalizedDebtMinPayment,
      ...(newDebt.downPayment !== undefined ? { downPayment: normalizedDownPayment } : {}),
      id: debtId,
    };
    setDebts((prev) => [...prev, d]);

    const shouldLinkAccount =
      typeof bankLink === 'string'
        ? Boolean(bankLink.trim())
        : Boolean(bankLink?.accountId && bankLink.linkAccount !== false);

    const resolvedAccountId = shouldLinkAccount
      ? typeof bankLink === 'string'
        ? bankLink
        : bankLink?.accountId
      : undefined;

    const shouldPostKprInitialCosts =
      typeof bankLink === 'object' && Boolean(bankLink?.postKprInitialCostsToJournal);

    if (resolvedAccountId) {
      const targetAcc = accounts.find((a) => a.id === resolvedAccountId);
      if (targetAcc) {
        const todayStr = toLocalYYYYMMDD();
        const isKprDebt = newDebt.category === 'KPR / Properti' || Boolean(newDebt.kprScheme);
        const bankCoa = getAccountCoaMapping(targetAcc, coaList);
        const effKprCoa = resolveEffectiveKprCoaMapping(kprCoaMapping, newDebt.kprCoaSnapshot);

        const disbursementMode: 'cash' | 'direct_asset' | 'direct_expense' =
          typeof bankLink === 'object' && bankLink?.disbursementMode
            ? bankLink.disbursementMode
            : typeof bankLink === 'object' && bankLink?.transactionType === 'income'
              ? 'cash'
              : isKprDebt ? 'direct_asset' : 'cash';

        const isDirect = disbursementMode === 'direct_asset' || disbursementMode === 'direct_expense';
        const disbursementCoaCode =
          typeof bankLink === 'object' && bankLink?.disbursementCoaCode
            ? bankLink.disbursementCoaCode
            : isKprDebt
              ? effKprCoa.propertyAssetCode
              : disbursementMode === 'direct_asset'
                ? '1610'
                : disbursementMode === 'direct_expense'
                  ? '5900'
                  : undefined;

        const liabilityCode = isKprDebt ? effKprCoa.principalLiabilityCode : '2300';
        const primaryDebitCode = isDirect
          ? (disbursementCoaCode || (isKprDebt ? effKprCoa.propertyAssetCode : '1610'))
          : bankCoa.code;

        const resolvedCashDisbursementAmount =
          !isDirect &&
            typeof bankLink === 'object' &&
            typeof bankLink.disbursementCashAmount === 'number' &&
            bankLink.disbursementCashAmount > 0
            ? normalizeAbsAmount(bankLink.disbursementCashAmount)
            : normalizedDebtBalance;

        const primaryTx: Transaction = {
          id: generateUniqueId('tx-debt'),
          date: todayStr,
          accountId: targetAcc.id,
          type: 'income',
          category: isKprDebt
            ? effKprCoa.disbursementIncomeCategory || 'Pencairan KPR'
            : 'Penerimaan Utang Baru',
          description: isDirect
            ? isKprDebt
              ? `Pencairan KPR: ${newDebt.name} (Langsung Perolehan Properti)`
              : `Pencairan Pinjaman: ${newDebt.name} (Diteruskan langsung untuk ${disbursementMode === 'direct_asset' ? 'aset' : 'biaya'})`
            : isKprDebt
              ? `Pencairan KPR: ${newDebt.name} ke ${targetAcc.name}`
              : resolvedCashDisbursementAmount !== normalizedDebtBalance
                ? `Pencairan Bersih ${newDebt.name} ke ${targetAcc.name} (Total kewajiban ${formatCurrencyIDR(normalizedDebtBalance)})`
                : `Pencairan Pinjaman: ${newDebt.name} ke ${targetAcc.name}`,
          amount: resolvedCashDisbursementAmount,
          linkedDebtId: debtId,
          linkedDebtAction: 'create',
          debtDisbursementMode: disbursementMode,
          debtDisbursementCoaCode: isDirect ? primaryDebitCode : undefined,
          coaDebitCode: primaryDebitCode,
          coaCreditCode: liabilityCode,
        };

        const generatedTxs: Transaction[] = [primaryTx];
        // If upfront loan disbursement admin/provision fee was deducted from loan proceeds,
        // post companion non-cash direct_expense tx (Dr 5910 / Cr 2300) so GL Liability === Principal on Day 0.
        const upfrontLoanFeeDiff = !isDirect
          ? Math.round(normalizedDebtBalance - resolvedCashDisbursementAmount)
          : 0;
        if (upfrontLoanFeeDiff > 0) {
          generatedTxs.push({
            id: generateUniqueId('tx-debt-fee'),
            date: todayStr,
            accountId: targetAcc.id,
            type: 'income',
            category: 'Biaya Admin & Provisi Pinjaman',
            description: `Biaya Admin Pencairan Pinjaman (Potong Plafon): ${newDebt.name}`,
            amount: upfrontLoanFeeDiff,
            linkedDebtId: debtId,
            linkedDebtAction: 'create',
            debtDisbursementMode: 'direct_expense',
            debtDisbursementCoaCode: '5910',
            coaDebitCode: '5910',
            coaCreditCode: liabilityCode,
          });
        }
        let totalInitialCashOutflow = 0;

        if (isKprDebt && shouldPostKprInitialCosts) {
          const dpAmount = Math.round(normalizedDownPayment);
          if (dpAmount > 0) {
            generatedTxs.push({
              id: generateUniqueId('tx-kpr-dp'),
              date: todayStr,
              accountId: targetAcc.id,
              type: 'expense',
              category: 'Uang Muka (DP) KPR',
              description: `Uang Muka (DP) Properti KPR: ${newDebt.name}`,
              amount: dpAmount,
              linkedDebtId: debtId,
              coaDebitCode: effKprCoa.propertyAssetCode,
              coaCreditCode: bankCoa.code,
            });
            totalInitialCashOutflow += dpAmount;
          }

          if (newDebt.kprFeesSummary) {
            const provisiLegalFee = Math.round(
              normalizeAbsAmount(newDebt.kprFeesSummary.provisiFee) +
              normalizeAbsAmount(newDebt.kprFeesSummary.adminFee) +
              normalizeAbsAmount(newDebt.kprFeesSummary.appraisalFee) +
              normalizeAbsAmount(newDebt.kprFeesSummary.notaryAjbFee)
            );
            if (provisiLegalFee > 0) {
              generatedTxs.push({
                id: generateUniqueId('tx-kpr-admin'),
                date: todayStr,
                accountId: targetAcc.id,
                type: 'expense',
                category: 'Biaya Provisi & Admin KPR',
                description: `Biaya Provisi, Admin, Appraisal & Notaris KPR: ${newDebt.name}`,
                amount: provisiLegalFee,
                linkedDebtId: debtId,
                coaDebitCode: effKprCoa.provisiAdminLegalCode,
                coaCreditCode: bankCoa.code,
              });
              totalInitialCashOutflow += provisiLegalFee;
            }

            const taxInsuranceFee = Math.round(
              normalizeAbsAmount(newDebt.kprFeesSummary.bphtbTax) +
              normalizeAbsAmount(newDebt.kprFeesSummary.insuranceFee)
            );
            if (taxInsuranceFee > 0) {
              generatedTxs.push({
                id: generateUniqueId('tx-kpr-tax'),
                date: todayStr,
                accountId: targetAcc.id,
                type: 'expense',
                category: 'Pajak Properti (BPHTB & PBB)',
                description: `BPHTB & Asuransi Akad KPR: ${newDebt.name}`,
                amount: taxInsuranceFee,
                linkedDebtId: debtId,
                coaDebitCode: effKprCoa.taxInsuranceCode,
                coaCreditCode: bankCoa.code,
              });
              totalInitialCashOutflow += taxInsuranceFee;
            }
          }
        }

        setTransactions((prev) => [...generatedTxs, ...prev]);
        setAccounts((prevAccounts) =>
          applyTransactionsToAccounts(prevAccounts, generatedTxs, 'apply')
        );

        const initialFeeNote =
          totalInitialCashOutflow > 0
            ? ` + ${generatedTxs.length - 1} jurnal COA DP & biaya akad (${formatCurrencyIDR(totalInitialCashOutflow)})`
            : '';

        showToast({
          type: 'success',
          title: 'Hutang & Rekening Tersinkronisasi',
          message: isDirect
            ? `Hutang "${newDebt.name}" dicatat dan diteruskan langsung ke ${disbursementMode === 'direct_asset' ? 'aset' : 'biaya'} (${formatCurrencyIDR(normalizedDebtBalance)})${initialFeeNote}. Saldo kas fisik ${targetAcc.name} tidak berubah.`
            : resolvedCashDisbursementAmount !== normalizedDebtBalance
              ? `Hutang "${newDebt.name}" dicatat (${formatCurrencyIDR(normalizedDebtBalance)}) dan dana cair bersih ${formatCurrencyIDR(resolvedCashDisbursementAmount)} masuk ke ${targetAcc.name}${initialFeeNote}.`
              : `Hutang "${newDebt.name}" dicatat dan dana cair sebesar ${formatCurrencyIDR(normalizedDebtBalance)} masuk ke ${targetAcc.name}${initialFeeNote}.`,
          duration: 4500,
        });
      } else {
        showToast({
          type: 'warning',
          title: 'Akun Terhubung Tidak Ditemukan',
          message: `Hutang "${newDebt.name}" disimpan, namun akun bank tujuan tidak ditemukan untuk sinkronisasi saldo.`,
          duration: 5000,
        });
      }
    }
  };

  const handleDeleteDebt = (id: string) => {
    const targetDebt = debts.find((d) => d.id === id);
    setDebts((prev) => prev.filter((d) => d.id !== id));
    recordAuditEvent({
      domain: 'debt',
      action: 'debt.deleted',
      severity: 'warning',
      summary: `Menghapus data utang "${targetDebt?.name || id}".`,
      entityId: id,
    });
  };

  // Adjusting entries handlers with Period Lock AC3 and immutable reversal
  const handleApplyAdjustingEntries = (entries: AdjustingEntryDraft[]) => {
    if (!entries || entries.length === 0) return;

    const newTxs: Transaction[] = [];
    const invDepTotals = new Map<string, number>();
    const debtInterestTotals = new Map<string, number>();
    let blockedLockedCount = 0;

    entries.forEach((entry) => {
      const normalizedAdjAmt = normalizeAbsAmount(entry.adjustmentAmount);
      if (normalizedAdjAmt <= 0) return;
      if (findLockedClosingForDate(entry.cutoffDate, monthlyClosings)) {
        blockedLockedCount += 1;
        return;
      }
      const isDep = entry.type === 'investment_depreciation';

      newTxs.push({
        id: generateUniqueId('tx-adj'),
        date: entry.cutoffDate,
        accountId: '',
        type: 'expense',
        category: isDep ? 'Depresiasi Aset Investasi' : 'Akrual Bunga Utang',
        description: isDep
          ? `[Penyesuaian Non-Kas] Depresiasi ${entry.targetName} (${entry.durationDays} hr @ ${entry.annualRatePct}%/thn)`
          : `[Penyesuaian Non-Kas] Akrual Bunga ${entry.targetName} (${entry.durationDays} hr @ ${entry.annualRatePct}% APR)`,
        amount: normalizedAdjAmt,
        isAdjustment: true,
        adjustmentType: entry.type,
        adjustmentPeriodKey: entry.periodKey,
        adjustmentRatePct: entry.annualRatePct,
        adjustmentDurationDays: entry.durationDays,
        coaDebitCode: entry.coaDebitCode,
        coaCreditCode: entry.coaCreditCode,
        ...(isDep
          ? { linkedInvestmentId: entry.targetId }
          : { linkedDebtId: entry.targetId }),
      });

      if (isDep) {
        invDepTotals.set(entry.targetId, (invDepTotals.get(entry.targetId) || 0) + normalizedAdjAmt);
      } else {
        debtInterestTotals.set(entry.targetId, (debtInterestTotals.get(entry.targetId) || 0) + normalizedAdjAmt);
      }
    });

    if (blockedLockedCount > 0) {
      showToast({
        type: 'warning',
        title: 'Penyesuaian di Periode Terkunci Diblokir',
        message: `${blockedLockedCount} entri penyesuaian jatuh pada periode yang sudah ditutup (Done). Buka kembali periode terlebih dahulu untuk mempostingnya.`,
        duration: 6000,
      });
    }

    if (newTxs.length === 0) return;

    setTransactions((prev) => [...newTxs, ...prev]);

    if (invDepTotals.size > 0) {
      setInvestments((prevInv) =>
        prevInv.map((inv) => {
          const depAmt = invDepTotals.get(inv.id);
          if (!depAmt) return inv;
          const nextBal = Math.max(0, inv.balance - depAmt);
          const qty = inv.quantity ?? inv.units ?? 0;
          const nextUnitPrice = qty > 0 ? nextBal / qty : inv.currentUnitPrice ?? inv.unitPrice;
          return {
            ...inv,
            balance: nextBal,
            ...(qty > 0 ? { unitPrice: nextUnitPrice, currentUnitPrice: nextUnitPrice } : {}),
          };
        })
      );
    }

    if (debtInterestTotals.size > 0) {
      setDebts((prevDebts) =>
        prevDebts.map((debt) => {
          const accAmt = debtInterestTotals.get(debt.id);
          if (!accAmt) return debt;
          return {
            ...debt,
            balance: debt.balance + accAmt,
          };
        })
      );
    }

    showToast({
      type: 'success',
      title: 'Jurnal Penyesuaian Diterapkan',
      message: `${newTxs.length} jurnal non-kas berhasil diposting dan nilai aset investasi / utang pada Neraca telah disinkronkan.`,
      duration: 4500,
    });
  };

  /**
   * AC3 Audit-Grade Immutable Reversing Entry:
   * Never deletes the original adjusting entry; posts a balanced reversing journal instead
   * entry with swapped COA Debit/Credit codes and restores the linked asset/debt balance.
   */
  const handleReverseAdjustingEntry = (txId: string) => {
    const target = transactions.find((t) => t.id === txId && t.isAdjustment);
    if (!target) return;

    if (target.adjustmentType === 'reversal') {
      showToast({
        type: 'warning',
        title: 'Sudah Berupa Jurnal Pembalik',
        message: 'Entri ini adalah jurnal pembalik yang bersifat permanen demi jejak audit.',
      });
      return;
    }

    const alreadyReversed = transactions.some((t) => t.reversalOfTxId === target.id);
    if (alreadyReversed) {
      showToast({
        type: 'info',
        title: 'Sudah Pernah Dibalikkan',
        message: 'Jurnal penyesuaian ini sudah memiliki jurnal pembalik aktif di buku besar.',
      });
      return;
    }

    // If original period is locked, date the reversing entry in the current open period (today)
    const todayStr = toLocalYYYYMMDD();
    const targetIsLocked = Boolean(findLockedClosingForDate(target.date, monthlyClosings));
    const reversalDate = targetIsLocked ? todayStr : target.date;
    const lockedReversalPeriod = findLockedClosingForDate(reversalDate, monthlyClosings);
    if (lockedReversalPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedReversalPeriod.closingNumber} Terkunci`,
        message: `Tidak dapat memposting jurnal pembalik bertanggal ${reversalDate} karena periode sudah ditutup (Done).`,
        duration: 5000,
      });
      return;
    }

    const safeAmt = normalizeAbsAmount(target.amount);
    const swappedDebit = target.coaCreditCode || (target.adjustmentType === 'investment_depreciation' ? '1590' : '2390');
    const swappedCredit = target.coaDebitCode || (target.adjustmentType === 'investment_depreciation' ? '5950' : '5810');

    const reversingTx: Transaction = {
      id: generateUniqueId('tx-rev'),
      date: reversalDate,
      accountId: target.accountId || '',
      type: target.type === 'expense' ? 'income' : 'expense',
      category: `Pembalik: ${target.category}`,
      description: `[Jurnal Pembalik atas ${target.id}] ${target.description}`,
      amount: safeAmt,
      isAdjustment: true,
      adjustmentType: 'reversal',
      reversalOfTxId: target.id,
      adjustmentPeriodKey: reversalDate.slice(0, 7),
      coaDebitCode: swappedDebit,
      coaCreditCode: swappedCredit,
      ...(target.linkedInvestmentId ? { linkedInvestmentId: target.linkedInvestmentId } : {}),
      ...(target.linkedDebtId ? { linkedDebtId: target.linkedDebtId } : {}),
    };

    setTransactions((prev) => [reversingTx, ...prev]);

    if (target.adjustmentType === 'investment_depreciation' && target.linkedInvestmentId) {
      setInvestments((prevInv) =>
        prevInv.map((inv) => {
          if (inv.id !== target.linkedInvestmentId) return inv;
          const restoredBal = inv.balance + safeAmt;
          const qty = inv.quantity ?? inv.units ?? 0;
          const nextUnitPrice = qty > 0 ? restoredBal / qty : inv.currentUnitPrice ?? inv.unitPrice;
          return {
            ...inv,
            balance: restoredBal,
            ...(qty > 0 ? { unitPrice: nextUnitPrice, currentUnitPrice: nextUnitPrice } : {}),
          };
        })
      );
    } else if (target.adjustmentType === 'debt_interest_accrual' && target.linkedDebtId) {
      setDebts((prevDebts) =>
        prevDebts.map((d) =>
          d.id === target.linkedDebtId
            ? { ...d, balance: Math.max(0, d.balance - safeAmt) }
            : d
        )
      );
    } else if (target.adjustmentType === 'fixed_asset_depreciation' && target.linkedFixedAssetId) {
      setFixedAssets((prevAssets) =>
        prevAssets.map((fa) => {
          if (fa.id !== target.linkedFixedAssetId) return fa;
          const remainingAdjustments = (fa.manualAdjustments || []).filter(
            (adj) =>
              adj.id !== target.linkedFixedAssetAdjustmentId &&
              !(adj.isAutoYearEnd && target.adjustmentPeriodKey && adj.periodKey === target.adjustmentPeriodKey)
          );
          const restoredRateEffectiveDate =
            fa.rateEffectiveDate === target.date
              ? target.previousRateEffectiveDate || fa.acquisitionDate
              : fa.rateEffectiveDate;
          return {
            ...fa,
            manualAdjustments: remainingAdjustments,
            rateEffectiveDate: restoredRateEffectiveDate,
          };
        })
      );
    } else if (
      target.adjustmentType === 'reconciliation' &&
      Boolean(target.reconciliationEvidenceReference?.trim()) &&
      Boolean(target.reconciliationEvidenceConfirmedAt) &&
      target.accountId
    ) {
      const reconDelta = target.type === 'income' ? safeAmt : -safeAmt;
      setAccounts((prevAccounts) =>
        prevAccounts.map((acc) =>
          acc.id === target.accountId
            ? applyAccountBalanceChange(acc, -reconDelta)
            : acc
        )
      );
    }

    showToast({
      type: 'info',
      title: 'Jurnal Pembalik Diposting (Immutable)',
      message: `Jurnal pembalik bertanggal ${reversalDate} (${swappedDebit} / ${swappedCredit}) diposting untuk membalikkan "${target.description}" tanpa menghapus jejak audit asli.`,
      duration: 5000,
    });
  };

  const handlePostAuditJournalTransaction = (txData: Omit<Transaction, 'id'>): boolean => {
    const lockedPeriod = findLockedClosingForDate(txData.date, monthlyClosings);
    if (lockedPeriod) {
      showToast({
        type: 'warning',
        title: `Periode ${lockedPeriod.closingNumber} Terkunci`,
        message: `Jurnal bertanggal ${txData.date} diblokir karena periode ${lockedPeriod.periodKey} sudah ditutup (Done).`,
        duration: 5000,
      });
      return false;
    }
    const newTx: Transaction = {
      ...txData,
      id: generateUniqueId('tx-audit'),
      amount: normalizeAbsAmount(txData.amount),
    };
    setTransactions((prev) => [newTx, ...prev]);
    // If subledger posting hits a mapped cash/bank account directly, keep account balance in sync with GL
    if (newTx.adjustmentType === 'subledger_posting' && newTx.accountId) {
      const matchedAcc = accounts.find((a) => a.id === newTx.accountId);
      if (matchedAcc) {
        const accCoaCode = getAccountCoaMapping(matchedAcc, coaList).code;
        if (newTx.coaDebitCode === accCoaCode || newTx.coaCreditCode === accCoaCode) {
          const delta = newTx.coaDebitCode === accCoaCode ? newTx.amount : -newTx.amount;
          setAccounts((prevAccounts) =>
            prevAccounts.map((acc) =>
              acc.id === matchedAcc.id ? applyAccountBalanceChange(acc, delta) : acc
            )
          );
        }
      }
    }
    return true;
  };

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
      setDayBookEntries([]);
      setTdsBookingPayments([]);
      setPartyReconciliations([]);
      setPettyCashEntries([]);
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
          dayBookEntries: [],
          tdsBookingPayments: [],
          partyReconciliations: [],
          pettyCashEntries: [],
          userFullName: currentUser.fullName,
          username: currentUser.username
        };

        lastPgSyncSignatureRef.current = `${activeUserId}:${JSON.stringify(cleanPayload)}`;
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
    setDayBookEntries([]);
    setTdsBookingPayments([]);
    setPartyReconciliations([]);
    setPettyCashEntries([]);
    hydrateMasterCoaAndLogs(DEFAULT_COA_LIST, [], false);
    setCoaList([...DEFAULT_COA_LIST]);
    setMasterChangeLogs([]);
    setShowLogoutModal(false);
    setMobileMenuOpen(false);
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
      setActiveTab('accounts');
      scrollWorkspaceToTop();
      return;
    }
    if (payload.kind === 'open-coa') {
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
                  <span className="truncate">{group.groupName}</span>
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

        {/* Help Onboarding Trigger */}
        <div className="px-3.5 pb-2.5 pt-1 shrink-0">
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
              {activeTab === 'reports' && 'Laporan Keuangan (PSAK)'}
              {activeTab === 'ai-analysis' && 'Analisis Pengeluaran'}
              {activeTab === 'master-categories' && 'Master Kategori & COA'}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setIsGlobalSearchOpen(true)}
              aria-label="Buka pencarian global (Ctrl+K)"
              className="inline-flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 transition text-xs font-semibold cursor-pointer"
            >
              <Search className="h-3.5 w-3.5 text-slate-500 shrink-0" />
              <span className="hidden md:inline">Cari transaksi, COA, laporan...</span>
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
              {NAV_GROUPS.map((group) => (
                <div key={group.groupName} className="space-y-1">
                  <div className="px-2 py-1 text-xs font-extrabold text-slate-400 uppercase tracking-wider border-b border-slate-800/80 mb-1">
                    {group.groupName}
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
                    uiMode="advanced"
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
                    uiMode="advanced"
                    onAddTransaction={handleAddTransaction}
                    onBatchImportTransactions={handleBatchImportTransactions}
                    onDeleteTransaction={handleDeleteTransaction}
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
                    uiMode="advanced"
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
                      uiMode="advanced"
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
                    dayBookEntries={dayBookEntries}
                    tdsBookingPayments={tdsBookingPayments}
                    partyReconciliations={partyReconciliations}
                    pettyCashEntries={pettyCashEntries}
                    onUpdateMonthlyClosings={setMonthlyClosings}
                    onUpdateSourceDocuments={setSourceDocuments}
                    onUpdateAuditPreparationItems={setAuditPreparationItems}
                    onUpdateDayBookEntries={setDayBookEntries}
                    onUpdateTdsBookingPayments={setTdsBookingPayments}
                    onUpdatePartyReconciliations={setPartyReconciliations}
                    onUpdatePettyCashEntries={setPettyCashEntries}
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
                    uiMode="advanced"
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
                    uiMode="advanced"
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
          <p>Nusantara Wealth · Manajemen Keuangan &amp; Pembukuan PSAK</p>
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
                dayBookEntries,
                tdsBookingPayments,
                partyReconciliations,
                pettyCashEntries,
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

