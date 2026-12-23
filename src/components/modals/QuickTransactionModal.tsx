import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, ArrowDownLeft, ArrowUpRight, BookmarkPlus, ExternalLink, X } from 'lucide-react';
import type { Account, Transaction, TransactionType } from '../../types';
import type { CategoryNode } from '../../categoryHierarchy';
import { flattenCategoryHierarchy } from '../../categoryHierarchy';
import { formatCurrencyIDR } from '../../utils/formatters';
import { toLocalYYYYMMDD } from '../../utils/accountingEngine';
import {
  removeQuickAddTemplate,
  QuickAddTemplate,
  sortQuickAddTemplates,
  upsertQuickAddTemplate,
} from '../../utils/quickAddEngine';
import { showToast } from '../../utils/toast';
import type { AddTransactionInput } from '../../hooks/useTransactionCreationHandler';

type QuickEntryKind = 'expense' | 'income' | 'transfer';

export interface QuickTransactionModalProps {
  isOpen: boolean;
  initialMode?: QuickEntryKind;
  accounts: Account[];
  masterCategories: CategoryNode[];
  recentTransactions?: Transaction[];
  quickAddPresets?: QuickAddTemplate[];
  onUpdateQuickAddPresets?: (next: QuickAddTemplate[]) => void;
  onClose: () => void;
  onAddTransaction: (tx: AddTransactionInput) => boolean;
  onTransferFunds: (
    amount: number,
    fromAccountId: string,
    toAccountId: string,
    description: string,
    options?: { adminFee?: number; date?: string }
  ) => boolean | void;
  onOpenFullForm: () => void;
}

const QUICK_AMOUNT_PRESETS = [
  { label: '25rb', value: 25_000 },
  { label: '50rb', value: 50_000 },
  { label: '100rb', value: 100_000 },
  { label: '250rb', value: 250_000 },
  { label: '500rb', value: 500_000 },
];

const ONE_TAP_EXPENSE_TEMPLATES = [
  {
    label: 'Kopi',
    amount: 25_000,
    description: 'Kopi harian',
    categoryKeywords: ['kopi', 'makan', 'minum', 'kuliner', 'konsumsi'],
  },
  {
    label: 'Makan Siang',
    amount: 35_000,
    description: 'Makan siang',
    categoryKeywords: ['makan', 'minum', 'kuliner', 'konsumsi'],
  },
  {
    label: 'Bensin',
    amount: 50_000,
    description: 'Isi bensin',
    categoryKeywords: ['bensin', 'bbm', 'transport', 'kendaraan'],
  },
  {
    label: 'Parkir',
    amount: 5_000,
    description: 'Biaya parkir',
    categoryKeywords: ['parkir', 'tol', 'transport', 'kendaraan'],
  },
  {
    label: 'Belanja Harian',
    amount: 100_000,
    description: 'Belanja kebutuhan harian',
    categoryKeywords: ['belanja', 'groceries', 'kebutuhan', 'rumah tangga'],
  },
] as const;

function matchBestCategory(options: string[], keywords: readonly string[]): string {
  const lowerOpts = options.map((opt) => ({ raw: opt, lower: opt.toLowerCase() }));
  for (const kw of keywords) {
    const found = lowerOpts.find((o) => o.lower.includes(kw));
    if (found) return found.raw;
  }
  return options[0] || '';
}

function parseAmountDigits(raw: string): number {
  const digits = raw.replace(/[^\d]/g, '');
  if (!digits) return 0;
  const parsed = Number(digits);
  return Number.isFinite(parsed) ? parsed : 0;
}

function formatThousandInput(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '';
  return value.toLocaleString('id-ID');
}

export const QuickTransactionModal: React.FC<QuickTransactionModalProps> = ({
  isOpen,
  initialMode = 'expense',
  accounts,
  masterCategories,
  recentTransactions = [],
  quickAddPresets = [],
  onUpdateQuickAddPresets,
  onClose,
  onAddTransaction,
  onTransferFunds,
  onOpenFullForm,
}) => {
  const [kind, setKind] = useState<QuickEntryKind>(initialMode);
  const [amountStr, setAmountStr] = useState<string>('');
  const [category, setCategory] = useState<string>('');
  const [accountId, setAccountId] = useState<string>('');
  const [toAccountId, setToAccountId] = useState<string>('');
  const [date, setDate] = useState<string>(() => toLocalYYYYMMDD());
  const [description, setDescription] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const amountInputRef = useRef<HTMLInputElement | null>(null);

  const flatCategories = useMemo(
    () => flattenCategoryHierarchy(masterCategories),
    [masterCategories]
  );

  const categoryOptions = useMemo<string[]>(() => {
    const targetType: TransactionType = kind === 'income' ? 'income' : 'expense';
    const matching = flatCategories.filter(
      (c) => c.type === 'item' && c.transactionType === targetType
    );
    const freqMap = new Map<string, number>();
    for (const tx of recentTransactions.slice(0, 120)) {
      if (tx.type === targetType && tx.category) {
        freqMap.set(tx.category, (freqMap.get(tx.category) || 0) + 1);
      }
    }
    const uniqueNames: string[] = Array.from(new Set(matching.map((c) => c.name)));
    uniqueNames.sort((a, b) => (freqMap.get(b) || 0) - (freqMap.get(a) || 0) || a.localeCompare(b));
    if (uniqueNames.length === 0) {
      return kind === 'income'
        ? ['Gaji Bulanan', 'Bonus & Insentif', 'Pendapatan Lainnya']
        : ['Makan & Minum', 'Transportasi', 'Belanja Harian', 'Tagihan & Utilitas', 'Lainnya'];
    }
    return uniqueNames;
  }, [flatCategories, kind, recentTransactions]);

  // Reset form cleanly whenever opened
  useEffect(() => {
    if (!isOpen) return;
    setKind(initialMode);
    setAmountStr('');
    setDescription('');
    setDate(toLocalYYYYMMDD());
    setErrorMsg(null);
    const firstAcc = accounts[0]?.id || '';
    const secondAcc = accounts[1]?.id || firstAcc;
    setAccountId(firstAcc);
    setToAccountId(secondAcc);
    const timer = window.setTimeout(() => {
      amountInputRef.current?.focus();
    }, 40);
    return () => window.clearTimeout(timer);
  }, [isOpen, initialMode, accounts]);

  // Keep category synced with selected kind
  useEffect(() => {
    if (!isOpen || kind === 'transfer') return;
    if (!category || !categoryOptions.includes(category)) {
      setCategory(categoryOptions[0] || '');
    }
  }, [isOpen, kind, category, categoryOptions]);

  // Escape key closes modal cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const numericAmount = parseAmountDigits(amountStr);
  const selectedAccount = accounts.find((a) => a.id === accountId);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (numericAmount <= 0) {
      setErrorMsg('Masukkan nominal lebih dari Rp 0.');
      amountInputRef.current?.focus();
      return;
    }

    if (!accountId) {
      setErrorMsg('Pilih dompet atau rekening terlebih dahulu.');
      return;
    }

    if (kind === 'transfer') {
      if (!toAccountId || toAccountId === accountId) {
        setErrorMsg('Pilih rekening tujuan yang berbeda dari rekening asal.');
        return;
      }
      const transferred = onTransferFunds(
        numericAmount,
        accountId,
        toAccountId,
        description.trim() || 'Transfer antar dompet',
        { date: date || toLocalYYYYMMDD() }
      );
      if (transferred !== false) {
        showToast({
          type: 'success',
          title: 'Transfer Tercatat',
          message: `Transfer ${formatCurrencyIDR(numericAmount)} berhasil disimpan.`,
          duration: 3500,
        });
        onClose();
      }
      return;
    }

    const chosenCategory = category.trim() || categoryOptions[0] || 'Lainnya';
    const ok = onAddTransaction({
      date: date || toLocalYYYYMMDD(),
      accountId,
      type: kind,
      category: chosenCategory,
      description: description.trim() || chosenCategory,
      amount: numericAmount,
    });

    if (ok) {
      showToast({
        type: 'success',
        title: kind === 'expense' ? 'Pengeluaran Tercatat' : 'Pemasukan Tercatat',
        message: `${chosenCategory} sebesar ${formatCurrencyIDR(numericAmount)} disimpan.`,
        duration: 3500,
      });
      onClose();
    }
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="quick-tx-modal-title"
        className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 shadow-xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <div>
            <h2 id="quick-tx-modal-title" className="text-base font-bold text-slate-900">
              Catat Cepat
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Simpan transaksi harian tanpa meninggalkan halaman ini.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela Catat Cepat"
            className="min-h-[44px] min-w-[44px] sm:min-h-[38px] sm:min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {/* Segmented Type Selector */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg" role="group" aria-label="Jenis transaksi">
            {(
              [
                { id: 'expense', label: 'Pengeluaran', icon: ArrowUpRight },
                { id: 'income', label: 'Pemasukan', icon: ArrowDownLeft },
                { id: 'transfer', label: 'Transfer', icon: ArrowRightLeft },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = kind === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setKind(opt.id);
                    setErrorMsg(null);
                  }}
                  className={`min-h-[44px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {/* 1-Tap Routine Templates & Synced Custom Presets */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-600">
                Template 1-Ketuk
              </p>
              {onUpdateQuickAddPresets && numericAmount > 0 && accountId && (
                <button
                  type="button"
                  onClick={() => {
                    const label = (description.trim() || category || (kind === 'transfer' ? 'Transfer Cepat' : 'Transaksi')).slice(0, 28);
                    const next = upsertQuickAddTemplate(quickAddPresets, {
                      label,
                      mode: kind,
                      amount: numericAmount,
                      accountId,
                      toAccountId: kind === 'transfer' ? toAccountId : undefined,
                      category: kind === 'transfer' ? undefined : category,
                      description: description.trim() || label,
                    });
                    onUpdateQuickAddPresets(next);
                    showToast({
                      type: 'success',
                      title: 'Preset Tersimpan',
                      message: `Template "${label}" disimpan dan sinkron di semua perangkat.`,
                      duration: 2800,
                    });
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
                >
                  <BookmarkPlus className="h-3.5 w-3.5" />
                  <span>Simpan Preset</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {sortQuickAddTemplates(quickAddPresets)
                .filter((tpl) => tpl.mode === kind)
                .map((tpl) => (
                  <div
                    key={tpl.id}
                    className="inline-flex items-center rounded-lg border border-blue-200 bg-blue-50/70 overflow-hidden"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setAmountStr(formatThousandInput(tpl.amount));
                        if (tpl.accountId) setAccountId(tpl.accountId);
                        if (tpl.mode === 'transfer' && tpl.toAccountId) {
                          setToAccountId(tpl.toAccountId);
                        }
                        if (tpl.category) setCategory(tpl.category);
                        if (tpl.description) setDescription(tpl.description);
                        setErrorMsg(null);
                      }}
                      className="min-h-[40px] sm:min-h-[34px] px-2.5 py-1 text-xs font-semibold text-blue-800 hover:bg-blue-100 transition-colors cursor-pointer"
                    >
                      {tpl.label}{' '}
                      <span className="font-mono tabular-nums text-blue-700/80">
                        {tpl.amount >= 1000 ? `${Math.round(tpl.amount / 1000)}rb` : tpl.amount}
                      </span>
                    </button>
                    {onUpdateQuickAddPresets && (
                      <button
                        type="button"
                        aria-label={`Hapus preset ${tpl.label}`}
                        onClick={() => onUpdateQuickAddPresets(removeQuickAddTemplate(quickAddPresets, tpl.id))}
                        className="px-1.5 py-1 text-blue-600 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}

              {kind === 'expense' &&
                ONE_TAP_EXPENSE_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => {
                      setAmountStr(formatThousandInput(tpl.amount));
                      setDescription(tpl.description);
                      const matched = matchBestCategory(categoryOptions, tpl.categoryKeywords);
                      if (matched) setCategory(matched);
                      setErrorMsg(null);
                    }}
                    className="min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-300 text-xs font-semibold text-slate-700 hover:text-blue-700 transition-colors cursor-pointer"
                  >
                    {tpl.label}{' '}
                    <span className="font-mono tabular-nums text-slate-500">
                      {tpl.amount / 1000}rb
                    </span>
                  </button>
                ))}
            </div>
          </div>

          {/* Amount Input + Quick Tap Presets */}
          <div className="space-y-2">
            <label htmlFor="quick-tx-amount" className="block text-xs font-semibold text-slate-700">
              Nominal (Rp)
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                Rp
              </span>
              <input
                ref={amountInputRef}
                id="quick-tx-amount"
                type="text"
                inputMode="numeric"
                autoComplete="off"
                placeholder="0"
                value={amountStr}
                onChange={(e) => {
                  const parsed = parseAmountDigits(e.target.value);
                  setAmountStr(formatThousandInput(parsed));
                  if (errorMsg) setErrorMsg(null);
                }}
                className="w-full min-h-[48px] pl-10 pr-4 py-2.5 rounded-lg border border-slate-300 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/20 text-xl font-bold font-mono tabular-nums text-slate-900"
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_AMOUNT_PRESETS.map((preset) => (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => {
                    const nextVal = numericAmount + preset.value;
                    setAmountStr(formatThousandInput(nextVal));
                    setErrorMsg(null);
                  }}
                  className="px-2.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold font-mono tabular-nums text-slate-700 transition-colors cursor-pointer"
                >
                  +{preset.label}
                </button>
              ))}
              {numericAmount > 0 && (
                <button
                  type="button"
                  onClick={() => setAmountStr('')}
                  className="px-2 py-1.5 rounded-md text-xs font-semibold text-slate-500 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>
          </div>

          {/* Account & Category / Destination Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="quick-tx-account" className="block text-xs font-semibold text-slate-700 mb-1">
                {kind === 'transfer' ? 'Dari Dompet' : 'Dompet / Rekening'}
              </label>
              <select
                id="quick-tx-account"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({formatCurrencyIDR(acc.currentBalance)})
                  </option>
                ))}
              </select>
              {selectedAccount && (
                <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                  Saldo: {formatCurrencyIDR(selectedAccount.currentBalance)}
                </p>
              )}
            </div>

            {kind === 'transfer' ? (
              <div>
                <label htmlFor="quick-tx-to-account" className="block text-xs font-semibold text-slate-700 mb-1">
                  Ke Dompet
                </label>
                <select
                  id="quick-tx-to-account"
                  value={toAccountId}
                  onChange={(e) => setToAccountId(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatCurrencyIDR(acc.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label htmlFor="quick-tx-category" className="block text-xs font-semibold text-slate-700 mb-1">
                  Kategori
                </label>
                <select
                  id="quick-tx-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {categoryOptions.map((catName) => (
                    <option key={catName} value={catName}>
                      {catName}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {/* Note & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-3">
            <div>
              <label htmlFor="quick-tx-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                Catatan (opsional)
              </label>
              <input
                id="quick-tx-desc"
                type="text"
                placeholder={kind === 'transfer' ? 'Top up e-wallet / pindah kas' : 'Contoh: Kopi pagi, bensin...'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-lg border border-slate-300 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="quick-tx-date" className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal
              </label>
              <input
                id="quick-tx-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[42px] px-2.5 py-2 rounded-lg border border-slate-300 text-xs font-mono tabular-nums text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          {errorMsg && (
            <p role="alert" className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenFullForm();
              }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-700 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Form Lengkap (KPR/Struk)</span>
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                Simpan
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
