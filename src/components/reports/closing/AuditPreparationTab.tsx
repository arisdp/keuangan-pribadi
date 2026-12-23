import React, { useMemo, useState } from 'react';
import {
  AuditPreparationItem,
  AuditWorkflowStatus,
  SourceDocumentRecord,
} from '../../../types';
import {
  DEFAULT_AUDIT_SECTIONS,
  MasterReferenceCatalog,
} from '../../../utils/masterReferenceCatalog';
import {
  computeAuditDaysPending,
  createStandardPersonalAuditChecklist,
  validateAuditItemCompletion,
  type AuditReadinessSummary,
} from '../../../utils/monthlyClosingAudit';
import { showToast } from '../../../utils/toast';
import {
  BookOpen,
  Check,
  CheckCircle2,
  Edit2,
  FileSpreadsheet,
  FileText,
  Plus,
  Trash2,
  X,
} from 'lucide-react';

export interface AuditPreparationTabProps {
  todayStr: string;
  defaultFiscalYear: string;
  currentUserName: string;
  auditPreparationItems: AuditPreparationItem[];
  auditSummary: AuditReadinessSummary;
  sourceDocuments: SourceDocumentRecord[];
  referenceCatalog?: MasterReferenceCatalog;
  onUpdateAuditPreparationItems: (next: AuditPreparationItem[]) => void;
  onExportAuditCsv: () => void;
}

export const AuditPreparationTab: React.FC<AuditPreparationTabProps> = ({
  todayStr,
  defaultFiscalYear,
  currentUserName,
  auditPreparationItems,
  auditSummary,
  sourceDocuments,
  referenceCatalog,
  onUpdateAuditPreparationItems,
  onExportAuditCsv,
}) => {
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
  const [auditSection, setAuditSection] = useState<string>(
    auditSectionOptions[0] || 'Financial Information'
  );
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
      (t) =>
        !existingIds.has(t.id) &&
        !existingKeys.has(`${t.periodCovered}::${t.auditItem.toLowerCase()}`)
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
      auditAdjRequired === 'No'
        ? 'Not Required'
        : auditAdjusted === 'Not Required'
        ? 'No'
        : auditAdjusted;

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
      daysPending: computeAuditDaysPending(
        auditRequestedDate || todayStr,
        auditReceivedDate || undefined,
        todayStr
      ),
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
      message: `"${record.auditItem}" (${record.section}) tersimpan di daftar periksa.`,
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

  const filteredAuditItems = useMemo(
    () =>
      auditPreparationItems.filter((item) => {
        if (auditSectionFilter !== 'ALL' && item.section !== auditSectionFilter) return false;
        if (auditStatusFilter !== 'ALL' && item.status !== auditStatusFilter) return false;
        return true;
      }),
    [auditPreparationItems, auditSectionFilter, auditStatusFilter]
  );

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1">
            <h3 className="text-sm font-black text-slate-800 flex items-center gap-2">
              <BookOpen className="h-4 w-4 text-blue-700" />
              <span>Kesiapan Berkas Audit Pribadi (10 Seksi Standar)</span>
            </h3>
            <p className="text-xs text-slate-600">
              Susun berkas secara bertahap sepanjang tahun. Dokumen permanen &amp; pajak harus
              berupa dokumen asli yang berlaku, bukan sekadar tangkapan layar.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              type="number"
              min={2020}
              max={2099}
              value={auditFiscalYear}
              onChange={(e) => setAuditFiscalYear(e.target.value)}
              className="w-20 bg-slate-50 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs font-mono font-bold text-slate-800"
            />
            <button
              type="button"
              onClick={handleLoadStandardAuditTemplate}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-black cursor-pointer"
            >
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span>Muat Template 10 Seksi (FY {auditFiscalYear})</span>
            </button>
            <button
              type="button"
              onClick={onExportAuditCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold cursor-pointer"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Ekspor CSV (19 Kolom)</span>
            </button>
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs font-bold">
            <span className="text-slate-600">
              Kelengkapan Berkas: {auditSummary.done} / {auditSummary.total} item selesai
            </span>
            <span className="font-mono text-blue-700 font-black tabular-nums">
              {auditSummary.readinessPct}%
            </span>
          </div>
          <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-emerald-700 transition-all duration-300"
              style={{ width: `${auditSummary.readinessPct}%` }}
            />
          </div>
          <div className="flex flex-wrap gap-2 pt-1 text-xs">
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

        {auditSummary.bySection.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setAuditSectionFilter('ALL')}
              className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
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
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border cursor-pointer ${
                  auditSectionFilter === sec.section
                    ? 'bg-blue-600 text-white border-blue-600'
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
        <form
          onSubmit={handleSaveAuditItem}
          className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
              <FileText className="h-4 w-4 text-blue-700" />
              <span>{editingAuditId ? 'Edit Item Berkas Audit' : 'Tambah Item Berkas Audit'}</span>
            </h4>
            {editingAuditId && (
              <button
                type="button"
                onClick={resetAuditForm}
                className="text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="space-y-1">
            <label htmlFor="nw-audit-title" className="text-xs font-extrabold text-slate-600 block">
              Nama Item Audit *
            </label>
            <input
              id="nw-audit-title"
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
              <label
                htmlFor="nw-audit-section"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Seksi Audit (10 Seksi) *
              </label>
              <select
                id="nw-audit-section"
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
              <label
                htmlFor="nw-audit-period"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Periode Cakupan
              </label>
              <input
                id="nw-audit-period"
                type="text"
                value={auditPeriodCovered}
                onChange={(e) => setAuditPeriodCovered(e.target.value)}
                placeholder={`FY ${auditFiscalYear}`}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label
              htmlFor="nw-audit-doc-req"
              className="text-xs font-extrabold text-slate-600 block"
            >
              Dokumen yang Dibutuhkan
            </label>
            <textarea
              id="nw-audit-doc-req"
              rows={2}
              value={auditDocReq}
              onChange={(e) => setAuditDocReq(e.target.value)}
              placeholder="Rincian bukti asli yang harus disiapkan..."
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="nw-audit-ref-loc"
              className="text-xs font-extrabold text-slate-600 block"
            >
              Referensi / Lokasi File (atau Index Key Dokumen)
            </label>
            <input
              id="nw-audit-ref-loc"
              type="text"
              value={auditRefLoc}
              onChange={(e) => setAuditRefLoc(e.target.value)}
              list="audit-doc-index-suggestions"
              className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
            />
            <datalist id="audit-doc-index-suggestions">
              {sourceDocuments.map((d) => (
                <option
                  key={d.id}
                  value={`${d.documentReference} · ${d.indexKey} (${d.storageLocation})`}
                />
              ))}
            </datalist>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor="nw-audit-req-date"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Tanggal Diminta *
              </label>
              <input
                id="nw-audit-req-date"
                type="date"
                required
                value={auditRequestedDate}
                onChange={(e) => setAuditRequestedDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-800"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="nw-audit-rec-date"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Tanggal Diterima
              </label>
              <input
                id="nw-audit-rec-date"
                type="date"
                value={auditReceivedDate}
                onChange={(e) => setAuditReceivedDate(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-800"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label
                htmlFor="nw-audit-query-raised"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Query Raised
              </label>
              <select
                id="nw-audit-query-raised"
                value={auditQueryRaised}
                onChange={(e) => setAuditQueryRaised(e.target.value as 'Yes' | 'No')}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-bold text-slate-800"
              >
                <option value="No">No</option>
                <option value="Yes">Yes</option>
              </select>
            </div>
            <div className="space-y-1">
              <label
                htmlFor="nw-audit-adj-req"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Adjustment Required
              </label>
              <select
                id="nw-audit-adj-req"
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
              <label
                htmlFor="nw-audit-status"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Status
              </label>
              <select
                id="nw-audit-status"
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
              <label
                htmlFor="nw-audit-reviewer"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Reviewer
              </label>
              <input
                id="nw-audit-reviewer"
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
            className="w-full py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-black transition cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Plus className="h-4 w-4" />
            <span>{editingAuditId ? 'Simpan Perubahan Item' : 'Tambahkan ke Berkas Audit'}</span>
          </button>
        </form>

        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
            <span className="text-xs font-black text-slate-800">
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
              <thead className="bg-slate-50 text-xs font-black uppercase text-slate-600 border-b border-slate-200">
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
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      Belum ada item berkas audit. Klik &ldquo;Muat Template 10 Seksi&rdquo; di atas
                      untuk memulai cepat.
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
                          <span className="inline-block px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 text-xs font-black mb-0.5">
                            {item.section}
                          </span>
                          <div className="font-bold text-slate-800">{item.auditItem}</div>
                          {item.documentRequired && (
                            <div className="text-xs text-slate-500 line-clamp-2 mt-0.5">
                              {item.documentRequired}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 align-top">
                          <div className="font-mono font-bold text-slate-700">
                            {item.periodCovered}
                          </div>
                          <div
                            className="text-xs text-slate-500 font-mono truncate max-w-[160px]"
                            title={item.referenceLocation}
                          >
                            {item.referenceLocation || '-'}
                          </div>
                          <div className="text-xs text-slate-500">
                            Diterima: {item.receivedDate || 'Belum'}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 align-top text-center font-mono font-bold">
                          <span
                            className={`px-2 py-0.5 rounded-md text-xs ${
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
                            className={`px-1.5 py-0.5 rounded text-xs font-extrabold ${
                              item.queryRaised === 'Yes'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-500'
                            }`}
                          >
                            Query: {item.queryRaised}
                          </div>
                          <div
                            className={`px-1.5 py-0.5 rounded text-xs font-extrabold ${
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
                            className={`px-2 py-0.5 rounded-md text-xs font-black ${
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
  );
};
