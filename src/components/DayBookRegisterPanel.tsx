import React, { useMemo, useState, useEffect } from 'react';
import {
  Account,
  AuditWorkflowStatus,
  DayBookEntry,
  SourceDocumentRecord,
  Transaction,
} from '../types';
import {
  DEFAULT_DEBIT_CREDIT_PRESENTATION,
  buildDailyCashBankBook,
  buildDayBookCSV,
  buildMonthlyDayBookSummary,
  evaluateDayBookDoneGate,
  evaluateDayBookReconciliation,
} from '../utils/dayBookAndTds';
import { downloadTextFile } from '../utils/monthlyClosingAudit';
import { toLocalYYYYMMDD } from '../utils/accountingEngine';
import { formatterIDR } from '../utils/formatters';
import { showToast } from '../utils/toast';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  FileSpreadsheet,
  Info,
  Landmark,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
  Wallet,
} from 'lucide-react';

interface DayBookRegisterPanelProps {
  selectedPeriodKey: string;
  transactions: Transaction[];
  accounts: Account[];
  sourceDocuments: SourceDocumentRecord[];
  dayBookEntries: DayBookEntry[];
  onUpdateDayBookEntries: (next: DayBookEntry[]) => void;
  currentUserName?: string;
  dayBookModes?: string[];
  isPeriodLocked?: boolean;
}

const parseOptionalCount = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const num = Number(trimmed.replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
};

export const DayBookRegisterPanel: React.FC<DayBookRegisterPanelProps> = ({
  selectedPeriodKey,
  transactions,
  accounts,
  sourceDocuments,
  dayBookEntries,
  onUpdateDayBookEntries,
  currentUserName = 'Pengguna',
  isPeriodLocked = false,
}) => {
  const todayStr = toLocalYYYYMMDD();
  const monthlySummary = useMemo(
    () =>
      buildMonthlyDayBookSummary({
        periodKey: selectedPeriodKey,
        transactions,
        accounts,
        savedEntries: dayBookEntries,
        sourceDocuments,
      }),
    [selectedPeriodKey, transactions, accounts, dayBookEntries, sourceDocuments]
  );

  const defaultSelectedDate = useMemo(() => {
    if (todayStr.startsWith(selectedPeriodKey)) return todayStr;
    const latestActive = monthlySummary.dailySummaries[monthlySummary.dailySummaries.length - 1];
    return latestActive ? latestActive.date : `${selectedPeriodKey}-01`;
  }, [selectedPeriodKey, todayStr, monthlySummary.dailySummaries]);

  const [selectedDate, setSelectedDate] = useState<string>(defaultSelectedDate);

  useEffect(() => {
    if (!selectedDate.startsWith(selectedPeriodKey)) {
      setSelectedDate(defaultSelectedDate);
    }
  }, [selectedPeriodKey, defaultSelectedDate]);

  const dailyBook = useMemo(
    () =>
      buildDailyCashBankBook({
        date: selectedDate,
        transactions,
        accounts,
        savedEntries: dayBookEntries,
        sourceDocuments,
      }),
    [selectedDate, transactions, accounts, dayBookEntries, sourceDocuments]
  );

  // Day-end control form state (blank = Unknown; NEVER invent 0)
  const [countedCashInput, setCountedCashInput] = useState<string>('');
  const [countedBankInput, setCountedBankInput] = useState<string>('');
  const [countedDigitalInput, setCountedDigitalInput] = useState<string>('');
  const [presentationText, setPresentationText] = useState<string>(
    DEFAULT_DEBIT_CREDIT_PRESENTATION
  );
  const [preparedBy, setPreparedBy] = useState<string>(currentUserName);
  const [reviewedBy, setReviewedBy] = useState<string>('');
  const [entryVerified, setEntryVerified] = useState<AuditWorkflowStatus>('In progress');
  const [notes, setNotes] = useState<string>('');

  useEffect(() => {
    const saved = dailyBook.savedControlEntry;
    setCountedCashInput(
      saved?.countedCashBalance !== null && saved?.countedCashBalance !== undefined
        ? String(saved.countedCashBalance)
        : ''
    );
    setCountedBankInput(
      saved?.countedBankBalance !== null && saved?.countedBankBalance !== undefined
        ? String(saved.countedBankBalance)
        : ''
    );
    setCountedDigitalInput(
      saved?.countedDigitalBalance !== null && saved?.countedDigitalBalance !== undefined
        ? String(saved.countedDigitalBalance)
        : ''
    );
    setPresentationText(saved?.debitCreditPresentation || DEFAULT_DEBIT_CREDIT_PRESENTATION);
    setPreparedBy(saved?.preparedBy || currentUserName);
    setReviewedBy(saved?.reviewedBy || '');
    setEntryVerified(saved?.entryVerified || 'In progress');
    setNotes(saved?.notes || '');
  }, [selectedDate, dailyBook.savedControlEntry?.id, dailyBook.savedControlEntry?.updatedAt]);

  const parsedCountedCash = parseOptionalCount(countedCashInput);
  const parsedCountedBank = parseOptionalCount(countedBankInput);
  const parsedCountedDigital = parseOptionalCount(countedDigitalInput);

  const liveReconPreview = useMemo(
    () =>
      evaluateDayBookReconciliation({
        bookCashClosing: dailyBook.summary.cashClosingBalance,
        bookBankClosing: dailyBook.summary.bankClosingBalance,
        bookDigitalClosing: dailyBook.summary.digitalClosingBalance,
        countedCashBalance: parsedCountedCash,
        countedBankBalance: parsedCountedBank,
        countedDigitalBalance: parsedCountedDigital,
        hasCashBook: dailyBook.hasCashBook,
        hasBankBook: dailyBook.hasBankBook,
        hasDigitalBook: dailyBook.hasDigitalBook,
      }),
    [
      dailyBook.summary.cashClosingBalance,
      dailyBook.summary.bankClosingBalance,
      dailyBook.summary.digitalClosingBalance,
      dailyBook.hasCashBook,
      dailyBook.hasBankBook,
      dailyBook.hasDigitalBook,
      parsedCountedCash,
      parsedCountedBank,
      parsedCountedDigital,
    ]
  );

  const liveGatePreview = useMemo(
    () =>
      evaluateDayBookDoneGate({
        duplicateCheck: dailyBook.summary.duplicateCheck,
        reconciliationStatus: liveReconPreview.overallStatus,
        entryVerified: entryVerified === 'Blocked' ? 'Blocked' : undefined,
        balanceDifference: liveReconPreview.totalBalanceDifference,
      }),
    [dailyBook.summary.duplicateCheck, liveReconPreview, entryVerified]
  );

  const handleSaveDayControl = (e: React.FormEvent) => {
    e.preventDefault();
    if (isPeriodLocked && selectedDate.startsWith(selectedPeriodKey)) {
      showToast({
        type: 'warning',
        title: `Periode ${selectedPeriodKey} Terkunci`,
        message: 'Day Book tidak dapat diubah selama periode tutup buku berstatus Done & Terkunci. Buka kembali periode terlebih dahulu.',
        duration: 5000,
      });
      return;
    }
    if (entryVerified === 'Done' && !liveGatePreview.canMarkDone) {
      showToast({
        type: 'warning',
        title: 'Tidak Dapat Menandai Hari "Done"',
        message: liveGatePreview.blockers[0] || 'Lengkapi cek saldo & duplikat terlebih dahulu.',
        duration: 5000,
      });
      return;
    }

    const nextEntry: DayBookEntry = {
      ...dailyBook.summary,
      id: dailyBook.savedControlEntry?.id || `db-sum-${selectedDate}`,
      countedCashBalance: parsedCountedCash,
      countedBankBalance: parsedCountedBank,
      countedDigitalBalance: parsedCountedDigital,
      debitCreditPresentation: presentationText.trim() || DEFAULT_DEBIT_CREDIT_PRESENTATION,
      balanceDifference: liveReconPreview.totalBalanceDifference,
      reconciliationStatus: liveReconPreview.overallStatus,
      preparedBy: preparedBy.trim() || currentUserName,
      reviewedBy: reviewedBy.trim(),
      entryVerified,
      notes: notes.trim(),
      updatedAt: new Date().toISOString(),
    };

    const existingIdx = dayBookEntries.findIndex(
      (item) => item.id === nextEntry.id || (item.entryDate === selectedDate && item.rowType === 'Day Summary')
    );
    const updated =
      existingIdx >= 0
        ? dayBookEntries.map((item, idx) => (idx === existingIdx ? nextEntry : item))
        : [nextEntry, ...dayBookEntries];

    onUpdateDayBookEntries(updated);
    showToast({
      type: 'success',
      title: `Kontrol Day Book ${selectedDate} Disimpan`,
      message: `Status rekonsiliasi: ${nextEntry.reconciliationStatus} · Verifikasi: ${nextEntry.entryVerified}.`,
    });
  };

  const handleDeleteDayControl = (id: string) => {
    const target = dayBookEntries.find((e) => e.id === id);
    if (isPeriodLocked && target?.entryDate?.startsWith(selectedPeriodKey)) {
      showToast({
        type: 'warning',
        title: `Periode ${selectedPeriodKey} Terkunci`,
        message: 'Catatan Day Book pada periode terkunci tidak dapat dihapus.',
        duration: 5000,
      });
      return;
    }
    onUpdateDayBookEntries(dayBookEntries.filter((e) => e.id !== id));
    showToast({
      type: 'info',
      title: 'Catatan Kontrol Harian Dihapus',
      message: 'Baris kontrol Day Summary berhasil dihapus dari daftar tersimpan.',
    });
  };

  const handleExportMonthlyDayBookCsv = () => {
    const allRows: DayBookEntry[] = [];
    monthlySummary.dailySummaries.forEach((day) => {
      allRows.push(...day.movements, day.summary);
    });
    if (allRows.length === 0) {
      allRows.push(dailyBook.summary);
    }
    const csv = buildDayBookCSV(allRows);
    downloadTextFile(`Day_Book_${selectedPeriodKey}.csv`, csv, 'text/csv;charset=utf-8;');
    showToast({
      type: 'success',
      title: 'CSV Day Book (31 Kolom) Diunduh',
      message: `${allRows.length} baris Movement & Day Summary periode ${selectedPeriodKey} berhasil diekspor.`,
    });
  };

  const statusBadgeClass = (status: string) => {
    if (status === 'Reconciled' || status === 'Done') {
      return 'bg-emerald-100 text-emerald-800 border-emerald-200';
    }
    if (status === 'Needs Review' || status === 'In progress') {
      return 'bg-amber-100 text-amber-800 border-amber-200';
    }
    if (status === 'Unreconciled' || status === 'Blocked') {
      return 'bg-rose-100 text-rose-800 border-rose-200';
    }
    return 'bg-slate-100 text-slate-600 border-slate-200';
  };

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* TOP BAR */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Calendar className="h-4 w-4 text-blue-600 shrink-0" />
          <span className="text-xs font-black text-slate-700 uppercase tracking-wider">
            Tanggal Buku Harian:
          </span>
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => e.target.value && setSelectedDate(e.target.value)}
            className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          <span className="text-[11px] font-mono bg-slate-100 text-slate-600 px-2.5 py-1 rounded-lg">
            {dailyBook.summary.entryNumber} · {dailyBook.movements.length} Mutasi
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold border ${statusBadgeClass(
              liveReconPreview.overallStatus
            )}`}
          >
            Rekonsiliasi: {liveReconPreview.overallStatus}
          </span>
          <button
            type="button"
            onClick={handleExportMonthlyDayBookCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Ekspor CSV Day Book (31 Kolom)</span>
          </button>
        </div>
      </div>

      {/* 3-BOOK OPENING + IN - OUT = CLOSING CARDS */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {[
          {
            key: 'cash',
            title: 'Cash Book (Kas Tunai)',
            icon: Wallet,
            color: 'emerald',
            tracked: dailyBook.hasCashBook,
            open: dailyBook.summary.openingCashBalance,
            inAmt: dailyBook.summary.cashIn,
            outAmt: dailyBook.summary.cashOut,
            close: dailyBook.summary.cashClosingBalance,
            inputVal: countedCashInput,
            setInputVal: setCountedCashInput,
            diff: liveReconPreview.cashDiff,
            status: liveReconPreview.cashStatus,
          },
          {
            key: 'bank',
            title: 'Bank Book (Rekening Bank)',
            icon: Landmark,
            color: 'blue',
            tracked: dailyBook.hasBankBook,
            open: dailyBook.summary.openingBankBalance,
            inAmt: dailyBook.summary.bankIn,
            outAmt: dailyBook.summary.bankOut,
            close: dailyBook.summary.bankClosingBalance,
            inputVal: countedBankInput,
            setInputVal: setCountedBankInput,
            diff: liveReconPreview.bankDiff,
            status: liveReconPreview.bankStatus,
          },
          {
            key: 'digital',
            title: 'Digital Payments Book (E-Wallet)',
            icon: Smartphone,
            color: 'indigo',
            tracked: dailyBook.hasDigitalBook,
            open: dailyBook.summary.openingDigitalBalance,
            inAmt: dailyBook.summary.digitalIn,
            outAmt: dailyBook.summary.digitalOut,
            close: dailyBook.summary.digitalClosingBalance,
            inputVal: countedDigitalInput,
            setInputVal: setCountedDigitalInput,
            diff: liveReconPreview.digitalDiff,
            status: liveReconPreview.digitalStatus,
          },
        ].map((book) => {
          const Icon = book.icon;
          return (
            <div
              key={book.key}
              className="bg-white rounded-2xl border border-slate-200 p-4 shadow-2xs space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="p-2 rounded-xl bg-slate-100 text-slate-700 shrink-0">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h4 className="text-xs font-black text-slate-800 truncate">{book.title}</h4>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-black border shrink-0 ${statusBadgeClass(
                    book.status
                  )}`}
                >
                  {book.status}
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                <div>
                  <span className="text-slate-400 font-bold block text-[10px]">Saldo Awal</span>
                  <span className="font-mono font-bold text-slate-700">
                    {formatterIDR.format(book.open)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-slate-400 font-bold block text-[10px]">Saldo Akhir Buku</span>
                  <span className="font-mono font-black text-slate-900">
                    {formatterIDR.format(book.close)}
                  </span>
                </div>
                <div>
                  <span className="text-emerald-600 font-mono font-bold">
                    +{formatterIDR.format(book.inAmt)}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-rose-600 font-mono font-bold">
                    -{formatterIDR.format(book.outAmt)}
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-500">
                  <span>Saldo Fisik / Mutasi Bank Terhitung</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => book.setInputVal(String(book.close))}
                      className="text-blue-600 hover:underline cursor-pointer"
                      title="Konfirmasi saldo aktual persis sama dengan saldo buku"
                    >
                      Cocok Buku
                    </button>
                    {book.inputVal !== '' && (
                      <button
                        type="button"
                        onClick={() => book.setInputVal('')}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        Kosongkan
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="number"
                  step="0.01"
                  value={book.inputVal}
                  onChange={(e) => book.setInputVal(e.target.value)}
                  placeholder="Kosong = Belum Dihitung (Unknown)"
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <div className="flex items-center justify-between text-[10px]">
                  <span className="text-slate-500">Selisih (Aktual - Buku):</span>
                  <span
                    className={`font-mono font-black ${
                      book.diff === null
                        ? 'text-slate-400'
                        : Math.abs(book.diff) < 0.01
                        ? 'text-emerald-600'
                        : 'text-rose-600'
                    }`}
                  >
                    {book.diff === null
                      ? 'Unknown (Belum Dihitung)'
                      : `${book.diff > 0 ? '+' : ''}${formatterIDR.format(book.diff)}`}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* DAY-END CONTROL SAVE FORM */}
      <form
        onSubmit={handleSaveDayControl}
        className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Baris Kontrol Tutup Hari (Day Summary · {selectedDate})
            </h4>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Status keseluruhan selalu mengikuti buku terburuk. Saldo yang belum dihitung tetap{' '}
              <strong>Unknown</strong> (tidak pernah diisi 0 otomatis).
            </p>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span
              className={`px-2.5 py-1 rounded-full font-bold border ${
                dailyBook.summary.duplicateCheck === 'Checked - Clear'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              Duplikat: {dailyBook.summary.duplicateCheck}
            </span>
            <span className="font-mono font-black text-slate-800 bg-slate-100 px-2.5 py-1 rounded-lg">
              Total Selisih:{' '}
              {liveReconPreview.totalBalanceDifference === null
                ? 'Unknown'
                : `${liveReconPreview.totalBalanceDifference > 0 ? '+' : ''}${formatterIDR.format(
                    liveReconPreview.totalBalanceDifference
                  )}`}
            </span>
          </div>
        </div>

        {!liveGatePreview.canMarkDone && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-1">
            <div className="font-black flex items-center gap-1.5 text-[11px] uppercase">
              <ShieldAlert className="h-3.5 w-3.5 text-amber-600 shrink-0" />
              Syarat Sebelum Menandai Hari &ldquo;Done&rdquo;:
            </div>
            <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
              {liveGatePreview.blockers.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Disiapkan Oleh</span>
            <input
              type="text"
              value={preparedBy}
              onChange={(e) => setPreparedBy(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">Diperiksa Oleh</span>
            <input
              type="text"
              value={reviewedBy}
              onChange={(e) => setReviewedBy(e.target.value)}
              placeholder="Opsional (Reviewer)"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-semibold"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">
              Status Verifikasi Hari
            </span>
            <select
              value={entryVerified}
              onChange={(e) => setEntryVerified(e.target.value as AuditWorkflowStatus)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 font-bold"
            >
              <option value="Not started">Not started</option>
              <option value="In progress">In progress</option>
              <option value="Blocked">Blocked</option>
              <option value="Done" disabled={!liveGatePreview.canMarkDone}>
                Done {!liveGatePreview.canMarkDone ? '(Terkunci — Lengkapi Rekonsiliasi)' : '✓'}
              </option>
              <option value="Cancelled">Cancelled</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[10px] font-bold uppercase text-slate-500">
              Presentasi Debit/Kredit
            </span>
            <input
              type="text"
              value={presentationText}
              onChange={(e) => setPresentationText(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-[11px]"
            />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 items-stretch sm:items-end">
          <label className="flex-1 space-y-1 text-xs">
            <span className="text-[10px] font-bold uppercase text-slate-500">
              Catatan Selisih / Penjelasan Kontrol Harian
            </span>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catat buku mana yang berselisih dan nilai fisik vs bukunya (jangan memanipulasi komponen)..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2"
            />
          </label>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition cursor-pointer shrink-0"
          >
            <Save className="h-4 w-4" />
            <span>Simpan Kontrol Hari Ini</span>
          </button>
        </div>
      </form>

      {/* MOVEMENT ROWS FOR SELECTED DATE */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-blue-600" />
            Pergerakan Harian (Movement Rows · {selectedDate})
          </h4>
          <span className="text-[11px] font-mono text-slate-500">
            {dailyBook.movements.length} transaksi kas/bank/digital
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500 bg-slate-50/70">
                <th className="py-2.5 px-3">No. Entri</th>
                <th className="py-2.5 px-3">Buku</th>
                <th className="py-2.5 px-3">Keterangan &amp; Akun</th>
                <th className="py-2.5 px-3 text-right">Masuk (+)</th>
                <th className="py-2.5 px-3 text-right">Keluar (-)</th>
                <th className="py-2.5 px-3 text-right">Saldo Berjalan</th>
                <th className="py-2.5 px-3 text-center">Cek Duplikat</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {dailyBook.movements.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-400 text-xs">
                    Tidak ada pergerakan kas, bank, atau e-wallet pada tanggal {selectedDate}.
                  </td>
                </tr>
              ) : (
                dailyBook.movements.map((mov) => {
                  const inVal =
                    mov.bookSection === 'Cash Book'
                      ? mov.cashIn
                      : mov.bookSection === 'Bank Book'
                      ? mov.bankIn
                      : mov.digitalIn;
                  const outVal =
                    mov.bookSection === 'Cash Book'
                      ? mov.cashOut
                      : mov.bookSection === 'Bank Book'
                      ? mov.bankOut
                      : mov.digitalOut;
                  const closingVal =
                    mov.bookSection === 'Cash Book'
                      ? mov.cashClosingBalance
                      : mov.bookSection === 'Bank Book'
                      ? mov.bankClosingBalance
                      : mov.digitalClosingBalance;

                  return (
                    <tr key={mov.id} className="hover:bg-slate-50/80">
                      <td className="py-2.5 px-3 font-mono font-bold text-slate-700 whitespace-nowrap">
                        {mov.entryNumber}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-bold text-[10px]">
                          {mov.bookSection}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-800">{mov.narration}</div>
                        <div className="text-[10px] text-slate-400">
                          {mov.party} · Mode: {mov.mode}
                          {mov.sourceDocuments ? ` · Dok: ${mov.sourceDocuments}` : ''}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700">
                        {inVal > 0 ? `+${formatterIDR.format(inVal)}` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-700">
                        {outVal > 0 ? `-${formatterIDR.format(outVal)}` : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-black text-slate-900">
                        {formatterIDR.format(closingVal)}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            mov.duplicateCheck === 'Checked - Clear'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}
                        >
                          {mov.duplicateCheck === 'Checked - Clear' ? 'Clear ✓' : 'Duplikat!'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* MONTHLY DAY SUMMARY TABLE */}
      <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-black uppercase tracking-wider text-slate-700">
            Ringkasan Hari Aktif Periode {selectedPeriodKey} ({monthlySummary.activeDaysCount} Hari)
          </h4>
          <div className="flex flex-wrap gap-2 text-[11px] font-bold">
            <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
              {monthlySummary.reconciledDaysCount} Reconciled
            </span>
            <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
              {monthlySummary.verifiedDoneDaysCount} Done
            </span>
            {monthlySummary.daysWithDuplicatesCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800">
                {monthlySummary.daysWithDuplicatesCount} Hari Ada Duplikat
              </span>
            )}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 text-[10px] font-extrabold uppercase text-slate-500 bg-slate-50/70">
                <th className="py-2 px-3">Tanggal</th>
                <th className="py-2 px-3 text-center">Mutasi</th>
                <th className="py-2 px-3 text-right">Kas Akhir</th>
                <th className="py-2 px-3 text-right">Bank Akhir</th>
                <th className="py-2 px-3 text-right">Digital Akhir</th>
                <th className="py-2 px-3 text-right">Selisih</th>
                <th className="py-2 px-3 text-center">Rekonsiliasi</th>
                <th className="py-2 px-3 text-center">Verifikasi</th>
                <th className="py-2 px-3 text-center">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {monthlySummary.dailySummaries.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-6 text-center text-slate-400">
                    Belum ada transaksi likuid atau kontrol harian pada periode {selectedPeriodKey}.
                  </td>
                </tr>
              ) : (
                monthlySummary.dailySummaries.map((day) => (
                  <tr
                    key={day.date}
                    className={`hover:bg-slate-50 cursor-pointer ${
                      day.date === selectedDate ? 'bg-blue-50/50' : ''
                    }`}
                    onClick={() => setSelectedDate(day.date)}
                  >
                    <td className="py-2 px-3 font-mono font-bold text-slate-800">{day.date}</td>
                    <td className="py-2 px-3 text-center font-mono">{day.movements.length}</td>
                    <td className="py-2 px-3 text-right font-mono">
                      {formatterIDR.format(day.summary.cashClosingBalance)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono">
                      {formatterIDR.format(day.summary.bankClosingBalance)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono">
                      {formatterIDR.format(day.summary.digitalClosingBalance)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono font-bold">
                      {day.summary.balanceDifference === null ||
                      day.summary.balanceDifference === undefined
                        ? 'Unknown'
                        : formatterIDR.format(day.summary.balanceDifference)}
                    </td>
                    <td className="py-2 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadgeClass(
                          day.summary.reconciliationStatus
                        )}`}
                      >
                        {day.summary.reconciliationStatus}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-center">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${statusBadgeClass(
                          day.summary.entryVerified
                        )}`}
                      >
                        {day.summary.entryVerified}
                      </span>
                    </td>
                    <td
                      className="py-2 px-3 text-center"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {day.savedControlEntry && (
                        <button
                          type="button"
                          onClick={() => handleDeleteDayControl(day.savedControlEntry!.id)}
                          title="Hapus kontrol harian tersimpan"
                          className="p-1 text-rose-500 hover:bg-rose-50 rounded cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* DISCLAIMER */}
      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600 flex items-start gap-2">
        <Info className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
        <p>
          <strong>Catatan Kontrol Day Book:</strong> Buku harian ini menyusun posisi Kas, Bank, dan Dompet Digital
          dari transaksi nyata untuk membantu deteksi selisih atau entri ganda. Modul ini merupakan alat pembukuan
          internal dan bukan pengganti rekening koran resmi bank atau opini audit independen.
        </p>
      </div>
    </div>
  );
};
