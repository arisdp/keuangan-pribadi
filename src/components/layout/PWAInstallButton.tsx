import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'sidebar' | 'drawer';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ variant = 'sidebar' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  const isSidebar = variant === 'sidebar';
  const baseClass = isSidebar
    ? 'w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white border border-slate-700/80 transition-colors cursor-pointer whitespace-nowrap'
    : 'w-full flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 transition-colors cursor-pointer whitespace-nowrap min-h-[44px]';

  const handleClick = async () => {
    if (isInstallable) {
      await install();
    } else {
      setShowGuide(true);
    }
  };

  return (
    <>
      <button type="button" onClick={handleClick} className={baseClass}>
        {isInstallable ? <Download className="w-4 h-4 shrink-0" /> : <Smartphone className="w-4 h-4 shrink-0" />}
        <span>{isInstallable ? 'Install Aplikasi (PWA)' : isIOS ? 'Pasang di iPhone / iPad' : 'Pasang Aplikasi (PWA)'}</span>
      </button>

      {showGuide && (
        <div
          role="presentation"
          className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowGuide(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Pasang Nusantara Wealth"
            className="w-full max-w-sm rounded-2xl bg-white p-6 border border-slate-200 shadow-xl text-slate-900"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">Pasang Nusantara Wealth</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Akses cepat satu sentuhan seperti aplikasi native, mendukung antrean catat offline.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
                aria-label="Tutup panduan pasang"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-4 space-y-2.5 text-xs text-slate-700 leading-relaxed">
              {isIOS ? (
                <>
                  <p>1. Ketuk tombol <strong>Bagikan (Share)</strong> di bar bawah Safari.</p>
                  <p>2. Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.</p>
                  <p>3. Ketuk <strong>Tambah</strong> untuk membuka aplikasi dalam layar penuh.</p>
                </>
              ) : (
                <>
                  <p>1. Buka menu browser (ikon titik tiga di pojok kanan atas Chrome/Edge).</p>
                  <p>2. Pilih <strong>Install Aplikasi</strong> atau <strong>Tambahkan ke Layar Utama</strong>.</p>
                  <p>3. Setelah terpasang, catatan transaksi saat sinyal lemah akan otomatis masuk antrean offline.</p>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Mengerti
            </button>
          </div>
        </div>
      )}
    </>
  );
};
