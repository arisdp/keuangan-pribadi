import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Download,
  FileJson,
  FileSpreadsheet,
  Info,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  AUDIT_DOMAIN_LABELS,
  AuditDomain,
  AuditLogEntry,
  AuditSeverity,
  clearAuditEvents,
  exportAuditEventsToCsv,
  exportAuditEventsToJson,
  getAuditEvents,
  getAuditSummaryStats,
  subscribeAuditEvents,
} from '../utils/auditLogger';
import { showToast } from '../utils/toast';

interface AuditLogModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  userDisplayName?: string;
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

function formatAuditTime(iso: string): string {
  try {
    const dt = new Date(iso);
    return dt.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return iso;
  }
}

export const AuditLogModal: React.FC<AuditLogModalProps> = ({
  isOpen,
  onClose,
  userId,
  userDisplayName,
}) => {
  const [version, setVersion] = useState(0);
  const [search, setSearch] = useState('');
  const [domainFilter, setDomainFilter] = useState<AuditDomain | 'all'>('all');
  const [severityFilter, setSeverityFilter] = useState<AuditSeverity | 'all'>('all');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isOpen) return;
    setVersion((v) => v + 1);
    return subscribeAuditEvents(() => {
      setVersion((v) => v + 1);
    });
  }, [isOpen]);

  const stats = useMemo(() => {
    void version;
    return getAuditSummaryStats(userId);
  }, [userId, version]);

  const filteredEvents: AuditLogEntry[] = useMemo(() => {
    void version;
    return getAuditEvents({
      userId,
      domain: domainFilter,
      severity: severityFilter,
      search,
    });
  }, [userId, domainFilter, severityFilter, search, version]);

  if (!isOpen) return null;

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleExportJson = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const json = exportAuditEventsToJson(filteredEvents);
    downloadTextFile(
      `nusantara-wealth-audit-log-${dateStamp}.json`,
      json,
      'application/json;charset=utf-8'
    );
    showToast({
      type: 'success',
      title: 'Log Audit Diekspor (JSON)',
      message: `${filteredEvents.length} entri audit berhasil diunduh.`,
    });
  };

  const handleExportCsv = () => {
    const dateStamp = new Date().toISOString().slice(0, 10);
    const csv = `\uFEFF${exportAuditEventsToCsv(filteredEvents)}`;
    downloadTextFile(
      `nusantara-wealth-audit-log-${dateStamp}.csv`,
      csv,
      'text/csv;charset=utf-8'
    );
    showToast({
      type: 'success',
      title: 'Log Audit Diekspor (CSV)',
      message: `${filteredEvents.length} entri audit berhasil diunduh dengan proteksi formula CSV.`,
    });
  };

  const handleClearLogs = () => {
    clearAuditEvents(userId);
    setExpandedIds({});
    showToast({
      type: 'info',
      title: 'Log Audit Sesi Dibersihkan',
      message: 'Seluruh jejak aktivitas sesi pada memori lokal telah dikosongkan.',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-slate-900/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Log Audit Aktivitas Keuangan"
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-4xl max-h-[90vh] grid grid-rows-[auto_auto_minmax(0,1fr)_auto] overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/80 dark:bg-slate-900">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-slate-900 dark:text-slate-100 tracking-tight truncate">
              Log Audit Aktivitas &amp; Perubahan State
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              Jejak terpusat sesi {userDisplayName || userId} • Otomatis menyensor data sensitif &amp; kredensial
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition cursor-pointer shrink-0"
            title="Tutup Log Audit"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Summary KPI Strip + Filter Toolbar */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 space-y-3 bg-white dark:bg-slate-900">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Total Entri</p>
              <p className="text-lg font-black text-slate-900 dark:text-slate-100 tabular-nums">
                {stats.total}
              </p>
            </div>
            <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/60 dark:bg-blue-950/30 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">Info</p>
              <p className="text-lg font-black text-blue-700 dark:text-blue-300 tabular-nums">
                {stats.bySeverity.info}
              </p>
            </div>
            <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">Peringatan</p>
              <p className="text-lg font-black text-amber-800 dark:text-amber-300 tabular-nums">
                {stats.bySeverity.warning}
              </p>
            </div>
            <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/60 dark:bg-rose-950/30 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-400">Kritis</p>
              <p className="text-lg font-black text-rose-700 dark:text-rose-300 tabular-nums">
                {stats.bySeverity.critical}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <div className="md:col-span-5 relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari aksi, ringkasan, ID entitas, atau metadata..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div className="md:col-span-4">
              <select
                value={domainFilter}
                onChange={(e) => setDomainFilter(e.target.value as AuditDomain | 'all')}
                className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
              >
                <option value="all">Semua Domain Aktivitas</option>
                {(Object.keys(AUDIT_DOMAIN_LABELS) as AuditDomain[]).map((dom) => (
                  <option key={dom} value={dom}>
                    {AUDIT_DOMAIN_LABELS[dom]} ({stats.byDomain[dom] || 0})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-3 grid grid-cols-4 gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200/80 dark:border-slate-700">
              {(['all', 'info', 'warning', 'critical'] as const).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  onClick={() => setSeverityFilter(sev)}
                  className={`py-1 rounded text-[10px] font-bold uppercase transition cursor-pointer ${
                    severityFilter === sev
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  {sev === 'all' ? 'Semua' : sev === 'warning' ? 'Warn' : sev === 'critical' ? 'Kritis' : 'Info'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Event Stream List */}
        <div className="overflow-y-auto px-5 py-3 space-y-2 bg-slate-50/50 dark:bg-slate-950/40">
          {filteredEvents.length === 0 ? (
            <div className="py-12 text-center space-y-2">
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">
                Belum ada entri log audit yang cocok
              </p>
              <p className="text-xs text-slate-400">
                Setiap perubahan transaksi, akun, utang, anggaran, master data, atau sinkronisasi PostgreSQL akan tercatat otomatis di sini.
              </p>
            </div>
          ) : (
            filteredEvents.map((entry) => {
              const isExpanded = Boolean(expandedIds[entry.id]);
              const hasDetails = Boolean(entry.metadata && Object.keys(entry.metadata).length > 0);
              const severityStyles =
                entry.severity === 'critical'
                  ? 'border-rose-200/90 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20'
                  : entry.severity === 'warning'
                  ? 'border-amber-200/90 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900';

              return (
                <div
                  key={entry.id}
                  className={`rounded-xl border px-3.5 py-2.5 transition-colors ${severityStyles}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      <div className="mt-0.5 shrink-0">
                        {entry.severity === 'critical' ? (
                          <ShieldAlert className="h-4 w-4 text-rose-600 dark:text-rose-400" />
                        ) : entry.severity === 'warning' ? (
                          <AlertTriangle className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                        ) : (
                          <Info className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-extrabold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/70 dark:border-slate-700">
                            {AUDIT_DOMAIN_LABELS[entry.domain]}
                          </span>
                          <code className="text-[11px] font-mono font-bold text-slate-800 dark:text-slate-200">
                            {entry.action}
                          </code>
                          {entry.entityId && (
                            <code className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate max-w-[180px]">
                              #{entry.entityId}
                            </code>
                          )}
                        </div>
                        <p className="text-xs text-slate-700 dark:text-slate-200 mt-1 leading-relaxed break-words">
                          {entry.summary}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {formatAuditTime(entry.timestamp)}
                      </span>
                      {hasDetails && (
                        <button
                          type="button"
                          onClick={() => toggleExpand(entry.id)}
                          className="p-1 rounded hover:bg-slate-200/60 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                          title={isExpanded ? 'Sembunyikan Detail' : 'Lihat Metadata'}
                        >
                          {isExpanded ? (
                            <ChevronDown className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronRight className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {isExpanded && hasDetails && (
                    <pre className="mt-2 p-2.5 rounded-lg bg-slate-900 text-slate-200 text-[10.5px] font-mono overflow-x-auto leading-relaxed">
                      {JSON.stringify(entry.metadata, null, 2)}
                    </pre>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <Download className="h-3.5 w-3.5 text-slate-400" />
            <span>
              Menampilkan <strong className="text-slate-800 dark:text-slate-200 tabular-nums">{filteredEvents.length}</strong> dari{' '}
              <strong className="text-slate-800 dark:text-slate-200 tabular-nums">{stats.total}</strong> entri sesi
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleClearLogs}
              disabled={stats.total === 0}
              className="px-3 py-1.5 rounded-lg text-xs font-bold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 disabled:opacity-40 transition cursor-pointer flex items-center gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Bersihkan Sesi
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={filteredEvents.length === 0}
              className="px-3 py-1.5 rounded-lg text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 disabled:opacity-40 transition cursor-pointer flex items-center gap-1.5"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Ekspor CSV
            </button>
            <button
              type="button"
              onClick={handleExportJson}
              disabled={filteredEvents.length === 0}
              className="px-3 py-1.5 rounded-lg text-xs font-bold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-40 transition cursor-pointer flex items-center gap-1.5 shadow-2xs"
            >
              <FileJson className="h-3.5 w-3.5" />
              Ekspor JSON
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
