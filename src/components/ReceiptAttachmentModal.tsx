import React, { useRef, useState } from 'react';
import { Camera, FileImage, Trash2, Upload, X } from 'lucide-react';
import { Transaction } from '../types';
import { validateReceiptDataUrl } from '../utils/smartWorkflowEngine';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';

interface ReceiptAttachmentModalProps {
  transaction: Transaction | null;
  onClose: () => void;
  onSaveReceipt: (
    txId: string,
    receipt: {
      receiptImageDataUrl?: string;
      receiptFileName?: string;
      receiptAttachedAt?: string;
      receiptNote?: string;
    }
  ) => void;
}

/**
 * Compresses an uploaded image file on a client canvas so receipt storage remains lightweight.
 */
async function compressImageFileToDataUrl(file: File, maxDimension = 1080, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca berkas gambar.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Format gambar tidak dapat diproses.'));
      img.onload = () => {
        const scale = Math.min(1, maxDimension / Math.max(img.width, img.height));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas tidak tersedia di browser ini.'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', quality);
        resolve(compressed);
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const ReceiptAttachmentModal: React.FC<ReceiptAttachmentModalProps> = ({
  transaction,
  onClose,
  onSaveReceipt,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string>(transaction?.receiptImageDataUrl || '');
  const [fileName, setFileName] = useState<string>(transaction?.receiptFileName || '');
  const [note, setNote] = useState<string>(transaction?.receiptNote || '');
  const [isProcessing, setIsProcessing] = useState(false);

  if (!transaction) return null;

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsProcessing(true);
    try {
      const compressed = await compressImageFileToDataUrl(file);
      const check = validateReceiptDataUrl(compressed);
      if (!check.valid) {
        showToast({ type: 'error', title: check.reason || 'Gambar bukti tidak valid.' });
        return;
      }
      setPreviewUrl(compressed);
      setFileName(file.name);
      showToast({ type: 'success', title: 'Foto struk berhasil dikompresi & siap disimpan.' });
    } catch (err) {
      showToast({
        type: 'error',
        title: err instanceof Error ? err.message : 'Gagal memproses foto struk.',
      });
    } finally {
      setIsProcessing(false);
    }
  };

  const handleSave = () => {
    onSaveReceipt(transaction.id, {
      receiptImageDataUrl: previewUrl || undefined,
      receiptFileName: previewUrl ? fileName || 'struk.jpg' : undefined,
      receiptAttachedAt: previewUrl ? new Date().toISOString() : undefined,
      receiptNote: note.trim() || undefined,
    });
    showToast({
      type: 'success',
      title: previewUrl ? 'Bukti struk transaksi disimpan.' : 'Lampiran bukti dihapus.',
    });
    onClose();
  };

  const handleClear = () => {
    setPreviewUrl('');
    setFileName('');
  };

  return (
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-white border border-slate-200 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900">Bukti Struk & Voucher Audit</h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {transaction.date} · {transaction.description} ·{' '}
              <span className="font-mono tabular-nums font-semibold text-slate-700">
                {formatterIDR.format(Math.abs(transaction.amount))}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 cursor-pointer"
            aria-label="Tutup modal bukti struk"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            capture="environment"
            onChange={handleFileChange}
            className="hidden"
          />

          {previewUrl ? (
            <div className="space-y-2.5">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-2 flex items-center justify-center max-h-72 overflow-hidden">
                <img
                  src={previewUrl}
                  alt={`Bukti transaksi ${transaction.description}`}
                  className="max-h-64 w-auto object-contain rounded-lg"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span className="truncate">{fileName || 'Bukti terlampir'}</span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Ganti Foto
                  </button>
                  <button
                    type="button"
                    onClick={handleClear}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Hapus
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isProcessing}
              className="w-full rounded-xl border-2 border-dashed border-slate-300 hover:border-blue-400 hover:bg-blue-50/40 p-8 text-center transition-colors cursor-pointer"
            >
              <div className="mx-auto w-10 h-10 rounded-xl bg-slate-100 flex items-center justify-center text-slate-600 mb-2">
                {isProcessing ? <FileImage className="w-5 h-5" /> : <Camera className="w-5 h-5" />}
              </div>
              <p className="text-sm font-semibold text-slate-800">
                {isProcessing ? 'Mengompresi gambar...' : 'Unggah / Foto Struk atau Bukti Transfer'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                JPG, PNG, WebP · Otomatis dikompresi agar hemat penyimpanan & sinkronisasi cepat
              </p>
            </button>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Nomor Referensi / Catatan Audit (Opsional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Misal: No. Ref BCA 882910 / Kwitansi #042"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 cursor-pointer"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isProcessing}
              className="rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Simpan Bukti
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
