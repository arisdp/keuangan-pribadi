import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  ArrowDownRight,
  ArrowUpRight,
  Calendar,
  Check,
  Coins,
  RefreshCw,
  RotateCcw,
  X,
} from 'lucide-react';
import { InvestmentAsset } from '../../types';
import { useEscapeClose } from '../../hooks/useEscapeClose';
import { formatCurrencyIDR } from '../../utils/formatters';
import { toLocalYYYYMMDD } from '../../utils/accountingEngine';
import { isGoldInvestmentAsset } from '../../utils/goldPricing';
import { showToast } from '../../utils/toast';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import {
  BatchPriceDraft,
  BatchPriceUpdateInput,
  computeBatchPricePreview,
  getActivePortfolioAssets,
} from '../../utils/portfolioValuationEngine';

export interface BatchInvestmentPriceModalProps {
  isOpen: boolean;
  onClose: () => void;
  investments: InvestmentAsset[];
  currentNetWorth: number;
  onApplyBatchUpdates: (
    updates: BatchPriceUpdateInput[],
    options: {
      date: string;
      note: string;
      recordNetWorthSnapshot: boolean;
    }
  ) => void;
  onNavigateToInvestments?: () => void;
}

export const BatchInvestmentPriceModal: React.FC<BatchInvestmentPriceModalProps> = ({
  isOpen,
  onClose,
  investments,
  currentNetWorth,
  onApplyBatchUpdates,
  onNavigateToInvestments,
}) => {
  const prefersReducedMotion = useReducedMotion();
  useEscapeClose(isOpen, onClose);

  const activeAssets = useMemo(() => getActivePortfolioAssets(investments), [investments]);
  const categories = useMemo(() => {
    const unique = Array.from(new Set(activeAssets.map((a) => a.category || 'Lainnya')));
    return ['Semua', ...unique];
  }, [activeAssets]);

  const [selectedCategory, setSelectedCategory] = useState<string>('Semua');
  const [evalDate, setEvalDate] = useState<string>(() => toLocalYYYYMMDD());
  const [evalNote, setEvalNote] = useState<string>('Evaluasi harga mingguan');
  const [recordSnapshot, setRecordSnapshot] = useState<boolean>(true);
  const [drafts, setDrafts] = useState<Record<string, BatchPriceDraft>>({});
  const [isFetchingGoldPrice, setIsFetchingGoldPrice] = useState<boolean>(false);

  const goldAssets = useMemo(
    () => activeAssets.filter((a) => isGoldInvestmentAsset(a)),
    [activeAssets]
  );

  const handleFetchMarketGoldPrice = async () => {
    if (goldAssets.length === 0 || isFetchingGoldPrice) return;
    setIsFetchingGoldPrice(true);
    try {
      const res = await fetch('/api/gold-price', { credentials: 'include' });
      if (!res.ok) throw new Error('Gagal memuat harga emas pasar.');
      const data = (await res.json()) as {
        buyPricePerGramIDR?: number;
        buybackPricePerGramIDR?: number;
        source?: string;
      };
      const buy = Number(data.buyPricePerGramIDR || 0);
      const buyback = Number(data.buybackPricePerGramIDR || 0);
      if (buy <= 0 || buyback <= 0) throw new Error('Data harga emas tidak valid.');

      setDrafts((prev) => {
        const next = { ...prev };
        for (const asset of goldAssets) {
          next[asset.id] = {
            ...(next[asset.id] || {}),
            unitPrice: buyback,
            marketBuyPrice: buy,
          };
        }
        return next;
      });
      setEvalNote(`Sinkronisasi harga emas pasar (${data.source || 'pasar'})`);
      showToast({
        type: 'success',
        title: 'Harga Emas Pasar Dimuat',
        message: `${goldAssets.length} aset emas diisi estimasi Beli ${formatCurrencyIDR(buy)}/g & Buyback ${formatCurrencyIDR(buyback)}/g. Tinjau lalu klik Terapkan.`,
        duration: 5000,
      });
    } catch {
      showToast({
        type: 'error',
        title: 'Gagal Mengambil Harga Emas',
        message: 'Layanan harga pasar sedang tidak terjangkau. Anda tetap dapat mengisi harga secara manual.',
      });
    } finally {
      setIsFetchingGoldPrice(false);
    }
  };

  // Reset form state each time modal opens
  useEffect(() => {
    if (!isOpen) return;
    setSelectedCategory('Semua');
    setEvalDate(toLocalYYYYMMDD());
    setEvalNote('Evaluasi harga mingguan');
    setRecordSnapshot(true);
    setDrafts({});
  }, [isOpen]);

  // Body scroll lock while open
  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  const preview = useMemo(
    () => computeBatchPricePreview(activeAssets, drafts),
    [activeAssets, drafts]
  );

  const visibleRows = useMemo(() => {
    if (selectedCategory === 'Semua') return preview.rows;
    return preview.rows.filter((r) => (r.asset.category || 'Lainnya') === selectedCategory);
  }, [preview.rows, selectedCategory]);

  const hasGoldInVisible = useMemo(
    () => visibleRows.some((r) => r.isGold),
    [visibleRows]
  );

  const handlePriceChange = (assetId: string, numValue: number, fallbackOld: number) => {
    setDrafts((prev) => {
      const existing = prev[assetId];
      return {
        ...prev,
        [assetId]: {
          unitPrice: numValue > 0 ? numValue : fallbackOld,
          marketBuyPrice: existing?.marketBuyPrice,
        },
      };
    });
  };

  const handleMarketBuyChange = (assetId: string, numValue: number, currentUnitPrice: number) => {
    setDrafts((prev) => {
      const existing = prev[assetId];
      return {
        ...prev,
        [assetId]: {
          unitPrice: existing?.unitPrice ?? currentUnitPrice,
          marketBuyPrice: numValue > 0 ? numValue : undefined,
        },
      };
    });
  };

  const handleSaveAll = (e: React.FormEvent) => {
    e.preventDefault();
    const updates: BatchPriceUpdateInput[] = preview.rows
      .filter((r) => r.hasChanged && r.newUnitPrice > 0)
      .map((r) => ({
        id: r.asset.id,
        newUnitPrice: r.newUnitPrice,
        newMarketBuyPrice: r.isGold ? r.newMarketBuyPrice : undefined,
      }));

    if (updates.length === 0) return;

    onApplyBatchUpdates(updates, {
      date: evalDate || toLocalYYYYMMDD(),
      note: evalNote.trim() || 'Evaluasi harga mingguan',
      recordNetWorthSnapshot: recordSnapshot,
    });
    onClose();
  };

  if (typeof document === 'undefined') return null;

  const projectedNetWorth = currentNetWorth + preview.totalDeltaValue;

  return createPortal(
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="batch-price-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0 : 0.16 }}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-[2px]"
            aria-hidden="true"
            onClick={onClose}
          />

          <motion.div
            initial={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 20, scale: 0.985 }
            }
            animate={
              prefersReducedMotion
                ? { opacity: 1 }
                : { opacity: 1, y: 0, scale: 1 }
            }
            exit={
              prefersReducedMotion
                ? { opacity: 0 }
                : { opacity: 0, y: 16, scale: 0.985 }
            }
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { type: 'spring', stiffness: 360, damping: 30, mass: 0.85 }
            }
            className="relative z-10 w-full sm:max-w-4xl max-h-[92dvh] sm:max-h-[88dvh] bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden text-slate-900"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-4 border-b border-slate-200 shrink-0">
              <div className="flex items-start gap-3 min-w-0">
                <div className="p-2 rounded-lg bg-blue-50 text-blue-700 shrink-0">
                  <Coins className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="batch-price-modal-title"
                    className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate"
                  >
                    Update Harga Portofolio Massal
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Perbarui harga buyback emas, saham, dan reksadana sekaligus dalam satu tabel evaluasi.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {goldAssets.length > 0 && (
                  <button
                    type="button"
                    onClick={handleFetchMarketGoldPrice}
                    disabled={isFetchingGoldPrice}
                    className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`h-3.5 w-3.5 shrink-0 ${isFetchingGoldPrice ? 'animate-spin' : ''}`}
                      aria-hidden="true"
                    />
                    <span>{isFetchingGoldPrice ? 'Memuat...' : 'Ambil Harga Emas Pasar'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Tutup Update Harga Massal"
                  className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors shrink-0 cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Valuation Metadata & Category Filter Bar */}
            {activeAssets.length > 0 && (
              <div className="px-4 sm:px-6 py-3 bg-slate-50/80 border-b border-slate-200 space-y-3 shrink-0">
                <div className="grid grid-cols-1 sm:grid-cols-[180px_1fr_auto] gap-2.5 items-end">
                  <div>
                    <label
                      htmlFor="batch-eval-date"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Tanggal Evaluasi
                    </label>
                    <div className="relative">
                      <Calendar
                        className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="batch-eval-date"
                        type="date"
                        value={evalDate}
                        onChange={(e) => setEvalDate(e.target.value)}
                        className="w-full min-h-[40px] pl-8 pr-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:border-blue-600"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="batch-eval-note"
                      className="block text-xs font-semibold text-slate-700 mb-1"
                    >
                      Catatan Evaluasi
                    </label>
                    <input
                      id="batch-eval-note"
                      type="text"
                      value={evalNote}
                      onChange={(e) => setEvalNote(e.target.value)}
                      placeholder="Contoh: Evaluasi mingguan, Harga penutupan Jumat"
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
                    />
                  </div>

                  {preview.changedCount > 0 && (
                    <button
                      type="button"
                      onClick={() => setDrafts({})}
                      className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      <span>Reset ({preview.changedCount})</span>
                    </button>
                  )}
                </div>

                {categories.length > 2 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    {categories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setSelectedCategory(cat)}
                        className={`shrink-0 min-h-[34px] px-3 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          selectedCategory === cat
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Main Scrollable Content */}
            <form
              id="batch-price-update-form"
              onSubmit={handleSaveAll}
              className="flex-1 overflow-y-auto px-4 sm:px-6 py-4"
            >
              {activeAssets.length === 0 ? (
                <div className="py-10 px-4 text-center space-y-2.5 border border-slate-200 rounded-xl bg-slate-50">
                  <p className="text-sm font-semibold text-slate-900">
                    Belum ada aset investasi aktif di portofolio
                  </p>
                  <p className="text-xs text-slate-600 max-w-md mx-auto">
                    Catat pembelian emas, saham, atau reksadana terlebih dahulu agar Anda dapat memperbarui harga pasar seluruh portofolio dalam satu tabel.
                  </p>
                  {onNavigateToInvestments && (
                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onNavigateToInvestments();
                        }}
                        className="min-h-[42px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                      >
                        Buka Investasi &amp; Portofolio
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <>
                  {/* Desktop Single-Table Editor */}
                  <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                          <th className="py-2.5 px-3.5">Aset &amp; Kuantitas</th>
                          <th className="py-2.5 px-3 text-right">Harga Tercatat</th>
                          <th className="py-2.5 px-3">Harga Pasar / Buyback Baru</th>
                          {hasGoldInVisible && (
                            <th className="py-2.5 px-3">Harga Beli Emas (Opsional)</th>
                          )}
                          <th className="py-2.5 px-3.5 text-right">Dampak &amp; Nilai Baru</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {visibleRows.map((row) => {
                          const draft = drafts[row.asset.id];
                          const unitInputVal =
                            draft?.unitPrice !== undefined
                              ? String(draft.unitPrice)
                              : String(row.oldUnitPrice);
                          const buyInputVal =
                            draft?.marketBuyPrice !== undefined
                              ? String(draft.marketBuyPrice)
                              : row.oldMarketBuyPrice
                                ? String(row.oldMarketBuyPrice)
                                : '';

                          return (
                            <tr
                              key={row.asset.id}
                              className={`transition-colors ${
                                row.hasChanged ? 'bg-blue-50/35' : 'hover:bg-slate-50/70'
                              }`}
                            >
                              <td className="py-3 px-3.5 align-middle">
                                <div className="font-semibold text-xs text-slate-900">
                                  {row.asset.name}
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                                  {row.asset.category} · {row.units.toLocaleString('id-ID')}{' '}
                                  {row.unitName}
                                </div>
                              </td>

                              <td className="py-3 px-3 text-right align-middle">
                                <div className="text-xs font-mono tabular-nums font-semibold text-slate-800">
                                  {formatCurrencyIDR(row.oldUnitPrice)}
                                </div>
                                {row.lastUpdatedDate && (
                                  <div className="text-xs text-slate-500 font-mono mt-0.5">
                                    {row.lastUpdatedDate}
                                  </div>
                                )}
                              </td>

                              <td className="py-3 px-3 align-middle">
                                <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15 max-w-[190px]">
                                  <span className="text-xs font-mono text-slate-400">Rp</span>
                                  <FormattedNumberInput
                                    aria-label={`Harga baru ${row.asset.name}`}
                                    value={unitInputVal}
                                    onChange={(_raw, numVal) =>
                                      handlePriceChange(row.asset.id, numVal, row.oldUnitPrice)
                                    }
                                    className="w-full bg-transparent text-xs font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                                  />
                                </div>
                              </td>

                              {hasGoldInVisible && (
                                <td className="py-3 px-3 align-middle">
                                  {row.isGold ? (
                                    <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white focus-within:border-blue-600 max-w-[180px]">
                                      <span className="text-xs font-mono text-slate-400">Rp</span>
                                      <FormattedNumberInput
                                        aria-label={`Harga beli pasar ${row.asset.name}`}
                                        value={buyInputVal}
                                        onChange={(_raw, numVal) =>
                                          handleMarketBuyChange(
                                            row.asset.id,
                                            numVal,
                                            row.newUnitPrice
                                          )
                                        }
                                        placeholder="Opsional"
                                        className="w-full bg-transparent text-xs font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                                      />
                                    </div>
                                  ) : (
                                    <span className="text-xs text-slate-400">Khusus emas</span>
                                  )}
                                </td>
                              )}

                              <td className="py-3 px-3.5 text-right align-middle">
                                <div className="text-xs font-mono tabular-nums font-bold text-slate-900">
                                  {formatCurrencyIDR(row.newValuation)}
                                </div>
                                {row.hasChanged ? (
                                  <div
                                    className={`text-xs font-mono tabular-nums font-semibold mt-0.5 ${
                                      row.deltaValue >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                    }`}
                                  >
                                    {row.deltaValue >= 0 ? '+' : ''}
                                    {formatCurrencyIDR(row.deltaValue)} (
                                    {row.deltaPct >= 0 ? '+' : ''}
                                    {row.deltaPct.toFixed(2)}%)
                                  </div>
                                ) : (
                                  <div className="text-xs text-slate-400 mt-0.5">Tetap</div>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Stacked Bulk Price Rows */}
                  <div className="md:hidden border border-slate-200 rounded-xl divide-y divide-slate-200 overflow-hidden bg-white">
                    {visibleRows.map((row) => {
                      const draft = drafts[row.asset.id];
                      const unitInputVal =
                        draft?.unitPrice !== undefined
                          ? String(draft.unitPrice)
                          : String(row.oldUnitPrice);
                      const buyInputVal =
                        draft?.marketBuyPrice !== undefined
                          ? String(draft.marketBuyPrice)
                          : row.oldMarketBuyPrice
                            ? String(row.oldMarketBuyPrice)
                            : '';

                      return (
                        <div
                          key={row.asset.id}
                          className={`p-3.5 space-y-2.5 ${
                            row.hasChanged ? 'bg-blue-50/35' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-slate-900 break-words">
                                {row.asset.name}
                              </p>
                              <p className="text-xs text-slate-500 font-mono tabular-nums">
                                {row.asset.category} · {row.units.toLocaleString('id-ID')}{' '}
                                {row.unitName}
                              </p>
                            </div>
                            <div className="text-right shrink-0">
                              <p className="text-xs font-mono tabular-nums font-bold text-slate-900">
                                {formatCurrencyIDR(row.newValuation)}
                              </p>
                              {row.hasChanged && (
                                <p
                                  className={`text-xs font-mono tabular-nums font-semibold ${
                                    row.deltaValue >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                  }`}
                                >
                                  {row.deltaValue >= 0 ? '+' : ''}
                                  {formatCurrencyIDR(row.deltaValue)}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-1 gap-2">
                            <div>
                              <label className="block text-xs font-medium text-slate-600 mb-1">
                                {row.isGold
                                  ? 'Harga Buyback / Jual Baru'
                                  : 'Harga Pasar / Unit Baru'}{' '}
                                (lama: {formatCurrencyIDR(row.oldUnitPrice)})
                              </label>
                              <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white focus-within:border-blue-600">
                                <span className="text-xs font-mono text-slate-400">Rp</span>
                                <FormattedNumberInput
                                  value={unitInputVal}
                                  onChange={(_raw, numVal) =>
                                    handlePriceChange(row.asset.id, numVal, row.oldUnitPrice)
                                  }
                                  className="w-full bg-transparent text-sm font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                                />
                              </div>
                            </div>

                            {row.isGold && (
                              <div>
                                <label htmlFor="nw-batchinvestmentpricemodal-block-text-xs-font-medium-te" className="block text-xs font-medium text-slate-600 mb-1">
                                  Harga Beli Pasar Emas (opsional)
                                </label>
                                <div className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white focus-within:border-blue-600">
                                  <span className="text-xs font-mono text-slate-400">Rp</span>
                                  <FormattedNumberInput id="nw-batchinvestmentpricemodal-block-text-xs-font-medium-te"
                                    value={buyInputVal}
                                    onChange={(_raw, numVal) =>
                                      handleMarketBuyChange(
                                        row.asset.id,
                                        numVal,
                                        row.newUnitPrice
                                      )
                                    }
                                    placeholder="Opsional"
                                    className="w-full bg-transparent text-sm font-mono tabular-nums font-semibold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </form>

            {/* Aggregate Impact Summary + Sticky Footer */}
            {activeAssets.length > 0 && (
              <div className="px-4 sm:px-6 py-3.5 border-t border-slate-200 bg-slate-50 space-y-3 shrink-0">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                  <div>
                    <span className="text-slate-500 block">Nilai Portofolio</span>
                    <span className="font-mono tabular-nums font-bold text-slate-900">
                      {formatCurrencyIDR(preview.totalOldValuation)} &rarr;{' '}
                      {formatCurrencyIDR(preview.totalNewValuation)}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Perubahan Valuasi</span>
                    <span
                      className={`font-mono tabular-nums font-bold inline-flex items-center gap-1 ${
                        preview.totalDeltaValue >= 0 ? 'text-emerald-700' : 'text-rose-700'
                      }`}
                    >
                      {preview.totalDeltaValue >= 0 ? (
                        <ArrowUpRight className="h-3.5 w-3.5" />
                      ) : (
                        <ArrowDownRight className="h-3.5 w-3.5" />
                      )}
                      {preview.totalDeltaValue >= 0 ? '+' : ''}
                      {formatCurrencyIDR(preview.totalDeltaValue)} (
                      {preview.totalDeltaPct >= 0 ? '+' : ''}
                      {preview.totalDeltaPct.toFixed(2)}%)
                    </span>
                  </div>
                  <div className="sm:text-right">
                    <span className="text-slate-500 block">Proyeksi Kekayaan Bersih</span>
                    <span className="font-mono tabular-nums font-bold text-blue-700">
                      {formatCurrencyIDR(projectedNetWorth)}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/80">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={recordSnapshot}
                      onChange={(e) => setRecordSnapshot(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Simpan snapshot Kekayaan Bersih otomatis</span>
                  </label>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={onClose}
                      className="min-h-[42px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      Batal
                    </button>
                    <button
                      type="submit"
                      form="batch-price-update-form"
                      disabled={preview.changedCount === 0}
                      className="min-h-[42px] px-5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Check className="h-4 w-4" />
                      <span>
                        Simpan Semua Harga
                        {preview.changedCount > 0 ? ` (${preview.changedCount})` : ''}
                      </span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
};
