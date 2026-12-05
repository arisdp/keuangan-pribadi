import {
  Account,
  AppUiMode,
  AuditPreparationItem,
  ClosingGateStatus,
  Debt,
  FixedAsset,
  InvestmentAsset,
  MonthlyClosingStatement,
  SourceDocumentRecord,
  Transaction,
} from '../types';
import { AccountCOA, DEFAULT_COA_LIST } from '../coaUtils';
import { CategoryNode } from '../categoryHierarchy';
import {
  applyAccountBalanceChange,
  applyCreditBillPayment,
  applyTransactionsToAccounts,
  auditLedgerIntegrity,
  calculateAccountGLBalance,
  calculateCashFlowStatement,
  calculateCreditPaylaterBills,
  calculateIncomeStatementSummary,
  calculateTotalDebts,
  calculateTotalLiquidCash,
  computePendingYearEndFixedAssetDepreciations,
  normalizeAbsAmount,
  normalizeDebtPaymentBreakdown,
  normalizeLedgerDateYYYYMMDD,
  parseLocalDate,
  toLocalYYYYMMDD,
} from './accountingEngine';
import type { MonthlyDayBookSummary, TdsPeriodSummary } from './dayBookAndTds';
import type { PartyReconSummary, PettyCashSummary } from './partyAndPettyCash';
import {
  areJournalLinesBalanced,
  buildJournalLedger,
  calculateCoaLedgerBalances,
} from './accountingLedger';
import { escapeCsvCell } from './exportMonthlyTransactionsCsv';

export interface PeriodBounds {
  periodKey: string;
  periodStart: string;
  periodEnd: string;
}

export function getPeriodBounds(periodKey: string): PeriodBounds {
  const match = String(periodKey || '').trim().match(/^(\d{4})-(\d{2})$/);
  const now = new Date();
  const year = match ? parseInt(match[1], 10) : now.getFullYear();
  const month = match ? Math.min(12, Math.max(1, parseInt(match[2], 10))) : now.getMonth() + 1;
  const normalizedKey = `${year}-${String(month).padStart(2, '0')}`;
  const lastDay = new Date(year, month, 0).getDate();
  return {
    periodKey: normalizedKey,
    periodStart: `${normalizedKey}-01`,
    periodEnd: `${normalizedKey}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function getPreviousPeriodKey(periodKey: string): string {
  const { periodKey: normalized } = getPeriodBounds(periodKey);
  const [yStr, mStr] = normalized.split('-');
  const year = parseInt(yStr, 10);
  const month = parseInt(mStr, 10);
  if (month <= 1) {
    return `${year - 1}-12`;
  }
  return `${year}-${String(month - 1).padStart(2, '0')}`;
}

export function buildClosingNumber(periodKey: string): string {
  const { periodKey: normalized } = getPeriodBounds(periodKey);
  return `CL-${normalized}`;
}

export interface MonthlyClosingLiveSnapshot {
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  revenue: number;
  cashOperatingExpenses: number;
  depreciationRecorded: number;
  accruedInterestRecorded: number;
  grossProfit: number;
  netProfitLoss: number;
  previousPeriodKey: string;
  previousNetProfitLoss: number;
  momNetProfitDelta: number;
  receivablesOutstanding: number;
  payablesOutstanding: number;
  shortTermPayables: number;
  liquidCash: number;
  workingCapital: number;
  cashFlowPosition: number;
  trialBalanceBalanced: boolean;
  trialBalanceDebitTotal: number;
  trialBalanceCreditTotal: number;
  periodTxCount: number;
  periodDocumentCount: number;
  verifiedDocumentCount: number;
  documentCoveragePct: number;
  ledgerIssueCount: number;
  pendingDepreciationCount: number;
  suggestedOpenAdjustments: number;
  suggestedFinancialPosition: string;
}

export function computeMonthlyClosingSnapshot(params: {
  periodKey: string;
  transactions: Transaction[];
  accounts: Account[];
  debts: Debt[];
  investments?: InvestmentAsset[];
  fixedAssets?: FixedAsset[];
  coaList?: AccountCOA[];
  masterCategories?: CategoryNode[];
  sourceDocuments?: SourceDocumentRecord[];
}): MonthlyClosingLiveSnapshot {
  const {
    transactions = [],
    accounts = [],
    debts = [],
    investments = [],
    fixedAssets = [],
    coaList = DEFAULT_COA_LIST,
    masterCategories,
    sourceDocuments = [],
  } = params;

  const { periodKey, periodStart, periodEnd } = getPeriodBounds(params.periodKey);
  const previousPeriodKey = getPreviousPeriodKey(periodKey);
  const prevBounds = getPeriodBounds(previousPeriodKey);

  const periodTxs = transactions.filter((tx) => {
    const d = String(tx.date || '').slice(0, 10);
    return d >= periodStart && d <= periodEnd;
  });

  const prevPeriodTxs = transactions.filter((tx) => {
    const d = String(tx.date || '').slice(0, 10);
    return d >= prevBounds.periodStart && d <= prevBounds.periodEnd;
  });

  const periodSummary = calculateIncomeStatementSummary(periodTxs);
  const prevSummary = calculateIncomeStatementSummary(prevPeriodTxs);

  // Synchronized 1:1 with Laporan Laba-Rugi (includes realized investment disposal 4320/5970, KPR interest 5810 & cross-period reversals)
  const revenue = periodSummary.operatingIncome + periodSummary.investmentDisposalGain;
  const cashOperatingExpenses = periodSummary.operatingExpense + periodSummary.investmentDisposalLoss;
  const depreciationRecorded = periodSummary.nonCashDepreciation;
  const accruedInterestRecorded = periodSummary.nonCashAccruedInterest;

  const prevRevenue = prevSummary.operatingIncome + prevSummary.investmentDisposalGain;
  const prevTotalExpense =
    prevSummary.operatingExpense +
    prevSummary.investmentDisposalLoss +
    prevSummary.nonCashDepreciation +
    prevSummary.nonCashAccruedInterest;

  const grossProfit = revenue - cashOperatingExpenses;
  const netProfitLoss = revenue - cashOperatingExpenses - depreciationRecorded - accruedInterestRecorded;
  const previousNetProfitLoss = prevRevenue - prevTotalExpense;
  const momNetProfitDelta = netProfitLoss - previousNetProfitLoss;

  // AC1: Reconstruct exact historical account, debt, & investment snapshots AS-OF periodEnd
  // BEFORE building the double-entry Trial Balance so post-period buys/loans never fabricate phantom opening entries.
  const txsUpToPeriodEnd = transactions.filter((tx) => {
    const d = normalizeLedgerDateYYYYMMDD(tx.date) || String(tx.date || '').slice(0, 10);
    return !d || d <= periodEnd;
  });
  const txsAfterPeriodEnd = transactions.filter((tx) => {
    const d = normalizeLedgerDateYYYYMMDD(tx.date) || String(tx.date || '').slice(0, 10);
    return Boolean(d) && d > periodEnd;
  });

  let accountsAsOfPeriodEnd = accounts;
  let debtsAsOfPeriodEnd = (debts || []).filter((d) => {
    const sd = normalizeLedgerDateYYYYMMDD(d.startDate) || String(d.startDate || '').slice(0, 10);
    return !sd || sd <= periodEnd;
  });
  let investmentsAsOfPeriodEnd = (investments || []).filter((inv) => {
    const d = normalizeLedgerDateYYYYMMDD(inv.dateAdded) || String(inv.dateAdded || '').slice(0, 10);
    return !d || d <= periodEnd;
  });

  if (txsAfterPeriodEnd.length > 0) {
    const nonAdjAfter = txsAfterPeriodEnd.filter((tx) => !tx.isAdjustment);
    accountsAsOfPeriodEnd = applyTransactionsToAccounts(accounts, nonAdjAfter, 'revert');

    // Revert verified post-period reconciliation adjustments & credit-card/paylater bill payments
    txsAfterPeriodEnd.forEach((tx) => {
      if (
        tx.isAdjustment &&
        tx.adjustmentType === 'reconciliation' &&
        Boolean(tx.reconciliationEvidenceReference?.trim()) &&
        Boolean(tx.reconciliationEvidenceConfirmedAt) &&
        tx.accountId
      ) {
        const reconDelta = tx.type === 'income' ? normalizeAbsAmount(tx.amount) : -normalizeAbsAmount(tx.amount);
        accountsAsOfPeriodEnd = accountsAsOfPeriodEnd.map((acc) =>
          acc.id === tx.accountId ? applyAccountBalanceChange(acc, -reconDelta) : acc
        );
      } else if (!tx.isAdjustment && tx.linkedDebtAction === 'pay' && tx.linkedDebtId?.startsWith('acc-debt-')) {
        const targetAccId = tx.linkedDebtId.slice('acc-debt-'.length);
        accountsAsOfPeriodEnd = accountsAsOfPeriodEnd.map((acc) =>
          acc.id === targetAccId ? applyCreditBillPayment(acc, tx.amount, 'revert') : acc
        );
      }
    });

    // Roll back debt principal payments, disbursements, and post-period interest accruals / reversals
    const debtDeltaAfter = new Map<string, number>();
    const createdAfterDebtIds = new Set<string>();
    txsAfterPeriodEnd.forEach((tx) => {
      if (!tx.linkedDebtId || tx.linkedDebtId.startsWith('acc-debt-')) return;
      if (tx.isAdjustment && tx.adjustmentType === 'debt_interest_accrual') {
        debtDeltaAfter.set(
          tx.linkedDebtId,
          (debtDeltaAfter.get(tx.linkedDebtId) || 0) - normalizeAbsAmount(tx.amount)
        );
        return;
      }
      if (tx.isAdjustment && tx.adjustmentType === 'reversal' && tx.coaCreditCode === '5810') {
        debtDeltaAfter.set(
          tx.linkedDebtId,
          (debtDeltaAfter.get(tx.linkedDebtId) || 0) + normalizeAbsAmount(tx.amount)
        );
        return;
      }
      if (tx.linkedDebtAction === 'pay') {
        const split = normalizeDebtPaymentBreakdown(tx.amount, tx.linkedKprBreakdown);
        debtDeltaAfter.set(
          tx.linkedDebtId,
          (debtDeltaAfter.get(tx.linkedDebtId) || 0) + split.principalPart
        );
      } else if (tx.linkedDebtAction === 'create') {
        createdAfterDebtIds.add(tx.linkedDebtId);
        debtDeltaAfter.set(
          tx.linkedDebtId,
          (debtDeltaAfter.get(tx.linkedDebtId) || 0) - normalizeAbsAmount(tx.amount)
        );
      }
    });

    debtsAsOfPeriodEnd = debtsAsOfPeriodEnd
      .filter((d) => !createdAfterDebtIds.has(d.id))
      .map((d) => {
        const delta = debtDeltaAfter.get(d.id);
        if (!delta) return d;
        return { ...d, balance: Math.max(0, (Number(d.balance) || 0) + delta) };
      });

    // Roll back post-period investment buys/sells so historical trial balance uses as-of cost basis & valuation
    const invCostDeltaAfter = new Map<string, number>();
    const invQtyDeltaAfter = new Map<string, number>();
    txsAfterPeriodEnd.forEach((tx) => {
      if (!tx.linkedInvestmentId || tx.isAdjustment) return;
      const amt = normalizeAbsAmount(tx.amount);
      if (tx.linkedInvestmentAction === 'buy' || tx.type === 'investment') {
        invCostDeltaAfter.set(tx.linkedInvestmentId, (invCostDeltaAfter.get(tx.linkedInvestmentId) || 0) - amt);
        if (tx.units && tx.units > 0) {
          invQtyDeltaAfter.set(tx.linkedInvestmentId, (invQtyDeltaAfter.get(tx.linkedInvestmentId) || 0) - tx.units);
        }
      } else if (tx.linkedInvestmentAction === 'sell') {
        const costRestored =
          tx.investmentCostBasis !== undefined ? normalizeAbsAmount(tx.investmentCostBasis) : amt;
        invCostDeltaAfter.set(tx.linkedInvestmentId, (invCostDeltaAfter.get(tx.linkedInvestmentId) || 0) + costRestored);
        if (tx.units && tx.units > 0) {
          invQtyDeltaAfter.set(tx.linkedInvestmentId, (invQtyDeltaAfter.get(tx.linkedInvestmentId) || 0) + tx.units);
        }
      }
    });

    if (invCostDeltaAfter.size > 0 || invQtyDeltaAfter.size > 0) {
      investmentsAsOfPeriodEnd = investmentsAsOfPeriodEnd.map((inv) => {
        const costDelta = invCostDeltaAfter.get(inv.id) || 0;
        const qtyDelta = invQtyDeltaAfter.get(inv.id) || 0;
        if (!costDelta && !qtyDelta) return inv;
        const baseCap = inv.initialCapital !== undefined ? inv.initialCapital : inv.balance;
        const asOfCap = Math.max(0, baseCap + costDelta);
        const baseQty = inv.quantity ?? inv.units ?? 0;
        const asOfQty = Math.max(0, baseQty + qtyDelta);
        const unitPx = inv.currentUnitPrice || inv.unitPrice || (baseQty > 0 ? inv.balance / baseQty : 0);
        const asOfBalance =
          asOfQty > 0 && unitPx > 0 ? asOfQty * unitPx : Math.max(0, (inv.balance || 0) + costDelta);
        return {
          ...inv,
          initialCapital: asOfCap,
          quantity: asOfQty,
          units: asOfQty,
          balance: asOfBalance,
        };
      });
    }
  }

  // Build double-entry trial balance up to periodEnd using as-of snapshots
  const effectiveCoa = coaList && coaList.length > 0 ? coaList : DEFAULT_COA_LIST;
  const ledger = buildJournalLedger(
    txsUpToPeriodEnd,
    accountsAsOfPeriodEnd,
    effectiveCoa,
    debtsAsOfPeriodEnd,
    masterCategories,
    investmentsAsOfPeriodEnd
  );
  const trialBalanceBalanced = areJournalLinesBalanced(ledger.lines);
  const coaBalances = calculateCoaLedgerBalances(ledger.lines, effectiveCoa);
  const trialBalanceDebitTotal = coaBalances.reduce((s, r) => s + r.debitTotal, 0);
  const trialBalanceCreditTotal = coaBalances.reduce((s, r) => s + r.creditTotal, 0);

  const receivablesOutstanding = Math.max(
    0,
    coaBalances.find((row) => row.coaCode === '1150')?.balance ?? 0
  );

  const liquidCash = calculateTotalLiquidCash(accountsAsOfPeriodEnd);
  const creditPaylaterBills = calculateCreditPaylaterBills(accountsAsOfPeriodEnd);
  const payablesOutstanding = calculateTotalDebts(accountsAsOfPeriodEnd, debtsAsOfPeriodEnd);
  const monthlyDebtMinPayments = debtsAsOfPeriodEnd
    .filter((d) => normalizeAbsAmount(d.balance) > 0)
    .reduce((sum, d) => sum + normalizeAbsAmount(d.minPayment), 0);
  const shortTermPayables = creditPaylaterBills + monthlyDebtMinPayments;
  const workingCapital = liquidCash + receivablesOutstanding - shortTermPayables;
  // AC4: Synchronized 1:1 with Cash Flow Statement (excludes CC double-counting & non-cash direct_asset disbursements)
  const cashFlowPosition = calculateCashFlowStatement(periodTxs, accounts).netCashChange;

  // Integrity & pending depreciation diagnostics
  const ledgerAudit = auditLedgerIntegrity(transactions, accounts);
  const imbalancedAccountCount = accounts.filter(
    (acc) => Math.abs(calculateAccountGLBalance(acc, transactions).difference) > 0
  ).length;
  const ledgerIssueCount = ledgerAudit.totalIssues + imbalancedAccountCount;

  const pendingDep = computePendingYearEndFixedAssetDepreciations(
    fixedAssets,
    debts,
    transactions,
    periodEnd
  );
  const pendingDepreciationCount = pendingDep.postedCount;

  // Document coverage in period
  const periodTxIds = new Set(periodTxs.map((t) => t.id));
  const periodDocs = sourceDocuments.filter((doc) => {
    const d = String(doc.documentDate || '').slice(0, 10);
    return (
      (d >= periodStart && d <= periodEnd) ||
      (doc.linkedTransactionId && periodTxIds.has(doc.linkedTransactionId))
    );
  });
  const verifiedDocumentCount = periodDocs.filter((d) => d.verificationStatus === 'Done').length;
  const linkedTxCovered = new Set(
    periodDocs
      .map((d) => d.linkedTransactionId)
      .filter((id): id is string => Boolean(id && periodTxIds.has(id)))
  ).size;
  const nonAdjTxCount = periodTxs.filter((t) => !t.isAdjustment).length;
  const documentCoveragePct =
    nonAdjTxCount > 0 ? Math.min(100, Math.round((linkedTxCovered / nonAdjTxCount) * 100)) : 100;

  const suggestedOpenAdjustments = pendingDepreciationCount + (trialBalanceBalanced ? 0 : 1);

  // One-sentence analytical summary (per monthly-closing-statements Best Practices)
  const positionStatus =
    workingCapital >= 0 && netProfitLoss >= 0
      ? 'Solven & surplus'
      : workingCapital >= 0 && netProfitLoss < 0
      ? 'Likuid tetapi defisit operasional'
      : 'Tekanan likuiditas — modal kerja negatif';
  const momNote =
    prevRevenue > 0 || prevTotalExpense > 0
      ? momNetProfitDelta >= 0
        ? `surplus naik dibanding ${previousPeriodKey}`
        : `surplus turun dibanding ${previousPeriodKey}`
      : 'periode pembanding sebelumnya belum tercatat';
  const suggestedFinancialPosition = `${positionStatus}; ${momNote}, rasio cakupan bukti dokumen ${documentCoveragePct}%.`;

  return {
    periodKey,
    periodStart,
    periodEnd,
    revenue,
    cashOperatingExpenses,
    depreciationRecorded,
    accruedInterestRecorded,
    grossProfit,
    netProfitLoss,
    previousPeriodKey,
    previousNetProfitLoss,
    momNetProfitDelta,
    receivablesOutstanding,
    payablesOutstanding,
    shortTermPayables,
    liquidCash,
    workingCapital,
    cashFlowPosition,
    trialBalanceBalanced,
    trialBalanceDebitTotal,
    trialBalanceCreditTotal,
    periodTxCount: periodTxs.length,
    periodDocumentCount: periodDocs.length,
    verifiedDocumentCount,
    documentCoveragePct,
    ledgerIssueCount,
    pendingDepreciationCount,
    suggestedOpenAdjustments,
    suggestedFinancialPosition,
  };
}

export function createDraftMonthlyClosing(params: {
  periodKey: string;
  snapshot: MonthlyClosingLiveSnapshot;
  preparedBy: string;
  reviewedBy?: string;
}): MonthlyClosingStatement {
  const { periodKey, snapshot, preparedBy, reviewedBy = '' } = params;
  return {
    id: `mc-${periodKey}`,
    closingNumber: buildClosingNumber(periodKey),
    periodKey: snapshot.periodKey,
    periodStart: snapshot.periodStart,
    periodEnd: snapshot.periodEnd,
    entriesCompleted: snapshot.periodTxCount > 0 ? 'Incomplete' : 'Incomplete',
    cashReconciled: 'Pending',
    bankReconciled: 'Pending',
    partyLedgersReconciled: 'Pending',
    inventoryReconciled: 'Pending',
    tdsReconciled: 'Pending',
    otherStatutoryLiabilitiesReconciled: 'Pending',
    receivablesReviewed: 'Pending',
    payablesReviewed: 'Pending',
    depreciationRecorded: snapshot.depreciationRecorded,
    accrualsPrepaymentsReviewed: 'Pending',
    vatTaxAccountReviewed: 'Pending',
    trialBalancePrepared: snapshot.trialBalanceBalanced ? 'Pending' : 'No',
    financialStatementsPrepared: 'Pending',
    revenue: snapshot.revenue,
    grossProfit: snapshot.grossProfit,
    netProfitLoss: snapshot.netProfitLoss,
    receivablesOutstanding: snapshot.receivablesOutstanding,
    payablesOutstanding: snapshot.payablesOutstanding,
    workingCapital: snapshot.workingCapital,
    cashFlowPosition: snapshot.cashFlowPosition,
    financialPosition: snapshot.suggestedFinancialPosition,
    openAdjustments: snapshot.suggestedOpenAdjustments,
    closingDate: undefined,
    preparedBy: preparedBy || 'Pengguna',
    reviewedBy,
    status: 'In progress',
    isPeriodLocked: false,
    notes: '',
    updatedAt: new Date().toISOString(),
  };
}

export interface MonthlyClosingGateEvaluation {
  canClose: boolean;
  passedGates: number;
  totalGates: number;
  blockers: string[];
}

export const CLOSING_GATE_FIELDS: Array<{
  key: keyof Pick<
    MonthlyClosingStatement,
    | 'cashReconciled'
    | 'bankReconciled'
    | 'partyLedgersReconciled'
    | 'inventoryReconciled'
    | 'tdsReconciled'
    | 'otherStatutoryLiabilitiesReconciled'
    | 'receivablesReviewed'
    | 'payablesReviewed'
    | 'accrualsPrepaymentsReviewed'
    | 'vatTaxAccountReviewed'
    | 'trialBalancePrepared'
    | 'financialStatementsPrepared'
  >;
  label: string;
  helper: string;
}> = [
  { key: 'cashReconciled', label: 'Rekonsiliasi Kas Tunai', helper: 'Cocokkan saldo dompet tunai fisik dengan saldo buku.' },
  { key: 'bankReconciled', label: 'Rekonsiliasi Bank & E-Wallet', helper: 'Cocokkan e-Statement bank / e-wallet dengan buku besar.' },
  { key: 'partyLedgersReconciled', label: 'Rekonsiliasi Kartu Kredit / PayLater / Pihak Ketiga', helper: 'Cocokkan tagihan CC, PayLater, & sisa pokok pinjaman.' },
  { key: 'inventoryReconciled', label: 'Rekonsiliasi Portofolio Investasi & Aset Tetap', helper: 'Verifikasi unit investasi, harga pasar, & daftar aset tetap.' },
  { key: 'tdsReconciled', label: 'Rekonsiliasi PPh Dipotong / Bukti Potong (TDS)', helper: 'Cocokkan bukti potong 1721-A1/A2 atau PPh Final.' },
  { key: 'otherStatutoryLiabilitiesReconciled', label: 'Rekonsiliasi Kewajiban Wajib Lain (BPJS / PBB)', helper: 'Pastikan iuran BPJS, PBB, atau kewajiban rutin lain tercatat.' },
  { key: 'receivablesReviewed', label: 'Review Piutang Pribadi', helper: 'Tinjau piutang kepada pihak lain yang masih terbuka.' },
  { key: 'payablesReviewed', label: 'Review Utang & Cicilan', helper: 'Tinjau seluruh kewajiban jangka pendek & KPR aktif.' },
  { key: 'accrualsPrepaymentsReviewed', label: 'Review Akrual Bunga & Biaya Dibayar Dimuka', helper: 'Pastikan akrual bunga & penyusutan periode sudah diposting.' },
  { key: 'vatTaxAccountReviewed', label: 'Review Akun Pajak & Estimasi PPh', helper: 'Tinjau akun beban/utang pajak & kalkulasi PPh berjalan.' },
  { key: 'trialBalancePrepared', label: 'Neraca Saldo (Trial Balance) Disusun & Seimbang', helper: 'Pastikan total Debit = Kredit pada Neraca Saldo.' },
  { key: 'financialStatementsPrepared', label: 'Laporan Laba-Rugi, Neraca & Arus Kas Disusun', helper: 'Tinjau seluruh laporan keuangan bulanan & perbandingan MoM.' },
];

export const PERSONAL_CLOSING_GATE_KEYS = new Set<
  (typeof CLOSING_GATE_FIELDS)[number]['key']
>([
  'cashReconciled',
  'bankReconciled',
  'inventoryReconciled',
  'payablesReviewed',
  'trialBalancePrepared',
  'financialStatementsPrepared',
]);

export function evaluateMonthlyClosingGates(
  record: MonthlyClosingStatement,
  options?: {
    mode?: AppUiMode;
    trialBalanceBalanced?: boolean;
    dayBookSummary?: MonthlyDayBookSummary;
    pettyCashSummary?: PettyCashSummary;
    partyReconSummary?: PartyReconSummary;
    tdsSummary?: TdsPeriodSummary;
  }
): MonthlyClosingGateEvaluation {
  const blockers: string[] = [];
  let passed = 0;
  const isPersonalMode = options?.mode === 'personal';
  const activeGateFields = isPersonalMode
    ? CLOSING_GATE_FIELDS.filter((g) => PERSONAL_CLOSING_GATE_KEYS.has(g.key))
    : CLOSING_GATE_FIELDS;
  const hasSubLedgerChecks =
    !isPersonalMode &&
    Boolean(
      options?.dayBookSummary ||
        options?.pettyCashSummary ||
        options?.partyReconSummary ||
        options?.tdsSummary
    );
  const totalGates = activeGateFields.length + 4 + (hasSubLedgerChecks ? 1 : 0);

  if (record.entriesCompleted === 'Complete') {
    passed += 1;
  } else {
    blockers.push(`Status entri transaksi masih "${record.entriesCompleted}" (harus Complete).`);
  }

  for (const gate of activeGateFields) {
    const val: ClosingGateStatus = record[gate.key];
    if (val === 'Yes') {
      passed += 1;
    } else {
      blockers.push(`${gate.label} belum berstatus "Yes" (saat ini: ${val}).`);
    }
  }

  if ((Number(record.openAdjustments) || 0) === 0) {
    passed += 1;
  } else {
    blockers.push(`Masih terdapat ${record.openAdjustments} penyesuaian terbuka (Open Adjustments harus 0).`);
  }

  if (options?.trialBalanceBalanced === false) {
    blockers.push('Neraca Saldo periode belum seimbang (Total Debit ≠ Total Kredit).');
  } else {
    passed += 1;
  }

  if (record.preparedBy.trim() && record.financialPosition.trim()) {
    passed += 1;
  } else {
    if (!record.preparedBy.trim()) blockers.push('Kolom "Prepared By" (Penyusun) wajib diisi.');
    if (!record.financialPosition.trim()) blockers.push('Ringkasan naratif "Financial Position" wajib diisi.');
  }

  // AC2: Cross-pillar operational sub-ledger verification ("Never label a failed check Done")
  if (hasSubLedgerChecks) {
    const subLedgerBlockers: string[] = [];

    if (options?.dayBookSummary) {
      if (options.dayBookSummary.daysWithDuplicatesCount > 0) {
        subLedgerBlockers.push(
          `Day Book memiliki ${options.dayBookSummary.daysWithDuplicatesCount} hari dengan duplikat belum dibersihkan.`
        );
      }
      if (options.dayBookSummary.daysWithVarianceCount > 0) {
        subLedgerBlockers.push(
          `Day Book memiliki ${options.dayBookSummary.daysWithVarianceCount} hari dengan selisih saldo (Variance).`
        );
      }
    }

    if (options?.pettyCashSummary && options.pettyCashSummary.totalEntries > 0) {
      if (options.pettyCashSummary.closingBalance < -0.009) {
        subLedgerBlockers.push('Kas Kecil (Petty Cash) bersaldo negatif — catat pengisian ulang / koreksi dahulu.');
      }
      if (options.pettyCashSummary.varianceCount > 0) {
        subLedgerBlockers.push(
          `Kas Kecil memiliki ${options.pettyCashSummary.varianceCount} temuan selisih hitung fisik (Short/Over) belum diselesaikan.`
        );
      }
    }

    if (options?.partyReconSummary && options.partyReconSummary.totalParties > 0) {
      if (options.partyReconSummary.disputedCount > 0) {
        subLedgerBlockers.push(
          `Rekonsiliasi Pihak masih memiliki ${options.partyReconSummary.disputedCount} pihak berstatus Disputed.`
        );
      }
      if (!options.partyReconSummary.allDone) {
        const remainingCount = options.partyReconSummary.totalParties - options.partyReconSummary.doneCount;
        subLedgerBlockers.push(
          options.partyReconSummary.unreconciledCount > 0
            ? `Rekonsiliasi Pihak masih memiliki ${options.partyReconSummary.unreconciledCount} selisih saldo yang belum tuntas (Done).`
            : `Rekonsiliasi Pihak masih memiliki ${remainingCount} pihak yang belum berstatus Done.`
        );
      }
    }

    if (options?.tdsSummary && options.tdsSummary.recordCount > 0) {
      const absVar = options.tdsSummary.totalAbsVariance ?? Math.abs(options.tdsSummary.totalVariance);
      if (options.tdsSummary.varianceCount > 0 || absVar >= 0.01) {
        subLedgerBlockers.push(
          `Register Pajak (TDS/PPh) masih memiliki selisih setor sebesar Rp ${Math.round(absVar).toLocaleString('id-ID')}.`
        );
      } else if (options.tdsSummary.pendingCount > 0 || !options.tdsSummary.allReconciled) {
        subLedgerBlockers.push(
          `Register Pajak (TDS/PPh) masih memiliki ${options.tdsSummary.pendingCount} catatan belum direkonsiliasi (Pending).`
        );
      }
    }

    if (subLedgerBlockers.length === 0) {
      passed += 1;
    } else {
      blockers.push(...subLedgerBlockers);
    }
  }

  return {
    canClose: blockers.length === 0,
    passedGates: passed,
    totalGates,
    blockers,
  };
}

export interface YearEndClosingSummary {
  fiscalYear: string;
  closingDate: string;
  totalRevenue: number;
  totalExpense: number;
  netSurplus: number;
  alreadyClosed: boolean;
  existingClosingTxId?: string;
  closingEntryTransaction: Omit<Transaction, 'id'> | null;
}

/**
 * AC5 (Stage 13 — Year-End Closing Entries):
 * Computes annual nominal Revenue (4xxx) vs Expense (5xxx) for a fiscal year
 * and prepares a balanced Year-End Closing adjustment entry transferring
 * Net Surplus/Deficit into COA 3200 (Saldo Laba Ditahan / Retained Surplus).
 */
export function buildYearEndClosingDraft(params: {
  fiscalYear: string;
  transactions: Transaction[];
  accounts: Account[];
  coaList?: AccountCOA[];
  debts?: Debt[];
  masterCategories?: CategoryNode[];
}): YearEndClosingSummary {
  const year = /^\d{4}$/.test(String(params.fiscalYear || '').trim())
    ? String(params.fiscalYear).trim()
    : String(new Date().getFullYear());
  const yearStart = `${year}-01-01`;
  const yearEnd = `${year}-12-31`;
  const periodKey = `YE-${year}`;

  const existing = params.transactions.find(
    (t) => t.isAdjustment && t.adjustmentType === 'year_end_closing' && t.adjustmentPeriodKey === periodKey
  );

  const yearTxs = params.transactions.filter((t) => {
    if (t.isAdjustment && t.adjustmentType === 'year_end_closing') return false;
    const d = String(t.date || '').slice(0, 10);
    return d >= yearStart && d <= yearEnd;
  });

  const effectiveCoa = params.coaList && params.coaList.length > 0 ? params.coaList : DEFAULT_COA_LIST;
  const ledger = buildJournalLedger(yearTxs, params.accounts, effectiveCoa, params.debts || [], params.masterCategories);
  const coaBalances = calculateCoaLedgerBalances(ledger.lines, effectiveCoa);

  const coaCategoryByCode = new Map(effectiveCoa.map((c) => [c.code, c.category]));
  let totalRevenue = 0;
  let totalExpense = 0;
  coaBalances.forEach((row) => {
    const cat = coaCategoryByCode.get(row.coaCode);
    if (cat === 'Income') totalRevenue += row.balance;
    else if (cat === 'Expense') totalExpense += row.balance;
  });

  totalRevenue = Math.round(totalRevenue * 100) / 100;
  totalExpense = Math.round(totalExpense * 100) / 100;
  const netSurplus = Math.round((totalRevenue - totalExpense) * 100) / 100;

  if (existing || Math.abs(netSurplus) < 0.01) {
    return {
      fiscalYear: year,
      closingDate: yearEnd,
      totalRevenue,
      totalExpense,
      netSurplus,
      alreadyClosed: Boolean(existing),
      existingClosingTxId: existing?.id,
      closingEntryTransaction: null,
    };
  }

  const isSurplus = netSurplus >= 0;
  const absAmount = Math.abs(netSurplus);

  return {
    fiscalYear: year,
    closingDate: yearEnd,
    totalRevenue,
    totalExpense,
    netSurplus,
    alreadyClosed: false,
    closingEntryTransaction: {
      date: yearEnd,
      accountId: '',
      type: isSurplus ? 'expense' : 'income',
      category: 'Jurnal Penutup Akhir Tahun',
      description: `[Year-End Closing FY ${year}] Penutupan ${isSurplus ? 'Surplus' : 'Defisit'} Bersih Tahunan (Pendapatan Rp ${Math.round(totalRevenue).toLocaleString('id-ID')} - Beban Rp ${Math.round(totalExpense).toLocaleString('id-ID')}) ke Laba Ditahan (3200)`,
      amount: absAmount,
      isAdjustment: true,
      adjustmentType: 'year_end_closing',
      adjustmentPeriodKey: periodKey,
      // Surplus: Dr 4400 (Ikhtisar Pendapatan/Laba-Rugi) / Cr 3200 (Laba Ditahan)
      // Deficit: Dr 3200 (Laba Ditahan) / Cr 5900 (Ikhtisar Beban/Laba-Rugi)
      coaDebitCode: isSurplus ? '4400' : '3200',
      coaCreditCode: isSurplus ? '3200' : '5900',
    },
  };
}

/**
 * Period Lock Guard: checks whether a transaction date falls inside a closed & locked monthly period.
 */
export function findLockedClosingForDate(
  dateStr: string | undefined,
  closings: MonthlyClosingStatement[] | undefined
): MonthlyClosingStatement | null {
  if (!dateStr || !Array.isArray(closings) || closings.length === 0) return null;
  const normalizedDate = String(dateStr).trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) return null;

  for (const closing of closings) {
    if (closing.status !== 'Done' || closing.isPeriodLocked === false) continue;
    const start = String(closing.periodStart || '').slice(0, 10);
    const end = String(closing.periodEnd || '').slice(0, 10);
    if (start && end && normalizedDate >= start && normalizedDate <= end) {
      return closing;
    }
  }
  return null;
}

/**
 * Source Document Filing Helpers (matches source-document-filing SKILL.md)
 */
export function buildDocumentIndexKey(documentDate: string, partyName: string): string {
  const safeDate = String(documentDate || toLocalYYYYMMDD()).slice(0, 10);
  const match = safeDate.match(/^(\d{4})-(\d{2})/);
  const ym = match ? `${match[1]}/${match[2]}` : `${new Date().getFullYear()}/${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const slug = String(partyName || 'UMUM')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24) || 'UMUM';
  return `${ym}/${slug}`;
}

export function buildNextDocumentReference(
  existingDocs: SourceDocumentRecord[],
  yearStr?: string
): string {
  const year = yearStr || String(new Date().getFullYear());
  const prefix = `DOC-${year}-`;
  let maxSeq = 0;
  existingDocs.forEach((doc) => {
    const ref = String(doc.documentReference || '');
    if (ref.startsWith(prefix)) {
      const seq = parseInt(ref.slice(prefix.length), 10);
      if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  });
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function validateSourceDocumentVerification(doc: Pick<SourceDocumentRecord, 'documentAvailability' | 'verificationStatus'>): {
  valid: boolean;
  reason?: string;
} {
  if (
    doc.verificationStatus === 'Done' &&
    (doc.documentAvailability === 'Awaiting from party' || doc.documentAvailability === 'Not available')
  ) {
    return {
      valid: false,
      reason: `Dokumen tidak dapat ditandai "Done" selama ketersediaan masih "${doc.documentAvailability}".`,
    };
  }
  return { valid: true };
}

/**
 * Audit Preparation Helpers (matches audit-preparation SKILL.md)
 */
export function computeAuditDaysPending(
  requestedDate: string,
  receivedDate?: string,
  referenceTodayStr?: string
): number {
  const start = parseLocalDate(requestedDate);
  const end = parseLocalDate(receivedDate || referenceTodayStr || toLocalYYYYMMDD());
  if (!start || !end) return 0;
  start.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  const diffDays = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

export function validateAuditItemCompletion(
  item: Pick<AuditPreparationItem, 'status' | 'receivedDate' | 'queryRaised' | 'auditorNote' | 'adjustmentRequired' | 'adjusted'>
): { valid: boolean; blockers: string[] } {
  const blockers: string[] = [];
  if (item.status === 'Done') {
    if (!item.receivedDate || !item.receivedDate.trim()) {
      blockers.push('Tanggal diterima (Received Date) wajib diisi sebelum status ditandai Done.');
    }
    if (item.queryRaised === 'Yes' && (!item.auditorNote || !item.auditorNote.trim())) {
      blockers.push('Terdapat Query Raised = Yes, isi jawaban/catatan auditor terlebih dahulu.');
    }
    if (item.adjustmentRequired === 'Yes' && item.adjusted !== 'Yes') {
      blockers.push('Adjustment Required = Yes, pastikan status Adjusted sudah "Yes" sebelum menutup item.');
    }
  }
  return { valid: blockers.length === 0, blockers };
}

export function createStandardPersonalAuditChecklist(
  fiscalYear: string,
  todayStr: string,
  preparedBy: string
): AuditPreparationItem[] {
  const fy = String(fiscalYear || new Date().getFullYear()).trim();
  const baseDate = todayStr || toLocalYYYYMMDD();
  const prep = preparedBy || 'Pengguna';

  const templates: Array<{
    key: string;
    section: string;
    auditItem: string;
    documentRequired: string;
    referenceLocation: string;
  }> = [
    {
      key: 'fin-tb',
      section: 'Financial Information',
      auditItem: 'Neraca Saldo, Laba-Rugi & Neraca Tahunan',
      documentRequired: 'Rekap Neraca Saldo seimbang, Laporan Laba-Rugi 12 bulan, Neraca akhir tahun, & Arus Kas.',
      referenceLocation: `Audit File ${fy} / Section A`,
    },
    {
      key: 'fin-close',
      section: 'Financial Information',
      auditItem: 'Register Tutup Buku Bulanan (12 Periode)',
      documentRequired: 'Catatan checklist rekonsiliasi bulanan Jan–Des dengan status Done.',
      referenceLocation: `Audit File ${fy} / Section A`,
    },
    {
      key: 'perm-id',
      section: 'Permanent Company Documents',
      auditItem: 'Dokumen Identitas & NPWP Pribadi (Asli Berlaku)',
      documentRequired: 'Salinan terverifikasi KTP, NPWP/NIK 16 digit, Kartu Keluarga, dan aktivasi EFIN.',
      referenceLocation: `Audit File ${fy} / Section B`,
    },
    {
      key: 'rev-inc',
      section: 'Revenue & Receivable Documents',
      auditItem: 'Rekap Sumber Pendapatan & Bukti Dividen/Bunga',
      documentRequired: 'Daftar pendapatan usaha/freelance, bukti dividen saham/reksadana, dan daftar piutang pribadi.',
      referenceLocation: `Audit File ${fy} / Section C`,
    },
    {
      key: 'pay-cc',
      section: 'Purchase & Payable Documents',
      auditItem: 'Rekap Tagihan Kartu Kredit, PayLater & Utang',
      documentRequired: 'Billing statement akhir tahun seluruh kartu kredit, PayLater, & jadwal angsuran utang aktif.',
      referenceLocation: `Audit File ${fy} / Section D`,
    },
    {
      key: 'bank-stmt',
      section: 'Banking & Financing',
      auditItem: 'Rekening Koran & Rekonsiliasi Seluruh Bank/E-Wallet',
      documentRequired: 'e-Statement asli seluruh rekening bank & e-wallet per 31 Desember + bukti rekonsiliasi.',
      referenceLocation: `Audit File ${fy} / Section E`,
    },
    {
      key: 'bank-kpr',
      section: 'Banking & Financing',
      auditItem: 'Akad KPR & Surat Keterangan Sisa Pokok Bank',
      documentRequired: 'Perjanjian kredit KPR/KTA asli & konfirmasi baki debet akhir tahun dari bank.',
      referenceLocation: `Audit File ${fy} / Section E`,
    },
    {
      key: 'payroll-a1',
      section: 'Payroll',
      auditItem: 'Bukti Potong PPh 21 (1721-A1/A2) & Slip Gaji',
      documentRequired: 'Formulir 1721-A1/A2 asli dari pemberi kerja & rekap slip gaji tahunan.',
      referenceLocation: `Audit File ${fy} / Section F`,
    },
    {
      key: 'fa-reg',
      section: 'Fixed Assets',
      auditItem: 'Daftar Aset Tetap, Sertifikat/BPKB & Jadwal Penyusutan',
      documentRequired: 'SHM/AJB properti, BPKB kendaraan, faktur aset bernilai material, & jurnal depresiasi.',
      referenceLocation: `Audit File ${fy} / Section G`,
    },
    {
      key: 'tax-spt',
      section: 'Tax & Statutory Documents',
      auditItem: 'SPT Tahunan OP, BPE & Bukti Setor Pajak (SSP/NTPN)',
      documentRequired: 'Arsip SPT Tahunan sebelumnya + BPE resmi, bukti bayar PPh Final UMKM/PBB, & BPJS.',
      referenceLocation: `Audit File ${fy} / Section H`,
    },
    {
      key: 'other-inv',
      section: 'Other Supporting Documents',
      auditItem: 'Laporan Portofolio Investasi & Polis Asuransi',
      documentRequired: 'Laporan RDN/sekuritas, reksadana, logam mulia, dana darurat, & polis asuransi aktif.',
      referenceLocation: `Audit File ${fy} / Section I`,
    },
    {
      key: 'wp-adj',
      section: 'Audit Working Papers',
      auditItem: 'Kertas Kerja Jurnal Penyesuaian & Log Integritas',
      documentRequired: 'Daftar jurnal penyesuaian non-kas, bukti rekonsiliasi saldo, & laporan 0 anomali integritas.',
      referenceLocation: `Audit File ${fy} / Section J`,
    },
  ];

  return templates.map((t) => ({
    id: `aud-${fy}-${t.key}`,
    auditItem: t.auditItem,
    section: t.section,
    documentRequired: t.documentRequired,
    referenceLocation: t.referenceLocation,
    periodCovered: `FY ${fy}`,
    requestedDate: baseDate,
    receivedDate: '',
    daysPending: 0,
    preparedBy: prep,
    reviewedBy: '',
    queryRaised: 'No',
    queryDetail: '',
    auditorNote: '',
    adjustmentRequired: 'No',
    adjustmentReference: '',
    adjusted: 'Not Required',
    status: 'Not started',
    notes: '',
    updatedAt: new Date().toISOString(),
  }));
}

export interface AuditReadinessSummary {
  total: number;
  done: number;
  inProgress: number;
  blocked: number;
  notStarted: number;
  readinessPct: number;
  openQueries: number;
  pendingAdjustments: number;
  avgDaysPending: number;
  bySection: Array<{ section: string; total: number; done: number; pct: number }>;
}

export function summarizeAuditReadiness(
  items: AuditPreparationItem[],
  todayStr?: string
): AuditReadinessSummary {
  const active = items.filter((i) => i.status !== 'Cancelled');
  const total = active.length;
  const done = active.filter((i) => i.status === 'Done').length;
  const inProgress = active.filter((i) => i.status === 'In progress').length;
  const blocked = active.filter((i) => i.status === 'Blocked').length;
  const notStarted = active.filter((i) => i.status === 'Not started').length;
  const readinessPct = total > 0 ? Math.round((done / total) * 100) : 0;

  const openQueries = active.filter(
    (i) => i.queryRaised === 'Yes' && (!i.auditorNote || !i.auditorNote.trim() || i.status !== 'Done')
  ).length;
  const pendingAdjustments = active.filter(
    (i) => i.adjustmentRequired === 'Yes' && i.adjusted !== 'Yes'
  ).length;

  const totalPendingDays = active.reduce(
    (sum, i) => sum + computeAuditDaysPending(i.requestedDate, i.receivedDate, todayStr),
    0
  );
  const avgDaysPending = total > 0 ? Math.round(totalPendingDays / total) : 0;

  const sectionMap = new Map<string, { total: number; done: number }>();
  active.forEach((item) => {
    const sec = item.section || 'Other Supporting Documents';
    const curr = sectionMap.get(sec) || { total: 0, done: 0 };
    curr.total += 1;
    if (item.status === 'Done') curr.done += 1;
    sectionMap.set(sec, curr);
  });

  const bySection = Array.from(sectionMap.entries()).map(([section, stats]) => ({
    section,
    total: stats.total,
    done: stats.done,
    pct: stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0,
  }));

  return {
    total,
    done,
    inProgress,
    blocked,
    notStarted,
    readinessPct,
    openQueries,
    pendingAdjustments,
    avgDaysPending,
    bySection,
  };
}

/**
 * Exact Skill-Aligned CSV Exporters (formula-injection protected via escapeCsvCell)
 */
export function buildMonthlyClosingCSV(records: MonthlyClosingStatement[]): string {
  const headers = [
    'Closing Number',
    'Period Start',
    'Period End',
    'Entries Completed',
    'Cash Reconciled',
    'Bank Reconciled',
    'Party Ledgers Reconciled',
    'Inventory Reconciled',
    'TDS Reconciled',
    'Other Statutory Liabilities Reconciled',
    'Receivables Reviewed',
    'Payables Reviewed',
    'Depreciation Recorded',
    'Accruals & Prepayments Reviewed',
    'VAT/Tax Account Reviewed',
    'Trial Balance Prepared',
    'Financial Statements Prepared',
    'Revenue',
    'Gross Profit',
    'Net Profit/Loss',
    'Receivables Outstanding',
    'Payables Outstanding',
    'Working Capital',
    'Cash Flow Position',
    'Financial Position',
    'Open Adjustments',
    'Closing Date',
    'Prepared By',
    'Reviewed By',
    'Status',
    'Notes',
    'Closing ID',
  ];

  const rows = records.map((r) =>
    [
      r.closingNumber,
      r.periodStart,
      r.periodEnd,
      r.entriesCompleted,
      r.cashReconciled,
      r.bankReconciled,
      r.partyLedgersReconciled,
      r.inventoryReconciled,
      r.tdsReconciled,
      r.otherStatutoryLiabilitiesReconciled,
      r.receivablesReviewed,
      r.payablesReviewed,
      Number(r.depreciationRecorded || 0).toFixed(2),
      r.accrualsPrepaymentsReviewed,
      r.vatTaxAccountReviewed,
      r.trialBalancePrepared,
      r.financialStatementsPrepared,
      Number(r.revenue || 0).toFixed(2),
      Number(r.grossProfit || 0).toFixed(2),
      Number(r.netProfitLoss || 0).toFixed(2),
      Number(r.receivablesOutstanding || 0).toFixed(2),
      Number(r.payablesOutstanding || 0).toFixed(2),
      Number(r.workingCapital || 0).toFixed(2),
      Number(r.cashFlowPosition || 0).toFixed(2),
      r.financialPosition,
      String(r.openAdjustments ?? 0),
      r.closingDate || '',
      r.preparedBy,
      r.reviewedBy,
      r.status,
      r.notes || '',
      r.id,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function buildSourceDocumentsCSV(records: SourceDocumentRecord[]): string {
  const headers = [
    'Document Reference',
    'Document Type',
    'Document Number',
    'Document Date',
    'Party Name',
    'Party PAN/VAT',
    'Amount',
    'Currency',
    'Tax Amount',
    'TDS Amount',
    'Source Department',
    'Index Key',
    'Storage Location',
    'Retention Period',
    'Linked Voucher',
    'Linked Transaction',
    'Document Availability',
    'Verification Status',
    'Verified By',
    'Verified Date',
    'Notes',
    'Document Filing ID',
  ];

  const rows = records.map((d) =>
    [
      d.documentReference,
      d.documentType,
      d.documentNumber,
      d.documentDate,
      d.partyName,
      d.partyTaxId || '',
      Number(d.amount || 0).toFixed(2),
      d.currency || 'IDR',
      Number(d.taxAmount || 0).toFixed(2),
      Number(d.tdsAmount || 0).toFixed(2),
      d.sourceDepartment,
      d.indexKey,
      d.storageLocation,
      d.retentionPeriod,
      d.linkedVoucher || '',
      d.linkedTransactionId || '',
      d.documentAvailability,
      d.verificationStatus,
      d.verifiedBy || '',
      d.verifiedDate || '',
      d.notes || '',
      d.id,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function buildAuditPreparationCSV(
  items: AuditPreparationItem[],
  todayStr?: string
): string {
  const headers = [
    'Audit Item',
    'Section',
    'Document Required',
    'Reference/Location',
    'Period Covered',
    'Requested Date',
    'Received Date',
    'Days Pending',
    'Prepared By',
    'Reviewed By',
    'Query Raised',
    'Query Detail',
    'Auditor Note',
    'Adjustment Required',
    'Adjustment Reference',
    'Adjusted',
    'Status',
    'Notes',
    'Audit File ID',
  ];

  const rows = items.map((item) =>
    [
      item.auditItem,
      item.section,
      item.documentRequired,
      item.referenceLocation,
      item.periodCovered,
      item.requestedDate,
      item.receivedDate || '',
      String(computeAuditDaysPending(item.requestedDate, item.receivedDate, todayStr)),
      item.preparedBy,
      item.reviewedBy,
      item.queryRaised,
      item.queryDetail || '',
      item.auditorNote || '',
      item.adjustmentRequired,
      item.adjustmentReference || '',
      item.adjusted,
      item.status,
      item.notes || '',
      item.id,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
