import React, { useState } from 'react';
import { Account, CategoryBudget, Transaction, TransactionType } from '../../types';
import { CategoryNode, flattenCategoryHierarchy } from '../../categoryHierarchy';
import { apiFetch } from '../../api/httpCore';
import { logger } from '../../utils/logger';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';

export interface ParsedNaturalTransactionPatch {
  type?: TransactionType;
  amount?: string;
  description?: string;
  category?: string;
  accountId?: string;
  date?: string;
}

export interface TransactionNaturalInputBarProps {
  accounts: Account[];
  budgets: CategoryBudget[];
  transactions: Transaction[];
  masterCategories?: CategoryNode[];
  onApplyParsedTransaction: (patch: ParsedNaturalTransactionPatch) => void;
}

export const TransactionNaturalInputBar: React.FC<TransactionNaturalInputBarProps> = ({
  accounts,
  budgets,
  transactions,
  masterCategories = [],
  onApplyParsedTransaction,
}) => {
  const [showNaturalLanguageInput, setShowNaturalLanguageInput] = useState<boolean>(false);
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
      const budgetCategories = budgets.map((b) => b.category);
      const historyCategories = Array.from(
        new Set(transactions.map((t) => t.category).filter(Boolean))
      );
      const masterCatNames = masterCategories
        ? flattenCategoryHierarchy(masterCategories)
            .filter((c) => c.type === 'item')
            .map((c) => c.name)
        : [];
      const combinedCategories = Array.from(
        new Set([
          ...budgetCategories,
          ...historyCategories,
          ...masterCatNames,
          'Makanan',
          'Transportasi',
          'Hiburan',
          'Utilitas & Tagihan',
          'Belanja Bulanan',
          'Gaji Utama',
        ])
      );

      const res = await apiFetch('/api/parse-natural-transaction', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          promptText: naturalLanguageInput,
          availableAccounts: accounts.map((a) => ({ id: a.id, name: a.name, type: a.type })),
          availableCategories: combinedCategories,
        }),
      });

      if (!res.ok) {
        if (res.status === 401) {
          throw new Error(
            'Sesi login telah berakhir. Silakan login kembali untuk menggunakan asisten AI.'
          );
        }
        if (res.status === 429) {
          throw new Error(
            'Terlalu banyak permintaan AI dalam waktu singkat. Coba lagi beberapa menit lagi.'
          );
        }
        throw new Error(`Gagal memproses AI (${res.status})`);
      }

      const data = await res.json();
      const parsedAmount = Number(data.amount);
      const isFallback = Boolean(data.isFallback);
      const needsManualAmount =
        Boolean(data.needsManualAmount) || !Number.isFinite(parsedAmount) || parsedAmount <= 0;

      const patch: ParsedNaturalTransactionPatch = {
        amount: Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount.toString() : '',
      };
      if (data.type && ['expense', 'income', 'saving', 'investment'].includes(data.type)) {
        patch.type = data.type as TransactionType;
      }
      if (data.description) {
        patch.description = data.description;
      }
      if (data.category) {
        patch.category = data.category;
      }
      if (data.accountId && accounts.some((a) => a.id === data.accountId)) {
        patch.accountId = data.accountId;
      }
      if (data.date) {
        patch.date = data.date;
      }
      onApplyParsedTransaction(patch);

      setNaturalTxParseIsFallback(isFallback || needsManualAmount);
      setNaturalTxParseNotice(
        data.explanation ||
          (needsManualAmount
            ? 'Nominal belum terdeteksi dari teks. Harap masukkan nominal transaksi secara manual sebelum menyimpan.'
            : 'Form transaksi berhasil diisi secara otomatis. Silakan periksa atau langsung simpan.')
      );
    } catch {
      logger.error('Natural language parse failed');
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

      const patch: ParsedNaturalTransactionPatch = {
        amount: extractedAmt > 0 ? extractedAmt.toString() : '',
        description: naturalLanguageInput,
      };
      if (
        text.includes('gaji') ||
        text.includes('dapat') ||
        text.includes('masuk') ||
        text.includes('terima')
      ) {
        patch.type = 'income';
      }
      onApplyParsedTransaction(patch);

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

  return (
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
  );
};
