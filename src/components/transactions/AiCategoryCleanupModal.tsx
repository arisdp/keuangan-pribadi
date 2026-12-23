import React, { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { CategoryBudget, Transaction } from '../../types';
import { CategoryNode, flattenCategoryHierarchy } from '../../categoryHierarchy';
import { apiFetch } from '../../api/httpCore';
import { logger } from '../../utils/logger';

interface CleanupSuggestionItem {
  id: string;
  originalCategory: string;
  suggestedCategory: string;
  confidence: string;
  reason: string;
  selected: boolean;
}

export interface AiCategoryCleanupModalProps {
  isOpen: boolean;
  onClose: () => void;
  transactions: Transaction[];
  uncategorizedTransactions: Transaction[];
  budgets: CategoryBudget[];
  masterCategories?: CategoryNode[];
  formatterIDR: Intl.NumberFormat;
  onBatchUpdateCategories?: (updates: { id: string; category: string }[]) => void;
}

export const AiCategoryCleanupModal: React.FC<AiCategoryCleanupModalProps> = ({
  isOpen,
  onClose,
  transactions,
  uncategorizedTransactions,
  budgets,
  masterCategories,
  formatterIDR,
  onBatchUpdateCategories,
}) => {
  const [isAnalyzingCleanup, setIsAnalyzingCleanup] = useState<boolean>(false);
  const [cleanupSuggestions, setCleanupSuggestions] = useState<CleanupSuggestionItem[]>([]);
  const [cleanupSuccessNotice, setCleanupSuccessNotice] = useState<string | null>(null);
  const hasAutoTriggeredRef = useRef<boolean>(false);

  const handleRunCleanupAI = useCallback(async () => {
    if (uncategorizedTransactions.length === 0) return;
    setIsAnalyzingCleanup(true);
    setCleanupSuccessNotice(null);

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
          'Kesehatan',
        ])
      );

      const res = await apiFetch('/api/suggest-category-cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          uncategorizedTransactions: uncategorizedTransactions.map((t) => ({
            id: t.id,
            description: t.description,
            amount: t.amount,
            type: t.type,
            category: t.category,
            date: t.date,
          })),
          availableCategories: combinedCategories,
        }),
      });

      if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
      const data = await res.json();

      if (data.suggestions && Array.isArray(data.suggestions)) {
        const mapped: CleanupSuggestionItem[] = data.suggestions.map(
          (s: Record<string, unknown>) => ({
            id: String(s.id ?? ''),
            originalCategory: String(s.originalCategory || 'Lainnya'),
            suggestedCategory: String(s.suggestedCategory || 'Umum'),
            confidence: String(s.confidence || 'high'),
            reason: String(
              s.reason || 'Berdasarkan analisis kata kunci deskripsi transaksi.'
            ),
            selected: true,
          })
        );
        setCleanupSuggestions(mapped);
      } else {
        setCleanupSuggestions([]);
      }
    } catch {
      logger.error('AI category cleanup failed');
      const fallbackSuggestions: CleanupSuggestionItem[] = uncategorizedTransactions.map((t) => {
        const desc = t.description.toLowerCase();
        let cat = 'Lainnya';
        if (
          desc.includes('kopi') ||
          desc.includes('makan') ||
          desc.includes('nasi') ||
          desc.includes('resto') ||
          desc.includes('cafe')
        ) {
          cat = 'Makanan & Minuman';
        } else if (
          desc.includes('bensin') ||
          desc.includes('gojek') ||
          desc.includes('grab') ||
          desc.includes('parkir') ||
          desc.includes('tol')
        ) {
          cat = 'Transportasi';
        } else if (
          desc.includes('listrik') ||
          desc.includes('air') ||
          desc.includes('wifi') ||
          desc.includes('indihome') ||
          desc.includes('pulsa')
        ) {
          cat = 'Utilitas & Tagihan';
        } else if (
          desc.includes('supermarket') ||
          desc.includes('alfamart') ||
          desc.includes('indomaret') ||
          desc.includes('belanja')
        ) {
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
  }, [budgets, masterCategories, transactions, uncategorizedTransactions]);

  useEffect(() => {
    if (!isOpen) {
      hasAutoTriggeredRef.current = false;
      return;
    }
    if (
      !hasAutoTriggeredRef.current &&
      cleanupSuggestions.length === 0 &&
      uncategorizedTransactions.length > 0 &&
      !isAnalyzingCleanup
    ) {
      hasAutoTriggeredRef.current = true;
      void handleRunCleanupAI();
    }
  }, [
    cleanupSuggestions.length,
    handleRunCleanupAI,
    isAnalyzingCleanup,
    isOpen,
    uncategorizedTransactions.length,
  ]);

  if (!isOpen) return null;

  const handleApplyCleanupBatch = () => {
    const selectedUpdates = cleanupSuggestions
      .filter((s) => s.selected)
      .map((s) => ({ id: s.id, category: s.suggestedCategory }));

    if (selectedUpdates.length > 0 && onBatchUpdateCategories) {
      onBatchUpdateCategories(selectedUpdates);
      setCleanupSuccessNotice(
        `Berhasil memperbarui ${selectedUpdates.length} kategori transaksi secara otomatis!`
      );
      setCleanupSuggestions([]);
      setTimeout(() => {
        onClose();
        setCleanupSuccessNotice(null);
      }, 1600);
    }
  };

  return (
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
            type="button"
            onClick={onClose}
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
                <p className="font-bold text-slate-800 text-sm">
                  AI Gemini Sedang Menganalisis Transaksi...
                </p>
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
                type="button"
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
                    checked={cleanupSuggestions.every((s) => s.selected)}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setCleanupSuggestions((prev) =>
                        prev.map((s) => ({ ...s, selected: checked }))
                      );
                    }}
                    className="rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer"
                  />
                  <span>
                    Pilih Semua ({cleanupSuggestions.filter((s) => s.selected).length} dari{' '}
                    {cleanupSuggestions.length} Transaksi)
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleRunCleanupAI}
                  className="flex items-center gap-1 text-xs text-blue-700 hover:text-blue-800 font-bold cursor-pointer"
                >
                  <RefreshCw className="h-3 w-3" />
                  Analisis Ulang
                </button>
              </div>

              <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
                {cleanupSuggestions.map((item, idx) => {
                  const originalTx = transactions.find((t) => t.id === item.id);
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
                              setCleanupSuggestions((prev) =>
                                prev.map((s) =>
                                  s.id === item.id ? { ...s, selected: checked } : s
                                )
                              );
                            }}
                            className="mt-1 rounded border-slate-300 text-blue-600 focus:ring-blue-500 h-4 w-4 cursor-pointer shrink-0"
                          />

                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-extrabold text-xs text-slate-800">
                                {originalTx.description || 'Tanpa Keterangan'}
                              </span>
                              <span className="font-mono font-bold text-xs text-slate-600">
                                {formatterIDR.format(originalTx.amount)}
                              </span>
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
            onClick={onClose}
            className="px-4 py-2 max-sm:min-h-[44px] bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold rounded-xl transition cursor-pointer text-xs"
          >
            Batal
          </button>

          {cleanupSuggestions.length > 0 && (
            <button
              type="button"
              onClick={handleApplyCleanupBatch}
              disabled={cleanupSuggestions.filter((s) => s.selected).length === 0}
              className="px-5 py-2 max-sm:min-h-[44px] bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-bold rounded-xl transition cursor-pointer text-xs flex items-center gap-1.5"
            >
              <CheckCircle2 className="h-4 w-4" />
              Terapkan ({cleanupSuggestions.filter((s) => s.selected).length} Perubahan)
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
