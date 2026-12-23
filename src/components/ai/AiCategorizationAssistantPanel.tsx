import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  AlertCircle,
  Check,
} from 'lucide-react';
import { CategoryNode, flattenCategoryHierarchy } from '../../categoryHierarchy';
import { CategoryBudget, Transaction } from '../../types';
import { formatterIDR } from '../../utils/formatters';
import { showToast } from '../../utils/toast';
import {
  proposeCategoriesBySimilarity,
  SimilarityConfidenceLevel,
} from '../../utils/categorySimilarityMatcher';

interface AiCategorizationAssistantPanelProps {
  transactions: Transaction[];
  budgets: CategoryBudget[];
  masterCategories?: CategoryNode[];
  onBatchUpdateCategories?: (updates: { id: string; category: string }[]) => void;
}

const CONFIDENCE_META: Record<
  SimilarityConfidenceLevel,
  { label: string; textClass: string }
> = {
  high: { label: 'Tinggi', textClass: 'text-emerald-700' },
  medium: { label: 'Sedang', textClass: 'text-amber-700' },
  low: { label: 'Rendah', textClass: 'text-slate-500' },
};

export const AiCategorizationAssistantPanel: React.FC<
  AiCategorizationAssistantPanelProps
> = ({ transactions, budgets, masterCategories = [], onBatchUpdateCategories }) => {
  const [isExpanded, setIsExpanded] = useState<boolean>(false);
  const [confidenceFilter, setConfidenceFilter] = useState<'all' | 'high'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [categoryOverrides, setCategoryOverrides] = useState<Record<string, string>>({});

  const analysis = useMemo(
    () => proposeCategoriesBySimilarity(transactions),
    [transactions]
  );

  // Build available category options grouped per transaction type
  const availableCategoriesByType = useMemo(() => {
    const baseByType: Record<string, Set<string>> = {
      expense: new Set([
        'Makanan & Minuman',
        'Transportasi',
        'Belanja Bulanan',
        'Utilitas & Tagihan',
        'Hiburan',
        'Kesehatan',
        'Pendidikan',
        'Cicilan / Pelunasan Utang',
      ]),
      income: new Set(['Gaji Utama', 'Sampingan', 'Bonus & THR', 'Hadiah']),
      saving: new Set(['Dana Darurat', 'Tabungan Berjangka']),
      investment: new Set(['Reksa Dana', 'Saham', 'Obligasi', 'Emas']),
    };

    budgets.forEach((b) => {
      if (b.category && baseByType[b.type]) {
        baseByType[b.type].add(b.category.trim());
      }
    });

    transactions.forEach((t) => {
      if (t.category && t.category.trim() && baseByType[t.type]) {
        const lower = t.category.trim().toLowerCase();
        if (!['lainnya', 'tanpa kategori', 'uncategorized', 'umum'].includes(lower)) {
          baseByType[t.type].add(t.category.trim());
        }
      }
    });

    if (masterCategories.length > 0) {
      flattenCategoryHierarchy(masterCategories).forEach((node) => {
        if (node.type === 'type' || !node.name) return;
        const targetKey =
          node.transactionType && baseByType[node.transactionType]
            ? node.transactionType
            : 'expense';
        baseByType[targetKey].add(node.name.trim());
      });
    }

    return {
      expense: Array.from(baseByType.expense).sort((a, b) => a.localeCompare(b, 'id-ID')),
      income: Array.from(baseByType.income).sort((a, b) => a.localeCompare(b, 'id-ID')),
      saving: Array.from(baseByType.saving).sort((a, b) => a.localeCompare(b, 'id-ID')),
      investment: Array.from(baseByType.investment).sort((a, b) => a.localeCompare(b, 'id-ID')),
    };
  }, [budgets, transactions, masterCategories]);

  // Pre-select strong matches whenever the unlabeled list updates
  useEffect(() => {
    const initialSelection = new Set<string>();
    analysis.proposals.forEach((p) => {
      if (p.proposedCategory && p.confidencePct >= 55) {
        initialSelection.add(p.transactionId);
      }
    });
    setSelectedIds(initialSelection);
  }, [analysis.proposals]);

  const visibleProposals = useMemo(() => {
    if (confidenceFilter === 'high') {
      return analysis.proposals.filter((p) => p.confidenceLevel === 'high');
    }
    return analysis.proposals;
  }, [analysis.proposals, confidenceFilter]);

  const getEffectiveCategory = useCallback(
    (txId: string, proposed: string | null) => {
      if (categoryOverrides[txId]) return categoryOverrides[txId];
      return proposed || '';
    },
    [categoryOverrides]
  );

  const actionableSelectedUpdates = useMemo(() => {
    const updates: { id: string; category: string }[] = [];
    analysis.proposals.forEach((p) => {
      if (!selectedIds.has(p.transactionId)) return;
      const chosen = getEffectiveCategory(p.transactionId, p.proposedCategory).trim();
      if (chosen) {
        updates.push({ id: p.transactionId, category: chosen });
      }
    });
    return updates;
  }, [analysis.proposals, selectedIds, getEffectiveCategory]);

  const toggleSelectOne = (txId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(txId)) next.delete(txId);
      else next.add(txId);
      return next;
    });
  };

  const allVisibleSelectableIds = useMemo(
    () =>
      visibleProposals
        .filter((p) => Boolean(getEffectiveCategory(p.transactionId, p.proposedCategory)))
        .map((p) => p.transactionId),
    [visibleProposals, getEffectiveCategory]
  );

  const isAllVisibleSelected =
    allVisibleSelectableIds.length > 0 &&
    allVisibleSelectableIds.every((id) => selectedIds.has(id));

  const handleToggleSelectAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (isAllVisibleSelected) {
        allVisibleSelectableIds.forEach((id) => next.delete(id));
      } else {
        allVisibleSelectableIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const handleApplyBatch = () => {
    if (actionableSelectedUpdates.length === 0 || !onBatchUpdateCategories) return;
    onBatchUpdateCategories(actionableSelectedUpdates);
    setCategoryOverrides({});
    showToast({
      type: 'success',
      title: 'Kategori Transaksi Diperbarui',
      message: `${actionableSelectedUpdates.length} transaksi berhasil dikategorikan berdasarkan pola histori.`,
    });
  };

  return (
    <section
      aria-label="AI Categorization Assistant"
      className="bg-white rounded-xl border border-slate-200 p-5 space-y-4"
    >
      {/* Compact Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-blue-600 shrink-0" />
            <h3 className="text-sm font-bold text-slate-900 tracking-tight">
              AI Categorization Assistant · Pencocokan Pola Deskripsi
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {analysis.totalUnlabeled === 0 ? (
              <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>Semua transaksi sudah memiliki kategori spesifik</span>
              </span>
            ) : (
              <>
                <span className="font-mono tabular-nums font-semibold text-slate-800">
                  {analysis.totalUnlabeled} transaksi belum berlabel
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {analysis.matchedCount} cocok dengan histori
                </span>
                {analysis.highConfidenceCount > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums text-emerald-700 font-semibold">
                      {analysis.highConfidenceCount} keyakinan tinggi
                    </span>
                  </>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {analysis.totalUnlabeled > 0 && (
            <button
              type="button"
              onClick={() => setIsExpanded((prev) => !prev)}
              aria-expanded={isExpanded}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
              <span>
                {isExpanded
                  ? 'Tutup Asisten'
                  : `Tinjau Usulan (${analysis.totalUnlabeled})`}
              </span>
              {isExpanded ? (
                <ChevronUp className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5 shrink-0" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Expandable Interactive Review Panel */}
      {isExpanded && analysis.totalUnlabeled > 0 && (
        <div className="border-t border-slate-200 pt-4 space-y-4">
          {/* Action & Filter Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div
                role="tablist"
                aria-label="Filter tingkat keyakinan usulan"
                className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={confidenceFilter === 'all'}
                  onClick={() => setConfidenceFilter('all')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    confidenceFilter === 'all'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Semua ({analysis.totalUnlabeled})
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={confidenceFilter === 'high'}
                  onClick={() => setConfidenceFilter('high')}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    confidenceFilter === 'high'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Keyakinan Tinggi ({analysis.highConfidenceCount})
                </button>
              </div>

              {allVisibleSelectableIds.length > 0 && (
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isAllVisibleSelected}
                    onChange={handleToggleSelectAllVisible}
                    className="h-4 w-4 rounded border-slate-300 accent-slate-900 cursor-pointer"
                  />
                  <span>Pilih semua yang siap diterapkan</span>
                </label>
              )}
            </div>

            <button
              type="button"
              disabled={actionableSelectedUpdates.length === 0 || !onBatchUpdateCategories}
              onClick={handleApplyBatch}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-200 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-700"
            >
              <Check className="h-3.5 w-3.5 shrink-0" />
              <span>Terapkan ({actionableSelectedUpdates.length} Perubahan)</span>
            </button>
          </div>

          {/* Proposals Review List */}
          {visibleProposals.length === 0 ? (
            <div className="py-6 px-4 text-center rounded-lg border border-dashed border-slate-200 text-xs text-slate-500">
              Tidak ada usulan pada filter keyakinan tinggi. Beralih ke tab &ldquo;Semua&rdquo; untuk memilih kategori secara manual atau meninjau kecocokan sedang.
            </div>
          ) : (
            <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden max-h-[380px] overflow-y-auto">
              {visibleProposals.map((item) => {
                const effectiveCategory = getEffectiveCategory(
                  item.transactionId,
                  item.proposedCategory
                );
                const isSelected = selectedIds.has(item.transactionId);
                const confMeta = CONFIDENCE_META[item.confidenceLevel];
                const typeOptions =
                  availableCategoriesByType[
                    item.type as keyof typeof availableCategoriesByType
                  ] || availableCategoriesByType.expense;

                return (
                  <div
                    key={item.transactionId}
                    className={`p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-colors ${
                      isSelected ? 'bg-slate-50/90' : 'bg-white hover:bg-slate-50/50'
                    }`}
                  >
                    {/* Left: Checkbox + Transaction Metadata + Historical Match Clue */}
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <input
                        type="checkbox"
                        aria-label={`Pilih transaksi ${item.description}`}
                        checked={isSelected}
                        disabled={!effectiveCategory}
                        onChange={() => toggleSelectOne(item.transactionId)}
                        className="mt-1 h-4 w-4 rounded border-slate-300 accent-slate-900 cursor-pointer disabled:cursor-not-allowed"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                          <span className="font-semibold text-slate-900 truncate max-w-md">
                            {item.description}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">
                            ·
                          </span>
                          <span className="font-mono tabular-nums font-bold text-slate-800">
                            {formatterIDR.format(item.amount)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                          <span className="font-mono tabular-nums">{item.date}</span>
                          <span aria-hidden="true">·</span>
                          <span>Saat ini: {item.currentCategory}</span>
                          {item.matchedExampleDescription ? (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="text-slate-600">
                                Pola serupa: &ldquo;{item.matchedExampleDescription}&rdquo;
                                {item.matchCount > 1 ? ` (${item.matchCount}x histori)` : ''}
                              </span>
                            </>
                          ) : (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-slate-500">
                                <AlertCircle className="h-3 w-3 shrink-0" />
                                <span>Belum ada histori deskripsi serupa, pilih kategori manual</span>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Right: Confidence Readout + Editable Category Selector */}
                    <div className="flex items-center justify-between lg:justify-end gap-3 pl-7 lg:pl-0 shrink-0">
                      <div className="text-right font-mono tabular-nums">
                        <div className={`text-xs font-bold ${confMeta.textClass}`}>
                          {item.proposedCategory ? `${item.confidencePct}%` : '-'}
                        </div>
                        <div className="text-xs font-sans text-slate-500">
                          {item.proposedCategory ? confMeta.label : 'Manual'}
                        </div>
                      </div>

                      <select
                        aria-label={`Usulan kategori untuk ${item.description}`}
                        value={effectiveCategory}
                        onChange={(e) => {
                          const nextVal = e.target.value;
                          setCategoryOverrides((prev) => ({
                            ...prev,
                            [item.transactionId]: nextVal,
                          }));
                          if (nextVal) {
                            setSelectedIds((prev) => new Set(prev).add(item.transactionId));
                          } else {
                            setSelectedIds((prev) => {
                              const next = new Set(prev);
                              next.delete(item.transactionId);
                              return next;
                            });
                          }
                        }}
                        className="w-48 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-900"
                      >
                        <option value="">-- Pilih Kategori --</option>
                        {item.proposedCategory &&
                          !typeOptions.includes(item.proposedCategory) && (
                            <option value={item.proposedCategory}>
                              {item.proposedCategory}
                            </option>
                          )}
                        {typeOptions.map((cat) => (
                          <option key={cat} value={cat}>
                            {cat}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
