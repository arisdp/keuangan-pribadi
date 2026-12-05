import {
  Account,
  AuditWorkflowStatus,
  DayBookDuplicateCheck,
  DayBookEntry,
  DayBookReconciliationStatus,
  DayBookSection,
  SourceDocumentRecord,
  TdsBookingRecord,
  TdsReconciliationStatus,
  Transaction,
} from '../types';
import {
  getTransactionAccountDelta,
  isCreditAccount,
  normalizeAbsAmount,
  normalizeLedgerDateYYYYMMDD,
} from './accountingEngine';
import { escapeCsvCell } from './exportMonthlyTransactionsCsv';

// ============================================================================
// 1. DAY BOOK ENGINE (Skill: day-book — 31 Canonical Columns)
// ============================================================================

export const DAY_BOOK_CSV_HEADERS = [
  'Entry Number',
  'Entry Date',
  'Row Type',
  'Book Section',
  'Transaction Reference',
  'Voucher Number',
  'Party',
  'Narration',
  'Mode',
  'Cash In',
  'Cash Out',
  'Opening Cash Balance',
  'Cash Closing Balance',
  'Bank In',
  'Bank Out',
  'Opening Bank Balance',
  'Bank Closing Balance',
  'Digital In',
  'Digital Out',
  'Opening Digital Balance',
  'Digital Closing Balance',
  'Debit/Credit Presentation',
  'Source Documents',
  'Duplicate Check',
  'Balance Difference',
  'Reconciliation Status',
  'Prepared By',
  'Reviewed By',
  'Entry Verified',
  'Notes',
  'Day Book ID',
] as const;

export const DEFAULT_DEBIT_CREDIT_PRESENTATION =
  'Nusantara Wealth Double-Entry (Masuk = Debet Kas/Bank, Keluar = Kredit Kas/Bank)';

export function round2(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}

export function classifyAccountToBookSection(
  account?: Pick<Account, 'type'> | null
): Exclude<DayBookSection, 'All Books'> | null {
  if (!account || isCreditAccount(account)) return null;
  if (account.type === 'cash') return 'Cash Book';
  if (account.type === 'bank') return 'Bank Book';
  return 'Digital Payments Book';
}

export function defaultModeForBookSection(
  section: Exclude<DayBookSection, 'All Books'>
): string {
  if (section === 'Cash Book') return 'Cash';
  if (section === 'Bank Book') return 'Bank Transfer';
  return 'QRIS / E-Wallet';
}

export interface BookReconciliationOutcome {
  cashStatus: DayBookReconciliationStatus;
  bankStatus: DayBookReconciliationStatus;
  digitalStatus: DayBookReconciliationStatus;
  cashDiff: number | null;
  bankDiff: number | null;
  digitalDiff: number | null;
  /** Signed total difference across counted books; null if NO book was counted (NEVER invent 0) */
  totalBalanceDifference: number | null;
  /** Worst of the three books, never the best */
  overallStatus: DayBookReconciliationStatus;
}

const RECON_SEVERITY_ORDER: Record<DayBookReconciliationStatus, number> = {
  Reconciled: 0,
  Unknown: 1,
  'Needs Review': 2,
  Unreconciled: 3,
};

function isFiniteCount(val: number | null | undefined): val is number {
  return val !== null && val !== undefined && Number.isFinite(Number(val));
}

/**
 * Evaluates day-end book reconciliation strictly per `day-book` rules:
 * - Never invents zero for an uncounted balance (null/undefined -> `Unknown`).
 * - Signed difference = counted - bookClosing (negative if book > counted, positive if book < counted).
 * - Overall Reconciliation Status is ALWAYS the WORST of the three books.
 */
export function evaluateDayBookReconciliation(params: {
  bookCashClosing: number;
  bookBankClosing: number;
  bookDigitalClosing: number;
  countedCashBalance?: number | null;
  countedBankBalance?: number | null;
  countedDigitalBalance?: number | null;
  hasCashBook?: boolean;
  hasBankBook?: boolean;
  hasDigitalBook?: boolean;
  forceUnreconciledIfDiff?: boolean;
}): BookReconciliationOutcome {
  const {
    bookCashClosing,
    bookBankClosing,
    bookDigitalClosing,
    countedCashBalance,
    countedBankBalance,
    countedDigitalBalance,
    hasCashBook = true,
    hasBankBook = true,
    hasDigitalBook = true,
    forceUnreconciledIfDiff = false,
  } = params;

  const evalBook = (
    bookClosing: number,
    counted: number | null | undefined,
    tracked: boolean
  ): { status: DayBookReconciliationStatus; diff: number | null } => {
    if (!tracked && !isFiniteCount(counted)) {
      return { status: 'Reconciled', diff: null };
    }
    if (!isFiniteCount(counted)) {
      return { status: 'Unknown', diff: null };
    }
    const diff = round2(Number(counted) - round2(bookClosing));
    if (Math.abs(diff) < 0.01) {
      return { status: 'Reconciled', diff: 0 };
    }
    return {
      status: forceUnreconciledIfDiff ? 'Unreconciled' : 'Needs Review',
      diff,
    };
  };

  const cash = evalBook(bookCashClosing, countedCashBalance, hasCashBook);
  const bank = evalBook(bookBankClosing, countedBankBalance, hasBankBook);
  const digital = evalBook(bookDigitalClosing, countedDigitalBalance, hasDigitalBook);

  const countedDiffs = [cash.diff, bank.diff, digital.diff].filter(
    (d): d is number => d !== null
  );
  const totalBalanceDifference =
    countedDiffs.length > 0
      ? round2(countedDiffs.reduce((sum, d) => sum + d, 0))
      : null;

  const statuses: DayBookReconciliationStatus[] = [
    cash.status,
    bank.status,
    digital.status,
  ];
  const overallStatus = statuses.reduce<DayBookReconciliationStatus>((worst, cur) =>
    RECON_SEVERITY_ORDER[cur] > RECON_SEVERITY_ORDER[worst] ? cur : worst,
    'Reconciled'
  );

  return {
    cashStatus: cash.status,
    bankStatus: bank.status,
    digitalStatus: digital.status,
    cashDiff: cash.diff,
    bankDiff: bank.diff,
    digitalDiff: digital.diff,
    totalBalanceDifference,
    overallStatus,
  };
}

export interface DayBookGateCheck {
  canMarkDone: boolean;
  blockers: string[];
}

/**
 * Enforces the `day-book` verification gate:
 * A day is NEVER `Done` while Duplicate Check !== 'Checked - Clear',
 * Reconciliation Status !== 'Reconciled', or Entry Verified === 'Blocked'.
 */
export function evaluateDayBookDoneGate(entry: {
  duplicateCheck: DayBookDuplicateCheck;
  reconciliationStatus: DayBookReconciliationStatus;
  entryVerified?: AuditWorkflowStatus;
  balanceDifference?: number | null;
}): DayBookGateCheck {
  const blockers: string[] = [];
  if (entry.duplicateCheck !== 'Checked - Clear') {
    blockers.push(
      entry.duplicateCheck === 'Checked - Duplicate Found'
        ? 'Terdeteksi indikasi transaksi duplikat pada hari ini — selesaikan sebelum menandai Done.'
        : 'Pengecekan duplikat (Duplicate Check) belum dilakukan.'
    );
  }
  if (entry.reconciliationStatus !== 'Reconciled') {
    blockers.push(
      entry.reconciliationStatus === 'Unknown'
        ? 'Saldo fisik/mutasi harian belum dikonfirmasi (Status: Unknown) — angka tidak boleh diasumsikan Rp 0.'
        : `Status rekonsiliasi masih ${entry.reconciliationStatus} (selisih: ${entry.balanceDifference ?? 'Unknown'}).`
    );
  }
  if (entry.entryVerified === 'Blocked') {
    blockers.push('Status entri sedang Blocked — buka blokir terlebih dahulu.');
  }
  return {
    canMarkDone: blockers.length === 0,
    blockers,
  };
}

export interface DailyCashBankBookResult {
  date: string;
  movements: DayBookEntry[];
  summary: DayBookEntry;
  reconciliation: BookReconciliationOutcome;
  gate: DayBookGateCheck;
  duplicateTransactionIds: string[];
  hasCashBook: boolean;
  hasBankBook: boolean;
  hasDigitalBook: boolean;
  savedControlEntry: DayBookEntry | null;
}

/**
 * Builds the live Daily Cash, Bank & Digital Day Book for a single ISO date `YYYY-MM-DD`,
 * deriving opening balances strictly from prior days' cumulative movements so:
 *   opening balance + money in - money out === closing balance
 * holds identically per book for every Movement row and for the Day Summary row.
 */
export function buildDailyCashBankBook(params: {
  date: string;
  transactions: Transaction[];
  accounts: Account[];
  savedEntries?: DayBookEntry[];
  sourceDocuments?: SourceDocumentRecord[];
  debitCreditPresentation?: string;
}): DailyCashBankBookResult {
  const {
    date,
    transactions = [],
    accounts = [],
    savedEntries = [],
    sourceDocuments = [],
    debitCreditPresentation = DEFAULT_DEBIT_CREDIT_PRESENTATION,
  } = params;

  const targetDate = normalizeLedgerDateYYYYMMDD(date) || date;
  const accountMap = new Map<string, Account>();
  let openingCash = 0;
  let openingBank = 0;
  let openingDigital = 0;
  let hasCashBook = false;
  let hasBankBook = false;
  let hasDigitalBook = false;

  accounts.forEach((acc) => {
    accountMap.set(acc.id, acc);
    const section = classifyAccountToBookSection(acc);
    if (!section) return;
    const startBal = Number(acc.startingBalance) || 0;
    if (section === 'Cash Book') {
      hasCashBook = true;
      openingCash += startBal;
    } else if (section === 'Bank Book') {
      hasBankBook = true;
      openingBank += startBal;
    } else {
      hasDigitalBook = true;
      openingDigital += startBal;
    }
  });

  // Map linked source docs by transactionId
  const docsByTxId = new Map<string, string[]>();
  sourceDocuments.forEach((doc) => {
    if (doc.linkedTransactionId) {
      const list = docsByTxId.get(doc.linkedTransactionId) || [];
      list.push(doc.documentReference || doc.documentNumber);
      docsByTxId.set(doc.linkedTransactionId, list);
    }
  });

  // Partition liquid transactions into prior (< targetDate) vs targetDate
  const dayLiquidTxs: Array<{
    tx: Transaction;
    section: Exclude<DayBookSection, 'All Books'>;
    delta: number;
    account: Account;
  }> = [];

  transactions.forEach((tx) => {
    if (!tx) return;
    let delta = 0;
    if (tx.isAdjustment) {
      if (
        tx.adjustmentType === 'reconciliation' &&
        Boolean(tx.reconciliationEvidenceReference?.trim()) &&
        Boolean(tx.reconciliationEvidenceConfirmedAt)
      ) {
        delta = tx.type === 'income' ? normalizeAbsAmount(tx.amount) : -normalizeAbsAmount(tx.amount);
      } else {
        return;
      }
    } else {
      delta = getTransactionAccountDelta(tx);
    }
    const txDate = normalizeLedgerDateYYYYMMDD(tx.date);
    if (!txDate) return;
    const acc = tx.accountId ? accountMap.get(tx.accountId) : undefined;
    const section = classifyAccountToBookSection(acc);
    if (!acc || !section) return;
    if (delta === 0) return;

    if (txDate < targetDate) {
      if (section === 'Cash Book') openingCash += delta;
      else if (section === 'Bank Book') openingBank += delta;
      else openingDigital += delta;
    } else if (txDate === targetDate) {
      dayLiquidTxs.push({ tx, section, delta, account: acc });
    }
  });

  openingCash = round2(openingCash);
  openingBank = round2(openingBank);
  openingDigital = round2(openingDigital);

  // Detect same-day exact duplicate signatures (account + type + amount + category + description)
  const sigCount = new Map<string, string[]>();
  dayLiquidTxs.forEach(({ tx }) => {
    const sig = [
      tx.accountId || '',
      tx.type || '',
      round2(normalizeAbsAmount(tx.amount)).toFixed(2),
      (tx.category || '').trim().toLowerCase(),
      (tx.description || '').trim().toLowerCase(),
    ].join('|');
    const arr = sigCount.get(sig) || [];
    arr.push(tx.id);
    sigCount.set(sig, arr);
  });

  const duplicateIdSet = new Set<string>();
  sigCount.forEach((ids) => {
    if (ids.length > 1) {
      ids.forEach((id) => duplicateIdSet.add(id));
    }
  });

  let runCash = openingCash;
  let runBank = openingBank;
  let runDigital = openingDigital;
  let totalCashIn = 0;
  let totalCashOut = 0;
  let totalBankIn = 0;
  let totalBankOut = 0;
  let totalDigitalIn = 0;
  let totalDigitalOut = 0;

  const modesUsed = new Set<string>();
  const allDocRefs = new Set<string>();
  const dateCompact = targetDate.replace(/-/g, '');

  const movements: DayBookEntry[] = dayLiquidTxs.map((item, idx) => {
    const { tx, section, delta, account } = item;
    const inAmt = delta > 0 ? round2(delta) : 0;
    const outAmt = delta < 0 ? round2(Math.abs(delta)) : 0;

    const openC = runCash;
    const openB = runBank;
    const openD = runDigital;

    let cIn = 0;
    let cOut = 0;
    let bIn = 0;
    let bOut = 0;
    let dIn = 0;
    let dOut = 0;

    if (section === 'Cash Book') {
      cIn = inAmt;
      cOut = outAmt;
      totalCashIn = round2(totalCashIn + cIn);
      totalCashOut = round2(totalCashOut + cOut);
      runCash = round2(runCash + cIn - cOut);
    } else if (section === 'Bank Book') {
      bIn = inAmt;
      bOut = outAmt;
      totalBankIn = round2(totalBankIn + bIn);
      totalBankOut = round2(totalBankOut + bOut);
      runBank = round2(runBank + bIn - bOut);
    } else {
      dIn = inAmt;
      dOut = outAmt;
      totalDigitalIn = round2(totalDigitalIn + dIn);
      totalDigitalOut = round2(totalDigitalOut + dOut);
      runDigital = round2(runDigital + dIn - dOut);
    }

    const mode = defaultModeForBookSection(section);
    modesUsed.add(mode);

    const linkedDocs = docsByTxId.get(tx.id) || [];
    linkedDocs.forEach((ref) => allDocRefs.add(ref));

    const isDup = duplicateIdSet.has(tx.id);
    const seq = String(idx + 1).padStart(3, '0');

    return {
      id: `db-mov-${targetDate}-${tx.id}`,
      entryNumber: `DB-${dateCompact}-${seq}`,
      entryDate: targetDate,
      rowType: 'Movement',
      bookSection: section,
      transactionReference: tx.id,
      voucherNumber: `VCH-${dateCompact}-${seq}`,
      party: tx.category || account.name,
      narration: `${tx.description || tx.category} (${account.name})`,
      mode,
      cashIn: cIn,
      cashOut: cOut,
      openingCashBalance: openC,
      cashClosingBalance: runCash,
      bankIn: bIn,
      bankOut: bOut,
      openingBankBalance: openB,
      bankClosingBalance: runBank,
      digitalIn: dIn,
      digitalOut: dOut,
      openingDigitalBalance: openD,
      digitalClosingBalance: runDigital,
      debitCreditPresentation,
      sourceDocuments: linkedDocs.join('; '),
      duplicateCheck: isDup ? 'Checked - Duplicate Found' : 'Checked - Clear',
      balanceDifference: null,
      reconciliationStatus: 'Unknown',
      preparedBy: '',
      reviewedBy: '',
      entryVerified: isDup ? 'Blocked' : 'In progress',
      notes: isDup
        ? 'Indikasi transaksi identik di tanggal & rekening yang sama — periksa sebelum tutup hari.'
        : '',
    };
  });

  // Merge saved Day Summary control record for this date if exists
  const savedControlEntry =
    savedEntries.find(
      (e) =>
        normalizeLedgerDateYYYYMMDD(e.entryDate) === targetDate &&
        e.rowType === 'Day Summary'
    ) || null;

  const reconciliation = evaluateDayBookReconciliation({
    bookCashClosing: runCash,
    bookBankClosing: runBank,
    bookDigitalClosing: runDigital,
    countedCashBalance: savedControlEntry?.countedCashBalance,
    countedBankBalance: savedControlEntry?.countedBankBalance,
    countedDigitalBalance: savedControlEntry?.countedDigitalBalance,
    hasCashBook,
    hasBankBook,
    hasDigitalBook,
  });

  const duplicateCheck: DayBookDuplicateCheck =
    duplicateIdSet.size > 0
      ? 'Checked - Duplicate Found'
      : savedControlEntry?.duplicateCheck === 'Not Checked'
      ? 'Not Checked'
      : 'Checked - Clear';

  const summaryMode =
    modesUsed.size === 0
      ? savedControlEntry?.mode || 'Cash'
      : modesUsed.size === 1
      ? Array.from(modesUsed)[0]
      : 'Mixed';

  const rawRequestedStatus: AuditWorkflowStatus =
    savedControlEntry?.entryVerified || 'Not started';

  const gate = evaluateDayBookDoneGate({
    duplicateCheck,
    reconciliationStatus: reconciliation.overallStatus,
    entryVerified: rawRequestedStatus === 'Blocked' ? 'Blocked' : undefined,
    balanceDifference: reconciliation.totalBalanceDifference,
  });

  const effectiveVerifiedStatus: AuditWorkflowStatus =
    rawRequestedStatus === 'Done' && !gate.canMarkDone
      ? 'In progress'
      : rawRequestedStatus;

  const summary: DayBookEntry = {
    id: savedControlEntry?.id || `db-sum-${targetDate}`,
    entryNumber: savedControlEntry?.entryNumber || `DB-${dateCompact}-SUM`,
    entryDate: targetDate,
    rowType: 'Day Summary',
    bookSection: 'All Books',
    transactionReference:
      savedControlEntry?.transactionReference || `DAY-${dateCompact}`,
    voucherNumber:
      movements.length > 0
        ? `${movements[0].voucherNumber} to ${movements[movements.length - 1].voucherNumber}`
        : savedControlEntry?.voucherNumber || 'No Movements',
    party:
      movements.length > 0
        ? `${movements.length} pergerakan kas/bank/digital`
        : 'Tidak ada mutasi harian',
    narration:
      savedControlEntry?.narration ||
      'Ringkasan harian kontrol saldo Kas, Bank, dan Dompet Digital',
    mode: summaryMode,
    cashIn: totalCashIn,
    cashOut: totalCashOut,
    openingCashBalance: openingCash,
    cashClosingBalance: runCash,
    bankIn: totalBankIn,
    bankOut: totalBankOut,
    openingBankBalance: openingBank,
    bankClosingBalance: runBank,
    digitalIn: totalDigitalIn,
    digitalOut: totalDigitalOut,
    openingDigitalBalance: openingDigital,
    digitalClosingBalance: runDigital,
    countedCashBalance: savedControlEntry?.countedCashBalance ?? null,
    countedBankBalance: savedControlEntry?.countedBankBalance ?? null,
    countedDigitalBalance: savedControlEntry?.countedDigitalBalance ?? null,
    debitCreditPresentation:
      savedControlEntry?.debitCreditPresentation || debitCreditPresentation,
    sourceDocuments:
      savedControlEntry?.sourceDocuments || Array.from(allDocRefs).join('; '),
    duplicateCheck,
    balanceDifference: reconciliation.totalBalanceDifference,
    reconciliationStatus: reconciliation.overallStatus,
    preparedBy: savedControlEntry?.preparedBy || '',
    reviewedBy: savedControlEntry?.reviewedBy || '',
    entryVerified: effectiveVerifiedStatus,
    notes: savedControlEntry?.notes || '',
    updatedAt: savedControlEntry?.updatedAt,
  };

  return {
    date: targetDate,
    movements,
    summary,
    reconciliation,
    gate,
    duplicateTransactionIds: Array.from(duplicateIdSet),
    hasCashBook,
    hasBankBook,
    hasDigitalBook,
    savedControlEntry,
  };
}

export interface MonthlyDayBookSummary {
  periodKey: string;
  activeDaysCount: number;
  reconciledDaysCount: number;
  verifiedDoneDaysCount: number;
  daysWithDuplicatesCount: number;
  daysWithVarianceCount: number;
  totalCashIn: number;
  totalCashOut: number;
  totalBankIn: number;
  totalBankOut: number;
  totalDigitalIn: number;
  totalDigitalOut: number;
  dailySummaries: DailyCashBankBookResult[];
}

export function buildMonthlyDayBookSummary(params: {
  periodKey: string; // YYYY-MM
  transactions: Transaction[];
  accounts: Account[];
  savedEntries?: DayBookEntry[];
  sourceDocuments?: SourceDocumentRecord[];
}): MonthlyDayBookSummary {
  const { periodKey, transactions, accounts, savedEntries = [], sourceDocuments = [] } = params;
  const liquidIds = new Set(
    accounts.filter((a) => classifyAccountToBookSection(a) !== null).map((a) => a.id)
  );

  const activeDates = new Set<string>();
  transactions.forEach((tx) => {
    if (!tx || !tx.accountId || !liquidIds.has(tx.accountId)) return;
    if (tx.isAdjustment) {
      const isConfirmedRecon =
        tx.adjustmentType === 'reconciliation' &&
        Boolean(tx.reconciliationEvidenceReference?.trim()) &&
        Boolean(tx.reconciliationEvidenceConfirmedAt);
      if (!isConfirmedRecon) return;
    } else if (getTransactionAccountDelta(tx) === 0) {
      return;
    }
    const d = normalizeLedgerDateYYYYMMDD(tx.date);
    if (d && d.startsWith(periodKey)) {
      activeDates.add(d);
    }
  });
  savedEntries.forEach((e) => {
    const d = normalizeLedgerDateYYYYMMDD(e.entryDate);
    if (d && d.startsWith(periodKey)) activeDates.add(d);
  });

  const sortedDates = Array.from(activeDates).sort((a, b) => a.localeCompare(b));
  const dailySummaries = sortedDates.map((date) =>
    buildDailyCashBankBook({
      date,
      transactions,
      accounts,
      savedEntries,
      sourceDocuments,
    })
  );

  return {
    periodKey,
    activeDaysCount: dailySummaries.length,
    reconciledDaysCount: dailySummaries.filter(
      (d) => d.summary.reconciliationStatus === 'Reconciled'
    ).length,
    verifiedDoneDaysCount: dailySummaries.filter(
      (d) => d.summary.entryVerified === 'Done'
    ).length,
    daysWithDuplicatesCount: dailySummaries.filter(
      (d) => d.duplicateTransactionIds.length > 0
    ).length,
    daysWithVarianceCount: dailySummaries.filter((d) => {
      const anyBookDiff =
        (d.reconciliation.cashDiff !== null && Math.abs(d.reconciliation.cashDiff) >= 0.01) ||
        (d.reconciliation.bankDiff !== null && Math.abs(d.reconciliation.bankDiff) >= 0.01) ||
        (d.reconciliation.digitalDiff !== null && Math.abs(d.reconciliation.digitalDiff) >= 0.01);
      return (
        anyBookDiff ||
        (d.summary.balanceDifference !== null &&
          d.summary.balanceDifference !== undefined &&
          Math.abs(d.summary.balanceDifference) >= 0.01)
      );
    }).length,
    totalCashIn: round2(dailySummaries.reduce((s, d) => s + d.summary.cashIn, 0)),
    totalCashOut: round2(dailySummaries.reduce((s, d) => s + d.summary.cashOut, 0)),
    totalBankIn: round2(dailySummaries.reduce((s, d) => s + d.summary.bankIn, 0)),
    totalBankOut: round2(dailySummaries.reduce((s, d) => s + d.summary.bankOut, 0)),
    totalDigitalIn: round2(dailySummaries.reduce((s, d) => s + d.summary.digitalIn, 0)),
    totalDigitalOut: round2(dailySummaries.reduce((s, d) => s + d.summary.digitalOut, 0)),
    dailySummaries,
  };
}

export function buildDayBookCSV(entries: DayBookEntry[]): string {
  const header = DAY_BOOK_CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');
  const rows = (entries || []).map((e) => {
    const isMovement = e.rowType === 'Movement';
    const isCash = e.bookSection === 'Cash Book' || e.bookSection === 'All Books';
    const isBank = e.bookSection === 'Bank Book' || e.bookSection === 'All Books';
    const isDigital =
      e.bookSection === 'Digital Payments Book' || e.bookSection === 'All Books';

    const formatNum = (val: number, applicable: boolean) =>
      applicable ? round2(val).toFixed(2) : '';

    const diffCell =
      isMovement || e.balanceDifference === null || e.balanceDifference === undefined
        ? ''
        : round2(e.balanceDifference).toFixed(2);

    return [
      e.entryNumber,
      e.entryDate,
      e.rowType,
      e.bookSection,
      e.transactionReference || '',
      e.voucherNumber || '',
      e.party || '',
      e.narration || '',
      e.mode || '',
      formatNum(e.cashIn, isCash),
      formatNum(e.cashOut, isCash),
      round2(e.openingCashBalance).toFixed(2),
      round2(e.cashClosingBalance).toFixed(2),
      formatNum(e.bankIn, isBank),
      formatNum(e.bankOut, isBank),
      round2(e.openingBankBalance).toFixed(2),
      round2(e.bankClosingBalance).toFixed(2),
      formatNum(e.digitalIn, isDigital),
      formatNum(e.digitalOut, isDigital),
      round2(e.openingDigitalBalance).toFixed(2),
      round2(e.digitalClosingBalance).toFixed(2),
      e.debitCreditPresentation || DEFAULT_DEBIT_CREDIT_PRESENTATION,
      e.sourceDocuments || '',
      e.duplicateCheck,
      diffCell,
      isMovement ? 'Unknown' : e.reconciliationStatus,
      e.preparedBy || '',
      e.reviewedBy || '',
      e.entryVerified,
      e.notes || '',
      e.id,
    ]
      .map((cell) => escapeCsvCell(cell))
      .join(',');
  });

  return [header, ...rows].join('\n');
}

// ============================================================================
// 2. TDS BOOKING & PAYMENT ENGINE (Skill: tds-booking-payment — 25 Columns)
// ============================================================================

export const TDS_REGISTER_CSV_HEADERS = [
  'TDS Record Number',
  'Tax Period',
  'Nature of Payment',
  'Payee Name',
  'Payee PAN',
  'Transaction Reference',
  'Payment Date',
  'Gross Payment/Base',
  'TDS Rate %',
  'TDS Deducted',
  'Deducted On',
  'TDS Payable Ledger',
  'Deposit Date',
  'Challan/Bank Reference',
  'Amount Deposited',
  'Return Filed Date',
  'Return Reference',
  'Ledger Reconciliation',
  'Variance Amount',
  'Reconciliation Frequency',
  'Prepared By',
  'Reviewed By',
  'Status',
  'Notes',
  'TDS ID',
] as const;

export function buildNextTdsRecordNumber(
  records: TdsBookingRecord[],
  year: number = new Date().getFullYear()
): string {
  const prefix = `TDS-${year}-`;
  let maxSeq = 0;
  (records || []).forEach((r) => {
    if (r.tdsRecordNumber && r.tdsRecordNumber.startsWith(prefix)) {
      const seq = parseInt(r.tdsRecordNumber.slice(prefix.length), 10);
      if (Number.isFinite(seq) && seq > maxSeq) maxSeq = seq;
    }
  });
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

export function calculateTdsAmounts(params: {
  grossPaymentBase: number;
  tdsRatePct: number;
  amountDeposited?: number;
  manualTdsDeducted?: number;
  manualVarianceAmount?: number;
}): {
  grossPaymentBase: number;
  tdsRatePct: number;
  tdsDeducted: number;
  amountDeposited: number;
  varianceAmount: number;
  suggestedReconciliation: TdsReconciliationStatus;
} {
  const gross = round2(Math.max(0, Number(params.grossPaymentBase) || 0));
  const rate = Math.max(0, Number(params.tdsRatePct) || 0);
  const deducted =
    params.manualTdsDeducted !== undefined && Number.isFinite(params.manualTdsDeducted)
      ? round2(Math.max(0, params.manualTdsDeducted))
      : round2((gross * rate) / 100);
  const deposited = round2(Math.max(0, Number(params.amountDeposited) || 0));
  const variance =
    params.manualVarianceAmount !== undefined && Number.isFinite(params.manualVarianceAmount)
      ? round2(params.manualVarianceAmount)
      : round2(deducted - deposited);

  let suggestedReconciliation: TdsReconciliationStatus = 'Pending';
  if (Math.abs(variance) >= 0.01) {
    suggestedReconciliation = deposited > 0 ? 'Variance' : 'Pending';
  } else if (deducted > 0 && deposited > 0) {
    suggestedReconciliation = 'Reconciled';
  } else if (deducted === 0 && deposited === 0) {
    suggestedReconciliation = 'Reconciled';
  }

  return {
    grossPaymentBase: gross,
    tdsRatePct: rate,
    tdsDeducted: deducted,
    amountDeposited: deposited,
    varianceAmount: variance,
    suggestedReconciliation,
  };
}

export interface TdsComplianceEvaluation {
  effectiveLedgerReconciliation: TdsReconciliationStatus;
  canMarkDone: boolean;
  blockers: string[];
}

/**
 * Enforces `tds-booking-payment` accounting safety constraints:
 * 1. A non-zero Variance Amount can NEVER carry `Ledger Reconciliation = 'Reconciled'` (forced to `'Variance'`).
 * 2. Status cannot be `'Done'` without `Deposit Date`, `Challan/Bank Reference` (NTPN), zero variance, and `'Reconciled'`.
 */
export function evaluateTdsRecordCompliance(
  record: Pick<
    TdsBookingRecord,
    | 'tdsDeducted'
    | 'amountDeposited'
    | 'varianceAmount'
    | 'depositDate'
    | 'challanBankReference'
    | 'ledgerReconciliation'
    | 'status'
  >
): TdsComplianceEvaluation {
  const blockers: string[] = [];
  const variance = round2(Number(record.varianceAmount) || 0);
  const hasVariance = Math.abs(variance) >= 0.01;

  let effectiveLedgerReconciliation: TdsReconciliationStatus = record.ledgerReconciliation;
  if (hasVariance && effectiveLedgerReconciliation === 'Reconciled') {
    effectiveLedgerReconciliation = 'Variance';
  }

  if (hasVariance) {
    blockers.push(
      `Terdapat selisih (Variance) sebesar Rp ${Math.abs(variance).toLocaleString('id-ID')} — tidak dapat ditandai Reconciled/Done.`
    );
  }
  if (record.tdsDeducted > 0 && !record.depositDate?.trim()) {
    blockers.push('Tanggal setor pajak (Deposit Date) belum diisi.');
  }
  if (record.tdsDeducted > 0 && !record.challanBankReference?.trim()) {
    blockers.push('Referensi Bukti Setor / NTPN / Challan belum diisi.');
  }
  if (effectiveLedgerReconciliation !== 'Reconciled') {
    blockers.push(
      `Rekonsiliasi buku besar pajak masih berstatus "${effectiveLedgerReconciliation}".`
    );
  }
  if (record.status === 'Blocked') {
    blockers.push('Status entri TDS sedang Blocked.');
  }

  return {
    effectiveLedgerReconciliation,
    canMarkDone: blockers.length === 0,
    blockers,
  };
}

export interface TdsPeriodSummary {
  recordCount: number;
  totalGrossBase: number;
  totalDeducted: number;
  totalDeposited: number;
  totalVariance: number;
  totalAbsVariance?: number;
  reconciledCount: number;
  varianceCount: number;
  pendingCount: number;
  doneCount: number;
  filedCount: number;
  allReconciled: boolean;
}

export function computeTdsPeriodSummary(
  records: TdsBookingRecord[],
  taxPeriod?: string
): TdsPeriodSummary {
  const scoped = (records || []).filter((r) => {
    if (!taxPeriod) return true;
    const explicitPeriod = (r.taxPeriod || '').trim();
    if (explicitPeriod) return explicitPeriod === taxPeriod;
    return Boolean(normalizeLedgerDateYYYYMMDD(r.paymentDate)?.startsWith(taxPeriod));
  });

  let totalGrossBase = 0;
  let totalDeducted = 0;
  let totalDeposited = 0;
  let totalVariance = 0;
  let totalAbsVariance = 0;
  let reconciledCount = 0;
  let varianceCount = 0;
  let pendingCount = 0;
  let doneCount = 0;
  let filedCount = 0;

  scoped.forEach((r) => {
    const compliance = evaluateTdsRecordCompliance(r);
    totalGrossBase = round2(totalGrossBase + normalizeAbsAmount(r.grossPaymentBase));
    totalDeducted = round2(totalDeducted + normalizeAbsAmount(r.tdsDeducted));
    totalDeposited = round2(totalDeposited + normalizeAbsAmount(r.amountDeposited));
    const rowVar = Number(r.varianceAmount) || 0;
    totalVariance = round2(totalVariance + rowVar);
    totalAbsVariance = round2(totalAbsVariance + Math.abs(rowVar));

    if (compliance.effectiveLedgerReconciliation === 'Reconciled') reconciledCount += 1;
    else if (compliance.effectiveLedgerReconciliation === 'Variance') varianceCount += 1;
    else pendingCount += 1;

    if (r.status === 'Done' && compliance.canMarkDone) doneCount += 1;
    if (r.returnFiledDate?.trim() && r.returnReference?.trim()) filedCount += 1;
  });

  return {
    recordCount: scoped.length,
    totalGrossBase,
    totalDeducted,
    totalDeposited,
    totalVariance,
    totalAbsVariance,
    reconciledCount,
    varianceCount,
    pendingCount,
    doneCount,
    filedCount,
    allReconciled:
      scoped.length === 0 || (varianceCount === 0 && pendingCount === 0),
  };
}

export function buildTdsRegisterCSV(records: TdsBookingRecord[]): string {
  const header = TDS_REGISTER_CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');
  const rows = (records || []).map((r) => {
    const compliance = evaluateTdsRecordCompliance(r);
    const effectiveStatus: AuditWorkflowStatus =
      r.status === 'Done' && !compliance.canMarkDone ? 'In progress' : r.status;
    return [
      r.tdsRecordNumber,
      r.taxPeriod,
      r.natureOfPayment,
      r.payeeName,
      r.payeePan || '',
      r.transactionReference || r.linkedTransactionId || '',
      r.paymentDate,
      round2(r.grossPaymentBase).toFixed(2),
      String(r.tdsRatePct),
      round2(r.tdsDeducted).toFixed(2),
      r.deductedOn || '',
      r.tdsPayableLedger || '',
      r.depositDate || '',
      r.challanBankReference || '',
      round2(r.amountDeposited).toFixed(2),
      r.returnFiledDate || '',
      r.returnReference || '',
      compliance.effectiveLedgerReconciliation,
      round2(r.varianceAmount).toFixed(2),
      r.reconciliationFrequency || 'Monthly',
      r.preparedBy || '',
      r.reviewedBy || '',
      effectiveStatus,
      r.notes || '',
      r.id,
    ]
      .map((cell) => escapeCsvCell(cell))
      .join(',');
  });

  return [header, ...rows].join('\n');
}
