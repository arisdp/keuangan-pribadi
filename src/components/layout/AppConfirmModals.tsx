import React from 'react';
import { AlertTriangle, LogOut } from 'lucide-react';
import type { User } from '../../types';
import { useEscapeClose } from '../../hooks/useEscapeClose';

export interface AppConfirmModalsProps {
  currentUser: User | null;
  showLogoutModal: boolean;
  onCancelLogout: () => void;
  onConfirmLogout: () => void;
  showResetDataModal: boolean;
  resetConfirmText: string;
  setResetConfirmText: (val: string) => void;
  isResettingData: boolean;
  onCancelResetData: () => void;
  onConfirmResetData: () => void;
}

export const AppConfirmModals: React.FC<AppConfirmModalsProps> = ({
  currentUser,
  showLogoutModal,
  onCancelLogout,
  onConfirmLogout,
  showResetDataModal,
  resetConfirmText,
  setResetConfirmText,
  isResettingData,
  onCancelResetData,
  onConfirmResetData,
}) => {
  useEscapeClose(showLogoutModal, onCancelLogout);
  useEscapeClose(showResetDataModal && !isResettingData, onCancelResetData);

  return (
    <>
      {showLogoutModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fadeIn">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Konfirmasi Keluar"
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-lg space-y-5"
          >
            <div className="flex items-center gap-3.5">
              <div className="p-3 bg-rose-50 text-rose-700 border border-rose-200 rounded-xl shrink-0">
                <LogOut className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Konfirmasi Keluar</h3>
                <p className="text-xs text-slate-600 font-medium">
                  Apakah Anda yakin ingin keluar dari akun Nusantara Wealth?
                </p>
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 text-xs text-slate-600">
              Pengguna saat ini:{' '}
              <strong className="text-slate-900 font-bold">
                {currentUser?.fullName || currentUser?.username}
              </strong>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onCancelLogout}
                className="px-4 py-2.5 min-h-[44px] rounded-lg border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-100 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={onConfirmLogout}
                className="px-4 py-2.5 min-h-[44px] rounded-lg bg-rose-700 hover:bg-rose-800 text-white font-semibold text-xs transition cursor-pointer flex items-center gap-2"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Ya, Keluar Akun
              </button>
            </div>
          </div>
        </div>
      )}

      {showResetDataModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 animate-fadeIn">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Reset Seluruh Data Keuangan"
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-lg space-y-5"
          >
            <div className="flex items-center gap-3.5">
              <div className="p-3 bg-amber-50 text-amber-700 border border-amber-200 rounded-xl shrink-0">
                <AlertTriangle className="h-6 w-6" aria-hidden="true" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-base">Reset Seluruh Data Keuangan</h3>
                <p className="text-xs text-slate-600 font-medium">
                  Menghapus seluruh transaksi lama, utang, investasi, transaksi berulang, dan target, serta menyisakan data default awal (saldo Rp 0).
                </p>
              </div>
            </div>

            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 space-y-1">
              <p className="font-bold text-slate-800">Yang akan dipertahankan (kondisi awal Rp 0):</p>
              <p>• Akun default (Dompet Tunai, Rekening Bank, Gopay / E-Wallet) saldo Rp 0</p>
              <p>• Kategori master, COA standar, &amp; anggaran default limit Rp 0</p>
            </div>

            <div className="space-y-3">
              <p className="text-xs text-slate-600 leading-relaxed font-medium">
                Untuk mengonfirmasi penghapusan permanen (lokal &amp; cloud), ketik kata{' '}
                <strong className="text-rose-700 font-bold">HAPUS</strong> di bawah ini:
              </p>
              <input
                type="text"
                placeholder="Ketik HAPUS"
                value={resetConfirmText}
                onChange={(e) => setResetConfirmText(e.target.value)}
                disabled={isResettingData}
                className="w-full px-3.5 py-2.5 min-h-[44px] bg-slate-50 border border-slate-300 rounded-lg text-xs font-bold text-slate-900 uppercase focus:outline-none focus:ring-2 focus:ring-rose-500/50"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={onCancelResetData}
                disabled={isResettingData}
                className="px-4 py-2.5 min-h-[44px] rounded-lg border border-slate-300 text-slate-700 font-semibold text-xs hover:bg-slate-100 transition cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={resetConfirmText.trim() !== 'HAPUS' || isResettingData}
                onClick={onConfirmResetData}
                className="px-4 py-2.5 min-h-[44px] rounded-lg bg-rose-700 hover:bg-rose-800 disabled:bg-slate-300 text-white font-semibold text-xs transition cursor-pointer disabled:cursor-not-allowed"
              >
                {isResettingData ? 'Mereset Data...' : 'Reset Semua Data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
