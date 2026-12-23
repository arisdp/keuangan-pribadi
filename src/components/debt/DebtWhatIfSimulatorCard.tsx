import React, { useMemo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Account, Debt } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import {
  BackupDetailsDrawer,
  FinancialSummaryModalButton,
  MiniSparklineStatsRow,
  SpringGlowCard,
} from '../ui/SpringGlowCard';
import { isCreditAccount } from '../../utils/accountingEngine';
import { Calculator, Calendar, TrendingUp } from 'lucide-react';

export interface DebtWhatIfSimulatorCardProps {
  allDebts: Debt[];
  accounts: Account[];
  strategy: 'snowball' | 'avalanche';
  selectedSimDebtId: string;
  onSelectSimDebtId: (id: string) => void;
  simExtraMonthly: number;
  onChangeSimExtraMonthly: (amount: number) => void;
  simLumpSum: number;
  onChangeSimLumpSum: (amount: number) => void;
  formatterIDR: Intl.NumberFormat;
}

export const DebtWhatIfSimulatorCard: React.FC<DebtWhatIfSimulatorCardProps> = ({
  allDebts,
  accounts,
  strategy,
  selectedSimDebtId,
  onSelectSimDebtId,
  simExtraMonthly,
  onChangeSimExtraMonthly,
  simLumpSum,
  onChangeSimLumpSum,
  formatterIDR,
}) => {
  const prefersReducedMotion = useReducedMotion();

  const simResult = useMemo(() => {
    const targetDebts =
      selectedSimDebtId === 'all'
        ? allDebts.filter((d) => d.balance > 0)
        : allDebts.filter((d) => d.id === selectedSimDebtId && d.balance > 0);

    if (targetDebts.length === 0) {
      return {
        totalBalance: 0,
        baseMonths: 0,
        accMonths: 0,
        monthsSaved: 0,
        baseTotalInterest: 0,
        accTotalInterest: 0,
        interestSaved: 0,
        basePayoffDateStr: '-',
        accPayoffDateStr: '-',
      };
    }

    const totalBalance = targetDebts.reduce((sum, d) => sum + d.balance, 0);

    const runPriorityRolloverSim = (extraMonthly: number, lumpSum: number) => {
      const state = [...targetDebts]
        .sort((a, b) =>
          strategy === 'snowball'
            ? a.balance - b.balance || b.interestRate - a.interestRate
            : b.interestRate - a.interestRate || a.balance - b.balance
        )
        .map((d) => {
          const monthlyRate = d.interestRate > 0 ? d.interestRate / 100 / 12 : 0;
          const minPay = Math.max(d.minPayment || 0, d.balance * monthlyRate + 10000);
          return {
            balance: d.balance,
            monthlyRate,
            minPay,
          };
        });

      let remainingLump = Math.max(0, lumpSum);
      for (const item of state) {
        if (remainingLump <= 0) break;
        const applied = Math.min(item.balance, remainingLump);
        item.balance -= applied;
        remainingLump -= applied;
      }

      const baseMonthlyBudget =
        state.reduce((s, item) => s + item.minPay, 0) + Math.max(0, extraMonthly);
      let months = 0;
      let totalInterest = 0;

      while (state.some((item) => item.balance > 0.01) && months < 480) {
        months += 1;
        let monthlyBudgetRemaining = baseMonthlyBudget;

        for (const item of state) {
          if (item.balance <= 0.01) continue;
          const interest = item.balance * item.monthlyRate;
          totalInterest += interest;
          const totalDue = item.balance + interest;
          const scheduledPay = Math.min(totalDue, item.minPay);
          item.balance = Math.max(0, totalDue - scheduledPay);
          monthlyBudgetRemaining = Math.max(0, monthlyBudgetRemaining - scheduledPay);
        }

        if (monthlyBudgetRemaining > 0.01) {
          for (const item of state) {
            if (item.balance <= 0.01 || monthlyBudgetRemaining <= 0.01) continue;
            const extraApplied = Math.min(item.balance, monthlyBudgetRemaining);
            item.balance = Math.max(0, item.balance - extraApplied);
            monthlyBudgetRemaining -= extraApplied;
          }
        }
      }

      return { months, totalInterest };
    };

    const baseSim = runPriorityRolloverSim(0, 0);
    const accSim = runPriorityRolloverSim(simExtraMonthly, simLumpSum);

    const maxBaseMonths = baseSim.months;
    const maxAccMonths = accSim.months;
    const baseTotalInterest = baseSim.totalInterest;
    const accTotalInterest = accSim.totalInterest;

    const monthsSaved = Math.max(0, maxBaseMonths - maxAccMonths);
    const interestSaved = Math.max(0, baseTotalInterest - accTotalInterest);

    const now = new Date();
    const basePayoffDate = new Date(now.getFullYear(), now.getMonth() + maxBaseMonths, 1);
    const accPayoffDate = new Date(now.getFullYear(), now.getMonth() + maxAccMonths, 1);

    const monthNames = [
      'Januari',
      'Februari',
      'Maret',
      'April',
      'Mei',
      'Juni',
      'Juli',
      'Agustus',
      'September',
      'Oktober',
      'November',
      'Desember',
    ];
    const basePayoffDateStr =
      maxBaseMonths > 0
        ? `${monthNames[basePayoffDate.getMonth()]} ${basePayoffDate.getFullYear()}`
        : 'Lunas';
    const accPayoffDateStr =
      maxAccMonths > 0
        ? `${monthNames[accPayoffDate.getMonth()]} ${accPayoffDate.getFullYear()}`
        : 'Lunas';

    return {
      totalBalance,
      baseMonths: maxBaseMonths,
      accMonths: maxAccMonths,
      monthsSaved,
      baseTotalInterest,
      accTotalInterest,
      interestSaved,
      basePayoffDateStr,
      accPayoffDateStr,
    };
  }, [allDebts, selectedSimDebtId, simExtraMonthly, simLumpSum, strategy]);

  const liquidCash = useMemo(
    () =>
      accounts
        .filter((a) => !isCreditAccount(a))
        .reduce((sum, a) => sum + Math.max(0, Number(a.currentBalance) || 0), 0),
    [accounts]
  );

  const activeDebtsSorted = useMemo(
    () => allDebts.filter((d) => d.balance > 0).sort((a, b) => b.balance - a.balance),
    [allDebts]
  );
  const totalActiveDebt = useMemo(
    () => activeDebtsSorted.reduce((sum, d) => sum + d.balance, 0),
    [activeDebtsSorted]
  );

  const sparklineItems = useMemo(() => {
    const balanceCurve = [0, 1, 2, 3, 4, 5].map((step) => {
      const progress = step / 5;
      const eased = Math.pow(progress, 1.15);
      return Math.max(0, Math.round(totalActiveDebt * (1 - eased)));
    });
    const savingsCurve = [0, 1, 2, 3, 4, 5].map((step) => {
      const progress = step / 5;
      return Math.round(simResult.interestSaved * Math.pow(progress, 0.85));
    });
    const startBuf = Math.max(0, liquidCash - simLumpSum);
    const bufferCurve = [0, 1, 2, 3, 4, 5].map((step) =>
      Math.max(0, Math.round(startBuf + step * Math.max(0, simExtraMonthly * 0.25)))
    );
    const interestSavePct =
      simResult.baseTotalInterest > 0
        ? Math.round((simResult.interestSaved / simResult.baseTotalInterest) * 100)
        : 0;
    const cashCoveragePct =
      totalActiveDebt > 0 ? Math.min(999, Math.round((liquidCash / totalActiveDebt) * 100)) : 100;

    return [
      {
        label: 'Tren Sisa Utang',
        value: formatterIDR.format(totalActiveDebt),
        deltaLabel: `${simResult.accMonths} bln`,
        tone: 'amber' as const,
        series: balanceCurve,
      },
      {
        label: 'Akumulasi Hemat Bunga',
        value: formatterIDR.format(simResult.interestSaved),
        deltaLabel: interestSavePct > 0 ? `-${interestSavePct}%` : '0%',
        tone: 'emerald' as const,
        series: savingsCurve,
      },
      {
        label: 'Cakupan Kas Likuid',
        value: formatterIDR.format(liquidCash),
        deltaLabel: `${cashCoveragePct}%`,
        tone: 'blue' as const,
        series: bufferCurve,
      },
    ];
  }, [
    totalActiveDebt,
    simResult.accMonths,
    simResult.interestSaved,
    simResult.baseTotalInterest,
    liquidCash,
    simLumpSum,
    simExtraMonthly,
    formatterIDR,
  ]);

  const monthsSaved = Math.max(0, simResult.baseMonths - simResult.accMonths);

  return (
    <SpringGlowCard
      accent="amber"
      className="text-white overflow-hidden"
      contentClassName="space-y-6"
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-amber-500/20 border border-amber-400/30 rounded-xl text-amber-400">
            <Calculator className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-bold tracking-tight text-white flex items-center gap-2 flex-wrap">
              Simulasi Percepatan Pelunasan Utang
              <span className="text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-400/30 px-2.5 py-0.5 rounded-md flex items-center gap-1">
                <TrendingUp className="h-3 w-3" /> Percepatan Lunas
              </span>
            </h3>
            <p className="text-xs text-slate-300 font-medium mt-0.5">
              Simulasikan dampak pembayaran ekstra atau setoran sekaligus terhadap durasi bebas
              utang (termasuk KPR aktif) dan penghematan biaya bunga.
            </p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 bg-slate-900/80 p-4 rounded-xl border border-slate-800">
        <div className="space-y-1.5">
          <label htmlFor="nw-debt-sim-target" className="text-xs font-bold text-slate-300 block">
            Pilih Utang Target
          </label>
          <select
            id="nw-debt-sim-target"
            value={selectedSimDebtId}
            onChange={(e) => onSelectSimDebtId(e.target.value)}
            className="w-full bg-slate-800 text-white text-xs font-semibold rounded-xl border border-slate-700 p-2.5 focus:outline-none focus:border-blue-500 cursor-pointer"
          >
            <option value="all">Semua Utang Aktif ({activeDebtsSorted.length} Utang)</option>
            {activeDebtsSorted.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({formatterIDR.format(d.balance)})
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="nw-debt-sim-extra-monthly"
            className="text-xs font-bold text-slate-300 block"
          >
            Tambahan Cicilan Bulanan
          </label>
          <FormattedNumberInput
            id="nw-debt-sim-extra-monthly"
            value={simExtraMonthly}
            onChange={(val) =>
              onChangeSimExtraMonthly(typeof val === 'number' ? val : parseFloat(val) || 0)
            }
            placeholder="0"
            className="w-full bg-slate-800 text-white text-xs font-semibold rounded-xl border border-slate-700 p-2.5 focus:outline-none focus:border-blue-500"
          />
          <div className="flex gap-1 pt-1 flex-wrap">
            {[100000, 250000, 500000, 1000000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => onChangeSimExtraMonthly(amt)}
                className={`text-xs font-bold px-2 py-0.5 rounded-lg border transition cursor-pointer ${
                  simExtraMonthly === amt
                    ? 'bg-amber-500 text-slate-950 border-amber-400 font-extrabold'
                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                }`}
              >
                +{amt >= 1000000 ? `${amt / 1000000}jt` : `${amt / 1000}rb`}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="nw-debt-sim-lumpsum" className="text-xs font-bold text-slate-300 block">
            Pembayaran Sekaligus (Bonus/THR)
          </label>
          <FormattedNumberInput
            id="nw-debt-sim-lumpsum"
            value={simLumpSum}
            onChange={(val) =>
              onChangeSimLumpSum(typeof val === 'number' ? val : parseFloat(val) || 0)
            }
            placeholder="0"
            className="w-full bg-slate-800 text-white text-xs font-semibold rounded-xl border border-slate-700 p-2.5 focus:outline-none focus:border-blue-500"
          />
          <div className="flex gap-1 pt-1 flex-wrap">
            {[0, 1000000, 2500000, 5000000].map((amt) => (
              <button
                key={amt}
                type="button"
                onClick={() => onChangeSimLumpSum(amt)}
                className={`text-xs font-bold px-2 py-0.5 rounded-lg border transition cursor-pointer ${
                  simLumpSum === amt
                    ? 'bg-amber-500 text-slate-950 border-amber-400 font-extrabold'
                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:text-white'
                }`}
              >
                {amt === 0 ? 'Rp 0' : `${amt >= 1000000 ? `${amt / 1000000}jt` : `${amt / 1000}rb`}`}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <motion.div
          whileHover={
            prefersReducedMotion
              ? undefined
              : {
                  y: -2,
                  borderColor: 'rgba(251, 191, 36, 0.32)',
                  boxShadow:
                    '0 14px 28px -12px rgba(2, 6, 23, 0.65), 0 0 0 1px rgba(251, 191, 36, 0.1)',
                }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : {
                  y: { type: 'spring', stiffness: 360, damping: 28, mass: 0.7 },
                  borderColor: { duration: 0.2, ease: 'easeOut' },
                  boxShadow: { duration: 0.25, ease: [0.22, 1, 0.36, 1] },
                }
          }
          className="p-4 bg-slate-900/80 border border-slate-800 rounded-xl space-y-2"
        >
          <span className="text-xs font-bold text-slate-400 block">Percepatan Durasi Lunas</span>
          <div className="flex items-baseline gap-2">
            <span className="text-2xl font-black text-amber-400">{simResult.accMonths} Bulan</span>
            <span className="text-xs text-slate-400 line-through">
              {simResult.baseMonths} Bulan (Standar)
            </span>
          </div>
          {simResult.monthsSaved > 0 && (
            <div className="inline-flex items-center gap-1 text-xs font-bold text-emerald-400 bg-emerald-500/20 border border-emerald-500/30 px-2 py-0.5 rounded-md">
              <TrendingUp className="h-3 w-3" /> Lunas {simResult.monthsSaved} Bulan Lebih Cepat
            </div>
          )}
        </motion.div>

        <motion.div
          whileHover={
            prefersReducedMotion
              ? undefined
              : {
                  y: -2,
                  borderColor: 'rgba(52, 211, 153, 0.32)',
                  boxShadow:
                    '0 14px 28px -12px rgba(2, 6, 23, 0.65), 0 0 0 1px rgba(52, 211, 153, 0.1)',
                }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : {
                  y: { type: 'spring', stiffness: 360, damping: 28, mass: 0.7 },
                  borderColor: { duration: 0.2, ease: 'easeOut' },
                  boxShadow: { duration: 0.25, ease: [0.22, 1, 0.36, 1] },
                }
          }
          className="p-4 bg-slate-900/80 border border-slate-800 rounded-xl space-y-2"
        >
          <span className="text-xs font-bold text-slate-400 block">Penghematan Biaya Bunga</span>
          <div className="text-2xl font-black text-emerald-400">
            {formatterIDR.format(simResult.interestSaved)}
          </div>
          <p className="text-xs text-slate-400">
            Total bunga skema baru: {formatterIDR.format(simResult.accTotalInterest)} (sebelumnya{' '}
            {formatterIDR.format(simResult.baseTotalInterest)})
          </p>
        </motion.div>

        <motion.div
          whileHover={
            prefersReducedMotion
              ? undefined
              : {
                  y: -2,
                  borderColor: 'rgba(96, 165, 250, 0.32)',
                  boxShadow:
                    '0 14px 28px -12px rgba(2, 6, 23, 0.65), 0 0 0 1px rgba(96, 165, 250, 0.1)',
                }
          }
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : {
                  y: { type: 'spring', stiffness: 360, damping: 28, mass: 0.7 },
                  borderColor: { duration: 0.2, ease: 'easeOut' },
                  boxShadow: { duration: 0.25, ease: [0.22, 1, 0.36, 1] },
                }
          }
          className="p-4 bg-slate-900/80 border border-slate-800 rounded-xl space-y-2"
        >
          <span className="text-xs font-bold text-slate-400 block">
            Estimasi Tanggal Bebas Utang
          </span>
          <div className="text-lg font-black text-white flex items-center gap-2">
            <Calendar className="h-5 w-5 text-blue-400 shrink-0" />
            <span>{simResult.accPayoffDateStr}</span>
          </div>
          <p className="text-xs text-slate-400">Versi standar: {simResult.basePayoffDateStr}</p>
        </motion.div>
      </div>

      <div className="bg-slate-900/90 p-4 rounded-xl border border-slate-800 space-y-3">
        <div className="flex items-center justify-between text-xs font-bold text-slate-300">
          <span>Visualisasi Perbandingan Durasi Pelunasan</span>
          <span className="text-amber-300">
            {simResult.monthsSaved > 0
              ? `Hemat ${simResult.monthsSaved} Bulan!`
              : 'Masukkan cicilan ekstra untuk simulasi'}
          </span>
        </div>

        <div className="space-y-2 text-xs">
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-slate-400 font-semibold">
              <span>Pembayaran Standar (Cicilan Minimum)</span>
              <span>{simResult.baseMonths} Bulan</span>
            </div>
            <div className="w-full bg-slate-800 h-3 rounded-full overflow-hidden">
              <div className="bg-slate-500 h-full rounded-full w-full" />
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-xs text-amber-300 font-bold">
              <span>Pembayaran Dipercepat (Simulasi)</span>
              <span>{simResult.accMonths} Bulan</span>
            </div>
            <div className="w-full bg-slate-800 h-3 rounded-full overflow-hidden">
              <div
                className="bg-emerald-500 h-full rounded-full transition-all duration-500"
                style={{
                  width: `${
                    simResult.baseMonths > 0
                      ? Math.max(5, Math.min(100, (simResult.accMonths / simResult.baseMonths) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        </div>

        <div className="p-3 bg-slate-800/80 rounded-lg border border-slate-700 text-xs text-slate-200 leading-relaxed flex items-start gap-2.5">
          <TrendingUp className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <strong>Rekomendasi Simulasi:</strong> Dengan menambah pembayaran ekstra sebesar{' '}
            <span className="font-extrabold text-white">
              {formatterIDR.format(simExtraMonthly)}
            </span>
            /bulan
            {simLumpSum > 0 && (
              <span>
                {' '}
                serta setoran awal{' '}
                <span className="font-extrabold text-white">
                  {formatterIDR.format(simLumpSum)}
                </span>
              </span>
            )}
            , Anda akan melunasi utang{' '}
            <span className="font-extrabold text-emerald-300">
              {simResult.monthsSaved} bulan lebih cepat
            </span>{' '}
            dan menghemat{' '}
            <span className="font-extrabold text-amber-300">
              {formatterIDR.format(simResult.interestSaved)}
            </span>{' '}
            uang Anda dari biaya bunga!
          </div>
        </div>
      </div>

      <MiniSparklineStatsRow items={sparklineItems} />

      <BackupDetailsDrawer
        accent="amber"
        title="Rincian Data Cadangan"
        summaryBadge={`${activeDebtsSorted.length} Utang Aktif`}
        metrics={[
          {
            label: 'Cadangan Kas Likuid',
            value: formatterIDR.format(liquidCash),
            hint: `${accounts.filter((a) => !isCreditAccount(a)).length} rekening non-kredit`,
          },
          {
            label: 'Sisa Cadangan Pasca Lump-Sum',
            value: formatterIDR.format(Math.max(0, liquidCash - simLumpSum)),
            hint:
              simLumpSum > 0
                ? `Setelah alokasi ${formatterIDR.format(simLumpSum)}`
                : 'Belum ada alokasi lump-sum',
          },
          {
            label: 'Total Saldo Utang Tercakup',
            value: formatterIDR.format(totalActiveDebt),
            hint: `${activeDebtsSorted.length} kewajiban · hemat ${formatterIDR.format(simResult.interestSaved)}`,
          },
        ]}
        footerNote="Pastikan sisa cadangan kas likuid tetap mencukupi kebutuhan dana darurat sebelum mengeksekusi pembayaran lump-sum."
      />

      <FinancialSummaryModalButton
        accent="amber"
        buttonLabel="Buka Ringkasan Data Finansial Utang"
        buttonBadge={`${activeDebtsSorted.length} Utang · Hemat ${monthsSaved} bln`}
        modalTitle="Ringkasan Finansial & Simulasi Pelunasan Utang"
        modalSubtitle="Perbandingan saldo kewajiban aktif, estimasi penghematan bunga, serta kecukupan kas likuid."
        highlights={[
          {
            label: 'Total Sisa Utang Aktif',
            value: formatterIDR.format(totalActiveDebt),
            note: `${activeDebtsSorted.length} fasilitas kewajiban berjalan`,
            tone: 'amber',
          },
          {
            label: 'Estimasi Penghematan Bunga',
            value: formatterIDR.format(simResult.interestSaved),
            note: `Dari total bunga dasar ${formatterIDR.format(simResult.baseTotalInterest)}`,
            tone: 'emerald',
          },
          {
            label: 'Estimasi Waktu Lunas',
            value: `${simResult.accMonths} bulan`,
            note:
              monthsSaved > 0
                ? `Lebih cepat ${monthsSaved} bulan dibanding jadwal standar (${simResult.baseMonths} bln)`
                : `Sesuai jadwal standar ${simResult.baseMonths} bulan`,
            tone: 'blue',
          },
          {
            label: 'Cadangan Kas Likuid',
            value: formatterIDR.format(liquidCash),
            note:
              simLumpSum > 0
                ? `Sisa pasca lump-sum: ${formatterIDR.format(Math.max(0, liquidCash - simLumpSum))}`
                : `Extra bulanan simulasi: ${formatterIDR.format(simExtraMonthly)}`,
            tone: liquidCash >= simLumpSum ? 'emerald' : 'rose',
          },
        ]}
        breakdownTitle="Daftar Utang Aktif Terbesar"
        breakdownRows={activeDebtsSorted.slice(0, 6).map((d) => ({
          label: d.name,
          value: formatterIDR.format(d.balance),
          meta: `Bunga ${Number(d.interestRate || 0).toFixed(1)}% p.a. · Cicilan min ${formatterIDR.format(Number(d.minPayment) || 0)}`,
        }))}
        footerNote="Simulasi bersifat indikatif berdasarkan saldo pokok, suku bunga, dan skenario ekstra pembayaran aktif."
      />
    </SpringGlowCard>
  );
};
