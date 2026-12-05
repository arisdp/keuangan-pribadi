import { Debt, EmergencyFundConfig, Transaction } from '../types';
import {
  isOperatingExpense,
  isOperatingIncome,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  parseLocalDate,
  toLocalYYYYMMDD,
} from './accountingEngine';
import { getLoanProviderPreset } from './loanProviderPresets';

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

/**
 * Exact actuarial conversion from annual flat rate to effective annual APR (%)
 * via bisection solving PV(r_m, n, pmt) = 1 where pmt = (1 + flat * (n/12)) / n.
 */
export function solveFlatToEffectiveApr(flatAnnualPct: number, tenorMonths: number): number {
  const flat = Math.max(0, Number(flatAnnualPct) || 0);
  const n = Math.max(1, Math.round(Number(tenorMonths) || 12));
  if (flat <= 0) return 0;
  if (n === 1) return Number(flat.toFixed(2));
  const pmt = (1 + (flat / 100) * (n / 12)) / n;
  let lo = 1e-9;
  let hi = 2.0; // 2400% APR upper bound
  for (let iter = 0; iter < 50; iter++) {
    const mid = (lo + hi) / 2;
    const pv = pmt * ((1 - Math.pow(1 + mid, -n)) / mid);
    if (pv > 1) lo = mid;
    else hi = mid;
  }
  return Number((((lo + hi) / 2) * 12 * 100).toFixed(2));
}

export function computeEffectiveAprForDebt(debt: Debt): {
  effectiveApr: number;
  aprMethodNote: string;
} {
  const nominal = Math.max(0, Number(debt.interestRate) || 0);
  const isKpr = debt.category === 'KPR / Properti' || Boolean(debt.kprScheme) || /\bkpr\b/i.test(debt.name || '');

  if (debt.kprScheme === 'flat') {
    const flatNominal = Math.max(0, Number(debt.fixedRate ?? debt.interestRate) || 0);
    const n = Math.max(12, Math.round(debt.tenorMonths || 12));
    const effective = solveFlatToEffectiveApr(flatNominal, n);
    return {
      effectiveApr: effective,
      aprMethodNote: `Konversi bunga flat ${flatNominal.toFixed(1)}% (${Math.round(n / 12)} thn) → ${effective.toFixed(2)}% efektif (IRR)`,
    };
  }

  if (debt.kprScheme === 'tiered') {
    const fixedRate = Math.max(0, Number(debt.fixedRate ?? nominal) || 0);
    const floatingRate = Math.max(0, Number(debt.floatingRate ?? fixedRate) || 0);
    const totalYears = Math.max(1, Math.round((debt.tenorMonths || 180) / 12));
    const rawFixedYears = debt.fixedYears !== undefined && debt.fixedYears !== null ? Number(debt.fixedYears) : 3;
    const fixedYears = Math.min(totalYears, Math.max(0, Number.isFinite(rawFixedYears) ? rawFixedYears : 3));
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

  if (debt.loanProviderId && debt.loanProviderId !== 'custom') {
    const preset = getLoanProviderPreset(debt.loanProviderId);
    const flatMonthly = Number(debt.monthlyFlatRatePct ?? 0);
    const tenorLabel = debt.tenorMonths ? `${debt.tenorMonths}x` : 'cicilan';
    return {
      effectiveApr: Number(nominal.toFixed(2)),
      aprMethodNote:
        flatMonthly > 0
          ? `${preset.shortLabel} · Flat ${flatMonthly.toFixed(2)}%/bln (${tenorLabel})`
          : `${preset.shortLabel} · Tenor ${tenorLabel}`,
    };
  }

  if (debt.category === 'Kartu Kredit' || debt.category === 'PayLater' || debt.category === 'PayLater / Fintech') {
    return {
      effectiveApr: Number(nominal.toFixed(2)),
      aprMethodNote: 'Bunga bergulir / cicilan tahunan',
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

    const isCreditDebt =
      debt.id.startsWith('acc-debt-') ||
      debt.category === 'Kartu Kredit' ||
      debt.category === 'PayLater' ||
      debt.category === 'PayLater / Fintech';
    const rawAccId = debt.id.startsWith('acc-debt-') ? debt.id.slice('acc-debt-'.length) : debt.id;
    const creditPayLinkedId = debt.id.startsWith('acc-debt-') ? debt.id : `acc-debt-${debt.id}`;

    const matchingTxs = transactions.filter((tx) => {
      if (!tx || !tx.date) return false;
      if (tx.linkedDebtId === debt.id || (isCreditDebt && tx.linkedDebtId === creditPayLinkedId)) {
        return true;
      }
      if (isCreditDebt && tx.accountId === rawAccId && !tx.isAdjustment) {
        return true;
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
      if (isCreditDebt && tx.accountId === rawAccId) {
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

  // Backfill earlier offsets for debts that started later:
  // Jika debt memiliki startDate setelah earliestOffset, bulan sebelum pencairan bernilai 0 (belum ada utang).
  filteredDebts.forEach((debt) => {
    const map = historyMapByDebt.get(debt.id)!;
    let firstDefined = 0;
    for (let m = earliestOffset; m <= 0; m++) {
      if (map.has(m)) {
        firstDefined = m;
        break;
      }
    }
    let startOffset: number | null = null;
    if (debt.startDate) {
      const sp = parseLocalDate(debt.startDate);
      if (sp) {
        startOffset = getMonthIndexDiff(toLocalYYYYMMDD(sp).slice(0, 7), curYear, curMonth);
      }
    }
    const firstVal = map.get(firstDefined) ?? normalizeAbsAmount(debt.balance);
    for (let m = earliestOffset; m < firstDefined; m++) {
      map.set(m, startOffset !== null && m < startOffset ? 0 : firstVal);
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

  const maxPayoffMonth = Math.max(...simStates.map((s) => s.payoffMonth), 0);
  const futureMonthsToPlot =
    horizonMode === 'payoff' ? Math.min(360, Math.max(1, maxPayoffMonth)) : maxProjectionCap;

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

export interface DebtCategorySliceItem {
  id: string;
  name: string;
  balance: number;
  effectiveApr: number;
  minPayment: number;
  shareWithinCategoryPct: number;
}

export interface DebtCategorySlice {
  category: string;
  color: string;
  balance: number;
  percentage: number;
  count: number;
  weightedApr: number;
  items: DebtCategorySliceItem[];
}

export interface DebtCategoryCompositionResult {
  totalBalance: number;
  totalCount: number;
  slices: DebtCategorySlice[];
}

const DEBT_CATEGORY_META: Record<string, { label: string; color: string }> = {
  kpr: { label: 'KPR / Properti', color: '#4f46e5' },
  creditCard: { label: 'Kartu Kredit', color: '#e11d48' },
  paylater: { label: 'PayLater', color: '#d97706' },
  bankLoan: { label: 'Pinjaman Bank / KTA', color: '#2563eb' },
  vehicle: { label: 'Cicilan Kendaraan', color: '#059669' },
  other: { label: 'Pinjaman Lainnya', color: '#64748b' },
};

export function normalizeDebtCategoryKey(debt: Debt): keyof typeof DEBT_CATEGORY_META {
  const cat = (debt.category || '').toLowerCase();
  const name = (debt.name || '').toLowerCase();

  if (cat.includes('kpr') || cat.includes('properti') || Boolean(debt.kprScheme) || /\bkpr\b/.test(name)) {
    return 'kpr';
  }
  if (cat.includes('kartu kredit') || cat.includes('credit card')) {
    return 'creditCard';
  }
  if (cat.includes('paylater') || cat.includes('pay later') || cat.includes('fintech')) {
    return 'paylater';
  }
  if (cat.includes('kendaraan') || cat.includes('mobil') || cat.includes('motor') || cat.includes('leasing')) {
    return 'vehicle';
  }
  if (cat.includes('bank') || cat.includes('kta') || cat.includes('personal') || cat.includes('kredit')) {
    return 'bankLoan';
  }
  return 'other';
}

export function buildDebtCategoryComposition(activeDebts: Debt[]): DebtCategoryCompositionResult {
  const valid = (activeDebts || []).filter((d) => normalizeAbsAmount(d.balance) > 0);
  if (valid.length === 0) {
    return {
      totalBalance: 0,
      totalCount: 0,
      slices: [],
    };
  }

  const totalBalance = valid.reduce((sum, d) => sum + normalizeAbsAmount(d.balance), 0);
  const grouped = new Map<
    keyof typeof DEBT_CATEGORY_META,
    {
      balance: number;
      weightedAprNumerator: number;
      items: Array<{ id: string; name: string; balance: number; effectiveApr: number; minPayment: number }>;
    }
  >();

  valid.forEach((debt) => {
    const key = normalizeDebtCategoryKey(debt);
    const bal = normalizeAbsAmount(debt.balance);
    const { effectiveApr } = computeEffectiveAprForDebt(debt);
    const entry = grouped.get(key) || {
      balance: 0,
      weightedAprNumerator: 0,
      items: [],
    };
    entry.balance += bal;
    entry.weightedAprNumerator += bal * effectiveApr;
    entry.items.push({
      id: debt.id,
      name: debt.name,
      balance: bal,
      effectiveApr,
      minPayment: normalizeAbsAmount(debt.minPayment),
    });
    grouped.set(key, entry);
  });

  const slices: DebtCategorySlice[] = Array.from(grouped.entries())
    .map(([key, bucket]) => {
      const meta = DEBT_CATEGORY_META[key];
      const sortedItems = bucket.items
        .sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name))
        .map((item) => ({
          ...item,
          shareWithinCategoryPct:
            bucket.balance > 0 ? Number(((item.balance / bucket.balance) * 100).toFixed(1)) : 0,
        }));
      return {
        category: meta.label,
        color: meta.color,
        balance: Math.round(bucket.balance),
        percentage: totalBalance > 0 ? Number(((bucket.balance / totalBalance) * 100).toFixed(1)) : 0,
        count: sortedItems.length,
        weightedApr:
          bucket.balance > 0
            ? Number((bucket.weightedAprNumerator / bucket.balance).toFixed(2))
            : 0,
        items: sortedItems,
      };
    })
    .sort((a, b) => b.balance - a.balance);

  return {
    totalBalance: Math.round(totalBalance),
    totalCount: valid.length,
    slices,
  };
}

export type KprWhatIfLockMode = 'fixed-payment' | 'fixed-tenor';

export interface KprRateComparisonPoint {
  year: number;
  yearLabel: string;
  baselineBalance: number;
  simulatedBalance: number;
}

export interface KprInterestWhatIfResult {
  principal: number;
  baselineRate: number;
  simulatedRate: number;
  rateDelta: number;
  lockMode: KprWhatIfLockMode;
  baselineMonths: number;
  simulatedMonths: number;
  monthsDelta: number;
  baselineMonthlyPayment: number;
  simulatedMonthlyPayment: number;
  monthlyPaymentDelta: number;
  baselineTotalInterest: number;
  simulatedTotalInterest: number;
  interestDelta: number;
  isNegativeAmortization: boolean;
  isCappedAtMaxTenor: boolean;
  minViableMonthlyPayment: number;
  monthlyInterestAtNewRate: number;
  yearlyComparison: KprRateComparisonPoint[];
}

function calcAnnuityMonthly(principal: number, annualRatePct: number, months: number): number {
  if (principal <= 0 || months <= 0) return 0;
  if (annualRatePct <= 0) return principal / months;
  const r = annualRatePct / 100 / 12;
  const factor = Math.pow(1 + r, months);
  return (principal * (r * factor)) / (factor - 1);
}

function runFixedPaymentTrajectory(
  principal: number,
  annualRatePct: number,
  monthlyPayment: number,
  maxMonths = 600
): {
  months: number;
  totalInterest: number;
  yearlyBalances: number[];
  isNegativeAmortization: boolean;
  isCapped: boolean;
} {
  const r = Math.max(0, annualRatePct) / 100 / 12;
  if (principal <= 0) {
    return {
      months: 0,
      totalInterest: 0,
      yearlyBalances: [0],
      isNegativeAmortization: false,
      isCapped: false,
    };
  }

  const firstMonthInterest = principal * r;
  if (monthlyPayment <= firstMonthInterest + 1) {
    // Negative amortization: payment does not cover interest
    const yearlyBalances: number[] = [Math.round(principal)];
    let bal = principal;
    for (let y = 1; y <= 15; y++) {
      for (let m = 0; m < 12; m++) {
        const interest = bal * r;
        bal = bal + interest - monthlyPayment;
      }
      yearlyBalances.push(Math.round(bal));
    }
    return {
      months: maxMonths,
      totalInterest: Math.round(firstMonthInterest * maxMonths),
      yearlyBalances,
      isNegativeAmortization: true,
      isCapped: true,
    };
  }

  let rem = principal;
  let month = 0;
  let totalInterest = 0;
  const yearlyBalances: number[] = [Math.round(principal)];

  while (rem > 0.5 && month < maxMonths) {
    month++;
    const interest = rem * r;
    const principalPaid = Math.min(rem, Math.max(0, monthlyPayment - interest));
    rem = Math.max(0, rem - principalPaid);
    totalInterest += interest;
    if (month % 12 === 0 || rem <= 0.5) {
      yearlyBalances.push(Math.round(rem));
    }
  }

  return {
    months: month,
    totalInterest: Math.round(totalInterest),
    yearlyBalances,
    isNegativeAmortization: false,
    isCapped: rem > 0.5,
  };
}

function runFixedTenorTrajectory(
  principal: number,
  annualRatePct: number,
  tenorMonths: number
): {
  monthlyPayment: number;
  totalInterest: number;
  yearlyBalances: number[];
} {
  const safeTenor = Math.max(1, Math.min(480, Math.round(tenorMonths)));
  const payment = calcAnnuityMonthly(principal, annualRatePct, safeTenor);
  const r = Math.max(0, annualRatePct) / 100 / 12;

  let rem = principal;
  let totalInterest = 0;
  const yearlyBalances: number[] = [Math.round(principal)];

  for (let m = 1; m <= safeTenor && rem > 0.5; m++) {
    const interest = rem * r;
    const principalPaid =
      m === safeTenor ? rem : Math.min(rem, Math.max(0, payment - interest));
    rem = Math.max(0, rem - principalPaid);
    totalInterest += interest;
    if (m % 12 === 0 || m === safeTenor || rem <= 0.5) {
      yearlyBalances.push(Math.round(rem));
    }
  }

  return {
    monthlyPayment: Math.round(payment),
    totalInterest: Math.round(totalInterest),
    yearlyBalances,
  };
}

export function simulateKprInterestRateWhatIf(params: {
  principal: number;
  baselineAnnualRate: number;
  baselineTenorMonths: number;
  baselineMonthlyPayment?: number;
  newAnnualRate: number;
  lockMode: KprWhatIfLockMode;
}): KprInterestWhatIfResult {
  const principal = Math.max(0, normalizeAbsAmount(params.principal));
  const baselineRate = Math.max(0, Number(params.baselineAnnualRate) || 0);
  const simulatedRate = Math.max(0, Math.min(35, Number(params.newAnnualRate) || 0));
  const safeBaselineTenor = Math.max(1, Math.min(480, Math.round(params.baselineTenorMonths || 120)));
  const lockMode = params.lockMode;

  const providedPay =
    params.baselineMonthlyPayment && params.baselineMonthlyPayment > 0
      ? params.baselineMonthlyPayment
      : 0;

  const baselineRun = runFixedTenorTrajectory(principal, baselineRate, safeBaselineTenor);
  const effectiveBaselinePayment =
    providedPay > principal * (baselineRate / 100 / 12) + 1
      ? Math.round(providedPay)
      : baselineRun.monthlyPayment;

  const baselineCurveRun =
    providedPay > principal * (baselineRate / 100 / 12) + 1
      ? runFixedPaymentTrajectory(principal, baselineRate, effectiveBaselinePayment, 480)
      : {
          months: safeBaselineTenor,
          totalInterest: baselineRun.totalInterest,
          yearlyBalances: baselineRun.yearlyBalances,
          isNegativeAmortization: false,
          isCapped: false,
        };

  const monthlyInterestAtNewRate = Math.round(principal * (simulatedRate / 100 / 12));
  const minViableMonthlyPayment = Math.ceil(
    calcAnnuityMonthly(principal, simulatedRate, Math.min(420, Math.max(safeBaselineTenor, 360)))
  );

  let simulatedMonths = baselineCurveRun.months;
  let simulatedMonthlyPayment = effectiveBaselinePayment;
  let simulatedTotalInterest = baselineCurveRun.totalInterest;
  let simulatedBalances = baselineCurveRun.yearlyBalances;
  let isNegativeAmortization = false;
  let isCappedAtMaxTenor = false;

  if (lockMode === 'fixed-payment') {
    const simRun = runFixedPaymentTrajectory(
      principal,
      simulatedRate,
      effectiveBaselinePayment,
      600
    );
    simulatedMonths = simRun.months;
    simulatedMonthlyPayment = effectiveBaselinePayment;
    simulatedTotalInterest = simRun.totalInterest;
    simulatedBalances = simRun.yearlyBalances;
    isNegativeAmortization = simRun.isNegativeAmortization;
    isCappedAtMaxTenor = simRun.isCapped;
  } else {
    const simRun = runFixedTenorTrajectory(principal, simulatedRate, baselineCurveRun.months);
    simulatedMonths = baselineCurveRun.months;
    simulatedMonthlyPayment = simRun.monthlyPayment;
    simulatedTotalInterest = simRun.totalInterest;
    simulatedBalances = simRun.yearlyBalances;
  }

  const maxYearsToPlot = Math.min(
    35,
    Math.max(baselineCurveRun.yearlyBalances.length, simulatedBalances.length) - 1
  );

  const yearlyComparison: KprRateComparisonPoint[] = [];
  for (let y = 0; y <= Math.max(1, maxYearsToPlot); y++) {
    const baseVal =
      y < baselineCurveRun.yearlyBalances.length
        ? baselineCurveRun.yearlyBalances[y]
        : 0;
    const simVal =
      y < simulatedBalances.length
        ? simulatedBalances[y]
        : isNegativeAmortization
        ? simulatedBalances[simulatedBalances.length - 1]
        : 0;
    yearlyComparison.push({
      year: y,
      yearLabel: y === 0 ? 'Kini' : `Thn ${y}`,
      baselineBalance: baseVal,
      simulatedBalance: simVal,
    });
  }

  return {
    principal: Math.round(principal),
    baselineRate: Number(baselineRate.toFixed(2)),
    simulatedRate: Number(simulatedRate.toFixed(2)),
    rateDelta: Number((simulatedRate - baselineRate).toFixed(2)),
    lockMode,
    baselineMonths: baselineCurveRun.months,
    simulatedMonths,
    monthsDelta: simulatedMonths - baselineCurveRun.months,
    baselineMonthlyPayment: effectiveBaselinePayment,
    simulatedMonthlyPayment,
    monthlyPaymentDelta: simulatedMonthlyPayment - effectiveBaselinePayment,
    baselineTotalInterest: baselineCurveRun.totalInterest,
    simulatedTotalInterest,
    interestDelta: simulatedTotalInterest - baselineCurveRun.totalInterest,
    isNegativeAmortization,
    isCappedAtMaxTenor,
    minViableMonthlyPayment,
    monthlyInterestAtNewRate,
    yearlyComparison,
  };
}

export type DebtAllocationPosture = 'conservative' | 'balanced' | 'aggressive';

export interface CashflowDebtPosturePlan {
  posture: DebtAllocationPosture;
  label: string;
  sharePct: number;
  description: string;
  recommendedExtraMonthly: number;
  retainedSafetyBuffer: number;
  baselineTotalMonths: number;
  acceleratedTotalMonths: number;
  monthsSaved: number;
  baselineTotalInterest: number;
  acceleratedTotalInterest: number;
  interestSaved: number;
  targetDebtBaselineMonths: number;
  targetDebtAcceleratedMonths: number;
  targetDebtMonthsSaved: number;
}

export interface MonthlyExpenseCategoryAverage {
  category: string;
  monthlyAverage: number;
  sharePct: number;
}

export interface MonthlyCashflowDebtAllocationAnalysis {
  monthsAnalyzed: number;
  periodLabel: string;
  avgMonthlyIncome: number;
  avgMonthlyOperatingExpense: number;
  totalMinDebtPayment: number;
  rawMonthlySurplus: number;
  safetyBufferAmount: number;
  safetyBufferReason: string;
  allocatableSurplus: number;
  emergencyTargetAmount: number;
  emergencyBalance: number;
  emergencyFundedPct: number;
  isEmergencyFundAdequate: boolean;
  cashflowStatus: 'surplus' | 'tight' | 'deficit' | 'no-data';
  highestInterestDebt: EffectiveDebtAssessment | null;
  activeDebtCount: number;
  totalActiveDebtBalance: number;
  defaultRecommendedPosture: DebtAllocationPosture;
  posturePlans: Record<DebtAllocationPosture, CashflowDebtPosturePlan>;
  topExpenseCategories: MonthlyExpenseCategoryAverage[];
}

function roundToCleanAllocationStep(amount: number, maxCap: number): number {
  const safeMax = Math.max(0, Math.floor(maxCap));
  if (amount <= 0 || safeMax <= 0) return 0;
  const step = amount >= 200_000 ? 50_000 : 25_000;
  const rounded = Math.round(amount / step) * step;
  const bounded = Math.min(safeMax, rounded > 0 ? rounded : Math.floor(amount));
  return Math.max(0, bounded);
}

function simulateAvalancheForAllocation(
  assessments: EffectiveDebtAssessment[],
  extraMonthly: number,
  targetDebtId: string | null
): {
  totalMonths: number;
  totalInterest: number;
  targetDebtMonths: number;
} {
  if (assessments.length === 0) {
    return { totalMonths: 0, totalInterest: 0, targetDebtMonths: 0 };
  }

  const ordered = assessments.map((a) => ({
    id: a.id,
    balance: normalizeAbsAmount(a.balance),
    effectiveApr: Math.max(0, a.effectiveApr),
    minPayment: Math.max(
      normalizeAbsAmount(a.minPayment),
      Math.round((normalizeAbsAmount(a.balance) * Math.max(0, a.effectiveApr)) / 100 / 12) + 10_000
    ),
    payoffMonth: 0,
  }));

  const totalBudget =
    ordered.reduce((sum, item) => sum + item.minPayment, 0) + Math.max(0, extraMonthly);
  let month = 0;
  let totalInterest = 0;
  const maxMonths = 360;

  while (month < maxMonths && ordered.some((item) => item.balance > 0.5)) {
    month++;

    for (const item of ordered) {
      if (item.balance > 0) {
        const interest = item.balance * (item.effectiveApr / 100 / 12);
        item.balance += interest;
        totalInterest += interest;
      }
    }

    let paidMinimums = 0;
    for (const item of ordered) {
      if (item.balance > 0) {
        const pay = Math.min(item.balance, item.minPayment);
        item.balance = Math.max(0, item.balance - pay);
        paidMinimums += pay;
        if (item.balance <= 0.5 && item.payoffMonth === 0) {
          item.balance = 0;
          item.payoffMonth = month;
        }
      }
    }

    let extraRemaining = Math.max(0, totalBudget - paidMinimums);
    for (const item of ordered) {
      if (item.balance > 0 && extraRemaining > 0) {
        const pay = Math.min(item.balance, extraRemaining);
        item.balance = Math.max(0, item.balance - pay);
        extraRemaining = Math.max(0, extraRemaining - pay);
        if (item.balance <= 0.5 && item.payoffMonth === 0) {
          item.balance = 0;
          item.payoffMonth = month;
        }
      }
    }
  }

  const targetItem = ordered.find((item) => item.id === targetDebtId);
  return {
    totalMonths: month,
    totalInterest: Math.round(totalInterest),
    targetDebtMonths: targetItem ? targetItem.payoffMonth || month : 0,
  };
}

export function analyzeMonthlyCashflowForDebtAllocation(params: {
  transactions: Transaction[];
  activeDebts: Debt[];
  emergencyConfig?: EmergencyFundConfig;
  emergencyBalance?: number;
}): MonthlyCashflowDebtAllocationAnalysis {
  const { transactions = [], activeDebts = [], emergencyConfig, emergencyBalance = 0 } = params;

  const categorization = categorizeActiveDebtsByEffectiveInterest(activeDebts);
  const highestInterestDebt = categorization.highestEffectiveDebt;
  const totalMinDebtPayment = categorization.assessments.reduce((sum, d) => sum + d.minPayment, 0);
  const totalActiveDebtBalance = categorization.assessments.reduce((sum, d) => sum + d.balance, 0);

  // Aggregate operating income and operating expense by calendar month (YYYY-MM)
  const monthBuckets = new Map<
    string,
    { income: number; expense: number; categories: Map<string, number> }
  >();

  transactions.forEach((tx) => {
    if (!tx?.date) return;
    const isInc = isOperatingIncome(tx);
    const isExp = isOperatingExpense(tx);
    if (!isInc && !isExp) return;
    const parsed = parseLocalDate(tx.date);
    if (!parsed) return;
    const ym = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
    const amt = normalizeAbsAmount(tx.amount);
    if (amt <= 0) return;

    const bucket = monthBuckets.get(ym) || {
      income: 0,
      expense: 0,
      categories: new Map<string, number>(),
    };

    if (isInc) {
      bucket.income += amt;
    } else if (isExp) {
      bucket.expense += amt;
      const cat = String(tx.category || 'Lainnya').trim() || 'Lainnya';
      bucket.categories.set(cat, (bucket.categories.get(cat) || 0) + amt);
    }
    monthBuckets.set(ym, bucket);
  });

  // Use latest up to 3 active calendar months
  const recentMonths = Array.from(monthBuckets.keys())
    .sort((a, b) => b.localeCompare(a))
    .slice(0, 3)
    .sort((a, b) => a.localeCompare(b));

  const monthsAnalyzed = recentMonths.length;
  const formatYM = (ym: string) => {
    const [y, m] = ym.split('-').map(Number);
    const idx = Math.max(0, Math.min(11, (m || 1) - 1));
    return `${SHORT_MONTHS_ID[idx]} ${y}`;
  };

  const periodLabel =
    monthsAnalyzed === 0
      ? 'Belum ada riwayat transaksi'
      : monthsAnalyzed === 1
      ? formatYM(recentMonths[0])
      : `${formatYM(recentMonths[0])} – ${formatYM(recentMonths[recentMonths.length - 1])} (${monthsAnalyzed} bln)`;

  let sumIncome = 0;
  let sumExpense = 0;
  const categoryTotals = new Map<string, number>();

  recentMonths.forEach((ym) => {
    const bucket = monthBuckets.get(ym);
    if (!bucket) return;
    sumIncome += bucket.income;
    sumExpense += bucket.expense;
    bucket.categories.forEach((val, cat) => {
      categoryTotals.set(cat, (categoryTotals.get(cat) || 0) + val);
    });
  });

  const avgMonthlyIncome = monthsAnalyzed > 0 ? Math.round(sumIncome / monthsAnalyzed) : 0;
  const avgMonthlyOperatingExpense = monthsAnalyzed > 0 ? Math.round(sumExpense / monthsAnalyzed) : 0;
  const rawMonthlySurplus = avgMonthlyIncome - avgMonthlyOperatingExpense - totalMinDebtPayment;

  const topExpenseCategories: MonthlyExpenseCategoryAverage[] =
    monthsAnalyzed > 0 && sumExpense > 0
      ? Array.from(categoryTotals.entries())
          .map(([category, total]) => {
            const monthlyAverage = Math.round(total / monthsAnalyzed);
            return {
              category,
              monthlyAverage,
              sharePct: Number(((total / sumExpense) * 100).toFixed(1)),
            };
          })
          .sort((a, b) => b.monthlyAverage - a.monthlyAverage)
          .slice(0, 5)
      : [];

  // Emergency fund adequacy assessment
  const baseMonths =
    emergencyConfig?.jobStability === 'low'
      ? 9
      : emergencyConfig?.jobStability === 'medium'
      ? 6
      : 3;
  const dependentMonths = Math.min(4, Math.max(0, Number(emergencyConfig?.dependents) || 0));
  const targetMonths = Math.min(12, baseMonths + dependentMonths);
  const monthlyExpenseBase = Math.max(
    normalizeAbsAmount(emergencyConfig?.monthlyExpense),
    avgMonthlyOperatingExpense
  );
  const emergencyTargetAmount = Math.round(monthlyExpenseBase * targetMonths);
  const safeEmergencyBalance = normalizeAbsAmount(emergencyBalance);
  const emergencyFundedPct =
    emergencyTargetAmount > 0
      ? Math.min(100, Math.round((safeEmergencyBalance / emergencyTargetAmount) * 100))
      : 100;
  const isEmergencyFundAdequate =
    emergencyTargetAmount > 0 ? safeEmergencyBalance >= emergencyTargetAmount : true;

  // Automatic safety buffer calculation
  let safetyBufferAmount = 0;
  let allocatableSurplus = 0;
  let safetyBufferReason = 'Belum ada surplus kas yang dapat disisihkan.';
  let cashflowStatus: MonthlyCashflowDebtAllocationAnalysis['cashflowStatus'] = 'no-data';

  if (monthsAnalyzed === 0) {
    cashflowStatus = 'no-data';
  } else if (rawMonthlySurplus <= 0) {
    cashflowStatus = 'deficit';
    safetyBufferReason =
      'Arus kas bulanan belum menyisakan surplus setelah pengeluaran operasional dan cicilan minimum.';
  } else if (rawMonthlySurplus < 100_000) {
    cashflowStatus = 'tight';
    safetyBufferAmount = rawMonthlySurplus;
    allocatableSurplus = 0;
    safetyBufferReason =
      'Surplus bulanan di bawah Rp 100.000 dipertahankan penuh sebagai bantalan darurat likuiditas.';
  } else {
    cashflowStatus = 'surplus';
    const desiredBuffer = isEmergencyFundAdequate
      ? Math.max(Math.round(avgMonthlyOperatingExpense * 0.1), Math.round(rawMonthlySurplus * 0.15))
      : Math.max(Math.round(avgMonthlyOperatingExpense * 0.15), Math.round(rawMonthlySurplus * 0.25));
    // Cap buffer at 50% of raw surplus so user always keeps meaningful room to accelerate debt when surplus >= 100k
    safetyBufferAmount = Math.min(Math.round(rawMonthlySurplus * 0.5), desiredBuffer);
    allocatableSurplus = Math.max(0, rawMonthlySurplus - safetyBufferAmount);
    safetyBufferReason = isEmergencyFundAdequate
      ? 'Dana Darurat sudah memadai — disisihkan bantalan kas rutin 10% biaya bulanan (min. 15% surplus).'
      : `Dana Darurat baru ${emergencyFundedPct}% — disisihkan bantalan lebih besar (25% surplus) agar cadangan kas tetap aman.`;
  }

  const baselineSim = simulateAvalancheForAllocation(
    categorization.assessments,
    0,
    highestInterestDebt?.id || null
  );

  const buildPosturePlan = (
    posture: DebtAllocationPosture,
    label: string,
    sharePct: number,
    description: string
  ): CashflowDebtPosturePlan => {
    const rawRecommended = allocatableSurplus * (sharePct / 100);
    const recommendedExtraMonthly = roundToCleanAllocationStep(rawRecommended, allocatableSurplus);
    const retainedSafetyBuffer = Math.max(0, rawMonthlySurplus - recommendedExtraMonthly);

    const accSim =
      recommendedExtraMonthly > 0
        ? simulateAvalancheForAllocation(
            categorization.assessments,
            recommendedExtraMonthly,
            highestInterestDebt?.id || null
          )
        : baselineSim;

    return {
      posture,
      label,
      sharePct,
      description,
      recommendedExtraMonthly,
      retainedSafetyBuffer,
      baselineTotalMonths: baselineSim.totalMonths,
      acceleratedTotalMonths: accSim.totalMonths,
      monthsSaved: Math.max(0, baselineSim.totalMonths - accSim.totalMonths),
      baselineTotalInterest: baselineSim.totalInterest,
      acceleratedTotalInterest: accSim.totalInterest,
      interestSaved: Math.max(0, baselineSim.totalInterest - accSim.totalInterest),
      targetDebtBaselineMonths: baselineSim.targetDebtMonths,
      targetDebtAcceleratedMonths: accSim.targetDebtMonths,
      targetDebtMonthsSaved: Math.max(0, baselineSim.targetDebtMonths - accSim.targetDebtMonths),
    };
  };

  const posturePlans: Record<DebtAllocationPosture, CashflowDebtPosturePlan> = {
    conservative: buildPosturePlan(
      'conservative',
      'Konservatif',
      50,
      'Menjaga bantalan kas longgar sambil mulai mempercepat pelunasan utang berbunga tertinggi.'
    ),
    balanced: buildPosturePlan(
      'balanced',
      'Seimbang',
      70,
      'Keseimbangan optimal antara kecepatan bebas utang, penghematan bunga, dan ketenangan arus kas.'
    ),
    aggressive: buildPosturePlan(
      'aggressive',
      'Agresif',
      90,
      'Menyalurkan hampir seluruh surplus siap alokasi untuk memangkas bunga tinggi secepat mungkin.'
    ),
  };

  const defaultRecommendedPosture: DebtAllocationPosture =
    !isEmergencyFundAdequate
      ? 'balanced'
      : (highestInterestDebt?.effectiveApr || 0) >= 24
      ? 'aggressive'
      : 'balanced';

  return {
    monthsAnalyzed,
    periodLabel,
    avgMonthlyIncome,
    avgMonthlyOperatingExpense,
    totalMinDebtPayment,
    rawMonthlySurplus,
    safetyBufferAmount,
    safetyBufferReason,
    allocatableSurplus,
    emergencyTargetAmount,
    emergencyBalance: safeEmergencyBalance,
    emergencyFundedPct,
    isEmergencyFundAdequate,
    cashflowStatus,
    highestInterestDebt,
    activeDebtCount: categorization.assessments.length,
    totalActiveDebtBalance,
    defaultRecommendedPosture,
    posturePlans,
    topExpenseCategories,
  };
}


