import React, { useState } from 'react';
import { Globe, RefreshCw } from 'lucide-react';
import { CurrencyCode } from '../../types';
import {
  normalizeFxRates,
  SUPPORTED_CURRENCIES,
} from '../../utils/currencyFxEngine';
import { formatterIDR } from '../../utils/formatters';
import { showToast } from '../../utils/toast';

interface ValasRateBarProps {
  fxRates: Record<string, number>;
  onUpdateFxRates: (nextRates: Record<string, number>, revalueWallets?: boolean) => void;
  foreignWalletCount?: number;
}

export const ValasRateBar: React.FC<ValasRateBarProps> = ({
  fxRates,
  onUpdateFxRates,
  foreignWalletCount = 0,
}) => {
  const normalized = normalizeFxRates(fxRates);
  const [isLoading, setIsLoading] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draftRates, setDraftRates] = useState<Record<string, string>>({});

  const foreignCodes: CurrencyCode[] = SUPPORTED_CURRENCIES.map((c) => c.code).filter(
    (code) => code !== 'IDR'
  );

  const handleFetchLiveRates = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/fx-rates');
      if (!res.ok) throw new Error('Gagal mengambil kurs');
      const data = await res.json();
      if (data?.rates && typeof data.rates === 'object') {
        onUpdateFxRates(data.rates, true);
        showToast({
          type: 'success',
          title: 'Kurs valas diperbarui',
          message: `Sumber ${data.source || 'live'} · USD = ${formatterIDR.format(
            data.rates.USD || normalized.USD
          )}`,
        });
      }
    } catch {
      showToast({
        type: 'error',
        title: 'Gagal mengambil kurs live. Menggunakan kurs referensi lokal.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleOpenEdit = () => {
    const initial: Record<string, string> = {};
    foreignCodes.forEach((code) => {
      initial[code] = String(normalized[code]);
    });
    setDraftRates(initial);
    setEditing(true);
  };

  const handleSaveManual = () => {
    const next: Record<string, number> = { IDR: 1 };
    foreignCodes.forEach((code) => {
      const parsed = Number(draftRates[code]);
      next[code] = Number.isFinite(parsed) && parsed > 0 ? parsed : normalized[code];
    });
    onUpdateFxRates(next, true);
    setEditing(false);
    showToast({
      type: 'success',
      title: 'Kurs valas kustom disimpan & dompet valas direvaluasi.',
    });
  };

  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <Globe className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900">
              Kurs Valas Acuan (Multi-Mata Uang ke IDR)
            </div>
            <div className="text-xs text-slate-500">
              {foreignWalletCount > 0
                ? `${foreignWalletCount} dompet valas aktif · saldo IDR otomatis mengikuti kurs terbaru`
                : 'Dipakai untuk dompet valas, Catat Cepat valas, dan valuasi aset luar negeri'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={editing ? () => setEditing(false) : handleOpenEdit}
            className="rounded-lg border border-slate-300 bg-white hover:bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 cursor-pointer"
          >
            {editing ? 'Batal' : 'Edit Kurs'}
          </button>
          <button
            type="button"
            onClick={handleFetchLiveRates}
            disabled={isLoading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            {isLoading ? 'Memperbarui...' : 'Tarik Kurs Live'}
          </button>
        </div>
      </div>

      {editing ? (
        <div className="space-y-3 pt-2 border-t border-slate-100">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {foreignCodes.map((code) => (
              <label key={code} className="block">
                <span className="block text-xs font-semibold text-slate-600 mb-1">1 {code} (IDR)</span>
                <input
                  type="number"
                  step="any"
                  value={draftRates[code] ?? ''}
                  onChange={(e) => setDraftRates((prev) => ({ ...prev, [code]: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono tabular-nums text-slate-900"
                />
              </label>
            ))}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              onClick={handleSaveManual}
              className="rounded-lg bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-white cursor-pointer"
            >
              Simpan & Revaluasi
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600 pt-1 border-t border-slate-100 font-mono tabular-nums">
          {foreignCodes.map((code) => (
            <span key={code}>
              <strong className="text-slate-900">{code}</strong> {formatterIDR.format(normalized[code])}
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
