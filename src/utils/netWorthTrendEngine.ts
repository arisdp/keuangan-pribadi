import { Account, Transaction } from '../types';
import {
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  toLocalYYYYMMDD,
} from './dateAndAmountUtils';
import {
  classifyTransaction,
  isCreditAccount,
  normalizeLedgerDateYYYYMMDD,
} from './accountingEngine';

const SHORT_MONTHS_ID = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

export interface NetWorthHistoryPoint {
  date: string;
  netWorth: number;
  assets: number;
  debts: number;
  ratio: number;
  status: 'Sehat' | 'Waspada' | 'Kritis';
}

export interface NetWorthMonthlyTrendPoint extends NetWorthHistoryPoint {
  monthKey: string;
  monthLabel: string;
  cutoffDate: string;
  deltaFromPrev: number;
  deltaPctFromPrev: number;
}

export interface NetWorthCombinedTrendPoint {
  monthKey: string;
  monthLabel: string;
  cutoffDate: string;
  isProjection: boolean;
  // Historical actual series (M-5 .. M0)
  netWorth?: number;
  assets?: number;
  debts?: number;
  // Dashed projection continuation series (anchored at M0 -> +1 .. +3)
  projectedNetWorth?: number;
  projectedAssets?: number;
  projectedDebts?: number;
  // Unified display values for Tooltip/calculations
  displayNetWorth: number;
  displayAssets: number;
  displayDebts: number;
  ratio: number;
  status: 'Sehat' | 'Waspada' | 'Kritis';
  deltaFromPrev: number;
  deltaPctFromPrev: number;
}

export interface NetWorthTrendWithProjectionResult {
  points: NetWorthCombinedTrendPoint[];
  historicalPoints: NetWorthCombinedTrendPoint[];
  currentMonthLabel: string;
  currentNetWorth: number;
  projectedNetWorth3M: number;
  projectedAssets3M: number;
  projectedDebts3M: number;
  projectedDeltaAmount: number;
  projectedDeltaPct: number;
  historicalSlopeMonthly: number;
  avgNetCashFlowMonthly: number;
  blendedMonthlyGrowth: number;
  activeCashFlowMonths: number;
}

function rollbackAssetsAndDebtsAtDate(
  transactions: Transaction[],
  accountTypeMap: Map<string, Account>,
  cutoffDateStr: string,
  systemTodayStr: string,
  currentAssets: number,
  currentDebts: number
): {
  netWorth: number;
  assets: number;
  debts: number;
  ratio: number;
  status: 'Sehat' | 'Waspada' | 'Kritis';
} {
  let rolledAssets = currentAssets;
  let rolledDebts = currentDebts;

  if (cutoffDateStr < systemTodayStr) {
    for (const tx of transactions) {
      const txNormDate = normalizeLedgerDateYYYYMMDD(tx?.date);
      if (!tx || !txNormDate || txNormDate <= cutoffDateStr || txNormDate > systemTodayStr) {
        continue;
      }
      const amt = normalizeAbsAmount(tx.amount);
      const nature = classifyTransaction(tx);
      const acc = accountTypeMap.get(tx.accountId);
      const onCreditCard = isCreditAccount(acc);

      switch (nature) {
        case 'operating_income':
        case 'equity_injection':
          if (onCreditCard) {
            rolledDebts += amt;
          } else {
            rolledAssets -= amt;
          }
          break;
        case 'customer_advance':
          if (!onCreditCard) {
            rolledAssets -= amt;
            rolledDebts -= amt;
          }
          break;
        case 'operating_expense':
          if (onCreditCard) {
            rolledDebts -= amt;
          } else {
            rolledAssets += amt;
          }
          break;
        case 'debt_principal_pay': {
          const principalPart = tx.linkedKprBreakdown
            ? normalizeDebtPaymentBreakdown(amt, tx.linkedKprBreakdown).principalPart
            : amt;
          if (onCreditCard) {
            rolledDebts -= amt;
          } else {
            rolledAssets += amt;
          }
          rolledDebts += principalPart;
          break;
        }
        case 'debt_proceeds':
          if (tx.debtDisbursementMode === 'direct_expense') {
            // Direct-expense loan created debt without adding an asset
            rolledDebts -= amt;
          } else if (tx.type === 'income') {
            rolledAssets -= amt;
            rolledDebts -= amt;
          } else {
            rolledAssets += amt;
            rolledDebts -= amt;
          }
          break;
        case 'internal_transfer':
          if (onCreditCard && tx.type === 'income') {
            rolledAssets += amt;
            rolledDebts += amt;
          } else if (onCreditCard && tx.type === 'expense') {
            rolledAssets -= amt;
            rolledDebts -= amt;
          }
          break;
        case 'emergency_fund_transfer':
        case 'investment_buy':
          break;
        case 'investment_sell':
          if (tx.investmentCostBasis !== undefined) {
            // Undo net realized gain/loss (netProceeds - costBasis) reflected in current assets
            const realizedNetDelta = amt - normalizeAbsAmount(tx.investmentCostBasis);
            rolledAssets -= realizedNetDelta;
          }
          break;
        case 'fixed_asset_buy':
          if (onCreditCard) {
            rolledAssets -= amt;
            rolledDebts -= amt;
          }
          break;
        case 'non_cash_adjustment':
          if (tx.adjustmentType === 'year_end_closing') {
            break;
          }
          if (
            tx.adjustmentType === 'reconciliation' &&
            (!tx.reconciliationEvidenceReference?.trim() || !tx.reconciliationEvidenceConfirmedAt)
          ) {
            break;
          }
          if (tx.adjustmentType === 'debt_interest_accrual') {
            rolledDebts -= amt;
          } else if (tx.type === 'income') {
            rolledAssets -= amt;
          } else {
            rolledAssets += amt;
          }
          break;
      }
    }
  }

  const netWorth = rolledAssets - rolledDebts;
  const ratio = rolledAssets > 0 ? (rolledDebts / rolledAssets) * 100 : rolledDebts > 0 ? 100 : 0;
  let status: 'Sehat' | 'Waspada' | 'Kritis' = 'Sehat';
  if (rolledDebts > 0) {
    if (ratio <= 35) status = 'Sehat';
    else if (ratio <= 75) status = 'Waspada';
    else status = 'Kritis';
  }

  return {
    netWorth,
    assets: rolledAssets,
    debts: rolledDebts,
    ratio,
    status,
  };
}

export function calculateNetWorthHistory30Days(
  transactions: Transaction[],
  accounts: Account[],
  currentAssets: number,
  currentDebts: number,
  systemTodayStr: string
): NetWorthHistoryPoint[] {
  const accountTypeMap = new Map<string, Account>();
  (accounts || []).forEach((a) => accountTypeMap.set(a.id, a));

  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const today = new Date(`${systemTodayStr}T00:00:00`);
  const points: NetWorthHistoryPoint[] = [];

  for (let i = 29; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    const dateStr = `${y}-${m}-${day}`;

    const snapshot = rollbackAssetsAndDebtsAtDate(
      safeTxs,
      accountTypeMap,
      dateStr,
      systemTodayStr,
      currentAssets,
      currentDebts
    );

    points.push({
      date: d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }),
      ...snapshot,
    });
  }

  return points;
}

/**
 * Menghitung tren bulanan Total Net Worth, Total Aset, dan Total Kewajiban selama 6 bulan terakhir
 * menggunakan mesin rollback transaksi terpadu agar sinkron 100% dengan posisi Neraca saat ini.
 */
export function calculateNetWorthHistory6Months(
  transactions: Transaction[],
  accounts: Account[],
  currentAssets: number,
  currentDebts: number,
  systemTodayStr: string
): NetWorthMonthlyTrendPoint[] {
  const accountTypeMap = new Map<string, Account>();
  (accounts || []).forEach((a) => accountTypeMap.set(a.id, a));

  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const safeTodayStr =
    normalizeLedgerDateYYYYMMDD(systemTodayStr) || toLocalYYYYMMDD();
  const baseYear = parseInt(safeTodayStr.slice(0, 4), 10);
  const baseMonth = parseInt(safeTodayStr.slice(5, 7), 10); // 1..12

  const points: NetWorthMonthlyTrendPoint[] = [];

  for (let i = 5; i >= 0; i--) {
    const refDate = new Date(baseYear, baseMonth - 1 - i, 1);
    const year = refDate.getFullYear();
    const monthIdx = refDate.getMonth(); // 0..11
    const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
    const monthLabel = `${SHORT_MONTHS_ID[monthIdx]} '${String(year).slice(-2)}`;

    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    const monthEndStr = `${monthKey}-${String(lastDay).padStart(2, '0')}`;
    const cutoffDate = i === 0 ? safeTodayStr : monthEndStr < safeTodayStr ? monthEndStr : safeTodayStr;

    const snapshot = rollbackAssetsAndDebtsAtDate(
      safeTxs,
      accountTypeMap,
      cutoffDate,
      safeTodayStr,
      currentAssets,
      currentDebts
    );

    const prevNetWorth = points.length > 0 ? points[points.length - 1].netWorth : snapshot.netWorth;
    const deltaFromPrev = points.length > 0 ? snapshot.netWorth - prevNetWorth : 0;
    const deltaPctFromPrev =
      points.length > 0 && Math.abs(prevNetWorth) > 0
        ? (deltaFromPrev / Math.abs(prevNetWorth)) * 100
        : 0;

    points.push({
      date: monthLabel,
      monthKey,
      monthLabel,
      cutoffDate,
      deltaFromPrev,
      deltaPctFromPrev,
      ...snapshot,
    });
  }

  return points;
}

function computeLinearRegressionSlope(values: number[]): number {
  const n = values.length;
  if (n < 2) return 0;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += values[i];
    sumXY += i * values[i];
    sumXX += i * i;
  }
  const denominator = n * sumXX - sumX * sumX;
  if (denominator === 0) return 0;
  return (n * sumXY - sumX * sumY) / denominator;
}

/**
 * Menggabungkan riwayat Net Worth 6 bulan terakhir dengan proyeksi 3 bulan ke depan
 * menggunakan kombinasi tren regresi historis 6 bulan dan rata-rata surplus arus kas operasional.
 */
export function calculateNetWorthTrendWithProjection(
  transactions: Transaction[],
  accounts: Account[],
  currentAssets: number,
  currentDebts: number,
  systemTodayStr: string
): NetWorthTrendWithProjectionResult {
  const safeTxs = Array.isArray(transactions) ? transactions : [];
  const safeTodayStr =
    normalizeLedgerDateYYYYMMDD(systemTodayStr) || toLocalYYYYMMDD();

  const hist = calculateNetWorthHistory6Months(
    safeTxs,
    accounts,
    currentAssets,
    currentDebts,
    safeTodayStr
  );

  const histMonthKeys = new Set(hist.map((p) => p.monthKey));
  const activeCashFlowMonthSet = new Set<string>();
  let totalOperatingIncome6M = 0;
  let totalOperatingExpense6M = 0;

  for (const tx of safeTxs) {
    const normDate = normalizeLedgerDateYYYYMMDD(tx?.date);
    if (!tx || !normDate || normDate > safeTodayStr) continue;
    const mKey = normDate.slice(0, 7);
    if (!histMonthKeys.has(mKey)) continue;
    const nature = classifyTransaction(tx);
    if (nature === 'operating_income') {
      totalOperatingIncome6M += normalizeAbsAmount(tx.amount);
      activeCashFlowMonthSet.add(mKey);
    } else if (nature === 'operating_expense') {
      totalOperatingExpense6M += normalizeAbsAmount(tx.amount);
      activeCashFlowMonthSet.add(mKey);
    } else if (nature === 'debt_principal_pay' && tx.linkedKprBreakdown) {
      const { interestPart } = normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown);
      if (interestPart > 0) {
        totalOperatingExpense6M += interestPart;
        activeCashFlowMonthSet.add(mKey);
      }
    } else if (nature === 'debt_proceeds' && tx.debtDisbursementMode === 'direct_expense') {
      totalOperatingExpense6M += normalizeAbsAmount(tx.amount);
      activeCashFlowMonthSet.add(mKey);
    }
  }

  const activeCashFlowMonths = activeCashFlowMonthSet.size;
  const avgNetCashFlowMonthly =
    activeCashFlowMonths > 0
      ? (totalOperatingIncome6M - totalOperatingExpense6M) / activeCashFlowMonths
      : 0;

  const historicalSlopeMonthly = computeLinearRegressionSlope(hist.map((p) => p.netWorth));
  const historicalDebtSlope = computeLinearRegressionSlope(hist.map((p) => p.debts));

  // Gabungan 50% tren regresi historis 6 bulan + 50% rata-rata surplus arus kas bulanan
  const blendedMonthlyGrowth =
    activeCashFlowMonths > 0
      ? historicalSlopeMonthly * 0.5 + avgNetCashFlowMonthly * 0.5
      : historicalSlopeMonthly;

  const lastHist = hist[hist.length - 1];
  const currentMonthLabel = lastHist?.monthLabel || '';
  const currentNetWorth = lastHist?.netWorth ?? currentAssets - currentDebts;

  const historicalPoints: NetWorthCombinedTrendPoint[] = hist.map((p, idx) => {
    const isAnchor = idx === hist.length - 1;
    return {
      monthKey: p.monthKey,
      monthLabel: p.monthLabel,
      cutoffDate: p.cutoffDate,
      isProjection: false,
      netWorth: p.netWorth,
      assets: p.assets,
      debts: p.debts,
      ...(isAnchor
        ? {
            projectedNetWorth: p.netWorth,
            projectedAssets: p.assets,
            projectedDebts: p.debts,
          }
        : {}),
      displayNetWorth: p.netWorth,
      displayAssets: p.assets,
      displayDebts: p.debts,
      ratio: p.ratio,
      status: p.status,
      deltaFromPrev: p.deltaFromPrev,
      deltaPctFromPrev: p.deltaPctFromPrev,
    };
  });

  const baseYear = parseInt(safeTodayStr.slice(0, 4), 10);
  const baseMonth = parseInt(safeTodayStr.slice(5, 7), 10);
  const projectionPoints: NetWorthCombinedTrendPoint[] = [];
  let prevDisplayNetWorth = currentNetWorth;

  for (let step = 1; step <= 3; step++) {
    const refDate = new Date(baseYear, baseMonth - 1 + step, 1);
    const year = refDate.getFullYear();
    const monthIdx = refDate.getMonth();
    const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
    const monthLabel = `${SHORT_MONTHS_ID[monthIdx]} '${String(year).slice(-2)}`;
    const lastDay = new Date(year, monthIdx + 1, 0).getDate();
    const cutoffDate = `${monthKey}-${String(lastDay).padStart(2, '0')}`;

    const baseDebts = lastHist ? lastHist.debts : currentDebts;
    const projectedDebts = Math.max(0, Math.round(baseDebts + historicalDebtSlope * step));
    const targetNetWorth = Math.round(currentNetWorth + blendedMonthlyGrowth * step);
    const projectedAssets = Math.max(0, targetNetWorth + projectedDebts);
    const projectedNetWorth = projectedAssets - projectedDebts;

    const deltaFromPrev = projectedNetWorth - prevDisplayNetWorth;
    const deltaPctFromPrev =
      Math.abs(prevDisplayNetWorth) > 0
        ? (deltaFromPrev / Math.abs(prevDisplayNetWorth)) * 100
        : 0;
    prevDisplayNetWorth = projectedNetWorth;

    const ratio =
      projectedAssets > 0
        ? (projectedDebts / projectedAssets) * 100
        : projectedDebts > 0
        ? 100
        : 0;
    let status: 'Sehat' | 'Waspada' | 'Kritis' = 'Sehat';
    if (projectedDebts > 0) {
      if (ratio <= 35) status = 'Sehat';
      else if (ratio <= 75) status = 'Waspada';
      else status = 'Kritis';
    }

    projectionPoints.push({
      monthKey,
      monthLabel,
      cutoffDate,
      isProjection: true,
      projectedNetWorth,
      projectedAssets,
      projectedDebts,
      displayNetWorth: projectedNetWorth,
      displayAssets: projectedAssets,
      displayDebts: projectedDebts,
      ratio,
      status,
      deltaFromPrev,
      deltaPctFromPrev,
    });
  }

  const lastProj = projectionPoints[projectionPoints.length - 1];
  const projectedNetWorth3M = lastProj?.displayNetWorth ?? currentNetWorth;
  const projectedAssets3M = lastProj?.displayAssets ?? currentAssets;
  const projectedDebts3M = lastProj?.displayDebts ?? currentDebts;
  const projectedDeltaAmount = projectedNetWorth3M - currentNetWorth;
  const projectedDeltaPct =
    Math.abs(currentNetWorth) > 0
      ? (projectedDeltaAmount / Math.abs(currentNetWorth)) * 100
      : 0;

  return {
    points: [...historicalPoints, ...projectionPoints],
    historicalPoints,
    currentMonthLabel,
    currentNetWorth,
    projectedNetWorth3M,
    projectedAssets3M,
    projectedDebts3M,
    projectedDeltaAmount,
    projectedDeltaPct,
    historicalSlopeMonthly: Math.round(historicalSlopeMonthly),
    avgNetCashFlowMonthly: Math.round(avgNetCashFlowMonthly),
    blendedMonthlyGrowth: Math.round(blendedMonthlyGrowth),
    activeCashFlowMonths,
  };
}
