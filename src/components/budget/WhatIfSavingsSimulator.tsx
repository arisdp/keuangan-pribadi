import React, { useState, useMemo } from 'react';
import { Transaction, Account, CategoryBudget } from '../../types';
import {
  isOperatingExpense,
  isOperatingIncome,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  parseLocalDate,
} from '../../utils/accountingEngine';
import { Calculator, TrendingUp, PiggyBank, Sliders } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';

interface WhatIfSavingsSimulatorProps {
  transactions: Transaction[];
  accounts?: Account[];
  emergencyBalance?: number;
  budgets?: CategoryBudget[];
}

export const WhatIfSavingsSimulator: React.FC<WhatIfSavingsSimulatorProps> = ({
  transactions = [],
  accounts = [],
  emergencyBalance = 0,
  budgets: _budgets = [],
}) => {
  // Current liquid savings balance (Cash, Bank, E-Wallet)
  const currentLiquidBalance = useMemo(() => {
    const accountSum = accounts
      .filter((a) => a.type !== 'credit-card' && a.type !== 'paylater')
      .reduce((sum, a) => sum + a.currentBalance, 0);
    return accountSum + (emergencyBalance || 0);
  }, [accounts, emergencyBalance]);

  // Extract monthly expense categories and spending averages
  const { categoryAverages, totalMonthlyExpense } = useMemo(() => {
    const expenseTxs = transactions.filter((t) => isOperatingExpense(t));
    if (expenseTxs.length === 0) {
      return { categoryAverages: [], totalMonthlyExpense: 0 };
    }

    // Determine total months span in dataset using normalized dates (at least 1)
    const dates = expenseTxs
      .map((t) => normalizeLedgerDateYYYYMMDD(t.date))
      .filter(Boolean)
      .sort();
    const startDate = (dates[0] && parseLocalDate(dates[0])) || new Date();
    const endDate = (dates[dates.length - 1] && parseLocalDate(dates[dates.length - 1])) || new Date();
    const monthDiff = Math.max(
      1,
      (endDate.getFullYear() - startDate.getFullYear()) * 12 + (endDate.getMonth() - startDate.getMonth()) + 1
    );

    const catSums: Record<string, number> = {};
    expenseTxs.forEach((tx) => {
      catSums[tx.category] = (catSums[tx.category] || 0) + tx.amount;
    });

    const categoryAverages = Object.entries(catSums).map(([cat, total]) => {
      const avgMonthly = total / monthDiff;
      return {
        category: cat,
        total,
        avgMonthly: Math.round(avgMonthly),
      };
    }).sort((a, b) => b.avgMonthly - a.avgMonthly);

    const totalMonthlyExpense = categoryAverages.reduce((sum, c) => sum + c.avgMonthly, 0);

    return { categoryAverages, totalMonthlyExpense };
  }, [transactions]);

  // Selected categories for reduction (default: all top expense categories, sync if hydrated late)
  const [selectedCategories, setSelectedCategories] = useState<Set<string>>(() => {
    return new Set(categoryAverages.map((c) => c.category));
  });

  React.useEffect(() => {
    if (selectedCategories.size === 0 && categoryAverages.length > 0) {
      setSelectedCategories(new Set(categoryAverages.map((c) => c.category)));
    }
  }, [categoryAverages, selectedCategories.size]);

  // Reduction percentage: default 10% as requested
  const [reductionPct, setReductionPct] = useState<number>(10);

  // Timeframe horizon in years (1, 3, 5, 10)
  const [projectionYears, setProjectionYears] = useState<number>(3);

  // Estimated annual return rate (%) if extra savings are invested
  const [investmentReturnRate, setInvestmentReturnRate] = useState<number>(6);

  // Calculate monthly income baseline average (never fabricate synthetic income if none recorded)
  const avgMonthlyIncome = useMemo(() => {
    const incomeTxs = transactions.filter((t) => isOperatingIncome(t));
    if (incomeTxs.length === 0) return 0;
    const totalInc = incomeTxs.reduce((sum, t) => sum + normalizeAbsAmount(t.amount), 0);
    const dates = incomeTxs
      .map((t) => normalizeLedgerDateYYYYMMDD(t.date))
      .filter(Boolean)
      .sort();
    const startDate = (dates[0] && parseLocalDate(dates[0])) || new Date();
    const endDate = (dates[dates.length - 1] && parseLocalDate(dates[dates.length - 1])) || new Date();
    const monthDiff = Math.max(
      1,
      (endDate.getFullYear() - startDate.getFullYear()) * 12 + (endDate.getMonth() - startDate.getMonth()) + 1
    );
    return Math.round(totalInc / monthDiff);
  }, [transactions]);

  // Calculate monthly savings under What-If scenario
  const selectedMonthlyExpense = useMemo(() => {
    return categoryAverages
      .filter((c) => selectedCategories.has(c.category))
      .reduce((sum, c) => sum + c.avgMonthly, 0);
  }, [categoryAverages, selectedCategories]);

  const monthlyAmountSaved = useMemo(() => {
    return Math.round(selectedMonthlyExpense * (reductionPct / 100));
  }, [selectedMonthlyExpense, reductionPct]);

  const baselineMonthlyNetSavings = Math.max(0, avgMonthlyIncome - totalMonthlyExpense);
  const whatIfMonthlyNetSavings = baselineMonthlyNetSavings + monthlyAmountSaved;

  // Chart data for monthly projections
  const projectionChartData = useMemo(() => {
    const totalMonths = projectionYears * 12;
    const data = [];

    let baselineBalance = currentLiquidBalance;
    let whatIfBalance = currentLiquidBalance;
    const monthlyRate = investmentReturnRate / 100 / 12;

    // Initial Month 0
    data.push({
      month: 0,
      label: 'M-0 (Sekarang)',
      baseline: Math.round(baselineBalance),
      whatIf: Math.round(whatIfBalance),
      selisih: 0,
    });

    for (let m = 1; m <= totalMonths; m++) {
      // Compound interest + monthly contribution
      baselineBalance = (baselineBalance + baselineMonthlyNetSavings) * (1 + monthlyRate);
      whatIfBalance = (whatIfBalance + whatIfMonthlyNetSavings) * (1 + monthlyRate);

      if (m % 3 === 0 || m === totalMonths) {
        const yearNum = (m / 12).toFixed(m % 12 === 0 ? 0 : 1);
        data.push({
          month: m,
          label: `Bln ${m} (${yearNum} thn)`,
          baseline: Math.round(baselineBalance),
          whatIf: Math.round(whatIfBalance),
          selisih: Math.round(whatIfBalance - baselineBalance),
        });
      }
    }

    return data;
  }, [currentLiquidBalance, baselineMonthlyNetSavings, whatIfMonthlyNetSavings, projectionYears, investmentReturnRate]);

  const finalProjectedExtra = useMemo(() => {
    if (projectionChartData.length === 0) return 0;
    const last = projectionChartData[projectionChartData.length - 1];
    return last.whatIf - last.baseline;
  }, [projectionChartData]);

  const toggleCategory = (catName: string) => {
    setSelectedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(catName)) {
        next.delete(catName);
      } else {
        next.add(catName);
      }
      return next;
    });
  };

  const toggleAllCategories = () => {
    if (selectedCategories.size === categoryAverages.length) {
      setSelectedCategories(new Set());
    } else {
      setSelectedCategories(new Set(categoryAverages.map((c) => c.category)));
    }
  };

  const formatterIDR = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <div className="p-2.5 bg-blue-600 text-white rounded-xl">
              <Calculator className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
                Simulasi Interactive "What-If" Hemat Tabungan
              </h3>
              <p className="text-xs text-slate-600">
                Proyeksikan akumulasi saldo tabungan dan aset Anda di masa depan dengan menekan pengeluaran kategori tertentu.
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200">
            Saldo Likuid Saat Ini: <strong className="text-blue-700 font-mono tabular-nums ml-1">{formatterIDR.format(currentLiquidBalance)}</strong>
          </span>
        </div>
      </div>

      {/* Simulator control grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* Left column: category toggles and reduction sliders */}
        <div className="lg:col-span-5 space-y-5 bg-slate-50 p-5 rounded-xl border border-slate-200">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-blue-600" />
              <span>1. Target Pengurangan Pengeluaran</span>
            </h4>
            <button
              onClick={toggleAllCategories}
              className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
            >
              {selectedCategories.size === categoryAverages.length ? 'Pilih Tidak Ada' : 'Pilih Semua'}
            </button>
          </div>

          {/* Preset buttons for % reduction */}
          <div>
            <label htmlFor="nw-whatifsavingssimulator-text-xs-font-semibold-text-s" className="text-xs font-semibold text-slate-600 block mb-2">
              Persentase Hemat / Efisiensi (%):
            </label>
            <div className="flex flex-wrap gap-2">
              {[5, 10, 15, 20, 25, 30].map((pct) => (
                <button
                  key={pct}
                  onClick={() => setReductionPct(pct)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    reductionPct === pct
                      ? 'bg-blue-600 text-white'
                      : 'bg-white text-slate-700 border border-slate-200 hover:border-blue-300'
                  }`}
                >
                  {pct}% {pct === 10 && '(Rekomendasi)'}
                </button>
              ))}
            </div>

            {/* Custom range slider */}
            <div className="mt-3 flex items-center gap-3">
              <input id="nw-whatifsavingssimulator-text-xs-font-semibold-text-s"
                type="range"
                min="1"
                max="50"
                value={reductionPct}
                onChange={(e) => setReductionPct(Number(e.target.value))}
                className="w-full accent-blue-600 cursor-pointer h-2 bg-slate-200 rounded-lg"
              />
              <span className="text-xs font-mono tabular-nums font-bold text-blue-700 w-10 text-right">
                {reductionPct}%
              </span>
            </div>
          </div>

          {/* Timeframe and return horizon */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200">
            <div>
              <label htmlFor="nw-whatifsavingssimulator-text-xs-font-bold-text-slate" className="text-xs font-bold text-slate-600 block mb-1">
                Jangka Waktu Proyeksi:
              </label>
              <select id="nw-whatifsavingssimulator-text-xs-font-bold-text-slate"
                value={projectionYears}
                onChange={(e) => setProjectionYears(Number(e.target.value))}
                className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-semibold text-slate-800"
              >
                <option value={1}>1 Tahun (12 Bln)</option>
                <option value={3}>3 Tahun (36 Bln)</option>
                <option value={5}>5 Tahun (60 Bln)</option>
                <option value={10}>10 Tahun (120 Bln)</option>
              </select>
            </div>

            <div>
              <label htmlFor="nw-whatifsavingssimulator-text-xs-font-bold-text-slate-2" className="text-xs font-bold text-slate-600 block mb-1">
                Return Investasi (%/thn):
              </label>
              <select id="nw-whatifsavingssimulator-text-xs-font-bold-text-slate-2"
                value={investmentReturnRate}
                onChange={(e) => setInvestmentReturnRate(Number(e.target.value))}
                className="w-full text-xs bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 font-semibold text-slate-800"
              >
                <option value={0}>0% (Tabungan Tunai)</option>
                <option value={4}>4% (Deposito / Obligasi)</option>
                <option value={6}>6% (Reksadana Campuran)</option>
                <option value={8}>8% (Portofolio Saham)</option>
                <option value={12}>12% (Agresif Growth)</option>
              </select>
            </div>
          </div>

          {/* Category list toggle cards */}
          <div className="space-y-2 pt-2 border-t border-slate-200">
            <span className="text-xs font-bold uppercase text-slate-600 block mb-1">
              Pilih Kategori Kebutuhan yang Dihemat:
            </span>
            <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1 scrollbar-thin">
              {categoryAverages.length === 0 ? (
                <p className="text-xs text-slate-500 italic">Belum ada data pengeluaran terdeteksi.</p>
              ) : (
                categoryAverages.map((cat) => {
                  const isChecked = selectedCategories.has(cat.category);
                  const catSaved = Math.round(cat.avgMonthly * (reductionPct / 100));

                  return (
                    <label
                      key={cat.category}
                      className={`flex items-center justify-between p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                        isChecked
                          ? 'bg-white border-blue-200'
                          : 'bg-slate-100/60 border-slate-200 opacity-60'
                      }`}
                    >
                      <div className="flex items-center gap-2 truncate pr-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => toggleCategory(cat.category)}
                          className="rounded text-blue-600 focus:ring-blue-500 accent-blue-600"
                        />
                        <span className="font-semibold text-slate-800 truncate">
                          {cat.category}
                        </span>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-slate-600 text-xs block">Rata-rata: {formatterIDR.format(cat.avgMonthly)}/bln</span>
                        <span className="text-blue-700 font-bold font-mono tabular-nums text-xs">
                          Hemat: +{formatterIDR.format(catSaved)}
                        </span>
                      </div>
                    </label>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Right column: projection dashboard and chart */}
        <div className="lg:col-span-7 space-y-5 flex flex-col justify-between">
          
          {/* Key simulation outcome */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 bg-emerald-50 rounded-xl border border-emerald-200">
              <span className="text-xs uppercase font-bold text-emerald-700 tracking-wider block">
                Tambahan Hemat Bulanan
              </span>
              <p className="text-xl font-black text-emerald-700 font-mono tabular-nums mt-1">
                +{formatterIDR.format(monthlyAmountSaved)}
              </p>
              <p className="text-xs text-emerald-700 mt-0.5">
                Hemat {formatterIDR.format(monthlyAmountSaved * 12)} / tahun
              </p>
            </div>

            <div className="p-4 bg-blue-50 rounded-xl border border-blue-200">
              <span className="text-xs uppercase font-bold text-blue-700 tracking-wider block">
                Ekstra Akumulasi ({projectionYears} Tahun)
              </span>
              <p className="text-xl font-black text-blue-700 font-mono tabular-nums mt-1">
                +{formatterIDR.format(finalProjectedExtra)}
              </p>
              <p className="text-xs text-blue-700 mt-0.5">
                Pertumbuhan compounding {investmentReturnRate}% p.a.
              </p>
            </div>
          </div>

          {/* Projection line chart */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <TrendingUp className="w-4 h-4 text-emerald-700" />
                <span>Proyeksi Pertumbuhan Saldo ({projectionYears} Tahun)</span>
              </h4>
              <span className="text-xs bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-md font-bold">
                +{reductionPct}% Efisiensi
              </span>
            </div>

            <div className="h-60 w-full mt-2">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={projectionChartData} margin={{ top: 10, right: 10, left: 10, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                  <XAxis dataKey="label" tick={{ fontSize: 10 }} />
                  <YAxis
                    tickFormatter={(v) => `${(v / 1000000).toFixed(0)}Jt`}
                    tick={{ fontSize: 10 }}
                  />
                  <Tooltip
                    formatter={(value, name) => [
                      formatterIDR.format(Number(value) || 0),
                      name === 'whatIf' ? `Dengan Simulasi (${reductionPct}% Hemat)` : 'Tanpa Simulasi (Status Quo)',
                    ]}
                  />
                  <Legend
                    formatter={(value) => (value === 'whatIf' ? `Dengan Simulasi Hemat ${reductionPct}%` : 'Tanpa Simulasi')}
                  />
                  <Line
                    type="monotone"
                    dataKey="baseline"
                    name="baseline"
                    stroke="#94a3b8"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="whatIf"
                    name="whatIf"
                    stroke="#10b981"
                    strokeWidth={3}
                    dot={{ r: 4 }}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Financial insight note */}
          <div className="bg-amber-50/80 p-4 rounded-xl border border-amber-200 flex items-start gap-3">
            <PiggyBank className="w-5 h-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="text-xs text-amber-900 space-y-1">
              <p className="font-bold">Rekomendasi Strategi Tabungan:</p>
              <p>
                Dengan menghemat <strong>{reductionPct}%</strong> pada {selectedCategories.size} kategori pilihan Anda, Anda bisa mengalokasikan <strong>{formatterIDR.format(monthlyAmountSaved)}</strong> setiap bulan langsung ke portofolio investasi atau Dana Darurat. Dalam <strong>{projectionYears} tahun</strong>, keputusan kecil ini menghasilkan nilai tambah bersih sebesar <strong>{formatterIDR.format(finalProjectedExtra)}</strong>.
              </p>
            </div>
          </div>

        </div>
      </div>
    </div>
  );
};
