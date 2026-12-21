import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Camera, Coins, Pencil, Trash2 } from 'lucide-react';
import { Account, AppUiMode, KprCoaMappingConfig, Transaction } from '../../types';
import type { CategoryNode } from '../../categoryHierarchy';
import type { AccountCOA } from '../../coaUtils';
import { AccountBrandBadge, CategoryIconBadge } from '../ui/FinanceIcons';
import { formatCurrencyAmount } from '../../utils/currencyFxEngine';
import { resolveTransactionCoaCodes } from '../../utils/kprPresets';

export interface TransactionDesktopTableProps {
  filteredTransactions: Transaction[];
  accounts: Account[];
  masterCategories?: CategoryNode[];
  storedCoaList: AccountCOA[];
  kprCoaMapping?: KprCoaMappingConfig;
  uiMode: AppUiMode;
  selectedTxIds: Set<string>;
  setSelectedTxIds: React.Dispatch<React.SetStateAction<Set<string>>>;
  newlyAddedTxIds: Set<string>;
  formatterIDR: Intl.NumberFormat;
  canSaveReceipt: boolean;
  canEditTransaction: boolean;
  onOpenReceiptModal: (tx: Transaction) => void;
  onOpenEditModal: (tx: Transaction) => void;
  onDeleteTx: (tx: Transaction) => void;
}

export const TransactionDesktopTable: React.FC<TransactionDesktopTableProps> = ({
  filteredTransactions,
  accounts,
  masterCategories,
  storedCoaList,
  kprCoaMapping,
  uiMode,
  selectedTxIds,
  setSelectedTxIds,
  newlyAddedTxIds,
  formatterIDR,
  canSaveReceipt,
  canEditTransaction,
  onOpenReceiptModal,
  onOpenEditModal,
  onDeleteTx,
}) => {
  return (
    <div className="hidden md:block overflow-x-auto">
      {filteredTransactions.length === 0 ? (
        <div className="text-center py-12 text-slate-500 text-sm">
          Tidak ada jurnal transaksi yang cocok dengan kriteria filter.
        </div>
      ) : (
        <table className="w-full text-left text-xs text-slate-600">
          <thead className="bg-slate-50 text-slate-600 uppercase font-semibold text-xs border-b border-slate-100">
            <tr>
              <th className="py-3 pl-4 pr-2 w-9">
                <input
                  type="checkbox"
                  aria-label="Pilih semua transaksi tampil"
                  checked={
                    filteredTransactions.length > 0 &&
                    filteredTransactions.every((t) => selectedTxIds.has(t.id))
                  }
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelectedTxIds(new Set(filteredTransactions.map((t) => t.id)));
                    } else {
                      setSelectedTxIds(new Set());
                    }
                  }}
                  className="rounded border-slate-300 text-blue-600 cursor-pointer"
                />
              </th>
              <th className="py-3 px-4">Tanggal</th>
              <th className="py-3 px-4">Akun</th>
              <th className="py-3 px-4">Kategori</th>
              <th className="py-3 px-4">Deskripsi</th>
              <th className="py-3 px-4 text-right">Jumlah</th>
              <th className="py-3 px-4 text-center">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            <AnimatePresence initial={false}>
              {filteredTransactions.map((tx) => {
                const acc = accounts.find((a) => a.id === tx.accountId);
                const isNewlyAdded = newlyAddedTxIds.has(tx.id);
                const isSelected = selectedTxIds.has(tx.id);
                return (
                  <motion.tr
                    key={tx.id}
                    initial={{
                      opacity: 0,
                      y: -16,
                      scale: 0.98,
                      backgroundColor: 'rgba(219, 234, 254, 0.7)',
                    }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      scale: 1,
                      backgroundColor: isSelected
                        ? 'rgba(239, 246, 255, 0.85)'
                        : isNewlyAdded
                        ? 'rgba(219, 234, 254, 0.3)'
                        : 'rgba(255, 255, 255, 0)',
                    }}
                    exit={{
                      opacity: 0,
                      x: -30,
                      scale: 0.95,
                      backgroundColor: 'rgba(254, 226, 226, 0.6)',
                    }}
                    transition={{ duration: 0.3, ease: 'easeOut' }}
                    className={`hover:bg-slate-50 transition-colors ${
                      isNewlyAdded ? 'animate-highlight-row font-semibold' : ''
                    }`}
                  >
                    <td className="py-3.5 pl-4 pr-2">
                      <input
                        type="checkbox"
                        aria-label={`Pilih transaksi ${tx.description}`}
                        checked={isSelected}
                        onChange={(e) => {
                          setSelectedTxIds((prev) => {
                            const next = new Set(prev);
                            if (e.target.checked) next.add(tx.id);
                            else next.delete(tx.id);
                            return next;
                          });
                        }}
                        className="rounded border-slate-300 text-blue-600 cursor-pointer"
                      />
                    </td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <span>{tx.date}</span>
                        {isNewlyAdded && (
                          <span className="px-1.5 py-0.5 text-xs font-bold uppercase bg-blue-600 text-white rounded-md shrink-0">
                            BARU
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-semibold text-slate-700 whitespace-nowrap">
                      {tx.isAdjustment ? (
                        <span className="inline-flex items-center px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-bold border border-slate-200">
                          Non-Kas / Penyesuaian
                        </span>
                      ) : acc ? (
                        <div className="inline-flex items-center gap-2">
                          <AccountBrandBadge account={acc} size="xs" />
                          <span>{acc.name}</span>
                        </div>
                      ) : (
                        'Unknown Account'
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="inline-flex items-center gap-1.5">
                        <CategoryIconBadge
                          categoryName={tx.category}
                          transactionType={tx.type}
                          categories={masterCategories}
                          coaList={storedCoaList}
                          size="xs"
                        />
                        <span className="font-semibold text-slate-700 text-xs whitespace-nowrap">
                          {tx.category}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-800 font-medium max-w-[240px]" title={tx.description}>
                      <div className="truncate font-semibold">{tx.description}</div>
                      {tx.isReimbursable && (
                        <div className="mt-0.5 text-xs font-medium text-amber-800 truncate">
                          Talangan ({tx.reimbursementCounterparty || 'Piutang'}) ·{' '}
                          {tx.reimbursementStatus === 'reimbursed'
                            ? 'Sudah Diganti'
                            : 'Menunggu Penggantian'}
                        </div>
                      )}
                      {tx.originalCurrency &&
                        tx.originalCurrency !== 'IDR' &&
                        tx.originalAmount !== undefined && (
                          <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 truncate">
                            Asal: {formatCurrencyAmount(tx.originalAmount, tx.originalCurrency)}
                            {tx.fxRateToIdr ? ` · Kurs ${formatterIDR.format(tx.fxRateToIdr)}` : ''}
                          </div>
                        )}
                      {uiMode === 'advanced' &&
                        (() => {
                          const coaInfo = resolveTransactionCoaCodes(
                            tx,
                            accounts,
                            storedCoaList,
                            kprCoaMapping
                          );
                          if ((tx.coaDebitCode && tx.coaCreditCode) || coaInfo.isKprRelated) {
                            return (
                              <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-500 truncate">
                                Dr {coaInfo.debitCode} · Cr {coaInfo.creditCode}
                              </div>
                            );
                          }
                          return null;
                        })()}
                      {(tx.unitPrice || tx.units) && (
                        <div className="flex items-center gap-1 mt-0.5 text-xs text-blue-700 font-bold">
                          <Coins className="h-3 w-3 shrink-0" />
                          <span>
                            {tx.units
                              ? tx.unitName === 'Lembar' &&
                                tx.units >= 100 &&
                                tx.units % 100 === 0
                                ? `${tx.units / 100} Lot (${tx.units} Lembar)`
                                : `${tx.units} ${tx.unitName || 'Unit'}`
                              : ''}
                            {tx.units && tx.unitPrice ? ' @ ' : ''}
                            {tx.unitPrice ? formatterIDR.format(tx.unitPrice) : ''}
                          </span>
                        </div>
                      )}
                    </td>
                    <td
                      className={`py-3.5 px-4 font-mono tabular-nums font-bold text-right text-sm whitespace-nowrap ${
                        tx.type === 'income'
                          ? 'text-emerald-700'
                          : tx.type === 'expense'
                          ? 'text-rose-700'
                          : 'text-blue-700'
                      }`}
                    >
                      {tx.type === 'income' ? '+' : '-'} {formatterIDR.format(tx.amount)}
                    </td>
                    <td className="py-3.5 px-4 text-center whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        {canSaveReceipt && (
                          <button
                            type="button"
                            onClick={() => onOpenReceiptModal(tx)}
                            className={`p-1.5 rounded transition cursor-pointer ${
                              tx.receiptImageDataUrl || tx.receiptStorageKey
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
                            }`}
                            title={
                              tx.receiptImageDataUrl || tx.receiptStorageKey
                                ? 'Lihat / Ubah Bukti Struk Terlampir'
                                : 'Lampirkan Bukti Struk / Nota'
                            }
                          >
                            <Camera className="h-4 w-4" />
                          </button>
                        )}
                        {canEditTransaction && (
                          <button
                            type="button"
                            onClick={() => onOpenEditModal(tx)}
                            className="p-1.5 hover:bg-blue-50 rounded text-slate-500 hover:text-blue-700 transition cursor-pointer"
                            title="Edit Transaksi"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteTx(tx)}
                          className="p-1.5 hover:bg-rose-50 rounded text-slate-500 hover:text-rose-700 transition cursor-pointer"
                          title="Hapus Transaksi"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </motion.tr>
                );
              })}
            </AnimatePresence>
          </tbody>
        </table>
      )}
    </div>
  );
};
