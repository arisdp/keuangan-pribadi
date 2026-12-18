import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  Pin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  Account,
  AppUiMode,
  CategorizationRule,
  CategoryBudget,
  CurrencyCode,
  Debt,
  KprCoaMappingConfig,
  RecurringTransaction,
  Transaction,
} from '../types';
import {
  convertToIdr,
  getFxRateToIdr,
  SUPPORTED_CURRENCIES,
} from '../utils/currencyFxEngine';
import { matchCategorizationRule } from '../utils/smartWorkflowEngine';
import {
  CategoryNode,
  getUnifiedCategoryOptionsForType,
  groupUnifiedCategoryOptions,
  resolveCategoryCoaInfo,
} from '../categoryHierarchy';
import { AccountCOA, getAccountCoaMapping } from '../coaUtils';
import {
  applyAccountBalanceChange,
  applyCreditBillPayment,
  getAccountCreditBill,
  getLiquidAccounts,
  getTransactionAccountDelta,
  isCreditAccount,
  normalizeAbsAmount,
  resolveEffectiveKprCoaForEngine,
  toLocalYYYYMMDD,
} from '../utils/accountingEngine';
import { formatCurrencyIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import { useEscapeClose } from '../hooks/useEscapeClose';
import { AccountBrandBadge } from './FinanceIcons';
import { FormattedNumberInput } from './FormattedNumberInput';
import {
  buildUpcomingObligations,
  bumpTemplateUsage,
  evaluateCashSufficiency,
  extractFrequentTransactionSuggestions,
  formatDueCountdownLabel,
  FrequentTransactionSuggestion,
  isEmoneyOrEwalletAccount,
  loadQuickAddMemory,
  loadQuickAddTemplates,
  QUICK_ADMIN_FEE_PRESETS,
  QUICK_NOMINAL_PRESETS,
  QuickAddMemory,
  QuickAddMode,
  QuickAddTemplate,
  removeQuickAddTemplate,
  saveQuickAddMemory,
  saveQuickAddTemplates,
  suggestDefaultTransferPair,
  togglePinQuickAddTemplate,
  UpcomingObligationItem,
  upsertQuickAddTemplate,
} from '../utils/quickAddEngine';

export interface GlobalQuickAddModalProps {
  isOpen: boolean;
  initialMode?: QuickAddMode;
  onClose: () => void;
  userId?: string;
  uiMode?: AppUiMode;
  accounts: Account[];
  transactions: Transaction[];
  budgets: CategoryBudget[];
  debts: Debt[];
  recurringTransactions: RecurringTransaction[];
  masterCategories: CategoryNode[];
  coaList: AccountCOA[];
  kprCoaMapping?: KprCoaMappingConfig;
  categorizationRules?: CategorizationRule[];
  fxRates?: Record<string, number>;
  onAddTransaction: (
    tx: Omit<Transaction, 'id'> & {
      linkedDebtId?: string;
      linkedDebtAction?: 'create' | 'pay';
    }
  ) => boolean;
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
  onNavigateToTab?: (tabId: string) => void;
}

const TRANSFER_NOMINAL_PRESETS = [50000, 100000, 200000, 500000, 1000000] as const;

const formatShortRupiahChip = (val: number): string => {
  if (val >= 1000000) {
    const jt = val / 1000000;
    return `${Number.isInteger(jt) ? jt : jt.toFixed(1)} jt`;
  }
  if (val >= 1000) {
    return `${Math.round(val / 1000)} rb`;
  }
  return `Rp ${val}`;
};

export const GlobalQuickAddModal: React.FC<GlobalQuickAddModalProps> = ({
  isOpen,
  initialMode = 'expense',
  onClose,
  userId,
  uiMode = 'advanced',
  accounts,
  transactions,
  budgets,
  debts,
  recurringTransactions,
  masterCategories,
  coaList,
  kprCoaMapping,
  categorizationRules = [],
  fxRates,
  onAddTransaction,
  onTransferFunds,
  onSettleRecurringBill,
  onNavigateToTab,
}) => {
  const prefersReducedMotion = useReducedMotion();
  const amountInputRef = useRef<HTMLDivElement | null>(null);

  useEscapeClose(isOpen, onClose);

  const liquidAccounts = useMemo(() => getLiquidAccounts(accounts), [accounts]);

  // Persistent per-user templates & smart memory
  const [templates, setTemplates] = useState<QuickAddTemplate[]>(() =>
    loadQuickAddTemplates(userId)
  );
  const [memory, setMemory] = useState<QuickAddMemory>(() => loadQuickAddMemory(userId));
  const [showManageTemplates, setShowManageTemplates] = useState(false);

  // Sync storage if user switches
  useEffect(() => {
    setTemplates(loadQuickAddTemplates(userId));
    setMemory(loadQuickAddMemory(userId));
  }, [userId]);

  const updateTemplates = (next: QuickAddTemplate[]) => {
    setTemplates(next);
    saveQuickAddTemplates(userId, next);
  };

  const updateMemory = (patch: Partial<QuickAddMemory>) => {
    setMemory((prev) => {
      const next = { ...prev, ...patch };
      saveQuickAddMemory(userId, next);
      return next;
    });
  };

  // Mode & form states
  const [mode, setMode] = useState<QuickAddMode>(initialMode);
  const [amountStr, setAmountStr] = useState<string>('');
  const [accountId, setAccountId] = useState<string>('');
  const [category, setCategory] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [dateStr, setDateStr] = useState<string>(() => toLocalYYYYMMDD());
  const [showDatePicker, setShowDatePicker] = useState<boolean>(false);

  // Transfer / E-Money Top-Up states
  const [fromAccountId, setFromAccountId] = useState<string>('');
  const [toAccountId, setToAccountId] = useState<string>('');
  const [adminFeeStr, setAdminFeeStr] = useState<string>('0');
  const [transferDesc, setTransferDesc] = useState<string>('');

  // Save as template inline toggle
  const [saveAsTemplate, setSaveAsTemplate] = useState<boolean>(false);
  const [templateLabel, setTemplateLabel] = useState<string>('');
  const [inputCurrency, setInputCurrency] = useState<CurrencyCode>('IDR');
  const [isReimbursable, setIsReimbursable] = useState<boolean>(false);
  const [reimbursementCounterparty, setReimbursementCounterparty] = useState<string>('');

  // Bills Quick-Pay states
  const [billPayAccountId, setBillPayAccountId] = useState<string>('');
  const [activeBillId, setActiveBillId] = useState<string | null>(null);
  const [billPayAmountStr, setBillPayAmountStr] = useState<string>('');

  // Category options per active standard mode
  const activeTxType = mode === 'income' ? 'income' : 'expense';
  const unifiedCategoryOptions = useMemo(
    () =>
      getUnifiedCategoryOptionsForType({
        transactionType: activeTxType,
        masterCategories,
        coaList,
        transactions,
        budgets,
        kprCoaMapping,
      }),
    [activeTxType, masterCategories, coaList, transactions, budgets, kprCoaMapping]
  );

  const unifiedCategoryGroups = useMemo(
    () => groupUnifiedCategoryOptions(unifiedCategoryOptions),
    [unifiedCategoryOptions]
  );

  const selectedCategoryCoaInfo = useMemo(
    () =>
      category
        ? resolveCategoryCoaInfo(
            category,
            masterCategories,
            coaList,
            kprCoaMapping,
            activeTxType
          )
        : null,
    [category, masterCategories, coaList, kprCoaMapping, activeTxType]
  );

  // Real-history frequent suggestions (no mock data)
  const frequentSuggestions = useMemo(
    () => extractFrequentTransactionSuggestions(transactions, accounts, 5),
    [transactions, accounts]
  );

  // Unified upcoming obligations (Recurring + Credit Cards + Debts/KPR)
  const upcomingObligations = useMemo(
    () =>
      buildUpcomingObligations({
        recurringTransactions,
        accounts,
        debts,
        transactions,
        urgentHorizonDays: 14,
        maxHorizonDays: 31,
      }),
    [recurringTransactions, accounts, debts, transactions]
  );

  const urgentCount = useMemo(
    () => upcomingObligations.filter((item) => item.isUrgent).length,
    [upcomingObligations]
  );

  const cashSufficiency = useMemo(
    () => evaluateCashSufficiency(upcomingObligations, accounts, billPayAccountId),
    [upcomingObligations, accounts, billPayAccountId]
  );

  // Initialize defaults smoothly each time modal opens
  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode);
    setDateStr(toLocalYYYYMMDD());
    setShowDatePicker(false);
    setShowManageTemplates(false);
    setSaveAsTemplate(false);
    setTemplateLabel('');
    setInputCurrency('IDR');
    setIsReimbursable(false);
    setReimbursementCounterparty('');
    setActiveBillId(null);

    const savedMem = loadQuickAddMemory(userId);
    setMemory(savedMem);

    // Pick initial funding account for bills
    const validBillAcc =
      liquidAccounts.find((a) => a.id === savedMem.lastBillPaymentAccountId)?.id ||
      liquidAccounts[0]?.id ||
      '';
    setBillPayAccountId(validBillAcc);

    // Pick default transfer pair
    const pair = suggestDefaultTransferPair(accounts, savedMem);
    setFromAccountId(pair.fromAccountId);
    setToAccountId(pair.toAccountId);
    setAdminFeeStr(
      savedMem.lastTransferAdminFee && savedMem.lastTransferAdminFee > 0
        ? String(savedMem.lastTransferAdminFee)
        : '0'
    );

    // Focus amount input cleanly after enter frame
    const focusTimer = window.setTimeout(() => {
      const inputEl = amountInputRef.current?.querySelector('input');
      inputEl?.focus();
    }, 60);
    return () => window.clearTimeout(focusTimer);
  }, [isOpen, initialMode, userId, accounts, liquidAccounts]);

  // Keep account & category aligned with smart memory whenever switching expense <-> income
  useEffect(() => {
    if (!isOpen) return;
    if (mode !== 'expense' && mode !== 'income') return;

    const rememberedAccId =
      mode === 'income' ? memory.lastIncomeAccountId : memory.lastExpenseAccountId;
    const eligibleAccounts = mode === 'income' ? liquidAccounts : accounts;
    const validAcc =
      eligibleAccounts.find((a) => a.id === rememberedAccId) ||
      liquidAccounts[0] ||
      accounts[0];
    if (validAcc) {
      setAccountId(validAcc.id);
    }

    const rememberedCat =
      mode === 'income' ? memory.lastIncomeCategory : memory.lastExpenseCategory;
    const validCat = unifiedCategoryOptions.find((o) => o.name === rememberedCat)?.name;
    if (validCat) {
      setCategory(validCat);
    } else if (unifiedCategoryOptions[0]) {
      setCategory(unifiedCategoryOptions[0].name);
    }
  }, [isOpen, mode, memory, accounts, liquidAccounts, unifiedCategoryOptions]);

  // Body scroll lock while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  // Derived numeric values & balance previews
  const rawInputAmount = normalizeAbsAmount(parseFloat(amountStr) || 0);
  const activeFxRate = getFxRateToIdr(inputCurrency, fxRates);
  const parsedAmount =
    inputCurrency === 'IDR'
      ? rawInputAmount
      : convertToIdr(rawInputAmount, inputCurrency, fxRates);
  const parsedAdminFee = normalizeAbsAmount(parseFloat(adminFeeStr) || 0);

  const matchedAutoRule = useMemo(() => {
    if (mode !== 'expense' && mode !== 'income') return null;
    if (!description.trim() || categorizationRules.length === 0) return null;
    return matchCategorizationRule(description, mode, categorizationRules);
  }, [description, mode, categorizationRules]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === accountId),
    [accounts, accountId]
  );

  const selectedFromAccount = useMemo(
    () => accounts.find((a) => a.id === fromAccountId),
    [accounts, fromAccountId]
  );

  const selectedToAccount = useMemo(
    () => accounts.find((a) => a.id === toAccountId),
    [accounts, toAccountId]
  );

  const standardBalancePreview = useMemo(() => {
    if (!selectedAccount || parsedAmount <= 0 || (mode !== 'expense' && mode !== 'income')) {
      return null;
    }
    const delta = getTransactionAccountDelta({ type: mode, amount: parsedAmount });
    const projected = applyAccountBalanceChange(selectedAccount, delta);
    if (isCreditAccount(selectedAccount)) {
      const currentBill = getAccountCreditBill(selectedAccount);
      const nextBill = getAccountCreditBill(projected);
      const limit = selectedAccount.creditLimit || 0;
      const exceedsLimit = limit > 0 && nextBill > limit;
      return {
        isCredit: true,
        before: currentBill,
        after: nextBill,
        warning: exceedsLimit
          ? `Melebihi limit kartu (${formatCurrencyIDR(limit)})`
          : null,
      };
    }
    return {
      isCredit: false,
      before: selectedAccount.currentBalance,
      after: projected.currentBalance,
      warning:
        projected.currentBalance < 0
          ? `Saldo tidak cukup (kurang ${formatCurrencyIDR(Math.abs(projected.currentBalance))})`
          : null,
    };
  }, [selectedAccount, parsedAmount, mode]);

  const transferBalancePreview = useMemo(() => {
    if (mode !== 'transfer' || !selectedFromAccount || !selectedToAccount || parsedAmount <= 0) {
      return null;
    }
    const totalOut = parsedAmount + parsedAdminFee;
    const afterFrom = selectedFromAccount.currentBalance - totalOut;
    const afterTo = selectedToAccount.currentBalance + parsedAmount;
    const isTopUp = isEmoneyOrEwalletAccount(selectedToAccount);
    return {
      totalOut,
      beforeFrom: selectedFromAccount.currentBalance,
      afterFrom,
      beforeTo: selectedToAccount.currentBalance,
      afterTo,
      isTopUp,
      insufficient: afterFrom < 0,
    };
  }, [mode, selectedFromAccount, selectedToAccount, parsedAmount, parsedAdminFee]);

  // Apply a saved template to the form
  const handleApplyTemplate = (tpl: QuickAddTemplate) => {
    setMode(tpl.mode);
    setAmountStr(String(tpl.amount));
    if (tpl.mode === 'transfer') {
      if (accounts.some((a) => a.id === tpl.accountId)) {
        setFromAccountId(tpl.accountId);
      }
      if (tpl.toAccountId && accounts.some((a) => a.id === tpl.toAccountId)) {
        setToAccountId(tpl.toAccountId);
      }
      setAdminFeeStr(String(tpl.adminFee || 0));
      setTransferDesc(tpl.description || tpl.label);
    } else {
      if (accounts.some((a) => a.id === tpl.accountId)) {
        setAccountId(tpl.accountId);
      }
      if (tpl.category) {
        setCategory(tpl.category);
      }
      setDescription(tpl.description || tpl.label);
    }
    updateTemplates(bumpTemplateUsage(templates, tpl.id));
    showToast({
      type: 'info',
      title: `Template "${tpl.label}" diterapkan`,
      message: 'Periksa nominal lalu tekan Simpan untuk mencatat.',
      duration: 2400,
    });
  };

  // Apply a real-history frequent suggestion
  const handleApplySuggestion = (sug: FrequentTransactionSuggestion) => {
    setMode(sug.mode);
    setAmountStr(String(sug.amount));
    if (accounts.some((a) => a.id === sug.accountId)) {
      setAccountId(sug.accountId);
    }
    setCategory(sug.category);
    setDescription(sug.description);
  };

  const handleSwapTransferAccounts = () => {
    if (!fromAccountId || !toAccountId) return;
    setFromAccountId(toAccountId);
    setToAccountId(fromAccountId);
  };

  const handleSubmitStandard = (keepOpen: boolean) => {
    if (mode !== 'expense' && mode !== 'income') return;
    if (parsedAmount <= 0) {
      showToast({
        type: 'warning',
        title: 'Nominal belum diisi',
        message: 'Masukkan nominal transaksi lebih besar dari Rp 0.',
      });
      return;
    }
    if (!accountId || !selectedAccount) {
      showToast({
        type: 'warning',
        title: 'Pilih rekening atau dompet',
        message: 'Pilih rekening sumber atau tujuan terlebih dahulu.',
      });
      return;
    }
    if (!category.trim()) {
      showToast({
        type: 'warning',
        title: 'Pilih kategori',
        message: 'Pilih kategori transaksi terlebih dahulu.',
      });
      return;
    }

    const finalDesc = description.trim() || category.trim();
    const ok = onAddTransaction({
      date: dateStr || toLocalYYYYMMDD(),
      accountId,
      type: mode,
      category: category.trim(),
      description: finalDesc,
      amount: parsedAmount,
      ...(mode === 'expense' && isReimbursable
        ? {
            isReimbursable: true,
            reimbursementStatus: 'pending' as const,
            reimbursementCounterparty: reimbursementCounterparty.trim() || 'Kantor / Rekan',
          }
        : {}),
      ...(inputCurrency !== 'IDR'
        ? {
            originalCurrency: inputCurrency,
            originalAmount: rawInputAmount,
            fxRateToIdr: activeFxRate,
          }
        : {}),
      ...(matchedAutoRule ? { matchedRuleId: matchedAutoRule.rule.id } : {}),
    });

    if (ok === false) return;

    // Remember last-used account & category
    if (mode === 'expense') {
      updateMemory({
        lastExpenseAccountId: accountId,
        lastExpenseCategory: category.trim(),
      });
    } else {
      updateMemory({
        lastIncomeAccountId: accountId,
        lastIncomeCategory: category.trim(),
      });
    }

    // Optionally persist as 1-tap template
    if (saveAsTemplate) {
      const label = templateLabel.trim() || finalDesc;
      const nextTemplates = upsertQuickAddTemplate(templates, {
        label,
        mode,
        amount: parsedAmount,
        accountId,
        category: category.trim(),
        description: finalDesc,
        pinned: true,
      });
      updateTemplates(nextTemplates);
    }

    showToast({
      type: 'success',
      title: mode === 'expense' ? 'Pengeluaran dicatat' : 'Pemasukan dicatat',
      message: `${finalDesc} sebesar ${formatCurrencyIDR(parsedAmount)} pada ${selectedAccount.name}.`,
      duration: 3200,
    });

    if (keepOpen) {
      setAmountStr('');
      setDescription('');
      setSaveAsTemplate(false);
      setTemplateLabel('');
      window.setTimeout(() => {
        amountInputRef.current?.querySelector('input')?.focus();
      }, 40);
    } else {
      onClose();
    }
  };

  const handleSubmitTransfer = (keepOpen: boolean) => {
    if (parsedAmount <= 0) {
      showToast({
        type: 'warning',
        title: 'Nominal transfer belum diisi',
        message: 'Masukkan nominal transfer atau top-up lebih besar dari Rp 0.',
      });
      return;
    }
    if (!fromAccountId || !toAccountId || !selectedFromAccount || !selectedToAccount) {
      showToast({
        type: 'warning',
        title: 'Rekening belum lengkap',
        message: 'Pilih rekening sumber dan rekening atau e-money tujuan.',
      });
      return;
    }
    if (fromAccountId === toAccountId) {
      showToast({
        type: 'warning',
        title: 'Rekening asal dan tujuan sama',
        message: 'Pilih dua rekening berbeda untuk melakukan mutasi atau top-up.',
      });
      return;
    }
    const totalNeeded = parsedAmount + parsedAdminFee;
    if (selectedFromAccount.currentBalance < totalNeeded) {
      showToast({
        type: 'error',
        title: 'Saldo rekening asal tidak mencukupi',
        message: `Saldo ${selectedFromAccount.name} (${formatCurrencyIDR(selectedFromAccount.currentBalance)}) kurang untuk nominal + admin (${formatCurrencyIDR(totalNeeded)}).`,
      });
      return;
    }

    const isTopUp = isEmoneyOrEwalletAccount(selectedToAccount);
    const defaultLabel = isTopUp
      ? `Top-Up ${selectedToAccount.name}`
      : `Transfer ke ${selectedToAccount.name}`;
    const finalDesc = transferDesc.trim() || defaultLabel;

    const ok = onTransferFunds(parsedAmount, fromAccountId, toAccountId, finalDesc, {
      adminFee: parsedAdminFee > 0 ? parsedAdminFee : undefined,
      date: dateStr || toLocalYYYYMMDD(),
    });
    if (ok === false) return;

    updateMemory({
      lastTransferFromAccountId: fromAccountId,
      lastTransferToAccountId: toAccountId,
      lastTransferAdminFee: parsedAdminFee,
    });

    if (saveAsTemplate) {
      const label = templateLabel.trim() || finalDesc;
      const nextTemplates = upsertQuickAddTemplate(templates, {
        label,
        mode: 'transfer',
        amount: parsedAmount,
        accountId: fromAccountId,
        toAccountId,
        adminFee: parsedAdminFee,
        description: finalDesc,
        pinned: true,
      });
      updateTemplates(nextTemplates);
    }

    showToast({
      type: 'success',
      title: isTopUp ? 'Top-Up e-Money berhasil dicatat' : 'Transfer antar rekening dicatat',
      message: `${selectedFromAccount.name} -> ${selectedToAccount.name} sebesar ${formatCurrencyIDR(parsedAmount)}${parsedAdminFee > 0 ? ` (+ admin ${formatCurrencyIDR(parsedAdminFee)})` : ''}.`,
      duration: 3600,
    });

    if (keepOpen) {
      setAmountStr('');
      setTransferDesc('');
      setSaveAsTemplate(false);
      setTemplateLabel('');
      window.setTimeout(() => {
        amountInputRef.current?.querySelector('input')?.focus();
      }, 40);
    } else {
      onClose();
    }
  };

  const handleOpenBillSettlement = (item: UpcomingObligationItem) => {
    if (activeBillId === item.id) {
      setActiveBillId(null);
      return;
    }
    setActiveBillId(item.id);
    setBillPayAmountStr(String(item.amount));
    if (item.preferredAccountId && liquidAccounts.some((a) => a.id === item.preferredAccountId)) {
      setBillPayAccountId(item.preferredAccountId);
    }
  };

  const handleConfirmBillPayment = (item: UpcomingObligationItem) => {
    const payAmt = normalizeAbsAmount(parseFloat(billPayAmountStr) || 0);
    const sourceAcc = liquidAccounts.find((a) => a.id === billPayAccountId);
    if (!sourceAcc) {
      showToast({
        type: 'warning',
        title: 'Pilih rekening pembayaran',
        message: 'Pilih rekening kas, bank, atau e-wallet sumber pembayaran.',
      });
      return;
    }
    if (payAmt <= 0) {
      showToast({
        type: 'warning',
        title: 'Nominal tidak valid',
        message: 'Nominal pembayaran harus lebih besar dari Rp 0.',
      });
      return;
    }
    if (sourceAcc.currentBalance < payAmt) {
      showToast({
        type: 'error',
        title: 'Saldo tidak mencukupi',
        message: `Saldo ${sourceAcc.name} (${formatCurrencyIDR(sourceAcc.currentBalance)}) tidak cukup untuk membayar ${formatCurrencyIDR(payAmt)}.`,
      });
      return;
    }

    const today = toLocalYYYYMMDD();

    if (item.sourceKind === 'recurring' && item.recurring) {
      if (onSettleRecurringBill) {
        const res = onSettleRecurringBill(item.recurring.id, {
          amount: payAmt,
          accountId: sourceAcc.id,
          date: today,
        });
        if (res === false) return;
      } else {
        const ok = onAddTransaction({
          date: today,
          accountId: sourceAcc.id,
          type: item.recurring.type,
          category: item.recurring.category,
          description: `[Jadwal Otomatis] ${item.recurring.title}`,
          amount: payAmt,
        });
        if (ok === false) return;
      }
      updateMemory({ lastBillPaymentAccountId: sourceAcc.id });
      setActiveBillId(null);
      showToast({
        type: 'success',
        title: 'Tagihan rutin dibayar',
        message: `${item.title} sebesar ${formatCurrencyIDR(payAmt)} berhasil dicatat dari ${sourceAcc.name}.`,
      });
      return;
    }

    if (item.sourceKind === 'credit_card' && item.account) {
      const cardBill = getAccountCreditBill(item.account);
      if (payAmt > cardBill) {
        showToast({
          type: 'warning',
          title: 'Nominal melebihi tagihan',
          message: `Tagihan aktif ${item.account.name} adalah ${formatCurrencyIDR(cardBill)}.`,
        });
        return;
      }
      const cardCoa = getAccountCoaMapping(item.account);
      const srcCoa = getAccountCoaMapping(sourceAcc);
      const ok = onAddTransaction({
        date: today,
        accountId: sourceAcc.id,
        type: 'expense',
        category: 'Cicilan / Pelunasan Utang',
        description: `Pembayaran Tagihan ${item.account.name}`,
        amount: payAmt,
        linkedDebtId: `acc-debt-${item.account.id}`,
        linkedDebtAction: 'pay',
        coaDebitCode: cardCoa.code,
        coaCreditCode: srcCoa.code,
      });
      if (ok === false) return;
      updateMemory({ lastBillPaymentAccountId: sourceAcc.id });
      setActiveBillId(null);
      showToast({
        type: 'success',
        title: 'Tagihan kartu dibayar',
        message: `${item.account.name} dibayar ${formatCurrencyIDR(payAmt)} dari ${sourceAcc.name}.`,
      });
      return;
    }

    if (item.sourceKind === 'debt' && item.debt) {
      const effectiveKpr = resolveEffectiveKprCoaForEngine(kprCoaMapping, item.debt.kprCoaSnapshot);
      const ok = onAddTransaction({
        date: today,
        accountId: sourceAcc.id,
        type: 'expense',
        category: item.isKpr ? effectiveKpr.principalPaymentCategory : 'Cicilan / Pelunasan Utang',
        description: `Pembayaran Cicilan ${item.debt.name}`,
        amount: payAmt,
        linkedDebtId: item.debt.id,
        linkedDebtAction: 'pay',
      });
      if (ok === false) return;
      updateMemory({ lastBillPaymentAccountId: sourceAcc.id });
      setActiveBillId(null);
      showToast({
        type: 'success',
        title: item.isKpr ? 'Cicilan KPR dicatat' : 'Cicilan utang dicatat',
        message: `${item.debt.name} sebesar ${formatCurrencyIDR(payAmt)} dibayar dari ${sourceAcc.name}.`,
      });
    }
  };

  if (typeof document === 'undefined') return null;

  const accountSelectionList = mode === 'income' ? liquidAccounts : accounts;
  const topQuickCategories = unifiedCategoryOptions.slice(0, 6);

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="global-quick-add-title"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
            aria-hidden="true"
            onClick={onClose}
          />

          {/* Sheet (mobile) / Modal (desktop) */}
          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 24, scale: 0.985 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 20, scale: 0.985 }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 360, damping: 30, mass: 0.85 }
            }
            className="relative z-10 w-full sm:max-w-xl max-h-[92dvh] sm:max-h-[88dvh] bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-900"
          >
            {/* Mobile Drag Handle */}
            <div className="sm:hidden flex justify-center pt-2.5 pb-1 shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" aria-hidden="true" />
            </div>

            {/* Header */}
            <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-slate-200 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2
                    id="global-quick-add-title"
                    className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate"
                  >
                    Catat Cepat
                  </h2>
                  <span className="hidden sm:inline text-xs text-slate-500 font-mono">
                    Ctrl+K
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5 truncate">
                  {uiMode === 'personal'
                    ? 'Catat pengeluaran, transfer e-money, atau bayar tagihan dalam hitungan detik.'
                    : 'Entri cepat terhubung ke buku besar dan pengunci periode aktif.'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Tutup Catat Cepat"
                className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Mode Segmented Switcher */}
            <div className="px-4 sm:px-6 pt-3 pb-2 shrink-0 bg-slate-50/70 border-b border-slate-200">
              <div
                role="tablist"
                aria-label="Jenis pencatatan cepat"
                className="grid grid-cols-4 gap-1 p-1 bg-slate-200/75 rounded-lg"
              >
                {(
                  [
                    { id: 'expense', label: 'Keluar', icon: ArrowUpRight },
                    { id: 'income', label: 'Masuk', icon: ArrowDownLeft },
                    { id: 'transfer', label: 'Transfer', icon: ArrowLeftRight },
                    { id: 'bills', label: 'Tagihan', icon: CalendarClock },
                  ] as const
                ).map((tab) => {
                  const Icon = tab.icon;
                  const active = mode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setMode(tab.id)}
                      className={`min-h-[40px] px-2 py-1.5 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${
                          active
                            ? tab.id === 'expense'
                              ? 'text-rose-700'
                              : tab.id === 'income'
                                ? 'text-emerald-700'
                                : 'text-blue-700'
                            : 'text-slate-500'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{tab.label}</span>
                      {tab.id === 'bills' && urgentCount > 0 && (
                        <span
                          className={`text-xs font-mono tabular-nums font-bold ${
                            active ? 'text-rose-700' : 'text-rose-600'
                          }`}
                        >
                          ({urgentCount})
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-5">
              {/* 1-Tap Templates & Frequent History Strip (shown for Expense, Income, Transfer) */}
              {mode !== 'bills' && (templates.length > 0 || frequentSuggestions.length > 0) && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">
                      {templates.length > 0 ? 'Template 1-Ketuk' : 'Sering Dicatat'}
                    </span>
                    {templates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowManageTemplates((v) => !v)}
                        className="text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                      >
                        {showManageTemplates ? 'Selesai Kelola' : 'Kelola Template'}
                      </button>
                    )}
                  </div>

                  {!showManageTemplates ? (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {templates.map((tpl) => {
                        const modeLabel =
                          tpl.mode === 'transfer'
                            ? 'Transfer'
                            : tpl.mode === 'income'
                              ? 'Masuk'
                              : 'Keluar';
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() => handleApplyTemplate(tpl)}
                            className="shrink-0 min-h-[44px] px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50/70 hover:border-blue-300 text-left transition-colors cursor-pointer flex items-center gap-2"
                          >
                            {tpl.pinned && (
                              <Pin className="h-3 w-3 text-blue-600 shrink-0" aria-hidden="true" />
                            )}
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-slate-900 whitespace-nowrap max-w-[140px] truncate">
                                {tpl.label}
                              </div>
                              <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                                {modeLabel} · {formatCurrencyIDR(tpl.amount)}
                              </div>
                            </div>
                          </button>
                        );
                      })}

                      {templates.length < 4 &&
                        frequentSuggestions
                          .filter(
                            (sug) =>
                              !templates.some(
                                (t) =>
                                  t.label.toLowerCase() === sug.label.toLowerCase() &&
                                  t.mode === sug.mode
                              )
                          )
                          .slice(0, 4 - templates.length)
                          .map((sug) => (
                            <button
                              key={sug.key}
                              type="button"
                              onClick={() => handleApplySuggestion(sug)}
                              className="shrink-0 min-h-[44px] px-3 py-1.5 rounded-lg border border-dashed border-slate-300 bg-white hover:bg-slate-50 hover:border-slate-400 text-left transition-colors cursor-pointer"
                            >
                              <div className="text-xs font-semibold text-slate-800 whitespace-nowrap max-w-[140px] truncate">
                                {sug.label}
                              </div>
                              <div className="text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                                {sug.occurrences}x · {formatCurrencyIDR(sug.amount)}
                              </div>
                            </button>
                          ))}
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 bg-slate-50">
                      {templates.map((tpl) => (
                        <div
                          key={tpl.id}
                          className="flex items-center justify-between gap-2 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 truncate">
                              {tpl.label}
                            </p>
                            <p className="text-xs text-slate-500 font-mono tabular-nums">
                              {formatCurrencyIDR(tpl.amount)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              aria-label={tpl.pinned ? `Lepas pin ${tpl.label}` : `Sematkan ${tpl.label}`}
                              onClick={() =>
                                updateTemplates(togglePinQuickAddTemplate(templates, tpl.id))
                              }
                              className={`min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md border transition-colors cursor-pointer ${
                                tpl.pinned
                                  ? 'bg-blue-50 border-blue-200 text-blue-700'
                                  : 'bg-white border-slate-200 text-slate-500 hover:text-slate-900'
                              }`}
                            >
                              <Pin className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Hapus template ${tpl.label}`}
                              onClick={() =>
                                updateTemplates(removeQuickAddTemplate(templates, tpl.id))
                              }
                              className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-md border border-slate-200 bg-white text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-colors cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* EXPENSE / INCOME MODE */}
              {(mode === 'expense' || mode === 'income') && (
                <form
                  id="quick-add-standard-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmitStandard(false);
                  }}
                  className="space-y-4"
                >
                  {/* Amount Field */}
                  <div className="space-y-2">
                    <label
                      htmlFor="quick-add-amount"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Nominal {mode === 'expense' ? 'Pengeluaran' : 'Pemasukan'}
                    </label>
                    <div
                      ref={amountInputRef}
                      className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15 transition"
                    >
                      <select
                        value={inputCurrency}
                        onChange={(e) => setInputCurrency(e.target.value as CurrencyCode)}
                        aria-label="Mata uang transaksi"
                        className="rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-bold font-mono text-slate-700 focus:outline-none focus:border-blue-500 cursor-pointer shrink-0"
                      >
                        {SUPPORTED_CURRENCIES.map((cur) => (
                          <option key={cur.code} value={cur.code}>
                            {cur.code}
                          </option>
                        ))}
                      </select>
                      <FormattedNumberInput
                        id="quick-add-amount"
                        value={amountStr}
                        onChange={(raw) => setAmountStr(raw)}
                        placeholder="0"
                        className="w-full bg-transparent text-2xl font-bold font-mono tabular-nums text-slate-900 focus:outline-none"
                      />
                    </div>
                    {inputCurrency !== 'IDR' && rawInputAmount > 0 && (
                      <div className="text-xs text-blue-700 font-mono tabular-nums">
                        Konversi otomatis (kurs {formatCurrencyIDR(activeFxRate)}):{' '}
                        <strong>{formatCurrencyIDR(parsedAmount)}</strong>
                      </div>
                    )}
                    {/* Quick Nominal Buttons */}
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_NOMINAL_PRESETS.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setAmountStr(String(preset))}
                          className={`min-h-[36px] px-2.5 py-1 rounded-md border text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                            parsedAmount === preset
                              ? 'bg-blue-50 border-blue-600 text-blue-700'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50 hover:border-slate-300'
                          }`}
                        >
                          {formatShortRupiahChip(preset)}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Account Selector */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="quick-add-account"
                        className="text-xs font-semibold text-slate-700"
                      >
                        {mode === 'expense' ? 'Sumber Dana (Rekening / Dompet)' : 'Masuk ke Rekening'}
                      </label>
                      {selectedAccount && (
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          {isCreditAccount(selectedAccount)
                            ? `Tagihan: ${formatCurrencyIDR(getAccountCreditBill(selectedAccount))}`
                            : `Saldo: ${formatCurrencyIDR(selectedAccount.currentBalance)}`}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {accountSelectionList.map((acc) => {
                        const selected = acc.id === accountId;
                        return (
                          <button
                            key={acc.id}
                            type="button"
                            onClick={() => setAccountId(acc.id)}
                            className={`shrink-0 min-h-[44px] px-3 py-1.5 rounded-lg border flex items-center gap-2 transition-colors cursor-pointer ${
                              selected
                                ? 'bg-blue-50 border-blue-600 text-slate-900'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <AccountBrandBadge account={acc} size="xs" />
                            <span className="text-xs font-semibold whitespace-nowrap max-w-[130px] truncate">
                              {acc.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    {accountSelectionList.length === 0 && (
                      <p className="text-xs text-rose-700">
                        Belum ada rekening aktif. Tambahkan rekening di menu Rekening &amp; Dompet.
                      </p>
                    )}
                  </div>

                  {/* Category Selector */}
                  <div className="space-y-2">
                    <label
                      htmlFor="quick-add-category"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Kategori
                    </label>
                    {topQuickCategories.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {topQuickCategories.map((opt) => (
                          <button
                            key={opt.name}
                            type="button"
                            onClick={() => setCategory(opt.name)}
                            className={`min-h-[36px] px-2.5 py-1 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                              category === opt.name
                                ? 'bg-slate-900 border-slate-900 text-white'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {opt.name}
                          </button>
                        ))}
                      </div>
                    )}
                    <select
                      id="quick-add-category"
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-blue-600"
                    >
                      {unifiedCategoryGroups.map((grp) => (
                        <optgroup key={grp.groupName} label={grp.groupName}>
                          {grp.items.map((opt) => (
                            <option key={opt.name} value={opt.name}>
                              {uiMode === 'advanced' && opt.coaCode
                                ? `[${opt.coaCode}] ${opt.name}`
                                : opt.name}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>

                  {/* Short Note */}
                  <div className="space-y-1.5">
                    <label
                      htmlFor="quick-add-note"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Catatan singkat (opsional)
                    </label>
                    <input
                      id="quick-add-note"
                      type="text"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder={
                        mode === 'expense'
                          ? 'Contoh: Makan siang, Parkir, Kopi pagi'
                          : 'Contoh: Bonus proyek, Refund, Dividen'
                      }
                      className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                    {matchedAutoRule && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2 text-xs text-blue-900">
                        <span>
                          Aturan cocok: <strong>{matchedAutoRule.rule.name}</strong> →{' '}
                          <span className="font-semibold">{matchedAutoRule.rule.targetCategory}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setCategory(matchedAutoRule.rule.targetCategory);
                            if (matchedAutoRule.rule.targetAccountId) {
                              setAccountId(matchedAutoRule.rule.targetAccountId);
                            }
                            if (mode === 'expense' && matchedAutoRule.rule.isReimbursableDefault) {
                              setIsReimbursable(true);
                              if (matchedAutoRule.rule.reimbursableCounterpartyDefault) {
                                setReimbursementCounterparty(
                                  matchedAutoRule.rule.reimbursableCounterpartyDefault
                                );
                              }
                            }
                          }}
                          className="rounded-md bg-blue-600 hover:bg-blue-700 px-2.5 py-1 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                        >
                          Terapkan
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Talangan / Reimburse Option (Expense Mode) */}
                  {mode === 'expense' && (
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 space-y-2">
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isReimbursable}
                          onChange={(e) => setIsReimbursable(e.target.checked)}
                          className="rounded border-slate-300 text-blue-600"
                        />
                        <span>Tandai sebagai Talangan / Reimburse (masuk Piutang 1150, bukan beban pribadi)</span>
                      </label>
                      {isReimbursable && (
                        <input
                          type="text"
                          value={reimbursementCounterparty}
                          onChange={(e) => setReimbursementCounterparty(e.target.value)}
                          placeholder="Siapa yang akan mengganti? (Misal: Kantor, Keluarga, Budi)"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-blue-600"
                        />
                      )}
                    </div>
                  )}

                  {/* Live Balance Impact Preview */}
                  {standardBalancePreview && selectedAccount && (
                    <div
                      className={`px-3.5 py-2.5 rounded-lg border text-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 ${
                        standardBalancePreview.warning
                          ? 'bg-rose-50 border-rose-200 text-rose-800'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-medium">
                        {standardBalancePreview.warning ? (
                          <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                        )}
                        <span>
                          {standardBalancePreview.warning
                            ? standardBalancePreview.warning
                            : standardBalancePreview.isCredit
                              ? `Proyeksi tagihan ${selectedAccount.name}`
                              : `Proyeksi saldo ${selectedAccount.name}`}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums font-bold whitespace-nowrap">
                        {formatCurrencyIDR(standardBalancePreview.before)} &rarr;{' '}
                        {formatCurrencyIDR(standardBalancePreview.after)}
                      </span>
                    </div>
                  )}

                  {/* Secondary Controls: Date & Save as Template */}
                  <div className="pt-2 border-t border-slate-100 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSaveAsTemplate((v) => !v)}
                        className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 hover:text-blue-700 cursor-pointer min-h-[36px]"
                      >
                        {saveAsTemplate ? (
                          <BookmarkCheck className="h-4 w-4 text-blue-700" />
                        ) : (
                          <Bookmark className="h-4 w-4 text-slate-400" />
                        )}
                        <span>Simpan jadi Template 1-Ketuk</span>
                      </button>

                      <button
                        type="button"
                        aria-expanded={showDatePicker}
                        onClick={() => setShowDatePicker((v) => !v)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer min-h-[36px]"
                      >
                        <span>
                          {uiMode === 'advanced'
                            ? `Detail Pembukuan (${dateStr})`
                            : `Tanggal: ${dateStr}`}
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${
                            showDatePicker ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {saveAsTemplate && (
                      <input
                        type="text"
                        value={templateLabel}
                        onChange={(e) => setTemplateLabel(e.target.value)}
                        placeholder="Nama template (contoh: Kopi Pagi, Bensin Motor)"
                        className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-blue-300 bg-blue-50/40 text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
                      />
                    )}

                    {showDatePicker && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                        <div>
                          <label
                            htmlFor="quick-add-date"
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            Tanggal Transaksi
                          </label>
                          <input
                            id="quick-add-date"
                            type="date"
                            value={dateStr}
                            onChange={(e) => setDateStr(e.target.value)}
                            className="w-full min-h-[40px] px-2.5 py-1.5 rounded-md border border-slate-300 bg-white text-xs font-mono text-slate-900"
                          />
                        </div>
                        {uiMode === 'advanced' && selectedCategoryCoaInfo && (
                          <div className="flex flex-col justify-center">
                            <span className="text-xs font-semibold text-slate-600">
                              Akun COA Otomatis
                            </span>
                            <span className="text-xs font-mono text-slate-900 mt-0.5">
                              {selectedCategoryCoaInfo.coaCode} · {selectedCategoryCoaInfo.coaName}
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </form>
              )}

              {/* TRANSFER & E-MONEY TOP-UP MODE */}
              {mode === 'transfer' && (
                <form
                  id="quick-add-transfer-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmitTransfer(false);
                  }}
                  className="space-y-4"
                >
                  {liquidAccounts.length < 2 ? (
                    <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 text-center space-y-2">
                      <p className="text-sm font-semibold text-slate-900">
                        Butuh minimal 2 rekening likuid
                      </p>
                      <p className="text-xs text-slate-600">
                        Tambahkan rekening bank, e-wallet, atau kartu e-money (Flazz, Mandiri e-Money, BRIZZI) untuk melakukan transfer atau top-up cepat.
                      </p>
                      {onNavigateToTab && (
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onNavigateToTab('accounts');
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-semibold hover:bg-blue-800 cursor-pointer"
                        >
                          Buka Rekening &amp; Dompet
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      {/* Source -> Destination Accounts */}
                      <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-2.5 items-end">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="quick-transfer-from"
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Dari Rekening
                          </label>
                          <select
                            id="quick-transfer-from"
                            value={fromAccountId}
                            onChange={(e) => setFromAccountId(e.target.value)}
                            className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                          >
                            {liquidAccounts.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.name} ({formatCurrencyIDR(acc.currentBalance)})
                              </option>
                            ))}
                          </select>
                        </div>

                        <button
                          type="button"
                          onClick={handleSwapTransferAccounts}
                          aria-label="Tukar rekening asal dan tujuan"
                          className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer self-center sm:self-end"
                        >
                          <ArrowLeftRight className="h-4 w-4" />
                        </button>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="quick-transfer-to"
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Ke Rekening / E-Money
                          </label>
                          <select
                            id="quick-transfer-to"
                            value={toAccountId}
                            onChange={(e) => setToAccountId(e.target.value)}
                            className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                          >
                            {liquidAccounts.map((acc) => (
                              <option key={acc.id} value={acc.id}>
                                {acc.name} ({formatCurrencyIDR(acc.currentBalance)})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Quick Indonesian E-Money / E-Wallet Target Chips */}
                      {liquidAccounts.some(
                        (a) => a.id !== fromAccountId && isEmoneyOrEwalletAccount(a)
                      ) && (
                        <div className="space-y-1.5">
                          <span className="block text-xs font-medium text-slate-500">
                            Pilih Cepat E-Wallet &amp; Kartu E-Money
                          </span>
                          <div className="flex gap-2 overflow-x-auto pb-1">
                            {liquidAccounts
                              .filter((a) => a.id !== fromAccountId && isEmoneyOrEwalletAccount(a))
                              .map((acc) => (
                                <button
                                  key={acc.id}
                                  type="button"
                                  onClick={() => setToAccountId(acc.id)}
                                  className={`shrink-0 min-h-[40px] px-2.5 py-1.5 rounded-lg border flex items-center gap-2 transition-colors cursor-pointer ${
                                    toAccountId === acc.id
                                      ? 'bg-blue-50 border-blue-600 text-slate-900'
                                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                                  }`}
                                >
                                  <AccountBrandBadge account={acc} size="xs" />
                                  <span className="text-xs font-semibold whitespace-nowrap">
                                    {acc.name}
                                  </span>
                                </button>
                              ))}
                          </div>
                        </div>
                      )}

                      {/* Transfer Amount */}
                      <div className="space-y-2">
                        <label
                          htmlFor="quick-transfer-amount"
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Nominal Transfer / Top-Up
                        </label>
                        <div
                          ref={amountInputRef}
                          className="flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15 transition"
                        >
                          <span className="text-base font-bold text-slate-400 font-mono select-none">
                            Rp
                          </span>
                          <FormattedNumberInput
                            id="quick-transfer-amount"
                            value={amountStr}
                            onChange={(raw) => setAmountStr(raw)}
                            placeholder="0"
                            className="w-full bg-transparent text-2xl font-bold font-mono tabular-nums text-slate-900 focus:outline-none"
                          />
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {TRANSFER_NOMINAL_PRESETS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setAmountStr(String(preset))}
                              className={`min-h-[36px] px-2.5 py-1 rounded-md border text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                                parsedAmount === preset
                                  ? 'bg-blue-50 border-blue-600 text-blue-700'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              {formatShortRupiahChip(preset)}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Optional Admin Fee (BI-FAST / Top-up fee) */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="quick-transfer-fee"
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Biaya Admin (opsional)
                          </label>
                          <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white focus-within:border-blue-600">
                            <span className="text-xs font-mono text-slate-400">Rp</span>
                            <FormattedNumberInput
                              id="quick-transfer-fee"
                              value={adminFeeStr}
                              onChange={(raw) => setAdminFeeStr(raw)}
                              placeholder="0"
                              className="w-full bg-transparent text-sm font-mono tabular-nums font-semibold text-slate-900 focus:outline-none"
                            />
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {QUICK_ADMIN_FEE_PRESETS.map((fee) => (
                              <button
                                key={fee}
                                type="button"
                                onClick={() => setAdminFeeStr(String(fee))}
                                className={`px-2 py-1 rounded border text-xs font-mono tabular-nums cursor-pointer ${
                                  parsedAdminFee === fee
                                    ? 'bg-slate-900 border-slate-900 text-white'
                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {fee === 0 ? 'Gratis' : formatCurrencyIDR(fee)}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="quick-transfer-note"
                            className="block text-xs font-semibold text-slate-700"
                          >
                            Keterangan (opsional)
                          </label>
                          <input
                            id="quick-transfer-note"
                            type="text"
                            value={transferDesc}
                            onChange={(e) => setTransferDesc(e.target.value)}
                            placeholder="Contoh: Isi saldo tol, Pindah tabungan"
                            className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                          />
                          {parsedAdminFee > 0 && (
                            <p className="text-xs text-slate-500">
                              Biaya admin dicatat terpisah sebagai pengeluaran Biaya Admin.
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Dual Account Balance Preview */}
                      {transferBalancePreview && selectedFromAccount && selectedToAccount && (
                        <div
                          className={`p-3 rounded-lg border space-y-1.5 text-xs ${
                            transferBalancePreview.insufficient
                              ? 'bg-rose-50 border-rose-200 text-rose-900'
                              : 'bg-slate-50 border-slate-200 text-slate-800'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium">
                              {selectedFromAccount.name}
                              {parsedAdminFee > 0 ? ' (termasuk admin)' : ''}
                            </span>
                            <span
                              className={`font-mono tabular-nums font-bold whitespace-nowrap ${
                                transferBalancePreview.insufficient ? 'text-rose-700' : ''
                              }`}
                            >
                              {formatCurrencyIDR(transferBalancePreview.beforeFrom)} &rarr;{' '}
                              {formatCurrencyIDR(transferBalancePreview.afterFrom)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-medium">{selectedToAccount.name}</span>
                            <span className="font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
                              {formatCurrencyIDR(transferBalancePreview.beforeTo)} &rarr;{' '}
                              {formatCurrencyIDR(transferBalancePreview.afterTo)}
                            </span>
                          </div>
                        </div>
                      )}

                      {/* Save Transfer as Template */}
                      <div className="pt-2 border-t border-slate-100 space-y-2">
                        <button
                          type="button"
                          onClick={() => setSaveAsTemplate((v) => !v)}
                          className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 hover:text-blue-700 cursor-pointer min-h-[36px]"
                        >
                          {saveAsTemplate ? (
                            <BookmarkCheck className="h-4 w-4 text-blue-700" />
                          ) : (
                            <Bookmark className="h-4 w-4 text-slate-400" />
                          )}
                          <span>Simpan transfer/top-up ini sebagai Template 1-Ketuk</span>
                        </button>
                        {saveAsTemplate && (
                          <input
                            type="text"
                            value={templateLabel}
                            onChange={(e) => setTemplateLabel(e.target.value)}
                            placeholder="Nama template (contoh: Top-Up Flazz Tol)"
                            className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-blue-300 bg-blue-50/40 text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none focus:border-blue-600"
                          />
                        )}
                      </div>
                    </>
                  )}
                </form>
              )}

              {/* UPCOMING BILLS, CREDIT CARDS & KPR QUICK-PAY MODE */}
              {mode === 'bills' && (
                <div className="space-y-4">
                  {/* Live Cash Sufficiency Check Banner */}
                  <div
                    className={`p-3.5 rounded-xl border space-y-2 ${
                      cashSufficiency.isLiquidCashSufficient
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : 'bg-rose-50 border-rose-200'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          {cashSufficiency.isLiquidCashSufficient ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0" />
                          )}
                          <span
                            className={`text-xs font-bold ${
                              cashSufficiency.isLiquidCashSufficient
                                ? 'text-emerald-900'
                                : 'text-rose-900'
                            }`}
                          >
                            {cashSufficiency.isLiquidCashSufficient
                              ? 'Kas Cukup untuk Tagihan 14 Hari'
                              : `Saldo Likuid Kurang ${formatCurrencyIDR(cashSufficiency.shortfallLiquid)}`}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-0.5">
                          Total kas likuid {formatCurrencyIDR(cashSufficiency.totalLiquidCash)} vs tagihan mendesak{' '}
                          {formatCurrencyIDR(cashSufficiency.totalUrgentAmount)}
                        </p>
                      </div>
                      <span className="text-xs font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap">
                        {urgentCount} mendesak
                      </span>
                    </div>
                  </div>

                  {/* Funding Account Selector */}
                  {liquidAccounts.length > 0 && upcomingObligations.length > 0 && (
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <label
                        htmlFor="quick-bill-account"
                        className="text-xs font-semibold text-slate-700"
                      >
                        Bayar Menggunakan Rekening
                      </label>
                      <select
                        id="quick-bill-account"
                        value={billPayAccountId}
                        onChange={(e) => setBillPayAccountId(e.target.value)}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:border-blue-600"
                      >
                        {liquidAccounts.map((acc) => (
                          <option key={acc.id} value={acc.id}>
                            {acc.name} ({formatCurrencyIDR(acc.currentBalance)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {/* Upcoming Obligations List */}
                  {upcomingObligations.length === 0 ? (
                    <div className="p-6 rounded-xl border border-slate-200 bg-slate-50 text-center space-y-2">
                      <p className="text-sm font-semibold text-slate-900">
                        Tidak ada tagihan atau cicilan jatuh tempo dalam 31 hari
                      </p>
                      <p className="text-xs text-slate-600">
                        Semua jadwal rutin, tagihan kartu kredit, dan cicilan KPR bulan ini sudah beres atau belum dijadwalkan.
                      </p>
                      {onNavigateToTab && (
                        <div className="flex flex-wrap justify-center gap-2 pt-2">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onNavigateToTab('transactions');
                            }}
                            className="min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                          >
                            Atur Jadwal Rutin
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onNavigateToTab('debts');
                            }}
                            className="min-h-[40px] px-3.5 py-2 rounded-lg bg-blue-700 text-xs font-semibold text-white hover:bg-blue-800 cursor-pointer"
                          >
                            Kelola Utang &amp; KPR
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden bg-white">
                      {upcomingObligations.map((item) => {
                        const isExpanded = activeBillId === item.id;
                        const countdownText = formatDueCountdownLabel(item.daysUntilDue);
                        const selectedPayAcc = liquidAccounts.find(
                          (a) => a.id === billPayAccountId
                        );
                        const parsedPayVal = normalizeAbsAmount(
                          parseFloat(billPayAmountStr) || 0
                        );
                        const projectedPayAccBalance = selectedPayAcc
                          ? selectedPayAcc.currentBalance - parsedPayVal
                          : 0;

                        return (
                          <div key={item.id} className="p-3.5 space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                              <div className="flex items-start gap-2.5 min-w-0">
                                {item.account ? (
                                  <AccountBrandBadge account={item.account} size="sm" />
                                ) : (
                                  <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center shrink-0">
                                    <CalendarClock className="h-4 w-4 text-slate-600" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold text-slate-900 break-words sm:truncate">
                                    {item.title}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                                    <span>{item.subtitle}</span>
                                    <span
                                      className={`font-semibold ${
                                        item.isOverdue
                                          ? 'text-rose-700'
                                          : item.daysUntilDue <= 3
                                            ? 'text-amber-700'
                                            : 'text-slate-600'
                                      }`}
                                    >
                                      {countdownText}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-3 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                                <div className="text-left sm:text-right">
                                  <p className="text-sm font-bold font-mono tabular-nums text-slate-900">
                                    {formatCurrencyIDR(item.amount)}
                                  </p>
                                  <p className="text-xs text-slate-500 font-mono">
                                    {item.dueDate}
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleOpenBillSettlement(item)}
                                  className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                    isExpanded
                                      ? 'bg-slate-200 text-slate-900'
                                      : 'bg-blue-700 text-white hover:bg-blue-800'
                                  }`}
                                >
                                  {isExpanded ? 'Batal' : 'Bayar'}
                                </button>
                              </div>
                            </div>

                            {/* Inline 2-tap settlement confirmation */}
                            {isExpanded && (
                              <div className="pt-3 border-t border-slate-100 space-y-2.5 bg-slate-50/70 -mx-3.5 -mb-3.5 px-3.5 pb-3.5">
                                <div className="flex flex-col sm:flex-row gap-2 sm:items-end">
                                  <div className="flex-1 space-y-1">
                                    <label className="block text-xs font-semibold text-slate-700">
                                      Nominal Pembayaran
                                    </label>
                                    <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white focus-within:border-blue-600">
                                      <span className="text-xs font-mono text-slate-400">Rp</span>
                                      <FormattedNumberInput
                                        value={billPayAmountStr}
                                        onChange={(raw) => setBillPayAmountStr(raw)}
                                        className="w-full bg-transparent text-sm font-bold font-mono tabular-nums text-slate-900 focus:outline-none"
                                      />
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {item.minAmount && item.minAmount !== item.amount && (
                                      <button
                                        type="button"
                                        onClick={() => setBillPayAmountStr(String(item.minAmount))}
                                        className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                      >
                                        Minimum
                                      </button>
                                    )}
                                    {item.totalBalance && item.totalBalance !== item.amount && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setBillPayAmountStr(String(item.totalBalance))
                                        }
                                        className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                                      >
                                        Lunas
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => handleConfirmBillPayment(item)}
                                      className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                      <span>Konfirmasi Bayar</span>
                                    </button>
                                  </div>
                                </div>

                                {selectedPayAcc && parsedPayVal > 0 && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="text-slate-600">
                                      Proyeksi saldo {selectedPayAcc.name}:
                                    </span>
                                    <span
                                      className={`font-mono tabular-nums font-bold ${
                                        projectedPayAccBalance < 0
                                          ? 'text-rose-700'
                                          : 'text-slate-900'
                                      }`}
                                    >
                                      {formatCurrencyIDR(selectedPayAcc.currentBalance)} &rarr;{' '}
                                      {formatCurrencyIDR(projectedPayAccBalance)}
                                    </span>
                                  </div>
                                )}

                                {item.sourceKind === 'credit_card' && item.account && parsedPayVal > 0 && (
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-800">
                                    <span>Sisa tagihan setelah bayar:</span>
                                    <span className="font-mono tabular-nums font-bold">
                                      {formatCurrencyIDR(
                                        getAccountCreditBill(
                                          applyCreditBillPayment(item.account, parsedPayVal, 'pay')
                                        )
                                      )}
                                    </span>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Sticky Action Footer for Expense / Income / Transfer */}
            {mode !== 'bills' && (
              <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() =>
                    mode === 'transfer'
                      ? handleSubmitTransfer(true)
                      : handleSubmitStandard(true)
                  }
                  disabled={mode === 'transfer' && liquidAccounts.length < 2}
                  className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-slate-800 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Simpan &amp; Catat Lagi
                </button>
                <button
                  type="submit"
                  form={
                    mode === 'transfer'
                      ? 'quick-add-transfer-form'
                      : 'quick-add-standard-form'
                  }
                  disabled={mode === 'transfer' && liquidAccounts.length < 2}
                  className="min-h-[44px] px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {mode === 'transfer' ? (
                    <>
                      <span>Kirim Mutasi</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </>
                  ) : (
                    <>
                      <Plus className="h-4 w-4" />
                      <span>Simpan Transaksi</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
