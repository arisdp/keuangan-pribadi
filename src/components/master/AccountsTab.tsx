import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Banknote,
  Calendar,
  Check,
  CreditCard,
  Edit2,
  Eye,
  EyeOff,
  Info,
  Lock,
  Plus,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import type { Account, AccountType, AppUiMode, CurrencyCode, JournalLine, Transaction } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { ValasRateBar } from '../investments/ValasRateBar';
import {
  formatCurrencyAmount,
  SUPPORTED_CURRENCIES,
} from '../../utils/currencyFxEngine';
import { AccountBrandBadge, CategoryIconBadge, IconPickerButton } from '../ui/FinanceIcons';
import { maskSensitiveAccountNumber } from '../../utils/localAccountNumberVault';
import { useOptionalWorkspaceActions } from '../../context/WorkspaceContext';
import { AccountFormModal } from './AccountFormModal';
import {
  applyAccountBalanceChange,
  applyCreditBillPayment,
  calculateAccountGLBalance,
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
  onAddTransaction?: (
    tx: Omit<Transaction, 'id'> & {
      linkedDebtId?: string;
      linkedDebtAction?: 'pay' | 'create';
    }
  ) => boolean | void;
  fxRates?: Record<string, number>;
  onUpdateFxRates?: (nextRates: Record<string, number>, revalueWallets?: boolean) => void;
  initialFocusAccountId?: string | null;
  onClearInitialFocusAccount?: () => void;
}

const MiniAccountCardArtwork: React.FC<{ type: AccountType }> = ({ type }) => {
  if (type === 'cash') {
    return (
      <svg viewBox="0 0 64 40" className="w-14 h-9 shrink-0 rounded-md" aria-hidden="true">
        <rect width="64" height="40" rx="5" fill="#006B58" />
        <rect x="8" y="10" width="14" height="10" rx="2" fill="#E8F2FF" opacity="0.85" />
        <rect x="8" y="26" width="28" height="4" rx="2" fill="#E8F2FF" opacity="0.7" />
      </svg>
    );
  }
  if (type === 'e-wallet') {
    return (
      <svg viewBox="0 0 64 40" className="w-14 h-9 shrink-0 rounded-md" aria-hidden="true">
        <rect width="64" height="40" rx="5" fill="#263544" />
        <rect x="8" y="11" width="16" height="9" rx="2.5" fill="#B2C5FF" opacity="0.85" />
        <circle cx="50" cy="26" r="5" fill="#2E6DEC" opacity="0.9" />
        <rect x="8" y="26" width="24" height="4" rx="2" fill="#E8F2FF" opacity="0.75" />
      </svg>
    );
  }
  if (type === 'credit-card') {
    return (
      <svg viewBox="0 0 64 40" className="w-14 h-9 shrink-0 rounded-md" aria-hidden="true">
        <rect width="64" height="40" rx="5" fill="#BA1A1A" />
        <circle cx="46" cy="14" r="6" fill="#FFDAD6" opacity="0.85" />
        <circle cx="52" cy="14" r="6" fill="#FFFFFF" opacity="0.55" />
        <rect x="8" y="26" width="26" height="4" rx="2" fill="#FFDAD6" opacity="0.82" />
      </svg>
    );
  }
  if (type === 'paylater') {
    return (
      <svg viewBox="0 0 64 40" className="w-14 h-9 shrink-0 rounded-md" aria-hidden="true">
        <rect width="64" height="40" rx="5" fill="#B45309" />
        <rect x="8" y="10" width="14" height="10" rx="2" fill="#FEF3C7" opacity="0.88" />
        <circle cx="50" cy="15" r="5" fill="#FDE68A" opacity="0.75" />
        <rect x="8" y="26" width="26" height="4" rx="2" fill="#FEF3C7" opacity="0.78" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 40" className="w-14 h-9 shrink-0 rounded-md" aria-hidden="true">
      <rect width="64" height="40" rx="5" fill="#0054CD" />
      <circle cx="46" cy="14" r="6" fill="#B2C5FF" opacity="0.85" />
      <circle cx="52" cy="14" r="6" fill="#FFFFFF" opacity="0.55" />
      <rect x="8" y="26" width="22" height="4" rx="2" fill="#E8F2FF" opacity="0.8" />
    </svg>
  );
};

function getAccountTypeLabel(type: AccountType): string {
  switch (type) {
    case 'cash':
      return 'Dompet Tunai';
    case 'e-wallet':
      return 'Dompet Digital';
    case 'credit-card':
      return 'Kartu Kredit';
    case 'paylater':
      return 'PayLater';
    default:
      return 'Rekening Bank';
  }
}

function getCurrencyDisplayName(code?: CurrencyCode): string {
  if (!code || code === 'IDR') return 'Rupiah (IDR)';
  const found = SUPPORTED_CURRENCIES.find((c) => c.code === code);
  return found ? found.label : code;
}

export const AccountsTab: React.FC<AccountsTabProps> = ({
  accounts,
  transactions = [],
  journalLines: _journalLines = [],
  uiMode = 'advanced',
  onUpdateAccounts: _onUpdateAccounts,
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
  const workspaceActions = useOptionalWorkspaceActions();

  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(
    () => initialFocusAccountId ?? accounts[0]?.id ?? null
  );
  const [showAddModal, setShowAddModal] = useState(false);
  const [showAllTxRows, setShowAllTxRows] = useState(false);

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

  const showConfirm = (title: string, message: string, onConfirm: () => void) => {
    setConfirmModal({ isOpen: true, title, message, onConfirm });
  };

  const showAlert = (title: string, message: string) => {
    setAlertModal({ isOpen: true, title, message });
  };

  // Editing state for selected account
  const [editingId, setEditingId] = useState<string | null>(null);
  const [tempName, setTempName] = useState('');
  const [tempBalance, setTempBalance] = useState('');
  const [tempInitialDebt, setTempInitialDebt] = useState('');
  const [tempOpeningDate, setTempOpeningDate] = useState('');
  const [tempIconKey, setTempIconKey] = useState<string | undefined>(undefined);
  const [tempAccountNumber, setTempAccountNumber] = useState('');
  const [revealedNumberIds, setRevealedNumberIds] = useState<Record<string, boolean>>({});

  // Credit / PayLater repayment state
  const [payingId, setPayingId] = useState<string | null>(null);
  const [sourceAccountId, setSourceAccountId] = useState('');
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentDescription, setPaymentDescription] = useState('Pembayaran Tagihan');

  const formatterIDR = useMemo(
    () =>
      new Intl.NumberFormat('id-ID', {
        style: 'currency',
        currency: 'IDR',
        minimumFractionDigits: 0,
      }),
    []
  );

  const liquidAccounts = getLiquidAccounts(accounts);
  const creditCardAndPaylaterAccounts = getCreditAccounts(accounts);

  const totalLiquidBalance = calculateTotalLiquidCash(accounts);
  const totalAvailableCreditLimit = creditCardAndPaylaterAccounts.reduce(
    (sum, a) => sum + Math.max(0, a.currentBalance || 0),
    0
  );
  const totalCreditBill = calculateCreditPaylaterBills(accounts);
  const cashBalance = accounts
    .filter((a) => a.type === 'cash')
    .reduce((sum, a) => sum + a.currentBalance, 0);

  const selectedAccount = selectedAccountId
    ? accounts.find((acc) => acc.id === selectedAccountId) ?? null
    : null;

  const accountMap = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);

  const filteredTxs = useMemo(() => {
    const base = selectedAccount
      ? (transactions || []).filter(
          (tx) =>
            tx.accountId === selectedAccount.id ||
            (isCreditAccount(selectedAccount) &&
              tx.linkedDebtAction === 'pay' &&
              tx.linkedDebtId === `acc-debt-${selectedAccount.id}`)
        )
      : [...(transactions || [])];

    return base.sort((a, b) => {
      const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
      if (dateCmp !== 0) return dateCmp;
      return String(b.id || '').localeCompare(String(a.id || ''));
    });
  }, [selectedAccount, transactions]);

  const visibleTxs = showAllTxRows ? filteredTxs : filteredTxs.slice(0, 25);

  const selectedAccountIncome = useMemo(
    () =>
      filteredTxs
        .filter(
          (tx) =>
            tx.type === 'income' ||
            (selectedAccount &&
              isCreditAccount(selectedAccount) &&
              tx.linkedDebtAction === 'pay' &&
              tx.linkedDebtId === `acc-debt-${selectedAccount.id}`)
        )
        .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0),
    [filteredTxs, selectedAccount]
  );

  const selectedAccountExpense = useMemo(
    () =>
      filteredTxs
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
        .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0),
    [filteredTxs, selectedAccount]
  );

  const toggleRevealAccountNumber = (accountId: string) => {
    setRevealedNumberIds((prev) => ({ ...prev, [accountId]: !prev[accountId] }));
  };

  const startEditing = (acc: Account) => {
    setPayingId(null);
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
      showAlert('Formulir Tidak Valid', 'Nama rekening tidak boleh kosong.');
      return;
    }
    const val = parseFloat(tempBalance);
    if (Number.isNaN(val) || val < 0) {
      showAlert('Formulir Tidak Valid', 'Saldo atau limit harus bernilai 0 atau lebih.');
      return;
    }
    const targetAcc = accounts.find((a) => a.id === id);
    if (targetAcc && isCreditAccount(targetAcc) && onUpdateCreditAccountDetails) {
      const debtVal = parseFloat(tempInitialDebt || '0');
      if (Number.isNaN(debtVal) || debtVal < 0) {
        showAlert('Formulir Tidak Valid', 'Saldo awal utang tidak boleh negatif.');
        return;
      }
      if (debtVal > val) {
        showAlert('Formulir Tidak Valid', 'Saldo awal utang tidak boleh melebihi limit maksimal.');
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
    showAlert('Perubahan Disimpan', 'Detail rekening berhasil diperbarui.');
  };

  const initiatePayment = (card: Account, overrideAmount?: number) => {
    setEditingId(null);
    setPayingId(card.id);
    const defaultAmt =
      overrideAmount !== undefined ? overrideAmount : getAccountCreditBill(card);
    setPaymentAmount(defaultAmt.toString());
    setPaymentDescription(`Pembayaran Tagihan ${card.name}`);
    const availableSource = liquidAccounts.find((a) => a.currentBalance > 0);
    setSourceAccountId(availableSource ? availableSource.id : '');
  };

  const handlePayBillSubmit = (e: React.FormEvent, card: Account) => {
    e.preventDefault();
    const rawVal = parseFloat(paymentAmount);
    const amountVal = Number.isFinite(rawVal) ? Math.abs(rawVal) : 0;
    if (Number.isNaN(rawVal) || amountVal <= 0) {
      showAlert('Formulir Tidak Valid', 'Jumlah pembayaran harus lebih dari 0.');
      return;
    }
    if (!sourceAccountId) {
      showAlert('Formulir Tidak Valid', 'Pilih rekening sumber pembayaran.');
      return;
    }
    const sourceAcc = accounts.find((a) => a.id === sourceAccountId);
    if (!sourceAcc) return;
    if (sourceAcc.currentBalance < amountVal) {
      showAlert(
        'Saldo Tidak Mencukupi',
        `Saldo ${sourceAcc.name} (${formatterIDR.format(sourceAcc.currentBalance)}) kurang dari nominal pembayaran ${formatterIDR.format(amountVal)}.`
      );
      return;
    }

    const executeCardPayment = () => {
      if (onAddTransaction) {
        const ok = onAddTransaction({
          date: toLocalYYYYMMDD(),
          accountId: sourceAccountId,
          type: 'expense',
          category: 'Cicilan / Pelunasan Utang',
          description: paymentDescription || `Pembayaran Tagihan ${card.name}`,
          amount: amountVal,
          linkedDebtId: `acc-debt-${card.id}`,
          linkedDebtAction: 'pay',
        });
        if (ok === false) return;
      } else if (onTransferFunds) {
        onTransferFunds(amountVal, sourceAccountId, card.id, paymentDescription);
        showAlert(
          'Pembayaran Berhasil',
          `Pembayaran tagihan "${card.name}" sebesar ${formatterIDR.format(amountVal)} berhasil dicatat.`
        );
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
        `Jumlah pembayaran (${formatterIDR.format(amountVal)}) melebihi tagihan berjalan (${formatterIDR.format(usedLimitVal)}). Lanjutkan pembayaran?`,
        executeCardPayment
      );
      return;
    }

    executeCardPayment();
  };

  const selectedAccountMetrics = useMemo(() => {
    if (!selectedAccount) return null;
    const isCredit = isCreditAccount(selectedAccount);
    const glRecon = calculateAccountGLBalance(selectedAccount, transactions);
    const effectiveLimit = normalizeAbsAmount(
      selectedAccount.creditLimit ?? selectedAccount.startingBalance ?? 0
    );
    const creditBill = isCredit ? getAccountCreditBill(selectedAccount) : 0;
    const overlimitAmount = isCredit ? getCreditOverlimitAmount(selectedAccount) : 0;
    const isOverlimit =
      isCredit &&
      (overlimitAmount > 0 ||
        selectedAccount.currentBalance < 0 ||
        (effectiveLimit > 0 && creditBill > effectiveLimit));
    const displayOverlimitAmount = Math.max(
      overlimitAmount,
      effectiveLimit > 0 ? Math.max(0, creditBill - effectiveLimit) : 0
    );
    const usedLimitPercent =
      isCredit && effectiveLimit > 0 ? (creditBill / effectiveLimit) * 100 : 0;
    const ledgerLiability = Math.max(0, effectiveLimit - glRecon.glCalculatedBalance);
    const isReconciled = isCredit
      ? Math.abs(creditBill - ledgerLiability) < 1
      : Math.abs(glRecon.difference) < 1;

    return {
      isCredit,
      glRecon,
      effectiveLimit,
      creditBill,
      isOverlimit,
      displayOverlimitAmount,
      usedLimitPercent,
      ledgerLiability,
      isReconciled,
    };
  }, [selectedAccount, transactions]);

  return (
    <div className="space-y-6">
      {/* Top 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center gap-4">
          <div className="p-3 bg-blue-50 text-blue-700 rounded-lg shrink-0">
            <Wallet className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-600">Total Kas &amp; Bank</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5 truncate">
              {formatterIDR.format(totalLiquidBalance)}
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center gap-4">
          <div
            className={`p-3 rounded-lg shrink-0 ${
              totalCreditBill > 0 ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600'
            }`}
          >
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-600">Tagihan Kredit &amp; PayLater</p>
            <p
              className={`text-lg font-bold font-mono tabular-nums mt-0.5 truncate ${
                totalCreditBill > 0 ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {formatterIDR.format(totalCreditBill)}
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center gap-4">
          <div className="p-3 bg-blue-50 text-blue-700 rounded-lg shrink-0">
            <CreditCard className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-600">Limit Kredit Tersedia</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5 truncate">
              {formatterIDR.format(totalAvailableCreditLimit)}
            </p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl border border-slate-200 flex items-center gap-4">
          <div className="p-3 bg-emerald-50 text-emerald-700 rounded-lg shrink-0">
            <Banknote className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-slate-600">Uang Tunai</p>
            <p className="text-lg font-bold font-mono tabular-nums text-slate-900 mt-0.5 truncate">
              {formatterIDR.format(cashBalance)}
            </p>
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

      {/* Main 12-Column Master-Detail Layout (4 cols Accounts + 8 cols Transaction History) */}
      <section
        aria-label="Daftar rekening dan riwayat transaksi"
        className="grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-start"
      >
        {/* Left 4 cols: Accounts Card */}
        <article className="lg:col-span-4 bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-gutter-lg flex flex-col gap-gutter-md">
          <header className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-lg font-semibold text-light-on-surface">Rekening &amp; Dompet</h2>
              <p className="text-xs text-light-on-surface-variant mt-0.5">
                Pilih rekening untuk melihat detail &amp; mutasi.
              </p>
            </div>
            <span className="text-xs font-semibold text-light-on-surface-variant shrink-0 tabular-nums">
              {accounts.length} aktif
            </span>
          </header>

          <div className="flex flex-col gap-3">
            {accounts.length === 0 ? (
              <div className="p-5 rounded-md border border-dashed border-light-outline-variant bg-light-surface-container-low/60 text-center text-xs text-light-on-surface-variant">
                Belum ada rekening terdaftar. Tambahkan rekening pertama Anda di bawah ini.
              </div>
            ) : (
              accounts.map((acc) => {
                const isCredit = isCreditAccount(acc);
                const creditBill = isCredit ? getAccountCreditBill(acc) : 0;
                const effectiveLimit = normalizeAbsAmount(acc.creditLimit ?? acc.startingBalance ?? 0);
                const overlimitAmt = isCredit ? getCreditOverlimitAmount(acc) : 0;
                const isOverlimit =
                  isCredit &&
                  (overlimitAmt > 0 ||
                    acc.currentBalance < 0 ||
                    (effectiveLimit > 0 && creditBill > effectiveLimit));
                const glRecon = calculateAccountGLBalance(acc, transactions);
                const ledgerLiability = Math.max(0, effectiveLimit - glRecon.glCalculatedBalance);
                const isReconciled = isCredit
                  ? Math.abs(creditBill - ledgerLiability) < 1
                  : Math.abs(glRecon.difference) < 1;
                const isSelected = selectedAccountId === acc.id;

                let statusLabel = 'Aktif';
                let dotColor = 'bg-success';
                let textStatusColor = 'text-light-secondary';

                if (isOverlimit) {
                  statusLabel = 'Overlimit';
                  dotColor = 'bg-light-error';
                  textStatusColor = 'text-light-error';
                } else if (isCredit) {
                  statusLabel = isReconciled ? 'Saldo Sesuai' : 'Perlu Dicek';
                  dotColor = isReconciled ? 'bg-success' : 'bg-warning';
                  textStatusColor = isReconciled ? 'text-light-secondary' : 'text-warning';
                } else if (!isReconciled) {
                  statusLabel = 'Selisih Saldo';
                  dotColor = 'bg-warning';
                  textStatusColor = 'text-warning';
                }

                const isForeignWallet = !isCredit && acc.currency && acc.currency !== 'IDR';
                const primaryBalanceText = isForeignWallet
                  ? formatCurrencyAmount(
                      acc.foreignBalance ?? acc.currentBalance,
                      acc.currency as CurrencyCode
                    )
                  : formatterIDR.format(acc.currentBalance);
                const secondarySubText = isCredit
                  ? creditBill > 0
                    ? `Tagihan ${formatterIDR.format(creditBill)}`
                    : getAccountTypeLabel(acc.type)
                  : getCurrencyDisplayName(acc.currency);

                return (
                  <button
                    key={acc.id}
                    id={`account-card-${acc.id}`}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setEditingId(null);
                      setPayingId(null);
                      setShowAllTxRows(false);
                      setSelectedAccountId(isSelected ? null : acc.id);
                    }}
                    className={`w-full text-left p-gutter-md rounded-md border transition-colors duration-state-change cursor-pointer flex items-center justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
                      isSelected
                        ? 'border-light-primary bg-light-surface-container-low ring-1 ring-light-primary/20'
                        : isOverlimit
                        ? 'border-light-error/40 bg-light-error-container/30 hover:bg-light-error-container/50'
                        : 'border-light-outline-variant bg-light-surface-container-lowest hover:bg-light-surface-container-low/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <MiniAccountCardArtwork type={acc.type} />
                      <div className="min-w-0 flex-1">
                        <p className="font-headline text-sm font-semibold text-light-on-surface truncate">
                          {acc.name}
                        </p>
                        <div className={`inline-flex items-center gap-1.5 mt-0.5 ${textStatusColor}`}>
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${dotColor}`}
                            aria-hidden="true"
                          />
                          <span className="text-xs font-semibold truncate">{statusLabel}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <p
                        className={`font-headline text-sm font-semibold tabular-nums ${
                          acc.currentBalance < 0 ? 'text-light-error' : 'text-light-on-surface'
                        }`}
                      >
                        {primaryBalanceText}
                      </p>
                      <p className="text-xs text-light-on-surface-variant truncate max-w-[135px]">
                        {secondarySubText}
                      </p>
                    </div>
                  </button>
                );
              })
            )}

            {/* Add Account Dashed CTA (triggers AccountFormModal) */}
            <button
              type="button"
              onClick={() => setShowAddModal(true)}
              className="w-full p-gutter-md rounded-md border border-dashed border-light-outline-variant bg-light-surface-container-low/50 hover:bg-light-surface-container-low cursor-pointer transition-colors duration-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
            >
              <span className="flex flex-col items-center justify-center gap-1.5 text-center">
                <span className="w-8 h-8 rounded-full bg-sidebar-bg text-sidebar-text inline-flex items-center justify-center">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-xs font-semibold text-light-on-surface-variant">Tambah Rekening</span>
              </span>
            </button>
          </div>
        </article>

        {/* Right 8 cols: Account Detail Controls + Transaction History Table */}
        <article className="lg:col-span-8 bg-light-surface-container-lowest border border-light-outline-variant rounded-lg overflow-hidden">
          <header className="px-gutter-lg py-gutter-md border-b border-light-outline-variant flex flex-wrap items-center justify-between gap-gutter-md">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-headline text-xl font-semibold text-light-on-surface truncate">
                  {selectedAccount
                    ? `Riwayat Transaksi: ${selectedAccount.name}`
                    : 'Riwayat Transaksi Semua Rekening'}
                </h2>
                {selectedAccount && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setPayingId(null);
                      setSelectedAccountId(null);
                    }}
                    className="px-2.5 py-1 rounded-md bg-light-surface-container-low hover:bg-light-surface-container text-light-on-surface-variant border border-light-outline-variant text-xs font-semibold transition-colors duration-state-change cursor-pointer"
                  >
                    Tampilkan Semua
                  </button>
                )}
              </div>
              <p className="text-xs text-light-on-surface-variant mt-0.5">
                {filteredTxs.length} transaksi tercatat
                {selectedAccount ? ` pada ${getAccountTypeLabel(selectedAccount.type)}` : ' di seluruh dompet dan rekening'}
              </p>
            </div>

            {workspaceActions && (
              <button
                type="button"
                onClick={() => workspaceActions.setActiveTab('transactions')}
                className="inline-flex items-center gap-1.5 min-h-[38px] max-sm:min-h-[44px] px-gutter-md py-1.5 rounded-md bg-light-surface-container-low hover:bg-light-surface-container text-light-primary border border-light-outline-variant text-xs font-semibold transition-colors duration-state-change cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
              >
                <span>Buka Buku Transaksi</span>
                <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </header>

          {/* Selected Account Quick Detail, Credit Controls & Inline Edit / Pay Bar */}
          {selectedAccount && selectedAccountMetrics && (
            <div className="px-5 py-4 bg-slate-50/85 border-b border-slate-200 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <AccountBrandBadge account={selectedAccount} size="md" />
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900">
                        {selectedAccount.name}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-slate-200/80 text-slate-700 text-xs font-semibold">
                        {getAccountTypeLabel(selectedAccount.type)}
                      </span>
                      {selectedAccountMetrics.isOverlimit ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-100 text-rose-800 border border-rose-200 text-xs font-semibold">
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          Overlimit +{formatterIDR.format(selectedAccountMetrics.displayOverlimitAmount)}
                        </span>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-semibold ${
                            selectedAccountMetrics.isReconciled
                              ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}
                        >
                          {selectedAccountMetrics.isReconciled ? 'Saldo Sesuai' : 'Perlu Dicek'}
                        </span>
                      )}
                    </div>

                    {selectedAccount.accountNumber ? (
                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
                        <span className="font-mono">
                          {revealedNumberIds[selectedAccount.id]
                            ? selectedAccount.accountNumber
                            : maskSensitiveAccountNumber(
                                selectedAccount.accountNumber,
                                selectedAccount.type
                              )}
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleRevealAccountNumber(selectedAccount.id)}
                          aria-label={
                            revealedNumberIds[selectedAccount.id]
                              ? 'Sembunyikan nomor rekening'
                              : 'Tampilkan nomor rekening'
                          }
                          className="p-1 rounded text-slate-600 hover:text-slate-900 hover:bg-slate-200/70 transition-colors cursor-pointer"
                        >
                          {revealedNumberIds[selectedAccount.id] ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                          <Lock className="h-3 w-3" aria-hidden="true" />
                          Terenkripsi
                        </span>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-600">
                        Saldo awal:{' '}
                        <span className="font-mono font-semibold tabular-nums text-slate-800">
                          {formatterIDR.format(selectedAccount.startingBalance)}
                        </span>
                        {selectedAccount.openingDate ? ` · Mulai ${selectedAccount.openingDate}` : ''}
                      </p>
                    )}
                  </div>
                </div>

                {/* Action buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {selectedAccountMetrics.isCredit &&
                    (onAddTransaction || onTransferFunds) &&
                    selectedAccountMetrics.creditBill > 0 && (
                      <button
                        type="button"
                        onClick={() => initiatePayment(selectedAccount)}
                        className="min-h-[38px] max-sm:min-h-[44px] px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Bayar Tagihan
                      </button>
                    )}

                  <button
                    type="button"
                    onClick={() =>
                      editingId === selectedAccount.id
                        ? setEditingId(null)
                        : startEditing(selectedAccount)
                    }
                    className="inline-flex items-center gap-1.5 min-h-[38px] max-sm:min-h-[44px] px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Edit2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{editingId === selectedAccount.id ? 'Tutup Edit' : 'Edit'}</span>
                  </button>

                  {accounts.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        showConfirm(
                          'Hapus Rekening',
                          `Yakin ingin menghapus rekening "${selectedAccount.name}"? Riwayat transaksi yang terkait rekening ini akan ikut terhapus permanen.`,
                          () => {
                            const deletingId = selectedAccount.id;
                            onDeleteAccount(deletingId);
                            const nextAcc = accounts.find((a) => a.id !== deletingId);
                            setSelectedAccountId(nextAcc ? nextAcc.id : null);
                          }
                        )
                      }
                      aria-label={`Hapus rekening ${selectedAccount.name}`}
                      className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] max-sm:min-h-[44px] max-sm:min-w-[44px] px-2.5 py-1.5 rounded-lg bg-white hover:bg-rose-50 text-rose-700 border border-slate-300 hover:border-rose-300 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* Compact Cashflow / Credit Metrics Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                  <span className="block text-xs text-slate-600">Total Masuk</span>
                  <span className="block text-xs font-bold font-mono tabular-nums text-emerald-700 mt-0.5">
                    +{formatterIDR.format(selectedAccountIncome)}
                  </span>
                </div>
                <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                  <span className="block text-xs text-slate-600">Total Keluar</span>
                  <span className="block text-xs font-bold font-mono tabular-nums text-rose-700 mt-0.5">
                    -{formatterIDR.format(selectedAccountExpense)}
                  </span>
                </div>
                {selectedAccountMetrics.isCredit ? (
                  <>
                    <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                      <span className="block text-xs text-slate-600">Tagihan Terpakai</span>
                      <span className="block text-xs font-bold font-mono tabular-nums text-rose-700 mt-0.5">
                        {formatterIDR.format(selectedAccountMetrics.creditBill)}
                      </span>
                    </div>
                    <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                      <span className="block text-xs text-slate-600">Jatuh Tempo</span>
                      <span className="block text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                        {selectedAccount.dueDay ? `Tanggal ${selectedAccount.dueDay}` : 'Belum diatur'}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                      <span className="block text-xs text-slate-600">Saldo Hitung</span>
                      <span className="block text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                        {formatterIDR.format(selectedAccountMetrics.glRecon.glCalculatedBalance)}
                      </span>
                    </div>
                    <div className="bg-white rounded-lg border border-slate-200 px-3 py-2">
                      <span className="block text-xs text-slate-600">Saldo Tercatat</span>
                      <span className="block text-xs font-bold font-mono tabular-nums text-slate-900 mt-0.5">
                        {formatterIDR.format(selectedAccount.currentBalance)}
                      </span>
                    </div>
                  </>
                )}
              </div>

              {/* Credit Limit Utilization Bar & Reconciliation Details */}
              {selectedAccountMetrics.isCredit && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-600">
                      Pemakaian Limit ({formatterIDR.format(selectedAccountMetrics.creditBill)} /{' '}
                      {formatterIDR.format(selectedAccountMetrics.effectiveLimit)})
                    </span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        selectedAccountMetrics.isOverlimit ||
                        selectedAccountMetrics.usedLimitPercent >= 90
                          ? 'text-rose-700'
                          : selectedAccountMetrics.usedLimitPercent >= 75
                          ? 'text-amber-800'
                          : 'text-emerald-700'
                      }`}
                    >
                      {selectedAccountMetrics.usedLimitPercent.toFixed(0)}%
                    </span>
                  </div>
                  <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        selectedAccountMetrics.isOverlimit ||
                        selectedAccountMetrics.usedLimitPercent >= 90
                          ? 'bg-rose-600'
                          : selectedAccountMetrics.usedLimitPercent >= 75
                          ? 'bg-amber-600'
                          : 'bg-emerald-600'
                      }`}
                      style={{
                        width: `${Math.min(selectedAccountMetrics.usedLimitPercent, 100)}%`,
                      }}
                    />
                  </div>
                  {selectedAccountMetrics.isOverlimit && (onAddTransaction || onTransferFunds) && (
                    <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
                      <span>
                        Pemakaian melebihi limit sebesar{' '}
                        <strong className="font-mono">
                          {formatterIDR.format(selectedAccountMetrics.displayOverlimitAmount)}
                        </strong>
                        .
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          initiatePayment(
                            selectedAccount,
                            selectedAccountMetrics.displayOverlimitAmount
                          )
                        }
                        className="px-3 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-semibold cursor-pointer"
                      >
                        Bayar Selisih Overlimit
                      </button>
                    </div>
                  )}
                  <details className="text-xs text-slate-600">
                    <summary className="cursor-pointer font-semibold text-slate-700 hover:text-slate-900 select-none inline-flex items-center gap-1.5">
                      <Calendar className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      Detail Rekonsiliasi Tagihan (Awal Buku: {selectedAccount.openingDate || 'Belum diset'})
                    </summary>
                    <div className="mt-2 grid grid-cols-3 gap-2 bg-white border border-slate-200 rounded-lg p-2.5 font-mono tabular-nums">
                      <div>
                        <span className="font-sans text-slate-600 block">Utang Awal</span>
                        <strong className="text-slate-900">
                          {formatterIDR.format(normalizeAbsAmount(selectedAccount.initialDebt ?? 0))}
                        </strong>
                      </div>
                      <div>
                        <span className="font-sans text-slate-600 block">Tagihan Tercatat</span>
                        <strong className="text-rose-700">
                          {formatterIDR.format(selectedAccountMetrics.creditBill)}
                        </strong>
                      </div>
                      <div>
                        <span className="font-sans text-slate-600 block">Tagihan Terhitung</span>
                        <strong className="text-blue-700">
                          {formatterIDR.format(selectedAccountMetrics.ledgerLiability)}
                        </strong>
                      </div>
                    </div>
                  </details>
                </div>
              )}

              {/* Inline Edit Account Form */}
              {editingId === selectedAccount.id && (
                <div className="bg-white rounded-lg border border-slate-300 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Ubah Detail Rekening
                    </h3>
                    <IconPickerButton
                      mode="account"
                      value={tempIconKey}
                      onChange={setTempIconKey}
                      autoContext={{ name: tempName || selectedAccount.name, type: selectedAccount.type }}
                      compact
                      align="right"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="nw-edit-acc-name" className="block text-xs font-semibold text-slate-700 mb-1">
                        Nama Rekening
                      </label>
                      <input
                        id="nw-edit-acc-name"
                        type="text"
                        value={tempName}
                        onChange={(e) => setTempName(e.target.value)}
                        className="w-full min-h-[38px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="nw-edit-acc-bal" className="block text-xs font-semibold text-slate-700 mb-1">
                        {selectedAccountMetrics.isCredit ? 'Plafon Limit (Rp)' : 'Saldo Awal (Rp)'}
                      </label>
                      <FormattedNumberInput
                        id="nw-edit-acc-bal"
                        value={tempBalance}
                        onChange={(val) => setTempBalance(val)}
                        className="w-full min-h-[38px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-mono font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    {(selectedAccount.type === 'bank' || selectedAccountMetrics.isCredit) && (
                      <div>
                        <label htmlFor="nw-edit-acc-num" className="block text-xs font-semibold text-slate-700 mb-1">
                          Nomor Rekening / Kartu (Terenkripsi)
                        </label>
                        <input
                          id="nw-edit-acc-num"
                          type="text"
                          value={tempAccountNumber}
                          onChange={(e) => setTempAccountNumber(e.target.value)}
                          placeholder="Opsional"
                          className="w-full min-h-[38px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                        />
                      </div>
                    )}
                    {selectedAccountMetrics.isCredit && (
                      <>
                        <div>
                          <label htmlFor="nw-edit-acc-init-debt" className="block text-xs font-semibold text-slate-700 mb-1">
                            Utang Awal (Rp)
                          </label>
                          <FormattedNumberInput
                            id="nw-edit-acc-init-debt"
                            value={tempInitialDebt}
                            onChange={(val) => setTempInitialDebt(val)}
                            className="w-full min-h-[38px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-mono font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                        <div>
                          <label htmlFor="nw-edit-acc-open-date" className="block text-xs font-semibold text-slate-700 mb-1">
                            Tanggal Awal Buku
                          </label>
                          <input
                            id="nw-edit-acc-open-date"
                            type="date"
                            value={tempOpeningDate}
                            onChange={(e) => setTempOpeningDate(e.target.value)}
                            className="w-full min-h-[38px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-mono text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      </>
                    )}
                  </div>
                  <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="button"
                      onClick={() => saveEditing(selectedAccount.id)}
                      className="min-h-[38px] px-4 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Simpan Perubahan
                    </button>
                  </div>
                </div>
              )}

              {/* Inline Pay Credit / PayLater Bill Form */}
              {payingId === selectedAccount.id && selectedAccountMetrics.isCredit && (
                <form
                  onSubmit={(e) => handlePayBillSubmit(e, selectedAccount)}
                  className="bg-white rounded-lg border border-blue-200 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                      Bayar Tagihan {selectedAccount.name}
                    </h3>
                    <button
                      type="button"
                      onClick={() => setPayingId(null)}
                      aria-label="Tutup form pembayaran tagihan"
                      className="p-1 rounded text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label htmlFor="nw-pay-source" className="block text-xs font-semibold text-slate-700 mb-1">
                        Rekening Sumber Dana
                      </label>
                      <select
                        id="nw-pay-source"
                        value={sourceAccountId}
                        onChange={(e) => setSourceAccountId(e.target.value)}
                        required
                        className="w-full min-h-[38px] bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600 cursor-pointer"
                      >
                        <option value="">Pilih sumber dana</option>
                        {liquidAccounts.map((la) => (
                          <option key={la.id} value={la.id}>
                            {la.name} ({formatterIDR.format(la.currentBalance)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="nw-pay-amount" className="block text-xs font-semibold text-slate-700 mb-1">
                        Nominal Bayar (Rp)
                      </label>
                      <FormattedNumberInput
                        id="nw-pay-amount"
                        value={paymentAmount}
                        onChange={(val) => setPaymentAmount(val)}
                        required
                        className="w-full min-h-[38px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs font-mono font-semibold text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                    <div>
                      <label htmlFor="nw-pay-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                        Catatan
                      </label>
                      <input
                        id="nw-pay-desc"
                        type="text"
                        value={paymentDescription}
                        onChange={(e) => setPaymentDescription(e.target.value)}
                        className="w-full min-h-[38px] bg-slate-50 border border-slate-300 rounded-lg px-3 py-1.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />
                    </div>
                  </div>

                  {(() => {
                    const parsedAmt = Math.abs(parseFloat(paymentAmount) || 0);
                    const srcAcc = liquidAccounts.find((a) => a.id === sourceAccountId);
                    if (!srcAcc || parsedAmt <= 0) return null;
                    const nextSrcBal = applyAccountBalanceChange(
                      srcAcc,
                      getTransactionAccountDelta({ type: 'expense', amount: parsedAmt })
                    ).currentBalance;
                    const nextCard = applyCreditBillPayment(selectedAccount, parsedAmt, 'pay');
                    return (
                      <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono tabular-nums flex flex-wrap justify-between gap-2 text-slate-700">
                        <span>
                          Saldo {srcAcc.name}: {formatterIDR.format(srcAcc.currentBalance)} &rarr;{' '}
                          <strong className={nextSrcBal < 0 ? 'text-rose-700' : 'text-slate-900'}>
                            {formatterIDR.format(nextSrcBal)}
                          </strong>
                        </span>
                        <span>
                          Sisa Tagihan: {formatterIDR.format(selectedAccountMetrics.creditBill)} &rarr;{' '}
                          <strong className="text-emerald-700">
                            {formatterIDR.format(getAccountCreditBill(nextCard))}
                          </strong>
                        </span>
                      </div>
                    );
                  })()}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setPayingId(null)}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      className="min-h-[38px] px-4 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                    >
                      Konfirmasi Pembayaran
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Transaction History Table */}
          <div className="overflow-x-auto">
            {filteredTxs.length === 0 ? (
              <div className="px-6 py-12 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-800">
                  Belum ada riwayat transaksi
                  {selectedAccount ? ` pada ${selectedAccount.name}` : ''}.
                </p>
                <p className="text-xs text-slate-600">
                  Transaksi pemasukan, pengeluaran, mutasi, atau pembayaran tagihan akan tampil otomatis di sini.
                </p>
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-light-surface-container-low border-b border-light-outline-variant">
                    <th className="px-gutter-lg py-gutter-sm text-xs font-semibold text-light-on-surface-variant uppercase tracking-wider">
                      Tanggal
                    </th>
                    <th className="px-gutter-lg py-gutter-sm text-xs font-semibold text-light-on-surface-variant uppercase tracking-wider">
                      Keterangan
                    </th>
                    <th className="px-gutter-lg py-gutter-sm text-xs font-semibold text-light-on-surface-variant uppercase tracking-wider">
                      Kategori
                    </th>
                    <th className="px-gutter-lg py-gutter-sm text-xs font-semibold text-light-on-surface-variant uppercase tracking-wider">
                      Status
                    </th>
                    <th className="px-gutter-lg py-gutter-sm text-xs font-semibold text-light-on-surface-variant uppercase tracking-wider text-right">
                      Nominal
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-light-outline-variant">
                  {visibleTxs.map((tx) => {
                    const isCreditRepayForSelected = Boolean(
                      selectedAccount &&
                        isCreditAccount(selectedAccount) &&
                        tx.linkedDebtAction === 'pay' &&
                        tx.linkedDebtId === `acc-debt-${selectedAccount.id}`
                    );
                    const isInflow = tx.type === 'income' || isCreditRepayForSelected;
                    const txAccount = accountMap.get(tx.accountId);

                    let badgeText = 'Keluar';
                    let badgeClass = 'bg-light-surface-container-low text-light-on-surface-variant border border-light-outline-variant';
                    if (tx.isAdjustment) {
                      badgeText = uiMode === 'advanced' ? 'Penyesuaian' : 'Koreksi';
                      badgeClass = 'bg-warning text-on-warning';
                    } else if (isCreditRepayForSelected) {
                      badgeText = 'Pelunasan';
                      badgeClass = 'bg-success text-on-success';
                    } else if (tx.type === 'income') {
                      badgeText = 'Masuk';
                      badgeClass = 'bg-success text-on-success';
                    } else if (tx.type === 'saving') {
                      badgeText = 'Tabungan';
                      badgeClass = 'bg-info text-on-info';
                    } else if (tx.type === 'investment') {
                      badgeText = 'Investasi';
                      badgeClass = 'bg-info text-on-info';
                    }

                    return (
                      <tr
                        key={tx.id}
                        className="hover:bg-light-surface-container-low/50 transition-colors duration-state-change"
                      >
                        <td className="px-gutter-lg py-gutter-md font-mono text-xs text-light-on-surface tabular-nums whitespace-nowrap">
                          {tx.date}
                        </td>
                        <td className="px-gutter-lg py-gutter-md">
                          <p
                            className="text-sm font-medium text-light-on-surface truncate max-w-[240px]"
                            title={tx.description || tx.category}
                          >
                            {tx.description || tx.category}
                          </p>
                          {!selectedAccount && txAccount && (
                            <p className="text-xs text-light-on-surface-variant mt-0.5 truncate max-w-[240px]">
                              {txAccount.name}
                            </p>
                          )}
                        </td>
                        <td className="px-gutter-lg py-gutter-md">
                          <span className="inline-flex items-center gap-1.5 text-xs text-light-on-surface-variant font-medium whitespace-nowrap">
                            <CategoryIconBadge
                              categoryName={tx.category}
                              transactionType={tx.type}
                              size="xs"
                            />
                            <span className="truncate max-w-[150px]">{tx.category}</span>
                          </span>
                        </td>
                        <td className="px-gutter-lg py-gutter-md whitespace-nowrap">
                          <span
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${badgeClass}`}
                          >
                            {badgeText}
                          </span>
                        </td>
                        <td
                          className={`px-gutter-lg py-gutter-md font-mono text-xs font-medium text-right tabular-nums whitespace-nowrap ${
                            isInflow ? 'text-light-secondary' : 'text-light-on-surface'
                          }`}
                        >
                          {isInflow ? '+' : '-'}
                          {formatterIDR.format(normalizeAbsAmount(tx.amount))}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {filteredTxs.length > 25 && (
            <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/60 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-600">
                Menampilkan {visibleTxs.length} dari {filteredTxs.length} transaksi
              </span>
              <button
                type="button"
                onClick={() => setShowAllTxRows((prev) => !prev)}
                className="text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
              >
                {showAllTxRows ? 'Ringkas (25 terbaru)' : `Tampilkan semua (${filteredTxs.length})`}
              </button>
            </div>
          )}
        </article>
      </section>

      {/* Add Account Modal */}
      <AccountFormModal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        fxRates={fxRates}
        formatterIDR={formatterIDR}
        onAddAccountWithNumber={onAddAccountWithNumber}
        onShowAlert={showAlert}
      />

      {/* Delete / Payment Confirmation Modal */}
      {confirmModal && confirmModal.isOpen && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            role="presentation"
            className="fixed inset-0 bg-slate-900/60 transition-opacity"
            onClick={() => setConfirmModal(null)}
          />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-sm w-full relative z-10 p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-700">
              <div className="p-2 bg-rose-50 rounded-lg">
                <AlertCircle className="h-5 w-5 text-rose-700" aria-hidden="true" />
              </div>
              <h3 className="font-bold text-slate-900 text-sm">{confirmModal.title}</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{confirmModal.message}</p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="min-h-[40px] max-sm:min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  confirmModal.onConfirm();
                  setConfirmModal(null);
                }}
                className="min-h-[40px] max-sm:min-h-[44px] px-3.5 py-2 bg-rose-700 hover:bg-rose-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                Ya, Lanjutkan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Feedback Alert Modal */}
      {alertModal && alertModal.isOpen && (
        <div
          className="fixed inset-0 z-[10000] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div
            role="presentation"
            className="fixed inset-0 bg-slate-900/60 transition-opacity"
            onClick={() => setAlertModal(null)}
          />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-sm w-full relative z-10 p-6 space-y-4">
            <div className="flex items-center gap-3 text-blue-700">
              <div className="p-2 bg-blue-50 rounded-lg">
                <Info className="h-5 w-5 text-blue-700" aria-hidden="true" />
              </div>
              <h3 className="font-bold text-slate-900 text-sm">{alertModal.title}</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{alertModal.message}</p>
            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setAlertModal(null)}
                className="min-h-[40px] max-sm:min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
