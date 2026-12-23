import React from 'react';
import {
  Calendar,
  CheckSquare,
  ChevronDown,
  ChevronUp,
  DollarSign,
  Filter,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Tag,
  Wallet,
} from 'lucide-react';
import { Account, Transaction } from '../../types';
import { toLocalYYYYMMDD } from '../../utils/accountingEngine';
import { maskSensitiveAccountNumber } from '../../utils/localAccountNumberVault';

export interface GroupedCategoriesMap {
  expense: string[];
  income: string[];
  saving: string[];
  investment: string[];
}

export interface TransactionFilterPanelProps {
  accounts: Account[];
  transactions: Transaction[];
  allCategories: string[];
  groupedCategories: GroupedCategoriesMap;
  hasActiveFilters: boolean;
  filterStartDate: string;
  setFilterStartDate: (val: string) => void;
  filterEndDate: string;
  setFilterEndDate: (val: string) => void;
  filterMinAmount: string;
  setFilterMinAmount: (val: string) => void;
  filterMaxAmount: string;
  setFilterMaxAmount: (val: string) => void;
  filterCategory: string;
  setFilterCategory: (val: string) => void;
  selectedCategories: string[];
  setSelectedCategories: (cats: string[]) => void;
  filterAccountId: string;
  setFilterAccountId: (val: string) => void;
  filterType: string;
  setFilterType: (val: string) => void;
  searchQuery: string;
  setSearchQuery: (val: string) => void;
  showMultiCategoryPanel: boolean;
  setShowMultiCategoryPanel: (val: boolean) => void;
  toggleCategorySelection: (cat: string) => void;
  toggleSelectAllCategoryGroup: (group: string[]) => void;
  onResetAllFilters: () => void;
}

export const TransactionFilterPanel: React.FC<TransactionFilterPanelProps> = ({
  accounts,
  transactions,
  allCategories,
  groupedCategories,
  hasActiveFilters,
  filterStartDate,
  setFilterStartDate,
  filterEndDate,
  setFilterEndDate,
  filterMinAmount,
  setFilterMinAmount,
  filterMaxAmount,
  setFilterMaxAmount,
  filterCategory,
  setFilterCategory,
  selectedCategories,
  setSelectedCategories,
  filterAccountId,
  setFilterAccountId,
  filterType,
  setFilterType,
  searchQuery,
  setSearchQuery,
  showMultiCategoryPanel,
  setShowMultiCategoryPanel,
  toggleCategorySelection,
  toggleSelectAllCategoryGroup,
  onResetAllFilters,
}) => {
  return (
    <>
      {hasActiveFilters && (
        <div className="bg-blue-50/80 p-3 rounded-xl border border-blue-200/80 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-xs font-bold text-blue-900 flex items-center gap-1">
              <SlidersHorizontal className="h-3 w-3 text-blue-600" /> Filter Aktif:
            </span>

            {(filterStartDate || filterEndDate) && (
              <span className="text-xs text-emerald-800 font-bold bg-emerald-100/80 px-2.5 py-0.5 rounded-full border border-emerald-300 flex items-center gap-1.5 shadow-2xs">
                <span>
                  Tanggal: {filterStartDate || 'Awal'} s/d {filterEndDate || 'Hari Ini'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFilterStartDate('');
                    setFilterEndDate('');
                  }}
                  className="text-emerald-700 hover:text-emerald-900 font-black cursor-pointer"
                >
                  ✕
                </button>
              </span>
            )}

            {(filterMinAmount || filterMaxAmount) && (
              <span className="text-xs text-amber-800 font-bold bg-amber-100/80 px-2.5 py-0.5 rounded-full border border-amber-300 flex items-center gap-1.5 shadow-2xs">
                <span>
                  Nominal:{' '}
                  {filterMinAmount
                    ? `≥ Rp ${parseInt(filterMinAmount, 10).toLocaleString('id-ID')}`
                    : ''}{' '}
                  {filterMinAmount && filterMaxAmount ? '-' : ''}{' '}
                  {filterMaxAmount
                    ? `≤ Rp ${parseInt(filterMaxAmount, 10).toLocaleString('id-ID')}`
                    : ''}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setFilterMinAmount('');
                    setFilterMaxAmount('');
                  }}
                  className="text-amber-700 hover:text-amber-900 font-black cursor-pointer"
                >
                  ✕
                </button>
              </span>
            )}

            {selectedCategories.length > 0 && (
              <span className="text-xs text-blue-800 font-bold bg-blue-100/90 px-2.5 py-0.5 rounded-full border border-blue-300 flex items-center gap-1.5 shadow-2xs">
                <span>
                  {selectedCategories.length} Kategori ({selectedCategories.slice(0, 2).join(', ')}
                  {selectedCategories.length > 2 ? ` +${selectedCategories.length - 2}` : ''})
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedCategories([])}
                  className="text-blue-700 hover:text-blue-900 font-black cursor-pointer"
                  title="Kosongkan kategori"
                >
                  ✕
                </button>
              </span>
            )}

            {filterCategory !== 'all' && selectedCategories.length === 0 && (
              <span className="text-xs text-blue-800 font-bold bg-blue-100/90 px-2.5 py-0.5 rounded-full border border-blue-300 flex items-center gap-1.5 shadow-2xs">
                <span>Kategori: {filterCategory}</span>
                <button
                  type="button"
                  onClick={() => setFilterCategory('all')}
                  className="text-blue-700 hover:text-blue-900 font-black cursor-pointer"
                >
                  ✕
                </button>
              </span>
            )}

            {filterAccountId !== 'all' && (
              <span className="text-xs text-blue-800 font-bold bg-blue-100/80 px-2.5 py-0.5 rounded-full border border-blue-300 flex items-center gap-1.5 shadow-2xs">
                <span>
                  Akun: {accounts.find((a) => a.id === filterAccountId)?.name || filterAccountId}
                </span>
                <button
                  type="button"
                  onClick={() => setFilterAccountId('all')}
                  className="text-blue-700 hover:text-blue-900 font-black cursor-pointer"
                >
                  ✕
                </button>
              </span>
            )}

            {filterType !== 'all' && (
              <span className="text-xs text-slate-800 font-bold bg-slate-100 px-2.5 py-0.5 rounded-full border border-slate-300 flex items-center gap-1.5 shadow-2xs">
                <span>Tipe: {filterType}</span>
                <button
                  type="button"
                  onClick={() => setFilterType('all')}
                  className="text-slate-700 hover:text-slate-900 font-black cursor-pointer"
                >
                  ✕
                </button>
              </span>
            )}

            {searchQuery && (
              <span className="text-xs text-blue-800 font-bold bg-blue-100/80 px-2.5 py-0.5 rounded-full border border-blue-300 flex items-center gap-1.5 shadow-2xs">
                <span>Cari: "{searchQuery}"</span>
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="text-blue-700 hover:text-blue-900 font-black cursor-pointer"
                >
                  ✕
                </button>
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onResetAllFilters}
            className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs flex items-center gap-1.5 shadow-2xs cursor-pointer transition ml-auto"
          >
            <RotateCcw className="h-3 w-3" />
            Reset Semua Filter
          </button>
        </div>
      )}

      <div className="bg-slate-50/90 p-4 rounded-xl border border-slate-200/80 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-3">
          <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
            <Filter className="h-4 w-4 text-blue-600" />
            Filter Lanjutan Multi-Kriteria (Tanggal, Nominal &amp; Multi-Kategori)
          </span>
          <button
            type="button"
            onClick={() => setShowMultiCategoryPanel(!showMultiCategoryPanel)}
            className="px-3 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition shadow-2xs"
          >
            <Tag className="h-3.5 w-3.5 text-blue-600" />
            {showMultiCategoryPanel ? 'Tutup Panel Checklist Kategori' : 'Buka Checklist Banyak Kategori'}
            {showMultiCategoryPanel ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600 flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5 text-blue-600" /> Rentang Tanggal
              </span>
              {(filterStartDate || filterEndDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterStartDate('');
                    setFilterEndDate('');
                  }}
                  className="text-xs text-rose-700 hover:underline font-bold"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-xs font-semibold text-slate-500 block mb-0.5">Mulai:</span>
                <input
                  type="date"
                  value={filterStartDate}
                  onChange={(e) => setFilterStartDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
                />
              </div>
              <div>
                <span className="text-xs font-semibold text-slate-500 block mb-0.5">Selesai:</span>
                <input
                  type="date"
                  value={filterEndDate}
                  onChange={(e) => setFilterEndDate(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-700"
                />
              </div>
            </div>
            <div className="flex items-center gap-1 flex-wrap pt-1">
              <button
                type="button"
                onClick={() => {
                  const todayStr = toLocalYYYYMMDD();
                  setFilterStartDate(todayStr);
                  setFilterEndDate(todayStr);
                }}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-100 hover:text-blue-700 text-xs font-bold text-slate-600 cursor-pointer transition"
              >
                Hari Ini
              </button>
              <button
                type="button"
                onClick={() => {
                  const today = new Date();
                  const todayStr = toLocalYYYYMMDD(today);
                  const d = new Date(today.getTime());
                  d.setDate(today.getDate() - 6);
                  setFilterStartDate(toLocalYYYYMMDD(d));
                  setFilterEndDate(todayStr);
                }}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-100 hover:text-blue-700 text-xs font-bold text-slate-600 cursor-pointer transition"
              >
                7 Hari
              </button>
              <button
                type="button"
                onClick={() => {
                  const today = new Date();
                  const todayStr = toLocalYYYYMMDD(today);
                  const d = new Date(today.getTime());
                  d.setDate(today.getDate() - 29);
                  setFilterStartDate(toLocalYYYYMMDD(d));
                  setFilterEndDate(todayStr);
                }}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-100 hover:text-blue-700 text-xs font-bold text-slate-600 cursor-pointer transition"
              >
                30 Hari
              </button>
              <button
                type="button"
                onClick={() => {
                  const today = new Date();
                  const year = today.getFullYear();
                  const month = String(today.getMonth() + 1).padStart(2, '0');
                  setFilterStartDate(`${year}-${month}-01`);
                  setFilterEndDate(toLocalYYYYMMDD(today));
                }}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-blue-100 hover:text-blue-700 text-xs font-bold text-slate-600 cursor-pointer transition"
              >
                Bulan Ini
              </button>
            </div>
          </div>

          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-600 flex items-center gap-1">
                <DollarSign className="h-3.5 w-3.5 text-emerald-700" /> Rentang Nominal (Rp)
              </span>
              {(filterMinAmount || filterMaxAmount) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterMinAmount('');
                    setFilterMaxAmount('');
                  }}
                  className="text-xs text-rose-700 hover:underline font-bold"
                >
                  Reset
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="text-xs font-semibold text-slate-500 block mb-0.5">Min (Rp):</span>
                <input
                  type="number"
                  placeholder="Contoh: 50000"
                  value={filterMinAmount}
                  onChange={(e) => setFilterMinAmount(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-700"
                />
              </div>
              <div>
                <span className="text-xs font-semibold text-slate-500 block mb-0.5">Max (Rp):</span>
                <input
                  type="number"
                  placeholder="Contoh: 1000000"
                  value={filterMaxAmount}
                  onChange={(e) => setFilterMaxAmount(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 font-medium text-slate-700"
                />
              </div>
            </div>
            <div className="flex items-center gap-1 flex-wrap pt-1">
              <button
                type="button"
                onClick={() => {
                  setFilterMinAmount('');
                  setFilterMaxAmount('100000');
                }}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-xs font-bold text-slate-600 cursor-pointer transition"
              >
                &lt; 100rb
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterMinAmount('100000');
                  setFilterMaxAmount('1000000');
                }}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-xs font-bold text-slate-600 cursor-pointer transition"
              >
                100rb - 1Jt
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterMinAmount('1000000');
                  setFilterMaxAmount('5000000');
                }}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-xs font-bold text-slate-600 cursor-pointer transition"
              >
                1Jt - 5Jt
              </button>
              <button
                type="button"
                onClick={() => {
                  setFilterMinAmount('5000000');
                  setFilterMaxAmount('');
                }}
                className="px-2 py-0.5 rounded bg-slate-100 hover:bg-emerald-100 hover:text-emerald-700 text-xs font-bold text-slate-600 cursor-pointer transition"
              >
                &gt; 5Jt
              </button>
            </div>
          </div>

          <div className="bg-white p-3 rounded-lg border border-slate-200 shadow-2xs space-y-2 lg:col-span-1 md:col-span-2">
            <label htmlFor="nw-transactionfilterpanel-text-xs-font-bold-text-slate" className="text-xs font-bold text-slate-600 flex items-center gap-1">
              <Wallet className="h-3.5 w-3.5 text-blue-600" /> Filter Akun Keuangan
            </label>
            <select id="nw-transactionfilterpanel-text-xs-font-bold-text-slate"
              value={filterAccountId}
              onChange={(e) => setFilterAccountId(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-md px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500 font-semibold text-slate-700"
            >
              <option value="all">Semua Akun Keuangan</option>
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name} (
                  {acc.accountNumber ? maskSensitiveAccountNumber(acc.accountNumber, acc.type) : 'Utama'}
                  )
                </option>
              ))}
            </select>
            <p className="text-xs text-slate-500 font-medium leading-tight pt-1">
              Gunakan panel kriteria untuk menyaring pencatatan transaksi secara presisi.
            </p>
          </div>
        </div>

        <div className="space-y-2 pt-1 border-t border-slate-200/80">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-slate-600 flex items-center gap-1">
              <Tag className="h-3 w-3 text-blue-600" /> Pilih Kategori (Klik untuk menambah / mengurangi filter multi-kategori):
            </span>
            {selectedCategories.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedCategories([])}
                className="text-xs text-rose-700 font-bold hover:underline cursor-pointer"
              >
                Reset Semua Kategori Terpilih ({selectedCategories.length}) ✕
              </button>
            )}
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto pb-1.5 scrollbar-none">
            <button
              type="button"
              onClick={() => {
                setSelectedCategories([]);
                setFilterCategory('all');
              }}
              className={`px-3 py-1 rounded-full text-xs font-extrabold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                selectedCategories.length === 0 && filterCategory === 'all'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
              }`}
            >
              Semua Kategori ({transactions.length})
            </button>
            {allCategories.map((cat) => {
              const isSelected = selectedCategories.includes(cat) || filterCategory === cat;
              const count = transactions.filter((t) => t.category === cat).length;
              if (count === 0 && !isSelected) return null;

              return (
                <button
                  type="button"
                  key={cat}
                  onClick={() => toggleCategorySelection(cat)}
                  className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1.5 border ${
                    isSelected
                      ? 'bg-blue-600 text-white border-blue-600 shadow-xs ring-2 ring-blue-300/50'
                      : 'bg-white hover:bg-slate-100 text-slate-700 border-slate-200'
                  }`}
                >
                  {isSelected ? (
                    <CheckSquare className="h-3 w-3 text-white" />
                  ) : (
                    <Square className="h-3 w-3 text-slate-300" />
                  )}
                  <span>{cat}</span>
                  <span
                    className={`text-xs px-1.5 py-0.2 rounded-full font-bold ${
                      isSelected ? 'bg-blue-800 text-white' : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {showMultiCategoryPanel && (
          <div className="bg-white p-4 rounded-xl border border-blue-200 shadow-xs space-y-4 animate-in fade-in duration-200">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <div className="flex items-center gap-2">
                <Tag className="h-4 w-4 text-blue-600" />
                <span className="text-xs font-bold text-slate-800">
                  Checklist Banyak Kategori Sekaligus ({selectedCategories.length} Terpilih)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedCategories(allCategories)}
                  className="text-xs font-bold text-blue-700 hover:text-blue-800 bg-blue-50 px-2 py-0.5 rounded border border-blue-100 cursor-pointer"
                >
                  Pilih Semua ({allCategories.length})
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedCategories([])}
                  className="text-xs font-bold text-slate-600 hover:text-slate-800 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 cursor-pointer"
                >
                  Kosongkan
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
              <div className="space-y-2 bg-rose-50/40 p-3 rounded-lg border border-rose-100">
                <div className="flex items-center justify-between border-b border-rose-200/60 pb-1.5">
                  <span className="font-bold text-rose-800 text-xs flex items-center gap-1">
                    Pengeluaran ({groupedCategories.expense.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleSelectAllCategoryGroup(groupedCategories.expense)}
                    className="text-xs font-bold text-rose-700 hover:underline cursor-pointer"
                  >
                    {groupedCategories.expense.every((c) => selectedCategories.includes(c))
                      ? 'Kosongkan'
                      : 'Pilih Semua'}
                  </button>
                </div>
                <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                  {groupedCategories.expense.map((cat) => {
                    const isChecked = selectedCategories.includes(cat);
                    const count = transactions.filter((t) => t.category === cat).length;
                    return (
                      <label
                        key={`chk-exp-${cat}`}
                        className={`flex items-center justify-between p-1.5 rounded-md cursor-pointer transition select-none ${
                          isChecked
                            ? 'bg-rose-100/80 font-bold text-rose-900'
                            : 'hover:bg-rose-100/40 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleCategorySelection(cat)}
                            className="rounded text-rose-600 focus:ring-rose-500 h-3.5 w-3.5 cursor-pointer"
                          />
                          <span>{cat}</span>
                        </div>
                        <span className="text-xs text-slate-500 font-semibold">({count})</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 bg-emerald-50/40 p-3 rounded-lg border border-emerald-100">
                <div className="flex items-center justify-between border-b border-emerald-200/60 pb-1.5">
                  <span className="font-bold text-emerald-800 text-xs flex items-center gap-1">
                    Pemasukan ({groupedCategories.income.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => toggleSelectAllCategoryGroup(groupedCategories.income)}
                    className="text-xs font-bold text-emerald-700 hover:underline cursor-pointer"
                  >
                    {groupedCategories.income.every((c) => selectedCategories.includes(c))
                      ? 'Kosongkan'
                      : 'Pilih Semua'}
                  </button>
                </div>
                <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                  {groupedCategories.income.map((cat) => {
                    const isChecked = selectedCategories.includes(cat);
                    const count = transactions.filter((t) => t.category === cat).length;
                    return (
                      <label
                        key={`chk-inc-${cat}`}
                        className={`flex items-center justify-between p-1.5 rounded-md cursor-pointer transition select-none ${
                          isChecked
                            ? 'bg-emerald-100/80 font-bold text-emerald-900'
                            : 'hover:bg-emerald-100/40 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleCategorySelection(cat)}
                            className="rounded text-emerald-600 focus:ring-emerald-500 h-3.5 w-3.5 cursor-pointer"
                          />
                          <span>{cat}</span>
                        </div>
                        <span className="text-xs text-slate-500 font-semibold">({count})</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2 bg-blue-50/40 p-3 rounded-lg border border-blue-100">
                <div className="flex items-center justify-between border-b border-blue-200/60 pb-1.5">
                  <span className="font-bold text-blue-800 text-xs flex items-center gap-1">
                    Tabungan &amp; Investasi (
                    {groupedCategories.saving.concat(groupedCategories.investment).length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      toggleSelectAllCategoryGroup(
                        groupedCategories.saving.concat(groupedCategories.investment)
                      )
                    }
                    className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
                  >
                    {groupedCategories.saving
                      .concat(groupedCategories.investment)
                      .every((c) => selectedCategories.includes(c))
                      ? 'Kosongkan'
                      : 'Pilih Semua'}
                  </button>
                </div>
                <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                  {groupedCategories.saving.concat(groupedCategories.investment).map((cat) => {
                    const isChecked = selectedCategories.includes(cat);
                    const count = transactions.filter((t) => t.category === cat).length;
                    return (
                      <label
                        key={`chk-si-${cat}`}
                        className={`flex items-center justify-between p-1.5 rounded-md cursor-pointer transition select-none ${
                          isChecked
                            ? 'bg-blue-100/80 font-bold text-blue-900'
                            : 'hover:bg-blue-100/40 text-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleCategorySelection(cat)}
                            className="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5 cursor-pointer"
                          />
                          <span>{cat}</span>
                        </div>
                        <span className="text-xs text-slate-500 font-semibold">({count})</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
};
