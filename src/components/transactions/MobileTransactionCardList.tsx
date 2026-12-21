import React from 'react';
import { Camera, Coins, Pencil, Trash2 } from 'lucide-react';
import { Account, KprCoaMappingConfig, Transaction } from '../../types';
import { AccountCOA } from '../../coaUtils';
import { CategoryNode } from '../../categoryHierarchy';
import { resolveTransactionCoaCodes } from '../../utils/kprPresets';
import { formatCurrencyAmount } from '../../utils/currencyFxEngine';
import { formatCurrencyIDR } from '../../utils/formatters';
import { AccountBrandBadge, CategoryIconBadge } from '../ui/FinanceIcons';

export interface MobileTransactionCardListProps {
  transactions: Transaction[];
  accounts: Account[];
  masterCategories: CategoryNode[];
  storedCoaList: AccountCOA[];
  kprCoaMapping: KprCoaMappingConfig;
  selectedTxIds: Set<string>;
  newlyAddedTxIds: Set<string>;
  onToggleSelect: (txId: string, checked: boolean) => void;
  onToggleSelectAll: (checked: boolean) => void;
  onOpenReceiptModal?: (tx: Transaction) => void;
  onEditTx?: (tx: Transaction) => void;
  onDeleteTx: (tx: Transaction) => void;
  onFocusQuickEntry?: () => void;
}

export const MobileTransactionCardList: React.FC<MobileTransactionCardListProps> = ({
  transactions,
  accounts,
  masterCategories,
  storedCoaList,
  kprCoaMapping,
  selectedTxIds,
  newlyAddedTxIds,
  onToggleSelect,
  onToggleSelectAll,
  onOpenReceiptModal,
  onEditTx,
  onDeleteTx,
  onFocusQuickEntry,
}) => {
  if (transactions.length === 0) {
    return (
      <div className="md:hidden px-4 py-10 text-center space-y-3">
        <p className="text-sm text-slate-500">
          Tidak ada jurnal transaksi yang cocok dengan kriteria filter.
        </p>
        {onFocusQuickEntry && (
          <button
            type="button"
            onClick={onFocusQuickEntry}
            className="inline-flex items-center justify-center min-h-[44px] px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
          >
            Catat Transaksi Pertama
          </button>
        )}
      </div>
    );
  }

  const allSelected =
    transactions.length > 0 && transactions.every((t) => selectedTxIds.has(t.id));

  return (
    <div className="md:hidden px-3 pb-4 space-y-2.5">
      {/* Compact select-all control for mobile bulk actions */}
      <div className="flex items-center justify-between px-1 py-1 border-b border-slate-100">
        <label className="inline-flex items-center gap-2.5 min-h-[44px] cursor-pointer text-xs font-semibold text-slate-600">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={(e) => onToggleSelectAll(e.target.checked)}
            className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
          />
          <span>Pilih semua ({transactions.length})</span>
        </label>
        <span className="text-xs font-mono tabular-nums text-slate-500">
          {selectedTxIds.size > 0 ? `${selectedTxIds.size} dipilih` : 'Tampilan kartu'}
        </span>
      </div>

      {/* Vertical Transaction Cards */}
      <div className="space-y-2">
        {transactions.map((tx) => {
          const acc = accounts.find((a) => a.id === tx.accountId);
          const isSelected = selectedTxIds.has(tx.id);
          const isNewlyAdded = newlyAddedTxIds.has(tx.id);
          const coaInfo = resolveTransactionCoaCodes(
            tx,
            accounts,
            storedCoaList,
            kprCoaMapping
          );
          const showCoaCue =
            Boolean(tx.coaDebitCode && tx.coaCreditCode) || coaInfo.isKprRelated;

          return (
            <article
              key={tx.id}
              className={`rounded-xl border p-3.5 transition-colors ${
                isSelected
                  ? 'border-blue-300 bg-blue-50/50'
                  : isNewlyAdded
                    ? 'border-blue-200 bg-blue-50/30'
                    : 'border-slate-200 bg-white'
              }`}
            >
              {/* Top Row: Category icon + Description + Amount */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5 min-w-0 flex-1">
                  <div className="pt-0.5 shrink-0">
                    <CategoryIconBadge
                      categoryName={tx.category}
                      transactionType={tx.type}
                      categories={masterCategories}
                      coaList={storedCoaList}
                      size="xs"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 leading-snug break-words">
                      {tx.description || tx.category}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="font-mono tabular-nums">{tx.date}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-slate-700 truncate max-w-[140px]">
                        {tx.isAdjustment ? 'Non-Kas / Penyesuaian' : acc?.name || 'Dompet'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="truncate max-w-[150px]">{tx.category}</span>
                    </div>
                  </div>
                </div>

                <div className="text-right shrink-0">
                  <div
                    className={`text-sm font-mono tabular-nums font-bold whitespace-nowrap ${
                      tx.type === 'income'
                        ? 'text-emerald-700'
                        : tx.type === 'expense'
                          ? 'text-rose-700'
                          : 'text-blue-700'
                    }`}
                  >
                    {tx.type === 'income' ? '+' : '-'} {formatCurrencyIDR(tx.amount)}
                  </div>
                  {tx.originalCurrency &&
                    tx.originalCurrency !== 'IDR' &&
                    tx.originalAmount !== undefined && (
                      <div className="text-xs font-mono tabular-nums text-slate-500 mt-0.5">
                        {formatCurrencyAmount(tx.originalAmount, tx.originalCurrency)}
                      </div>
                    )}
                </div>
              </div>

              {/* Contextual Accounting / Valas / Talangan / Investment Metadata (Unboxed Text) */}
              {(tx.isReimbursable || showCoaCue || tx.units || tx.unitPrice || acc) && (
                <div className="mt-2 pt-2 border-t border-slate-100 space-y-1 text-xs">
                  {tx.isReimbursable && (
                    <div className="text-amber-800 font-medium">
                      Talangan ({tx.reimbursementCounterparty || 'Piutang 1150'}) ·{' '}
                      {tx.reimbursementStatus === 'reimbursed'
                        ? 'Sudah Diganti'
                        : 'Menunggu Penggantian'}
                    </div>
                  )}
                  {showCoaCue && (
                    <div className="font-mono tabular-nums text-slate-500">
                      Dr {coaInfo.debitCode} · Cr {coaInfo.creditCode}
                    </div>
                  )}
                  {(tx.unitPrice || tx.units) && (
                    <div className="inline-flex items-center gap-1 text-blue-700 font-semibold font-mono tabular-nums">
                      <Coins className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {tx.units
                          ? tx.unitName === 'Lembar' && tx.units >= 100 && tx.units % 100 === 0
                            ? `${tx.units / 100} Lot (${tx.units} Lembar)`
                            : `${tx.units} ${tx.unitName || 'Unit'}`
                          : ''}
                        {tx.units && tx.unitPrice ? ' @ ' : ''}
                        {tx.unitPrice ? formatCurrencyIDR(tx.unitPrice) : ''}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Bottom Touch Action Row (>= 44px hitboxes) */}
              <div className="mt-2 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 min-h-[44px] pr-2 cursor-pointer text-xs text-slate-600">
                  <input
                    type="checkbox"
                    aria-label={`Pilih transaksi ${tx.description}`}
                    checked={isSelected}
                    onChange={(e) => onToggleSelect(tx.id, e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 cursor-pointer"
                  />
                  {acc && !tx.isAdjustment ? (
                    <span className="inline-flex items-center gap-1.5 text-slate-600 font-medium">
                      <AccountBrandBadge account={acc} size="xs" />
                      <span>Pilih</span>
                    </span>
                  ) : (
                    <span>Pilih</span>
                  )}
                </label>

                <div className="flex items-center gap-1">
                  {onOpenReceiptModal && (
                    <button
                      type="button"
                      onClick={() => onOpenReceiptModal(tx)}
                      className={`inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        tx.receiptImageDataUrl || tx.receiptStorageKey
                          ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'text-slate-600 hover:bg-slate-100'
                      }`}
                      aria-label={
                        tx.receiptImageDataUrl || tx.receiptStorageKey
                          ? `Lihat bukti struk ${tx.description}`
                          : `Lampirkan bukti struk ${tx.description}`
                      }
                    >
                      <Camera className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{tx.receiptImageDataUrl || tx.receiptStorageKey ? 'Struk' : 'Lampirkan'}</span>
                    </button>
                  )}

                  {onEditTx && (
                    <button
                      type="button"
                      onClick={() => onEditTx(tx)}
                      className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg text-slate-500 hover:bg-blue-50 hover:text-blue-700 transition cursor-pointer"
                      aria-label={`Edit transaksi ${tx.description}`}
                      title="Edit Transaksi"
                    >
                      <Pencil className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onDeleteTx(tx)}
                    className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-700 transition cursor-pointer"
                    aria-label={`Hapus transaksi ${tx.description}`}
                  >
                    <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};
