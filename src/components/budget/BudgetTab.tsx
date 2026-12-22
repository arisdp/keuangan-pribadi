import React, { useState, useMemo } from 'react';
import { Account, CategoryBudget, Debt, RecurringTransaction, Transaction } from '../../types';
import { CategoryNode, resolveDisplayCategoryName } from '../../categoryHierarchy';
import {
  calculateTotalLiquidCash,
  calculateCreditPaylaterBills,
  getLiquidAccounts,
  getCreditAccounts,
  isInternalTransfer,
  classifyTransaction,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  normalizeLedgerDateYYYYMMDD,
} from '../../utils/accountingEngine';
import { formatterIDR } from '../../utils/formatters';
import { FormattedNumberInput } from '../ui/FormattedNumberInput';
import { BudgetRebalancingCard } from './BudgetRebalancingCard';
import { BudgetBurnRatePanel } from './BudgetBurnRatePanel';
import { AddBudgetModal } from '../modals/AddBudgetModal';
import { CategoryIconBadge } from '../ui/FinanceIcons';
import { buildUpcomingObligations } from '../../utils/quickAddEngine';
import { EnvelopeTransferInput } from '../../utils/budgetBurnRateEngine';
import {
  FinancialSummaryModalButton,
  SpringGlowCard,
} from '../ui/SpringGlowCard';
import { Wallet, Settings, Plus, Trash2, ShieldAlert, BarChart3, AlertTriangle, CheckCircle2, Info, ShieldCheck, ArrowRight } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, Cell } from 'recharts';

interface BudgetTabProps {
  accounts: Account[];
  budgets: CategoryBudget[];
  transactions: Transaction[];
  debts?: Debt[];
  recurringTransactions?: RecurringTransaction[];
  masterCategories?: CategoryNode[];
  onUpdateBudgetLimit: (category: string, newLimit: number) => void;
  onRebalanceBudgetEnvelope?: (fromCategory: string, toCategory: string, amount: number) => void;
  onBatchRebalanceEnvelopes?: (transfers: EnvelopeTransferInput[]) => void;
  onAddBudgetCategory: (category: string, type: 'expense' | 'saving' | 'investment', limit: number) => void;
  onDeleteBudgetCategory: (category: string) => void;
  onNavigateToAccounts?: () => void;
  onOpenQuickAddBills?: () => void;
}

export const BudgetTab: React.FC<BudgetTabProps> = ({
  accounts,
  budgets,
  transactions,
  debts = [],
  recurringTransactions = [],
  masterCategories = [],
  onUpdateBudgetLimit,
  onRebalanceBudgetEnvelope,
  onBatchRebalanceEnvelopes,
  onAddBudgetCategory,
  onDeleteBudgetCategory,
  onNavigateToAccounts,
  onOpenQuickAddBills,
}) => {
  // Filter states for Real-time Budget Comparison Chart
  const now = new Date();
  const defaultMonthStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [selectedMonth, setSelectedMonth] = useState<string>(defaultMonthStr);
  const [filterType, setFilterType] = useState<'all' | 'expense' | 'saving' | 'investment'>('expense');

  // ALERT BATAS 90% STATES & ALERTS
  const [isFocusModeActive, setIsFocusModeActive] = useState<boolean>(true);
  const [isFocusModalOpen, setIsFocusModalOpen] = useState<boolean>(true);
  const [dismissedFocusAlerts, setDismissedFocusAlerts] = useState<string[]>([]);
  const [isAddBudgetModalOpen, setIsAddBudgetModalOpen] = useState<boolean>(false);

  // Account Liquidity Summary (Single Source of Truth from AccountsTab)
  const accountLiquiditySummary = useMemo(() => {
    return {
      totalLiquidCash: calculateTotalLiquidCash(accounts),
      totalCreditBills: calculateCreditPaylaterBills(accounts),
      liquidAccounts: getLiquidAccounts(accounts),
      creditAccounts: getCreditAccounts(accounts),
    };
  }, [accounts]);

  const upcomingBillsSummary = useMemo(() => {
    const obligations = buildUpcomingObligations({
      accounts,
      debts,
      recurringTransactions,
      transactions,
    });
    const total = obligations.reduce((sum, item) => sum + item.amount, 0);
    return {
      total,
      count: obligations.length,
    };
  }, [accounts, debts, recurringTransactions, transactions]);

  const handleSingleEnvelopeRebalance = (
    fromCategory: string,
    toCategory: string,
    amount: number
  ) => {
    if (onRebalanceBudgetEnvelope) {
      onRebalanceBudgetEnvelope(fromCategory, toCategory, amount);
      return;
    }
    const fromBudget = budgets.find(
      (b) => b.category.toLowerCase() === fromCategory.toLowerCase()
    );
    const toBudget = budgets.find(
      (b) => b.category.toLowerCase() === toCategory.toLowerCase()
    );
    if (!fromBudget || !toBudget || amount <= 0 || fromBudget.limit < amount) return;
    onUpdateBudgetLimit(fromBudget.category, fromBudget.limit - amount);
    onUpdateBudgetLimit(toBudget.category, toBudget.limit + amount);
  };

  const handleBatchEnvelopeRebalance = (transfers: EnvelopeTransferInput[]) => {
    if (onBatchRebalanceEnvelopes) {
      onBatchRebalanceEnvelopes(transfers);
      return;
    }
    transfers.forEach((t) =>
      handleSingleEnvelopeRebalance(t.fromCategory, t.toCategory, t.amount)
    );
  };

  // Compute actual vs budget comparison list (matched by durable categoryId first, fallback display name)
  const budgetComparisonList = useMemo(() => {
    const filteredBudgets = filterType === 'all'
      ? budgets
      : budgets.filter((b) => b.type === filterType);

    return filteredBudgets.map((b) => {
      const liveBudgetCat = resolveDisplayCategoryName(b.categoryId, b.category, masterCategories);
      const liveBudgetCatLower = liveBudgetCat.trim().toLowerCase();
      const rawBudgetCatLower = b.category.trim().toLowerCase();

      const actualSpent = transactions
        .filter((t) => {
          if (t.isAdjustment || isInternalTransfer(t, masterCategories) || t.isReimbursable) {
            return false;
          }
          const nature = classifyTransaction(t, masterCategories);
          if (nature === 'debt_proceeds' || nature === 'reimbursable_advance') return false;
          if (b.type === 'investment' && nature === 'investment_sell') return false;

          const txDisplayCat = resolveDisplayCategoryName(
            t.categoryId,
            t.category || '',
            masterCategories
          )
            .trim()
            .toLowerCase();
          const isCategoryMatch =
            Boolean(b.categoryId && t.categoryId && b.categoryId === t.categoryId) ||
            txDisplayCat === liveBudgetCatLower ||
            (t.category || '').trim().toLowerCase() === rawBudgetCatLower;

          if (
            b.type === 'expense' &&
            nature === 'debt_principal_pay' &&
            !t.linkedKprBreakdown &&
            !isCategoryMatch
          ) {
            return false;
          }
          const isTypeMatch = t.type === b.type;
          const normDate = normalizeLedgerDateYYYYMMDD(t.date);
          const isMonthMatch = selectedMonth ? Boolean(normDate && normDate.startsWith(selectedMonth)) : true;
          return isCategoryMatch && isTypeMatch && isMonthMatch;
        })
        .reduce((sum, t) => {
          const amt = normalizeAbsAmount(t.amount);
          if (b.type === 'expense' && t.linkedKprBreakdown) {
            return sum + normalizeDebtPaymentBreakdown(amt, t.linkedKprBreakdown).interestPart;
          }
          return sum + amt;
        }, 0);

      const isGoalBudget = b.type === 'saving' || b.type === 'investment';
      const percentage = b.limit > 0 ? Math.round((actualSpent / b.limit) * 100) : 0;
      const remaining = b.limit - actualSpent;
      const isOver = !isGoalBudget && b.limit > 0 && actualSpent > b.limit;

      let status: 'safe' | 'warning' | 'danger' = 'safe';
      if (isGoalBudget) {
        if (percentage >= 100) status = 'safe';
        else if (percentage >= 50) status = 'warning';
        else status = 'danger';
      } else {
        if (percentage >= 100) status = 'danger';
        else if (percentage >= 80) status = 'warning';
      }

      return {
        category: liveBudgetCat,
        type: b.type,
        limit: b.limit,
        actualSpent,
        remaining,
        percentage,
        isOver,
        status,
      };
    });
  }, [budgets, transactions, selectedMonth, filterType, masterCategories]);

  // Usage lookup across ALL budget categories for the selected month (powers per-item progress bars)
  const allBudgetsUsageMap = useMemo(() => {
    const map = new Map<
      string,
      {
        actualSpent: number;
        limit: number;
        percentage: number;
        clampedWidth: number;
        remaining: number;
        isOver: boolean;
        status: 'safe' | 'warning' | 'danger' | 'unset';
      }
    >();

    budgets.forEach((b) => {
      const liveBudgetCat = resolveDisplayCategoryName(b.categoryId, b.category, masterCategories);
      const liveBudgetCatLower = liveBudgetCat.trim().toLowerCase();
      const rawBudgetCatLower = b.category.trim().toLowerCase();

      const actualSpent = transactions
        .filter((t) => {
          if (t.isAdjustment || isInternalTransfer(t, masterCategories) || t.isReimbursable) {
            return false;
          }
          const nature = classifyTransaction(t, masterCategories);
          if (nature === 'debt_proceeds' || nature === 'reimbursable_advance') return false;
          if (b.type === 'investment' && nature === 'investment_sell') return false;

          const txDisplayCat = resolveDisplayCategoryName(
            t.categoryId,
            t.category || '',
            masterCategories
          )
            .trim()
            .toLowerCase();
          const isCategoryMatch =
            Boolean(b.categoryId && t.categoryId && b.categoryId === t.categoryId) ||
            txDisplayCat === liveBudgetCatLower ||
            (t.category || '').trim().toLowerCase() === rawBudgetCatLower;

          if (
            b.type === 'expense' &&
            nature === 'debt_principal_pay' &&
            !t.linkedKprBreakdown &&
            !isCategoryMatch
          ) {
            return false;
          }
          const isTypeMatch = t.type === b.type;
          const normDate = normalizeLedgerDateYYYYMMDD(t.date);
          const isMonthMatch = selectedMonth ? Boolean(normDate && normDate.startsWith(selectedMonth)) : true;
          return isCategoryMatch && isTypeMatch && isMonthMatch;
        })
        .reduce((sum, t) => {
          const amt = normalizeAbsAmount(t.amount);
          if (b.type === 'expense' && t.linkedKprBreakdown) {
            return sum + normalizeDebtPaymentBreakdown(amt, t.linkedKprBreakdown).interestPart;
          }
          return sum + amt;
        }, 0);

      const isGoalBudget = b.type === 'saving' || b.type === 'investment';
      const limit = Math.max(0, Number(b.limit) || 0);
      const percentage = limit > 0 ? Math.round((actualSpent / limit) * 100) : 0;
      const clampedWidth = limit > 0 ? Math.min(100, Math.max(0, percentage)) : 0;
      const remaining = limit - actualSpent;
      const isOver = !isGoalBudget && limit > 0 && actualSpent > limit;

      let status: 'safe' | 'warning' | 'danger' | 'unset' = 'safe';
      if (limit <= 0) status = 'unset';
      else if (isGoalBudget) {
        if (percentage >= 100) status = 'safe';
        else if (percentage >= 50) status = 'warning';
        else status = 'danger';
      } else {
        if (percentage >= 100) status = 'danger';
        else if (percentage >= 80) status = 'warning';
      }

      map.set(b.category.toLowerCase(), {
        actualSpent,
        limit,
        percentage,
        clampedWidth,
        remaining,
        isOver,
        status,
      });
    });

    return map;
  }, [budgets, transactions, selectedMonth]);

  // Overall Summary Metrics
  const summaryMetrics = useMemo(() => {
    const totalLimit = budgetComparisonList.reduce((sum, item) => sum + item.limit, 0);
    const totalSpent = budgetComparisonList.reduce((sum, item) => sum + item.actualSpent, 0);
    const overallPercentage = totalLimit > 0 ? Math.round((totalSpent / totalLimit) * 100) : 0;
    const overBudgetCount = budgetComparisonList.filter((item) => item.isOver).length;
    const remainingTotal = totalLimit - totalSpent;

    return {
      totalLimit,
      totalSpent,
      remainingTotal,
      overallPercentage,
      overBudgetCount,
    };
  }, [budgetComparisonList]);

  // MODE FOKUS: Hanya kategori pengeluaran (expense) yang mencapai atau melampaui 90% batas limit
  const focusAlertCategories = useMemo(() => {
    return budgetComparisonList.filter(
      (item) => item.type === 'expense' && item.percentage >= 90 && item.limit > 0
    );
  }, [budgetComparisonList]);

  // Prepare chart dataset for Recharts
  const chartData = useMemo(() => {
    return budgetComparisonList.map((item) => ({
      name: item.category,
      type: item.type,
      'Limit Anggaran': item.limit,
      'Realisasi Aktual': item.actualSpent,
      percentage: item.percentage,
      status: item.status,
      remaining: item.remaining,
    }));
  }, [budgetComparisonList]);

  return (
    <div className="space-y-8">
      <BudgetBurnRatePanel
        budgets={budgets}
        transactions={transactions}
        selectedMonth={selectedMonth}
        totalLiquidCash={accountLiquiditySummary.totalLiquidCash}
        upcomingBillsTotal={upcomingBillsSummary.total}
        upcomingBillsCount={upcomingBillsSummary.count}
        onRebalanceEnvelope={handleSingleEnvelopeRebalance}
        onBatchRebalanceEnvelopes={handleBatchEnvelopeRebalance}
        onOpenQuickAddBills={onOpenQuickAddBills}
      />

      <SpringGlowCard
        accent="blue"
        className="text-white overflow-hidden"
        contentClassName="space-y-6"
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div className="flex items-center gap-3">
            <div className="p-3 bg-blue-500/20 border border-blue-400/30 rounded-xl text-blue-400">
              <BarChart3 className="h-6 w-6" />
            </div>
            <div>
              <h3 className="text-base font-black tracking-tight text-white flex items-center gap-2">
                Perbandingan Anggaran vs Pengeluaran
                <span className="text-xs font-bold bg-blue-500/20 text-blue-300 border border-blue-400/30 px-2.5 py-0.5 rounded-md">
                  Pantauan Bulanan
                </span>
              </h3>
              <p className="text-xs text-slate-300 font-medium mt-0.5">
                Bandingkan batas anggaran bulanan dengan total pengeluaran Anda secara langsung.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setIsAddBudgetModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 max-sm:min-h-[44px] rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              title="Buka modal untuk menambah batas anggaran bulanan baru"
            >
              <Plus className="h-3.5 w-3.5 shrink-0" />
              <span>Tambah Anggaran</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const nextState = !isFocusModeActive;
                setIsFocusModeActive(nextState);
                if (nextState) setIsFocusModalOpen(true);
              }}
              className={`px-3 py-1.5 max-sm:min-h-[44px] rounded-xl border text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                isFocusModeActive
                  ? 'bg-amber-500/20 text-amber-300 border-amber-400/50 hover:bg-amber-500/30'
                  : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
              }`}
              title="Toggle Alert Peringatan 90% Batas Anggaran"
            >
              <ShieldAlert className={`h-4 w-4 ${isFocusModeActive ? 'text-amber-400' : 'text-slate-400'}`} />
              <span>Alert Batas 90%: {isFocusModeActive ? 'AKTIF' : 'NONAKTIF'}</span>
            </button>

            {isFocusModeActive && focusAlertCategories.length > 0 && (
              <button
                type="button"
                onClick={() => setIsFocusModalOpen(true)}
                className="px-3 py-1.5 max-sm:min-h-[44px] bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-xs border border-rose-400/40 transition flex items-center gap-1.5 cursor-pointer"
              >
                <AlertTriangle className="h-4 w-4 text-white" />
                <span>Pop-Up Peringatan ({focusAlertCategories.length})</span>
              </button>
            )}

            <div className="flex items-center gap-1.5 bg-slate-800/80 px-3 py-1.5 rounded-xl border border-slate-700">
              <span className="text-xs font-bold text-slate-300">Bulan:</span>
              <input
                type="month"
                value={selectedMonth}
                onChange={(e) => setSelectedMonth(e.target.value)}
                className="bg-transparent text-xs font-bold text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded cursor-pointer"
              />
            </div>

            <div className="flex items-center gap-1 bg-slate-800/80 p-1 rounded-xl border border-slate-700">
              <button
                type="button"
                onClick={() => setFilterType('expense')}
                className={`px-2.5 py-1 max-sm:min-h-[44px] rounded-lg text-xs font-bold transition cursor-pointer ${
                  filterType === 'expense'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Pengeluaran
              </button>
              <button
                type="button"
                onClick={() => setFilterType('saving')}
                className={`px-2.5 py-1 max-sm:min-h-[44px] rounded-lg text-xs font-bold transition cursor-pointer ${
                  filterType === 'saving'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Tabungan
              </button>
              <button
                type="button"
                onClick={() => setFilterType('investment')}
                className={`px-2.5 py-1 max-sm:min-h-[44px] rounded-lg text-xs font-bold transition cursor-pointer ${
                  filterType === 'investment'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Investasi
              </button>
              <button
                type="button"
                onClick={() => setFilterType('all')}
                className={`px-2.5 py-1 max-sm:min-h-[44px] rounded-lg text-xs font-bold transition cursor-pointer ${
                  filterType === 'all'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Semua
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 bg-slate-800/70 border border-slate-700/80 rounded-xl space-y-1">
            <span className="text-xs font-bold text-slate-300 block">
              Total Limit Anggaran
            </span>
            <div className="text-lg font-black text-white">
              {formatterIDR.format(summaryMetrics.totalLimit)}
            </div>
            <p className="text-xs text-slate-300">
              Batas alokasi {filterType === 'all' ? 'semua' : filterType}
            </p>
          </div>

          <div className="p-4 bg-slate-800/70 border border-slate-700/80 rounded-xl space-y-1">
            <span className="text-xs font-bold text-slate-300 block">
              Realisasi Aktual ({selectedMonth})
            </span>
            <div className={`text-lg font-black ${summaryMetrics.totalSpent > summaryMetrics.totalLimit ? 'text-rose-400' : 'text-emerald-400'}`}>
              {formatterIDR.format(summaryMetrics.totalSpent)}
            </div>
            <div className="flex items-center gap-1.5 text-xs font-bold">
              <span className={`px-1.5 py-0.5 rounded ${summaryMetrics.overallPercentage >= 100 ? 'bg-rose-500/30 text-rose-200' : 'bg-emerald-500/30 text-emerald-200'}`}>
                {summaryMetrics.overallPercentage}% Terpakai
              </span>
            </div>
          </div>

          <div className="p-4 bg-slate-800/70 border border-slate-700/80 rounded-xl space-y-1">
            <span className="text-xs font-bold text-slate-300 block">
              Sisa Anggaran / Defisit
            </span>
            <div className={`text-lg font-black ${summaryMetrics.remainingTotal < 0 ? 'text-rose-400' : 'text-emerald-300'}`}>
              {summaryMetrics.remainingTotal < 0 ? `Defisit -${formatterIDR.format(Math.abs(summaryMetrics.remainingTotal))}` : formatterIDR.format(summaryMetrics.remainingTotal)}
            </div>
            <p className="text-xs text-slate-300">
              {summaryMetrics.remainingTotal < 0 ? 'Melebihi alokasi total' : 'Saldo aman tersisa'}
            </p>
          </div>

          <div className="p-4 bg-slate-800/70 border border-slate-700/80 rounded-xl space-y-1">
            <span className="text-xs font-bold text-slate-300 block">
              Status Disiplin
            </span>
            <div className="flex items-center gap-2 pt-0.5">
              {summaryMetrics.overBudgetCount > 0 ? (
                <div className="flex items-center gap-1.5 text-rose-400 font-extrabold text-sm">
                  <AlertTriangle className="h-5 w-5 shrink-0 text-rose-400" />
                  <span>{summaryMetrics.overBudgetCount} Kategori Overbudget</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-emerald-400 font-extrabold text-sm">
                  <ShieldCheck className="h-5 w-5 shrink-0 text-emerald-400" />
                  <span>100% Disiplin Aman</span>
                </div>
              )}
            </div>
            <p className="text-xs text-slate-300">
              {summaryMetrics.overBudgetCount > 0 ? 'Perlu evaluasi pengeluaran' : 'Semua kategori dalam batas limit'}
            </p>
          </div>
        </div>

        {chartData.length === 0 ? (
          <div className="p-8 text-center bg-slate-800/40 rounded-xl border border-slate-700/50 space-y-2">
            <Info className="h-8 w-8 text-slate-500 mx-auto" />
            <p className="text-sm font-semibold text-slate-200">Belum ada kategori anggaran terdaftar.</p>
            <p className="text-xs text-slate-300">Tambahkan limit anggaran kategori di bawah untuk mengaktifkan grafik perbandingan real-time ini.</p>
          </div>
        ) : (
          <div className="bg-slate-900/60 p-4 rounded-xl border border-slate-700/50 space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-slate-300 border-b border-slate-800 pb-2">
              <span>Perbandingan Real-Time per Kategori (Nominal Rp)</span>
              <div className="flex items-center gap-4 text-xs">
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs bg-slate-500 inline-block"></span> Limit Anggaran
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs bg-blue-500 inline-block"></span> Realisasi Normal (&lt;80%)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs bg-amber-500 inline-block"></span> Waspada (80-99%)
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-xs bg-rose-500 inline-block"></span> Overbudget (&ge;100%)
                </span>
              </div>
            </div>

            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={chartData}
                  margin={{ top: 20, right: 30, left: 20, bottom: 25 }}
                >
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.5} />
                  <XAxis
                    dataKey="name"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 11, fill: '#cbd5e1', fontWeight: 600 }}
                    interval={0}
                  />
                  <YAxis
                    tickFormatter={(value) => `Rp ${value.toLocaleString('id-ID')}`}
                    axisLine={false}
                    tickLine={false}
                    tick={{ fontSize: 10, fill: '#94a3b8' }}
                    width={90}
                  />
                  <Tooltip
                    cursor={{ fill: 'rgba(255, 255, 255, 0.05)' }}
                    content={({ active, payload, label }) => {
                      if (active && payload && payload.length) {
                        const data = payload[0].payload;
                        const limit = data['Limit Anggaran'];
                        const spent = data['Realisasi Aktual'];
                        const remaining = data.remaining;
                        const pct = data.percentage;

                        return (
                          <div className="bg-slate-900 border border-slate-700 p-3 rounded-xl shadow-lg text-xs space-y-1.5 text-white">
                            <p className="font-extrabold text-sm border-b border-slate-800 pb-1 text-blue-300">
                              {label}
                            </p>
                            <div className="space-y-1">
                              <div className="flex justify-between gap-4 text-slate-300">
                                <span>Limit Anggaran:</span>
                                <span className="font-bold">{formatterIDR.format(limit)}</span>
                              </div>
                              <div className="flex justify-between gap-4 text-slate-300">
                                <span>Realisasi Aktual:</span>
                                <span className="font-bold">{formatterIDR.format(spent)}</span>
                              </div>
                              <div className="flex justify-between gap-4 border-t border-slate-800 pt-1">
                                <span>Sisa / Defisit:</span>
                                <span className={`font-black ${remaining < 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                                  {remaining < 0 ? `Defisit -${formatterIDR.format(Math.abs(remaining))}` : formatterIDR.format(remaining)}
                                </span>
                              </div>
                              <div className="pt-1 flex items-center justify-between">
                                <span className="text-xs text-slate-300 font-bold">Penyerapan:</span>
                                {(() => {
                                  const isGoal = data.type === 'saving' || data.type === 'investment';
                                  const badgeClass = isGoal
                                    ? pct >= 100
                                      ? 'bg-emerald-500/30 text-emerald-300 border border-emerald-500/50'
                                      : pct >= 50
                                      ? 'bg-amber-500/30 text-amber-300 border border-amber-500/50'
                                      : 'bg-rose-500/30 text-rose-300 border border-rose-500/50'
                                    : pct >= 100
                                    ? 'bg-rose-500/30 text-rose-300 border border-rose-500/50'
                                    : pct >= 80
                                    ? 'bg-amber-500/30 text-amber-300 border border-amber-500/50'
                                    : 'bg-emerald-500/30 text-emerald-300 border border-emerald-500/50';
                                  const badgeText = isGoal
                                    ? pct >= 100
                                      ? 'Target Tercapai'
                                      : pct >= 50
                                      ? 'Berjalan Baik'
                                      : 'Perlu Ditingkatkan'
                                    : pct >= 100
                                    ? 'Melebihi Limit'
                                    : pct >= 80
                                    ? 'Waspada'
                                    : 'Aman';
                                  return (
                                    <span className={`text-xs font-bold px-2 py-0.5 rounded-md ${badgeClass}`}>
                                      {pct}% ({badgeText})
                                    </span>
                                  );
                                })()}
                              </div>
                            </div>
                          </div>
                        );
                      }
                      return null;
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '10px' }} />
                  <Bar dataKey="Limit Anggaran" fill="#64748b" radius={[4, 4, 0, 0]} maxBarSize={40} />
                  <Bar dataKey="Realisasi Aktual" radius={[4, 4, 0, 0]} maxBarSize={40}>
                    {chartData.map((entry, index) => {
                      const isGoal = entry.type === 'saving' || entry.type === 'investment';
                      const fill = isGoal
                        ? entry.percentage >= 100
                          ? '#10b981'
                          : entry.percentage >= 50
                          ? '#f59e0b'
                          : '#f43f5e'
                        : entry.percentage >= 100
                        ? '#f43f5e'
                        : entry.percentage >= 80
                        ? '#f59e0b'
                        : '#10b981';
                      return <Cell key={`cell-${index}`} fill={fill} />;
                    })}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        <FinancialSummaryModalButton
          accent="blue"
          buttonLabel="Buka Ringkasan Data Finansial"
          buttonBadge={`${summaryMetrics.overallPercentage}% Terpakai · ${budgetComparisonList.length} Pos`}
          modalTitle={`Ringkasan Anggaran & Likuiditas (${selectedMonth})`}
          modalSubtitle="Ikhtisar batas alokasi bulanan, realisasi pengeluaran aktual, serta posisi kas likuid terkini."
          highlights={[
            {
              label: 'Total Limit Anggaran',
              value: formatterIDR.format(summaryMetrics.totalLimit),
              note: `${budgetComparisonList.length} kategori aktif pada filter terpilih`,
              tone: 'blue',
            },
            {
              label: 'Realisasi Aktual',
              value: formatterIDR.format(summaryMetrics.totalSpent),
              note: `${summaryMetrics.overallPercentage}% terserap dari total limit`,
              tone: summaryMetrics.overallPercentage >= 100 ? 'rose' : 'emerald',
            },
            {
              label: 'Sisa Anggaran / Defisit',
              value:
                summaryMetrics.remainingTotal < 0
                  ? `-${formatterIDR.format(Math.abs(summaryMetrics.remainingTotal))}`
                  : formatterIDR.format(summaryMetrics.remainingTotal),
              note:
                summaryMetrics.overBudgetCount > 0
                  ? `${summaryMetrics.overBudgetCount} kategori melebihi batas`
                  : 'Seluruh kategori masih dalam batas aman',
              tone: summaryMetrics.remainingTotal < 0 ? 'rose' : 'emerald',
            },
            {
              label: 'Total Kas Likuid Tersedia',
              value: formatterIDR.format(accountLiquiditySummary.totalLiquidCash),
              note: `Tagihan kredit berjalan: ${formatterIDR.format(accountLiquiditySummary.totalCreditBills)}`,
              tone: 'amber',
            },
          ]}
          breakdownTitle="Rincian Pos Anggaran Terbesar"
          breakdownRows={[...budgetComparisonList]
            .sort((a, b) => b.actualSpent - a.actualSpent)
            .slice(0, 6)
            .map((item) => ({
              label: item.category,
              value: formatterIDR.format(item.actualSpent),
              meta: `Limit ${formatterIDR.format(item.limit)} · ${item.percentage}% terpakai`,
            }))}
          footerNote="Data dihitung langsung dari buku besar transaksi bulan terpilih dan saldo rekening likuid Anda."
        />
      </SpringGlowCard>

      <BudgetRebalancingCard
        budgets={budgets}
        transactions={transactions}
        onUpdateBudgetLimit={onUpdateBudgetLimit}
        selectedMonthStr={selectedMonth}
      />

      <div className="bg-white px-5 py-3.5 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="flex items-center gap-2 text-slate-700 font-bold">
            <Wallet className="h-4 w-4 text-blue-600 shrink-0" />
            <span>Konteks Likuiditas:</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">Kas Likuid ({accountLiquiditySummary.liquidAccounts.length} akun):</span>
            <strong className="font-mono text-emerald-700">
              {formatterIDR.format(accountLiquiditySummary.totalLiquidCash)}
            </strong>
          </div>
          <span className="hidden sm:inline text-slate-300">|</span>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">Tagihan Kredit ({accountLiquiditySummary.creditAccounts.length} akun):</span>
            <strong className="font-mono text-rose-700">
              {formatterIDR.format(accountLiquiditySummary.totalCreditBills)}
            </strong>
          </div>
        </div>
        {onNavigateToAccounts && (
          <button
            type="button"
            onClick={onNavigateToAccounts}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-xs rounded-lg border border-blue-200 transition cursor-pointer shrink-0 self-start md:self-auto"
          >
            <span>Kelola di Master Akun &amp; Rekening</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Settings className="h-5 w-5 text-blue-600" />
            <div>
              <h3 className="font-semibold text-slate-800 text-sm uppercase tracking-wider">
                Batas Anggaran &amp; Penyerapan per Kategori
              </h3>
              <p className="text-xs text-slate-600">
                Ubah limit bulanan langsung di kartu kategori atau klik Tambah Anggaran ({budgets.length} kategori terdaftar).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setIsAddBudgetModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 max-sm:min-h-[44px] rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Tambah Anggaran</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {budgets.map((b) => {
              const usage = allBudgetsUsageMap.get(b.category.toLowerCase()) || {
                actualSpent: 0,
                limit: b.limit,
                percentage: 0,
                clampedWidth: 0,
                remaining: b.limit,
                isOver: false,
                status: b.limit > 0 ? ('safe' as const) : ('unset' as const),
              };

              const barFillClass =
                usage.status === 'danger'
                  ? 'bg-rose-600'
                  : usage.status === 'warning'
                    ? 'bg-amber-500'
                    : usage.status === 'unset'
                      ? 'bg-slate-300'
                      : 'bg-emerald-700';

              const statusTextClass =
                usage.status === 'danger'
                  ? 'text-rose-700'
                  : usage.status === 'warning'
                    ? 'text-amber-700'
                    : usage.status === 'unset'
                      ? 'text-slate-500'
                      : 'text-emerald-700';

              const isGoalBudget = b.type === 'saving' || b.type === 'investment';
              const statusLabel = isGoalBudget
                ? usage.status === 'danger'
                  ? 'Perlu Ditingkatkan'
                  : usage.status === 'warning'
                    ? 'Berjalan Baik'
                    : usage.status === 'unset'
                      ? 'Target Belum Diatur'
                      : 'Target Tercapai'
                : usage.status === 'danger'
                  ? 'Melebihi Batas'
                  : usage.status === 'warning'
                    ? 'Mendekati Batas'
                    : usage.status === 'unset'
                      ? 'Limit Belum Diatur'
                      : 'Aman';

              const typeLabel =
                b.type === 'expense'
                  ? 'Pengeluaran'
                  : b.type === 'saving'
                    ? 'Tabungan'
                    : 'Investasi';

              return (
                <div
                  key={b.category}
                  className="p-4 bg-slate-50/80 border border-slate-200/80 rounded-xl space-y-3"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <CategoryIconBadge
                        categoryName={b.category}
                        transactionType={b.type}
                        categories={masterCategories}
                        size="md"
                      />
                      <div className="min-w-0">
                        <h4 className="font-bold text-slate-800 text-sm truncate">
                          {b.category}
                        </h4>
                        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 mt-0.5">
                          <span>{typeLabel}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`inline-flex items-center gap-1 font-semibold ${statusTextClass}`}>
                            {usage.status === 'danger' || usage.status === 'warning' ? (
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                            ) : usage.status === 'safe' ? (
                              <CheckCircle2 className="h-3 w-3 shrink-0" />
                            ) : null}
                            <span>{statusLabel}</span>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums text-xs text-slate-500">
                            {selectedMonth}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center space-x-2 shrink-0">
                      <div className="relative">
                        <span className="absolute left-3 top-2 text-xs font-bold text-slate-500">
                          Rp
                        </span>
                        <FormattedNumberInput
                          value={b.limit}
                          onChange={(_, numVal) => onUpdateBudgetLimit(b.category, numVal)}
                          className="bg-white border border-slate-200 rounded-md pl-8 pr-2 py-1.5 text-xs font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-500 text-slate-800 font-semibold w-36"
                          title="Ubah Anggaran"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeleteBudgetCategory(b.category)}
                        className="p-1.5 max-sm:min-h-[44px] max-sm:min-w-[44px] flex items-center justify-center text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded transition cursor-pointer"
                        title="Hapus Kategori"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* Per-Category Monthly Usage Visual Progress Bar */}
                  <div className="space-y-1.5">
                    <div
                      role="progressbar"
                      aria-label={`Penggunaan anggaran ${b.category} bulan ${selectedMonth}`}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={Math.min(100, usage.percentage)}
                      className="w-full h-2.5 bg-slate-200/90 rounded-full overflow-hidden"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${barFillClass}`}
                        style={{ width: `${usage.clampedWidth}%` }}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                      <div className="flex items-center gap-2">
                        <span className={`font-bold ${statusTextClass}`}>
                          {usage.limit > 0 ? `${usage.percentage}% terpakai` : '0%'}
                        </span>
                        <span aria-hidden="true" className="text-slate-300 font-sans">
                          ·
                        </span>
                        <span className="text-slate-600">
                          {formatterIDR.format(usage.actualSpent)} / {formatterIDR.format(usage.limit)}
                        </span>
                      </div>

                      <span
                        className={`font-semibold ${
                          usage.limit <= 0
                            ? 'text-slate-500'
                            : usage.isOver
                              ? 'text-rose-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {usage.limit <= 0
                          ? 'Tetapkan limit bulanan'
                          : usage.isOver
                            ? `Melebihi ${formatterIDR.format(Math.abs(usage.remaining))}`
                            : `Sisa ${formatterIDR.format(usage.remaining)}`}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })}
        </div>
      </div>

      <AddBudgetModal
        isOpen={isAddBudgetModalOpen}
        onClose={() => setIsAddBudgetModalOpen(false)}
        budgets={budgets}
        transactions={transactions}
        masterCategories={masterCategories}
        onAddBudgetCategory={onAddBudgetCategory}
      />

      {isFocusModeActive && isFocusModalOpen && focusAlertCategories.length > 0 && (
        <div className="fixed inset-0 bg-slate-950/60 flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white border border-rose-300 rounded-xl max-w-lg w-full shadow-lg overflow-hidden space-y-0">
            <div className="p-5 bg-rose-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-white/15 rounded-xl border border-white/25">
                  <ShieldAlert className="h-6 w-6 text-white" />
                </div>
                <div>
                  <h3 className="font-bold text-base flex items-center gap-2">
                    Peringatan Batas Anggaran (90%)
                  </h3>
                  <p className="text-xs text-rose-100 font-medium">
                    {focusAlertCategories.length} kategori sudah terpakai &ge;90% dari batas anggaran.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsFocusModalOpen(false)}
                className="p-2 max-sm:min-h-[44px] max-sm:min-w-[44px] flex items-center justify-center bg-white/10 hover:bg-white/20 text-white rounded-lg transition cursor-pointer"
                title="Tutup Pop-up Peringatan"
              >
                <AlertTriangle className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 max-h-[60vh] overflow-y-auto">
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 font-medium leading-relaxed">
                <strong>Perhatian Keuangan:</strong> Alert Batas 90% aktif dan mendeteksi bahwa pengeluaran pada kategori di bawah ini telah mendekati atau melampaui <strong>90% batas limit anggaran bulanan</strong>. Mohon batasi transaksi tambahan agar tidak membengkak.
              </div>

              <div className="space-y-3">
                {focusAlertCategories.map((cat, idx) => (
                  <div
                    key={idx}
                    className={`p-4 rounded-xl border transition space-y-2.5 ${
                      cat.percentage >= 100
                        ? 'bg-rose-50/80 border-rose-300'
                        : 'bg-amber-50/80 border-amber-300'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="font-extrabold text-sm text-slate-900">{cat.category}</h4>
                        <span className="text-xs font-semibold text-slate-600">
                          Limit: {formatterIDR.format(cat.limit)}
                        </span>
                      </div>

                      <span
                        className={`px-2.5 py-1 rounded-md text-xs font-bold border ${
                          cat.percentage >= 100
                            ? 'bg-rose-700 text-white border-rose-800'
                            : 'bg-amber-700 text-white border-amber-800'
                        }`}
                      >
                        {cat.percentage}% {cat.percentage >= 100 ? 'Melebihi Limit' : 'Kritis'}
                      </span>
                    </div>

                    <div className="w-full bg-slate-200 h-2.5 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          cat.percentage >= 100 ? 'bg-rose-600' : 'bg-amber-600'
                        }`}
                        style={{ width: `${Math.min(100, cat.percentage)}%` }}
                      ></div>
                    </div>

                    <div className="flex items-center justify-between text-xs font-bold pt-1">
                      <span className="text-slate-700">
                        Terpakai: <strong className="font-mono text-slate-900">{formatterIDR.format(cat.actualSpent)}</strong>
                      </span>
                      <span className={cat.remaining < 0 ? 'text-rose-700' : 'text-amber-700'}>
                        {cat.remaining < 0
                          ? `Over -${formatterIDR.format(Math.abs(cat.remaining))}`
                          : `Sisa Hanya ${formatterIDR.format(cat.remaining)}`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="p-4 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setIsFocusModeActive(false)}
                className="text-xs font-bold text-slate-600 hover:text-slate-900 underline cursor-pointer max-sm:min-h-[44px]"
              >
                Nonaktifkan Alert Batas 90%
              </button>

              <button
                type="button"
                onClick={() => setIsFocusModalOpen(false)}
                className="w-full sm:w-auto px-6 py-2.5 max-sm:min-h-[44px] bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs rounded-xl transition cursor-pointer flex items-center justify-center gap-2"
              >
                <CheckCircle2 className="h-4 w-4" />
                Saya Mengerti &amp; Mengontrol Pengeluaran
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

