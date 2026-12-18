import React, { Suspense, lazy, useState } from 'react';
import { logger } from '../utils/logger';
import { apiFetch } from '../apiClient';
import { motion, AnimatePresence } from 'motion/react';
import { Transaction, Account, TransactionType, ReceiptType, CategoryBudget, Debt, InvestmentAsset, RecurringTransaction, KprCoaMappingConfig, AppUiMode, CategorizationRule, CurrencyCode } from '../types';
import {
  CategoryNode,
  flattenCategoryHierarchy,
  getUnifiedCategoryOptionsForType,
  groupUnifiedCategoryOptions,
  resolveCategoryCoaInfo,
} from '../categoryHierarchy';
import { FormattedNumberInput } from './FormattedNumberInput';
import { AiCategorizationAssistantPanel } from './AiCategorizationAssistantPanel';
import { AccountBrandBadge, CategoryIconBadge } from './FinanceIcons';
import type { ImportedTransactionInput } from './BankStatementImportModal';
import { BulkTransactionToolbar, ReimbursementTrackerPanel } from './ReimbursementAndBulkToolbar';
import { MobileTransactionCardList } from './MobileTransactionCardList';
import { UnifiedQuickBillsPanel, UnifiedQuickTransferPanel } from './UnifiedQuickBillsPanel';
import { BulkEditTransactionPatch, matchCategorizationRule } from '../utils/smartWorkflowEngine';
import {
  convertToIdr,
  formatCurrencyAmount,
  getFxRateToIdr,
  SUPPORTED_CURRENCIES,
} from '../utils/currencyFxEngine';
import {
  buildUpcomingObligations,
  QUICK_NOMINAL_PRESETS,
  QuickAddMode,
} from '../utils/quickAddEngine';
import type { ResolvedStatementFormat } from '../utils/statementImporter';
import { useServerTransactionPagination } from '../hooks/useServerTransactionPagination';
import { PlusCircle, ArrowLeftRight, Trash2, Calendar, FileText, DollarSign, ArrowUpRight, ArrowDownLeft, Wallet, Percent, Search, AlertTriangle, ShieldCheck, Repeat, Play, Power, Clock, CheckCircle2, RefreshCw, Coins, Info, Filter, SlidersHorizontal, CheckSquare, Square, X, RotateCcw, ChevronDown, ChevronUp, Tag, TrendingUp, Bell, BellRing, Award, Layers, Home, Download, Upload, Camera, Wand2, Pencil } from 'lucide-react';
import { getStoredCoaList, getAccountCoaMapping, AccountCOA } from '../coaUtils';

const BankStatementImportModal = lazy(() =>
  import('./BankStatementImportModal').then((m) => ({ default: m.BankStatementImportModal }))
);
const AutoCategorizationRulesModal = lazy(() =>
  import('./AutoCategorizationRulesModal').then((m) => ({ default: m.AutoCategorizationRulesModal }))
);
const ReceiptAttachmentModal = lazy(() =>
  import('./ReceiptAttachmentModal').then((m) => ({ default: m.ReceiptAttachmentModal }))
);

export interface TransactionEntryIntent {
  mode: QuickAddMode;
  detailExpanded?: boolean;
  nonce: number;
}
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  MasterReferenceCatalog,
} from '../utils/masterReferenceCatalog';
import { DEFAULT_KPR_COA_MAPPING, resolveEffectiveKprCoaMapping, resolveTransactionCoaCodes } from '../utils/kprPresets';
import { showToast } from '../utils/toast';
import { downloadCurrentMonthTransactionsSummaryCSV } from '../utils/exportMonthlyTransactionsCsv';
import {
  applyAccountBalanceChange,
  applyCreditBillPayment,
  calculateKprInstallmentBreakdown,
  getAccountCreditBill,
  getTransactionAccountDelta,
  isCreditAccount,
  normalizeAbsAmount,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import { isGoldInvestmentAsset } from '../utils/goldPricing';
import { maskSensitiveAccountNumber } from '../utils/localAccountNumberVault';
import { buildUnifiedDebts } from '../utils/unifiedDebts';
import type { TransactionEditPatch } from '../utils/transactionEditAndUndo';
import { TransactionEditModal } from './TransactionEditModal';

interface TransactionsTabProps {
  transactions: Transaction[];
  accounts: Account[];
  budgets: CategoryBudget[];
  debts: Debt[];
  investments: InvestmentAsset[];
  recurringTransactions?: RecurringTransaction[];
  masterCategories?: CategoryNode[];
  coaList?: AccountCOA[];
  referenceCatalog?: MasterReferenceCatalog;
  kprCoaMapping?: KprCoaMappingConfig;
  preselectedPayDebtId?: string | null;
  onClearPreselectedPayDebt?: () => void;
  entryIntent?: TransactionEntryIntent | null;
  onClearEntryIntent?: () => void;
  initialSearchQuery?: string | null;
  onClearInitialSearchQuery?: () => void;
  fxRates?: Record<string, number>;
  uiMode?: AppUiMode;
  onAddTransaction: (tx: Omit<Transaction, 'id'> & {
    linkedDebtId?: string;
    linkedDebtAction?: 'create' | 'pay';
    linkedInvestmentId?: string;
    linkedInvestmentAction?: 'buy' | 'sell';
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
  }) => boolean | void;
  onBatchImportTransactions?: (
    rows: ImportedTransactionInput[],
    meta: { sourceFormat: ResolvedStatementFormat; accountId: string }
  ) => { importedCount: number; blockedCount: number };
  onDeleteTransaction: (id: string) => void;
  onEditTransaction?: (txId: string, patch: TransactionEditPatch) => { ok: boolean; error?: string };
  onTransferFunds: (
    amount: number,
    fromAccountId: string,
    toAccountId: string,
    description: string,
    options?: {
      adminFee?: number;
      date?: string;
    }
  ) => boolean | void;
  onSettleRecurringBill?: (
    recurringId: string,
    overrides?: { amount?: number; accountId?: string; date?: string }
  ) => boolean | void;
  onAddRecurringTransaction?: (rec: Omit<RecurringTransaction, 'id'>) => void;
  onUpdateRecurringTransaction?: (rec: RecurringTransaction) => void;
  onDeleteRecurringTransaction?: (id: string) => void;
  onToggleRecurringTransaction?: (id: string) => void;
  onManualRunRecurring?: (id: string) => void;
  onBatchUpdateCategories?: (updates: { id: string; category: string }[]) => void;
  categorizationRules?: CategorizationRule[];
  onUpdateCategorizationRules?: (nextRules: CategorizationRule[]) => void;
  onApplyRulesRetroactively?: () => number;
  onBulkEditTransactions?: (selectedIds: string[], patch: BulkEditTransactionPatch) => number;
  onBulkDeleteTransactions?: (selectedIds: string[]) => number;
  onSettleReimbursement?: (sourceTx: Transaction, receivingAccountId: string) => void;
  onSaveTransactionReceipt?: (
    txId: string,
    receipt: {
      receiptImageDataUrl?: string;
      receiptStorageKey?: string;
      receiptStorageProvider?: 'inline_base64' | 'server_blob' | 'r2' | 's3' | 'local_encrypted';
      receiptFileName?: string;
      receiptAttachedAt?: string;
      receiptNote?: string;
    }
  ) => void;
}

export const TransactionsTab: React.FC<TransactionsTabProps> = ({
  transactions,
  accounts,
  budgets,
  debts = [],
  investments = [],
  recurringTransactions = [],
  masterCategories = [],
  coaList,
  referenceCatalog = DEFAULT_MASTER_REFERENCE_CATALOG,
  kprCoaMapping = DEFAULT_KPR_COA_MAPPING,
  preselectedPayDebtId = null,
  onClearPreselectedPayDebt,
  entryIntent = null,
  onClearEntryIntent,
  initialSearchQuery = null,
  onClearInitialSearchQuery,
  fxRates,
  uiMode = 'advanced',
  onAddTransaction,
  onBatchImportTransactions,
  onDeleteTransaction,
  onEditTransaction,
  onTransferFunds,
  onSettleRecurringBill,
  onAddRecurringTransaction,
  onUpdateRecurringTransaction,
  onDeleteRecurringTransaction,
  onToggleRecurringTransaction,
  onManualRunRecurring,
  onBatchUpdateCategories,
  categorizationRules = [],
  onUpdateCategorizationRules,
  onApplyRulesRetroactively,
  onBulkEditTransactions,
  onBulkDeleteTransactions,
  onSettleReimbursement,
  onSaveTransactionReceipt,
}) => {
  const [isStatementImportOpen, setIsStatementImportOpen] = useState(false);
  const [isAutoRulesModalOpen, setIsAutoRulesModalOpen] = useState(false);
  const [receiptModalTx, setReceiptModalTx] = useState<Transaction | null>(null);
  const [selectedTxIds, setSelectedTxIds] = useState<Set<string>>(new Set());
  const [editingTx, setEditingTx] = useState<Transaction | null>(null);
  const [unifiedTab, setUnifiedTab] = useState<QuickAddMode>('expense');
  const [isDetailExpanded, setIsDetailExpanded] = useState<boolean>(false);
  const [showNaturalLanguageInput, setShowNaturalLanguageInput] = useState<boolean>(false);
  const [inputCurrency, setInputCurrency] = useState<CurrencyCode>('IDR');
  const [isReimbursable, setIsReimbursable] = useState<boolean>(false);
  const [reimbursementCounterparty, setReimbursementCounterparty] = useState<string>('');
  const upcomingBillsCount = React.useMemo(
    () =>
      buildUpcomingObligations({
        recurringTransactions,
        debts,
        accounts,
        transactions,
      }).length,
    [recurringTransactions, debts, accounts, transactions]
  );
  // Single source of truth for explicit debts + active credit/PayLater bills
  const allDebts = React.useMemo(
    () => buildUnifiedDebts(debts, accounts, { activeOnly: true, appendBillSuffix: true }),
    [debts, accounts]
  );

  // Helper function: Calculate days until due for recurring transactions
  const getDaysUntilDue = (dayOfMonth: number) => {
    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const todayDate = now.getDate();

    const lastDayThisMonth = new Date(currentYear, currentMonth + 1, 0).getDate();
    const validDayThisMonth = Math.min(dayOfMonth, lastDayThisMonth);

    let targetDate = new Date(currentYear, currentMonth, validDayThisMonth);
    const startOfToday = new Date(currentYear, currentMonth, todayDate);

    if (targetDate.getTime() < startOfToday.getTime()) {
      const lastDayNextMonth = new Date(currentYear, currentMonth + 2, 0).getDate();
      const validDayNextMonth = Math.min(dayOfMonth, lastDayNextMonth);
      targetDate = new Date(currentYear, currentMonth + 1, validDayNextMonth);
    }

    const diffMs = targetDate.getTime() - startOfToday.getTime();
    return Math.round(diffMs / (1000 * 60 * 60 * 24));
  };

  const handleEnablePushNotifications = async () => {
    if (!('Notification' in window)) {
      showToast({
        type: 'warning',
        title: 'Tidak Didukung Browser',
        message: 'Browser Anda tidak mendukung Web Notification API.',
      });
      return;
    }

    try {
      const perm = await Notification.requestPermission();
      if (perm === 'granted') {
        showToast({
          type: 'success',
          title: 'Pemberitahuan Push Aktif',
          message: 'Pengingat otomatis akan dikirim saat tagihan rutin jatuh tempo dalam 3 hari.',
        });
        
        if ('serviceWorker' in navigator) {
          const payload = {
            type: 'CHECK_RECURRING_DUE',
            recurringTransactions
          };
          if (navigator.serviceWorker.controller) {
            navigator.serviceWorker.controller.postMessage(payload);
            navigator.serviceWorker.controller.postMessage({ type: 'TEST_NOTIFICATION' });
          } else {
            navigator.serviceWorker.ready.then((reg) => {
              reg.active?.postMessage(payload);
              reg.active?.postMessage({ type: 'TEST_NOTIFICATION' });
            });
          }
        }
      } else {
        showToast({
          type: 'warning',
          title: 'Izin Notifikasi Ditolak',
          message: 'Izin pemberitahuan belum diberikan atau diblokir di setelan browser.',
        });
      }
    } catch (err) {
      logger.error('Notification permission request failed');
    }
  };

  // Add Transaction Form States
  const [date, setDate] = useState<string>(toLocalYYYYMMDD());
  const [accountId, setAccountId] = useState<string>(accounts[0]?.id || '');
  const [type, setType] = useState<TransactionType>('expense');
  const [category, setCategory] = useState<string>('Makanan');
  const [description, setDescription] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [isSuggestingCategory, setIsSuggestingCategory] = useState<boolean>(false);
  const [hasManuallySelectedCategory, setHasManuallySelectedCategory] = useState<boolean>(false);

  const isDebtPayCategory = (cat: string) => {
    const normalized = cat.trim().toLowerCase();
    return (
      normalized === 'cicilan / pelunasan utang' ||
      normalized === 'cicilan kpr' ||
      normalized === 'pelunasan utang' ||
      normalized === kprCoaMapping.principalPaymentCategory.trim().toLowerCase()
    );
  };
  const isDebtPayMode = type === 'expense' && isDebtPayCategory(category);

  // Natural Language AI Transaction Parsing States
  const [receiptType, setReceiptType] = useState<ReceiptType>('operating_income');
  const [naturalLanguageInput, setNaturalLanguageInput] = useState<string>('');
  const [isParsingNaturalTx, setIsParsingNaturalTx] = useState<boolean>(false);
  const [naturalTxParseNotice, setNaturalTxParseNotice] = useState<string | null>(null);
  const [naturalTxParseIsFallback, setNaturalTxParseIsFallback] = useState<boolean>(false);

  const handleParseNaturalLanguageTx = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!naturalLanguageInput.trim()) return;

    setIsParsingNaturalTx(true);
    setNaturalTxParseNotice(null);
    setNaturalTxParseIsFallback(false);

    try {
      const budgetCategories = budgets.map(b => b.category);
      const historyCategories = Array.from(new Set(transactions.map(t => t.category).filter(Boolean)));
      const masterCatNames = masterCategories
        ? flattenCategoryHierarchy(masterCategories)
            .filter((c) => c.type === 'item')
            .map((c) => c.name)
        : [];
      const combinedCategories = Array.from(new Set([...budgetCategories, ...historyCategories, ...masterCatNames, 'Makanan', 'Transportasi', 'Hiburan', 'Utilitas & Tagihan', 'Belanja Bulanan', 'Gaji Utama']));

      const res = await apiFetch('/api/parse-natural-transaction', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          promptText: naturalLanguageInput,
          availableAccounts: accounts.map(a => ({ id: a.id, name: a.name, type: a.type })),
          availableCategories: combinedCategories,
        })
      });

      if (!res.ok) {
        if (res.status === 401) {
          throw new Error('Sesi login telah berakhir. Silakan login kembali untuk menggunakan asisten AI.');
        }
        if (res.status === 429) {
          throw new Error('Terlalu banyak permintaan AI dalam waktu singkat. Coba lagi beberapa menit lagi.');
        }
        throw new Error(`Gagal memproses AI (${res.status})`);
      }

      const data = await res.json();
      const parsedAmount = Number(data.amount);
      const isFallback = Boolean(data.isFallback);
      const needsManualAmount = Boolean(data.needsManualAmount) || !Number.isFinite(parsedAmount) || parsedAmount <= 0;

      if (data.type && ['expense', 'income', 'saving', 'investment'].includes(data.type)) {
        setType(data.type as TransactionType);
      }
      if (Number.isFinite(parsedAmount) && parsedAmount > 0) {
        setAmount(parsedAmount.toString());
      } else {
        setAmount('');
      }
      if (data.description) {
        setDescription(data.description);
      }
      if (data.category) {
        setCategory(data.category);
        setHasManuallySelectedCategory(true);
      }
      if (data.accountId && accounts.some(a => a.id === data.accountId)) {
        setAccountId(data.accountId);
      }
      if (data.date) {
        setDate(data.date);
      }

      setNaturalTxParseIsFallback(isFallback || needsManualAmount);
      setNaturalTxParseNotice(
        data.explanation ||
          (needsManualAmount
            ? 'Nominal belum terdeteksi dari teks. Harap masukkan nominal transaksi secara manual sebelum menyimpan.'
            : 'Form transaksi berhasil diisi secara otomatis oleh AI Gemini! Silakan periksa atau langsung simpan.')
      );
    } catch (err: any) {
      logger.error('Natural language parse failed');
      // Fallback local regex parsing (tanpa mengarang nominal fiktif)
      const text = naturalLanguageInput.toLowerCase();
      let extractedAmt = 0;

      const jtMatch = text.match(/(\d+([.,]\d+)?)\s*(juta|jt)/);
      const rbMatch = text.match(/(\d+([.,]\d+)?)\s*(ribu|rb|k)/);
      const numMatch = text.match(/(\d+[\d.,]*)/);

      if (jtMatch) {
        extractedAmt = parseFloat(jtMatch[1].replace(',', '.')) * 1000000;
      } else if (rbMatch) {
        extractedAmt = parseFloat(rbMatch[1].replace(',', '.')) * 1000;
      } else if (numMatch) {
        extractedAmt = parseFloat(numMatch[1].replace(/\./g, '').replace(',', '.'));
      }

      if (extractedAmt > 0) {
        setAmount(extractedAmt.toString());
      } else {
        setAmount('');
      }

      if (text.includes('gaji') || text.includes('dapat') || text.includes('masuk') || text.includes('terima')) {
        setType('income');
      }

      setDescription(naturalLanguageInput);
      setNaturalTxParseIsFallback(true);
      setNaturalTxParseNotice(
        extractedAmt > 0
          ? 'Mode parser lokal aktif (AI sedang tidak aktif/terbatas). Silakan periksa nominal, kategori, dan rekening sebelum menyimpan.'
          : 'Mode parser lokal aktif dan nominal tidak ditemukan pada teks. Harap isi nominal secara manual sebelum menyimpan.'
      );
    } finally {
      setIsParsingNaturalTx(false);
    }
  };

  // Transaction data cleanup states.
  const [isCleanupModalOpen, setIsCleanupModalOpen] = useState<boolean>(false);
  const [isAnalyzingCleanup, setIsAnalyzingCleanup] = useState<boolean>(false);
  const [cleanupSuggestions, setCleanupSuggestions] = useState<Array<{
    id: string;
    originalCategory: string;
    suggestedCategory: string;
    confidence: string;
    reason: string;
    selected: boolean;
  }>>([]);
  const [cleanupSuccessNotice, setCleanupSuccessNotice] = useState<string | null>(null);

  // Uncategorized / "Lainnya" transactions list
  const uncategorizedTransactions = React.useMemo(() => {
    return transactions.filter(t => 
      !t.category || 
      ['lainnya', 'lain-lain', 'uncategorized', 'umum', 'tanpa kategori'].includes(t.category.trim().toLowerCase())
    );
  }, [transactions]);

  const handleRunCleanupAI = async () => {
    if (uncategorizedTransactions.length === 0) return;
    setIsAnalyzingCleanup(true);
    setCleanupSuccessNotice(null);

    try {
      const budgetCategories = budgets.map(b => b.category);
      const historyCategories = Array.from(new Set(transactions.map(t => t.category).filter(Boolean)));
      const masterCatNames = masterCategories
        ? flattenCategoryHierarchy(masterCategories)
            .filter((c) => c.type === 'item')
            .map((c) => c.name)
        : [];
      const combinedCategories = Array.from(new Set([...budgetCategories, ...historyCategories, ...masterCatNames, 'Makanan', 'Transportasi', 'Hiburan', 'Utilitas & Tagihan', 'Belanja Bulanan', 'Gaji Utama', 'Kesehatan']));

      const res = await apiFetch('/api/suggest-category-cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uncategorizedTransactions: uncategorizedTransactions.map(t => ({
            id: t.id,
            description: t.description,
            amount: t.amount,
            type: t.type,
            category: t.category,
            date: t.date,
          })),
          availableCategories: combinedCategories,
        })
      });

      if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
      const data = await res.json();

      if (data.suggestions && Array.isArray(data.suggestions)) {
        const mapped = data.suggestions.map((s: any) => ({
          id: s.id,
          originalCategory: s.originalCategory || 'Lainnya',
          suggestedCategory: s.suggestedCategory || 'Umum',
          confidence: s.confidence || 'high',
          reason: s.reason || 'Berdasarkan analisis kata kunci deskripsi transaksi.',
          selected: true,
        }));
        setCleanupSuggestions(mapped);
      } else {
        setCleanupSuggestions([]);
      }
    } catch (err: any) {
      logger.error('AI category cleanup failed');
      // Fallback local heuristic
      const fallbackSuggestions = uncategorizedTransactions.map(t => {
        const desc = t.description.toLowerCase();
        let cat = 'Lainnya';
        if (desc.includes('kopi') || desc.includes('makan') || desc.includes('nasi') || desc.includes('resto') || desc.includes('cafe')) {
          cat = 'Makanan & Minuman';
        } else if (desc.includes('bensin') || desc.includes('gojek') || desc.includes('grab') || desc.includes('parkir') || desc.includes('tol')) {
          cat = 'Transportasi';
        } else if (desc.includes('listrik') || desc.includes('air') || desc.includes('wifi') || desc.includes('indihome') || desc.includes('pulsa')) {
          cat = 'Utilitas & Tagihan';
        } else if (desc.includes('supermarket') || desc.includes('alfamart') || desc.includes('indomaret') || desc.includes('belanja')) {
          cat = 'Belanja Bulanan';
        } else if (desc.includes('gaji') || desc.includes('bonus') || desc.includes('thr')) {
          cat = 'Gaji Utama';
        } else if (t.type === 'expense') {
          cat = 'Pengeluaran Umum';
        } else {
          cat = 'Pemasukan Lainnya';
        }

        return {
          id: t.id,
          originalCategory: t.category || 'Lainnya',
          suggestedCategory: cat,
          confidence: 'medium',
          reason: 'Dianalisis secara otomatis dari deskripsi transaksi.',
          selected: true,
        };
      });
      setCleanupSuggestions(fallbackSuggestions);
    } finally {
      setIsAnalyzingCleanup(false);
    }
  };

  const handleApplyCleanupBatch = () => {
    const selectedUpdates = cleanupSuggestions
      .filter(s => s.selected)
      .map(s => ({ id: s.id, category: s.suggestedCategory }));

    if (selectedUpdates.length > 0 && onBatchUpdateCategories) {
      onBatchUpdateCategories(selectedUpdates);
      setCleanupSuccessNotice(`Berhasil memperbarui ${selectedUpdates.length} kategori transaksi secara otomatis!`);
      setCleanupSuggestions([]);
      setTimeout(() => {
        setIsCleanupModalOpen(false);
        setCleanupSuccessNotice(null);
      }, 1600);
    }
  };

  // Load Master COA list reactively from PostgreSQL-hydrated coaList prop (fallback to coaUtils store)
  const storedCoaList = React.useMemo(
    () => (coaList && coaList.length > 0 ? coaList : getStoredCoaList()),
    [coaList]
  );

  const debtCategoryOptions = React.useMemo(
    () =>
      referenceCatalog.debtCategories && referenceCatalog.debtCategories.length > 0
        ? referenceCatalog.debtCategories
        : DEFAULT_MASTER_REFERENCE_CATALOG.debtCategories,
    [referenceCatalog.debtCategories]
  );

  const investmentCategoryOptions = React.useMemo(
    () =>
      referenceCatalog.investmentCategories && referenceCatalog.investmentCategories.length > 0
        ? referenceCatalog.investmentCategories
        : DEFAULT_MASTER_REFERENCE_CATALOG.investmentCategories,
    [referenceCatalog.investmentCategories]
  );

  const investmentUnitOptions = React.useMemo(
    () =>
      referenceCatalog.investmentUnits && referenceCatalog.investmentUnits.length > 0
        ? referenceCatalog.investmentUnits
        : DEFAULT_MASTER_REFERENCE_CATALOG.investmentUnits,
    [referenceCatalog.investmentUnits]
  );

  // Unified Category Options (Master Kategori + otomatis terhubung ke Master COA) per Transaction Type
  const unifiedCategoryOptions = React.useMemo(
    () =>
      getUnifiedCategoryOptionsForType({
        transactionType: type,
        masterCategories,
        coaList: storedCoaList,
        transactions,
        budgets,
        kprCoaMapping,
      }),
    [type, masterCategories, storedCoaList, transactions, budgets, kprCoaMapping]
  );

  const unifiedCategoryGroups = React.useMemo(
    () => groupUnifiedCategoryOptions(unifiedCategoryOptions),
    [unifiedCategoryOptions]
  );

  const selectedCategoryCoaInfo = React.useMemo(
    () =>
      resolveCategoryCoaInfo(
        category,
        masterCategories,
        storedCoaList,
        kprCoaMapping,
        type === 'income' ? 'income' : 'expense'
      ),
    [category, masterCategories, storedCoaList, kprCoaMapping, type]
  );

  // Top Frequent Unified Categories per Transaction Type based on usage history
  const masterCoaCategoryAutosuggestions = React.useMemo(() => {
    const mapped = unifiedCategoryOptions.map((opt) => ({
      coaCode: opt.coaCode,
      coaName: opt.coaName,
      categoryName: opt.name,
      description: opt.description,
      reportName: opt.reportName,
      count: opt.usageCount,
      isMasterCoa: true,
    }));

    return mapped.sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.coaCode.localeCompare(b.coaCode);
    });
  }, [unifiedCategoryOptions]);

  // Match Description with Unified Category + Linked COA & Historical Transactions for Autosuggestion
  const masterCoaDescriptionSuggestion = React.useMemo(() => {
    const query = description.trim().toLowerCase();
    if (query.length < 2) return null;

    // 1. Check historical description match first so user's past categorization is preserved
    const catCounts: Record<string, { count: number; sampleDesc: string }> = {};
    transactions.forEach((tx) => {
      if (
        tx.type === type &&
        tx.description &&
        tx.description.toLowerCase().includes(query) &&
        tx.category
      ) {
        if (!catCounts[tx.category]) {
          catCounts[tx.category] = { count: 1, sampleDesc: tx.description };
        } else {
          catCounts[tx.category].count += 1;
        }
      }
    });

    const sortedHist = Object.entries(catCounts).sort((a, b) => b[1].count - a[1].count);
    if (sortedHist.length > 0) {
      const topCat = sortedHist[0][0];
      const resolved = resolveCategoryCoaInfo(
        topCat,
        masterCategories,
        storedCoaList,
        kprCoaMapping,
        type === 'income' ? 'income' : 'expense'
      );
      return {
        category: topCat,
        coaCode: resolved.coaCode,
        coaName: resolved.coaName,
        count: sortedHist[0][1].count,
        reason: `Cocok histori "${sortedHist[0][1].sampleDesc}" → Kategori ${topCat}`,
        isMasterCoa: true,
      };
    }

    // 2. Keyword match against Unified Category name, linked COA name, or explanation
    const words = query.split(/\s+/).filter((w) => w.length >= 3);
    for (const item of masterCoaCategoryAutosuggestions) {
      const catLower = item.categoryName.toLowerCase();
      const coaLower = item.coaName.toLowerCase();
      const descLower = item.description.toLowerCase();

      const isKeywordMatch = words.some(
        (w) => catLower.includes(w) || coaLower.includes(w) || descLower.includes(w)
      );

      if (
        isKeywordMatch ||
        catLower.includes(query) ||
        query.includes(catLower) ||
        coaLower.includes(query)
      ) {
        return {
          category: item.categoryName,
          coaCode: item.coaCode,
          coaName: item.coaName,
          count: item.count,
          reason: `Kata kunci "${query}" cocok dengan Kategori ${item.categoryName} (COA ${item.coaCode})`,
          isMasterCoa: true,
        };
      }
    }

    return null;
  }, [description, type, masterCoaCategoryAutosuggestions, transactions, masterCategories, storedCoaList, kprCoaMapping]);

  // Auto-apply suggested category if description matches Master COA/Histori and user hasn't explicitly chosen
  React.useEffect(() => {
    if (
      masterCoaDescriptionSuggestion &&
      !hasManuallySelectedCategory &&
      masterCoaDescriptionSuggestion.category !== category
    ) {
      setCategory(masterCoaDescriptionSuggestion.category);
    }
  }, [masterCoaDescriptionSuggestion, hasManuallySelectedCategory, category]);

  // Default to top-ranked Master COA category when type changes if user hasn't manually locked in
  React.useEffect(() => {
    if (masterCoaCategoryAutosuggestions.length > 0) {
      const topCat = masterCoaCategoryAutosuggestions[0].categoryName;
      if (!hasManuallySelectedCategory) {
        setCategory(topCat);
      }
    }
  }, [type, masterCoaCategoryAutosuggestions, hasManuallySelectedCategory]);

  const handleSuggestCategory = async () => {
    if (!description.trim()) return;
    setIsSuggestingCategory(true);
    try {
      const budgetCategories = budgets.map(b => b.category);
      const historyCategories = Array.from(new Set(transactions.map(t => t.category).filter(Boolean)));
      const masterCatNames = masterCategories
        ? flattenCategoryHierarchy(masterCategories)
            .filter((c) => c.type === 'item')
            .map((c) => c.name)
        : [];
      const combinedCategories = Array.from(new Set([...budgetCategories, ...historyCategories, ...masterCatNames]));

      const res = await apiFetch('/api/suggest-category', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ 
          description, 
          existingCategories: combinedCategories,
          transactionHistory: transactions.slice(0, 30).map(t => ({ description: t.description, category: t.category, type: t.type }))
        })
      });
      if (res.ok) {
        const data = await res.json();
        if (data.category) {
          setCategory(data.category);
        }
      }
    } catch (err) {
      logger.error('Category suggestion failed');
    } finally {
      setIsSuggestingCategory(false);
    }
  };

  // Linked Features Form States
  const [linkedDebtId, setLinkedDebtId] = useState<string>('');
  const [splitPrincipalInterest, setSplitPrincipalInterest] = useState<boolean>(true);
  const [interestPortion, setInterestPortion] = useState<string>('0');

  const estimateMonthlyDebtInterest = (
    debt?: { balance: number; interestRate?: number; isAccount?: boolean; [key: string]: any },
    payAmt?: number
  ) => {
    if (!debt || debt.isAccount || !debt.interestRate || debt.interestRate <= 0 || debt.balance <= 0) return 0;
    const split = calculateKprInstallmentBreakdown({
      debt: debt as Debt,
      paymentAmount: payAmt && payAmt > 0 ? payAmt : (debt.minPayment || debt.balance || 0),
      paymentDate: date,
      baseCoaMapping: kprCoaMapping,
    });
    return split.interestPart;
  };

  const activateDebtPaymentMode = (targetDebtId?: string) => {
    setType('expense');
    setCategory('Cicilan / Pelunasan Utang');
    setHasManuallySelectedCategory(true);

    const liquidAccs = accounts.filter((a) => a.type !== 'credit-card' && a.type !== 'paylater');
    const currentAcc = accounts.find((a) => a.id === accountId);
    if (!currentAcc || currentAcc.type === 'credit-card' || currentAcc.type === 'paylater') {
      const preferred =
        liquidAccs.find((a) => a.type === 'bank' && a.currentBalance > 0) ||
        liquidAccs.find((a) => a.currentBalance > 0) ||
        liquidAccs[0];
      if (preferred) {
        setAccountId(preferred.id);
      }
    }

    if (targetDebtId && targetDebtId !== '__choose__') {
      setLinkedDebtId(targetDebtId);
      const matched = allDebts.find((d) => d.id === targetDebtId && d.balance > 0);
      if (matched) {
        const defaultAmt =
          matched.minPayment > 0 ? Math.min(matched.minPayment, matched.balance) : matched.balance;
        const roundedAmt = Math.round(defaultAmt);
        setAmount(String(roundedAmt));
        const hasRate = !matched.isAccount && (matched.interestRate || 0) > 0;
        setSplitPrincipalInterest(hasRate);
        setInterestPortion(String(estimateMonthlyDebtInterest(matched, roundedAmt)));
        const isKpr = matched.category === 'KPR / Properti' || Boolean((matched as Debt).kprScheme);
        if (isKpr) {
          setCategory(kprCoaMapping.principalPaymentCategory || 'Cicilan KPR');
        }
        setDescription(
          isKpr ? `Pembayaran Cicilan KPR: ${matched.name}` : `Pembayaran Cicilan Hutang: ${matched.name}`
        );
      }
    }
  };

  // Pre-fill Jurnal Transaksi form when navigated from DebtTab
  React.useEffect(() => {
    if (!preselectedPayDebtId) return;
    setUnifiedTab('expense');
    setIsDetailExpanded(true);
    activateDebtPaymentMode(preselectedPayDebtId);
    onClearPreselectedPayDebt?.();
    setTimeout(() => {
      document.getElementById('tx-input-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  }, [preselectedPayDebtId]);

  // Unified entry handoff (Mobile + Catat button, Ctrl+K / Alt+N, or Budget Bayar Tagihan)
  React.useEffect(() => {
    if (!entryIntent) return;
    setUnifiedTab(entryIntent.mode);
    setIsDetailExpanded(Boolean(entryIntent.detailExpanded));
    if (entryIntent.mode === 'expense' || entryIntent.mode === 'income') {
      setType(entryIntent.mode);
      if (entryIntent.mode !== 'income') setReceiptType('operating_income');
      const cats = getCategoriesByType(entryIntent.mode);
      if (cats.length > 0 && !cats.includes(category)) {
        setCategory(cats[0]);
      }
    }
    onClearEntryIntent?.();
    setTimeout(() => {
      document.getElementById('tx-input-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      const amountEl = document.getElementById('tx-unified-amount-input') as HTMLInputElement | null;
      amountEl?.focus();
    }, 90);
  }, [entryIntent]);

  React.useEffect(() => {
    if (!initialSearchQuery) return;
    setSearchQuery(initialSearchQuery);
    onClearInitialSearchQuery?.();
  }, [initialSearchQuery, onClearInitialSearchQuery]);

  const liveMatchedRule = React.useMemo(() => {
    if (unifiedTab !== 'expense' && unifiedTab !== 'income') return null;
    if (!description.trim() || description.trim().length < 2) return null;
    return matchCategorizationRule(description, type, categorizationRules)?.rule ?? null;
  }, [unifiedTab, description, type, categorizationRules]);

  const [newDebtName, setNewDebtName] = useState<string>('');
  const [newDebtInterestRate, setNewDebtInterestRate] = useState<string>('');
  const [newDebtMinPayment, setNewDebtMinPayment] = useState<string>('');
  const [newDebtPurpose, setNewDebtPurpose] = useState<'productive' | 'consumptive'>('consumptive');
  const [newDebtCategory, setNewDebtCategory] = useState<string>(
    debtCategoryOptions[1] || debtCategoryOptions[0] || 'Pinjaman Bank / KTA'
  );
  const [newDebtDisbursementMode, setNewDebtDisbursementMode] =
    useState<'cash' | 'direct_asset' | 'direct_expense'>('cash');
  const [newDebtDisbursementCoaCode, setNewDebtDisbursementCoaCode] = useState('1610');

  const [newInvestmentName, setNewInvestmentName] = useState<string>('');
  const [newInvestmentCategory, setNewInvestmentCategory] = useState<string>('Saham');
  const [linkedInvestmentId, setLinkedInvestmentId] = useState<string>('');

  // Investment Unit Calculation Form States
  const [invUnitPrice, setInvUnitPrice] = useState<string>('');
  const [invBuybackUnitPrice, setInvBuybackUnitPrice] = useState<string>('');
  const [invQuantity, setInvQuantity] = useState<string>('');
  const [invUnitName, setInvUnitName] = useState<string>('Lot');
  const [invSellFeeOrTax, setInvSellFeeOrTax] = useState<string>('');
  const [stockValidationError, setStockValidationError] = useState<string | null>(null);

  const isGoldBuyContext =
    (type === 'investment' || category === 'Beli Investasi Baru') &&
    isGoldInvestmentAsset({ category: newInvestmentCategory, name: newInvestmentName, unitName: invUnitName });
  const selectedSellAsset = linkedInvestmentId
    ? investments.find((inv) => inv.id === linkedInvestmentId)
    : undefined;
  const isGoldSellContext =
    type === 'income' && category === 'Penjualan Investasi' && isGoldInvestmentAsset(selectedSellAsset);

  const getDefaultUnitForCategory = (cat: string) => {
    switch (cat) {
      case 'Saham':
      case 'Investasi Saham':
        return 'Lot';
      case 'Logam Mulia (Emas)':
        return 'Gram';
      case 'Reksadana':
        return 'Unit';
      case 'Cryptocurrency':
        return 'Koin';
      case 'Bisnis Riil':
        return 'Paket';
      default:
        return 'Unit';
    }
  };

  // Sync unit defaults when investment category changes
  React.useEffect(() => {
    if (type === 'investment' || category === 'Beli Investasi Baru' || category === 'Penjualan Investasi') {
      const cat = newInvestmentCategory || category;
      const defUnit = getDefaultUnitForCategory(cat);
      setInvUnitName(defUnit);
    }
  }, [type, category, newInvestmentCategory]);

  // Sync unit price and unit name if an existing investment asset is selected
  React.useEffect(() => {
    if (linkedInvestmentId) {
      const asset = investments.find(inv => inv.id === linkedInvestmentId);
      if (asset) {
        if (asset.unitPrice || asset.currentUnitPrice) {
          setInvUnitPrice((asset.unitPrice || asset.currentUnitPrice || 0).toString());
        }
        setInvUnitName(asset.unitName || getDefaultUnitForCategory(asset.category || ''));
      }
    }
  }, [linkedInvestmentId, investments]);

  // Track which investment field user last edited manually so typing Total Nominal digit-by-digit never freezes
  const lastManualInvFieldRef = React.useRef<'price' | 'qty' | null>(null);

  // Handle unit price or quantity change and calculate total nominal amount
  const handleUnitPriceOrQtyChange = (newPriceStr: string, newQtyStr: string, unitNameStr: string) => {
    if (newPriceStr !== invUnitPrice) {
      lastManualInvFieldRef.current = 'price';
    } else if (newQtyStr !== invQuantity) {
      lastManualInvFieldRef.current = 'qty';
    }
    setInvUnitPrice(newPriceStr);
    setInvQuantity(newQtyStr);
    setInvUnitName(unitNameStr);
    setStockValidationError(null);

    const p = parseFloat(newPriceStr);
    const q = parseFloat(newQtyStr);
    if (!isNaN(p) && p > 0 && !isNaN(q) && q > 0) {
      const multiplier = unitNameStr === 'Lot' ? 100 : 1;
      const calculatedTotal = p * q * multiplier;
      setAmount(calculatedTotal.toString());
    }
  };

  // Handle total amount change and sync derived quantity or unit price across every keystroke
  const handleAmountChangeWithUnitSync = (newAmountVal: string) => {
    setAmount(newAmountVal);
    const tot = parseFloat(newAmountVal);
    const fee =
      type === 'income' && category === 'Penjualan Investasi'
        ? Math.max(0, parseFloat(invSellFeeOrTax) || 0)
        : 0;
    const effectiveGross = !isNaN(tot) && tot > 0 ? tot + fee : NaN;
    const p = parseFloat(invUnitPrice);
    const q = parseFloat(invQuantity);
    const multiplier = invUnitName === 'Lot' ? 100 : 1;

    if (!isNaN(effectiveGross) && effectiveGross > 0) {
      if (!isNaN(p) && p > 0 && lastManualInvFieldRef.current !== 'qty') {
        const calcQ = effectiveGross / (p * multiplier);
        setInvQuantity(Number.isInteger(calcQ) ? calcQ.toString() : Number(calcQ.toFixed(6)).toString());
      } else if (!isNaN(q) && q > 0) {
        const calcP = effectiveGross / (q * multiplier);
        setInvUnitPrice(Number.isInteger(calcP) ? calcP.toString() : Number(calcP.toFixed(2)).toString());
      }
    }
  };

  // Transfer Form States
  const [transferAmount, setTransferAmount] = useState<string>('');
  const [fromAccount, setFromAccount] = useState<string>('');
  const [toAccount, setToAccount] = useState<string>('');
  const [transferDesc, setTransferDesc] = useState<string>('');

  // Filters (Multi-Criteria)
  const [filterType, setFilterType] = useState<string>('all');
  const serverPager = useServerTransactionPagination(50);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [filterStartDate, setFilterStartDate] = useState<string>('');
  const [filterEndDate, setFilterEndDate] = useState<string>('');
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [filterMinAmount, setFilterMinAmount] = useState<string>('');
  const [filterMaxAmount, setFilterMaxAmount] = useState<string>('');
  const [filterAccountId, setFilterAccountId] = useState<string>('all');
  const [showMultiCategoryPanel, setShowMultiCategoryPanel] = useState<boolean>(false);

  // Toast Notifications State & Handler
  interface Toast {
    id: string;
    message: string;
    type: 'warning' | 'info' | 'success';
    title?: string;
    category?: string;
    limit?: number;
    spent?: number;
    over?: number;
  }
  const [toasts, setToasts] = useState<Toast[]>([]);

  // Track newly added transactions for CSS highlight animation & action feedback banner
  const [newlyAddedTxIds, setNewlyAddedTxIds] = useState<Set<string>>(new Set());
  const [actionBanner, setActionBanner] = useState<{ id: string; type: 'add' | 'delete'; message: string } | null>(null);
  const prevTxIdsRef = React.useRef<Set<string>>(new Set(transactions.map((t) => t.id)));

  React.useEffect(() => {
    const currentTxIds = new Set(transactions.map((t) => t.id));
    const addedIds = transactions
      .filter((t) => !prevTxIdsRef.current.has(t.id))
      .map((t) => t.id);

    if (addedIds.length > 0) {
      setNewlyAddedTxIds((prev) => {
        const next = new Set(prev);
        addedIds.forEach((id) => next.add(id));
        return next;
      });

      const newlyAddedTx = transactions.find((t) => t.id === addedIds[0]);
      if (newlyAddedTx) {
        setActionBanner({
          id: Date.now().toString(),
          type: 'add',
          message: `Transaksi baru "${newlyAddedTx.description || newlyAddedTx.category}" (Rp ${Math.abs(newlyAddedTx.amount).toLocaleString('id-ID')}) berhasil ditambahkan!`,
        });
        setTimeout(() => setActionBanner(null), 3500);
      }

      const timer = setTimeout(() => {
        setNewlyAddedTxIds((prev) => {
          const next = new Set(prev);
          addedIds.forEach((id) => next.delete(id));
          return next;
        });
      }, 3200);

      prevTxIdsRef.current = currentTxIds;
      return () => clearTimeout(timer);
    }
    prevTxIdsRef.current = currentTxIds;
  }, [transactions]);

  const handleDeleteTx = (tx: Transaction) => {
    onDeleteTransaction(tx.id);
    setActionBanner({
      id: Date.now().toString(),
      type: 'delete',
      message: `Transaksi "${tx.description || tx.category}" (Rp ${Math.abs(tx.amount).toLocaleString('id-ID')}) telah dihapus.`,
    });
    setTimeout(() => setActionBanner(null), 3500);
  };

  const addToast = (toast: Omit<Toast, 'id'>) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    setToasts((prev) => [...prev, { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6500);
  };

  const formatterIDR = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  });

  // Live budget remaining calculation
  const getLiveBudgetWarning = () => {
    if (type !== 'expense' || !amount || parseFloat(amount) <= 0) return null;
    const parsedAmount = parseFloat(amount);
    const txMonth = date.substring(0, 7);
    const budgetForCat = budgets.find(
      (b) => b.category.toLowerCase() === category.toLowerCase() && b.type === 'expense'
    );
    if (!budgetForCat) return null;

    const alreadySpent = transactions
      .filter(
        (tx) =>
          tx.type === 'expense' &&
          tx.category.toLowerCase() === category.toLowerCase() &&
          tx.date.startsWith(txMonth)
      )
      .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0);

    const limit = budgetForCat.limit;
    const sisa = limit - alreadySpent;
    const totalProposed = alreadySpent + parsedAmount;

    if (totalProposed > limit) {
      return {
        limit,
        alreadySpent,
        sisa,
        exceeded: totalProposed - limit,
      };
    }
    return null;
  };

  const liveWarning = getLiveBudgetWarning();

  const handleAddTxSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const rawNumericInput = normalizeAbsAmount(parseFloat(amount));
    const activeFxRate = inputCurrency !== 'IDR' ? getFxRateToIdr(inputCurrency, fxRates) : 1;
    const parsedAmount =
      inputCurrency !== 'IDR'
        ? convertToIdr(rawNumericInput, inputCurrency, fxRates)
        : rawNumericInput;
    if (!accountId || !category || !parsedAmount || parsedAmount <= 0) {
      showToast({
        type: 'warning',
        title: 'Data Transaksi Belum Lengkap',
        message: 'Mohon pilih akun, kategori, dan masukkan nominal transaksi (> Rp 0) dengan benar.',
        duration: 4500,
      });
      return;
    }

    // Capture special fields
    const isDebtPay = isDebtPayMode;
    const isDebtCreate = category === 'Penerimaan Utang Baru';
    const isInvBuy = (type as string) === 'investment' || category === 'Beli Investasi Baru';
    const isInvSell = category === 'Penjualan Investasi';
    const isInvestmentContext = isInvBuy || isInvSell || (type as string) === 'investment' || linkedInvestmentId !== '';

    // Strict validation for unified Debt & KPR installment payment / payoff
    if (isDebtPay) {
      if (!linkedDebtId) {
        showToast({
          type: 'warning',
          title: 'Pilih Hutang atau KPR Target',
          message: 'Silakan pilih kewajiban hutang atau KPR yang akan dibayar / dilunasi.',
          duration: 4500,
        });
        return;
      }

      const targetDebt = allDebts.find((d) => d.id === linkedDebtId);
      if (!targetDebt) {
        showToast({
          type: 'error',
          title: 'Target Hutang Tidak Ditemukan',
          message: 'Data hutang atau KPR yang dipilih tidak tersedia.',
          duration: 5000,
        });
        return;
      }

      if (linkedDebtId === `acc-debt-${accountId}`) {
        showToast({
          type: 'warning',
          title: 'Rekening Pembayar Tidak Valid',
          message: 'Gunakan rekening kas/bank lain untuk membayar tagihan kartu kredit/paylater ini.',
          duration: 5000,
        });
        return;
      }

      const sourceAcc = accounts.find((a) => a.id === accountId);
      if (!sourceAcc || sourceAcc.currentBalance < parsedAmount) {
        showToast({
          type: 'error',
          title: 'Dana Tidak Mencukupi',
          message: `Saldo ${sourceAcc ? sourceAcc.name : 'rekening'} (${formatterIDR.format(sourceAcc?.currentBalance || 0)}) tidak cukup untuk membayar cicilan sebesar ${formatterIDR.format(parsedAmount)}.`,
          duration: 6000,
        });
        return;
      }

      const activeDebtTarget = targetDebt;
      const isLoanBreakdownActive =
        !activeDebtTarget.isAccount &&
        splitPrincipalInterest &&
        (activeDebtTarget.interestRate || 0) > 0;
      const rawInt = isLoanBreakdownActive ? Math.max(0, parseFloat(interestPortion) || 0) : 0;
      const cappedInt = Math.min(parsedAmount, rawInt);
      const effectivePrincipalPay = isLoanBreakdownActive
        ? Math.max(0, parsedAmount - cappedInt)
        : parsedAmount;

      if (effectivePrincipalPay > activeDebtTarget.balance) {
        showToast({
          type: 'warning',
          title: 'Pokok Melebihi Sisa Hutang',
          message: `Porsi pokok pembayaran (${formatterIDR.format(effectivePrincipalPay)}) melebihi sisa pokok "${activeDebtTarget.name}" (${formatterIDR.format(activeDebtTarget.balance)}).`,
          duration: 5000,
        });
        return;
      }
    }

    if (type === 'expense' && !isDebtPay) {
      const txMonth = date.substring(0, 7);
      const budgetForCat = budgets.find(
        (b) => b.category.toLowerCase() === category.toLowerCase() && b.type === 'expense'
      );
      if (budgetForCat) {
        const alreadySpent = transactions
          .filter(
            (tx) =>
              tx.type === 'expense' &&
              tx.category.toLowerCase() === category.toLowerCase() &&
              tx.date.startsWith(txMonth)
          )
          .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0);
        
        const limit = budgetForCat.limit;
        const totalProposed = alreadySpent + parsedAmount;
        if (totalProposed > limit) {
          const exceeded = totalProposed - limit;
          // Trigger the toast notification
          addToast({
            type: 'warning',
            title: 'Melebihi Anggaran Bulanan!',
            message: `Transaksi pengeluaran sebesar ${formatterIDR.format(parsedAmount)} pada kategori "${category}" telah melebihi sisa anggaran bulanan Anda.`,
            category,
            limit,
            spent: alreadySpent,
            over: exceeded,
          });
        }
      }
    }

    const parsedUnitPrice = parseFloat(invUnitPrice);
    const parsedQty = parseFloat(invQuantity);

    // Validation for Stock minimum lot rule (1 Lot = 100 lembar)
    const isStockCategory = category === 'Saham' || category === 'Investasi Saham' || newInvestmentCategory === 'Saham';
    if (isStockCategory && isInvBuy) {
      if (invUnitName === 'Lot' && (isNaN(parsedQty) || parsedQty < 1)) {
        setStockValidationError("Transaksi Saham wajib minimal 1 Lot (100 lembar saham). Silakan masukkan kuantitas minimal 1 Lot.");
        return;
      }
      if (invUnitName === 'Lembar' && (isNaN(parsedQty) || parsedQty < 100)) {
        setStockValidationError("Transaksi Saham wajib minimal 100 lembar (1 Lot). Silakan masukkan kuantitas minimal 100 lembar.");
        return;
      }
    }
    setStockValidationError(null);

    const effectiveUnits = !isNaN(parsedQty) && parsedQty > 0
      ? (invUnitName === 'Lot' ? parsedQty * 100 : parsedQty)
      : undefined;
    const effectiveUnitPrice = !isNaN(parsedUnitPrice) && parsedUnitPrice > 0
      ? parsedUnitPrice
      : (effectiveUnits && parsedAmount > 0 ? parsedAmount / effectiveUnits : undefined);
    const effectiveUnitName = invUnitName === 'Lot' ? 'Lembar' : invUnitName;

    let resolvedCoaDebitCode: string | undefined;
    let resolvedCoaCreditCode: string | undefined;
    const sourceAccObj = accounts.find((a) => a.id === accountId);
    const sourceAccCoa = sourceAccObj ? getAccountCoaMapping(sourceAccObj, storedCoaList) : { code: '1200', name: 'Rekening Bank' };

    if (isDebtPay && linkedDebtId) {
      const targetDebt = allDebts.find((d) => d.id === linkedDebtId);
      const isKprDebt = Boolean(
        targetDebt && (targetDebt.category === 'KPR / Properti' || Boolean((targetDebt as Debt).kprScheme))
      );
      if (isKprDebt && targetDebt) {
        const effKprCoa = resolveEffectiveKprCoaMapping(kprCoaMapping, (targetDebt as Debt).kprCoaSnapshot);
        resolvedCoaDebitCode = effKprCoa.principalLiabilityCode;
        resolvedCoaCreditCode = sourceAccCoa.code;
      }
    }

    if (!resolvedCoaDebitCode || !resolvedCoaCreditCode) {
      const autoCoa = resolveTransactionCoaCodes({ type, category, accountId }, accounts, storedCoaList, kprCoaMapping);
      if (autoCoa.isKprRelated) {
        resolvedCoaDebitCode = autoCoa.debitCode;
        resolvedCoaCreditCode = autoCoa.creditCode;
      }
    }

    let resolvedKprBreakdown: Transaction['linkedKprBreakdown'] | undefined;
    if (isDebtPay && linkedDebtId) {
      const targetDebt = allDebts.find((d) => d.id === linkedDebtId);
      if (targetDebt && !targetDebt.isAccount) {
        const splitInfo = calculateKprInstallmentBreakdown({
          debt: targetDebt as Debt,
          paymentAmount: parsedAmount,
          paymentDate: date,
          baseCoaMapping: kprCoaMapping,
          creditAccountCoaCode: sourceAccCoa.code,
        });
        if (splitPrincipalInterest && (targetDebt.interestRate || 0) > 0) {
          const interestAmt = Math.min(parsedAmount, Math.max(0, parseFloat(interestPortion) || 0));
          const principalAmt = Math.max(0, parsedAmount - interestAmt);
          resolvedKprBreakdown = {
            principalPart: principalAmt,
            interestPart: interestAmt,
            principalCoaCode: splitInfo.principalDebitCode,
            interestCoaCode: splitInfo.interestExpenseCode,
            interestCategory: splitInfo.interestExpenseCategory,
          };
        } else if (splitInfo.isKpr || (targetDebt.interestRate || 0) > 0) {
          resolvedKprBreakdown = {
            principalPart: parsedAmount,
            interestPart: 0,
            principalCoaCode: splitInfo.principalDebitCode,
            interestCoaCode: splitInfo.interestExpenseCode,
            interestCategory: splitInfo.interestExpenseCategory,
          };
        }
      }
    }

    const didSave = onAddTransaction({
      date,
      accountId,
      type,
      receiptType: type === 'income' ? receiptType : undefined,
      category,
      description: description || category,
      amount: parsedAmount,
      ...(inputCurrency !== 'IDR'
        ? {
            originalCurrency: inputCurrency,
            originalAmount: rawNumericInput,
            fxRateToIdr: activeFxRate,
          }
        : {}),
      ...(type === 'expense' && isReimbursable && !isDebtPay
        ? {
            isReimbursable: true,
            reimbursementStatus: 'pending' as const,
            reimbursementCounterparty: reimbursementCounterparty.trim() || 'Kantor / Rekan',
          }
        : {}),
      ...(liveMatchedRule ? { matchedRuleId: liveMatchedRule.id } : {}),
      coaDebitCode: resolvedCoaDebitCode,
      coaCreditCode: resolvedCoaCreditCode,
      linkedKprBreakdown: resolvedKprBreakdown,
      unitPrice: isInvestmentContext ? effectiveUnitPrice : undefined,
      units: isInvestmentContext ? effectiveUnits : undefined,
      unitName: isInvestmentContext ? effectiveUnitName : undefined,
      investmentFeeOrTax: isInvSell ? normalizeAbsAmount(parseFloat(invSellFeeOrTax) || 0) || undefined : undefined,
      linkedDebtId: isDebtPay ? linkedDebtId : undefined,
      linkedDebtAction: isDebtPay ? 'pay' : (isDebtCreate ? 'create' : undefined),
      debtDisbursementMode: isDebtCreate ? newDebtDisbursementMode : undefined,
      debtDisbursementCoaCode:
        isDebtCreate && newDebtDisbursementMode !== 'cash' ? newDebtDisbursementCoaCode : undefined,
      linkedInvestmentId: isInvSell ? linkedInvestmentId : undefined,
      linkedInvestmentAction: isInvBuy ? 'buy' : (isInvSell ? 'sell' : undefined),
      newDebtDetails: isDebtCreate ? {
        name: newDebtName || description || "Hutang Baru",
        interestRate: parseFloat(newDebtInterestRate) || 12,
        minPayment: parseFloat(newDebtMinPayment) || (parsedAmount * 0.05),
        purpose: newDebtPurpose,
        category: newDebtCategory,
        disbursementMode: newDebtDisbursementMode,
        disbursementCoaCode: newDebtDisbursementMode === 'cash' ? undefined : newDebtDisbursementCoaCode,
      } : undefined,
      newInvestmentDetails: isInvBuy ? {
        name: newInvestmentName || description || "Aset Investasi",
        category: newInvestmentCategory,
        unitPrice: effectiveUnitPrice,
        ...(isGoldBuyContext && parseFloat(invBuybackUnitPrice) > 0
          ? { buybackUnitPrice: normalizeAbsAmount(parseFloat(invBuybackUnitPrice)) }
          : {}),
        units: effectiveUnits,
        unitName: effectiveUnitName,
      } : undefined,
    });

    if (didSave === false) return;

    // Reset form
    setDescription('');
    setAmount('');
    setInputCurrency('IDR');
    setIsReimbursable(false);
    setReimbursementCounterparty('');
    setReceiptType('operating_income');
    setHasManuallySelectedCategory(false);
    setNewDebtName('');
    setNewDebtMinPayment('');
    setNewDebtDisbursementMode('cash');
    setNewDebtDisbursementCoaCode('1610');
    setNewInvestmentName('');
    setLinkedDebtId('');
    setLinkedInvestmentId('');
    setInvUnitPrice('');
    setInvBuybackUnitPrice('');
    setInvQuantity('');
    setInvSellFeeOrTax('');
  };

  const handleTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = normalizeAbsAmount(parseFloat(transferAmount));
    if (!fromAccount || !toAccount || !parsedAmount || parsedAmount <= 0) {
      showToast({
        type: 'warning',
        title: 'Data Mutasi Belum Lengkap',
        message: 'Mohon lengkapi rekening asal, tujuan, dan nominal transfer yang valid.',
      });
      return;
    }
    if (fromAccount === toAccount) {
      showToast({
        type: 'warning',
        title: 'Rekening Sama',
        message: 'Rekening asal dan rekening tujuan transfer tidak boleh sama.',
      });
      return;
    }

    // Check balance
    const sourceAcc = accounts.find(a => a.id === fromAccount);
    if (sourceAcc && sourceAcc.currentBalance < parsedAmount) {
      showToast({
        type: 'error',
        title: 'Saldo Tidak Mencukupi',
        message: `Saldo ${sourceAcc.name} (${formatterIDR.format(sourceAcc.currentBalance)}) tidak mencukupi untuk transfer.`,
      });
      return;
    }

    onTransferFunds(parsedAmount, fromAccount, toAccount, transferDesc || 'Transfer Antar Rekening');
    // Reset form
    setTransferAmount('');
    setTransferDesc('');
  };

  // Recurring Transaction Form State
  const [showRecModal, setShowRecModal] = useState<boolean>(false);
  const [recTitle, setRecTitle] = useState<string>('');
  const [recType, setRecType] = useState<TransactionType>('expense');
  const [recCategory, setRecCategory] = useState<string>('Utilitas & Tagihan');
  const [recAmount, setRecAmount] = useState<string>('');
  const [recAccountId, setRecAccountId] = useState<string>(accounts[0]?.id || '');
  const [recDayOfMonth, setRecDayOfMonth] = useState<number>(1);
  const [recDescription, setRecDescription] = useState<string>('');
  const [editingRecId, setEditingRecId] = useState<string | null>(null);
  const [deleteRecurringConfirm, setDeleteRecurringConfirm] = useState<{ id: string; title: string } | null>(null);

  const handleOpenAddRecModal = () => {
    setEditingRecId(null);
    setRecTitle('');
    setRecType('expense');
    setRecCategory('Utilitas & Tagihan');
    setRecAmount('');
    setRecAccountId(accounts[0]?.id || '');
    setRecDayOfMonth(1);
    setRecDescription('');
    setShowRecModal(true);
  };

  const handleEditRec = (rec: RecurringTransaction) => {
    setEditingRecId(rec.id);
    setRecTitle(rec.title);
    setRecType(rec.type);
    setRecCategory(rec.category);
    setRecAmount(rec.amount.toString());
    setRecAccountId(rec.accountId);
    setRecDayOfMonth(rec.dayOfMonth);
    setRecDescription(rec.description || '');
    setShowRecModal(true);
  };

  const handleSaveRecSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(recAmount);
    if (!recTitle.trim() || isNaN(parsedAmount) || parsedAmount <= 0) {
      showToast({
        type: 'warning',
        title: 'Input Tidak Lengkap',
        message: 'Mohon lengkapi judul dan nominal transaksi rutin yang valid.',
      });
      return;
    }

    if (editingRecId && onUpdateRecurringTransaction) {
      onUpdateRecurringTransaction({
        id: editingRecId,
        title: recTitle.trim(),
        type: recType,
        category: recCategory,
        amount: parsedAmount,
        accountId: recAccountId || accounts[0]?.id || '',
        frequency: 'monthly',
        dayOfMonth: recDayOfMonth,
        isActive: true,
        description: recDescription.trim(),
      });
    } else if (onAddRecurringTransaction) {
      onAddRecurringTransaction({
        title: recTitle.trim(),
        type: recType,
        category: recCategory,
        amount: parsedAmount,
        accountId: recAccountId || accounts[0]?.id || '',
        frequency: 'monthly',
        dayOfMonth: recDayOfMonth,
        isActive: true,
        description: recDescription.trim(),
      });
    }

    setShowRecModal(false);
  };

  // Get unified canonical categories per Transaction Type (Master Kategori terhubung otomatis ke Master COA)
  const getCategoriesByType = (t: TransactionType) => {
    const options =
      t === type
        ? unifiedCategoryOptions
        : getUnifiedCategoryOptionsForType({
            transactionType: t,
            masterCategories,
            coaList: storedCoaList,
            transactions,
            budgets,
            kprCoaMapping,
          });
    return [...options]
      .sort((a, b) => {
        if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
        return a.name.localeCompare(b.name);
      })
      .map((opt) => opt.name);
  };

  const groupedCategories = React.useMemo(() => {
    const expenseSet = new Set<string>([
      'Makanan', 'Transportasi', 'Hiburan', 'Utilitas & Tagihan', 'Belanja Bulanan', 
      'Pendidikan', 'Kesehatan', 'Cicilan / Pelunasan Utang', 'Lainnya'
    ]);
    const incomeSet = new Set<string>([
      'Gaji Utama', 'Sampingan', 'Penerimaan Utang Baru', 'Penjualan Investasi', 
      'Pencairan Dana Darurat', 'Hadiah', 'Lainnya'
    ]);
    const savingSet = new Set<string>([
      'Tabungan Darurat', 'Tabungan Haji/Nikah', 'Rencana Liburan', 'Tabungan Berjangka'
    ]);
    const investmentSet = new Set<string>([
      'Beli Investasi Baru', 'Investasi Saham', 'Reksadana', 'Logam Mulia (Emas)', 'Cryptocurrency', 'Bisnis Riil'
    ]);

    if (masterCategories && masterCategories.length > 0) {
      const flat = flattenCategoryHierarchy(masterCategories);
      flat.forEach(node => {
        if (node.type === 'item') {
          const pathStr = node.path;
          if (node.transactionType === 'saving' || pathStr.includes('Tabungan')) savingSet.add(node.name);
          else if (node.transactionType === 'investment' || pathStr.includes('Portofolio Investasi')) investmentSet.add(node.name);
          else if (pathStr.includes('Pendapatan') || node.transactionType === 'income') incomeSet.add(node.name);
          else if (pathStr.includes('Pengeluaran') || node.transactionType === 'expense') expenseSet.add(node.name);
          else if (node.transactionType === 'asset' || node.transactionType === 'liability' || node.transactionType === 'equity') {
            // Balance sheet allocation / debt principal nodes stay out of operating expenseSet unless explicitly typed
          } else {
            expenseSet.add(node.name);
          }
        }
      });
    }

    transactions.forEach(tx => {
      if (!tx.category) return;
      if (tx.type === 'expense') expenseSet.add(tx.category);
      else if (tx.type === 'income') incomeSet.add(tx.category);
      else if (tx.type === 'saving') savingSet.add(tx.category);
      else if (tx.type === 'investment') investmentSet.add(tx.category);
      else expenseSet.add(tx.category);
    });

    budgets.forEach(b => {
      if (b.category) {
        if (b.type === 'expense') expenseSet.add(b.category);
        else incomeSet.add(b.category);
      }
    });

    return {
      expense: Array.from(expenseSet).sort(),
      income: Array.from(incomeSet).sort(),
      saving: Array.from(savingSet).sort(),
      investment: Array.from(investmentSet).sort(),
    };
  }, [transactions, budgets, masterCategories]);

  const allCategories = React.useMemo(() => {
    const cats = new Set<string>();
    const defaultCats = [
      'Makanan', 'Transportasi', 'Hiburan', 'Utilitas & Tagihan', 'Belanja Bulanan', 
      'Pendidikan', 'Kesehatan', 'Cicilan / Pelunasan Utang', 'Gaji Utama', 'Sampingan', 
      'Penerimaan Utang Baru', 'Penjualan Investasi', 'Tabungan Darurat', 'Beli Investasi Baru'
    ];
    defaultCats.forEach(c => cats.add(c));

    if (masterCategories && masterCategories.length > 0) {
      const flat = flattenCategoryHierarchy(masterCategories);
      flat.forEach(node => {
        if (node.type === 'item') {
          cats.add(node.name);
        }
      });
    }

    transactions.forEach(tx => {
      if (tx.category) cats.add(tx.category);
    });
    budgets.forEach(b => {
      if (b.category) cats.add(b.category);
    });
    return Array.from(cats).sort();
  }, [transactions, budgets, masterCategories]);

  // Helper functions for Multi-Category & Multi-Criteria filtering
  const toggleCategorySelection = (cat: string) => {
    setSelectedCategories(prev => {
      if (prev.includes(cat)) {
        return prev.filter(c => c !== cat);
      } else {
        return [...prev, cat];
      }
    });
    if (filterCategory !== 'all') {
      setFilterCategory('all');
    }
  };

  const toggleSelectAllCategoryGroup = (groupCats: string[]) => {
    setSelectedCategories(prev => {
      const allIncluded = groupCats.every(c => prev.includes(c));
      if (allIncluded) {
        // Deselect group
        return prev.filter(c => !groupCats.includes(c));
      } else {
        // Select all in group
        const set = new Set([...prev, ...groupCats]);
        return Array.from(set);
      }
    });
    if (filterCategory !== 'all') {
      setFilterCategory('all');
    }
  };

  const hasActiveFilters = Boolean(
    filterType !== 'all' ||
    searchQuery.trim() !== '' ||
    filterStartDate !== '' ||
    filterEndDate !== '' ||
    filterCategory !== 'all' ||
    selectedCategories.length > 0 ||
    filterMinAmount !== '' ||
    filterMaxAmount !== '' ||
    filterAccountId !== 'all'
  );

  const handleResetAllFilters = () => {
    setFilterType('all');
    setSearchQuery('');
    setFilterStartDate('');
    setFilterEndDate('');
    setFilterCategory('all');
    setSelectedCategories([]);
    setFilterMinAmount('');
    setFilterMaxAmount('');
    setFilterAccountId('all');
  };

  const activeTransactionsSource = serverPager.isServerMode ? serverPager.items : transactions;
  const filteredTransactions = activeTransactionsSource.filter(tx => {
    const matchesType = filterType === 'all' || tx.type === filterType;
    const query = searchQuery.trim().toLowerCase();
    const acc = accounts.find(a => a.id === tx.accountId);
    const accName = tx.isAdjustment ? 'jurnal penyesuaian non-kas' : (acc ? acc.name.toLowerCase() : '');

    const matchesSearch = !query || 
      tx.description.toLowerCase().includes(query) || 
      tx.category.toLowerCase().includes(query) ||
      accName.includes(query) ||
      tx.amount.toString().includes(query) ||
      tx.date.includes(query);
    
    // Custom date range filter
    let matchesStartDate = true;
    if (filterStartDate) {
      matchesStartDate = tx.date >= filterStartDate;
    }
    let matchesEndDate = true;
    if (filterEndDate) {
      matchesEndDate = tx.date <= filterEndDate;
    }

    // Min & Max Amount Range filter
    let matchesMinAmount = true;
    const minAmt = parseFloat(filterMinAmount);
    if (!isNaN(minAmt) && minAmt >= 0) {
      matchesMinAmount = tx.amount >= minAmt;
    }
    let matchesMaxAmount = true;
    const maxAmt = parseFloat(filterMaxAmount);
    if (!isNaN(maxAmt) && maxAmt >= 0) {
      matchesMaxAmount = tx.amount <= maxAmt;
    }
    
    // Multi-category & single category filter
    let matchesCategory = true;
    if (selectedCategories.length > 0) {
      matchesCategory = selectedCategories.includes(tx.category);
    } else if (filterCategory !== 'all') {
      matchesCategory = tx.category === filterCategory;
    }
    
    // Account filter
    const matchesAccount = filterAccountId === 'all' || tx.accountId === filterAccountId;
    
    return matchesType && matchesSearch && matchesStartDate && matchesEndDate && matchesMinAmount && matchesMaxAmount && matchesCategory && matchesAccount;
  });

  const filteredIncomeTotal = filteredTransactions
    .filter(tx => !tx.isAdjustment && tx.type === 'income')
    .reduce((sum, tx) => sum + Math.abs(tx.amount || 0), 0);

  const filteredExpenseTotal = filteredTransactions
    .filter(tx => !tx.isAdjustment && tx.type === 'expense')
    .reduce((sum, tx) => sum + Math.abs(tx.amount || 0), 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Forms Column (Forms to Add Tx & Perform Mutasi) */}
      <div className="space-y-6 lg:col-span-1">
        
        {/* Panel Input Transaksi Terpadu (Mode Cepat + Detail Lengkap) */}
        <div id="tx-input-form-card" className="bg-white p-5 rounded-xl border border-slate-200 space-y-4">
          {/* Header + Mode Cepat / Detail Lengkap Toggle */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <PlusCircle className="h-5 w-5 text-blue-600 shrink-0" aria-hidden="true" />
              <h3 className="font-bold text-slate-900 text-sm">Catat &amp; Jurnal</h3>
            </div>
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
              <button
                type="button"
                onClick={() => setIsDetailExpanded(false)}
                className={`px-2.5 py-1 min-h-[32px] rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  !isDetailExpanded
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Mode Cepat
              </button>
              <button
                type="button"
                onClick={() => setIsDetailExpanded(true)}
                className={`px-2.5 py-1 min-h-[32px] rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                  isDetailExpanded
                    ? 'bg-white text-blue-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Detail Lengkap
              </button>
            </div>
          </div>

          {/* 4 Unified Daily Tabs: Keluar | Masuk | Transfer | Tagihan */}
          <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-lg">
            {(
              [
                { id: 'expense', label: 'Keluar' },
                { id: 'income', label: 'Masuk' },
                { id: 'transfer', label: 'Transfer' },
                { id: 'bills', label: upcomingBillsCount > 0 ? `Tagihan (${upcomingBillsCount})` : 'Tagihan' },
              ] as Array<{ id: QuickAddMode; label: string }>
            ).map((tab) => {
              const isActive = unifiedTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setUnifiedTab(tab.id);
                    if (tab.id === 'expense' || tab.id === 'income') {
                      setType(tab.id);
                      if (tab.id !== 'income') setReceiptType('operating_income');
                      setHasManuallySelectedCategory(false);
                      const typeCounts: Record<string, number> = {};
                      transactions.forEach((tx) => {
                        if (tx.type === tab.id && tx.category) {
                          typeCounts[tx.category] = (typeCounts[tx.category] || 0) + 1;
                        }
                      });
                      const topForType = Object.entries(typeCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
                      const cats = getCategoriesByType(tab.id);
                      if (topForType) {
                        setCategory(topForType);
                      } else if (cats.length > 0) {
                        setCategory(cats[0]);
                      }
                    }
                  }}
                  className={`min-h-[36px] px-1.5 py-1.5 rounded-md text-xs font-semibold transition cursor-pointer whitespace-nowrap truncate ${
                    isActive
                      ? 'bg-white text-blue-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Compact Utility Row: Impor Mutasi, Aturan Otomatis, Bayar KPR (Detail Lengkap) */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setIsStatementImportOpen(true)}
              className="px-2.5 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer border bg-white hover:bg-slate-50 text-slate-700 border-slate-200 whitespace-nowrap"
              title="Impor CSV atau tempel mutasi bank & e-money"
            >
              <Upload className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
              <span>Impor Mutasi</span>
            </button>
            <button
              type="button"
              onClick={() => setIsAutoRulesModalOpen(true)}
              className="px-2.5 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer border bg-white hover:bg-slate-50 text-slate-700 border-slate-200 whitespace-nowrap"
              title="Kelola aturan auto-kategorisasi permanen"
            >
              <Wand2 className="h-3.5 w-3.5 shrink-0 text-blue-600" aria-hidden="true" />
              <span>Aturan ({categorizationRules.filter((r) => r.isActive).length})</span>
            </button>
            {allDebts.filter((d) => d.balance > 0).length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setUnifiedTab('expense');
                  setIsDetailExpanded(true);
                  activateDebtPaymentMode();
                }}
                className={`px-2.5 py-1.5 min-h-[36px] rounded-lg text-xs font-semibold flex items-center gap-1 transition cursor-pointer border whitespace-nowrap ${
                  isDebtPayMode && unifiedTab === 'expense'
                    ? 'bg-emerald-700 text-white border-emerald-700'
                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border-emerald-200'
                }`}
              >
                <Wallet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Bayar KPR / Utang</span>
              </button>
            )}
          </div>

          {/* Transfer / Top-Up Mode (Inline) */}
          {unifiedTab === 'transfer' && (
            <UnifiedQuickTransferPanel
              accounts={accounts}
              onTransferFunds={onTransferFunds}
            />
          )}

          {/* Bayar Tagihan Jatuh Tempo Mode (Inline) */}
          {unifiedTab === 'bills' && (
            <UnifiedQuickBillsPanel
              accounts={accounts}
              debts={debts}
              transactions={transactions}
              recurringTransactions={recurringTransactions}
              onAddTransaction={onAddTransaction}
              onSettleRecurringBill={onSettleRecurringBill}
              onOpenDetailedDebtPayment={(debtId) => {
                setUnifiedTab('expense');
                setIsDetailExpanded(true);
                activateDebtPaymentMode(debtId);
              }}
            />
          )}

          {/* Expense / Income / Detail Lengkap Form */}
          {(unifiedTab === 'expense' || unifiedTab === 'income') && (
            <>
              {/* Compact Collapsible Natural Language Input (Clean Product Copy) */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowNaturalLanguageInput((v) => !v)}
                  className="w-full px-3 py-2.5 min-h-[40px] flex items-center justify-between gap-2 text-xs font-semibold text-slate-700 hover:bg-slate-100/80 transition cursor-pointer"
                >
                  <span className="inline-flex items-center gap-2 min-w-0 truncate">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                    <span className="truncate">Catat lewat kalimat (contoh: Kopi 35rb OVO)</span>
                  </span>
                  {showNaturalLanguageInput ? (
                    <ChevronUp className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
                  )}
                </button>
                {showNaturalLanguageInput && (
                  <div className="px-3 pb-3 pt-1 space-y-2 border-t border-slate-200/80">
                    <form onSubmit={handleParseNaturalLanguageTx} className="relative">
                      <input
                        type="text"
                        value={naturalLanguageInput}
                        onChange={(e) => setNaturalLanguageInput(e.target.value)}
                        placeholder="Ketik: Makan siang bakso 35rb pakai tunai kemarin..."
                        className="w-full bg-white border border-slate-300 rounded-lg pl-3 pr-24 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:ring-1 focus:ring-blue-500"
                      />
                      <button
                        type="submit"
                        disabled={isParsingNaturalTx || !naturalLanguageInput.trim()}
                        className="absolute right-1 top-1 bottom-1 px-3 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded-md text-xs font-semibold transition flex items-center gap-1 cursor-pointer"
                      >
                        {isParsingNaturalTx ? (
                          <RefreshCw className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                        )}
                        <span>{isParsingNaturalTx ? 'Isi...' : 'Isi Form'}</span>
                      </button>
                    </form>
                    {naturalTxParseNotice && (
                      <div
                        className={`p-2 rounded-lg text-xs flex items-start gap-2 border ${
                          naturalTxParseIsFallback
                            ? 'bg-amber-50 border-amber-200 text-amber-900'
                            : 'bg-blue-50 border-blue-200 text-blue-900'
                        }`}
                      >
                        {naturalTxParseIsFallback ? (
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        )}
                        <p className="leading-snug">{naturalTxParseNotice}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              <form onSubmit={handleAddTxSubmit} className="space-y-3.5">
                {/* Detail Lengkap: Full 4-Type Selector (Keluar / Masuk / Nabung / Invest) */}
                {isDetailExpanded && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                      Tipe Jurnal Lanjutan (KPR, Tabungan &amp; Investasi)
                    </label>
                    <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-lg">
                      {(['expense', 'income', 'saving', 'investment'] as TransactionType[]).map((t) => (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            setType(t);
                            if (t === 'expense' || t === 'income') setUnifiedTab(t);
                            if (t !== 'income') setReceiptType('operating_income');
                            setHasManuallySelectedCategory(false);
                            const typeCounts: Record<string, number> = {};
                            transactions.forEach((tx) => {
                              if (tx.type === t && tx.category) {
                                typeCounts[tx.category] = (typeCounts[tx.category] || 0) + 1;
                              }
                            });
                            const topForType = Object.entries(typeCounts).sort((a, b) => b[1] - a[1])[0]?.[0];
                            const cats = getCategoriesByType(t);
                            if (topForType) {
                              setCategory(topForType);
                            } else if (cats.length > 0) {
                              setCategory(cats[0]);
                            }
                          }}
                          className={`text-xs py-1.5 rounded-md font-semibold transition cursor-pointer ${
                            type === t
                              ? 'bg-white text-blue-700 shadow-xs'
                              : 'text-slate-600 hover:text-slate-800'
                          }`}
                        >
                          {t === 'expense' ? 'Keluar' : t === 'income' ? 'Masuk' : t === 'saving' ? 'Nabung' : 'Invest'}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* AMOUNT-FIRST: Nominal + Valas Currency Selector + Quick Presets */}
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label htmlFor="tx-unified-amount-input" className="block text-xs font-semibold text-slate-600">
                      Nominal Transaksi
                    </label>
                    <select
                      aria-label="Mata uang transaksi"
                      value={inputCurrency}
                      onChange={(e) => setInputCurrency(e.target.value as CurrencyCode)}
                      className="bg-white border border-slate-200 rounded-md px-2 py-0.5 text-xs font-mono font-semibold text-slate-700 cursor-pointer"
                    >
                      {SUPPORTED_CURRENCIES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.code}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="relative">
                    <span className="absolute left-3 top-2.5 text-xs font-bold font-mono text-slate-500">
                      {inputCurrency === 'IDR' ? 'Rp' : inputCurrency}
                    </span>
                    <FormattedNumberInput
                      id="tx-unified-amount-input"
                      placeholder="0"
                      value={amount}
                      onChange={(val) => handleAmountChangeWithUnitSync(val)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-11 pr-3 py-2.5 text-base font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      required
                    />
                  </div>
                  {inputCurrency !== 'IDR' && parseFloat(amount) > 0 && (
                    <div className="mt-1 text-xs font-mono tabular-nums text-blue-700">
                      ≈ {formatterIDR.format(convertToIdr(normalizeAbsAmount(parseFloat(amount)), inputCurrency, fxRates))}{' '}
                      (Kurs 1 {inputCurrency} = {formatterIDR.format(getFxRateToIdr(inputCurrency, fxRates))})
                    </div>
                  )}
                  {inputCurrency === 'IDR' && !isDetailExpanded && (
                    <div className="flex flex-wrap gap-1.5 mt-2">
                      {QUICK_NOMINAL_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => handleAmountChangeWithUnitSync(String(preset))}
                          className="px-2.5 py-1 min-h-[30px] rounded-md border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-xs font-mono tabular-nums font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
                        >
                          {preset >= 1000000 ? `${preset / 1000000}jt` : `${preset / 1000}rb`}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Live Auto-Categorization Rule Match Banner */}
                {liveMatchedRule && (
                  <div className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 text-blue-900">
                      <span className="font-semibold">Aturan cocok:</span>{' '}
                      <span className="font-bold">{liveMatchedRule.targetCategory}</span>
                      {liveMatchedRule.isReimbursableDefault ? ' · Talangan 1150' : ''}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setCategory(liveMatchedRule.targetCategory);
                        setHasManuallySelectedCategory(true);
                        if (liveMatchedRule.targetAccountId) {
                          setAccountId(liveMatchedRule.targetAccountId);
                        }
                        if (liveMatchedRule.isReimbursableDefault) {
                          setIsReimbursable(true);
                          setReimbursementCounterparty(
                            liveMatchedRule.reimbursableCounterpartyDefault || 'Kantor / Rekan'
                          );
                        }
                      }}
                      className="px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white font-semibold shrink-0 cursor-pointer"
                    >
                      Terapkan
                    </button>
                  </div>
                )}

            {/* Jenis Penerimaan (tampil di Detail Lengkap atau saat non-operating dipilih) */}
            {type === 'income' &&
              (isDetailExpanded || receiptType !== 'operating_income') &&
              (uiMode === 'advanced' || receiptType !== 'operating_income' ? (
                <div className="p-2.5 bg-emerald-50/70 border border-emerald-200 rounded-xl space-y-1.5">
                  <label className="block text-xs font-bold text-emerald-900">
                    Sifat Penerimaan Kas
                  </label>
                  <select
                    value={receiptType}
                    onChange={(e) => setReceiptType(e.target.value as ReceiptType)}
                    className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="operating_income">Penghasilan / Gaji / Usaha (Masuk Laba-Rugi 4xxx)</option>
                    <option value="receivable_collection">Pelunasan Piutang (Kredit 1150, Bukan Laba)</option>
                    <option value="customer_advance">Uang Muka / Dana Titipan (Kredit 2190, Bukan Laba)</option>
                    <option value="loan_proceeds">Pencairan Pinjaman / Utang (Kredit 2300, Bukan Laba)</option>
                    <option value="capital_injection">Setoran Modal Pribadi (Kredit 3100, Bukan Laba)</option>
                  </select>
                  {receiptType !== 'operating_income' && (
                    <p className="text-xs text-emerald-800 leading-snug">
                      Kas bertambah di rekening, tetapi <strong>tidak menggelembungkan Laba-Rugi maupun estimasi PPh 21</strong>.
                    </p>
                  )}
                </div>
              ) : (
                <details className="p-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs">
                  <summary className="cursor-pointer font-semibold text-slate-600 hover:text-slate-900 select-none">
                    Opsi Akuntansi: Penerimaan Non-Penghasilan (Piutang / Titipan / Modal)
                  </summary>
                  <div className="mt-2 space-y-1.5">
                    <select
                      value={receiptType}
                      onChange={(e) => setReceiptType(e.target.value as ReceiptType)}
                      className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="operating_income">Penghasilan / Gaji (Default, Masuk Pemasukan)</option>
                      <option value="receivable_collection">Pelunasan Piutang Teman/Klien (Bukan Penghasilan)</option>
                      <option value="customer_advance">Uang Muka / Dana Titipan (Bukan Penghasilan)</option>
                      <option value="loan_proceeds">Pencairan Pinjaman / Utang (Bukan Penghasilan)</option>
                      <option value="capital_injection">Setoran Modal Pribadi (Bukan Penghasilan)</option>
                    </select>
                    <p className="text-xs text-slate-500 leading-snug">
                      Biarkan default untuk gaji/bonus/hasil usaha. Ubah hanya jika kas masuk berasal dari pelunasan piutang, titipan, atau pinjaman.
                    </p>
                  </div>
                </details>
              ))}

            {/* Tanggal */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Tanggal</label>
              <div className="relative">
                <Calendar className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
                  required
                />
              </div>
            </div>

            {/* Akun Sumber/Penerima */}
            <div>
              <label className="block text-xs font-semibold text-slate-600 mb-1">Akun Keuangan</label>
              <select
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
              >
                {accounts.map(acc => {
                  const isCreditOrPaylater = acc.type === 'credit-card' || acc.type === 'paylater';
                  const label = isCreditOrPaylater ? 'Sisa Limit: ' : 'Saldo: ';
                  return (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({label}{formatterIDR.format(acc.currentBalance)})
                    </option>
                  );
                })}
              </select>
            </div>

            {/* Kategori dengan Autosuggestion Master COA */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <label className="block text-xs font-semibold text-slate-600">Kategori</label>
                  {isSuggestingCategory && (
                    <span className="flex items-center gap-1 text-xs text-blue-700 font-bold bg-blue-50 px-2 py-0.5 rounded-md">
                      <RefreshCw className="h-3 w-3 animate-spin" />
                      Menganalisis...
                    </span>
                  )}
                </div>
                {masterCoaDescriptionSuggestion && (
                  <span className="text-xs font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-md flex items-center gap-1">
                    <Award className="h-3 w-3 text-blue-600" />
                    {uiMode === 'personal' ? 'Saran Kategori' : 'Saran Kategori & COA'}
                  </span>
                )}
              </div>

              <select
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setHasManuallySelectedCategory(true);
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
              >
                {unifiedCategoryGroups.map((group) => (
                  <optgroup key={group.groupName} label={group.groupName}>
                    {group.items.map((opt) => {
                      const label =
                        uiMode === 'advanced'
                          ? `${opt.name} · [${opt.coaCode}]${opt.usageCount > 0 ? ` (${opt.usageCount}x)` : ''}`
                          : `${opt.name}${opt.usageCount > 0 ? ` (${opt.usageCount}x)` : ''}`;
                      return (
                        <option key={opt.name} value={opt.name}>
                          {label}
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
                {category &&
                  !unifiedCategoryOptions.some(
                    (opt) => opt.name.toLowerCase() === category.toLowerCase()
                  ) && (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  )}
              </select>

              {/* Single Unified Category -> Auto-Mapped COA Read-only Indicator (Advanced Mode only) */}
              {uiMode === 'advanced' && category && (
                <div className="mt-1.5 flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200/80 text-xs text-slate-600">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Layers className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                    <span className="truncate">
                      Pemetaan Akuntansi Otomatis:{' '}
                      <strong className="font-mono text-slate-800">
                        [{selectedCategoryCoaInfo.coaCode}]
                      </strong>{' '}
                      <span className="font-semibold text-slate-700">
                        {selectedCategoryCoaInfo.coaName}
                      </span>
                    </span>
                  </div>
                  <span className="px-1.5 py-0.5 rounded bg-white border border-slate-200 text-xs font-bold text-slate-600 shrink-0">
                    {selectedCategoryCoaInfo.reportName === 'Neraca (Posisi Keuangan)' ? 'Neraca' : 'Laba-Rugi'}
                  </span>
                </div>
              )}

              {masterCoaDescriptionSuggestion && (
                <div className="mt-2 p-2.5 bg-blue-50 border border-blue-200 rounded-xl flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-blue-900 font-medium min-w-0">
                    <Tag className="h-4 w-4 text-blue-600 shrink-0" />
                    <div className="truncate text-xs">
                      <span className="font-extrabold text-blue-800">Rekomendasi Kategori:</span>{' '}
                      <span className="font-bold">{masterCoaDescriptionSuggestion.category}</span>{' '}
                      {uiMode === 'advanced' && (
                        <>
                          <span className="font-mono text-xs bg-blue-200/80 px-1.5 py-0.5 rounded text-blue-950 font-bold">
                            COA {masterCoaDescriptionSuggestion.coaCode}
                          </span>{' '}
                        </>
                      )}
                      {masterCoaDescriptionSuggestion.count > 0 && (
                        <span className="text-xs text-blue-700 font-bold">
                          ({masterCoaDescriptionSuggestion.count}x terpakai)
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCategory(masterCoaDescriptionSuggestion.category);
                      setHasManuallySelectedCategory(true);
                    }}
                    className="px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg transition shrink-0 cursor-pointer shadow-xs flex items-center gap-1"
                  >
                    Pilih Kategori
                  </button>
                </div>
              )}

              {/* Top Frequent Unified Categories Quick Chips */}
              {masterCoaCategoryAutosuggestions.length > 0 && (
                <div className="mt-2.5 space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                    <span className="flex items-center gap-1 text-slate-600">
                      <TrendingUp className="h-3.5 w-3.5 text-amber-700" /> Kategori Terpopuler ({type.toUpperCase()})
                    </span>
                    {uiMode === 'advanced' && (
                      <span className="text-xs text-slate-500 font-normal">Sudah Terhubung ke COA</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {masterCoaCategoryAutosuggestions.slice(0, 6).map((item) => {
                      const isSelected = category === item.categoryName;
                      return (
                        <button
                          key={`${item.coaCode}-${item.categoryName}`}
                          type="button"
                          onClick={() => {
                            setCategory(item.categoryName);
                            setHasManuallySelectedCategory(true);
                          }}
                          title={`Otomatis masuk ke COA [${item.coaCode}] ${item.coaName}`}
                          className={`text-xs px-2.5 py-1 rounded-lg border font-bold transition flex items-center gap-1.5 cursor-pointer ${
                            isSelected
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700'
                          }`}
                        >
                          <span>{item.categoryName}</span>
                          {uiMode === 'advanced' && (
                            <span
                              className={`text-xs font-mono font-bold px-1 py-0.2 rounded ${
                                isSelected ? 'bg-blue-700 text-blue-100' : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {item.coaCode}
                            </span>
                          )}
                          {item.count > 0 && (
                            <span
                              className={`text-xs px-1.5 py-0.2 rounded-full font-bold ${
                                isSelected ? 'bg-blue-800 text-blue-100' : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {item.count}x
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* --- Kaitan Khusus Modul (Hutang, Investasi, dsb.) --- */}
            
            {/* 1. Pembayaran Cicilan Hutang & KPR (Satu Proses Terpusat) */}
            {isDebtPayMode && (() => {
              const activeDebtsList = allDebts.filter((d) => d.balance > 0);
              const selectedDebtObj = activeDebtsList.find((d) => d.id === linkedDebtId);
              const sourceAccObj = accounts.find((a) => a.id === accountId);
              const parsedPayAmt = Math.abs(parseFloat(amount) || 0);
              const canSplitLoan = Boolean(
                selectedDebtObj && !selectedDebtObj.isAccount && (selectedDebtObj.interestRate || 0) > 0
              );
              const activeInterestAmt =
                canSplitLoan && splitPrincipalInterest
                  ? Math.min(parsedPayAmt, Math.abs(parseFloat(interestPortion) || 0))
                  : 0;
              const effectivePrincipalPay = Math.max(0, parsedPayAmt - activeInterestAmt);
              const isInsufficientSource = Boolean(sourceAccObj && parsedPayAmt > 0 && sourceAccObj.currentBalance < parsedPayAmt);
              const isOverDebtBalance = Boolean(selectedDebtObj && effectivePrincipalPay > selectedDebtObj.balance);
              const isSameCardAccount = Boolean(linkedDebtId && linkedDebtId === `acc-debt-${accountId}`);

              return (
                <div className="bg-emerald-50/70 p-4 rounded-xl border border-emerald-200 space-y-3 animate-slide-in">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-emerald-900">
                      <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                      Pembayaran Cicilan Hutang &amp; KPR
                    </div>
                    <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      1 Proses Terintegrasi
                    </span>
                  </div>
                  <p className="text-xs text-emerald-800/90 leading-snug">
                    Mencatat pengeluaran jurnal, memotong saldo rekening sumber, dan mengurangi sisa pokok hutang/KPR secara bersamaan tanpa duplikasi.
                  </p>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Pilih Hutang / KPR yang Dibayar atau Dilunasi
                    </label>
                    {activeDebtsList.length === 0 ? (
                      <div className="text-xs text-rose-600 bg-rose-50 px-3 py-2 rounded-lg border border-rose-100 font-medium">
                        Belum ada catatan utang atau KPR aktif. Silakan tambah utang atau KPR baru melalui menu <strong>Hutang</strong> terlebih dahulu.
                      </div>
                    ) : (
                      <select
                        value={linkedDebtId}
                          onChange={(e) => {
                          const nextId = e.target.value;
                          setLinkedDebtId(nextId);
                          const picked = activeDebtsList.find((d) => d.id === nextId);
                          if (picked) {
                            const suggested =
                              picked.minPayment > 0 ? Math.min(picked.minPayment, picked.balance) : picked.balance;
                            const roundedSuggested = Math.round(suggested);
                            setAmount(String(roundedSuggested));
                            const hasRate = !picked.isAccount && (picked.interestRate || 0) > 0;
                            setSplitPrincipalInterest(hasRate);
                            setInterestPortion(String(estimateMonthlyDebtInterest(picked, roundedSuggested)));
                            const isKpr =
                              picked.category === 'KPR / Properti' || Boolean((picked as Debt).kprScheme);
                            if (isKpr) {
                              setCategory(kprCoaMapping.principalPaymentCategory || 'Cicilan KPR');
                            } else if (category.trim().toLowerCase() === (kprCoaMapping.principalPaymentCategory || 'Cicilan KPR').toLowerCase()) {
                              setCategory('Cicilan / Pelunasan Utang');
                            }
                            setDescription(
                              isKpr
                                ? `Pembayaran Cicilan KPR: ${picked.name}`
                                : `Pembayaran Cicilan Hutang: ${picked.name}`
                            );
                          }
                        }}
                        className="w-full bg-white border border-emerald-300 rounded-lg px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 text-slate-800 font-bold cursor-pointer"
                        required
                      >
                        <option value="">-- Pilih Hutang / KPR / Tagihan --</option>
                        {activeDebtsList.map((d) => {
                          const isKpr = d.category === 'KPR / Properti' || Boolean((d as Debt).kprScheme);
                          return (
                            <option key={d.id} value={d.id}>
                              {isKpr ? '[KPR] ' : ''}{d.name} (Sisa: {formatterIDR.format(d.balance)})
                            </option>
                          );
                        })}
                      </select>
                    )}
                  </div>

                  {selectedDebtObj && (
                    <div className="bg-white rounded-xl border border-emerald-200/80 p-3 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {(selectedDebtObj.category === 'KPR / Properti' || Boolean((selectedDebtObj as Debt).kprScheme)) && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-blue-100 text-blue-700 rounded text-xs font-bold shrink-0">
                              <Home className="h-3 w-3" /> KPR
                            </span>
                          )}
                          <span className="font-extrabold text-slate-800 truncate">{selectedDebtObj.name}</span>
                        </div>
                        <span className="text-xs font-bold text-slate-500">
                          Bunga {selectedDebtObj.interestRate}% • Jth Tempo Tgl {selectedDebtObj.dueDay || '-'}
                        </span>
                      </div>

                      {(selectedDebtObj.category === 'KPR / Properti' || Boolean((selectedDebtObj as Debt).kprScheme)) && (() => {
                        const effCoa = resolveEffectiveKprCoaMapping(kprCoaMapping, (selectedDebtObj as Debt).kprCoaSnapshot);
                        const srcCoa = sourceAccObj ? getAccountCoaMapping(sourceAccObj, storedCoaList) : { code: '1200', name: 'Bank' };
                        const schemePreview = calculateKprInstallmentBreakdown({
                          debt: selectedDebtObj as Debt,
                          paymentAmount: parsedPayAmt > 0 ? parsedPayAmt : (selectedDebtObj.minPayment || selectedDebtObj.balance || 0),
                          paymentDate: date,
                          baseCoaMapping: kprCoaMapping,
                          creditAccountCoaCode: srcCoa.code,
                        });
                        return (
                          <div className="text-xs font-mono tabular-nums text-blue-700 bg-blue-50/70 border border-blue-100 rounded-lg px-2.5 py-1.5 space-y-0.5">
                            <div>
                              Skema KPR: <strong>{schemePreview.phaseLabel} ({schemePreview.activeAnnualRate}%/thn)</strong> · Bulan ke-{schemePreview.elapsedMonths}
                            </div>
                            {uiMode === 'advanced' && (
                              <div>
                                COA Pokok: Dr {effCoa.principalLiabilityCode} · COA Bunga L/R: Dr {effCoa.interestExpenseCode} ({effCoa.interestExpenseCategory}) · Cr {srcCoa.code}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      <div className="grid grid-cols-2 gap-2 text-xs">
                        <div className="bg-slate-50 p-2 rounded-lg">
                          <span className="text-slate-500 block font-semibold">Sisa Pokok Saat Ini</span>
                          <strong className="text-rose-700 font-mono text-xs">
                            {formatterIDR.format(selectedDebtObj.balance)}
                          </strong>
                        </div>
                        <div className="bg-slate-50 p-2 rounded-lg">
                          <span className="text-slate-500 block font-semibold">Cicilan Bulanan</span>
                          <strong className="text-slate-800 font-mono text-xs">
                            {formatterIDR.format(selectedDebtObj.minPayment || 0)}
                          </strong>
                        </div>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {selectedDebtObj.minPayment > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              const cicilan = Math.round(Math.min(selectedDebtObj.minPayment, selectedDebtObj.balance));
                              setAmount(String(cicilan));
                              const hasRate = !selectedDebtObj.isAccount && (selectedDebtObj.interestRate || 0) > 0;
                              setSplitPrincipalInterest(hasRate);
                              setInterestPortion(String(estimateMonthlyDebtInterest(selectedDebtObj, cicilan)));
                              const isKpr =
                                selectedDebtObj.category === 'KPR / Properti' ||
                                Boolean((selectedDebtObj as Debt).kprScheme);
                              setDescription(
                                isKpr
                                  ? `Pembayaran Cicilan KPR: ${selectedDebtObj.name}`
                                  : `Pembayaran Cicilan Hutang: ${selectedDebtObj.name}`
                              );
                            }}
                            className="flex-1 py-1.5 px-2.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded-lg text-xs font-bold transition cursor-pointer"
                          >
                            Isi Cicilan ({formatterIDR.format(Math.min(selectedDebtObj.minPayment, selectedDebtObj.balance))})
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            const payoff = Math.round(selectedDebtObj.balance);
                            setAmount(String(payoff));
                            setSplitPrincipalInterest(false);
                            setInterestPortion('0');
                            const isKpr =
                              selectedDebtObj.category === 'KPR / Properti' ||
                              Boolean((selectedDebtObj as Debt).kprScheme);
                            setDescription(
                              isKpr
                                ? `Pelunasan Penuh KPR: ${selectedDebtObj.name}`
                                : `Pelunasan Penuh Hutang: ${selectedDebtObj.name}`
                            );
                          }}
                          className="flex-1 py-1.5 px-2.5 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-bold transition cursor-pointer"
                        >
                          Lunasi Penuh ({formatterIDR.format(selectedDebtObj.balance)})
                        </button>
                      </div>

                      {canSplitLoan && (
                        <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg space-y-2 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <label className="flex items-center gap-2 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={splitPrincipalInterest}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setSplitPrincipalInterest(checked);
                                  if (checked) {
                                    setInterestPortion(
                                      String(estimateMonthlyDebtInterest(selectedDebtObj, parsedPayAmt))
                                    );
                                  } else {
                                    setInterestPortion('0');
                                  }
                                }}
                                className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                              />
                              <span className="font-bold text-slate-700">
                                Pisahkan Pokok &amp; Bunga ke Laba Rugi
                              </span>
                            </label>
                            {splitPrincipalInterest && (
                              <button
                                type="button"
                                onClick={() =>
                                  setInterestPortion(String(estimateMonthlyDebtInterest(selectedDebtObj, parsedPayAmt)))
                                }
                                className="px-2 py-0.5 rounded bg-white border border-slate-200 hover:bg-slate-100 text-xs font-bold text-blue-700 transition cursor-pointer whitespace-nowrap shrink-0"
                              >
                                Hitung Otomatis
                              </button>
                            )}
                          </div>
                          {splitPrincipalInterest && (
                            <div className="space-y-1.5 pt-1 border-t border-slate-200/80">
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <span className="text-slate-500 block font-semibold mb-1">
                                    Porsi Bunga (Beban Laba Rugi)
                                  </span>
                                  <input
                                    type="number"
                                    min="0"
                                    max={Math.max(0, parsedPayAmt)}
                                    value={interestPortion}
                                    onChange={(e) => setInterestPortion(e.target.value)}
                                    className="w-full bg-white border border-slate-200 rounded px-2 py-1 font-mono tabular-nums font-bold text-slate-800"
                                  />
                                </div>
                                <div className="flex flex-col justify-between bg-white border border-slate-200 rounded px-2 py-1">
                                  <span className="text-slate-500 font-semibold">Porsi Pokok (- Utang)</span>
                                  <span className="font-mono tabular-nums font-bold text-emerald-700">
                                    {formatterIDR.format(effectivePrincipalPay)}
                                  </span>
                                </div>
                              </div>
                              <p className="text-xs leading-snug text-slate-500">
                                Catatan: Sisa utang hanya berkurang sebesar <strong>Porsi Pokok</strong>. Pastikan saldo utang di Master Utang adalah <strong>sisa pokok murni</strong> (bukan saldo sementara bank yang sudah ditambah tagihan bunga). Nominal bunga bisa disesuaikan agar cocok Rp 0 dengan mutasi bank.
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {parsedPayAmt > 0 && (
                        <div className="pt-2 border-t border-slate-100 space-y-1 text-xs">
                          {sourceAccObj && (
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-500 font-semibold">Saldo {sourceAccObj.name}:</span>
                              <span className={`font-mono font-bold ${isInsufficientSource ? 'text-rose-600' : 'text-slate-800'}`}>
                                {formatterIDR.format(sourceAccObj.currentBalance)} &rarr;{' '}
                                {formatterIDR.format(
                                  applyAccountBalanceChange(
                                    sourceAccObj,
                                    getTransactionAccountDelta({ type: 'expense', amount: parsedPayAmt })
                                  ).currentBalance
                                )}
                              </span>
                            </div>
                          )}
                          {(() => {
                            const creditCardTarget = selectedDebtObj.isAccount
                              ? accounts.find((a) => `acc-debt-${a.id}` === selectedDebtObj.id)
                              : null;
                            if (creditCardTarget) {
                              const projectedCard = applyCreditBillPayment(creditCardTarget, parsedPayAmt, 'pay');
                              const nextBill = getAccountCreditBill(projectedCard);
                              return (
                                <>
                                  <div className="flex justify-between gap-2">
                                    <span className="text-slate-500 font-semibold">Sisa Tagihan Setelah Bayar:</span>
                                    <span className={`font-mono tabular-nums font-bold ${isOverDebtBalance ? 'text-rose-600' : 'text-emerald-700'}`}>
                                      {isOverDebtBalance
                                        ? 'Nominal melebihi sisa tagihan!'
                                        : nextBill <= 0
                                        ? 'Rp 0 (LUNAS!)'
                                        : formatterIDR.format(nextBill)}
                                    </span>
                                  </div>
                                  <div className="flex justify-between gap-2">
                                    <span className="text-slate-500 font-semibold">Proyeksi Sisa Limit {creditCardTarget.name}:</span>
                                    <span className="font-mono tabular-nums font-bold text-slate-800">
                                      {formatterIDR.format(creditCardTarget.currentBalance)} &rarr; {formatterIDR.format(projectedCard.currentBalance)}
                                    </span>
                                  </div>
                                </>
                              );
                            }
                            return (
                              <div className="flex justify-between gap-2">
                                <span className="text-slate-500 font-semibold">Sisa Pokok Setelah Bayar:</span>
                                <span className={`font-mono tabular-nums font-bold ${isOverDebtBalance ? 'text-rose-600' : 'text-emerald-700'}`}>
                                  {isOverDebtBalance
                                    ? 'Porsi pokok melebihi sisa utang!'
                                    : selectedDebtObj.balance - effectivePrincipalPay <= 0
                                    ? 'Rp 0 (LUNAS!)'
                                    : formatterIDR.format(selectedDebtObj.balance - effectivePrincipalPay)}
                                </span>
                              </div>
                            );
                          })()}
                        </div>
                      )}

                      {(isInsufficientSource || isOverDebtBalance || isSameCardAccount) && (
                        <div className="p-2 bg-rose-50 border border-rose-200 rounded-lg text-xs font-bold text-rose-700 flex items-start gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0 mt-0.5" />
                          <span>
                            {isSameCardAccount
                              ? 'Tidak dapat membayar tagihan kartu/paylater menggunakan rekening tagihan yang sama.'
                              : isInsufficientSource
                              ? `Saldo ${sourceAccObj?.name} tidak mencukupi untuk nominal cicilan ini.`
                              : `Porsi pokok pembayaran (${formatterIDR.format(effectivePrincipalPay)}) melebihi sisa pokok hutang (${formatterIDR.format(selectedDebtObj.balance)}).`}
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* 2. Penerimaan Hutang Baru */}
            {type === 'income' && category === 'Penerimaan Utang Baru' && (
              <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 space-y-3 animate-slide-in">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-blue-800">
                  <ShieldCheck className="h-4 w-4 text-blue-600 shrink-0" />
                  Pencatatan Hutang Baru
                </div>
                <div className="space-y-2.5 text-xs">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Nama Hutang / Kreditur</label>
                    <input
                      type="text"
                      placeholder="e.g. Pinjaman Bank Mandiri"
                      value={newDebtName}
                      onChange={(e) => setNewDebtName(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-medium"
                      required
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Bunga APR (%)</label>
                      <input
                        type="number"
                        placeholder="e.g. 12"
                        value={newDebtInterestRate}
                        onChange={(e) => setNewDebtInterestRate(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                        required
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Cicilan Min/Bulan (Rp)</label>
                      <FormattedNumberInput
                        placeholder="e.g. 400.000"
                        value={newDebtMinPayment}
                        onChange={(val) => setNewDebtMinPayment(val)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                        required
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Tujuan Hutang</label>
                      <select
                        value={newDebtPurpose}
                        onChange={(e) => setNewDebtPurpose(e.target.value as 'productive' | 'consumptive')}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
                      >
                        <option value="consumptive">Konsumtif</option>
                        <option value="productive">Produktif</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">Kategori Hutang</label>
                      <select
                        value={newDebtCategory}
                        onChange={(e) => setNewDebtCategory(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
                      >
                        {Array.from(new Set([...debtCategoryOptions, newDebtCategory].filter(Boolean))).map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Tujuan Pencairan
                    </label>
                    <select
                      value={newDebtDisbursementMode}
                      onChange={(e) => {
                        const mode = e.target.value as 'cash' | 'direct_asset' | 'direct_expense';
                        setNewDebtDisbursementMode(mode);
                        setNewDebtDisbursementCoaCode(mode === 'direct_asset' ? '1610' : '5900');
                      }}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
                    >
                      <option value="cash">Diterima ke kas / bank</option>
                      <option value="direct_asset">Langsung untuk aset</option>
                      <option value="direct_expense">Diteruskan untuk biaya</option>
                    </select>
                  </div>
                  {newDebtDisbursementMode !== 'cash' && (
                    <div>
                      <label className="block text-xs font-bold text-slate-600 mb-1">
                        Akun COA Tujuan
                      </label>
                      <select
                        value={newDebtDisbursementCoaCode}
                        onChange={(e) => setNewDebtDisbursementCoaCode(e.target.value)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
                      >
                        {storedCoaList
                          .filter((coa) =>
                            coa.category === (newDebtDisbursementMode === 'direct_asset' ? 'Asset' : 'Expense') &&
                            coa.normalBalance === 'Debet' &&
                            (newDebtDisbursementMode !== 'direct_asset' || !['1100', '1190', '1200', '1300'].includes(coa.code))
                          )
                          .map((coa) => (
                            <option key={coa.code} value={coa.code}>{coa.code} · {coa.name}</option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 3. Beli / Tambah Investasi Baru */}
            {(type === 'investment' || category === 'Beli Investasi Baru') && (
              <div className="bg-emerald-50/40 p-4 rounded-xl border border-emerald-100 space-y-3 animate-slide-in">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-emerald-800">
                  <ShieldCheck className="h-4 w-4 text-emerald-700 shrink-0" />
                  Koneksi Pembelian Investasi
                </div>
                <div className="space-y-2.5 text-xs">
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Nama Aset / Saham / Reksadana</label>
                    <input
                      type="text"
                      placeholder="e.g. Saham BBRI, Emas Antam, dsb."
                      value={newInvestmentName}
                      onChange={(e) => setNewInvestmentName(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">Kategori Aset</label>
                    <select
                      value={newInvestmentCategory}
                      onChange={(e) => setNewInvestmentCategory(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-medium"
                    >
                      {Array.from(new Set([...investmentCategoryOptions, newInvestmentCategory].filter(Boolean))).map((cat) => (
                        <option key={cat} value={cat}>{cat}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            )}

            {/* 4. Likuidasi / Penjualan Investasi */}
            {type === 'income' && category === 'Penjualan Investasi' && (
              <div className="bg-amber-50/50 p-4 rounded-xl border border-amber-100 space-y-3 animate-slide-in">
                <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-amber-800">
                  <ShieldCheck className="h-4 w-4 text-amber-700 shrink-0" />
                  Koneksi Likuidasi Investasi
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Pilih Aset Investasi yang Dijual</label>
                  {investments.length === 0 ? (
                    <div className="text-xs text-rose-700 bg-rose-50 px-3 py-2 rounded-lg border border-rose-100 font-medium">
                      Belum ada portofolio investasi yang aktif. Tambahkan investasi melalui menu "Investasi & Portofolio" atau "Beli Investasi Baru".
                    </div>
                  ) : (
                    <select
                      value={linkedInvestmentId}
                      onChange={(e) => setLinkedInvestmentId(e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                      required
                    >
                      <option value="">-- Pilih Instrumen Investasi --</option>
                      {investments.map(inv => (
                        <option key={inv.id} value={inv.id}>
                          {inv.name} ({formatterIDR.format(inv.balance)})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Biaya Broker &amp; PPh Final Penjualan (Opsional, Rp)
                  </label>
                  <FormattedNumberInput
                    placeholder="Contoh: 35.000 (0,25% fee + 0,1% PPh Final saham)"
                    value={invSellFeeOrTax}
                    onChange={(val) => setInvSellFeeOrTax(val)}
                    className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-700 font-semibold"
                  />
                  <p className="text-xs text-amber-800 mt-1">
                    Masukkan <strong>dana bersih yang masuk ke rekening</strong> pada kolom Nominal di atas; biaya/pajak ini otomatis dicatat ke COA 5910 agar perhitungan untung/rugi dan sisa unit tetap presisi.
                  </p>
                </div>
              </div>
            )}

            {/* 5. Perhitungan Satuan Investasi (Kuantitas x Harga Satuan) */}
            {(type === 'investment' || category === 'Beli Investasi Baru' || category === 'Penjualan Investasi' || linkedInvestmentId !== '') && (
              <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 space-y-3 animate-slide-in">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-blue-800">
                    <Coins className="h-4 w-4 text-blue-600 shrink-0" />
                    Perhitungan Satuan Investasi
                  </div>
                  <span className="text-xs bg-blue-100 text-blue-700 font-semibold px-2 py-0.5 rounded-full">
                    Otomatis Hitung Nominal
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  {/* Satuan */}
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Jenis Satuan
                    </label>
                    <select
                      value={invUnitName}
                      onChange={(e) => handleUnitPriceOrQtyChange(invUnitPrice, invQuantity, e.target.value)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                    >
                      {investmentUnitOptions.map((u) => (
                        <option key={u.value} value={u.value}>{u.label}</option>
                      ))}
                      {!investmentUnitOptions.some((u) => u.value === invUnitName) && invUnitName && (
                        <option value={invUnitName}>{invUnitName}</option>
                      )}
                    </select>
                  </div>

                  {/* Kuantitas */}
                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1">
                      Jumlah ({invUnitName})
                    </label>
                    <input
                      type="number"
                      step="any"
                      min="0"
                      placeholder={invUnitName === 'Lot' ? 'Min 1' : 'e.g. 10'}
                      value={invQuantity}
                      onChange={(e) => handleUnitPriceOrQtyChange(invUnitPrice, e.target.value, invUnitName)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                    />
                  </div>

                  {/* Harga Satuan dengan Tooltip Rumus */}
                  <div>
                    <div className="flex items-center gap-1.5 mb-1">
                      <label className="block text-xs font-bold text-slate-600">
                        {isGoldBuyContext
                          ? `Harga Beli / ${invUnitName || 'Gram'} (Rp)`
                          : isGoldSellContext
                          ? `Harga Jual (Buyback) / ${invUnitName || 'Gram'} (Rp)`
                          : `Harga per ${invUnitName === 'Lot' ? 'Lembar' : invUnitName} (Rp)`}
                      </label>
                      <div className="relative group inline-block">
                        <Info className="h-3.5 w-3.5 text-blue-600 hover:text-blue-700 cursor-help" />
                        <div className="absolute right-0 sm:left-1/2 sm:-translate-x-1/2 bottom-full mb-1.5 hidden group-hover:block w-64 p-2.5 bg-slate-900 text-white text-xs rounded-xl shadow-lg z-50 pointer-events-none border border-slate-700">
                          <div className="font-extrabold text-blue-300 border-b border-slate-700 pb-1 mb-1">
                            Rumus Otomatis Total Nominal
                          </div>
                          <p className="text-slate-200 font-medium leading-relaxed">
                            <strong className="text-white">Total Nominal</strong> = Harga Satuan × Jumlah Unit {invUnitName === 'Lot' ? '× 100 (1 Lot = 100 Lembar)' : ''}
                          </p>
                          <div className="mt-1.5 bg-slate-800 p-1.5 rounded text-xs font-mono text-blue-200">
                            {invUnitName === 'Lot'
                              ? 'Contoh: 2 Lot x Rp 5.000 x 100 = Rp 1.000.000'
                              : `Contoh: 10 ${invUnitName} x Rp 50.000 = Rp 500.000`}
                          </div>
                        </div>
                      </div>
                    </div>
                    <FormattedNumberInput
                      placeholder={
                        isGoldBuyContext
                          ? 'Harga Beli per Gram'
                          : isGoldSellContext
                          ? 'Harga Jual / Buyback per Gram'
                          : 'Harga Satuan'
                      }
                      value={invUnitPrice}
                      onChange={(val) => handleUnitPriceOrQtyChange(val, invQuantity, invUnitName)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                    />
                  </div>
                </div>

                {/* Khusus Emas (Dual Harga): Input Harga Jual / Buyback Hari Ini saat Pembelian */}
                {isGoldBuyContext && (
                  <div className="p-3 bg-amber-50/80 border border-amber-200 rounded-xl space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label className="block text-xs font-bold text-amber-900">
                        Harga Jual / Buyback Emas Hari Ini per {invUnitName || 'Gram'} (Opsional · Basis Penilaian Kenaikan)
                      </label>
                      {parseFloat(invUnitPrice) > 0 && parseFloat(invBuybackUnitPrice) > 0 && (() => {
                        const buyPx = parseFloat(invUnitPrice);
                        const sellPx = parseFloat(invBuybackUnitPrice);
                        const spread = buyPx - sellPx;
                        const spreadPct = buyPx > 0 ? (spread / buyPx) * 100 : 0;
                        return (
                          <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 shrink-0">
                            Spread: {formatterIDR.format(spread)} ({spreadPct.toFixed(1)}%)
                          </span>
                        );
                      })()}
                    </div>
                    <FormattedNumberInput
                      placeholder="Contoh: 1.450.000 (Harga Buyback Antam / Pegadaian hari ini)"
                      value={invBuybackUnitPrice}
                      onChange={(val) => setInvBuybackUnitPrice(val)}
                      className="w-full bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 text-slate-800 font-bold"
                    />
                    <p className="text-xs text-amber-800 leading-relaxed">
                      <strong>Dual-Harga Emas:</strong> Kolom <strong>Harga Beli</strong> di atas digunakan menghitung <em>Harga Beli Rata-Rata (Avg Price)</em> dan kas keluar, sedangkan <strong>Harga Jual (Buyback)</strong> digunakan menilai valuasi &amp; kenaikan pasti emas Anda.
                    </p>
                  </div>
                )}

                {isGoldSellContext && selectedSellAsset && (
                  <div className="p-2.5 bg-amber-50/80 border border-amber-200 rounded-lg text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      <strong>Referensi Emas:</strong> Avg Beli{' '}
                      <strong className="font-mono">
                        {formatterIDR.format(selectedSellAsset.purchaseUnitPrice || 0)}
                      </strong>{' '}
                      · Buyback Tercatat{' '}
                      <strong className="font-mono text-blue-700">
                        {formatterIDR.format(selectedSellAsset.currentUnitPrice || selectedSellAsset.unitPrice || 0)}
                      </strong>
                    </span>
                  </div>
                )}

                {/* Validation Alert for Stock Lot Rule */}
                {stockValidationError && (
                  <div className="bg-rose-50 border border-rose-200 p-2.5 rounded-lg text-rose-800 text-xs font-bold flex items-center gap-2 animate-shake">
                    <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0" />
                    <span>{stockValidationError}</span>
                  </div>
                )}

                {/* Saham Minimum Lot Realtime Warning */}
                {(category === 'Saham' || category === 'Investasi Saham' || newInvestmentCategory === 'Saham') &&
                  parseFloat(invQuantity) > 0 &&
                  ((invUnitName === 'Lot' && parseFloat(invQuantity) < 1) || (invUnitName === 'Lembar' && parseFloat(invQuantity) < 100)) && (
                  <div className="bg-amber-50 border border-amber-200 p-2.5 rounded-lg text-amber-800 text-xs font-medium flex items-start gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                    <div>
                      <strong className="font-extrabold block">Aturan Minimal Transaksi Saham:</strong>
                      Pembelian saham wajib minimal <span className="font-bold underline">1 Lot (100 lembar)</span>. Kuantitas yang Anda masukkan ({invQuantity} {invUnitName}) kurang dari batas minimum.
                    </div>
                  </div>
                )}

                {invUnitName === 'Lot' && (
                  <p className="text-xs text-blue-800 bg-blue-50 p-2 rounded-lg font-medium border border-blue-100">
                    <span className="font-bold">Info Saham:</span> 1 Lot = 100 lembar saham. Minimal transaksi adalah 1 Lot. Harga satuan diisi harga per lembar.
                  </p>
                )}

                {parseFloat(invQuantity) > 0 && parseFloat(invUnitPrice) > 0 && (
                  <div className="bg-white p-2.5 rounded-lg border border-blue-100 text-xs space-y-1">
                    <div className="flex justify-between items-center text-slate-600 font-medium">
                      <span>Rincian Pembelian:</span>
                      <span className="font-bold text-blue-700">
                        {invUnitName === 'Lot'
                          ? `${invQuantity} Lot (${parseFloat(invQuantity) * 100} Lembar)`
                          : `${invQuantity} ${invUnitName}`}
                      </span>
                    </div>
                    <div className="flex justify-between items-center text-slate-600 font-medium">
                      <span>Harga per {invUnitName === 'Lot' ? 'Lembar' : invUnitName}:</span>
                      <span className="font-bold text-slate-800">
                        {formatterIDR.format(parseFloat(invUnitPrice))}
                      </span>
                    </div>
                    <div className="flex justify-between items-center pt-1 border-t border-slate-100 text-slate-900 font-black">
                      <span>Total Hasil Perhitungan:</span>
                      <span className="text-sm text-blue-700">
                        {formatterIDR.format(
                          (invUnitName === 'Lot' ? parseFloat(invQuantity) * 100 : parseFloat(invQuantity)) *
                            parseFloat(invUnitPrice)
                        )}
                      </span>
                    </div>
                    <div className="mt-1 pt-1.5 border-t border-dashed border-blue-100 text-xs text-blue-800 leading-relaxed font-medium">
                      <span className="font-bold">Sistem Investasi DCA:</span> Pembelian baru ini akan memperbarui <span className="font-bold">Harga Pasar Terkini</span> dan secara otomatis menghitung ulang <span className="font-bold">Harga Rata-Rata Beli (DCA)</span> portofolio Anda.
                    </div>
                  </div>
                )}
              </div>
            )}

            <div>
              <div className="flex justify-between items-end mb-1">
                <label className="block text-xs font-semibold text-slate-600">Keterangan / Memo</label>
                <button 
                  type="button" 
                  onClick={handleSuggestCategory}
                  disabled={!description.trim() || isSuggestingCategory}
                  className="flex items-center gap-1 text-xs text-blue-700 hover:text-blue-800 font-bold bg-blue-50 hover:bg-blue-100 px-2 py-0.5 rounded cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <Tag className="h-3 w-3" />
                  Auto-Kategori
                </button>
              </div>
              <div className="relative">
                <FileText className="absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
                <input
                  type="text"
                  placeholder="Contoh: Beli saham BBRI / Emas 5 gram"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  onBlur={() => {
                    if (!hasManuallySelectedCategory) {
                      handleSuggestCategory();
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700"
                />
              </div>
            </div>

            {/* Talangan / Reimburse Toggle (Piutang 1150) */}
            {type === 'expense' && !isDebtPayMode && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={isReimbursable}
                    onChange={(e) => setIsReimbursable(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                  />
                  <span>Talangan / Reimburse (catat ke Piutang 1150, bukan beban)</span>
                </label>
                {isReimbursable && (
                  <input
                    type="text"
                    value={reimbursementCounterparty}
                    onChange={(e) => setReimbursementCounterparty(e.target.value)}
                    placeholder="Ditagihkan ke siapa? (misal: Kantor / Rina)"
                    className="w-full bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                )}
              </div>
            )}

            {/* Live Warning Block */}
            {liveWarning && (
              <div id="live-budget-warning" className="bg-rose-50 border border-rose-200 rounded-lg p-3 text-rose-700 space-y-1 animate-slide-in">
                <div className="flex items-center gap-1.5 font-bold text-xs uppercase text-rose-800">
                  <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0" />
                  Over-Budget Terdeteksi
                </div>
                <p className="text-xs text-rose-700 font-medium">
                  Pengeluaran ini akan melebihi sisa anggaran kategori <span className="font-bold">{category}</span> sebesar <span className="font-extrabold">{formatterIDR.format(liveWarning.exceeded)}</span>.
                </p>
                <div className="grid grid-cols-2 gap-2 pt-1.5 text-xs font-mono border-t border-rose-100 mt-1">
                  <div>
                    <span className="text-rose-700 block">Sisa Anggaran:</span>
                    <span className="font-black text-rose-700">{formatterIDR.format(liveWarning.sisa)}</span>
                  </div>
                  <div>
                    <span className="text-rose-700 block">Kelebihan:</span>
                    <span className="font-black text-rose-700">-{formatterIDR.format(liveWarning.exceeded)}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Pratinjau Dampak Saldo Rekening (Non-Debt Mode) */}
            {!isDebtPayMode && (() => {
              const selectedAcc = accounts.find((a) => a.id === accountId);
              const parsedAmt = Math.abs(parseFloat(amount) || 0);
              if (!selectedAcc || parsedAmt <= 0) return null;
              const isNewDebtCreate = type === 'income' && category === 'Penerimaan Utang Baru';
              const delta = getTransactionAccountDelta({
                type,
                amount: parsedAmt,
                linkedDebtAction: isNewDebtCreate ? 'create' : undefined,
                debtDisbursementMode: isNewDebtCreate ? newDebtDisbursementMode : undefined,
              });
              const projectedAcc = applyAccountBalanceChange(selectedAcc, delta);
              const isCredit = isCreditAccount(selectedAcc);
              const currentBill = isCredit ? getAccountCreditBill(selectedAcc) : 0;
              const projectedBill = isCredit ? getAccountCreditBill(projectedAcc) : 0;
              const isNegativeProjected = delta < 0 && projectedAcc.currentBalance < 0;

              return (
                <div className={`rounded-xl border p-3 text-xs space-y-1.5 ${
                  isNegativeProjected
                    ? 'bg-rose-50/70 border-rose-200'
                    : 'bg-slate-50 border-slate-200'
                }`}>
                  <div className="flex items-center justify-between text-xs font-bold text-slate-600">
                    <span>Pratinjau Dampak Saldo ({selectedAcc.name})</span>
                    <span className={`font-mono tabular-nums font-extrabold ${
                      delta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}>
                      {delta >= 0 ? '+' : ''}
                      {formatterIDR.format(delta)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-slate-600 font-medium">
                      {isCredit ? 'Sisa Limit:' : 'Saldo Rekening:'}
                    </span>
                    <span className={`font-mono tabular-nums font-bold ${
                      isNegativeProjected ? 'text-rose-700' : 'text-slate-900'
                    }`}>
                      {formatterIDR.format(selectedAcc.currentBalance)} &rarr; {formatterIDR.format(projectedAcc.currentBalance)}
                    </span>
                  </div>
                  {isCredit && (
                    <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-slate-200/80">
                      <span className="text-slate-500 font-semibold">Tagihan Terpakai:</span>
                      <span className="font-mono tabular-nums font-bold text-rose-700">
                        {formatterIDR.format(currentBill)} &rarr; {formatterIDR.format(projectedBill)}
                      </span>
                    </div>
                  )}
                  {isNegativeProjected && (
                    <p className="text-xs text-rose-700 font-semibold pt-0.5 font-mono tabular-nums">
                      {isCredit
                        ? `Status: Overlimit (melebihi limit sebesar ${formatterIDR.format(Math.abs(projectedAcc.currentBalance))}) · Transaksi tetap diizinkan.`
                        : 'Nominal melebihi saldo kas rekening saat ini.'}
                    </p>
                  )}
                </div>
              );
            })()}

            <button
              type="submit"
              className="w-full min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 px-4 rounded-lg text-xs transition cursor-pointer"
            >
              {isDebtPayMode
                ? 'Catat Pembayaran KPR / Utang'
                : type === 'income'
                  ? 'Simpan Pemasukan'
                  : type === 'investment'
                    ? 'Simpan Transaksi Investasi'
                    : type === 'saving'
                      ? 'Simpan Tabungan'
                      : 'Simpan Pengeluaran'}
            </button>
          </form>
            </>
          )}
        </div>

      </div>

      {/* Transaction Log History & Recurring Transactions Column */}
      <div className="lg:col-span-2 space-y-6">
        
        {/* RECURRING TRANSACTIONS MANAGEMENT CARD */}
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs animate-fadeIn">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
            <div>
              <div className="flex items-center gap-2">
                <Repeat className="h-5 w-5 text-blue-600 shrink-0" />
                <h3 className="font-extrabold text-slate-800 text-sm">Jadwal Transaksi Rutin</h3>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                Jadwalkan pengeluaran atau pemasukan tetap (Gaji, Langganan, Tagihan Wi-Fi) agar otomatis tercatat dan siap dengan pengingat jatuh tempo.
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
              <button
                type="button"
                onClick={handleEnablePushNotifications}
                className="flex items-center gap-1.5 bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold px-3 py-2 max-sm:min-h-[44px] rounded-lg transition cursor-pointer"
                title="Aktifkan & Tes Pemberitahuan Push Lokal (Tagihan <= 3 Hari)"
              >
                <BellRing className="h-4 w-4" />
                <span>Aktifkan Pengingat</span>
              </button>

              <button
                onClick={handleOpenAddRecModal}
                className="flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition cursor-pointer shrink-0 shadow-xs"
              >
                <PlusCircle className="h-4 w-4" />
                + Jadwal Baru
              </button>
            </div>
          </div>

          {recurringTransactions.length === 0 ? (
            <div className="text-center py-6 bg-slate-50/50 rounded-xl border border-dashed border-slate-200 text-slate-500 text-xs">
              Belum ada jadwal transaksi rutin. Klik tombol "+ Jadwal Baru" untuk membuat jadwal pengeluaran/pemasukan bulanan.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {recurringTransactions.map((rec) => {
                const acc = accounts.find((a) => a.id === rec.accountId);
                const accName = acc ? acc.name : 'Rekening';
                const isIncome = rec.type === 'income';
                const daysUntilDue = getDaysUntilDue(rec.dayOfMonth || 1);
                const isDueSoon = rec.isActive && daysUntilDue <= 3;

                return (
                  <div
                    key={rec.id}
                    className={`p-4 rounded-xl border transition-all duration-300 ${
                      isDueSoon
                        ? 'bg-amber-50/40 border-amber-300/80 shadow-xs ring-1 ring-amber-200'
                        : rec.isActive
                        ? 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-xs'
                        : 'bg-slate-50/80 border-slate-200 opacity-60'
                    }`}
                  >
                    {isDueSoon && (
                      <div className="mb-2.5 p-1.5 px-2.5 bg-rose-700 text-white rounded-lg flex items-center justify-between gap-1.5 text-xs font-bold">
                        <div className="flex items-center gap-1.5">
                          <Bell className="h-3.5 w-3.5" />
                          <span>
                            {daysUntilDue === 0
                              ? 'Jatuh Tempo Hari Ini'
                              : daysUntilDue === 1
                              ? 'Jatuh Tempo Besok'
                              : `Jatuh Tempo Dalam ${daysUntilDue} Hari`}
                          </span>
                        </div>
                        <span className="text-xs bg-white/20 px-1.5 py-0.5 rounded font-mono">Pengingat Aktif</span>
                      </div>
                    )}

                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <CategoryIconBadge
                          categoryName={rec.category}
                          transactionType={rec.type}
                          categories={masterCategories}
                          coaList={storedCoaList}
                          size="sm"
                          className="mt-0.5"
                        />
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-extrabold text-xs text-slate-800">{rec.title}</span>
                            <span
                              className={`text-xs px-2 py-0.5 rounded font-bold ${
                                isIncome ? 'bg-emerald-50 text-emerald-700 border border-emerald-100' : 'bg-rose-50 text-rose-700 border border-rose-100'
                              }`}
                            >
                              {rec.category}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs text-slate-500">
                            {acc && <AccountBrandBadge account={acc} size="xs" />}
                            <span className="truncate max-w-[180px]" title={rec.description || accName}>
                              {rec.description || accName}
                            </span>
                          </div>
                        </div>
                      </div>

                      <span
                        className={`text-xs px-2 py-0.5 rounded-full font-bold shrink-0 ${
                          rec.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'
                        }`}
                      >
                        {rec.isActive ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between mb-3 bg-slate-50 p-2.5 rounded-lg border border-slate-100 font-mono">
                      <span className="text-xs text-slate-500 font-bold">Nominal:</span>
                      <span className={`text-sm font-black ${isIncome ? 'text-emerald-700' : 'text-slate-800'}`}>
                        {isIncome ? '+' : '-'}{formatterIDR.format(rec.amount)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-3 border-t border-slate-100 pt-2">
                      <span className="flex items-center gap-1 text-slate-600">
                        <Clock className="h-3 w-3 text-blue-600" />
                        Tgl {rec.dayOfMonth} Bulanan ({accName})
                      </span>
                      {rec.lastProcessedDate && (
                        <span className="text-slate-500 font-mono text-xs">
                          Terakhir: {rec.lastProcessedDate}
                        </span>
                      )}
                    </div>

                    {/* Action buttons */}
                    <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2">
                      <button
                        onClick={() => {
                          if (onManualRunRecurring) {
                            onManualRunRecurring(rec.id);
                            showToast({
                              type: 'success',
                              title: 'Transaksi Rutin Dicatat',
                              message: `'${rec.title}' (${formatterIDR.format(rec.amount)}) berhasil ditambahkan ke jurnal transaksi.`,
                            });
                          }
                        }}
                        className="flex-1 flex items-center justify-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold py-1.5 px-2 rounded-lg transition cursor-pointer"
                        title="Eksekusi transaksi ini ke jurnal transaksi sekarang"
                      >
                        <Play className="h-3 w-3 fill-emerald-700" />
                        Catat Sekarang
                      </button>

                      <button
                        onClick={() => onToggleRecurringTransaction && onToggleRecurringTransaction(rec.id)}
                        className={`p-1.5 rounded-lg border text-xs transition cursor-pointer ${
                          rec.isActive
                            ? 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                            : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
                        }`}
                        title={rec.isActive ? 'Nonaktifkan Jadwal' : 'Aktifkan Jadwal'}
                      >
                        <Power className="h-3.5 w-3.5" />
                      </button>

                      <button
                        onClick={() => handleEditRec(rec)}
                        className="p-1.5 rounded-lg border bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200 text-xs transition cursor-pointer"
                        title="Edit Jadwal"
                      >
                        Edit
                      </button>

                      <button
                        onClick={() => setDeleteRecurringConfirm({ id: rec.id, title: rec.title })}
                        className="p-1.5 rounded-lg border bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 text-xs transition cursor-pointer"
                        title="Hapus Jadwal"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* AI CATEGORIZATION ASSISTANT (SIMILARITY-MATCHING PANEL) */}
        <AiCategorizationAssistantPanel
          transactions={transactions}
          budgets={budgets}
          masterCategories={masterCategories}
          onBatchUpdateCategories={onBatchUpdateCategories}
        />

        {/* HISTORI JURNAL TRANSAKSI CARD */}
        <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-slate-800 text-sm">Riwayat Transaksi</h3>
                <button
                  type="button"
                  onClick={() => setIsStatementImportOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 max-sm:min-h-[44px] rounded-lg text-xs font-semibold bg-blue-600 text-white hover:bg-blue-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
                  title="Impor mutasi bank & e-money Indonesia (CSV, salinan mutasi, atau notifikasi)"
                >
                  <Upload className="h-3.5 w-3.5 shrink-0" />
                  <span>Impor Mutasi</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const result = downloadCurrentMonthTransactionsSummaryCSV(transactions, accounts);
                      showToast({
                        type: result.transactionCount > 0 ? 'success' : 'info',
                        title: 'Ringkasan CSV Diunduh',
                        message:
                          result.transactionCount > 0
                            ? `${result.transactionCount} transaksi periode ${result.periodLabel} diekspor ke ${result.filename}.`
                            : `Belum ada transaksi pada ${result.periodLabel}; ringkasan kosong diekspor ke ${result.filename}.`,
                      });
                    } catch (err) {
                      logger.error('Gagal mengunduh ringkasan CSV bulan berjalan', err);
                      showToast({
                        type: 'error',
                        title: 'Gagal Ekspor CSV',
                        message: 'Terjadi kendala saat menyiapkan file ringkasan CSV.',
                      });
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
                  title="Unduh file CSV ringkasan transaksi bulan berjalan"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span>Unduh Ringkasan CSV</span>
                </button>
                <button
                  onClick={() => {
                    setIsCleanupModalOpen(true);
                    if (cleanupSuggestions.length === 0) {
                      handleRunCleanupAI();
                    }
                  }}
                  className={`flex items-center gap-1.5 px-3 py-1.5 max-sm:min-h-[44px] rounded-lg text-xs font-bold transition border cursor-pointer ${
                    uncategorizedTransactions.length > 0
                      ? 'bg-blue-600 text-white border-blue-700 hover:bg-blue-700'
                      : 'bg-blue-50 text-blue-700 border-blue-200 hover:bg-blue-100'
                  }`}
                  title="Gunakan AI Gemini untuk meninjau & mengategori transaksi 'Lainnya'"
                >
                  <Tag className="h-3.5 w-3.5" />
                  <span>Kategori AI ({uncategorizedTransactions.length} "Lainnya")</span>
                </button>
              </div>
              <p className="text-xs text-slate-600 font-medium mt-0.5">
                Gunakan pencarian teks dan filter kategori untuk menemukan catatan keuangan secara cepat.
              </p>
            </div>
          
          <div className="flex flex-wrap sm:flex-nowrap gap-2 items-center">
            <div className="relative flex-1 min-w-[150px]">
              <Search className="absolute left-2.5 top-2.5 h-3.5 w-3.5 text-slate-500" />
              <input
                type="text"
                placeholder="Cari deskripsi, kategori, akun..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-7 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-medium placeholder-slate-400"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-2 text-slate-500 hover:text-slate-700 font-bold text-xs"
                  title="Hapus pencarian"
                >
                  ✕
                </button>
              )}
            </div>

            <select
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
            >
              <option value="all">Semua Tipe</option>
              <option value="expense">Keluar (Expense)</option>
              <option value="income">Masuk (Income)</option>
              <option value="saving">Nabung (Saving)</option>
              <option value="investment">Investasi (Investment)</option>
            </select>

            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold max-w-[180px] sm:max-w-[210px] truncate"
            >
              <option value="all">Semua Kategori</option>
              <optgroup label="🔴 Kategori Pengeluaran">
                {groupedCategories.expense.map((cat) => {
                  const count = transactions.filter((t) => t.category === cat).length;
                  return (
                    <option key={`hdr-exp-${cat}`} value={cat}>
                      {cat} ({count})
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="🟢 Kategori Pemasukan">
                {groupedCategories.income.map((cat) => {
                  const count = transactions.filter((t) => t.category === cat).length;
                  return (
                    <option key={`hdr-inc-${cat}`} value={cat}>
                      {cat} ({count})
                    </option>
                  );
                })}
              </optgroup>
              <optgroup label="🔵 Tabungan & Investasi">
                {groupedCategories.saving.concat(groupedCategories.investment).map((cat) => {
                  const count = transactions.filter((t) => t.category === cat).length;
                  return (
                    <option key={`hdr-si-${cat}`} value={cat}>
                      {cat} ({count})
                    </option>
                  );
                })}
              </optgroup>
            </select>
          </div>
        </div>

        {/* Server-Side Pagination Query Bar (GET /api/db/transactions) */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
          <div className="flex items-center gap-2 text-slate-600">
            <span className="font-semibold text-slate-800">
              {serverPager.isServerMode
                ? `Mode Server: Halaman ${serverPager.pagination.page}/${serverPager.pagination.totalPages} (${serverPager.pagination.total} transaksi)`
                : `Mode Lokal (${transactions.length} transaksi termuat)`}
            </span>
            {serverPager.error && (
              <span className="text-rose-700 font-medium">{serverPager.error}</span>
            )}
          </div>
          <div className="flex items-center gap-1.5">
            {serverPager.isServerMode && (
              <>
                <button
                  type="button"
                  disabled={serverPager.loading || !serverPager.pagination.hasPrev}
                  onClick={() =>
                    void serverPager.loadPage({
                      page: serverPager.pagination.page - 1,
                      type: filterType !== 'all' ? (filterType as TransactionType) : undefined,
                      category: filterCategory !== 'all' ? filterCategory : undefined,
                      accountId: filterAccountId !== 'all' ? filterAccountId : undefined,
                      dateFrom: filterStartDate || undefined,
                      dateTo: filterEndDate || undefined,
                      search: searchQuery || undefined,
                    })
                  }
                  className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 font-semibold text-slate-700 cursor-pointer"
                >
                  Sebelumnya
                </button>
                <button
                  type="button"
                  disabled={serverPager.loading || !serverPager.pagination.hasNext}
                  onClick={() =>
                    void serverPager.loadPage({
                      page: serverPager.pagination.page + 1,
                      type: filterType !== 'all' ? (filterType as TransactionType) : undefined,
                      category: filterCategory !== 'all' ? filterCategory : undefined,
                      accountId: filterAccountId !== 'all' ? filterAccountId : undefined,
                      dateFrom: filterStartDate || undefined,
                      dateTo: filterEndDate || undefined,
                      search: searchQuery || undefined,
                    })
                  }
                  className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 font-semibold text-slate-700 cursor-pointer"
                >
                  Berikutnya
                </button>
                <button
                  type="button"
                  onClick={serverPager.exitServerMode}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 font-semibold text-slate-600 cursor-pointer"
                >
                  Kembali Lokal
                </button>
              </>
            )}
            <button
              type="button"
              disabled={serverPager.loading}
              onClick={() =>
                void serverPager.loadPage({
                  page: 1,
                  type: filterType !== 'all' ? (filterType as TransactionType) : undefined,
                  category: filterCategory !== 'all' ? filterCategory : undefined,
                  accountId: filterAccountId !== 'all' ? filterAccountId : undefined,
                  dateFrom: filterStartDate || undefined,
                  dateTo: filterEndDate || undefined,
                  search: searchQuery || undefined,
                })
              }
              className="px-3 py-1 rounded-md bg-blue-700 hover:bg-blue-600 disabled:opacity-60 text-white font-semibold transition-colors cursor-pointer"
            >
              {serverPager.loading
                ? 'Memuat...'
                : serverPager.isServerMode
                  ? 'Segarkan Halaman Server'
                  : 'Muat Paginasi Server'}
            </button>
          </div>
        </div>

        {/* Active Filter Badges & Reset Bar */}
        {hasActiveFilters && (
          <div className="bg-blue-50/80 p-3 rounded-xl border border-blue-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-blue-900 flex items-center gap-1">
                <SlidersHorizontal className="h-3 w-3 text-blue-600" /> Filter Aktif:
              </span>

              {(filterStartDate || filterEndDate) && (
                <span className="text-xs text-emerald-800 font-bold bg-emerald-100/80 px-2.5 py-0.5 rounded-full border border-emerald-300 flex items-center gap-1.5 shadow-2xs">
                  <span>Tanggal: {filterStartDate || 'Awal'} s/d {filterEndDate || 'Hari Ini'}</span>
                  <button onClick={() => { setFilterStartDate(''); setFilterEndDate(''); }} className="text-emerald-700 hover:text-emerald-900 font-black cursor-pointer">✕</button>
                </span>
              )}

              {(filterMinAmount || filterMaxAmount) && (
                <span className="text-xs text-amber-800 font-bold bg-amber-100/80 px-2.5 py-0.5 rounded-full border border-amber-300 flex items-center gap-1.5 shadow-2xs">
                  <span>Nominal: {filterMinAmount ? `≥ Rp ${parseInt(filterMinAmount).toLocaleString('id-ID')}` : ''} {filterMinAmount && filterMaxAmount ? '-' : ''} {filterMaxAmount ? `≤ Rp ${parseInt(filterMaxAmount).toLocaleString('id-ID')}` : ''}</span>
                  <button onClick={() => { setFilterMinAmount(''); setFilterMaxAmount(''); }} className="text-amber-700 hover:text-amber-900 font-black cursor-pointer">✕</button>
                </span>
              )}

              {selectedCategories.length > 0 && (
                <span className="text-xs text-blue-800 font-bold bg-blue-100/90 px-2.5 py-0.5 rounded-full border border-blue-300 flex items-center gap-1.5 shadow-2xs">
                  <span>{selectedCategories.length} Kategori ({selectedCategories.slice(0, 2).join(', ')}{selectedCategories.length > 2 ? ` +${selectedCategories.length - 2}` : ''})</span>
                  <button onClick={() => setSelectedCategories([])} className="text-blue-700 hover:text-blue-900 font-black cursor-pointer" title="Kosongkan kategori">✕</button>
                </span>
              )}

              {filterCategory !== 'all' && selectedCategories.length === 0 && (
                <span className="text-xs text-blue-800 font-bold bg-blue-100/90 px-2.5 py-0.5 rounded-full border border-blue-300 flex items-center gap-1.5 shadow-2xs">
                  <span>Kategori: {filterCategory}</span>
                  <button onClick={() => setFilterCategory('all')} className="text-blue-700 hover:text-blue-900 font-black cursor-pointer">✕</button>
                </span>
              )}

              {filterAccountId !== 'all' && (
                <span className="text-xs text-blue-800 font-bold bg-blue-100/80 px-2.5 py-0.5 rounded-full border border-blue-300 flex items-center gap-1.5 shadow-2xs">
                  <span>Akun: {accounts.find(a => a.id === filterAccountId)?.name || filterAccountId}</span>
                  <button onClick={() => setFilterAccountId('all')} className="text-blue-700 hover:text-blue-900 font-black cursor-pointer">✕</button>
                </span>
              )}

              {filterType !== 'all' && (
                <span className="text-xs text-slate-800 font-bold bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-300 flex items-center gap-1.5 shadow-2xs">
                  <span>Tipe: {filterType}</span>
                  <button onClick={() => setFilterType('all')} className="text-slate-700 hover:text-slate-900 font-black cursor-pointer">✕</button>
                </span>
              )}

              {searchQuery && (
                <span className="text-xs text-blue-800 font-bold bg-blue-100/80 px-2.5 py-0.5 rounded-full border border-blue-300 flex items-center gap-1.5 shadow-2xs">
                  <span>Cari: "{searchQuery}"</span>
                  <button onClick={() => setSearchQuery('')} className="text-blue-700 hover:text-blue-900 font-black cursor-pointer">✕</button>
                </span>
              )}
            </div>

            <button
              onClick={handleResetAllFilters}
              className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs cursor-pointer transition ml-auto"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Semua Filter
            </button>
          </div>
        )}

        {/* Multi-Criteria Filter Controls Panel */}
        <div className="bg-slate-50/90 p-4 rounded-xl border border-slate-200/80 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-3">
            <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
              <Filter className="h-4 w-4 text-blue-600" />
              Filter Lanjutan Multi-Kriteria (Tanggal, Nominal & Multi-Kategori)
            </span>
            <button
              type="button"
              onClick={() => setShowMultiCategoryPanel(!showMultiCategoryPanel)}
              className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-2xs"
            >
              <Tag className="h-3.5 w-3.5 text-blue-600" />
              {showMultiCategoryPanel ? 'Tutup Panel Checklist Kategori' : 'Buka Checklist Banyak Kategori'}
              {showMultiCategoryPanel ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>
          </div>

          {/* Grid Rows for Date Range, Amount Range, Account */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            {/* Rentang Tanggal Box */}
            <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-600 flex items-center gap-1">
                  <Calendar className="h-3.5 w-3.5 text-blue-600" /> Rentang Tanggal
                </label>
                {(filterStartDate || filterEndDate) && (
                  <button onClick={() => { setFilterStartDate(''); setFilterEndDate(''); }} className="text-xs text-rose-700 hover:underline font-bold">Reset</button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-500 block mb-0.5">Mulai:</span>
                  <input
                    type="date"
                    value={filterStartDate}
                    onChange={(e) => setFilterStartDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
                  />
                </div>
                <div>
                  <span className="text-xs font-semibold text-slate-500 block mb-0.5">Selesai:</span>
                  <input
                    type="date"
                    value={filterEndDate}
                    onChange={(e) => setFilterEndDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
                  />
                </div>
              </div>
              {/* Presets Tanggal */}
              <div className="flex items-center gap-1 flex-wrap pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const todayStr = toLocalYYYYMMDD();
                    setFilterStartDate(todayStr);
                    setFilterEndDate(todayStr);
                  }}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-100 hover:text-blue-700 text-xs font-bold text-slate-600 cursor-pointer transition"
                >
                  Hari Ini
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date();
                    const todayStr = toLocalYYYYMMDD(today);
                    const d = new Date(today.getTime());
                    d.setDate(today.getDate() - 6);
                    setFilterStartDate(toLocalYYYYMMDD(d));
                    setFilterEndDate(todayStr);
                  }}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-100 hover:text-blue-700 text-xs font-bold text-slate-600 cursor-pointer transition"
                >
                  7 Hari
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date();
                    const todayStr = toLocalYYYYMMDD(today);
                    const d = new Date(today.getTime());
                    d.setDate(today.getDate() - 29);
                    setFilterStartDate(toLocalYYYYMMDD(d));
                    setFilterEndDate(todayStr);
                  }}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-100 hover:text-blue-700 text-xs font-bold text-slate-600 cursor-pointer transition"
                >
                  30 Hari
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const today = new Date();
                    const year = today.getFullYear();
                    const month = String(today.getMonth() + 1).padStart(2, '0');
                    setFilterStartDate(`${year}-${month}-01`);
                    setFilterEndDate(toLocalYYYYMMDD(today));
                  }}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-100 hover:text-blue-700 text-xs font-bold text-slate-600 cursor-pointer transition"
                >
                  Bulan Ini
                </button>
              </div>
            </div>

            {/* Rentang Nominal Box */}
            <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-600 flex items-center gap-1">
                  <DollarSign className="h-3.5 w-3.5 text-emerald-700" /> Rentang Nominal (Rp)
                </label>
                {(filterMinAmount || filterMaxAmount) && (
                  <button onClick={() => { setFilterMinAmount(''); setFilterMaxAmount(''); }} className="text-xs text-rose-700 hover:underline font-bold">Reset</button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <span className="text-xs font-semibold text-slate-500 block mb-0.5">Min (Rp):</span>
                  <input
                    type="number"
                    placeholder="Contoh: 50000"
                    value={filterMinAmount}
                    onChange={(e) => setFilterMinAmount(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-700"
                  />
                </div>
                <div>
                  <span className="text-xs font-semibold text-slate-500 block mb-0.5">Max (Rp):</span>
                  <input
                    type="number"
                    placeholder="Contoh: 1000000"
                    value={filterMaxAmount}
                    onChange={(e) => setFilterMaxAmount(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-700"
                  />
                </div>
              </div>
              {/* Presets Nominal */}
              <div className="flex items-center gap-1 flex-wrap pt-1">
                <button
                  type="button"
                  onClick={() => { setFilterMinAmount(''); setFilterMaxAmount('100000'); }}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-xs font-bold text-slate-600 cursor-pointer transition"
                >
                  &lt; 100rb
                </button>
                <button
                  type="button"
                  onClick={() => { setFilterMinAmount('100000'); setFilterMaxAmount('1000000'); }}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-xs font-bold text-slate-600 cursor-pointer transition"
                >
                  100rb - 1Jt
                </button>
                <button
                  type="button"
                  onClick={() => { setFilterMinAmount('1000000'); setFilterMaxAmount('5000000'); }}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-xs font-bold text-slate-600 cursor-pointer transition"
                >
                  1Jt - 5Jt
                </button>
                <button
                  type="button"
                  onClick={() => { setFilterMinAmount('5000000'); setFilterMaxAmount(''); }}
                  className="px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-xs font-bold text-slate-600 cursor-pointer transition"
                >
                  &gt; 5Jt
                </button>
              </div>
            </div>

            {/* Account & Single Category Quick Select Box */}
            <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2 lg:col-span-1 md:col-span-2">
              <label className="text-xs font-bold text-slate-600 flex items-center gap-1">
                <Wallet className="h-3.5 w-3.5 text-blue-600" /> Filter Akun Keuangan
              </label>
              <select
                value={filterAccountId}
                onChange={(e) => setFilterAccountId(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold text-slate-700"
              >
                <option value="all">Semua Akun Keuangan</option>
                {accounts.map(acc => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({acc.accountNumber ? maskSensitiveAccountNumber(acc.accountNumber, acc.type) : 'Utama'})
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-500 font-medium leading-tight pt-1">
                Gunakan panel kriteria untuk menyaring pencatatan transaksi secara presisi.
              </p>
            </div>
          </div>

          {/* Quick Multi-Category Pills Strip */}
          <div className="space-y-2 pt-1 border-t border-slate-200/80">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600 flex items-center gap-1">
                <Tag className="h-3 w-3 text-blue-600" /> Pilih Kategori (Klik untuk menambah / mengurangi filter multi-kategori):
              </span>
              {selectedCategories.length > 0 && (
                <button
                  onClick={() => setSelectedCategories([])}
                  className="text-xs text-rose-700 font-bold hover:underline cursor-pointer"
                >
                  Reset Semua Kategori Terpilih ({selectedCategories.length}) ✕
                </button>
              )}
            </div>

            <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 scrollbar-none">
              <button
                onClick={() => {
                  setSelectedCategories([]);
                  setFilterCategory('all');
                }}
                className={`px-3 py-1 rounded-full text-xs font-extrabold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                  selectedCategories.length === 0 && filterCategory === 'all'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                Semua Kategori ({transactions.length})
              </button>
              {allCategories.map((cat) => {
                const isSelected = selectedCategories.includes(cat) || filterCategory === cat;
                const count = transactions.filter((t) => t.category === cat).length;
                if (count === 0 && !isSelected) return null;

                return (
                  <button
                    key={cat}
                    onClick={() => toggleCategorySelection(cat)}
                    className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 border ${
                      isSelected
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs ring-2 ring-blue-300/50'
                        : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                    }`}
                  >
                    {isSelected ? <CheckSquare className="h-3 w-3 text-white" /> : <Square className="h-3 w-3 text-slate-300" />}
                    <span>{cat}</span>
                    <span className={`text-xs px-1.5 py-0.2 rounded-full font-bold ${
                      isSelected ? 'bg-blue-800 text-white' : 'bg-slate-100 text-slate-600'
                    }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Expandable Multi-Category Checklist Panel */}
          {showMultiCategoryPanel && (
            <div className="bg-white p-4 rounded-xl border border-blue-200 shadow-xs space-y-4 animate-in fade-in duration-200">
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <div className="flex items-center gap-2">
                  <Tag className="h-4 w-4 text-blue-600" />
                  <span className="text-xs font-bold text-slate-800">
                    Checklist Banyak Kategori Sekaligus ({selectedCategories.length} Terpilih)
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setSelectedCategories(allCategories)}
                    className="text-xs font-bold text-blue-700 hover:text-blue-800 bg-blue-50 px-2 py-0.5 rounded border border-blue-100 cursor-pointer"
                  >
                    Pilih Semua ({allCategories.length})
                  </button>
                  <button
                    onClick={() => setSelectedCategories([])}
                    className="text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 cursor-pointer"
                  >
                    Kosongkan
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                {/* Pengeluaran Group */}
                <div className="space-y-2 bg-rose-50/40 p-3 rounded-lg border border-rose-100">
                  <div className="flex items-center justify-between border-b border-rose-200/60 pb-1.5">
                    <span className="font-bold text-rose-800 text-xs flex items-center gap-1">
                      Pengeluaran ({groupedCategories.expense.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleSelectAllCategoryGroup(groupedCategories.expense)}
                      className="text-xs font-bold text-rose-700 hover:underline cursor-pointer"
                    >
                      {groupedCategories.expense.every(c => selectedCategories.includes(c)) ? 'Kosongkan' : 'Pilih Semua'}
                    </button>
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                    {groupedCategories.expense.map((cat) => {
                      const isChecked = selectedCategories.includes(cat);
                      const count = transactions.filter((t) => t.category === cat).length;
                      return (
                        <label
                          key={`chk-exp-${cat}`}
                          className={`flex items-center justify-between p-1.5 rounded-md cursor-pointer transition select-none ${
                            isChecked ? 'bg-rose-100/80 font-bold text-rose-900' : 'hover:bg-rose-100/40 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCategorySelection(cat)}
                              className="rounded text-rose-600 focus:ring-rose-500 h-3.5 w-3.5 cursor-pointer"
                            />
                            <span>{cat}</span>
                          </div>
                          <span className="text-xs text-slate-500 font-semibold">({count})</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Pemasukan Group */}
                <div className="space-y-2 bg-emerald-50/40 p-3 rounded-lg border border-emerald-100">
                  <div className="flex items-center justify-between border-b border-emerald-200/60 pb-1.5">
                    <span className="font-bold text-emerald-800 text-xs flex items-center gap-1">
                      Pemasukan ({groupedCategories.income.length})
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleSelectAllCategoryGroup(groupedCategories.income)}
                      className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                    >
                      {groupedCategories.income.every(c => selectedCategories.includes(c)) ? 'Kosongkan' : 'Pilih Semua'}
                    </button>
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                    {groupedCategories.income.map((cat) => {
                      const isChecked = selectedCategories.includes(cat);
                      const count = transactions.filter((t) => t.category === cat).length;
                      return (
                        <label
                          key={`chk-inc-${cat}`}
                          className={`flex items-center justify-between p-1.5 rounded-md cursor-pointer transition select-none ${
                            isChecked ? 'bg-emerald-100/80 font-bold text-emerald-900' : 'hover:bg-emerald-100/40 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCategorySelection(cat)}
                              className="rounded text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                            />
                            <span>{cat}</span>
                          </div>
                          <span className="text-xs text-slate-500 font-semibold">({count})</span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Tabungan & Investasi Group */}
                <div className="space-y-2 bg-blue-50/40 p-3 rounded-lg border border-blue-100">
                  <div className="flex items-center justify-between border-b border-blue-200/60 pb-1.5">
                    <span className="font-bold text-blue-800 text-xs flex items-center gap-1">
                      Tabungan & Investasi ({groupedCategories.saving.concat(groupedCategories.investment).length})
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleSelectAllCategoryGroup(groupedCategories.saving.concat(groupedCategories.investment))}
                      className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
                    >
                      {groupedCategories.saving.concat(groupedCategories.investment).every(c => selectedCategories.includes(c)) ? 'Kosongkan' : 'Pilih Semua'}
                    </button>
                  </div>
                  <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                    {groupedCategories.saving.concat(groupedCategories.investment).map((cat) => {
                      const isChecked = selectedCategories.includes(cat);
                      const count = transactions.filter((t) => t.category === cat).length;
                      return (
                        <label
                          key={`chk-si-${cat}`}
                          className={`flex items-center justify-between p-1.5 rounded-md cursor-pointer transition select-none ${
                            isChecked ? 'bg-blue-100/80 font-bold text-blue-900' : 'hover:bg-blue-100/40 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleCategorySelection(cat)}
                              className="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5 cursor-pointer"
                            />
                            <span>{cat}</span>
                          </div>
                          <span className="text-xs text-slate-500 font-semibold">({count})</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Filter Results Summary Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 bg-blue-50/50 rounded-xl border border-blue-100 text-xs font-semibold text-slate-600">
          <div className="flex items-center gap-3 flex-wrap">
            <span>
              Menampilkan <span className="font-extrabold text-blue-700">{filteredTransactions.length}</span> dari <span className="font-bold">{transactions.length}</span> transaksi
            </span>
            {filteredTransactions.length > 0 && (
              <div className="flex items-center gap-3 text-xs font-mono border-l border-blue-200 pl-3">
                <span className="text-emerald-700 font-bold">
                  Masuk: +{formatterIDR.format(filteredIncomeTotal)}
                </span>
                <span className="text-rose-700 font-bold">
                  Keluar: -{formatterIDR.format(filteredExpenseTotal)}
                </span>
              </div>
            )}
          </div>

          {(filterStartDate || filterEndDate || filterCategory !== 'all' || filterAccountId !== 'all' || filterType !== 'all' || searchQuery) && (
            <button
              onClick={() => {
                setFilterStartDate('');
                setFilterEndDate('');
                setFilterCategory('all');
                setFilterAccountId('all');
                setFilterType('all');
                setSearchQuery('');
              }}
              className="text-xs text-blue-700 hover:text-blue-800 font-bold flex items-center gap-1 transition cursor-pointer bg-white hover:bg-blue-100 px-2.5 py-1 rounded-lg border border-blue-200 shadow-2xs"
            >
              Reset Filter
            </button>
          )}
        </div>

        {/* Action Feedback Banner with Framer Motion */}
        <AnimatePresence>
          {actionBanner && (
            <motion.div
              initial={{ opacity: 0, y: -15, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -10, scale: 0.98 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
              className={`p-3.5 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-3 shadow-md ${
                actionBanner.type === 'add'
                  ? 'bg-emerald-700 text-white border-emerald-800'
                  : 'bg-rose-700 text-white border-rose-800'
              }`}
            >
              <div className="flex items-center gap-2.5">
                {actionBanner.type === 'add' ? (
                  <CheckCircle2 className="h-4.5 w-4.5 text-emerald-200 shrink-0" />
                ) : (
                  <Trash2 className="h-4.5 w-4.5 text-rose-200 shrink-0" />
                )}
                <span>{actionBanner.message}</span>
              </div>
              <button
                onClick={() => setActionBanner(null)}
                className="p-1 hover:bg-white/20 rounded-lg transition text-white cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Panel Talangan / Reimburse Aktif & Bulk Edit Toolbar */}
        <div className="space-y-3 mb-3">
          {onSettleReimbursement && (
            <ReimbursementTrackerPanel
              transactions={transactions}
              accounts={accounts}
              onSettleReimbursement={onSettleReimbursement}
            />
          )}
          <BulkTransactionToolbar
            selectedCount={selectedTxIds.size}
            categories={Array.from(
              new Set([
                ...flattenCategoryHierarchy(masterCategories).map((n) => n.name),
                ...transactions.map((t) => t.category).filter(Boolean),
              ])
            ).sort()}
            accounts={accounts}
            onClearSelection={() => setSelectedTxIds(new Set())}
            onApplyBulkEdit={(patch) => {
              const ids = Array.from(selectedTxIds);
              if (onBulkEditTransactions) {
                const count = onBulkEditTransactions(ids, patch);
                showToast({
                  type: 'success',
                  title: `${count} transaksi berhasil diperbarui secara massal.`,
                });
              }
              setSelectedTxIds(new Set());
            }}
            onBulkDelete={
              onBulkDeleteTransactions
                ? () => {
                    const ids = Array.from(selectedTxIds);
                    const count = onBulkDeleteTransactions(ids);
                    showToast({
                      type: 'info',
                      title: `${count} transaksi terpilih dihapus.`,
                    });
                    setSelectedTxIds(new Set());
                  }
                : undefined
            }
          />
        </div>

        {/* Mobile Vertical Card List (No Horizontal Table Scroll on Phones) */}
        <MobileTransactionCardList
          transactions={filteredTransactions}
          accounts={accounts}
          masterCategories={masterCategories}
          storedCoaList={storedCoaList}
          kprCoaMapping={kprCoaMapping}
          selectedTxIds={selectedTxIds}
          newlyAddedTxIds={newlyAddedTxIds}
          onToggleSelect={(txId, checked) => {
            setSelectedTxIds((prev) => {
              const next = new Set(prev);
              if (checked) next.add(txId);
              else next.delete(txId);
              return next;
            });
          }}
          onToggleSelectAll={(checked) => {
            if (checked) {
              setSelectedTxIds(new Set(filteredTransactions.map((t) => t.id)));
            } else {
              setSelectedTxIds(new Set());
            }
          }}
          onOpenReceiptModal={onSaveTransactionReceipt ? (tx) => setReceiptModalTx(tx) : undefined}
          onEditTx={onEditTransaction ? (tx) => setEditingTx(tx) : undefined}
          onDeleteTx={handleDeleteTx}
          onFocusQuickEntry={() => {
            setUnifiedTab('expense');
            document.getElementById('tx-input-form-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            (document.getElementById('tx-unified-amount-input') as HTMLInputElement | null)?.focus();
          }}
        />

        {/* Desktop & Tablet Transaction Audit Table */}
        <div className="hidden md:block overflow-x-auto">
          {filteredTransactions.length === 0 ? (
            <div className="text-center py-12 text-slate-500 text-sm">
              Tidak ada jurnal transaksi yang cocok dengan kriteria filter.
            </div>
          ) : (
            <table className="w-full text-left text-xs text-slate-600">
              <thead className="bg-slate-50 text-slate-600 uppercase font-semibold text-xs border-b border-slate-100">
                <tr>
                  <th className="py-3 pl-4 pr-2 w-9">
                    <input
                      type="checkbox"
                      aria-label="Pilih semua transaksi tampil"
                      checked={
                        filteredTransactions.length > 0 &&
                        filteredTransactions.every((t) => selectedTxIds.has(t.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedTxIds(new Set(filteredTransactions.map((t) => t.id)));
                        } else {
                          setSelectedTxIds(new Set());
                        }
                      }}
                      className="rounded border-slate-300 text-blue-600 cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-4">Tanggal</th>
                  <th className="py-3 px-4">Akun</th>
                  <th className="py-3 px-4">Kategori</th>
                  <th className="py-3 px-4">Deskripsi</th>
                  <th className="py-3 px-4 text-right">Jumlah</th>
                  <th className="py-3 px-4 text-center">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <AnimatePresence initial={false}>
                  {filteredTransactions.map((tx) => {
                    const acc = accounts.find(a => a.id === tx.accountId);
                    const isNewlyAdded = newlyAddedTxIds.has(tx.id);
                    const isSelected = selectedTxIds.has(tx.id);
                    return (
                      <motion.tr
                        key={tx.id}
                        initial={{ opacity: 0, y: -16, scale: 0.98, backgroundColor: 'rgba(219, 234, 254, 0.7)' }}
                        animate={{
                          opacity: 1,
                          y: 0,
                          scale: 1,
                          backgroundColor: isSelected
                            ? 'rgba(239, 246, 255, 0.85)'
                            : isNewlyAdded
                              ? 'rgba(219, 234, 254, 0.3)'
                              : 'rgba(255, 255, 255, 0)',
                        }}
                        exit={{
                          opacity: 0,
                          x: -30,
                          scale: 0.95,
                          backgroundColor: 'rgba(254, 226, 226, 0.6)',
                        }}
                        transition={{ duration: 0.3, ease: 'easeOut' }}
                        className={`hover:bg-slate-50 transition-colors ${
                          isNewlyAdded ? 'animate-highlight-row font-semibold' : ''
                        }`}
                      >
                        <td className="py-3.5 pl-4 pr-2">
                          <input
                            type="checkbox"
                            aria-label={`Pilih transaksi ${tx.description}`}
                            checked={isSelected}
                            onChange={(e) => {
                              setSelectedTxIds((prev) => {
                                const next = new Set(prev);
                                if (e.target.checked) next.add(tx.id);
                                else next.delete(tx.id);
                                return next;
                              });
                            }}
                            className="rounded border-slate-300 text-blue-600 cursor-pointer"
                          />
                        </td>
                        <td className="py-3.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span>{tx.date}</span>
                            {isNewlyAdded && (
                              <span className="px-1.5 py-0.5 text-xs font-bold uppercase bg-blue-600 text-white rounded-md shrink-0">
                                BARU
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-700 whitespace-nowrap">
                          {tx.isAdjustment ? (
                            <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200">
                              Non-Kas / Penyesuaian
                            </span>
                          ) : acc ? (
                            <div className="inline-flex items-center gap-2">
                              <AccountBrandBadge account={acc} size="xs" />
                              <span>{acc.name}</span>
                            </div>
                          ) : (
                            'Unknown Account'
                          )}
                        </td>
                        <td className="py-3.5 px-4">
                          <div className="inline-flex items-center gap-1.5">
                            <CategoryIconBadge
                              categoryName={tx.category}
                              transactionType={tx.type}
                              categories={masterCategories}
                              coaList={storedCoaList}
                              size="xs"
                            />
                            <span className="font-semibold text-slate-700 text-xs whitespace-nowrap">
                              {tx.category}
                            </span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-800 font-medium max-w-[240px]" title={tx.description}>
                          <div className="truncate font-semibold">{tx.description}</div>
                          {tx.isReimbursable && (
                            <div className="mt-0.5 text-xs font-medium text-amber-800 truncate">
                              Talangan ({tx.reimbursementCounterparty || 'Piutang 1150'}) ·{' '}
                              {tx.reimbursementStatus === 'reimbursed' ? 'Sudah Diganti' : 'Menunggu Penggantian'}
                            </div>
                          )}
                          {tx.originalCurrency && tx.originalCurrency !== 'IDR' && tx.originalAmount !== undefined && (
                            <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 truncate">
                              Asal: {formatCurrencyAmount(tx.originalAmount, tx.originalCurrency)}
                              {tx.fxRateToIdr ? ` · Kurs ${formatterIDR.format(tx.fxRateToIdr)}` : ''}
                            </div>
                          )}
                          {(() => {
                            const coaInfo = resolveTransactionCoaCodes(tx, accounts, storedCoaList, kprCoaMapping);
                            if ((tx.coaDebitCode && tx.coaCreditCode) || coaInfo.isKprRelated) {
                              return (
                                <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 truncate">
                                  Dr {coaInfo.debitCode} · Cr {coaInfo.creditCode}
                                </div>
                              );
                            }
                            return null;
                          })()}
                          {(tx.unitPrice || tx.units) && (
                            <div className="flex items-center gap-1 mt-0.5 text-xs text-blue-700 font-bold">
                              <Coins className="h-3 w-3 shrink-0" />
                              <span>
                                {tx.units
                                  ? tx.unitName === 'Lembar' && tx.units >= 100 && tx.units % 100 === 0
                                    ? `${tx.units / 100} Lot (${tx.units} Lembar)`
                                    : `${tx.units} ${tx.unitName || 'Unit'}`
                                  : ''}
                                {tx.units && tx.unitPrice ? ' @ ' : ''}
                                {tx.unitPrice ? formatterIDR.format(tx.unitPrice) : ''}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className={`py-3.5 px-4 font-mono font-bold text-right text-sm whitespace-nowrap ${
                          tx.type === 'income' ? 'text-emerald-700' :
                          tx.type === 'expense' ? 'text-rose-700' :
                          tx.type === 'saving' ? 'text-blue-700' : 'text-blue-700'
                        }`}>
                          {tx.type === 'income' ? '+' : '-'} {formatterIDR.format(tx.amount)}
                        </td>
                        <td className="py-3.5 px-4 text-center whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {onSaveTransactionReceipt && (
                              <button
                                type="button"
                                onClick={() => setReceiptModalTx(tx)}
                                className={`p-1.5 rounded transition cursor-pointer ${
                                  tx.receiptImageDataUrl || tx.receiptStorageKey
                                    ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                    : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                                }`}
                                title={tx.receiptImageDataUrl || tx.receiptStorageKey ? 'Lihat / Ubah Bukti Struk Terlampir' : 'Lampirkan Bukti Struk / Nota'}
                              >
                                <Camera className="h-4 w-4" />
                              </button>
                            )}
                            {onEditTransaction && (
                              <button
                                type="button"
                                onClick={() => setEditingTx(tx)}
                                className="p-1.5 hover:bg-blue-50 rounded text-slate-500 hover:text-blue-700 transition cursor-pointer"
                                title="Edit Transaksi"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                            )}
                            <button
                              onClick={() => handleDeleteTx(tx)}
                              className="p-1.5 hover:bg-rose-50 rounded text-slate-500 hover:text-rose-700 transition cursor-pointer"
                              title="Hapus Transaksi"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </motion.tr>
                    );
                  })}
                </AnimatePresence>
              </tbody>
            </table>
          )}
        </div>
      </div>
      </div>

      {/* Single-Transaction Edit Modal */}
      {onEditTransaction && (
        <TransactionEditModal
          transaction={editingTx}
          accounts={accounts}
          masterCategories={masterCategories}
          onClose={() => setEditingTx(null)}
          onSave={onEditTransaction}
        />
      )}

      {/* Toast Notifications Container Overlay */}
      <div className="fixed top-4 right-4 z-[9999] space-y-3 max-w-sm w-full pointer-events-none px-4 sm:px-0">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className="pointer-events-auto bg-slate-900 text-white p-4 rounded-xl border border-rose-500/30 shadow-lg flex items-start gap-3 animate-slide-in transition-all duration-300"
            id={`toast-alert-${toast.id}`}
          >
            <div className="p-1.5 bg-rose-500/20 text-rose-400 rounded-lg shrink-0 mt-0.5">
              <AlertTriangle className="h-4.5 w-4.5" />
            </div>
            <div className="flex-1 space-y-1">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase text-rose-400">
                  {toast.title}
                </span>
                <button
                  onClick={() => setToasts((prev) => prev.filter((t) => t.id !== toast.id))}
                  className="text-slate-300 hover:text-white transition text-xs font-bold px-2 py-0.5 bg-slate-800 rounded cursor-pointer"
                >
                  Tutup
                </button>
              </div>
              <p className="text-xs text-slate-200 leading-relaxed font-semibold">
                {toast.message}
              </p>
              
              {/* Detail Anggaran */}
              {toast.limit !== undefined && toast.spent !== undefined && toast.over !== undefined && (
                <div className="mt-2.5 pt-2 border-t border-slate-800/80 space-y-1 text-xs font-mono">
                  <div className="flex justify-between text-slate-400">
                    <span>Batas Anggaran:</span>
                    <span className="text-slate-200 font-bold">{formatterIDR.format(toast.limit)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>Sudah Terpakai:</span>
                    <span className="text-slate-200 font-bold">{formatterIDR.format(toast.spent)}</span>
                  </div>
                  <div className="flex justify-between text-rose-400 font-bold">
                    <span>Kelebihan (Over):</span>
                    <span>{formatterIDR.format(toast.over)}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        ))}
      </div>

      {showRecModal && (
        <div className="fixed inset-0 z-[999] bg-slate-900/60 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 shadow-lg border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Repeat className="h-5 w-5 text-blue-600" />
                <h3 className="font-extrabold text-slate-800 text-sm uppercase">
                  {editingRecId ? 'Edit Jadwal Transaksi Rutin' : 'Tambah Jadwal Transaksi Rutin'}
                </h3>
              </div>
              <button
                onClick={() => setShowRecModal(false)}
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveRecSubmit} className="space-y-4 text-xs">
              {/* Judul Jadwal */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Nama / Judul Jadwal
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Gaji Bulanan, Tagihan Indihome, Langganan Netflix"
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                  required
                />
              </div>

              {/* Tipe Transaksi */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Tipe Transaksi
                </label>
                <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-lg">
                  {(['expense', 'income', 'saving', 'investment'] as TransactionType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setRecType(t);
                        const cats = getCategoriesByType(t);
                        if (cats.length > 0) setRecCategory(cats[0]);
                      }}
                      className={`text-xs py-1.5 rounded-md font-bold transition ${
                        recType === t ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-800'
                      }`}
                    >
                      {t === 'expense' ? 'Keluar' : t === 'income' ? 'Masuk' : t === 'saving' ? 'Nabung' : 'Invest'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Kategori */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Kategori
                </label>
                <select
                  value={recCategory}
                  onChange={(e) => setRecCategory(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  {groupUnifiedCategoryOptions(
                    getUnifiedCategoryOptionsForType({
                      transactionType: recType,
                      masterCategories,
                      coaList: storedCoaList,
                      transactions,
                      budgets,
                      kprCoaMapping,
                    })
                  ).map((group) => (
                    <optgroup key={group.groupName} label={group.groupName}>
                      {group.items.map((opt) => (
                        <option key={opt.name} value={opt.name}>
                          {uiMode === 'advanced' ? `${opt.name} · [${opt.coaCode}]` : opt.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              {/* Nominal */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Nominal (Rp)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs font-bold text-slate-500">Rp</span>
                  <FormattedNumberInput
                    placeholder="0"
                    value={recAmount}
                    onChange={(val) => setRecAmount(val)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-extrabold"
                    required
                  />
                </div>
              </div>

              {/* Rekening */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Rekening Sumber / Target
                </label>
                <select
                  value={recAccountId}
                  onChange={(e) => setRecAccountId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatterIDR.format(acc.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Tanggal Eksekusi Bulanan */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Jatuh Tempo Bulanan (Tanggal 1 - 28)
                </label>
                <select
                  value={recDayOfMonth}
                  onChange={(e) => setRecDayOfMonth(parseInt(e.target.value))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => (
                    <option key={day} value={day}>
                      Setiap Tanggal {day} Setiap Bulan
                    </option>
                  ))}
                </select>
              </div>

              {/* Deskripsi */}
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Catatan Tambahan
                </label>
                <input
                  type="text"
                  placeholder="Keterangan singkat..."
                  value={recDescription}
                  onChange={(e) => setRecDescription(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-medium"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowRecModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-lg transition cursor-pointer text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition cursor-pointer text-xs shadow-xs"
                >
                  Simpan Jadwal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isCleanupModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-3xl w-full p-6 space-y-5 border border-slate-200 shadow-lg max-h-[90vh] flex flex-col overflow-hidden">
            
            <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-blue-600 text-white rounded-xl">
                  <SlidersHorizontal className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-extrabold text-slate-800 text-sm uppercase">
                    Pembersihan &amp; Auto-Kategorisasi Transaksi AI Gemini
                  </h3>
                  <p className="text-xs text-slate-600 font-medium">
                    Meninjau {uncategorizedTransactions.length} transaksi yang dikategorikan "Lainnya" atau tanpa kategori.
                  </p>
                </div>
              </div>

              <button
                onClick={() => setIsCleanupModalOpen(false)}
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-2 max-sm:min-h-[44px] max-sm:min-w-[44px] rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4 pr-1">
              {cleanupSuccessNotice && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2.5 animate-fadeIn">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                  <p className="font-bold">{cleanupSuccessNotice}</p>
                </div>
              )}

              {isAnalyzingCleanup ? (
                <div className="py-12 text-center space-y-4 bg-slate-50 rounded-xl border border-slate-200">
                  <RefreshCw className="h-8 w-8 text-blue-600 animate-spin mx-auto" />
                  <div className="space-y-1">
                    <p className="font-bold text-slate-800 text-sm">AI Gemini Sedang Menganalisis Transaksi...</p>
                    <p className="text-xs text-slate-600 max-w-md mx-auto">
                      AI sedang mengevaluasi deskripsi, nominal, dan konteks belanja untuk menemukan kategori paling presisi.
                    </p>
                  </div>
                </div>
              ) : uncategorizedTransactions.length === 0 ? (
                <div className="py-10 text-center space-y-3 bg-slate-50 rounded-xl border border-slate-200 text-slate-600">
                  <CheckCircle2 className="h-10 w-10 text-emerald-700 mx-auto" />
                  <p className="font-bold text-slate-800 text-sm">Semua Transaksi Sudah Berkategori Rapi</p>
                  <p className="text-xs text-slate-600 max-w-md mx-auto">
                    Tidak ditemukan transaksi dengan kategori "Lainnya" atau tanpa kategori. Semua catatan keuangan Anda sudah dikelompokkan dengan baik.
                  </p>
                </div>
              ) : cleanupSuggestions.length === 0 ? (
                <div className="py-8 text-center space-y-3 bg-blue-50/40 rounded-xl border border-blue-100">
                  <SlidersHorizontal className="h-8 w-8 text-blue-600 mx-auto" />
                  <p className="font-bold text-slate-800 text-sm">Siap Memulai Analisis Kategori</p>
                  <p className="text-xs text-slate-600 max-w-md mx-auto">
                    Klik tombol di bawah ini untuk memulai pembersihan otomatis {uncategorizedTransactions.length} transaksi yang perlu ditinjau.
                  </p>
                  <button
                    onClick={handleRunCleanupAI}
                    className="px-4 py-2 max-sm:min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl text-xs transition cursor-pointer"
                  >
                    Mulai Analisis AI Gemini
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-600 bg-slate-100 p-2.5 rounded-xl border border-slate-200">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={cleanupSuggestions.every(s => s.selected)}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setCleanupSuggestions(prev => prev.map(s => ({ ...s, selected: checked })));
                        }}
                        className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                      />
                      <span>Pilih Semua ({cleanupSuggestions.filter(s => s.selected).length} dari {cleanupSuggestions.length} Transaksi)</span>
                    </div>

                    <button
                      onClick={handleRunCleanupAI}
                      className="flex items-center gap-1 text-xs text-blue-700 hover:text-blue-800 font-bold cursor-pointer"
                    >
                      <RefreshCw className="h-3 w-3" />
                      Analisis Ulang
                    </button>
                  </div>

                  <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                    {cleanupSuggestions.map((item, idx) => {
                      const originalTx = transactions.find(t => t.id === item.id);
                      if (!originalTx) return null;

                      return (
                        <div
                          key={item.id || idx}
                          className={`p-3.5 rounded-xl border transition-all ${
                            item.selected
                              ? 'bg-white border-blue-200 shadow-xs'
                              : 'bg-slate-50 border-slate-200 opacity-60'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <input
                                type="checkbox"
                                checked={item.selected}
                                onChange={(e) => {
                                  const checked = e.target.checked;
                                  setCleanupSuggestions(prev => prev.map(s => s.id === item.id ? { ...s, selected: checked } : s));
                                }}
                                className="mt-1 rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer shrink-0"
                              />

                              <div className="min-w-0 space-y-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span className="font-extrabold text-xs text-slate-800">{originalTx.description || 'Tanpa Keterangan'}</span>
                                  <span className="font-mono font-bold text-xs text-slate-600">{formatterIDR.format(originalTx.amount)}</span>
                                  <span className="text-xs text-slate-500">({originalTx.date})</span>
                                </div>

                                <div className="flex items-center gap-2 text-xs flex-wrap">
                                  <span className="px-2 py-0.5 bg-slate-100 text-slate-600 rounded font-semibold text-xs">
                                    Kategori Lama: {item.originalCategory}
                                  </span>
                                  <span className="text-slate-500 font-bold">→</span>
                                  <span className="px-2.5 py-0.5 bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-md font-bold text-xs flex items-center gap-1">
                                    <CheckCircle2 className="h-3 w-3 text-emerald-700" />
                                    {item.suggestedCategory}
                                  </span>
                                </div>

                                <p className="text-xs text-slate-700 bg-blue-50/50 p-1.5 rounded-md border border-blue-100 mt-1">
                                  {item.reason}
                                </p>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-100 shrink-0">
              <button
                type="button"
                onClick={() => setIsCleanupModalOpen(false)}
                className="px-4 py-2 max-sm:min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition cursor-pointer text-xs"
              >
                Batal
              </button>

              {cleanupSuggestions.length > 0 && (
                <button
                  type="button"
                  onClick={handleApplyCleanupBatch}
                  disabled={cleanupSuggestions.filter(s => s.selected).length === 0}
                  className="px-5 py-2 max-sm:min-h-[44px] bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-bold rounded-xl transition cursor-pointer text-xs flex items-center gap-1.5"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Terapkan ({cleanupSuggestions.filter(s => s.selected).length} Perubahan)
                </button>
              )}
            </div>

          </div>
        </div>
      )}

      {deleteRecurringConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-rose-100 text-rose-600 rounded-xl shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h4 className="font-extrabold text-sm text-slate-800">Hapus Jadwal Rutin?</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Apakah Anda yakin ingin menghapus jadwal transaksi rutin <strong>"{deleteRecurringConfirm.title}"</strong>?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteRecurringConfirm(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteRecurringTransaction && onDeleteRecurringTransaction(deleteRecurringConfirm.id);
                  showToast({
                    type: 'success',
                    title: 'Jadwal Rutin Dihapus',
                    message: `Jadwal '${deleteRecurringConfirm.title}' berhasil dihapus.`,
                  });
                  setDeleteRecurringConfirm(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-rose-600 hover:bg-rose-700 transition cursor-pointer shadow-xs"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {isStatementImportOpen && (
          <BankStatementImportModal
            isOpen={isStatementImportOpen}
            onClose={() => setIsStatementImportOpen(false)}
            accounts={accounts}
            transactions={transactions}
            masterCategories={masterCategories}
            categorizationRules={categorizationRules}
            defaultAccountId={accountId || accounts[0]?.id}
            onImportTransactions={(rows, meta) => {
              if (onBatchImportTransactions) {
                return onBatchImportTransactions(rows, meta);
              }
              let importedCount = 0;
              rows.forEach((row) => {
                const ok = onAddTransaction(row);
                if (ok !== false) importedCount++;
              });
              return { importedCount, blockedCount: rows.length - importedCount };
            }}
          />
        )}

        {isAutoRulesModalOpen && (
          <AutoCategorizationRulesModal
            isOpen={isAutoRulesModalOpen}
            onClose={() => setIsAutoRulesModalOpen(false)}
            rules={categorizationRules}
            onUpdateRules={(nextRules) => onUpdateCategorizationRules?.(nextRules)}
            onApplyRulesRetroactively={() => onApplyRulesRetroactively?.() ?? 0}
            transactions={transactions}
            accounts={accounts}
            categories={Array.from(
              new Set([
                ...flattenCategoryHierarchy(masterCategories).map((n) => n.name),
                ...transactions.map((t) => t.category).filter(Boolean),
              ])
            ).sort()}
            coaList={storedCoaList}
          />
        )}

        {receiptModalTx && (
          <ReceiptAttachmentModal
            transaction={receiptModalTx}
            onClose={() => setReceiptModalTx(null)}
            onSaveReceipt={(txId, receipt) => onSaveTransactionReceipt?.(txId, receipt)}
          />
        )}
      </Suspense>

    </div>
  );
};
