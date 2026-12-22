import type {
  Account,
  CurrencyCode,
  Debt,
  EmergencyFundTransaction,
  FixedAsset,
  InvestmentAsset,
  Transaction,
} from '../types';
import type { CategoryNode } from '../categoryHierarchy';
import type { NetWorthSnapshot } from './portfolioValuationEngine';
import {
  calculateAccountGLBalance,
  calculateBalanceSheet,
  calculateIncomeStatementSummary,
  classifyTransaction,
  getTransactionAccountDelta,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
  toLocalYYYYMMDD,
} from './accountingEngine';
import { convertToIdr, getFxRateToIdr } from './currencyFxEngine';

export interface MultiCurrencyAccountAuditItem {
  accountId: string;
  accountName: string;
  currency: CurrencyCode;
  foreignBalance: number;
  recordedIdrBalance: number;
  expectedIdrBalance: number;
  appliedFxRate: number;
  currentFxRate: number;
  driftIdr: number;
  needsRevaluation: boolean;
}

export interface MultiCurrencyExposureSummary {
  hasForeignAccounts: boolean;
  foreignAccountCount: number;
  totalForeignExposureIdr: number;
  totalExpectedExposureIdr: number;
  totalFxRevaluationDrift: number;
  unrevaluedAccounts: MultiCurrencyAccountAuditItem[];
  accounts: MultiCurrencyAccountAuditItem[];
}

export function auditMultiCurrencyExposure(
  accounts: Account[],
  fxRates?: Record<string, number>
): MultiCurrencyExposureSummary {
  const safeAccounts = Array.isArray(accounts) ? accounts : [];
  const items: MultiCurrencyAccountAuditItem[] = [];

  for (const acc of safeAccounts) {
    if (!acc) continue;
    const currency = acc.currency || 'IDR';
    if (currency === 'IDR') continue;
    if (typeof acc.foreignBalance !== 'number' || !Number.isFinite(acc.foreignBalance)) continue;

    const currentFxRate = getFxRateToIdr(currency, fxRates);
    const appliedFxRate =
      typeof acc.fxRateToIdr === 'number' && Number.isFinite(acc.fxRateToIdr) && acc.fxRateToIdr > 0
        ? acc.fxRateToIdr
        : currentFxRate;
    const expectedIdrBalance = convertToIdr(acc.foreignBalance, currency, fxRates);
    const recordedIdrBalance = Math.round(Number(acc.currentBalance) || 0);
    const driftIdr = expectedIdrBalance - recordedIdrBalance;
    const needsRevaluation = Math.abs(driftIdr) >= 100;

    items.push({
      accountId: acc.id,
      accountName: acc.name,
      currency,
      foreignBalance: acc.foreignBalance,
      recordedIdrBalance,
      expectedIdrBalance,
      appliedFxRate,
      currentFxRate,
      driftIdr,
      needsRevaluation,
    });
  }

  const unrevaluedAccounts = items.filter((item) => item.needsRevaluation);
  const totalForeignExposureIdr = items.reduce((sum, item) => sum + item.recordedIdrBalance, 0);
  const totalExpectedExposureIdr = items.reduce((sum, item) => sum + item.expectedIdrBalance, 0);
  const totalFxRevaluationDrift = totalExpectedExposureIdr - totalForeignExposureIdr;

  return {
    hasForeignAccounts: items.length > 0,
    foreignAccountCount: items.length,
    totalForeignExposureIdr,
    totalExpectedExposureIdr,
    totalFxRevaluationDrift,
    unrevaluedAccounts,
    accounts: items,
  };
}

export interface NetWorthRollForwardInput {
  accounts: Account[];
  transactions: Transaction[];
  debts: Debt[];
  investments: InvestmentAsset[];
  fixedAssets?: FixedAsset[];
  emergencyTransactions?: EmergencyFundTransaction[];
  snapshots?: NetWorthSnapshot[];
  masterCategories?: CategoryNode[];
  fxRates?: Record<string, number>;
  asOfDate?: string;
}

export interface NetWorthRollForwardResult {
  hasSnapshotBaseline: boolean;
  baselineDate: string | null;
  asOfDate: string;
  baselineNetWorth: number;
  currentNetWorth: number;
  observedNetWorthChange: number;
  operatingSurplus: number;
  equityInjections: number;
  valuationDelta: number;
  fxRevaluationDelta: number;
  expectedNetWorthChange: number;
  unexplainedVariance: number;
  walletDriftTotal: number;
  isConsistent: boolean;
  status: 'consistent' | 'discrepancy' | 'baseline_needed';
  summary: string;
  possibleCauses: string[];
}

export function auditNetWorthRollForward(
  input: NetWorthRollForwardInput
): NetWorthRollForwardResult {
  const safeAccounts = Array.isArray(input.accounts) ? input.accounts : [];
  const safeTxs = Array.isArray(input.transactions) ? input.transactions : [];
  const safeDebts = Array.isArray(input.debts) ? input.debts : [];
  const safeInvestments = Array.isArray(input.investments) ? input.investments : [];
  const safeFixedAssets = Array.isArray(input.fixedAssets) ? input.fixedAssets : [];
  const safeEmergencyTxs = Array.isArray(input.emergencyTransactions)
    ? input.emergencyTransactions
    : [];
  const safeSnapshots = Array.isArray(input.snapshots) ? input.snapshots : [];

  const asOfDate = normalizeLedgerDateYYYYMMDD(input.asOfDate) || toLocalYYYYMMDD();

  const bs = calculateBalanceSheet(
    safeAccounts,
    safeEmergencyTxs,
    safeInvestments,
    safeDebts,
    safeFixedAssets,
    safeTxs
  );
  const currentNetWorth = Math.round(bs.equity);

  const walletDriftTotal = Math.round(
    safeAccounts.reduce((sum, acc) => {
      if (!acc) return sum;
      return sum + calculateAccountGLBalance(acc, safeTxs).difference;
    }, 0)
  );

  const priorSnapshots = safeSnapshots
    .filter((snap) => {
      if (!snap || typeof snap.date !== 'string') return false;
      const d = normalizeLedgerDateYYYYMMDD(snap.date);
      return Boolean(d) && d < asOfDate && Number.isFinite(Number(snap.netWorth));
    })
    .sort((a, b) => a.date.localeCompare(b.date));

  const baselineSnapshot = priorSnapshots.length > 0 ? priorSnapshots[priorSnapshots.length - 1] : null;

  if (!baselineSnapshot) {
    return {
      hasSnapshotBaseline: false,
      baselineDate: null,
      asOfDate,
      baselineNetWorth: currentNetWorth,
      currentNetWorth,
      observedNetWorthChange: 0,
      operatingSurplus: 0,
      equityInjections: 0,
      valuationDelta: 0,
      fxRevaluationDelta: 0,
      expectedNetWorthChange: 0,
      unexplainedVariance: 0,
      walletDriftTotal,
      isConsistent: Math.abs(walletDriftTotal) < 1000,
      status: 'baseline_needed',
      summary:
        'Belum ada snapshot kekayaan bersih periode sebelumnya. Simpan snapshot agar perubahan kekayaan bersih antar periode dapat diverifikasi otomatis.',
      possibleCauses:
        Math.abs(walletDriftTotal) >= 1000
          ? ['Terdapat selisih saldo dompet yang belum dicatat lewat transaksi.']
          : [],
    };
  }

  const baselineDate = normalizeLedgerDateYYYYMMDD(baselineSnapshot.date) || baselineSnapshot.date;

  const periodTxs = safeTxs.filter((tx) => {
    if (!tx) return false;
    const d = normalizeLedgerDateYYYYMMDD(tx.date);
    return Boolean(d) && d > baselineDate && d <= asOfDate;
  });

  const periodIncome = calculateIncomeStatementSummary(periodTxs, input.masterCategories);
  const operatingSurplus = periodIncome.operatingIncome - periodIncome.operatingExpense;

  let equityInjections = 0;
  let directAssetDebtProceeds = 0;
  for (const tx of periodTxs) {
    const nature = classifyTransaction(tx, input.masterCategories);
    const amt = normalizeAbsAmount(tx.amount);
    if (nature === 'equity_injection') {
      equityInjections += amt;
    } else if (nature === 'debt_proceeds' && tx.debtDisbursementMode === 'direct_asset') {
      directAssetDebtProceeds += amt;
    }
  }

  // Gross investment proceeds = net cash received + sell fees (sell fees are already deducted in operatingExpense)
  const grossInvestmentSales = periodIncome.investmentSales + periodIncome.investmentSellFees;
  const investmentValuationDelta =
    bs.investmentAssets -
    (Number(baselineSnapshot.investmentValue) || 0) -
    (periodIncome.investmentPurchases - grossInvestmentSales);

  const fixedAssetValuationDelta =
    bs.fixedAssetsValue -
    (Number(baselineSnapshot.fixedAssetValue) || 0) -
    (periodIncome.fixedAssetPurchases + directAssetDebtProceeds);

  const valuationDelta = Math.round(investmentValuationDelta + fixedAssetValuationDelta);

  // Explicit FX revaluation delta for non-IDR wallets so legitimate exchange-rate changes do not cause false discrepancy alarms
  const foreignAccounts = safeAccounts.filter((acc) => acc && (acc.currency || 'IDR') !== 'IDR');
  let fxRevaluationDelta = 0;
  if (foreignAccounts.length > 0) {
    const foreignAccIds = new Set(foreignAccounts.map((acc) => acc.id));
    if (
      typeof baselineSnapshot.foreignCurrencyExposureIdr === 'number' &&
      Number.isFinite(baselineSnapshot.foreignCurrencyExposureIdr)
    ) {
      const currentForeignExposureIdr = foreignAccounts.reduce(
        (sum, acc) => sum + (Number(acc.currentBalance) || 0),
        0
      );
      const periodFxWalletTxDelta = periodTxs.reduce((sum, tx) => {
        if (!foreignAccIds.has(tx.accountId)) return sum;
        return sum + getTransactionAccountDelta(tx);
      }, 0);
      fxRevaluationDelta = Math.round(
        currentForeignExposureIdr - baselineSnapshot.foreignCurrencyExposureIdr - periodFxWalletTxDelta
      );
    } else if (baselineSnapshot.fxSnapshotRates && typeof baselineSnapshot.fxSnapshotRates === 'object') {
      fxRevaluationDelta = Math.round(
        foreignAccounts.reduce((sum, acc) => {
          const cur = acc.currency || 'IDR';
          const baseRate = Number(baselineSnapshot.fxSnapshotRates?.[cur]);
          const currentRate =
            typeof acc.fxRateToIdr === 'number' && Number.isFinite(acc.fxRateToIdr) && acc.fxRateToIdr > 0
              ? acc.fxRateToIdr
              : getFxRateToIdr(cur, input.fxRates);
          const foreignBal =
            typeof acc.foreignBalance === 'number' && Number.isFinite(acc.foreignBalance)
              ? acc.foreignBalance
              : 0;
          if (!Number.isFinite(baseRate) || baseRate <= 0 || foreignBal === 0) return sum;
          return sum + (currentRate - baseRate) * foreignBal;
        }, 0)
      );
    }
  }

  const expectedNetWorthChange = Math.round(
    operatingSurplus + equityInjections + valuationDelta + fxRevaluationDelta
  );
  const baselineNetWorth = Math.round(Number(baselineSnapshot.netWorth) || 0);
  const observedNetWorthChange = currentNetWorth - baselineNetWorth;
  const unexplainedVariance = observedNetWorthChange - expectedNetWorthChange;
  const isConsistent = Math.abs(unexplainedVariance) < 1000;

  const possibleCauses: string[] = [];
  if (!isConsistent) {
    if (Math.abs(walletDriftTotal) >= 1000) {
      possibleCauses.push(
        'Saldo dompet atau kartu kredit diubah langsung tanpa transaksi penyesuaian.'
      );
    }

    const expectedDebtDelta =
      periodIncome.debtProceedsIn +
      directAssetDebtProceeds -
      periodIncome.debtPrincipalPayments;
    const observedDebtDelta =
      Math.round(bs.totalLiabilities) - Math.round(Number(baselineSnapshot.totalDebts) || 0);
    if (Math.abs(observedDebtDelta - expectedDebtDelta) >= 1000) {
      possibleCauses.push(
        'Saldo utang atau cicilan berubah langsung tanpa transaksi pencairan atau pelunasan yang sesuai.'
      );
    }

    const expectedEfDelta = periodIncome.emergencyAdditions - periodIncome.emergencyWithdrawals;
    const observedEfDelta =
      Math.round(bs.emergencyAssets) -
      Math.round(Number(baselineSnapshot.emergencyFundValue) || 0);
    if (Math.abs(observedEfDelta - expectedEfDelta) >= 1000) {
      possibleCauses.push(
        'Mutasi dana darurat ditambah atau dikurangi tanpa pasangan mutasi kas di buku transaksi.'
      );
    }

    const fxAudit = auditMultiCurrencyExposure(safeAccounts, input.fxRates);
    if (fxAudit.hasForeignAccounts) {
      possibleCauses.push(
        'Perubahan kurs mata uang asing (valas) pada rekening luar IDR belum tercatat sebagai selisih kurs.'
      );
    }

    if (possibleCauses.length === 0) {
      possibleCauses.push(
        'Ada perubahan manual pada aset, utang, atau transaksi bertanggal mundur setelah snapshot terakhir.'
      );
    }
  }

  const summary = isConsistent
    ? fxRevaluationDelta !== 0
      ? `Perubahan kekayaan bersih sejak ${baselineDate} sesuai dengan arus surplus, modal, perubahan nilai aset, dan selisih kurs valas.`
      : `Perubahan kekayaan bersih sejak ${baselineDate} sesuai dengan arus surplus, modal, dan perubahan nilai aset.`
    : `Terdapat selisih perubahan kekayaan bersih sebesar Rp ${Math.abs(unexplainedVariance).toLocaleString('id-ID')} sejak snapshot ${baselineDate} yang belum terjelaskan oleh transaksi periode ini.`;

  return {
    hasSnapshotBaseline: true,
    baselineDate,
    asOfDate,
    baselineNetWorth,
    currentNetWorth,
    observedNetWorthChange,
    operatingSurplus: Math.round(operatingSurplus),
    equityInjections: Math.round(equityInjections),
    valuationDelta,
    fxRevaluationDelta,
    expectedNetWorthChange,
    unexplainedVariance,
    walletDriftTotal,
    isConsistent,
    status: isConsistent ? 'consistent' : 'discrepancy',
    summary,
    possibleCauses,
  };
}
