import React, { useMemo, useState } from 'react';
import {
  AuditWorkflowStatus,
  TdsBookingRecord,
  TdsReconciliationFrequency,
  TdsReconciliationStatus,
  Transaction,
} from '../types';
import { DEFAULT_TDS_PAYMENT_NATURES } from '../utils/masterReferenceCatalog';
import {
  buildNextTdsRecordNumber,
  buildTdsRegisterCSV,
  calculateTdsAmounts,
  computeTdsPeriodSummary,
  evaluateTdsRecordCompliance,
} from '../utils/dayBookAndTds';
import { downloadTextFile } from '../utils/monthlyClosingAudit';
import { toLocalYYYYMMDD } from '../utils/accountingEngine';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import {
  AlertTriangle,
  CheckCircle2,
  Edit2,
  FileSpreadsheet,
  Info,
  Plus,
  Receipt,
  ShieldAlert,
  Trash2,
} from 'lucide-react';

interface TdsRegisterPanelProps {
  selectedPeriodKey: string;
  transactions: Transaction[];
  tdsBookingPayments: TdsBookingRecord[];
  onUpdateTdsBookingPayments: (next: TdsBookingRecord[]) => void;
  tdsPaymentNatures?: string[];
  currentUserName?: string;
  isPeriodLocked?: boolean;
  glTdsPayableBalance?: number;
  postedRefSet?: Set<string>;
  onPostTdsToJournal?: (rec: TdsBookingRecord) => void;
}

export const TdsRegisterPanel: React.FC<TdsRegisterPanelProps> = ({
  selectedPeriodKey,
  transactions,
  tdsBookingPayments,
  onUpdateTdsBookingPayments,
  tdsPaymentNatures = DEFAULT_TDS_PAYMENT_NATURES,
  currentUserName = 'Pengguna',
  isPeriodLocked = false,
  glTdsPayableBalance = 0,
  postedRefSet,
  onPostTdsToJournal,
}) => {
  const todayStr = toLocalYYYYMMDD();
  const effectiveNatures =
    tdsPaymentNatures && tdsPaymentNatures.length > 0
      ? tdsPaymentNatures
      : DEFAULT_TDS_PAYMENT_NATURES;

  const [scopeAllPeriods, setScopeAllPeriods] = useState<boolean>(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form states
  const [taxPeriod, setTaxPeriod] = useState<string>(selectedPeriodKey);
  const [natureOfPayment, setNatureOfPayment] = useState<string>(effectiveNatures[0]);
  const [payeeName, setPayeeName] = useState<string>('');
  const [payeePan, setPayeePan] = useState<string>('');
  const [linkedTransactionId, setLinkedTransactionId] = useState<string>('');
  const [transactionReference, setTransactionReference] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(todayStr);
  const [grossBaseStr, setGrossBaseStr] = useState<string>('0');
  const [tdsRateStr, setTdsRateStr] = useState<string>('2');
  const [manualDeductedStr, setManualDeductedStr] = useState<string>('');
  const [deductedOn, setDeductedOn] = useState<string>(todayStr);
  const [tdsPayableLedger, setTdsPayableLedger] = useState<string>('Utang Pajak / PPh (2400)');
  const [depositDate, setDepositDate] = useState<string>('');
  const [challanBankReference, setChallanBankReference] = useState<string>('');
  const [amountDepositedStr, setAmountDepositedStr] = useState<string>('0');
  const [returnFiledDate, setReturnFiledDate] = useState<string>('');
  const [returnReference, setReturnReference] = useState<string>('');
  const [reconciliationFrequency, setReconciliationFrequency] =
    useState<TdsReconciliationFrequency>('Monthly');
  const [ledgerReconciliation, setLedgerReconciliation] =
    useState<TdsReconciliationStatus>('Pending');
  const [preparedBy, setPreparedBy] = useState<string>(currentUserName);
  const [reviewedBy, setReviewedBy] = useState<string>('');
  const [status, setStatus] = useState<AuditWorkflowStatus>('In progress');
  const [notes, setNotes] = useState<string>('');

  const liveCalc = useMemo(
    () =>
      calculateTdsAmounts({
        grossPaymentBase: Number(grossBaseStr) || 0,
        tdsRatePct: Number(tdsRateStr) || 0,
        amountDeposited: Number(amountDepositedStr) || 0,
        manualTdsDeducted:
          manualDeductedStr.trim() !== '' ? Number(manualDeductedStr) : undefined,
      }),
    [grossBaseStr, tdsRateStr, amountDepositedStr, manualDeductedStr]
  );

  const liveCompliance = useMemo(
    () =>
      evaluateTdsRecordCompliance({
        tdsDeducted: liveCalc.tdsDeducted,
        amountDeposited: liveCalc.amountDeposited,
        varianceAmount: liveCalc.varianceAmount,
        depositDate,
        challanBankReference,
        ledgerReconciliation,
        status,
      }),
    [liveCalc, depositDate, challanBankReference, ledgerReconciliation, status]
  );

  const periodSummary = useMemo(
    () =>
      computeTdsPeriodSummary(
        tdsBookingPayments,
        scopeAllPeriods ? undefined : selectedPeriodKey
      ),
    [tdsBookingPayments, scopeAllPeriods, selectedPeriodKey]
  );

  const visibleRecords = useMemo(() => {
    const list = scopeAllPeriods
      ? tdsBookingPayments
      : tdsBookingPayments.filter(
          (r) => r.taxPeriod === selectedPeriodKey || r.paymentDate.startsWith(selectedPeriodKey)
        );
    return [...list].sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
  }, [tdsBookingPayments, scopeAllPeriods, selectedPeriodKey]);

  const resetForm = () => {
    setEditingId(null);
    setTaxPeriod(selectedPeriodKey);
    setNatureOfPayment(effectiveNatures[0]);
    setPayeeName('');
    setPayeePan('');
    setLinkedTransactionId('');
    setTransactionReference('');
    setPaymentDate(todayStr);
    setGrossBaseStr('0');
    setTdsRateStr('2');
    setManualDeductedStr('');
    setDeductedOn(todayStr);
    setTdsPayableLedger('Utang Pajak / PPh (2400)');
    setDepositDate('');
    setChallanBankReference('');
    setAmountDepositedStr('0');
    setReturnFiledDate('');
    setReturnReference('');
    setReconciliationFrequency('Monthly');
    setLedgerReconciliation('Pending');
    setPreparedBy(currentUserName);
    setReviewedBy('');
    setStatus('In progress');
    setNotes('');
  };

  const handleLinkTransaction = (txId: string) => {
    setLinkedTransactionId(txId);
    const tx = transactions.find((t) => t.id === txId);
    if (!tx) return;
    setPaymentDate(tx.date);
    setDeductedOn(tx.date);
    setTaxPeriod(tx.date.slice(0, 7));
    setGrossBaseStr(String(Math.abs(Number(tx.amount) || 0)));
    setPayeeName(tx.description || tx.category || '');
    setTransactionReference(`TX-${tx.id.slice(-6).toUpperCase()}`);
  };

  const handleEditRecord = (rec: TdsBookingRecord) => {
    setEditingId(rec.id);
    setTaxPeriod(rec.taxPeriod);
    setNatureOfPayment(rec.natureOfPayment);
    setPayeeName(rec.payeeName);
    setPayeePan(rec.payeePan || '');
    setLinkedTransactionId(rec.linkedTransactionId || '');
    setTransactionReference(rec.transactionReference || '');
    setPaymentDate(rec.paymentDate);
    setGrossBaseStr(String(rec.grossPaymentBase));
    setTdsRateStr(String(rec.tdsRatePct));
    setManualDeductedStr(String(rec.tdsDeducted));
    setDeductedOn(rec.deductedOn || rec.paymentDate);
    setTdsPayableLedger(rec.tdsPayableLedger || 'Utang Pajak / PPh (2400)');
    setDepositDate(rec.depositDate || '');
    setChallanBankReference(rec.challanBankReference || '');
    setAmountDepositedStr(String(rec.amountDeposited));
    setReturnFiledDate(rec.returnFiledDate || '');
    setReturnReference(rec.returnReference || '');
    setReconciliationFrequency(rec.reconciliationFrequency || 'Monthly');
    setLedgerReconciliation(rec.ledgerReconciliation);
    setPreparedBy(rec.preparedBy || currentUserName);
    setReviewedBy(rec.reviewedBy || '');
    setStatus(rec.status);
    setNotes(rec.notes || '');
  };

  const handleSaveRecord = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPeriodLocked && taxPeriod === selectedPeriodKey) {
      showToast({
        type: 'warning',
        title: `Periode ${selectedPeriodKey} Terkunci`,
        message: 'Register TDS/PPh untuk periode terkunci tidak dapat diubah sebelum periode dibuka kembali.',
        duration: 5000,
      });
      return;
    }
    if (!payeeName.trim() || liveCalc.grossPaymentBase <= 0) {
      showToast({
        type: 'warning',
        title: 'Input Belum Lengkap',
        message: 'Nama pihak/pemotong dan dasar pengenaan bruto (> Rp 0) wajib diisi.',
      });
      return;
    }

    // Strict tds-booking-payment gate checks
    if (Math.abs(liveCalc.varianceAmount) >= 0.01 && ledgerReconciliation === 'Reconciled') {
      showToast({
        type: 'warning',
        title: 'Rekonsiliasi Ditolak (Ada Selisih)',
        message:
          'Selama Variance Amount ≠ Rp 0, status Ledger Reconciliation tidak boleh "Reconciled" — otomatis disetel ke "Variance".',
        duration: 5000,
      });
    }

    if (status === 'Done' && !liveCompliance.canMarkDone) {
      showToast({
        type: 'warning',
        title: 'Belum Memenuhi Syarat "Done"',
        message: liveCompliance.blockers[0] || 'Lengkapi bukti setor/NTPN dan pastikan selisih Rp 0.',
        duration: 5000,
      });
      return;
    }

    const existing = editingId
      ? tdsBookingPayments.find((r) => r.id === editingId)
      : null;
    const yearNum = parseInt((taxPeriod || selectedPeriodKey).slice(0, 4), 10) || new Date().getFullYear();

    const record: TdsBookingRecord = {
      id: existing?.id || `tds-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      tdsRecordNumber:
        existing?.tdsRecordNumber || buildNextTdsRecordNumber(tdsBookingPayments, yearNum),
      taxPeriod: taxPeriod || selectedPeriodKey,
      natureOfPayment,
      payeeName: payeeName.trim(),
      payeePan: payeePan.trim() || undefined,
      transactionReference: transactionReference.trim() || undefined,
      linkedTransactionId: linkedTransactionId || undefined,
      paymentDate: paymentDate || todayStr,
      grossPaymentBase: liveCalc.grossPaymentBase,
      tdsRatePct: liveCalc.tdsRatePct,
      tdsDeducted: liveCalc.tdsDeducted,
      deductedOn: deductedOn || paymentDate || todayStr,
      tdsPayableLedger: tdsPayableLedger.trim() || 'Utang Pajak / PPh (2400)',
      depositDate: depositDate.trim() || undefined,
      challanBankReference: challanBankReference.trim() || undefined,
      amountDeposited: liveCalc.amountDeposited,
      returnFiledDate: returnFiledDate.trim() || undefined,
      returnReference: returnReference.trim() || undefined,
      ledgerReconciliation: liveCompliance.effectiveLedgerReconciliation,
      varianceAmount: liveCalc.varianceAmount,
      reconciliationFrequency,
      preparedBy: preparedBy.trim() || currentUserName,
      reviewedBy: reviewedBy.trim() || undefined,
      status,
      notes: notes.trim() || undefined,
      updatedAt: new Date().toISOString(),
    };

    const nextList = existing
      ? tdsBookingPayments.map((r) => (r.id === existing.id ? record : r))
      : [record, ...tdsBookingPayments];

    onUpdateTdsBookingPayments(nextList);
    showToast({
      type: 'success',
      title: existing ? 'Catatan TDS/PPh Diperbarui' : 'Catatan TDS/PPh Ditambahkan',
      message: `${record.tdsRecordNumber} (${record.payeeName}) disimpan ke PostgreSQL.`,
    });
    resetForm();
  };

  const handleExportTdsCsv = () => {
    const csv = buildTdsRegisterCSV(visibleRecords);
    downloadTextFile(
      `Register_TDS_PPh_${scopeAllPeriods ? 'Semua' : selectedPeriodKey}.csv`,
      csv,
      'text/csv;charset=utf-8;'
    );
    showToast({
      type: 'success',
      title: 'CSV Register TDS (25 Kolom) Diunduh',
      message: `${visibleRecords.length} catatan bukti potong pajak berhasil diekspor.`,
    });
  };

  return (
    <div className="space-y-5 animate-fadeIn">
      {isPeriodLocked && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-900 flex items-center gap-2 font-semibold">
          <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" />
          <span>Periode {selectedPeriodKey} berstatus Terkunci (Done). Perubahan register TDS/PPh bulan ini diblokir.</span>
        </div>
      )}

      {/* SUB-LEDGER VS GL VARIANCE BANNER (AC4) */}
      <div
        className={`p-3 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
          Math.abs(periodSummary.totalVariance - glTdsPayableBalance) < 0.01
            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
            : 'bg-amber-50 border-amber-300 text-amber-900'
        }`}
      >
        <div className="flex items-center gap-2">
          <Receipt className="h-4 w-4 shrink-0" />
          <span>
            <strong>Sub-Ledger Utang PPh/TDS vs Buku Besar (COA 2150):</strong> Sisa Belum Disetor{' '}
            <span className="font-mono font-bold">{formatterIDR.format(periodSummary.totalVariance)}</span> · GL COA 2150{' '}
            <span className="font-mono font-bold">{formatterIDR.format(glTdsPayableBalance)}</span>
          </span>
        </div>
        <span className="font-mono font-black">
          Selisih GL: {formatterIDR.format(periodSummary.totalVariance - glTdsPayableBalance)}
        </span>
      </div>

      {/* KPI STRIP */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500">Dasar Pengenaan Bruto</div>
          <div className="text-base font-black font-mono text-slate-900 mt-1">
            {formatterIDR.format(periodSummary.totalGrossBase)}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">{periodSummary.recordCount} bukti potong</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500">Total PPh / TDS Dipotong</div>
          <div className="text-base font-black font-mono text-blue-700 mt-1">
            {formatterIDR.format(periodSummary.totalDeducted)}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            {periodSummary.filedCount} dilaporkan (SPT/BPE)
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500">Total Disetor (NTPN)</div>
          <div className="text-base font-black font-mono text-emerald-700 mt-1">
            {formatterIDR.format(periodSummary.totalDeposited)}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            {periodSummary.reconciledCount} Reconciled · {periodSummary.doneCount} Done
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-[10px] font-bold uppercase text-slate-500">Selisih (Variance)</div>
          <div
            className={`text-base font-black font-mono mt-1 ${
              Math.abs(periodSummary.totalVariance) < 0.01 ? 'text-emerald-700' : 'text-rose-700'
            }`}
          >
            {formatterIDR.format(periodSummary.totalVariance)}
          </div>
          <div className="text-[10px] text-slate-400 mt-0.5">
            {periodSummary.varianceCount} variance · {periodSummary.pendingCount} pending
          </div>
        </div>
      </div>

      {/* FORM ADD / EDIT TDS */}
      <form
        onSubmit={handleSaveRecord}
        className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
            <Receipt className="h-4 w-4 text-emerald-600" />
            {editingId ? 'Edit Catatan Bukti Potong Pajak (TDS/PPh)' : 'Catat Bukti Potong Pajak / TDS (25 Kolom)'}
          </h4>
          <div className="flex items-center gap-2">
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs font-bold text-slate-500 hover:underline cursor-pointer"
              >
                Batal Edit
              </button>
            )}
            <button
              type="button"
              onClick={handleExportTdsCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Ekspor CSV TDS (25 Kolom)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1 md:col-span-2">
            <span className="text-[10px] font-bold uppercase text-slate-500">
              Tautkan Transaksi (Opsional — Isi Otomatis)
            </span>
            <select
              value={linkedTransactionId}
              onChange={(e) => handleLinkTransaction(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-medium"
            >
              <option value="">-- Input Manual / Tidak Ditautkan --</option>
              {transactions.slice(0, 80).map((tx) => (
                <option key={tx.id} value={tx.id}>
                  {tx.date} · {tx.category} · {tx.description || '-'} ({formatterIDR.format(tx.amount)})
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Masa Pajak</span>
            <input
              type="month"
              value={taxPeriod}
              onChange={(e) => setTaxPeriod(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono font-bold"
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Objek Pajak / Nature</span>
            <select
              value={natureOfPayment}
              onChange={(e) => setNatureOfPayment(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
            >
              {effectiveNatures.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>

          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Pihak Pemotong / Penerima</span>
            <input
              type="text"
              value={payeeName}
              onChange={(e) => setPayeeName(e.target.value)}
              placeholder="Nama perusahaan / vendor / pemberi kerja"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">NPWP / NIK (PAN)</span>
            <input
              type="text"
              value={payeePan}
              onChange={(e) => setPayeePan(e.target.value)}
              placeholder="16 digit NPWP / NIK"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Tanggal Pembayaran</span>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono"
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Ref Transaksi / Bukti Potong</span>
            <input
              type="text"
              value={transactionReference}
              onChange={(e) => setTransactionReference(e.target.value)}
              placeholder="No. Bukti Potong / 1721-A1"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Bruto / Dasar Pengenaan (Rp)</span>
            <input
              type="number"
              min="0"
              step="1"
              value={grossBaseStr}
              onChange={(e) => {
                setGrossBaseStr(e.target.value);
                setManualDeductedStr('');
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono font-bold"
              required
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Tarif Pajak (%)</span>
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              value={tdsRateStr}
              onChange={(e) => {
                setTdsRateStr(e.target.value);
                setManualDeductedStr('');
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono font-bold"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">
              PPh / TDS Dipotong (Auto: {formatterIDR.format(liveCalc.tdsDeducted)})
            </span>
            <input
              type="number"
              min="0"
              step="1"
              value={manualDeductedStr !== '' ? manualDeductedStr : String(liveCalc.tdsDeducted)}
              onChange={(e) => setManualDeductedStr(e.target.value)}
              className="w-full bg-blue-50 border border-blue-200 rounded-xl px-3 py-2 font-mono font-black text-blue-900"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Jumlah Disetor (Rp)</span>
            <input
              type="number"
              min="0"
              step="1"
              value={amountDepositedStr}
              onChange={(e) => setAmountDepositedStr(e.target.value)}
              className="w-full bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 font-mono font-black text-emerald-900"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Tanggal Setor (Deposit)</span>
            <input
              type="date"
              value={depositDate}
              onChange={(e) => setDepositDate(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">NTPN / Kode Billing / Challan</span>
            <input
              type="text"
              value={challanBankReference}
              onChange={(e) => setChallanBankReference(e.target.value)}
              placeholder="Nomor NTPN / Bukti Bank"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Tanggal Lapor SPT (Return)</span>
            <input
              type="date"
              value={returnFiledDate}
              onChange={(e) => setReturnFiledDate(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Nomor BPE / Ref SPT</span>
            <input
              type="text"
              value={returnReference}
              onChange={(e) => setReturnReference(e.target.value)}
              placeholder="BPE-2026-..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-mono"
            />
          </label>

          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Akun Buku Besar Pajak</span>
            <input
              type="text"
              value={tdsPayableLedger}
              onChange={(e) => setTdsPayableLedger(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Rekonsiliasi Buku Besar</span>
            <select
              value={ledgerReconciliation}
              onChange={(e) => setLedgerReconciliation(e.target.value as TdsReconciliationStatus)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-bold"
            >
              <option value="Pending">Pending</option>
              <option value="Variance">Variance (Ada Selisih)</option>
              <option value="Reconciled" disabled={Math.abs(liveCalc.varianceAmount) >= 0.01}>
                Reconciled {Math.abs(liveCalc.varianceAmount) >= 0.01 ? '(Terkunci — Selisih ≠ 0)' : '✓'}
              </option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Frekuensi Rekonsiliasi</span>
            <select
              value={reconciliationFrequency}
              onChange={(e) => setReconciliationFrequency(e.target.value as TdsReconciliationFrequency)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
            >
              <option value="Monthly">Monthly (Bulanan)</option>
              <option value="Quarterly">Quarterly (Triwulanan)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Status Workflow</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as AuditWorkflowStatus)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-bold"
            >
              <option value="Not started">Not started</option>
              <option value="In progress">In progress</option>
              <option value="Blocked">Blocked</option>
              <option value="Done" disabled={!liveCompliance.canMarkDone}>
                Done {!liveCompliance.canMarkDone ? '(Terkunci — Lengkapi Setor & Recon)' : '✓'}
              </option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </label>
        </div>

        {/* LIVE VARIANCE & GATE BAR */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span>
              Selisih Otomatis (Dipotong − Disetor):{' '}
              <strong
                className={`font-mono ${
                  Math.abs(liveCalc.varianceAmount) < 0.01 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {formatterIDR.format(liveCalc.varianceAmount)}
              </strong>
            </span>
            {!liveCompliance.canMarkDone && (
              <span className="text-amber-800 font-semibold flex items-center gap-1 text-[11px]">
                <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                {liveCompliance.blockers[0]}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan tambahan..."
              className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs w-48"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black transition cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{editingId ? 'Simpan Perubahan' : 'Simpan Bukti Potong'}</span>
            </button>
          </div>
        </div>
      </form>

      {/* REGISTER TABLE */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
            Daftar Bukti Potong Pajak / TDS ({visibleRecords.length})
          </h4>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={scopeAllPeriods}
              onChange={(e) => setScopeAllPeriods(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Tampilkan Semua Periode</span>
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500 bg-slate-50/70">
                <th className="py-2.5 px-3">No. TDS / Masa</th>
                <th className="py-2.5 px-3">Pihak &amp; Objek Pajak</th>
                <th className="py-2.5 px-3 text-right">Bruto</th>
                <th className="py-2.5 px-3 text-right">Dipotong</th>
                <th className="py-2.5 px-3 text-right">Disetor (NTPN)</th>
                <th className="py-2.5 px-3 text-right">Variance</th>
                <th className="py-2.5 px-3 text-center">Recon / Status</th>
                <th className="py-2.5 px-3 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-slate-400">
                    Belum ada catatan bukti potong pajak / TDS pada periode ini.
                  </td>
                </tr>
              ) : (
                visibleRecords.map((rec) => {
                  const comp = evaluateTdsRecordCompliance(rec);
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <div className="font-mono font-black text-slate-800">{rec.tdsRecordNumber}</div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {rec.taxPeriod} · {rec.paymentDate}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-800">{rec.payeeName}</div>
                        <div className="text-[10px] text-slate-500">
                          {rec.natureOfPayment} ({rec.tdsRatePct}%)
                          {rec.payeePan ? ` · NPWP: ${rec.payeePan}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono">
                        {formatterIDR.format(rec.grossPaymentBase)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-blue-700">
                        {formatterIDR.format(rec.tdsDeducted)}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="font-mono font-bold text-emerald-700">
                          {formatterIDR.format(rec.amountDeposited)}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400">
                          {rec.challanBankReference || 'Belum ada NTPN'}
                        </div>
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono font-black ${
                          Math.abs(rec.varianceAmount) < 0.01 ? 'text-emerald-600' : 'text-rose-600'
                        }`}
                      >
                        {formatterIDR.format(rec.varianceAmount)}
                      </td>
                      <td className="py-2.5 px-3 text-center space-y-1">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            comp.effectiveLedgerReconciliation === 'Reconciled'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : comp.effectiveLedgerReconciliation === 'Variance'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {comp.effectiveLedgerReconciliation}
                        </span>
                        <div className="text-[10px] font-bold text-slate-500">{rec.status}</div>
                      </td>
                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {onPostTdsToJournal && (
                          <button
                            type="button"
                            disabled={Boolean(postedRefSet?.has(rec.tdsRecordNumber)) || isPeriodLocked}
                            onClick={() => onPostTdsToJournal(rec)}
                            title={
                              postedRefSet?.has(rec.tdsRecordNumber)
                                ? 'Sudah diposting ke Buku Besar (COA 2150)'
                                : 'Posting potongan/setoran PPh ke Buku Besar (COA 2150)'
                            }
                            className={`px-2 py-1 rounded-lg text-[10px] font-black mr-1 cursor-pointer ${
                              postedRefSet?.has(rec.tdsRecordNumber)
                                ? 'bg-emerald-100 text-emerald-800 opacity-75 cursor-default'
                                : 'bg-blue-50 text-blue-700 hover:bg-blue-100 disabled:opacity-40'
                            }`}
                          >
                            {postedRefSet?.has(rec.tdsRecordNumber) ? 'GL ✓' : 'Posting GL'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEditRecord(rec)}
                          className="p-1.5 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200 mr-1 cursor-pointer"
                          title="Edit"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (isPeriodLocked && rec.taxPeriod === selectedPeriodKey) {
                              showToast({
                                type: 'warning',
                                title: `Periode ${selectedPeriodKey} Terkunci`,
                                message: 'Baris TDS pada periode terkunci tidak dapat dihapus.',
                              });
                              return;
                            }
                            onUpdateTdsBookingPayments(
                              tdsBookingPayments.filter((item) => item.id !== rec.id)
                            );
                          }}
                          className="p-1.5 rounded-lg bg-rose-50 text-rose-600 hover:bg-rose-100 cursor-pointer"
                          title="Hapus"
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
      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600 flex items-start gap-2">
        <Info className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
        <p>
          <strong>Catatan Kepatuhan Pajak (TDS / PPh):</strong> Register ini membantu pencatatan bukti potong,
          penyetoran (NTPN), pelaporan (BPE), dan rekonsiliasi buku besar pajak secara bulanan. Modul ini tidak
          menentukan tarif pajak secara hukum, tidak melakukan pelaporan SPT otomatis ke DJP, dan bukan merupakan
          nasihat konsultan pajak.
        </p>
      </div>
    </div>
  );
};
