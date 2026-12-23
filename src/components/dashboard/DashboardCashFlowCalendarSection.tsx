import React from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Info,
  Target,
  TrendingDown,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import type { Account, AppUiMode, SavingsGoal, Transaction } from '../../types';
import type { CategoryNode } from '../../categoryHierarchy';
import { AccountBrandBadge, CategoryIconBadge } from '../ui/FinanceIcons';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import {
  calculateIncomeStatementSummary,
  classifyTransaction,
  isInternalTransfer,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  parseLocalDate,
} from '../../utils/accountingEngine';
import { formatterIDR } from '../../utils/formatters';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  type LabeledOption,
} from '../../utils/masterReferenceCatalog';

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const CALENDAR_WEEKDAYS = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];

export interface DashboardCashFlowCalendarSectionProps {
  showCalendar: boolean;
  transactions: Transaction[];
  accounts: Account[];
  masterCategories: CategoryNode[];
  creditAccountIds: ReadonlySet<string>;
  uiMode: AppUiMode;
  isFocusMode: boolean;
  calMonth: number;
  setCalMonth: React.Dispatch<React.SetStateAction<number>>;
  calYear: number;
  setCalYear: React.Dispatch<React.SetStateAction<number>>;
  actualDay: number;
  actualMonth: number;
  actualYear: number;
  systemTodayStr: string;
  selectedDateStr: string | null;
  setSelectedDateStr: React.Dispatch<React.SetStateAction<string | null>>;
  calMonthlyIncome: number;
  calMonthlyOutflow: number;
  calMonthlyNetFlow: number;
  calendarCells: Array<number | null>;
  formatValue: (val: number) => string;
  formatCompactValue: (val: number) => string;
  onQuickAction: (tab: 'transactions') => void;
  showGoalModal: boolean;
  setShowGoalModal: React.Dispatch<React.SetStateAction<boolean>>;
  goalEditingId: string | null;
  goalTitleInput: string;
  setGoalTitleInput: React.Dispatch<React.SetStateAction<string>>;
  goalTargetAmountInput: number | '';
  setGoalTargetAmountInput: React.Dispatch<React.SetStateAction<number | ''>>;
  goalCurrentAmountInput: number | '';
  setGoalCurrentAmountInput: React.Dispatch<React.SetStateAction<number | ''>>;
  goalCategoryInput: string;
  setGoalCategoryInput: React.Dispatch<React.SetStateAction<string>>;
  goalTargetDateInput: string;
  setGoalTargetDateInput: React.Dispatch<React.SetStateAction<string>>;
  goalNotesInput: string;
  setGoalNotesInput: React.Dispatch<React.SetStateAction<string>>;
  savingsGoalCategories: LabeledOption[];
  handleSaveGoalModal: (e: React.FormEvent) => void;
  depositGoalItem: SavingsGoal | null;
  setDepositGoalItem: React.Dispatch<React.SetStateAction<SavingsGoal | null>>;
  depositAmountInput: number | '';
  setDepositAmountInput: React.Dispatch<React.SetStateAction<number | ''>>;
  handleSaveDeposit: (e: React.FormEvent) => void;
}

export const DashboardCashFlowCalendarSection: React.FC<DashboardCashFlowCalendarSectionProps> = ({
  showCalendar,
  transactions,
  accounts,
  masterCategories,
  creditAccountIds,
  uiMode,
  isFocusMode,
  calMonth,
  setCalMonth,
  calYear,
  setCalYear,
  actualDay,
  actualMonth,
  actualYear,
  systemTodayStr,
  selectedDateStr,
  setSelectedDateStr,
  calMonthlyIncome,
  calMonthlyOutflow,
  calMonthlyNetFlow,
  calendarCells,
  formatValue,
  formatCompactValue,
  onQuickAction,
  showGoalModal,
  setShowGoalModal,
  goalEditingId,
  goalTitleInput,
  setGoalTitleInput,
  goalTargetAmountInput,
  setGoalTargetAmountInput,
  goalCurrentAmountInput,
  setGoalCurrentAmountInput,
  goalCategoryInput,
  setGoalCategoryInput,
  goalTargetDateInput,
  setGoalTargetDateInput,
  goalNotesInput,
  setGoalNotesInput,
  savingsGoalCategories,
  handleSaveGoalModal,
  depositGoalItem,
  setDepositGoalItem,
  depositAmountInput,
  setDepositAmountInput,
  handleSaveDeposit,
}) => {
  return (
    <>
      {showCalendar && (
        <div
          id="cashflow-calendar-section"
          className="bg-white p-6 rounded-xl border border-slate-200 space-y-6"
        >
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Calendar className="h-5 w-5 text-blue-600" />
                <h3 className="font-black text-slate-800 text-sm uppercase tracking-wider">
                  Kalender Arus Kas Harian
                </h3>
              </div>
              <p className="text-xs text-slate-600 mt-1 font-medium">
                Pilih tanggal untuk melihat rincian pemasukan dan pengeluaran harian secara rinci.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setCalMonth((prev) => {
                    if (prev === 1) {
                      setCalYear((y) => y - 1);
                      return 12;
                    }
                    return prev - 1;
                  });
                }}
                className="p-1.5 hover:bg-slate-100 rounded-lg border border-slate-200 transition text-slate-600 cursor-pointer"
                title="Bulan Sebelumnya"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>

              <span className="text-xs font-black text-slate-800 bg-slate-50 border border-slate-200 px-4 py-1.5 rounded-lg font-mono min-w-[140px] text-center">
                {INDONESIAN_MONTHS[calMonth - 1]} {calYear}
              </span>

              <button
                type="button"
                onClick={() => {
                  setCalMonth((prev) => {
                    if (prev === 12) {
                      setCalYear((y) => y + 1);
                      return 1;
                    }
                    return prev + 1;
                  });
                }}
                className="p-1.5 hover:bg-slate-100 rounded-lg border border-slate-200 transition text-slate-600 cursor-pointer"
                title="Bulan Berikutnya"
              >
                <ChevronRight className="h-4 w-4" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setCalMonth(actualMonth);
                  setCalYear(actualYear);
                  setSelectedDateStr(systemTodayStr);
                }}
                className="text-xs font-bold bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white px-3 py-1.5 rounded-lg border border-blue-100 transition cursor-pointer"
                title="Kembali ke Hari Ini"
              >
                Hari Ini ({actualDay} {INDONESIAN_MONTHS[actualMonth - 1]})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-4 rounded-xl border border-slate-100">
            <div className="flex items-center space-x-3 bg-white p-3 rounded-lg border border-slate-200/60 shadow-xs">
              <div className="p-2 bg-emerald-50 text-emerald-700 rounded-lg">
                <TrendingUp className="h-4 w-4" />
              </div>
              <div>
                <span className="text-xs uppercase tracking-wider text-slate-400 font-extrabold block">
                  Pemasukan Bulan Ini
                </span>
                <span className="text-sm font-bold text-emerald-700 font-mono">
                  {formatValue(calMonthlyIncome)}
                </span>
              </div>
            </div>

            <div className="flex items-center space-x-3 bg-white p-3 rounded-lg border border-slate-200/60 shadow-xs">
              <div className="p-2 bg-rose-50 text-rose-600 rounded-lg">
                <TrendingDown className="h-4 w-4" />
              </div>
              <div>
                <span className="text-xs uppercase tracking-wider text-slate-400 font-extrabold block">
                  Pengeluaran Bulan Ini
                </span>
                <span className="text-sm font-bold text-rose-500 font-mono">
                  {formatValue(calMonthlyOutflow)}
                </span>
              </div>
            </div>

            <div className="flex items-center space-x-3 bg-white p-3 rounded-lg border border-slate-200/60 shadow-xs">
              <div className="p-2 bg-blue-50 text-blue-600 rounded-lg">
                <Wallet className="h-4 w-4" />
              </div>
              <div>
                <span className="text-xs uppercase tracking-wider text-slate-400 font-extrabold block">
                  Aliran Bersih (Net)
                </span>
                <span
                  className={`text-sm font-bold font-mono ${
                    calMonthlyNetFlow >= 0 ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {isFocusMode
                    ? 'Rp ••••••'
                    : (calMonthlyNetFlow >= 0 ? '+' : '') + formatterIDR.format(calMonthlyNetFlow)}
                </span>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <div className="min-w-[700px] space-y-2">
              <div className="grid grid-cols-7 gap-2 text-center text-xs font-black text-slate-400 uppercase tracking-widest border-b border-slate-100 pb-2">
                {CALENDAR_WEEKDAYS.map((day) => (
                  <div
                    key={day}
                    className={day === 'Min' ? 'text-rose-500 font-black' : 'text-slate-500 font-bold'}
                  >
                    {day}
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-7 gap-2">
                {calendarCells.map((day, idx) => {
                  if (day === null) {
                    return (
                      <div
                        key={`empty-${idx}`}
                        className="bg-slate-50/30 rounded-lg border border-slate-100/50 min-h-[72px]"
                      />
                    );
                  }

                  const dateString = `${calYear}-${String(calMonth).padStart(2, '0')}-${String(
                    day
                  ).padStart(2, '0')}`;
                  const dayTxs = transactions.filter(
                    (t) => normalizeLedgerDateYYYYMMDD(t.date) === dateString
                  );
                  const daySummary = calculateIncomeStatementSummary(dayTxs);
                  const income = daySummary.operatingIncome;
                  const outflow = dayTxs
                    .filter(
                      (tx) =>
                        !tx.isAdjustment &&
                        !isInternalTransfer(tx) &&
                        tx.type !== 'income' &&
                        classifyTransaction(tx) !== 'debt_proceeds' &&
                        !(tx.accountId && creditAccountIds.has(tx.accountId))
                    )
                    .reduce((sum, tx) => sum + normalizeAbsAmount(tx.amount), 0);

                  const isSelected = selectedDateStr === dateString;
                  const isTodaySimulated = dateString === systemTodayStr;

                  return (
                    <button
                      key={`day-${day}`}
                      type="button"
                      onClick={() => setSelectedDateStr(dateString)}
                      className={`min-h-[72px] p-2 flex flex-col justify-between rounded-xl border text-left transition-all duration-200 cursor-pointer relative ${
                        isSelected
                          ? 'bg-blue-50/70 border-blue-500 ring-2 ring-blue-500/20 shadow-sm'
                          : isTodaySimulated
                          ? 'bg-amber-50/40 border-amber-400 ring-2 ring-amber-400/20 shadow-xs'
                          : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-xs'
                      }`}
                    >
                      <div className="flex justify-between items-center w-full">
                        <span
                          className={`text-xs font-bold ${
                            isTodaySimulated
                              ? 'bg-amber-500 text-white w-5 h-5 rounded-full flex items-center justify-center font-mono text-xs font-black'
                              : isSelected
                              ? 'text-blue-700 font-mono font-black'
                              : 'text-slate-600 font-mono font-bold'
                          }`}
                        >
                          {day}
                        </span>
                        {dayTxs.length > 0 && (
                          <span className="w-1.5 h-1.5 bg-blue-600 rounded-full absolute top-2.5 right-2.5" />
                        )}
                        {isTodaySimulated && !isSelected && (
                          <span className="text-xs font-bold text-amber-700 uppercase font-mono">
                            KINI
                          </span>
                        )}
                      </div>

                      <div className="space-y-0.5 mt-1.5 w-full">
                        {income > 0 && (
                          <div className="text-xs font-extrabold text-emerald-700 leading-none truncate font-mono">
                            +{formatCompactValue(income)}
                          </div>
                        )}
                        {outflow > 0 && (
                          <div className="text-xs font-extrabold text-rose-500 leading-none truncate font-mono">
                            -{formatCompactValue(outflow)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="bg-slate-50 rounded-xl p-4 border border-slate-150/80">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200/70 pb-3 mb-3">
              <div className="flex items-center gap-2 text-slate-800">
                <Info className="h-4 w-4 text-blue-500" />
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 font-black">
                  Daftar Transaksi:{' '}
                  {selectedDateStr
                    ? (() => {
                        try {
                          const d = parseLocalDate(selectedDateStr);
                          if (!d) return selectedDateStr;
                          const options: Intl.DateTimeFormatOptions = {
                            weekday: 'long',
                            day: 'numeric',
                            month: 'long',
                            year: 'numeric',
                          };
                          return d.toLocaleDateString('id-ID', options);
                        } catch {
                          return selectedDateStr;
                        }
                      })()
                    : 'Silakan pilih tanggal pada kalender'}
                </h4>
              </div>
              {selectedDateStr === systemTodayStr && (
                <span className="text-xs bg-amber-100 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-full font-bold">
                  Hari Ini
                </span>
              )}
            </div>

            {(() => {
              const dayTxs = transactions.filter(
                (t) => normalizeLedgerDateYYYYMMDD(t.date) === selectedDateStr
              );
              if (dayTxs.length === 0) {
                return (
                  <div className="text-center py-8 text-slate-400 text-xs font-bold">
                    Tidak ada transaksi tercatat pada tanggal ini.
                    <button
                      type="button"
                      onClick={() => onQuickAction('transactions')}
                      className="ml-1.5 text-blue-600 hover:underline font-bold"
                    >
                      + Catat Transaksi Baru
                    </button>
                  </div>
                );
              }

              return (
                <div className="space-y-2 max-h-[250px] overflow-y-auto pr-1">
                  {dayTxs.map((tx) => {
                    const accountName = tx.isAdjustment
                      ? uiMode === 'advanced'
                        ? 'Jurnal Penyesuaian (Non-Kas)'
                        : 'Penyesuaian Nilai Aset'
                      : accounts.find((a) => a.id === tx.accountId)?.name || 'Akun Tidak Dikenal';

                    let typeLabel = 'Pengeluaran';
                    if (tx.type === 'income') {
                      typeLabel = 'Pemasukan';
                    } else if (tx.type === 'saving') {
                      typeLabel = 'Tabungan';
                    } else if (tx.type === 'investment') {
                      typeLabel = 'Investasi';
                    }

                    const matchedAcc = accounts.find((a) => a.id === tx.accountId);
                    return (
                      <div
                        key={tx.id}
                        className="bg-white p-3 rounded-xl border border-slate-200/70 shadow-2xs hover:border-slate-300 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="flex items-center space-x-3">
                          <CategoryIconBadge
                            categoryName={tx.category}
                            transactionType={tx.type}
                            categories={masterCategories}
                            size="sm"
                          />
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-bold text-slate-800 text-xs">{tx.category}</span>
                              <span className="text-xs text-slate-300 font-semibold">•</span>
                              <span className="inline-flex items-center gap-1 text-xs text-slate-600 font-semibold">
                                {matchedAcc && <AccountBrandBadge account={matchedAcc} size="xs" />}
                                <span>{accountName}</span>
                              </span>
                            </div>
                            <p
                              className="text-xs text-slate-400 mt-0.5 truncate max-w-[280px]"
                              title={tx.description}
                            >
                              {tx.description || (
                                <span className="italic text-slate-300">Tidak ada deskripsi</span>
                              )}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between sm:justify-end gap-3 border-t sm:border-t-0 pt-2 sm:pt-0 border-slate-100">
                          <span className="text-xs uppercase tracking-wider font-extrabold text-slate-400 sm:hidden">
                            {typeLabel}
                          </span>
                          <span
                            className={`text-xs font-mono tabular-nums font-black ${
                              tx.type === 'income' ? 'text-emerald-700' : 'text-slate-800'
                            }`}
                          >
                            {tx.type === 'income' ? '+' : '-'}
                            {formatValue(tx.amount)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {showGoalModal && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-lg border border-slate-200 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="font-extrabold text-slate-800 text-sm uppercase tracking-wider flex items-center gap-2">
                <Target className="h-4 w-4 text-emerald-700" />
                {goalEditingId ? 'Edit Target Tabungan' : 'Tambah Target Tabungan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGoalModal(false)}
                className="p-1.5 max-sm:min-h-[44px] max-sm:min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveGoalModal} className="space-y-4">
              <div className="space-y-1">
                <label htmlFor="nw-dash-goal-title" className="block text-xs font-bold text-slate-700">
                  Judul / Impian Target
                </label>
                <input
                  id="nw-dash-goal-title"
                  type="text"
                  required
                  placeholder="Contoh: DP Rumah, Liburan Bali, Gadget Baru"
                  value={goalTitleInput}
                  onChange={(e) => setGoalTitleInput(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="nw-dash-goal-target" className="block text-xs font-bold text-slate-700">
                    Target Nominal (Rp)
                  </label>
                  <FormattedNumberInput
                    id="nw-dash-goal-target"
                    required
                    placeholder="Contoh: 15.000.000"
                    value={goalTargetAmountInput}
                    onChange={(_, numVal) => setGoalTargetAmountInput(numVal)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="nw-dash-goal-current" className="block text-xs font-bold text-slate-700">
                    Saldo Terkumpul Awal (Rp)
                  </label>
                  <FormattedNumberInput
                    id="nw-dash-goal-current"
                    placeholder="0"
                    value={goalCurrentAmountInput}
                    onChange={(_, numVal) => setGoalCurrentAmountInput(numVal)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="nw-dash-goal-category" className="block text-xs font-bold text-slate-700">
                    Kategori Impian
                  </label>
                  <select
                    id="nw-dash-goal-category"
                    value={goalCategoryInput}
                    onChange={(e) => setGoalCategoryInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                  >
                    {(savingsGoalCategories.length > 0
                      ? savingsGoalCategories
                      : DEFAULT_MASTER_REFERENCE_CATALOG.savingsGoalCategories
                    ).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                    {goalCategoryInput &&
                      !(
                        savingsGoalCategories.length > 0
                          ? savingsGoalCategories
                          : DEFAULT_MASTER_REFERENCE_CATALOG.savingsGoalCategories
                      ).some((opt) => opt.value === goalCategoryInput) && (
                        <option value={goalCategoryInput}>{goalCategoryInput}</option>
                      )}
                  </select>
                </div>

                <div className="space-y-1">
                  <label htmlFor="nw-dash-goal-deadline" className="block text-xs font-bold text-slate-700">
                    Batas Waktu (Deadline)
                  </label>
                  <input
                    id="nw-dash-goal-deadline"
                    type="date"
                    required
                    value={goalTargetDateInput}
                    onChange={(e) => setGoalTargetDateInput(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 cursor-pointer"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="nw-dash-goal-notes" className="block text-xs font-bold text-slate-700">
                  Catatan Tambahan (Opsional)
                </label>
                <input
                  id="nw-dash-goal-notes"
                  type="text"
                  placeholder="Contoh: Nabung 1.2jt per bulan"
                  value={goalNotesInput}
                  onChange={(e) => setGoalNotesInput(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowGoalModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 max-sm:min-h-[44px] bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  {goalEditingId ? 'Simpan Perubahan' : 'Buat Target Tabungan'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {depositGoalItem && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center z-50 p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-sm w-full p-6 shadow-lg border border-slate-200 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="font-extrabold text-slate-800 text-sm">Setor Dana Tabungan</h3>
                <p className="text-xs text-emerald-700 font-bold">{depositGoalItem.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setDepositGoalItem(null)}
                className="p-1.5 max-sm:min-h-[44px] max-sm:min-w-[44px] flex items-center justify-center text-slate-500 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveDeposit} className="space-y-4">
              <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-100 space-y-1">
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span>Terkumpul Saat Ini:</span>
                  <span className="text-emerald-700 font-mono">
                    {formatValue(depositGoalItem.currentAmount)}
                  </span>
                </div>
                <div className="flex justify-between text-xs font-bold text-slate-700">
                  <span>Target Nominal:</span>
                  <span className="text-slate-800 font-mono">
                    {formatValue(depositGoalItem.targetAmount)}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="nw-dash-deposit-amount" className="block text-xs font-bold text-slate-700">
                  Nominal Setoran Baru (Rp)
                </label>
                <FormattedNumberInput
                  id="nw-dash-deposit-amount"
                  required
                  placeholder="Contoh: 500.000"
                  value={depositAmountInput}
                  onChange={(_, numVal) => setDepositAmountInput(numVal)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setDepositGoalItem(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-md transition cursor-pointer"
                >
                  Konfirmasi Setoran
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
