import React from 'react';
import { Clock, RefreshCw } from 'lucide-react';
import { FixedAsset } from '../../types';
import {
  FixedAssetDepreciationResult,
  FixedAssetLifecycleMetrics,
  FixedAssetValuationResult,
} from '../../utils/accountingEngine';

export type NetWorthModalCategory = 'liquid' | 'investment' | 'fixed' | 'debt';

export interface FixedAssetModalRow {
  asset: FixedAsset;
  valuation: FixedAssetValuationResult;
  depreciation?: FixedAssetDepreciationResult;
  lifecycle: FixedAssetLifecycleMetrics;
}

export interface FixedAssetDepreciationDetailProps {
  row: FixedAssetModalRow;
  formatValue: (amount: number, isSensitive?: boolean) => string;
  onSyncFixedAssetDepreciation?: (assetId: string) => void;
}

export const FixedAssetDepreciationDetail: React.FC<FixedAssetDepreciationDetailProps> = ({
  row,
  formatValue,
  onSyncFixedAssetDepreciation,
}) => {
  const { asset, valuation: val, depreciation: dep, lifecycle } = row;
  const formatYears = (years: number) =>
    years >= 1 ? `${years.toFixed(1).replace('.', ',')} thn` : `${Math.round(years * 12)} bln`;

  const progressBarTone = !lifecycle.isDepreciable
    ? 'bg-emerald-500'
    : lifecycle.ageProgressPct >= 90
    ? 'bg-rose-600'
    : lifecycle.ageProgressPct >= 65
    ? 'bg-amber-500'
    : 'bg-blue-600';

  const statusTextTone = !lifecycle.isDepreciable
    ? 'text-emerald-700'
    : lifecycle.ageProgressPct >= 90
    ? 'text-rose-700'
    : lifecycle.ageProgressPct >= 65
    ? 'text-amber-700'
    : 'text-blue-700';

  return (
    <div className="px-4 py-3.5 bg-slate-50/75 border-t border-slate-200/80 space-y-3">
      {/* Progress Bar Durasi Nilai Buku */}
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 font-bold text-slate-700">
            <Clock className="h-3.5 w-3.5 text-slate-500 shrink-0" />
            <span>
              {lifecycle.isDepreciable
                ? 'Masa Pakai Berjalan vs Estimasi Umur Ekonomis'
                : asset.isKprLinked
                ? 'Progres Pelunasan Pokok & Nilai Buku Properti'
                : 'Durasi Kepemilikan & Laju Apresiasi Nilai'}
            </span>
          </div>
          <span className={`font-mono tabular-nums font-extrabold ${statusTextTone}`}>
            {lifecycle.isDepreciable
              ? `${formatYears(lifecycle.elapsedAgeYears)} / ${formatYears(
                  lifecycle.estimatedUsefulLifeYears
                )} · ${lifecycle.ageProgressPct.toFixed(1)}%`
              : asset.isKprLinked
              ? `${val.ownershipPct.toFixed(1)}% Lunas`
              : `+${lifecycle.annualRatePctAbs.toFixed(1)}%/thn`}
          </span>
        </div>

        <div
          role="progressbar"
          aria-label={`Durasi nilai buku ${asset.name}`}
          aria-valuenow={
            lifecycle.isDepreciable || asset.isKprLinked
              ? Math.round(lifecycle.ageProgressPct)
              : 100
          }
          aria-valuemin={0}
          aria-valuemax={100}
          className="w-full h-2.5 rounded-full bg-slate-200 overflow-hidden"
        >
          <div
            className={`h-full rounded-full transition-all duration-500 ${progressBarTone}`}
            style={{
              width: `${
                lifecycle.isDepreciable || asset.isKprLinked
                  ? Math.min(100, Math.max(2, lifecycle.ageProgressPct))
                  : 100
              }%`,
            }}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Perolehan{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-700">
              {lifecycle.acquisitionDate}
            </span>{' '}
            · Umur{' '}
            <span className="font-mono tabular-nums font-semibold text-slate-700">
              {lifecycle.totalAgeDays.toLocaleString('id-ID')} hari
            </span>
          </span>
          <span className="font-mono tabular-nums font-semibold text-slate-600">
            {lifecycle.isDepreciable
              ? lifecycle.remainingLifeDays > 0
                ? `Sisa masa manfaat: ${formatYears(lifecycle.remainingLifeYears)}`
                : 'Estimasi umur ekonomis tercapai'
              : `Sisa nilai buku: ${lifecycle.bookValueRemainingPct.toFixed(1)}%`}
          </span>
        </div>
      </div>

      {/* Rincian Akumulasi Penyusutan & Nilai Buku */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-slate-200/70 text-xs">
        <div className="space-y-0.5">
          <span className="text-slate-500 block">Basis Nilai Buku</span>
          <span className="font-mono tabular-nums font-bold text-slate-900 block">
            {formatValue(val.basisValue)}
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="text-slate-500 block">
            {lifecycle.isDepreciable
              ? `Tarif Susut (${lifecycle.annualRatePctAbs}%/thn)`
              : `Laju Tahunan (+${lifecycle.annualRatePctAbs}%)`}
          </span>
          <span className="font-mono tabular-nums font-bold text-slate-900 block">
            {lifecycle.isDepreciable
              ? `-${formatValue(lifecycle.monthlyDepreciationAmount)}/bln`
              : `+${formatValue(Math.round((val.basisValue * lifecycle.annualRatePctAbs) / 100))}/thn`}
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="text-slate-500 block">Akumulasi Tercatat</span>
          <span className="font-mono tabular-nums font-bold text-amber-700 block">
            {lifecycle.accumulatedDepreciationRecorded > 0
              ? `-${formatValue(lifecycle.accumulatedDepreciationRecorded)}`
              : formatValue(0)}
          </span>
        </div>

        <div className="space-y-0.5">
          <span className="text-slate-500 block">
            {lifecycle.pendingDepreciationAmount > 0
              ? 'Proyeksi Stlh Posting'
              : 'Sisa Nilai Buku'}
          </span>
          <span className="font-mono tabular-nums font-bold text-slate-900 block">
            {formatValue(
              lifecycle.pendingDepreciationAmount > 0
                ? lifecycle.projectedBookValueAfterSync
                : val.currentBookValue
            )}
            <span className="text-slate-500 font-normal">
              {' '}
              ({lifecycle.bookValueRemainingPct.toFixed(0)}%)
            </span>
          </span>
        </div>
      </div>

      {/* Footer Info / Aksi Posting Inline */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 text-xs">
        <span className="text-slate-500">
          Status: <strong className={statusTextTone}>{lifecycle.lifecycleStatus}</strong>
          {lifecycle.pendingDepreciationAmount > 0 && (
            <>
              {' '}
              · Draft belum diposting:{' '}
              <span className="font-mono tabular-nums font-bold text-amber-700">
                -{formatValue(lifecycle.pendingDepreciationAmount)}
              </span>
            </>
          )}
        </span>

        {onSyncFixedAssetDepreciation &&
          dep &&
          dep.isDepreciable &&
          dep.cappedDepreciationAmount > 0 &&
          dep.draftAdjustment && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onSyncFixedAssetDepreciation(asset.id);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3 w-3" />
              <span>Catat Penyusutan Nilai</span>
            </button>
          )}
      </div>
    </div>
  );
};
