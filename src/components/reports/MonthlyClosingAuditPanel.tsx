import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Account,
  AppUiMode,
  AuditPreparationItem,
  Debt,
  FixedAsset,
  InvestmentAsset,
  MonthlyClosingStatement,
  SourceDocumentRecord,
  Transaction,
} from '../../types';
import { CategoryNode } from '../../categoryHierarchy';
import { MasterReferenceCatalog } from '../../utils/masterReferenceCatalog';
import { exportMonthlyClosingPackPDF } from '../../utils/exportFinancialReports';
import {
  buildAuditPreparationCSV,
  buildClosingNumber,
  buildMonthlyClosingCSV,
  buildSourceDocumentsCSV,
  buildYearEndClosingDraft,
  computeMonthlyClosingSnapshot,
  createDraftMonthlyClosing,
  downloadTextFile,
  evaluateMonthlyClosingGates,
  getPeriodBounds,
  summarizeAuditReadiness,
} from '../../utils/monthlyClosingAudit';
import { toLocalYYYYMMDD } from '../../utils/accountingEngine';
import { formatterIDR } from '../../utils/formatters';
import { showToast } from '../../utils/toast';
import {
  ClipboardCheck,
  Download,
  FileCheck2,
  FileText,
  FolderOpen,
  Lock,
  ShieldCheck,
} from 'lucide-react';
import { ClosingChecklistTab } from './closing/ClosingChecklistTab';
import { SourceDocumentsTab } from './closing/SourceDocumentsTab';
import { AuditPreparationTab } from './closing/AuditPreparationTab';

interface MonthlyClosingAuditPanelProps {
  transactions: Transaction[];
  accounts: Account[];
  debts: Debt[];
  investments: InvestmentAsset[];
  fixedAssets: FixedAsset[];
  masterCategories?: CategoryNode[];
  referenceCatalog?: MasterReferenceCatalog;
  currentUserName?: string;
  monthlyClosings: MonthlyClosingStatement[];
  sourceDocuments: SourceDocumentRecord[];
  auditPreparationItems: AuditPreparationItem[];
  onUpdateMonthlyClosings: (next: MonthlyClosingStatement[]) => void;
  onUpdateSourceDocuments: (next: SourceDocumentRecord[]) => void;
  onUpdateAuditPreparationItems: (next: AuditPreparationItem[]) => void;
  onPostAuditJournalTransaction?: (tx: Omit<Transaction, 'id'>) => boolean;
  uiMode?: AppUiMode;
  onChangeUiMode?: (mode: AppUiMode) => void;
}

type AuditSubTab = 'closing' | 'documents' | 'audit-prep';

export const MonthlyClosingAuditPanel: React.FC<MonthlyClosingAuditPanelProps> = ({
  transactions,
  accounts,
  debts,
  investments,
  fixedAssets,
  masterCategories,
  referenceCatalog,
  currentUserName = 'Pengguna',
  monthlyClosings,
  sourceDocuments,
  auditPreparationItems,
  onUpdateMonthlyClosings,
  onUpdateSourceDocuments,
  onUpdateAuditPreparationItems,
  onPostAuditJournalTransaction,
  uiMode = 'advanced',
  onChangeUiMode,
}) => {
  const isPersonalMode = uiMode === 'personal';
  const todayStr = toLocalYYYYMMDD();
  const defaultPeriodKey = todayStr.slice(0, 7);
  const defaultFiscalYear = todayStr.slice(0, 4);

  const [activeSubTab, setActiveSubTab] = useState<AuditSubTab>('closing');
  const [selectedPeriodKey, setSelectedPeriodKey] = useState<string>(defaultPeriodKey);

  const liveSnapshot = useMemo(
    () =>
      computeMonthlyClosingSnapshot({
        periodKey: selectedPeriodKey,
        transactions,
        accounts,
        debts,
        investments,
        fixedAssets,
        masterCategories,
        sourceDocuments,
      }),
    [selectedPeriodKey, transactions, accounts, debts, investments, fixedAssets, masterCategories, sourceDocuments]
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

  const closingSyncInputsRef = useRef({
    liveSnapshot,
    savedClosingForPeriod,
    currentUserName,
  });
  closingSyncInputsRef.current = {
    liveSnapshot,
    savedClosingForPeriod,
    currentUserName,
  };

  useEffect(() => {
    const {
      liveSnapshot: latestSnapshot,
      savedClosingForPeriod: latestSaved,
      currentUserName: latestUserName,
    } = closingSyncInputsRef.current;
    if (latestSaved) {
      setClosingForm({ ...latestSaved });
    } else {
      setClosingForm(
        createDraftMonthlyClosing({
          periodKey: latestSnapshot.periodKey,
          snapshot: latestSnapshot,
          preparedBy: latestUserName,
        })
      );
    }
  }, [liveSnapshot.periodKey, savedClosingForPeriod?.id, savedClosingForPeriod?.updatedAt]);

  const isSelectedPeriodLocked =
    closingForm.status === 'Done' && closingForm.isPeriodLocked !== false;

  const selectedFiscalYear = liveSnapshot.periodKey.slice(0, 4);
  const yearEndClosing = useMemo(
    () =>
      buildYearEndClosingDraft({
        fiscalYear: selectedFiscalYear,
        transactions,
        accounts,
        debts,
        masterCategories,
      }),
    [selectedFiscalYear, transactions, accounts, debts, masterCategories]
  );

  const gateEval = useMemo(
    () =>
      evaluateMonthlyClosingGates(closingForm, {
        mode: uiMode,
        trialBalanceBalanced: liveSnapshot.trialBalanceBalanced,
      }),
    [closingForm, uiMode, liveSnapshot.trialBalanceBalanced]
  );

  const auditSummary = useMemo(
    () => summarizeAuditReadiness(auditPreparationItems, todayStr),
    [auditPreparationItems, todayStr]
  );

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

  const handlePostYearEndClosing = () => {
    if (!onPostAuditJournalTransaction || !yearEndClosing.closingEntryTransaction) return;
    const ok = onPostAuditJournalTransaction(yearEndClosing.closingEntryTransaction);
    if (ok) {
      showToast({
        type: 'success',
        title: `Penutupan Buku Akhir Tahun FY ${yearEndClosing.fiscalYear} Diposting`,
        message: `Surplus/Defisit bersih (${formatterIDR.format(yearEndClosing.netSurplus)}) telah diarsipkan ke Saldo Ekuitas Ditahan.`,
        duration: 5000,
      });
    }
  };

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
      title: 'Angka Kategori & Neraca Disinkronkan',
      message: `Angka periode ${liveSnapshot.periodKey} diperbarui dari rekap kategori & neraca terbaru.`,
    });
  };

  const handleSaveDraftClosing = () => {
    const nextStatus = closingForm.entriesCompleted === 'Blocked' ? 'Blocked' : 'In progress';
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
      message: `Progres tutup buku ${record.closingNumber} (${gateEval.passedGates}/${gateEval.totalGates} syarat terpenuhi) tersimpan otomatis.`,
    });
  };

  const handleCloseAndLockPeriod = () => {
    const freshEval = evaluateMonthlyClosingGates(closingForm, {
      mode: uiMode,
      trialBalanceBalanced: liveSnapshot.trialBalanceBalanced,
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

  const handleReopenPeriod = (reason: string): boolean => {
    const cleanReason = reason.trim();
    if (cleanReason.length < 5) {
      showToast({
        type: 'warning',
        title: 'Alasan Audit Wajib Diisi',
        message: 'Tuliskan alasan pembukaan kembali periode minimal 5 karakter untuk jejak audit.',
      });
      return false;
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
    showToast({
      type: 'info',
      title: `Periode ${reopened.closingNumber} Dibuka Kembali`,
      message: 'Kunci periode dilepas sementara dan alasan dicatat di catatan audit.',
    });
    return true;
  };

  const handleMarkAllGatesVerified = () => {
    if (isSelectedPeriodLocked) return;
    if (!liveSnapshot.trialBalanceBalanced) {
      showToast({
        type: 'warning',
        title: 'Rekonsiliasi Dompet Belum Cocok',
        message: 'Perbaiki selisih saldo dompet atau anomali transaksi sebelum menandai gerbang selesai.',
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

  const handleExportClosingCsv = () => {
    const listToExport = monthlyClosings.length > 0 ? monthlyClosings : [closingForm];
    const csv = buildMonthlyClosingCSV(listToExport);
    downloadTextFile(
      `monthly-closing-statements-${todayStr}.csv`,
      '\uFEFF' + csv,
      'text/csv;charset=utf-8;'
    );
  };

  const handleExportDocsCsv = () => {
    const csv = buildSourceDocumentsCSV(sourceDocuments);
    downloadTextFile(
      `source-document-filing-${todayStr}.csv`,
      '\uFEFF' + csv,
      'text/csv;charset=utf-8;'
    );
  };

  const handleExportAuditCsv = () => {
    const csv = buildAuditPreparationCSV(auditPreparationItems, todayStr);
    downloadTextFile(
      `audit-preparation-checklist-${todayStr}.csv`,
      '\uFEFF' + csv,
      'text/csv;charset=utf-8;'
    );
  };

  const handleExportFullAuditPackJson = () => {
    const pack = {
      exportedAt: new Date().toISOString(),
      periodFocused: liveSnapshot.periodKey,
      preparedBy: currentUserName,
      livePeriodSnapshot: liveSnapshot,
      monthlyClosings,
      sourceDocuments,
      auditPreparation: {
        summary: auditSummary,
        items: auditPreparationItems,
      },
      disclaimer:
        'Paket ini mengompilasi pembukuan personal (Tutup Buku Bulanan, Arsip Dokumen Sumber, dan Daftar Persiapan Pajak/Audit Pribadi). Bukan merupakan opini audit independen atau pelaporan SPT resmi.',
    };
    downloadTextFile(
      `paket-tutup-buku-personal-${liveSnapshot.periodKey}.json`,
      JSON.stringify(pack, null, 2),
      'application/json;charset=utf-8;'
    );
    showToast({
      type: 'success',
      title: 'Paket Tutup Buku JSON Diunduh',
      message: `Paket tutup buku periode ${liveSnapshot.periodKey} berhasil diekspor.`,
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

  const shiftSelectedMonth = (delta: number) => {
    const { periodKey } = getPeriodBounds(selectedPeriodKey);
    const [y, m] = periodKey.split('-').map(Number);
    const dt = new Date(y, m - 1 + delta, 1);
    setSelectedPeriodKey(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`);
  };

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="bg-slate-900 rounded-xl p-6 text-white shadow-xs border border-slate-700/60 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-bold">
                <ShieldCheck className="h-3.5 w-3.5" />
                Tutup Buku &amp; Arsip Pribadi
              </span>
              <span className="text-xs font-mono text-slate-300">
                Tersimpan di Cloud · Kunci Periode Aktif
              </span>
            </div>
            <h2 className="text-xl font-black tracking-tight flex items-center gap-2.5">
              <ClipboardCheck className="h-6 w-6 text-emerald-400 shrink-0" />
              <span>Tutup Buku Bulanan &amp; Arsip Dokumen</span>
            </h2>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              Periksa saldo dompet dan lengkapi daftar periksa bulanan sebelum mengunci periode,
              simpan arsip bukti transaksi, lalu unduh ringkasannya kapan saja.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleExportClosingPackPdf}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white hover:bg-slate-100 text-slate-900 text-xs font-black transition cursor-pointer shadow-xs"
            >
              <FileText className="h-4 w-4 text-rose-700" />
              <span>Unduh PDF Tutup Buku</span>
            </button>
            <button
              type="button"
              onClick={handleExportFullAuditPackJson}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black transition cursor-pointer shadow-xs"
            >
              <Download className="h-4 w-4" />
              <span>Paket Audit (JSON)</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-3">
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
              <Lock
                className={`h-4 w-4 shrink-0 ${
                  activeSubTab === 'closing' ? 'text-emerald-700' : 'text-emerald-400'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-black truncate">
                  {isPersonalMode ? '1. Tutup Buku Pribadi' : '1. Tutup Buku'}
                </div>
                <div
                  className={`text-xs truncate ${
                    activeSubTab === 'closing' ? 'text-slate-600' : 'text-slate-300'
                  }`}
                >
                  {isPersonalMode ? '6 Gerbang Pribadi & Lock' : '12 Gerbang & Lock'}
                </div>
              </div>
            </div>
            <span
              className={`px-1.5 py-0.5 rounded-md text-xs font-black font-mono shrink-0 ${
                activeSubTab === 'closing'
                  ? 'bg-emerald-100 text-emerald-800'
                  : 'bg-white/10 text-emerald-300'
              }`}
            >
              {closedPeriodsCount}
            </span>
          </button>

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
              <FolderOpen
                className={`h-4 w-4 shrink-0 ${
                  activeSubTab === 'documents' ? 'text-blue-700' : 'text-blue-300'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-black truncate">
                  {isPersonalMode ? '2. Arsip Bukti' : '2. Arsip Dokumen'}
                </div>
                <div
                  className={`text-xs truncate ${
                    activeSubTab === 'documents' ? 'text-slate-600' : 'text-slate-300'
                  }`}
                >
                  YYYY/MM/PARTY
                </div>
              </div>
            </div>
            <span
              className={`px-1.5 py-0.5 rounded-md text-xs font-black font-mono shrink-0 ${
                activeSubTab === 'documents'
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-white/10 text-blue-300'
              }`}
            >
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
              <FileCheck2
                className={`h-4 w-4 shrink-0 ${
                  activeSubTab === 'audit-prep' ? 'text-blue-700' : 'text-blue-300'
                }`}
              />
              <div className="min-w-0">
                <div className="text-xs font-black truncate">
                  {isPersonalMode ? '3. Checklist Audit' : '3. Paket Audit'}
                </div>
                <div
                  className={`text-xs truncate ${
                    activeSubTab === 'audit-prep' ? 'text-slate-600' : 'text-slate-300'
                  }`}
                >
                  10 Seksi &amp; Query
                </div>
              </div>
            </div>
            <span
              className={`px-1.5 py-0.5 rounded-md text-xs font-black font-mono shrink-0 ${
                activeSubTab === 'audit-prep'
                  ? 'bg-blue-100 text-blue-800'
                  : 'bg-white/10 text-blue-300'
              }`}
            >
              {auditSummary.readinessPct}%
            </span>
          </button>
        </div>

        {isPersonalMode && onChangeUiMode && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs text-slate-300">
            <span>
              <strong>Mode Personal Ringkas aktif:</strong> Fokus pada Tutup Buku Pribadi, Arsip
              Bukti &amp; Checklist Audit.
            </span>
            <button
              type="button"
              onClick={() => onChangeUiMode('advanced')}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-emerald-300 font-bold transition cursor-pointer shrink-0 self-start sm:self-auto"
            >
              <span>Tampilkan Semua 12 Gerbang Audit (Mode Lengkap) &rarr;</span>
            </button>
          </div>
        )}
      </div>

      {activeSubTab === 'closing' && (
        <ClosingChecklistTab
          selectedPeriodKey={selectedPeriodKey}
          onSelectPeriodKey={setSelectedPeriodKey}
          onShiftSelectedMonth={shiftSelectedMonth}
          closingForm={closingForm}
          setClosingForm={setClosingForm}
          liveSnapshot={liveSnapshot}
          gateEval={gateEval}
          isSelectedPeriodLocked={isSelectedPeriodLocked}
          isPersonalMode={isPersonalMode}
          monthlyClosings={monthlyClosings}
          yearEndClosing={yearEndClosing}
          canPostYearEndClosing={Boolean(onPostAuditJournalTransaction)}
          onRefreshSnapshotFigures={handleRefreshSnapshotFigures}
          onMarkAllGatesVerified={handleMarkAllGatesVerified}
          onSaveDraftClosing={handleSaveDraftClosing}
          onCloseAndLockPeriod={handleCloseAndLockPeriod}
          onReopenPeriod={handleReopenPeriod}
          onPostYearEndClosing={handlePostYearEndClosing}
          onExportClosingPackPdf={handleExportClosingPackPdf}
          onExportClosingCsv={handleExportClosingCsv}
        />
      )}

      {activeSubTab === 'documents' && (
        <SourceDocumentsTab
          todayStr={todayStr}
          defaultFiscalYear={defaultFiscalYear}
          selectedPeriodKey={selectedPeriodKey}
          periodKeyLabel={liveSnapshot.periodKey}
          documentCoveragePct={liveSnapshot.documentCoveragePct}
          currentUserName={currentUserName}
          transactions={transactions}
          sourceDocuments={sourceDocuments}
          referenceCatalog={referenceCatalog}
          onUpdateSourceDocuments={onUpdateSourceDocuments}
          onExportDocsCsv={handleExportDocsCsv}
        />
      )}

      {activeSubTab === 'audit-prep' && (
        <AuditPreparationTab
          todayStr={todayStr}
          defaultFiscalYear={defaultFiscalYear}
          currentUserName={currentUserName}
          auditPreparationItems={auditPreparationItems}
          auditSummary={auditSummary}
          sourceDocuments={sourceDocuments}
          referenceCatalog={referenceCatalog}
          onUpdateAuditPreparationItems={onUpdateAuditPreparationItems}
          onExportAuditCsv={handleExportAuditCsv}
        />
      )}
    </div>
  );
};
