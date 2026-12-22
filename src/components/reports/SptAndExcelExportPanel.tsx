import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Download, FileSpreadsheet, FileText } from 'lucide-react';
import {
  Account,
  CategoryBudget,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  Transaction,
} from '../../types';
import { CategoryNode } from '../../categoryHierarchy';
import {
  buildSptTahunanSummary,
  exportCompleteExcelWorkbook,
  exportSptTahunanExcel,
  exportSptTahunanPdf,
} from '../../utils/excelAndSptExporter';
import { formatterIDR } from '../../utils/formatters';
import { showToast } from '../../utils/toast';

interface SptAndExcelExportPanelProps {
  ownerName: string;
  transactions: Transaction[];
  accounts: Account[];
  masterCategories?: CategoryNode[];
  /** @deprecated Legacy optional prop ignored in Category-only mode */
  journalLines?: unknown[];
  /** @deprecated Legacy optional prop ignored in Category-only mode */
  coaList?: unknown[];
  budgets: CategoryBudget[];
  debts: Debt[];
  investments: InvestmentAsset[];
  fixedAssets: FixedAsset[];
  emergencyTransactions: EmergencyFundTransaction[];
}

export const SptAndExcelExportPanel: React.FC<SptAndExcelExportPanelProps> = ({
  ownerName,
  transactions,
  accounts,
  masterCategories,
  budgets,
  debts,
  investments,
  fixedAssets,
  emergencyTransactions,
}) => {
  const currentYear = new Date().getFullYear();
  const [taxYear, setTaxYear] = useState<number>(currentYear);
  const [showSptPreview, setShowSptPreview] = useState(false);

  const sptSummary = useMemo(
    () =>
      buildSptTahunanSummary({
        taxYear,
        accounts,
        investments,
        fixedAssets,
        debts,
        emergencyTransactions,
        transactions,
      }),
    [taxYear, accounts, investments, fixedAssets, debts, emergencyTransactions, transactions]
  );

  const handleDownloadFullWorkbook = () => {
    try {
      exportCompleteExcelWorkbook({
        ownerName,
        taxYear,
        transactions,
        accounts,
        masterCategories,
        budgets,
        debts,
        investments,
        fixedAssets,
        emergencyTransactions,
      });
      showToast({ type: 'success', title: 'Workbook Excel 8-Sheet (.xlsx) berhasil diunduh.' });
    } catch {
      showToast({ type: 'error', title: 'Gagal membuat file Excel. Coba lagi.' });
    }
  };

  const handleDownloadSptExcel = () => {
    try {
      exportSptTahunanExcel(sptSummary, ownerName);
      showToast({
        type: 'success',
        title: `Daftar Harta & Utang SPT ${taxYear} (.xlsx) berhasil diunduh.`,
      });
    } catch {
      showToast({ type: 'error', title: 'Gagal mengekspor Excel SPT Tahunan.' });
    }
  };

  const handleDownloadSptPdf = () => {
    try {
      exportSptTahunanPdf(sptSummary, ownerName);
      showToast({
        type: 'success',
        title: `Ringkasan SPT Tahunan ${taxYear} (PDF) berhasil diunduh.`,
      });
    } catch {
      showToast({ type: 'error', title: 'Gagal mengekspor PDF SPT Tahunan.' });
    }
  };

  const yearOptions = [currentYear, currentYear - 1, currentYear - 2];

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1">
          <h3 className="text-base font-bold text-slate-900">
            Ekspor Workbook Excel 8-Sheet & Paket SPT Tahunan (DJP)
          </h3>
          <p className="text-xs text-slate-500">
            Unduh 1 berkas <span className="font-mono">.xlsx</span> lengkap berbasis Master Kategori (Ringkasan, Transaksi, Rekap Kategori, Rekonsiliasi Dompet, Neraca Keuangan, Portofolio, Utang/KPR, SPT) atau paket Lampiran IV Harta & Utang DJP.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600">
            <span>Tahun Pajak</span>
            <select
              value={taxYear}
              onChange={(e) => setTaxYear(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs font-mono font-semibold text-slate-900"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </label>

          <button
            type="button"
            onClick={handleDownloadFullWorkbook}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs font-semibold text-white transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
          >
            <FileSpreadsheet className="w-4 h-4" />
            Unduh Excel Lengkap (8 Sheet)
          </button>

          <button
            type="button"
            onClick={handleDownloadSptExcel}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
          >
            <Download className="w-4 h-4 text-emerald-700" />
            SPT {taxYear} (.xlsx)
          </button>

          <button
            type="button"
            onClick={handleDownloadSptPdf}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2.5 text-xs font-semibold text-slate-800 transition-colors whitespace-nowrap cursor-pointer min-h-[40px]"
          >
            <FileText className="w-4 h-4 text-slate-600" />
            SPT {taxYear} (PDF)
          </button>
        </div>
      </div>

      {/* Concise SPT DJP KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1 border-t border-slate-100">
        <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200/70">
          <div className="text-xs text-slate-500">Daftar Harta DJP ({sptSummary.assets.length} pos)</div>
          <div className="mt-1 text-base font-bold text-slate-900 font-mono tabular-nums">
            {formatterIDR.format(sptSummary.totalHargaPerolehanHarta)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            Nilai kini: {formatterIDR.format(sptSummary.totalNilaiSaatIniHarta)}
          </div>
        </div>
        <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200/70">
          <div className="text-xs text-slate-500">Daftar Utang DJP ({sptSummary.liabilities.length} pos)</div>
          <div className="mt-1 text-base font-bold text-rose-700 font-mono tabular-nums">
            {formatterIDR.format(sptSummary.totalUtangAkhirTahun)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">KPR, pinjaman bank, kartu kredit & paylater</div>
        </div>
        <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200/70">
          <div className="text-xs text-slate-500">Harta Bersih SPT · Arus Tahun {taxYear}</div>
          <div className="mt-1 text-base font-bold text-emerald-700 font-mono tabular-nums">
            {formatterIDR.format(sptSummary.netHartaSpt)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            Masuk {formatterIDR.format(sptSummary.estimatedAnnualOperatingIncome)}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between pt-1">
        <button
          type="button"
          onClick={() => setShowSptPreview((prev) => !prev)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 cursor-pointer"
        >
          {showSptPreview ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          {showSptPreview ? 'Sembunyikan Pratinjau Kode Harta & Utang DJP' : 'Lihat Pratinjau Kode Harta & Utang DJP'}
        </button>
        <span className="text-xs text-slate-400">
          Kode DJP: 011–061 (Harta) · 101–109 (Utang)
        </span>
      </div>

      {showSptPreview && (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
              <tr>
                <th className="py-2.5 px-3 font-semibold">Bagian</th>
                <th className="py-2.5 px-3 font-semibold">Kode DJP</th>
                <th className="py-2.5 px-3 font-semibold">Nama Item / Pemberi Pinjaman</th>
                <th className="py-2.5 px-3 font-semibold">Tahun</th>
                <th className="py-2.5 px-3 font-semibold text-right">Harga Perolehan / Saldo</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sptSummary.assets.map((row, idx) => (
                <tr key={`a-${idx}`} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3 font-medium text-emerald-700">Harta</td>
                  <td className="py-2 px-3 font-mono text-slate-700">{row.kodeHarta}</td>
                  <td className="py-2 px-3 text-slate-900 font-medium">{row.namaHarta}</td>
                  <td className="py-2 px-3 font-mono tabular-nums text-slate-600">{row.tahunPerolehan}</td>
                  <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-slate-900">
                    {formatterIDR.format(row.hargaPerolehan)}
                  </td>
                </tr>
              ))}
              {sptSummary.liabilities.map((row, idx) => (
                <tr key={`l-${idx}`} className="hover:bg-slate-50/70">
                  <td className="py-2 px-3 font-medium text-rose-700">Utang</td>
                  <td className="py-2 px-3 font-mono text-slate-700">{row.kodeUtang}</td>
                  <td className="py-2 px-3 text-slate-900 font-medium">{row.namaPemberiPinjaman}</td>
                  <td className="py-2 px-3 font-mono tabular-nums text-slate-600">{row.tahunPeminjaman}</td>
                  <td className="py-2 px-3 font-mono tabular-nums text-right font-semibold text-rose-700">
                    {formatterIDR.format(row.jumlahUtangAkhirTahun)}
                  </td>
                </tr>
              ))}
              {sptSummary.assets.length === 0 && sptSummary.liabilities.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-slate-500">
                    Belum ada pos harta atau utang tercatat.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
