import React, { useMemo, useState } from 'react';
import {
  AuditWorkflowStatus,
  DocumentAvailabilityStatus,
  SourceDocumentRecord,
  Transaction,
} from '../../../types';
import {
  DEFAULT_DOCUMENT_DEPARTMENTS,
  DEFAULT_DOCUMENT_TYPES,
  MasterReferenceCatalog,
} from '../../../utils/masterReferenceCatalog';
import {
  buildDocumentIndexKey,
  buildNextDocumentReference,
  validateSourceDocumentVerification,
} from '../../../utils/monthlyClosingAudit';
import { formatterIDR } from '../../../utils/formatters';
import { showToast } from '../../../utils/toast';
import {
  Archive,
  Check,
  Edit2,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';

export interface SourceDocumentsTabProps {
  todayStr: string;
  defaultFiscalYear: string;
  selectedPeriodKey: string;
  periodKeyLabel: string;
  documentCoveragePct: number;
  currentUserName: string;
  transactions: Transaction[];
  sourceDocuments: SourceDocumentRecord[];
  referenceCatalog?: MasterReferenceCatalog;
  onUpdateSourceDocuments: (next: SourceDocumentRecord[]) => void;
  onExportDocsCsv: () => void;
}

export const SourceDocumentsTab: React.FC<SourceDocumentsTabProps> = ({
  todayStr,
  defaultFiscalYear,
  selectedPeriodKey,
  periodKeyLabel,
  documentCoveragePct,
  currentUserName,
  transactions,
  sourceDocuments,
  referenceCatalog,
  onUpdateSourceDocuments,
  onExportDocsCsv,
}) => {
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

  const verifiedDocsCount = sourceDocuments.filter((d) => d.verificationStatus === 'Done').length;

  const recentTransactionsForLinking = useMemo(
    () =>
      [...transactions]
        .filter((t) => !t.isAdjustment)
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 60),
    [transactions]
  );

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
    setDocStorageLocation(
      `Google Drive / Keuangan ${tx.date.slice(0, 4)} / ${tx.date.slice(0, 7)}`
    );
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
      verifiedBy:
        docVerificationStatus === 'Done'
          ? docVerifiedBy.trim() || currentUserName
          : docVerifiedBy.trim() || undefined,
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
      message: `${record.documentReference} (${record.indexKey}) tersimpan di arsip dokumen.`,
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

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-xs font-bold text-slate-600">Total Arsip Dokumen</div>
          <div className="text-xl font-black font-mono text-slate-900 mt-1">
            {sourceDocuments.length}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-xs font-bold text-slate-600">Terverifikasi (Done)</div>
          <div className="text-xl font-black font-mono text-emerald-700 mt-1">
            {verifiedDocsCount}
          </div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4 shadow-2xs">
          <div className="text-xs font-bold text-slate-600">Menunggu / Belum Ada</div>
          <div className="text-xl font-black font-mono text-amber-700 mt-1">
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
          <div className="text-xs font-bold text-slate-600">
            Cakupan Transaksi ({periodKeyLabel})
          </div>
          <div className="text-xl font-black font-mono text-blue-700 mt-1">
            {documentCoveragePct}%
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <form
          onSubmit={handleSaveSourceDoc}
          className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3.5"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
            <h3 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
              <Archive className="h-4 w-4 text-blue-600" />
              <span>{editingDocId ? 'Edit Dokumen Sumber' : 'Catat & Indeks Dokumen Baru'}</span>
            </h3>
            {editingDocId && (
              <button
                type="button"
                onClick={resetDocForm}
                className="text-xs text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="space-y-1">
            <label
              htmlFor="nw-doc-linked-tx"
              className="text-xs font-extrabold text-slate-600 block"
            >
              Tautkan ke Transaksi (Opsional, Isi Otomatis)
            </label>
            <select
              id="nw-doc-linked-tx"
              value={docLinkedTxId}
              onChange={(e) => handleLinkTxToDoc(e.target.value)}
              className="w-full bg-blue-50/50 border border-blue-200 rounded-xl px-3 py-2 text-xs font-semibold text-slate-800"
            >
              <option value="">-- Tidak Ditautkan / Input Manual --</option>
              {recentTransactionsForLinking.map((tx) => (
                <option key={tx.id} value={tx.id}>
                  {tx.date} · {tx.category} · {formatterIDR.format(tx.amount)} (
                  {tx.description.slice(0, 28)})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label htmlFor="nw-doc-type" className="text-xs font-extrabold text-slate-600 block">
                Jenis Dokumen *
              </label>
              <select
                id="nw-doc-type"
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
              <label htmlFor="nw-doc-date" className="text-xs font-extrabold text-slate-600 block">
                Tanggal Dokumen *
              </label>
              <input
                id="nw-doc-date"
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
              <label htmlFor="nw-doc-party" className="text-xs font-extrabold text-slate-600 block">
                Pihak / Penerbit *
              </label>
              <input
                id="nw-doc-party"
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
              <label
                htmlFor="nw-doc-number"
                className="text-xs font-extrabold text-slate-600 block"
              >
                No. Dokumen / Invoice
              </label>
              <input
                id="nw-doc-number"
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
              <label
                htmlFor="nw-doc-amount"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Nominal (Rp)
              </label>
              <input
                id="nw-doc-amount"
                type="number"
                min={0}
                value={docAmount}
                onChange={(e) => setDocAmount(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono font-bold text-slate-800"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="nw-doc-tax" className="text-xs font-extrabold text-slate-600 block">
                PPN / Pajak
              </label>
              <input
                id="nw-doc-tax"
                type="number"
                min={0}
                value={docTaxAmount}
                onChange={(e) => setDocTaxAmount(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-2 text-xs font-mono text-slate-800"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="nw-doc-tds" className="text-xs font-extrabold text-slate-600 block">
                PPh (TDS)
              </label>
              <input
                id="nw-doc-tds"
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
              <label
                htmlFor="nw-doc-index-key"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Index Key (YYYY/MM/PARTY)
              </label>
              <input
                id="nw-doc-index-key"
                type="text"
                value={docIndexKey}
                onChange={(e) => setDocIndexKey(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-blue-700"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="nw-doc-dept" className="text-xs font-extrabold text-slate-600 block">
                Departemen / Pos
              </label>
              <select
                id="nw-doc-dept"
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
              <label
                htmlFor="nw-doc-storage"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Lokasi Simpan (Fisik / Drive)
              </label>
              <input
                id="nw-doc-storage"
                type="text"
                value={docStorageLocation}
                onChange={(e) => setDocStorageLocation(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="nw-doc-retention"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Masa Retensi
              </label>
              <input
                id="nw-doc-retention"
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
              <label
                htmlFor="nw-doc-availability"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Ketersediaan Dokumen
              </label>
              <select
                id="nw-doc-availability"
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
              <label
                htmlFor="nw-doc-verification"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Status Verifikasi
              </label>
              <select
                id="nw-doc-verification"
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
              <label
                htmlFor="nw-doc-tax-id"
                className="text-xs font-extrabold text-slate-600 block"
              >
                NPWP / Tax ID Pihak
              </label>
              <input
                id="nw-doc-tax-id"
                type="text"
                value={docPartyTaxId}
                onChange={(e) => setDocPartyTaxId(e.target.value)}
                placeholder="Opsional"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
              />
            </div>
            <div className="space-y-1">
              <label
                htmlFor="nw-doc-voucher"
                className="text-xs font-extrabold text-slate-600 block"
              >
                Ref Voucher / Jurnal
              </label>
              <input
                id="nw-doc-voucher"
                type="text"
                value={docLinkedVoucher}
                onChange={(e) => setDocLinkedVoucher(e.target.value)}
                placeholder="VCH-2026-001"
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs font-mono text-slate-800"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label htmlFor="nw-doc-notes" className="text-xs font-extrabold text-slate-600 block">
              Catatan
            </label>
            <input
              id="nw-doc-notes"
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
            <span>
              {editingDocId ? 'Simpan Perubahan Dokumen' : 'Tambahkan ke Register Dokumen'}
            </span>
          </button>
        </form>

        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden flex flex-col">
          <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5" />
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
              onClick={onExportDocsCsv}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-bold cursor-pointer shrink-0"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Ekspor CSV (22 Kolom)</span>
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-xs font-black uppercase text-slate-600 border-b border-slate-200">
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
                    <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                      Belum ada dokumen sumber yang sesuai filter. Catat bukti transaksi atau
                      rekening koran di formulir sebelah kiri.
                    </td>
                  </tr>
                ) : (
                  filteredDocs.map((doc) => (
                    <tr key={doc.id} className="hover:bg-slate-50">
                      <td className="px-3.5 py-2.5 align-top">
                        <div className="font-mono font-bold text-slate-800">
                          {doc.documentReference}
                        </div>
                        <div className="font-mono text-xs text-blue-700 font-semibold">
                          {doc.indexKey}
                        </div>
                        <div className="text-xs text-slate-500">{doc.documentDate}</div>
                      </td>
                      <td className="px-3.5 py-2.5 align-top">
                        <div className="font-bold text-slate-800">{doc.partyName}</div>
                        <div className="text-xs text-slate-500">
                          {doc.documentType}
                          {doc.documentNumber ? ` · #${doc.documentNumber}` : ''}
                        </div>
                        {doc.linkedTransactionId && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded text-xs font-mono font-bold">
                            Tertaut Transaksi
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 align-top text-right font-mono tabular-nums">
                        <div className="font-bold text-slate-800">
                          {formatterIDR.format(doc.amount)}
                        </div>
                        {(doc.tdsAmount || 0) > 0 && (
                          <div className="text-xs text-amber-700">
                            PPh: {formatterIDR.format(doc.tdsAmount || 0)}
                          </div>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 align-top">
                        <div
                          className="text-xs text-slate-600 truncate max-w-[170px]"
                          title={doc.storageLocation}
                        >
                          {doc.storageLocation}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          <span
                            className={`px-1.5 py-0.5 rounded text-xs font-extrabold ${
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
                            className={`px-1.5 py-0.5 rounded text-xs font-extrabold ${
                              doc.verificationStatus === 'Done'
                                ? 'bg-emerald-700 text-white'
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
  );
};
