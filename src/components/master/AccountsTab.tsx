import React, { useState } from 'react';
import { Account, AccountType, CurrencyCode, Transaction, JournalLine, AppUiMode } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { ValasRateBar } from '../investments/ValasRateBar';
import { convertToIdr, formatCurrencyAmount, getFxRateToIdr, SUPPORTED_CURRENCIES } from '../../utils/currencyFxEngine';
import { Plus, Trash2, CreditCard, Wallet, Banknote, Info, Check, X, AlertCircle, AlertTriangle, Percent, DollarSign, FileText, Calendar, ArrowUpRight, ArrowDownLeft, RefreshCw, Layers, Building2, CheckCircle2, Eye, EyeOff, Lock } from 'lucide-react';
import { getAccountCoaMapping, synchronizeAccountsAndCOA, CoaSyncReport, AccountCOA } from '../../coaUtils';
import { AccountBrandBadge, CategoryIconBadge, IconPickerButton } from '../ui/FinanceIcons';
import { reconcileCreditAccountBalances } from '../../utils/accountingLedger';
import { maskSensitiveAccountNumber } from '../../utils/localAccountNumberVault';
import {
  applyAccountBalanceChange,
  applyCreditBillPayment,
  calculateCreditPaylaterBills,
  calculateTotalLiquidCash,
  getAccountCreditBill,
  getCreditAccounts,
  getCreditOverlimitAmount,
  getLiquidAccounts,
  getTransactionAccountDelta,
  isCreditAccount,
  normalizeAbsAmount,
  toLocalYYYYMMDD,
} from '../../utils/accountingEngine';

interface AccountsTabProps {
  accounts: Account[];
  transactions: Transaction[];
  journalLines?: JournalLine[];
  coaList?: AccountCOA[];
  uiMode?: AppUiMode;
  onUpdateAccounts?: (accounts: Account[]) => void;
  onUpdateAccountBalance: (accountId: string, newStartingBalance: number, newName?: string) => void;
  onUpdateAccountIcon?: (accountId: string, iconKey: string | undefined) => void;
  onUpdateAccountNumber?: (accountId: string, accountNumber: string | undefined) => void;
  onUpdateCreditAccountDetails?: (
    accountId: string,
    updates: { startingBalance?: number; initialDebt?: number; openingDate?: string; name?: string }
  ) => void;
  onAddAccountWithNumber: (
    name: string,
    type: AccountType,
    startingBalance: number,
    accountNumber?: string,
    initialDebt?: number,
    dueDay?: number,
    interestRate?: number,
    minPayment?: number,
    openingDate?: string,
    iconKey?: string,
    currencyMeta?: { currency: CurrencyCode; foreignBalance?: number; fxRateToIdr?: number }
  ) => void;
  onDeleteAccount: (accountId: string) => void;
  onTransferFunds?: (amount: number, fromAccountId: string, toAccountId: string, description: string) => void;
  onAddTransaction?: (tx: Omit<Transaction, 'id'> & {
    linkedDebtId?: string;
    linkedDebtAction?: 'pay' | 'create';
  }) => boolean | void;
  fxRates?: Record<string, number>;
  onUpdateFxRates?: (nextRates: Record<string, number>, revalueWallets?: boolean) => void;
  initialFocusAccountId?: string | null;
  onClearInitialFocusAccount?: () => void;
}

export const AccountsTab: React.FC<AccountsTabProps> = ({
  accounts,
  transactions = [],
  journalLines = [],
  coaList,
  uiMode = 'advanced',
  onUpdateAccounts,
  onUpdateAccountBalance,
  onUpdateAccountIcon,
  onUpdateAccountNumber,
  onUpdateCreditAccountDetails,
  onAddAccountWithNumber,
  onDeleteAccount,
  onTransferFunds,
  onAddTransaction,
  fxRates = {},
  onUpdateFxRates,
  initialFocusAccountId = null,
  onClearInitialFocusAccount,
}) => {
  const [newAccountCurrency, setNewAccountCurrency] = useState<CurrencyCode>('IDR');
  // Selected Account to filter transactions
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);

  React.useEffect(() => {
    if (!initialFocusAccountId) return;
    setSelectedAccountId(initialFocusAccountId);
    onClearInitialFocusAccount?.();
    const timer = window.setTimeout(() => {
      document
        .getElementById(`account-card-${initialFocusAccountId}`)
        ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 80);
    return () => window.clearTimeout(timer);
  }, [initialFocusAccountId, onClearInitialFocusAccount]);
  // Interactive Overlimit Tooltip state (click-pinned or hover/focus-revealed)
  const [openOverlimitTooltipId, setOpenOverlimitTooltipId] = useState<string | null>(null);
  const [hoveredOverlimitTooltipId, setHoveredOverlimitTooltipId] = useState<string | null>(null);
  // Custom Modal/Dialog States to replace window.confirm and window.alert
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  } | null>(null);

  const [alertModal, setAlertModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
  } | null>(null);

  // Manual COA Sync Report Modal
  const [syncReportModal, setSyncReportModal] = useState<{
    isOpen: boolean;
    report: CoaSyncReport | null;
  }>({
    isOpen: false,
    report: null,
  });

  const handleManualCoaSync = () => {
    const { report } = synchronizeAccountsAndCOA(accounts, coaList);
    if (onUpdateAccounts && report.items.length > 0) {
      const codeByAccId = new Map(report.items.map((it) => [it.accountId, it.coaCode]));
      let changed = false;
      const nextAccounts = accounts.map((acc) => {
        const resolvedCode = codeByAccId.get(acc.id);
        if (resolvedCode && acc.coaCode !== resolvedCode) {
          changed = true;
          return { ...acc, coaCode: resolvedCode };
        }
        return acc;
      });
      if (changed) {
        onUpdateAccounts(nextAccounts);
      }
    }
    setSyncReportModal({
      isOpen: true,
      report,
    });
  };

  const showConfirm = (title: string, message: string, onConfirm: () => void) => {
    setConfirmModal({ isOpen: true, title, message, onConfirm });
  };

  const showAlert = (title: string, message: string) => {
    setAlertModal({ isOpen: true, title, message });
  };

  // Form states
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('bank');
  const [startingBalance, setStartingBalance] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [initialDebt, setInitialDebt] = useState('');
  const [openingDate, setOpeningDate] = useState(toLocalYYYYMMDD());
  const [dueDayInput, setDueDayInput] = useState('');
  const [interestRateInput, setInterestRateInput] = useState('');
  const [minPaymentInput, setMinPaymentInput] = useState('');
  const [selectedIconKey, setSelectedIconKey] = useState<string | undefined>(undefined);

  // Editing state for starting balances (limits) & credit opening identity
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tempName, setTempName] = useState<string>('');
  const [tempBalance, setTempBalance] = useState<string>('');
  const [tempInitialDebt, setTempInitialDebt] = useState<string>('');
  const [tempOpeningDate, setTempOpeningDate] = useState<string>('');
  const [tempIconKey, setTempIconKey] = useState<string | undefined>(undefined);
  const [tempAccountNumber, setTempAccountNumber] = useState<string>('');
  const [revealedNumberIds, setRevealedNumberIds] = useState<Record<string, boolean>>({});

  const toggleRevealAccountNumber = (accountId: string) => {
    setRevealedNumberIds((prev) => ({ ...prev, [accountId]: !prev[accountId] }));
  };

  // Repayment / Bayar Tagihan state
  const [payingId, setPayingId] = useState<string | null>(null);
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDescription, setPaymentDescription] = useState('Pembayaran Tagihan');

  const formatterIDR = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
  });

  // Calculate stats via centralized accounting engine
  const liquidAccounts = getLiquidAccounts(accounts);
  const creditCardAndPaylaterAccounts = getCreditAccounts(accounts);

  const totalLiquidBalance = calculateTotalLiquidCash(accounts);
  const totalAvailableCreditLimit = creditCardAndPaylaterAccounts.reduce(
    (sum, a) => sum + Math.max(0, a.currentBalance || 0),
    0
  );
  const totalCreditBill = calculateCreditPaylaterBills(accounts);
  const cashBalance = accounts.filter(a => a.type === 'cash').reduce((sum, a) => sum + a.currentBalance, 0);

  const isSelectedCreditOrPaylater = isCreditAccount({ type });

  // Filtered transactions for the selected account (termasuk pembayaran tagihan CC/PayLater dari rekening bank)
  const selectedAccount = selectedAccountId ? accounts.find(acc => acc.id === selectedAccountId) : null;
  const filteredTxs = selectedAccount
    ? (transactions || []).filter(
        (tx) =>
          tx.accountId === selectedAccount.id ||
          (isCreditAccount(selectedAccount) &&
            tx.linkedDebtAction === 'pay' &&
            tx.linkedDebtId === `acc-debt-${selectedAccount.id}`)
      )
    : [];
  const selectedAccountIncome = filteredTxs
    .filter(
      (tx) =>
        tx.type === 'income' ||
        (selectedAccount &&
          isCreditAccount(selectedAccount) &&
          tx.linkedDebtAction === 'pay' &&
          tx.linkedDebtId === `acc-debt-${selectedAccount.id}`)
    )
    .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0);
  const selectedAccountExpense = filteredTxs
    .filter(
      (tx) =>
        !(
          selectedAccount &&
          isCreditAccount(selectedAccount) &&
          tx.linkedDebtAction === 'pay' &&
          tx.linkedDebtId === `acc-debt-${selectedAccount.id}`
        ) &&
        (tx.type === 'expense' || tx.type === 'saving' || tx.type === 'investment')
    )
    .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      showAlert('Formulir Tidak Valid', 'Nama akun tidak boleh kosong.');
      return;
    }
    const balanceVal = parseFloat(startingBalance);
    if (isNaN(balanceVal) || balanceVal < 0) {
      showAlert('Formulir Tidak Valid', isSelectedCreditOrPaylater ? 'Limit maksimal harus bernilai positif.' : 'Saldo awal harus bernilai positif.');
      return;
    }

    const debtVal = isSelectedCreditOrPaylater ? (parseFloat(initialDebt) || 0) : 0;
    if (isSelectedCreditOrPaylater && debtVal < 0) {
      showAlert('Formulir Tidak Valid', 'Saldo awal hutang harus bernilai positif.');
      return;
    }
    if (isSelectedCreditOrPaylater && debtVal > balanceVal) {
      showAlert('Formulir Tidak Valid', 'Saldo awal hutang tidak boleh melebihi limit maksimal.');
      return;
    }

    const parsedDueDay = isSelectedCreditOrPaylater ? (parseInt(dueDayInput) || undefined) : undefined;
    const parsedInterestRate = isSelectedCreditOrPaylater ? (parseFloat(interestRateInput) || undefined) : undefined;
    const parsedMinPayment = isSelectedCreditOrPaylater ? (parseFloat(minPaymentInput) || undefined) : undefined;

    const isForeignWallet = !isSelectedCreditOrPaylater && newAccountCurrency !== 'IDR';
    const fxRate = getFxRateToIdr(newAccountCurrency, fxRates);
    const idrStartingBalance = isForeignWallet
      ? convertToIdr(balanceVal, newAccountCurrency, fxRates)
      : balanceVal;

    onAddAccountWithNumber(
      name,
      type,
      idrStartingBalance,
      accountNumber.trim() || undefined,
      debtVal,
      parsedDueDay,
      parsedInterestRate,
      parsedMinPayment,
      isSelectedCreditOrPaylater ? openingDate : undefined,
      selectedIconKey,
      isForeignWallet
        ? { currency: newAccountCurrency, foreignBalance: balanceVal, fxRateToIdr: fxRate }
        : { currency: 'IDR' }
    );
    
    // Reset form
    setName('');
    setType('bank');
    setNewAccountCurrency('IDR');
    setStartingBalance('');
    setAccountNumber('');
    setInitialDebt('');
    setOpeningDate(toLocalYYYYMMDD());
    setDueDayInput('');
    setInterestRateInput('');
    setMinPaymentInput('');
    setSelectedIconKey(undefined);
    showAlert('Akun Ditambahkan', `Akun "${name}" berhasil didaftarkan.`);
  };

  const startEditing = (acc: Account) => {
    setEditingId(acc.id);
    setTempName(acc.name);
    setTempBalance(acc.startingBalance.toString());
    setTempInitialDebt((acc.initialDebt || 0).toString());
    setTempOpeningDate(acc.openingDate || toLocalYYYYMMDD());
    setTempIconKey(acc.iconKey);
    setTempAccountNumber(acc.accountNumber || '');
  };

  const saveEditing = (id: string) => {
    if (!tempName.trim()) {
      showAlert('Formulir Tidak Valid', 'Nama akun tidak boleh kosong.');
      return;
    }
    const val = parseFloat(tempBalance);
    if (isNaN(val) || val < 0) {
      showAlert('Formulir Tidak Valid', 'Saldo / limit harus bernilai positif.');
      return;
    }
    const targetAcc = accounts.find((a) => a.id === id);
    if (targetAcc && isCreditAccount(targetAcc) && onUpdateCreditAccountDetails) {
      const debtVal = parseFloat(tempInitialDebt || '0');
      if (isNaN(debtVal) || debtVal < 0) {
        showAlert('Formulir Tidak Valid', 'Saldo awal hutang harus bernilai positif atau 0.');
        return;
      }
      if (debtVal > val) {
        showAlert('Formulir Tidak Valid', 'Saldo awal hutang tidak boleh melebihi limit maksimal.');
        return;
      }
      onUpdateCreditAccountDetails(id, {
        startingBalance: val,
        initialDebt: debtVal,
        openingDate: tempOpeningDate || undefined,
        name: tempName.trim(),
      });
    } else {
      onUpdateAccountBalance(id, val, tempName.trim());
    }
    if (onUpdateAccountIcon) {
      onUpdateAccountIcon(id, tempIconKey);
    }
    if (onUpdateAccountNumber) {
      onUpdateAccountNumber(id, tempAccountNumber.trim() || undefined);
    }
    setEditingId(null);
    showAlert('Perubahan Disimpan', 'Detail akun berhasil diperbarui.');
  };

  const initiatePayment = (card: Account) => {
    setPayingId(card.id);
    setPaymentAmount(getAccountCreditBill(card).toString());
    setPaymentDescription(`Pembayaran Tagihan ${card.name}`);
    
    // Pre-select first available liquid account
    const availableSource = liquidAccounts.find(a => a.currentBalance > 0);
    if (availableSource) {
      setSourceAccountId(availableSource.id);
    } else {
      setSourceAccountId('');
    }
  };

  const handlePayBillSubmit = (e: React.FormEvent, card: Account) => {
    e.preventDefault();
    
    const rawVal = parseFloat(paymentAmount);
    const amountVal = Number.isFinite(rawVal) ? Math.abs(rawVal) : 0;
    if (isNaN(rawVal) || amountVal <= 0) {
      showAlert('Formulir Tidak Valid', 'Jumlah pembayaran harus bernilai positif.');
      return;
    }

    if (!sourceAccountId) {
      showAlert('Formulir Tidak Valid', 'Pilih rekening sumber pembayaran.');
      return;
    }

    const sourceAcc = accounts.find(a => a.id === sourceAccountId);
    if (!sourceAcc) return;

    if (sourceAcc.currentBalance < amountVal) {
      showAlert('Saldo Kurang', `Saldo rekening ${sourceAcc.name} (${formatterIDR.format(sourceAcc.currentBalance)}) tidak mencukupi untuk pembayaran sebesar ${formatterIDR.format(amountVal)}.`);
      return;
    }

    const executeCardPayment = () => {
      if (onAddTransaction) {
        const cardCoa = getAccountCoaMapping(card);
        const srcCoa = getAccountCoaMapping(sourceAcc);
        const ok = onAddTransaction({
          date: toLocalYYYYMMDD(),
          accountId: sourceAccountId,
          type: 'expense',
          category: 'Cicilan / Pelunasan Utang',
          description: paymentDescription || `Pembayaran Tagihan ${card.name}`,
          amount: amountVal,
          linkedDebtId: `acc-debt-${card.id}`,
          linkedDebtAction: 'pay',
          coaDebitCode: cardCoa.code,
          coaCreditCode: srcCoa.code,
        });
        if (ok === false) return;
      } else if (onTransferFunds) {
        onTransferFunds(amountVal, sourceAccountId, card.id, paymentDescription);
        showAlert('Pembayaran Berhasil', `Pembayaran tagihan "${card.name}" sebesar ${formatterIDR.format(amountVal)} berhasil dicatat.`);
      }
      setPayingId(null);
      setPaymentAmount('');
      setSourceAccountId('');
    };

    const usedLimitVal = getAccountCreditBill(card);
    if (amountVal > usedLimitVal) {
      if (onAddTransaction) {
        showAlert(
          'Nominal Melebihi Sisa Tagihan',
          `Jumlah pembayaran (${formatterIDR.format(amountVal)}) melebihi total tagihan "${card.name}" (${formatterIDR.format(usedLimitVal)}).`
        );
        return;
      }
      showConfirm(
        'Konfirmasi Pembayaran Lebih',
        `Jumlah pembayaran (${formatterIDR.format(amountVal)}) melebihi total tagihan Anda (${formatterIDR.format(usedLimitVal)}). Lanjutkan pembayaran?`,
        executeCardPayment
      );
      return;
    }

    executeCardPayment();
  };

  return (
    <div className="space-y-6">
      {/* 1. Summary Stats Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Total Liquid (Aset Lancar) */}
        <div className="group bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center space-x-4 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-sm hover:border-blue-300/90 motion-reduce:transition-none motion-reduce:transform-none">
          <div className="p-3 bg-blue-50 text-blue-600 rounded-lg shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-110 group-hover:-rotate-3 group-hover:bg-blue-100/80 motion-reduce:transition-none motion-reduce:transform-none">
            <Wallet className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-600 font-bold">Total Kas &amp; Bank (Aset Likuid)</p>
            <h3 className="text-lg font-black tabular-nums text-slate-800 mt-1 truncate">{formatterIDR.format(totalLiquidBalance)}</h3>
          </div>
        </div>

        <div className={`group bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center space-x-4 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-sm motion-reduce:transition-none motion-reduce:transform-none ${totalCreditBill > 0 ? 'hover:border-rose-300/90' : 'hover:border-slate-300'}`}>
          <div className={`p-3 rounded-lg shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none motion-reduce:transform-none ${totalCreditBill > 0 ? 'bg-rose-50 text-rose-700' : 'bg-slate-50 text-slate-500'}`}>
            <AlertCircle className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-600 font-bold">Total Tagihan (Kredit &amp; PayLater)</p>
            <h3 className={`text-lg font-black tabular-nums mt-1 truncate ${totalCreditBill > 0 ? 'text-rose-700' : 'text-slate-800'}`}>
              {formatterIDR.format(totalCreditBill)}
            </h3>
          </div>
        </div>

        <div className="group bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center space-x-4 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-sm hover:border-blue-300/90 motion-reduce:transition-none motion-reduce:transform-none">
          <div className="p-3 bg-blue-50 text-blue-700 rounded-lg shrink-0">
            <CreditCard className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-600 font-bold">Total Limit Tersedia</p>
            <h3 className="text-lg font-black tabular-nums text-slate-800 mt-1 truncate">{formatterIDR.format(totalAvailableCreditLimit)}</h3>
          </div>
        </div>

        <div className="group bg-white p-5 rounded-xl border border-slate-200 shadow-xs flex items-center space-x-4 transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] hover:-translate-y-0.5 hover:shadow-sm hover:border-emerald-300/90 motion-reduce:transition-none motion-reduce:transform-none">
          <div className="p-3 bg-emerald-50 text-emerald-700 rounded-lg shrink-0">
            <Banknote className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs text-slate-600 font-bold">Uang Tunai (Kas Fisik)</p>
            <h3 className="text-lg font-black tabular-nums text-slate-800 mt-1 truncate">{formatterIDR.format(cashBalance)}</h3>
          </div>
        </div>
      </div>

      {onUpdateFxRates && (
        <ValasRateBar
          fxRates={fxRates}
          onUpdateFxRates={onUpdateFxRates}
          foreignWalletCount={accounts.filter((a) => a.currency && a.currency !== 'IDR').length}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        <div className="lg:col-span-2 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-slate-800 text-sm uppercase flex items-center gap-2">
                <span>Daftar Rekening, Kredit &amp; PayLater</span>
              </h3>
              <p className="text-xs text-slate-600 mt-0.5">Kelola rekening bank, dompet digital, tunai, kartu kredit, serta limit PayLater Anda.</p>
            </div>
            <div className="flex items-center gap-2">
              {uiMode === 'advanced' && (
                <button
                  type="button"
                  onClick={handleManualCoaSync}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-extrabold text-xs rounded-xl border border-blue-200 transition cursor-pointer shadow-xs"
                  title="Singkronkan manual data Master Akun Rekening dengan Master COA jika terjadi ketidaksesuaian nama/kode"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-blue-600" />
                  <span>Sinkron Manual COA</span>
                </button>
              )}
              <span className="text-xs text-slate-600 font-semibold">
                {accounts.length} Akun
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {accounts.map((acc) => {
              // Decide background styling based on type
              let cardBg = 'from-slate-950 to-slate-850 text-white border-slate-800';
              let hoverBorderAccent = 'hover:border-blue-400/50 hover:shadow-blue-950/30';
              let sheenAccent = 'from-blue-400/10 via-white/5 to-transparent';
              let typeLabel = 'Rekening Bank';
              let badgeColor = 'bg-blue-500/25 text-blue-200';
              let icon = <CreditCard className="h-5 w-5 text-blue-400" />;

              if (acc.type === 'cash') {
                cardBg = 'from-emerald-950 to-slate-900 text-white border-emerald-900/50';
                hoverBorderAccent = 'hover:border-emerald-400/50 hover:shadow-emerald-950/30';
                sheenAccent = 'from-emerald-400/12 via-white/5 to-transparent';
                typeLabel = 'Dompet Tunai';
                badgeColor = 'bg-emerald-500/20 text-emerald-300';
                icon = <Banknote className="h-5 w-5 text-emerald-400" />;
              } else if (acc.type === 'e-wallet') {
                cardBg = 'from-slate-900 to-slate-800 text-white border-blue-900/50';
                hoverBorderAccent = 'hover:border-blue-400/55 hover:shadow-slate-950/30';
                sheenAccent = 'from-blue-400/12 via-white/5 to-transparent';
                typeLabel = 'Dompet Digital';
                badgeColor = 'bg-blue-500/20 text-blue-200';
                icon = <Wallet className="h-5 w-5 text-blue-400" />;
              } else if (acc.type === 'credit-card') {
                cardBg = 'from-rose-950 to-slate-950 text-white border-rose-900/40';
                hoverBorderAccent = 'hover:border-rose-400/55 hover:shadow-rose-950/30';
                sheenAccent = 'from-rose-400/12 via-white/5 to-transparent';
                typeLabel = 'Kartu Kredit';
                badgeColor = 'bg-rose-500/25 text-rose-300';
                icon = <CreditCard className="h-5 w-5 text-rose-400" />;
              } else if (acc.type === 'paylater') {
                cardBg = 'from-slate-900 to-slate-950 text-white border-amber-800/40';
                hoverBorderAccent = 'hover:border-amber-400/55 hover:shadow-slate-950/30';
                sheenAccent = 'from-amber-400/12 via-white/5 to-transparent';
                typeLabel = 'PayLater / SPayLater';
                badgeColor = 'bg-amber-500/25 text-amber-200';
                icon = <CreditCard className="h-5 w-5 text-amber-400" />;
              }

              const isCreditOrPaylater = isCreditAccount(acc);
              const accountCreditBill = getAccountCreditBill(acc);
              const overlimitAmount = getCreditOverlimitAmount(acc);
              const effectiveLimit = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance ?? 0);
              const isOverlimit =
                isCreditOrPaylater &&
                (overlimitAmount > 0 ||
                  acc.currentBalance < 0 ||
                  (effectiveLimit > 0 && accountCreditBill > effectiveLimit));
              const displayOverlimitAmount = Math.max(
                overlimitAmount,
                effectiveLimit > 0 ? Math.max(0, accountCreditBill - effectiveLimit) : 0
              );
              const usedLimitPercent = isCreditOrPaylater && effectiveLimit > 0 ? (accountCreditBill / effectiveLimit) * 100 : 0;
              const isSelected = selectedAccountId === acc.id;
              const isCardBusy = editingId === acc.id || payingId === acc.id;
              const isTooltipVisible =
                isOverlimit &&
                (openOverlimitTooltipId === acc.id || hoveredOverlimitTooltipId === acc.id);

              return (
                <div 
                  key={acc.id}
                  id={`account-card-${acc.id}`}
                  onClick={() => setSelectedAccountId(isSelected ? null : acc.id)}
                  className={`group bg-gradient-to-br ${cardBg} p-5 rounded-xl border shadow-xs relative flex flex-col justify-between min-h-[12rem] h-auto transition-all duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] motion-reduce:transition-none motion-reduce:transform-none ${
                    isCardBusy ? '' : 'hover:-translate-y-0.5 hover:shadow-md active:translate-y-0 cursor-pointer'
                  } ${
                    isTooltipVisible ? 'z-30' : ''
                  } ${
                    isSelected
                      ? 'ring-4 ring-blue-500/70 border-blue-500 shadow-blue-500/15'
                      : isOverlimit
                      ? 'border-rose-500/80 ring-1 ring-rose-500/30 hover:border-rose-400'
                      : hoverBorderAccent
                  }`}
                >
                  {/* Subtle top-edge sheen overlay on hover */}
                  <div
                    aria-hidden="true"
                    className={`pointer-events-none absolute inset-0 rounded-xl bg-gradient-to-b ${sheenAccent} opacity-0 transition-opacity duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                      isCardBusy ? '' : 'group-hover:opacity-100'
                    }`}
                  />

                  {/* Top Line */}
                  <div className="relative z-10 flex justify-between items-start gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`text-xs uppercase font-bold px-2 py-0.5 rounded ${badgeColor}`}>
                          {typeLabel}
                        </span>
                        {uiMode === 'advanced' && (() => {
                          const coaMap = getAccountCoaMapping(acc);
                          return (
                            <span className="text-xs font-mono font-bold px-2 py-0.5 rounded bg-white/10 text-emerald-300 border border-emerald-500/30 flex items-center gap-1" title={`Terikat pada Master COA: ${coaMap.code} - ${coaMap.name}`}>
                              <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                              COA {coaMap.code}
                            </span>
                          );
                        })()}
                        {isSelected && (
                          <span className="text-xs uppercase font-bold px-1.5 py-0.5 rounded bg-blue-600 text-white">
                            Aktif
                          </span>
                        )}
                      </div>
                      {editingId === acc.id ? (
                        <input
                          type="text"
                          value={tempName}
                          onChange={(e) => setTempName(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          className="bg-slate-900 border border-slate-700/60 rounded text-slate-100 px-2 py-1 text-xs font-bold mt-1 focus:outline-none focus:border-blue-500 w-full"
                          placeholder="Nama Akun"
                          required
                        />
                      ) : (
                        <>
                          <h4 className="font-black text-slate-100 text-base tracking-tight leading-tight mt-1 transition-colors duration-200 group-hover:text-white">{acc.name}</h4>
                          {acc.currency && acc.currency !== 'IDR' && (
                            <p className="text-xs font-mono tabular-nums text-blue-200 mt-0.5">
                              Valas {acc.currency}
                              {acc.foreignBalance !== undefined ? ` · ${formatCurrencyAmount(acc.foreignBalance, acc.currency)}` : ''}
                            </p>
                          )}
                        </>
                      )}
                    </div>
                    <div onClick={(e) => editingId === acc.id && e.stopPropagation()} className="shrink-0">
                      {editingId === acc.id ? (
                        <IconPickerButton
                          mode="account"
                          value={tempIconKey}
                          onChange={setTempIconKey}
                          autoContext={{ name: tempName || acc.name, type: acc.type }}
                          compact
                          align="right"
                        />
                      ) : (
                        <div className="transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-105 group-hover:-rotate-2 motion-reduce:transition-none motion-reduce:transform-none">
                          <AccountBrandBadge
                            account={acc}
                            size="lg"
                            className="ring-2 ring-white/15 group-hover:ring-white/35 shadow-md transition-shadow duration-200"
                          />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Mid: Account Details / Credit Card usage indicators */}
                  <div className="my-3 space-y-2">
                    {!isCreditOrPaylater ? (
                      <div>
                        {editingId === acc.id && acc.type === 'bank' ? (
                          <div onClick={(e) => e.stopPropagation()} className="space-y-1">
                            <input
                              type="text"
                              value={tempAccountNumber}
                              onChange={(e) => setTempAccountNumber(e.target.value)}
                              className="bg-slate-900 border border-slate-700/80 rounded text-slate-100 px-2 py-1 text-xs font-mono focus:outline-none focus:border-blue-500 w-full"
                              placeholder="Nomor Rekening (Terenkripsi di DB)"
                            />
                            <p className="text-xs text-slate-400 flex items-center gap-1">
                              <Lock className="h-3 w-3 text-emerald-400 shrink-0" />
                              Terenkripsi AES-256-GCM di database (sinkron lintas perangkat)
                            </p>
                          </div>
                        ) : acc.type === 'bank' || acc.accountNumber ? (
                          <div className="flex items-center gap-1.5">
                            <p className="font-mono text-xs tracking-wider text-slate-300">
                              {acc.accountNumber
                                ? revealedNumberIds[acc.id]
                                  ? acc.accountNumber
                                  : maskSensitiveAccountNumber(acc.accountNumber, acc.type)
                                : '•••• •••• •••• ••••'}
                            </p>
                            {acc.accountNumber && (
                              <>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleRevealAccountNumber(acc.id);
                                  }}
                                  className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer"
                                  title={revealedNumberIds[acc.id] ? 'Sembunyikan nomor rekening' : 'Tampilkan nomor rekening'}
                                  aria-label={revealedNumberIds[acc.id] ? 'Sembunyikan nomor rekening' : 'Tampilkan nomor rekening'}
                                >
                                  {revealedNumberIds[acc.id] ? (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" />
                                  )}
                                </button>
                                <span
                                  className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-300/90 bg-emerald-500/15 border border-emerald-400/25 px-1.5 py-0.5 rounded"
                                  title="Nomor rekening disimpan terenkripsi AES-256-GCM di database server dan sinkron di semua perangkat"
                                >
                                  <Lock className="h-3 w-3" />
                                  Terenkripsi
                                </span>
                              </>
                            )}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-400 italic">Dompet fisik / non-rekening</p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          {editingId === acc.id ? (
                            <div onClick={(e) => e.stopPropagation()} className="flex-1 space-y-1">
                              <input
                                type="text"
                                value={tempAccountNumber}
                                onChange={(e) => setTempAccountNumber(e.target.value)}
                                className="bg-slate-900 border border-slate-700/80 rounded text-rose-200 px-2 py-1 text-xs font-mono focus:outline-none focus:border-blue-500 w-full"
                                placeholder={acc.type === 'paylater' ? 'ID Akun / VA PayLater (Terenkripsi)' : 'Nomor Kartu Kredit (Terenkripsi)'}
                              />
                              <p className="text-xs text-slate-400 flex items-center gap-1">
                                <Lock className="h-3 w-3 text-emerald-400 shrink-0" />
                                Terenkripsi AES-256-GCM di database (sinkron lintas perangkat)
                              </p>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="font-mono text-xs tracking-wider text-rose-300 truncate">
                                {acc.accountNumber
                                  ? revealedNumberIds[acc.id]
                                    ? acc.accountNumber
                                    : maskSensitiveAccountNumber(acc.accountNumber, acc.type)
                                  : acc.type === 'paylater'
                                  ? 'ID PAYLATER: --'
                                  : '•••• •••• •••• ••••'}
                              </p>
                              {acc.accountNumber && (
                                <>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      toggleRevealAccountNumber(acc.id);
                                    }}
                                    className="p-1 rounded-md text-rose-300/80 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
                                    title={revealedNumberIds[acc.id] ? 'Sembunyikan nomor' : 'Tampilkan nomor'}
                                    aria-label={revealedNumberIds[acc.id] ? 'Sembunyikan nomor' : 'Tampilkan nomor'}
                                  >
                                    {revealedNumberIds[acc.id] ? (
                                      <EyeOff className="h-3.5 w-3.5" />
                                    ) : (
                                      <Eye className="h-3.5 w-3.5" />
                                    )}
                                  </button>
                                  <span
                                    className="inline-flex items-center gap-0.5 text-xs font-semibold text-emerald-300/90 bg-emerald-500/15 border border-emerald-400/25 px-1.5 py-0.5 rounded shrink-0"
                                    title="Nomor kartu / ID PayLater disimpan terenkripsi AES-256-GCM di database server dan sinkron di semua perangkat"
                                  >
                                    <Lock className="h-3 w-3" />
                                    Terenkripsi
                                  </span>
                                </>
                              )}
                            </div>
                          )}
                          {isOverlimit && (
                            <div
                              className="relative inline-flex shrink-0"
                              onMouseEnter={() => setHoveredOverlimitTooltipId(acc.id)}
                              onMouseLeave={() =>
                                setHoveredOverlimitTooltipId((prev) => (prev === acc.id ? null : prev))
                              }
                            >
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenOverlimitTooltipId((prev) => (prev === acc.id ? null : acc.id));
                                }}
                                onFocus={() => setHoveredOverlimitTooltipId(acc.id)}
                                onBlur={(e) => {
                                  if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node)) {
                                    setHoveredOverlimitTooltipId((prev) =>
                                      prev === acc.id ? null : prev
                                    );
                                  }
                                }}
                                aria-expanded={isTooltipVisible}
                                aria-label={`Peringatan overlimit ${acc.name}. Klik untuk detail status.`}
                                className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white border border-rose-400/80 text-xs font-extrabold uppercase shadow-xs transition cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
                              >
                                <AlertTriangle className="h-3 w-3 shrink-0" />
                                <span>Overlimit</span>
                              </button>

                              {isTooltipVisible && (
                                <div
                                  role="tooltip"
                                  onClick={(e) => e.stopPropagation()}
                                  className="absolute right-0 top-full mt-2 z-50 w-72 sm:w-80 p-3.5 rounded-xl bg-slate-950 text-slate-100 border border-rose-500/80 shadow-lg text-xs space-y-2.5 animate-fadeIn cursor-default"
                                >
                                  <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-2">
                                    <div className="flex items-center gap-1.5 text-rose-400 font-bold">
                                      <AlertTriangle className="h-4 w-4 shrink-0" />
                                      <span>Peringatan Status Overlimit</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenOverlimitTooltipId(null);
                                        setHoveredOverlimitTooltipId(null);
                                      }}
                                      aria-label="Tutup tooltip overlimit"
                                      className="p-0.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>

                                  <p className="text-xs text-slate-300 leading-relaxed font-normal">
                                    Pemakaian <strong className="text-white">{acc.name}</strong> telah melebihi plafon limit kredit yang tersedia sehingga sisa limit bernilai negatif. Kondisi ini berisiko menimbulkan denda overlimit dan beban bunga tambahan.
                                  </p>

                                  <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2.5 space-y-1 text-xs">
                                    <div className="flex justify-between gap-3">
                                      <span className="text-slate-400">Plafon Limit</span>
                                      <span className="font-mono tabular-nums text-slate-200">
                                        {formatterIDR.format(effectiveLimit)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between gap-3">
                                      <span className="text-slate-400">Terpakai ({usedLimitPercent.toFixed(1)}%)</span>
                                      <span className="font-mono tabular-nums font-bold text-rose-300">
                                        {formatterIDR.format(accountCreditBill)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between gap-3">
                                      <span className="text-slate-400">Selisih Overlimit</span>
                                      <span className="font-mono tabular-nums font-bold text-rose-400">
                                        +{formatterIDR.format(displayOverlimitAmount)}
                                      </span>
                                    </div>
                                    <div className="flex justify-between gap-3 border-t border-slate-800 pt-1">
                                      <span className="text-slate-400">Sisa Limit (Saldo)</span>
                                      <span className="font-mono tabular-nums font-bold text-rose-400">
                                        {formatterIDR.format(acc.currentBalance)}
                                      </span>
                                    </div>
                                  </div>

                                  {onTransferFunds && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setOpenOverlimitTooltipId(null);
                                        setHoveredOverlimitTooltipId(null);
                                        initiatePayment(acc);
                                        setPaymentAmount(displayOverlimitAmount.toString());
                                      }}
                                      className="w-full py-1.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-xs transition cursor-pointer text-center whitespace-nowrap shrink-0"
                                    >
                                      Bayar Selisih Overlimit ({formatterIDR.format(displayOverlimitAmount)})
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                        
                        {/* Custom visual progress bar for used limit */}
                        <div className="space-y-1">
                          <div className="flex justify-between text-xs font-bold text-slate-400">
                            <span>Batas Pemakaian</span>
                            <span className={`font-mono tabular-nums ${isOverlimit || usedLimitPercent >= 90 ? 'text-rose-400' : usedLimitPercent >= 75 ? 'text-amber-400' : 'text-slate-300'}`}>
                              {usedLimitPercent.toFixed(0)}% Terpakai{isOverlimit ? ' · Overlimit' : ''}
                            </span>
                          </div>
                          <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                            <div 
                              className={`h-full rounded-full transition-all duration-500 ${
                                isOverlimit || usedLimitPercent >= 90 ? 'bg-rose-500' : usedLimitPercent >= 75 ? 'bg-amber-500' : 'bg-emerald-500'
                              }`}
                              style={{ width: `${Math.min(usedLimitPercent, 100)}%` }}
                            />
                          </div>
                        </div>

                        {isOverlimit && (
                          <p className="text-xs font-semibold text-rose-300 font-mono tabular-nums">
                            Melebihi batas limit sebesar {formatterIDR.format(displayOverlimitAmount)}
                          </p>
                        )}

                        {/* Credit stats list */}
                        <div className="grid grid-cols-3 gap-2 text-xs pt-1 font-semibold text-slate-400">
                          <div>
                            <span className="block text-xs text-slate-400">Sisa Limit</span>
                            <span className={`font-mono tabular-nums text-xs ${isOverlimit ? 'text-rose-400 font-bold' : 'text-slate-200'}`}>
                              {formatterIDR.format(acc.currentBalance)}
                            </span>
                          </div>
                          <div className="text-center">
                            <span className="block text-xs text-slate-400 font-bold">Hutang Terpakai</span>
                            <span className="text-rose-300 font-mono tabular-nums text-xs block">{formatterIDR.format(accountCreditBill)}</span>
                          </div>
                          <div className="text-right">
                            <span className="block text-xs text-slate-400 font-bold">Jatuh Tempo</span>
                            <span className="text-amber-300 font-mono tabular-nums text-xs block">{acc.dueDay ? `Tgl ${acc.dueDay}` : '-'}</span>
                          </div>
                        </div>

                        {/* Identitas Pembukuan & Rekonsiliasi Akun Kredit */}
                        {(() => {
                          const recon = reconcileCreditAccountBalances(acc, journalLines, transactions);
                          const isSyncedWithLedger = Math.abs(recon.usedLimit - recon.ledgerLiability) < 1;
                          const hasSharedCoaControl = Math.abs(recon.coaControlLiability - recon.ledgerLiability) >= 1;
                          return (
                            <div className="mt-2 pt-2 border-t border-slate-800/80 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-slate-400 flex items-center gap-1">
                                  <Calendar className="h-3 w-3 text-slate-400" />
                                  Awal Buku: {acc.openingDate || 'Belum diset'}
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded text-xs font-bold ${
                                    isSyncedWithLedger
                                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                                      : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                                  }`}
                                  title={
                                    hasSharedCoaControl
                                      ? `Sub-ledger kartu: ${formatterIDR.format(recon.ledgerLiability)} · Total COA gabungan: ${formatterIDR.format(recon.coaControlLiability)}`
                                      : 'Perbandingan usedLimit akun terhadap saldo kewajiban sub-ledger kartu pada Buku Besar COA'
                                  }
                                >
                                  {isSyncedWithLedger ? 'COA Selaras ✓' : 'Cek COA'}
                                </span>
                              </div>
                              <details
                                onClick={(e) => e.stopPropagation()}
                                className="text-xs text-slate-300"
                              >
                                <summary className="cursor-pointer hover:text-white font-semibold select-none">
                                  Detail Buku Besar COA
                                </summary>
                                <div className="mt-1.5 space-y-1.5">
                                  <div className="grid grid-cols-3 gap-1.5 bg-slate-950/60 border border-slate-800/70 rounded-lg p-1.5 text-xs">
                                    <div>
                                      <span className="text-slate-400 block">Hutang Awal</span>
                                      <span className="font-mono font-bold text-slate-300">{formatterIDR.format(recon.initialDebt)}</span>
                                    </div>
                                    <div className="text-center">
                                      <span className="text-slate-400 block">Tagihan</span>
                                      <span className="font-mono font-bold text-rose-300">{formatterIDR.format(recon.usedLimit)}</span>
                                    </div>
                                    <div className="text-right">
                                      <span className="text-slate-400 block">Buku Besar</span>
                                      <span className="font-mono font-bold text-blue-300">{formatterIDR.format(recon.ledgerLiability)}</span>
                                    </div>
                                  </div>
                                  {hasSharedCoaControl && (
                                    <p className="text-xs font-mono text-slate-400">
                                      Total Kontrol COA {acc.coaCode || getAccountCoaMapping(acc).code}: {formatterIDR.format(recon.coaControlLiability)}
                                    </p>
                                  )}
                                  {acc.openingBalanceEntryId && (
                                    <p className="text-xs font-mono text-slate-400 truncate">
                                      ID Jurnal Awal: {acc.openingBalanceEntryId}
                                    </p>
                                  )}
                                </div>
                              </details>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>

                  {/* Inline Repayment Repay Section */}
                  {payingId === acc.id && isCreditOrPaylater && (
                    <form 
                      onSubmit={(e) => handlePayBillSubmit(e, acc)}
                      onClick={(e) => e.stopPropagation()}
                      className="bg-slate-900 border border-rose-950/50 p-3.5 rounded-xl space-y-3 mt-2 text-slate-200 text-xs"
                    >
                      <div className="flex justify-between items-center pb-1.5 border-b border-slate-800">
                        <span className="font-bold text-rose-300 flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                          Proses Pelunasan Tagihan
                        </span>
                        <button 
                          type="button" 
                          onClick={(e) => { e.stopPropagation(); setPayingId(null); }}
                          className="p-1 hover:bg-slate-800 rounded text-slate-400 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-slate-400 mb-1">Sumber Pembayaran</label>
                        <select
                          value={sourceAccountId}
                          onChange={(e) => setSourceAccountId(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          className="w-full bg-slate-950 border border-slate-850 rounded px-2 py-1 text-xs text-slate-200"
                          required
                        >
                          <option value="">-- Pilih Rekening Sumber --</option>
                          {liquidAccounts.map(la => (
                            <option key={la.id} value={la.id}>
                              {la.name} ({formatterIDR.format(la.currentBalance)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-xs font-bold text-slate-400 mb-1">Jumlah Bayar</label>
                          <FormattedNumberInput
                            value={paymentAmount}
                            onChange={(val) => setPaymentAmount(val)}
                            onClick={(e) => e.stopPropagation()}
                            className="w-full bg-slate-950 border border-slate-850 rounded px-2 py-1 text-xs text-slate-200 font-mono font-bold"
                            placeholder="0"
                            required
                          />
                        </div>
                        <div className="flex items-end justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setPaymentAmount(accountCreditBill.toString()); }}
                            className="bg-slate-800 hover:bg-slate-700 text-slate-300 px-2 py-1 rounded text-xs font-semibold h-7"
                          >
                            Lunas
                          </button>
                          <button
                            type="submit"
                            className="bg-rose-600 hover:bg-rose-500 text-white px-3 py-1 rounded text-xs font-bold h-7 cursor-pointer flex items-center gap-1"
                          >
                            <Check className="h-3 w-3" /> Bayar
                          </button>
                        </div>
                      </div>

                      {(() => {
                        const payVal = Math.abs(parseFloat(paymentAmount) || 0);
                        const sourceAcc = liquidAccounts.find((la) => la.id === sourceAccountId);
                        if (!sourceAcc || payVal <= 0) return null;
                        const sourceDelta = getTransactionAccountDelta({ type: 'expense', amount: payVal });
                        const projectedSource = applyAccountBalanceChange(sourceAcc, sourceDelta);
                        const projectedCard = applyCreditBillPayment(acc, payVal, 'pay');
                        const currentBill = getAccountCreditBill(acc);
                        const projectedBill = getAccountCreditBill(projectedCard);

                        return (
                          <div className="bg-slate-950/90 border border-slate-800 rounded-lg p-2 space-y-1 text-xs">
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400">Saldo {sourceAcc.name}:</span>
                              <span className={`font-mono tabular-nums font-bold ${projectedSource.currentBalance < 0 ? 'text-rose-400' : 'text-slate-200'}`}>
                                {formatterIDR.format(sourceAcc.currentBalance)} &rarr; {formatterIDR.format(projectedSource.currentBalance)}
                              </span>
                            </div>
                            <div className="flex justify-between gap-2">
                              <span className="text-slate-400">Sisa Tagihan:</span>
                              <span className="font-mono tabular-nums font-bold text-emerald-400">
                                {formatterIDR.format(currentBill)} &rarr; {formatterIDR.format(projectedBill)}
                              </span>
                            </div>
                          </div>
                        );
                      })()}
                    </form>
                  )}

                  {/* Bottom line: Balances & Actions */}
                  {payingId !== acc.id && (
                    <div className="flex justify-between items-end border-t border-slate-850/80 pt-3 mt-2">
                      {!isCreditOrPaylater ? (
                        <div>
                          <p className="text-xs text-slate-400 font-bold">Saldo Saat Ini</p>
                          <p className="font-mono font-bold text-slate-100 text-base leading-tight mt-0.5">
                            {formatterIDR.format(acc.currentBalance)}
                          </p>
                        </div>
                      ) : (
                        <div>
                          <p className="text-xs text-slate-400 font-bold">Total Limit {acc.type === 'paylater' ? 'PayLater' : 'Kartu'}</p>
                          <p className="font-mono font-bold text-rose-300 text-base leading-tight mt-0.5">
                            {formatterIDR.format(acc.creditLimit || 0)}
                          </p>
                        </div>
                      )}

                      <div className="flex items-center gap-1 shrink-0">
                        {isCreditOrPaylater && onTransferFunds && (
                          <button
                            onClick={(e) => { e.stopPropagation(); initiatePayment(acc); }}
                            disabled={accountCreditBill <= 0}
                            className={`text-xs font-bold py-1 px-2.5 rounded-lg transition-all duration-150 shrink-0 ${
                              accountCreditBill > 0
                                ? 'bg-rose-600 hover:bg-rose-500 hover:-translate-y-0.5 active:translate-y-0 text-white shadow-xs cursor-pointer'
                                : 'bg-slate-800 text-slate-400 cursor-not-allowed'
                            }`}
                            title="Bayar tagihan ini untuk memulihkan limit"
                          >
                            Bayar Tagihan
                          </button>
                        )}

                        {editingId === acc.id ? (
                          <div 
                            className="flex flex-wrap items-center gap-1.5 bg-slate-900 p-1.5 rounded-lg border border-slate-800"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <span className="text-xs font-bold text-slate-400 px-1 shrink-0">
                              {isCreditOrPaylater ? 'Limit:' : 'Saldo:'}
                            </span>
                            <FormattedNumberInput
                              value={tempBalance}
                              onChange={(val) => setTempBalance(val)}
                              onClick={(e) => e.stopPropagation()}
                              className="bg-slate-950 border border-slate-850 rounded text-slate-100 px-2 py-1 text-xs font-mono w-28 focus:outline-none focus:border-blue-500 font-bold"
                              placeholder="Saldo"
                            />
                            {isCreditOrPaylater && (
                              <>
                                <span className="text-xs font-bold text-slate-400 px-1 shrink-0">
                                  Hutang Awal:
                                </span>
                                <FormattedNumberInput
                                  value={tempInitialDebt}
                                  onChange={(val) => setTempInitialDebt(val)}
                                  onClick={(e) => e.stopPropagation()}
                                  className="bg-slate-950 border border-slate-850 rounded text-slate-100 px-2 py-1 text-xs font-mono w-24 focus:outline-none focus:border-blue-500 font-bold"
                                  placeholder="0"
                                />
                                <span className="text-xs font-bold text-slate-400 px-1 shrink-0">
                                  Tgl Awal:
                                </span>
                                <input
                                  type="date"
                                  value={tempOpeningDate}
                                  onChange={(e) => setTempOpeningDate(e.target.value)}
                                  onClick={(e) => e.stopPropagation()}
                                  className="bg-slate-950 border border-slate-850 rounded text-slate-100 px-2 py-1 text-xs font-mono focus:outline-none focus:border-blue-500"
                                />
                              </>
                            )}
                            <button
                              onClick={(e) => { e.stopPropagation(); saveEditing(acc.id); }}
                              className="bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold px-2 py-1.5 rounded cursor-pointer transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 shrink-0"
                            >
                              Simpan
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); setEditingId(null); }}
                              className="bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold px-2 py-1.5 rounded cursor-pointer transition-colors duration-150 shrink-0"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={(e) => { e.stopPropagation(); startEditing(acc); }}
                            className="text-xs bg-white/5 hover:bg-white/15 text-slate-300 hover:text-white font-bold py-1 px-2.5 rounded-lg transition-all duration-150 hover:-translate-y-0.5 active:translate-y-0 cursor-pointer shrink-0"
                            title={isCreditOrPaylater ? "Ubah nama & limit" : "Ubah nama & saldo awal"}
                          >
                            Edit Akun
                          </button>
                        )}

                        {accounts.length > 1 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              showConfirm(
                                'Hapus Master Akun',
                                `Apakah Anda yakin ingin menghapus akun "${acc.name}"? Seluruh riwayat transaksi yang berkaitan dengan akun ini juga akan dihapus permanen.`,
                                () => {
                                  onDeleteAccount(acc.id);
                                }
                              );
                            }}
                            className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-white/5 rounded-lg transition cursor-pointer"
                            title="Hapus Akun"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Selected Account Transactions Panel */}
          {selectedAccount ? (
            <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4 animate-slide-in mt-6">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <AccountBrandBadge account={selectedAccount} size="md" />
                  <div>
                    <h3 className="font-bold text-slate-800 text-sm uppercase">
                      {uiMode === 'personal' ? 'Riwayat Mutasi' : 'Histori Jurnal'}: {selectedAccount.name}
                    </h3>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Menampilkan {filteredTxs.length} transaksi untuk akun ini.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedAccountId(null)}
                  className="p-1.5 max-sm:min-h-[44px] hover:bg-slate-100 rounded-lg text-slate-600 hover:text-slate-900 transition flex items-center gap-1 text-xs font-bold cursor-pointer"
                  title={uiMode === 'personal' ? 'Tutup Riwayat' : 'Tutup Jurnal'}
                >
                  <X className="h-4 w-4" /> Tutup
                </button>
              </div>

              <div className="grid grid-cols-2 gap-4 bg-slate-50 p-3 rounded-lg border border-slate-100">
                <div className="space-y-0.5">
                  <span className="text-xs text-slate-600 font-bold block">Total Pendapatan (Masuk)</span>
                  <span className="font-mono text-xs font-bold text-emerald-700 block">{formatterIDR.format(selectedAccountIncome)}</span>
                </div>
                <div className="space-y-0.5">
                  <span className="text-xs text-slate-600 font-bold block">Total Pengeluaran (Keluar)</span>
                  <span className="font-mono text-xs font-bold text-rose-700 block">{formatterIDR.format(selectedAccountExpense)}</span>
                </div>
              </div>

              <div className="overflow-x-auto max-h-96 overflow-y-auto border border-slate-100 rounded-lg">
                {filteredTxs.length === 0 ? (
                  <div className="text-center py-8 text-slate-500 text-xs font-semibold">
                    Belum ada transaksi tercatat untuk akun ini.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs text-slate-600">
                    <thead className="bg-slate-50 text-slate-600 uppercase font-semibold text-xs border-b border-slate-100 sticky top-0">
                      <tr>
                        <th className="py-2.5 px-3">Tanggal</th>
                        <th className="py-2.5 px-3">Kategori</th>
                        <th className="py-2.5 px-3">Deskripsi</th>
                        <th className="py-2.5 px-3 text-right">Jumlah</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredTxs.map((tx) => (
                        <tr key={tx.id} className="hover:bg-slate-50/80 transition">
                          <td className="py-2.5 px-3 font-mono text-slate-500 whitespace-nowrap">
                            {tx.date}
                          </td>
                          <td className="py-2.5 px-3">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 text-xs">
                              <CategoryIconBadge
                                categoryName={tx.category}
                                transactionType={tx.type}
                                size="xs"
                              />
                              <span className="truncate max-w-[140px]">{tx.category}</span>
                            </span>
                          </td>
                          <td className="py-2.5 px-3 text-slate-800 font-medium max-w-[120px] truncate" title={tx.description}>
                            {tx.description}
                          </td>
                          <td className={`py-2.5 px-3 font-mono font-bold text-right text-xs whitespace-nowrap ${
                            tx.type === 'income' ? 'text-emerald-700' : 'text-rose-700'
                          }`}>
                            {tx.type === 'income' ? '+' : '-'}{formatterIDR.format(tx.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-slate-50 border border-slate-200 border-dashed p-4 rounded-xl text-center text-xs text-slate-600 font-semibold flex items-center justify-center gap-2 mt-6">
              <Info className="h-4 w-4 text-blue-600 shrink-0" />
              Tips: Klik pada salah satu kartu rekening di atas untuk memfilter dan melihat histori transaksinya secara langsung.
            </div>
          )}
        </div>

        {/* Right: Add Account Form */}
        <div>
          <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
            <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
              <Plus className="h-5 w-5 text-blue-600" />
              <h3 className="font-bold text-slate-800 text-sm uppercase">Tambah Akun Baru</h3>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">Nama Akun / Rekening</label>
                <input
                  type="text"
                  placeholder={
                    type === 'credit-card' ? 'e.g. Visa Platinum Mandiri, CC BCA' : 
                    type === 'paylater' ? 'e.g. SPayLater, GoPay Later' :
                    'e.g. Bank Mandiri, Dompet Utama'
                  }
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-medium placeholder-slate-400"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">Tipe Akun</label>
                <select
                  value={type}
                  onChange={(e) => setType(e.target.value as AccountType)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-medium"
                >
                  <option value="bank">Bank (M-Banking / Kartu Debit)</option>
                  <option value="cash">Uang Tunai (Cash / Dompet Fisik)</option>
                  <option value="e-wallet">E-Wallet (OVO, GoPay, ShopeePay)</option>
                  <option value="credit-card">Kartu Kredit (Limit Pemakaian)</option>
                  <option value="paylater">PayLater (SPayLater, GoPay Later, dll)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  Ikon Merek / Rekening
                </label>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="account"
                    value={selectedIconKey}
                    onChange={setSelectedIconKey}
                    autoContext={{ name, type }}
                  />
                  <span className="text-xs text-slate-500 leading-snug text-right">
                    Otomatis mengikuti nama bank/e-wallet atau pilih manual
                  </span>
                </div>
              </div>

              {(type === 'bank' || type === 'credit-card' || type === 'paylater') && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5">
                    {type === 'credit-card' ? 'Nomor Kartu Kredit (Opsional)' : type === 'paylater' ? 'ID Akun / Virtual Account (Opsional)' : 'Nomor Rekening'}
                  </label>
                  <input
                    type="text"
                    placeholder={
                      type === 'credit-card' ? 'e.g. 4512-••••-••••-8812' : 
                      type === 'paylater' ? 'e.g. SPAYLATER-9201' : 
                      'e.g. 1240-0092-2391'
                    }
                    value={accountNumber}
                    onChange={(e) => setAccountNumber(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-mono"
                  />
                  <p className="text-xs text-emerald-700 mt-1 flex items-center gap-1 font-medium">
                    <Lock className="h-3 w-3 shrink-0" />
                    Disimpan terenkripsi AES-256-GCM di database server agar aman dan selalu sinkron lintas perangkat.
                  </p>
                </div>
              )}

              {!isSelectedCreditOrPaylater && (
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1.5">
                    Mata Uang Dompet / Valas
                  </label>
                  <select
                    value={newAccountCurrency}
                    onChange={(e) => setNewAccountCurrency(e.target.value as CurrencyCode)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {SUPPORTED_CURRENCIES.map((cur) => (
                      <option key={cur.code} value={cur.code}>
                        {cur.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-600 mb-1.5">
                  {isSelectedCreditOrPaylater
                    ? 'Limit Kredit / PayLater Maksimal'
                    : newAccountCurrency === 'IDR'
                      ? 'Saldo Awal (IDR)'
                      : `Saldo Awal (${newAccountCurrency})`}
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-500 font-mono">
                    {isSelectedCreditOrPaylater || newAccountCurrency === 'IDR' ? 'Rp' : newAccountCurrency}
                  </span>
                  <FormattedNumberInput
                    placeholder="0"
                    value={startingBalance}
                    onChange={(val) => setStartingBalance(val)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-11 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-mono font-semibold"
                    required
                  />
                </div>
                {!isSelectedCreditOrPaylater && newAccountCurrency !== 'IDR' && Number(startingBalance) > 0 && (
                  <p className="text-xs text-blue-700 mt-1 font-mono tabular-nums font-medium">
                    Setara {formatterIDR.format(convertToIdr(Number(startingBalance), newAccountCurrency, fxRates))} (kurs {formatterIDR.format(getFxRateToIdr(newAccountCurrency, fxRates))})
                  </p>
                )}
                <p className="text-xs text-slate-500 mt-1">
                  {isSelectedCreditOrPaylater 
                    ? 'Total limit maksimal & saldo awal tersimpan di database server agar pembukuan tetap sinkron.' 
                    : 'Saldo awal ini disimpan di database server sebagai patokan pembukuan lintas sesi.'}
                </p>
              </div>

              {isSelectedCreditOrPaylater && (
                <>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                      <AlertCircle className="h-3 w-3 text-amber-700" />
                      Saldo Awal Hutang (Pemakaian Berjalan)
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-500">Rp</span>
                      <FormattedNumberInput
                        placeholder="0"
                        value={initialDebt}
                        onChange={(val) => setInitialDebt(val)}
                        className="w-full bg-amber-50/50 border border-amber-200 rounded-lg pl-9 pr-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-amber-400 text-slate-700 font-mono font-semibold"
                      />
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Masukkan jumlah hutang pemakaian berjalan Anda saat ini jika Anda sudah memakai limit ini sebelum pencatatan dimulai.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-600 mb-1.5">
                      Tanggal Awal Pembukuan Kredit
                    </label>
                    <input
                      type="date"
                      value={openingDate}
                      onChange={(e) => setOpeningDate(e.target.value)}
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-mono"
                    />
                    <p className="text-xs text-slate-500 mt-1">
                      Identitas saldo awal dibuat tetap agar saldo awal utang dan pemakaian limit dapat diaudit terpisah.
                    </p>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                      <AlertCircle className="h-3 w-3 text-blue-600" />
                      Tanggal Jatuh Tempo Bulanan (1-31)
                    </label>
                    <input
                      type="number"
                      placeholder="e.g. 15"
                      value={dueDayInput}
                      onChange={(e) => {
                        const val = parseInt(e.target.value);
                        if (!isNaN(val) && val >= 1 && val <= 31) {
                          setDueDayInput(e.target.value);
                        } else if (e.target.value === '') {
                          setDueDayInput('');
                        }
                      }}
                      min="1"
                      max="31"
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-mono font-semibold"
                    />
                    <p className="text-xs text-slate-500 mt-1">
                      Tanggal jatuh tempo tagihan kartu kredit atau PayLater bulanan Anda.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                        <Percent className="h-3 w-3 text-blue-600" />
                        Bunga Setahun (APR %)
                      </label>
                      <input
                        type="number"
                        placeholder="e.g. 21"
                        step="0.1"
                        value={interestRateInput}
                        onChange={(e) => setInterestRateInput(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-semibold"
                      />
                      <p className="text-xs text-slate-500 mt-0.5">Suku bunga tahunan (default: CC 21%, PayLater 24%).</p>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-slate-700 mb-1.5 flex items-center gap-1">
                        <DollarSign className="h-3 w-3 text-emerald-700" />
                        Cicilan Min Bulanan (Rp)
                      </label>
                      <FormattedNumberInput
                        placeholder="e.g. 100.000"
                        value={minPaymentInput}
                        onChange={(val) => setMinPaymentInput(val)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-700 font-mono font-semibold"
                      />
                      <p className="text-xs text-slate-500 mt-0.5">Pembayaran minimum bulanan wajib (default: 10% tagihan).</p>
                    </div>
                  </div>
                </>
              )}

              <button
                type="submit"
                className="w-full bg-blue-600 hover:bg-blue-700 text-white font-bold py-2.5 max-sm:min-h-[44px] px-4 rounded-lg text-xs transition cursor-pointer flex items-center justify-center gap-2"
              >
                <Plus className="h-4 w-4" /> Simpan Akun Baru
              </button>
            </form>

            <div className="bg-slate-50 p-3 rounded-lg border border-slate-100 flex items-start gap-2.5">
              <Info className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
              <p className="text-xs text-slate-600 leading-normal">
                Akun yang ditambahkan akan otomatis terdaftar sebagai opsi pengirim/penerima dana saat Anda mencatat transaksi baru atau mutasi dana.
              </p>
            </div>
          </div>
        </div>

      </div>

      {confirmModal && confirmModal.isOpen && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/60 transition-opacity" onClick={() => setConfirmModal(null)} />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-sm w-full overflow-hidden relative z-10 p-6 space-y-4 animate-slide-in">
            <div className="flex items-center gap-3 text-rose-700">
              <div className="p-2 bg-rose-50 rounded-lg">
                <AlertCircle className="h-5 w-5 text-rose-700" />
              </div>
              <h4 className="font-black text-slate-800 text-xs uppercase">{confirmModal.title}</h4>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed font-semibold">
              {confirmModal.message}
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-3.5 py-2 max-sm:min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-bold transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmModal.onConfirm();
                  setConfirmModal(null);
                }}
                className="px-3.5 py-2 max-sm:min-h-[44px] bg-rose-600 hover:bg-rose-700 text-white rounded-lg text-xs font-bold transition cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {alertModal && alertModal.isOpen && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-slate-900/60 transition-opacity" onClick={() => setAlertModal(null)} />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-sm w-full overflow-hidden relative z-10 p-6 space-y-4 animate-slide-in">
            <div className="flex items-center gap-3 text-blue-600">
              <div className="p-2 bg-blue-50 rounded-lg">
                <Info className="h-5 w-5 text-blue-600" />
              </div>
              <h4 className="font-black text-slate-800 text-xs uppercase">{alertModal.title}</h4>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed font-semibold">
              {alertModal.message}
            </p>
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAlertModal(null)}
                className="px-4 py-2 max-sm:min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold transition cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}

      {syncReportModal && syncReportModal.isOpen && syncReportModal.report && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 animate-fadeIn">
          <div className="fixed inset-0 bg-slate-950/60 transition-opacity" onClick={() => setSyncReportModal({ isOpen: false, report: null })} />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-lg w-full overflow-hidden relative z-10 p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="h-6 w-6" />
                <h3 className="font-extrabold text-slate-800 text-sm uppercase">
                  Hasil Sinkronisasi Manual Akun &amp; COA
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSyncReportModal({ isOpen: false, report: null })}
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-2 max-sm:min-h-[44px] max-sm:min-w-[44px] rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              {syncReportModal.report.summaryMessage}
            </p>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 max-h-60 overflow-y-auto">
              <div className="text-xs font-bold text-slate-600 uppercase flex justify-between border-b border-slate-200 pb-1.5">
                <span>Akun Rekening</span>
                <span>Terkoneksi Master COA</span>
              </div>
              {syncReportModal.report.items.map((item) => (
                <div key={item.accountId} className="flex items-center justify-between text-xs py-1 border-b border-slate-100 last:border-none">
                  <div>
                    <p className="font-bold text-slate-800">{item.accountName}</p>
                    <p className="text-xs text-slate-500 font-mono uppercase">{item.type}</p>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-bold text-blue-700 bg-blue-50 px-2 py-0.5 rounded text-xs">
                      COA {item.coaCode}
                    </span>
                    <p className="text-xs font-semibold text-slate-600 mt-0.5">{item.coaName}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSyncReportModal({ isOpen: false, report: null })}
                className="px-5 py-2 max-sm:min-h-[44px] bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Tutup &amp; Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
