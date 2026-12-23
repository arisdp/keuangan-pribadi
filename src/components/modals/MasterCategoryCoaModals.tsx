import React from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Check,
  Info,
  X,
} from 'lucide-react';
import type { CategoryNode } from '../../categoryHierarchy';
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

interface MasterCategoryCoaModalsProps {
  flatCategories: FlatCategoryOption[];
  allCategoryNames: string[];

  // Add Sub-Category Modal
  showAddModal: boolean;
  setShowAddModal: (show: boolean) => void;
  selectedParentId: string;
  setSelectedParentId: (id: string) => void;
  newCategoryType: 'group' | 'subgroup' | 'item';
  setNewCategoryType: (type: 'group' | 'subgroup' | 'item') => void;
  newCategoryName: string;
  setNewCategoryName: (name: string) => void;
  newCategoryIconKey: string | undefined;
  setNewCategoryIconKey: (key: string | undefined) => void;
  newCategoryExplanation: string;
  setNewCategoryExplanation: (val: string) => void;
  handleAddSubmit: (e: React.FormEvent) => void;

  // Edit Category Icon & Explanation Modal
  editingCategoryNode: CategoryNode | null;
  setEditingCategoryNode: (node: CategoryNode | null) => void;
  editCatIconKey: string | undefined;
  setEditCatIconKey: (key: string | undefined) => void;
  editCatExplanation: string;
  setEditCatExplanation: (val: string) => void;
  handleSaveCategoryDetails: (e: React.FormEvent) => void;

  // Bulk Move Modal
  bulkMoveModalState: BulkMoveModalState;
  setBulkMoveModalState: React.Dispatch<React.SetStateAction<BulkMoveModalState>>;
  executeBulkMoveAndAction: () => void;
}

export const MasterCategoryCoaModals: React.FC<MasterCategoryCoaModalsProps> = ({
  flatCategories,
  allCategoryNames,
  showAddModal,
  setShowAddModal,
  selectedParentId,
  setSelectedParentId,
  newCategoryType,
  setNewCategoryType,
  newCategoryName,
  setNewCategoryName,
  newCategoryIconKey,
  setNewCategoryIconKey,
  newCategoryExplanation,
  setNewCategoryExplanation,
  handleAddSubmit,
  editingCategoryNode,
  setEditingCategoryNode,
  editCatIconKey,
  setEditCatIconKey,
  editCatExplanation,
  setEditCatExplanation,
  handleSaveCategoryDetails,
  bulkMoveModalState,
  setBulkMoveModalState,
  executeBulkMoveAndAction,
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
                aria-label="Tutup modal tambah kategori"
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-4 text-xs">
              <div>
                <label htmlFor="nw-mastercategorycoamodals-block-text-slate-600-font-bo" className="block text-slate-600 font-bold mb-1">
                  Pilih Kategori Induk
                </label>
                <select id="nw-mastercategorycoamodals-block-text-slate-600-font-bo"
                  value={selectedParentId}
                  onChange={(e) => setSelectedParentId(e.target.value)}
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
                <label htmlFor="nw-mastercategorycoamodals-block-text-slate-600-font-bo-2" className="block text-slate-600 font-bold mb-1">
                  Tipe Level Kategori Baru
                </label>
                <select id="nw-mastercategorycoamodals-block-text-slate-600-font-bo-2"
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
                <label htmlFor="nw-mastercategorycoamodals-block-text-slate-600-font-bo-3" className="block text-slate-600 font-bold mb-1">
                  Nama Kategori Baru <span className="text-rose-500">*</span>
                </label>
                <input id="nw-mastercategorycoamodals-block-text-slate-600-font-bo-3"
                  type="text"
                  required
                  placeholder="Contoh: Biaya Langganan Software, Honor Mengajar"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <p className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600">
                Pengelompokan laporan mengikuti grup induk Master Kategori secara otomatis.
              </p>

              <div>
                <span className="block text-slate-600 font-bold mb-1">
                  Ikon Kategori (Brand Indonesia &amp; Kategori Umum)
                </span>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={newCategoryIconKey}
                    onChange={setNewCategoryIconKey}
                    autoContext={{
                      name: newCategoryName,
                    }}
                  />
                  <span className="text-xs text-slate-500 text-right leading-snug">
                    {!newCategoryIconKey && detectIndonesianBrandByName(newCategoryName) ? (
                      <span className="font-bold text-blue-700">
                        Terdeteksi otomatis: {detectIndonesianBrandByName(newCategoryName)?.label}
                      </span>
                    ) : (
                      'Otomatis cocokkan logo brand atau pilih manual'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="nw-mastercategorycoamodals-block-text-slate-600-font-bo-4" className="block text-slate-600 font-bold mb-1">
                  Penjelasan di Laporan (Opsional)
                </label>
                <input id="nw-mastercategorycoamodals-block-text-slate-600-font-bo-4"
                  type="text"
                  placeholder="Contoh: Masuk ke Pengeluaran Rutin bulanan"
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

      {/* MODAL ATUR IKON & KETERANGAN KATEGORI */}
      {editingCategoryNode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-md w-full p-6 shadow-lg border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-extrabold text-slate-800 text-sm">
                  Atur Ikon &amp; Keterangan Kategori
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Kategori: <span className="font-bold text-slate-800">{editingCategoryNode.name}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCategoryNode(null)}
                aria-label="Tutup modal ubah kategori"
                className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveCategoryDetails} className="space-y-4 text-xs">
              <p className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-xs text-slate-600">
                Klasifikasi laporan mengikuti hierarki Master Kategori secara langsung. Anda cukup menyesuaikan ikon atau catatan kategori.
              </p>

              <div>
                <span className="block text-slate-600 font-bold mb-1">
                  Ikon Kategori (Bank, E-Wallet, Kartu Kredit &amp; Umum)
                </span>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={editCatIconKey}
                    onChange={setEditCatIconKey}
                    autoContext={{
                      name: editingCategoryNode.name,
                      transactionType: editingCategoryNode.transactionType,
                    }}
                  />
                  <span className="text-xs text-slate-500 text-right leading-snug">
                    {!editCatIconKey && detectIndonesianBrandByName(editingCategoryNode.name) ? (
                      <span className="font-bold text-blue-700">
                        Brand otomatis: {detectIndonesianBrandByName(editingCategoryNode.name)?.label}
                      </span>
                    ) : (
                      'Klik untuk pilih ikon atau reset ke otomatis'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label htmlFor="nw-mastercategorycoamodals-block-text-slate-600-font-bo-5" className="block text-slate-600 font-bold mb-1">
                  Catatan Kategori di Laporan
                </label>
                <textarea id="nw-mastercategorycoamodals-block-text-slate-600-font-bo-5"
                  rows={3}
                  value={editCatExplanation}
                  onChange={(e) => setEditCatExplanation(e.target.value)}
                  placeholder="Jelaskan kegunaan kategori ini di laporan..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingCategoryNode(null)}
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

      {/* MODAL PEMINDAHAN MASSAL TRANSAKSI */}
      {bulkMoveModalState.isOpen && (
        <div className="fixed inset-0 bg-slate-900/60 flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-xl shadow-lg max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="bg-amber-700 px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ArrowRightLeft className="h-5 w-5 text-amber-100" />
                <h3 className="font-extrabold text-base">Pemindahan Massal Transaksi</h3>
              </div>
              <button
                type="button"
                onClick={() => setBulkMoveModalState((prev) => ({ ...prev, isOpen: false }))}
                aria-label="Tutup modal pemindahan massal"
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
                      Kategori &quot;{bulkMoveModalState.nodeName}&quot; Masih Digunakan
                    </p>
                    <p className="text-xs text-amber-800 mt-1">
                      Ditemukan <span className="font-extrabold">{bulkMoveModalState.linkedCount} transaksi</span> yang terikat dengan kategori ini.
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
                <label htmlFor="nw-mastercategorycoamodals-block-text-xs-font-bold-text" className="block text-xs font-bold text-slate-700 mb-2">
                  Pilih Kategori Tujuan Baru
                </label>
                <select id="nw-mastercategorycoamodals-block-text-xs-font-bold-text"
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
                  Seluruh {bulkMoveModalState.linkedCount} transaksi akan dipindahkan ke kategori tujuan secara otomatis.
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
    </>
  );
};
