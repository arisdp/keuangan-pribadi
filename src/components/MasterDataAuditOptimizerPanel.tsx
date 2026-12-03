import React, { useMemo, useState } from 'react';
import {
  ShieldCheck,
  AlertTriangle,
  AlertCircle,
  Sparkles,
  Wrench,
  ArrowRight,
  CheckCircle2,
  FolderTree,
  Layers,
  FileSpreadsheet,
  BookOpen,
} from 'lucide-react';
import {
  MasterAuditDomain,
  MasterAuditFinding,
  MasterAuditFixId,
  MasterAuditSeverity,
  MasterDataAuditSummary,
} from '../utils/masterDataAudit';

interface MasterDataAuditOptimizerPanelProps {
  audit: MasterDataAuditSummary;
  onExecuteSingleFix: (fixId: MasterAuditFixId) => void;
  onExecuteAllSafeFixes: () => void;
  onNavigateToSubTab: (
    subTab:
      | 'hierarchy'
      | 'coa'
      | 'tree-view'
      | 'reference-catalog'
      | 'setup-reference'
  ) => void;
}

const DOMAIN_FILTERS: Array<{ key: 'all' | MasterAuditDomain; label: string }> = [
  { key: 'all', label: 'Semua' },
  { key: 'category', label: 'Kategori' },
  { key: 'coa', label: 'COA' },
  { key: 'account', label: 'Akun' },
  { key: 'transaction', label: 'Transaksi' },
  { key: 'catalog', label: 'Katalog' },
];

const DOMAIN_LABEL: Record<MasterAuditDomain, string> = {
  category: 'Master Kategori',
  coa: 'Master COA',
  account: 'Akun & Saldo',
  transaction: 'Transaksi Historis',
  catalog: 'Katalog Referensi',
};

function severityMeta(severity: MasterAuditSeverity): {
  label: string;
  textClass: string;
  icon: React.ReactNode;
} {
  if (severity === 'critical') {
    return {
      label: 'Kritis',
      textClass: 'text-rose-700 dark:text-rose-400',
      icon: <AlertCircle className="h-3.5 w-3.5 shrink-0" />,
    };
  }
  if (severity === 'warning') {
    return {
      label: 'Peringatan',
      textClass: 'text-amber-700 dark:text-amber-400',
      icon: <AlertTriangle className="h-3.5 w-3.5 shrink-0" />,
    };
  }
  return {
    label: 'Optimasi',
    textClass: 'text-blue-700 dark:text-blue-400',
    icon: <Sparkles className="h-3.5 w-3.5 shrink-0" />,
  };
}

export const MasterDataAuditOptimizerPanel: React.FC<
  MasterDataAuditOptimizerPanelProps
> = ({
  audit,
  onExecuteSingleFix,
  onExecuteAllSafeFixes,
  onNavigateToSubTab,
}) => {
  const [domainFilter, setDomainFilter] = useState<'all' | MasterAuditDomain>(
    'all'
  );

  const visibleFindings = useMemo(() => {
    if (domainFilter === 'all') return audit.findings;
    return audit.findings.filter((f) => f.domain === domainFilter);
  }, [audit.findings, domainFilter]);

  const countByDomain = (domain: 'all' | MasterAuditDomain) => {
    if (domain === 'all') return audit.findings.length;
    return audit.findings.filter((f) => f.domain === domain).length;
  };

  return (
    <div className="space-y-5 animate-fadeIn">
      {/* Summary Header & 4-Metric Factual Coverage Strip */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/80 dark:border-blue-800/70">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                  Audit &amp; Optimasi Data Master
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pemeriksaan menyeluruh atas Kategori, COA, Akun, Transaksi Orphan, dan Katalog Referensi
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl pt-1">
              Setiap perbaikan bersifat <span className="font-semibold text-emerald-700 dark:text-emerald-400">aman &amp; non-destruktif</span>—tidak pernah menghapus transaksi atau menimpa kode COA valid Anda, serta otomatis tercatat pada Log Master.
            </p>
          </div>

          {audit.totalOpenIssues > 1 && (
            <button
              type="button"
              onClick={onExecuteAllSafeFixes}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer whitespace-nowrap shrink-0 self-start"
            >
              <Wrench className="h-3.5 w-3.5" />
              Optimalkan Semua ({audit.totalOpenIssues} Temuan)
            </button>
          )}
        </div>

        {/* Factual Coverage Metrics */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Temuan Terbuka
            </div>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span
                className={`text-xl font-bold ${
                  audit.totalOpenIssues === 0
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : audit.criticalCount > 0
                    ? 'text-rose-700 dark:text-rose-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {audit.totalOpenIssues}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {audit.criticalCount} kritis · {audit.warningCount} peringatan
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Tautan COA Kategori
            </div>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {audit.categoryCoaCoveragePct}%
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {audit.totalCategoryItems} item · {audit.totalCoaEntries} COA
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              COA Eksplisit Akun
            </div>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {audit.accountCoaCoveragePct}%
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {audit.totalAccounts} akun aktif
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-4 py-3">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Kategori Transaksi Terdaftar
            </div>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-bold text-slate-900 dark:text-slate-100">
                {audit.transactionCategoryCoveragePct}%
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {audit.orphanTransactionCount > 0
                  ? `${audit.orphanTransactionCount} tx orphan`
                  : `${audit.totalTransactions} tx terpetakan`}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Findings List or Clean Optimal State */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
        {/* Domain Filter Toolbar */}
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700">
            {DOMAIN_FILTERS.map((f) => {
              const count = countByDomain(f.key);
              const active = domainFilter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setDomainFilter(f.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap tabular-nums ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {f.label} ({count})
                </button>
              );
            })}
          </div>

          <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            Menampilkan {visibleFindings.length} dari {audit.findings.length} temuan
          </span>
        </div>

        {/* Clean Zero-Issue State */}
        {audit.totalOpenIssues === 0 ? (
          <div className="p-8 text-center space-y-5">
            <div className="inline-flex items-center justify-center h-12 w-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800/70">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <div className="space-y-1 max-w-lg mx-auto">
              <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Seluruh Data Master Optimal &amp; Konsisten
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                Tidak ada tautan COA rusak, kategori duplikat, akun tak terpetakan, atau transaksi orphan. Anda dapat melanjutkan pengelolaan harian dengan cepat melalui pintasan berikut:
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => onNavigateToSubTab('hierarchy')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <FolderTree className="h-3.5 w-3.5" />
                Kelola Kategori
              </button>
              <button
                type="button"
                onClick={() => onNavigateToSubTab('coa')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <Layers className="h-3.5 w-3.5" />
                Kelola COA
              </button>
              <button
                type="button"
                onClick={() => onNavigateToSubTab('setup-reference')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                Impor Referensi Setup
              </button>
              <button
                type="button"
                onClick={() => onNavigateToSubTab('reference-catalog')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 hover:bg-slate-200/80 dark:hover:bg-slate-700 transition cursor-pointer"
              >
                <BookOpen className="h-3.5 w-3.5" />
                Katalog Referensi
              </button>
            </div>
          </div>
        ) : visibleFindings.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
            Tidak ada temuan pada domain ini. Seluruh entri sudah bersih.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {visibleFindings.map((finding: MasterAuditFinding) => {
              const sev = severityMeta(finding.severity);
              const previewItems = finding.affectedLabels.slice(0, 6);
              const remainingCount = Math.max(
                0,
                finding.affectedLabels.length - previewItems.length
              );

              return (
                <div
                  key={finding.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    {/* Clean Unboxed Metadata Line */}
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <span
                        className={`inline-flex items-center gap-1 ${sev.textClass}`}
                      >
                        {sev.icon}
                        {sev.label}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-500 dark:text-slate-400 font-medium">
                        {DOMAIN_LABEL[finding.domain]}
                      </span>
                      <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">
                        ·
                      </span>
                      <span className="text-slate-600 dark:text-slate-300 font-mono tabular-nums text-[11px]">
                        {finding.affectedCount} item terdampak
                      </span>
                    </div>

                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {finding.title}
                    </h4>

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      {finding.description} {finding.impactNote}
                    </p>

                    {previewItems.length > 0 && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          Pratinjau:{' '}
                        </span>
                        <span>{previewItems.join(' · ')}</span>
                        {remainingCount > 0 && (
                          <span className="font-medium text-slate-600 dark:text-slate-300">
                            {' '}
                            · +{remainingCount} lainnya
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Per-Issue 1-Click Safe Fix + Manual Jump */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {finding.canAutoFix && (
                      <button
                        type="button"
                        onClick={() => onExecuteSingleFix(finding.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-blue-600 hover:bg-blue-700 text-white transition cursor-pointer whitespace-nowrap"
                      >
                        <Wrench className="h-3.5 w-3.5" />
                        {finding.fixActionLabel}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => onNavigateToSubTab(finding.targetSubTab)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700/70 transition cursor-pointer whitespace-nowrap"
                    >
                      Buka Editor
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
