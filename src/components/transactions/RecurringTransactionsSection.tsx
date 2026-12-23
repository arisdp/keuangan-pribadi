import React, { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  Clock,
  Play,
  PlusCircle,
  Power,
  Repeat,
  Trash2,
} from 'lucide-react';
import {
  Account,
  CategoryBudget,
  RecurringTransaction,
  Transaction,
  TransactionType,
} from '../../types';
import {
  CategoryNode,
  getUnifiedCategoryOptionsForType,
  groupUnifiedCategoryOptions,
} from '../../categoryHierarchy';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { AccountBrandBadge, CategoryIconBadge } from '../ui/FinanceIcons';
import { showToast } from '../../utils/toast';

export interface RecurringTransactionsSectionProps {
  recurringTransactions: RecurringTransaction[];
  accounts: Account[];
  transactions: Transaction[];
  budgets: CategoryBudget[];
  masterCategories?: CategoryNode[];
  formatterIDR: Intl.NumberFormat;
  getDaysUntilDue: (dayOfMonth: number) => number;
  getCategoriesByType: (t: TransactionType) => string[];
  onEnablePushNotifications: () => void;
  onAddRecurringTransaction?: (rec: Omit<RecurringTransaction, 'id'>) => void;
  onUpdateRecurringTransaction?: (rec: RecurringTransaction) => void;
  onDeleteRecurringTransaction?: (id: string) => void;
  onToggleRecurringTransaction?: (id: string) => void;
  onManualRunRecurring?: (id: string) => void;
}

export const RecurringTransactionsSection: React.FC<RecurringTransactionsSectionProps> = ({
  recurringTransactions,
  accounts,
  transactions,
  budgets,
  masterCategories,
  formatterIDR,
  getDaysUntilDue,
  getCategoriesByType,
  onEnablePushNotifications,
  onAddRecurringTransaction,
  onUpdateRecurringTransaction,
  onDeleteRecurringTransaction,
  onToggleRecurringTransaction,
  onManualRunRecurring,
}) => {
  const [showRecModal, setShowRecModal] = useState<boolean>(false);
  const [recTitle, setRecTitle] = useState<string>('');
  const [recType, setRecType] = useState<TransactionType>('expense');
  const [recCategory, setRecCategory] = useState<string>('Utilitas & Tagihan');
  const [recAmount, setRecAmount] = useState<string>('');
  const [recAccountId, setRecAccountId] = useState<string>(accounts[0]?.id || '');
  const [recDayOfMonth, setRecDayOfMonth] = useState<number>(1);
  const [recDescription, setRecDescription] = useState<string>('');
  const [editingRecId, setEditingRecId] = useState<string | null>(null);
  const [deleteRecurringConfirm, setDeleteRecurringConfirm] = useState<{
    id: string;
    title: string;
  } | null>(null);

  const handleOpenAddRecModal = () => {
    setEditingRecId(null);
    setRecTitle('');
    setRecType('expense');
    setRecCategory('Utilitas & Tagihan');
    setRecAmount('');
    setRecAccountId(accounts[0]?.id || '');
    setRecDayOfMonth(1);
    setRecDescription('');
    setShowRecModal(true);
  };

  const handleEditRec = (rec: RecurringTransaction) => {
    setEditingRecId(rec.id);
    setRecTitle(rec.title);
    setRecType(rec.type);
    setRecCategory(rec.category);
    setRecAmount(rec.amount.toString());
    setRecAccountId(rec.accountId);
    setRecDayOfMonth(rec.dayOfMonth);
    setRecDescription(rec.description || '');
    setShowRecModal(true);
  };

  const handleSaveRecSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = parseFloat(recAmount);
    if (!recTitle.trim() || isNaN(parsedAmount) || parsedAmount <= 0) {
      showToast({
        type: 'warning',
        title: 'Input Tidak Lengkap',
        message: 'Mohon lengkapi judul dan nominal transaksi rutin yang valid.',
      });
      return;
    }

    if (editingRecId && onUpdateRecurringTransaction) {
      onUpdateRecurringTransaction({
        id: editingRecId,
        title: recTitle.trim(),
        type: recType,
        category: recCategory,
        amount: parsedAmount,
        accountId: recAccountId || accounts[0]?.id || '',
        frequency: 'monthly',
        dayOfMonth: recDayOfMonth,
        isActive: true,
        description: recDescription.trim(),
      });
    } else if (onAddRecurringTransaction) {
      onAddRecurringTransaction({
        title: recTitle.trim(),
        type: recType,
        category: recCategory,
        amount: parsedAmount,
        accountId: recAccountId || accounts[0]?.id || '',
        frequency: 'monthly',
        dayOfMonth: recDayOfMonth,
        isActive: true,
        description: recDescription.trim(),
      });
    }

    setShowRecModal(false);
  };

  return (
    <>
      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs animate-fadeIn">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 pb-3 border-b border-slate-100">
          <div>
            <div className="flex items-center gap-2">
              <Repeat className="h-5 w-5 text-blue-600 shrink-0" />
              <h3 className="font-extrabold text-slate-800 text-sm">Jadwal Transaksi Rutin</h3>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Jadwalkan pengeluaran atau pemasukan tetap (Gaji, Langganan, Tagihan Wi-Fi) agar otomatis tercatat dan siap dengan pengingat jatuh tempo.
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
            <button
              type="button"
              onClick={onEnablePushNotifications}
              className="flex items-center gap-1.5 bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold px-3 py-2 max-sm:min-h-[44px] rounded-lg transition cursor-pointer"
              title="Aktifkan & Tes Pemberitahuan Push Lokal (Tagihan <= 3 Hari)"
            >
              <BellRing className="h-4 w-4" />
              <span>Aktifkan Pengingat</span>
            </button>

            <button
              type="button"
              onClick={handleOpenAddRecModal}
              className="flex items-center justify-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-3.5 py-2 rounded-lg transition cursor-pointer shrink-0 shadow-xs"
            >
              <PlusCircle className="h-4 w-4" />
              + Jadwal Baru
            </button>
          </div>
        </div>

        {recurringTransactions.length === 0 ? (
          <div className="text-center py-6 bg-slate-50/50 rounded-xl border border-dashed border-slate-200 text-slate-500 text-xs">
            Belum ada jadwal transaksi rutin. Klik tombol "+ Jadwal Baru" untuk membuat jadwal pengeluaran/pemasukan bulanan.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {recurringTransactions.map((rec) => {
              const acc = accounts.find((a) => a.id === rec.accountId);
              const accName = acc ? acc.name : 'Rekening';
              const isIncome = rec.type === 'income';
              const daysUntilDue = getDaysUntilDue(rec.dayOfMonth || 1);
              const isDueSoon = rec.isActive && daysUntilDue <= 3;

              return (
                <div
                  key={rec.id}
                  className={`p-4 rounded-xl border transition-all duration-300 ${
                    isDueSoon
                      ? 'bg-amber-50/40 border-amber-300/80 shadow-xs ring-1 ring-amber-200'
                      : rec.isActive
                      ? 'bg-white border-slate-200 hover:border-blue-300 hover:shadow-xs'
                      : 'bg-slate-50/80 border-slate-200 opacity-60'
                  }`}
                >
                  {isDueSoon && (
                    <div className="mb-2.5 p-1.5 px-2.5 bg-rose-700 text-white rounded-lg flex items-center justify-between gap-1.5 text-xs font-bold">
                      <div className="flex items-center gap-1.5">
                        <Bell className="h-3.5 w-3.5" />
                        <span>
                          {daysUntilDue === 0
                            ? 'Jatuh Tempo Hari Ini'
                            : daysUntilDue === 1
                            ? 'Jatuh Tempo Besok'
                            : `Jatuh Tempo Dalam ${daysUntilDue} Hari`}
                        </span>
                      </div>
                      <span className="text-xs bg-white/20 px-1.5 py-0.5 rounded font-mono">
                        Pengingat Aktif
                      </span>
                    </div>
                  )}

                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <CategoryIconBadge
                        categoryName={rec.category}
                        transactionType={rec.type}
                        categories={masterCategories}
                        size="sm"
                        className="mt-0.5"
                      />
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-extrabold text-xs text-slate-800">{rec.title}</span>
                          <span
                            className={`text-xs px-2 py-0.5 rounded font-bold ${
                              isIncome
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-100'
                                : 'bg-rose-50 text-rose-700 border border-rose-100'
                            }`}
                          >
                            {rec.category}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          {acc && <AccountBrandBadge account={acc} size="xs" />}
                          <span className="truncate max-w-[180px]" title={rec.description || accName}>
                            {rec.description || accName}
                          </span>
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-xs px-2 py-0.5 rounded-full font-bold shrink-0 ${
                        rec.isActive ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {rec.isActive ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>

                  <div className="flex items-baseline justify-between mb-3 bg-slate-50 p-2.5 rounded-lg border border-slate-100 font-mono">
                    <span className="text-xs text-slate-500 font-bold">Nominal:</span>
                    <span className={`text-sm font-black ${isIncome ? 'text-emerald-700' : 'text-slate-800'}`}>
                      {isIncome ? '+' : '-'}
                      {formatterIDR.format(rec.amount)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs text-slate-500 font-semibold mb-3 border-t border-slate-100 pt-2">
                    <span className="flex items-center gap-1 text-slate-600">
                      <Clock className="h-3 w-3 text-blue-600" />
                      Tgl {rec.dayOfMonth} Bulanan ({accName})
                    </span>
                    {rec.lastProcessedDate && (
                      <span className="text-slate-500 font-mono text-xs">
                        Terakhir: {rec.lastProcessedDate}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-1.5 border-t border-slate-100 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (onManualRunRecurring) {
                          onManualRunRecurring(rec.id);
                          showToast({
                            type: 'success',
                            title: 'Transaksi Rutin Dicatat',
                            message: `'${rec.title}' (${formatterIDR.format(rec.amount)}) berhasil ditambahkan ke jurnal transaksi.`,
                          });
                        }
                      }}
                      className="flex-1 flex items-center justify-center gap-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold py-1.5 px-2 rounded-lg transition cursor-pointer"
                      title="Eksekusi transaksi ini ke jurnal transaksi sekarang"
                    >
                      <Play className="h-3 w-3 fill-emerald-700" />
                      Catat Sekarang
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleRecurringTransaction && onToggleRecurringTransaction(rec.id)}
                      className={`p-1.5 rounded-lg border text-xs transition cursor-pointer ${
                        rec.isActive
                          ? 'bg-slate-100 hover:bg-slate-200 text-slate-600 border-slate-200'
                          : 'bg-blue-50 hover:bg-blue-100 text-blue-700 border-blue-200'
                      }`}
                      title={rec.isActive ? 'Nonaktifkan Jadwal' : 'Aktifkan Jadwal'}
                    >
                      <Power className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => handleEditRec(rec)}
                      className="p-1.5 rounded-lg border bg-slate-50 hover:bg-slate-100 text-slate-600 border-slate-200 text-xs transition cursor-pointer"
                      title="Edit Jadwal"
                    >
                      Edit
                    </button>

                    <button
                      type="button"
                      onClick={() => setDeleteRecurringConfirm({ id: rec.id, title: rec.title })}
                      className="p-1.5 rounded-lg border bg-rose-50 hover:bg-rose-100 text-rose-700 border-rose-200 text-xs transition cursor-pointer"
                      title="Hapus Jadwal"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {showRecModal && (
        <div className="fixed inset-0 z-[999] bg-slate-900/60 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 shadow-lg border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <Repeat className="h-5 w-5 text-blue-600" />
                <h3 className="font-extrabold text-slate-800 text-sm uppercase">
                  {editingRecId ? 'Edit Jadwal Transaksi Rutin' : 'Tambah Jadwal Transaksi Rutin'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowRecModal(false)}
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveRecSubmit} className="space-y-4 text-xs">
              <div>
                <label htmlFor="nw-recurringtransactionssection-block-text-xs-font-semibold-" className="block text-xs font-semibold text-slate-600 mb-1">
                  Nama / Judul Jadwal
                </label>
                <input id="nw-recurringtransactionssection-block-text-xs-font-semibold-"
                  type="text"
                  placeholder="Contoh: Gaji Bulanan, Tagihan Indihome, Langganan Netflix"
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                  required
                />
              </div>

              <div>
                <span className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Tipe Transaksi
                </span>
                <div className="grid grid-cols-4 gap-1 bg-slate-100 p-1 rounded-lg">
                  {(['expense', 'income', 'saving', 'investment'] as TransactionType[]).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setRecType(t);
                        const cats = getCategoriesByType(t);
                        if (cats.length > 0) setRecCategory(cats[0]);
                      }}
                      className={`text-xs py-1.5 rounded-md font-bold transition ${
                        recType === t ? 'bg-white text-blue-700 shadow-xs' : 'text-slate-600 hover:text-slate-800'
                      }`}
                    >
                      {t === 'expense' ? 'Keluar' : t === 'income' ? 'Masuk' : t === 'saving' ? 'Nabung' : 'Invest'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="nw-recurringtransactionssection-block-text-xs-font-semibold--2" className="block text-xs font-semibold text-slate-600 mb-1">Kategori</label>
                <select id="nw-recurringtransactionssection-block-text-xs-font-semibold--2"
                  value={recCategory}
                  onChange={(e) => setRecCategory(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  {groupUnifiedCategoryOptions(
                    getUnifiedCategoryOptionsForType({
                      transactionType: recType,
                      masterCategories,
                      transactions,
                      budgets,
                    })
                  ).map((group) => (
                    <optgroup key={group.groupName} label={group.groupName}>
                      {group.items.map((opt) => (
                        <option key={opt.name} value={opt.name}>
                          {opt.name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nw-recurringtransactionssection-block-text-xs-font-semibold--3" className="block text-xs font-semibold text-slate-600 mb-1">Nominal (Rp)</label>
                <div className="relative">
                  <span className="absolute left-3 top-2 text-xs font-bold text-slate-500">Rp</span>
                  <FormattedNumberInput id="nw-recurringtransactionssection-block-text-xs-font-semibold--3"
                    placeholder="0"
                    value={recAmount}
                    onChange={(val) => setRecAmount(val)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-extrabold"
                    required
                  />
                </div>
              </div>

              <div>
                <label htmlFor="nw-recurringtransactionssection-block-text-xs-font-semibold--4" className="block text-xs font-semibold text-slate-600 mb-1">
                  Rekening Sumber / Target
                </label>
                <select id="nw-recurringtransactionssection-block-text-xs-font-semibold--4"
                  value={recAccountId}
                  onChange={(e) => setRecAccountId(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatterIDR.format(acc.currentBalance)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nw-recurringtransactionssection-block-text-xs-font-semibold--5" className="block text-xs font-semibold text-slate-600 mb-1">
                  Jatuh Tempo Bulanan (Tanggal 1 - 28)
                </label>
                <select id="nw-recurringtransactionssection-block-text-xs-font-semibold--5"
                  value={recDayOfMonth}
                  onChange={(e) => setRecDayOfMonth(parseInt(e.target.value, 10))}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  {Array.from({ length: 28 }, (_, i) => i + 1).map((day) => (
                    <option key={day} value={day}>
                      Setiap Tanggal {day} Setiap Bulan
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nw-recurringtransactionssection-block-text-xs-font-semibold--6" className="block text-xs font-semibold text-slate-600 mb-1">
                  Catatan Tambahan
                </label>
                <input id="nw-recurringtransactionssection-block-text-xs-font-semibold--6"
                  type="text"
                  placeholder="Keterangan singkat..."
                  value={recDescription}
                  onChange={(e) => setRecDescription(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-medium"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowRecModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-lg transition cursor-pointer text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition cursor-pointer text-xs shadow-xs"
                >
                  Simpan Jadwal
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {deleteRecurringConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-rose-100 text-rose-600 rounded-xl shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h4 className="font-extrabold text-sm text-slate-800">Hapus Jadwal Rutin?</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Apakah Anda yakin ingin menghapus jadwal transaksi rutin{' '}
                  <strong>"{deleteRecurringConfirm.title}"</strong>?
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteRecurringConfirm(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (onDeleteRecurringTransaction) {
                    onDeleteRecurringTransaction(deleteRecurringConfirm.id);
                  }
                  showToast({
                    type: 'success',
                    title: 'Jadwal Rutin Dihapus',
                    message: `Jadwal '${deleteRecurringConfirm.title}' berhasil dihapus.`,
                  });
                  setDeleteRecurringConfirm(null);
                }}
                className="px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-rose-600 hover:bg-rose-700 transition cursor-pointer shadow-xs"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
