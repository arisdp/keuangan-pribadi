import React, { lazy } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Home,
  Landmark,
  Plus,
  TrendingUp,
} from 'lucide-react';
import type { Account, Debt, KprCoaMappingConfig, KprPreset } from '../../types';
import type { KprClosingCostBreakdown } from '../../utils/kprPresets';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { KprAmortizationChart, type computeKprSchedule } from './KprAmortizationChart';

const KprInterestRateWhatIfCard = lazy(() =>
  import('./KprInterestRateWhatIfCard').then((m) => ({ default: m.KprInterestRateWhatIfCard }))
);

export type KprCalculationSummary = ReturnType<typeof computeKprSchedule> & {
  dpPercent: number;
  closingCosts: KprClosingCostBreakdown;
  totalInitialCashNeeded: number;
};

interface DebtKprCalculatorSectionProps {
  kprPresets: KprPreset[];
  activeKprPreset: KprPreset;
  effectiveKprCoa: KprCoaMappingConfig;
  applyKprPreset: (preset: KprPreset) => void;
  kprName: string;
  setKprName: (val: string) => void;
  kprPropertyPrice: number;
  setKprPropertyPrice: (val: number) => void;
  kprDownPayment: number;
  setKprDownPayment: (val: number) => void;
  kprScheme: 'annuity' | 'tiered' | 'flat';
  handleSelectKprScheme: (scheme: 'annuity' | 'tiered' | 'flat') => void;
  kprTenorYears: number;
  setKprTenorYears: (val: number) => void;
  kprFixedRate: number;
  setKprFixedRate: (val: number) => void;
  kprFixedYears: number;
  setKprFixedYears: (val: number) => void;
  kprFloatingRate: number;
  setKprFloatingRate: (val: number) => void;
  kprAnnualRate: number;
  setKprAnnualRate: (val: number) => void;
  kprAnnuityMethod: 'annual' | 'monthly';
  setKprAnnuityMethod: (val: 'annual' | 'monthly') => void;
  kprActualBankInstallment: number;
  setKprActualBankInstallment: (val: number) => void;
  kprDueDay: number;
  setKprDueDay: (val: number) => void;
  kprPurpose: 'productive' | 'consumptive';
  setKprPurpose: (val: 'productive' | 'consumptive') => void;
  kprLinkBankEnabled: boolean;
  setKprLinkBankEnabled: (val: boolean) => void;
  kprDisburseAccountId: string;
  setKprDisburseAccountId: (val: string) => void;
  kprDisbursementMode: 'direct_asset' | 'cash';
  setKprDisbursementMode: (val: 'direct_asset' | 'cash') => void;
  kprPostInitialFees: boolean;
  setKprPostInitialFees: (val: boolean) => void;
  liquidAccounts: Account[];
  kprCalculation: KprCalculationSummary;
  totalDebtBalance: number;
  totalMinPayment: number;
  handleAddKprDebt: () => void;
  showKprAmortization: boolean;
  setShowKprAmortization: React.Dispatch<React.SetStateAction<boolean>>;
  activeKprDebts: Debt[];
  kprVisualSource: 'calculator' | 'saved';
  setKprVisualSource: (val: 'calculator' | 'saved') => void;
  selectedSavedKprId: string;
  setSelectedSavedKprId: (val: string) => void;
  formatterIDR: Intl.NumberFormat;
  formatCompactIDR: (val: number) => string;
}

export const DebtKprCalculatorSection: React.FC<DebtKprCalculatorSectionProps> = ({
  kprPresets,
  activeKprPreset,
  effectiveKprCoa,
  applyKprPreset,
  kprName,
  setKprName,
  kprPropertyPrice,
  setKprPropertyPrice,
  kprDownPayment,
  setKprDownPayment,
  kprScheme,
  handleSelectKprScheme,
  kprTenorYears,
  setKprTenorYears,
  kprFixedRate,
  setKprFixedRate,
  kprFixedYears,
  setKprFixedYears,
  kprFloatingRate,
  setKprFloatingRate,
  kprAnnualRate,
  setKprAnnualRate,
  kprAnnuityMethod,
  setKprAnnuityMethod,
  kprActualBankInstallment,
  setKprActualBankInstallment,
  kprDueDay,
  setKprDueDay,
  kprPurpose,
  setKprPurpose,
  kprLinkBankEnabled,
  setKprLinkBankEnabled,
  kprDisburseAccountId,
  setKprDisburseAccountId,
  kprDisbursementMode,
  setKprDisbursementMode,
  kprPostInitialFees,
  setKprPostInitialFees,
  liquidAccounts,
  kprCalculation,
  totalDebtBalance,
  totalMinPayment,
  handleAddKprDebt,
  showKprAmortization,
  setShowKprAmortization,
  activeKprDebts,
  kprVisualSource,
  setKprVisualSource,
  selectedSavedKprId,
  setSelectedSavedKprId,
  formatterIDR,
  formatCompactIDR,
}) => {
  return (
    <>
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="bg-slate-900 px-6 py-5 text-white flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="p-3 bg-blue-500/20 border border-blue-400/30 rounded-xl text-blue-300 shadow-inner shrink-0">
              <Home className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-black tracking-tight text-white">
                  Simulasi Cicilan KPR
                </h3>
                <span className="text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 px-2.5 py-0.5 rounded-full">
                  Sinkron Otomatis ke Daftar Hutang
                </span>
              </div>
              <p className="text-xs text-slate-300 font-medium mt-0.5">
                Hitung simulasi cicilan Anuitas, Berjenjang (Fixed → Floating), atau Flat, lihat jadwal amortisasi, dan tambahkan langsung ke kewajiban aktif.
              </p>
            </div>
          </div>
        </div>

        <div className="p-6 space-y-6">
          {/* PRESET MASTER DATA KPR SELECTOR BAR */}
          {kprPresets.length > 0 && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  Pilih Preset Skema &amp; Biaya dari Master Data KPR
                </span>
                <span className="text-xs text-slate-500 font-medium">
                  Klik preset untuk mengisi otomatis tenor, bunga, DP, dan estimasi biaya akad
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                {kprPresets.map((preset) => {
                  const isSelected = activeKprPreset.id === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => applyKprPreset(preset)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        isSelected
                          ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                          : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:text-blue-700'
                      }`}
                    >
                      {preset.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* KPR INPUTS (LEFT 7 COLS) */}
            <div className="lg:col-span-7 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2 space-y-1">
                  <label htmlFor="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate" className="text-xs font-bold text-slate-600 block">
                    Nama Properti / Pinjaman KPR
                  </label>
                  <input id="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate"
                    type="text"
                    value={kprName}
                    onChange={(e) => setKprName(e.target.value)}
                    placeholder="Contoh: KPR Rumah Cluster BSD"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-2" className="text-xs font-bold text-slate-600 block">
                    Harga Properti (Rp)
                  </label>
                  <FormattedNumberInput id="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-2"
                    value={kprPropertyPrice}
                    onChange={(val) =>
                      setKprPropertyPrice(typeof val === 'number' ? val : parseFloat(val) || 0)
                    }
                    placeholder="500.000.000"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-600">
                      Uang Muka / DP (Rp)
                    </span>
                    <span className="text-xs font-extrabold text-blue-700">
                      {kprCalculation.dpPercent.toFixed(1)}%
                    </span>
                  </div>
                  <FormattedNumberInput
                    value={kprDownPayment}
                    onChange={(val) =>
                      setKprDownPayment(typeof val === 'number' ? val : parseFloat(val) || 0)
                    }
                    placeholder="100.000.000"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <div className="flex gap-1.5 pt-1 flex-wrap">
                    {[1, 10, 15, 20, 30].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() =>
                          setKprDownPayment(Math.round((kprPropertyPrice || 0) * (pct / 100)))
                        }
                        className="text-xs font-semibold px-2 py-0.5 rounded-lg border border-slate-200 bg-slate-100 hover:bg-blue-50 hover:text-blue-700 hover:border-blue-200 text-slate-600 transition cursor-pointer"
                      >
                        DP {pct}%
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Scheme Selector */}
              <div className="space-y-1.5">
                <span className="text-xs font-bold text-slate-600 block">
                  Skema Perhitungan Bunga KPR
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'annuity' as const,
                      label: 'Anuitas Tetap (KPR Subsidi FLPP)',
                      desc: 'Bunga efektif tetap sepanjang tenor (FLPP 5%)',
                    },
                    {
                      id: 'tiered' as const,
                      label: 'Berjenjang (Fixed lalu Floating)',
                      desc: 'KPR komersial: promo lalu floating',
                    },
                    {
                      id: 'flat' as const,
                      label: 'Bunga Flat (Bukan FLPP)',
                      desc: 'Bunga tetap dari plafon awal (lebih tinggi)',
                    },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectKprScheme(item.id)}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        kprScheme === item.id
                          ? 'bg-blue-50 border-blue-500 ring-1 ring-blue-500'
                          : 'bg-slate-50 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <p
                        className={`text-xs font-extrabold ${
                          kprScheme === item.id ? 'text-blue-700' : 'text-slate-700'
                        }`}
                      >
                        {item.label}
                      </p>
                      <p className="text-xs text-slate-600 mt-0.5">{item.desc}</p>
                    </button>
                  ))}
                </div>
              </div>

              {/* Tenor & Rate Inputs */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-50 p-4 rounded-xl border border-slate-200/80">
                <div className="space-y-1">
                  <label htmlFor="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-3" className="text-xs font-bold text-slate-600 block">
                    Tenor (Tahun)
                  </label>
                  <input id="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-3"
                    type="number"
                    min={1}
                    max={35}
                    value={kprTenorYears}
                    onChange={(e) =>
                      setKprTenorYears(Math.max(1, Math.min(35, parseInt(e.target.value, 10) || 1)))
                    }
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <div className="flex gap-1 pt-1 flex-wrap">
                    {[5, 10, 15, 20, 25].map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => setKprTenorYears(yr)}
                        className={`text-xs font-bold px-1.5 py-0.5 rounded border cursor-pointer transition ${
                          kprTenorYears === yr
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white text-slate-600 border-slate-200 hover:text-slate-800'
                        }`}
                      >
                        {yr}th
                      </button>
                    ))}
                  </div>
                </div>

                {kprScheme === 'tiered' ? (
                  <>
                    <div className="space-y-1">
                      <label htmlFor="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-4" className="text-xs font-bold text-slate-600 block">
                        Bunga Fixed (%/thn)
                      </label>
                      <input id="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-4"
                        type="number"
                        step="0.1"
                        min={0}
                        max={40}
                        value={kprFixedRate}
                        onChange={(e) => setKprFixedRate(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <div className="flex items-center gap-1.5 pt-1">
                        <span className="text-xs font-semibold text-slate-500">Masa Fixed:</span>
                        <input
                          type="number"
                          min={1}
                          max={kprTenorYears}
                          value={kprFixedYears}
                          onChange={(e) =>
                            setKprFixedYears(
                              Math.max(1, Math.min(kprTenorYears, parseInt(e.target.value, 10) || 1))
                            )
                          }
                          className="w-12 bg-white border border-slate-200 rounded px-1.5 py-0.5 text-xs font-bold text-slate-800 text-center"
                        />
                        <span className="text-xs font-semibold text-slate-500">thn</span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-5" className="text-xs font-bold text-slate-600 block">
                        Est. Floating (%/thn)
                      </label>
                      <input id="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-5"
                        type="number"
                        step="0.1"
                        min={0}
                        max={40}
                        value={kprFloatingRate}
                        onChange={(e) => setKprFloatingRate(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                      />
                      <span className="text-xs text-slate-500 block pt-1">
                        Berlaku mulai tahun ke-{Math.min(kprTenorYears, kprFixedYears + 1)}
                      </span>
                    </div>
                  </>
                ) : (
                  <div className="sm:col-span-2 space-y-1">
                    <label className="text-xs font-bold text-slate-600 block">
                      Suku Bunga Tahunan ({kprScheme === 'flat' ? 'Flat' : 'Efektif'} %/thn)
                    </label>
                    <input
                      type="number"
                      step="0.1"
                      min={0}
                      max={40}
                      value={kprAnnualRate}
                      onChange={(e) => setKprAnnualRate(parseFloat(e.target.value) || 0)}
                      className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <span className="text-xs text-slate-600 block pt-1">
                      {kprScheme === 'flat'
                        ? `Bunga Flat menghitung bunga dari plafon awal (setara ~${kprCalculation.effectiveApr.toFixed(1)}% efektif). KPR Subsidi FLPP memakai Anuitas Tetap, bukan Flat.`
                        : kprAnnuityMethod === 'annual'
                        ? 'Anuitas Tahunan (standar Bank BTN / KPR Subsidi FLPP Kepmen 689): bunga dihitung dari saldo awal tahun, cicilan dibulatkan ke ratusan.'
                        : 'Anuitas Bulanan (standar bank komersial): bunga dihitung dari sisa pokok setiap bulan.'}
                    </span>
                    {kprScheme === 'annuity' && (
                      <div className="flex flex-wrap gap-1.5 pt-2">
                        <button
                          type="button"
                          onClick={() => setKprAnnuityMethod('annual')}
                          className={`text-xs font-semibold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                            kprAnnuityMethod === 'annual'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          Anuitas Tahunan (BTN / FLPP)
                        </button>
                        <button
                          type="button"
                          onClick={() => setKprAnnuityMethod('monthly')}
                          className={`text-xs font-semibold px-2.5 py-1 rounded-lg border transition cursor-pointer ${
                            kprAnnuityMethod === 'monthly'
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300'
                          }`}
                        >
                          Anuitas Bulanan (Bank Umum)
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Extra Sync Options */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600 block">
                      Cicilan Riil Akad Bank (Opsional, Rp/bln)
                    </span>
                    {kprActualBankInstallment > 0 && (
                      <button
                        type="button"
                        onClick={() => setKprActualBankInstallment(0)}
                        className="text-xs font-semibold text-blue-700 hover:text-blue-800"
                      >
                        Pakai Hasil Hitung Otomatis
                      </button>
                    )}
                  </div>
                  <FormattedNumberInput
                    value={kprActualBankInstallment}
                    onChange={(val) =>
                      setKprActualBankInstallment(
                        typeof val === 'number' ? val : parseFloat(val) || 0
                      )
                    }
                    placeholder="Kosongkan untuk pakai hasil hitung anuitas, atau isi cicilan riil dari akad/rekening koran"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-bold text-slate-800"
                  />
                  <span className="text-xs text-slate-500 block">
                    Isi jika tagihan autodebet bank sedikit berbeda karena konvensi hari aktual/360, pembulatan, atau biaya akad yang masuk plafon.
                  </span>
                </div>

                <div className="space-y-1">
                  <label htmlFor="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-6" className="text-xs font-bold text-slate-600 block">
                    Tgl Jatuh Tempo / Bln
                  </label>
                  <input id="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-6"
                    type="number"
                    min={1}
                    max={31}
                    value={kprDueDay}
                    onChange={(e) =>
                      setKprDueDay(Math.min(31, Math.max(1, parseInt(e.target.value, 10) || 1)))
                    }
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-7" className="text-xs font-bold text-slate-600 block">
                    Sifat Kewajiban
                  </label>
                  <select id="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-7"
                    value={kprPurpose}
                    onChange={(e) => setKprPurpose(e.target.value as 'productive' | 'consumptive')}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                  >
                    <option value="productive">Produktif (Aset Properti)</option>
                    <option value="consumptive">Konsumtif</option>
                  </select>
                </div>
              </div>

              {/* Bank Link Toggle for KPR */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <Landmark className="h-4 w-4 text-blue-600 shrink-0" />
                    <div>
                      <span className="text-xs font-extrabold text-slate-800 block">
                        Hubungkan KPR dengan Akun Bank (Mutasi Pencairan)
                      </span>
                      <span className="text-xs text-slate-500 block">
                        Otomatis sinkronkan saldo kas bank &amp; catat transaksi pencairan saat KPR disimpan.
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={kprLinkBankEnabled}
                    onClick={() => {
                      const next = !kprLinkBankEnabled;
                      setKprLinkBankEnabled(next);
                      if (next && !kprDisburseAccountId && liquidAccounts.length > 0) {
                        const preferredBank =
                          liquidAccounts.find((a) => a.type === 'bank') || liquidAccounts[0];
                        setKprDisburseAccountId(preferredBank.id);
                      }
                    }}
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ${
                      kprLinkBankEnabled ? 'bg-blue-600' : 'bg-slate-300'
                    }`}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition duration-200 ${
                        kprLinkBankEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {kprLinkBankEnabled && (
                  <div className="space-y-3 pt-2 border-t border-slate-200">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label htmlFor="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-8" className="text-xs font-bold text-slate-600 block">
                          Pilih Akun Bank / Kas
                        </label>
                        <select id="nw-debtkprcalculatorsection-text-xs-font-bold-text-slate-8"
                          value={kprDisburseAccountId}
                          onChange={(e) => setKprDisburseAccountId(e.target.value)}
                          className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 cursor-pointer"
                        >
                          <option value="">-- Pilih Akun Bank --</option>
                          {liquidAccounts.map((acc) => (
                            <option key={acc.id} value={acc.id}>
                              {acc.type === 'bank' ? '[Bank] ' : ''}
                              {acc.name} ({formatterIDR.format(acc.currentBalance)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <span className="text-xs font-bold text-slate-600 block">
                          Skenario Pencairan KPR
                        </span>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => setKprDisbursementMode('direct_asset')}
                            className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition cursor-pointer text-left ${
                              kprDisbursementMode === 'direct_asset'
                                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <span className="block font-bold">1. Langsung untuk Rumah KPR</span>
                            <span className="text-xs opacity-90 block font-normal">
                              Non-Kas: Dr. Aset 1600 · Cr. Utang 2310
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setKprDisbursementMode('cash')}
                            className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition cursor-pointer text-left ${
                              kprDisbursementMode === 'cash'
                                ? 'bg-emerald-700 text-white border-emerald-700 shadow-xs'
                                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            <span className="block font-bold">2. Diterima ke Rekening Kas</span>
                            <span className="text-xs opacity-90 block font-normal">
                              Kas bertambah: Dr. Kas · Cr. Utang 2310
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <label className="flex items-start gap-2.5 p-2.5 rounded-lg bg-white border border-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={kprPostInitialFees}
                        onChange={(e) => setKprPostInitialFees(e.target.checked)}
                        className="mt-0.5 rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5 cursor-pointer"
                      />
                      <span className="text-xs text-slate-700 leading-snug">
                        <strong className="text-slate-900">
                          Catat Sekaligus Biaya Akad &amp; Uang Muka (DP):
                        </strong>{' '}
                        Otomatis mencatat Uang Muka Properti, Provisi/Admin/Appraisal/Notaris, dan BPHTB/Asuransi ke buku transaksi.
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </div>

            {/* KPR CALCULATION SUMMARY & LIVE SYNC IMPACT (RIGHT 5 COLS) */}
            <div className="lg:col-span-5 flex flex-col justify-between bg-slate-900 text-white rounded-xl p-5 border border-slate-800 space-y-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                  <span className="text-xs font-bold uppercase text-blue-300">
                    Hasil Estimasi KPR
                  </span>
                  <span className="text-xs font-bold bg-slate-800 text-slate-300 px-2 py-0.5 rounded-full">
                    Tenor {kprCalculation.tenorMonths} Bulan
                  </span>
                </div>

                <div>
                  <span className="text-xs text-slate-300 font-semibold block">
                    {kprActualBankInstallment > 0
                      ? 'Cicilan Riil Akad Bank (Dipakai Saat Simpan)'
                      : kprScheme === 'tiered'
                      ? `Cicilan Masa Fixed (${kprFixedYears} Tahun Pertama)`
                      : 'Estimasi Cicilan per Bulan'}
                  </span>
                  <p className="text-2xl sm:text-3xl font-black text-emerald-400 font-mono mt-0.5">
                    {formatterIDR.format(
                      kprActualBankInstallment > 0
                        ? kprActualBankInstallment
                        : kprCalculation.firstMonthPayment
                    )}
                    <span className="text-xs font-bold text-slate-400">/bln</span>
                  </p>
                  {kprActualBankInstallment > 0 && (
                    <p className="text-xs text-slate-300 mt-1">
                      Hitungan rumus {kprScheme === 'flat' ? 'Flat' : 'Anuitas'}:{' '}
                      <span className="font-mono">
                        {formatterIDR.format(kprCalculation.firstMonthPayment)}/bln
                      </span>{' '}
                      (selisih{' '}
                      <span className="font-mono">
                        {formatterIDR.format(
                          Math.round(kprActualBankInstallment - kprCalculation.firstMonthPayment)
                        )}
                      </span>
                      /bln)
                    </p>
                  )}
                  {kprScheme === 'tiered' && kprFixedYears < kprTenorYears && (
                    <p className="text-xs text-amber-300 font-bold mt-1">
                      Est. Masa Floating (Thn {kprFixedYears + 1}–{kprTenorYears}):{' '}
                      <span className="font-mono">
                        {formatterIDR.format(kprCalculation.floatingMonthPayment)}/bln
                      </span>
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 text-xs">
                  <div className="bg-slate-800/70 p-3 rounded-xl border border-slate-700/60">
                    <span className="text-xs text-slate-400 font-bold block">
                      Pokok Pinjaman (Plafon)
                    </span>
                    <span className="font-extrabold text-white font-mono mt-1 block">
                      {formatterIDR.format(kprCalculation.principal)}
                    </span>
                  </div>
                  <div className="bg-slate-800/70 p-3 rounded-xl border border-slate-700/60">
                    <span className="text-xs text-slate-400 font-bold block">
                      Total Estimasi Bunga
                    </span>
                    <span className="font-extrabold text-rose-400 font-mono mt-1 block">
                      {formatterIDR.format(kprCalculation.totalInterest)}
                    </span>
                  </div>
                  <div className="bg-slate-800/70 p-3 rounded-xl border border-slate-700/60">
                    <span className="text-xs text-slate-400 font-bold block">
                      Komposisi Bulan ke-1
                    </span>
                    <span className="text-xs font-bold text-slate-200 mt-1 block">
                      Pokok {formatterIDR.format(kprCalculation.firstMonthPrincipal)} • Bunga{' '}
                      {formatterIDR.format(kprCalculation.firstMonthInterest)}
                    </span>
                  </div>
                  <div className="bg-slate-800/70 p-3 rounded-xl border border-slate-700/60">
                    <span className="text-xs text-slate-400 font-bold block">Total Pembayaran</span>
                    <span className="font-extrabold text-blue-300 font-mono mt-1 block">
                      {formatterIDR.format(kprCalculation.totalPayment)}
                    </span>
                  </div>
                </div>

                {/* Estimasi Biaya Akad & Total Persiapan Awal */}
                <div className="bg-slate-800/70 border border-slate-700/70 rounded-xl p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-300 border-b border-slate-700/60 pb-1.5">
                    <span>Estimasi Biaya Akad ({activeKprPreset.name})</span>
                    <span className="font-mono text-amber-300">
                      {formatterIDR.format(kprCalculation.closingCosts.totalClosingCosts)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-slate-300">
                    <div className="flex justify-between">
                      <span>Provisi ({activeKprPreset.provisiPct}%):</span>
                      <span className="font-mono tabular-nums">
                        {formatCompactIDR(kprCalculation.closingCosts.provisiFee)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Admin &amp; Appraisal:</span>
                      <span className="font-mono tabular-nums">
                        {formatCompactIDR(
                          kprCalculation.closingCosts.adminFee +
                            kprCalculation.closingCosts.appraisalFee
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>Notaris/AJB ({activeKprPreset.notaryAjbPct}%):</span>
                      <span className="font-mono tabular-nums">
                        {formatCompactIDR(kprCalculation.closingCosts.notaryAjbFee)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span>BPHTB ({activeKprPreset.bphtbPct}%):</span>
                      <span className="font-mono tabular-nums">
                        {formatCompactIDR(kprCalculation.closingCosts.bphtbTax)}
                      </span>
                    </div>
                    <div className="flex justify-between col-span-2">
                      <span>Asuransi Jiwa &amp; Properti ({activeKprPreset.insurancePct}%):</span>
                      <span className="font-mono tabular-nums">
                        {formatCompactIDR(kprCalculation.closingCosts.insuranceFee)}
                      </span>
                    </div>
                  </div>
                  <div className="flex justify-between pt-1.5 border-t border-slate-700/60 font-bold text-white">
                    <span>Total Dana Awal (DP + Biaya Akad):</span>
                    <span className="font-mono tabular-nums text-emerald-300">
                      {formatterIDR.format(kprCalculation.totalInitialCashNeeded)}
                    </span>
                  </div>
                  <div className="pt-1.5 border-t border-slate-700/60 text-xs text-slate-400">
                    Kategori Pencatatan: {effectiveKprCoa.disbursementIncomeCategory} ·{' '}
                    {effectiveKprCoa.principalPaymentCategory} ·{' '}
                    {effectiveKprCoa.interestExpenseCategory}
                  </div>
                </div>

                {/* Live Sync Impact Box */}
                <div className="bg-blue-950/60 border border-blue-800/60 rounded-xl p-3.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-blue-300">
                    <TrendingUp className="h-3.5 w-3.5 text-amber-400" />
                    Dampak Sinkronisasi ke Hutang Berjalan
                  </div>
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-300">Total Akumulasi Hutang:</span>
                      <span className="font-mono font-bold text-white">
                        {formatterIDR.format(totalDebtBalance)} →{' '}
                        <span className="text-amber-300">
                          {formatterIDR.format(totalDebtBalance + kprCalculation.principal)}
                        </span>
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-300">Total Cicilan Minimum/Bln:</span>
                      <span className="font-mono font-bold text-white">
                        {formatterIDR.format(totalMinPayment)} →{' '}
                        <span className="text-emerald-300">
                          {formatterIDR.format(
                            totalMinPayment + Math.round(kprCalculation.firstMonthPayment)
                          )}
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  onClick={handleAddKprDebt}
                  className="w-full py-3 px-4 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  Tambah ke Daftar Utang
                </button>
                <button
                  type="button"
                  onClick={() => setShowKprAmortization((prev) => !prev)}
                  className="w-full py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {showKprAmortization ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                  {showKprAmortization
                    ? 'Sembunyikan Jadwal Amortisasi Tahunan'
                    : `Lihat Jadwal Amortisasi Tahunan (${kprCalculation.tenorYears} Tahun)`}
                </button>
              </div>
            </div>
          </div>

          <KprAmortizationChart
            calculatorSchedule={kprCalculation}
            calculatorName={kprName}
            calculatorScheme={kprScheme}
            activeKprDebts={activeKprDebts}
            visualSource={kprVisualSource}
            onChangeVisualSource={setKprVisualSource}
            selectedSavedKprId={selectedSavedKprId}
            onChangeSavedKprId={setSelectedSavedKprId}
            showAmortizationTable={showKprAmortization}
            onToggleAmortizationTable={() => setShowKprAmortization((prev) => !prev)}
            formatterIDR={formatterIDR}
            formatCompactIDR={formatCompactIDR}
          />
        </div>
      </div>

      {/* SECTION 1B: SIMULATOR WHAT-IF DAMPAK PERUBAHAN SUKU BUNGA KPR */}
      <KprInterestRateWhatIfCard
        activeKprDebts={activeKprDebts}
        calculatorPrincipal={kprCalculation.principal}
        calculatorTenorMonths={kprCalculation.tenorMonths}
        calculatorEffectiveRate={kprCalculation.effectiveApr}
        calculatorMonthlyPayment={kprCalculation.firstMonthPayment}
        calculatorName={kprName}
        formatterIDR={formatterIDR}
        formatCompactIDR={formatCompactIDR}
      />
    </>
  );
};
