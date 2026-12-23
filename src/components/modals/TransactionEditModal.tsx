import React, { useEffect, useMemo, useState } from 'react';
import { X, Save, AlertCircle, Pencil } from 'lucide-react';
import { Account, Transaction } from '../../types';
import {
  CategoryNode,
  resolveCategoryIdByName,
  resolveDisplayCategoryName,
} from '../../categoryHierarchy';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { formatCurrencyIDR } from '../../utils/formatters';
import {
  isTransactionDirectlyEditable,
  TransactionEditPatch,
} from '../../utils/transactionEditAndUndo';

interface TransactionEditModalProps {
  transaction: Transaction | null;
  accounts: Account[];
  masterCategories: CategoryNode[];
  onClose: () => void;
  onSave: (txId: string, patch: TransactionEditPatch) => { ok: boolean; error?: string };
}

function collectCategoriesByType(
  nodes: CategoryNode[],
  targetType: 'income' | 'expense' | 'saving'
): string[] {
  const result: string[] = [];
  const rootMatch =
    targetType === 'income'
      ? ['pendapatan', 'pemasukan', 'income']
      : targetType === 'saving'
      ? ['tabungan', 'saving', 'dana darurat']
      : ['pengeluaran', 'beban', 'expense'];

  const walk = (node: CategoryNode, matchedBranch: boolean) => {
    const lower = node.name.toLowerCase();
    const isTargetRoot =
      node.type === 'type' && rootMatch.some((kw) => lower.includes(kw));
    const inBranch = matchedBranch || isTargetRoot;
    if (inBranch && node.type !== 'type') {
      result.push(node.name);
    }
    if (node.children) {
      node.children.forEach((child) => walk(child, inBranch));
    }
  };

  nodes.forEach((n) => walk(n, false));
  return Array.from(new Set(result));
}

export const TransactionEditModal: React.FC<TransactionEditModalProps> = ({
  transaction,
  accounts,
  masterCategories,
  onClose,
  onSave,
}) => {
  const [date, setDate] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<'income' | 'expense' | 'saving'>('expense');
  const [category, setCategory] = useState('');
  const [amount, setAmount] = useState<number>(0);
  const [accountId, setAccountId] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!transaction) return;
    setDate(transaction.date || '');
    setDescription(transaction.description || '');
    setType(
      transaction.type === 'income' || transaction.type === 'saving'
        ? transaction.type
        : 'expense'
    );
    setCategory(
      resolveDisplayCategoryName(
        transaction.categoryId,
        transaction.category || '',
        masterCategories
      )
    );
    setAmount(Math.abs(transaction.amount || 0));
    setAccountId(transaction.accountId || accounts[0]?.id || '');
    setError(null);
  }, [transaction, accounts, masterCategories]);

  const categoryOptions = useMemo(() => {
    const list = collectCategoriesByType(masterCategories, type);
    if (category && !list.includes(category)) {
      return [category, ...list];
    }
    return list;
  }, [masterCategories, type, category]);

  if (!transaction) return null;

  const eligibility = isTransactionDirectlyEditable(transaction);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const resolvedCatId = resolveCategoryIdByName(category, masterCategories, type);
    const res = onSave(transaction.id, {
      date,
      description,
      type,
      category,
      categoryId: resolvedCatId,
      amount,
      accountId: accountId || undefined,
    });
    if (!res.ok) {
      setError(res.error || 'Gagal menyimpan perubahan transaksi.');
      return;
    }
    onClose();
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Edit Transaksi"
        className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-blue-500/20 text-blue-300">
              <Pencil className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold tracking-tight">Edit Transaksi</h3>
              <p className="text-xs text-slate-300">
                Saldo rekening &amp; catatan terkait akan otomatis disesuaikan secara atomik.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            aria-label="Tutup modal edit transaksi"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!eligibility.editable ? (
          <div className="p-5 space-y-4">
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-amber-900 text-xs leading-relaxed">
              <AlertCircle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
              <p>{eligibility.reason}</p>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
              >
                Mengerti
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-start gap-2">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-rose-600" />
                <span>{error}</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="nw-transactioneditmodal-block-text-xs-font-bold-text" className="block text-xs font-bold text-slate-700 mb-1">Tanggal</label>
                <input id="nw-transactioneditmodal-block-text-xs-font-bold-text"
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label htmlFor="nw-transactioneditmodal-block-text-xs-font-bold-text-2" className="block text-xs font-bold text-slate-700 mb-1">Jenis Transaksi</label>
                <select id="nw-transactioneditmodal-block-text-xs-font-bold-text-2"
                  value={type}
                  onChange={(e) => setType(e.target.value as 'income' | 'expense' | 'saving')}
                  disabled={Boolean(transaction.linkedDebtId)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                >
                  <option value="expense">Pengeluaran</option>
                  <option value="income">Pemasukan</option>
                  <option value="saving">Tabungan / Dana Darurat</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="nw-transactioneditmodal-block-text-xs-font-bold-text-3" className="block text-xs font-bold text-slate-700 mb-1">Deskripsi / Keterangan</label>
              <input id="nw-transactioneditmodal-block-text-xs-font-bold-text-3"
                type="text"
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contoh: Belanja mingguan, Gaji bulanan..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="nw-transactioneditmodal-block-text-xs-font-bold-text-4" className="block text-xs font-bold text-slate-700 mb-1">Kategori</label>
                <select id="nw-transactioneditmodal-block-text-xs-font-bold-text-4"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {categoryOptions.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nw-transactioneditmodal-block-text-xs-font-bold-text-5" className="block text-xs font-bold text-slate-700 mb-1">Nominal (Rp)</label>
                <FormattedNumberInput id="nw-transactioneditmodal-block-text-xs-font-bold-text-5"
                  value={amount}
                  onChange={(val) => setAmount(Number(val) || 0)}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            </div>

            <div>
              <label htmlFor="nw-transactioneditmodal-block-text-xs-font-bold-text-6" className="block text-xs font-bold text-slate-700 mb-1">Rekening / Dompet</label>
              <select id="nw-transactioneditmodal-block-text-xs-font-bold-text-6"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.name} ({formatCurrencyIDR(acc.currentBalance)})
                  </option>
                ))}
              </select>
            </div>

            {amount !== Math.abs(transaction.amount || 0) && (
              <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 font-medium">
                Selisih nominal:{' '}
                <strong className="font-mono">
                  {amount - Math.abs(transaction.amount || 0) >= 0 ? '+' : ''}
                  {formatCurrencyIDR(amount - Math.abs(transaction.amount || 0))}
                </strong>{' '}
                (saldo rekening &amp; neraca otomatis direkonsiliasi).
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer"
              >
                <Save className="h-3.5 w-3.5" />
                Simpan Perubahan
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
