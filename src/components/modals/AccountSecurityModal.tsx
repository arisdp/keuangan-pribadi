import React, { useEffect, useState } from 'react';
import { useEscapeClose } from '../../hooks/useEscapeClose';
import { User } from '../../types';
import {
  changePasswordPostgres,
  deleteAccountPostgres,
  getRecoveryCodesStatusPostgres,
  regenerateRecoveryCodesPostgres,
  revokeAllSessionsPostgres,
} from '../../api/authApi';
import { showToast } from '../../utils/toast';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Lock,
  LogOut,
  Shield,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';

interface AccountSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  onAccountDeleted: () => void;
}

export const AccountSecurityModal: React.FC<AccountSecurityModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onAccountDeleted,
}) => {
  const [activeTab, setActiveTab] = useState<'password' | 'privacy' | 'delete'>('password');

  // Change password states
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [isSavingPassword, setIsSavingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  // Recovery codes state
  const [remainingRecoveryCodes, setRemainingRecoveryCodes] = useState<number | null>(null);
  const [generatedRecoveryCodes, setGeneratedRecoveryCodes] = useState<string[] | null>(null);
  const [recoveryPasswordConfirm, setRecoveryPasswordConfirm] = useState('');
  const [isGeneratingCodes, setIsGeneratingCodes] = useState(false);
  const [isRevokingSessions, setIsRevokingSessions] = useState(false);
  const [sessionsRevokedNotice, setSessionsRevokedNotice] = useState<string | null>(null);

  // Delete account states (UU PDP)
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEscapeClose(isOpen && Boolean(currentUser), onClose);

  useEffect(() => {
    if (!isOpen || !currentUser) return;
    getRecoveryCodesStatusPostgres()
      .then((res) => setRemainingRecoveryCodes(res.remainingCount))
      .catch(() => setRemainingRecoveryCodes(null));
  }, [isOpen, currentUser]);

  const handleRegenerateRecoveryCodes = async () => {
    if (!recoveryPasswordConfirm.trim()) {
      showToast({
        type: 'warning',
        title: 'Konfirmasi Password Diperlukan',
        message: 'Masukkan kata sandi saat ini sebelum membuat kode pemulihan baru.',
      });
      return;
    }
    setIsGeneratingCodes(true);
    try {
      const res = await regenerateRecoveryCodesPostgres(recoveryPasswordConfirm.trim());
      setGeneratedRecoveryCodes(res.codes);
      setRemainingRecoveryCodes(res.remainingCount);
      setRecoveryPasswordConfirm('');
      showToast({
        type: 'success',
        title: 'Kode Pemulihan Dibuat',
        message: 'Simpan 8 kode pemulihan ini di tempat aman. Kode hanya ditampilkan satu kali.',
        duration: 6000,
      });
    } catch (err: unknown) {
      showToast({
        type: 'error',
        title: 'Gagal Membuat Kode Pemulihan',
        message: err instanceof Error ? err.message : 'Silakan coba lagi beberapa saat.',
      });
    } finally {
      setIsGeneratingCodes(false);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setIsRevokingSessions(true);
    setSessionsRevokedNotice(null);
    try {
      const res = await revokeAllSessionsPostgres(true);
      const msg =
        res.message ||
        'Seluruh sesi login di perangkat lain telah dikeluarkan. Perangkat ini tetap aktif.';
      setSessionsRevokedNotice(msg);
      showToast({
        type: 'success',
        title: 'Sesi Perangkat Lain Dicabut',
        message: msg,
        duration: 5500,
      });
    } catch (err: unknown) {
      showToast({
        type: 'error',
        title: 'Gagal Mencabut Sesi',
        message: err instanceof Error ? err.message : 'Silakan coba lagi beberapa saat.',
      });
    } finally {
      setIsRevokingSessions(false);
    }
  };

  if (!isOpen || !currentUser) return null;

  const isGoogleUser = String(currentUser.uid || '').startsWith('user-google-');

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword.trim()) {
      setPasswordError('Password saat ini wajib diisi.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('Password baru minimal terdiri dari 6 karakter.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('Konfirmasi password baru tidak cocok.');
      return;
    }

    setIsSavingPassword(true);
    try {
      await changePasswordPostgres(currentPassword, newPassword);
      setPasswordSuccess('Kata sandi akun berhasil diperbarui dengan enkripsi scrypt.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      showToast({
        type: 'success',
        title: 'Password Diperbarui',
        message: 'Kata sandi akun Anda berhasil diubah secara aman di server.',
      });
    } catch (err: unknown) {
      setPasswordError(err instanceof Error ? err.message : 'Gagal memperbarui kata sandi.');
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setDeleteError(null);

    if (deleteConfirmText.trim().toUpperCase() !== 'HAPUS AKUN') {
      setDeleteError('Ketik persis "HAPUS AKUN" untuk melanjutkan penghapusan permanen.');
      return;
    }
    if (!isGoogleUser && !deletePassword.trim()) {
      setDeleteError('Masukkan password akun Anda untuk verifikasi keamanan.');
      return;
    }

    setIsDeleting(true);
    try {
      await deleteAccountPostgres(deleteConfirmText.trim().toUpperCase(), deletePassword || undefined);
      showToast({
        type: 'info',
        title: 'Akun Dihapus Permanen',
        message: 'Seluruh data akun Anda di server telah dihapus sesuai hak hapus UU PDP.',
        duration: 6000,
      });
      onClose();
      onAccountDeleted();
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : 'Gagal menghapus akun.');
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 animate-fadeIn">
      <div className="bg-white rounded-xl max-w-xl w-full p-6 space-y-5 border border-slate-200 shadow-lg max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-slate-900 text-white rounded-lg">
              <Shield className="h-5 w-5 text-emerald-400" />
            </div>
            <div>
              <h3 className="font-extrabold text-slate-900 text-sm sm:text-base">
                Keamanan Akun &amp; Privasi (UU PDP)
              </h3>
              <p className="text-xs text-slate-600">
                {currentUser.fullName} · <span className="font-mono">{currentUser.username}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('password')}
            className={`flex-1 py-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition ${
              activeTab === 'password'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <KeyRound className="h-3.5 w-3.5" />
            Ganti Sandi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('privacy')}
            className={`flex-1 py-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition ${
              activeTab === 'privacy'
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Kebijakan Privasi
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('delete')}
            className={`flex-1 py-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer transition ${
              activeTab === 'delete'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Hapus Akun
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto space-y-4 pr-1">
          {activeTab === 'password' && (
            <form onSubmit={handleChangePassword} className="space-y-3.5">
              {isGoogleUser && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-800">
                  Akun Anda masuk melalui <strong>Google OAuth</strong>. Pengelolaan kata sandi dilakukan langsung
                  melalui Akun Google Anda.
                </div>
              )}
              {passwordError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
                  {passwordError}
                </div>
              )}
              {passwordSuccess && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{passwordSuccess}</span>
                </div>
              )}
              <div>
                <label htmlFor="nw-accountsecuritymodal-block-text-xs-font-bold-text" className="block text-xs font-bold text-slate-600 mb-1">Password Saat Ini</label>
                <input id="nw-accountsecuritymodal-block-text-xs-font-bold-text"
                  type="password"
                  value={currentPassword}
                  disabled={isGoogleUser}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs disabled:opacity-50"
                  required
                />
              </div>
              <div>
                <label htmlFor="nw-accountsecuritymodal-block-text-xs-font-bold-text-2" className="block text-xs font-bold text-slate-600 mb-1">Password Baru (min. 6 karakter)</label>
                <input id="nw-accountsecuritymodal-block-text-xs-font-bold-text-2"
                  type="password"
                  value={newPassword}
                  disabled={isGoogleUser}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs disabled:opacity-50"
                  required
                />
              </div>
              <div>
                <label htmlFor="nw-accountsecuritymodal-block-text-xs-font-bold-text-3" className="block text-xs font-bold text-slate-600 mb-1">Konfirmasi Password Baru</label>
                <input id="nw-accountsecuritymodal-block-text-xs-font-bold-text-3"
                  type="password"
                  value={confirmNewPassword}
                  disabled={isGoogleUser}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs disabled:opacity-50"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={isGoogleUser || isSavingPassword}
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-xs font-black cursor-pointer flex items-center justify-center gap-2"
              >
                <Lock className="h-3.5 w-3.5" />
                {isSavingPassword ? 'Menyimpan...' : 'Perbarui Kata Sandi'}
              </button>

              {!isGoogleUser && (
                <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-slate-800">Kode Pemulihan 1x Pakai (Recovery Codes)</p>
                      <p className="text-xs text-slate-600 mt-0.5">
                        Digunakan di halaman Lupa Kata Sandi agar akun Anda tidak pernah terkunci permanen.
                      </p>
                    </div>
                    <span className="text-xs font-mono font-bold px-2 py-1 rounded-md bg-slate-100 text-slate-700 shrink-0">
                      {remainingRecoveryCodes !== null ? `Sisa ${remainingRecoveryCodes} kode` : 'Memuat...'}
                    </span>
                  </div>

                  {generatedRecoveryCodes && (
                    <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 space-y-2">
                      <p className="text-xs font-bold text-amber-900">
                        Simpan sekarang! Kode ini hanya tampil sekali dan disimpan terenkripsi di server:
                      </p>
                      <div className="grid grid-cols-2 gap-1.5 font-mono text-xs font-bold text-slate-900">
                        {generatedRecoveryCodes.map((code) => (
                          <div key={code} className="bg-white px-2.5 py-1.5 rounded-md border border-amber-200 text-center">
                            {code}
                          </div>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(generatedRecoveryCodes.join('\n')).catch(() => {});
                          showToast({
                            type: 'success',
                            title: 'Kode Disalin',
                            message: '8 kode pemulihan telah disalin ke clipboard.',
                          });
                        }}
                        className="w-full py-1.5 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-900 text-xs font-bold cursor-pointer"
                      >
                        Salin Semua Kode Pemulihan
                      </button>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label
                      htmlFor="recovery-confirm-password"
                      className="block text-xs font-bold text-slate-600"
                    >
                      Konfirmasi Password Saat Ini (Wajib untuk Buat Kode Pemulihan)
                    </label>
                    <input
                      id="recovery-confirm-password"
                      type="password"
                      value={recoveryPasswordConfirm}
                      onChange={(e) => setRecoveryPasswordConfirm(e.target.value)}
                      placeholder="Masukkan password akun saat ini"
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={isGeneratingCodes || !recoveryPasswordConfirm.trim()}
                      onClick={handleRegenerateRecoveryCodes}
                      className="w-full py-2 rounded-xl bg-blue-50 hover:bg-blue-100 border border-blue-200 text-blue-800 text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {isGeneratingCodes
                        ? 'Membuat 8 Kode Pemulihan...'
                        : remainingRecoveryCodes && remainingRecoveryCodes > 0
                          ? 'Buat Ulang 8 Kode Pemulihan Baru'
                          : 'Aktifkan & Buat 8 Kode Pemulihan'}
                    </button>
                  </div>
                </div>
              )}
              <div className="mt-4 pt-4 border-t border-slate-200 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      Keluar dari Semua Perangkat Lain
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Cabut sesi login di browser atau ponsel lain tanpa perlu mengganti kata sandi.
                      Perangkat yang sedang Anda pakai saat ini tetap masuk.
                    </p>
                  </div>
                </div>
                {sessionsRevokedNotice && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{sessionsRevokedNotice}</span>
                  </div>
                )}
                <button
                  type="button"
                  disabled={isRevokingSessions}
                  onClick={handleRevokeOtherSessions}
                  className="w-full py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {isRevokingSessions
                    ? 'Mencabut Sesi Perangkat Lain...'
                    : 'Keluar dari Semua Perangkat Lain'}
                </button>
              </div>
            </form>
          )}

          {activeTab === 'privacy' && (
            <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 space-y-1">
                <div className="font-black text-emerald-900">1. Penyimpanan &amp; Keamanan Data</div>
                <p>
                  Seluruh data keuangan Anda disimpan di server cloud terenkripsi TLS/SSL dan diisolasi
                  ketat per akun melalui sesi aman. Browser tidak menyimpan salinan data keuangan mentah di penyimpanan lokal.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-black text-slate-900">2. Pemrosesan Asisten AI (Google Gemini)</div>
                <p>
                  Saat Anda menjalankan fitur analisis AI, ringkasan data periode yang relevan diproses melalui server
                  dengan Google Gemini. Bila layanan AI tidak aktif, aplikasi menampilkan penanda
                  <strong> Mode Estimasi Lokal (Non-AI)</strong> tanpa mengarang angka.
                </p>
              </div>
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1">
                <div className="font-black text-slate-900">3. Hak Subjek Data (UU PDP No. 27 Tahun 2022)</div>
                <p>
                  Anda dapat mengekspor seluruh data Anda kapan saja melalui menu <strong>Backup
                  Terenkripsi</strong> atau <strong>Ekspor Excel/PDF</strong>, serta menghapus akun dan seluruh
                  data Anda secara permanen melalui tab <strong>Hapus Akun</strong>.
                </p>
              </div>
            </div>
          )}

          {activeTab === 'delete' && (
            <form onSubmit={handleDeleteAccount} className="space-y-3.5">
              <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-rose-700 shrink-0 mt-0.5" />
                <div>
                  <div className="font-black">Tindakan Permanen: Tidak Dapat Dibatalkan</div>
                  <p className="mt-0.5">
                    Menghapus akun akan menghapus permanen profil serta seluruh data transaksi, saldo rekening,
                    tutup buku, arsip dokumen, aset, utang, dan pengaturan Anda di server.
                    Disarankan mengunduh <strong>Backup Terenkripsi</strong> terlebih dahulu.
                  </p>
                </div>
              </div>
              {deleteError && (
                <div className="p-3 rounded-xl bg-rose-100 border border-rose-300 text-xs text-rose-800 font-semibold">
                  {deleteError}
                </div>
              )}
              {!isGoogleUser && (
                <div>
                  <label htmlFor="nw-accountsecuritymodal-block-text-xs-font-bold-text-4" className="block text-xs font-bold text-slate-600 mb-1">Verifikasi Password Akun</label>
                  <input id="nw-accountsecuritymodal-block-text-xs-font-bold-text-4"
                    type="password"
                    value={deletePassword}
                    onChange={(e) => setDeletePassword(e.target.value)}
                    placeholder="Masukkan password saat ini"
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs"
                    required
                  />
                </div>
              )}
              <div>
                <label htmlFor="nw-accountsecuritymodal-block-text-xs-font-bold-text-5" className="block text-xs font-bold text-slate-600 mb-1">
                  Ketik <span className="font-mono text-rose-700 font-black">HAPUS AKUN</span> untuk konfirmasi
                </label>
                <input id="nw-accountsecuritymodal-block-text-xs-font-bold-text-5"
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  placeholder="HAPUS AKUN"
                  className="w-full bg-slate-50 border border-rose-300 rounded-xl px-3 py-2 text-xs font-mono font-bold"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={isDeleting || deleteConfirmText.trim().toUpperCase() !== 'HAPUS AKUN'}
                className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:bg-slate-300 text-white text-xs font-black cursor-pointer flex items-center justify-center gap-2"
              >
                <Trash2 className="h-3.5 w-3.5" />
                {isDeleting ? 'Menghapus Akun...' : 'Hapus Akun & Seluruh Data Permanen'}
              </button>
              <div className="mt-4 pt-4 border-t border-slate-200 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-slate-800">
                      Keluar dari Semua Perangkat Lain
                    </p>
                    <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">
                      Cabut sesi login di browser atau ponsel lain tanpa perlu mengganti kata sandi.
                      Perangkat yang sedang Anda pakai saat ini tetap masuk.
                    </p>
                  </div>
                </div>
                {sessionsRevokedNotice && (
                  <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-semibold flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>{sessionsRevokedNotice}</span>
                  </div>
                )}
                <button
                  type="button"
                  disabled={isRevokingSessions}
                  onClick={handleRevokeOtherSessions}
                  className="w-full py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 text-xs font-bold cursor-pointer disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  {isRevokingSessions
                    ? 'Mencabut Sesi Perangkat Lain...'
                    : 'Keluar dari Semua Perangkat Lain'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
