import React, { useState } from 'react';
import { useEscapeClose } from '../../hooks/useEscapeClose';
import { logger } from '../../utils/logger';
import {
  Shield,
  Download,
  Upload,
  Key,
  Eye,
  EyeOff,
  Lock,
  CheckCircle2,
  AlertCircle,
  FileJson,
  RefreshCw,
  X,
  RotateCcw
} from 'lucide-react';
import {
  encryptBackupData,
  decryptBackupData,
  EncryptedBackupPayload
} from '../../utils/cryptoBackup';
import { toLocalYYYYMMDD } from '../../utils/accountingEngine';
import { stripSensitiveAccountNumbersForServer } from '../../utils/localAccountNumberVault';
import {
  bundleServerReceiptsForBackup,
  collectServerReceiptKeys,
  restoreBundledReceiptsFromBackup,
  type BundledReceiptAttachment,
} from '../../utils/backupReceiptBundler';
import {
  Transaction,
  Account,
  CategoryBudget,
  CategorizationRule,
  Debt,
  InvestmentAsset,
  InvestmentGoal,
  FixedAsset,
  EmergencyFundConfig,
  EmergencyFundTransaction,
  RecurringTransaction,
  SavingsGoal,
  JournalEntry,
  JournalLine,
  KprPreset,
  KprCoaMappingConfig,
  MonthlyClosingStatement,
  SourceDocumentRecord,
  AuditPreparationItem,
  User
} from '../../types';
import { CategoryNode } from '../../categoryHierarchy';
import type { MasterChangeLog } from '../../utils/masterChangeLog';
import type { MasterReferenceCatalog } from '../../utils/masterReferenceCatalog';

export interface BackupAppDataSnapshot {
  transactions: Transaction[];
  accounts: Account[];
  budgets: CategoryBudget[];
  debts: Debt[];
  investments: InvestmentAsset[];
  fixedAssets?: FixedAsset[];
  emergencyConfig: EmergencyFundConfig;
  emergencyTransactions: EmergencyFundTransaction[];
  journalEntries?: JournalEntry[];
  journalLines?: JournalLine[];
  masterCategories: CategoryNode[];
  recurringTransactions: RecurringTransaction[];
  savingsGoals: SavingsGoal[];
  /** Passive optional legacy field kept solely for reading pre-migration backup files */
  coaList?: unknown[];
  masterChangeLogs?: MasterChangeLog[];
  kprPresets?: KprPreset[];
  kprCoaMapping?: KprCoaMappingConfig;
  investmentGoals?: InvestmentGoal[];
  referenceCatalog?: MasterReferenceCatalog;
  monthlyClosings?: MonthlyClosingStatement[];
  sourceDocuments?: SourceDocumentRecord[];
  auditPreparationItems?: AuditPreparationItem[];
  categorizationRules?: CategorizationRule[];
  fxRates?: Record<string, number>;
  uiMode?: string;
  receiptAttachments?: Record<string, BundledReceiptAttachment>;
}

export type BackupRestorePayload = Partial<BackupAppDataSnapshot> & Record<string, unknown>;

interface BackupDataModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
  appData: BackupAppDataSnapshot;
  onRestoreData: (restoredData: BackupRestorePayload) => void;
  onOpenResetModal?: () => void;
}

export const BackupDataModal: React.FC<BackupDataModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  appData,
  onRestoreData,
  onOpenResetModal,
}) => {
  const [activeTab, setActiveTab] = useState<'backup' | 'restore' | 'reset'>('backup');
  
  // Backup states
  const [passphrase, setPassphrase] = useState<string>('');
  const [showPassphrase, setShowPassphrase] = useState<boolean>(false);
  const [includeSensitiveAccountNumbers, setIncludeSensitiveAccountNumbers] = useState<boolean>(false);
  const [includeReceiptAttachments, setIncludeReceiptAttachments] = useState<boolean>(true);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [backupSuccessNotice, setBackupSuccessNotice] = useState<string | null>(null);
  const [backupErrorNotice, setBackupErrorNotice] = useState<string | null>(null);

  const accountsWithLocalNumbersCount = appData.accounts.filter(
    (acc) => typeof acc.accountNumber === 'string' && acc.accountNumber.trim().length > 0
  ).length;
  const serverReceiptKeysCount = collectServerReceiptKeys(appData.transactions).length;

  // Restore states
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restorePassphrase, setRestorePassphrase] = useState<string>('');
  const [showRestorePassphrase, setShowRestorePassphrase] = useState<boolean>(false);
  const [isImporting, setIsImporting] = useState<boolean>(false);
  const [restoreSuccessNotice, setRestoreSuccessNotice] = useState<string | null>(null);
  const [restoreErrorNotice, setRestoreErrorNotice] = useState<string | null>(null);

  useEscapeClose(isOpen, onClose);

  if (!isOpen) return null;

  const handleExportBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    setBackupSuccessNotice(null);
    setBackupErrorNotice(null);

    if (!passphrase || passphrase.length < 4) {
      setBackupErrorNotice('Kata sandi enkripsi minimal harus 4 karakter untuk keamanan file.');
      return;
    }

    setIsExporting(true);
    try {
      let bundledReceipts: Record<string, BundledReceiptAttachment> | undefined;
      let receiptNote = '';
      if (includeReceiptAttachments && serverReceiptKeysCount > 0) {
        const bundled = await bundleServerReceiptsForBackup(appData.transactions);
        if (bundled.fetchedCount > 0) {
          bundledReceipts = bundled.bundledReceipts;
          receiptNote =
            bundled.failedKeys.length > 0
              ? ` Termasuk ${bundled.fetchedCount} foto struk (${bundled.failedKeys.length} gagal dimuat dari server).`
              : ` Termasuk ${bundled.fetchedCount} foto struk tersimpan di server.`;
        }
      }

      const baseExportData = includeSensitiveAccountNumbers
        ? appData
        : {
            ...appData,
            accounts: stripSensitiveAccountNumbersForServer(appData.accounts),
          };
      const exportData = bundledReceipts
        ? { ...baseExportData, receiptAttachments: bundledReceipts }
        : baseExportData;
      const payload = await encryptBackupData(exportData, passphrase, currentUser?.username);
      
      const jsonString = `data:text/json;charset=utf-8,${encodeURIComponent(
        JSON.stringify(payload, null, 2)
      )}`;
      const downloadAnchor = document.createElement('a');
      const dateStr = toLocalYYYYMMDD();
      const filename = `NusantaraWealth_Backup_${currentUser?.username || 'user'}_${dateStr}_encrypted.json`;
      
      downloadAnchor.setAttribute('href', jsonString);
      downloadAnchor.setAttribute('download', filename);
      document.body.appendChild(downloadAnchor);
      downloadAnchor.click();
      downloadAnchor.remove();

      setBackupSuccessNotice(`Berhasil mengunduh file backup terenkripsi '${filename}'!${receiptNote} Simpan kata sandi Anda untuk proses restore.`);
    } catch (err: unknown) {
      logger.error('Backup encryption failed');
      setBackupErrorNotice(err instanceof Error ? err.message : 'Gagal mengenkripsi data backup.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setRestoreErrorNotice(null);
    setRestoreSuccessNotice(null);
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      if (!file.name.endsWith('.json')) {
        setRestoreErrorNotice('Format file harus berupa .json.');
        return;
      }
      setRestoreFile(file);
    }
  };

  const handleExecuteRestore = async (e: React.FormEvent) => {
    e.preventDefault();
    setRestoreErrorNotice(null);
    setRestoreSuccessNotice(null);

    if (!restoreFile) {
      setRestoreErrorNotice('Silakan pilih file backup .json terlebih dahulu.');
      return;
    }

    if (!restorePassphrase) {
      setRestoreErrorNotice('Masukkan kata sandi enkripsi file backup.');
      return;
    }

    setIsImporting(true);
    try {
      const text = await restoreFile.text();
      const payload: EncryptedBackupPayload = JSON.parse(text);

      const decrypted = await decryptBackupData(payload, restorePassphrase);
      
      // Basic validation of decrypted structure
      if (typeof decrypted !== 'object' || decrypted === null) {
        throw new Error('Struktur data backup tidak valid.');
      }

      const restoredPayload = { ...(decrypted as BackupRestorePayload) };
      let receiptRestoreNote = '';
      if (
        Array.isArray(restoredPayload.transactions) &&
        restoredPayload.receiptAttachments &&
        typeof restoredPayload.receiptAttachments === 'object'
      ) {
        const receiptRes = await restoreBundledReceiptsFromBackup(
          restoredPayload.transactions,
          restoredPayload.receiptAttachments as Record<string, BundledReceiptAttachment>
        );
        restoredPayload.transactions = receiptRes.transactions;
        delete restoredPayload.receiptAttachments;
        const totalRestoredReceipts =
          receiptRes.reuploadedCount + receiptRes.inlineFallbackCount;
        if (totalRestoredReceipts > 0) {
          receiptRestoreNote =
            receiptRes.inlineFallbackCount > 0
              ? ` (${receiptRes.reuploadedCount} struk diunggah ulang ke server, ${receiptRes.inlineFallbackCount} disimpan lokal).`
              : ` (${receiptRes.reuploadedCount} foto struk berhasil diunggah ulang ke server).`;
        }
      }

      onRestoreData(restoredPayload);
      setRestoreSuccessNotice(
        `Data berhasil didekripsi dan dipulihkan sepenuhnya ke dalam aplikasi!${receiptRestoreNote}`
      );
      
      setTimeout(() => {
        onClose();
        setRestoreSuccessNotice(null);
      }, 2000);
    } catch (err: unknown) {
      logger.error('Backup restore failed');
      setRestoreErrorNotice(
        err instanceof Error ? err.message : 'Gagal mendekripsi file. Pastikan kata sandi benar.'
      );
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 animate-fadeIn">
      <div className="bg-white rounded-xl max-w-2xl w-full p-6 space-y-5 border border-slate-200 shadow-lg max-h-[90vh] flex flex-col overflow-hidden">
        
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 bg-blue-600 text-white rounded-lg">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-extrabold text-slate-800 text-sm sm:text-base uppercase tracking-wide">
                  Backup & Pemulihan Data Terenkripsi
                </h3>
                <span className="px-2 py-0.5 bg-blue-100 text-blue-800 rounded font-bold text-xs uppercase">
                  AES-256-GCM
                </span>
              </div>
              <p className="text-xs text-slate-600 font-medium">
                Simpan cadangan data lokal terenkripsi atau pulihkan data keuangan Anda secara aman.
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Tutup modal backup"
            className="text-slate-500 hover:text-slate-700 font-bold text-xs p-1.5 rounded-lg hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="flex bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('backup')}
            className={`flex-1 py-2 rounded-lg text-xs font-extrabold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'backup'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Download className="h-4 w-4 shrink-0" />
            <span className="truncate">1. Backup (.json)</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('restore')}
            className={`flex-1 py-2 rounded-lg text-xs font-extrabold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'restore'
                ? 'bg-blue-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span className="truncate">2. Restore Data</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('reset')}
            className={`flex-1 py-2 rounded-lg text-xs font-extrabold transition flex items-center justify-center gap-1.5 cursor-pointer ${
              activeTab === 'reset'
                ? 'bg-rose-600 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-200'
            }`}
          >
            <AlertCircle className={`h-4 w-4 shrink-0 ${activeTab === 'reset' ? 'text-white' : 'text-rose-600'}`} />
            <span className="truncate">3. Reset (Zona Bahaya)</span>
          </button>
        </div>

        {/* Tab Content Body */}
        <div className="flex-1 overflow-y-auto pr-1 space-y-4">
          
          {activeTab === 'backup' && (
            <form onSubmit={handleExportBackup} className="space-y-4">
              
              {backupSuccessNotice && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2.5 animate-fadeIn">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                  <p className="font-bold">{backupSuccessNotice}</p>
                </div>
              )}

              {backupErrorNotice && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2.5 animate-fadeIn">
                  <AlertCircle className="h-5 w-5 text-rose-700 shrink-0" />
                  <p className="font-bold">{backupErrorNotice}</p>
                </div>
              )}

              {/* Data Summary Grid */}
              <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <span className="text-xs font-extrabold text-slate-600 uppercase tracking-wider block">
                  Ringkasan Komponen Data yang Di-Backup:
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs font-medium text-slate-700">
                  <div className="p-2 bg-white rounded-lg border border-slate-200 flex items-center justify-between">
                    <span>Transaksi:</span>
                    <span className="font-mono font-bold text-blue-700 tabular-nums">{appData.transactions.length}</span>
                  </div>
                  <div className="p-2 bg-white rounded-lg border border-slate-200 flex items-center justify-between">
                    <span>Master Akun:</span>
                    <span className="font-mono font-bold text-blue-700 tabular-nums">{appData.accounts.length}</span>
                  </div>
                  <div className="p-2 bg-white rounded-lg border border-slate-200 flex items-center justify-between">
                    <span>Batas Anggaran:</span>
                    <span className="font-mono font-bold text-blue-700 tabular-nums">{appData.budgets.length}</span>
                  </div>
                  <div className="p-2 bg-white rounded-lg border border-slate-200 flex items-center justify-between">
                    <span>Catatan Utang:</span>
                    <span className="font-mono font-bold text-blue-700 tabular-nums">{appData.debts.length}</span>
                  </div>
                  <div className="p-2 bg-white rounded-lg border border-slate-200 flex items-center justify-between">
                    <span>Portofolio Investasi:</span>
                    <span className="font-mono font-bold text-blue-700 tabular-nums">{appData.investments.length}</span>
                  </div>
                  <div className="p-2 bg-white rounded-lg border border-slate-200 flex items-center justify-between">
                    <span>Target Menabung:</span>
                    <span className="font-mono font-bold text-blue-700 tabular-nums">{appData.savingsGoals.length}</span>
                  </div>
                </div>
              </div>

              {/* Opt-in Toggle for Account / Card / PayLater Numbers */}
              <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeSensitiveAccountNumbers}
                  onChange={(e) => setIncludeSensitiveAccountNumbers(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                />
                <div className="space-y-0.5 text-xs">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5 flex-wrap">
                    <Lock className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
                    <span>Sertakan nomor rekening, kartu kredit &amp; ID PayLater</span>
                    <span className="text-xs font-mono font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-700">
                      {accountsWithLocalNumbersCount} akun
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {includeSensitiveAccountNumbers
                      ? 'Nomor rekening, kartu, dan ID PayLater akan ikut dienkripsi AES-256-GCM dalam file backup ini dan dipulihkan kembali ke database terenkripsi saat Restore.'
                      : 'Secara default dinonaktifkan demi keamanan ekstra, sehingga file backup hanya menyertakan saldo awal & pembukuan tanpa nomor rekening/kartu.'}
                  </p>
                </div>
              </label>

              {/* Opt-in Toggle for Server-Stored Receipt Images */}
              {serverReceiptKeysCount > 0 && (
                <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 transition cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeReceiptAttachments}
                    onChange={(e) => setIncludeReceiptAttachments(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500 cursor-pointer shrink-0"
                  />
                  <div className="space-y-0.5 text-xs">
                    <div className="font-bold text-slate-800 flex items-center gap-1.5 flex-wrap">
                      <FileJson className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                      <span>Sertakan foto bukti struk tersimpan di server</span>
                      <span className="text-xs font-mono font-bold px-1.5 py-0.5 rounded bg-blue-100 text-blue-800">
                        {serverReceiptKeysCount} struk
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {includeReceiptAttachments
                        ? 'Foto struk di server akan diunduh, ikut dienkripsi AES-256-GCM dalam file backup, dan otomatis diunggah ulang saat Restore agar lampiran tidak hilang.'
                        : 'Hanya referensi struk yang disimpan; foto struk yang tersimpan di server tidak ikut dimasukkan ke file backup.'}
                    </p>
                  </div>
                </label>
              )}

              {/* Passphrase Input */}
              <div className="space-y-1.5">
                <label htmlFor="nw-backupdatamodal-block-text-xs-font-extrabold" className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                  Kata Sandi Enkripsi Backup
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                    <Key className="h-4 w-4" />
                  </div>
                  <input id="nw-backupdatamodal-block-text-xs-font-extrabold"
                    type={showPassphrase ? 'text' : 'password'}
                    name="backup-passphrase"
                    autoComplete="new-password"
                    value={passphrase}
                    onChange={(e) => setPassphrase(e.target.value)}
                    placeholder="Masukkan kata sandi rahasia (contoh: RahasiaKeluarga2026)"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-10 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassphrase(!showPassphrase)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                  >
                    {showPassphrase ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <p className="text-xs text-slate-600 font-medium">
                  File JSON akan dienkripsi dengan standar <strong className="text-slate-700 font-bold">AES-256-GCM (PBKDF2 SHA-256)</strong>. Catat kata sandi ini karena dibutuhkan untuk restore di kemudian hari.
                </p>
              </div>

              {/* Export Button */}
              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={isExporting}
                  className="w-full sm:w-auto px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-extrabold rounded-lg transition cursor-pointer text-xs uppercase tracking-wider shadow-xs flex items-center justify-center gap-2"
                >
                  {isExporting ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      Mengenkripsi Data...
                    </>
                  ) : (
                    <>
                      <Download className="h-4 w-4" />
                      Unduh Backup Terenkripsi (.json)
                    </>
                  )}
                </button>
              </div>

            </form>
          )}

          {activeTab === 'restore' && (
            <form onSubmit={handleExecuteRestore} className="space-y-4">
              
              {restoreSuccessNotice && (
                <div className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-800 flex items-center gap-2.5 animate-fadeIn">
                  <CheckCircle2 className="h-5 w-5 text-emerald-700 shrink-0" />
                  <p className="font-bold">{restoreSuccessNotice}</p>
                </div>
              )}

              {restoreErrorNotice && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 flex items-center gap-2.5 animate-fadeIn">
                  <AlertCircle className="h-5 w-5 text-rose-700 shrink-0" />
                  <p className="font-bold">{restoreErrorNotice}</p>
                </div>
              )}

              {/* File Dropzone */}
              <div className="space-y-1.5">
                <label htmlFor="nw-backupdatamodal-block-text-xs-font-extrabold-2" className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                  Pilih File Backup Terenkripsi (.json)
                </label>
                <div className="border-2 border-dashed border-slate-300 hover:border-blue-500 rounded-xl p-6 text-center bg-slate-50 hover:bg-blue-50/40 transition cursor-pointer relative">
                  <input id="nw-backupdatamodal-block-text-xs-font-extrabold-2"
                    type="file"
                    accept=".json"
                    onChange={handleFileChange}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                  />
                  <div className="space-y-2 pointer-events-none">
                    <FileJson className="h-8 w-8 text-blue-600 mx-auto" />
                    {restoreFile ? (
                      <div className="space-y-0.5">
                        <p className="font-extrabold text-xs text-slate-800">{restoreFile.name}</p>
                        <p className="text-xs text-slate-600">
                          {(restoreFile.size / 1024).toFixed(1)} KB (File Siap Dekripsi)
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-0.5">
                        <p className="font-bold text-xs text-slate-700">
                          Klik untuk memilih file backup atau seret ke sini
                        </p>
                        <p className="text-xs text-slate-500">Hanya menerima format file backup terenkripsi .json</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Restore Passphrase Input */}
              <div className="space-y-1.5">
                <label htmlFor="nw-backupdatamodal-block-text-xs-font-extrabold-3" className="block text-xs font-extrabold text-slate-700 uppercase tracking-wider">
                  Kata Sandi Dekripsi
                </label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-500">
                    <Key className="h-4 w-4" />
                  </div>
                  <input id="nw-backupdatamodal-block-text-xs-font-extrabold-3"
                    type={showRestorePassphrase ? 'text' : 'password'}
                    name="restore-passphrase"
                    autoComplete="current-password"
                    value={restorePassphrase}
                    onChange={(e) => setRestorePassphrase(e.target.value)}
                    placeholder="Masukkan kata sandi yang digunakan saat membuat backup"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-9 pr-10 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowRestorePassphrase(!showRestorePassphrase)}
                    className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-700 cursor-pointer"
                  >
                    {showRestorePassphrase ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {/* Warning Box */}
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <p>
                  <strong className="font-extrabold">Perhatian:</strong> Memulihkan data dari file backup akan menggantikan data aktif Anda saat ini dengan data hasil cadangan.
                </p>
              </div>

              {/* Submit Restore */}
              <div className="pt-2 flex justify-end">
                <button
                  type="submit"
                  disabled={isImporting || !restoreFile}
                  className="w-full sm:w-auto px-6 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white font-extrabold rounded-lg transition cursor-pointer text-xs uppercase tracking-wider shadow-xs flex items-center justify-center gap-2"
                >
                  {isImporting ? (
                    <>
                      <RefreshCw className="h-4 w-4 animate-spin" />
                      Mendekripsi Data...
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      Dekripsi & Pulihkan Data
                    </>
                  )}
                </button>
              </div>

            </form>
          )}

          {activeTab === 'reset' && (
            <div className="space-y-4 p-5 bg-rose-50 border border-rose-200 rounded-xl animate-fadeIn">
              <div className="flex items-start gap-3.5">
                <div className="p-3 bg-rose-100 text-rose-700 rounded-xl shrink-0">
                  <AlertCircle className="h-6 w-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="font-black text-rose-950 text-sm sm:text-base">
                    Zona Risiko: Reset Seluruh Data Keuangan
                  </h4>
                  <p className="text-xs text-rose-800 leading-relaxed font-medium">
                    Tindakan ini akan menghapus seluruh transaksi lama, utang, investasi, transaksi berulang, dan target, serta hanya menyisakan data default awal (saldo akun &amp; limit anggaran Rp 0) agar perhitungan dimulai bersih dari awal.
                  </p>
                </div>
              </div>

              <div className="p-3.5 bg-white border border-rose-200 rounded-xl space-y-2 text-xs font-medium text-slate-700">
                <span className="font-extrabold text-slate-800 block text-xs uppercase tracking-wider">
                  Rekomendasi Keamanan:
                </span>
                <p className="text-slate-600 leading-relaxed text-xs">
                  Sebelum melakukan reset, disarankan untuk mengunduh <strong>Backup File (.json)</strong> di Tab 1 terlebih dahulu agar data dapat dipulihkan sewaktu-waktu jika diperlukan.
                </p>
              </div>

              <div className="pt-3 border-t border-rose-200 flex items-center justify-between gap-3">
                <span className="text-xs font-bold text-rose-700 uppercase tracking-wider">
                  Memerlukan Konfirmasi "HAPUS"
                </span>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onOpenResetModal) onOpenResetModal();
                  }}
                  className="px-5 py-2.5 bg-rose-600 hover:bg-rose-700 text-white font-black text-xs rounded-lg transition cursor-pointer shadow-xs flex items-center gap-2"
                >
                  <RotateCcw className="h-4 w-4" />
                  <span>Buka Konfirmasi Reset Data</span>
                </button>
              </div>
            </div>
          )}

        </div>

      </div>
    </div>
  );
};
