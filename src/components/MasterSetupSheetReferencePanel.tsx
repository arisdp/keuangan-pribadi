import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  ClipboardPaste,
  ShieldCheck,
  CheckCircle2,
  Info,
  Plus,
  Search,
  Layers,
  FolderTree,
  BookOpen,
  RotateCcw,
  FileText,
} from 'lucide-react';
import { CategoryNode, flattenCategoryHierarchy } from '../categoryHierarchy';
import { AccountCOA } from '../coaUtils';
import { MasterReferenceCatalog } from '../utils/masterReferenceCatalog';
import {
  getBuiltInPwmSetupReferencePack,
  mergeAdditiveCategories,
  mergeAdditiveCoaList,
  mergeAdditiveReferenceCatalog,
  ParsedSetupSheetResult,
  parseSetupSheetCsvText,
  SetupReferenceCategoryItem,
  SetupSheetSection,
} from '../utils/setupSheetReference';
import { showToast } from '../utils/toast';

export interface AdditiveSetupApplyPayload {
  nextCoaList: AccountCOA[];
  addedCoas: AccountCOA[];
  nextCategories: CategoryNode[];
  addedCategories: SetupReferenceCategoryItem[];
  nextCatalog: MasterReferenceCatalog;
  addedCatalogCount: number;
  sourceLabel: string;
}

interface MasterSetupSheetReferencePanelProps {
  coaList: AccountCOA[];
  categories: CategoryNode[];
  referenceCatalog: MasterReferenceCatalog;
  onApplyAdditiveSetup: (payload: AdditiveSetupApplyPayload) => void;
}

const ATTACHED_TEMPLATE_URL =
  '/assets/aistudio/Copy_of_Personal_Wealth_Management_0d49f5b4';

const SECTION_LABELS: Record<'all' | SetupSheetSection, string> = {
  all: 'Semua Bagian',
  income: 'Income',
  expense: 'Expense',
  saving: 'Saving',
  investment: 'Investment',
  asset: 'Asset',
  liability: 'Debt / Liability',
  'debt-category': 'Debt Category',
};

export const MasterSetupSheetReferencePanel: React.FC<
  MasterSetupSheetReferencePanelProps
> = ({ coaList, categories, referenceCatalog, onApplyAdditiveSetup }) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [parsedResult, setParsedResult] = useState<ParsedSetupSheetResult>(() =>
    getBuiltInPwmSetupReferencePack()
  );
  const [activeView, setActiveView] = useState<'categories' | 'coa'>('categories');
  const [sectionFilter, setSectionFilter] = useState<'all' | SetupSheetSection>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [showPasteBox, setShowPasteBox] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [isLoadingAttached, setIsLoadingAttached] = useState(false);

  const [selectedCoaCodes, setSelectedCoaCodes] = useState<Set<string>>(new Set());
  const [selectedCatIds, setSelectedCatIds] = useState<Set<string>>(new Set());
  const [includeCatalogAdditions, setIncludeCatalogAdditions] = useState(true);

  // Detect existing COA codes/names & existing category names (case-insensitive)
  const existingCoaCodes = useMemo(
    () => new Set(coaList.map((c) => c.code.trim())),
    [coaList]
  );
  const existingCoaNames = useMemo(
    () => new Set(coaList.map((c) => c.name.toLowerCase().trim())),
    [coaList]
  );
  const existingCategoryNames = useMemo(() => {
    const flat = flattenCategoryHierarchy(categories);
    return new Set(flat.map((n) => n.name.toLowerCase().trim()));
  }, [categories]);

  const isCoaAlreadyExisting = (code: string, name: string) =>
    existingCoaCodes.has(code.trim()) ||
    existingCoaNames.has(name.toLowerCase().trim());

  const isCategoryAlreadyExisting = (name: string) =>
    existingCategoryNames.has(name.toLowerCase().trim());

  // Compute pending catalog additions that do not exist yet
  const pendingCatalogPreview = useMemo(() => {
    const existingDebt = new Set(
      referenceCatalog.debtCategories.map((d) => d.toLowerCase().trim())
    );
    const existingInv = new Set(
      referenceCatalog.investmentCategories.map((i) => i.toLowerCase().trim())
    );
    const existingFixed = new Set(
      referenceCatalog.fixedAssetCategories.map((f) => f.name.toLowerCase().trim())
    );

    const newDebts = parsedResult.catalogAdditions.debtCategories.filter(
      (d) => d.trim() && !existingDebt.has(d.toLowerCase().trim())
    );
    const newInvs = parsedResult.catalogAdditions.investmentCategories.filter(
      (i) => i.trim() && !existingInv.has(i.toLowerCase().trim())
    );
    const newFixed = parsedResult.catalogAdditions.fixedAssetCategories.filter(
      (f) => f.name.trim() && !existingFixed.has(f.name.toLowerCase().trim())
    );

    return {
      newDebts,
      newInvs,
      newFixed,
      totalNew: newDebts.length + newInvs.length + newFixed.length,
    };
  }, [parsedResult.catalogAdditions, referenceCatalog]);

  // Sync default checked selections whenever parsedResult or live master lists change
  useEffect(() => {
    const defaultCoas = new Set<string>();
    for (const c of parsedResult.coas) {
      if (!isCoaAlreadyExisting(c.code, c.name)) {
        defaultCoas.add(c.code);
      }
    }
    setSelectedCoaCodes(defaultCoas);

    const defaultCats = new Set<string>();
    for (const cat of parsedResult.categories) {
      if (
        !isCategoryAlreadyExisting(cat.name) &&
        cat.checkedInSheet !== false
      ) {
        defaultCats.add(cat.id);
      }
    }
    setSelectedCatIds(defaultCats);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parsedResult, existingCoaCodes, existingCoaNames, existingCategoryNames]);

  const newCoaCount = useMemo(
    () =>
      parsedResult.coas.filter((c) => !isCoaAlreadyExisting(c.code, c.name))
        .length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parsedResult.coas, existingCoaCodes, existingCoaNames]
  );

  const newCategoryCount = useMemo(
    () =>
      parsedResult.categories.filter(
        (c) => !isCategoryAlreadyExisting(c.name)
      ).length,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [parsedResult.categories, existingCategoryNames]
  );

  const filteredCategories = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return parsedResult.categories.filter((item) => {
      if (sectionFilter !== 'all' && item.section !== sectionFilter) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.coaCode.toLowerCase().includes(q) ||
        item.targetParentLabel.toLowerCase().includes(q) ||
        item.sourceSheet.toLowerCase().includes(q)
      );
    });
  }, [parsedResult.categories, sectionFilter, searchQuery]);

  const filteredCoas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return parsedResult.coas;
    return parsedResult.coas.filter(
      (c) =>
        c.code.toLowerCase().includes(q) ||
        c.name.toLowerCase().includes(q) ||
        c.category.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q)
    );
  }, [parsedResult.coas, searchQuery]);

  const handleLoadBuiltIn = () => {
    setParsedResult(getBuiltInPwmSetupReferencePack());
    setShowPasteBox(false);
    showToast({
      type: 'info',
      title: 'Paket Referensi Dimuat',
      message:
        'Referensi bawaan template Personal Wealth Management (⚙️ Setup) siap ditinjau.',
      duration: 3000,
    });
  };

  const handleLoadAttachedWorkspaceFile = async () => {
    setIsLoadingAttached(true);
    try {
      const response = await fetch(ATTACHED_TEMPLATE_URL);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const csvText = await response.text();
      const parsed = parseSetupSheetCsvText(
        csvText,
        'Copy of Personal Wealth Management (File Lampiran)'
      );
      setParsedResult(parsed);
      setShowPasteBox(false);
      showToast({
        type: parsed.isReadmeOnly ? 'info' : 'success',
        title: parsed.isReadmeOnly
          ? 'File Lampiran Terbaca (Tab READ-ME)'
          : 'File Lampiran Berhasil Dibaca',
        message: parsed.isReadmeOnly
          ? 'Tab READ-ME terdeteksi; struktur referensi ⚙️ Setup bawaan template disiapkan.'
          : `${parsed.categories.length} kategori & ${parsed.coas.length} COA siap ditinjau.`,
        duration: 4000,
      });
    } catch {
      showToast({
        type: 'warning',
        title: 'Gagal Memuat File Lampiran',
        message:
          'Silakan unggah file CSV tab ⚙️ Setup secara manual atau tempel langsung dari Google Sheets.',
        duration: 4000,
      });
    } finally {
      setIsLoadingAttached(false);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = String(ev.target?.result || '');
      const parsed = parseSetupSheetCsvText(text, file.name);
      setParsedResult(parsed);
      setShowPasteBox(false);
      showToast({
        type: parsed.categories.length > 0 || parsed.coas.length > 0 ? 'success' : 'warning',
        title:
          parsed.categories.length > 0 || parsed.coas.length > 0
            ? 'Sheet Setup Berhasil Diparsing'
            : 'Format Belum Terdeteksi',
        message:
          parsed.notice ||
          `Ditemukan ${parsed.categories.length} kategori dan ${parsed.coas.length} COA dari ${file.name}.`,
        duration: 4000,
      });
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleParsePasted = () => {
    if (!pasteText.trim()) return;
    const parsed = parseSetupSheetCsvText(
      pasteText,
      'Tempelan Langsung Sheet ⚙️ Setup'
    );
    setParsedResult(parsed);
    if (parsed.categories.length > 0 || parsed.coas.length > 0) {
      setShowPasteBox(false);
      showToast({
        type: 'success',
        title: 'Data Tempelan Berhasil Dibaca',
        message: `Ditemukan ${parsed.categories.length} kategori dan ${parsed.coas.length} COA baru.`,
        duration: 3500,
      });
    } else {
      showToast({
        type: 'warning',
        title: 'Header Kolom Setup Belum Ditemukan',
        message:
          'Pastikan baris judul kolom (mis. Income, Expense, Saving, Investment, Debt Payoff) ikut disalin.',
        duration: 4500,
      });
    }
  };

  const toggleCoaSelection = (code: string) => {
    setSelectedCoaCodes((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  };

  const toggleCatSelection = (id: string) => {
    setSelectedCatIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectAllCoas = (select: boolean) => {
    if (!select) {
      setSelectedCoaCodes(new Set());
      return;
    }
    const next = new Set<string>();
    for (const c of filteredCoas) {
      if (!isCoaAlreadyExisting(c.code, c.name)) next.add(c.code);
    }
    setSelectedCoaCodes(next);
  };

  const handleSelectAllCategories = (select: boolean) => {
    if (!select) {
      setSelectedCatIds(new Set());
      return;
    }
    const next = new Set(selectedCatIds);
    for (const cat of filteredCategories) {
      if (!isCategoryAlreadyExisting(cat.name)) next.add(cat.id);
    }
    setSelectedCatIds(next);
  };

  const activeCatalogCount = includeCatalogAdditions
    ? pendingCatalogPreview.totalNew
    : 0;
  const totalSelectedCount =
    selectedCoaCodes.size + selectedCatIds.size + activeCatalogCount;

  const handleApplySelected = () => {
    if (totalSelectedCount === 0) return;

    const chosenCoas = parsedResult.coas.filter((c) =>
      selectedCoaCodes.has(c.code)
    );
    const chosenCategories = parsedResult.categories.filter((c) =>
      selectedCatIds.has(c.id)
    );

    const coaMerge = mergeAdditiveCoaList(coaList, chosenCoas);
    const catMerge = mergeAdditiveCategories(categories, chosenCategories);
    const catalogMerge = includeCatalogAdditions
      ? mergeAdditiveReferenceCatalog(
          referenceCatalog,
          parsedResult.catalogAdditions
        )
      : { nextCatalog: referenceCatalog, addedCount: 0 };

    if (
      coaMerge.addedItems.length === 0 &&
      catMerge.addedItems.length === 0 &&
      catalogMerge.addedCount === 0
    ) {
      showToast({
        type: 'info',
        title: 'Tidak Ada Item Baru',
        message: 'Seluruh item yang dipilih sudah tersedia pada master data Anda.',
        duration: 3000,
      });
      return;
    }

    onApplyAdditiveSetup({
      nextCoaList: coaMerge.nextCoaList,
      addedCoas: coaMerge.addedItems,
      nextCategories: catMerge.nextCategories,
      addedCategories: catMerge.addedItems,
      nextCatalog: catalogMerge.nextCatalog,
      addedCatalogCount: catalogMerge.addedCount,
      sourceLabel: parsedResult.sourceName,
    });

    const summaryParts: string[] = [];
    if (coaMerge.addedItems.length > 0)
      summaryParts.push(`${coaMerge.addedItems.length} COA`);
    if (catMerge.addedItems.length > 0)
      summaryParts.push(`${catMerge.addedItems.length} kategori`);
    if (catalogMerge.addedCount > 0)
      summaryParts.push(`${catalogMerge.addedCount} katalog referensi`);

    showToast({
      type: 'success',
      title: 'Referensi Setup Berhasil Ditambahkan',
      message: `${summaryParts.join(', ')} ditambahkan tanpa mengubah aturan master yang sudah berjalan.`,
      duration: 4500,
    });
  };

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Header & Non-Destructive Safety Guarantee */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/70">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                  Referensi Setup Tambahan (Sheet ⚙️ Setup)
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Sumber aktif: <span className="font-semibold text-slate-700 dark:text-slate-200">{parsedResult.sourceName}</span>
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
              Impor referensi kategori, kode COA tambahan, dan katalog master dari template{' '}
              <span className="font-semibold">Personal Wealth Management</span> (tab{' '}
              <span className="font-mono text-[11px]">⚙️ Setup</span>). Semua penambahan bersifat{' '}
              <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                strictly additive (hanya menambah)
              </span>
              —tidak pernah mengubah, menimpa, atau menghapus COA, hierarki kategori, maupun aturan jurnal yang sedang berjalan.
            </p>
          </div>

          <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/70 px-3 py-2 rounded-xl shrink-0">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>Mode Aman · Aturan Eksisting Terlindungi</span>
          </div>
        </div>

        {/* Source Action Controls */}
        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,.tsv,.txt"
            onChange={handleFileUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-200 transition cursor-pointer"
          >
            <Upload className="h-3.5 w-3.5" />
            Unggah CSV / TSV Tab ⚙️ Setup
          </button>

          <button
            type="button"
            onClick={handleLoadAttachedWorkspaceFile}
            disabled={isLoadingAttached}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition cursor-pointer disabled:opacity-60"
          >
            <FileText className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
            {isLoadingAttached ? 'Membaca Lampiran...' : 'Baca File Lampiran Workspace'}
          </button>

          <button
            type="button"
            onClick={() => setShowPasteBox((v) => !v)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold border transition cursor-pointer ${
              showPasteBox
                ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border-blue-300 dark:border-blue-700'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700/70'
            }`}
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            Tempel Langsung dari Google Sheets
          </button>

          <button
            type="button"
            onClick={handleLoadBuiltIn}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer ml-auto"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Paket Referensi Bawaan
          </button>
        </div>

        {/* Collapsible Google Sheets Paste Area */}
        {showPasteBox && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/50 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                Salin blok sel dari tab <span className="font-mono">⚙️ Setup</span> di Google Sheets (termasuk judul kolom Income / Expense / Saving / Investment / Debt Payoff) lalu tempel di bawah:
              </p>
            </div>
            <textarea
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              rows={5}
              placeholder={'Contoh tempelan dari Google Sheets (Tab / CSV):\nIncome\t\tExpense\t\tSaving\t\tInvestment\nTRUE\tBonus Tahunan\tTRUE\tPerumahan & Sewa\tTRUE\tDana Darurat\tTRUE\tObligasi SBN'}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowPasteBox(false)}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-700 cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={handleParsePasted}
                disabled={!pasteText.trim()}
                className="px-3.5 py-1.5 rounded-lg text-xs font-bold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
              >
                Parse Data Tempelan
              </button>
            </div>
          </div>
        )}

        {/* Notice Callout (e.g., READ-ME single-tab CSV detection) */}
        {parsedResult.notice && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 text-xs text-amber-900 dark:text-amber-200">
            <Info className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="leading-relaxed">{parsedResult.notice}</p>
              {parsedResult.isReadmeOnly && (
                <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90">
                  Tip: Buka Google Sheets Anda → klik tab <span className="font-mono font-semibold">⚙️ Setup</span> → pilih{' '}
                  <span className="font-semibold">File → Download → Comma Separated Values (.csv)</span> atau langsung blok &amp; salin lalu klik tombol{' '}
                  <span className="font-semibold">Tempel Langsung dari Google Sheets</span>.
                </p>
              )}
            </div>
          </div>
        )}

        {/* Compact 3-Metric Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Kategori Baru Tersedia
            </div>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {newCategoryCount}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                dari {parsedResult.categories.length} referensi ({selectedCatIds.size} dipilih)
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Master COA Baru Tersedia
            </div>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {newCoaCount}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                dari {parsedResult.coas.length} referensi ({selectedCoaCodes.size} dipilih)
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Katalog Referensi Baru
            </div>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {pendingCatalogPreview.totalNew}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                item (Utang, Investasi, Aset Tetap)
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Interactive Preview & Selection Table Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* View Switcher + Search/Filter Toolbar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 w-fit">
            <button
              type="button"
              onClick={() => setActiveView('categories')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeView === 'categories'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <FolderTree className="h-3.5 w-3.5" />
              Master Kategori ({parsedResult.categories.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveView('coa')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                activeView === 'coa'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              Master COA ({parsedResult.coas.length})
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Cari kategori atau kode COA..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30 w-56"
              />
            </div>

            {activeView === 'categories' && (
              <select
                value={sectionFilter}
                onChange={(e) =>
                  setSectionFilter(e.target.value as 'all' | SetupSheetSection)
                }
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              >
                {(Object.keys(SECTION_LABELS) as Array<'all' | SetupSheetSection>).map(
                  (key) => (
                    <option key={key} value={key}>
                      {SECTION_LABELS[key]}
                    </option>
                  )
                )}
              </select>
            )}

            <button
              type="button"
              onClick={() =>
                activeView === 'categories'
                  ? handleSelectAllCategories(true)
                  : handleSelectAllCoas(true)
              }
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition cursor-pointer"
            >
              Pilih Semua Baru
            </button>
            <button
              type="button"
              onClick={() =>
                activeView === 'categories'
                  ? handleSelectAllCategories(false)
                  : handleSelectAllCoas(false)
              }
              className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
            >
              Batal Pilih
            </button>
          </div>
        </div>

        {/* Categories Table */}
        {activeView === 'categories' && (
          <div className="overflow-x-auto">
            {filteredCategories.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Tidak ada kategori yang cocok dengan filter pencarian.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <th className="py-2.5 px-4 w-10">Pilih</th>
                    <th className="py-2.5 px-4">Nama Kategori</th>
                    <th className="py-2.5 px-4">Cabang Induk Target</th>
                    <th className="py-2.5 px-4">COA Tautan</th>
                    <th className="py-2.5 px-4">Sumber Sheet</th>
                    <th className="py-2.5 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {filteredCategories.map((cat) => {
                    const alreadyExists = isCategoryAlreadyExisting(cat.name);
                    const checked = !alreadyExists && selectedCatIds.has(cat.id);
                    return (
                      <tr
                        key={cat.id}
                        className={
                          alreadyExists
                            ? 'bg-slate-50/40 dark:bg-slate-900/40 text-slate-400 dark:text-slate-500'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-200'
                        }
                      >
                        <td className="py-2.5 px-4">
                          <input
                            type="checkbox"
                            disabled={alreadyExists}
                            checked={checked}
                            onChange={() => toggleCatSelection(cat.id)}
                            aria-label={`Pilih kategori ${cat.name}`}
                            className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500 disabled:opacity-40 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {cat.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                            {cat.reportExplanation}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 text-[11px] text-slate-600 dark:text-slate-300">
                          {cat.targetParentLabel}
                        </td>
                        <td className="py-2.5 px-4 font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                          {cat.coaCode}
                        </td>
                        <td className="py-2.5 px-4 text-[11px] text-slate-500 dark:text-slate-400">
                          {cat.sourceSheet}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {alreadyExists ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Sudah Ada
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              Baru
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* COA Table */}
        {activeView === 'coa' && (
          <div className="overflow-x-auto">
            {filteredCoas.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                Tidak ada COA tambahan pada sumber ini atau tidak cocok dengan pencarian.
              </div>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                    <th className="py-2.5 px-4 w-10">Pilih</th>
                    <th className="py-2.5 px-4">Kode</th>
                    <th className="py-2.5 px-4">Nama Akun COA</th>
                    <th className="py-2.5 px-4">Kelompok</th>
                    <th className="py-2.5 px-4">Saldo Normal</th>
                    <th className="py-2.5 px-4 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {filteredCoas.map((coa) => {
                    const alreadyExists = isCoaAlreadyExisting(coa.code, coa.name);
                    const checked = !alreadyExists && selectedCoaCodes.has(coa.code);
                    return (
                      <tr
                        key={coa.code}
                        className={
                          alreadyExists
                            ? 'bg-slate-50/40 dark:bg-slate-900/40 text-slate-400 dark:text-slate-500'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-200'
                        }
                      >
                        <td className="py-2.5 px-4">
                          <input
                            type="checkbox"
                            disabled={alreadyExists}
                            checked={checked}
                            onChange={() => toggleCoaSelection(coa.code)}
                            aria-label={`Pilih COA ${coa.code} ${coa.name}`}
                            className="h-4 w-4 rounded border-slate-300 dark:border-slate-600 text-blue-600 focus:ring-blue-500 disabled:opacity-40 cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-4 font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {coa.code}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {coa.name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {coa.description}
                          </div>
                        </td>
                        <td className="py-2.5 px-4 font-medium">{coa.category}</td>
                        <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                          {coa.normalBalance}
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          {alreadyExists ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 dark:text-slate-500">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Sudah Ada
                            </span>
                          ) : (
                            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                              Baru
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Footer: Optional Reference Catalog Additions + Apply Button */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            {pendingCatalogPreview.totalNew > 0 ? (
              <label className="inline-flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeCatalogAdditions}
                  onChange={(e) => setIncludeCatalogAdditions(e.target.checked)}
                  className="h-4 w-4 mt-0.5 rounded border-slate-300 dark:border-slate-600 text-emerald-600 focus:ring-emerald-500"
                />
                <span>
                  <span className="font-semibold inline-flex items-center gap-1">
                    <BookOpen className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Sertakan {pendingCatalogPreview.totalNew} tambahan Katalog Referensi
                  </span>
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                    {[
                      ...pendingCatalogPreview.newDebts,
                      ...pendingCatalogPreview.newInvs,
                      ...pendingCatalogPreview.newFixed.map((f) => f.name),
                    ].join(' · ')}
                  </span>
                </span>
              </label>
            ) : (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Seluruh item Katalog Referensi dari sumber ini sudah terdaftar di aplikasi.
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={handleApplySelected}
            disabled={totalSelectedCount === 0}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shrink-0"
          >
            <Plus className="h-4 w-4" />
            {totalSelectedCount > 0
              ? `Tambahkan ${selectedCoaCodes.size} COA, ${selectedCatIds.size} Kategori${
                  activeCatalogCount > 0 ? ` & ${activeCatalogCount} Katalog` : ''
                }`
              : 'Semua Referensi Sudah Terpasang'}
          </button>
        </div>
      </div>
    </div>
  );
};
