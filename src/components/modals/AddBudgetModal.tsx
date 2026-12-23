import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Plus, AlertCircle, Search } from 'lucide-react';
import { CategoryNode } from '../../categoryHierarchy';
import { CategoryBudget, Transaction } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { formatterIDR } from '../../utils/formatters';
import { showToast } from '../../utils/toast';
import { getUnbudgetedCategorySuggestions } from '../../utils/spendingBreakdown';

interface AddBudgetModalProps {
  isOpen: boolean;
  onClose: () => void;
  budgets: CategoryBudget[];
  transactions: Transaction[];
  masterCategories?: CategoryNode[];
  onAddBudgetCategory: (
    category: string,
    type: 'expense' | 'saving' | 'investment',
    limit: number
  ) => void;
}

export const AddBudgetModal: React.FC<AddBudgetModalProps> = ({
  isOpen,
  onClose,
  budgets,
  transactions,
  masterCategories = [],
  onAddBudgetCategory,
}) => {
  const [categoryName, setCategoryName] = useState('');
  const [budgetType, setBudgetType] = useState<'expense' | 'saving' | 'investment'>('expense');
  const [limitValue, setLimitValue] = useState<string>('');
  const [validationError, setValidationError] = useState<string>('');

  const categoryInputRef = useRef<HTMLInputElement | null>(null);
  const limitInputContainerRef = useRef<HTMLDivElement | null>(null);

  // Reset transient form state and focus input when opened
  useEffect(() => {
    if (!isOpen) return;
    setCategoryName('');
    setBudgetType('expense');
    setLimitValue('');
    setValidationError('');

    const timer = window.setTimeout(() => {
      categoryInputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  // Close on Escape key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const unbudgetedSuggestions = useMemo(
    () =>
      getUnbudgetedCategorySuggestions(
        masterCategories,
        transactions,
        budgets,
        budgetType
      ),
    [masterCategories, transactions, budgets, budgetType]
  );

  const filteredSuggestions = useMemo(() => {
    const query = categoryName.trim().toLowerCase();
    if (!query) return unbudgetedSuggestions.slice(0, 12);
    return unbudgetedSuggestions
      .filter((item) => item.name.toLowerCase().includes(query))
      .slice(0, 12);
  }, [unbudgetedSuggestions, categoryName]);

  const trimmedName = categoryName.trim();

  const isDuplicateCategory = useMemo(() => {
    if (!trimmedName) return false;
    return budgets.some(
      (b) => b.category.trim().toLowerCase() === trimmedName.toLowerCase()
    );
  }, [budgets, trimmedName]);

  const matchedSuggestion = useMemo(() => {
    if (!trimmedName) return null;
    return (
      unbudgetedSuggestions.find(
        (s) => s.name.toLowerCase() === trimmedName.toLowerCase()
      ) || null
    );
  }, [unbudgetedSuggestions, trimmedName]);

  if (!isOpen) return null;

  const handleSelectSuggestion = (name: string) => {
    setCategoryName(name);
    setValidationError('');
    // Focus limit field smoothly after picking a category
    window.setTimeout(() => {
      const inputEl = limitInputContainerRef.current?.querySelector('input');
      inputEl?.focus();
    }, 20);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numericLimit = Number(limitValue);

    if (!trimmedName) {
      setValidationError('Nama kategori wajib diisi atau dipilih dari daftar.');
      categoryInputRef.current?.focus();
      return;
    }

    if (isDuplicateCategory) {
      setValidationError(
        `Kategori "${trimmedName}" sudah memiliki anggaran. Ubah batasnya langsung pada daftar anggaran.`
      );
      return;
    }

    if (!Number.isFinite(numericLimit) || numericLimit <= 0) {
      setValidationError('Masukkan batas limit bulanan lebih besar dari Rp 0.');
      return;
    }

    onAddBudgetCategory(trimmedName, budgetType, numericLimit);
    showToast({
      type: 'success',
      title: 'Anggaran Bulanan Ditambahkan',
      message: `Batas ${formatterIDR.format(numericLimit)} untuk "${trimmedName}" berhasil disimpan.`,
    });
    onClose();
  };

  return (
    <div
      role="presentation"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-budget-modal-title"
        className="w-full max-w-lg rounded-xl bg-white border border-slate-200 shadow-lg overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 px-6 py-5 border-b border-slate-200">
          <div>
            <h2
              id="add-budget-modal-title"
              className="text-base font-bold text-slate-900 tracking-tight"
            >
              Tambah Anggaran Bulanan
            </h2>
            <p className="text-xs text-slate-500 mt-1">
              Pilih kategori yang belum dianggarkan atau ketik nama kategori baru untuk menetapkan batas bulanan.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal Tambah Anggaran"
            className="p-2 -mr-1 -mt-1 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Segmented Budget Type Selector (Defaults to Spending / Expense) */}
          <div className="space-y-1.5">
            <span className="block text-xs font-semibold text-slate-700">
              Jenis Anggaran
            </span>
            <div
              role="radiogroup"
              aria-label="Jenis anggaran"
              className="grid grid-cols-3 gap-1 p-1 bg-slate-100 rounded-lg"
            >
              {(
                [
                  { id: 'expense', label: 'Pengeluaran' },
                  { id: 'saving', label: 'Tabungan' },
                  { id: 'investment', label: 'Investasi' },
                ] as const
              ).map((option) => (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={budgetType === option.id}
                  onClick={() => {
                    setBudgetType(option.id);
                    setValidationError('');
                  }}
                  className={`py-2 px-3 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                    budgetType === option.id
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          {/* Category Input (Type Custom OR Filter Existing) */}
          <div className="space-y-2">
            <label
              htmlFor="add-budget-category-input"
              className="block text-xs font-semibold text-slate-700"
            >
              Kategori {budgetType === 'expense' ? 'Pengeluaran' : budgetType === 'saving' ? 'Tabungan' : 'Investasi'}
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500" />
              <input
                ref={categoryInputRef}
                id="add-budget-category-input"
                type="text"
                value={categoryName}
                onChange={(e) => {
                  setCategoryName(e.target.value);
                  setValidationError('');
                }}
                placeholder="Ketik kategori baru (mis. Pendidikan) atau pilih di bawah..."
                className={`w-full rounded-lg border pl-9 pr-3 py-2.5 text-sm text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 transition-colors ${
                  isDuplicateCategory
                    ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500'
                    : 'border-slate-300 bg-white focus:ring-slate-900'
                }`}
              />
            </div>

            {isDuplicateCategory && (
              <div className="flex items-start gap-2 text-xs text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  Kategori &ldquo;{trimmedName}&rdquo; sudah terdaftar pada anggaran Anda.
                </span>
              </div>
            )}

            {/* Quick-Pick Unbudgeted Existing Categories */}
            {filteredSuggestions.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Pilih dari kategori yang belum dianggarkan:</span>
                  <span className="font-mono tabular-nums">
                    {filteredSuggestions.length} opsi
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto py-0.5">
                  {filteredSuggestions.map((item) => {
                    const isSelected =
                      trimmedName.toLowerCase() === item.name.toLowerCase();
                    return (
                      <button
                        key={item.name}
                        type="button"
                        onClick={() => handleSelectSuggestion(item.name)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 ${
                          isSelected
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100 hover:border-slate-300'
                        }`}
                      >
                        <span>{item.name}</span>
                        {item.recentMonthlyAvg > 0 && (
                          <span
                            className={`font-mono tabular-nums text-xs ${
                              isSelected ? 'text-slate-300' : 'text-slate-500'
                            }`}
                          >
                            · ~{formatterIDR.format(item.recentMonthlyAvg)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Monthly Limit Field */}
          <div className="space-y-1.5" ref={limitInputContainerRef}>
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="add-budget-limit-input"
                className="block text-xs font-semibold text-slate-700"
              >
                Batas Anggaran Bulanan (IDR)
              </label>
              {matchedSuggestion && matchedSuggestion.recentMonthlyAvg > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setLimitValue(String(matchedSuggestion.recentMonthlyAvg));
                    setValidationError('');
                  }}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-900 underline underline-offset-2 cursor-pointer whitespace-nowrap"
                >
                  Gunakan rata-rata ({formatterIDR.format(matchedSuggestion.recentMonthlyAvg)})
                </button>
              )}
            </div>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-500">
                Rp
              </span>
              <FormattedNumberInput
                id="add-budget-limit-input"
                value={limitValue}
                onChange={(raw) => {
                  setLimitValue(raw);
                  setValidationError('');
                }}
                placeholder="Contoh: 1.500.000"
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2.5 text-sm font-mono tabular-nums font-semibold text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-slate-900"
              />
            </div>
            {matchedSuggestion && matchedSuggestion.currentMonthSpent > 0 && (
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                Realisasi bulan berjalan: {formatterIDR.format(matchedSuggestion.currentMonthSpent)}
              </p>
            )}
          </div>

          {/* Validation Error Banner */}
          {validationError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-rose-700 mt-0.5" />
              <span>{validationError}</span>
            </div>
          )}

          {/* Footer Actions */}
          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={isDuplicateCategory}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Simpan Anggaran</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
