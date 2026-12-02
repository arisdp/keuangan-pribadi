import { Debt, Transaction } from '../types';
import { normalizeAbsAmount, normalizeDebtPaymentBreakdown, parseLocalDate, toLocalYYYYMMDD } from './accountingEngine';

export interface EffectiveDebtAssessment {
  id: string;
  name: string;
  category: string;
  balance: number;
  nominalApr: number;
  effectiveApr: number;
  aprMethodNote: string;
  interestTier: 'high' | 'medium' | 'low';
  interestTierLabel: 'Bunga Tinggi' | 'Bunga Menengah' | 'Bunga Rendah';
  monthlyInterestCost: number;
  minPayment: number;
  purpose: string;
  isKpr: boolean;
  kprScheme?: Debt['kprScheme'];
  rankByEffectiveApr: number;
}

export interface DebtInterestCategorizationSummary {
  assessments: EffectiveDebtAssessment[];
  highestEffectiveDebt: EffectiveDebtAssessment | null;
  totalMonthlyInterestBurn: number;
  highCount: number;
  mediumCount: number;
  lowCount: number;
}

export function computeEffectiveAprForDebt(debt: Debt): {
  effectiveApr: number;
  aprMethodNote: string;
} {
  const nominal = Math.max(0, Number(debt.interestRate) || 0);
  const isKpr = debt.category === 'KPR / Properti' || Boolean(debt.kprScheme) || /\bkpr\b/i.test(debt.name || '');

  if (debt.kprScheme === 'flat') {
    const n = Math.max(12, Math.round(debt.tenorMonths || 12));
    const effective = nominal > 0 ? Number(((2 * n * nominal) / (n + 1)).toFixed(2)) : 0;
    return {
      effectiveApr: effective,
      aprMethodNote: `Konversi bunga flat ${nominal.toFixed(1)}% (${Math.round(n / 12)} thn) → ~${effective.toFixed(1)}% efektif`,
    };
  }

  if (debt.kprScheme === 'tiered') {
    const fixedRate = Math.max(0, Number(debt.fixedRate ?? nominal) || 0);
    const floatingRate = Math.max(0, Number(debt.floatingRate ?? fixedRate) || 0);
    const totalYears = Math.max(1, Math.round((debt.tenorMonths || 180) / 12));
    const fixedYears = Math.min(totalYears, Math.max(1, Number(debt.fixedYears || 3) || 3));
    const weighted =
      totalYears > fixedYears
        ? (fixedRate * fixedYears + floatingRate * (totalYears - fixedYears)) / totalYears
        : fixedRate;
    const effective = Number(Math.max(nominal, weighted).toFixed(2));
    return {
      effectiveApr: effective,
      aprMethodNote: `Berjenjang ${fixedRate.toFixed(1)}% (${fixedYears} thn) → ${floatingRate.toFixed(1)}% floating`,
    };
  }

  if (isKpr) {
    return {
      effectiveApr: Number(nominal.toFixed(2)),
      aprMethodNote: 'Anuitas efektif KPR',
    };
  }

  if (debt.category === 'Kartu Kredit' || debt.category === 'PayLater') {
    return {
      effectiveApr: Number(nominal.toFixed(2)),
      aprMethodNote: 'Bunga bergulir (revolving) tahunan',
    };
  }

  return {
    effectiveApr: Number(nominal.toFixed(2)),
    aprMethodNote: 'APR efektif tahunan',
  };
}

export function categorizeActiveDebtsByEffectiveInterest(
  debts: Debt[]
): DebtInterestCategorizationSummary {
  const active = (debts || []).filter((d) => normalizeAbsAmount(d.balance) > 0);
  if (active.length === 0) {
    return {
      assessments: [],
      highestEffectiveDebt: null,
      totalMonthlyInterestBurn: 0,
      highCount: 0,
      mediumCount: 0,
      lowCount: 0,
    };
  }

  const raw = active.map((debt) => {
    const balance = normalizeAbsAmount(debt.balance);
    const nominalApr = Math.max(0, Number(debt.interestRate) || 0);
    const { effectiveApr, aprMethodNote } = computeEffectiveAprForDebt(debt);
    const monthlyInterestCost = Math.round((balance * (effectiveApr / 100)) / 12);
    const isKpr =
      debt.category === 'KPR / Properti' ||
      Boolean(debt.kprScheme) ||
      /\bkpr\b/i.test(debt.name || '');

    let interestTier: EffectiveDebtAssessment['interestTier'] = 'low';
    let interestTierLabel: EffectiveDebtAssessment['interestTierLabel'] = 'Bunga Rendah';
    if (effectiveApr >= 18) {
      interestTier = 'high';
      interestTierLabel = 'Bunga Tinggi';
    } else if (effectiveApr >= 10) {
      interestTier = 'medium';
      interestTierLabel = 'Bunga Menengah';
    }

    return {
      id: debt.id,
      name: debt.name,
      category: debt.category || (isKpr ? 'KPR / Properti' : 'Pinjaman'),
      balance,
      nominalApr,
      effectiveApr,
      aprMethodNote,
      interestTier,
      interestTierLabel,
      monthlyInterestCost,
      minPayment: normalizeAbsAmount(debt.minPayment),
      purpose: debt.purpose || 'consumptive',
      isKpr,
      kprScheme: debt.kprScheme,
      rankByEffectiveApr: 0,
    };
  });

  raw.sort(
    (a, b) =>
      b.effectiveApr - a.effectiveApr ||
      b.monthlyInterestCost - a.monthlyInterestCost ||
      b.balance - a.balance ||
      a.name.localeCompare(b.name)
  );

  const assessments = raw.map((item, idx) => ({
    ...item,
    rankByEffectiveApr: idx + 1,
  }));

  const totalMonthlyInterestBurn = assessments.reduce(
    (sum, item) => sum + item.monthlyInterestCost,
    0
  );

  return {
    assessments,
    highestEffectiveDebt: assessments[0] || null,
    totalMonthlyInterestBurn,
    highCount: assessments.filter((a) => a.interestTier === 'high').length,
    mediumCount: assessments.filter((a) => a.interestTier === 'medium').length,
    lowCount: assessments.filter((a) => a.interestTier === 'low').length,
  };
}

export type LoanTrendHorizon = '12m' | '36m' | 'payoff';
export type LoanTrendScenario = 'baseline' | 'whatif';

export interface LoanTrendSeriesMeta {
  debtId: string;
  key: string;
  name: string;
  color: string;
  currentBalance: number;
  effectiveApr: number;
  payoffMonths: number;
  hasHistory: boolean;
}

export interface LoanBalanceTimelineResult {
  points: Array<Record<string, string | number | boolean>>;
  series: LoanTrendSeriesMeta[];
  currentMarkerLabel: string;
  hasHistoricalTransactions: boolean;
  totalCurrentBalance: number;
  projectedZeroMonthLabel: string;
}

const LINE_COLORS = [
  '#e11d48', // rose-600
  '#2563eb', // blue-600
  '#d97706', // amber-600
  '#059669', // emerald-600
  '#7c3aed', // violet-600
  '#0891b2', // cyan-600
  '#db2777', // pink-600
  '#4f46e5', // indigo-600
];

const SHORT_MONTHS_ID = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function formatMonthOffsetLabel(baseYear: number, baseMonthIndex: number, offset: number): {
  monthKey: string;
  label: string;
} {
  const d = new Date(baseYear, baseMonthIndex + offset, 1);
  const y = d.getFullYear();
  const m = d.getMonth();
  const monthKey = `${y}-${String(m + 1).padStart(2, '0')}`;
  const shortYear = String(y).slice(-2);
  const label = offset === 0 ? `${SHORT_MONTHS_ID[m]} '${shortYear} (Kini)` : `${SHORT_MONTHS_ID[m]} '${shortYear}`;
  return { monthKey, label };
}

function getMonthIndexDiff(fromYYYYMM: string, toYear: number, toMonthZeroIndexed: number): number {
  const parts = fromYYYYMM.split('-');
  const y = Number(parts[0]);
  const m = Number(parts[1]) - 1;
  if (!Number.isFinite(y) || !Number.isFinite(m)) return 0;
  return (y - toYear) * 12 + (m - toMonthZeroIndexed);
}

export function buildActiveLoansBalanceTimeline(params: {
  activeDebts: Debt[];
  transactions: Transaction[];
  horizonMode: LoanTrendHorizon;
  scenario: LoanTrendScenario;
  extraMonthly?: number;
  lumpSum?: number;
  strategy?: 'avalanche' | 'snowball';
  selectedDebtId?: string;
}): LoanBalanceTimelineResult {
  const {
    activeDebts,
    transactions = [],
    horizonMode,
    scenario,
    extraMonthly = 0,
    lumpSum = 0,
    strategy = 'avalanche',
    selectedDebtId = 'all',
  } = params;

  const filteredDebts = (activeDebts || []).filter((d) => {
    const bal = normalizeAbsAmount(d.balance);
    if (bal <= 0) return false;
    if (selectedDebtId && selectedDebtId !== 'all') {
      return d.id === selectedDebtId;
    }
    return true;
  });

  const now = new Date();
  const curYear = now.getFullYear();
  const curMonth = now.getMonth();
  const currentMarker = formatMonthOffsetLabel(curYear, curMonth, 0);

  if (filteredDebts.length === 0) {
    return {
      points: [],
      series: [],
      currentMarkerLabel: currentMarker.label,
      hasHistoricalTransactions: false,
      totalCurrentBalance: 0,
      projectedZeroMonthLabel: '-',
    };
  }

  // 1. Reconstruct historical month-end deltas per debt from transactions
  const historyMapByDebt = new Map<string, Map<number, number>>();
  const hasHistoryByDebt = new Map<string, boolean>();
  let earliestOffset = 0;

  filteredDebts.forEach((debt) => {
    const currentBal = normalizeAbsAmount(debt.balance);
    const netChangeByMonth = new Map<number, number>();
    let debtEarliestOffset = 0;
    let foundTx = false;

    const matchingTxs = transactions.filter((tx) => {
      if (!tx || !tx.date) return false;
      if (tx.linkedDebtId === debt.id) return true;
      if (debt.id.startsWith('acc-debt-')) {
        const rawAccId = debt.id.slice('acc-debt-'.length);
        if (tx.accountId === rawAccId && !tx.isAdjustment) return true;
      }
      return false;
    });

    matchingTxs.forEach((tx) => {
      const parsed = parseLocalDate(tx.date) || new Date(tx.date);
      if (Number.isNaN(parsed.getTime())) return;
      const ym = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
      const offset = getMonthIndexDiff(ym, curYear, curMonth);
      if (offset > 0) return; // ignore future-dated
      const clampedOffset = Math.max(-11, offset);
      if (offset < 0) foundTx = true;
      if (clampedOffset < debtEarliestOffset) debtEarliestOffset = clampedOffset;

      let delta = 0;
      if (debt.id.startsWith('acc-debt-') && tx.accountId === debt.id.slice('acc-debt-'.length)) {
        // Expense on credit card increases debt; payment decreases debt
        delta = tx.type === 'expense' ? normalizeAbsAmount(tx.amount) : -normalizeAbsAmount(tx.amount);
      } else if (tx.linkedDebtAction === 'pay') {
        const principal = tx.linkedKprBreakdown
          ? normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown).principalPart
          : normalizeAbsAmount(tx.amount);
        delta = -principal;
      } else if (tx.linkedDebtAction === 'create') {
        delta = normalizeAbsAmount(tx.amount);
      } else if (tx.isAdjustment && tx.adjustmentType === 'debt_interest_accrual') {
        delta = normalizeAbsAmount(tx.amount);
      }

      netChangeByMonth.set(offset, (netChangeByMonth.get(offset) || 0) + delta);
    });

    if (debt.startDate) {
      const startParsed = parseLocalDate(debt.startDate);
      if (startParsed) {
        const ym = toLocalYYYYMMDD(startParsed).slice(0, 7);
        const startOffset = Math.max(-11, Math.min(0, getMonthIndexDiff(ym, curYear, curMonth)));
        if (startOffset < debtEarliestOffset) debtEarliestOffset = startOffset;
      }
    }

    // Reconstruct month-end balance for offsets [earliest .. 0] walking backwards from currentBal
    const balanceAtOffset = new Map<number, number>();
    let runningEndBal = currentBal;
    balanceAtOffset.set(0, runningEndBal);

    for (let m = 0; m > debtEarliestOffset; m--) {
      const changeDuringMonthM = netChangeByMonth.get(m) || 0;
      const endOfPrevMonth = Math.max(0, Math.round(runningEndBal - changeDuringMonthM));
      balanceAtOffset.set(m - 1, endOfPrevMonth);
      runningEndBal = endOfPrevMonth;
    }

    if (debtEarliestOffset < earliestOffset) {
      earliestOffset = debtEarliestOffset;
    }
    historyMapByDebt.set(debt.id, balanceAtOffset);
    hasHistoryByDebt.set(debt.id, foundTx || debtEarliestOffset < 0);
  });

  // Backfill earlier offsets for debts that started later (so all series cover earliestOffset..0 cleanly)
  filteredDebts.forEach((debt) => {
    const map = historyMapByDebt.get(debt.id)!;
    let firstDefined = 0;
    for (let m = earliestOffset; m <= 0; m++) {
      if (map.has(m)) {
        firstDefined = m;
        break;
      }
    }
    const firstVal = map.get(firstDefined) ?? normalizeAbsAmount(debt.balance);
    for (let m = earliestOffset; m < firstDefined; m++) {
      map.set(m, firstVal);
    }
  });

  // 2. Project forward month-by-month up to 360 months (30 yrs)
  const totalBalance = filteredDebts.reduce((s, d) => s + normalizeAbsAmount(d.balance), 0);
  const maxProjectionCap = horizonMode === '12m' ? 12 : horizonMode === '36m' ? 36 : 360;

  type SimState = {
    debt: Debt;
    balance: number;
    effectiveApr: number;
    minPayment: number;
    payoffMonth: number;
  };

  const simStates: SimState[] = filteredDebts.map((debt) => {
    const bal = normalizeAbsAmount(debt.balance);
    const { effectiveApr } = computeEffectiveAprForDebt(debt);
    const monthlyRate = effectiveApr > 0 ? effectiveApr / 100 / 12 : 0;
    const minPay = Math.max(normalizeAbsAmount(debt.minPayment), bal * monthlyRate + 10000);
    const share = totalBalance > 0 ? bal / totalBalance : 1 / filteredDebts.length;
    const initialLump = scenario === 'whatif' ? Math.min(bal, Math.max(0, lumpSum) * share) : 0;
    return {
      debt,
      balance: Math.max(0, bal - initialLump),
      effectiveApr,
      minPayment: minPay,
      payoffMonth: bal - initialLump <= 0 ? 0 : -1,
    };
  });

  // Sort priority order for snowball/avalanche rollover when scenario === 'whatif'
  const priorityOrder = [...simStates].sort((a, b) => {
    if (strategy === 'snowball') {
      return a.balance - b.balance || b.effectiveApr - a.effectiveApr;
    }
    return b.effectiveApr - a.effectiveApr || a.balance - b.balance;
  });

  const projByDebt = new Map<string, number[]>();
  simStates.forEach((s) => projByDebt.set(s.debt.id, [Math.round(normalizeAbsAmount(s.debt.balance))]));

  const totalMinimumBudget = simStates.reduce((sum, s) => sum + s.minPayment, 0);
  const extraPoolBase = scenario === 'whatif' ? Math.max(0, extraMonthly) : 0;

  let m = 0;
  while (m < 360 && simStates.some((s) => s.balance > 0.5)) {
    m++;
    // Accrue interest first
    simStates.forEach((s) => {
      if (s.balance > 0) {
        const monthlyRate = s.effectiveApr > 0 ? s.effectiveApr / 100 / 12 : 0;
        s.balance += s.balance * monthlyRate;
      }
    });

    if (scenario === 'baseline') {
      simStates.forEach((s) => {
        if (s.balance > 0) {
          const pay = Math.min(s.balance, s.minPayment);
          s.balance = Math.max(0, s.balance - pay);
          if (s.balance <= 0.5) {
            s.balance = 0;
            if (s.payoffMonth === -1) s.payoffMonth = m;
          }
        }
        projByDebt.get(s.debt.id)!.push(Math.round(s.balance));
      });
    } else {
      let availablePool = totalMinimumBudget + extraPoolBase;
      // Pay minimum on active loans first
      simStates.forEach((s) => {
        if (s.balance > 0) {
          const pay = Math.min(s.balance, s.minPayment, availablePool);
          s.balance = Math.max(0, s.balance - pay);
          availablePool = Math.max(0, availablePool - pay);
          if (s.balance <= 0.5) {
            s.balance = 0;
            if (s.payoffMonth === -1) s.payoffMonth = m;
          }
        }
      });
      // Roll remaining extra pool onto top-priority active debt
      if (availablePool > 0) {
        for (const target of priorityOrder) {
          if (availablePool <= 0) break;
          if (target.balance > 0) {
            const extraPay = Math.min(target.balance, availablePool);
            target.balance = Math.max(0, target.balance - extraPay);
            availablePool = Math.max(0, availablePool - extraPay);
            if (target.balance <= 0.5) {
              target.balance = 0;
              if (target.payoffMonth === -1) target.payoffMonth = m;
            }
          }
        }
      }
      simStates.forEach((s) => {
        projByDebt.get(s.debt.id)!.push(Math.round(s.balance));
      });
    }
  }

  simStates.forEach((s) => {
    if (s.payoffMonth === -1) {
      s.payoffMonth = s.balance <= 0.5 ? m : 360;
    }
  });

  const maxPayoffMonth = Math.max(...simStates.map((s) => s.payoffMonth), 1);
  const futureMonthsToPlot =
    horizonMode === 'payoff' ? Math.min(360, maxPayoffMonth) : maxProjectionCap;

  // Build full offset sequence, sampling future points evenly if horizon is long (> 36 months)
  const offsetsToInclude: number[] = [];
  for (let o = earliestOffset; o <= 0; o++) {
    offsetsToInclude.push(o);
  }

  if (futureMonthsToPlot <= 36) {
    for (let o = 1; o <= futureMonthsToPlot; o++) {
      offsetsToInclude.push(o);
    }
  } else {
    const step = Math.ceil(futureMonthsToPlot / 30);
    for (let o = step; o < futureMonthsToPlot; o += step) {
      offsetsToInclude.push(o);
    }
    if (offsetsToInclude[offsetsToInclude.length - 1] !== futureMonthsToPlot) {
      offsetsToInclude.push(futureMonthsToPlot);
    }
  }

  const series: LoanTrendSeriesMeta[] = simStates.map((s, idx) => ({
    debtId: s.debt.id,
    key: `loan_${idx}`,
    name: s.debt.name,
    color: LINE_COLORS[idx % LINE_COLORS.length],
    currentBalance: normalizeAbsAmount(s.debt.balance),
    effectiveApr: s.effectiveApr,
    payoffMonths: s.payoffMonth,
    hasHistory: Boolean(hasHistoryByDebt.get(s.debt.id)),
  }));

  const points = offsetsToInclude.map((offset) => {
    const { monthKey, label } = formatMonthOffsetLabel(curYear, curMonth, offset);
    const point: Record<string, string | number | boolean> = {
      monthKey,
      label,
      offset,
      phase: offset < 0 ? 'history' : offset === 0 ? 'current' : 'projection',
    };

    series.forEach((meta) => {
      if (offset <= 0) {
        const histVal = historyMapByDebt.get(meta.debtId)?.get(offset) ?? meta.currentBalance;
        point[meta.key] = Math.round(histVal);
      } else {
        const projArr = projByDebt.get(meta.debtId) || [];
        const val = offset < projArr.length ? projArr[offset] : 0;
        point[meta.key] = Math.round(val);
      }
    });

    return point;
  });

  const zeroMeta = formatMonthOffsetLabel(curYear, curMonth, maxPayoffMonth);

  return {
    points,
    series,
    currentMarkerLabel: currentMarker.label,
    hasHistoricalTransactions: Array.from(hasHistoryByDebt.values()).some(Boolean),
    totalCurrentBalance: Math.round(totalBalance),
    projectedZeroMonthLabel:
      maxPayoffMonth >= 360 ? `> 30 Tahun (${zeroMeta.label})` : zeroMeta.label,
  };
}
