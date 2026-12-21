import React, { useMemo } from 'react';
import { Transaction, Account, Debt, FixedAsset, InvestmentAsset, EmergencyFundTransaction } from '../../types';
import { calculateCFPFinancialHealthRatios } from '../../utils/accountingEngine';
import { formatterIDR } from '../../utils/formatters';
import { 
  Activity, 
  Info, 
} from 'lucide-react';

interface FinancialHealthRatiosProps {
  transactions: Transaction[];
  accounts: Account[];
  debts: Debt[];
  investments: InvestmentAsset[];
  emergencyTransactions?: EmergencyFundTransaction[];
  fixedAssets?: FixedAsset[];
}

export const FinancialHealthRatios: React.FC<FinancialHealthRatiosProps> = ({
  transactions,
  accounts,
  debts,
  investments,
  emergencyTransactions = [],
  fixedAssets = [],
}) => {
  // CFP financial health metrics and ratios computed in accountingEngine.
  const metrics = useMemo(() => {
    return calculateCFPFinancialHealthRatios(
      transactions,
      accounts,
      debts,
      investments,
      emergencyTransactions,
      fixedAssets
    );
  }, [transactions, accounts, debts, investments, emergencyTransactions, fixedAssets]);

  return (
    <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-slate-900 text-white rounded-xl">
            <Activity className="h-6 w-6" />
          </div>
          <div>
            <h3 className="font-extrabold text-slate-900 text-base flex items-center gap-2">
              <span>Dashboard Kesehatan Finansial (CFP Benchmark)</span>
              <span className="px-2.5 py-0.5 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-md border border-emerald-200">
                CFP Ratios
              </span>
            </h3>
            <p className="text-xs text-slate-600 font-medium">
              Analisis rasio kecukupan modal, fleksibilitas kas, dan manajemen utang berdasarkan standar Certified Financial Planner.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3 bg-slate-50 px-4 py-2.5 rounded-xl border border-slate-200">
          <span className="text-xs text-slate-600 font-bold uppercase tracking-wider">
            Skor Finansial:
          </span>
          <span className={`text-lg font-black font-mono px-3 py-0.5 rounded-lg text-white ${
            metrics.healthScore >= 80 ? 'bg-emerald-700' : metrics.healthScore >= 50 ? 'bg-amber-700' : 'bg-rose-700'
          }`}>
            {metrics.healthScore} / 100
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={`p-5 rounded-xl border space-y-3 transition ${
          metrics.dtiStatus === 'ideal' 
            ? 'bg-emerald-50/60 border-emerald-200' 
            : metrics.dtiStatus === 'warning'
            ? 'bg-amber-50/60 border-amber-200'
            : 'bg-rose-50/60 border-rose-200'
        }`}>
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700">Debt-to-Income (DTI)</span>
            <span className={`px-2 py-0.5 rounded-md text-xs ${
              metrics.dtiStatus === 'ideal' ? 'bg-emerald-100 text-emerald-800 font-bold' : metrics.dtiStatus === 'warning' ? 'bg-amber-100 text-amber-800 font-bold' : 'bg-rose-100 text-rose-800 font-bold'
            }`}>
              {metrics.dtiStatus === 'ideal' ? 'Ideal' : metrics.dtiStatus === 'warning' ? 'Waspada' : 'Kritis'}
            </span>
          </div>

          <div className="space-y-1">
            <span className="text-2xl font-black font-mono text-slate-900 block">
              {metrics.dtiRatio.toFixed(1)}%
            </span>
            <p className="text-xs text-slate-600 font-medium">
              Beban Cicilan: {formatterIDR.format(metrics.monthlyDebtService)} / bln
            </p>
          </div>

          <div className="pt-2 border-t border-slate-200/60 text-xs text-slate-600 font-medium leading-relaxed">
            Target Benchmark: <strong>&le; 30%</strong> dari total pendapatan.
          </div>
        </div>

        <div className={`p-5 rounded-xl border space-y-3 transition ${
          metrics.savingsStatus === 'ideal' 
            ? 'bg-emerald-50/60 border-emerald-200' 
            : metrics.savingsStatus === 'warning'
            ? 'bg-amber-50/60 border-amber-200'
            : 'bg-rose-50/60 border-rose-200'
        }`}>
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700">Rasio Tabungan &amp; Investasi</span>
            <span className={`px-2 py-0.5 rounded-md text-xs ${
              metrics.savingsStatus === 'ideal' ? 'bg-emerald-100 text-emerald-800 font-bold' : metrics.savingsStatus === 'warning' ? 'bg-amber-100 text-amber-800 font-bold' : 'bg-rose-100 text-rose-800 font-bold'
            }`}>
              {metrics.savingsStatus === 'ideal' ? 'Ideal' : metrics.savingsStatus === 'warning' ? 'Waspada' : 'Kurang'}
            </span>
          </div>

          <div className="space-y-1">
            <span className="text-2xl font-black font-mono text-slate-900 block">
              {metrics.savingsRatio.toFixed(1)}%
            </span>
            <p className="text-xs text-slate-600 font-medium">
              Persentase pemasukan disimpan/diinvestasikan
            </p>
          </div>

          <div className="pt-2 border-t border-slate-200/60 text-xs text-slate-600 font-medium leading-relaxed">
            Target Benchmark: <strong>&ge; 20%</strong> alokasi rutin bulanan.
          </div>
        </div>

        <div className={`p-5 rounded-xl border space-y-3 transition ${
          metrics.emergencyStatus === 'ideal' 
            ? 'bg-emerald-50/60 border-emerald-200' 
            : metrics.emergencyStatus === 'warning'
            ? 'bg-amber-50/60 border-amber-200'
            : 'bg-rose-50/60 border-rose-200'
        }`}>
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700">Cakupan Dana Darurat</span>
            <span className={`px-2 py-0.5 rounded-md text-xs ${
              metrics.emergencyStatus === 'ideal' ? 'bg-emerald-100 text-emerald-800 font-bold' : metrics.emergencyStatus === 'warning' ? 'bg-amber-100 text-amber-800 font-bold' : 'bg-rose-100 text-rose-800 font-bold'
            }`}>
              {metrics.emergencyStatus === 'ideal' ? 'Aman' : metrics.emergencyStatus === 'warning' ? 'Cukup' : 'Kritis'}
            </span>
          </div>

          <div className="space-y-1">
            <span className="text-2xl font-black font-mono text-slate-900 block">
              {metrics.emergencyMonths.toFixed(1)} Bulan
            </span>
            <p className="text-xs text-slate-600 font-medium">
              Kas &amp; Dana Darurat: {formatterIDR.format(metrics.liquidCash + metrics.emergencyBalance)}
            </p>
          </div>

          <div className="pt-2 border-t border-slate-200/60 text-xs text-slate-600 font-medium leading-relaxed">
            Target Benchmark: <strong>3 - 6 Bulan</strong> pengeluaran rutin.
          </div>
        </div>

        <div className={`p-5 rounded-xl border space-y-3 transition ${
          metrics.liquidityStatus === 'ideal' 
            ? 'bg-emerald-50/60 border-emerald-200' 
            : metrics.liquidityStatus === 'warning'
            ? 'bg-amber-50/60 border-amber-200'
            : 'bg-rose-50/60 border-rose-200'
        }`}>
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-700">Rasio Likuiditas Kas</span>
            <span className={`px-2 py-0.5 rounded-md text-xs ${
              metrics.liquidityStatus === 'ideal' ? 'bg-emerald-100 text-emerald-800 font-bold' : metrics.liquidityStatus === 'warning' ? 'bg-amber-100 text-amber-800 font-bold' : 'bg-rose-100 text-rose-800 font-bold'
            }`}>
              {metrics.liquidityStatus === 'ideal' ? 'Ideal' : metrics.liquidityStatus === 'warning' ? 'Waspada' : 'Kritis'}
            </span>
          </div>

          <div className="space-y-1">
            <span className="text-2xl font-black font-mono text-slate-900 block">
              {metrics.isLiquidityInfinite ? '∞' : `${metrics.liquidityRatio.toFixed(2)}x`}
            </span>
            <p className="text-xs text-slate-600 font-medium">
              Daya bayar kewajiban jangka pendek
            </p>
          </div>

          <div className="pt-2 border-t border-slate-200/60 text-xs text-slate-600 font-medium leading-relaxed">
            Target Benchmark: <strong>&ge; 1.5x</strong> dari utang lancar.
          </div>
        </div>
      </div>

      <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl flex items-start gap-3 text-xs text-slate-700 font-medium">
        <Info className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <strong className="text-slate-900 block">Rekomendasi Strategis Perencana Keuangan:</strong>
          <p className="leading-relaxed">
            {metrics.healthScore >= 80 
              ? 'Kondisi kesehatan keuangan Anda berada dalam kategori prima! Pertahankan alokasi pertumbuhan aset secara berkala dan diversifikasikan ke instrumen investasi berimbal hasil optimal.'
              : metrics.healthScore >= 50
              ? 'Kondisi keuangan berada dalam taraf stabil namun memerlukan penyesuaian pada porsi utang atau porsi tabungan rutin agar mencapai kemandirian finansial yang kokoh.'
              : 'Disarankan untuk meninjau kembali pengeluaran konsumtif, menghentikan penambahan utang baru, serta memfokuskan alokasi arus kas pada pemulihan dana darurat.'
            }
          </p>
        </div>
      </div>
    </div>
  );
};
