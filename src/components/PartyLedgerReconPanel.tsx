import React, { useMemo, useState } from 'react';
import {
  Account,
  AuditWorkflowStatus,
  Debt,
  PartyConfirmationStatus,
  PartyLedgerReconciliationRecord,
  PartyReconciliationFrequency,
  YesNoFlag,
} from '../types';
import {
  buildNextPartyReconNumber,
  buildPartyReconCSV,
  computePartyDifference,
  computePartyReconSummary,
  evaluatePartyReconCompliance,
  suggestPartyLedgerItems,
} from '../utils/partyAndPettyCash';
import { downloadTextFile, getPeriodBounds } from '../utils/monthlyClosingAudit';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Edit2,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';

interface PartyLedgerReconPanelProps {
  selectedPeriodKey: string;
  accounts: Account[];
  debts: Debt[];
  partyReconciliations: PartyLedgerReconciliationRecord[];
  onUpdatePartyReconciliations: (next: PartyLedgerReconciliationRecord[]) => void;
  partyTypes: string[];
  currentUserName?: string;
  isPeriodLocked?: boolean;
  postedRefSet?: Set<string>;
  onPostAdjustmentToJournal?: (rec: PartyLedgerReconciliationRecord) => void;
}

export const PartyLedgerReconPanel: React.FC<PartyLedgerReconPanelProps> = ({
  selectedPeriodKey,
  accounts,
  debts,
  partyReconciliations,
  onUpdatePartyReconciliations,
  partyTypes,
  currentUserName = 'Pengguna',
  isPeriodLocked = false,
  postedRefSet,
  onPostAdjustmentToJournal,
}) => {
  const { periodStart: defaultStart, periodEnd: defaultEnd } = useMemo(
    () => getPeriodBounds(selectedPeriodKey),
    [selectedPeriodKey]
  );

  const [scopeFilter, setScopeFilter] = useState<'period' | 'all'>('period');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAdvancedRecon, setShowAdvancedRecon] = useState<boolean>(false);

  // Form states (27 canonical fields)
  const [periodStart, setPeriodStart] = useState<string>(defaultStart);
  const [periodEnd, setPeriodEnd] = useState<string>(defaultEnd);
  const [partyType, setPartyType] = useState<string>(partyTypes[0] || 'Bank');
  const [partyName, setPartyName] = useState<string>('');
  const [partyPanVat, setPartyPanVat] = useState<string>('');
  const [ledgerBalance, setLedgerBalance] = useState<string>('0');
  const [statementBalance, setStatementBalance] = useState<string>('0');
  const [missingInvoices, setMissingInvoices] = useState<string>('');
  const [missingReceiptsPayments, setMissingReceiptsPayments] = useState<string>('');
  const [duplicateEntries, setDuplicateEntries] = useState<string>('');
  const [creditDebitNotes, setCreditDebitNotes] = useState<string>('');
  const [unadjustedAdvances, setUnadjustedAdvances] = useState<string>('');
  const [confirmationSent, setConfirmationSent] = useState<YesNoFlag>('No');
  const [confirmationDate, setConfirmationDate] = useState<string>('');
  const [confirmationStatus, setConfirmationStatus] = useState<PartyConfirmationStatus>('Not Sent');
  const [differenceReason, setDifferenceReason] = useState<string>('');
  const [adjustmentRequired, setAdjustmentRequired] = useState<YesNoFlag>('No');
  const [adjustmentEntry, setAdjustmentEntry] = useState<string>('');
  const [adjustmentDate, setAdjustmentDate] = useState<string>('');
  const [adjustedBy, setAdjustedBy] = useState<string>('');
  const [reconciliationFrequency, setReconciliationFrequency] =
    useState<PartyReconciliationFrequency>('Monthly');
  const [reviewedBy, setReviewedBy] = useState<string>(currentUserName);
  const [status, setStatus] = useState<AuditWorkflowStatus>('In progress');
  const [notes, setNotes] = useState<string>('');

  const scopedRecords = useMemo(() => {
    const list =
      scopeFilter === 'period'
        ? partyReconciliations.filter(
            (r) =>
              (r.periodStart || '').startsWith(selectedPeriodKey) ||
              (r.periodEnd || '').startsWith(selectedPeriodKey)
          )
        : partyReconciliations;
    return [...list].sort((a, b) =>
      (b.periodEnd || '').localeCompare(a.periodEnd || '') ||
      (b.reconciliationNumber || '').localeCompare(a.reconciliationNumber || '')
    );
  }, [partyReconciliations, scopeFilter, selectedPeriodKey]);

  const summary = useMemo(
    () =>
      computePartyReconSummary(
        partyReconciliations,
        scopeFilter === 'period' ? selectedPeriodKey : undefined
      ),
    [partyReconciliations, scopeFilter, selectedPeriodKey]
  );

  const liveDifference = useMemo(
    () => computePartyDifference(Number(ledgerBalance) || 0, Number(statementBalance) || 0),
    [ledgerBalance, statementBalance]
  );

  const formCompliance = useMemo(
    () =>
      evaluatePartyReconCompliance({
        ledgerBalance: Number(ledgerBalance) || 0,
        statementBalance: Number(statementBalance) || 0,
        confirmationSent,
        confirmationDate,
        confirmationStatus,
        differenceReason,
        adjustmentRequired,
        adjustmentEntry,
        adjustmentDate,
        status,
      }),
    [
      ledgerBalance,
      statementBalance,
      confirmationSent,
      confirmationDate,
      confirmationStatus,
      differenceReason,
      adjustmentRequired,
      adjustmentEntry,
      adjustmentDate,
      status,
    ]
  );

  const resetForm = () => {
    setEditingId(null);
    setPeriodStart(defaultStart);
    setPeriodEnd(defaultEnd);
    setPartyType(partyTypes[0] || 'Bank');
    setPartyName('');
    setPartyPanVat('');
    setLedgerBalance('0');
    setStatementBalance('0');
    setMissingInvoices('');
    setMissingReceiptsPayments('');
    setDuplicateEntries('');
    setCreditDebitNotes('');
    setUnadjustedAdvances('');
    setConfirmationSent('No');
    setConfirmationDate('');
    setConfirmationStatus('Not Sent');
    setDifferenceReason('');
    setAdjustmentRequired('No');
    setAdjustmentEntry('');
    setAdjustmentDate('');
    setAdjustedBy('');
    setReconciliationFrequency('Monthly');
    setReviewedBy(currentUserName);
    setStatus('In progress');
    setNotes('');
  };

  const handleAutoPopulate = () => {
    const suggestions = suggestPartyLedgerItems(
      selectedPeriodKey,
      debts,
      accounts,
      partyReconciliations,
      currentUserName
    );
    if (suggestions.length === 0) {
      showToast({
        type: 'info',
        title: 'Tidak Ada Pihak Baru',
        message: `Seluruh bank, kartu kredit, dan kreditur aktif untuk periode ${selectedPeriodKey} sudah terdaftar.`,
      });
      return;
    }
    onUpdatePartyReconciliations([...suggestions, ...partyReconciliations]);
    showToast({
      type: 'success',
      title: `${suggestions.length} Pihak Ditambahkan`,
      message: 'Saldo buku besar terisi otomatis. Perbarui Statement Balance sesuai rekening koran/tagihan aktual.',
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPeriodLocked && ((periodStart || defaultStart).startsWith(selectedPeriodKey) || (periodEnd || defaultEnd).startsWith(selectedPeriodKey))) {
      showToast({
        type: 'warning',
        title: `Periode ${selectedPeriodKey} Terkunci`,
        message: 'Rekonsiliasi pihak pada periode tutup buku yang sudah terkunci tidak dapat diubah.',
        duration: 5000,
      });
      return;
    }
    if (!partyName.trim()) {
      showToast({
        type: 'warning',
        title: 'Nama Pihak Wajib Diisi',
        message: 'Masukkan nama bank, kreditur, debitur, atau pemasok.',
      });
      return;
    }
    if (status === 'Done' && !formCompliance.canMarkDone) {
      showToast({
        type: 'warning',
        title: 'Belum Memenuhi Syarat Done',
        message: formCompliance.blockers[0] || 'Selesaikan sengketa/selisih sebelum menandai Done.',
        duration: 5000,
      });
      return;
    }

    const existing = editingId ? partyReconciliations.find((r) => r.id === editingId) : undefined;
    const ledBal = Number(ledgerBalance) || 0;
    const stmtBal = Number(statementBalance) || 0;
    const diff = computePartyDifference(ledBal, stmtBal);

    const record: PartyLedgerReconciliationRecord = {
      id: editingId || `plr-${selectedPeriodKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      reconciliationNumber:
        existing?.reconciliationNumber ||
        buildNextPartyReconNumber(selectedPeriodKey, partyReconciliations),
      periodStart: periodStart || defaultStart,
      periodEnd: periodEnd || defaultEnd,
      partyType: partyType || 'Bank',
      partyName: partyName.trim(),
      partyPanVat: partyPanVat.trim() || undefined,
      ledgerBalance: ledBal,
      statementBalance: stmtBal,
      difference: diff,
      missingInvoices: missingInvoices.trim() || undefined,
      missingReceiptsPayments: missingReceiptsPayments.trim() || undefined,
      duplicateEntries: duplicateEntries.trim() || undefined,
      creditDebitNotes: creditDebitNotes.trim() || undefined,
      unadjustedAdvances: unadjustedAdvances.trim() || undefined,
      confirmationSent,
      confirmationDate: confirmationDate || undefined,
      confirmationStatus,
      differenceReason: differenceReason.trim() || undefined,
      adjustmentRequired,
      adjustmentEntry: adjustmentEntry.trim() || undefined,
      adjustmentDate: adjustmentDate || undefined,
      adjustedBy: adjustedBy.trim() || undefined,
      reconciliationFrequency,
      reviewedBy: reviewedBy.trim() || undefined,
      status,
      notes: notes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    const next = editingId
      ? partyReconciliations.map((r) => (r.id === editingId ? record : r))
      : [record, ...partyReconciliations];

    onUpdatePartyReconciliations(next);
    showToast({
      type: 'success',
      title: editingId ? 'Rekonsiliasi Pihak Diperbarui' : 'Rekonsiliasi Pihak Tersimpan',
      message: `${record.reconciliationNumber} — ${record.partyName} disimpan ke PostgreSQL.`,
    });
    resetForm();
  };

  const handleEdit = (rec: PartyLedgerReconciliationRecord) => {
    setEditingId(rec.id);
    setPeriodStart(rec.periodStart || defaultStart);
    setPeriodEnd(rec.periodEnd || defaultEnd);
    setPartyType(rec.partyType || partyTypes[0] || 'Bank');
    setPartyName(rec.partyName || '');
    setPartyPanVat(rec.partyPanVat || '');
    setLedgerBalance(String(rec.ledgerBalance ?? 0));
    setStatementBalance(String(rec.statementBalance ?? 0));
    setMissingInvoices(rec.missingInvoices || '');
    setMissingReceiptsPayments(rec.missingReceiptsPayments || '');
    setDuplicateEntries(rec.duplicateEntries || '');
    setCreditDebitNotes(rec.creditDebitNotes || '');
    setUnadjustedAdvances(rec.unadjustedAdvances || '');
    setConfirmationSent(rec.confirmationSent || 'No');
    setConfirmationDate(rec.confirmationDate || '');
    setConfirmationStatus(rec.confirmationStatus || 'Not Sent');
    setDifferenceReason(rec.differenceReason || '');
    setAdjustmentRequired(rec.adjustmentRequired || 'No');
    setAdjustmentEntry(rec.adjustmentEntry || '');
    setAdjustmentDate(rec.adjustmentDate || '');
    setAdjustedBy(rec.adjustedBy || '');
    setReconciliationFrequency(rec.reconciliationFrequency || 'Monthly');
    setReviewedBy(rec.reviewedBy || currentUserName);
    setStatus(rec.status || 'In progress');
    setNotes(rec.notes || '');
    setShowAdvancedRecon(
      Boolean(
        rec.missingInvoices ||
          rec.missingReceiptsPayments ||
          rec.duplicateEntries ||
          rec.creditDebitNotes ||
          rec.unadjustedAdvances ||
          rec.adjustmentEntry
      )
    );
  };

  const handleQuickMarkDone = (rec: PartyLedgerReconciliationRecord) => {
    if (isPeriodLocked && (rec.periodStart?.startsWith(selectedPeriodKey) || rec.periodEnd?.startsWith(selectedPeriodKey))) {
      showToast({
        type: 'warning',
        title: `Periode ${selectedPeriodKey} Terkunci`,
        message: 'Status rekonsiliasi pada periode terkunci tidak dapat diubah.',
        duration: 5000,
      });
      return;
    }
    const check = evaluatePartyReconCompliance(rec);
    if (!check.canMarkDone) {
      showToast({
        type: 'warning',
        title: 'Tidak Dapat Menandai Done',
        message: check.blockers[0] || 'Lengkapi alasan selisih & penyesuaian terlebih dahulu.',
        duration: 5000,
      });
      return;
    }
    onUpdatePartyReconciliations(
      partyReconciliations.map((r) =>
        r.id === rec.id
          ? { ...r, status: 'Done', reviewedBy: r.reviewedBy || currentUserName, updatedAt: new Date().toISOString() }
          : r
      )
    );
    showToast({
      type: 'success',
      title: 'Rekonsiliasi Selesai (Done)',
      message: `${rec.reconciliationNumber} — ${rec.partyName} ditandai Done.`,
    });
  };

  const handleExportCsv = () => {
    const csv = buildPartyReconCSV(scopedRecords);
    downloadTextFile(
      `party-ledger-reconciliation-${scopeFilter === 'period' ? selectedPeriodKey : 'all'}.csv`,
      csv,
      'text/csv;charset=utf-8;'
    );
    showToast({
      type: 'success',
      title: 'CSV 27 Kolom Diunduh',
      message: `${scopedRecords.length} baris rekonsiliasi pihak diekspor.`,
    });
  };

  return (
    <div className="space-y-5">
      {isPeriodLocked && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-center gap-2 font-semibold">
          <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
          <span>Periode {selectedPeriodKey} berstatus Terkunci (Done). Perubahan rekonsiliasi pihak untuk bulan ini diblokir.</span>
        </div>
      )}
      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Total Pihak</div>
          <div className="text-xl font-black font-mono text-slate-900 mt-1">{summary.totalParties}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Selesai (Done)</div>
          <div className="text-xl font-black font-mono text-emerald-700 mt-1">
            {summary.doneCount}/{summary.totalParties}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Terkonfirmasi</div>
          <div className="text-xl font-black font-mono text-blue-700 mt-1">{summary.confirmedCount}</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Sengketa (Disputed)</div>
          <div
            className={`text-xl font-black font-mono mt-1 ${
              summary.disputedCount > 0 ? 'text-rose-600' : 'text-emerald-700'
            }`}
          >
            {summary.disputedCount}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Total Selisih Absolut</div>
          <div
            className={`text-lg font-black font-mono mt-1 ${
              summary.totalAbsDifference > 0 ? 'text-amber-600' : 'text-emerald-700'
            }`}
          >
            {formatterIDR.format(summary.totalAbsDifference)}
          </div>
        </div>
      </div>

      {/* ACTION BAR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-800">
            <Users className="h-4 w-4 text-violet-600" />
            Rekonsiliasi Buku Besar Pihak · {selectedPeriodKey}
          </span>
          <div className="inline-flex bg-slate-100 rounded-lg p-0.5 border border-slate-200">
            <button
              type="button"
              onClick={() => setScopeFilter('period')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                scopeFilter === 'period' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Periode {selectedPeriodKey}
            </button>
            <button
              type="button"
              onClick={() => setScopeFilter('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                scopeFilter === 'all' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
              }`}
            >
              Semua ({partyReconciliations.length})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleAutoPopulate}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold cursor-pointer shadow-2xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Auto-Isi Bank, Kartu &amp; Kreditur
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Ekspor CSV (27 Kolom)
          </button>
        </div>
      </div>

      {/* FORM INPUT / EDIT */}
      <form
        onSubmit={handleSave}
        className="bg-white rounded-2xl border border-slate-200 p-5 shadow-2xs space-y-4"
      >
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <Scale className="h-4 w-4 text-violet-600" />
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
              {editingId ? 'Edit Rekonsiliasi Pihak' : 'Tambah Rekonsiliasi Pihak Baru'}
            </h3>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              Batal Edit
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Jenis Pihak (Master)</label>
            <select
              value={partyType}
              onChange={(e) => setPartyType(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              {partyTypes.map((pt) => (
                <option key={pt} value={pt}>
                  {pt}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Nama Pihak / Bank / Kreditur *</label>
            <input
              type="text"
              value={partyName}
              onChange={(e) => setPartyName(e.target.value)}
              placeholder="Contoh: Bank BCA / KPR Mandiri / Klien A"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
              required
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">NPWP / PAN / VAT</label>
            <input
              type="text"
              value={partyPanVat}
              onChange={(e) => setPartyPanVat(e.target.value)}
              placeholder="Opsional"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Frekuensi Rekonsiliasi</label>
            <select
              value={reconciliationFrequency}
              onChange={(e) => setReconciliationFrequency(e.target.value as PartyReconciliationFrequency)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="Monthly">Monthly</option>
              <option value="Quarterly">Quarterly</option>
              <option value="Yearly">Yearly</option>
              <option value="On Demand">On Demand</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Periode Mulai</label>
            <input
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Periode Akhir</label>
            <input
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Saldo Buku Besar (Ledger Balance)</label>
            <input
              type="number"
              step="0.01"
              value={ledgerBalance}
              onChange={(e) => setLedgerBalance(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Saldo Rekening Koran / Statement</label>
            <input
              type="number"
              step="0.01"
              value={statementBalance}
              onChange={(e) => setStatementBalance(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Selisih (Ledger − Statement)</label>
            <div
              className={`w-full rounded-xl px-3 py-2 text-xs font-mono font-black border ${
                Math.abs(liveDifference) >= 0.01
                  ? 'bg-amber-50 border-amber-300 text-amber-800'
                  : 'bg-emerald-50 border-emerald-300 text-emerald-800'
              }`}
            >
              {formatterIDR.format(liveDifference)}
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Konfirmasi Dikirim?</label>
            <select
              value={confirmationSent}
              onChange={(e) => setConfirmationSent(e.target.value as YesNoFlag)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="No">No</option>
              <option value="Yes">Yes</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Tanggal Konfirmasi</label>
            <input
              type="date"
              value={confirmationDate}
              onChange={(e) => setConfirmationDate(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Status Konfirmasi</label>
            <select
              value={confirmationStatus}
              onChange={(e) => setConfirmationStatus(e.target.value as PartyConfirmationStatus)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="Not Sent">Not Sent</option>
              <option value="Pending">Pending</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Disputed">Disputed</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Alasan Selisih (Difference Reason)
            </label>
            <input
              type="text"
              value={differenceReason}
              onChange={(e) => setDifferenceReason(e.target.value)}
              placeholder="Wajib jika selisih ≠ 0 (mis. biaya admin bank belum dicatat / timing difference)"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Perlu Jurnal Penyesuaian?</label>
            <select
              value={adjustmentRequired}
              onChange={(e) => setAdjustmentRequired(e.target.value as YesNoFlag)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="No">No</option>
              <option value="Yes">Yes</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Status Alur Kerja</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AuditWorkflowStatus)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="Not started">Not started</option>
              <option value="In progress">In progress</option>
              <option value="Blocked">Blocked</option>
              <option value="Done">Done</option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </div>
        </div>

        {/* COLLAPSIBLE RECONCILING ITEMS & ADJUSTMENT FIELDS */}
        <div className="pt-1">
          <button
            type="button"
            onClick={() => setShowAdvancedRecon((v) => !v)}
            className="text-xs font-bold text-violet-700 hover:underline cursor-pointer"
          >
            {showAdvancedRecon
              ? '− Sembunyikan Rincian Item Rekonsiliasi & Jurnal Penyesuaian'
              : '+ Tampilkan Rincian Item Rekonsiliasi (Invoice Hilang, Duplikat, Nota Kredit, Jurnal Penyesuaian)'}
          </button>

          {showAdvancedRecon && (
            <div className="mt-3 p-4 rounded-xl bg-slate-50 border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Missing Invoices</label>
                <input
                  type="text"
                  value={missingInvoices}
                  onChange={(e) => setMissingInvoices(e.target.value)}
                  placeholder="No. invoice belum tercatat"
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Missing Receipts/Payments</label>
                <input
                  type="text"
                  value={missingReceiptsPayments}
                  onChange={(e) => setMissingReceiptsPayments(e.target.value)}
                  placeholder="Pembayaran/penerimaan dalam perjalanan"
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Duplicate Entries</label>
                <input
                  type="text"
                  value={duplicateEntries}
                  onChange={(e) => setDuplicateEntries(e.target.value)}
                  placeholder="Catatan ganda yang terdeteksi"
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Credit/Debit Notes</label>
                <input
                  type="text"
                  value={creditDebitNotes}
                  onChange={(e) => setCreditDebitNotes(e.target.value)}
                  placeholder="Retur / diskon / nota kredit"
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Unadjusted Advances</label>
                <input
                  type="text"
                  value={unadjustedAdvances}
                  onChange={(e) => setUnadjustedAdvances(e.target.value)}
                  placeholder="Uang muka belum dialokasikan"
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Reviewed By</label>
                <input
                  type="text"
                  value={reviewedBy}
                  onChange={(e) => setReviewedBy(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Adjustment Entry Ref</label>
                <input
                  type="text"
                  value={adjustmentEntry}
                  onChange={(e) => setAdjustmentEntry(e.target.value)}
                  placeholder="Mis. ADJ-2026-03-01"
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Adjustment Date</label>
                <input
                  type="date"
                  value={adjustmentDate}
                  onChange={(e) => setAdjustmentDate(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Adjusted By</label>
                <input
                  type="text"
                  value={adjustedBy}
                  onChange={(e) => setAdjustedBy(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="md:col-span-3">
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Catatan (Notes)</label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Catatan tambahan untuk arsip audit..."
                  className="w-full bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>
          )}
        </div>

        {/* LIVE COMPLIANCE FEEDBACK */}
        {formCompliance.blockers.length > 0 && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-black">Gerbang Done Belum Terpenuhi:</div>
              <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
                {formCompliance.blockers.map((b, i) => (
                  <li key={i}>{b}</li>
                ))}
              </ul>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black cursor-pointer shadow-sm"
          >
            <Plus className="h-3.5 w-3.5" />
            {editingId ? 'Simpan Perubahan' : 'Simpan Rekonsiliasi'}
          </button>
        </div>
      </form>

      {/* TABLE */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <th className="px-3.5 py-2.5">Nomor / Periode</th>
                <th className="px-3.5 py-2.5">Pihak &amp; Jenis</th>
                <th className="px-3.5 py-2.5 text-right">Buku Besar</th>
                <th className="px-3.5 py-2.5 text-right">Statement</th>
                <th className="px-3.5 py-2.5 text-right">Selisih</th>
                <th className="px-3.5 py-2.5 text-center">Konfirmasi</th>
                <th className="px-3.5 py-2.5 text-center">Status</th>
                <th className="px-3.5 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scopedRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Belum ada baris rekonsiliasi pihak. Klik{' '}
                    <strong>Auto-Isi Bank, Kartu &amp; Kreditur</strong> untuk memulai secara otomatis.
                  </td>
                </tr>
              ) : (
                scopedRecords.map((rec) => {
                  const diff = computePartyDifference(rec.ledgerBalance, rec.statementBalance);
                  const comp = evaluatePartyReconCompliance(rec);
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/80">
                      <td className="px-3.5 py-2.5 font-mono text-[11px]">
                        <div className="font-bold text-slate-800">{rec.reconciliationNumber}</div>
                        <div className="text-[10px] text-slate-400">
                          {rec.periodStart} s.d. {rec.periodEnd}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="font-bold text-slate-900">{rec.partyName}</div>
                        <div className="text-[10px] text-slate-500">
                          {rec.partyType}
                          {rec.partyPanVat ? ` · NPWP/ID: ${rec.partyPanVat}` : ''}
                        </div>
                        {rec.differenceReason && (
                          <div className="text-[10px] text-amber-700 mt-0.5">
                            Alasan: {rec.differenceReason}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-800">
                        {formatterIDR.format(rec.ledgerBalance)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-slate-800">
                        {formatterIDR.format(rec.statementBalance)}
                      </td>
                      <td
                        className={`px-3.5 py-2.5 text-right font-mono font-bold tabular-nums ${
                          Math.abs(diff) >= 0.01 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatterIDR.format(diff)}
                      </td>
                      <td className="px-3.5 py-2.5 text-center">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-black ${
                            rec.confirmationStatus === 'Confirmed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : rec.confirmationStatus === 'Disputed'
                              ? 'bg-rose-100 text-rose-800'
                              : rec.confirmationStatus === 'Pending'
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {rec.confirmationStatus}
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                            rec.status === 'Done'
                              ? 'bg-emerald-100 text-emerald-800'
                              : rec.status === 'Blocked'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-blue-100 text-blue-800'
                          }`}
                        >
                          {rec.status === 'Done' && <CheckCircle2 className="h-2.5 w-2.5" />}
                          {rec.status}
                        </span>
                        {!comp.canMarkDone && rec.status !== 'Done' && (
                          <div className="text-[9px] text-rose-600 mt-0.5" title={comp.blockers.join(' | ')}>
                            {comp.blockers.length} blocker
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                        {onPostAdjustmentToJournal && Math.abs(diff) >= 0.01 && rec.adjustmentRequired === 'Yes' && (
                          <button
                            type="button"
                            disabled={Boolean(postedRefSet?.has(rec.reconciliationNumber)) || isPeriodLocked}
                            onClick={() => onPostAdjustmentToJournal(rec)}
                            title={
                              postedRefSet?.has(rec.reconciliationNumber)
                                ? 'Jurnal penyesuaian sudah diposting ke GL'
                                : 'Posting jurnal penyesuaian selisih ini ke Buku Besar'
                            }
                            className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                              postedRefSet?.has(rec.reconciliationNumber)
                                ? 'bg-emerald-100 text-emerald-800 opacity-75 cursor-default'
                                : 'bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-40'
                            }`}
                          >
                            {postedRefSet?.has(rec.reconciliationNumber) ? 'GL ✓' : 'Posting ADJ'}
                          </button>
                        )}
                        {rec.status !== 'Done' && (
                          <button
                            type="button"
                            onClick={() => handleQuickMarkDone(rec)}
                            title="Tandai Selesai (Done)"
                            className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEdit(rec)}
                          title="Edit"
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isPeriodLocked && (rec.periodStart?.startsWith(selectedPeriodKey) || rec.periodEnd?.startsWith(selectedPeriodKey))) {
                              showToast({
                                type: 'warning',
                                title: `Periode ${selectedPeriodKey} Terkunci`,
                                message: 'Rekonsiliasi pada periode terkunci tidak dapat dihapus.',
                              });
                              return;
                            }
                            onUpdatePartyReconciliations(
                              partyReconciliations.filter((r) => r.id !== rec.id)
                            );
                          }}
                          title="Hapus"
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

      {/* DISCLAIMER */}
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-500 flex items-start gap-2">
        <ShieldCheck className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
        <p>
          Register Rekonsiliasi Pihak (27 kolom standar) membantu memverifikasi kecocokan saldo buku besar dengan
          rekening koran/tagihan kreditur secara internal. Dokumen ini bukan merupakan surat konfirmasi eksternal
          independen (SA 505) atau opini audit resmi.
        </p>
      </div>
    </div>
  );
};
