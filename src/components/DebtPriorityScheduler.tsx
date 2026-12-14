import React, { useState, useMemo } from 'react';
import { Debt } from '../types';
import { FormattedNumberInput } from './FormattedNumberInput';
import { Flame, Snowflake, Target, ShieldAlert, CheckCircle2, TrendingDown, Calendar, ArrowRight, DollarSign, Award, Clock, AlertTriangle, RefreshCw } from 'lucide-react';

interface DebtPrioritySchedulerProps {
  debts: Debt[];
}

interface DebtScheduleItem {
  id: string;
  name: string;
  balance: number;
  interestRate: number; // APR %
  minPayment: number;
  purpose?: string;
  rank: number;
  payoffMonths: number;
  payoffDate: string;
  totalInterestPaid: number;
  recommendedMonthlyPayment: number;
  strategyReason: string;
}

export const DebtPriorityScheduler: React.FC<DebtPrioritySchedulerProps> = ({ debts }) => {
  const [extraPayment, setExtraPayment] = useState<number>(500000); // Default 500k extra monthly snowball/avalanche buffer
  const [activeStrategy, setActiveStrategy] = useState<'avalanche' | 'snowball'>('avalanche');
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [scanCompleted, setScanCompleted] = useState<boolean>(true);

  const formatterIDR = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  });

  const activeDebts = useMemo(() => debts.filter((d) => d.balance > 0), [debts]);

  // Compute simulation for both Avalanche (highest APR first) and Snowball (lowest balance first)
  const computeSchedule = (strategy: 'avalanche' | 'snowball') => {
    if (activeDebts.length === 0) {
      return {
        scheduleList: [],
        totalMonths: 0,
        totalInterestPaid: 0,
        totalPaid: 0,
      };
    }

    // Sort debts based on strategy
    const sortedDebts = [...activeDebts].map((d) => ({
      ...d,
      currentBalance: d.balance,
      rate: (d.interestRate || 0) / 100 / 12, // monthly rate
      minPay: d.minPayment || (d as any).minimumPayment || Math.max(100000, d.balance * 0.03),
    }));

    if (strategy === 'avalanche') {
      // Highest interest rate APR first
      sortedDebts.sort((a, b) => (b.interestRate || 0) - (a.interestRate || 0));
    } else {
      // Smallest balance first
      sortedDebts.sort((a, b) => a.balance - b.balance);
    }

    // Month-by-month step simulator
    let month = 0;
    let totalInterestAccumulated = 0;
    let totalPaidAccumulated = 0;

    const debtStats: Record<string, { payoffMonth: number; totalInterest: number }> = {};
    sortedDebts.forEach((d) => {
      debtStats[d.id] = { payoffMonth: 0, totalInterest: 0 };
    });

    const activeList = sortedDebts.map((d) => ({ ...d }));

    const totalMonthlyBudget =
      sortedDebts.reduce((s, d) => s + Math.max(0, d.minPay), 0) + Math.max(0, extraPayment);

    while (activeList.some((d) => d.currentBalance > 0) && month < 360) {
      month++;

      // 1. Calculate interest for active debts
      activeList.forEach((d) => {
        if (d.currentBalance > 0) {
          const monthlyInterest = d.currentBalance * d.rate;
          d.currentBalance += monthlyInterest;
          debtStats[d.id].totalInterest += monthlyInterest;
          totalInterestAccumulated += monthlyInterest;
        }
      });

      // 2. Pay minimums & track actual minimums paid (so paid-off minimums roll over)
      let paidMinimums = 0;
      activeList.forEach((d) => {
        if (d.currentBalance > 0) {
          const payAmt = Math.min(d.currentBalance, Math.max(0, d.minPay));
          d.currentBalance -= payAmt;
          totalPaidAccumulated += payAmt;
          paidMinimums += payAmt;

          if (d.currentBalance <= 0) {
            d.currentBalance = 0;
            if (debtStats[d.id].payoffMonth === 0) {
              debtStats[d.id].payoffMonth = month;
            }
          }
        }
      });

      // 3. Rollover freed minimums + extraPayment, cascading across active priority debts
      let extraCash = Math.max(0, totalMonthlyBudget - paidMinimums);
      for (const targetDebt of activeList) {
        if (targetDebt.currentBalance > 0 && extraCash > 0) {
          const payAmt = Math.min(targetDebt.currentBalance, extraCash);
          targetDebt.currentBalance -= payAmt;
          totalPaidAccumulated += payAmt;
          extraCash -= payAmt;

          if (targetDebt.currentBalance <= 0) {
            targetDebt.currentBalance = 0;
            if (debtStats[targetDebt.id].payoffMonth === 0) {
              debtStats[targetDebt.id].payoffMonth = month;
            }
          }
        }
      }
    }

    // Build formatted output list
    const now = new Date();

    const scheduleList: DebtScheduleItem[] = sortedDebts.map((d, index) => {
      const stats = debtStats[d.id];
      const payoffMonths = stats.payoffMonth || month;

      const payoffDate = new Date(now.getFullYear(), now.getMonth() + payoffMonths, 1);
      const payoffDateStr = payoffDate.toLocaleDateString('id-ID', {
        month: 'short',
        year: 'numeric',
      });

      const isFirst = index === 0;
      const recMonthly = isFirst ? d.minPay + extraPayment : d.minPay;

      let reason = '';
      if (strategy === 'avalanche') {
        reason = isFirst
          ? `Suku bunga tertinggi (${d.interestRate}% APR). Alokasikan cicilan utama + ekstra ${formatterIDR.format(extraPayment)}/bln untuk menekan beban bunga.`
          : `Bayar cicilan minimum (${formatterIDR.format(d.minPay)}) sampai utang prioritas sebelumnya lunas.`;
      } else {
        reason = isFirst
          ? `Saldo terkecil (${formatterIDR.format(d.balance)}). Fokus lunasi pertama untuk kemenangan finansial cepat.`
          : `Bayar cicilan minimum (${formatterIDR.format(d.minPay)}) sampai utang prioritas sebelumnya lunas.`;
      }

      return {
        id: d.id,
        name: d.name,
        balance: d.balance,
        interestRate: d.interestRate || 0,
        minPayment: d.minPay,
        purpose: d.purpose,
        rank: index + 1,
        payoffMonths,
        payoffDate: payoffDateStr,
        totalInterestPaid: Math.round(stats.totalInterest),
        recommendedMonthlyPayment: recMonthly,
        strategyReason: reason,
      };
    });

    return {
      scheduleList,
      totalMonths: month,
      totalInterestPaid: Math.round(totalInterestAccumulated),
      totalPaid: Math.round(totalPaidAccumulated),
    };
  };

  const avalancheRes = useMemo(() => computeSchedule('avalanche'), [activeDebts, extraPayment]);
  const snowballRes = useMemo(() => computeSchedule('snowball'), [activeDebts, extraPayment]);

  const currentRes = activeStrategy === 'avalanche' ? avalancheRes : snowballRes;

  const interestSavedByAvalanche = Math.max(0, snowballRes.totalInterestPaid - avalancheRes.totalInterestPaid);

  const handleScanDebts = () => {
    setIsScanning(true);
    setTimeout(() => {
      setIsScanning(false);
      setScanCompleted(true);
    }, 600);
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-5">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-slate-900 text-white rounded-xl">
            <Flame className="w-6 h-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
              Pemindaian Utang & Penjadwalan Prioritas Pembayaran Bunga Minimal
              <span className="text-xs font-semibold bg-amber-50 text-amber-700 border border-amber-200 px-2.5 py-0.5 rounded-md uppercase tracking-wider">
                Interest Optimizer
              </span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Pemindai otomatis yang menyusun jadwal pelunasan utang prioritas untuk menekan total beban bunga.
            </p>
          </div>
        </div>

        {/* Scan action button */}
        <button
          onClick={handleScanDebts}
          disabled={isScanning || activeDebts.length === 0}
          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg transition flex items-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
        >
          <RefreshCw className={`w-4 h-4 ${isScanning ? 'animate-spin' : ''}`} />
          <span>{isScanning ? 'Pindai Portofolio Utang...' : 'Pindai Utang & Optimasi Sekarang'}</span>
        </button>
      </div>

      {activeDebts.length === 0 ? (
        <div className="p-8 text-center space-y-3 bg-emerald-50/50 rounded-xl border border-emerald-200">
          <CheckCircle2 className="w-10 h-10 text-emerald-700 mx-auto" />
          <h4 className="text-sm font-bold text-emerald-900">
            Selamat! Tidak Ada Entri Utang Aktif
          </h4>
          <p className="text-xs text-emerald-700 max-w-md mx-auto">
            Portofolio Anda saat ini bebas dari kewajiban pinjaman. Pertahankan disiplin keuangan Anda dan tingkatkan alokasi ke portofolio investasi & dana darurat.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Simulation input and strategy toggle toolbar */}
          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 flex flex-col md:flex-row md:items-center justify-between gap-4">
            {/* Extra payment input */}
            <div className="flex items-center gap-3">
              <div className="p-2 bg-blue-100 text-blue-700 rounded-lg">
                <DollarSign className="w-5 h-5" />
              </div>
              <div>
                <label className="text-xs font-bold uppercase text-slate-600 block">
                  Uang Ekstra Pelunasan per Bulan (Buffer Cash)
                </label>
                <div className="w-48 mt-0.5">
                  <FormattedNumberInput
                    value={extraPayment}
                    onChange={(val) => setExtraPayment(typeof val === 'number' ? val : parseFloat(val) || 0)}
                    placeholder="Contoh: 500000"
                    className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            </div>

            {/* Strategy buttons */}
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-600">Strategi Prioritas:</span>
              <button
                onClick={() => setActiveStrategy('avalanche')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeStrategy === 'avalanche'
                    ? 'bg-slate-900 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Flame className="w-4 h-4 text-amber-500" />
                <span>Avalanche (Bunga APR)</span>
              </button>

              <button
                onClick={() => setActiveStrategy('snowball')}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                  activeStrategy === 'snowball'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <Snowflake className="w-4 h-4" />
                <span>Snowball (Saldo Terkecil)</span>
              </button>
            </div>
          </div>

          {/* Key summary stats */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-1">
              <span className="text-xs font-bold uppercase text-slate-600 block">
                Total Estimasi Waktu Bebas Utang
              </span>
              <p className="text-base font-extrabold text-slate-900 font-mono tabular-nums">
                {Math.floor(currentRes.totalMonths / 12) > 0
                  ? `${Math.floor(currentRes.totalMonths / 12)} Thn `
                  : ''}
                {currentRes.totalMonths % 12} Bulan ({currentRes.totalMonths} Bulan Total)
              </p>
            </div>

            <div className="p-4 bg-rose-50/70 rounded-xl border border-rose-200 space-y-1">
              <span className="text-xs font-bold uppercase text-rose-700 block">
                Total Beban Bunga Dibayar
              </span>
              <p className="text-base font-extrabold text-rose-800 font-mono tabular-nums">
                {formatterIDR.format(currentRes.totalInterestPaid)}
              </p>
            </div>

            <div className="p-4 bg-emerald-50/70 rounded-xl border border-emerald-200 space-y-1 flex items-center justify-between">
              <div>
                <span className="text-xs font-bold uppercase text-emerald-700 block">
                  Potensi Penghematan Bunga
                </span>
                <p className="text-base font-extrabold text-emerald-800 font-mono tabular-nums">
                  {interestSavedByAvalanche > 0 ? formatterIDR.format(interestSavedByAvalanche) : 'Sudah Maksimal Optimal'}
                </p>
              </div>
              <Award className="w-8 h-8 text-emerald-700 shrink-0" />
            </div>
          </div>

          {/* Priority payment schedule table */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
              <Target className="w-4 h-4 text-blue-600" />
              <span>Jadwal Rekomendasi Alokasi Pembayaran Prioritas ({activeStrategy === 'avalanche' ? 'Avalanche Method' : 'Snowball Method'}):</span>
            </h4>

            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-100 border-b border-slate-200 text-xs font-bold text-slate-600 uppercase">
                  <tr>
                    <th className="p-3 text-center">Urutan Prioritas</th>
                    <th className="p-3">Nama Akun Utang</th>
                    <th className="p-3">Saldo Utang</th>
                    <th className="p-3">Bunga APR</th>
                    <th className="p-3 font-semibold text-blue-700">Rekomendasi Bayar / Bln</th>
                    <th className="p-3">Target Bebas Utang</th>
                    <th className="p-3 text-right">Est. Beban Bunga</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium">
                  {currentRes.scheduleList.map((item) => (
                    <tr
                      key={item.id}
                      className={`hover:bg-slate-50/80 transition ${
                        item.rank === 1 ? 'bg-amber-50/40' : ''
                      }`}
                    >
                      <td className="p-3 text-center">
                        <span
                          className={`px-2.5 py-0.5 rounded-md font-bold text-xs ${
                            item.rank === 1
                              ? 'bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          #PRIORITAS {item.rank}
                        </span>
                      </td>

                      <td className="p-3 font-bold text-slate-900">
                        {item.name}
                        {item.rank === 1 && (
                          <span className="block text-xs font-semibold text-amber-700">
                            Target Fokus Utama
                          </span>
                        )}
                      </td>

                      <td className="p-3 font-mono tabular-nums font-bold text-slate-800">
                        {formatterIDR.format(item.balance)}
                      </td>

                      <td className="p-3 font-mono tabular-nums font-bold text-amber-700">
                        {item.interestRate}% APR
                      </td>

                      <td className="p-3 font-mono tabular-nums font-extrabold text-blue-700 bg-blue-50/60">
                        {formatterIDR.format(item.recommendedMonthlyPayment)}
                      </td>

                      <td className="p-3 font-mono tabular-nums font-bold text-slate-700">
                        {item.payoffDate} ({item.payoffMonths} Bln)
                      </td>

                      <td className="p-3 font-mono tabular-nums font-bold text-right text-rose-700">
                        {formatterIDR.format(item.totalInterestPaid)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Strategy recommendation summary box */}
            <div className="p-4 bg-blue-50/60 rounded-xl border border-blue-200 space-y-2 text-xs">
              <div className="flex items-center gap-2 text-blue-900 font-bold uppercase">
                <Target className="w-4 h-4 text-blue-700" />
                <span>Rekomendasi Penjadwalan Prioritas:</span>
              </div>
              <p className="text-blue-900 leading-relaxed">
                Prioritaskan melunasi <strong>{currentRes.scheduleList[0]?.name}</strong> dengan mengalokasikan seluruh uang ekstra sebesar <strong>{formatterIDR.format(extraPayment)}</strong> per bulan. Untuk utang lainnya, bayar cukup cicilan minimum agar reputasi kredit terjaga tanpa tertekan denda.
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
