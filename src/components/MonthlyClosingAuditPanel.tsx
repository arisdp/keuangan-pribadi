import React, { useMemo, useState, useEffect } from 'react';
import {
  Account,
  AppUiMode,
  AuditPreparationItem,
  AuditWorkflowStatus,
  ClosingGateStatus,
  DayBookEntry,
  Debt,
  DocumentAvailabilityStatus,
  EntriesCompletedStatus,
  FixedAsset,
  InvestmentAsset,
  MonthlyClosingStatement,
  PartyLedgerReconciliationRecord,
  PettyCashEntryRecord,
  SourceDocumentRecord,
  TdsBookingRecord,
  Transaction,
} from '../types';
import { AccountCOA } from '../coaUtils';
import { CategoryNode } from '../categoryHierarchy';
import {
  DEFAULT_AUDIT_SECTIONS,
  DEFAULT_DAY_BOOK_MODES,
  DEFAULT_DOCUMENT_DEPARTMENTS,
  DEFAULT_DOCUMENT_TYPES,
  DEFAULT_PARTY_TYPES,
  DEFAULT_PETTY_CASH_SUPPORTING_DOCS,
  DEFAULT_TDS_PAYMENT_NATURES,
  MasterReferenceCatalog,
} from '../utils/masterReferenceCatalog';
import {
  buildMonthlyDayBookSummary,
  computeTdsPeriodSummary,
} from '../utils/dayBookAndTds';
import {
  computePartyReconSummary,
  computePettyCashSummary,
} from '../utils/partyAndPettyCash';
import { exportMonthlyClosingPackPDF } from '../utils/exportFinancialReports';
import { DayBookRegisterPanel } from './DayBookRegisterPanel';
import { TdsRegisterPanel } from './TdsRegisterPanel';
import { PartyLedgerReconPanel } from './PartyLedgerReconPanel';
import { PettyCashRegisterPanel } from './PettyCashRegisterPanel';
import {
  CLOSING_GATE_FIELDS,
  PERSONAL_CLOSING_GATE_KEYS,
  buildAuditPreparationCSV,
  buildClosingNumber,
  buildDocumentIndexKey,
  buildMonthlyClosingCSV,
  buildNextDocumentReference,
  buildSourceDocumentsCSV,
  buildYearEndClosingDraft,
  computeAuditDaysPending,
  computeMonthlyClosingSnapshot,
  createDraftMonthlyClosing,
  createStandardPersonalAuditChecklist,
  downloadTextFile,
  evaluateMonthlyClosingGates,
  getPeriodBounds,
  summarizeAuditReadiness,
  validateAuditItemCompletion,
  validateSourceDocumentVerification,
} from '../utils/monthlyClosingAudit';
import { buildJournalLedger, calculateCoaLedgerBalances } from '../utils/accountingLedger';
import { toLocalYYYYMMDD } from '../utils/accountingEngine';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Coins,
  Download,
  Edit2,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';

interface MonthlyClosingAuditPanelProps {
  transactions: Transaction[];
  accounts: Account[];
  debts: Debt[];
  investments: InvestmentAsset[];
  fixedAssets: FixedAsset[];
  coaList: AccountCOA[];
  masterCategories?: CategoryNode[];
  referenceCatalog?: MasterReferenceCatalog;
  currentUserName?: string;
  monthlyClosings: MonthlyClosingStatement[];
  sourceDocuments: SourceDocumentRecord[];
  auditPreparationItems: AuditPreparationItem[];
  dayBookEntries?: DayBookEntry[];
  tdsBookingPayments?: TdsBookingRecord[];
  partyReconciliations?: PartyLedgerReconciliationRecord[];
  pettyCashEntries?: PettyCashEntryRecord[];
  onUpdateMonthlyClosings: (next: MonthlyClosingStatement[]) => void;
  onUpdateSourceDocuments: (next: SourceDocumentRecord[]) => void;
  onUpdateAuditPreparationItems: (next: AuditPreparationItem[]) => void;
  onUpdateDayBookEntries?: (next: DayBookEntry[]) => void;
  onUpdateTdsBookingPayments?: (next: TdsBookingRecord[]) => void;
  onUpdatePartyReconciliations?: (next: PartyLedgerReconciliationRecord[]) => void;
  onUpdatePettyCashEntries?: (next: PettyCashEntryRecord[]) => void;
  onPostAuditJournalTransaction?: (tx: Omit<Transaction, 'id'>) => boolean;
  uiMode?: AppUiMode;
  onChangeUiMode?: (mode: AppUiMode) => void;
}

type AuditSubTab =
  | 'closing'
  | 'day-book'
  | 'petty-cash'
  | 'party-recon'
  | 'tds'
  | 'documents'
  | 'audit-prep';

export const MonthlyClosingAuditPanel: React.FC<MonthlyClosingAuditPanelProps> = ({
  transactions,
  accounts,
  debts,
  investments,
  fixedAssets,
  coaList,
  masterCategories,
  referenceCatalog,
  currentUserName = 'Pengguna',
  monthlyClosings,
  sourceDocuments,
  auditPreparationItems,
  dayBookEntries = [],
  tdsBookingPayments = [],
  partyReconciliations = [],
  pettyCashEntries = [],
  onUpdateMonthlyClosings,
  onUpdateSourceDocuments,
  onUpdateAuditPreparationItems,
  onUpdateDayBookEntries,
  onUpdateTdsBookingPayments,
  onUpdatePartyReconciliations,
  onUpdatePettyCashEntries,
  onPostAuditJournalTransaction,
  uiMode = 'advanced',
  onChangeUiMode,
}) => {
  const isPersonalMode = uiMode === 'personal';
  const todayStr = toLocalYYYYMMDD();
  const defaultPeriodKey = todayStr.slice(0, 7);
  const defaultFiscalYear = todayStr.slice(0, 4);

  const [activeSubTab, setActiveSubTab] = useState<AuditSubTab>('closing');
  const [showCorporateGatesInPersonal, setShowCorporateGatesInPersonal] = useState<boolean>(false);

  useEffect(() => {
    if (
      isPersonalMode &&
      (activeSubTab === 'day-book' ||
        activeSubTab === 'petty-cash' ||
        activeSubTab === 'party-recon' ||
        activeSubTab === 'tds')
    ) {
      setActiveSubTab('closing');
    }
  }, [isPersonalMode, activeSubTab]);

  // --- SUB-TAB 1: MONTHLY CLOSING STATE ---
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>(defaultPeriodKey);
  const [showReopenBox, setShowReopenBox] = useState<boolean>(false);
  const [reopenReasonInput, setReopenReasonInput] = useState<string>('');

  const liveSnapshot = useMemo(
    () =>
      computeMonthlyClosingSnapshot({
        periodKey: selectedPeriodKey,
        transactions,
        accounts,
        debts,
        investments,
        fixedAssets,
        coaList,
        masterCategories,
        sourceDocuments,
      }),
    [selectedPeriodKey, transactions, accounts, debts, investments, fixedAssets, coaList, masterCategories, sourceDocuments]
  );

  const savedClosingForPeriod = useMemo(
    () => monthlyClosings.find((mc) => mc.periodKey === liveSnapshot.periodKey) || null,
    [monthlyClosings, liveSnapshot.periodKey]
  );

  const [closingForm, setClosingForm] = useState<MonthlyClosingStatement>(() =>
    savedClosingForPeriod
      ? { ...savedClosingForPeriod }
      : createDraftMonthlyClosing({
          periodKey: selectedPeriodKey,
          snapshot: liveSnapshot,
          preparedBy: currentUserName,
        })
  );

  useEffect(() => {
    setShowReopenBox(false);
    setReopenReasonInput('');
    if (savedClosingForPeriod) {
      setClosingForm({ ...savedClosingForPeriod });
    } else {
      setClosingForm(
        createDraftMonthlyClosing({
          periodKey: liveSnapshot.periodKey,
          snapshot: liveSnapshot,
          preparedBy: currentUserName,
        })
      );
    }
  }, [liveSnapshot.periodKey, savedClosingForPeriod?.id, savedClosingForPeriod?.updatedAt]);

  const isSelectedPeriodLocked =
    closingForm.status === 'Done' && closingForm.isPeriodLocked !== false;

  // AC2: Compute operational sub-ledger summaries BEFORE gateEval so Monthly Closing
  // automatically enforces cross-pillar reconciliation checks!
  const periodDayBookSummary = useMemo(
    () =>
      buildMonthlyDayBookSummary({
        periodKey: liveSnapshot.periodKey,
        transactions,
        accounts,
        savedEntries: dayBookEntries,
        sourceDocuments,
      }),
    [liveSnapshot.periodKey, transactions, accounts, dayBookEntries, sourceDocuments]
  );

  const periodTdsSummary = useMemo(
    () => computeTdsPeriodSummary(tdsBookingPayments, liveSnapshot.periodKey),
    [tdsBookingPayments, liveSnapshot.periodKey]
  );

  const periodPartyReconSummary = useMemo(
    () => computePartyReconSummary(partyReconciliations, liveSnapshot.periodKey),
    [partyReconciliations, liveSnapshot.periodKey]
  );

  const periodPettyCashSummary = useMemo(
    () => computePettyCashSummary(pettyCashEntries, liveSnapshot.periodKey, 0),
    [pettyCashEntries, liveSnapshot.periodKey]
  );

  // AC4: GL balances for COA 1110 (Kas Kecil) & COA 2150 (Utang PPh/TDS) + posted reference dedup set
  const { glPettyCashBalance, glTdsPayableBalance, postedSubLedgerRefs } = useMemo(() => {
    const ledger = buildJournalLedger(transactions, accounts, coaList, debts, masterCategories, investments);
    const balances = calculateCoaLedgerBalances(ledger.lines, coaList);
    const pcBal = balances.find((b) => b.coaCode === '1110')?.balance ?? 0;
    const tdsBal = balances.find((b) => b.coaCode === '2150')?.balance ?? 0;
    const refs = new Set<string>();
    transactions.forEach((t) => {
      if (t.reconciliationEvidenceReference) refs.add(t.reconciliationEvidenceReference);
    });
    return { glPettyCashBalance: pcBal, glTdsPayableBalance: tdsBal, postedSubLedgerRefs: refs };
  }, [transactions, accounts, coaList, debts, masterCategories, investments]);

  // AC5 (Stage 13): Year-End Closing Summary for selected fiscal year
  const selectedFiscalYear = liveSnapshot.periodKey.slice(0, 4);
  const yearEndClosing = useMemo(
    () =>
      buildYearEndClosingDraft({
        fiscalYear: selectedFiscalYear,
        transactions,
        accounts,
        coaList,
        debts,
        masterCategories,
      }),
    [selectedFiscalYear, transactions, accounts, coaList, debts, masterCategories]
  );

  const handlePostYearEndClosing = () => {
    if (!onPostAuditJournalTransaction || !yearEndClosing.closingEntryTransaction) return;
    const ok = onPostAuditJournalTransaction(yearEndClosing.closingEntryTransaction);
    if (ok) {
      showToast({
        type: 'success',
        title: `Jurnal Penutup Akhir Tahun FY ${yearEndClosing.fiscalYear} Diposting`,
        message: `Surplus/Defisit bersih (${formatterIDR.format(yearEndClosing.netSurplus)}) telah ditutup ke COA 3200 (Laba Ditahan).`,
        duration: 5000,
      });
    }
  };

  const handlePostPettyCashToGl = (entry: PettyCashEntryRecord) => {
    if (!onPostAuditJournalTransaction) return;
    if (postedSubLedgerRefs.has(entry.entryNumber)) return;
    const isOut = entry.entryType === 'Payment';
    const amt = isOut ? entry.cashOut : entry.cashIn;
    if (amt <= 0) return;
    const ok = onPostAuditJournalTransaction({
      date: entry.entryDate,
      accountId: '',
      type: isOut ? 'expense' : 'income',
      category: isOut ? 'Pengeluaran Kas Kecil' : 'Pengisian Kas Kecil (Imprest)',
      description: `[Sub-Ledger Kas Kecil ${entry.entryNumber}] ${entry.payee} — ${entry.purpose}`,
      amount: amt,
      isAdjustment: true,
      adjustmentType: 'subledger_posting',
      reconciliationEvidenceReference: entry.entryNumber,
      reconciliationEvidenceConfirmedAt: new Date().toISOString(),
      // Payment: Dr 5900 Beban Operasional / Cr 1110 Kas Kecil
      // Replenishment/Receipt: Dr 1110 Kas Kecil / Cr 1200 Bank
      coaDebitCode: isOut ? '5900' : '1110',
      coaCreditCode: isOut ? '1110' : '1200',
    });
    if (ok) {
      showToast({
        type: 'success',
        title: 'Kas Kecil Diposting ke Buku Besar',
        message: `${entry.entryNumber} (${formatterIDR.format(amt)}) diposting ke COA 1110.`,
      });
    }
  };

  const handlePostPartyAdjToGl = (rec: PartyLedgerReconciliationRecord) => {
    if (!onPostAuditJournalTransaction) return;
    if (postedSubLedgerRefs.has(rec.reconciliationNumber)) return;
    const diff = (Number(rec.ledgerBalance) || 0) - (Number(rec.statementBalance) || 0);
    const absAmt = Math.abs(diff);
    if (absAmt < 0.01) return;
    const isDebitExpense = diff > 0;
    const ok = onPostAuditJournalTransaction({
      date: rec.adjustmentDate || rec.periodEnd,
      accountId: '',
      type: isDebitExpense ? 'expense' : 'income',
      category: 'Penyesuaian Rekonsiliasi Pihak',
      description: `[Rekonsiliasi ${rec.reconciliationNumber}] ${rec.partyName} — ${rec.differenceReason || 'Penyesuaian selisih saldo'}`,
      amount: absAmt,
      isAdjustment: true,
      adjustmentType: 'subledger_posting',
      reconciliationEvidenceReference: rec.reconciliationNumber,
      reconciliationEvidenceConfirmedAt: new Date().toISOString(),
      coaDebitCode: isDebitExpense ? '5910' : '1200',
      coaCreditCode: isDebitExpense ? '1200' : '4400',
    });
    if (ok) {
      showToast({
        type: 'success',
        title: 'Penyesuaian Pihak Diposting ke GL',
        message: `Selisih ${rec.reconciliationNumber} (${formatterIDR.format(absAmt)}) diposting ke Buku Besar.`,
      });
    }
  };

  const handlePostTdsToGl = (rec: TdsBookingRecord) => {
    if (!onPostAuditJournalTransaction) return;
    if (postedSubLedgerRefs.has(rec.tdsRecordNumber)) return;
    const amt = Math.max(0, Number(rec.tdsDeducted) || 0);
    if (amt <= 0) return;
    const isDeposited = Number(rec.amountDeposited) >= amt - 0.01;
    const ok = onPostAuditJournalTransaction({
      date: rec.depositDate || rec.paymentDate,
      accountId: '',
      type: 'expense',
      category: 'Beban & Potongan Pajak (TDS/PPh)',
      description: `[TDS/PPh ${rec.tdsRecordNumber}] ${rec.payeeName} — ${rec.natureOfPayment}${rec.challanBankReference ? ` (NTPN: ${rec.challanBankReference})` : ''}`,
      amount: amt,
      isAdjustment: true,
      adjustmentType: 'subledger_posting',
      reconciliationEvidenceReference: rec.tdsRecordNumber,
      reconciliationEvidenceConfirmedAt: new Date().toISOString(),
      // If not yet deposited: Dr 5830 Beban Pajak / Cr 2150 Utang Pajak PPh
      // If deposited: Dr 2150 Utang Pajak PPh / Cr 1200 Bank
      coaDebitCode: isDeposited ? '2150' : '5830',
      coaCreditCode: isDeposited ? '1200' : '2150',
    });
    if (ok) {
      showToast({
        type: 'success',
        title: 'Bukti Potong TDS/PPh Diposting ke GL',
        message: `${rec.tdsRecordNumber} (${formatterIDR.format(amt)}) diposting ke COA 2150.`,
      });
    }
  };

  const gateEval = useMemo(
    () =>
      evaluateMonthlyClosingGates(closingForm, {
        mode: uiMode,
        trialBalanceBalanced: liveSnapshot.trialBalanceBalanced,
        dayBookSummary: periodDayBookSummary,
        pettyCashSummary: periodPettyCashSummary,
        partyReconSummary: periodPartyReconSummary,
        tdsSummary: periodTdsSummary,
      }),
    [
      closingForm,
      uiMode,
      liveSnapshot.trialBalanceBalanced,
      periodDayBookSummary,
      periodPettyCashSummary,
      periodPartyReconSummary,
      periodTdsSummary,
    ]
  );

  const handleRefreshSnapshotFigures = () => {
    if (isSelectedPeriodLocked) return;
    setClosingForm((prev) => ({
      ...prev,
      periodStart: liveSnapshot.periodStart,
      periodEnd: liveSnapshot.periodEnd,
      depreciationRecorded: liveSnapshot.depreciationRecorded,
      revenue: liveSnapshot.revenue,
      grossProfit: liveSnapshot.grossProfit,
      netProfitLoss: liveSnapshot.netProfitLoss,
      receivablesOutstanding: liveSnapshot.receivablesOutstanding,
      payablesOutstanding: liveSnapshot.payablesOutstanding,
      workingCapital: liveSnapshot.workingCapital,
      cashFlowPosition: liveSnapshot.cashFlowPosition,
      openAdjustments: liveSnapshot.suggestedOpenAdjustments,
      financialPosition: prev.financialPosition.trim()
        ? prev.financialPosition
        : liveSnapshot.suggestedFinancialPosition,
    }));
    showToast({
      type: 'info',
      title: 'Angka Buku Besar Disinkronkan',
      message: `Angka periode ${liveSnapshot.periodKey} diperbarui dari jurnal & neraca terbaru.`,
    });
  };

  const upsertClosingRecord = (nextRecord: MonthlyClosingStatement) => {
    const exists = monthlyClosings.some(
      (mc) => mc.id === nextRecord.id || mc.periodKey === nextRecord.periodKey
    );
    const updatedList = exists
      ? monthlyClosings.map((mc) =>
          mc.id === nextRecord.id || mc.periodKey === nextRecord.periodKey ? nextRecord : mc
        )
      : [nextRecord, ...monthlyClosings];
    updatedList.sort((a, b) => b.periodKey.localeCompare(a.periodKey));
    onUpdateMonthlyClosings(updatedList);
  };

  const handleSaveDraftClosing = () => {
    const nextStatus: AuditWorkflowStatus =
      closingForm.entriesCompleted === 'Blocked' ? 'Blocked' : 'In progress';
    const record: MonthlyClosingStatement = {
      ...closingForm,
      closingNumber: closingForm.closingNumber || buildClosingNumber(liveSnapshot.periodKey),
      periodKey: liveSnapshot.periodKey,
      periodStart: liveSnapshot.periodStart,
      periodEnd: liveSnapshot.periodEnd,
      status: isSelectedPeriodLocked ? 'Done' : nextStatus,
      isPeriodLocked: isSelectedPeriodLocked,
      updatedAt: new Date().toISOString(),
    };
    setClosingForm(record);
    upsertClosingRecord(record);
    showToast({
      type: 'success',
      title: 'Draft Tutup Buku Disimpan',
      message: `Progres tutup buku ${record.closingNumber} (${gateEval.passedGates}/${gateEval.totalGates} gerbang lulus) tersimpan ke PostgreSQL.`,
    });
  };

  const handleCloseAndLockPeriod = () => {
    const freshEval = evaluateMonthlyClosingGates(closingForm, {
      mode: uiMode,
      trialBalanceBalanced: liveSnapshot.trialBalanceBalanced,
      dayBookSummary: periodDayBookSummary,
      pettyCashSummary: periodPettyCashSummary,
      partyReconSummary: periodPartyReconSummary,
      tdsSummary: periodTdsSummary,
    });
    if (!freshEval.canClose) {
      showToast({
        type: 'warning',
        title: 'Periode Belum Dapat Ditutup',
        message: freshEval.blockers[0] || 'Lengkapi seluruh gerbang rekonsiliasi terlebih dahulu.',
        duration: 5000,
      });
      return;
    }

    const closedRecord: MonthlyClosingStatement = {
      ...closingForm,
      closingNumber: closingForm.closingNumber || buildClosingNumber(liveSnapshot.periodKey),
      periodKey: liveSnapshot.periodKey,
      periodStart: liveSnapshot.periodStart,
      periodEnd: liveSnapshot.periodEnd,
      revenue: liveSnapshot.revenue,
      grossProfit: liveSnapshot.grossProfit,
      netProfitLoss: liveSnapshot.netProfitLoss,
      depreciationRecorded: liveSnapshot.depreciationRecorded,
      receivablesOutstanding: liveSnapshot.receivablesOutstanding,
      payablesOutstanding: liveSnapshot.payablesOutstanding,
      workingCapital: liveSnapshot.workingCapital,
      cashFlowPosition: liveSnapshot.cashFlowPosition,
      closingDate: todayStr,
      status: 'Done',
      isPeriodLocked: true,
      reopenedReason: undefined,
      updatedAt: new Date().toISOString(),
    };

    setClosingForm(closedRecord);
    upsertClosingRecord(closedRecord);
    showToast({
      type: 'success',
      title: `Periode ${closedRecord.closingNumber} Ditutup & Dikunci`,
      message:
        'Periode kini berstatus Done & terkunci. Transaksi pada periode ini dilindungi dari perubahan tidak sengaja.',
      duration: 5000,
    });
  };

  const handleReopenPeriod = () => {
    const cleanReason = reopenReasonInput.trim();
    if (cleanReason.length < 5) {
      showToast({
        type: 'warning',
        title: 'Alasan Audit Wajib Diisi',
        message: 'Tuliskan alasan pembukaan kembali periode minimal 5 karakter untuk jejak audit.',
      });
      return;
    }
    const reopened: MonthlyClosingStatement = {
      ...closingForm,
      status: 'In progress',
      isPeriodLocked: false,
      reopenedReason: cleanReason,
      notes: `${closingForm.notes ? `${closingForm.notes}\n` : ''}[Reopen ${todayStr}] ${cleanReason}`.trim(),
      updatedAt: new Date().toISOString(),
    };
    setClosingForm(reopened);
    upsertClosingRecord(reopened);
    setShowReopenBox(false);
    setReopenReasonInput('');
    showToast({
      type: 'info',
      title: `Periode ${reopened.closingNumber} Dibuka Kembali`,
      message: 'Kunci periode dilepas sementara dan alasan dicatat di catatan audit.',
    });
  };

  const handleMarkAllGatesVerified = () => {
    if (isSelectedPeriodLocked) return;
    if (!liveSnapshot.trialBalanceBalanced) {
      showToast({
        type: 'warning',
        title: 'Neraca Saldo Belum Seimbang',
        message: 'Perbaiki ketidakseimbangan Neraca Saldo sebelum menandai gerbang selesai.',
      });
      return;
    }
    setClosingForm((prev) => ({
      ...prev,
      entriesCompleted: 'Complete',
      cashReconciled: 'Yes',
      bankReconciled: 'Yes',
      partyLedgersReconciled: 'Yes',
      inventoryReconciled: 'Yes',
      tdsReconciled: 'Yes',
      otherStatutoryLiabilitiesReconciled: 'Yes',
      receivablesReviewed: 'Yes',
      payablesReviewed: 'Yes',
      accrualsPrepaymentsReviewed: 'Yes',
      vatTaxAccountReviewed: 'Yes',
      trialBalancePrepared: 'Yes',
      financialStatementsPrepared: 'Yes',
    }));
  };

  // --- SUB-TAB 2: SOURCE DOCUMENT FILING STATE ---
  const documentTypeOptions = useMemo(
    () =>
      referenceCatalog?.documentTypes && referenceCatalog.documentTypes.length > 0
        ? referenceCatalog.documentTypes
        : DEFAULT_DOCUMENT_TYPES,
    [referenceCatalog?.documentTypes]
  );

  const documentDeptOptions = useMemo(
    () =>
      referenceCatalog?.documentDepartments && referenceCatalog.documentDepartments.length > 0
        ? referenceCatalog.documentDepartments
        : DEFAULT_DOCUMENT_DEPARTMENTS,
    [referenceCatalog?.documentDepartments]
  );

  const [docSearch, setDocSearch] = useState('');
  const [docAvailFilter, setDocAvailFilter] = useState<string>('ALL');
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [docType, setDocType] = useState<string>(documentTypeOptions[0] || 'Bank Statement');
  const [docNumber, setDocNumber] = useState('');
  const [docDate, setDocDate] = useState(todayStr);
  const [docPartyName, setDocPartyName] = useState('');
  const [docPartyTaxId, setDocPartyTaxId] = useState('');
  const [docAmount, setDocAmount] = useState<string>('0');
  const [docTaxAmount, setDocTaxAmount] = useState<string>('0');
  const [docTdsAmount, setDocTdsAmount] = useState<string>('0');
  const [docDept, setDocDept] = useState<string>(documentDeptOptions[0] || 'Finance');
  const [docIndexKey, setDocIndexKey] = useState<string>(buildDocumentIndexKey(todayStr, ''));
  const [docStorageLocation, setDocStorageLocation] = useState(
    `Google Drive / Keuangan ${defaultFiscalYear} / ${selectedPeriodKey}`
  );
  const [docRetention, setDocRetention] = useState('10 tahun');
  const [docLinkedTxId, setDocLinkedTxId] = useState('');
  const [docLinkedVoucher, setDocLinkedVoucher] = useState('');
  const [docAvailability, setDocAvailability] =
    useState<DocumentAvailabilityStatus>('Original on file');
  const [docVerificationStatus, setDocVerificationStatus] =
    useState<AuditWorkflowStatus>('In progress');
  const [docVerifiedBy, setDocVerifiedBy] = useState(currentUserName);
  const [docNotes, setDocNotes] = useState('');

  const resetDocForm = () => {
    setEditingDocId(null);
    setDocType(documentTypeOptions[0] || 'Bank Statement');
    setDocNumber('');
    setDocDate(todayStr);
    setDocPartyName('');
    setDocPartyTaxId('');
    setDocAmount('0');
    setDocTaxAmount('0');
    setDocTdsAmount('0');
    setDocDept(documentDeptOptions[0] || 'Finance');
    setDocIndexKey(buildDocumentIndexKey(todayStr, ''));
    setDocStorageLocation(`Google Drive / Keuangan ${defaultFiscalYear} / ${selectedPeriodKey}`);
    setDocRetention('10 tahun');
    setDocLinkedTxId('');
    setDocLinkedVoucher('');
    setDocAvailability('Original on file');
    setDocVerificationStatus('In progress');
    setDocVerifiedBy(currentUserName);
    setDocNotes('');
  };

  const handleLinkTxToDoc = (txId: string) => {
    setDocLinkedTxId(txId);
    const tx = transactions.find((t) => t.id === txId);
    if (!tx) return;
    setDocDate(tx.date);
    setDocAmount(String(tx.amount));
    const partyCandidate = tx.description || tx.category || 'UMUM';
    setDocPartyName(partyCandidate);
    setDocIndexKey(buildDocumentIndexKey(tx.date, partyCandidate));
    setDocLinkedVoucher(`JRN-${tx.id.slice(-6).toUpperCase()}`);
    setDocStorageLocation(`Google Drive / Keuangan ${tx.date.slice(0, 4)} / ${tx.date.slice(0, 7)}`);
  };

  const handleSaveSourceDoc = (e: React.FormEvent) => {
    e.preventDefault();
    if (!docPartyName.trim()) {
      showToast({
        type: 'warning',
        title: 'Nama Pihak / Vendor Wajib Diisi',
        message: 'Isi nama pihak / bank / merchant penerbit dokumen.',
      });
      return;
    }

    const validation = validateSourceDocumentVerification({
      documentAvailability: docAvailability,
      verificationStatus: docVerificationStatus,
    });
    if (!validation.valid) {
      showToast({
        type: 'warning',
        title: 'Status Verifikasi Tidak Valid',
        message: validation.reason || 'Periksa kembali ketersediaan dokumen.',
      });
      return;
    }

    const existing = editingDocId ? sourceDocuments.find((d) => d.id === editingDocId) : undefined;
    const record: SourceDocumentRecord = {
      id: editingDocId || `doc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      documentReference:
        existing?.documentReference ||
        buildNextDocumentReference(sourceDocuments, docDate.slice(0, 4)),
      documentType: docType,
      documentNumber: docNumber.trim(),
      documentDate: docDate || todayStr,
      partyName: docPartyName.trim(),
      partyTaxId: docPartyTaxId.trim() || undefined,
      amount: Math.max(0, Number(docAmount) || 0),
      currency: 'IDR',
      taxAmount: Math.max(0, Number(docTaxAmount) || 0),
      tdsAmount: Math.max(0, Number(docTdsAmount) || 0),
      sourceDepartment: docDept,
      indexKey: docIndexKey.trim() || buildDocumentIndexKey(docDate, docPartyName),
      storageLocation: docStorageLocation.trim() || 'Arsip Digital',
      retentionPeriod: docRetention.trim() || '10 tahun',
      linkedVoucher: docLinkedVoucher.trim() || undefined,
      linkedTransactionId: docLinkedTxId || undefined,
      documentAvailability: docAvailability,
      verificationStatus: docVerificationStatus,
      verifiedBy: docVerificationStatus === 'Done' ? docVerifiedBy.trim() || currentUserName : docVerifiedBy.trim() || undefined,
      verifiedDate: docVerificationStatus === 'Done' ? todayStr : undefined,
      notes: docNotes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    const next = editingDocId
      ? sourceDocuments.map((d) => (d.id === editingDocId ? record : d))
      : [record, ...sourceDocuments];
    onUpdateSourceDocuments(next);
    showToast({
      type: 'success',
      title: editingDocId ? 'Dokumen Diperbarui' : 'Dokumen Diarsipkan',
      message: `${record.documentReference} (${record.indexKey}) tersimpan di register PostgreSQL.`,
    });
    resetDocForm();
  };

  const handleEditSourceDoc = (doc: SourceDocumentRecord) => {
    setEditingDocId(doc.id);
    setDocType(doc.documentType);
    setDocNumber(doc.documentNumber || '');
    setDocDate(doc.documentDate);
    setDocPartyName(doc.partyName);
    setDocPartyTaxId(doc.partyTaxId || '');
    setDocAmount(String(doc.amount || 0));
    setDocTaxAmount(String(doc.taxAmount || 0));
    setDocTdsAmount(String(doc.tdsAmount || 0));
    setDocDept(doc.sourceDepartment);
    setDocIndexKey(doc.indexKey);
    setDocStorageLocation(doc.storageLocation);
    setDocRetention(doc.retentionPeriod);
    setDocLinkedTxId(doc.linkedTransactionId || '');
    setDocLinkedVoucher(doc.linkedVoucher || '');
    setDocAvailability(doc.documentAvailability);
    setDocVerificationStatus(doc.verificationStatus);
    setDocVerifiedBy(doc.verifiedBy || currentUserName);
    setDocNotes(doc.notes || '');
  };

  const handleQuickVerifyDoc = (doc: SourceDocumentRecord) => {
    const check = validateSourceDocumentVerification({
      documentAvailability: doc.documentAvailability,
      verificationStatus: 'Done',
    });
    if (!check.valid) {
      showToast({
        type: 'warning',
        title: 'Tidak Dapat Diverifikasi',
        message: check.reason || 'Dokumen fisik/digital belum tersedia.',
      });
      return;
    }
    onUpdateSourceDocuments(
      sourceDocuments.map((d) =>
        d.id === doc.id
          ? {
              ...d,
              verificationStatus: 'Done',
              verifiedBy: currentUserName,
              verifiedDate: todayStr,
              updatedAt: new Date().toISOString(),
            }
          : d
      )
    );
  };

  const filteredDocs = useMemo(() => {
    const q = docSearch.trim().toLowerCase();
    return sourceDocuments
      .filter((d) => {
        if (docAvailFilter !== 'ALL' && d.documentAvailability !== docAvailFilter) return false;
        if (!q) return true;
        return (
          d.documentReference.toLowerCase().includes(q) ||
          d.indexKey.toLowerCase().includes(q) ||
          d.partyName.toLowerCase().includes(q) ||
          d.documentType.toLowerCase().includes(q) ||
          (d.documentNumber || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.documentDate.localeCompare(a.documentDate));
  }, [sourceDocuments, docSearch, docAvailFilter]);

  // --- SUB-TAB 3: AUDIT PREPARATION (10 SECTIONS) STATE ---
  const auditSectionOptions = useMemo(
    () =>
      referenceCatalog?.auditSections && referenceCatalog.auditSections.length > 0
        ? referenceCatalog.auditSections
        : DEFAULT_AUDIT_SECTIONS,
    [referenceCatalog?.auditSections]
  );

  const [auditFiscalYear, setAuditFiscalYear] = useState<string>(defaultFiscalYear);
  const [auditSectionFilter, setAuditSectionFilter] = useState<string>('ALL');
  const [auditStatusFilter, setAuditStatusFilter] = useState<string>('ALL');
  const [editingAuditId, setEditingAuditId] = useState<string | null>(null);
  const [auditTitle, setAuditTitle] = useState('');
  const [auditSection, setAuditSection] = useState<string>(auditSectionOptions[0] || 'Financial Information');
  const [auditDocReq, setAuditDocReq] = useState('');
  const [auditRefLoc, setAuditRefLoc] = useState(`Audit File ${defaultFiscalYear} / Section A`);
  const [auditPeriodCovered, setAuditPeriodCovered] = useState(`FY ${defaultFiscalYear}`);
  const [auditRequestedDate, setAuditRequestedDate] = useState(todayStr);
  const [auditReceivedDate, setAuditReceivedDate] = useState('');
  const [auditPreparedBy, setAuditPreparedBy] = useState(currentUserName);
  const [auditReviewedBy, setAuditReviewedBy] = useState('');
  const [auditQueryRaised, setAuditQueryRaised] = useState<'Yes' | 'No'>('No');
  const [auditQueryDetail, setAuditQueryDetail] = useState('');
  const [auditAuditorNote, setAuditAuditorNote] = useState('');
  const [auditAdjRequired, setAuditAdjRequired] = useState<'Yes' | 'No'>('No');
  const [auditAdjRef, setAuditAdjRef] = useState('');
  const [auditAdjusted, setAuditAdjusted] = useState<'Yes' | 'No' | 'Not Required'>('Not Required');
  const [auditStatus, setAuditStatus] = useState<AuditWorkflowStatus>('Not started');
  const [auditNotes, setAuditNotes] = useState('');

  const auditSummary = useMemo(
    () => summarizeAuditReadiness(auditPreparationItems, todayStr),
    [auditPreparationItems, todayStr]
  );

  const resetAuditForm = () => {
    setEditingAuditId(null);
    setAuditTitle('');
    setAuditSection(auditSectionOptions[0] || 'Financial Information');
    setAuditDocReq('');
    setAuditRefLoc(`Audit File ${auditFiscalYear} / Section A`);
    setAuditPeriodCovered(`FY ${auditFiscalYear}`);
    setAuditRequestedDate(todayStr);
    setAuditReceivedDate('');
    setAuditPreparedBy(currentUserName);
    setAuditReviewedBy('');
    setAuditQueryRaised('No');
    setAuditQueryDetail('');
    setAuditAuditorNote('');
    setAuditAdjRequired('No');
    setAuditAdjRef('');
    setAuditAdjusted('Not Required');
    setAuditStatus('Not started');
    setAuditNotes('');
  };

  const handleLoadStandardAuditTemplate = () => {
    const templateItems = createStandardPersonalAuditChecklist(
      auditFiscalYear,
      todayStr,
      currentUserName
    );
    const existingIds = new Set(auditPreparationItems.map((i) => i.id));
    const existingKeys = new Set(
      auditPreparationItems.map((i) => `${i.periodCovered}::${i.auditItem.toLowerCase()}`)
    );
    const toAdd = templateItems.filter(
      (t) => !existingIds.has(t.id) && !existingKeys.has(`${t.periodCovered}::${t.auditItem.toLowerCase()}`)
    );
    if (toAdd.length === 0) {
      showToast({
        type: 'info',
        title: `Template FY ${auditFiscalYear} Sudah Lengkap`,
        message: 'Seluruh 12 item standar lintas 10 seksi audit sudah terdaftar.',
      });
      return;
    }
    onUpdateAuditPreparationItems([...auditPreparationItems, ...toAdd]);
    showToast({
      type: 'success',
      title: `${toAdd.length} Item Checklist Audit Dimuat`,
      message: `Template 10 seksi audit keuangan pribadi untuk FY ${auditFiscalYear} siap dilengkapi.`,
    });
  };

  const handleSaveAuditItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!auditTitle.trim()) {
      showToast({
        type: 'warning',
        title: 'Nama Item Audit Wajib Diisi',
        message: 'Masukkan nama dokumen/kertas kerja yang disiapkan.',
      });
      return;
    }

    const resolvedAdjusted: 'Yes' | 'No' | 'Not Required' =
      auditAdjRequired === 'No' ? 'Not Required' : auditAdjusted === 'Not Required' ? 'No' : auditAdjusted;

    const validation = validateAuditItemCompletion({
      status: auditStatus,
      receivedDate: auditReceivedDate,
      queryRaised: auditQueryRaised,
      auditorNote: auditAuditorNote,
      adjustmentRequired: auditAdjRequired,
      adjusted: resolvedAdjusted,
    });

    if (!validation.valid) {
      showToast({
        type: 'warning',
        title: 'Item Audit Belum Memenuhi Syarat Done',
        message: validation.blockers[0],
        duration: 5000,
      });
      return;
    }

    const record: AuditPreparationItem = {
      id: editingAuditId || `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      auditItem: auditTitle.trim(),
      section: auditSection,
      documentRequired: auditDocReq.trim(),
      referenceLocation: auditRefLoc.trim(),
      periodCovered: auditPeriodCovered.trim() || `FY ${auditFiscalYear}`,
      requestedDate: auditRequestedDate || todayStr,
      receivedDate: auditReceivedDate || undefined,
      daysPending: computeAuditDaysPending(auditRequestedDate || todayStr, auditReceivedDate || undefined, todayStr),
      preparedBy: auditPreparedBy.trim() || currentUserName,
      reviewedBy: auditReviewedBy.trim(),
      queryRaised: auditQueryRaised,
      queryDetail: auditQueryRaised === 'Yes' ? auditQueryDetail.trim() : '',
      auditorNote: auditAuditorNote.trim(),
      adjustmentRequired: auditAdjRequired,
      adjustmentReference: auditAdjRequired === 'Yes' ? auditAdjRef.trim() : '',
      adjusted: resolvedAdjusted,
      status: auditStatus,
      notes: auditNotes.trim(),
      updatedAt: new Date().toISOString(),
    };

    const next = editingAuditId
      ? auditPreparationItems.map((i) => (i.id === editingAuditId ? record : i))
      : [record, ...auditPreparationItems];
    onUpdateAuditPreparationItems(next);
    showToast({
      type: 'success',
      title: editingAuditId ? 'Item Audit Diperbarui' : 'Item Audit Ditambahkan',
      message: `"${record.auditItem}" (${record.section}) tersimpan di PostgreSQL.`,
    });
    resetAuditForm();
  };

  const handleEditAuditItem = (item: AuditPreparationItem) => {
    setEditingAuditId(item.id);
    setAuditTitle(item.auditItem);
    setAuditSection(item.section);
    setAuditDocReq(item.documentRequired);
    setAuditRefLoc(item.referenceLocation);
    setAuditPeriodCovered(item.periodCovered);
    setAuditRequestedDate(item.requestedDate);
    setAuditReceivedDate(item.receivedDate || '');
    setAuditPreparedBy(item.preparedBy);
    setAuditReviewedBy(item.reviewedBy);
    setAuditQueryRaised(item.queryRaised);
    setAuditQueryDetail(item.queryDetail || '');
    setAuditAuditorNote(item.auditorNote || '');
    setAuditAdjRequired(item.adjustmentRequired);
    setAuditAdjRef(item.adjustmentReference || '');
    setAuditAdjusted(item.adjusted);
    setAuditStatus(item.status);
    setAuditNotes(item.notes || '');
  };

  const handleQuickReceiveAndDoneAudit = (item: AuditPreparationItem) => {
    const nextReceived = item.receivedDate || todayStr;
    const candidate: AuditPreparationItem = {
      ...item,
      receivedDate: nextReceived,
      daysPending: computeAuditDaysPending(item.requestedDate, nextReceived, todayStr),
      status: 'Done',
      updatedAt: new Date().toISOString(),
    };
    const check = validateAuditItemCompletion(candidate);
    if (!check.valid) {
      showToast({
        type: 'warning',
        title: 'Tidak Dapat Ditandai Done',
        message: check.blockers[0],
        duration: 5000,
      });
      return;
    }
    onUpdateAuditPreparationItems(
      auditPreparationItems.map((i) => (i.id === item.id ? candidate : i))
    );
  };

  const filteredAuditItems = useMemo(() => {
    return auditPreparationItems.filter((item) => {
      if (auditSectionFilter !== 'ALL' && item.section !== auditSectionFilter) return false;
      if (auditStatusFilter !== 'ALL' && item.status !== auditStatusFilter) return false;
      return true;
    });
  }, [auditPreparationItems, auditSectionFilter, auditStatusFilter]);

  // --- EXPORT HANDLERS ---
  const handleExportClosingCsv = () => {
    const listToExport = monthlyClosings.length > 0 ? monthlyClosings : [closingForm];
    const csv = buildMonthlyClosingCSV(listToExport);
    downloadTextFile(`monthly-closing-statements-${todayStr}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8;');
  };

  const handleExportDocsCsv = () => {
    const csv = buildSourceDocumentsCSV(sourceDocuments);
    downloadTextFile(`source-document-filing-${todayStr}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8;');
  };

  const handleExportAuditCsv = () => {
    const csv = buildAuditPreparationCSV(auditPreparationItems, todayStr);
    downloadTextFile(`audit-preparation-checklist-${todayStr}.csv`, '\uFEFF' + csv, 'text/csv;charset=utf-8;');
  };

  const handleExportFullAuditPackJson = () => {
    const pack = {
      exportedAt: new Date().toISOString(),
      periodFocused: liveSnapshot.periodKey,
      preparedBy: currentUserName,
      livePeriodSnapshot: liveSnapshot,
      monthlyClosings,
      dayBook: {
        periodSummary: periodDayBookSummary,
        savedEntries: dayBookEntries,
      },
      pettyCash: {
        periodSummary: periodPettyCashSummary,
        entries: pettyCashEntries,
      },
      partyReconciliations: {
        periodSummary: periodPartyReconSummary,
        records: partyReconciliations,
      },
      tdsRegister: {
        periodSummary: periodTdsSummary,
        records: tdsBookingPayments,
      },
      sourceDocuments,
      auditPreparation: {
        summary: auditSummary,
        items: auditPreparationItems,
      },
      disclaimer:
        'Paket ini mengompilasi 7 pilar pembukuan siap audit (Tutup Buku, Day Book, Kas Kecil, Rekonsiliasi Pihak, Bukti Potong TDS/PPh, Arsip Dokumen Sumber, dan Paket Audit 10 Seksi). Bukan merupakan opini audit independen atau pelaporan SPT resmi.',
    };
    downloadTextFile(
      `paket-siap-audit-${liveSnapshot.periodKey}.json`,
      JSON.stringify(pack, null, 2),
      'application/json;charset=utf-8;'
    );
    showToast({
      type: 'success',
      title: 'Paket Audit JSON Diunduh',
      message: `Paket audit periode ${liveSnapshot.periodKey} berhasil diekspor.`,
    });
  };

  const handleExportClosingPackPdf = () => {
    try {
      const periodDocs = sourceDocuments.filter((d) =>
        d.documentDate?.startsWith(liveSnapshot.periodKey)
      );
      const filename = exportMonthlyClosingPackPDF({
        closing: closingForm,
        snapshot: liveSnapshot,
        gateEval,
        dayBookSummary: periodDayBookSummary,
        tdsSummary: periodTdsSummary,
        partyReconSummary: periodPartyReconSummary,
        pettyCashSummary: periodPettyCashSummary,
        periodDocuments: periodDocs,
        auditItems: auditPreparationItems,
      });
      showToast({
        type: 'success',
        title: 'PDF Paket Tutup Buku Diunduh',
        message: `Dokumen vektor A4 (${filename}) berhasil dibuat.`,
      });
    } catch {
      showToast({
        type: 'error',
        title: 'Gagal Membuat PDF',
        message: 'Terjadi kendala saat menyusun dokumen PDF Paket Tutup Buku.',
      });
    }
  };

  const closedPeriodsCount = monthlyClosings.filter((m) => m.status === 'Done').length;
  const verifiedDocsCount = sourceDocuments.filter((d) => d.verificationStatus === 'Done').length;
  const recentTransactionsForLinking = useMemo(
    () =>
      [...transactions]
        .filter((t) => !t.isAdjustment)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 60),
    [transactions]
  );

  const shiftSelectedMonth = (delta: number) => {
    const { periodKey } = getPeriodBounds(selectedPeriodKey);
    const [y, m] = periodKey.split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    setSelectedPeriodKey(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* HERO HEADER */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-800 to-emerald-950 rounded-2xl p-6 text-white shadow-lg border border-slate-700/60 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[10px] font-black uppercase tracking-wider">
                <ShieldCheck className="h-3.5 w-3.5" />
                Audit-Ready Bookkeeping Pipeline
              </span>
              <span className="text-[11px] font-mono text-slate-300">
                PostgreSQL Persisted · Period Lock Aktif
              </span>
            </div>
            <h2 className="text-xl font-black tracking-tight flex items-center gap-2.5">
              <ClipboardCheck className="h-6 w-6 text-emerald-400 shrink-0" />
              <span>Tutup Buku Bulanan, Arsip Dokumen &amp; Paket Siap Audit</span>
            </h2>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              Rekonsiliasi adalah inti pembukuan — laporan keuangan hanya mengikuti angka yang sudah terbukti.
              Lengkapi gerbang tutup buku sebelum mengunci periode, indeks seluruh bukti sumber, dan siapkan 10 seksi kertas kerja audit.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportClosingPackPdf}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 text-xs font-black transition cursor-pointer shadow-md"
            >
              <FileText className="h-4 w-4 text-rose-600" />
              <span>Unduh PDF Tutup Buku</span>
            </button>
            <button
              type="button"
              onClick={handleExportFullAuditPackJson}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-slate-950 text-xs font-black transition cursor-pointer shadow-md"
            >
              <Download className="h-4 w-4" />
              <span>Paket Audit (JSON)</span>
            </button>
          </div>
        </div>

        {/* SUB-TAB BAR: 3 PILAR PERSONAL RINGKAS VS 7 PILAR USAHA/AUDIT LENGKAP */}
        <div
          className={`grid grid-cols-1 gap-2 pt-2 ${
            isPersonalMode
              ? 'sm:grid-cols-3'
              : 'sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveSubTab('closing')}
            className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-left border transition cursor-pointer ${
              activeSubTab === 'closing'
                ? 'bg-white text-slate-900 border-white shadow-md'
                : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Lock className={`h-4 w-4 shrink-0 ${activeSubTab === 'closing' ? 'text-emerald-600' : 'text-emerald-400'}`} />
              <div className="min-w-0">
                <div className="text-[11px] font-black truncate">
                  {isPersonalMode ? '1. Tutup Buku Pribadi' : '1. Tutup Buku'}
                </div>
                <div className={`text-[9px] truncate ${activeSubTab === 'closing' ? 'text-slate-500' : 'text-slate-400'}`}>
                  {isPersonalMode ? '6 Gerbang Pribadi & Lock' : '12 Gerbang & Lock'}
                </div>
              </div>
            </div>
            <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black font-mono shrink-0 ${
              activeSubTab === 'closing' ? 'bg-emerald-100 text-emerald-800' : 'bg-white/10 text-emerald-300'
            }`}>
              {closedPeriodsCount}
            </span>
          </button>

          {!isPersonalMode && (
            <>
              <button
                type="button"
                onClick={() => setActiveSubTab('day-book')}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-left border transition cursor-pointer ${
                  activeSubTab === 'day-book'
                    ? 'bg-white text-slate-900 border-white shadow-md'
                    : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <BookOpen className={`h-4 w-4 shrink-0 ${activeSubTab === 'day-book' ? 'text-sky-600' : 'text-sky-400'}`} />
                  <div className="min-w-0">
                    <div className="text-[11px] font-black truncate">2. Day Book</div>
                    <div className={`text-[9px] truncate ${activeSubTab === 'day-book' ? 'text-slate-500' : 'text-slate-400'}`}>
                      Kas, Bank &amp; Digital
                    </div>
                  </div>
                </div>
                <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black font-mono shrink-0 ${
                  activeSubTab === 'day-book' ? 'bg-sky-100 text-sky-800' : 'bg-white/10 text-sky-300'
                }`}>
                  {periodDayBookSummary.reconciledDaysCount}/{periodDayBookSummary.activeDaysCount}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubTab('petty-cash')}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-left border transition cursor-pointer ${
                  activeSubTab === 'petty-cash'
                    ? 'bg-white text-slate-900 border-white shadow-md'
                    : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Coins className={`h-4 w-4 shrink-0 ${activeSubTab === 'petty-cash' ? 'text-amber-600' : 'text-amber-400'}`} />
                  <div className="min-w-0">
                    <div className="text-[11px] font-black truncate">3. Kas Kecil</div>
                    <div className={`text-[9px] truncate ${activeSubTab === 'petty-cash' ? 'text-slate-500' : 'text-slate-400'}`}>
                      Imprest &amp; Opname
                    </div>
                  </div>
                </div>
                <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black font-mono shrink-0 ${
                  activeSubTab === 'petty-cash' ? 'bg-amber-100 text-amber-800' : 'bg-white/10 text-amber-300'
                }`}>
                  {periodPettyCashSummary.totalEntries}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubTab('party-recon')}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-left border transition cursor-pointer ${
                  activeSubTab === 'party-recon'
                    ? 'bg-white text-slate-900 border-white shadow-md'
                    : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Users className={`h-4 w-4 shrink-0 ${activeSubTab === 'party-recon' ? 'text-violet-600' : 'text-violet-400'}`} />
                  <div className="min-w-0">
                    <div className="text-[11px] font-black truncate">4. Rekonsiliasi</div>
                    <div className={`text-[9px] truncate ${activeSubTab === 'party-recon' ? 'text-slate-500' : 'text-slate-400'}`}>
                      Bank &amp; Kreditur
                    </div>
                  </div>
                </div>
                <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black font-mono shrink-0 ${
                  activeSubTab === 'party-recon' ? 'bg-violet-100 text-violet-800' : 'bg-white/10 text-violet-300'
                }`}>
                  {periodPartyReconSummary.doneCount}/{periodPartyReconSummary.totalParties}
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubTab('tds')}
                className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-left border transition cursor-pointer ${
                  activeSubTab === 'tds'
                    ? 'bg-white text-slate-900 border-white shadow-md'
                    : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Receipt className={`h-4 w-4 shrink-0 ${activeSubTab === 'tds' ? 'text-orange-600' : 'text-orange-400'}`} />
                  <div className="min-w-0">
                    <div className="text-[11px] font-black truncate">5. Pajak (TDS)</div>
                    <div className={`text-[9px] truncate ${activeSubTab === 'tds' ? 'text-slate-500' : 'text-slate-400'}`}>
                      PPh &amp; NTPN
                    </div>
                  </div>
                </div>
                <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black font-mono shrink-0 ${
                  activeSubTab === 'tds' ? 'bg-orange-100 text-orange-800' : 'bg-white/10 text-orange-300'
                }`}>
                  {periodTdsSummary.recordCount}
                </span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setActiveSubTab('documents')}
            className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-left border transition cursor-pointer ${
              activeSubTab === 'documents'
                ? 'bg-white text-slate-900 border-white shadow-md'
                : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <FolderOpen className={`h-4 w-4 shrink-0 ${activeSubTab === 'documents' ? 'text-blue-600' : 'text-blue-400'}`} />
              <div className="min-w-0">
                <div className="text-[11px] font-black truncate">
                  {isPersonalMode ? '2. Arsip Bukti' : '6. Arsip Dok'}
                </div>
                <div className={`text-[9px] truncate ${activeSubTab === 'documents' ? 'text-slate-500' : 'text-slate-400'}`}>
                  YYYY/MM/PARTY
                </div>
              </div>
            </div>
            <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black font-mono shrink-0 ${
              activeSubTab === 'documents' ? 'bg-blue-100 text-blue-800' : 'bg-white/10 text-blue-300'
            }`}>
              {verifiedDocsCount}/{sourceDocuments.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveSubTab('audit-prep')}
            className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-left border transition cursor-pointer ${
              activeSubTab === 'audit-prep'
                ? 'bg-white text-slate-900 border-white shadow-md'
                : 'bg-white/5 text-slate-200 border-white/10 hover:bg-white/10'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <FileCheck2 className={`h-4 w-4 shrink-0 ${activeSubTab === 'audit-prep' ? 'text-indigo-600' : 'text-indigo-400'}`} />
              <div className="min-w-0">
                <div className="text-[11px] font-black truncate">
                  {isPersonalMode ? '3. Checklist Audit' : '7. Paket Audit'}
                </div>
                <div className={`text-[9px] truncate ${activeSubTab === 'audit-prep' ? 'text-slate-500' : 'text-slate-400'}`}>
                  10 Seksi &amp; Query
                </div>
              </div>
            </div>
            <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-black font-mono shrink-0 ${
              activeSubTab === 'audit-prep' ? 'bg-indigo-100 text-indigo-800' : 'bg-white/10 text-indigo-300'
            }`}>
              {auditSummary.readinessPct}%
            </span>
          </button>
        </div>

        {isPersonalMode && onChangeUiMode && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-white/10 text-[11px] text-slate-300">
            <span>
              <strong>Mode Personal Ringkas aktif:</strong> Fokus pada Tutup Buku Pribadi, Arsip Bukti &amp; Checklist Audit.
            </span>
            <button
              type="button"
              onClick={() => onChangeUiMode('advanced')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-emerald-300 font-bold transition cursor-pointer shrink-0 self-start sm:self-auto"
            >
              <span>Buka Day Book, Kas Kecil, Party Recon &amp; TDS (Mode Usaha/Audit) →</span>
            </button>
          </div>
        )}
      </div>

      {/* ===================================================================== */}
      {/* SUB-TAB 1: MONTHLY CLOSING & STATEMENTS                               */}
      {/* ===================================================================== */}
      {activeSubTab === 'closing' && (
        <div className="space-y-5">
          {/* PERIOD CONTROL BAR */}
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Calendar className="h-4 w-4 text-emerald-600 shrink-0" />
              <span className="text-xs font-black text-slate-700 uppercase tracking-wider">
                Periode Tutup Buku:
              </span>
              <button
                type="button"
                onClick={() => shiftSelectedMonth(-1)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                &larr;
              </button>
              <input
                type="month"
                value={selectedPeriodKey}
                onChange={(e) => e.target.value && setSelectedPeriodKey(e.target.value)}
                className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                onClick={() => shiftSelectedMonth(1)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                &rarr;
              </button>
              <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2.5 py-1 rounded-lg">
                {closingForm.closingNumber} · {liveSnapshot.periodStart} s.d. {liveSnapshot.periodEnd}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isSelectedPeriodLocked && (
                <button
                  type="button"
                  onClick={handleRefreshSnapshotFigures}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
                >
                  <RefreshCw className="h-3.5 w-3.5 text-blue-600" />
                  <span>Sinkronkan Angka</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleExportClosingPackPdf}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold cursor-pointer"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Ekspor PDF Paket</span>
              </button>
              <button
                type="button"
                onClick={handleExportClosingCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>Ekspor CSV (32 Kolom)</span>
              </button>
            </div>
          </div>

          {/* LOCK STATUS OR READINESS BANNER */}
          {isSelectedPeriodLocked ? (
            <div className="bg-emerald-50 border border-emerald-300 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-emerald-600 text-white rounded-xl shrink-0">
                  <Lock className="h-4 w-4" />
                </div>
                <div className="space-y-0.5">
                  <div className="text-xs font-black text-emerald-950 uppercase tracking-wider">
                    Periode {closingForm.closingNumber} Ditutup &amp; Terkunci (Done)
                  </div>
                  <p className="text-xs text-emerald-800">
                    Ditutup pada <span className="font-mono font-bold">{closingForm.closingDate || '-'}</span> oleh{' '}
                    <strong>{closingForm.preparedBy}</strong>
                    {closingForm.reviewedBy ? ` · Ditinjau oleh ${closingForm.reviewedBy}` : ''}. Penambahan/penghapusan
                    transaksi bertanggal {closingForm.periodStart} s.d. {closingForm.periodEnd} kini diblokir otomatis.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowReopenBox((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-300 bg-white hover:bg-amber-50 text-amber-800 text-xs font-bold cursor-pointer shrink-0"
              >
                <Unlock className="h-3.5 w-3.5" />
                <span>Buka Kembali Periode</span>
              </button>
            </div>
          ) : (
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-full bg-blue-100 text-blue-800 font-black font-mono">
                  Gerbang: {gateEval.passedGates}/{gateEval.totalGates} Lulus
                </span>
                <span
                  className={`px-2.5 py-1 rounded-full font-bold ${
                    liveSnapshot.trialBalanceBalanced
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  Neraca Saldo: {liveSnapshot.trialBalanceBalanced ? 'Seimbang ✓' : 'Tidak Seimbang!'}
                </span>
                <span
                  className={`px-2.5 py-1 rounded-full font-bold ${
                    liveSnapshot.ledgerIssueCount === 0
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  Anomali Buku Besar: {liveSnapshot.ledgerIssueCount}
                </span>
                <span className="px-2.5 py-1 rounded-full bg-slate-200 text-slate-700 font-bold">
                  Cakupan Bukti Dokumen: {liveSnapshot.documentCoveragePct}% ({liveSnapshot.periodDocumentCount} dok)
                </span>
              </div>
              <button
                type="button"
                onClick={handleMarkAllGatesVerified}
                className="text-xs font-bold text-blue-700 hover:underline cursor-pointer shrink-0"
              >
                Tandai Semua Gerbang &ldquo;Yes&rdquo; (Jika Sudah Dicek)
              </button>
            </div>
          )}

          {/* REOPEN REASON DRAWER */}
          {showReopenBox && isSelectedPeriodLocked && (
            <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-3">
              <div className="text-xs font-black text-amber-900 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                <span>Konfirmasi Buka Kembali Periode {closingForm.closingNumber}</span>
              </div>
              <input
                type="text"
                value={reopenReasonInput}
                onChange={(e) => setReopenReasonInput(e.target.value)}
                placeholder="Tuliskan alasan audit (mis. Koreksi bukti potong PPh 21 atau salah tanggal mutasi bank)..."
                className="w-full bg-white border border-amber-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowReopenBox(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:bg-amber-100 cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleReopenPeriod}
                  className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer"
                >
                  Buka Kunci &amp; Catat Alasan
                </button>
              </div>
            </div>
          )}

          {/* 6 AUTO-COMPUTED PERIOD SNAPSHOT KPI CARDS */}
          <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Pendapatan Periode</div>
              <div className="text-sm font-black font-mono tabular-nums text-emerald-700 mt-1">
                {formatterIDR.format(isSelectedPeriodLocked ? closingForm.revenue : liveSnapshot.revenue)}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">{liveSnapshot.periodTxCount} transaksi</div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Surplus / Laba Bersih</div>
              <div
                className={`text-sm font-black font-mono tabular-nums mt-1 ${
                  (isSelectedPeriodLocked ? closingForm.netProfitLoss : liveSnapshot.netProfitLoss) >= 0
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}
              >
                {formatterIDR.format(
                  isSelectedPeriodLocked ? closingForm.netProfitLoss : liveSnapshot.netProfitLoss
                )}
              </div>
              <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                MoM: {liveSnapshot.momNetProfitDelta >= 0 ? '+' : ''}
                {formatterIDR.format(liveSnapshot.momNetProfitDelta)}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Penyusutan Tercatat</div>
              <div className="text-sm font-black font-mono tabular-nums text-slate-800 mt-1">
                {formatterIDR.format(
                  isSelectedPeriodLocked
                    ? closingForm.depreciationRecorded
                    : liveSnapshot.depreciationRecorded
                )}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Akrual bunga: {formatterIDR.format(liveSnapshot.accruedInterestRecorded)}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Utang &amp; Tagihan</div>
              <div className="text-sm font-black font-mono tabular-nums text-rose-700 mt-1">
                {formatterIDR.format(
                  isSelectedPeriodLocked
                    ? closingForm.payablesOutstanding
                    : liveSnapshot.payablesOutstanding
                )}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Jangka pendek: {formatterIDR.format(liveSnapshot.shortTermPayables)}
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Modal Kerja Likuid</div>
              <div
                className={`text-sm font-black font-mono tabular-nums mt-1 ${
                  (isSelectedPeriodLocked ? closingForm.workingCapital : liveSnapshot.workingCapital) >= 0
                    ? 'text-blue-700'
                    : 'text-rose-700'
                }`}
              >
                {formatterIDR.format(
                  isSelectedPeriodLocked ? closingForm.workingCapital : liveSnapshot.workingCapital
                )}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">Kas likuid − kewajiban pendek</div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Arus Kas Periode</div>
              <div
                className={`text-sm font-black font-mono tabular-nums mt-1 ${
                  (isSelectedPeriodLocked ? closingForm.cashFlowPosition : liveSnapshot.cashFlowPosition) >= 0
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {formatterIDR.format(
                  isSelectedPeriodLocked
                    ? closingForm.cashFlowPosition
                    : liveSnapshot.cashFlowPosition
                )}
              </div>
              <div className="text-[10px] text-slate-400 mt-0.5">
                Kas akhir: {formatterIDR.format(liveSnapshot.liquidCash)}
              </div>
            </div>
          </div>

          {/* 12-GATE CHECKLIST + SIGN-OFF FORM */}
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            {/* LEFT 2 COLS: RECONCILIATION GATES */}
            <div className="xl:col-span-2 bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider">
                    Gerbang Rekonsiliasi &amp; Kelengkapan Tutup Buku
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Jawab setiap gerbang secara berurutan. Periode tidak dapat ditutup (&ldquo;Done&rdquo;) bila ada gerbang yang masih Pending/No.
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase">
                    Entries Completed:
                  </label>
                  <select
                    disabled={isSelectedPeriodLocked}
                    value={closingForm.entriesCompleted}
                    onChange={(e) =>
                      setClosingForm((prev) => ({
                        ...prev,
                        entriesCompleted: e.target.value as EntriesCompletedStatus,
                      }))
                    }
                    className={`rounded-lg px-2.5 py-1.5 text-xs font-extrabold border cursor-pointer disabled:opacity-60 ${
                      closingForm.entriesCompleted === 'Complete'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                        : closingForm.entriesCompleted === 'Blocked'
                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                        : 'bg-amber-50 border-amber-300 text-amber-800'
                    }`}
                  >
                    <option value="Complete">Complete</option>
                    <option value="Incomplete">Incomplete</option>
                    <option value="Blocked">Blocked</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {(isPersonalMode && !showCorporateGatesInPersonal
                  ? CLOSING_GATE_FIELDS.filter((g) => PERSONAL_CLOSING_GATE_KEYS.has(g.key))
                  : CLOSING_GATE_FIELDS
                ).map((gate, idx) => {
                  const val = closingForm[gate.key];
                  return (
                    <div
                      key={gate.key}
                      className={`p-3 rounded-xl border transition ${
                        val === 'Yes'
                          ? 'bg-emerald-50/40 border-emerald-200'
                          : val === 'No'
                          ? 'bg-rose-50/40 border-rose-200'
                          : 'bg-slate-50/70 border-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-800">
                            {idx + 1}. {gate.label}
                          </div>
                          <p className="text-[10px] text-slate-500 mt-0.5 leading-snug">
                            {gate.helper}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {(['Yes', 'Pending', 'No'] as ClosingGateStatus[]).map((opt) => (
                            <button
                              key={opt}
                              type="button"
                              disabled={isSelectedPeriodLocked}
                              onClick={() =>
                                setClosingForm((prev) => ({
                                  ...prev,
                                  [gate.key]: opt,
                                }))
                              }
                              className={`px-2 py-1 rounded-md text-[10px] font-extrabold border transition cursor-pointer disabled:cursor-not-allowed ${
                                val === opt
                                  ? opt === 'Yes'
                                    ? 'bg-emerald-600 text-white border-emerald-600'
                                    : opt === 'No'
                                    ? 'bg-rose-600 text-white border-rose-600'
                                    : 'bg-amber-500 text-white border-amber-500'
                                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {isPersonalMode && (
                <div className="pt-2 flex items-center justify-between text-[11px] text-slate-500 border-t border-slate-100">
                  <span>
                    Menampilkan 6 gerbang tutup buku pribadi (TDS, Piutang Usaha, Akrual &amp; Pihak Ketiga opsional di Mode Personal).
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCorporateGatesInPersonal((prev) => !prev)}
                    className="font-bold text-blue-600 hover:text-blue-800 cursor-pointer shrink-0 ml-2"
                  >
                    {showCorporateGatesInPersonal ? 'Ringkas ke 6 Gerbang Pribadi' : 'Tampilkan Semua 12 Gerbang'}
                  </button>
                </div>
              )}
            </div>

            {/* RIGHT COL: SIGN-OFF, POSITION NARRATIVE, BLOCKERS & CLOSE BUTTON */}
            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-col justify-between space-y-4">
              <div className="space-y-3.5">
                <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider border-b border-slate-100 pb-2.5">
                  Analisis Posisi &amp; Otorisasi Tutup Buku
                </h3>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                      Open Adjustments
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={isSelectedPeriodLocked}
                      value={closingForm.openAdjustments}
                      onChange={(e) =>
                        setClosingForm((prev) => ({
                          ...prev,
                          openAdjustments: Math.max(0, parseInt(e.target.value, 10) || 0),
                        }))
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 disabled:opacity-60"
                    />
                    <span className="text-[10px] text-slate-400 block">
                      Deteksi sistem: {liveSnapshot.suggestedOpenAdjustments} tertunda
                    </span>
                  </div>

                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                      Piutang Terbuka (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={isSelectedPeriodLocked}
                      value={closingForm.receivablesOutstanding}
                      onChange={(e) =>
                        setClosingForm((prev) => ({
                          ...prev,
                          receivablesOutstanding: Math.max(0, Number(e.target.value) || 0),
                        }))
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                      Prepared By (Penyusun) *
                    </label>
                    <input
                      type="text"
                      disabled={isSelectedPeriodLocked}
                      value={closingForm.preparedBy}
                      onChange={(e) =>
                        setClosingForm((prev) => ({ ...prev, preparedBy: e.target.value }))
                      }
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 disabled:opacity-60"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                      Reviewed By (Peninjau)
                    </label>
                    <input
                      type="text"
                      disabled={isSelectedPeriodLocked}
                      value={closingForm.reviewedBy}
                      onChange={(e) =>
                        setClosingForm((prev) => ({ ...prev, reviewedBy: e.target.value }))
                      }
                      placeholder="Pasangan / Akuntan / Mandiri"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 disabled:opacity-60"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label className="text-[10px] font-extrabold text-slate-500 uppercase">
                      Ringkasan Posisi Keuangan (Financial Position) *
                    </label>
                    {!isSelectedPeriodLocked && (
                      <button
                        type="button"
                        onClick={() =>
                          setClosingForm((prev) => ({
                            ...prev,
                            financialPosition: liveSnapshot.suggestedFinancialPosition,
                          }))
                        }
                        className="text-[10px] font-bold text-blue-600 hover:underline cursor-pointer"
                      >
                        Isi Otomatis
                      </button>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    disabled={isSelectedPeriodLocked}
                    value={closingForm.financialPosition}
                    onChange={(e) =>
                      setClosingForm((prev) => ({ ...prev, financialPosition: e.target.value }))
                    }
                    placeholder="Tuliskan penilaian 1–2 kalimat mengenai solvabilitas, likuiditas, dan pergerakan dibanding bulan lalu..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 disabled:opacity-60"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Catatan Penutupan / Hal Terbuka (Notes)
                  </label>
                  <textarea
                    rows={2}
                    disabled={isSelectedPeriodLocked}
                    value={closingForm.notes}
                    onChange={(e) =>
                      setClosingForm((prev) => ({ ...prev, notes: e.target.value }))
                    }
                    placeholder="Catat penyesuaian, dokumen menyusul, atau pengecualian periode ini..."
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 disabled:opacity-60"
                  />
                </div>

                {/* BLOCKERS PANEL */}
                {!isSelectedPeriodLocked && !gateEval.canClose && (
                  <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1.5">
                    <div className="text-[11px] font-black text-amber-900 flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                      <span>Penghalang Tutup Buku ({gateEval.blockers.length})</span>
                    </div>
                    <ul className="text-[10px] text-amber-800 space-y-0.5 list-disc pl-4 max-h-28 overflow-y-auto">
                      {gateEval.blockers.map((b, i) => (
                        <li key={i}>{b}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {!isSelectedPeriodLocked && (
                <div className="space-y-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={handleSaveDraftClosing}
                    className="w-full py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-extrabold transition cursor-pointer"
                  >
                    Simpan Progres Draft
                  </button>
                  <button
                    type="button"
                    disabled={!gateEval.canClose}
                    onClick={handleCloseAndLockPeriod}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs font-black transition cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-sm"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    <span>Tutup &amp; Kunci Periode {closingForm.closingNumber} (Done)</span>
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* MONTHLY CLOSING REGISTER HISTORY */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider">
                Riwayat Register Tutup Buku ({monthlyClosings.length} Periode)
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Nomor</th>
                    <th className="px-4 py-2.5">Periode</th>
                    <th className="px-4 py-2.5 text-right">Pendapatan</th>
                    <th className="px-4 py-2.5 text-right">Surplus Bersih</th>
                    <th className="px-4 py-2.5 text-right">Modal Kerja</th>
                    <th className="px-4 py-2.5 text-center">Status</th>
                    <th className="px-4 py-2.5">Tgl Tutup</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyClosings.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-6 text-center text-slate-400">
                        Belum ada periode yang disimpan. Lengkapi gerbang di atas lalu simpan atau tutup periode pertama Anda.
                      </td>
                    </tr>
                  ) : (
                    monthlyClosings.map((mc) => (
                      <tr
                        key={mc.id}
                        className={`hover:bg-slate-50 transition ${
                          mc.periodKey === selectedPeriodKey ? 'bg-emerald-50/40' : ''
                        }`}
                      >
                        <td className="px-4 py-2.5 font-mono font-bold text-slate-800">{mc.closingNumber}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600">
                          {mc.periodStart} – {mc.periodEnd}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                          {formatterIDR.format(mc.revenue)}
                        </td>
                        <td
                          className={`px-4 py-2.5 text-right font-mono tabular-nums font-bold ${
                            mc.netProfitLoss >= 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {formatterIDR.format(mc.netProfitLoss)}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                          {formatterIDR.format(mc.workingCapital)}
                        </td>
                        <td className="px-4 py-2.5 text-center">
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                              mc.status === 'Done'
                                ? 'bg-emerald-100 text-emerald-800'
                                : mc.status === 'Blocked'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {mc.status === 'Done' && <Lock className="h-2.5 w-2.5" />}
                            {mc.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-500">{mc.closingDate || '—'}</td>
                        <td className="px-4 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => setSelectedPeriodKey(mc.periodKey)}
                            className="text-xs font-bold text-blue-600 hover:underline cursor-pointer"
                          >
                            Buka
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* AC5 (STAGE 13): YEAR-END CLOSING ENTRIES */}
          <div className="bg-white rounded-2xl border border-indigo-200 shadow-sm p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-xs font-black text-indigo-950 uppercase tracking-wider flex items-center gap-1.5">
                  <Archive className="h-4 w-4 text-indigo-600" />
                  Jurnal Penutup Akhir Tahun Fiskal (Year-End Closing · FY {yearEndClosing.fiscalYear})
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Tahap 13 siklus akuntansi: menutup akumulasi nominal Pendapatan (4xxx) &amp; Beban (5xxx) tahun{' '}
                  {yearEndClosing.fiscalYear} ke Ekuitas / Saldo Laba Ditahan (COA 3200).
                </p>
              </div>
              {yearEndClosing.alreadyClosed ? (
                <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-100 text-emerald-800 text-xs font-black shrink-0">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  FY {yearEndClosing.fiscalYear} Sudah Ditutup
                </span>
              ) : (
                <button
                  type="button"
                  disabled={!onPostAuditJournalTransaction || !yearEndClosing.closingEntryTransaction}
                  onClick={handlePostYearEndClosing}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white text-xs font-black cursor-pointer disabled:cursor-not-allowed shrink-0"
                >
                  <Lock className="h-3.5 w-3.5" />
                  Posting Jurnal Penutup FY {yearEndClosing.fiscalYear}
                </button>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] font-bold uppercase text-slate-500">Pendapatan Tahunan (4xxx)</div>
                <div className="text-sm font-black font-mono text-emerald-700 mt-0.5">
                  {formatterIDR.format(yearEndClosing.totalRevenue)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-[10px] font-bold uppercase text-slate-500">Beban Tahunan (5xxx)</div>
                <div className="text-sm font-black font-mono text-rose-700 mt-0.5">
                  {formatterIDR.format(yearEndClosing.totalExpense)}
                </div>
              </div>
              <div className="p-3 rounded-xl bg-indigo-50/70 border border-indigo-200">
                <div className="text-[10px] font-bold uppercase text-indigo-700">Transfer ke COA 3200 (Laba Ditahan)</div>
                <div
                  className={`text-sm font-black font-mono mt-0.5 ${
                    yearEndClosing.netSurplus >= 0 ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {formatterIDR.format(yearEndClosing.netSurplus)}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 2: SOURCE DOCUMENT & FILING REGISTER                          */}
      {/* ===================================================================== */}
      {activeSubTab === 'documents' && (
        <div className="space-y-5">
          {/* KPI STRIP */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Total Arsip Dokumen</div>
              <div className="text-xl font-black font-mono text-slate-900 mt-1">{sourceDocuments.length}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Terverifikasi (Done)</div>
              <div className="text-xl font-black font-mono text-emerald-700 mt-1">{verifiedDocsCount}</div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">Menunggu / Belum Ada</div>
              <div className="text-xl font-black font-mono text-amber-600 mt-1">
                {
                  sourceDocuments.filter(
                    (d) =>
                      d.documentAvailability === 'Awaiting from party' ||
                      d.documentAvailability === 'Not available'
                  ).length
                }
              </div>
            </div>
            <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
              <div className="text-[10px] font-bold text-slate-500 uppercase">
                Cakupan Transaksi ({liveSnapshot.periodKey})
              </div>
              <div className="text-xl font-black font-mono text-blue-700 mt-1">
                {liveSnapshot.documentCoveragePct}%
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            {/* ADD / EDIT DOCUMENT FORM */}
            <form
              onSubmit={handleSaveSourceDoc}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3.5"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h3 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <Archive className="h-4 w-4 text-blue-600" />
                  <span>{editingDocId ? 'Edit Dokumen Sumber' : 'Catat & Indeks Dokumen Baru'}</span>
                </h3>
                {editingDocId && (
                  <button
                    type="button"
                    onClick={resetDocForm}
                    className="text-xs text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                  Tautkan ke Transaksi (Opsional — Isi Otomatis)
                </label>
                <select
                  value={docLinkedTxId}
                  onChange={(e) => handleLinkTxToDoc(e.target.value)}
                  className="w-full bg-blue-50/50 border border-blue-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
                >
                  <option value="">-- Tidak Ditautkan / Input Manual --</option>
                  {recentTransactionsForLinking.map((tx) => (
                    <option key={tx.id} value={tx.id}>
                      {tx.date} · {tx.category} · {formatterIDR.format(tx.amount)} ({tx.description.slice(0, 28)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Jenis Dokumen *
                  </label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
                  >
                    {Array.from(new Set([...documentTypeOptions, docType])).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Tanggal Dokumen *
                  </label>
                  <input
                    type="date"
                    required
                    value={docDate}
                    onChange={(e) => {
                      setDocDate(e.target.value);
                      setDocIndexKey(buildDocumentIndexKey(e.target.value, docPartyName));
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Pihak / Penerbit *
                  </label>
                  <input
                    type="text"
                    required
                    value={docPartyName}
                    onChange={(e) => {
                      setDocPartyName(e.target.value);
                      setDocIndexKey(buildDocumentIndexKey(docDate, e.target.value));
                    }}
                    placeholder="Mis. Bank BCA / PLN / PT X"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    No. Dokumen / Invoice
                  </label>
                  <input
                    type="text"
                    value={docNumber}
                    onChange={(e) => setDocNumber(e.target.value)}
                    placeholder="INV-2026-001"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">Nominal (Rp)</label>
                  <input
                    type="number"
                    min={0}
                    value={docAmount}
                    onChange={(e) => setDocAmount(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-800"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">PPN / Pajak</label>
                  <input
                    type="number"
                    min={0}
                    value={docTaxAmount}
                    onChange={(e) => setDocTaxAmount(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-800"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">PPh (TDS)</label>
                  <input
                    type="number"
                    min={0}
                    value={docTdsAmount}
                    onChange={(e) => setDocTdsAmount(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Index Key (YYYY/MM/PARTY)
                  </label>
                  <input
                    type="text"
                    value={docIndexKey}
                    onChange={(e) => setDocIndexKey(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-blue-700"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Departemen / Pos
                  </label>
                  <select
                    value={docDept}
                    onChange={(e) => setDocDept(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
                  >
                    {Array.from(new Set([...documentDeptOptions, docDept])).map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Lokasi Simpan (Fisik / Drive)
                  </label>
                  <input
                    type="text"
                    value={docStorageLocation}
                    onChange={(e) => setDocStorageLocation(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Masa Retensi
                  </label>
                  <input
                    type="text"
                    value={docRetention}
                    onChange={(e) => setDocRetention(e.target.value)}
                    placeholder="10 tahun"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Ketersediaan Dokumen
                  </label>
                  <select
                    value={docAvailability}
                    onChange={(e) => setDocAvailability(e.target.value as DocumentAvailabilityStatus)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
                  >
                    <option value="Original on file">Original on file</option>
                    <option value="Copy on file">Copy on file</option>
                    <option value="Awaiting from party">Awaiting from party</option>
                    <option value="Not available">Not available</option>
                    <option value="Duplicate">Duplicate</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Status Verifikasi
                  </label>
                  <select
                    value={docVerificationStatus}
                    onChange={(e) => setDocVerificationStatus(e.target.value as AuditWorkflowStatus)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
                  >
                    <option value="Not started">Not started</option>
                    <option value="In progress">In progress</option>
                    <option value="Blocked">Blocked</option>
                    <option value="Done">Done</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    NPWP / Tax ID Pihak
                  </label>
                  <input
                    type="text"
                    value={docPartyTaxId}
                    onChange={(e) => setDocPartyTaxId(e.target.value)}
                    placeholder="Opsional"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Ref Voucher / Jurnal
                  </label>
                  <input
                    type="text"
                    value={docLinkedVoucher}
                    onChange={(e) => setDocLinkedVoucher(e.target.value)}
                    placeholder="VCH-2026-001"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-slate-500 uppercase block">Catatan</label>
                <input
                  type="text"
                  value={docNotes}
                  onChange={(e) => setDocNotes(e.target.value)}
                  placeholder="Mis. File PDF asli tersimpan bersama bukti transfer"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800"
                />
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Plus className="h-4 w-4" />
                <span>{editingDocId ? 'Simpan Perubahan Dokumen' : 'Tambahkan ke Register Dokumen'}</span>
              </button>
            </form>

            {/* SOURCE DOCUMENT REGISTER TABLE */}
            <div className="xl:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
              <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2 flex-1">
                  <div className="relative flex-1 min-w-[180px]">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={docSearch}
                      onChange={(e) => setDocSearch(e.target.value)}
                      placeholder="Cari DOC ref, Index Key, pihak..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-8 pr-3 py-1.5 text-xs"
                    />
                  </div>
                  <select
                    value={docAvailFilter}
                    onChange={(e) => setDocAvailFilter(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700"
                  >
                    <option value="ALL">Semua Ketersediaan</option>
                    <option value="Original on file">Original on file</option>
                    <option value="Copy on file">Copy on file</option>
                    <option value="Awaiting from party">Awaiting from party</option>
                    <option value="Not available">Not available</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={handleExportDocsCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold cursor-pointer shrink-0"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Ekspor CSV (22 Kolom)</span>
                </button>
              </div>

              <div className="overflow-x-auto flex-1">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3.5 py-2.5">Ref &amp; Index Key</th>
                      <th className="px-3.5 py-2.5">Dokumen &amp; Pihak</th>
                      <th className="px-3.5 py-2.5 text-right">Nominal</th>
                      <th className="px-3.5 py-2.5">Lokasi &amp; Status</th>
                      <th className="px-3.5 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredDocs.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                          Belum ada dokumen sumber yang sesuai filter. Catat bukti transaksi atau rekening koran di formulir sebelah kiri.
                        </td>
                      </tr>
                    ) : (
                      filteredDocs.map((doc) => (
                        <tr key={doc.id} className="hover:bg-slate-50">
                          <td className="px-3.5 py-2.5 align-top">
                            <div className="font-mono font-bold text-slate-800">{doc.documentReference}</div>
                            <div className="font-mono text-[10px] text-blue-700 font-semibold">{doc.indexKey}</div>
                            <div className="text-[10px] text-slate-400">{doc.documentDate}</div>
                          </td>
                          <td className="px-3.5 py-2.5 align-top">
                            <div className="font-bold text-slate-800">{doc.partyName}</div>
                            <div className="text-[10px] text-slate-500">
                              {doc.documentType}
                              {doc.documentNumber ? ` · #${doc.documentNumber}` : ''}
                            </div>
                            {doc.linkedTransactionId && (
                              <span className="inline-block mt-0.5 px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-[9px] font-mono font-bold">
                                Tertaut Transaksi ✓
                              </span>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 align-top text-right font-mono tabular-nums">
                            <div className="font-bold text-slate-800">{formatterIDR.format(doc.amount)}</div>
                            {(doc.tdsAmount || 0) > 0 && (
                              <div className="text-[10px] text-amber-700">
                                PPh: {formatterIDR.format(doc.tdsAmount || 0)}
                              </div>
                            )}
                          </td>
                          <td className="px-3.5 py-2.5 align-top">
                            <div className="text-[10px] text-slate-600 truncate max-w-[170px]" title={doc.storageLocation}>
                              {doc.storageLocation}
                            </div>
                            <div className="flex flex-wrap gap-1 mt-1">
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                                  doc.documentAvailability === 'Original on file'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : doc.documentAvailability === 'Copy on file'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {doc.documentAvailability}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                                  doc.verificationStatus === 'Done'
                                    ? 'bg-emerald-600 text-white'
                                    : doc.verificationStatus === 'Blocked'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-200 text-slate-700'
                                }`}
                              >
                                {doc.verificationStatus}
                              </span>
                            </div>
                          </td>
                          <td className="px-3.5 py-2.5 align-top text-right whitespace-nowrap space-x-1">
                            {doc.verificationStatus !== 'Done' && (
                              <button
                                type="button"
                                onClick={() => handleQuickVerifyDoc(doc)}
                                title="Tandai Terverifikasi (Done)"
                                className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleEditSourceDoc(doc)}
                              title="Edit Dokumen"
                              className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateSourceDocuments(sourceDocuments.filter((d) => d.id !== doc.id))
                              }
                              title="Hapus Dokumen"
                              className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 3: AUDIT PREPARATION (10 SECTIONS CHECKLIST)                  */}
      {/* ===================================================================== */}
      {activeSubTab === 'audit-prep' && (
        <div className="space-y-5">
          {/* READINESS BAR + TEMPLATE LOADER */}
          <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="space-y-1">
                <h3 className="text-sm font-black text-slate-800 uppercase tracking-wider flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-indigo-600" />
                  <span>Kesiapan Berkas Audit Pribadi (10 Seksi Standar)</span>
                </h3>
                <p className="text-xs text-slate-500">
                  Susun berkas secara bertahap sepanjang tahun. Dokumen permanen &amp; pajak harus berupa dokumen asli yang berlaku — bukan sekadar tangkapan layar.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <input
                  type="number"
                  min={2020}
                  max={2099}
                  value={auditFiscalYear}
                  onChange={(e) => setAuditFiscalYear(e.target.value)}
                  className="w-20 bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-mono font-bold text-slate-800"
                />
                <button
                  type="button"
                  onClick={handleLoadStandardAuditTemplate}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black cursor-pointer"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Muat Template 10 Seksi (FY {auditFiscalYear})</span>
                </button>
                <button
                  type="button"
                  onClick={handleExportAuditCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-xs font-bold cursor-pointer"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Ekspor CSV (19 Kolom)</span>
                </button>
              </div>
            </div>

            {/* PROGRESS METER + KPI */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs font-bold">
                <span className="text-slate-600">
                  Kelengkapan Berkas: {auditSummary.done} / {auditSummary.total} item selesai
                </span>
                <span className="font-mono text-indigo-700 font-black">{auditSummary.readinessPct}%</span>
              </div>
              <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all duration-300"
                  style={{ width: `${auditSummary.readinessPct}%` }}
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-1 text-[11px]">
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 font-bold">
                  Done: {auditSummary.done}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-800 font-bold">
                  In Progress: {auditSummary.inProgress}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 font-bold">
                  Query Terbuka: {auditSummary.openQueries}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-800 font-bold">
                  Penyesuaian Tertunda: {auditSummary.pendingAdjustments}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-mono font-bold">
                  Rata-rata Pending: {auditSummary.avgDaysPending} hari
                </span>
              </div>
            </div>

            {/* SECTION QUICK-FILTER CHIPS */}
            {auditSummary.bySection.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setAuditSectionFilter('ALL')}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                    auditSectionFilter === 'ALL'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  Semua Seksi ({auditSummary.total})
                </button>
                {auditSummary.bySection.map((sec) => (
                  <button
                    key={sec.section}
                    type="button"
                    onClick={() => setAuditSectionFilter(sec.section)}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                      auditSectionFilter === sec.section
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    {sec.section} ({sec.done}/{sec.total})
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            {/* ADD / EDIT AUDIT ITEM FORM */}
            <form
              onSubmit={handleSaveAuditItem}
              className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <h4 className="text-xs font-black text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                  <FileText className="h-4 w-4 text-indigo-600" />
                  <span>{editingAuditId ? 'Edit Item Berkas Audit' : 'Tambah Item Berkas Audit'}</span>
                </h4>
                {editingAuditId && (
                  <button
                    type="button"
                    onClick={resetAuditForm}
                    className="text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                  Nama Item Audit *
                </label>
                <input
                  type="text"
                  required
                  value={auditTitle}
                  onChange={(e) => setAuditTitle(e.target.value)}
                  placeholder="Mis. Rekonsiliasi Rekening Bank BCA"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-bold text-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Seksi Audit (10 Seksi) *
                  </label>
                  <select
                    value={auditSection}
                    onChange={(e) => setAuditSection(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
                  >
                    {Array.from(new Set([...auditSectionOptions, auditSection])).map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Periode Cakupan
                  </label>
                  <input
                    type="text"
                    value={auditPeriodCovered}
                    onChange={(e) => setAuditPeriodCovered(e.target.value)}
                    placeholder={`FY ${auditFiscalYear}`}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                  Dokumen yang Dibutuhkan
                </label>
                <textarea
                  rows={2}
                  value={auditDocReq}
                  onChange={(e) => setAuditDocReq(e.target.value)}
                  placeholder="Rincian bukti asli yang harus disiapkan..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                  Referensi / Lokasi File (atau Index Key Dokumen)
                </label>
                <input
                  type="text"
                  value={auditRefLoc}
                  onChange={(e) => setAuditRefLoc(e.target.value)}
                  list="audit-doc-index-suggestions"
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
                />
                <datalist id="audit-doc-index-suggestions">
                  {sourceDocuments.map((d) => (
                    <option key={d.id} value={`${d.documentReference} · ${d.indexKey} (${d.storageLocation})`} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Tanggal Diminta *
                  </label>
                  <input
                    type="date"
                    required
                    value={auditRequestedDate}
                    onChange={(e) => setAuditRequestedDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-800"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Tanggal Diterima
                  </label>
                  <input
                    type="date"
                    value={auditReceivedDate}
                    onChange={(e) => setAuditReceivedDate(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">Query Raised</label>
                  <select
                    value={auditQueryRaised}
                    onChange={(e) => setAuditQueryRaised(e.target.value as 'Yes' | 'No')}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
                  >
                    <option value="No">No</option>
                    <option value="Yes">Yes</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">
                    Adjustment Required
                  </label>
                  <select
                    value={auditAdjRequired}
                    onChange={(e) => {
                      const val = e.target.value as 'Yes' | 'No';
                      setAuditAdjRequired(val);
                      if (val === 'No') setAuditAdjusted('Not Required');
                      else if (auditAdjusted === 'Not Required') setAuditAdjusted('No');
                    }}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
                  >
                    <option value="No">No</option>
                    <option value="Yes">Yes</option>
                  </select>
                </div>
              </div>

              {auditQueryRaised === 'Yes' && (
                <div className="grid grid-cols-1 gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200">
                  <input
                    type="text"
                    value={auditQueryDetail}
                    onChange={(e) => setAuditQueryDetail(e.target.value)}
                    placeholder="Pertanyaan / temuan auditor..."
                    className="w-full bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="text"
                    value={auditAuditorNote}
                    onChange={(e) => setAuditAuditorNote(e.target.value)}
                    placeholder="Jawaban / klarifikasi & penyelesaian (wajib sebelum Done)..."
                    className="w-full bg-white border border-amber-300 rounded-lg px-2.5 py-1.5 text-xs"
                  />
                </div>
              )}

              {auditAdjRequired === 'Yes' && (
                <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-rose-50 border border-rose-200">
                  <input
                    type="text"
                    value={auditAdjRef}
                    onChange={(e) => setAuditAdjRef(e.target.value)}
                    placeholder="Ref Jurnal Penyesuaian"
                    className="w-full bg-white border border-rose-300 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                  />
                  <select
                    value={auditAdjusted}
                    onChange={(e) => setAuditAdjusted(e.target.value as 'Yes' | 'No' | 'Not Required')}
                    className="w-full bg-white border border-rose-300 rounded-lg px-2 py-1.5 text-xs font-bold"
                  >
                    <option value="No">Adjusted: No</option>
                    <option value="Yes">Adjusted: Yes</option>
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">Status</label>
                  <select
                    value={auditStatus}
                    onChange={(e) => setAuditStatus(e.target.value as AuditWorkflowStatus)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
                  >
                    <option value="Not started">Not started</option>
                    <option value="In progress">In progress</option>
                    <option value="Blocked">Blocked</option>
                    <option value="Done">Done</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-extrabold text-slate-500 uppercase block">Reviewer</label>
                  <input
                    type="text"
                    value={auditReviewedBy}
                    onChange={(e) => setAuditReviewedBy(e.target.value)}
                    placeholder="Opsional"
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Plus className="h-4 w-4" />
                <span>{editingAuditId ? 'Simpan Perubahan Item' : 'Tambahkan ke Berkas Audit'}</span>
              </button>
            </form>

            {/* AUDIT PREPARATION CHECKLIST TABLE */}
            <div className="xl:col-span-2 bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden flex flex-col">
              <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
                <span className="text-xs font-black text-slate-800 uppercase tracking-wider">
                  Daftar Kertas Kerja ({filteredAuditItems.length})
                </span>
                <select
                  value={auditStatusFilter}
                  onChange={(e) => setAuditStatusFilter(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="Not started">Not started</option>
                  <option value="In progress">In progress</option>
                  <option value="Blocked">Blocked</option>
                  <option value="Done">Done</option>
                </select>
              </div>

              <div className="overflow-x-auto flex-1">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-[10px] font-black uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3.5 py-2.5">Seksi &amp; Item Audit</th>
                      <th className="px-3.5 py-2.5">Periode &amp; Lokasi</th>
                      <th className="px-3.5 py-2.5 text-center">Pending</th>
                      <th className="px-3.5 py-2.5 text-center">Query / Adj</th>
                      <th className="px-3.5 py-2.5 text-center">Status</th>
                      <th className="px-3.5 py-2.5 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredAuditItems.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                          Belum ada item berkas audit. Klik &ldquo;Muat Template 10 Seksi&rdquo; di atas untuk memulai cepat.
                        </td>
                      </tr>
                    ) : (
                      filteredAuditItems.map((item) => {
                        const days = computeAuditDaysPending(
                          item.requestedDate,
                          item.receivedDate,
                          todayStr
                        );
                        return (
                          <tr key={item.id} className="hover:bg-slate-50">
                            <td className="px-3.5 py-2.5 align-top">
                              <span className="inline-block px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 text-[9px] font-black uppercase mb-0.5">
                                {item.section}
                              </span>
                              <div className="font-bold text-slate-800">{item.auditItem}</div>
                              {item.documentRequired && (
                                <div className="text-[10px] text-slate-500 line-clamp-2 mt-0.5">
                                  {item.documentRequired}
                                </div>
                              )}
                            </td>
                            <td className="px-3.5 py-2.5 align-top">
                              <div className="font-mono font-bold text-slate-700">{item.periodCovered}</div>
                              <div className="text-[10px] text-slate-500 font-mono truncate max-w-[160px]" title={item.referenceLocation}>
                                {item.referenceLocation || '—'}
                              </div>
                              <div className="text-[10px] text-slate-400">
                                Diterima: {item.receivedDate || 'Belum'}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 align-top text-center font-mono font-bold">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] ${
                                  item.status === 'Done'
                                    ? 'bg-slate-100 text-slate-600'
                                    : days > 14
                                    ? 'bg-rose-100 text-rose-700'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {days} hr
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 align-top text-center space-y-1">
                              <div
                                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                                  item.queryRaised === 'Yes'
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                Query: {item.queryRaised}
                              </div>
                              <div
                                className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold ${
                                  item.adjustmentRequired === 'Yes' && item.adjusted !== 'Yes'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-slate-100 text-slate-500'
                                }`}
                              >
                                Adj: {item.adjusted}
                              </div>
                            </td>
                            <td className="px-3.5 py-2.5 align-top text-center">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                  item.status === 'Done'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : item.status === 'Blocked'
                                    ? 'bg-rose-100 text-rose-800'
                                    : item.status === 'In progress'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-slate-100 text-slate-600'
                                }`}
                              >
                                {item.status}
                              </span>
                            </td>
                            <td className="px-3.5 py-2.5 align-top text-right whitespace-nowrap space-x-1">
                              {item.status !== 'Done' && (
                                <button
                                  type="button"
                                  onClick={() => handleQuickReceiveAndDoneAudit(item)}
                                  title="Tandai Diterima Hari Ini & Done"
                                  className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleEditAuditItem(item)}
                                title="Edit Item Audit"
                                className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                              >
                                <Edit2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateAuditPreparationItems(
                                    auditPreparationItems.filter((i) => i.id !== item.id)
                                  )
                                }
                                title="Hapus Item Audit"
                                className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* ===================================================================== */}
      {/* SUB-TAB 2: DAY BOOK (DAILY CASH, BANK & DIGITAL BOOK)                 */}
      {/* ===================================================================== */}
      {activeSubTab === 'day-book' && (
        <DayBookRegisterPanel
          selectedPeriodKey={liveSnapshot.periodKey}
          transactions={transactions}
          accounts={accounts}
          sourceDocuments={sourceDocuments}
          dayBookEntries={dayBookEntries}
          onUpdateDayBookEntries={(next) => onUpdateDayBookEntries?.(next)}
          currentUserName={currentUserName}
          dayBookModes={referenceCatalog?.dayBookModes || DEFAULT_DAY_BOOK_MODES}
          isPeriodLocked={isSelectedPeriodLocked}
        />
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 3: PETTY CASH REGISTER (IMPREST & PHYSICAL COUNT)             */}
      {/* ===================================================================== */}
      {activeSubTab === 'petty-cash' && (
        <PettyCashRegisterPanel
          selectedPeriodKey={liveSnapshot.periodKey}
          pettyCashEntries={pettyCashEntries}
          onUpdatePettyCashEntries={(next) => onUpdatePettyCashEntries?.(next)}
          supportingDocOptions={
            referenceCatalog?.pettyCashSupportingDocs || DEFAULT_PETTY_CASH_SUPPORTING_DOCS
          }
          currentUserName={currentUserName}
          isPeriodLocked={isSelectedPeriodLocked}
          glPettyCashBalance={glPettyCashBalance}
          postedRefSet={postedSubLedgerRefs}
          onPostToJournal={onPostAuditJournalTransaction ? handlePostPettyCashToGl : undefined}
        />
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 4: PARTY LEDGER RECONCILIATION (BANK, CARDS & CREDITORS)      */}
      {/* ===================================================================== */}
      {activeSubTab === 'party-recon' && (
        <PartyLedgerReconPanel
          selectedPeriodKey={liveSnapshot.periodKey}
          accounts={accounts}
          debts={debts}
          partyReconciliations={partyReconciliations}
          onUpdatePartyReconciliations={(next) => onUpdatePartyReconciliations?.(next)}
          partyTypes={referenceCatalog?.partyTypes || DEFAULT_PARTY_TYPES}
          currentUserName={currentUserName}
          isPeriodLocked={isSelectedPeriodLocked}
          postedRefSet={postedSubLedgerRefs}
          onPostAdjustmentToJournal={onPostAuditJournalTransaction ? handlePostPartyAdjToGl : undefined}
        />
      )}

      {/* ===================================================================== */}
      {/* SUB-TAB 5: TDS BOOKING & PAYMENT (BUKTI POTONG PAJAK / PPh)           */}
      {/* ===================================================================== */}
      {activeSubTab === 'tds' && (
        <TdsRegisterPanel
          selectedPeriodKey={liveSnapshot.periodKey}
          transactions={transactions}
          tdsBookingPayments={tdsBookingPayments}
          onUpdateTdsBookingPayments={(next) => onUpdateTdsBookingPayments?.(next)}
          tdsPaymentNatures={referenceCatalog?.tdsPaymentNatures || DEFAULT_TDS_PAYMENT_NATURES}
          currentUserName={currentUserName}
          isPeriodLocked={isSelectedPeriodLocked}
          glTdsPayableBalance={glTdsPayableBalance}
          postedRefSet={postedSubLedgerRefs}
          onPostTdsToJournal={onPostAuditJournalTransaction ? handlePostTdsToGl : undefined}
        />
      )}
    </div>
  );
};
