import React, { useState } from 'react';
import {
  ClosingGateStatus,
  EntriesCompletedStatus,
  MonthlyClosingStatement,
} from '../../../types';
import {
  CLOSING_GATE_FIELDS,
  PERSONAL_CLOSING_GATE_KEYS,
  buildYearEndClosingDraft,
  type MonthlyClosingGateEvaluation,
  type MonthlyClosingLiveSnapshot,
} from '../../../utils/monthlyClosingAudit';

type YearEndClosingDraft = ReturnType<typeof buildYearEndClosingDraft>;
import { formatterIDR } from '../../../utils/formatters';
import {
  AlertTriangle,
  Archive,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Lock,
  RefreshCw,
  ShieldAlert,
  Unlock,
} from 'lucide-react';

export interface ClosingChecklistTabProps {
  selectedPeriodKey: string;
  onSelectPeriodKey: (periodKey: string) => void;
  onShiftSelectedMonth: (delta: number) => void;
  closingForm: MonthlyClosingStatement;
  setClosingForm: React.Dispatch<React.SetStateAction<MonthlyClosingStatement>>;
  liveSnapshot: MonthlyClosingLiveSnapshot;
  gateEval: MonthlyClosingGateEvaluation;
  isSelectedPeriodLocked: boolean;
  isPersonalMode: boolean;
  monthlyClosings: MonthlyClosingStatement[];
  yearEndClosing: YearEndClosingDraft;
  canPostYearEndClosing: boolean;
  onRefreshSnapshotFigures: () => void;
  onMarkAllGatesVerified: () => void;
  onSaveDraftClosing: () => void;
  onCloseAndLockPeriod: () => void;
  onReopenPeriod: (reason: string) => boolean;
  onPostYearEndClosing: () => void;
  onExportClosingPackPdf: () => void;
  onExportClosingCsv: () => void;
}

export const ClosingChecklistTab: React.FC<ClosingChecklistTabProps> = ({
  selectedPeriodKey,
  onSelectPeriodKey,
  onShiftSelectedMonth,
  closingForm,
  setClosingForm,
  liveSnapshot,
  gateEval,
  isSelectedPeriodLocked,
  isPersonalMode,
  monthlyClosings,
  yearEndClosing,
  canPostYearEndClosing,
  onRefreshSnapshotFigures,
  onMarkAllGatesVerified,
  onSaveDraftClosing,
  onCloseAndLockPeriod,
  onReopenPeriod,
  onPostYearEndClosing,
  onExportClosingPackPdf,
  onExportClosingCsv,
}) => {
  const [showCorporateGatesInPersonal, setShowCorporateGatesInPersonal] = useState<boolean>(false);
  const [showReopenBox, setShowReopenBox] = useState<boolean>(false);
  const [reopenReasonInput, setReopenReasonInput] = useState<string>('');

  const handleConfirmReopen = () => {
    const ok = onReopenPeriod(reopenReasonInput);
    if (ok) {
      setShowReopenBox(false);
      setReopenReasonInput('');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-emerald-700 shrink-0" />
          <span className="text-xs font-black text-slate-700">Periode Tutup Buku:</span>
          <button
            type="button"
            onClick={() => {
              setShowReopenBox(false);
              onShiftSelectedMonth(-1);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            &larr;
          </button>
          <input
            type="month"
            value={selectedPeriodKey}
            onChange={(e) => {
              if (e.target.value) {
                setShowReopenBox(false);
                onSelectPeriodKey(e.target.value);
              }
            }}
            className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="button"
            onClick={() => {
              setShowReopenBox(false);
              onShiftSelectedMonth(1);
            }}
            className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            &rarr;
          </button>
          <span className="text-xs font-mono text-slate-600 bg-slate-100 px-2.5 py-1 rounded-md">
            {closingForm.closingNumber} · {liveSnapshot.periodStart} s.d. {liveSnapshot.periodEnd}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!isSelectedPeriodLocked && (
            <button
              type="button"
              onClick={onRefreshSnapshotFigures}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold cursor-pointer"
            >
              <RefreshCw className="h-3.5 w-3.5 text-blue-600" />
              <span>Sinkronkan Angka</span>
            </button>
          )}
          <button
            type="button"
            onClick={onExportClosingPackPdf}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold cursor-pointer"
          >
            <FileText className="h-3.5 w-3.5" />
            <span>Ekspor PDF Paket</span>
          </button>
          <button
            type="button"
            onClick={onExportClosingCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            <span>Ekspor CSV (32 Kolom)</span>
          </button>
        </div>
      </div>

      {isSelectedPeriodLocked ? (
        <div className="bg-emerald-50 border border-emerald-300 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-emerald-700 text-white rounded-lg shrink-0">
              <Lock className="h-4 w-4" />
            </div>
            <div className="space-y-0.5">
              <div className="text-xs font-black text-emerald-950">
                Periode {closingForm.closingNumber} Ditutup &amp; Terkunci (Done)
              </div>
              <p className="text-xs text-emerald-800">
                Ditutup pada{' '}
                <span className="font-mono font-bold">{closingForm.closingDate || '-'}</span> oleh{' '}
                <strong>{closingForm.preparedBy}</strong>
                {closingForm.reviewedBy ? ` · Ditinjau oleh ${closingForm.reviewedBy}` : ''}.
                Penambahan/penghapusan transaksi bertanggal {closingForm.periodStart} s.d.{' '}
                {closingForm.periodEnd} kini diblokir otomatis.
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
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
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
              Rekonsiliasi Dompet: {liveSnapshot.trialBalanceBalanced ? 'Cocok' : 'Ada Selisih'}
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
              Cakupan Bukti Dokumen: {liveSnapshot.documentCoveragePct}% (
              {liveSnapshot.periodDocumentCount} dok)
            </span>
          </div>
          <button
            type="button"
            onClick={onMarkAllGatesVerified}
            className="text-xs font-bold text-blue-700 hover:underline cursor-pointer shrink-0"
          >
            Tandai Semua Gerbang &ldquo;Yes&rdquo; (Jika Sudah Dicek)
          </button>
        </div>
      )}

      {showReopenBox && isSelectedPeriodLocked && (
        <div className="bg-amber-50 border border-amber-300 rounded-xl p-4 space-y-3">
          <div className="text-xs font-black text-amber-900 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-700" />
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
              onClick={handleConfirmReopen}
              className="px-4 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer"
            >
              Buka Kunci &amp; Catat Alasan
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <div className="text-xs font-bold text-slate-600">Pendapatan Periode</div>
          <div className="text-sm font-black font-mono tabular-nums text-emerald-700 mt-1">
            {formatterIDR.format(isSelectedPeriodLocked ? closingForm.revenue : liveSnapshot.revenue)}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">{liveSnapshot.periodTxCount} transaksi</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <div className="text-xs font-bold text-slate-600">Surplus / Laba Bersih</div>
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
          <div className="text-xs font-mono text-slate-500 mt-0.5">
            MoM: {liveSnapshot.momNetProfitDelta >= 0 ? '+' : ''}
            {formatterIDR.format(liveSnapshot.momNetProfitDelta)}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <div className="text-xs font-bold text-slate-600">Penyusutan Tercatat</div>
          <div className="text-sm font-black font-mono tabular-nums text-slate-800 mt-1">
            {formatterIDR.format(
              isSelectedPeriodLocked
                ? closingForm.depreciationRecorded
                : liveSnapshot.depreciationRecorded
            )}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Akrual bunga: {formatterIDR.format(liveSnapshot.accruedInterestRecorded)}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <div className="text-xs font-bold text-slate-600">Utang &amp; Tagihan</div>
          <div className="text-sm font-black font-mono tabular-nums text-rose-700 mt-1">
            {formatterIDR.format(
              isSelectedPeriodLocked
                ? closingForm.payablesOutstanding
                : liveSnapshot.payablesOutstanding
            )}
          </div>
          <div className="text-xs text-slate-500 mt-0.5">
            Jangka pendek: {formatterIDR.format(liveSnapshot.shortTermPayables)}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <div className="text-xs font-bold text-slate-600">Modal Kerja Likuid</div>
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
          <div className="text-xs text-slate-500 mt-0.5">Kas likuid − kewajiban pendek</div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-3.5 shadow-2xs">
          <div className="text-xs font-bold text-slate-600">Arus Kas Periode</div>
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
          <div className="text-xs text-slate-500 mt-0.5">
            Kas akhir: {formatterIDR.format(liveSnapshot.liquidCash)}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-sm font-black text-slate-800">
                Gerbang Rekonsiliasi &amp; Kelengkapan Tutup Buku
              </h3>
              <p className="text-xs text-slate-500">
                Jawab setiap gerbang secara berurutan. Periode tidak dapat ditutup (&ldquo;Done&rdquo;)
                bila ada gerbang yang masih Pending/No.
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <label
                htmlFor="nw-closing-entries-completed"
                className="text-xs font-extrabold text-slate-600"
              >
                Entries Completed:
              </label>
              <select
                id="nw-closing-entries-completed"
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
                      <p className="text-xs text-slate-500 mt-0.5 leading-snug">{gate.helper}</p>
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
                          className={`px-2 py-1 rounded-md text-xs font-extrabold border transition cursor-pointer disabled:cursor-not-allowed ${
                            val === opt
                              ? opt === 'Yes'
                                ? 'bg-emerald-700 text-white border-emerald-700'
                                : opt === 'No'
                                ? 'bg-rose-700 text-white border-rose-700'
                                : 'bg-amber-700 text-white border-amber-700'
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
            <div className="pt-2 flex items-center justify-between text-xs text-slate-500 border-t border-slate-100">
              <span>
                Menampilkan 6 gerbang tutup buku pribadi (TDS, Piutang Usaha, Akrual &amp; Pihak
                Ketiga opsional di Mode Personal).
              </span>
              <button
                type="button"
                onClick={() => setShowCorporateGatesInPersonal((prev) => !prev)}
                className="font-bold text-blue-600 hover:text-blue-800 cursor-pointer shrink-0 ml-2"
              >
                {showCorporateGatesInPersonal
                  ? 'Ringkas ke 6 Gerbang Pribadi'
                  : 'Tampilkan Semua 12 Gerbang'}
              </button>
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs flex flex-col justify-between space-y-4">
          <div className="space-y-3.5">
            <h3 className="text-sm font-black text-slate-800 border-b border-slate-100 pb-2.5">
              Analisis Posisi &amp; Otorisasi Tutup Buku
            </h3>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label
                  htmlFor="nw-closing-open-adjustments"
                  className="text-xs font-extrabold text-slate-600 block"
                >
                  Open Adjustments
                </label>
                <input
                  id="nw-closing-open-adjustments"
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
                <span className="text-xs text-slate-500 block">
                  Deteksi sistem: {liveSnapshot.suggestedOpenAdjustments} tertunda
                </span>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="nw-closing-receivables"
                  className="text-xs font-extrabold text-slate-600 block"
                >
                  Piutang Terbuka (Rp)
                </label>
                <input
                  id="nw-closing-receivables"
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
                <label
                  htmlFor="nw-closing-prepared-by"
                  className="text-xs font-extrabold text-slate-600 block"
                >
                  Prepared By (Penyusun) *
                </label>
                <input
                  id="nw-closing-prepared-by"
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
                <label
                  htmlFor="nw-closing-reviewed-by"
                  className="text-xs font-extrabold text-slate-600 block"
                >
                  Reviewed By (Peninjau)
                </label>
                <input
                  id="nw-closing-reviewed-by"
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
                <span className="text-xs font-extrabold text-slate-600">
                  Ringkasan Posisi Keuangan (Financial Position) *
                </span>
                {!isSelectedPeriodLocked && (
                  <button
                    type="button"
                    onClick={() =>
                      setClosingForm((prev) => ({
                        ...prev,
                        financialPosition: liveSnapshot.suggestedFinancialPosition,
                      }))
                    }
                    className="text-xs font-bold text-blue-700 hover:underline cursor-pointer"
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
                placeholder="Tuliskan penilaian 1-2 kalimat mengenai solvabilitas, likuiditas, dan pergerakan dibanding bulan lalu..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 disabled:opacity-60"
              />
            </div>

            <div className="space-y-1">
              <label
                htmlFor="nw-closing-notes"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Catatan Penutupan / Hal Terbuka (Notes)
              </label>
              <textarea
                id="nw-closing-notes"
                rows={2}
                disabled={isSelectedPeriodLocked}
                value={closingForm.notes}
                onChange={(e) => setClosingForm((prev) => ({ ...prev, notes: e.target.value }))}
                placeholder="Catat penyesuaian, dokumen menyusul, atau pengecualian periode ini..."
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 disabled:opacity-60"
              />
            </div>

            {!isSelectedPeriodLocked && !gateEval.canClose && (
              <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 space-y-1.5">
                <div className="text-xs font-black text-amber-900 flex items-center gap-1.5">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-700 shrink-0" />
                  <span>Penghalang Tutup Buku ({gateEval.blockers.length})</span>
                </div>
                <ul className="text-xs text-amber-800 space-y-0.5 list-disc pl-4 max-h-28 overflow-y-auto">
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
                onClick={onSaveDraftClosing}
                className="w-full py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-extrabold transition cursor-pointer"
              >
                Simpan Progres Draft
              </button>
              <button
                type="button"
                disabled={!gateEval.canClose}
                onClick={onCloseAndLockPeriod}
                className="w-full py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:bg-slate-300 disabled:text-slate-500 text-white text-xs font-black transition cursor-pointer disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-xs"
              >
                <Lock className="h-3.5 w-3.5" />
                <span>Tutup &amp; Kunci Periode {closingForm.closingNumber} (Done)</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-xs font-black text-slate-800">
            Riwayat Register Tutup Buku ({monthlyClosings.length} Periode)
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 text-xs font-black uppercase text-slate-600 border-b border-slate-200">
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
                  <td colSpan={8} className="px-4 py-6 text-center text-slate-500">
                    Belum ada periode yang disimpan. Lengkapi gerbang di atas lalu simpan atau tutup
                    periode pertama Anda.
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
                    <td className="px-4 py-2.5 font-mono font-bold text-slate-800">
                      {mc.closingNumber}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">
                      {mc.periodStart} - {mc.periodEnd}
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
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-xs font-black ${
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
                    <td className="px-4 py-2.5 font-mono text-slate-600">
                      {mc.closingDate || '-'}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onSelectPeriodKey(mc.periodKey)}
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

      <div className="bg-white rounded-xl border border-blue-200 shadow-xs p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-xs font-black text-slate-900 flex items-center gap-1.5">
              <Archive className="h-4 w-4 text-blue-700" />
              Penutupan Buku Akhir Tahun Fiskal (Year-End Closing · FY {yearEndClosing.fiscalYear})
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Mengarsipkan akumulasi Pemasukan &amp; Pengeluaran berbasis Master Kategori tahun{' '}
              {yearEndClosing.fiscalYear} ke Saldo Ekuitas Ditahan.
            </p>
          </div>
          {yearEndClosing.alreadyClosed ? (
            <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 text-xs font-black shrink-0">
              <CheckCircle2 className="h-3.5 w-3.5" />
              FY {yearEndClosing.fiscalYear} Sudah Ditutup
            </span>
          ) : (
            <button
              type="button"
              disabled={!canPostYearEndClosing || !yearEndClosing.closingEntryTransaction}
              onClick={onPostYearEndClosing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white text-xs font-black cursor-pointer disabled:cursor-not-allowed shrink-0"
            >
              <Lock className="h-3.5 w-3.5" />
              Posting Tutup Buku FY {yearEndClosing.fiscalYear}
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-600">Pemasukan Tahunan</div>
            <div className="text-sm font-black font-mono text-emerald-700 mt-0.5">
              {formatterIDR.format(yearEndClosing.totalRevenue)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div className="text-xs font-bold text-slate-600">
              Pengeluaran &amp; Non-Kas Tahunan
            </div>
            <div className="text-sm font-black font-mono text-rose-700 mt-0.5">
              {formatterIDR.format(yearEndClosing.totalExpense)}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200">
            <div className="text-xs font-bold text-blue-700">
              Surplus / Defisit ke Ekuitas Ditahan
            </div>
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
  );
};
