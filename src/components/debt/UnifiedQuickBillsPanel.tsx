import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  Wallet,
} from 'lucide-react';
import {
  Account,
  Debt,
  RecurringTransaction,
  Transaction,
} from '../../types';
import {
  applyAccountBalanceChange,
  getAccountCreditBill,
  getLiquidAccounts,
  getTransactionAccountDelta,
  isCreditAccount,
  normalizeAbsAmount,
  toLocalYYYYMMDD,
} from '../../utils/accountingEngine';
import { formatCurrencyIDR } from '../../utils/formatters';
import { showToast } from '../../utils/toast';
import {
  buildUpcomingObligations,
  evaluateCashSufficiency,
  formatDueCountdownLabel,
  QUICK_ADMIN_FEE_PRESETS,
  QUICK_NOMINAL_PRESETS,
  suggestDefaultTransferPair,
  UpcomingObligationItem,
} from '../../utils/quickAddEngine';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';

export interface UnifiedQuickTransferPanelProps {
  accounts: Account[];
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
}

export const UnifiedQuickTransferPanel: React.FC<UnifiedQuickTransferPanelProps> = ({
  accounts,
  onTransferFunds,
}) => {
  const defaultPair = useMemo(
    () => suggestDefaultTransferPair(accounts, {}),
    [accounts]
  );
  const [fromAccountId, setFromAccountId] = useState(defaultPair.fromAccountId);
  const [toAccountId, setToAccountId] = useState(defaultPair.toAccountId);
  const [amount, setAmount] = useState('');
  const [adminFee, setAdminFee] = useState('0');
  const [date, setDate] = useState(() => toLocalYYYYMMDD());
  const [description, setDescription] = useState('');

  useEffect(() => {
    if (!fromAccountId && defaultPair.fromAccountId) {
      setFromAccountId(defaultPair.fromAccountId);
    }
    if (!toAccountId && defaultPair.toAccountId) {
      setToAccountId(defaultPair.toAccountId);
    }
  }, [defaultPair.fromAccountId, defaultPair.toAccountId, fromAccountId, toAccountId]);

  const sourceAcc = accounts.find((a) => a.id === fromAccountId);
  const destAcc = accounts.find((a) => a.id === toAccountId);
  const parsedAmount = normalizeAbsAmount(parseFloat(amount) || 0);
  const parsedFee = normalizeAbsAmount(parseFloat(adminFee) || 0);
  const totalOutflow = parsedAmount + parsedFee;

  const projectedSource = useMemo(() => {
    if (!sourceAcc || totalOutflow <= 0) return null;
    const outDelta = getTransactionAccountDelta({ type: 'expense', amount: totalOutflow });
    return applyAccountBalanceChange(sourceAcc, outDelta);
  }, [sourceAcc, totalOutflow]);

  const projectedDest = useMemo(() => {
    if (!destAcc || parsedAmount <= 0) return null;
    const inDelta = getTransactionAccountDelta({ type: 'income', amount: parsedAmount });
    return applyAccountBalanceChange(destAcc, inDelta);
  }, [destAcc, parsedAmount]);

  const handleSwap = () => {
    const prevFrom = fromAccountId;
    setFromAccountId(toAccountId);
    setToAccountId(prevFrom);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromAccountId || !toAccountId || fromAccountId === toAccountId) {
      showToast({
        type: 'warning',
        title: 'Pilih Rekening Asal & Tujuan Berbeda',
      });
      return;
    }
    if (parsedAmount <= 0) {
      showToast({
        type: 'warning',
        title: 'Masukkan nominal transfer lebih dari Rp 0.',
      });
      return;
    }
    const label =
      description.trim() ||
      `Transfer ${sourceAcc?.name || 'Asal'} ke ${destAcc?.name || 'Tujuan'}`;
    const res = onTransferFunds(parsedAmount, fromAccountId, toAccountId, label, {
      adminFee: parsedFee > 0 ? parsedFee : undefined,
      date,
    });
    if (res === false) return;
    setAmount('');
    setAdminFee('0');
    setDescription('');
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3.5">
      <div>
        <label htmlFor="tx-unified-amount-input" className="block text-xs font-semibold text-slate-600 mb-1">
          Nominal Transfer / Top-Up (IDR)
        </label>
        <div className="relative">
          <span className="absolute left-3 top-2.5 text-xs font-bold text-slate-500">Rp</span>
          <FormattedNumberInput
            id="tx-unified-amount-input"
            placeholder="0"
            value={amount}
            onChange={(val) => setAmount(val)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-3 py-2.5 text-base font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            required
          />
        </div>
        <div className="flex flex-wrap gap-1.5 mt-2">
          {QUICK_NOMINAL_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setAmount(String(preset))}
              className="px-2.5 py-1 min-h-[32px] rounded-md border border-slate-200 bg-white hover:bg-blue-50 hover:border-blue-300 text-xs font-mono tabular-nums font-semibold text-slate-700 cursor-pointer whitespace-nowrap"
            >
              {preset >= 1000000 ? `${preset / 1000000}jt` : `${preset / 1000}rb`}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5">
        <div>
          <label htmlFor="nw-unifiedquickbillspanel-block-text-xs-font-semibold-" className="block text-xs font-semibold text-slate-600 mb-1">
            Dari Rekening / Dompet
          </label>
          <select id="nw-unifiedquickbillspanel-block-text-xs-font-semibold-"
            value={fromAccountId}
            onChange={(e) => setFromAccountId(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">-- Pilih Rekening Asal --</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name} ({isCreditAccount(acc) ? 'Sisa Limit' : 'Saldo'}:{' '}
                {formatCurrencyIDR(acc.currentBalance)})
              </option>
            ))}
          </select>
        </div>

        <div className="flex justify-center -my-1">
          <button
            type="button"
            onClick={handleSwap}
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Tukar Asal & Tujuan</span>
          </button>
        </div>

        <div>
          <label htmlFor="nw-unifiedquickbillspanel-block-text-xs-font-semibold--2" className="block text-xs font-semibold text-slate-600 mb-1">
            Ke Rekening / E-Money Tujuan
          </label>
          <select id="nw-unifiedquickbillspanel-block-text-xs-font-semibold--2"
            value={toAccountId}
            onChange={(e) => setToAccountId(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
          >
            <option value="">-- Pilih Rekening Tujuan --</option>
            {accounts.map((acc) => (
              <option key={acc.id} value={acc.id}>
                {acc.name} ({isCreditAccount(acc) ? 'Sisa Limit' : 'Saldo'}:{' '}
                {formatCurrencyIDR(acc.currentBalance)})
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Admin Fee & Date */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <div>
          <label htmlFor="nw-unifiedquickbillspanel-block-text-xs-font-semibold--3" className="block text-xs font-semibold text-slate-600 mb-1">
            Biaya Admin (Opsional)
          </label>
          <div className="relative">
            <span className="absolute left-3 top-2 text-xs font-bold text-slate-500">Rp</span>
            <FormattedNumberInput id="nw-unifiedquickbillspanel-block-text-xs-font-semibold--3"
              placeholder="0"
              value={adminFee}
              onChange={(val) => setAdminFee(val)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-8 pr-2.5 py-2 text-xs font-mono tabular-nums font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex flex-wrap gap-1 mt-1.5">
            {QUICK_ADMIN_FEE_PRESETS.map((fee) => (
              <button
                key={fee}
                type="button"
                onClick={() => setAdminFee(String(fee))}
                className={`px-2 py-0.5 rounded border text-xs font-mono tabular-nums cursor-pointer ${
                  parsedFee === fee
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {fee === 0 ? 'Gratis' : formatCurrencyIDR(fee)}
              </button>
            ))}
          </div>
        </div>

        <div>
          <label htmlFor="nw-unifiedquickbillspanel-block-text-xs-font-semibold--4" className="block text-xs font-semibold text-slate-600 mb-1">Tanggal</label>
          <input id="nw-unifiedquickbillspanel-block-text-xs-font-semibold--4"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
            required
          />
        </div>
      </div>

      <div>
        <label htmlFor="nw-unifiedquickbillspanel-block-text-xs-font-semibold--5" className="block text-xs font-semibold text-slate-600 mb-1">
          Catatan Mutasi (Opsional)
        </label>
        <input id="nw-unifiedquickbillspanel-block-text-xs-font-semibold--5"
          type="text"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Contoh: Top up GoPay / Bayar Kartu Kredit"
          className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      {sourceAcc && destAcc && projectedSource && projectedDest && fromAccountId !== toAccountId && (
        <div
          className={`rounded-xl border p-3 text-xs space-y-1 ${
            projectedSource.currentBalance < 0
              ? 'bg-rose-50/70 border-rose-200'
              : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-600 truncate">Asal ({sourceAcc.name})</span>
            <span className="font-mono tabular-nums font-bold text-rose-700 shrink-0">
              {formatCurrencyIDR(sourceAcc.currentBalance)} &rarr;{' '}
              {formatCurrencyIDR(projectedSource.currentBalance)}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-slate-600 truncate">Tujuan ({destAcc.name})</span>
            <span className="font-mono tabular-nums font-bold text-emerald-700 shrink-0">
              {formatCurrencyIDR(destAcc.currentBalance)} &rarr;{' '}
              {formatCurrencyIDR(projectedDest.currentBalance)}
            </span>
          </div>
          {isCreditAccount(destAcc) && (
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200">
              <span className="text-slate-500">Sisa Tagihan {destAcc.name}</span>
              <span className="font-mono tabular-nums font-bold text-slate-800 shrink-0">
                {formatCurrencyIDR(getAccountCreditBill(destAcc))} &rarr;{' '}
                {formatCurrencyIDR(getAccountCreditBill(projectedDest))}
              </span>
            </div>
          )}
        </div>
      )}

      <button
        type="submit"
        className="w-full min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-2.5 px-4 rounded-lg text-xs transition cursor-pointer"
      >
        Catat Transfer / Top-Up
      </button>
    </form>
  );
};

export interface UnifiedQuickBillsPanelProps {
  accounts: Account[];
  debts: Debt[];
  transactions?: Transaction[];
  recurringTransactions: RecurringTransaction[];
  onAddTransaction: (
    tx: Omit<Transaction, 'id'> & {
      linkedDebtId?: string;
      linkedDebtAction?: 'create' | 'pay';
    }
  ) => boolean | void;
  onSettleRecurringBill?: (
    recurringId: string,
    overrides?: { amount?: number; accountId?: string; date?: string }
  ) => boolean | void;
  onOpenDetailedDebtPayment: (debtId: string) => void;
}

export const UnifiedQuickBillsPanel: React.FC<UnifiedQuickBillsPanelProps> = ({
  accounts,
  debts,
  transactions = [],
  recurringTransactions,
  onAddTransaction,
  onSettleRecurringBill,
  onOpenDetailedDebtPayment,
}) => {
  const liquidAccounts = useMemo(() => getLiquidAccounts(accounts), [accounts]);
  const [sourceAccountId, setSourceAccountId] = useState(
    () => liquidAccounts[0]?.id || accounts[0]?.id || ''
  );

  const obligations = useMemo(
    () =>
      buildUpcomingObligations({
        recurringTransactions,
        debts,
        accounts,
        transactions,
      }),
    [recurringTransactions, debts, accounts, transactions]
  );

  const sufficiency = useMemo(
    () => evaluateCashSufficiency(obligations, accounts, sourceAccountId),
    [obligations, accounts, sourceAccountId]
  );

  const sourceAcc = accounts.find((a) => a.id === sourceAccountId) || liquidAccounts[0];

  const handlePayItem = (item: UpcomingObligationItem) => {
    const payDate = toLocalYYYYMMDD();
    if (!sourceAcc) {
      showToast({ type: 'error', title: 'Pilih dompet pembayar terlebih dahulu.' });
      return;
    }

    if (item.sourceKind === 'recurring' && onSettleRecurringBill) {
      const ok = onSettleRecurringBill(item.sourceId, {
        amount: item.amount,
        accountId: sourceAcc.id,
        date: payDate,
      });
      if (ok !== false) {
        showToast({
          type: 'success',
          title: `Tagihan "${item.title}" berhasil dilunasi.`,
        });
      }
      return;
    }

    if (item.sourceKind === 'debt') {
      // Open detailed KPR / debt split mode directly inside the unified panel
      onOpenDetailedDebtPayment(item.sourceId);
      return;
    }

    if (item.sourceKind === 'credit_card') {
      const ok = onAddTransaction({
        date: payDate,
        accountId: sourceAcc.id,
        type: 'expense',
        category: 'Cicilan / Pelunasan Utang',
        description: `Pembayaran Tagihan: ${item.title}`,
        amount: item.amount,
        linkedDebtId: `acc-debt-${item.sourceId}`,
        linkedDebtAction: 'pay',
      });
      if (ok !== false) {
        showToast({
          type: 'success',
          title: `Tagihan "${item.title}" berhasil dicatat.`,
        });
      }
    }
  };

  return (
    <div className="space-y-3.5">
      <div>
        <label htmlFor="nw-unifiedquickbillspanel-block-text-xs-font-semibold--6" className="block text-xs font-semibold text-slate-600 mb-1">
          Bayar Dari Dompet / Bank
        </label>
        <select id="nw-unifiedquickbillspanel-block-text-xs-font-semibold--6"
          value={sourceAccountId}
          onChange={(e) => setSourceAccountId(e.target.value)}
          className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
        >
          {liquidAccounts.map((acc) => (
            <option key={acc.id} value={acc.id}>
              {acc.name} (Saldo: {formatCurrencyIDR(acc.currentBalance)})
            </option>
          ))}
        </select>
      </div>

      {obligations.length > 0 && !sufficiency.isLiquidCashSufficient && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-900">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            Total tagihan mendesak{' '}
            <span className="font-mono tabular-nums font-bold">
              {formatCurrencyIDR(sufficiency.totalUrgentAmount)}
            </span>{' '}
            melebihi total kas likuid sebesar{' '}
            <span className="font-mono tabular-nums font-bold">
              {formatCurrencyIDR(sufficiency.shortfallLiquid)}
            </span>
            .
          </div>
        </div>
      )}

      {obligations.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 text-center space-y-1.5">
          <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" aria-hidden="true" />
          <p className="text-xs font-semibold text-slate-800">
            Tidak ada tagihan atau cicilan jatuh tempo saat ini.
          </p>
          <p className="text-xs text-slate-500">
            Tagihan rutin, cicilan KPR, dan tagihan kartu kredit akan muncul otomatis di sini.
          </p>
        </div>
      ) : (
        <div className="space-y-2 max-h-[360px] overflow-y-auto pr-0.5">
          {obligations.map((item) => {
            const isAccountShort = Boolean(
              sourceAcc && sourceAcc.currentBalance < item.amount
            );

            return (
              <div
                key={item.id}
                className="rounded-xl border border-slate-200 bg-white p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 truncate">
                      {item.title}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-0.5">
                      <CalendarClock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      <span className={item.isUrgent ? 'text-rose-700 font-semibold' : ''}>
                        {formatDueCountdownLabel(item.daysUntilDue)}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate">{item.category}</span>
                    </div>
                  </div>
                  <div className="text-xs font-mono tabular-nums font-bold text-slate-900 whitespace-nowrap shrink-0">
                    {formatCurrencyIDR(item.amount)}
                  </div>
                </div>

                {isAccountShort && sourceAcc && (
                  <div className="flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Saldo {sourceAcc.name} kurang{' '}
                      <span className="font-mono tabular-nums font-bold">
                        {formatCurrencyIDR(item.amount - sourceAcc.currentBalance)}
                      </span>
                      .
                    </span>
                  </div>
                )}

                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => handlePayItem(item)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {item.sourceKind === 'debt' ? 'Bayar & Pecah Pokok/Bunga' : 'Bayar Sekarang'}
                    </span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

