import {
  Account,
  Debt,
  PartyLedgerReconciliationRecord,
  PettyCashEntryRecord,
  PettyCashVarianceStatus,
} from '../types';
import { escapeCsvCell } from './exportMonthlyTransactionsCsv';
import { getPeriodBounds } from './monthlyClosingAudit';
import { isCreditAccount, toLocalYYYYMMDD } from './accountingEngine';

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

// =============================================================================
// 1. PARTY LEDGER RECONCILIATION (27 Canonical Columns)
// =============================================================================

export const PARTY_RECON_CSV_HEADERS: readonly string[] = [
  'Reconciliation Number',
  'Period Start',
  'Period End',
  'Party Type',
  'Party Name',
  'Party PAN/VAT',
  'Ledger Balance',
  'Statement Balance',
  'Difference',
  'Missing Invoices',
  'Missing Receipts/Payments',
  'Duplicate Entries',
  'Credit/Debit Notes',
  'Unadjusted Advances',
  'Confirmation Sent',
  'Confirmation Date',
  'Confirmation Status',
  'Difference Reason',
  'Adjustment Required',
  'Adjustment Entry',
  'Adjustment Date',
  'Adjusted By',
  'Reconciliation Frequency',
  'Reviewed By',
  'Status',
  'Notes',
  'Reconciliation ID',
] as const;

export function buildNextPartyReconNumber(
  period: string,
  existing: PartyLedgerReconciliationRecord[]
): string {
  const safePeriod = /^\d{4}-\d{2}$/.test(period) ? period : toLocalYYYYMMDD().slice(0, 7);
  const prefix = `PLR-${safePeriod}-`;
  let maxSeq = 0;
  for (const row of existing) {
    if (row.reconciliationNumber?.startsWith(prefix)) {
      const seq = Number(row.reconciliationNumber.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function computePartyDifference(ledgerBalance: number, statementBalance: number): number {
  return round2((Number(ledgerBalance) || 0) - (Number(statementBalance) || 0));
}

export interface PartyReconComplianceResult {
  canMarkDone: boolean;
  blockers: string[];
  warnings: string[];
  hasDifference: boolean;
  difference: number;
}

/**
 * Strict procedural accounting gate for Party Ledger Reconciliation:
 * - Never mark Done when Confirmation Status is Disputed or Status is Blocked.
 * - Never mark Done when non-zero Difference lacks Difference Reason.
 * - Never mark Done when Adjustment Required = Yes without Adjustment Entry & Adjustment Date.
 * - Never mark Done when Confirmation Sent = Yes without Confirmation Date or still Pending with unexplained diff.
 */
export function evaluatePartyReconCompliance(
  record: Pick<
    PartyLedgerReconciliationRecord,
    | 'ledgerBalance'
    | 'statementBalance'
    | 'confirmationSent'
    | 'confirmationDate'
    | 'confirmationStatus'
    | 'differenceReason'
    | 'adjustmentRequired'
    | 'adjustmentEntry'
    | 'adjustmentDate'
    | 'status'
  >
): PartyReconComplianceResult {
  const difference = computePartyDifference(record.ledgerBalance, record.statementBalance);
  const hasDifference = Math.abs(difference) >= 0.01;
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (record.status === 'Blocked') {
    blockers.push('Status masih Blocked — selesaikan kendala terlebih dahulu.');
  }
  if (record.confirmationStatus === 'Disputed') {
    blockers.push('Status konfirmasi masih Disputed — selesaikan sengketa saldo dengan pihak terkait.');
  }
  if (hasDifference && !(record.differenceReason || '').trim()) {
    blockers.push('Terdapat selisih saldo namun Alasan Selisih (Difference Reason) belum diisi.');
  }
  if (hasDifference && record.adjustmentRequired === 'Yes') {
    if (!(record.adjustmentEntry || '').trim()) {
      blockers.push('Adjustment Required = Yes tetapi Referensi Jurnal Penyesuaian (Adjustment Entry) kosong.');
    }
    if (!(record.adjustmentDate || '').trim()) {
      blockers.push('Adjustment Required = Yes tetapi Tanggal Penyesuaian (Adjustment Date) kosong.');
    }
  }
  if (record.confirmationSent === 'Yes' && !(record.confirmationDate || '').trim()) {
    blockers.push('Confirmation Sent = Yes tetapi Confirmation Date belum diisi.');
  }
  if (hasDifference && record.adjustmentRequired === 'No' && record.confirmationStatus !== 'Confirmed') {
    warnings.push('Selisih tidak memerlukan penyesuaian (mis. timing difference), sebaiknya tunggu konfirmasi Confirmed.');
  }
  if (record.confirmationSent === 'No') {
    warnings.push('Surat/bukti konfirmasi saldo belum dikirim ke pihak terkait.');
  }

  return {
    canMarkDone: blockers.length === 0,
    blockers,
    warnings,
    hasDifference,
    difference,
  };
}

/**
 * 1-click auto-population of Party Ledger Reconciliation rows from active Debts,
 * Credit Cards, and Bank Accounts for a selected month (YYYY-MM).
 */
export function suggestPartyLedgerItems(
  period: string,
  debts: Debt[],
  accounts: Account[],
  existing: PartyLedgerReconciliationRecord[],
  reviewerName = 'Pemilik Akun'
): PartyLedgerReconciliationRecord[] {
  const { periodStart, periodEnd } = getPeriodBounds(period);
  const existingKeys = new Set(
    existing.map(
      (r) =>
        `${(r.partyName || '').trim().toLowerCase()}|${r.periodStart}|${r.periodEnd}`
    )
  );

  const created: PartyLedgerReconciliationRecord[] = [];
  const workingList = [...existing];

  const pushCandidate = (
    partyType: string,
    partyName: string,
    ledgerBalance: number,
    notes: string
  ) => {
    const cleanName = partyName.trim();
    if (!cleanName) return;
    const key = `${cleanName.toLowerCase()}|${periodStart}|${periodEnd}`;
    if (existingKeys.has(key)) return;
    existingKeys.add(key);

    const reconNo = buildNextPartyReconNumber(period, workingList);
    const roundedBal = round2(ledgerBalance);
    const rec: PartyLedgerReconciliationRecord = {
      id: `plr-${period}-${Date.now()}-${created.length + 1}`,
      reconciliationNumber: reconNo,
      periodStart,
      periodEnd,
      partyType,
      partyName: cleanName,
      partyPanVat: '',
      ledgerBalance: roundedBal,
      statementBalance: roundedBal, // User updates from actual bank/lender statement
      difference: 0,
      missingInvoices: '',
      missingReceiptsPayments: '',
      duplicateEntries: '',
      creditDebitNotes: '',
      unadjustedAdvances: '',
      confirmationSent: 'No',
      confirmationDate: '',
      confirmationStatus: 'Not Sent',
      differenceReason: '',
      adjustmentRequired: 'No',
      adjustmentEntry: '',
      adjustmentDate: '',
      adjustedBy: '',
      reconciliationFrequency: 'Monthly',
      reviewedBy: reviewerName,
      status: 'In progress',
      notes,
      updatedAt: new Date().toISOString(),
    };
    workingList.push(rec);
    created.push(rec);
  };

  // 1. Active Debts (KPR, KTA, PayLater, Pinjaman) -> Supplier/Creditor
  debts
    .filter((d) => Number(d.balance) > 0)
    .forEach((d) => {
      pushCandidate(
        'Supplier/Creditor',
        d.name,
        Number(d.balance) || 0,
        `Auto-sinkron dari modul Utang (${d.category || 'Kewajiban'}). Perbarui Statement Balance sesuai e-Statement kreditur.`
      );
    });

  // 2. Bank & E-Wallet Accounts -> Bank
  accounts
    .filter((a) => !isCreditAccount(a) && (a.type === 'bank' || a.type === 'e-wallet'))
    .forEach((a) => {
      pushCandidate(
        'Bank',
        a.name,
        Number(a.currentBalance) || 0,
        `Auto-sinkron dari Rekening (${a.type}). Cocokkan dengan saldo akhir rekening koran periode ${period}.`
      );
    });

  // 3. Credit Card Accounts -> Bank (outstanding balance)
  accounts
    .filter((a) => isCreditAccount(a))
    .forEach((a) => {
      const limit = Number(a.creditLimit ?? a.startingBalance) || 0;
      const available = Number(a.currentBalance);
      const used = Number.isFinite(Number(a.usedLimit))
        ? Math.max(0, Number(a.usedLimit))
        : Number.isFinite(available)
          ? Math.max(0, limit - available)
          : 0;
      const creditLabel = a.type === 'paylater' ? 'Tagihan PayLater' : 'Tagihan Kartu Kredit';
      pushCandidate(
        'Bank',
        `${a.name} (${creditLabel})`,
        used,
        `Auto-sinkron dari ${a.type === 'paylater' ? 'PayLater' : 'Kartu Kredit'} (limit terpakai). Cocokkan dengan lembar tagihan (billing statement) ${period}.`
      );
    });

  return created;
}

export interface PartyReconSummary {
  totalParties: number;
  doneCount: number;
  confirmedCount: number;
  disputedCount: number;
  unreconciledCount: number;
  totalAbsDifference: number;
  allDone: boolean;
}

export function computePartyReconSummary(
  records: PartyLedgerReconciliationRecord[],
  period?: string
): PartyReconSummary {
  const scoped = period
    ? (() => {
        const { periodStart, periodEnd } = getPeriodBounds(period);
        return records.filter((r) => {
          const rs = (r.periodStart || '').slice(0, 10);
          const re = (r.periodEnd || '').slice(0, 10);
          if (rs && re) return rs <= periodEnd && re >= periodStart;
          return rs.startsWith(period) || re.startsWith(period);
        });
      })()
    : records;

  let doneCount = 0;
  let confirmedCount = 0;
  let disputedCount = 0;
  let unreconciledCount = 0;
  let totalAbsDifference = 0;

  for (const r of scoped) {
    const diff = computePartyDifference(r.ledgerBalance, r.statementBalance);
    const compliance = evaluatePartyReconCompliance(r);
    if (r.status === 'Done' && compliance.canMarkDone) doneCount++;
    if (r.confirmationStatus === 'Confirmed') confirmedCount++;
    if (r.confirmationStatus === 'Disputed') disputedCount++;
    if (Math.abs(diff) >= 0.01) {
      unreconciledCount++;
      totalAbsDifference += Math.abs(diff);
    }
  }

  return {
    totalParties: scoped.length,
    doneCount,
    confirmedCount,
    disputedCount,
    unreconciledCount,
    totalAbsDifference: round2(totalAbsDifference),
    allDone: scoped.length > 0 && doneCount === scoped.length && disputedCount === 0,
  };
}

export function buildPartyReconCSV(records: PartyLedgerReconciliationRecord[]): string {
  const headerLine = PARTY_RECON_CSV_HEADERS.map(escapeCsvCell).join(',');
  const rows = records.map((r) => {
    const diff = computePartyDifference(r.ledgerBalance, r.statementBalance);
    return [
      r.reconciliationNumber,
      r.periodStart,
      r.periodEnd,
      r.partyType,
      r.partyName,
      r.partyPanVat || '',
      round2(r.ledgerBalance).toFixed(2),
      round2(r.statementBalance).toFixed(2),
      diff.toFixed(2),
      r.missingInvoices || '',
      r.missingReceiptsPayments || '',
      r.duplicateEntries || '',
      r.creditDebitNotes || '',
      r.unadjustedAdvances || '',
      r.confirmationSent,
      r.confirmationDate || '',
      r.confirmationStatus,
      r.differenceReason || '',
      r.adjustmentRequired,
      r.adjustmentEntry || '',
      r.adjustmentDate || '',
      r.adjustedBy || '',
      r.reconciliationFrequency,
      r.reviewedBy || '',
      r.status,
      r.notes || '',
      r.id,
    ]
      .map(escapeCsvCell)
      .join(',');
  });
  return '\uFEFF' + [headerLine, ...rows].join('\r\n');
}

// =============================================================================
// 2. PETTY CASH MANAGEMENT (24 Canonical Columns)
// =============================================================================

export const PETTY_CASH_CSV_HEADERS: readonly string[] = [
  'Entry Number',
  'Entry Date',
  'Entry Type',
  'Payee',
  'Purpose',
  'Cash Out',
  'Cash In',
  'Running Cash Balance',
  'Cash Limit',
  'Within Limit',
  'Custodian',
  'Supporting Document',
  'Document Reference',
  'Voucher Number',
  'Approved By',
  'Physical Count Date',
  'Physical Count',
  'Count Variance',
  'Variance Status',
  'Investigation Notes',
  'Ledger Account',
  'Entry Verified',
  'Notes',
  'Petty Cash ID',
] as const;

export function buildNextPettyCashNumber(
  period: string,
  existing: PettyCashEntryRecord[]
): string {
  const safePeriod = /^\d{4}-\d{2}$/.test(period) ? period : toLocalYYYYMMDD().slice(0, 7);
  const prefix = `PC-${safePeriod}-`;
  let maxSeq = 0;
  for (const row of existing) {
    if (row.entryNumber?.startsWith(prefix)) {
      const seq = Number(row.entryNumber.slice(prefix.length));
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

/**
 * Evaluates physical cash count vs running book balance.
 * CRITICAL ACCOUNTING RULE:
 * - Never invent 0 when physicalCount is blank/null/undefined.
 *   Blank physical count MUST yield countVariance = null & varianceStatus = 'Not counted'.
 * - When counted: countVariance = round2(runningCashBalance - physicalCount)
 *   - 0 -> 'Matched'
 *   - > 0 (book > physical) -> 'Short'
 *   - < 0 (physical > book) -> 'Over'
 */
export function evaluatePettyCashCount(
  runningCashBalance: number,
  physicalCount: number | null | undefined,
  previousStatus?: PettyCashVarianceStatus
): {
  physicalCount: number | null;
  countVariance: number | null;
  varianceStatus: PettyCashVarianceStatus;
} {
  if (physicalCount === null || physicalCount === undefined || !Number.isFinite(Number(physicalCount))) {
    return {
      physicalCount: null,
      countVariance: null,
      varianceStatus: 'Not counted',
    };
  }
  const cleanPhysical = round2(Number(physicalCount));
  const variance = round2((Number(runningCashBalance) || 0) - cleanPhysical);
  if (Math.abs(variance) < 0.01) {
    return {
      physicalCount: cleanPhysical,
      countVariance: 0,
      varianceStatus: 'Matched',
    };
  }
  if (previousStatus === 'Under Investigation') {
    return {
      physicalCount: cleanPhysical,
      countVariance: variance,
      varianceStatus: 'Under Investigation',
    };
  }
  return {
    physicalCount: cleanPhysical,
    countVariance: variance,
    varianceStatus: variance > 0 ? 'Short' : 'Over',
  };
}

/**
 * Recomputes running cash balances strictly in chronological order:
 *   Opening Float + Cash In - Cash Out = Running Cash Balance
 * Also updates `withinLimit` and re-evaluates `countVariance` & `varianceStatus`
 * without ever inventing 0 for uncounted rows.
 */
export function recomputePettyCashRunningBalances(
  entries: PettyCashEntryRecord[],
  openingFloat = 0
): PettyCashEntryRecord[] {
  const sorted = [...entries].sort((a, b) => {
    const dateCmp = (a.entryDate || '').localeCompare(b.entryDate || '');
    if (dateCmp !== 0) return dateCmp;
    const numCmp = (a.entryNumber || '').localeCompare(b.entryNumber || '');
    if (numCmp !== 0) return numCmp;
    return (a.id || '').localeCompare(b.id || '');
  });

  let running = round2(openingFloat);

  return sorted.map((entry) => {
    const cashIn = Math.max(0, round2(Number(entry.cashIn) || 0));
    const cashOut = Math.max(0, round2(Number(entry.cashOut) || 0));
    running = round2(running + cashIn - cashOut);
    const cashLimit = Math.max(0, round2(Number(entry.cashLimit) || 0));
    const withinLimit = cashLimit > 0 ? (running <= cashLimit ? 'Yes' : 'No') : 'Yes';
    const countEval = evaluatePettyCashCount(
      running,
      entry.physicalCount,
      entry.varianceStatus
    );

    return {
      ...entry,
      cashIn,
      cashOut,
      runningCashBalance: running,
      cashLimit,
      withinLimit,
      physicalCount: countEval.physicalCount,
      countVariance: countEval.countVariance,
      varianceStatus: countEval.varianceStatus,
    };
  });
}

export interface PettyCashComplianceResult {
  canVerify: boolean;
  blockers: string[];
  warnings: string[];
}

/**
 * Strict verification gate for Petty Cash entries:
 * - Never verify if Running Cash Balance < 0 (negative physical cash is impossible).
 * - Payment entries must specify Supporting Document and Voucher/Document Reference.
 * - Count entries must have an actual Physical Count (cannot be Not counted).
 * - Short / Over / Under Investigation rows require Investigation Notes before verifying.
 * - Exceeding Cash Limit requires Approved By sign-off.
 */
export function evaluatePettyCashCompliance(
  entry: PettyCashEntryRecord
): PettyCashComplianceResult {
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (entry.runningCashBalance < -0.009) {
    blockers.push('Running Cash Balance negatif — kas kecil fisik tidak boleh minus, catat Replenishment/koreksi dulu.');
  }
  if (entry.entryType === 'Payment') {
    if (!(entry.supportingDocument || '').trim()) {
      blockers.push('Pengeluaran kas kecil wajib mencantumkan jenis Supporting Document.');
    }
    if (!(entry.documentReference || '').trim() && !(entry.voucherNumber || '').trim()) {
      blockers.push('Pengeluaran kas kecil wajib memiliki Document Reference atau Voucher Number.');
    }
  }
  if (entry.entryType === 'Count') {
    if (entry.physicalCount === null || entry.physicalCount === undefined || entry.varianceStatus === 'Not counted') {
      blockers.push('Entri Cash Count belum memiliki hasil hitung fisik (Physical Count).');
    }
    if (!(entry.physicalCountDate || '').trim()) {
      blockers.push('Entri Cash Count wajib memiliki Physical Count Date.');
    }
  }
  if (
    entry.varianceStatus === 'Short' ||
    entry.varianceStatus === 'Over' ||
    entry.varianceStatus === 'Under Investigation'
  ) {
    if (!(entry.investigationNotes || '').trim()) {
      blockers.push(`Selisih hitung fisik (${entry.varianceStatus}) wajib dilengkapi Investigation Notes.`);
    }
  }
  if (entry.withinLimit === 'No') {
    if (!(entry.approvedBy || '').trim()) {
      blockers.push('Saldo melebihi batas imprest (Cash Limit) — wajib diisi Approved By.');
    } else {
      warnings.push('Saldo melampaui Cash Limit imprest yang ditetapkan.');
    }
  }
  if (!(entry.custodian || '').trim()) {
    warnings.push('Nama Custodian pemegang kas kecil belum diisi.');
  }

  return {
    canVerify: blockers.length === 0,
    blockers,
    warnings,
  };
}

export interface PettyCashSummary {
  totalEntries: number;
  totalCashIn: number;
  totalCashOut: number;
  closingBalance: number;
  cashLimit: number;
  withinLimit: boolean;
  verifiedCount: number;
  countedCount: number;
  uncountedCount: number;
  varianceCount: number;
  latestCountDate: string | null;
  latestCountVariance: number | null;
  latestVarianceStatus: PettyCashVarianceStatus;
}

export function computePettyCashSummary(
  entries: PettyCashEntryRecord[],
  period?: string,
  openingFloat = 0
): PettyCashSummary {
  const normalizedAll = recomputePettyCashRunningBalances(entries, openingFloat);
  const scoped = period
    ? normalizedAll.filter((e) => (e.entryDate || '').startsWith(period))
    : normalizedAll;

  let totalCashIn = 0;
  let totalCashOut = 0;
  let verifiedCount = 0;
  let countedCount = 0;
  let varianceCount = 0;

  let latestCountDate: string | null = null;
  let latestCountVariance: number | null = null;
  let latestVarianceStatus: PettyCashVarianceStatus = 'Not counted';

  for (const e of scoped) {
    totalCashIn += e.cashIn;
    totalCashOut += e.cashOut;
    if (e.entryVerified === 'Yes') verifiedCount++;
    if (e.physicalCount !== null && e.physicalCount !== undefined) {
      countedCount++;
      latestCountDate = e.physicalCountDate || e.entryDate;
      latestCountVariance = e.countVariance;
      latestVarianceStatus = e.varianceStatus;
      if (e.varianceStatus !== 'Matched' && e.varianceStatus !== 'Not counted') {
        varianceCount++;
      }
    }
  }

  const lastEntry = scoped[scoped.length - 1];
  const priorPeriodEntries = period
    ? normalizedAll.filter((e) => (e.entryDate || '') < `${period}-01`)
    : [];
  const carriedForwardEntry = priorPeriodEntries[priorPeriodEntries.length - 1];
  const closingBalance = lastEntry
    ? lastEntry.runningCashBalance
    : carriedForwardEntry
      ? carriedForwardEntry.runningCashBalance
      : round2(openingFloat);
  const cashLimit = lastEntry
    ? lastEntry.cashLimit
    : carriedForwardEntry
      ? carriedForwardEntry.cashLimit
      : 0;

  return {
    totalEntries: scoped.length,
    totalCashIn: round2(totalCashIn),
    totalCashOut: round2(totalCashOut),
    closingBalance,
    cashLimit,
    withinLimit: cashLimit <= 0 || closingBalance <= cashLimit,
    verifiedCount,
    countedCount,
    uncountedCount: scoped.length - countedCount,
    varianceCount,
    latestCountDate,
    latestCountVariance,
    latestVarianceStatus,
  };
}

export function buildPettyCashCSV(
  entries: PettyCashEntryRecord[],
  openingFloat = 0
): string {
  const normalized = recomputePettyCashRunningBalances(entries, openingFloat);
  const headerLine = PETTY_CASH_CSV_HEADERS.map(escapeCsvCell).join(',');
  const rows = normalized.map((e) =>
    [
      e.entryNumber,
      e.entryDate,
      e.entryType,
      e.payee,
      e.purpose,
      round2(e.cashOut).toFixed(2),
      round2(e.cashIn).toFixed(2),
      round2(e.runningCashBalance).toFixed(2),
      round2(e.cashLimit).toFixed(2),
      e.withinLimit,
      e.custodian,
      e.supportingDocument || '',
      e.documentReference || '',
      e.voucherNumber || '',
      e.approvedBy || '',
      e.physicalCountDate || '',
      e.physicalCount === null || e.physicalCount === undefined ? '' : round2(e.physicalCount).toFixed(2),
      e.countVariance === null || e.countVariance === undefined ? '' : round2(e.countVariance).toFixed(2),
      e.varianceStatus,
      e.investigationNotes || '',
      e.ledgerAccount,
      e.entryVerified,
      e.notes || '',
      e.id,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return '\uFEFF' + [headerLine, ...rows].join('\r\n');
}
