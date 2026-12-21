import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ArrowRightLeft,
  CalendarClock,
  CheckCircle2,
  Flame,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Wallet,
} from 'lucide-react';
import { CategoryBudget, Transaction } from '../../types';
import {
  buildEnvelopeRebalanceProposals,
  computeMonthlyBudgetPacing,
  EnvelopeTransferInput,
  evaluatePaydayCashSufficiency,
} from '../../utils/budgetBurnRateEngine';
import { formatterIDR } from '../../utils/formatters';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';

interface BudgetBurnRatePanelProps {
  budgets: CategoryBudget[];
  transactions: Transaction[];
  selectedMonth: string;
  totalLiquidCash: number;
  upcomingBillsTotal: number;
  upcomingBillsCount: number;
  onRebalanceEnvelope: (fromCategory: string, toCategory: string, amount: number) => void;
  onBatchRebalanceEnvelopes: (transfers: EnvelopeTransferInput[]) => void;
  onOpenQuickAddBills?: () => void;
}

interface UndoRebalanceRecord {
  label: string;
  reverseTransfers: EnvelopeTransferInput[];
}

export const BudgetBurnRatePanel: React.FC<BudgetBurnRatePanelProps> = ({
  budgets,
  transactions,
  selectedMonth,
  totalLiquidCash,
  upcomingBillsTotal,
  upcomingBillsCount,
  onRebalanceEnvelope,
  onBatchRebalanceEnvelopes,
  onOpenQuickAddBills,
}) => {
  const pacing = useMemo(
    () => computeMonthlyBudgetPacing(budgets, transactions, selectedMonth),
    [budgets, transactions, selectedMonth]
  );

  const proposals = useMemo(
    () => buildEnvelopeRebalanceProposals(pacing.envelopes),
    [pacing.envelopes]
  );

  const cashSufficiency = useMemo(
    () =>
      evaluatePaydayCashSufficiency(
        totalLiquidCash,
        Math.max(0, pacing.totalRemaining),
        upcomingBillsTotal
      ),
    [totalLiquidCash, pacing.totalRemaining, upcomingBillsTotal]
  );

  const expenseEnvelopes = pacing.envelopes;

  const [showManualTransfer, setShowManualTransfer] = useState(false);
  const [fromCategory, setFromCategory] = useState<string>('');
  const [toCategory, setToCategory] = useState<string>('');
  const [transferAmount, setTransferAmount] = useState<number>(0);
  const [manualError, setManualError] = useState<string>('');
  const [lastUndo, setLastUndo] = useState<UndoRebalanceRecord | null>(null);

  const donorCandidates = useMemo(
    () =>
      [...expenseEnvelopes]
        .filter((e) => e.limit > 0)
        .sort((a, b) => b.rebalanceableSurplus - a.rebalanceableSurplus || b.remaining - a.remaining),
    [expenseEnvelopes]
  );

  const effectiveFromCategory = useMemo(() => {
    if (fromCategory && donorCandidates.some((e) => e.category === fromCategory)) {
      return fromCategory;
    }
    return donorCandidates[0]?.category || '';
  }, [fromCategory, donorCandidates]);

  const effectiveToCategory = useMemo(() => {
    if (
      toCategory &&
      toCategory !== effectiveFromCategory &&
      expenseEnvelopes.some((e) => e.category === toCategory)
    ) {
      return toCategory;
    }
    const needy = expenseEnvelopes.find(
      (e) =>
        e.category !== effectiveFromCategory &&
        (e.pacingStatus === 'overbudget' || e.pacingStatus === 'overpace')
    );
    if (needy) return needy.category;
    return (
      expenseEnvelopes.find((e) => e.category !== effectiveFromCategory)?.category || ''
    );
  }, [toCategory, effectiveFromCategory, expenseEnvelopes]);

  const selectedFromEnv = useMemo(
    () => expenseEnvelopes.find((e) => e.category === effectiveFromCategory) || null,
    [expenseEnvelopes, effectiveFromCategory]
  );
  const selectedToEnv = useMemo(
    () => expenseEnvelopes.find((e) => e.category === effectiveToCategory) || null,
    [expenseEnvelopes, effectiveToCategory]
  );

  const statusMeta = useMemo(() => {
    switch (pacing.pacingStatus) {
      case 'overbudget':
        return {
          label: 'Melebihi Anggaran',
          badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
          barClass: 'bg-rose-600',
          headlineClass: 'text-rose-700',
        };
      case 'overpace':
        return {
          label: 'Laju Terlalu Cepat',
          badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
          barClass: 'bg-rose-600',
          headlineClass: 'text-rose-700',
        };
      case 'caution':
        return {
          label: 'Perlu Rem Pengeluaran',
          badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
          barClass: 'bg-amber-500',
          headlineClass: 'text-amber-700',
        };
      case 'unset':
        return {
          label: 'Limit Belum Diatur',
          badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
          barClass: 'bg-slate-400',
          headlineClass: 'text-slate-700',
        };
      default:
        return {
          label: 'Tepat Jalur & Aman',
          badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
          barClass: 'bg-emerald-600',
          headlineClass: 'text-emerald-700',
        };
    }
  }, [pacing.pacingStatus]);

  const handleApplyProposal = (
    fromCat: string,
    toCat: string,
    amount: number
  ) => {
    onRebalanceEnvelope(fromCat, toCat, amount);
    setLastUndo({
      label: `Geser ${formatterIDR.format(amount)} dari ${fromCat} ke ${toCat}`,
      reverseTransfers: [{ fromCategory: toCat, toCategory: fromCat, amount }],
    });
  };

  const handleApplyAllProposals = () => {
    if (proposals.length === 0) return;
    const transfers: EnvelopeTransferInput[] = proposals.map((p) => ({
      fromCategory: p.fromCategory,
      toCategory: p.toCategory,
      amount: p.amount,
    }));
    onBatchRebalanceEnvelopes(transfers);
    const totalMoved = proposals.reduce((sum, p) => sum + p.amount, 0);
    setLastUndo({
      label: `${proposals.length} geser amplop (total ${formatterIDR.format(totalMoved)})`,
      reverseTransfers: [...transfers]
        .reverse()
        .map((t) => ({
          fromCategory: t.toCategory,
          toCategory: t.fromCategory,
          amount: t.amount,
        })),
    });
  };

  const handleUndoLastRebalance = () => {
    if (!lastUndo) return;
    onBatchRebalanceEnvelopes(lastUndo.reverseTransfers);
    setLastUndo(null);
  };

  const handleManualTransferSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setManualError('');
    if (!selectedFromEnv || !selectedToEnv) {
      setManualError('Pilih amplop sumber dan tujuan terlebih dahulu.');
      return;
    }
    if (selectedFromEnv.category === selectedToEnv.category) {
      setManualError('Amplop sumber dan tujuan harus berbeda.');
      return;
    }
    if (transferAmount <= 0) {
      setManualError('Masukkan nominal perpindahan lebih dari Rp 0.');
      return;
    }
    if (transferAmount > selectedFromEnv.limit) {
      setManualError(
        `Nominal melebihi limit ${selectedFromEnv.category} (${formatterIDR.format(selectedFromEnv.limit)}).`
      );
      return;
    }

    handleApplyProposal(selectedFromEnv.category, selectedToEnv.category, transferAmount);
    setTransferAmount(0);
    setManualError('');
  };

  const openManualRebalanceForTarget = (targetCategory: string, suggestedAmount?: number) => {
    setToCategory(targetCategory);
    const bestDonor = donorCandidates.find((d) => d.category !== targetCategory);
    if (bestDonor) {
      setFromCategory(bestDonor.category);
      const safeAmt =
        suggestedAmount && suggestedAmount > 0
          ? Math.min(suggestedAmount, bestDonor.limit)
          : Math.min(bestDonor.rebalanceableSurplus || 100000, bestDonor.limit);
      setTransferAmount(Math.max(0, safeAmt));
    }
    setManualError('');
    setShowManualTransfer(true);
  };

  const sortedAttentionEnvelopes = useMemo(() => {
    const priority = { overbudget: 0, overpace: 1, on_track: 2, surplus: 3, unset: 4 };
    return [...expenseEnvelopes]
      .filter((e) => e.limit > 0)
      .sort((a, b) => {
        const diff = priority[a.pacingStatus] - priority[b.pacingStatus];
        if (diff !== 0) return diff;
        return b.spentPct - a.spentPct;
      })
      .slice(0, 6);
  }, [expenseEnvelopes]);

  const spentBarWidth = Math.min(100, Math.max(0, pacing.spentPct));
  const calendarMarkerLeft = Math.min(98, Math.max(2, pacing.monthProgressPct));

  return (
    <section
      aria-label="Pengukur Laju Anggaran Harian dan Rebalance Amplop"
      className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden"
    >
      {/* Header & Safe-to-Spend-Today Hero */}
      <div className="p-5 sm:p-6 border-b border-slate-200 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-md">
                <Flame className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Laju Anggaran Harian ({pacing.monthStr})</span>
              </span>
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-md border ${statusMeta.badgeClass}`}
              >
                {pacing.pacingStatus === 'on_track' ? (
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{statusMeta.label}</span>
              </span>
            </div>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
              Batas Belanja Aman Hari Ini &amp; Geser Amplop 1-Klik
            </h2>
            <p className="text-xs text-slate-600">
              {pacing.monthRelation === 'current'
                ? `Hari ke-${pacing.daysElapsed} dari ${pacing.daysInMonth} hari. Masih tersisa ${pacing.daysRemaining} hari termasuk hari ini untuk menjaga pengeluaran tetap di bawah batas.`
                : pacing.monthRelation === 'past'
                  ? `Periode ${pacing.monthStr} telah berakhir (${pacing.daysInMonth} hari). Evaluasi realisasi akhir bulan di bawah.`
                  : `Periode ${pacing.monthStr} belum dimulai (${pacing.daysInMonth} hari penuh tersedia).`}
            </p>
          </div>

          <div className="flex flex-col sm:items-end bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 shrink-0">
            <span className="text-xs font-semibold text-slate-600">
              Batas Aman Hari Ini
            </span>
            <div className={`text-2xl sm:text-3xl font-extrabold font-mono tabular-nums tracking-tight ${statusMeta.headlineClass}`}>
              {formatterIDR.format(Math.round(pacing.safeToSpendToday))}
              <span className="text-xs font-semibold text-slate-500 ml-1">/ hari</span>
            </div>
            <span className="text-xs text-slate-600 font-mono tabular-nums mt-0.5">
              {pacing.totalRemaining >= 0
                ? `Sisa ${formatterIDR.format(pacing.totalRemaining)} untuk ${pacing.daysRemaining} hari`
                : `Defisit ${formatterIDR.format(Math.abs(pacing.totalRemaining))}`}
            </span>
          </div>
        </div>

        {/* Dual-Track Burn-Rate Gauge with Calendar Marker */}
        <div className="space-y-2.5 bg-slate-50/80 border border-slate-200/80 rounded-xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800">
              Serapan Anggaran vs Progres Kalender Bulan Ini
            </span>
            <span className="font-mono tabular-nums font-semibold text-slate-700">
              Terpakai {Math.round(pacing.spentPct)}% · Kalender {Math.round(pacing.monthProgressPct)}%
            </span>
          </div>

          <div className="relative pt-5 pb-1">
            {/* Calendar Pace Marker */}
            <div
              className="absolute top-0 -translate-x-1/2 flex flex-col items-center pointer-events-none z-10"
              style={{ left: `${calendarMarkerLeft}%` }}
            >
              <span className="text-xs font-semibold text-slate-700 bg-white border border-slate-300 px-1.5 py-0.5 rounded shadow-xs whitespace-nowrap font-mono tabular-nums">
                Hari ke-{pacing.daysElapsed}
              </span>
              <span className="w-0.5 h-5 bg-slate-900" aria-hidden="true" />
            </div>

            <div
              role="progressbar"
              aria-label="Persentase serapan anggaran pengeluaran bulanan"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(spentBarWidth)}
              className="w-full h-3.5 bg-slate-200 rounded-full overflow-hidden"
            >
              <div
                className={`h-full rounded-full transition-all duration-300 ${statusMeta.barClass}`}
                style={{ width: `${spentBarWidth}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-slate-600 font-mono tabular-nums">
              Terpakai {formatterIDR.format(pacing.totalSpent)} dari {formatterIDR.format(pacing.totalBudgetLimit)}
            </span>
            <span
              className={`font-semibold font-mono tabular-nums ${
                pacing.paceVariance > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {pacing.paceVariance > 0
                ? `Lebih cepat ${formatterIDR.format(Math.round(pacing.paceVariance))} dari laju ideal`
                : `Lebih hemat ${formatterIDR.format(Math.round(Math.abs(pacing.paceVariance)))} dari laju ideal`}
            </span>
          </div>
        </div>

        {/* 4 Key Pacing & Payday Sufficiency Metrics */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
            <span className="text-xs font-medium text-slate-600 block">Rata-rata Harian</span>
            <div className="text-base font-bold text-slate-900 font-mono tabular-nums">
              {formatterIDR.format(Math.round(pacing.averageDailySpend))}
            </div>
            <span className="text-xs text-slate-500 block">
              Ideal: {formatterIDR.format(Math.round(pacing.daysInMonth > 0 ? pacing.totalBudgetLimit / pacing.daysInMonth : 0))}/hr
            </span>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
            <span className="text-xs font-medium text-slate-600 block">Proyeksi Akhir Bulan</span>
            <div
              className={`text-base font-bold font-mono tabular-nums ${
                pacing.projectedMonthEndDelta < 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {formatterIDR.format(Math.round(pacing.projectedMonthEndSpend))}
            </div>
            <span className="text-xs text-slate-600 font-mono tabular-nums block">
              {pacing.projectedMonthEndDelta < 0
                ? `Potensi over ${formatterIDR.format(Math.round(Math.abs(pacing.projectedMonthEndDelta)))}`
                : `Potensi sisa ${formatterIDR.format(Math.round(pacing.projectedMonthEndDelta))}`}
            </span>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-1">
            <span className="text-xs font-medium text-slate-600 block">Rasio Burn-Rate</span>
            <div
              className={`text-base font-bold font-mono tabular-nums ${
                pacing.burnRateRatio > 1.15
                  ? 'text-rose-700'
                  : pacing.burnRateRatio > 1.03
                    ? 'text-amber-700'
                    : 'text-emerald-700'
              }`}
            >
              {pacing.burnRateRatio.toFixed(2)}x
            </div>
            <span className="text-xs text-slate-500 block">
              {pacing.burnRateRatio <= 1
                ? 'Di bawah kecepatan target (1.00x)'
                : 'Lebih cepat dari target 1.00x'}
            </span>
          </div>

          <div
            className={`p-3.5 rounded-xl border space-y-1 ${
              cashSufficiency.status === 'shortfall'
                ? 'border-rose-200 bg-rose-50/50'
                : cashSufficiency.status === 'tight'
                  ? 'border-amber-200 bg-amber-50/50'
                  : 'border-emerald-200 bg-emerald-50/40'
            }`}
          >
            <div className="flex items-center justify-between gap-1">
              <span className="text-xs font-semibold text-slate-700 flex items-center gap-1">
                <Wallet className="h-3.5 w-3.5 text-slate-600 shrink-0" aria-hidden="true" />
                <span>Cek Kas vs Tagihan</span>
              </span>
              {onOpenQuickAddBills && upcomingBillsCount > 0 && (
                <button
                  type="button"
                  onClick={onOpenQuickAddBills}
                  className="text-xs font-semibold text-blue-700 hover:text-blue-900 underline cursor-pointer"
                >
                  {upcomingBillsCount} tagihan
                </button>
              )}
            </div>
            <div
              className={`text-base font-bold font-mono tabular-nums ${
                cashSufficiency.status === 'shortfall'
                  ? 'text-rose-700'
                  : cashSufficiency.status === 'tight'
                    ? 'text-amber-800'
                    : 'text-emerald-800'
              }`}
            >
              {cashSufficiency.cashBuffer >= 0
                ? `+${formatterIDR.format(Math.round(cashSufficiency.cashBuffer))}`
                : `-${formatterIDR.format(Math.round(Math.abs(cashSufficiency.cashBuffer)))}`}
            </div>
            <span className="text-xs text-slate-600 block">
              {cashSufficiency.status === 'shortfall'
                ? 'Kas likuid kurang untuk sisa pos + tagihan 30hr'
                : cashSufficiency.status === 'tight'
                  ? 'Kas cukup tipis setelah sisa anggaran + tagihan'
                  : 'Kas likuid cukup menutup sisa bulan & tagihan'}
            </span>
          </div>
        </div>
      </div>

      {/* 1-Click Zero-Sum Envelope Rebalance Section */}
      <div className="p-5 sm:p-6 bg-slate-50/60 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              <ArrowRightLeft className="h-4 w-4 text-blue-700 shrink-0" aria-hidden="true" />
              <span>Geser Amplop 1-Klik (Total Anggaran Tetap)</span>
            </h3>
            <p className="text-xs text-slate-600 mt-0.5">
              Pindahkan sisa dari kategori yang hemat ke kategori yang menipis agar total plafon bulanan tetap{' '}
              <strong className="font-mono tabular-nums text-slate-900">
                {formatterIDR.format(pacing.totalBudgetLimit)}
              </strong>
              .
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {proposals.length > 0 && (
              <button
                type="button"
                onClick={handleApplyAllProposals}
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>Terapkan Semua Saran ({proposals.length})</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowManualTransfer((prev) => !prev)}
              aria-expanded={showManualTransfer}
              className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-[38px] px-3.5 py-2 rounded-lg bg-white hover:bg-slate-100 text-slate-800 border border-slate-300 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{showManualTransfer ? 'Tutup Form Manual' : 'Geser Amplop Manual'}</span>
            </button>
          </div>
        </div>

        {/* Instant Undo Banner */}
        {lastUndo && (
          <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs">
            <span className="font-medium text-blue-900">
              Rebalance diterapkan: <strong>{lastUndo.label}</strong>
            </span>
            <button
              type="button"
              onClick={handleUndoLastRebalance}
              className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg bg-white hover:bg-blue-100 text-blue-800 border border-blue-300 font-semibold cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Batalkan</span>
            </button>
          </div>
        )}

        {/* Smart 1-Click Proposals */}
        {proposals.length > 0 ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {proposals.map((prop) => (
              <div
                key={prop.id}
                className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded border ${
                        prop.deficitType === 'overbudget'
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                      }`}
                    >
                      {prop.deficitType === 'overbudget' ? 'Tutup Overbudget' : 'Tahan Laju Cepat'}
                    </span>
                    <span className="text-sm font-extrabold font-mono tabular-nums text-blue-700">
                      {formatterIDR.format(prop.amount)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                    <span className="truncate bg-slate-100 px-2 py-1 rounded-md border border-slate-200">
                      {prop.fromCategory}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                    <span className="truncate bg-blue-50 text-blue-900 px-2 py-1 rounded-md border border-blue-200">
                      {prop.toCategory}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 text-xs font-mono tabular-nums text-slate-600 bg-slate-50 rounded-lg p-2 border border-slate-100">
                    <div>
                      <span className="block font-sans text-slate-500">Sumber baru:</span>
                      <span className="font-semibold text-slate-800">
                        {formatterIDR.format(prop.fromAfterLimit)}
                      </span>
                    </div>
                    <div>
                      <span className="block font-sans text-slate-500">Tujuan baru:</span>
                      <span className="font-semibold text-emerald-700">
                        {formatterIDR.format(prop.toAfterLimit)}
                      </span>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">{prop.reason}</p>
                </div>

                <button
                  type="button"
                  onClick={() =>
                    handleApplyProposal(prop.fromCategory, prop.toCategory, prop.amount)
                  }
                  className="w-full min-h-[44px] sm:min-h-[38px] px-3 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Geser {formatterIDR.format(prop.amount)} Sekarang</span>
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-white border border-slate-200 flex items-center gap-3 text-xs text-slate-700">
            <ShieldCheck className="h-5 w-5 text-emerald-600 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold text-slate-900">
                Tidak ada kategori yang mendesak untuk di-rebalance saat ini.
              </p>
              <p className="text-slate-600 mt-0.5">
                Anda tetap bisa memakai tombol <strong>Geser Amplop Manual</strong> kapan saja untuk memindahkan jatah antar kategori tanpa mengubah total anggaran.
              </p>
            </div>
          </div>
        )}

        {/* Manual Envelope Transfer Form */}
        {showManualTransfer && expenseEnvelopes.length >= 2 && (
          <form
            onSubmit={handleManualTransferSubmit}
            className="p-4 rounded-xl bg-white border border-blue-200 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="envelope-from"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Dari Amplop (Sumber)
                </label>
                <select
                  id="envelope-from"
                  value={effectiveFromCategory}
                  onChange={(e) => {
                    setFromCategory(e.target.value);
                    setManualError('');
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {donorCandidates.map((env) => (
                    <option key={env.category} value={env.category}>
                      {env.category} (Sisa {formatterIDR.format(Math.max(0, env.remaining))})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="envelope-to"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Ke Amplop (Tujuan)
                </label>
                <select
                  id="envelope-to"
                  value={effectiveToCategory}
                  onChange={(e) => {
                    setToCategory(e.target.value);
                    setManualError('');
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {expenseEnvelopes
                    .filter((env) => env.category !== effectiveFromCategory)
                    .map((env) => (
                      <option key={env.category} value={env.category}>
                        {env.category} (
                        {env.remaining < 0
                          ? `Over ${formatterIDR.format(Math.abs(env.remaining))}`
                          : `Sisa ${formatterIDR.format(env.remaining)}`}
                        )
                      </option>
                    ))}
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="envelope-amount"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Nominal Digeser (Rp)
                </label>
                <div className="relative">
                  <span className="absolute left-3 top-3 text-xs font-bold text-slate-500">
                    Rp
                  </span>
                  <FormattedNumberInput
                    id="envelope-amount"
                    value={transferAmount}
                    onChange={(_, numVal) => {
                      setTransferAmount(numVal);
                      setManualError('');
                    }}
                    className="w-full min-h-[44px] pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-mono tabular-nums font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            </div>

            {/* Quick Nominal Presets */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-slate-600">Pilih cepat:</span>
              {selectedToEnv && selectedToEnv.remaining < 0 && selectedFromEnv && (
                <button
                  type="button"
                  onClick={() =>
                    setTransferAmount(
                      Math.min(Math.abs(selectedToEnv.remaining), selectedFromEnv.limit)
                    )
                  }
                  className="min-h-[36px] px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-semibold cursor-pointer"
                >
                  Tutup Defisit ({formatterIDR.format(Math.abs(selectedToEnv.remaining))})
                </button>
              )}
              {[100000, 250000, 500000].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={!selectedFromEnv || selectedFromEnv.limit < preset}
                  onClick={() => setTransferAmount(preset)}
                  className="min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-mono tabular-nums font-semibold disabled:opacity-40 cursor-pointer"
                >
                  {formatterIDR.format(preset)}
                </button>
              ))}
              {selectedFromEnv && selectedFromEnv.rebalanceableSurplus >= 50000 && (
                <button
                  type="button"
                  onClick={() =>
                    setTransferAmount(Math.floor(selectedFromEnv.rebalanceableSurplus / 2 / 10000) * 10000)
                  }
                  className="min-h-[36px] px-2.5 py-1 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold cursor-pointer"
                >
                  50% Surplus Aman
                </button>
              )}
            </div>

            {/* Live Before/After Preview */}
            {selectedFromEnv && selectedToEnv && transferAmount > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs font-mono tabular-nums">
                <div>
                  <span className="font-sans font-semibold text-slate-700 block">
                    {selectedFromEnv.category}
                  </span>
                  <span className="text-slate-600">
                    {formatterIDR.format(selectedFromEnv.limit)} →{' '}
                    <strong className="text-slate-900">
                      {formatterIDR.format(Math.max(0, selectedFromEnv.limit - transferAmount))}
                    </strong>
                  </span>
                </div>
                <div>
                  <span className="font-sans font-semibold text-slate-700 block">
                    {selectedToEnv.category}
                  </span>
                  <span className="text-slate-600">
                    {formatterIDR.format(selectedToEnv.limit)} →{' '}
                    <strong className="text-emerald-700">
                      {formatterIDR.format(selectedToEnv.limit + transferAmount)}
                    </strong>
                  </span>
                </div>
              </div>
            )}

            {manualError && (
              <p className="text-xs font-semibold text-rose-700" role="alert">
                {manualError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowManualTransfer(false)}
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Pindahkan Amplop</span>
              </button>
            </div>
          </form>
        )}

        {/* Per-Category Daily Safe Allowance Quick Strip */}
        {sortedAttentionEnvelopes.length > 0 && (
          <div className="space-y-2.5 pt-2 border-t border-slate-200/80">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-800 flex items-center gap-1.5">
                <CalendarClock className="h-3.5 w-3.5 text-blue-700 shrink-0" aria-hidden="true" />
                <span>Jatah Harian per Kategori ({pacing.daysRemaining} Hari Tersisa)</span>
              </span>
              <span className="text-slate-500">Diurutkan dari yang paling ketat</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {sortedAttentionEnvelopes.map((env) => {
                const isTight =
                  env.pacingStatus === 'overbudget' || env.pacingStatus === 'overpace';
                return (
                  <div
                    key={env.category}
                    className={`p-3 rounded-xl border bg-white flex items-center justify-between gap-2 ${
                      env.pacingStatus === 'overbudget'
                        ? 'border-rose-200'
                        : env.pacingStatus === 'overpace'
                          ? 'border-amber-200'
                          : 'border-slate-200'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        {env.category}
                      </p>
                      <p
                        className={`text-xs font-mono tabular-nums font-semibold mt-0.5 ${
                          env.pacingStatus === 'overbudget'
                            ? 'text-rose-700'
                            : env.pacingStatus === 'overpace'
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {env.remaining <= 0
                          ? `Over ${formatterIDR.format(Math.abs(env.remaining))}`
                          : `${formatterIDR.format(Math.round(env.safeDailyAllowance))}/hr`}
                      </p>
                      <p className="text-xs text-slate-500 font-mono tabular-nums">
                        {Math.round(env.spentPct)}% · {env.burnRateRatio.toFixed(1)}x laju
                      </p>
                    </div>
                    {isTight && donorCandidates.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          openManualRebalanceForTarget(env.category, env.deficitNeeded)
                        }
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-800 border border-blue-200 text-xs font-semibold shrink-0 cursor-pointer"
                      >
                        Isi Ulang
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
