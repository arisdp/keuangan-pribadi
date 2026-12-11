import React, { useState, useEffect, useMemo } from 'react';
import { showToast } from '../utils/toast';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  CartesianGrid,
} from 'recharts';
import {
  CategoryNode,
  flattenCategoryHierarchy,
  addCategoryNode,
  updateCategoryNodeCoa,
  updateCategoryNodeIcon,
  deleteCategoryNode,
  renameCategoryNode,
  findCategoryNode,
  mergeMissingDefaultCategories,
  resolveCategoryCoaInfo,
  getCategoriesLinkedToCoa,
} from '../categoryHierarchy';
import { Account, AppUiMode, Transaction, KprPreset, KprCoaMappingConfig } from '../types';
import { DEFAULT_KPR_PRESETS, DEFAULT_KPR_COA_MAPPING } from '../utils/kprPresets';
import { D3CoaInteractiveTree } from './D3CoaInteractiveTree';
import { AccountBrandBadge, CategoryIconBadge, CoaIconBadge, IconPickerButton } from './FinanceIcons';
import {
  autoMatchAccountsIcons,
  autoMatchCategoryTreeIcons,
  autoMatchCoaListIcons,
  detectIndonesianBrandByName,
  resolveAccountVisual,
  resolveCategoryVisual,
} from '../utils/iconRegistry';
import { maskSensitiveAccountNumber } from '../utils/localAccountNumberVault';
import { ErrorBoundary } from './ErrorBoundary';
import { SchemaDebugModal } from './SchemaDebugModal';
import { DatabaseDiagnostics } from './DatabaseDiagnostics';
import { DatabaseSchemaFixer } from './DatabaseSchemaFixer';
import { MasterKprPresetsPanel } from './MasterKprPresetsPanel';
import { MasterReferenceCatalogPanel } from './MasterReferenceCatalogPanel';
import { MasterSetupSheetReferencePanel } from './MasterSetupSheetReferencePanel';
import { MasterDataAuditOptimizerPanel } from './MasterDataAuditOptimizerPanel';
import {
  deduplicateCategoryTree,
  fixInvalidCategoryCoaLinks,
  MasterAuditFixId,
  mergeMissingDefaultCoas,
  optimizeReferenceCatalog,
  registerOrphanTransactionCategories,
  runMasterDataAudit,
  syncAccountsExplicitCoaCodes,
} from '../utils/masterDataAudit';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  MasterReferenceCatalog,
} from '../utils/masterReferenceCatalog';
import {
  AccountCOA,
  DEFAULT_COA_LIST,
  getStoredCoaList,
  saveStoredCoaList,
  getAccountCoaMapping,
  getCoaReportScope,
  synchronizeAccountsAndCOA,
  CoaSyncReport,
  addMasterChangeLog,
  getMasterChangeLogs,
  factoryResetMasterData,
  subscribeMasterConfigUpdates,
  MasterChangeLog,
} from '../coaUtils';
export { DEFAULT_COA_LIST };
export type { AccountCOA };
import {
  Database,
  FolderTree,
  Plus,
  Trash2,
  ChevronRight,
  ChevronDown,
  Search,
  Tag,
  Layers,
  Check,
  RotateCcw,
  Pencil,
  X,
  CreditCard,
  Building2,
  Wallet,
  Banknote,
  ShieldCheck,
  ArrowRightLeft,
  CheckCircle2,
  Info,
  BookOpen,
  Filter,
  AlertTriangle,
  BarChart3,
  Activity,
  Archive,
  Zap,
  Sparkles,
  RefreshCw,
  PieChart,
  ArrowRight,
  MinusCircle,
  XCircle,
  Shield,
  Download,
  Upload,
  History,
  CheckSquare,
  Square,
  ListFilter,
  Home,
  Link2,
  FileSpreadsheet,
} from 'lucide-react';

interface MasterCategoryManagerProps {
  categories: CategoryNode[];
  accounts?: Account[];
  transactions?: Transaction[];
  kprPresets?: KprPreset[];
  kprCoaMapping?: KprCoaMappingConfig;
  referenceCatalog?: MasterReferenceCatalog;
  onUpdateReferenceCatalog?: (updatedCatalog: MasterReferenceCatalog) => void;
  onResetReferenceCatalog?: () => void;
  onUpdateKprPresets?: (updatedPresets: KprPreset[]) => void;
  onResetKprPresets?: () => void;
  onUpdateKprCoaMapping?: (updatedMapping: KprCoaMappingConfig) => void;
  onResetKprCoaMapping?: () => void;
  onUpdateCategories: (newCategories: CategoryNode[]) => void;
  onResetToDefault: () => void;
  onBulkMoveTransactions?: (sourceCategories: string[], targetCategory: string) => void;
  onReassignTransactionCategory?: (txId: string, newCategory: string) => void;
  onOpenBackupModal?: () => void;
  onUpdateAccounts?: (updatedAccounts: Account[]) => void;
  onFactoryReset?: () => void;
  uiMode?: AppUiMode;
  onChangeUiMode?: (mode: AppUiMode) => void;
}

// Helper to collect all category names in a node subtree
const getAllCategoryNamesInNode = (node: CategoryNode): string[] => {
  let names = [node.name];
  if (node.children) {
    node.children.forEach((c) => {
      names = names.concat(getAllCategoryNamesInNode(c));
    });
  }
  return names;
};

// Helper to flatten all selectable category names for bulk transfer target dropdown
const getFlatCategoryList = (nodes: CategoryNode[]): string[] => {
  let list: string[] = [];
  nodes.forEach((n) => {
    if (n.type !== 'type') {
      list.push(n.name);
    }
    if (n.children && n.children.length > 0) {
      list = list.concat(getFlatCategoryList(n.children));
    }
  });
  return Array.from(new Set(list));
};

// Visual Tree Component showing COA -> Accounts hierarchy
const CoaAccountTreeVisual: React.FC<{
  coaList?: AccountCOA[];
  accounts?: Account[];
  onUpdateAccounts?: (updatedAccounts: Account[]) => void;
}> = ({ coaList = [], accounts = [], onUpdateAccounts }) => {
  const safeCoaList = Array.isArray(coaList) ? coaList : [];
  const safeAccounts = Array.isArray(accounts) ? accounts : [];

  const categories = [
    { key: 'Asset', name: '1000 - ASET (Aktiva Lancar, Kas & Bank)', badgeBg: 'bg-emerald-600 text-white', border: 'border-emerald-200 bg-emerald-50/30 dark:bg-emerald-950/20 dark:border-emerald-900' },
    { key: 'Liability', name: '2000 - KEWAJIBAN (Utang Kartu Kredit & Pinjaman)', badgeBg: 'bg-rose-600 text-white', border: 'border-rose-200 bg-rose-50/30 dark:bg-rose-950/20 dark:border-rose-900' },
    { key: 'Equity', name: '3000 - EKUITAS (Modal & Saldo Awal)', badgeBg: 'bg-purple-600 text-white', border: 'border-purple-200 bg-purple-50/30 dark:bg-purple-950/20 dark:border-purple-900' },
    { key: 'Income', name: '4000 - PENDAPATAN (Hasil Penjualan & Gaji)', badgeBg: 'bg-blue-600 text-white', border: 'border-blue-200 bg-blue-50/30 dark:bg-blue-950/20 dark:border-blue-900' },
    { key: 'Expense', name: '5000 - BEBAN & PENGELUARAN OPERASIONAL', badgeBg: 'bg-amber-600 text-white', border: 'border-amber-200 bg-amber-50/30 dark:bg-amber-950/20 dark:border-amber-900' },
  ];

  return (
    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-6 animate-fadeIn">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div>
          <h3 className="font-extrabold text-slate-800 dark:text-slate-100 text-base flex items-center gap-2">
            <FolderTree className="h-5 w-5 text-blue-600" />
            <span>Pohon Visualisasi Hierarki Relasi COA & Akun Rekening</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            Menampilkan hubungan bertingkat dari Kategori COA Utama ➔ Kode Perkiraan COA ➔ Akun Rekening Keuangan secara visual.
          </p>
        </div>
      </div>

      <div className="space-y-4">
        {categories.map((cat) => {
          const coasInCategory = safeCoaList.filter((c) => c && c.category === cat.key);
          return (
            <div key={cat.key} className={`border rounded-2xl p-4 space-y-3.5 ${cat.border}`}>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={`px-2.5 py-1 text-xs font-black rounded-lg shadow-xs ${cat.badgeBg}`}>
                    {cat.key}
                  </span>
                  <h4 className="font-black text-slate-800 dark:text-slate-200 text-sm">{cat.name}</h4>
                </div>
                <span className="text-xs font-extrabold text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700">
                  {coasInCategory.length} Kode COA
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {coasInCategory.map((coa) => {
                  if (!coa || !coa.code) return null;
                  const linkedAccounts = safeAccounts.filter((a) => {
                    if (!a) return false;
                    try {
                      const mapping = getAccountCoaMapping(a, safeCoaList);
                      return mapping && mapping.code === coa.code;
                    } catch (err) {
                      return false;
                    }
                  });

                  return (
                    <div
                      key={coa.code}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5 shadow-xs"
                    >
                      <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <CoaIconBadge coa={coa} coaList={safeCoaList} size="sm" />
                          <span className="font-mono font-black text-xs bg-slate-900 dark:bg-blue-600 text-white px-2 py-0.5 rounded shrink-0">
                            {coa.code}
                          </span>
                          <span className="font-extrabold text-slate-800 dark:text-slate-100 text-xs truncate">
                            {coa.name || 'Tanpa Nama COA'}
                          </span>
                        </div>
                        <span className="text-[10px] font-mono font-bold text-slate-400 uppercase shrink-0">
                          {coa.normalBalance || 'Debet'}
                        </span>
                      </div>

                      {/* Linked Accounts under this COA */}
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          <span>Akun Rekening Terhubung ({linkedAccounts.length})</span>
                          {linkedAccounts.length === 0 && (
                            <span className="text-amber-600 dark:text-amber-400 font-bold text-[9px]">Belum Ada Rekening</span>
                          )}
                        </div>

                        {linkedAccounts.length > 0 ? (
                          <div className="space-y-1.5">
                            {linkedAccounts.map((acc) => (
                              <div
                                key={acc.id || Math.random()}
                                className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 rounded-lg p-2 text-xs"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <AccountBrandBadge account={acc} size="sm" />
                                  <div className="min-w-0">
                                    <p className="font-extrabold text-slate-800 dark:text-slate-200 text-xs truncate">
                                      {acc.name || 'Rekening Unnamed'}
                                    </p>
                                    <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                                      {acc.accountNumber ? `No: ${maskSensitiveAccountNumber(acc.accountNumber, acc.type)}` : acc.type || 'Akun'}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 rounded shrink-0">
                                  Rp {(acc.currentBalance ?? (acc as any).balance ?? 0).toLocaleString('id-ID')}
                                </span>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="p-2.5 bg-slate-50 dark:bg-slate-800/40 border border-dashed border-slate-200 dark:border-slate-700 rounded-lg text-center text-[11px] text-slate-400 font-medium italic">
                            Tidak ada akun rekening yang merujuk ke COA {coa.code}.
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};

// Log Riwayat Change Tracker Component
const MasterChangeLogTable: React.FC<{
  logs: MasterChangeLog[];
}> = ({ logs }) => {
  const [filterAction, setFilterAction] = useState<string>('ALL');
  const [search, setSearch] = useState<string>('');

  const filteredLogs = logs.filter((log) => {
    if (filterAction !== 'ALL' && log.action !== filterAction) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      return (
        log.targetName.toLowerCase().includes(q) ||
        log.details.toLowerCase().includes(q) ||
        log.targetType.toLowerCase().includes(q)
      );
    }
    return true;
  });

  return (
    <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4 animate-fadeIn">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
        <div>
          <h3 className="font-extrabold text-slate-800 dark:text-slate-100 text-base flex items-center gap-2">
            <History className="h-5 w-5 text-blue-600" />
            <span>Log Riwayat Perubahan Master Data (Audit Trail)</span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-0.5">
            Melacak setiap modifikasi pada Master COA, Master Kategori, dan Akun Rekening secara transparan.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={filterAction}
            onChange={(e) => setFilterAction(e.target.value)}
            className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 focus:outline-none"
          >
            <option value="ALL">Semua Jenis Aksi</option>
            <option value="CREATE">CREATE (Tambah)</option>
            <option value="UPDATE">UPDATE (Ubah/Edit)</option>
            <option value="DELETE">DELETE (Hapus)</option>
            <option value="RECONCILE">RECONCILE (Rekonsiliasi)</option>
            <option value="SYNC">SYNC (Sinkronisasi)</option>
          </select>
        </div>
      </div>

      <div className="relative">
        <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
        <input
          type="text"
          placeholder="Cari dalam log riwayat..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-4 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-xl">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
            <tr>
              <th className="py-3 px-4">Waktu Modifikasi</th>
              <th className="py-3 px-4">Tipe Master</th>
              <th className="py-3 px-4">Nama Target</th>
              <th className="py-3 px-4">Jenis Aksi</th>
              <th className="py-3 px-4">Rincian Perubahan</th>
              <th className="py-3 px-4">Diubah Oleh</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium text-slate-700 dark:text-slate-300">
            {filteredLogs.length > 0 ? (
              filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition">
                  <td className="py-3 px-4 font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleString('id-ID')}
                  </td>
                  <td className="py-3 px-4 font-bold text-slate-800 dark:text-slate-200">
                    <span className="px-2 py-0.5 bg-slate-100 dark:bg-slate-800 rounded text-[10px] border border-slate-200 dark:border-slate-700">
                      {log.targetType}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-black text-slate-900 dark:text-white">{log.targetName}</td>
                  <td className="py-3 px-4">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-black ${
                        log.action === 'CREATE'
                          ? 'bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300'
                          : log.action === 'UPDATE'
                          ? 'bg-blue-100 dark:bg-blue-950/80 text-blue-800 dark:text-blue-300'
                          : log.action === 'DELETE'
                          ? 'bg-rose-100 dark:bg-rose-950/80 text-rose-800 dark:text-rose-300'
                          : log.action === 'RECONCILE'
                          ? 'bg-purple-100 dark:bg-purple-950/80 text-purple-800 dark:text-purple-300'
                          : 'bg-amber-100 dark:bg-amber-950/80 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {log.action}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-600 dark:text-slate-300 text-[11px]">{log.details}</td>
                  <td className="py-3 px-4 text-slate-400 font-mono text-[10px]">{(log as any).performedBy || 'System'}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-400 font-medium text-xs">
                  Belum ada catatan log perubahan master data.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
};

export const MasterCategoryManager: React.FC<MasterCategoryManagerProps> = ({
  categories,
  accounts = [],
  transactions = [],
  kprPresets = DEFAULT_KPR_PRESETS,
  kprCoaMapping = DEFAULT_KPR_COA_MAPPING,
  referenceCatalog = DEFAULT_MASTER_REFERENCE_CATALOG,
  onUpdateReferenceCatalog,
  onResetReferenceCatalog,
  onUpdateKprPresets,
  onResetKprPresets,
  onUpdateKprCoaMapping,
  onResetKprCoaMapping,
  onUpdateCategories,
  onResetToDefault,
  onBulkMoveTransactions,
  onReassignTransactionCategory,
  onOpenBackupModal,
  onUpdateAccounts,
  onFactoryReset,
  uiMode = 'advanced',
  onChangeUiMode,
}) => {
  const isPersonalMode = uiMode === 'personal';
  type MasterSubTabKey =
    | 'audit-optimizer'
    | 'hierarchy'
    | 'coa'
    | 'tree-view'
    | 'd3-tree'
    | 'logs'
    | 'db-diagnostics'
    | 'kpr-master'
    | 'reference-catalog'
    | 'setup-reference';

  type MasterWorkflowGroupKey = 'core' | 'audit' | 'reference';

  const [activeSubTab, setActiveSubTab] = useState<MasterSubTabKey>('hierarchy');
  const [quickJumpQuery, setQuickJumpQuery] = useState<string>('');
  const [isQuickJumpOpen, setIsQuickJumpOpen] = useState<boolean>(false);
  const [showSchemaDebugModal, setShowSchemaDebugModal] = useState<boolean>(false);

  useEffect(() => {
    if (
      isPersonalMode &&
      (activeSubTab === 'coa' ||
        activeSubTab === 'tree-view' ||
        activeSubTab === 'd3-tree' ||
        activeSubTab === 'db-diagnostics' ||
        activeSubTab === 'setup-reference')
    ) {
      setActiveSubTab('hierarchy');
    }
  }, [isPersonalMode, activeSubTab]);

  // Bulk Accounts Selection state
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [bulkTargetCoaCode, setBulkTargetCoaCode] = useState<string>('1200');
  const [bulkSuccessMsg, setBulkSuccessMsg] = useState<string | null>(null);

  // Change Logs state
  const [changeLogs, setChangeLogs] = useState<MasterChangeLog[]>([]);
  const [logSearchQuery, setLogSearchQuery] = useState<string>('');
  const [logActionFilter, setLogActionFilter] = useState<string>('ALL');

  useEffect(() => {
    setChangeLogs(getMasterChangeLogs());
  }, [activeSubTab]);

  const [searchQuery, setSearchQuery] = useState('');
  const [expandedNodes, setExpandedNodes] = useState<Record<string, boolean>>({
    'type-asset': true,
    'type-liability': true,
    'type-equity': true,
    'type-income': true,
    'type-expense': true,
    'grp-pendapatan-tetap': true,
    'grp-pendapatan-tidak-tetap': true,
    'grp-kebutuhan-rumah-tangga': true,
    'grp-bank-finansial': true,
    'grp-pengeluaran-lainnya': true,
    'grp-kpr-properti': true,
  });

  // COA List state synced with PostgreSQL via centralized coaUtils store
  const [coaList, setCoaList] = useState<AccountCOA[]>(() => getStoredCoaList());

  useEffect(() => {
    const unsubscribe = subscribeMasterConfigUpdates(() => {
      const latestCoas = getStoredCoaList();
      setCoaList((prev) => (JSON.stringify(prev) === JSON.stringify(latestCoas) ? prev : latestCoas));
      const latestLogs = getMasterChangeLogs();
      setChangeLogs((prev) => (JSON.stringify(prev) === JSON.stringify(latestLogs) ? prev : latestLogs));
    });
    return unsubscribe;
  }, []);

  React.useEffect(() => {
    const currentStored = getStoredCoaList();
    if (JSON.stringify(currentStored) !== JSON.stringify(coaList)) {
      saveStoredCoaList(coaList);
    }
  }, [coaList]);

  const [coaSearchQuery, setCoaSearchQuery] = useState('');

  // Full deterministic Master Data Audit (Categories, COA, Accounts, Orphan Transactions, Catalog)
  const masterAudit = useMemo(
    () =>
      runMasterDataAudit({
        categories,
        coaList,
        accounts,
        transactions,
        referenceCatalog,
      }),
    [categories, coaList, accounts, transactions, referenceCatalog]
  );

  const activeWorkflowGroup: MasterWorkflowGroupKey = useMemo(() => {
    if (
      activeSubTab === 'audit-optimizer' ||
      activeSubTab === 'logs' ||
      activeSubTab === 'db-diagnostics'
    ) {
      return 'audit';
    }
    if (
      activeSubTab === 'setup-reference' ||
      activeSubTab === 'reference-catalog' ||
      activeSubTab === 'kpr-master'
    ) {
      return 'reference';
    }
    return 'core';
  }, [activeSubTab]);

  const quickJumpResults = useMemo(() => {
    const q = quickJumpQuery.trim().toLowerCase();
    if (!q) return { tabs: [], categories: [], coas: [] };

    const tabCatalog: Array<{
      id: MasterSubTabKey;
      label: string;
      keywords: string;
      advancedOnly?: boolean;
    }> = [
      { id: 'hierarchy', label: 'Master Kategori & COA', keywords: 'kategori coa hierarki tree tambah terpadu' },
      { id: 'coa', label: 'Akun Rekening & Kode COA (Lanjutan)', keywords: 'coa akun rekening chart of accounts massal', advancedOnly: true },
      { id: 'tree-view', label: 'Pohon Relasi COA & Akun', keywords: 'relasi pohon akun', advancedOnly: true },
      { id: 'd3-tree', label: 'Interactive D3 Tree', keywords: 'visualisasi d3 diagram', advancedOnly: true },
      { id: 'audit-optimizer', label: 'Audit & Optimasi Master', keywords: 'audit optimasi orphan perbaikan duplikat' },
      { id: 'logs', label: 'Log Master', keywords: 'riwayat log perubahan audit trail' },
      { id: 'db-diagnostics', label: 'Diagnostik & Skema DB', keywords: 'database postgresql skema diagnostik', advancedOnly: true },
      { id: 'setup-reference', label: 'Referensi Sheet Setup', keywords: 'sheet setup csv google sheets impor', advancedOnly: true },
      { id: 'reference-catalog', label: 'Katalog Referensi', keywords: 'katalog dropdown utang investasi ptkp' },
      { id: 'kpr-master', label: 'Master Data KPR', keywords: 'kpr preset properti bunga' },
    ];

    const matchedTabs = tabCatalog.filter(
      (t) =>
        (!isPersonalMode || !t.advancedOnly) &&
        (t.label.toLowerCase().includes(q) || t.keywords.includes(q))
    );
    const flatCats = flattenCategoryHierarchy(categories);
    const matchedCats = flatCats
      .filter(
        (c) =>
          c.type !== 'type' &&
          (c.name.toLowerCase().includes(q) ||
            (c.coaCode || '').toLowerCase().includes(q))
      )
      .slice(0, 6);
    const matchedCoas = isPersonalMode
      ? []
      : coaList
      .filter(
        (c) =>
          c.code.toLowerCase().includes(q) ||
          c.name.toLowerCase().includes(q) ||
          c.category.toLowerCase().includes(q)
      )
      .slice(0, 6);

    return { tabs: matchedTabs, categories: matchedCats, coas: matchedCoas };
  }, [quickJumpQuery, categories, coaList]);

  const executeSingleMasterFix = (fixId: MasterAuditFixId) => {
    switch (fixId) {
      case 'missing-default-coas': {
        const nextCoas = mergeMissingDefaultCoas(coaList);
        const added = nextCoas.length - coaList.length;
        if (added > 0) {
          setCoaList(nextCoas);
          addMasterChangeLog(
            'COA',
            'Audit & Optimasi Master',
            'SYNC',
            `Melengkapi ${added} kode COA standar bawaan secara aditif.`,
            'User Admin'
          );
          setChangeLogs(getMasterChangeLogs());
          showToast({
            type: 'success',
            title: 'COA Standar Dilengkapi',
            message: `${added} kode COA bawaan ditambahkan tanpa mengubah akun eksisting.`,
          });
        }
        break;
      }
      case 'missing-default-categories': {
        const nextCats = mergeMissingDefaultCategories(categories);
        onUpdateCategories(nextCats);
        addMasterChangeLog(
          'Category',
          'Audit & Optimasi Master',
          'SYNC',
          'Menambahkan kategori bawaan aplikasi yang belum aktif secara aditif.',
          'User Admin'
        );
        setChangeLogs(getMasterChangeLogs());
        showToast({
          type: 'success',
          title: 'Kategori Bawaan Dilengkapi',
          message: 'Kategori standar yang belum ada telah ditambahkan dengan aman.',
        });
        break;
      }
      case 'invalid-category-coa-links': {
        const res = fixInvalidCategoryCoaLinks(categories, coaList);
        if (res.fixedCount > 0) {
          onUpdateCategories(res.nextCategories);
          addMasterChangeLog(
            'Category',
            'Audit & Optimasi Master',
            'UPDATE',
            `Memperbaiki ${res.fixedCount} tautan COA kategori yang kosong/tidak valid.`,
            'User Admin'
          );
          setChangeLogs(getMasterChangeLogs());
          showToast({
            type: 'success',
            title: 'Tautan COA Kategori Diperbaiki',
            message: `${res.fixedCount} kategori kini tertaut ke kode COA aktif yang valid.`,
          });
        }
        break;
      }
      case 'duplicate-category-names': {
        const res = deduplicateCategoryTree(categories);
        if (res.removedCount > 0) {
          onUpdateCategories(res.nextCategories);
          addMasterChangeLog(
            'Category',
            'Audit & Optimasi Master',
            'UPDATE',
            `Membersihkan ${res.removedCount} duplikat nama kategori identik.`,
            'User Admin'
          );
          setChangeLogs(getMasterChangeLogs());
          showToast({
            type: 'success',
            title: 'Duplikat Kategori Dibersihkan',
            message: `${res.removedCount} entri duplikat identik dirapikan tanpa memengaruhi histori transaksi.`,
          });
        }
        break;
      }
      case 'accounts-missing-explicit-coa': {
        const res = syncAccountsExplicitCoaCodes(accounts, coaList);
        if (res.syncedCount > 0 && onUpdateAccounts) {
          onUpdateAccounts(res.nextAccounts);
          addMasterChangeLog(
            'COA',
            'Sinkronisasi Akun',
            'SYNC',
            `Menetapkan kode COA eksplisit untuk ${res.syncedCount} akun aktif.`,
            'User Admin'
          );
          setChangeLogs(getMasterChangeLogs());
          showToast({
            type: 'success',
            title: 'COA Akun Disinkronkan',
            message: `${res.syncedCount} akun kini memiliki kode COA eksplisit yang valid.`,
          });
        }
        break;
      }
      case 'orphan-transaction-categories': {
        const res = registerOrphanTransactionCategories(
          categories,
          transactions,
          coaList
        );
        if (res.addedNames.length > 0) {
          onUpdateCategories(res.nextCategories);
          addMasterChangeLog(
            'Category',
            'Kategori Transaksi Orphan',
            'CREATE',
            `Mendaftarkan ${res.addedNames.length} kategori orphan dari transaksi historis (${res.addedNames.join(', ')}).`,
            'User Admin'
          );
          setChangeLogs(getMasterChangeLogs());
          showToast({
            type: 'success',
            title: 'Kategori Orphan Terdaftar',
            message: `${res.addedNames.length} kategori transaksi historis ditambahkan ke Master Kategori.`,
          });
        }
        break;
      }
      case 'duplicate-reference-catalog': {
        const res = optimizeReferenceCatalog(referenceCatalog);
        if (res.removedCount > 0 && onUpdateReferenceCatalog) {
          onUpdateReferenceCatalog(res.nextCatalog);
          addMasterChangeLog(
            'Category',
            'Katalog Referensi Master',
            'UPDATE',
            `Merapikan ${res.removedCount} entri duplikat/kosong di Katalog Referensi.`,
            'User Admin'
          );
          setChangeLogs(getMasterChangeLogs());
          showToast({
            type: 'success',
            title: 'Katalog Referensi Dirapikan',
            message: `${res.removedCount} duplikat/entri kosong telah dibersihkan.`,
          });
        }
        break;
      }
    }
  };

  const executeAllSafeMasterFixes = () => {
    let workingCoas = mergeMissingDefaultCoas(coaList);
    const addedCoas = workingCoas.length - coaList.length;

    let workingCats = mergeMissingDefaultCategories(categories);
    const fixedLinks = fixInvalidCategoryCoaLinks(workingCats, workingCoas);
    workingCats = fixedLinks.nextCategories;
    const dedupedCats = deduplicateCategoryTree(workingCats);
    workingCats = dedupedCats.nextCategories;
    const registeredOrphans = registerOrphanTransactionCategories(
      workingCats,
      transactions,
      workingCoas
    );
    workingCats = registeredOrphans.nextCategories;

    const syncedAcc = syncAccountsExplicitCoaCodes(accounts, workingCoas);
    const cleanedCat = optimizeReferenceCatalog(referenceCatalog);

    const actions: string[] = [];
    if (addedCoas > 0) {
      setCoaList(workingCoas);
      actions.push(`${addedCoas} COA standar`);
    }
    if (workingCats !== categories) {
      onUpdateCategories(workingCats);
      if (fixedLinks.fixedCount > 0) actions.push(`${fixedLinks.fixedCount} tautan COA`);
      if (dedupedCats.removedCount > 0) actions.push(`${dedupedCats.removedCount} duplikat kategori`);
      if (registeredOrphans.addedNames.length > 0) actions.push(`${registeredOrphans.addedNames.length} kategori orphan`);
    }
    if (syncedAcc.syncedCount > 0 && onUpdateAccounts) {
      onUpdateAccounts(syncedAcc.nextAccounts);
      actions.push(`${syncedAcc.syncedCount} COA akun`);
    }
    if (cleanedCat.removedCount > 0 && onUpdateReferenceCatalog) {
      onUpdateReferenceCatalog(cleanedCat.nextCatalog);
      actions.push(`${cleanedCat.removedCount} entri katalog`);
    }

    if (actions.length > 0) {
      addMasterChangeLog(
        'Category',
        'Optimasi Menyeluruh Data Master',
        'SYNC',
        `Optimasi otomatis aman diterapkan: ${actions.join(', ')}.`,
        'User Admin'
      );
      setChangeLogs(getMasterChangeLogs());
      showToast({
        type: 'success',
        title: 'Data Master Berhasil Dioptimalkan',
        message: `Perbaikan diterapkan: ${actions.join(', ')}.`,
        duration: 4500,
      });
    } else {
      showToast({
        type: 'info',
        title: 'Sudah Optimal',
        message: 'Tidak ada perbaikan tambahan yang diperlukan.',
      });
    }
  };

  // Add COA State
  const [showAddCoaModal, setShowAddCoaModal] = useState(false);
  const [newCoaCode, setNewCoaCode] = useState('');
  const [newCoaName, setNewCoaName] = useState('');
  const [newCoaCategory, setNewCoaCategory] = useState<'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense'>('Expense');
  const [newCoaBalance, setNewCoaBalance] = useState<'Debet' | 'Kredit'>('Debet');
  const [newCoaDesc, setNewCoaDesc] = useState('');
  const [newCoaIconKey, setNewCoaIconKey] = useState<string | undefined>(undefined);

  // Edit COA State
  const [editingCoa, setEditingCoa] = useState<AccountCOA | null>(null);
  const [editCoaCode, setEditCoaCode] = useState('');
  const [editCoaName, setEditCoaName] = useState('');
  const [editCoaCategory, setEditCoaCategory] = useState<'Asset' | 'Liability' | 'Equity' | 'Income' | 'Expense'>('Expense');
  const [editCoaBalance, setEditCoaBalance] = useState<'Debet' | 'Kredit'>('Debet');
  const [editCoaDesc, setEditCoaDesc] = useState('');
  const [editCoaIconKey, setEditCoaIconKey] = useState<string | undefined>(undefined);

  const startEditCoa = (item: AccountCOA) => {
    setEditingCoa(item);
    setEditCoaCode(item.code);
    setEditCoaName(item.name);
    setEditCoaCategory(item.category);
    setEditCoaBalance(item.normalBalance);
    setEditCoaDesc(item.description);
    setEditCoaIconKey(item.iconKey);
  };

  const handleEditCoaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCoa || !editCoaCode.trim() || !editCoaName.trim()) return;

    if (
      editCoaCode.trim() !== editingCoa.code &&
      coaList.some((c) => c.code === editCoaCode.trim())
    ) {
      showToast({
        type: 'warning',
        title: 'Kode COA Sudah Digunakan',
        message: `Kode perkiraan akun "${editCoaCode}" sudah digunakan oleh akun lain.`,
      });
      return;
    }

    const updatedItem: AccountCOA = {
      code: editCoaCode.trim(),
      name: editCoaName.trim(),
      category: editCoaCategory,
      normalBalance: editCoaBalance,
      description: editCoaDesc.trim(),
      iconKey: editCoaIconKey?.trim() || undefined,
    };

    setCoaList((prev) =>
      prev
        .map((c) => (c.code === editingCoa.code ? updatedItem : c))
        .sort((a, b) => a.code.localeCompare(b.code))
    );

    addMasterChangeLog(
      'COA',
      updatedItem.name,
      'UPDATE',
      `Master COA [${editingCoa.code} - ${editingCoa.name}] diperbarui menjadi [${updatedItem.code} - ${updatedItem.name}]`,
      'User Admin'
    );

    setEditingCoa(null);
  };

  const handleDeleteCoa = (code: string, name: string) => {
    setConfirmModal({
      isOpen: true,
      title: 'Hapus Kode COA?',
      message: `Apakah Anda yakin ingin menghapus Kode COA "${code} - ${name}"?`,
      confirmLabel: 'Ya, Hapus COA',
      isDanger: true,
      onConfirm: () => {
        setCoaList((prev) => prev.filter((c) => c.code !== code));
        addMasterChangeLog(
          'COA',
          name,
          'DELETE',
          `Master COA [${code} - ${name}] dihapus dari hirarki COA.`,
          'User Admin'
        );
        setConfirmModal(null);
        showToast({
          type: 'success',
          title: 'Kode COA Dihapus',
          message: `COA "${code} - ${name}" berhasil dihapus.`,
        });
      },
    });
  };

  const handleResetCoaToDefault = () => {
    setConfirmModal({
      isOpen: true,
      title: 'Reset Daftar COA ke Standar?',
      message: 'Apakah Anda yakin ingin mengembalikan seluruh daftar COA ke susunan standar awal bawaan?',
      confirmLabel: 'Ya, Reset COA',
      isDanger: true,
      onConfirm: () => {
        setCoaList(DEFAULT_COA_LIST);
        saveStoredCoaList(DEFAULT_COA_LIST);
        addMasterChangeLog(
          'COA',
          'System Default COA',
          'SYNC',
          'Seluruh susunan COA dikembalikan ke standar awal sistem.',
          'User Admin'
        );
        setConfirmModal(null);
        showToast({
          type: 'success',
          title: 'COA Direset',
          message: 'Seluruh daftar COA berhasil dikembalikan ke susunan standar awal.',
        });
      },
    });
  };

  // Status filter state: 'all' | 'active' | 'inactive'
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Collapsible Advanced Reset Danger Zone state
  const [showAdvancedDangerZone, setShowAdvancedDangerZone] = useState<boolean>(false);

  // Bar chart metric toggle: 'count' (Jumlah Transaksi) vs 'amount' (Nominal Rp)
  const [chartMetric, setChartMetric] = useState<'count' | 'amount'>('count');

  // Collapsible Transaction Distribution panel state (default collapsed so tree is immediately visible)
  const [isDistributionExpanded, setIsDistributionExpanded] = useState<boolean>(false);

  // In-app Confirmation Modal State
  const [confirmModal, setConfirmModal] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    confirmLabel?: string;
    isDanger?: boolean;
    onConfirm: () => void;
  } | null>(null);

  // Bulk Move Modal State
  const [bulkMoveModalState, setBulkMoveModalState] = useState<{
    isOpen: boolean;
    actionType: 'delete' | 'rename';
    nodeId: string;
    nodeName: string;
    sourceCategoryNames: string[];
    linkedCount: number;
    sampleTxDesc: string;
    targetCategory: string;
  }>({
    isOpen: false,
    actionType: 'delete',
    nodeId: '',
    nodeName: '',
    sourceCategoryNames: [],
    linkedCount: 0,
    sampleTxDesc: '',
    targetCategory: '',
  });

  // Modal / Form state for adding new category
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedParentId, setSelectedParentId] = useState<string>('type-expense');
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryType, setNewCategoryType] = useState<'group' | 'subgroup' | 'item'>('item');
  const [newCategoryCoaCode, setNewCategoryCoaCode] = useState<string>('5900');
  const [newCategoryExplanation, setNewCategoryExplanation] = useState<string>('');
  const [newCategoryIconKey, setNewCategoryIconKey] = useState<string | undefined>(undefined);

  // Modal state for editing Category -> COA link & explanation
  const [editingCategoryCoaNode, setEditingCategoryCoaNode] = useState<CategoryNode | null>(null);
  const [editCatCoaCode, setEditCatCoaCode] = useState<string>('5900');
  const [editCatExplanation, setEditCatExplanation] = useState<string>('');
  const [editCatIconKey, setEditCatIconKey] = useState<string | undefined>(undefined);

  // Rename state
  const [renamingNodeId, setRenamingNodeId] = useState<string | null>(null);
  const [renamingNodeValue, setRenamingNodeValue] = useState('');

  // Flat list of all selectable category names
  const allCategoryNames = useMemo(() => getFlatCategoryList(categories), [categories]);

  // Transaction distribution summary for Bar Chart
  const categoryStats = useMemo(() => {
    const map: Record<string, { name: string; count: number; totalAmount: number }> = {};

    transactions.forEach((tx) => {
      const cat = tx.category || 'Lain-lain';
      if (!map[cat]) {
        map[cat] = { name: cat, count: 0, totalAmount: 0 };
      }
      map[cat].count += 1;
      map[cat].totalAmount += Math.abs(tx.amount || 0);
    });

    const list = Object.values(map);
    if (chartMetric === 'count') {
      list.sort((a, b) => b.count - a.count);
    } else {
      list.sort((a, b) => b.totalAmount - a.totalAmount);
    }
    return list;
  }, [transactions, chartMetric]);

  const totalTransactionsCount = useMemo(() => transactions.length, [transactions]);

  // Active vs Inactive category counts
  const { activeCategoriesCount, inactiveCategoriesCount } = useMemo(() => {
    let active = 0;
    let inactive = 0;

    allCategoryNames.forEach((catName) => {
      const hasTx = transactions.some((t) => t.category === catName);
      if (hasTx) active++;
      else inactive++;
    });

    return { activeCategoriesCount: active, inactiveCategoriesCount: inactive };
  }, [allCategoryNames, transactions]);

  const toggleExpand = (id: string) => {
    setExpandedNodes((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAll = () => {
    const allIds: Record<string, boolean> = {};
    const traverse = (nodes: CategoryNode[]) => {
      nodes.forEach((n) => {
        allIds[n.id] = true;
        if (n.children) traverse(n.children);
      });
    };
    traverse(categories);
    setExpandedNodes(allIds);
  };

  const collapseAll = () => {
    setExpandedNodes({
      'type-asset': true,
      'type-liability': true,
      'type-equity': true,
      'type-income': true,
      'type-expense': true,
    });
  };

  const suggestCoaForParent = (parentId: string): string => {
    const parentNode = findCategoryNode(categories, parentId);
    if (parentNode?.coaCode) return parentNode.coaCode;
    if (parentId.includes('income')) return '4400';
    if (parentId.includes('asset')) return '1500';
    if (parentId.includes('liability')) return '2300';
    if (parentId.includes('equity')) return '3100';
    return '5900';
  };

  const openAddCategoryModal = (
    parentId: string,
    defaultLevel: 'group' | 'subgroup' | 'item'
  ) => {
    setSelectedParentId(parentId);
    setNewCategoryType(defaultLevel);
    setNewCategoryCoaCode(suggestCoaForParent(parentId));
    setNewCategoryExplanation('');
    setNewCategoryName('');
    setNewCategoryIconKey(undefined);
    setShowAddModal(true);
  };

  const handleAddSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim() || !selectedParentId) return;

    const selectedCoaObj = coaList.find((c) => c.code === newCategoryCoaCode);
    const autoExplanation =
      newCategoryExplanation.trim() ||
      (selectedCoaObj
        ? `Masuk ke akun [${selectedCoaObj.code}] ${selectedCoaObj.name} · ${getCoaReportScope(selectedCoaObj.category).impactSummary}`
        : undefined);

    const updated = addCategoryNode(
      categories,
      selectedParentId,
      newCategoryName,
      newCategoryType,
      newCategoryCoaCode,
      autoExplanation,
      newCategoryIconKey
    );
    onUpdateCategories(updated);

    addMasterChangeLog(
      'Category',
      newCategoryName.trim(),
      'CREATE',
      `Menambahkan kategori "${newCategoryName.trim()}" dengan tautan COA [${newCategoryCoaCode}${selectedCoaObj ? ` - ${selectedCoaObj.name}` : ''}]`,
      'User Admin'
    );

    // Expand parent node
    setExpandedNodes((prev) => ({ ...prev, [selectedParentId]: true }));

    setNewCategoryName('');
    setNewCategoryExplanation('');
    setNewCategoryIconKey(undefined);
    setShowAddModal(false);
  };

  const openEditCategoryCoaModal = (node: CategoryNode) => {
    const resolved = resolveCategoryCoaInfo(node.name, categories, coaList);
    setEditingCategoryCoaNode(node);
    setEditCatCoaCode(node.coaCode || resolved.coaCode);
    setEditCatExplanation(node.reportExplanation || resolved.reportExplanation);
    setEditCatIconKey(node.iconKey);
  };

  const handleSaveCategoryCoaLink = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategoryCoaNode || !editCatCoaCode.trim()) return;

    const selectedCoaObj = coaList.find((c) => c.code === editCatCoaCode);
    const withCoa = updateCategoryNodeCoa(
      categories,
      editingCategoryCoaNode.id,
      editCatCoaCode,
      editCatExplanation
    );
    const updated = updateCategoryNodeIcon(
      withCoa,
      editingCategoryCoaNode.id,
      editCatIconKey
    );
    onUpdateCategories(updated);

    addMasterChangeLog(
      'Category',
      editingCategoryCoaNode.name,
      'UPDATE',
      `Tautan COA & ikon kategori "${editingCategoryCoaNode.name}" diperbarui ke [${editCatCoaCode}${selectedCoaObj ? ` - ${selectedCoaObj.name}` : ''}]`,
      'User Admin'
    );
    setChangeLogs(getMasterChangeLogs());

    showToast({
      type: 'success',
      title: 'Kategori Diperbarui',
      message: `Ikon dan tautan COA kategori "${editingCategoryCoaNode.name}" berhasil disimpan.`,
    });
    setEditingCategoryCoaNode(null);
  };

  // Delete category validation check with Bulk Move capability
  const handleDelete = (id: string, name: string) => {
    if (id.startsWith('type-')) {
      showToast({
        type: 'warning',
        title: 'Tidak Dapat Dihapus',
        message: 'Kelompok Utama (Ekuitas, Pendapatan, Pengeluaran) tidak dapat dihapus.',
      });
      return;
    }

    const node = findCategoryNode(categories, id);
    if (node) {
      const categoryNames = getAllCategoryNamesInNode(node);
      const linkedTxs = transactions.filter((t) => categoryNames.includes(t.category));
      if (linkedTxs.length > 0) {
        const availableTargets = allCategoryNames.filter((c) => !categoryNames.includes(c));
        setBulkMoveModalState({
          isOpen: true,
          actionType: 'delete',
          nodeId: id,
          nodeName: name,
          sourceCategoryNames: categoryNames,
          linkedCount: linkedTxs.length,
          sampleTxDesc: `${linkedTxs[0].description || linkedTxs[0].category} (Rp ${Math.abs(linkedTxs[0].amount).toLocaleString('id-ID')})`,
          targetCategory: availableTargets[0] || 'Beban Operasional Lainnya',
        });
        return;
      }
    }

    setConfirmModal({
      isOpen: true,
      title: 'Hapus Kategori?',
      message: `Apakah Anda yakin ingin menghapus kategori "${name}"?`,
      confirmLabel: 'Ya, Hapus Kategori',
      isDanger: true,
      onConfirm: () => {
        const updated = deleteCategoryNode(categories, id);
        onUpdateCategories(updated);
        setConfirmModal(null);
        showToast({
          type: 'success',
          title: 'Kategori Dihapus',
          message: `Kategori "${name}" berhasil dihapus.`,
        });
      },
    });
  };

  // Rename category validation check with Bulk Move capability
  const startRename = (node: CategoryNode) => {
    if (node.type === 'type') {
      showToast({
        type: 'warning',
        title: 'Tidak Dapat Diubah',
        message: 'Kelompok Utama (Ekuitas, Pendapatan, Pengeluaran) tidak dapat diubah namanya.',
      });
      return;
    }

    const categoryNames = getAllCategoryNamesInNode(node);
    const linkedTxs = transactions.filter((t) => categoryNames.includes(t.category));
    if (linkedTxs.length > 0) {
      const availableTargets = allCategoryNames.filter((c) => !categoryNames.includes(c));
      setBulkMoveModalState({
        isOpen: true,
        actionType: 'rename',
        nodeId: node.id,
        nodeName: node.name,
        sourceCategoryNames: categoryNames,
        linkedCount: linkedTxs.length,
        sampleTxDesc: `${linkedTxs[0].description || linkedTxs[0].category} (Rp ${Math.abs(linkedTxs[0].amount).toLocaleString('id-ID')})`,
        targetCategory: availableTargets[0] || 'Beban Operasional Lainnya',
      });
      return;
    }

    setRenamingNodeId(node.id);
    setRenamingNodeValue(node.name);
  };

  // Execute Bulk Move & Category Action
  const executeBulkMoveAndAction = () => {
    if (!bulkMoveModalState.targetCategory) {
      showToast({
        type: 'warning',
        title: 'Pilih Tujuan Pemindahan',
        message: 'Silakan pilih kategori tujuan pemindahan terlebih dahulu.',
      });
      return;
    }

    // 1. Move all transactions to target category
    if (onBulkMoveTransactions && bulkMoveModalState.sourceCategoryNames.length > 0) {
      onBulkMoveTransactions(bulkMoveModalState.sourceCategoryNames, bulkMoveModalState.targetCategory);
    }

    // 2. Perform delete or rename
    if (bulkMoveModalState.actionType === 'delete') {
      const updated = deleteCategoryNode(categories, bulkMoveModalState.nodeId);
      onUpdateCategories(updated);
    } else if (bulkMoveModalState.actionType === 'rename') {
      setRenamingNodeId(bulkMoveModalState.nodeId);
      setRenamingNodeValue(bulkMoveModalState.nodeName);
    }

    setBulkMoveModalState((prev) => ({ ...prev, isOpen: false }));
  };

  const submitRename = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!renamingNodeId || !renamingNodeValue.trim()) {
      setRenamingNodeId(null);
      return;
    }
    const updated = renameCategoryNode(categories, renamingNodeId, renamingNodeValue);
    onUpdateCategories(updated);
    setRenamingNodeId(null);
    setRenamingNodeValue('');
  };

  const cancelRename = () => {
    setRenamingNodeId(null);
    setRenamingNodeValue('');
  };

  const handleAddCoaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCoaCode.trim() || !newCoaName.trim()) return;

    if (coaList.some((c) => c.code === newCoaCode.trim())) {
      showToast({
        type: 'warning',
        title: 'Kode COA Sudah Digunakan',
        message: `Kode perkiraan akun "${newCoaCode}" sudah terdaftar.`,
      });
      return;
    }

    const newItem: AccountCOA = {
      code: newCoaCode.trim(),
      name: newCoaName.trim(),
      category: newCoaCategory,
      normalBalance: newCoaBalance,
      description: newCoaDesc.trim() || 'Custom COA Account',
      iconKey: newCoaIconKey?.trim() || undefined,
    };

    setCoaList((prev) => [...prev, newItem].sort((a, b) => a.code.localeCompare(b.code)));

    addMasterChangeLog(
      'COA',
      newItem.name,
      'CREATE',
      `Menambahkan kode COA baru [${newItem.code} - ${newItem.name}] (${newItem.category})`,
      'User Admin'
    );

    setShowAddCoaModal(false);
    setNewCoaCode('');
    setNewCoaName('');
    setNewCoaDesc('');
    setNewCoaIconKey(undefined);
  };

  const flatCategories = flattenCategoryHierarchy(categories);

  // Manual COA Sync Report Modal State
  const [syncReportModal, setSyncReportModal] = useState<{
    isOpen: boolean;
    report: CoaSyncReport | null;
  }>({
    isOpen: false,
    report: null,
  });

  const handleTriggerManualSync = () => {
    const { updatedCoaList, report } = synchronizeAccountsAndCOA(accounts, coaList);
    setCoaList(updatedCoaList);

    addMasterChangeLog(
      'COA',
      'Master Account & COA Sync',
      'SYNC',
      `Sinkronisasi manual berhasil dieksekusi: ${report.missingCoaAdded.length} COA dasar dipulihkan, ${report.totalAccountsProcessed} akun terhubung sempurna.`,
      'User Admin'
    );

    setSyncReportModal({
      isOpen: true,
      report,
    });
  };

  // Helper to get auto-mapped COA for an account dynamically from current coaList
  const getAccountCoaMappingLocal = (acc: Account) => getAccountCoaMapping(acc, coaList);

  // Bulk Account Selection Handlers
  const handleToggleSelectAccount = (id: string) => {
    setSelectedAccountIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSelectAllAccounts = () => {
    if (selectedAccountIds.length === accounts.length) {
      setSelectedAccountIds([]);
    } else {
      setSelectedAccountIds(accounts.map((acc) => acc.id));
    }
  };

  const handleExecuteBulkAccountReassign = () => {
    if (selectedAccountIds.length === 0) return;
    const targetCoa = coaList.find((c) => c.code === bulkTargetCoaCode);
    const updated = accounts.map((acc) => {
      if (selectedAccountIds.includes(acc.id)) {
        return { ...acc, coaCode: bulkTargetCoaCode };
      }
      return acc;
    });

    if (onUpdateAccounts) {
      onUpdateAccounts(updated);
    }

    addMasterChangeLog(
      'Account',
      `Pembersihan Massal (${selectedAccountIds.length} Akun)`,
      'UPDATE',
      `Pembersihan massal: ${selectedAccountIds.length} akun dipindahkan ke COA [${bulkTargetCoaCode} - ${targetCoa ? targetCoa.name : ''}]`,
      'User Admin'
    );

    setBulkSuccessMsg(
      `Pembersihan massal berhasil! ${selectedAccountIds.length} akun rekening berhasil dipindahkan ke COA [${bulkTargetCoaCode}].`
    );
    setSelectedAccountIds([]);
    setChangeLogs(getMasterChangeLogs());
    setTimeout(() => setBulkSuccessMsg(null), 5000);
  };

  // Smart Indonesian Brand Auto-Match Previews (only items without manual iconKey)
  const categoryBrandAutoMatchPreview = useMemo(
    () => autoMatchCategoryTreeIcons(categories),
    [categories]
  );

  const coaBrandAutoMatchPreview = useMemo(
    () => autoMatchCoaListIcons(coaList),
    [coaList]
  );

  const accountBrandAutoMatchPreview = useMemo(
    () => autoMatchAccountsIcons(accounts),
    [accounts]
  );

  const handleBulkAutoMatchCategoryIcons = () => {
    const catResult = autoMatchCategoryTreeIcons(categories);
    const accResult = onUpdateAccounts ? autoMatchAccountsIcons(accounts) : { nextAccounts: accounts, matchedItems: [] };

    const totalMatched = catResult.matchedItems.length + accResult.matchedItems.length;
    if (totalMatched === 0) {
      showToast({
        type: 'info',
        title: 'Semua Ikon Brand Sudah Optimal',
        message: 'Tidak ada kategori atau akun tanpa ikon manual yang cocok dengan brand populer Indonesia tambahan.',
      });
      return;
    }

    if (catResult.matchedItems.length > 0) {
      onUpdateCategories(catResult.nextCategories);
      addMasterChangeLog(
        'Category',
        `Auto-Cocokkan Ikon (${catResult.matchedItems.length} Kategori)`,
        'UPDATE',
        `Menerapkan logo brand Indonesia otomatis ke ${catResult.matchedItems.length} kategori: ${catResult.matchedItems
          .slice(0, 5)
          .map((m) => `${m.name} → ${m.brandLabel}`)
          .join(', ')}${catResult.matchedItems.length > 5 ? ', ...' : ''}`,
        'User Admin'
      );
    }

    if (accResult.matchedItems.length > 0 && onUpdateAccounts) {
      onUpdateAccounts(accResult.nextAccounts);
      addMasterChangeLog(
        'Account',
        `Auto-Cocokkan Ikon (${accResult.matchedItems.length} Akun)`,
        'UPDATE',
        `Menerapkan logo brand Indonesia otomatis ke ${accResult.matchedItems.length} akun: ${accResult.matchedItems
          .slice(0, 5)
          .map((m) => `${m.name} → ${m.brandLabel}`)
          .join(', ')}${accResult.matchedItems.length > 5 ? ', ...' : ''}`,
        'User Admin'
      );
    }

    setChangeLogs(getMasterChangeLogs());
    const parts: string[] = [];
    if (catResult.matchedItems.length > 0) parts.push(`${catResult.matchedItems.length} kategori`);
    if (accResult.matchedItems.length > 0) parts.push(`${accResult.matchedItems.length} akun`);
    showToast({
      type: 'success',
      title: 'Ikon Brand Indonesia Diterapkan',
      message: `${parts.join(' dan ')} berhasil dicocokkan otomatis tanpa menimpa ikon pilihan manual.`,
      duration: 4500,
    });
  };

  const handleBulkAutoMatchAccountAndCoaIcons = () => {
    const accResult = onUpdateAccounts ? autoMatchAccountsIcons(accounts) : { nextAccounts: accounts, matchedItems: [] };
    const coaResult = autoMatchCoaListIcons(coaList);

    const totalMatched = accResult.matchedItems.length + coaResult.matchedItems.length;
    if (totalMatched === 0) {
      showToast({
        type: 'info',
        title: 'Semua Ikon Akun & COA Sudah Optimal',
        message: 'Seluruh akun dan COA tanpa ikon manual sudah tercakup atau belum mengandung nama brand Indonesia.',
      });
      return;
    }

    if (accResult.matchedItems.length > 0 && onUpdateAccounts) {
      onUpdateAccounts(accResult.nextAccounts);
      addMasterChangeLog(
        'Account',
        `Auto-Cocokkan Ikon (${accResult.matchedItems.length} Akun)`,
        'UPDATE',
        `Menerapkan logo brand otomatis ke ${accResult.matchedItems.length} akun: ${accResult.matchedItems
          .slice(0, 5)
          .map((m) => `${m.name} → ${m.brandLabel}`)
          .join(', ')}`,
        'User Admin'
      );
    }

    if (coaResult.matchedItems.length > 0) {
      setCoaList(coaResult.nextCoaList);
      addMasterChangeLog(
        'COA',
        `Auto-Cocokkan Ikon (${coaResult.matchedItems.length} COA)`,
        'UPDATE',
        `Menerapkan logo brand otomatis ke ${coaResult.matchedItems.length} COA: ${coaResult.matchedItems
          .slice(0, 5)
          .map((m) => `${m.name} → ${m.brandLabel}`)
          .join(', ')}`,
        'User Admin'
      );
    }

    setChangeLogs(getMasterChangeLogs());
    const parts: string[] = [];
    if (accResult.matchedItems.length > 0) parts.push(`${accResult.matchedItems.length} akun`);
    if (coaResult.matchedItems.length > 0) parts.push(`${coaResult.matchedItems.length} COA`);
    showToast({
      type: 'success',
      title: 'Ikon Brand Akun & COA Diterapkan',
      message: `${parts.join(' dan ')} berhasil dicocokkan otomatis tanpa menimpa ikon manual.`,
      duration: 4500,
    });
  };

  const handleUpdateAccountIcon = (accountId: string, nextIconKey: string | undefined) => {
    if (!onUpdateAccounts) return;
    const targetAcc = accounts.find((a) => a.id === accountId);
    const updated = accounts.map((acc) =>
      acc.id === accountId ? { ...acc, iconKey: nextIconKey?.trim() || undefined } : acc
    );
    onUpdateAccounts(updated);
    if (targetAcc) {
      addMasterChangeLog(
        'Account',
        targetAcc.name,
        'UPDATE',
        nextIconKey
          ? `Ikon akun "${targetAcc.name}" diubah secara manual (${nextIconKey}).`
          : `Ikon akun "${targetAcc.name}" dikembalikan ke mode deteksi otomatis.`,
        'User Admin'
      );
      setChangeLogs(getMasterChangeLogs());
    }
  };

  const handleFactoryResetAll = () => {
    setConfirmModal({
      isOpen: true,
      title: 'Reset Master Data ke Default Pabrik?',
      message:
        'Tindakan ini akan mengembalikan Master COA dan Master Akun Rekening ke struktur awal teratur yang bebas dari kesalahan atau duplikasi.',
      confirmLabel: 'Ya, Reset Factory',
      isDanger: true,
      onConfirm: () => {
        if (onFactoryReset) {
          onFactoryReset();
        } else {
          const { resetCoaList } = factoryResetMasterData();
          setCoaList(resetCoaList);
          onResetToDefault();
        }
        setCoaList(DEFAULT_COA_LIST);
        setChangeLogs(getMasterChangeLogs());
        setConfirmModal(null);
        showToast({
          type: 'success',
          title: 'Master Data Direset',
          message: 'Master Data berhasil di-reset ke standar default awal pabrik.',
        });
      },
    });
  };

  // Render Category Tree recursively
  const renderTreeNodes = (nodes: CategoryNode[], depth = 0): (React.ReactNode | null)[] => {
    return nodes.map((node) => {
      const hasChildren = Boolean(node.children && node.children.length > 0);
      const isExpanded = Boolean(expandedNodes[node.id]);
      const isRenaming = renamingNodeId === node.id;

      const categoryNames = getAllCategoryNamesInNode(node);
      const categoryNamesLower = new Set(categoryNames.map((n) => n.trim().toLowerCase()));
      const linkedCount = transactions.filter((t) =>
        categoryNamesLower.has((t.category || '').trim().toLowerCase())
      ).length;

      // Status Filter check:
      // 'active': keep node if linkedCount > 0 or node.type === 'type' (structural root checked against visible children below)
      // 'inactive': keep node if linkedCount === 0 and node.type !== 'type'
      if (statusFilter === 'active' && linkedCount === 0 && node.type !== 'type') {
        return null;
      }
      if (statusFilter === 'inactive' && linkedCount > 0 && node.type !== 'type') {
        return null;
      }

      const coaInfo = resolveCategoryCoaInfo(node.name, categories, coaList);

      // Recursive search check across entire subtree (matches category name or COA code)
      const queryLower = searchQuery.trim().toLowerCase();
      const ownMatches =
        !queryLower ||
        node.name.toLowerCase().includes(queryLower) ||
        (node.coaCode || coaInfo.coaCode || '').toLowerCase().includes(queryLower);

      const renderedChildren = hasChildren ? renderTreeNodes(node.children!, depth + 1) : [];
      const hasVisibleChildren = renderedChildren.some((child) => child !== null);

      if (queryLower && !ownMatches && !hasVisibleChildren) {
        return null;
      }
      if (statusFilter !== 'all' && node.type === 'type' && !hasVisibleChildren) {
        return null;
      }

      let typeLabel = 'Sub-Kategori';
      if (node.type === 'type') {
        typeLabel = 'Tipe Utama';
      } else if (node.type === 'group') {
        typeLabel = 'Kelompok';
      } else if (node.type === 'subgroup') {
        typeLabel = 'Sub Kelompok';
      }

      const isActiveStatus = linkedCount > 0;
      const categoryVisual = resolveCategoryVisual({
        name: node.name,
        transactionType: node.transactionType,
        coaCode: node.coaCode || coaInfo.coaCode,
        iconKey: node.iconKey,
        categories,
        coaList,
      });

      return (
        <div key={node.id} className="select-none">
          <div
            className={`flex items-start sm:items-center justify-between gap-2.5 py-2 px-3 rounded-xl transition border border-transparent group ${
              node.type === 'type'
                ? 'bg-slate-100/90 dark:bg-slate-800/80 border-slate-200/70 dark:border-slate-700/70 font-bold text-slate-900 dark:text-slate-100 my-1'
                : node.type === 'group'
                ? 'hover:bg-white dark:hover:bg-slate-800/70 hover:border-slate-200 dark:hover:border-slate-700 font-semibold text-slate-800 dark:text-slate-100 my-0.5'
                : 'hover:bg-white dark:hover:bg-slate-800/70 hover:border-slate-200 dark:hover:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
            style={{ paddingLeft: `${depth * 18 + 10}px` }}
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleExpand(node.id)}
                  className="p-1 hover:bg-slate-200/80 dark:hover:bg-slate-700 rounded-md transition text-slate-500 dark:text-slate-400 cursor-pointer shrink-0 mt-0.5"
                  aria-label={isExpanded ? `Tutup ${node.name}` : `Buka ${node.name}`}
                >
                  {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </button>
              ) : (
                <span className="w-6 inline-block text-slate-300 dark:text-slate-600 text-center shrink-0 mt-0.5">·</span>
              )}

              <CategoryIconBadge
                categoryName={node.name}
                transactionType={node.transactionType}
                coaCode={node.coaCode || coaInfo.coaCode}
                iconKey={node.iconKey}
                categories={categories}
                coaList={coaList}
                size="sm"
                className="mt-0.5 shrink-0"
              />

              {/* Inline Rename Input or Clean Unboxed Name + Metadata */}
              {isRenaming ? (
                <form onSubmit={submitRename} className="flex items-center gap-1.5 flex-1 min-w-0">
                  <input
                    autoFocus
                    type="text"
                    value={renamingNodeValue}
                    onChange={(e) => setRenamingNodeValue(e.target.value)}
                    className="flex-1 bg-white dark:bg-slate-900 border-2 border-blue-500 rounded-lg px-2 py-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40 min-w-0"
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') cancelRename();
                    }}
                  />
                  <button
                    type="submit"
                    className="p-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg transition cursor-pointer shrink-0"
                    title="Simpan Nama Baru"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={cancelRename}
                    className="p-1 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-700 dark:text-slate-200 rounded-lg transition cursor-pointer shrink-0"
                    title="Batal"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              ) : (
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap min-w-0">
                    <span
                      className={`truncate text-xs sm:text-[13px] ${
                        queryLower && node.name.toLowerCase().includes(queryLower)
                          ? 'bg-amber-200/80 dark:bg-amber-500/30 text-slate-900 dark:text-amber-100 font-bold px-1 rounded'
                          : node.type === 'type'
                          ? 'font-bold text-slate-900 dark:text-slate-100'
                          : 'font-semibold text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {node.name}
                    </span>

                    <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true">·</span>

                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400 shrink-0">
                      {typeLabel}
                    </span>

                    {node.type !== 'type' && !node.iconKey && categoryVisual.kind === 'brand' && categoryVisual.source === 'auto-brand' && (
                      <>
                        <span className="text-[11px] text-slate-300 dark:text-slate-600 shrink-0" aria-hidden="true">·</span>
                        <span
                          className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400 shrink-0 whitespace-nowrap"
                          title={`Ikon brand ${categoryVisual.brand.label} terdeteksi otomatis dari nama kategori`}
                        >
                          Brand {categoryVisual.brand.shortLabel}
                        </span>
                      </>
                    )}

                    <span className="text-[11px] text-slate-300 dark:text-slate-600 shrink-0" aria-hidden="true">·</span>

                    <span
                      className="text-[11px] font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400 shrink-0"
                      title={`${coaInfo.coaName} · ${coaInfo.reportName}`}
                    >
                      [{coaInfo.coaCode}] {coaInfo.coaName}
                    </span>

                    {node.type !== 'type' && (
                      <>
                        <span className="text-[11px] text-slate-300 dark:text-slate-600 shrink-0" aria-hidden="true">·</span>
                        {isActiveStatus ? (
                          <span
                            className="text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400 shrink-0"
                            title={`Aktif: Digunakan oleh ${linkedCount} transaksi di jurnal`}
                          >
                            Aktif ({linkedCount} Tx)
                          </span>
                        ) : (
                          <span
                            className="text-[11px] font-medium tabular-nums text-slate-400 dark:text-slate-500 shrink-0"
                            title="Pasif / Arsip: Belum memiliki transaksi terikat"
                          >
                            Pasif (0 Tx)
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  {/* Accounting & Report Explanation line */}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug line-clamp-1">
                    <span className="font-medium text-slate-600 dark:text-slate-300">{coaInfo.reportName}</span>
                    {' · '}
                    {coaInfo.reportExplanation}
                  </p>
                </div>
              )}
            </div>

            {!isRenaming && (
              <div className="flex items-center gap-1 opacity-85 group-hover:opacity-100 shrink-0">
                {node.type !== 'item' && (
                  <button
                    type="button"
                    onClick={() =>
                      openAddCategoryModal(
                        node.id,
                        node.type === 'type' ? 'group' : node.type === 'group' ? 'subgroup' : 'item'
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-1 text-blue-700 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
                    title="Tambah Sub-Kategori Di Bawah Ini"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Sub</span>
                  </button>
                )}

                {/* Link/Edit COA & Icon Button */}
                {node.type !== 'type' && (
                  <button
                    type="button"
                    onClick={() => openEditCategoryCoaModal(node)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
                    title="Atur Ikon, Tautan COA & Penjelasan Laporan"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Ikon &amp; COA</span>
                  </button>
                )}

                {/* Rename Button */}
                {node.type !== 'type' && (
                  <button
                    type="button"
                    onClick={() => startRename(node)}
                    className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-amber-600 dark:hover:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/50 rounded-lg transition cursor-pointer shrink-0"
                    title={linkedCount > 0 ? `Aktif (${linkedCount} Tx): Ubah nama atau alihkan transaksi` : 'Ubah Nama Kategori'}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Delete Button */}
                {node.type !== 'type' && (
                  <button
                    type="button"
                    onClick={() => handleDelete(node.id, node.name)}
                    className="p-1.5 text-slate-400 dark:text-slate-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 rounded-lg transition cursor-pointer shrink-0"
                    title={linkedCount > 0 ? `Aktif (${linkedCount} Tx): Hapus atau alihkan transaksi massal` : 'Hapus Kategori'}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {hasChildren && hasVisibleChildren && (isExpanded || Boolean(queryLower) || statusFilter !== 'all') && (
            <div className="border-l border-slate-200/80 dark:border-slate-800 ml-4 my-0.5">
              {renderedChildren}
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <div className="w-full space-y-6 animate-fadeIn pb-12">
      {/* HEADER CARD */}
      <div className="bg-white dark:bg-slate-900 p-5 sm:p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4 w-full">
        <div className="flex items-start sm:items-center gap-3.5 flex-1 min-w-0">
          <div className="p-3 bg-blue-600 text-white rounded-2xl shadow-md shrink-0">
            <FolderTree className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg sm:text-xl font-black text-slate-900 dark:text-slate-100 tracking-tight">
                Master Data & Konfigurasi Keuangan
              </h2>
              <span className="px-2.5 py-0.5 text-[10px] font-black bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 rounded-full border border-blue-200 dark:border-blue-800 shrink-0">
                Teratur & Konsisten
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1 leading-relaxed">
              Atur hirarki kategori transaksi, Chart of Accounts (COA Standar), pembersihan massal, dan pohon relasi visual secara rapi & profesional.
            </p>
          </div>
        </div>

        {/* Action Buttons: Backup & Restore & Schema Inspector */}
        <div className="flex items-center gap-2.5 flex-wrap shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100 dark:border-slate-800">
          <button
            onClick={() => setShowSchemaDebugModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-black bg-indigo-50 dark:bg-indigo-950/80 hover:bg-indigo-100 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition cursor-pointer shadow-2xs"
            title="Inspeksi Kolom & Tipe Data Tabel Database Real-time"
          >
            <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            <span>Inspeksi Skema DB</span>
          </button>

          {onOpenBackupModal && (
            <button
              onClick={onOpenBackupModal}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black bg-blue-600 hover:bg-blue-700 text-white shadow-sm transition cursor-pointer"
              title="Cadangkan Seluruh Data Aplikasi ke File JSON Terenkripsi"
            >
              <Shield className="h-4 w-4 text-amber-300" />
              <span>Backup & Restore Data</span>
            </button>
          )}
        </div>
      </div>

      {/* WORKFLOW-GROUPED NAVIGATION + QUICK SEARCH JUMP BAR */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 w-full">
        {/* Top Row: 3 Workflow Groups + Live Quick Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200/80 dark:border-slate-700 w-fit">
            <button
              type="button"
              onClick={() => {
                if (activeWorkflowGroup !== 'core') setActiveSubTab('hierarchy');
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeWorkflowGroup === 'core'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FolderTree className="h-3.5 w-3.5 shrink-0" />
              <span>Struktur Inti</span>
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeWorkflowGroup !== 'audit') setActiveSubTab('audit-optimizer');
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeWorkflowGroup === 'audit'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Audit &amp; Optimasi</span>
              {masterAudit.totalOpenIssues > 0 && (
                <span className="font-mono tabular-nums text-[11px] font-bold text-amber-700 dark:text-amber-400">
                  ({masterAudit.totalOpenIssues})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeWorkflowGroup !== 'reference') {
                  setActiveSubTab(isPersonalMode ? 'reference-catalog' : 'setup-reference');
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeWorkflowGroup === 'reference'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>Referensi &amp; Lanjutan</span>
            </button>
          </div>

          {/* Live Quick Search & Command Jump */}
          <div className="relative flex-1 lg:max-w-sm">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={quickJumpQuery}
              onFocus={() => setIsQuickJumpOpen(true)}
              onBlur={() => window.setTimeout(() => setIsQuickJumpOpen(false), 180)}
              onChange={(e) => {
                setQuickJumpQuery(e.target.value);
                setIsQuickJumpOpen(true);
              }}
              placeholder="Cari cepat menu, kategori, atau kode COA..."
              className="w-full pl-9 pr-8 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            {quickJumpQuery && (
              <button
                type="button"
                onClick={() => setQuickJumpQuery('')}
                aria-label="Hapus pencarian cepat"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {isQuickJumpOpen && quickJumpQuery.trim().length > 0 && (
              <div className="absolute right-0 left-0 top-full mt-1.5 z-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg overflow-hidden max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {quickJumpResults.tabs.length === 0 &&
                quickJumpResults.categories.length === 0 &&
                quickJumpResults.coas.length === 0 ? (
                  <div className="p-3.5 text-xs text-slate-500 dark:text-slate-400 text-center">
                    Tidak ada hasil untuk &ldquo;{quickJumpQuery}&rdquo;
                  </div>
                ) : (
                  <>
                    {quickJumpResults.tabs.length > 0 && (
                      <div className="p-2 space-y-0.5">
                        <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                          Menu Master
                        </div>
                        {quickJumpResults.tabs.map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onMouseDown={() => {
                              setActiveSubTab(tab.id);
                              setQuickJumpQuery('');
                              setIsQuickJumpOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between cursor-pointer"
                          >
                            <span>{tab.label}</span>
                            <ArrowRight className="h-3 w-3 text-slate-400" />
                          </button>
                        ))}
                      </div>
                    )}

                    {quickJumpResults.categories.length > 0 && (
                      <div className="p-2 space-y-0.5">
                        <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                          Master Kategori
                        </div>
                        {quickJumpResults.categories.map((cat) => (
                          <button
                            key={cat.id}
                            type="button"
                            onMouseDown={() => {
                              setActiveSubTab('hierarchy');
                              setSearchQuery(cat.name);
                              setQuickJumpQuery('');
                              setIsQuickJumpOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="font-medium truncate">{cat.name}</span>
                            <span className="font-mono text-[11px] text-slate-400 shrink-0">
                              {cat.coaCode || '—'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {quickJumpResults.coas.length > 0 && (
                      <div className="p-2 space-y-0.5">
                        <div className="px-2 py-1 text-[10px] font-semibold text-slate-400 dark:text-slate-500">
                          Master COA
                        </div>
                        {quickJumpResults.coas.map((coa) => (
                          <button
                            key={coa.code}
                            type="button"
                            onMouseDown={() => {
                              setActiveSubTab('coa');
                              setCoaSearchQuery(coa.code);
                              setQuickJumpQuery('');
                              setIsQuickJumpOpen(false);
                            }}
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="truncate">
                              <span className="font-mono font-bold mr-2">{coa.code}</span>
                              {coa.name}
                            </span>
                            <span className="text-[11px] text-slate-400 shrink-0">
                              {coa.category}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Bottom Row: Sub-Tabs for the Active Workflow Group */}
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
          {activeWorkflowGroup === 'core' && (
            <>
              <button
                type="button"
                onClick={() => setActiveSubTab('hierarchy')}
                className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'hierarchy'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                }`}
              >
                <FolderTree className="h-3.5 w-3.5 shrink-0" />
                <span>Master Kategori &amp; COA</span>
              </button>

              {!isPersonalMode && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('coa')}
                    className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      activeSubTab === 'coa'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5 shrink-0" />
                    <span>Akun Rekening &amp; Kode COA (Lanjutan)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSubTab('tree-view')}
                    className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      activeSubTab === 'tree-view'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                    }`}
                  >
                    <FolderTree className="h-3.5 w-3.5 shrink-0" />
                    <span>Pohon Relasi COA &amp; Akun</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setActiveSubTab('d3-tree')}
                    className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                      activeSubTab === 'd3-tree'
                        ? 'bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                    }`}
                  >
                    <Sparkles className="h-3.5 w-3.5 shrink-0" />
                    <span>Interactive D3 Tree</span>
                  </button>
                </>
              )}
            </>
          )}

          {activeWorkflowGroup === 'audit' && (
            <>
              <button
                type="button"
                onClick={() => setActiveSubTab('audit-optimizer')}
                className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'audit-optimizer'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>Audit &amp; Optimasi Master</span>
                <span className="font-mono tabular-nums text-[11px] opacity-90">
                  ({masterAudit.totalOpenIssues})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubTab('logs')}
                className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'logs'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                }`}
              >
                <History className="h-3.5 w-3.5 shrink-0" />
                <span>Log Master ({changeLogs.length})</span>
              </button>

              {!isPersonalMode && (
                <button
                  type="button"
                  onClick={() => setActiveSubTab('db-diagnostics')}
                  className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    activeSubTab === 'db-diagnostics'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                  }`}
                >
                  <Database className="h-3.5 w-3.5 shrink-0" />
                  <span>Diagnostik &amp; Skema DB</span>
                </button>
              )}
            </>
          )}

          {activeWorkflowGroup === 'reference' && (
            <>
              {!isPersonalMode && (
                <button
                  type="button"
                  onClick={() => setActiveSubTab('setup-reference')}
                  className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                    activeSubTab === 'setup-reference'
                      ? 'bg-teal-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                  }`}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                  <span>Referensi Sheet Setup</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveSubTab('reference-catalog')}
                className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'reference-catalog'
                    ? 'bg-emerald-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <span>Katalog Referensi</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubTab('kpr-master')}
                className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'kpr-master'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-700/70'
                }`}
              >
                <Home className="h-3.5 w-3.5 shrink-0" />
                <span>Master Data KPR</span>
              </button>
            </>
          )}

          {isPersonalMode && onChangeUiMode && (
            <button
              type="button"
              onClick={() => onChangeUiMode('advanced')}
              className="ml-auto inline-flex items-center gap-1.5 py-1.5 px-3 rounded-xl text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 transition cursor-pointer whitespace-nowrap"
            >
              <Layers className="h-3.5 w-3.5 shrink-0" />
              <span>Buka Master COA, D3 Tree &amp; Diagnostik DB (Mode Usaha/Audit)</span>
            </button>
          )}

          {/* Contextual Audit Quick-Shortcut when viewing another group and issues exist */}
          {activeWorkflowGroup !== 'audit' && masterAudit.totalOpenIssues > 0 && (
            <button
              type="button"
              onClick={() => setActiveSubTab('audit-optimizer')}
              className="ml-auto inline-flex items-center gap-1.5 py-1.5 px-3 rounded-xl text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/70 hover:bg-amber-100 dark:hover:bg-amber-950/70 transition cursor-pointer whitespace-nowrap"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              <span>{masterAudit.totalOpenIssues} temuan optimasi master</span>
              <ArrowRight className="h-3 w-3 shrink-0" />
            </button>
          )}
        </div>
      </div>

      {/* AUDIT & OPTIMASI MASTER DATA */}
      {activeSubTab === 'audit-optimizer' && (
        <MasterDataAuditOptimizerPanel
          audit={masterAudit}
          onExecuteSingleFix={executeSingleMasterFix}
          onExecuteAllSafeFixes={executeAllSafeMasterFixes}
          onNavigateToSubTab={(target) => setActiveSubTab(target)}
        />
      )}

      {/* SUB TAB 1: MASTER KATEGORI BERTINGKAT (UNIFIED SINGLE VIEW) */}
      {activeSubTab === 'hierarchy' && (
        <ErrorBoundary fallbackTitle="Anomali pada Hirarki Kategori">
          <div className="space-y-4 animate-fadeIn">
            {/* COLLAPSIBLE TRANSACTION DISTRIBUTION PANEL */}
            <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsDistributionExpanded((prev) => !prev)}
                aria-expanded={isDistributionExpanded}
                className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-5 py-3.5 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 shrink-0">
                    <BarChart3 className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                        Distribusi Transaksi per Kategori
                      </h3>
                      <span className="text-xs text-slate-400 dark:text-slate-500" aria-hidden="true">·</span>
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {categoryStats.length} kategori terpakai · {totalTransactionsCount.toLocaleString('id-ID')} transaksi
                      </span>
                    </div>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 dark:text-blue-400 shrink-0 whitespace-nowrap self-end sm:self-auto">
                  <span>{isDistributionExpanded ? 'Lipat Grafik' : 'Lihat Grafik'}</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-200 ${
                      isDistributionExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </div>
              </button>

              {isDistributionExpanded && (
                <div className="border-t border-slate-100 dark:border-slate-800 p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Frekuensi dan total nominal per kategori untuk memvalidasi kategori paling aktif sebelum pengeditan atau penghapusan.
                    </p>

                    {/* Chart Metric Toggle */}
                    <div className="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700 shrink-0 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setChartMetric('count')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                          chartMetric === 'count'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Jumlah Transaksi (Tx)
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartMetric('amount')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                          chartMetric === 'amount'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        Total Nominal (Rp)
                      </button>
                    </div>
                  </div>

                  {categoryStats.length === 0 ? (
                    <div className="p-8 text-center bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                      <Info className="h-6 w-6 text-slate-400 mx-auto" />
                      <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">Belum ada transaksi tercatat.</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Tambahkan transaksi di Jurnal untuk melihat grafik distribusi aktivitas kategori di sini.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                      {/* Recharts Bar Chart */}
                      <div className="lg:col-span-7 h-64 w-full bg-slate-50/70 dark:bg-slate-950/50 p-3 rounded-xl border border-slate-200/80 dark:border-slate-800">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart
                            data={categoryStats.slice(0, 8)}
                            layout="vertical"
                            margin={{ top: 8, right: 18, left: 12, bottom: 4 }}
                          >
                            <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" opacity={0.25} horizontal={false} />
                            <XAxis type="number" stroke="#64748b" tick={{ fontSize: 10 }} />
                            <YAxis
                              type="category"
                              dataKey="name"
                              stroke="#64748b"
                              tick={{ fontSize: 11, fontWeight: 600 }}
                              width={116}
                            />
                            <Tooltip
                              contentStyle={{
                                backgroundColor: '#0f172a',
                                borderColor: '#334155',
                                borderRadius: '10px',
                                color: '#f8fafc',
                                fontSize: '12px',
                                fontWeight: 600,
                              }}
                              formatter={(value: any) => [
                                chartMetric === 'count'
                                  ? `${Number(value).toLocaleString('id-ID')} Transaksi`
                                  : `Rp ${Number(value).toLocaleString('id-ID')}`,
                                chartMetric === 'count' ? 'Frekuensi' : 'Total Nominal',
                              ]}
                            />
                            <Bar dataKey={chartMetric === 'count' ? 'count' : 'totalAmount'} radius={[0, 6, 6, 0]}>
                              {categoryStats.slice(0, 8).map((_, index) => (
                                <Cell
                                  key={`cell-${index}`}
                                  fill={
                                    index === 0
                                      ? '#2563eb'
                                      : index === 1
                                      ? '#059669'
                                      : index === 2
                                      ? '#d97706'
                                      : index === 3
                                      ? '#7c3aed'
                                      : '#0891b2'
                                  }
                                />
                              ))}
                            </Bar>
                          </BarChart>
                        </ResponsiveContainer>
                      </div>

                      {/* Ranking Summary List */}
                      <div className="lg:col-span-5 space-y-2 max-h-64 overflow-y-auto pr-1 custom-scrollbar">
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 pb-1">
                          <span>Kategori Paling Aktif</span>
                          <span className="font-mono tabular-nums">{categoryStats.length} dipakai</span>
                        </div>

                        {categoryStats.slice(0, 6).map((stat, idx) => {
                          const pct = totalTransactionsCount > 0 ? Math.round((stat.count / totalTransactionsCount) * 100) : 0;
                          return (
                            <button
                              key={stat.name}
                              type="button"
                              onClick={() => setSearchQuery(stat.name)}
                              className="w-full text-left p-2.5 bg-slate-50/80 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 rounded-xl transition cursor-pointer group space-y-1.5"
                              title="Klik untuk mencari kategori ini di pohon hirarki"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="truncate font-semibold text-slate-800 dark:text-slate-100">
                                  <span className="font-mono tabular-nums text-slate-400 dark:text-slate-500 mr-1.5">
                                    #{idx + 1}
                                  </span>
                                  {stat.name}
                                </span>
                                <span className="font-mono tabular-nums font-semibold text-blue-700 dark:text-blue-400 shrink-0">
                                  {stat.count} Tx ({pct}%)
                                </span>
                              </div>

                              <div className="w-full bg-slate-200/80 dark:bg-slate-700 h-1.5 rounded-full overflow-hidden">
                                <div
                                  className="bg-blue-600 dark:bg-blue-500 h-full rounded-full"
                                  style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                                />
                              </div>

                              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                                <span className="font-mono tabular-nums">
                                  Rp {stat.totalAmount.toLocaleString('id-ID')}
                                </span>
                                <span className="text-slate-400 dark:text-slate-500 group-hover:text-blue-600 dark:group-hover:text-blue-400 transition inline-flex items-center gap-0.5">
                                  Cari di pohon <ArrowRight className="h-3 w-3" />
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* PRIMARY FULL-WIDTH CATEGORY TREE CARD */}
            {(() => {
              const renderedTree = renderTreeNodes(categories);
              const hasAnyVisibleNode = renderedTree.some((node) => node !== null);
              const autoMatchCount =
                categoryBrandAutoMatchPreview.matchedItems.length +
                accountBrandAutoMatchPreview.matchedItems.length;

              return (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden space-y-4 p-5">
                  {/* Header Bar */}
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 border-b border-slate-100 dark:border-slate-800 pb-4">
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-slate-900 dark:text-slate-100 tracking-tight">
                        Pengelola Hirarki Kategori Keuangan (Categorization Tree)
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Kelola struktur kategori pemasukan, pengeluaran, aset, kewajiban, dan tautan kode COA dalam satu daftar terpadu.
                      </p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                      <button
                        type="button"
                        onClick={handleBulkAutoMatchCategoryIcons}
                        className="px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200/80 dark:border-indigo-800 rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        title="Cocokkan otomatis nama kategori & akun tanpa ikon manual ke logo brand populer Indonesia (BCA, GoPay, PLN, Shopee, dll.)"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span>Auto-Cocokkan Ikon</span>
                        {autoMatchCount > 0 && (
                          <span className="font-mono tabular-nums text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
                            ({autoMatchCount})
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={expandAll}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Buka Semua
                      </button>
                      <button
                        type="button"
                        onClick={collapseAll}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Tutup Semua
                      </button>
                      <button
                        type="button"
                        onClick={onResetToDefault}
                        className="px-3 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-xl transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        title="Kembalikan ke susunan awal bawaan"
                      >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span>Reset Default</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openAddCategoryModal('type-expense', 'group')}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-4 w-4 shrink-0" />
                        <span>Tambah Kategori Baru</span>
                      </button>
                    </div>
                  </div>

                  {/* STATUS FILTER SEGMENTED CONTROL & SEARCH BAR */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                    <div className="md:col-span-7 flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700">
                      <button
                        type="button"
                        onClick={() => setStatusFilter('all')}
                        className={`flex-1 text-center py-1.5 px-3 rounded-lg text-xs font-semibold tabular-nums transition cursor-pointer whitespace-nowrap ${
                          statusFilter === 'all'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Semua ({allCategoryNames.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('active')}
                        className={`flex-1 text-center py-1.5 px-3 rounded-lg text-xs font-semibold tabular-nums transition cursor-pointer whitespace-nowrap ${
                          statusFilter === 'active'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-400'
                        }`}
                      >
                        Aktif ({activeCategoriesCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('inactive')}
                        className={`flex-1 text-center py-1.5 px-3 rounded-lg text-xs font-semibold tabular-nums transition cursor-pointer whitespace-nowrap ${
                          statusFilter === 'inactive'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        Pasif / Arsip ({inactiveCategoriesCount})
                      </button>
                    </div>

                    {/* Search input */}
                    <div className="md:col-span-5 relative">
                      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Cari nama kategori atau kode COA..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 rounded-xl pl-10 pr-8 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Hapus pencarian kategori"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Single Tree View Container */}
                  <div className="border border-slate-200 dark:border-slate-800 rounded-xl p-2.5 sm:p-3 bg-slate-50/50 dark:bg-slate-950/40 max-h-[38rem] overflow-y-auto space-y-0.5">
                    {hasAnyVisibleNode ? (
                      renderedTree
                    ) : (
                      <div className="py-10 px-4 text-center space-y-2.5">
                        <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                          Tidak ada kategori yang cocok dengan filter saat ini.
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          Coba ubah kata kunci pencarian atau tampilkan kembali seluruh status kategori.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setStatusFilter('all');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-semibold bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-300/80 dark:hover:bg-slate-700 transition cursor-pointer"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>Reset Filter</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </ErrorBoundary>
      )}

      {/* SUB TAB 2: MASTER COA & SINKRONISASI AKUN REKENING */}
      {activeSubTab === 'coa' && (
        <div className="space-y-6 animate-fadeIn">
          {/* Synchronized Master Accounts Banner with Bulk Re-mapping */}
          <div className="bg-white dark:bg-slate-900 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div>
                <h3 className="font-extrabold text-slate-800 dark:text-slate-100 text-base flex items-center gap-2">
                  <Building2 className="h-5 w-5 text-blue-600" />
                  <span>Pemetaan Massal & Sinkronisasi Master Akun Ke COA</span>
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-medium mt-1">
                  Pilih beberapa akun sekaligus untuk dipindahkan ke COA target yang baru dalam satu tindakan sinkronisasi massal.
                </p>
              </div>

              <div className="flex items-center gap-2 self-start flex-wrap">
                <button
                  type="button"
                  onClick={handleBulkAutoMatchAccountAndCoaIcons}
                  className="px-3.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-extrabold text-xs rounded-xl transition cursor-pointer flex items-center gap-1.5 whitespace-nowrap"
                  title="Cocokkan otomatis akun rekening dan COA tanpa ikon manual ke logo brand Indonesia (BCA, Mandiri, GoPay, OVO, dll.)"
                >
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>Auto-Cocokkan Ikon</span>
                  {accountBrandAutoMatchPreview.matchedItems.length + coaBrandAutoMatchPreview.matchedItems.length > 0 && (
                    <span className="px-1.5 py-0.5 text-[10px] font-mono bg-indigo-600 text-white rounded-md">
                      {accountBrandAutoMatchPreview.matchedItems.length + coaBrandAutoMatchPreview.matchedItems.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleTriggerManualSync}
                  className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl transition cursor-pointer shadow-xs flex items-center gap-1.5"
                  title="Jalankan sinkronisasi manual untuk memulihkan dan memetakan ulang seluruh akun ke COA aktif"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Sinkron Manual Akun & COA</span>
                </button>
                <span className="px-3 py-1.5 bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 text-xs font-black rounded-xl shrink-0 flex items-center gap-1">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  Tersinkron Real-Time
                </span>
              </div>
            </div>

            {/* Bulk Action Controls Bar */}
            <div className="bg-slate-50 dark:bg-slate-800/80 p-3.5 rounded-xl border border-slate-200 dark:border-slate-700 flex flex-col md:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3 w-full md:w-auto">
                <button
                  type="button"
                  onClick={handleSelectAllAccounts}
                  className="flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg text-xs font-extrabold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition cursor-pointer shrink-0"
                >
                  {selectedAccountIds.length === accounts.length && accounts.length > 0 ? (
                    <CheckSquare className="h-4 w-4 text-blue-600" />
                  ) : (
                    <Square className="h-4 w-4 text-slate-400" />
                  )}
                  <span>Pilih Semua ({selectedAccountIds.length}/{accounts.length})</span>
                </button>
                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  {selectedAccountIds.length} Akun Terpilih
                </span>
              </div>

              <div className="flex items-center gap-2 w-full md:w-auto justify-end">
                <span className="text-xs font-bold text-slate-500 shrink-0">Target COA:</span>
                <select
                  value={bulkTargetCoaCode}
                  onChange={(e) => setBulkTargetCoaCode(e.target.value)}
                  className="bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 rounded-lg px-3 py-1.5 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {coaList.map((c) => (
                    <option key={c.code} value={c.code}>
                      [{c.code}] {c.name} ({c.category})
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={selectedAccountIds.length === 0}
                  onClick={handleExecuteBulkAccountReassign}
                  className="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 dark:disabled:bg-slate-800 text-white font-black text-xs rounded-lg transition cursor-pointer shadow-sm disabled:cursor-not-allowed shrink-0"
                >
                  Pindahkan Massal ({selectedAccountIds.length})
                </button>
              </div>
            </div>

            {bulkSuccessMsg && (
              <div className="p-3 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 rounded-xl text-xs font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-2 animate-fadeIn">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{bulkSuccessMsg}</span>
              </div>
            )}

            {/* Selectable Accounts Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {accounts.map((acc) => {
                const mapInfo = getAccountCoaMappingLocal(acc);
                const isSelected = selectedAccountIds.includes(acc.id);
                const accVisual = resolveAccountVisual({
                  name: acc.name,
                  type: acc.type,
                  iconKey: acc.iconKey,
                });

                return (
                  <div
                    key={acc.id}
                    onClick={() => handleToggleSelectAccount(acc.id)}
                    className={`p-3.5 rounded-xl space-y-2 border transition cursor-pointer ${
                      isSelected
                        ? 'bg-blue-50/80 dark:bg-blue-950/40 border-blue-500 shadow-xs'
                        : 'bg-slate-50 dark:bg-slate-800/40 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {isSelected ? (
                          <CheckSquare className="h-4 w-4 text-blue-600 shrink-0" />
                        ) : (
                          <Square className="h-4 w-4 text-slate-400 shrink-0" />
                        )}
                        {onUpdateAccounts ? (
                          <div onClick={(e) => e.stopPropagation()} className="shrink-0">
                            <IconPickerButton
                              mode="account"
                              compact
                              value={acc.iconKey}
                              onChange={(nextKey) => handleUpdateAccountIcon(acc.id, nextKey)}
                              autoContext={{ name: acc.name, type: acc.type }}
                            />
                          </div>
                        ) : (
                          <AccountBrandBadge account={acc} size="xs" />
                        )}
                        <span className="font-extrabold text-xs text-slate-800 dark:text-slate-100 truncate">
                          {acc.name}
                        </span>
                      </div>
                      <span className="text-[10px] font-mono font-black bg-blue-600 text-white px-2 py-0.5 rounded shrink-0">
                        COA {mapInfo.code}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-medium pl-6">
                      <span className="truncate">{mapInfo.name}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        {!acc.iconKey && accVisual.kind === 'brand' && accVisual.source === 'auto-brand' && (
                          <span className="text-[9px] font-bold text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 px-1.5 py-0.5 rounded">
                            Auto · {accVisual.brand.shortLabel}
                          </span>
                        )}
                        <span className="text-[10px] bg-slate-200 dark:bg-slate-700 font-bold px-1.5 py-0.5 rounded text-slate-700 dark:text-slate-300">
                          {mapInfo.category}
                        </span>
                      </div>
                    </div>

                    {acc.accountNumber && (
                      <p className="text-[10px] font-mono text-slate-400 pl-6">
                        No. Rek (Terenkripsi): {maskSensitiveAccountNumber(acc.accountNumber, acc.type)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="p-3.5 bg-blue-50/70 border border-blue-200 rounded-xl flex items-start gap-3 text-xs text-blue-900 font-medium">
              <Info className="h-5 w-5 text-blue-600 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong>Prinsip Pembukuan Otomatis:</strong> Saat Anda mencatat transaksi di menu Jurnal Transaksi, sistem menggunakan kombinasi <strong>Akun Rekening</strong> (Kas/Bank/Utang) dan <strong>Kategori Transaksi</strong> untuk membentuk jurnal debet & kredit otomatis. Hal ini memastikan Laporan Arus Kas, Neraca, dan Profit & Loss terhitung akurat secara objektif.
              </p>
            </div>
          </div>

          {/* Master COA Table Section */}
          <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h3 className="font-extrabold text-slate-800 text-base flex items-center gap-2">
                  <Layers className="h-5 w-5 text-blue-600" />
                  <span>Daftar Kode Perkiraan Akun Standar (Standard Chart of Accounts / COA)</span>
                </h3>
                <p className="text-xs text-slate-500 font-medium mt-0.5">
                  Struktur kode perkiraan akuntansi standar 4-digit (1000 Aset, 2000 Kewajiban, 3000 Ekuitas, 4000 Pendapatan, 5000 Beban). Klik ✏️ untuk mengedit atau 🗑️ untuk menghapus akun COA.
                </p>
              </div>

              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={handleResetCoaToDefault}
                  className="px-3 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer flex items-center gap-1.5"
                  title="Kembalikan COA ke susunan standar awal"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-slate-500" />
                  Reset COA Default
                </button>
                <button
                  type="button"
                  onClick={() => setShowAddCoaModal(true)}
                  className="flex items-center gap-1.5 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-extrabold text-xs rounded-xl transition cursor-pointer shadow-md"
                >
                  <Plus className="h-4 w-4" />
                  Tambah Kode COA Baru
                </button>
              </div>
            </div>

            {/* Search COA Filter */}
            <div className="relative">
              <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
              <input
                type="text"
                placeholder="Cari kode COA (misal: 1100, 5100) atau nama akun perkiraan..."
                value={coaSearchQuery}
                onChange={(e) => setCoaSearchQuery(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            {/* COA Table */}
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-[10px] font-extrabold text-slate-400 uppercase tracking-wider">
                  <tr>
                    <th className="py-3 px-4 font-mono">Kode COA</th>
                    <th className="py-3 px-4">Nama Perkiraan Akun</th>
                    <th className="py-3 px-4">Kategori & Saldo</th>
                    <th className="py-3 px-4">Kategori Transaksi Terhubung</th>
                    <th className="py-3 px-4">Penjelasan & Dampak Laporan</th>
                    <th className="py-3 px-4 text-center">Aksi (Ubah / Hapus)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
                  {coaList
                    .filter((item) => {
                      if (!coaSearchQuery.trim()) return true;
                      const q = coaSearchQuery.toLowerCase();
                      const linkedCats = getCategoriesLinkedToCoa(item.code, categories);
                      return (
                        item.code.toLowerCase().includes(q) ||
                        item.name.toLowerCase().includes(q) ||
                        item.category.toLowerCase().includes(q) ||
                        item.description.toLowerCase().includes(q) ||
                        linkedCats.some((c) => c.name.toLowerCase().includes(q))
                      );
                    })
                    .map((item) => {
                      const linkedCats = getCategoriesLinkedToCoa(item.code, categories);
                      const leafCats = linkedCats.filter((c) => c.type === 'item');
                      const displayCats = leafCats.length > 0 ? leafCats : linkedCats;
                      const scope = getCoaReportScope(item.category);
                      return (
                        <tr key={item.code} className="hover:bg-slate-50/80 transition group align-top">
                          <td className="py-3 px-4 font-mono font-black text-blue-700 whitespace-nowrap">
                            <div className="flex items-center gap-2">
                              <CoaIconBadge coa={item} coaList={coaList} size="sm" />
                              <span>{item.code}</span>
                            </div>
                          </td>
                          <td className="py-3 px-4 font-extrabold text-slate-800">{item.name}</td>
                          <td className="py-3 px-4 whitespace-nowrap">
                            <div className="space-y-1">
                              <span
                                className={`inline-block px-2 py-0.5 rounded text-[10px] font-extrabold ${
                                  item.category === 'Asset'
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : item.category === 'Liability'
                                    ? 'bg-rose-100 text-rose-800'
                                    : item.category === 'Equity'
                                    ? 'bg-purple-100 text-purple-800'
                                    : item.category === 'Income'
                                    ? 'bg-blue-100 text-blue-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {item.category}
                              </span>
                              <p className="text-[10px] font-mono text-slate-500 font-bold">
                                Saldo: {item.normalBalance}
                              </p>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-[11px] text-slate-700 max-w-[230px]">
                            {displayCats.length > 0 ? (
                              <p className="leading-relaxed">
                                {displayCats.map((c, idx) => (
                                  <span key={c.id}>
                                    <span className="font-semibold text-slate-800">{c.name}</span>
                                    {idx < displayCats.length - 1 ? ', ' : ''}
                                  </span>
                                ))}
                              </p>
                            ) : (
                              <span className="text-slate-400 italic">
                                {item.category === 'Asset' || item.category === 'Liability'
                                  ? 'Terikat otomatis ke Master Rekening / Jurnal'
                                  : 'Belum ada kategori terhubung'}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-slate-600 text-[11px] max-w-[300px]">
                            <p className="font-bold text-slate-800">{scope.reportName}</p>
                            <p className="mt-0.5 leading-snug">{item.description}. {scope.impactSummary}</p>
                          </td>
                          <td className="py-3 px-4 text-center">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => startEditCoa(item)}
                                className="p-1.5 text-slate-500 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition cursor-pointer flex items-center gap-1 text-[11px] font-bold"
                                title="Edit Kode Akun COA Ini"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Ubah</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteCoa(item.code, item.name)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition cursor-pointer flex items-center gap-1 text-[11px] font-bold"
                                title="Hapus Akun COA Ini"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span className="hidden sm:inline">Hapus</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}


      {/* SUB TAB 3: VISUAL TREE RELASI COA & AKUN */}
      {activeSubTab === 'tree-view' && (
        <ErrorBoundary fallbackTitle="Anomali pada Pohon Relasi COA & Akun">
          <div className="space-y-6 animate-fadeIn">
            <CoaAccountTreeVisual
              coaList={coaList}
              accounts={accounts}
              onUpdateAccounts={onUpdateAccounts}
            />
          </div>
        </ErrorBoundary>
      )}

      {/* SUB TAB 4: D3 VISUAL COA TREE & DRAG-DROP RE-CATEGORIZER */}
      {activeSubTab === 'd3-tree' && (
        <ErrorBoundary fallbackTitle="Anomali pada Interactive D3 Tree">
          <div className="space-y-6 animate-fadeIn">
            <D3CoaInteractiveTree
              categories={categories}
              coaList={coaList}
              transactions={transactions}
              onReassignCategory={(txId, newCategory) => {
                if (onReassignTransactionCategory) {
                  onReassignTransactionCategory(txId, newCategory);
                } else if (onBulkMoveTransactions) {
                  const targetTx = transactions.find((t) => t.id === txId);
                  if (targetTx) {
                    onBulkMoveTransactions([targetTx.category], newCategory);
                  }
                }
              }}
            />
          </div>
        </ErrorBoundary>
      )}

      {/* SUB TAB 5: LOG RIWAYAT PERUBAHAN MASTER DATA */}
      {activeSubTab === 'logs' && (
        <ErrorBoundary fallbackTitle="Anomali pada Log Master Data">
          <div className="space-y-6 animate-fadeIn">
            <MasterChangeLogTable logs={changeLogs} />
          </div>
        </ErrorBoundary>
      )}

      {/* COLLAPSIBLE ADVANCED RESET (ZONA PEMULIHAN DANGER ZONE) */}
      <div className="mt-8 pt-6 border-t border-slate-200 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setShowAdvancedDangerZone(!showAdvancedDangerZone)}
          className="flex items-center gap-2 text-xs font-bold text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 transition cursor-pointer select-none"
        >
          <ChevronDown className={`h-4 w-4 transition-transform ${showAdvancedDangerZone ? 'rotate-180' : ''}`} />
          <span>Pengaturan Lanjutan & Reset Master Data (Zona Pemulihan)</span>
        </button>

        {showAdvancedDangerZone && (
          <div className="mt-3 p-4 bg-rose-50/50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/40 rounded-2xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-fadeIn">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-extrabold text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Reset Master Data Kategori & COA Ke Standar Pabrik</span>
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-400 font-medium">
                Mengembalikan seluruh hirarki kategori dan COA ke pengaturan standar awal sistem. Dilakukan hanya jika terjadi duplikasi parah.
              </p>
            </div>

            <button
              type="button"
              onClick={handleFactoryResetAll}
              className="px-4 py-2 text-xs font-extrabold text-rose-700 dark:text-rose-300 bg-rose-100 hover:bg-rose-200 dark:bg-rose-900/50 dark:hover:bg-rose-900/80 rounded-xl transition cursor-pointer flex items-center gap-1.5 border border-rose-200 dark:border-rose-800 shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Master Default</span>
            </button>
          </div>
        )}
      </div>

      {/* MODAL TAMBAH SUB KATEGORI */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-800 text-sm uppercase tracking-wider">
                Tambah Sub-Kategori Baru
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Pilih Kategori Induk (Parent)
                </label>
                <select
                  value={selectedParentId}
                  onChange={(e) => {
                    const pid = e.target.value;
                    setSelectedParentId(pid);
                    setNewCategoryCoaCode(suggestCoaForParent(pid));
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {flatCategories
                    .filter((c) => c.type !== 'item')
                    .map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.path} ({opt.type.toUpperCase()})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Tipe Level Kategori Baru
                </label>
                <select
                  value={newCategoryType}
                  onChange={(e) => setNewCategoryType(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  <option value="group">Kelompok Kategori (Level 1)</option>
                  <option value="subgroup">Sub Kelompok (Level 2)</option>
                  <option value="item">Sub Kategori Spesifik / Item (Level 3)</option>
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Nama Kategori Baru <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder="Contoh: Biaya Langganan Software, Honor Mengajar, dll"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Tautkan ke Kode Perkiraan (COA) <span className="text-rose-500">*</span>
                </label>
                <select
                  value={newCategoryCoaCode}
                  onChange={(e) => setNewCategoryCoaCode(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {coaList.map((coa) => (
                    <option key={coa.code} value={coa.code}>
                      [{coa.code}] {coa.name} ({coa.category})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Ikon Kategori (Brand Indonesia &amp; Kategori Umum)
                </label>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={newCategoryIconKey}
                    onChange={setNewCategoryIconKey}
                    autoContext={{
                      name: newCategoryName,
                      coaCode: newCategoryCoaCode,
                    }}
                  />
                  <span className="text-[10px] text-slate-500 text-right leading-snug">
                    {!newCategoryIconKey && detectIndonesianBrandByName(newCategoryName) ? (
                      <span className="font-bold text-indigo-600">
                        Terdeteksi otomatis: {detectIndonesianBrandByName(newCategoryName)?.label}
                      </span>
                    ) : (
                      'Otomatis cocokkan logo brand/nama atau pilih manual'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Penjelasan Dampak di Laporan (Opsional)
                </label>
                <input
                  type="text"
                  placeholder="Contoh: Masuk ke Beban Operasional pada Laporan Laba-Rugi"
                  value={newCategoryExplanation}
                  onChange={(e) => setNewCategoryExplanation(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-black text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition cursor-pointer shadow-xs"
                >
                  <Check className="h-4 w-4" />
                  Simpan Kategori
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL ATUR TAUTAN COA KATEGORI */}
      {editingCategoryCoaNode && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div>
                <h3 className="font-extrabold text-slate-800 text-sm uppercase tracking-wider">
                  Atur Tautan COA & Penjelasan Laporan
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Kategori: <span className="font-bold text-slate-800">{editingCategoryCoaNode.name}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCategoryCoaNode(null)}
                className="text-slate-400 hover:text-slate-600 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveCategoryCoaLink} className="space-y-4 text-xs">
              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Kode Perkiraan COA Terhubung
                </label>
                <select
                  value={editCatCoaCode}
                  onChange={(e) => {
                    const code = e.target.value;
                    setEditCatCoaCode(code);
                    const matchedCoa = coaList.find((c) => c.code === code);
                    if (matchedCoa) {
                      setEditCatExplanation(
                        `Masuk ke [${matchedCoa.code}] ${matchedCoa.name}. ${getCoaReportScope(matchedCoa.category).impactSummary}`
                      );
                    }
                  }}
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                >
                  {coaList.map((coa) => (
                    <option key={coa.code} value={coa.code}>
                      [{coa.code}] {coa.name} ({coa.category})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Ikon Kategori (Filter Bank, E-Wallet, Kartu Kredit &amp; Umum)
                </label>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={editCatIconKey}
                    onChange={setEditCatIconKey}
                    autoContext={{
                      name: editingCategoryCoaNode.name,
                      coaCode: editCatCoaCode,
                      transactionType: editingCategoryCoaNode.transactionType,
                    }}
                  />
                  <span className="text-[10px] text-slate-500 text-right leading-snug">
                    {!editCatIconKey && detectIndonesianBrandByName(editingCategoryCoaNode.name) ? (
                      <span className="font-bold text-indigo-600">
                        Brand otomatis: {detectIndonesianBrandByName(editingCategoryCoaNode.name)?.label}
                      </span>
                    ) : (
                      'Klik untuk filter & pilih ikon atau reset ke otomatis'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-slate-600 font-bold mb-1">
                  Penjelasan untuk Laporan Keuangan
                </label>
                <textarea
                  rows={3}
                  value={editCatExplanation}
                  onChange={(e) => setEditCatExplanation(e.target.value)}
                  placeholder="Jelaskan masuk pos mana di Laba-Rugi atau Neraca..."
                  className="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingCategoryCoaNode(null)}
                  className="px-4 py-2 text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-5 py-2 text-xs font-black text-white bg-blue-600 hover:bg-blue-700 rounded-xl transition cursor-pointer shadow-xs"
                >
                  <Check className="h-4 w-4" />
                  Simpan Tautan
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL TAMBAH COA BARU */}
      {showAddCoaModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-800 text-sm uppercase tracking-wider">
                Tambah Kode Perkiraan Akun Baru (COA)
              </h3>
              <button
                type="button"
                onClick={() => setShowAddCoaModal(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAddCoaSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Kode Akun (misal: 1250, 5150)
                </label>
                <input
                  type="text"
                  placeholder="Kode 4 digit..."
                  value={newCoaCode}
                  onChange={(e) => setNewCoaCode(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono font-bold text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Nama Akun Perkiraan
                </label>
                <input
                  type="text"
                  placeholder="Nama akun..."
                  value={newCoaName}
                  onChange={(e) => setNewCoaName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Kategori Akun
                </label>
                <select
                  value={newCoaCategory}
                  onChange={(e) => setNewCoaCategory(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  <option value="Asset">Asset (Aset / Harta)</option>
                  <option value="Liability">Liability (Kewajiban / Utang)</option>
                  <option value="Equity">Equity (Ekuitas / Modal)</option>
                  <option value="Income">Income (Pendapatan)</option>
                  <option value="Expense">Expense (Beban / Pengeluaran)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Saldo Normal
                </label>
                <select
                  value={newCoaBalance}
                  onChange={(e) => setNewCoaBalance(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  <option value="Debet">Debet</option>
                  <option value="Kredit">Kredit</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Ikon Akun COA
                </label>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={newCoaIconKey}
                    onChange={setNewCoaIconKey}
                    autoContext={{
                      code: newCoaCode,
                      name: newCoaName,
                      category: newCoaCategory,
                    }}
                  />
                  <span className="text-[10px] text-slate-500 text-right leading-snug">
                    {!newCoaIconKey && detectIndonesianBrandByName(newCoaName) ? (
                      <span className="font-bold text-indigo-600">
                        Brand otomatis: {detectIndonesianBrandByName(newCoaName)?.label}
                      </span>
                    ) : (
                      'Otomatis sesuai brand/kode COA atau filter manual'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Deskripsi / Catatan
                </label>
                <input
                  type="text"
                  placeholder="Keterangan singkat..."
                  value={newCoaDesc}
                  onChange={(e) => setNewCoaDesc(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddCoaModal(false)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-lg transition cursor-pointer text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition cursor-pointer text-xs uppercase tracking-wider shadow-sm"
                >
                  Simpan Akun COA
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL UBAH / EDIT COA */}
      {editingCoa && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="font-extrabold text-slate-800 text-sm uppercase tracking-wider flex items-center gap-2">
                <Pencil className="h-4 w-4 text-blue-600" />
                Ubah Kode Perkiraan Akun (COA)
              </h3>
              <button
                type="button"
                onClick={() => setEditingCoa(null)}
                className="text-slate-400 hover:text-slate-600 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleEditCoaSubmit} className="space-y-4 text-xs">
              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Kode Akun COA
                </label>
                <input
                  type="text"
                  placeholder="Kode 4 digit..."
                  value={editCoaCode}
                  onChange={(e) => setEditCoaCode(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-mono font-bold text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Nama Akun Perkiraan
                </label>
                <input
                  type="text"
                  placeholder="Nama akun..."
                  value={editCoaName}
                  onChange={(e) => setEditCoaName(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Kategori Akun
                </label>
                <select
                  value={editCoaCategory}
                  onChange={(e) => setEditCoaCategory(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  <option value="Asset">Asset (Aset / Harta)</option>
                  <option value="Liability">Liability (Kewajiban / Utang)</option>
                  <option value="Equity">Equity (Ekuitas / Modal)</option>
                  <option value="Income">Income (Pendapatan)</option>
                  <option value="Expense">Expense (Beban / Pengeluaran)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Saldo Normal
                </label>
                <select
                  value={editCoaBalance}
                  onChange={(e) => setEditCoaBalance(e.target.value as any)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                >
                  <option value="Debet">Debet</option>
                  <option value="Kredit">Kredit</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Ikon Akun COA
                </label>
                <div className="flex items-center justify-between gap-2">
                  <IconPickerButton
                    mode="semantic"
                    value={editCoaIconKey}
                    onChange={setEditCoaIconKey}
                    autoContext={{
                      code: editCoaCode,
                      name: editCoaName,
                      category: editCoaCategory,
                    }}
                  />
                  <span className="text-[10px] text-slate-500 text-right leading-snug">
                    {!editCoaIconKey && detectIndonesianBrandByName(editCoaName) ? (
                      <span className="font-bold text-indigo-600">
                        Brand otomatis: {detectIndonesianBrandByName(editCoaName)?.label}
                      </span>
                    ) : (
                      'Otomatis atau filter Bank / E-Wallet / Umum'
                    )}
                  </span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">
                  Deskripsi / Catatan
                </label>
                <input
                  type="text"
                  placeholder="Keterangan singkat..."
                  value={editCoaDesc}
                  onChange={(e) => setEditCoaDesc(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500 font-medium text-slate-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingCoa(null)}
                  className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold rounded-lg transition cursor-pointer text-xs"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-lg transition cursor-pointer text-xs uppercase tracking-wider shadow-sm flex items-center gap-1.5"
                >
                  <Check className="h-4 w-4" />
                  Simpan Perubahan COA
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* BULK MOVE TRANSACTIONS MODAL */}
      {bulkMoveModalState.isOpen && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-fadeIn">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full border border-slate-200 overflow-hidden">
            <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 px-6 py-4 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ArrowRightLeft className="h-5 w-5 text-amber-100" />
                <h3 className="font-extrabold text-base">Pemindahan Massal Transaksi (Bulk Move)</h3>
              </div>
              <button
                onClick={() => setBulkMoveModalState((prev) => ({ ...prev, isOpen: false }))}
                className="p-1 hover:bg-white/20 rounded-lg transition text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-4 bg-amber-50 border border-amber-200 rounded-xl space-y-2">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm text-amber-900 font-bold">
                      Kategori "{bulkMoveModalState.nodeName}" Masih Digunakan!
                    </p>
                    <p className="text-xs text-amber-800 mt-1">
                      Ditemukan <span className="font-extrabold">{bulkMoveModalState.linkedCount} transaksi</span> di Jurnal yang terikat dengan kategori ini.
                    </p>
                    {bulkMoveModalState.sampleTxDesc && (
                      <p className="text-[11px] text-amber-700 italic mt-1 bg-amber-100/60 px-2 py-1 rounded">
                        Contoh: "{bulkMoveModalState.sampleTxDesc}"
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Pilih Kategori Tujuan Baru
                </label>
                <select
                  value={bulkMoveModalState.targetCategory}
                  onChange={(e) =>
                    setBulkMoveModalState((prev) => ({ ...prev, targetCategory: e.target.value }))
                  }
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-800 focus:ring-2 focus:ring-amber-500 focus:bg-white focus:outline-none"
                >
                  {allCategoryNames
                    .filter((cat) => !bulkMoveModalState.sourceCategoryNames.includes(cat))
                    .map((catName) => (
                      <option key={catName} value={catName}>
                        {catName}
                      </option>
                    ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1.5 flex items-center gap-1">
                  <Info className="h-3.5 w-3.5 text-blue-500 shrink-0" />
                  Seluruh {bulkMoveModalState.linkedCount} transaksi akan dipindahkan ke kategori ini secara otomatis tanpa perlu diubah satu per satu.
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => setBulkMoveModalState((prev) => ({ ...prev, isOpen: false }))}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={executeBulkMoveAndAction}
                  className="px-5 py-2.5 bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white font-extrabold text-xs rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowRightLeft className="h-4 w-4" />
                  Pindahkan {bulkMoveModalState.linkedCount} Transaksi & {bulkMoveModalState.actionType === 'delete' ? 'Hapus' : 'Lanjutkan Edit'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Manual COA Sync Report Modal */}
      {syncReportModal && syncReportModal.isOpen && syncReportModal.report && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4 animate-fadeIn">
          <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-xs transition-opacity" onClick={() => setSyncReportModal({ isOpen: false, report: null })} />
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden relative z-10 p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 text-emerald-600">
                <CheckCircle2 className="h-6 w-6" />
                <h3 className="font-extrabold text-slate-800 text-sm uppercase tracking-wider">
                  Hasil Sinkronisasi Manual Akun & COA
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSyncReportModal({ isOpen: false, report: null })}
                className="text-slate-400 hover:text-slate-600 font-bold text-xs p-1 rounded-lg hover:bg-slate-100 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed font-medium">
              {syncReportModal.report.summaryMessage}
            </p>

            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2 max-h-60 overflow-y-auto">
              <div className="text-[10px] font-extrabold text-slate-500 uppercase tracking-wider flex justify-between border-b border-slate-200 pb-1.5">
                <span>Akun Rekening</span>
                <span>Terkoneksi Master COA</span>
              </div>
              {syncReportModal.report.items.map((item) => (
                <div key={item.accountId} className="flex items-center justify-between text-xs py-1 border-b border-slate-100 last:border-none">
                  <div>
                    <p className="font-bold text-slate-800">{item.accountName}</p>
                    <p className="text-[10px] text-slate-400 font-mono uppercase">{item.type}</p>
                  </div>
                  <div className="text-right">
                    <span className="font-mono font-black text-blue-700 bg-blue-50 px-2 py-0.5 rounded text-[11px]">
                      COA {item.coaCode}
                    </span>
                    <p className="text-[10px] font-semibold text-slate-500 mt-0.5">{item.coaName}</p>
                  </div>
                </div>
              ))}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSyncReportModal({ isOpen: false, report: null })}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-extrabold transition shadow-xs cursor-pointer"
              >
                Tutup & Simpan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUB TAB 6: DIAGNOSTIK & SKEMA DATABASE */}
      {activeSubTab === 'db-diagnostics' && (
        <div className="space-y-6 animate-fadeIn">
          <div className="bg-gradient-to-r from-indigo-900 via-slate-900 to-slate-900 p-6 rounded-2xl text-white border border-indigo-800/60 shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <h3 className="font-extrabold text-lg flex items-center gap-2">
                <Database className="h-5 w-5 text-indigo-400" />
                <span>Pusat Diagnostik & Verifikasi Database PostgreSQL</span>
              </h3>
              <p className="text-xs text-slate-300 font-medium">
                Pemeriksaan skema real-time, perbaikan mismatch kolom otomatis, dan inspeksi langsung isi tabel pengguna.
              </p>
            </div>

            <button
              onClick={() => setShowSchemaDebugModal(true)}
              className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold text-xs rounded-xl shadow-md transition cursor-pointer flex items-center gap-2 shrink-0"
            >
              <Database className="h-4 w-4" />
              <span>Buka Schema Debug Modal</span>
            </button>
          </div>

          <DatabaseSchemaFixer />
          <DatabaseDiagnostics />
        </div>
      )}

      {/* SUB TAB 7: MASTER DATA KPR */}
      {activeSubTab === 'kpr-master' && (
        <MasterKprPresetsPanel
          presets={kprPresets}
          coaList={coaList}
          categories={categories}
          kprCoaMapping={kprCoaMapping}
          onUpdatePresets={(updated, logDetail) => {
            onUpdateKprPresets?.(updated);
            if (logDetail) {
              addMasterChangeLog('KPR', 'Preset Skema & Biaya KPR', 'UPDATE', logDetail, 'User Admin');
              setChangeLogs(getMasterChangeLogs());
            }
          }}
          onResetPresets={() => {
            onResetKprPresets?.();
            addMasterChangeLog(
              'KPR',
              'Preset Skema & Biaya KPR',
              'SYNC',
              'Reset daftar preset KPR ke 4 paket standar default.',
              'User Admin'
            );
            setChangeLogs(getMasterChangeLogs());
          }}
          onUpdateKprCoaMapping={(updated) => {
            onUpdateKprCoaMapping?.(updated);
            addMasterChangeLog(
              'KPR',
              'Pemetaan COA KPR',
              'UPDATE',
              `Pemetaan COA KPR diperbarui (Aset ${updated.propertyAssetCode}, Utang ${updated.principalLiabilityCode}, Bunga ${updated.interestExpenseCode}, Akrual ${updated.accruedInterestCode}, Provisi/Legal ${updated.provisiAdminLegalCode}, Pajak/Asuransi ${updated.taxInsuranceCode}).`,
              'User Admin'
            );
            setChangeLogs(getMasterChangeLogs());
          }}
          onResetKprCoaMapping={() => {
            onResetKprCoaMapping?.();
            addMasterChangeLog(
              'KPR',
              'Pemetaan COA KPR',
              'SYNC',
              'Reset pemetaan kode COA KPR kembali ke standar (1600, 2310, 2390, 5810, 5820, 5830).',
              'User Admin'
            );
            setChangeLogs(getMasterChangeLogs());
          }}
          onSyncKprMasterData={() => {
            // Merge missing default COAs (including KPR COAs) into coaList
            const existingCodes = new Set(coaList.map((c) => c.code));
            const missingCoas = DEFAULT_COA_LIST.filter((d) => !existingCodes.has(d.code));
            if (missingCoas.length > 0) {
              setCoaList((prev) => [...prev, ...missingCoas].sort((a, b) => a.code.localeCompare(b.code)));
            }
            // Merge missing default categories (including KPR categories) into categories
            const mergedCats = mergeMissingDefaultCategories(categories);
            onUpdateCategories(mergedCats);
            addMasterChangeLog(
              'KPR',
              'Master Data KPR',
              'SYNC',
              'Sinkronisasi kode COA KPR (1600, 2310, 2390, 5810-5830) dan kategori KPR berhasil.',
              'User Admin'
            );
            setChangeLogs(getMasterChangeLogs());
          }}
        />
      )}

      {/* SUB TAB 8: KATALOG REFERENSI MASTER (DB POSTGRESQL) */}
      {activeSubTab === 'reference-catalog' && (
        <MasterReferenceCatalogPanel
          catalog={referenceCatalog}
          onUpdateCatalog={(nextCatalog) => {
            onUpdateReferenceCatalog?.(nextCatalog);
            addMasterChangeLog(
              'Category',
              'Katalog Referensi Master',
              'UPDATE',
              `Katalog referensi master diperbarui (Utang: ${nextCatalog.debtCategories.length}, Investasi: ${nextCatalog.investmentCategories.length}, Unit: ${nextCatalog.investmentUnits.length}, Aset Tetap: ${nextCatalog.fixedAssetCategories.length}, Target: ${nextCatalog.savingsGoalCategories.length}, Provider Pinjaman: ${nextCatalog.loanProviderPresets.length}, PTKP: ${nextCatalog.taxConfig.ptkpList.length}).`,
              'User Admin'
            );
            setChangeLogs(getMasterChangeLogs());
          }}
          onResetCatalog={() => {
            onResetReferenceCatalog?.();
            addMasterChangeLog(
              'Category',
              'Katalog Referensi Master',
              'SYNC',
              'Katalog referensi master direset kembali ke konfigurasi standar default.',
              'User Admin'
            );
            setChangeLogs(getMasterChangeLogs());
          }}
        />
      )}

      {/* SUB TAB 9: REFERENSI SHEET SETUP (STRICTLY ADDITIVE) */}
      {activeSubTab === 'setup-reference' && (
        <MasterSetupSheetReferencePanel
          coaList={coaList}
          categories={categories}
          referenceCatalog={referenceCatalog}
          onApplyAdditiveSetup={({
            nextCoaList,
            addedCoas,
            nextCategories,
            addedCategories,
            nextCatalog,
            addedCatalogCount,
            sourceLabel,
          }) => {
            if (addedCoas.length > 0) {
              setCoaList(nextCoaList);
              addMasterChangeLog(
                'COA',
                'Referensi Sheet Setup',
                'CREATE',
                `Menambahkan ${addedCoas.length} akun COA baru secara aditif (${addedCoas
                  .map((c) => `${c.code} ${c.name}`)
                  .join(', ')}) dari ${sourceLabel}.`,
                'User Admin'
              );
            }
            if (addedCategories.length > 0) {
              onUpdateCategories(nextCategories);
              addMasterChangeLog(
                'Category',
                'Referensi Sheet Setup',
                'CREATE',
                `Menambahkan ${addedCategories.length} kategori baru secara aditif (${addedCategories
                  .map((c) => c.name)
                  .join(', ')}) dari ${sourceLabel}.`,
                'User Admin'
              );
            }
            if (addedCatalogCount > 0) {
              onUpdateReferenceCatalog?.(nextCatalog);
              addMasterChangeLog(
                'Category',
                'Katalog Referensi (Sheet Setup)',
                'CREATE',
                `Menambahkan ${addedCatalogCount} item katalog referensi baru secara aditif dari ${sourceLabel}.`,
                'User Admin'
              );
            }
            setChangeLogs(getMasterChangeLogs());
          }}
        />
      )}

      {/* SCHEMA DEBUG MODAL */}
      <SchemaDebugModal
        isOpen={showSchemaDebugModal}
        onClose={() => setShowSchemaDebugModal(false)}
        initialTableName="users"
      />

      {/* IN-APP CONFIRMATION MODAL */}
      {confirmModal?.isOpen && (
        <div className="fixed inset-0 z-[999] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-sm w-full p-5 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-start gap-3">
              <div className={`p-2.5 rounded-xl shrink-0 ${confirmModal.isDanger ? 'bg-rose-100 text-rose-600' : 'bg-blue-100 text-blue-600'}`}>
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h4 className="font-extrabold text-sm text-slate-800">{confirmModal.title}</h4>
                <p className="text-xs text-slate-600 leading-relaxed">{confirmModal.message}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-slate-600 bg-slate-100 hover:bg-slate-200 transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmModal.onConfirm}
                className={`px-4 py-2 rounded-xl text-xs font-extrabold text-white transition cursor-pointer shadow-xs ${
                  confirmModal.isDanger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-blue-600 hover:bg-blue-700'
                }`}
              >
                {confirmModal.confirmLabel || 'Konfirmasi'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
