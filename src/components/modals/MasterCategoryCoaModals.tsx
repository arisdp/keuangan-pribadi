import React from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  CheckCircle2,
  Info,
  Pencil,
  X,
} from 'lucide-react';
import type { CategoryNode } from '../../categoryHierarchy';
import {
  type AccountCOA,
  type CoaSyncReport,
  getCoaReportScope,
} from '../../coaUtils';
import { detectIndonesianBrandByName } from '../../utils/iconRegistry';
import { IconPickerButton } from '../ui/FinanceIcons';

export interface FlatCategoryOption {
  id: string;
  name: string;
  path: string;
  type: CategoryNode['type'];
}

export interface BulkMoveModalState {
  isOpen: boolean;
  actionType: 'delete' | 'rename';
  nodeId: string;
  nodeName: string;
  sourceCategoryNames: string[];
  linkedCount: number;
  sampleTxDesc: string;
  targetCategory: string;
}

export interface SyncReportModalState {
  isOpen: boolean;
  report: CoaSyncReport | null;
}

export type CoaCategoryKind = 'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense';
export type CoaNormalBalanceKind = 'Debet' | 'Kredit';

interface MasterCategoryCoaModalsProps {
  isPersonalMode?: boolean;
  coaList: AccountCOA[];
  flatCategories: FlatCategoryOption[];
  allCategoryNames: string[];
  suggestCoaForParent: (parentId: string) => string;

  // Add Sub-Category Modal
  showAddModal: boolean;
  setShowAddModal: (show: boolean) => void;
  selectedParentId: string;
  setSelectedParentId: (id: string) => void;
  newCategoryType: 'group' | 'subgroup' | 'item';
  setNewCategoryType: (type: 'group' | 'subgroup' | 'item') => void;
  newCategoryName: string;
  setNewCategoryName: (name: string) => void;
  newCategoryCoaCode: string;
  setNewCategoryCoaCode: (code: string) => void;
  newCategoryIconKey: string | undefined;
  setNewCategoryIconKey: (key: string | undefined) => void;
  newCategoryExplanation: string;
  setNewCategoryExplanation: (val: string) => void;
  handleAddSubmit: (e: React.FormEvent) => void;

  // Edit Category COA Link Modal
  editingCategoryCoaNode: CategoryNode | null;
  setEditingCategoryCoaNode: (node: CategoryNode | null) => void;
  editCatCoaCode: string;
  setEditCatCoaCode: (code: string) => void;
  editCatIconKey: string | undefined;
  setEditCatIconKey: (key: string | undefined) => void;
  editCatExplanation: string;
  setEditCatExplanation: (val: string) => void;
  handleSaveCategoryCoaLink: (e: React.FormEvent) => void;

  // Add New COA Modal
  showAddCoaModal: boolean;
  setShowAddCoaModal: (show: boolean) => void;
  newCoaCode: string;
  setNewCoaCode: (code: string) => void;
  newCoaName: string;
  setNewCoaName: (name: string) => void;
  newCoaCategory: CoaCategoryKind;
  setNewCoaCategory: (cat: CoaCategoryKind) => void;
  newCoaBalance: CoaNormalBalanceKind;
  setNewCoaBalance: (bal: CoaNormalBalanceKind) => void;
  newCoaIconKey: string | undefined;
  setNewCoaIconKey: (key: string | undefined) => void;
  newCoaDesc: string;
  setNewCoaDesc: (desc: string) => void;
  handleAddCoaSubmit: (e: React.FormEvent) => void;

  // Edit COA Modal
  editingCoa: AccountCOA | null;
  setEditingCoa: (coa: AccountCOA | null) => void;
  editCoaCode: string;
  setEditCoaCode: (code: string) => void;
  editCoaName: string;
  setEditCoaName: (name: string) => void;
  editCoaCategory: CoaCategoryKind;
  setEditCoaCategory: (cat: CoaCategoryKind) => void;
  editCoaBalance: CoaNormalBalanceKind;
  setEditCoaBalance: (bal: CoaNormalBalanceKind) => void;
  editCoaIconKey: string | undefined;
  setEditCoaIconKey: (key: string | undefined) => void;
  editCoaDesc: string;
  setEditCoaDesc: (desc: string) => void;
  handleEditCoaSubmit: (e: React.FormEvent) => void;

  // Bulk Move Modal
  bulkMoveModalState: BulkMoveModalState;
  setBulkMoveModalState: React.Dispatch<React.SetStateAction<BulkMoveModalState>>;
  executeBulkMoveAndAction: () => void;

  // Manual COA Sync Report Modal
  syncReportModal: SyncReportModalState;
  setSyncReportModal: React.Dispatch<React.SetStateAction<SyncReportModalState>>;
}

export const MasterCategoryCoaModals: React.FC<MasterCategoryCoaModalsProps> = ({
  isPersonalMode = false,
  coaList,
  flatCategories,
  allCategoryNames,
  suggestCoaForParent,
  showAddModal,
  setShowAddModal,
  selectedParentId,
  setSelectedParentId,
  newCategoryType,
  setNewCategoryType,
  newCategoryName,
  setNewCategoryName,
  newCategoryCoaCode,
  setNewCategoryCoaCode,
  newCategoryIconKey,
  setNewCategoryIconKey,
  newCategoryExplanation,
  setNewCategoryExplanation,
  handleAddSubmit,
  editingCategoryCoaNode,
  setEditingCategoryCoaNode,
  editCatCoaCode,
  setEditCatCoaCode,
  editCatIconKey,
  setEditCatIconKey,
  editCatExplanation,
  setEditCatExplanation,
  handleSaveCategoryCoaLink,
  showAddCoaModal,
  setShowAddCoaModal,
  newCoaCode,
  setNewCoaCode,
  newCoaName,
  setNewCoaName,
  newCoaCategory,
  setNewCoaCategory,
  newCoaBalance,
  setNewCoaBalance,
  newCoaIconKey,
  setNewCoaIconKey,
  newCoaDesc,
  setNewCoaDesc,
  handleAddCoaSubmit,
  editingCoa,
  setEditingCoa,
  editCoaCode,
  setEditCoaCode,
  editCoaName,
  setEditCoaName,
  editCoaCategory,
  setEditCoaCategory,
  editCoaBalance,
  setEditCoaBalance,
  editCoaIconKey,
  setEditCoaIconKey,
  editCoaDesc,
  setEditCoaDesc,
  handleEditCoaSubmit,
  bulkMoveModalState,
  setBulkMoveModalState,
  executeBulkMoveAndAction,
  syncReportModal,
  setSyncReportModal,
}) => {
  return (
    <>
      {/* MODAL TAMBAH SUB KATEGORI */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-800 text-sm">
                Tambah Sub-Kategori Baru
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Pilih Kategori Induk (Parent)
                </label>
                <select
                  value={selectedParentId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setSelectedParentId(pid);
                    setNewCategoryCoaCode(suggestCoaForParent(pid));
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {flatCategories
                    .filter((c) => c.type !== 'item')
                    .map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.path} ({opt.type.toUpperCase()})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Tipe Level Kategori Baru
                </label>
                <select
                  value={newCategoryType}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'group' || val === 'subgroup' || val === 'item') {
                      setNewCategoryType(val);
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="group">Kelompok Kategori (Level 1)</option>
                  <option value="subgroup">Sub Kelompok (Level 2)</option>
                  <option value="item">Sub Kategori Spesifik / Item (Level 3)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Nama Kategori Baru <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Biaya Langganan Software, Honor Mengajar, dll"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {isPersonalMode ? (
                <p className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600">
                  Pengelompokan pembukuan diatur otomatis mengikuti grup induk kategori, sehingga Anda cukup mengisi nama dan ikon kategori.
                </p>
              ) : (
                <div>
                  <label className="block text-slate-600 font-bold mb-1">
                    Tautkan ke Kode Perkiraan (COA) <span className="text-rose-500">*</span>
                  </label>
                  <select
                    value={newCategoryCoaCode}
                    onChange={(e) => setNewCategoryCoaCode(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {coaList.map((coa) => (
                      <option key={coa.code} value={coa.code}>
                        [{coa.code}] {coa.name} ({coa.category})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Ikon Kategori (Brand Indonesia &amp; Kategori Umum)
                </label>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={newCategoryIconKey}
                    onChange={setNewCategoryIconKey}
                    autoContext={{
                      name: newCategoryName,
                      coaCode: newCategoryCoaCode,
                    }}
                  />
                  <span className="text-xs text-slate-500 text-right leading-snug">
                    {!newCategoryIconKey && detectIndonesianBrandByName(newCategoryName) ? (
                      <span className="font-bold text-blue-700">
                        Terdeteksi otomatis: {detectIndonesianBrandByName(newCategoryName)?.label}
                      </span>
                    ) : (
                      'Otomatis cocokkan logo brand/nama atau pilih manual'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Penjelasan Dampak di Laporan (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Masuk ke Beban Operasional pada Laporan Laba-Rugi"
                  value={newCategoryExplanation}
                  onChange={(e) => setNewCategoryExplanation(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-black text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition cursor-pointer shadow-xs"
                >
                  <Check className="h-4 w-4" />
                  Simpan Kategori
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL ATUR TAUTAN COA KATEGORI */}
      {editingCategoryCoaNode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-extrabold text-slate-800 text-sm">
                  Atur Ikon &amp; Keterangan Kategori
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Kategori: <span className="font-bold text-slate-800">{editingCategoryCoaNode.name}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCategoryCoaNode(null)}
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCategoryCoaLink} className="space-y-4 text-xs">
              {isPersonalMode ? (
                <p className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600">
                  Klasifikasi laporan mengikuti hierarki Master Kategori secara langsung (tanpa kode COA). Anda cukup menyesuaikan ikon atau catatan kategori.
                </p>
              ) : (
                <div>
                  <label className="block text-slate-600 font-bold mb-1">
                    Kode Perkiraan COA Terhubung
                  </label>
                  <select
                    value={editCatCoaCode}
                    onChange={(e) => {
                      const code = e.target.value;
                      setEditCatCoaCode(code);
                      const matchedCoa = coaList.find((c) => c.code === code);
                      if (matchedCoa) {
                        setEditCatExplanation(
                          `Masuk ke [${matchedCoa.code}] ${matchedCoa.name}. ${getCoaReportScope(matchedCoa.category).impactSummary}`
                        );
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {coaList.map((coa) => (
                      <option key={coa.code} value={coa.code}>
                        [{coa.code}] {coa.name} ({coa.category})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Ikon Kategori (Filter Bank, E-Wallet, Kartu Kredit &amp; Umum)
                </label>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={editCatIconKey}
                    onChange={setEditCatIconKey}
                    autoContext={{
                      name: editingCategoryCoaNode.name,
                      coaCode: editCatCoaCode,
                      transactionType: editingCategoryCoaNode.transactionType,
                    }}
                  />
                  <span className="text-xs text-slate-500 text-right leading-snug">
                    {!editCatIconKey && detectIndonesianBrandByName(editingCategoryCoaNode.name) ? (
                      <span className="font-bold text-blue-700">
                        Brand otomatis: {detectIndonesianBrandByName(editingCategoryCoaNode.name)?.label}
                      </span>
                    ) : (
                      'Klik untuk filter & pilih ikon atau reset ke otomatis'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Penjelasan untuk Laporan Keuangan
                </label>
                <textarea
                  rows={3}
                  value={editCatExplanation}
                  onChange={(e) => setEditCatExplanation(e.target.value)}
                  placeholder="Jelaskan masuk pos mana di Laba-Rugi atau Neraca..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingCategoryCoaNode(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-black text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition cursor-pointer shadow-xs"
                >
                  <Check className="h-4 w-4" />
                  Simpan Perubahan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH COA BARU */}
      {showAddCoaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-800 text-sm">
                Tambah Kode Perkiraan Akun Baru (COA)
              </h3>
              <button
                type="button"
                onClick={() => setShowAddCoaModal(false)}
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddCoaSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Kode Akun (misal: 1250, 5150)
                </label>
                <input
                  type="text"
                  placeholder="Kode 4 digit..."
                  value={newCoaCode}
                  onChange={(e) => setNewCoaCode(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono font-bold text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Nama Akun Perkiraan
                </label>
                <input
                  type="text"
                  placeholder="Nama akun..."
                  value={newCoaName}
                  onChange={(e) => setNewCoaName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Kategori Akun
                </label>
                <select
                  value={newCoaCategory}
                  onChange={(e) => {
                    const nextCat = e.target.value as CoaCategoryKind;
                    setNewCoaCategory(nextCat);
                    setNewCoaBalance(nextCat === 'Asset' || nextCat === 'Expense' ? 'Debet' : 'Kredit');
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  <option value="Asset">Asset (Aset / Harta)</option>
                  <option value="Liability">Liability (Kewajiban / Utang)</option>
                  <option value="Equity">Equity (Ekuitas / Modal)</option>
                  <option value="Income">Income (Pendapatan)</option>
                  <option value="Expense">Expense (Beban / Pengeluaran)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Saldo Normal
                </label>
                <select
                  value={newCoaBalance}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'Debet' || val === 'Kredit') {
                      setNewCoaBalance(val);
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  <option value="Debet">Debet</option>
                  <option value="Kredit">Kredit</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Ikon Akun COA
                </label>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={newCoaIconKey}
                    onChange={setNewCoaIconKey}
                    autoContext={{
                      code: newCoaCode,
                      name: newCoaName,
                      category: newCoaCategory,
                    }}
                  />
                  <span className="text-xs text-slate-500 text-right leading-snug">
                    {!newCoaIconKey && detectIndonesianBrandByName(newCoaName) ? (
                      <span className="font-bold text-blue-700">
                        Brand otomatis: {detectIndonesianBrandByName(newCoaName)?.label}
                      </span>
                    ) : (
                      'Otomatis sesuai brand/kode COA atau filter manual'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Deskripsi / Catatan
                </label>
                <input
                  type="text"
                  placeholder="Keterangan singkat..."
                  value={newCoaDesc}
                  onChange={(e) => setNewCoaDesc(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddCoaModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-lg transition cursor-pointer text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition cursor-pointer text-xs shadow-xs"
                >
                  Simpan Akun COA
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL UBAH / EDIT COA */}
      {editingCoa && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-800 text-sm flex items-center gap-2">
                <Pencil className="h-4 w-4 text-blue-600" />
                Ubah Kode Perkiraan Akun (COA)
              </h3>
              <button
                type="button"
                onClick={() => setEditingCoa(null)}
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleEditCoaSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Kode Akun COA
                </label>
                <input
                  type="text"
                  placeholder="Kode 4 digit..."
                  value={editCoaCode}
                  onChange={(e) => setEditCoaCode(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono font-bold text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Nama Akun Perkiraan
                </label>
                <input
                  type="text"
                  placeholder="Nama akun..."
                  value={editCoaName}
                  onChange={(e) => setEditCoaName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Kategori Akun
                </label>
                <select
                  value={editCoaCategory}
                  onChange={(e) => {
                    const val = e.target.value as CoaCategoryKind;
                    setEditCoaCategory(val);
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  <option value="Asset">Asset (Aset / Harta)</option>
                  <option value="Liability">Liability (Kewajiban / Utang)</option>
                  <option value="Equity">Equity (Ekuitas / Modal)</option>
                  <option value="Income">Income (Pendapatan)</option>
                  <option value="Expense">Expense (Beban / Pengeluaran)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Saldo Normal
                </label>
                <select
                  value={editCoaBalance}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'Debet' || val === 'Kredit') {
                      setEditCoaBalance(val);
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  <option value="Debet">Debet</option>
                  <option value="Kredit">Kredit</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Ikon Akun COA
                </label>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={editCoaIconKey}
                    onChange={setEditCoaIconKey}
                    autoContext={{
                      code: editCoaCode,
                      name: editCoaName,
                      category: editCoaCategory,
                    }}
                  />
                  <span className="text-xs text-slate-500 text-right leading-snug">
                    {!editCoaIconKey && detectIndonesianBrandByName(editCoaName) ? (
                      <span className="font-bold text-blue-700">
                        Brand otomatis: {detectIndonesianBrandByName(editCoaName)?.label}
                      </span>
                    ) : (
                      'Otomatis atau filter Bank / E-Wallet / Umum'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-600 mb-1">
                  Deskripsi / Catatan
                </label>
                <input
                  type="text"
                  placeholder="Keterangan singkat..."
                  value={editCoaDesc}
                  onChange={(e) => setEditCoaDesc(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingCoa(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-lg transition cursor-pointer text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition cursor-pointer text-xs shadow-xs flex items-center gap-1.5"
                >
                  <Check className="h-4 w-4" />
                  Simpan Perubahan COA
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PEMINDAHAN MASSAL TRANSAKSI */}
      {bulkMoveModalState.isOpen && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-xl shadow-lg max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="bg-amber-700 px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ArrowRightLeft className="h-5 w-5 text-amber-100" />
                <h3 className="font-extrabold text-base">Pemindahan Massal Transaksi (Bulk Move)</h3>
              </div>
              <button
                type="button"
                onClick={() => setBulkMoveModalState((prev) => ({ ...prev, isOpen: false }))}
                className="p-1 hover:bg-white/20 rounded-lg transition text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm text-amber-900 font-bold">
                      Kategori &quot;{bulkMoveModalState.nodeName}&quot; Masih Digunakan!
                    </p>
                    <p className="text-xs text-amber-800 mt-1">
                      Ditemukan <span className="font-extrabold">{bulkMoveModalState.linkedCount} transaksi</span> di Jurnal yang terikat dengan kategori ini.
                    </p>
                    {bulkMoveModalState.sampleTxDesc && (
                      <p className="text-xs text-amber-800 italic mt-1 bg-amber-100/60 px-2 py-1 rounded">
                        Contoh: &quot;{bulkMoveModalState.sampleTxDesc}&quot;
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">
                  Pilih Kategori Tujuan Baru
                </label>
                <select
                  value={bulkMoveModalState.targetCategory}
                  onChange={(e) =>
                    setBulkMoveModalState((prev) => ({ ...prev, targetCategory: e.target.value }))
                  }
                  className="w-full bg-slate-50 border border-slate-300 rounded-lg px-3.5 py-2.5 text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-amber-500 focus:bg-white focus:outline-none"
                >
                  {allCategoryNames
                    .filter((cat) => !bulkMoveModalState.sourceCategoryNames.includes(cat))
                    .map((catName) => (
                      <option key={catName} value={catName}>
                        {catName}
                      </option>
                    ))}
                </select>
                <p className="text-xs text-slate-600 mt-1.5 flex items-center gap-1">
                  <Info className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                  Seluruh {bulkMoveModalState.linkedCount} transaksi akan dipindahkan ke kategori ini secara otomatis tanpa perlu diubah satu per satu.
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setBulkMoveModalState((prev) => ({ ...prev, isOpen: false }))}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={executeBulkMoveAndAction}
                  className="px-5 py-2.5 bg-amber-700 hover:bg-amber-800 text-white font-extrabold text-xs rounded-lg shadow-xs transition flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowRightLeft className="h-4 w-4" />
                  Pindahkan {bulkMoveModalState.linkedCount} Transaksi &amp; {bulkMoveModalState.actionType === 'delete' ? 'Hapus' : 'Lanjutkan Edit'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual COA Sync Report Modal */}
      {syncReportModal && syncReportModal.isOpen && syncReportModal.report && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 animate-fadeIn">
          <div
            className="fixed inset-0 bg-slate-950/70 transition-opacity"
            onClick={() => setSyncReportModal({ isOpen: false, report: null })}
          />
          <div className="bg-white rounded-xl border border-slate-200 shadow-lg max-w-lg w-full overflow-hidden relative z-10 p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="h-6 w-6" />
                <h3 className="font-extrabold text-slate-800 text-sm">
                  Hasil Sinkronisasi Manual Akun &amp; COA
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSyncReportModal({ isOpen: false, report: null })}
                aria-label="Tutup laporan sinkronisasi"
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              {syncReportModal.report.summaryMessage}
            </p>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 max-h-60 overflow-y-auto">
              <div className="text-xs font-extrabold text-slate-600 flex justify-between border-b border-slate-200 pb-1.5">
                <span>Akun Rekening</span>
                <span>Terkoneksi Master COA</span>
              </div>
              {syncReportModal.report.items.map((item) => (
                <div
                  key={item.accountId}
                  className="flex items-center justify-between text-xs py-1 border-b border-slate-100 last:border-none"
                >
                  <div>
                    <p className="font-bold text-slate-800">{item.accountName}</p>
                    <p className="text-xs text-slate-500 font-mono uppercase">{item.type}</p>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-black text-blue-700 bg-blue-50 px-2 py-0.5 rounded text-xs">
                      COA {item.coaCode}
                    </span>
                    <p className="text-xs font-semibold text-slate-600 mt-0.5">{item.coaName}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSyncReportModal({ isOpen: false, report: null })}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold transition shadow-xs cursor-pointer"
              >
                Tutup &amp; Simpan
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
