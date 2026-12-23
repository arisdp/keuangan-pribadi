import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CheckSquare,
  FileSpreadsheet,
  FileText,
  Lock,
  RefreshCw,
  SlidersHorizontal,
  Square,
  Upload,
  X,
} from 'lucide-react';
import { Account, CategorizationRule, Transaction, TransactionType } from '../../types';
import { CategoryNode } from '../../categoryHierarchy';
import { matchCategorizationRule } from '../../utils/smartWorkflowEngine';
import { formatterIDR } from '../../utils/formatters';
import { useEscapeClose } from '../../hooks/useEscapeClose';
import { AccountBrandBadge } from '../ui/FinanceIcons';
import {
  GenericCsvColumnMapping,
  ParsedStatementRow,
  ResolvedStatementFormat,
  StatementSourceFormat,
  applyDuplicateDetection,
  buildCsvTablePreview,
  getAvailableCategoriesForType,
  parseBankStatement,
} from '../../utils/statementImporter';

export interface ImportedTransactionInput {
  date: string;
  accountId: string;
  type: TransactionType;
  category: string;
  description: string;
  amount: number;
  isReimbursable?: boolean;
  reimbursementStatus?: 'pending' | 'reimbursed';
  reimbursementCounterparty?: string;
  coaDebitCode?: string;
  coaCreditCode?: string;
  matchedRuleId?: string;
}

interface BankStatementImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  accounts: Account[];
  transactions: Transaction[];
  masterCategories?: CategoryNode[];
  categorizationRules?: CategorizationRule[];
  defaultAccountId?: string;
  onImportTransactions: (
    rows: ImportedTransactionInput[],
    meta: { sourceFormat: ResolvedStatementFormat; accountId: string }
  ) => { importedCount: number; blockedCount: number };
}

const FORMAT_OPTIONS: Array<{
  id: StatementSourceFormat;
  label: string;
  hint: string;
}> = [
  {
    id: 'auto',
    label: 'Deteksi Otomatis',
    hint: 'Otomatis mengenali format CSV/salinan mutasi BCA, Mandiri, BRI, BNI, E-Wallet/E-Money, atau teks notifikasi.',
  },
  {
    id: 'bca',
    label: 'BCA (KlikBCA / myBCA)',
    hint: 'Mendukung file CSV atau salinan mutasi KlikBCA/myBCA (kolom Tanggal, Keterangan, Cabang, Jumlah DB/CR, Saldo).',
  },
  {
    id: 'mandiri',
    label: 'Mandiri (Livin)',
    hint: 'Mendukung CSV atau salinan mutasi Livin by Mandiri (Tanggal, Keterangan, Debit, Kredit, Saldo).',
  },
  {
    id: 'bri',
    label: 'BRI (BRImo / IB)',
    hint: 'Mendukung mutasi BRImo / Internet Banking BRI (TGL_TRAN, REMARK, MUTASI_DEBET, MUTASI_KREDIT).',
  },
  {
    id: 'bni',
    label: 'BNI (Mobile / wondr)',
    hint: 'Mendukung CSV mutasi BNI (Post Date, Description, Cr/Db, Amount, atau Debit/Kredit terpisah).',
  },
  {
    id: 'ewallet',
    label: 'E-Wallet & E-Money',
    hint: 'Mendukung riwayat GoPay, OVO, DANA, ShopeePay, BCA Flazz, Mandiri e-Money, BRIZZI, dan TapCash.',
  },
  {
    id: 'generic_csv',
    label: 'CSV Umum (Pemetaan Kolom)',
    hint: 'Unggah atau tempel file CSV/TSV bebas lalu pilih sendiri kolom Tanggal, Keterangan, dan Nominal/Debit/Kredit.',
  },
  {
    id: 'notification',
    label: 'Teks Notifikasi / SMS',
    hint: 'Tempel satu atau beberapa baris notifikasi m-Banking, SMS bank, atau struk QRIS (1 transaksi per baris).',
  },
];

const FORMAT_BADGE_LABELS: Record<ResolvedStatementFormat, string> = {
  bca: 'Mutasi BCA',
  mandiri: 'Mutasi Mandiri',
  bri: 'Mutasi BRI',
  bni: 'Mutasi BNI',
  ewallet: 'E-Wallet / E-Money',
  generic_csv: 'CSV Umum',
  notification: 'Teks Notifikasi',
};

type ReviewFilter = 'all' | 'ready' | 'duplicates' | 'low_confidence';

export const BankStatementImportModal: React.FC<BankStatementImportModalProps> = ({
  isOpen,
  onClose,
  accounts,
  transactions,
  masterCategories = [],
  categorizationRules = [],
  defaultAccountId,
  onImportTransactions,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [step, setStep] = useState<'input' | 'review'>('input');
  const [targetAccountId, setTargetAccountId] = useState<string>(
    defaultAccountId || accounts[0]?.id || ''
  );
  const [sourceFormat, setSourceFormat] = useState<StatementSourceFormat>('auto');
  const [rawText, setRawText] = useState<string>('');
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isExtractingPdf, setIsExtractingPdf] = useState<boolean>(false);
  const [pdfMetaSummary, setPdfMetaSummary] = useState<string | null>(null);
  const [pendingPdfFile, setPendingPdfFile] = useState<File | null>(null);
  const [pdfPasswordInput, setPdfPasswordInput] = useState<string>('');
  const [pdfPasswordError, setPdfPasswordError] = useState<string>('');

  // Generic CSV manual column mapping state
  const [showColumnMapper, setShowColumnMapper] = useState<boolean>(false);
  const [customMapping, setCustomMapping] = useState<GenericCsvColumnMapping | null>(null);

  // Review state
  const [detectedFormat, setDetectedFormat] = useState<ResolvedStatementFormat>('generic_csv');
  const [reviewRows, setReviewRows] = useState<ParsedStatementRow[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [skippedLines, setSkippedLines] = useState<number>(0);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');

  useEscapeClose(isOpen, onClose);

  const effectiveAccountId = useMemo(() => {
    if (targetAccountId && accounts.some((a) => a.id === targetAccountId)) {
      return targetAccountId;
    }
    return defaultAccountId && accounts.some((a) => a.id === defaultAccountId)
      ? defaultAccountId
      : accounts[0]?.id || '';
  }, [accounts, defaultAccountId, targetAccountId]);

  const activeAccount = useMemo(
    () => accounts.find((a) => a.id === effectiveAccountId),
    [accounts, effectiveAccountId]
  );

  const liveCsvPreview = useMemo(() => {
    if (!rawText.trim()) return null;
    const preview = buildCsvTablePreview(rawText);
    return preview.headers.length >= 2 ? preview : null;
  }, [rawText]);

  const effectiveMapping = useMemo<GenericCsvColumnMapping | null>(() => {
    if (!liveCsvPreview) return null;
    if (customMapping) return customMapping;
    return liveCsvPreview.suggestedMapping;
  }, [customMapping, liveCsvPreview]);

  const categoryOptionsByType = useMemo<Record<TransactionType, string[]>>(
    () => ({
      expense: getAvailableCategoriesForType('expense', masterCategories),
      income: getAvailableCategoriesForType('income', masterCategories),
      saving: getAvailableCategoriesForType('saving', masterCategories),
      investment: getAvailableCategoriesForType('investment', masterCategories),
    }),
    [masterCategories]
  );

  const extractPdfStatement = async (file: File, password?: string) => {
    setIsExtractingPdf(true);
    setPdfPasswordError('');
    setParseWarnings([]);
    setPdfMetaSummary(null);

    try {
      const { extractTextFromPdfFile } = await import('../../utils/pdfStatementExtractor');
      const result = await extractTextFromPdfFile(file, password);
      setRawText(result.text);
      setUploadedFileName(file.name);
      setPdfMetaSummary(`PDF · ${result.pageCount} halaman (${result.lineCount} baris diekstrak)`);
      setPendingPdfFile(null);
      setPdfPasswordInput('');
      setCustomMapping(null);
      setParseWarnings([]);
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'PdfPasswordRequiredError') {
        setPendingPdfFile(file);
        setUploadedFileName(file.name);
        setPdfPasswordError(err.message);
      } else {
        setPendingPdfFile(null);
        setParseWarnings([
          (err instanceof Error && err.message) ||
            'Gagal membaca file PDF mutasi. Pastikan PDF berisi teks (bukan scan foto).',
        ]);
      }
    } finally {
      setIsExtractingPdf(false);
    }
  };

  const handleLoadFile = (file: File) => {
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      void extractPdfStatement(file);
      return;
    }

    setPendingPdfFile(null);
    setPdfPasswordInput('');
    setPdfPasswordError('');
    setPdfMetaSummary(null);

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setRawText(content);
      setUploadedFileName(file.name);
      setCustomMapping(null);
      setParseWarnings([]);
    };
    reader.readAsText(file, 'UTF-8');
  };

  const handleAnalyzeStatement = () => {
    if (!rawText.trim()) {
      setParseWarnings(['Tempel teks mutasi atau unggah file PDF, CSV, atau TXT terlebih dahulu.']);
      return;
    }

    const useManualMap =
      (sourceFormat === 'generic_csv' || showColumnMapper) && effectiveMapping !== null;

    const result = parseBankStatement({
      rawText,
      format: sourceFormat,
      columnMapping: useManualMap ? effectiveMapping : undefined,
      targetAccountId: effectiveAccountId,
      masterCategories,
      existingTransactions: transactions,
    });

    const ruleEnrichedRows = result.rows.map((row) => {
      const hit = matchCategorizationRule(row.description, row.type, categorizationRules);
      if (!hit) return row;
      return {
        ...row,
        category: hit.rule.targetCategory || row.category,
        confidence: 'high' as const,
      };
    });

    setDetectedFormat(result.detectedFormat);
    setReviewRows(ruleEnrichedRows);
    setSkippedLines(result.skippedLines);
    setParseWarnings(result.warnings);
    setReviewFilter('all');

    if (result.rows.length > 0) {
      setStep('review');
    }
  };

  const handleChangeTargetAccountInReview = (nextAccountId: string) => {
    setTargetAccountId(nextAccountId);
    setReviewRows((prev) =>
      applyDuplicateDetection({
        rows: prev,
        existingTransactions: transactions,
        targetAccountId: nextAccountId,
      })
    );
  };

  const updateRow = (rowId: string, patch: Partial<ParsedStatementRow>) => {
    setReviewRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const nextRow = { ...row, ...patch };
        if (patch.type && patch.type !== row.type) {
          const validList = categoryOptionsByType[patch.type];
          if (!validList.includes(nextRow.category)) {
            nextRow.category = validList[0] || nextRow.category;
          }
        }
        return nextRow;
      })
    );
  };

  const handleSelectNonDuplicates = () => {
    setReviewRows((prev) => prev.map((r) => ({ ...r, selected: r.duplicate === null })));
  };

  const handleDeselectAll = () => {
    setReviewRows((prev) => prev.map((r) => ({ ...r, selected: false })));
  };

  const stats = useMemo(() => {
    const selectedRows = reviewRows.filter((r) => r.selected);
    const totalIn = selectedRows
      .filter((r) => r.type === 'income')
      .reduce((sum, r) => sum + r.amount, 0);
    const totalOut = selectedRows
      .filter((r) => r.type !== 'income')
      .reduce((sum, r) => sum + r.amount, 0);
    const duplicateCount = reviewRows.filter((r) => r.duplicate !== null).length;
    const lowConfidenceCount = reviewRows.filter((r) => r.categoryConfidence === 'low').length;
    return {
      totalCount: reviewRows.length,
      selectedCount: selectedRows.length,
      totalIn,
      totalOut,
      netDelta: totalIn - totalOut,
      duplicateCount,
      lowConfidenceCount,
    };
  }, [reviewRows]);

  const filteredReviewRows = useMemo(() => {
    switch (reviewFilter) {
      case 'ready':
        return reviewRows.filter((r) => r.selected);
      case 'duplicates':
        return reviewRows.filter((r) => r.duplicate !== null);
      case 'low_confidence':
        return reviewRows.filter((r) => r.categoryConfidence === 'low');
      case 'all':
      default:
        return reviewRows;
    }
  }, [reviewFilter, reviewRows]);

  const handleConfirmImport = () => {
    if (!effectiveAccountId) return;
    const chosen = reviewRows
      .filter((r) => r.selected && r.amount > 0 && r.date)
      .map<ImportedTransactionInput>((r) => {
        const hit = matchCategorizationRule(r.description, r.type, categorizationRules);
        const isReimb = Boolean(hit?.rule.isReimbursableDefault && r.type === 'expense');
        return {
          date: r.date,
          accountId: effectiveAccountId,
          type: r.type,
          category: r.category,
          description: r.description.trim() || r.category,
          amount: Math.round(Math.abs(r.amount)),
          ...(isReimb
            ? {
                isReimbursable: true,
                reimbursementStatus: 'pending' as const,
                reimbursementCounterparty: hit?.rule.reimbursableCounterpartyDefault || 'Kantor / Rekan',
              }
            : {}),
          ...(hit?.rule.targetCoaDebitCode ? { coaDebitCode: hit.rule.targetCoaDebitCode } : {}),
          ...(hit?.rule.targetCoaCreditCode ? { coaCreditCode: hit.rule.targetCoaCreditCode } : {}),
          ...(hit ? { matchedRuleId: hit.rule.id } : {}),
        };
      });

    if (chosen.length === 0) return;

    const result = onImportTransactions(chosen, {
      sourceFormat: detectedFormat,
      accountId: effectiveAccountId,
    });

    if (result.importedCount > 0) {
      setStep('input');
      setRawText('');
      setUploadedFileName(null);
      setReviewRows([]);
      setCustomMapping(null);
      setParseWarnings([]);
      onClose();
    }
  };

  if (!isOpen || typeof document === 'undefined') return null;

  const activeFormatHint =
    FORMAT_OPTIONS.find((opt) => opt.id === sourceFormat)?.hint || FORMAT_OPTIONS[0].hint;

  return createPortal(
    <div className="fixed inset-0 z-[10050] flex items-center justify-center p-3 sm:p-5">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/55 backdrop-blur-xs"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="statement-import-modal-title"
        className="relative z-10 w-full max-w-5xl max-h-[90dvh] flex flex-col bg-white rounded-xl border border-slate-200 shadow-lg overflow-hidden text-slate-900"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h2
                id="statement-import-modal-title"
                className="text-sm sm:text-base font-bold text-slate-900 tracking-tight truncate"
              >
                Impor Mutasi Bank & E-Money
              </h2>
              <p className="text-xs text-slate-600 truncate">
                Unggah CSV atau tempel mutasi BCA, Mandiri, BRI, BNI, GoPay, OVO, DANA, Flazz, e-Money, atau notifikasi.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center gap-1.5 text-xs font-semibold">
              <span
                className={`px-2.5 py-1 rounded-lg border ${
                  step === 'input'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-600 border-slate-200'
                }`}
              >
                1. Sumber Mutasi
              </span>
              <span
                className={`px-2.5 py-1 rounded-lg border ${
                  step === 'review'
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'bg-white text-slate-500 border-slate-200'
                }`}
              >
                2. Tinjau & Impor
              </span>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup modal impor mutasi"
              className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {accounts.length === 0 ? (
            <div className="p-6 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-xs space-y-1">
              <p className="font-bold">Belum ada rekening terdaftar.</p>
              <p>Tambahkan minimal satu rekening bank atau e-wallet di menu Rekening & Dompet sebelum mengimpor mutasi.</p>
            </div>
          ) : step === 'input' ? (
            <>
              {/* Target Account + Format Selection */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-5 space-y-2">
                  <label
                    htmlFor="import-target-account"
                    className="block text-xs font-bold text-slate-700"
                  >
                    Rekening / Dompet Tujuan
                  </label>
                  <div className="flex items-center gap-2.5 p-2.5 rounded-xl border border-slate-200 bg-slate-50/70">
                    {activeAccount && <AccountBrandBadge account={activeAccount} size="sm" />}
                    <select
                      id="import-target-account"
                      value={effectiveAccountId}
                      onChange={(e) => setTargetAccountId(e.target.value)}
                      className="flex-1 min-w-0 bg-transparent text-xs font-semibold text-slate-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded cursor-pointer"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} ({formatterIDR.format(acc.currentBalance)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <p className="text-xs text-slate-500">
                    Saldo rekening ini akan disesuaikan otomatis sesuai transaksi yang Anda setujui.
                  </p>
                </div>

                <div className="lg:col-span-7 space-y-2">
                  <span className="block text-xs font-bold text-slate-700">
                    Format Sumber Mutasi
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {FORMAT_OPTIONS.map((opt) => {
                      const active = sourceFormat === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setSourceFormat(opt.id);
                            if (opt.id === 'generic_csv') setShowColumnMapper(true);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                            active
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-slate-600">{activeFormatHint}</p>
                </div>
              </div>

              {/* Upload Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleLoadFile(file);
                }}
                className={`rounded-xl border-2 border-dashed p-4 transition flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  isDragging
                    ? 'border-blue-500 bg-blue-50/70'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-blue-600 shrink-0">
                    {isExtractingPdf ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : (
                      <Upload className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-slate-800 truncate">
                      {isExtractingPdf
                        ? 'Mengekstrak teks mutasi dari file PDF...'
                        : uploadedFileName
                          ? `File dimuat: ${uploadedFileName}`
                          : 'Unggah file PDF, CSV, TSV, atau TXT mutasi'}
                    </p>
                    <p className="text-xs text-slate-500">
                      {pdfMetaSummary
                        ? `${pdfMetaSummary}. Klik "Analisis & Pratinjau Mutasi" di bawah untuk meninjau baris transaksi.`
                        : 'Mendukung e-statement PDF bank (termasuk PDF ber-password), CSV, dan TXT. Pemrosesan berjalan aman di browser Anda.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.csv,.tsv,.txt,application/pdf,text/csv,text/plain"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) handleLoadFile(file);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                  {uploadedFileName && (
                    <button
                      type="button"
                      onClick={() => {
                        setUploadedFileName(null);
                        setPdfMetaSummary(null);
                        setPendingPdfFile(null);
                        setPdfPasswordInput('');
                        setPdfPasswordError('');
                        setRawText('');
                        setCustomMapping(null);
                      }}
                      className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      Hapus File
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isExtractingPdf}
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-60 text-xs font-bold text-slate-800 transition cursor-pointer"
                  >
                    {isExtractingPdf ? 'Membaca PDF...' : 'Pilih File PDF / CSV'}
                  </button>
                </div>
              </div>

              {/* Password prompt for encrypted bank e-statement PDFs */}
              {pendingPdfFile && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-amber-900">
                    <Lock className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <p className="font-bold">File PDF Dilindungi Kata Sandi</p>
                      <p className="text-amber-800 mt-0.5">{pdfPasswordError}</p>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="password"
                      value={pdfPasswordInput}
                      onChange={(e) => setPdfPasswordInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && pdfPasswordInput.trim()) {
                          e.preventDefault();
                          void extractPdfStatement(pendingPdfFile, pdfPasswordInput.trim());
                        }
                      }}
                      placeholder="Masukkan kata sandi PDF (misal: DDMMYYYY)"
                      className="flex-1 min-h-[40px] rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <button
                      type="button"
                      disabled={isExtractingPdf || !pdfPasswordInput.trim()}
                      onClick={() => void extractPdfStatement(pendingPdfFile, pdfPasswordInput.trim())}
                      className="px-4 py-2 min-h-[40px] rounded-lg bg-blue-700 hover:bg-blue-600 disabled:bg-slate-300 disabled:text-slate-600 text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
                    >
                      {isExtractingPdf ? 'Membuka...' : 'Buka PDF'}
                    </button>
                  </div>
                </div>
              )}

              {/* Copy-Paste Textarea */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <label
                    htmlFor="statement-raw-input"
                    className="text-xs font-bold text-slate-700 flex items-center gap-1.5"
                  >
                    <FileText className="h-3.5 w-3.5 text-slate-500" />
                    <span>Atau Tempel Teks Mutasi / Notifikasi di Sini</span>
                  </label>

                  {liveCsvPreview && (
                    <button
                      type="button"
                      onClick={() => setShowColumnMapper((prev) => !prev)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-semibold transition cursor-pointer ${
                        showColumnMapper || sourceFormat === 'generic_csv'
                          ? 'bg-blue-50 text-blue-700 border-blue-200'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <SlidersHorizontal className="h-3.5 w-3.5" />
                      <span>
                        {showColumnMapper ? 'Sembunyikan Pemetaan Kolom' : 'Atur Pemetaan Kolom CSV'}
                      </span>
                    </button>
                  )}
                </div>

                <textarea
                  id="statement-raw-input"
                  rows={7}
                  value={rawText}
                  onChange={(e) => {
                    setRawText(e.target.value);
                    setCustomMapping(null);
                    setParseWarnings([]);
                  }}
                  placeholder={
                    sourceFormat === 'notification'
                      ? 'Contoh (1 notifikasi per baris):\n17/12/2026 Pembayaran QRIS KOPI KENANGAN sebesar Rp38.000 berhasil\n17/12/2026 Transfer masuk dari PT NUSANTARA Rp12.500.000'
                      : 'Tempel isi file CSV mutasi bank/e-wallet atau salinan baris mutasi di sini...\nContoh BCA: 17/12/2026,QRIS INDOMARET 123,0000,"52,500.00 DB","4,250,000.00"\nContoh Mandiri/BRI/BNI: 17/12/2026;PLN Pascabayar;450.000;0'
                  }
                  className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-xs font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
                />
              </div>

              {/* Optional Manual CSV Column Mapper */}
              {(showColumnMapper || sourceFormat === 'generic_csv') &&
                liveCsvPreview &&
                effectiveMapping && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/40 p-4 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h3 className="text-xs font-bold text-slate-900">
                          Pemetaan Kolom CSV ({liveCsvPreview.headers.length} kolom terdeteksi · pemisah{' '}
                          {liveCsvPreview.delimiter === '\t'
                            ? 'Tab'
                            : liveCsvPreview.delimiter === ';'
                              ? 'Titik Koma (;)'
                              : 'Koma (,)'}
                          )
                        </h3>
                        <p className="text-xs text-slate-600">
                          Sesuaikan pasangan kolom bila file CSV Anda memakai urutan khusus.
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={effectiveMapping.hasHeader}
                          onChange={(e) =>
                            setCustomMapping({
                              ...effectiveMapping,
                              hasHeader: e.target.checked,
                            })
                          }
                          className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span>Baris pertama adalah header</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      <label className="space-y-1 text-xs">
                        <span className="font-semibold text-slate-700 block">Kolom Tanggal</span>
                        <select
                          value={effectiveMapping.dateCol}
                          onChange={(e) =>
                            setCustomMapping({ ...effectiveMapping, dateCol: Number(e.target.value) })
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                        >
                          {liveCsvPreview.headers.map((h, i) => (
                            <option key={`d-${i}`} value={i}>
                              #{i + 1}: {h}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 text-xs">
                        <span className="font-semibold text-slate-700 block">Kolom Keterangan</span>
                        <select
                          value={effectiveMapping.descCol}
                          onChange={(e) =>
                            setCustomMapping({ ...effectiveMapping, descCol: Number(e.target.value) })
                          }
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                        >
                          {liveCsvPreview.headers.map((h, i) => (
                            <option key={`desc-${i}`} value={i}>
                              #{i + 1}: {h}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 text-xs">
                        <span className="font-semibold text-slate-700 block">
                          Kolom Nominal Tunggal (Opsional)
                        </span>
                        <select
                          value={effectiveMapping.amountCol ?? -1}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setCustomMapping({
                              ...effectiveMapping,
                              amountCol: val >= 0 ? val : null,
                            });
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                        >
                          <option value={-1}>Tidak dipakai (pakai Debit/Kredit)</option>
                          {liveCsvPreview.headers.map((h, i) => (
                            <option key={`amt-${i}`} value={i}>
                              #{i + 1}: {h}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 text-xs">
                        <span className="font-semibold text-slate-700 block">
                          Kolom Debit / Keluar (Opsional)
                        </span>
                        <select
                          value={effectiveMapping.debitCol ?? -1}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setCustomMapping({
                              ...effectiveMapping,
                              debitCol: val >= 0 ? val : null,
                            });
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                        >
                          <option value={-1}>Tidak ada</option>
                          {liveCsvPreview.headers.map((h, i) => (
                            <option key={`db-${i}`} value={i}>
                              #{i + 1}: {h}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 text-xs">
                        <span className="font-semibold text-slate-700 block">
                          Kolom Kredit / Masuk (Opsional)
                        </span>
                        <select
                          value={effectiveMapping.creditCol ?? -1}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setCustomMapping({
                              ...effectiveMapping,
                              creditCol: val >= 0 ? val : null,
                            });
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                        >
                          <option value={-1}>Tidak ada</option>
                          {liveCsvPreview.headers.map((h, i) => (
                            <option key={`cr-${i}`} value={i}>
                              #{i + 1}: {h}
                            </option>
                          ))}
                        </select>
                      </label>

                      <label className="space-y-1 text-xs">
                        <span className="font-semibold text-slate-700 block">
                          Kolom Tipe DB/CR (Opsional)
                        </span>
                        <select
                          value={effectiveMapping.typeCol ?? -1}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            setCustomMapping({
                              ...effectiveMapping,
                              typeCol: val >= 0 ? val : null,
                            });
                          }}
                          className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs text-slate-800"
                        >
                          <option value={-1}>Tidak ada</option>
                          {liveCsvPreview.headers.map((h, i) => (
                            <option key={`tp-${i}`} value={i}>
                              #{i + 1}: {h}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    {liveCsvPreview.rows.length > 0 && (
                      <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-slate-50 border-b border-slate-200">
                            <tr>
                              {liveCsvPreview.headers.map((h, i) => (
                                <th
                                  key={`th-${i}`}
                                  className="px-2.5 py-1.5 font-bold text-slate-600 whitespace-nowrap"
                                >
                                  #{i + 1} {h}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {liveCsvPreview.rows.slice(0, 3).map((r, rIdx) => (
                              <tr key={`pr-${rIdx}`}>
                                {liveCsvPreview.headers.map((_, cIdx) => (
                                  <td
                                    key={`pc-${rIdx}-${cIdx}`}
                                    className="px-2.5 py-1.5 text-slate-700 font-mono truncate max-w-[180px]"
                                  >
                                    {r[cIdx] || ''}
                                  </td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

              {parseWarnings.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 flex items-start gap-2.5">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700 mt-0.5" />
                  <div className="space-y-1">
                    {parseWarnings.map((w, idx) => (
                      <p key={idx}>{w}</p>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            /* STEP 2: INTERACTIVE REVIEW TABLE */
            <>
              {/* Top KPI Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-0.5">
                  <div className="text-xs font-medium text-slate-500">Siap Diimpor</div>
                  <div className="text-base font-bold font-mono tabular-nums text-slate-900">
                    {stats.selectedCount} / {stats.totalCount} baris
                  </div>
                  <div className="text-xs text-slate-500">
                    Format: {FORMAT_BADGE_LABELS[detectedFormat]}
                  </div>
                </div>

                <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-3.5 space-y-0.5">
                  <div className="text-xs font-medium text-emerald-700">Total Pemasukan</div>
                  <div className="text-base font-bold font-mono tabular-nums text-emerald-700">
                    +{formatterIDR.format(stats.totalIn)}
                  </div>
                  <div className="text-xs text-emerald-700/80">Baris dicentang</div>
                </div>

                <div className="rounded-xl border border-rose-200/80 bg-rose-50/50 p-3.5 space-y-0.5">
                  <div className="text-xs font-medium text-rose-700">Total Pengeluaran</div>
                  <div className="text-base font-bold font-mono tabular-nums text-rose-700">
                    -{formatterIDR.format(stats.totalOut)}
                  </div>
                  <div className="text-xs text-rose-700/80">Termasuk tabungan/investasi</div>
                </div>

                <div className="rounded-xl border border-amber-200/80 bg-amber-50/60 p-3.5 space-y-0.5">
                  <div className="text-xs font-medium text-amber-800">Peringatan Duplikat</div>
                  <div className="text-base font-bold font-mono tabular-nums text-amber-800">
                    {stats.duplicateCount} baris
                  </div>
                  <div className="text-xs text-amber-700">
                    {stats.duplicateCount > 0
                      ? 'Otomatis tidak dicentang'
                      : skippedLines > 0
                        ? `${skippedLines} baris header/saldo dilewati`
                        : 'Tidak ada duplikat'}
                  </div>
                </div>
              </div>

              {/* Filter & Target Account Bar */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-2 border-b border-slate-200">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { id: 'all', label: `Semua (${stats.totalCount})` },
                      { id: 'ready', label: `Dipilih (${stats.selectedCount})` },
                      { id: 'duplicates', label: `Duplikat (${stats.duplicateCount})` },
                      {
                        id: 'low_confidence',
                        label: `Perlu Tinjau (${stats.lowConfidenceCount})`,
                      },
                    ] as Array<{ id: ReviewFilter; label: string }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setReviewFilter(tab.id)}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                        reviewFilter === tab.id
                          ? 'bg-slate-900 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                  <div className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50">
                    {activeAccount && <AccountBrandBadge account={activeAccount} size="xs" />}
                    <select
                      aria-label="Ubah rekening tujuan impor"
                      value={effectiveAccountId}
                      onChange={(e) => handleChangeTargetAccountInReview(e.target.value)}
                      className="bg-transparent text-xs font-semibold text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded cursor-pointer"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <button
                    type="button"
                    onClick={handleSelectNonDuplicates}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                  >
                    Pilih Non-Duplikat
                  </button>
                  <button
                    type="button"
                    onClick={handleDeselectAll}
                    className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 cursor-pointer"
                  >
                    Kosongkan Pilihan
                  </button>
                </div>
              </div>

              {/* Review Rows */}
              {filteredReviewRows.length === 0 ? (
                <div className="p-8 text-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-600">
                  Tidak ada baris pada filter ini.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredReviewRows.map((row) => {
                    const catOptions = categoryOptionsByType[row.type];
                    const hasDuplicate = row.duplicate !== null;
                    return (
                      <div
                        key={row.rowId}
                        className={`rounded-xl border p-3.5 transition ${
                          hasDuplicate
                            ? row.selected
                              ? 'border-amber-400 bg-amber-50/50'
                              : 'border-amber-200 bg-amber-50/30 opacity-85'
                            : row.selected
                              ? 'border-slate-200 bg-white'
                              : 'border-slate-200 bg-slate-50/70 opacity-65'
                        }`}
                      >
                        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
                          {/* Checkbox + Date */}
                          <div className="lg:col-span-2 flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => updateRow(row.rowId, { selected: !row.selected })}
                              aria-label={row.selected ? 'Batal pilih baris' : 'Pilih baris untuk impor'}
                              className="p-1 text-slate-700 hover:text-blue-600 cursor-pointer shrink-0"
                            >
                              {row.selected ? (
                                <CheckSquare className="h-4 w-4 text-blue-600" />
                              ) : (
                                <Square className="h-4 w-4 text-slate-400" />
                              )}
                            </button>
                            <input
                              type="date"
                              value={row.date}
                              onChange={(e) => updateRow(row.rowId, { date: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                          </div>

                          {/* Description */}
                          <div className="lg:col-span-4 space-y-1">
                            <input
                              type="text"
                              value={row.description}
                              onChange={(e) => updateRow(row.rowId, { description: e.target.value })}
                              className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                            />
                            <div className="flex items-center gap-1.5 flex-wrap text-xs">
                              {row.categoryConfidence === 'high' ? (
                                <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                                  <CheckCircle2 className="h-3 w-3 shrink-0" />
                                  <span>{row.categoryReason}</span>
                                </span>
                              ) : (
                                <span className="text-slate-500">{row.categoryReason}</span>
                              )}
                            </div>
                          </div>

                          {/* Type */}
                          <div className="lg:col-span-2">
                            <select
                              aria-label="Tipe transaksi"
                              value={row.type}
                              onChange={(e) =>
                                updateRow(row.rowId, { type: e.target.value as TransactionType })
                              }
                              className={`w-full rounded-lg border px-2 py-1.5 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer ${
                                row.type === 'income'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : row.type === 'saving'
                                    ? 'border-blue-200 bg-blue-50 text-blue-700'
                                    : row.type === 'investment'
                                      ? 'border-amber-200 bg-amber-50 text-amber-800'
                                      : 'border-rose-200 bg-rose-50 text-rose-700'
                              }`}
                            >
                              <option value="expense">Pengeluaran</option>
                              <option value="income">Pemasukan</option>
                              <option value="saving">Tabungan</option>
                              <option value="investment">Investasi</option>
                            </select>
                          </div>

                          {/* Category */}
                          <div className="lg:col-span-2">
                            <select
                              aria-label="Kategori transaksi"
                              value={catOptions.includes(row.category) ? row.category : catOptions[0] || row.category}
                              onChange={(e) =>
                                updateRow(row.rowId, {
                                  category: e.target.value,
                                  categoryConfidence: 'high',
                                  categoryReason: 'Kategori disesuaikan manual',
                                })
                              }
                              className={`w-full rounded-lg border px-2 py-1.5 text-xs font-semibold text-slate-800 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30 cursor-pointer ${
                                row.categoryConfidence === 'low'
                                  ? 'border-amber-300'
                                  : 'border-slate-200'
                              }`}
                            >
                              {!catOptions.includes(row.category) && (
                                <option value={row.category}>{row.category}</option>
                              )}
                              {catOptions.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat}
                                </option>
                              ))}
                            </select>
                          </div>

                          {/* Amount */}
                          <div className="lg:col-span-2">
                            <div className="relative">
                              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs font-semibold text-slate-400 pointer-events-none">
                                Rp
                              </span>
                              <input
                                type="number"
                                min={1}
                                step={100}
                                value={row.amount}
                                onChange={(e) =>
                                  updateRow(row.rowId, {
                                    amount: Math.max(0, Math.round(Number(e.target.value) || 0)),
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2.5 py-1.5 text-xs font-bold font-mono tabular-nums text-right text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                              />
                            </div>
                          </div>
                        </div>

                        {row.duplicate && (
                          <div className="mt-2.5 rounded-lg border border-amber-300/80 bg-amber-100/60 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
                            <div className="flex items-start gap-2">
                              <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                              <div>
                                <span className="font-bold">
                                  {row.duplicate.kind === 'batch_duplicate'
                                    ? 'Duplikat Dalam Daftar: '
                                    : 'Duplikat Terdeteksi di Jurnal: '}
                                </span>
                                <span>{row.duplicate.reason}</span>
                                <span className="block text-amber-800/90 font-mono tabular-nums mt-0.5">
                                  Cocok: {row.duplicate.matchedDate} · {row.duplicate.matchedDescription} ·{' '}
                                  {formatterIDR.format(row.duplicate.matchedAmount)}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => updateRow(row.rowId, { selected: !row.selected })}
                              className="px-2.5 py-1 rounded-md border border-amber-400 bg-white hover:bg-amber-50 text-amber-900 font-bold whitespace-nowrap cursor-pointer self-start sm:self-center"
                            >
                              {row.selected ? 'Lewati Baris Ini' : 'Tetap Impor'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 bg-slate-50/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
          {step === 'input' ? (
            <>
              <p className="text-xs text-slate-600">
                Setiap baris akan dikategorikan otomatis dan diperiksa terhadap duplikat sebelum disimpan ke jurnal.
              </p>
              <div className="flex items-center gap-2 justify-end shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 min-h-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={!rawText.trim() || accounts.length === 0}
                  onClick={handleAnalyzeStatement}
                  className="px-4 py-2 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold transition cursor-pointer shadow-xs"
                >
                  Analisis & Pratinjau Mutasi
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 text-xs text-slate-700 min-w-0">
                <button
                  type="button"
                  onClick={() => setStep('input')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer shrink-0"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  <span>Kembali</span>
                </button>
                <span className="truncate">
                  Dampak saldo{' '}
                  <strong className="text-slate-900">{activeAccount?.name || 'Rekening'}</strong>:{' '}
                  <strong
                    className={`font-mono tabular-nums ${
                      stats.netDelta >= 0 ? 'text-emerald-700' : 'text-rose-700'
                    }`}
                  >
                    {stats.netDelta >= 0 ? '+' : '-'}
                    {formatterIDR.format(Math.abs(stats.netDelta))}
                  </strong>
                </span>
              </div>

              <div className="flex items-center gap-2 justify-end shrink-0">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 min-h-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  disabled={stats.selectedCount === 0}
                  onClick={handleConfirmImport}
                  className="px-4 py-2 min-h-[40px] rounded-xl bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white text-xs font-bold transition cursor-pointer shadow-xs"
                >
                  Impor {stats.selectedCount} Transaksi ke Jurnal
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
