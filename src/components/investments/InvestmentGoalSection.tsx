import React, { useState, useEffect } from 'react';
import { InvestmentGoal, InvestmentAsset } from '../../types';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { formatterIDR } from '../../utils/formatters';
import { parseLocalDate, toLocalYYYYMMDD } from '../../utils/accountingEngine';
import { getInvestmentEffectiveMarketValue } from '../../utils/goldPricing';
import { showToast } from '../../utils/toast';
import { DEFAULT_MASTER_REFERENCE_CATALOG } from '../../utils/masterReferenceCatalog';
import {
  Target,
  Plus,
  Calendar,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Edit2,
  Trash2,
  X
} from 'lucide-react';

interface InvestmentGoalSectionProps {
  investments?: InvestmentAsset[];
  investmentGoals?: InvestmentGoal[];
  investmentCategories?: string[];
  onUpdateInvestmentGoals?: (goals: InvestmentGoal[]) => void;
}

export function getGoalDaysRemaining(targetDateStr: string): {
  days: number;
  status: 'completed' | 'urgent' | 'upcoming' | 'overdue';
  label: string;
} {
  if (!targetDateStr) return { days: 0, status: 'upcoming', label: 'Belum diatur' };
  const target = parseLocalDate(targetDateStr);
  if (!target) return { days: 0, status: 'upcoming', label: 'Tanggal tidak valid' };
  const now = new Date();
  target.setHours(0, 0, 0, 0);
  now.setHours(0, 0, 0, 0);

  const diffTime = target.getTime() - now.getTime();
  const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays < 0) {
    return { days: Math.abs(diffDays), status: 'overdue', label: `Terlewat ${Math.abs(diffDays)} hari` };
  } else if (diffDays === 0) {
    return { days: 0, status: 'urgent', label: 'Jatuh tempo hari ini!' };
  } else if (diffDays <= 30) {
    return { days: diffDays, status: 'urgent', label: `${diffDays} hari lagi` };
  } else {
    return { days: diffDays, status: 'upcoming', label: `${diffDays} hari lagi` };
  }
}

export function calculateInvestmentDuration(
  currentAmount: number,
  targetAmount: number,
  monthlyContribution: number,
  annualReturnRatePercent: number
): { months: number; years: number; remMonths: number; targetReachedDateStr: string } {
  const remainingNeeded = Math.max(0, targetAmount - currentAmount);
  if (remainingNeeded <= 0) {
    return { months: 0, years: 0, remMonths: 0, targetReachedDateStr: 'Terpenuhi Saat Ini' };
  }

  // Konversi bunga tahunan efektif ke laju bulanan geometris: (1 + r)^(1/12) - 1
  const annualDec = (annualReturnRatePercent || 0) / 100;
  const r = annualDec <= -1 ? -1 : Math.pow(1 + annualDec, 1 / 12) - 1;

  if ((monthlyContribution || 0) <= 0 && r <= 0) {
    return { months: 999, years: 99, remMonths: 11, targetReachedDateStr: 'Atur top-up rutin bulanan' };
  }

  let months = 0;
  if (Math.abs(r) < 1e-12) {
    months = Math.ceil(remainingNeeded / monthlyContribution);
  } else if ((monthlyContribution || 0) <= 0) {
    if (currentAmount <= 0 || r < 0) {
      return { months: 999, years: 99, remMonths: 11, targetReachedDateStr: 'Perlu saldo awal atau top-up' };
    }
    const ratio = targetAmount / currentAmount;
    months = Math.ceil(Math.log(ratio) / Math.log(1 + r));
  } else {
    const numerator = targetAmount * r + monthlyContribution;
    const denominator = currentAmount * r + monthlyContribution;
    // When r < 0 and PMT <= target * |r|, asymptotic ceiling PMT/|r| can never reach targetAmount
    if (r < 0 && (numerator <= 0 || denominator <= 0 || r <= -1)) {
      return {
        months: 999,
        years: 99,
        remMonths: 11,
        targetReachedDateStr: 'Target tak tercapai (imbal hasil negatif)',
      };
    }
    if (denominator <= 0 || numerator / denominator <= 0) {
      months = Math.ceil(remainingNeeded / monthlyContribution);
    } else {
      months = Math.ceil(Math.log(numerator / denominator) / Math.log(1 + r));
    }
  }

  if (isNaN(months) || !isFinite(months) || months < 0) {
    months = 999;
  }

  const years = Math.floor(months / 12);
  const remMonths = months % 12;

  const targetDate = new Date();
  targetDate.setMonth(targetDate.getMonth() + months);
  const targetReachedDateStr = targetDate.toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });

  return { months, years, remMonths, targetReachedDateStr };
}

export const DEFAULT_INVESTMENT_GOALS: InvestmentGoal[] = [
  {
    id: 'inv-goal-1',
    title: 'Beli Emas Antam 100 Gram',
    targetAmount: 140000000,
    currentAmount: 95000000,
    targetDate: '2026-12-31',
    category: 'Logam Mulia (Emas)',
    notes: 'Untuk akumulasi portofolio lindung nilai jangka panjang keluarga',
    monthlyContribution: 2500000,
    annualReturnRate: 8,
  },
  {
    id: 'inv-goal-2',
    title: 'Dana Pensiun Mandiri 2030',
    targetAmount: 500000000,
    currentAmount: 220000000,
    targetDate: '2030-08-17',
    category: 'Reksadana',
    notes: 'Target akumulasi Reksadana Saham & Obligasi untuk masa tua',
    monthlyContribution: 3500000,
    annualReturnRate: 11,
  },
  {
    id: 'inv-goal-3',
    title: 'DP Rumah & Properti Pertama',
    targetAmount: 150000000,
    currentAmount: 135000000,
    targetDate: '2026-10-15',
    category: 'Saham',
    notes: 'Alokasi keuntungan deviden saham & capital gain',
    monthlyContribution: 2000000,
    annualReturnRate: 10,
  },
];

export const InvestmentGoalSection: React.FC<InvestmentGoalSectionProps> = ({
  investments = [],
  investmentGoals,
  investmentCategories = DEFAULT_MASTER_REFERENCE_CATALOG.investmentCategories,
  onUpdateInvestmentGoals,
}) => {
  const [localGoals, setLocalGoals] = useState<InvestmentGoal[]>(() => investmentGoals ?? []);
  const goals = investmentGoals ?? localGoals;

  const setGoals = (updater: InvestmentGoal[] | ((prev: InvestmentGoal[]) => InvestmentGoal[])) => {
    const next = typeof updater === 'function' ? updater(goals) : updater;
    if (onUpdateInvestmentGoals) {
      onUpdateInvestmentGoals(next);
    } else {
      setLocalGoals(next);
    }
  };

  useEffect(() => {
    const handleDataReset = () => {
      if (onUpdateInvestmentGoals) {
        onUpdateInvestmentGoals([]);
      } else {
        setLocalGoals([]);
      }
    };
    window.addEventListener('nusantara:data-reset', handleDataReset);
    return () => window.removeEventListener('nusantara:data-reset', handleDataReset);
  }, [onUpdateInvestmentGoals]);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [editingGoal, setEditingGoal] = useState<InvestmentGoal | null>(null);

  // Form States
  const [formTitle, setFormTitle] = useState<string>('');
  const [formTargetAmount, setFormTargetAmount] = useState<number>(0);
  const [formCurrentAmount, setFormCurrentAmount] = useState<number>(0);
  const [formTargetDate, setFormTargetDate] = useState<string>('');
  const [formCategory, setFormCategory] = useState<string>('Logam Mulia (Emas)');
  const [formLinkedAssetId, setFormLinkedAssetId] = useState<string>('');
  const [formNotes, setFormNotes] = useState<string>('');
  const [formMonthlyContribution, setFormMonthlyContribution] = useState<number>(1000000);
  const [formAnnualReturnRate, setFormAnnualReturnRate] = useState<number>(10);

  // Top Up Contribution Modal State
  const [topUpGoal, setTopUpGoal] = useState<InvestmentGoal | null>(null);
  const [topUpAmount, setTopUpAmount] = useState<number>(0);
  const [deleteConfirmGoalId, setDeleteConfirmGoalId] = useState<string | null>(null);

  const handleOpenAddModal = () => {
    setEditingGoal(null);
    setFormTitle('');
    setFormTargetAmount(10000000);
    setFormCurrentAmount(0);
    const futureDate = new Date();
    futureDate.setFullYear(futureDate.getFullYear() + 1);
    setFormTargetDate(toLocalYYYYMMDD(futureDate));
    setFormCategory('Logam Mulia (Emas)');
    setFormLinkedAssetId('');
    setFormNotes('');
    setFormMonthlyContribution(1000000);
    setFormAnnualReturnRate(10);
    setIsModalOpen(true);
  };

  const handleOpenEditModal = (goal: InvestmentGoal) => {
    setEditingGoal(goal);
    setFormTitle(goal.title);
    setFormTargetAmount(goal.targetAmount);
    setFormCurrentAmount(goal.currentAmount);
    setFormTargetDate(goal.targetDate);
    setFormCategory(goal.category || 'Logam Mulia (Emas)');
    setFormLinkedAssetId(goal.linkedAssetId || '');
    setFormNotes(goal.notes || '');
    setFormMonthlyContribution(goal.monthlyContribution ?? 1000000);
    setFormAnnualReturnRate(goal.annualReturnRate ?? 10);
    setIsModalOpen(true);
  };

  const handleSaveGoal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) return;

    let finalCurrentAmount = formCurrentAmount;
    // If linked to an asset, sync amount if chosen
    if (formLinkedAssetId) {
      const linkedAsset = investments.find((i) => i.id === formLinkedAssetId);
      if (linkedAsset) {
        finalCurrentAmount = getInvestmentEffectiveMarketValue(linkedAsset);
      }
    }

    if (editingGoal) {
      setGoals((prev) =>
        prev.map((g) =>
          g.id === editingGoal.id
            ? {
                ...g,
                title: formTitle,
                targetAmount: formTargetAmount,
                currentAmount: finalCurrentAmount,
                targetDate: formTargetDate,
                category: formCategory,
                linkedAssetId: formLinkedAssetId || undefined,
                notes: formNotes,
                monthlyContribution: formMonthlyContribution,
                annualReturnRate: formAnnualReturnRate,
              }
            : g
        )
      );
    } else {
      const newGoal: InvestmentGoal = {
        id: `inv-goal-${Date.now()}`,
        title: formTitle,
        targetAmount: formTargetAmount,
        currentAmount: finalCurrentAmount,
        targetDate: formTargetDate,
        category: formCategory,
        linkedAssetId: formLinkedAssetId || undefined,
        notes: formNotes,
        monthlyContribution: formMonthlyContribution,
        annualReturnRate: formAnnualReturnRate,
      };
      setGoals((prev) => [newGoal, ...prev]);
    }

    setIsModalOpen(false);
  };

  const handleDeleteGoal = (id: string) => {
    setDeleteConfirmGoalId(id);
  };

  const confirmDeleteGoal = () => {
    if (!deleteConfirmGoalId) return;
    setGoals((prev) => prev.filter((g) => g.id !== deleteConfirmGoalId));
    setDeleteConfirmGoalId(null);
    showToast({
      type: 'success',
      title: 'Target Investasi Dihapus',
      message: 'Target investasi berhasil dihapus dari daftar Anda.',
    });
  };

  const handleExecuteTopUp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!topUpGoal || topUpAmount <= 0) return;

    setGoals((prev) =>
      prev.map((g) =>
        g.id === topUpGoal.id
          ? { ...g, currentAmount: g.currentAmount + topUpAmount }
          : g
      )
    );

    setTopUpGoal(null);
    setTopUpAmount(0);
  };

  // Summary Metrics (resolve linkedAssetId valuation consistently with cards via buyback-aware market value)
  const resolveGoalCurrentAmount = (goal: InvestmentGoal) => {
    if (goal.linkedAssetId) {
      const linked = investments.find((i) => i.id === goal.linkedAssetId);
      if (linked) return getInvestmentEffectiveMarketValue(linked);
    }
    return goal.currentAmount;
  };

  const totalTargetValue = goals.reduce((sum, g) => sum + g.targetAmount, 0);
  const totalAccumulatedValue = goals.reduce((sum, g) => sum + resolveGoalCurrentAmount(g), 0);
  const overallCompletionPct =
    totalTargetValue > 0 ? Math.min(100, (totalAccumulatedValue / totalTargetValue) * 100) : 0;
  const completedGoalsCount = goals.filter(
    (g) => g.targetAmount > 0 && resolveGoalCurrentAmount(g) >= g.targetAmount
  ).length;

  return (
    <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs space-y-6">
      
      {/* Header and main summary */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-blue-600 text-white rounded-xl">
            <Target className="h-6 w-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight">
                Target & Goals Investasi Spesifik
              </h3>
              <span className="px-2.5 py-0.5 bg-blue-50 text-blue-700 border border-blue-200 font-semibold text-xs rounded-md uppercase">
                {goals.length} Target
              </span>
            </div>
            <p className="text-xs text-slate-600 font-medium">
              Pantau akumulasi portofolio, persentase ketercapaian, dan pengingat tanggal jatuh tempo.
            </p>
          </div>
        </div>

        <button
          onClick={handleOpenAddModal}
          className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg transition flex items-center gap-2 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Tambah Target Baru
        </button>
      </div>

      {/* Summary scorecards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Total target */}
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-1">
          <span className="text-xs font-semibold text-slate-600 block">
            Total Target Investasi
          </span>
          <span className="text-xl font-black text-slate-900 font-mono tabular-nums">
            {formatterIDR.format(totalTargetValue)}
          </span>
          <div className="text-xs text-slate-600 font-medium flex items-center justify-between pt-1">
            <span>Tercapai:</span>
            <span className="font-bold text-emerald-700 font-mono tabular-nums">
              {formatterIDR.format(totalAccumulatedValue)}
            </span>
          </div>
        </div>

        {/* Overall progress */}
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-2">
          <div className="flex justify-between items-center text-xs font-semibold text-slate-600">
            <span>Total Ketercapaian Goals</span>
            <span className="font-mono tabular-nums text-blue-700 font-bold text-xs">
              {overallCompletionPct.toFixed(1)}%
            </span>
          </div>
          <div className="w-full bg-slate-200 h-2.5 rounded-full overflow-hidden">
            <div
              className="bg-blue-600 h-full rounded-full transition-all duration-500"
              style={{ width: `${overallCompletionPct}%` }}
            />
          </div>
          <p className="text-xs text-slate-600 font-medium">
            Sisa kekurang modal akumulasi: <strong className="font-mono tabular-nums text-slate-800">{formatterIDR.format(Math.max(0, totalTargetValue - totalAccumulatedValue))}</strong>
          </p>
        </div>

        {/* Goal statuses */}
        <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 flex flex-col justify-between">
          <span className="text-xs font-semibold text-slate-600 block">
            Status Target
          </span>
          <div className="flex items-center justify-between text-xs font-bold text-slate-700 pt-1">
            <span className="flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="h-4 w-4" />
              {completedGoalsCount} Target Selesai
            </span>
            <span className="flex items-center gap-1.5 text-blue-700">
              <Clock className="h-4 w-4" />
              {goals.length - completedGoalsCount} Dalam Proses
            </span>
          </div>
        </div>
      </div>

      {/* Goal cards grid */}
      {goals.length === 0 ? (
        <div className="p-8 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200 space-y-3">
          <Target className="h-10 w-10 text-slate-500 mx-auto" />
          <p className="text-xs text-slate-600 font-semibold">Belum ada target investasi yang dibuat.</p>
          <button
            onClick={handleOpenAddModal}
            className="px-4 py-2 bg-blue-600 text-white font-semibold text-xs rounded-lg hover:bg-blue-700 transition cursor-pointer"
          >
            Buat Target Investasi Pertama
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {goals.map((goal) => {
            const linkedAsset = goal.linkedAssetId
              ? investments.find((i) => i.id === goal.linkedAssetId)
              : null;
            const currentVal = linkedAsset
              ? getInvestmentEffectiveMarketValue(linkedAsset)
              : goal.currentAmount;

            const progressPct =
              goal.targetAmount > 0
                ? Math.min(100, Math.max(0, (currentVal / goal.targetAmount) * 100))
                : 0;
            const isCompleted = goal.targetAmount > 0 && progressPct >= 100;
            const remainingVal = Math.max(0, goal.targetAmount - currentVal);
            const dueInfo = getGoalDaysRemaining(goal.targetDate);

            return (
              <div
                key={goal.id}
                className={`p-5 rounded-xl border transition-all duration-200 flex flex-col justify-between space-y-4 relative overflow-hidden ${
                  isCompleted
                    ? 'bg-emerald-50/40 border-emerald-200'
                    : dueInfo.status === 'urgent' || dueInfo.status === 'overdue'
                    ? 'bg-amber-50/40 border-amber-200'
                    : 'bg-white border-slate-200 hover:border-blue-300'
                }`}
              >
                {/* Top badge and category */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="px-2.5 py-1 bg-slate-100 text-slate-700 font-bold text-xs rounded-md uppercase tracking-wider">
                      {goal.category || 'Investasi'}
                    </span>

                    {/* Due date badge */}
                    {isCompleted ? (
                      <span className="px-2.5 py-1 bg-emerald-100 text-emerald-800 font-bold text-xs rounded-md flex items-center gap-1">
                        <CheckCircle2 className="h-3.5 w-3.5" /> Target Terpenuhi
                      </span>
                    ) : dueInfo.status === 'overdue' ? (
                      <span className="px-2.5 py-1 bg-rose-100 text-rose-800 font-bold text-xs rounded-md flex items-center gap-1">
                        <AlertTriangle className="h-3.5 w-3.5" /> {dueInfo.label}
                      </span>
                    ) : dueInfo.status === 'urgent' ? (
                      <span className="px-2.5 py-1 bg-amber-100 text-amber-800 font-bold text-xs rounded-md flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5" /> {dueInfo.label}
                      </span>
                    ) : (
                      <span className="px-2.5 py-1 bg-blue-50 text-blue-700 font-bold text-xs rounded-md flex items-center gap-1">
                        <Calendar className="h-3.5 w-3.5" /> {dueInfo.label}
                      </span>
                    )}
                  </div>

                  <h4 className="font-bold text-sm text-slate-900 line-clamp-1">
                    {goal.title}
                  </h4>

                  {goal.notes && (
                    <p className="text-xs text-slate-600 line-clamp-2 font-medium">
                      {goal.notes}
                    </p>
                  )}

                  {linkedAsset && (
                    <div className="p-2 bg-blue-50/70 rounded-lg text-xs text-blue-800 font-semibold flex items-center justify-between">
                      <span>Aset Terhubung:</span>
                      <span className="font-bold">{linkedAsset.name}</span>
                    </div>
                  )}

                  {/* Duration prediction to reach target */}
                  {!isCompleted && (
                    <div className="p-3 bg-blue-50/60 rounded-xl border border-blue-200 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-blue-900">
                        <span className="flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-blue-700" />
                          Prediksi Waktu Target:
                        </span>
                        {(() => {
                          const dur = calculateInvestmentDuration(
                            currentVal,
                            goal.targetAmount,
                            goal.monthlyContribution ?? 1000000,
                            goal.annualReturnRate ?? 10
                          );
                          return (
                            <span className="bg-blue-600 text-white font-mono px-2 py-0.5 rounded text-xs">
                              {dur.months === 0
                                ? 'Selesai'
                                : dur.months >= 999
                                ? 'Membutuhkan Top-up'
                                : dur.years > 0
                                ? `~${dur.years} Thn ${dur.remMonths} Bln`
                                : `~${dur.months} Bulan`}
                            </span>
                          );
                        })()}
                      </div>

                      {(() => {
                        const dur = calculateInvestmentDuration(
                          currentVal,
                          goal.targetAmount,
                          goal.monthlyContribution ?? 1000000,
                          goal.annualReturnRate ?? 10
                        );
                        return (
                          <div className="text-xs font-medium text-slate-700 space-y-0.5">
                            <div className="flex justify-between">
                              <span className="text-xs text-slate-600">Target Tercapai:</span>
                              <strong className="text-blue-700 font-bold">{dur.targetReachedDateStr}</strong>
                            </div>
                            <div className="flex justify-between text-xs text-slate-600 pt-0.5 border-t border-blue-100">
                              <span>Top-up: {formatterIDR.format(goal.monthlyContribution ?? 1000000)}/bln</span>
                              <span>Return: {goal.annualReturnRate ?? 10}%/thn</span>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>

                {/* Progress bar and amounts */}
                <div className="space-y-2">
                  <div className="flex justify-between items-end">
                    <div>
                      <span className="text-xs text-slate-600 font-semibold block">Terkumpul</span>
                      <span className="font-mono tabular-nums font-bold text-sm text-slate-900">
                        {formatterIDR.format(currentVal)}
                      </span>
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-slate-600 font-semibold block">Target</span>
                      <span className="font-mono tabular-nums font-bold text-xs text-slate-700">
                        {formatterIDR.format(goal.targetAmount)}
                      </span>
                    </div>
                  </div>

                  {/* Progress bar */}
                  <div className="w-full bg-slate-100 h-3 rounded-full overflow-hidden p-0.5 border border-slate-200">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        isCompleted
                          ? 'bg-emerald-600'
                          : progressPct >= 75
                          ? 'bg-blue-600'
                          : progressPct >= 40
                          ? 'bg-blue-500'
                          : 'bg-amber-600'
                      }`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>

                  <div className="flex justify-between items-center text-xs font-semibold text-slate-600">
                    <span className="font-mono tabular-nums text-blue-700">{progressPct.toFixed(1)}% Tercapai</span>
                    {isCompleted ? (
                      <span className="text-emerald-700 font-bold">Selesai</span>
                    ) : (
                      <span>Sisa: <strong className="font-mono tabular-nums text-slate-800">{formatterIDR.format(remainingVal)}</strong></span>
                    )}
                  </div>
                </div>

                {/* Target date detail and actions */}
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                  <div className="text-xs text-slate-600 font-medium flex items-center gap-1">
                    <Calendar className="h-3.5 w-3.5 text-slate-500" />
                    <span>Jatuh Tempo: <strong className="text-slate-800 font-bold">{goal.targetDate}</strong></span>
                  </div>

                  <div className="flex items-center gap-1">
                    {goal.linkedAssetId ? (
                      <span
                        className="px-2 py-1 bg-blue-50 text-blue-700 rounded-md text-xs font-semibold border border-blue-200"
                        title="Saldo target ini tersinkron otomatis dari aset portofolio terhubung. Catat pembelian baru di menu Transaksi atau Portofolio."
                      >
                        Sinkron Aset
                      </span>
                    ) : (
                      <button
                        onClick={() => {
                          setTopUpGoal(goal);
                          setTopUpAmount(0);
                        }}
                        className="px-2.5 py-1 bg-emerald-100 hover:bg-emerald-200 text-emerald-800 rounded-md text-xs font-bold transition cursor-pointer flex items-center gap-1"
                        title="Tambah Modal Saldo Target"
                      >
                        <Plus className="h-3 w-3" /> Top Up
                      </button>
                    )}
                    <button
                      onClick={() => handleOpenEditModal(goal)}
                      className="p-1.5 text-slate-500 hover:text-blue-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                      title="Edit Target"
                    >
                      <Edit2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleDeleteGoal(goal.id)}
                      className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                      title="Hapus Target"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

              </div>
            );
          })}
        </div>
      )}

      {/* Modal 1: Add / Edit goal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-lg w-full p-6 border border-slate-200 shadow-lg space-y-4">
            
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-bold text-sm sm:text-base text-slate-900 flex items-center gap-2">
                <Target className="h-5 w-5 text-blue-600" />
                {editingGoal ? 'Edit Target Investasi' : 'Tambah Target Investasi Baru'}
              </h3>
              <button
                onClick={() => setIsModalOpen(false)}
                className="text-slate-500 hover:text-slate-700 p-1.5 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleSaveGoal} className="space-y-4 text-xs">
              
              {/* Title */}
              <div className="space-y-1">
                <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold-" className="block text-xs font-semibold text-slate-600">
                  Nama Target Investasi
                </label>
                <input id="nw-investmentgoalsection-block-text-xs-font-semibold-"
                  type="text"
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Contoh: Beli Emas 100 Gram, Dana Pensiun, DP Rumah"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  required
                />
              </div>

              {/* Target amount and current amount */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold--2" className="block text-xs font-semibold text-slate-600">
                    Target Dana (Rp)
                  </label>
                  <FormattedNumberInput id="nw-investmentgoalsection-block-text-xs-font-semibold--2"
                    value={formTargetAmount}
                    onChange={(val) => setFormTargetAmount(typeof val === 'number' ? val : parseFloat(val) || 0)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-xs font-mono tabular-nums font-bold text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold--3" className="block text-xs font-semibold text-slate-600">
                    Saldo Terkumpul Saat Ini (Rp)
                  </label>
                  <FormattedNumberInput id="nw-investmentgoalsection-block-text-xs-font-semibold--3"
                    value={formCurrentAmount}
                    onChange={(val) => setFormCurrentAmount(typeof val === 'number' ? val : parseFloat(val) || 0)}
                    disabled={!!formLinkedAssetId}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-xs font-mono tabular-nums font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 disabled:opacity-60"
                  />
                </div>
              </div>

              {/* Target date and category */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold--4" className="block text-xs font-semibold text-slate-600">
                    Tanggal Jatuh Tempo (Target Date)
                  </label>
                  <input id="nw-investmentgoalsection-block-text-xs-font-semibold--4"
                    type="date"
                    value={formTargetDate}
                    onChange={(e) => setFormTargetDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    required
                  />
                </div>

                <div className="space-y-1">
                  <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold--5" className="block text-xs font-semibold text-slate-600">
                    Kategori Instrumen
                  </label>
                  <select id="nw-investmentgoalsection-block-text-xs-font-semibold--5"
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {Array.from(
                      new Set([
                        ...(investmentCategories.length > 0
                          ? investmentCategories
                          : DEFAULT_MASTER_REFERENCE_CATALOG.investmentCategories),
                        'Properti / Lahan',
                        formCategory,
                      ].filter(Boolean))
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Monthly top-up contribution and annual return rate */}
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700">
                  <Clock className="h-3.5 w-3.5 text-blue-600" />
                  <span>Parameter Prediksi Durasi Waktu</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold--6" className="block text-xs font-semibold text-slate-600">
                      Kontribusi Top-up Bulanan (Rp)
                    </label>
                    <FormattedNumberInput id="nw-investmentgoalsection-block-text-xs-font-semibold--6"
                      value={formMonthlyContribution}
                      onChange={(val) => setFormMonthlyContribution(typeof val === 'number' ? val : parseFloat(val) || 0)}
                      className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-bold text-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold--7" className="block text-xs font-semibold text-slate-600">
                      Asumsi Return Investasi (% / Tahun)
                    </label>
                    <div className="relative">
                      <input id="nw-investmentgoalsection-block-text-xs-font-semibold--7"
                        type="number"
                        step="0.5"
                        min="0"
                        max="100"
                        value={formAnnualReturnRate}
                        onChange={(e) => setFormAnnualReturnRate(parseFloat(e.target.value) || 0)}
                        className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-xs font-mono tabular-nums font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500 pr-8"
                      />
                      <span className="absolute right-3 top-2 text-xs font-bold text-slate-500">%</span>
                    </div>
                  </div>
                </div>

                {/* Live prediction preview */}
                <div className="p-2 bg-blue-50 rounded-lg text-xs text-blue-900 font-medium flex items-center justify-between">
                  <span>Hasil Estimasi Durasi:</span>
                  {(() => {
                    const dur = calculateInvestmentDuration(
                      formCurrentAmount,
                      formTargetAmount,
                      formMonthlyContribution,
                      formAnnualReturnRate
                    );
                    return (
                      <span className="font-bold font-mono tabular-nums">
                        {dur.months === 0
                          ? 'Sudah Tercapai'
                          : dur.months >= 999
                          ? 'Tidak dapat dicapai'
                          : `${dur.years > 0 ? `${dur.years} Thn ${dur.remMonths} Bln` : `${dur.months} Bulan`} (${dur.targetReachedDateStr})`}
                      </span>
                    );
                  })()}
                </div>
              </div>

              {/* Linked asset */}
              {investments.length > 0 && (
                <div className="space-y-1">
                  <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold--8" className="block text-xs font-semibold text-slate-600">
                    Hubungkan dengan Aset Portofolio (Opsional)
                  </label>
                  <select id="nw-investmentgoalsection-block-text-xs-font-semibold--8"
                    value={formLinkedAssetId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setFormLinkedAssetId(id);
                      if (id) {
                        const linked = investments.find((i) => i.id === id);
                        if (linked) setFormCurrentAmount(getInvestmentEffectiveMarketValue(linked));
                      }
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="">-- Tanpa Hubungkan Aset Spesifik --</option>
                    {investments.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.name} ({inv.category}) - {formatterIDR.format(getInvestmentEffectiveMarketValue(inv))}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-slate-500">
                    Jika dihubungkan, saldo terkumpul target akan disinkronkan otomatis dengan saldo valuasinya.
                  </p>
                </div>
              )}

              {/* Notes */}
              <div className="space-y-1">
                <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold--9" className="block text-xs font-semibold text-slate-600">
                  Catatan Tambahan / Strategi Target
                </label>
                <textarea id="nw-investmentgoalsection-block-text-xs-font-semibold--9"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Misal: Alokasikan 20% gaji bulanan ke reksadana saham setiap tanggal 25"
                  rows={2}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              {/* Submit buttons */}
              <div className="pt-3 border-t border-slate-100 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
                >
                  {editingGoal ? 'Simpan Perubahan' : 'Buat Target'}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Modal 2: Quick top-up goal modal */}
      {topUpGoal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 border border-slate-200 shadow-lg space-y-4">
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <h3 className="font-bold text-xs sm:text-sm text-slate-900 flex items-center gap-1.5">
                <Plus className="h-4 w-4 text-emerald-700" />
                Tambah Modal Target: {topUpGoal.title}
              </h3>
              <button
                onClick={() => setTopUpGoal(null)}
                className="text-slate-500 hover:text-slate-700 p-1 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleExecuteTopUp} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label htmlFor="nw-investmentgoalsection-block-text-xs-font-semibold--10" className="block text-xs font-semibold text-slate-600">
                  Nominal Tambahan Modal (Rp)
                </label>
                <FormattedNumberInput id="nw-investmentgoalsection-block-text-xs-font-semibold--10"
                  value={topUpAmount}
                  onChange={(val) => setTopUpAmount(typeof val === 'number' ? val : parseFloat(val) || 0)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2.5 font-mono tabular-nums font-bold text-emerald-700 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="p-3 bg-emerald-50/70 rounded-xl space-y-1 font-mono tabular-nums text-xs">
                <div className="flex justify-between text-slate-600">
                  <span>Saldo Saat Ini:</span>
                  <span>{formatterIDR.format(topUpGoal.currentAmount)}</span>
                </div>
                <div className="flex justify-between font-bold text-emerald-700 pt-1 border-t border-emerald-200/60">
                  <span>Proyeksi Saldo Baru:</span>
                  <span>{formatterIDR.format(topUpGoal.currentAmount + topUpAmount)}</span>
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setTopUpGoal(null)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-emerald-700 hover:bg-emerald-800 text-white cursor-pointer"
                >
                  Simpan Akumulasi
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-app delete confirmation modal */}
      {deleteConfirmGoalId && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 border border-slate-200 shadow-lg space-y-4">
            <div className="flex items-start gap-3">
              <div className="p-2.5 bg-rose-100 text-rose-700 rounded-xl shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h4 className="font-bold text-sm text-slate-900">
                  Hapus Target Investasi?
                </h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Apakah Anda yakin ingin menghapus target investasi ini? Riwayat progres target ini akan dihapus.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteConfirmGoalId(null)}
                className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmDeleteGoal}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 transition cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
