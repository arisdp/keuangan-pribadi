import React, { useMemo, useState } from 'react';
import {
  PettyCashEntryRecord,
  PettyCashEntryType,
  PettyCashVarianceStatus,
  YesNoFlag,
} from '../types';
import {
  buildNextPettyCashNumber,
  buildPettyCashCSV,
  computePettyCashSummary,
  evaluatePettyCashCompliance,
  evaluatePettyCashCount,
  recomputePettyCashRunningBalances,
} from '../utils/partyAndPettyCash';
import { downloadTextFile } from '../utils/monthlyClosingAudit';
import { toLocalYYYYMMDD } from '../utils/accountingEngine';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import {
  AlertTriangle,
  Banknote,
  Check,
  CheckCircle2,
  Coins,
  Edit2,
  FileSpreadsheet,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

interface PettyCashRegisterPanelProps {
  selectedPeriodKey: string;
  pettyCashEntries: PettyCashEntryRecord[];
  onUpdatePettyCashEntries: (next: PettyCashEntryRecord[]) => void;
  supportingDocOptions: string[];
  currentUserName?: string;
  isPeriodLocked?: boolean;
  glPettyCashBalance?: number;
  postedRefSet?: Set<string>;
  onPostToJournal?: (entry: PettyCashEntryRecord) => void;
}

export const PettyCashRegisterPanel: React.FC<PettyCashRegisterPanelProps> = ({
  selectedPeriodKey,
  pettyCashEntries,
  onUpdatePettyCashEntries,
  supportingDocOptions,
  currentUserName = 'Pengguna',
  isPeriodLocked = false,
  glPettyCashBalance = 0,
  postedRefSet,
  onPostToJournal,
}) => {
  const todayStr = toLocalYYYYMMDD();
  const defaultEntryDate = todayStr.startsWith(selectedPeriodKey)
    ? todayStr
    : `${selectedPeriodKey}-01`;

  const [scopeFilter, setScopeFilter] = useState<'period' | 'all'>('period');
  const [defaultImprestLimit, setDefaultImprestLimit] = useState<string>(() => {
    const latest = pettyCashEntries[pettyCashEntries.length - 1];
    return String(latest?.cashLimit || 2000000);
  });
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form states (24 canonical fields)
  const [entryDate, setEntryDate] = useState<string>(defaultEntryDate);
  const [entryType, setEntryType] = useState<PettyCashEntryType>('Payment');
  const [payee, setPayee] = useState<string>('');
  const [purpose, setPurpose] = useState<string>('');
  const [amount, setAmount] = useState<string>('');
  const [custodian, setCustodian] = useState<string>(currentUserName);
  const [supportingDocument, setSupportingDocument] = useState<string>(
    supportingDocOptions[0] || 'Receipt Note'
  );
  const [documentReference, setDocumentReference] = useState<string>('');
  const [voucherNumber, setVoucherNumber] = useState<string>('');
  const [approvedBy, setApprovedBy] = useState<string>('');
  const [physicalCountDate, setPhysicalCountDate] = useState<string>('');
  // Empty string => null (Not counted). NEVER invent 0!
  const [physicalCountStr, setPhysicalCountStr] = useState<string>('');
  const [investigationNotes, setInvestigationNotes] = useState<string>('');
  const [ledgerAccount, setLedgerAccount] = useState<string>('1001 - Kas Kecil');
  const [entryVerified, setEntryVerified] = useState<YesNoFlag>('No');
  const [notes, setNotes] = useState<string>('');

  const normalizedEntries = useMemo(
    () => recomputePettyCashRunningBalances(pettyCashEntries, 0),
    [pettyCashEntries]
  );

  const scopedEntries = useMemo(() => {
    if (scopeFilter === 'all') return normalizedEntries;
    return normalizedEntries.filter((e) => (e.entryDate || '').startsWith(selectedPeriodKey));
  }, [normalizedEntries, scopeFilter, selectedPeriodKey]);

  const summary = useMemo(
    () =>
      computePettyCashSummary(
        pettyCashEntries,
        scopeFilter === 'period' ? selectedPeriodKey : undefined,
        0
      ),
    [pettyCashEntries, scopeFilter, selectedPeriodKey]
  );

  const parsedPhysicalCount: number | null = useMemo(() => {
    const trimmed = physicalCountStr.trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    return Number.isFinite(n) ? n : null;
  }, [physicalCountStr]);

  // Preview next running balance & variance before saving
  const previewRecord = useMemo<PettyCashEntryRecord>(() => {
    const cleanAmt = Math.max(0, Number(amount) || 0);
    const cashOut = entryType === 'Payment' ? cleanAmt : 0;
    const cashIn = entryType === 'Replenishment' || entryType === 'Receipt' ? cleanAmt : 0;
    const cashLimit = Math.max(0, Number(defaultImprestLimit) || 0);
    const baseBalance = editingId
      ? (normalizedEntries.find((e) => e.id === editingId)?.runningCashBalance ?? summary.closingBalance) -
        (normalizedEntries.find((e) => e.id === editingId)?.cashIn ?? 0) +
        (normalizedEntries.find((e) => e.id === editingId)?.cashOut ?? 0)
      : summary.closingBalance;
    const estRunning = Math.round((baseBalance + cashIn - cashOut) * 100) / 100;
    const countEval = evaluatePettyCashCount(estRunning, parsedPhysicalCount);

    return {
      id: editingId || 'preview',
      entryNumber: 'PREVIEW',
      entryDate,
      entryType,
      payee,
      purpose,
      cashOut,
      cashIn,
      runningCashBalance: estRunning,
      cashLimit,
      withinLimit: cashLimit > 0 ? (estRunning <= cashLimit ? 'Yes' : 'No') : 'Yes',
      custodian,
      supportingDocument: entryType === 'Payment' ? supportingDocument : undefined,
      documentReference: documentReference.trim() || undefined,
      voucherNumber: voucherNumber.trim() || undefined,
      approvedBy: approvedBy.trim() || undefined,
      physicalCountDate: physicalCountDate || (parsedPhysicalCount !== null ? entryDate : undefined),
      physicalCount: countEval.physicalCount,
      countVariance: countEval.countVariance,
      varianceStatus: countEval.varianceStatus,
      investigationNotes: investigationNotes.trim() || undefined,
      ledgerAccount,
      entryVerified,
      notes: notes.trim() || undefined,
    };
  }, [
    amount,
    entryType,
    defaultImprestLimit,
    editingId,
    normalizedEntries,
    summary.closingBalance,
    parsedPhysicalCount,
    entryDate,
    payee,
    purpose,
    custodian,
    supportingDocument,
    documentReference,
    voucherNumber,
    approvedBy,
    physicalCountDate,
    investigationNotes,
    ledgerAccount,
    entryVerified,
    notes,
  ]);

  const previewCompliance = useMemo(
    () => evaluatePettyCashCompliance(previewRecord),
    [previewRecord]
  );

  const resetForm = () => {
    setEditingId(null);
    setEntryDate(defaultEntryDate);
    setEntryType('Payment');
    setPayee('');
    setPurpose('');
    setAmount('');
    setCustodian(currentUserName);
    setSupportingDocument(supportingDocOptions[0] || 'Receipt Note');
    setDocumentReference('');
    setVoucherNumber('');
    setApprovedBy('');
    setPhysicalCountDate('');
    setPhysicalCountStr('');
    setInvestigationNotes('');
    setLedgerAccount('1001 - Kas Kecil');
    setEntryVerified('No');
    setNotes('');
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPeriodLocked && (entryDate || defaultEntryDate).startsWith(selectedPeriodKey)) {
      showToast({
        type: 'warning',
        title: `Periode ${selectedPeriodKey} Terkunci`,
        message: 'Entri Kas Kecil tidak dapat ditambah/diubah pada periode tutup buku yang sudah terkunci.',
        duration: 5000,
      });
      return;
    }
    if (!purpose.trim()) {
      showToast({
        type: 'warning',
        title: 'Keperluan (Purpose) Wajib Diisi',
        message: 'Isi deskripsi transaksi kas kecil atau berita acara hitung fisik.',
      });
      return;
    }

    const existing = editingId ? pettyCashEntries.find((r) => r.id === editingId) : undefined;
    const cleanAmt = Math.max(0, Number(amount) || 0);
    const cashOut = entryType === 'Payment' ? cleanAmt : 0;
    const cashIn = entryType === 'Replenishment' || entryType === 'Receipt' ? cleanAmt : 0;
    const cashLimit = Math.max(0, Number(defaultImprestLimit) || 0);

    const draft: PettyCashEntryRecord = {
      id: editingId || `pc-${selectedPeriodKey}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      entryNumber:
        existing?.entryNumber || buildNextPettyCashNumber(selectedPeriodKey, pettyCashEntries),
      entryDate: entryDate || defaultEntryDate,
      entryType,
      payee: payee.trim() || (entryType === 'Count' ? custodian.trim() || currentUserName : '-'),
      purpose: purpose.trim(),
      cashOut,
      cashIn,
      runningCashBalance: 0,
      cashLimit,
      withinLimit: 'Yes',
      custodian: custodian.trim() || currentUserName,
      supportingDocument: supportingDocument.trim() || undefined,
      documentReference: documentReference.trim() || undefined,
      voucherNumber: voucherNumber.trim() || undefined,
      approvedBy: approvedBy.trim() || undefined,
      physicalCountDate:
        physicalCountDate || (parsedPhysicalCount !== null ? entryDate || defaultEntryDate : undefined),
      physicalCount: parsedPhysicalCount,
      countVariance: null,
      varianceStatus: 'Not counted',
      investigationNotes: investigationNotes.trim() || undefined,
      ledgerAccount: ledgerAccount.trim() || '1001 - Kas Kecil',
      entryVerified,
      notes: notes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    const rawNext = editingId
      ? pettyCashEntries.map((r) => (r.id === editingId ? draft : r))
      : [...pettyCashEntries, draft];

    const recomputed = recomputePettyCashRunningBalances(rawNext, 0);
    const savedRow = recomputed.find((r) => r.id === draft.id);

    if (savedRow && savedRow.entryVerified === 'Yes') {
      const check = evaluatePettyCashCompliance(savedRow);
      if (!check.canVerify) {
        showToast({
          type: 'warning',
          title: 'Verifikasi Ditolak — Lengkapi Syarat',
          message: check.blockers[0] || 'Entri belum memenuhi syarat verifikasi kas kecil.',
          duration: 5000,
        });
        return;
      }
    }

    onUpdatePettyCashEntries(recomputed);
    showToast({
      type: 'success',
      title: editingId ? 'Entri Kas Kecil Diperbarui' : 'Entri Kas Kecil Disimpan',
      message: `${draft.entryNumber} berhasil disimpan & saldo berjalan dihitung ulang.`,
    });
    resetForm();
  };

  const handleEdit = (entry: PettyCashEntryRecord) => {
    setEditingId(entry.id);
    setEntryDate(entry.entryDate || defaultEntryDate);
    setEntryType(entry.entryType || 'Payment');
    setPayee(entry.payee || '');
    setPurpose(entry.purpose || '');
    setAmount(String(entry.entryType === 'Payment' ? entry.cashOut : entry.cashIn || 0));
    setDefaultImprestLimit(String(entry.cashLimit || 2000000));
    setCustodian(entry.custodian || currentUserName);
    setSupportingDocument(entry.supportingDocument || supportingDocOptions[0] || 'Receipt Note');
    setDocumentReference(entry.documentReference || '');
    setVoucherNumber(entry.voucherNumber || '');
    setApprovedBy(entry.approvedBy || '');
    setPhysicalCountDate(entry.physicalCountDate || '');
    // Preserve null as empty string so we never invent 0
    setPhysicalCountStr(
      entry.physicalCount === null || entry.physicalCount === undefined
        ? ''
        : String(entry.physicalCount)
    );
    setInvestigationNotes(entry.investigationNotes || '');
    setLedgerAccount(entry.ledgerAccount || '1001 - Kas Kecil');
    setEntryVerified(entry.entryVerified || 'No');
    setNotes(entry.notes || '');
  };

  const handleQuickVerify = (entry: PettyCashEntryRecord) => {
    if (isPeriodLocked && entry.entryDate?.startsWith(selectedPeriodKey)) {
      showToast({
        type: 'warning',
        title: `Periode ${selectedPeriodKey} Terkunci`,
        message: 'Entri Kas Kecil pada periode terkunci tidak dapat dimodifikasi.',
        duration: 5000,
      });
      return;
    }
    const check = evaluatePettyCashCompliance(entry);
    if (!check.canVerify) {
      showToast({
        type: 'warning',
        title: 'Tidak Dapat Diverifikasi',
        message: check.blockers[0] || 'Lengkapi dokumen pendukung/berita acara hitung fisik.',
        duration: 5000,
      });
      return;
    }
    const updated = recomputePettyCashRunningBalances(
      pettyCashEntries.map((r) =>
        r.id === entry.id
          ? { ...r, entryVerified: 'Yes', updatedAt: new Date().toISOString() }
          : r
      ),
      0
    );
    onUpdatePettyCashEntries(updated);
    showToast({
      type: 'success',
      title: 'Entri Terverifikasi',
      message: `${entry.entryNumber} ditandai Entry Verified = Yes.`,
    });
  };

  const handleDelete = (id: string) => {
    const target = pettyCashEntries.find((e) => e.id === id);
    if (isPeriodLocked && target?.entryDate?.startsWith(selectedPeriodKey)) {
      showToast({
        type: 'warning',
        title: `Periode ${selectedPeriodKey} Terkunci`,
        message: 'Entri Kas Kecil pada periode terkunci tidak dapat dihapus.',
        duration: 5000,
      });
      return;
    }
    const remaining = recomputePettyCashRunningBalances(
      pettyCashEntries.filter((e) => e.id !== id),
      0
    );
    onUpdatePettyCashEntries(remaining);
    if (editingId === id) resetForm();
  };

  const handleExportCsv = () => {
    const csv = buildPettyCashCSV(scopedEntries, 0);
    downloadTextFile(
      `petty-cash-register-${scopeFilter === 'period' ? selectedPeriodKey : 'all'}.csv`,
      csv,
      'text/csv;charset=utf-8;'
    );
    showToast({
      type: 'success',
      title: 'CSV 24 Kolom Diunduh',
      message: `${scopedEntries.length} baris register kas kecil diekspor.`,
    });
  };

  const varianceBadgeClass = (status: PettyCashVarianceStatus) => {
    if (status === 'Matched') return 'bg-emerald-100 text-emerald-800';
    if (status === 'Not counted') return 'bg-slate-100 text-slate-600';
    if (status === 'Under Investigation') return 'bg-amber-100 text-amber-800';
    return 'bg-rose-100 text-rose-800';
  };

  return (
    <div className="space-y-5">
      {isPeriodLocked && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-center gap-2 font-semibold">
          <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
          <span>Periode {selectedPeriodKey} berstatus Terkunci (Done). Perubahan entri kas kecil pada bulan ini diblokir.</span>
        </div>
      )}

      {/* SUB-LEDGER VS GL VARIANCE BANNER (AC4) */}
      <div
        className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
          Math.abs(summary.closingBalance - glPettyCashBalance) < 0.01
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-amber-50 border-amber-300 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>
            <strong>Sub-Ledger Kas Kecil vs Buku Besar (COA 1110):</strong> Sub-Ledger{' '}
            <span className="font-mono font-bold">{formatterIDR.format(summary.closingBalance)}</span> · GL COA 1110{' '}
            <span className="font-mono font-bold">{formatterIDR.format(glPettyCashBalance)}</span>
          </span>
        </div>
        <span className="font-mono font-black">
          Selisih: {formatterIDR.format(summary.closingBalance - glPettyCashBalance)}
        </span>
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Saldo Kas Kecil Berjalan</div>
          <div
            className={`text-lg font-black font-mono mt-1 ${
              summary.closingBalance < 0 ? 'text-rose-600' : 'text-slate-900'
            }`}
          >
            {formatterIDR.format(summary.closingBalance)}
          </div>
          <div className="text-[10px] text-slate-500 mt-0.5">
            {summary.withinLimit ? 'Dalam batas imprest' : 'Melebihi Cash Limit!'}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Masuk / Pengisian Ulang</div>
          <div className="text-lg font-black font-mono text-emerald-700 mt-1">
            +{formatterIDR.format(summary.totalCashIn)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Keluar / Pengeluaran</div>
          <div className="text-lg font-black font-mono text-rose-600 mt-1">
            -{formatterIDR.format(summary.totalCashOut)}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Hitung Fisik Terakhir</div>
          <div className="mt-1 flex items-center gap-1.5">
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-black ${varianceBadgeClass(
                summary.latestVarianceStatus
              )}`}
            >
              {summary.latestVarianceStatus}
            </span>
          </div>
          <div className="text-[10px] text-slate-500 mt-1 font-mono">
            {summary.latestCountDate
              ? `${summary.latestCountDate} · Var: ${
                  summary.latestCountVariance === null
                    ? '—'
                    : formatterIDR.format(summary.latestCountVariance)
                }`
              : 'Belum pernah dihitung fisik'}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold text-slate-500 uppercase">Terverifikasi</div>
          <div className="text-xl font-black font-mono text-blue-700 mt-1">
            {summary.verifiedCount}/{summary.totalEntries}
          </div>
        </div>
      </div>

      {/* CONTROLS BAR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-black text-slate-800">
            <Coins className="h-4 w-4 text-amber-600" />
            Buku Kas Kecil (Imprest Float) · {selectedPeriodKey}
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
              Semua ({pettyCashEntries.length})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5">
            <span>Batas Imprest (Rp):</span>
            <input
              type="number"
              min="0"
              value={defaultImprestLimit}
              onChange={(e) => setDefaultImprestLimit(e.target.value)}
              className="w-32 bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-xs font-mono font-bold text-slate-800"
            />
          </label>
          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Ekspor CSV (24 Kolom)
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
            <Banknote className="h-4 w-4 text-amber-600" />
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
              {editingId ? 'Edit Entri Kas Kecil' : 'Catat Mutasi / Hitung Fisik Kas Kecil'}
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
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Tanggal</label>
            <input
              type="date"
              value={entryDate}
              onChange={(e) => setEntryDate(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
              required
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Jenis Entri</label>
            <select
              value={entryType}
              onChange={(e) => setEntryType(e.target.value as PettyCashEntryType)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="Payment">Payment (Kas Keluar)</option>
              <option value="Replenishment">Replenishment (Pengisian Ulang Imprest)</option>
              <option value="Receipt">Receipt (Kas Masuk)</option>
              <option value="Count">Count (Hitung Fisik / Cash Opname)</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              {entryType === 'Count' ? 'Nominal Mutasi (0 untuk Opname)' : 'Nominal (Rp)'}
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              value={entryType === 'Count' ? '0' : amount}
              disabled={entryType === 'Count'}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800 disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Penerima / Pihak (Payee)</label>
            <input
              type="text"
              value={payee}
              onChange={(e) => setPayee(e.target.value)}
              placeholder="Contoh: Indomaret / Kurir / Pengisian Bank BCA"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Keperluan (Purpose) *</label>
            <input
              type="text"
              value={purpose}
              onChange={(e) => setPurpose(e.target.value)}
              placeholder="Contoh: Pembelian materai & parkir / Opname kas akhir bulan"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-800"
              required
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Pemegang Kas (Custodian)</label>
            <input
              type="text"
              value={custodian}
              onChange={(e) => setCustodian(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Akun Buku Besar</label>
            <input
              type="text"
              value={ledgerAccount}
              onChange={(e) => setLedgerAccount(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Dokumen Pendukung (Master)</label>
            <select
              value={supportingDocument}
              onChange={(e) => setSupportingDocument(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              {supportingDocOptions.map((doc) => (
                <option key={doc} value={doc}>
                  {doc}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Referensi Dokumen</label>
            <input
              type="text"
              value={documentReference}
              onChange={(e) => setDocumentReference(e.target.value)}
              placeholder="No. struk / kwitansi"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Nomor Voucher</label>
            <input
              type="text"
              value={voucherNumber}
              onChange={(e) => setVoucherNumber(e.target.value)}
              placeholder="Mis. PCV-001"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Disetujui Oleh (Approved By)</label>
            <input
              type="text"
              value={approvedBy}
              onChange={(e) => setApprovedBy(e.target.value)}
              placeholder="Wajib jika saldo > Cash Limit"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-800"
            />
          </div>

          {/* PHYSICAL COUNT SECTION — blank NEVER invents 0 */}
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Tanggal Hitung Fisik</label>
            <input
              type="date"
              value={physicalCountDate}
              onChange={(e) => setPhysicalCountDate(e.target.value)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Hitung Fisik (Kosongkan jika belum dihitung)
            </label>
            <input
              type="number"
              step="0.01"
              value={physicalCountStr}
              onChange={(e) => setPhysicalCountStr(e.target.value)}
              placeholder="Kosong = Not counted"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-slate-800"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Status &amp; Varians Hitung Fisik</label>
            <div className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono flex items-center justify-between">
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-black ${varianceBadgeClass(
                  previewRecord.varianceStatus
                )}`}
              >
                {previewRecord.varianceStatus}
              </span>
              <span className="font-bold text-slate-700">
                {previewRecord.countVariance === null
                  ? '—'
                  : formatterIDR.format(previewRecord.countVariance)}
              </span>
            </div>
          </div>
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Entry Verified?</label>
            <select
              value={entryVerified}
              onChange={(e) => setEntryVerified(e.target.value as YesNoFlag)}
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="No">No (Draft / Belum Diverifikasi)</option>
              <option value="Yes">Yes (Terverifikasi)</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Catatan Investigasi (Wajib jika Short / Over)
            </label>
            <input
              type="text"
              value={investigationNotes}
              onChange={(e) => setInvestigationNotes(e.target.value)}
              placeholder="Jelaskan penyebab selisih uang fisik vs buku kas..."
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-800"
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Catatan Tambahan (Notes)</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Opsional"
              className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium text-slate-800"
            />
          </div>
        </div>

        {/* LIVE COMPLIANCE FEEDBACK */}
        {entryVerified === 'Yes' && !previewCompliance.canVerify && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
            <ShieldAlert className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <div className="font-black">Syarat Verifikasi Kas Kecil Belum Terpenuhi:</div>
              <ul className="list-disc pl-4 mt-0.5 space-y-0.5">
                {previewCompliance.blockers.map((b, i) => (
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
            {editingId ? 'Simpan Perubahan' : 'Catat Entri Kas Kecil'}
          </button>
        </div>
      </form>

      {/* REGISTER TABLE */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <th className="px-3.5 py-2.5">No. / Tanggal</th>
                <th className="px-3.5 py-2.5">Jenis &amp; Uraian</th>
                <th className="px-3.5 py-2.5 text-right">Kas Masuk</th>
                <th className="px-3.5 py-2.5 text-right">Kas Keluar</th>
                <th className="px-3.5 py-2.5 text-right">Saldo Berjalan</th>
                <th className="px-3.5 py-2.5 text-center">Hitung Fisik</th>
                <th className="px-3.5 py-2.5 text-center">Verifikasi</th>
                <th className="px-3.5 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {scopedEntries.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-400">
                    Belum ada catatan kas kecil. Mulai dengan mencatat{' '}
                    <strong>Replenishment (Pengisian Ulang Imprest)</strong> lalu catat pengeluaran harian.
                  </td>
                </tr>
              ) : (
                scopedEntries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-slate-50/80">
                    <td className="px-3.5 py-2.5 font-mono text-[11px]">
                      <div className="font-bold text-slate-800">{entry.entryNumber}</div>
                      <div className="text-[10px] text-slate-400">{entry.entryDate}</div>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-black text-slate-700">
                          {entry.entryType}
                        </span>
                        <span className="font-bold text-slate-900">{entry.payee}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">{entry.purpose}</div>
                      {(entry.supportingDocument || entry.documentReference || entry.voucherNumber) && (
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5">
                          {[entry.supportingDocument, entry.documentReference, entry.voucherNumber]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-emerald-700 font-semibold">
                      {entry.cashIn > 0 ? `+${formatterIDR.format(entry.cashIn)}` : '—'}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums text-rose-600 font-semibold">
                      {entry.cashOut > 0 ? `-${formatterIDR.format(entry.cashOut)}` : '—'}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-mono tabular-nums">
                      <div
                        className={`font-black ${
                          entry.runningCashBalance < 0 ? 'text-rose-600' : 'text-slate-900'
                        }`}
                      >
                        {formatterIDR.format(entry.runningCashBalance)}
                      </div>
                      {entry.withinLimit === 'No' && (
                        <div className="text-[9px] text-rose-600 font-bold inline-flex items-center gap-0.5">
                          <AlertTriangle className="h-2.5 w-2.5" /> &gt; Limit
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-center">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-black ${varianceBadgeClass(
                          entry.varianceStatus
                        )}`}
                      >
                        {entry.varianceStatus}
                      </span>
                      {entry.physicalCount !== null && entry.physicalCount !== undefined && (
                        <div className="text-[10px] font-mono text-slate-500 mt-0.5">
                          Fisik: {formatterIDR.format(entry.physicalCount)}
                        </div>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-center">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black ${
                          entry.entryVerified === 'Yes'
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {entry.entryVerified === 'Yes' && <CheckCircle2 className="h-2.5 w-2.5" />}
                        {entry.entryVerified}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-right whitespace-nowrap space-x-1">
                      {onPostToJournal && entry.entryType !== 'Count' && (
                        <button
                          type="button"
                          disabled={Boolean(postedRefSet?.has(entry.entryNumber)) || isPeriodLocked}
                          onClick={() => onPostToJournal(entry)}
                          title={
                            postedRefSet?.has(entry.entryNumber)
                              ? 'Sudah diposting ke Buku Besar (GL)'
                              : 'Posting entri ini ke Jurnal / Buku Besar (COA 1110)'
                          }
                          className={`px-2 py-1 rounded-lg text-[10px] font-black cursor-pointer ${
                            postedRefSet?.has(entry.entryNumber)
                              ? 'bg-emerald-100 text-emerald-800 opacity-75 cursor-default'
                              : 'bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-40'
                          }`}
                        >
                          {postedRefSet?.has(entry.entryNumber) ? 'GL ✓' : 'Posting GL'}
                        </button>
                      )}
                      {entry.entryVerified !== 'Yes' && (
                        <button
                          type="button"
                          onClick={() => handleQuickVerify(entry)}
                          title="Verifikasi Entri (Yes)"
                          className="p-1.5 rounded-lg bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleEdit(entry)}
                        title="Edit"
                        className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 cursor-pointer"
                      >
                        <Edit2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDelete(entry.id)}
                        title="Hapus"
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

      {/* DISCLAIMER */}
      <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-500 flex items-start gap-2">
        <ShieldCheck className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
        <p>
          Buku Kas Kecil (24 kolom standar imprest) menjaga saldo berjalan kronologis dan memisahkan dengan tegas
          status <strong>Not counted</strong> (kosong) dari hasil hitung fisik <strong>Rp 0</strong> agar tidak
          menimbulkan selisih semu. Modul ini ditujukan untuk pengendalian internal dan bukan laporan audit independen.
        </p>
      </div>
    </div>
  );
};
