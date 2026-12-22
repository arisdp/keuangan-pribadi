import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { showToast } from '../../utils/toast';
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
  archiveCategoryNode,
  updateCategoryNodeCoa,
  updateCategoryNodeIcon,
  deleteCategoryNode,
  renameCategoryNode,
  findCategoryNode,
  mergeMissingDefaultCategories,
  resolveCategoryCoaInfo,
  resolveDisplayCategoryName,
} from '../../categoryHierarchy';
import { Account, AppUiMode, Transaction, KprPreset, KprCoaMappingConfig } from '../../types';
import { DEFAULT_KPR_PRESETS, DEFAULT_KPR_COA_MAPPING } from '../../utils/kprPresets';
import { CategoryIconBadge } from '../ui/FinanceIcons';
import {
  autoMatchAccountsIcons,
  autoMatchCategoryTreeIcons,
  resolveCategoryVisual,
} from '../../utils/iconRegistry';
import { ErrorBoundary } from '../layout/ErrorBoundary';
import { MasterCategoryCoaModals } from '../modals/MasterCategoryCoaModals';

const MasterKprPresetsPanel = lazy(() =>
  import('./MasterKprPresetsPanel').then((m) => ({ default: m.MasterKprPresetsPanel }))
);
const MasterReferenceCatalogPanel = lazy(() =>
  import('./MasterReferenceCatalogPanel').then((m) => ({ default: m.MasterReferenceCatalogPanel }))
);
const MasterDataAuditOptimizerPanel = lazy(() =>
  import('./MasterDataAuditOptimizerPanel').then((m) => ({ default: m.MasterDataAuditOptimizerPanel }))
);
import {
  deduplicateCategoryTree,
  fixInvalidCategoryCoaLinks,
  MasterAuditFixId,
  mergeMissingDefaultCoas,
  optimizeReferenceCatalog,
  registerOrphanTransactionCategories,
  runMasterDataAudit,
  syncAccountsExplicitCoaCodes,
} from '../../utils/masterDataAudit';
import {
  DEFAULT_MASTER_REFERENCE_CATALOG,
  MasterReferenceCatalog,
} from '../../utils/masterReferenceCatalog';
import {
  AccountCOA,
  DEFAULT_COA_LIST,
  getStoredCoaList,
  saveStoredCoaList,
  CoaSyncReport,
  addMasterChangeLog,
  getMasterChangeLogs,
  factoryResetMasterData,
  subscribeMasterConfigUpdates,
  MasterChangeLog,
} from '../../coaUtils';
export { DEFAULT_COA_LIST };
export type { AccountCOA };
import {
  FolderTree,
  Plus,
  Trash2,
  ChevronRight,
  ChevronDown,
  Search,
  Check,
  RotateCcw,
  Pencil,
  X,
  ShieldCheck,
  CheckCircle2,
  Info,
  BookOpen,
  AlertTriangle,
  BarChart3,
  ArrowRight,
  Shield,
  History,
  Home,
  Link2,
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
  initialCoaSearch?: string | null;
  onClearInitialCoaSearch?: () => void;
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
    <div className="bg-white p-6 rounded-xl border border-slate-200 shadow-xs space-y-4 animate-fadeIn">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h3 className="font-extrabold text-slate-800 text-base flex items-center gap-2">
            <History className="h-5 w-5 text-blue-600" />
            <span>Log Riwayat Perubahan Master Data (Audit Trail)</span>
          </h3>
          <p className="text-xs text-slate-500 font-medium mt-0.5">
            Melacak setiap modifikasi pada Master COA, Master Kategori, dan Akun Rekening secara transparan.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            value={filterAction}
            onChange={(e) => setFilterAction(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs font-bold text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600"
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
        <Search className="absolute left-3.5 top-2.5 h-4 w-4 text-slate-500" />
        <input
          type="text"
          placeholder="Cari dalam log riwayat..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-4 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500"
        />
      </div>

      <div className="overflow-x-auto border border-slate-200 rounded-xl">
        <table className="w-full text-left text-xs">
          <thead className="bg-slate-50 border-b border-slate-200 text-xs font-extrabold text-slate-600 uppercase tracking-wider">
            <tr>
              <th className="py-3 px-4">Waktu Modifikasi</th>
              <th className="py-3 px-4">Tipe Master</th>
              <th className="py-3 px-4">Nama Target</th>
              <th className="py-3 px-4">Jenis Aksi</th>
              <th className="py-3 px-4">Rincian Perubahan</th>
              <th className="py-3 px-4">Diubah Oleh</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-medium text-slate-700">
            {filteredLogs.length > 0 ? (
              filteredLogs.map((log) => (
                <tr key={log.id} className="hover:bg-slate-50 transition">
                  <td className="py-3 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                    {new Date(log.timestamp).toLocaleString('id-ID')}
                  </td>
                  <td className="py-3 px-4 font-bold text-slate-800">
                    <span className="px-2 py-0.5 bg-slate-100 rounded text-xs border border-slate-200">
                      {log.targetType}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-black text-slate-900">{log.targetName}</td>
                  <td className="py-3 px-4">
                    <span
                      className={`px-2 py-0.5 rounded text-xs font-black ${
                        log.action === 'CREATE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : log.action === 'UPDATE'
                          ? 'bg-blue-100 text-blue-800'
                          : log.action === 'DELETE'
                          ? 'bg-rose-100 text-rose-800'
                          : log.action === 'RECONCILE'
                          ? 'bg-slate-100 text-slate-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {log.action}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-slate-600 text-xs">{log.details}</td>
                  <td className="py-3 px-4 text-slate-600 font-mono text-xs">{(log as any).performedBy || 'System'}</td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={6} className="py-8 text-center text-slate-500 font-medium text-xs">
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
  initialCoaSearch = null,
  onClearInitialCoaSearch,
}) => {
  const isPersonalMode = true;
  type MasterSubTabKey =
    | 'audit-optimizer'
    | 'hierarchy'
    | 'logs'
    | 'kpr-master'
    | 'reference-catalog';

  type MasterWorkflowGroupKey = 'core' | 'audit' | 'reference';

  const [activeSubTab, setActiveSubTab] = useState<MasterSubTabKey>('hierarchy');
  const [quickJumpQuery, setQuickJumpQuery] = useState<string>('');
  const [isQuickJumpOpen, setIsQuickJumpOpen] = useState<boolean>(false);

  // Change Logs state
  const [changeLogs, setChangeLogs] = useState<MasterChangeLog[]>([]);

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

  // Legacy COA list retained only for internal compatibility with masterDataAudit and modals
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

  useEffect(() => {
    if (!initialCoaSearch) return;
    setActiveSubTab('hierarchy');
    setSearchQuery(initialCoaSearch);
    onClearInitialCoaSearch?.();
  }, [initialCoaSearch, onClearInitialCoaSearch]);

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
    if (activeSubTab === 'audit-optimizer' || activeSubTab === 'logs') {
      return 'audit';
    }
    if (activeSubTab === 'reference-catalog' || activeSubTab === 'kpr-master') {
      return 'reference';
    }
    return 'core';
  }, [activeSubTab]);

  const quickJumpResults = useMemo(() => {
    const q = quickJumpQuery.trim().toLowerCase();
    if (!q) return { tabs: [], categories: [] };

    const tabCatalog: Array<{
      id: MasterSubTabKey;
      label: string;
      keywords: string;
    }> = [
      { id: 'hierarchy', label: 'Master Kategori', keywords: 'kategori hierarki tree tambah terpadu' },
      { id: 'audit-optimizer', label: 'Audit & Optimasi Master', keywords: 'audit optimasi orphan perbaikan duplikat' },
      { id: 'logs', label: 'Log Master', keywords: 'riwayat log perubahan audit trail' },
      { id: 'reference-catalog', label: 'Katalog Referensi', keywords: 'katalog dropdown utang investasi ptkp' },
      { id: 'kpr-master', label: 'Master Data KPR', keywords: 'kpr preset properti bunga' },
    ];

    const matchedTabs = tabCatalog.filter(
      (t) => t.label.toLowerCase().includes(q) || t.keywords.includes(q)
    );
    const flatCats = flattenCategoryHierarchy(categories);
    const matchedCats = flatCats
      .filter((c) => c.type !== 'type' && c.name.toLowerCase().includes(q))
      .slice(0, 6);

    return { tabs: matchedTabs, categories: matchedCats };
  }, [quickJumpQuery, categories]);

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

  const handleEditCoaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCoa || !editCoaCode.trim() || !editCoaName.trim()) return;

    if (
      editCoaCode.trim() !== editingCoa.code &&
      coaList.some((c) => c.code === editCoaCode.trim())
    ) {
      showToast({
        type: 'warning',
        title: 'Kode Sudah Digunakan',
        message: `Kode "${editCoaCode}" sudah dipakai entri lain.`,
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

    const nextCoaList = coaList
      .map((c) => (c.code === editingCoa.code ? updatedItem : c))
      .sort((a, b) => a.code.localeCompare(b.code));

    saveStoredCoaList(nextCoaList);
    setCoaList(nextCoaList);
    setEditingCoa(null);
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

  // Transaction distribution summary for Bar Chart (resolved via durable categoryId first)
  const categoryStats = useMemo(() => {
    const map: Record<string, { name: string; count: number; totalAmount: number }> = {};

    transactions.forEach((tx) => {
      const cat = resolveDisplayCategoryName(tx.categoryId, tx.category || 'Lain-lain', categories);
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
  }, [transactions, chartMetric, categories]);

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

    const autoExplanation = newCategoryExplanation.trim() || undefined;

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
      `Menambahkan kategori "${newCategoryName.trim()}" ke Master Kategori.`,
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
      const subtreeIds = new Set<string>();
      const collectIds = (n: CategoryNode) => {
        subtreeIds.add(n.id);
        n.children?.forEach(collectIds);
      };
      collectIds(node);
      const linkedTxs = transactions.filter(
        (t) =>
          (t.categoryId && subtreeIds.has(t.categoryId)) ||
          categoryNames.includes(t.category)
      );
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

  // Safe in-place rename: durable categoryId keeps all historical transactions, budgets & reports synced automatically
  const startRename = (node: CategoryNode) => {
    if (node.type === 'type') {
      showToast({
        type: 'warning',
        title: 'Tidak Dapat Diubah',
        message: 'Kelompok Utama (Aset, Utang, Ekuitas, Pendapatan, Pengeluaran) tidak dapat diubah namanya.',
      });
      return;
    }

    setRenamingNodeId(node.id);
    setRenamingNodeValue(node.name);
  };

  const handleToggleArchive = (node: CategoryNode) => {
    if (node.type === 'type') return;
    const nextArchived = !node.isArchived;
    const updated = archiveCategoryNode(categories, node.id, nextArchived);
    onUpdateCategories(updated);
    showToast({
      type: 'info',
      title: nextArchived ? 'Kategori Diarsipkan' : 'Kategori Diaktifkan Kembali',
      message: nextArchived
        ? `"${node.name}" disembunyikan dari form input baru, namun seluruh data riwayat & laporan lama tetap utuh.`
        : `"${node.name}" kembali tersedia di daftar pilihan input transaksi.`,
    });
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

    const nextCoaList = [...coaList, newItem].sort((a, b) => a.code.localeCompare(b.code));
    saveStoredCoaList(nextCoaList);
    setCoaList(nextCoaList);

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
    showToast({
      type: 'success',
      title: 'Kode COA Ditambahkan',
      message: `COA "${newItem.code} - ${newItem.name}" berhasil disimpan.`,
    });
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

  // Smart Indonesian Brand Auto-Match Previews (only items without manual iconKey)
  const categoryBrandAutoMatchPreview = useMemo(
    () => autoMatchCategoryTreeIcons(categories),
    [categories]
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

  const handleFactoryResetAll = () => {
    setConfirmModal({
      isOpen: true,
      title: 'Reset Master Kategori ke Standar?',
      message:
        'Tindakan ini akan mengembalikan Master Kategori dan pengaturan awal ke susunan standar.',
      confirmLabel: 'Ya, Reset Standar',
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
      const subtreeIds = new Set<string>();
      const collectIds = (n: CategoryNode) => {
        subtreeIds.add(n.id);
        n.children?.forEach(collectIds);
      };
      collectIds(node);
      const linkedCount = transactions.filter(
        (t) =>
          (t.categoryId && subtreeIds.has(t.categoryId)) ||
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
        <div key={node.id} className="select-none min-w-0">
          <div
            className={`flex flex-col md:flex-row md:items-center justify-between gap-2.5 p-3 sm:p-3.5 md:py-2.5 md:px-3.5 rounded-xl transition border border-transparent group min-w-0 ${
              node.type === 'type'
                ? 'bg-slate-100/90 border-slate-200/70 font-bold text-slate-900 my-1'
                : node.type === 'group'
                ? 'hover:bg-white hover:border-slate-200 font-semibold text-slate-800 my-0.5'
                : 'hover:bg-white hover:border-slate-200 text-slate-700'
            }`}
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1 w-full">
              {hasChildren ? (
                <button
                  type="button"
                  onClick={() => toggleExpand(node.id)}
                  className="p-1 hover:bg-slate-200/80 rounded-md transition text-slate-500 cursor-pointer shrink-0 mt-0.5"
                  aria-label={isExpanded ? `Tutup ${node.name}` : `Buka ${node.name}`}
                >
                  {isExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                </button>
              ) : (
                <span className="w-5 sm:w-6 inline-block text-slate-500 text-center shrink-0 mt-0.5">·</span>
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
                    className="flex-1 bg-white border-2 border-blue-500 rounded-lg px-2 py-0.5 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/40 min-w-0"
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') cancelRename();
                    }}
                  />
                  <button
                    type="submit"
                    className="p-1 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg transition cursor-pointer shrink-0"
                    title="Simpan Nama Baru"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={cancelRename}
                    className="p-1 bg-slate-200 hover:bg-slate-300 text-slate-700 rounded-lg transition cursor-pointer shrink-0"
                    title="Batal"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </form>
              ) : (
                <div className="min-w-0 flex-1 space-y-1">
                  {/* Primary Row: Category Name + Type & Status */}
                  <div className="flex items-center gap-x-2 gap-y-1 flex-wrap min-w-0">
                    <span
                      className={`text-xs sm:text-[13px] leading-snug break-words min-w-0 ${
                        queryLower && node.name.toLowerCase().includes(queryLower)
                          ? 'bg-amber-200/80 text-slate-900 font-bold px-1 rounded'
                          : node.type === 'type'
                          ? 'font-bold text-slate-900'
                          : 'font-semibold text-slate-800'
                      }`}
                    >
                      {node.name}
                    </span>

                    <span className="text-xs font-medium text-slate-500 whitespace-nowrap">
                      {typeLabel}
                    </span>

                    {node.isArchived && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-600 text-[11px] font-bold">
                        Arsip
                      </span>
                    )}

                    {node.type !== 'type' && (
                      isActiveStatus ? (
                        <span
                          className="text-xs font-semibold tabular-nums text-emerald-700 whitespace-nowrap"
                          title={`Aktif: Digunakan oleh ${linkedCount} transaksi di jurnal`}
                        >
                          Aktif ({linkedCount} Tx)
                        </span>
                      ) : (
                        <span
                          className="text-xs font-medium tabular-nums text-slate-500 whitespace-nowrap"
                          title="Pasif / Arsip: Belum memiliki transaksi terikat"
                        >
                          Pasif (0 Tx)
                        </span>
                      )
                    )}
                  </div>

                  {/* Secondary Row: COA Mapping (Advanced Mode only) & Auto-Detected Brand */}
                  {(!isPersonalMode ||
                    (node.type !== 'type' &&
                      !node.iconKey &&
                      categoryVisual.kind === 'brand' &&
                      categoryVisual.source === 'auto-brand')) && (
                    <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap min-w-0">
                      {!isPersonalMode && (
                        <span
                          className="text-xs font-mono tabular-nums font-semibold text-blue-700 break-words min-w-0"
                          title={`${coaInfo.coaName} · ${coaInfo.reportName}`}
                        >
                          [{coaInfo.coaCode}] {coaInfo.coaName}
                        </span>
                      )}

                      {node.type !== 'type' && !node.iconKey && categoryVisual.kind === 'brand' && categoryVisual.source === 'auto-brand' && (
                        <span
                          className="text-xs font-medium text-blue-700 whitespace-nowrap"
                          title={`Ikon brand ${categoryVisual.brand.label} terdeteksi otomatis dari nama kategori`}
                        >
                          Brand {categoryVisual.brand.shortLabel}
                        </span>
                      )}
                    </div>
                  )}

                  {/* Accounting & Report Explanation line (Advanced Mode only) */}
                  {!isPersonalMode && (
                    <p className="text-xs text-slate-500 leading-snug line-clamp-2 sm:line-clamp-1 break-words">
                      <span className="font-medium text-slate-600">{coaInfo.reportName}</span>
                      {' · '}
                      {coaInfo.reportExplanation}
                    </p>
                  )}
                </div>
              )}
            </div>

            {!isRenaming && (
              <div className="flex flex-wrap items-center justify-end md:justify-start gap-1.5 pl-7 md:pl-0 opacity-90 group-hover:opacity-100 shrink-0 w-full md:w-auto pt-1.5 md:pt-0 border-t border-slate-200/50 md:border-t-0">
                {node.type !== 'item' && (
                  <button
                    type="button"
                    onClick={() =>
                      openAddCategoryModal(
                        node.id,
                        node.type === 'type' ? 'group' : node.type === 'group' ? 'subgroup' : 'item'
                      )
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 text-blue-700 bg-blue-50 hover:bg-blue-100 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
                    title="Tambah Sub-Kategori Di Bawah Ini"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Sub</span>
                  </button>
                )}

                {/* Edit Icon & Explanation Button (Category-only, no COA) */}
                {node.type !== 'type' && (
                  <button
                    type="button"
                    onClick={() => openEditCategoryCoaModal(node)}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-slate-600 hover:text-blue-700 hover:bg-slate-100 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
                    title="Atur Ikon & Keterangan Kategori"
                  >
                    <Link2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Ikon &amp; Info</span>
                  </button>
                )}

                {/* Archive / Restore Toggle */}
                {node.type === 'item' && (
                  <button
                    type="button"
                    onClick={() => handleToggleArchive(node)}
                    className="px-2 py-1 text-xs font-semibold text-slate-500 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer shrink-0"
                    title={node.isArchived ? 'Aktifkan kembali kategori ini' : 'Arsipkan kategori (sembunyikan dari input baru tanpa menghapus histori)'}
                  >
                    {node.isArchived ? 'Pulihkan' : 'Arsipkan'}
                  </button>
                )}

                {/* Rename Button */}
                {node.type !== 'type' && (
                  <button
                    type="button"
                    onClick={() => startRename(node)}
                    className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition cursor-pointer shrink-0"
                    title={linkedCount > 0 ? `Ubah nama kategori (${linkedCount} transaksi otomatis mengikuti ID kategori)` : 'Ubah Nama Kategori'}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                )}

                {/* Delete Button */}
                {node.type !== 'type' && (
                  <button
                    type="button"
                    onClick={() => handleDelete(node.id, node.name)}
                    className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition cursor-pointer shrink-0"
                    title={linkedCount > 0 ? `Aktif (${linkedCount} Tx): Hapus atau alihkan transaksi massal` : 'Hapus Kategori'}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>

          {hasChildren && hasVisibleChildren && (isExpanded || Boolean(queryLower) || statusFilter !== 'all') && (
            <div className="border-l border-slate-200/80 ml-2.5 sm:ml-4 pl-2 sm:pl-3 my-0.5 space-y-0.5">
              {renderedChildren}
            </div>
          )}
        </div>
      );
    });
  };

  return (
    <Suspense
      fallback={
        <div className="p-10 text-center text-xs font-semibold text-slate-500">
          Memuat panel master data...
        </div>
      }
    >
    <div className="w-full space-y-6 animate-fadeIn pb-12">
      {/* HEADER CARD */}
      <div className="bg-white p-5 sm:p-6 rounded-xl border border-slate-200 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4 w-full">
        <div className="flex items-start sm:items-center gap-3.5 flex-1 min-w-0">
          <div className="p-3 bg-blue-600 text-white rounded-xl shadow-xs shrink-0">
            <FolderTree className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">
                Master Data & Konfigurasi Keuangan
              </h2>
              <span className="px-2.5 py-0.5 text-xs font-black bg-blue-100 text-blue-700 rounded-md border border-blue-200 shrink-0">
                Teratur & Konsisten
              </span>
            </div>
            <p className="text-xs text-slate-500 font-medium mt-1 leading-relaxed">
              Atur hirarki kategori transaksi, Chart of Accounts (COA Standar), pembersihan massal, dan pohon relasi visual secara rapi & profesional.
            </p>
          </div>
        </div>

        {/* Action Buttons: Backup & Restore */}
        {onOpenBackupModal && (
          <div className="flex items-center gap-2.5 flex-wrap shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
            <button
              onClick={onOpenBackupModal}
              className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-black bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition cursor-pointer"
              title="Cadangkan Seluruh Data Aplikasi ke File JSON Terenkripsi"
            >
              <Shield className="h-4 w-4 text-amber-300" />
              <span>Backup & Restore Data</span>
            </button>
          </div>
        )}
      </div>

      {/* WORKFLOW-GROUPED NAVIGATION + QUICK SEARCH JUMP BAR */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 space-y-3 w-full">
        {/* Top Row: 3 Workflow Groups + Live Quick Search */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80 w-fit">
            <button
              type="button"
              onClick={() => {
                if (activeWorkflowGroup !== 'core') setActiveSubTab('hierarchy');
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeWorkflowGroup === 'core'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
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
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
              <span>Audit &amp; Optimasi</span>
              {masterAudit.totalOpenIssues > 0 && (
                <span className="font-mono tabular-nums text-xs font-bold text-amber-700">
                  ({masterAudit.totalOpenIssues})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (activeWorkflowGroup !== 'reference') {
                  setActiveSubTab('reference-catalog');
                }
              }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeWorkflowGroup === 'reference'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <BookOpen className="h-3.5 w-3.5 shrink-0" />
              <span>Referensi &amp; Lanjutan</span>
            </button>
          </div>

          {/* Live Quick Search & Command Jump */}
          <div className="relative flex-1 lg:max-w-sm">
            <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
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
              className="w-full pl-9 pr-8 py-2 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
            {quickJumpQuery && (
              <button
                type="button"
                onClick={() => setQuickJumpQuery('')}
                aria-label="Hapus pencarian cepat"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}

            {isQuickJumpOpen && quickJumpQuery.trim().length > 0 && (
              <div className="absolute right-0 left-0 top-full mt-1.5 z-40 rounded-xl border border-slate-200 bg-white shadow-lg overflow-hidden max-h-80 overflow-y-auto divide-y divide-slate-100">
                {quickJumpResults.tabs.length === 0 &&
                quickJumpResults.categories.length === 0 ? (
                  <div className="p-3.5 text-xs text-slate-500 text-center">
                    Tidak ada hasil untuk &ldquo;{quickJumpQuery}&rdquo;
                  </div>
                ) : (
                  <>
                    {quickJumpResults.tabs.length > 0 && (
                      <div className="p-2 space-y-0.5">
                        <div className="px-2 py-1 text-xs font-semibold text-slate-500">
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
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-100 flex items-center justify-between cursor-pointer"
                          >
                            <span>{tab.label}</span>
                            <ArrowRight className="h-3 w-3 text-slate-500" />
                          </button>
                        ))}
                      </div>
                    )}

                    {quickJumpResults.categories.length > 0 && (
                      <div className="p-2 space-y-0.5">
                        <div className="px-2 py-1 text-xs font-semibold text-slate-500">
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
                            className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-slate-700 hover:bg-slate-100 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="font-medium truncate">{cat.name}</span>
                            <span className="text-xs text-slate-500 shrink-0">
                              {cat.type === 'group' ? 'Grup' : 'Kategori'}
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
        <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-100">
          {activeWorkflowGroup === 'core' && (
            <button
              type="button"
              onClick={() => setActiveSubTab('hierarchy')}
              className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeSubTab === 'hierarchy'
                  ? 'bg-blue-600 text-white'
                  : 'text-slate-600 bg-slate-50 hover:bg-slate-100'
              }`}
            >
              <FolderTree className="h-3.5 w-3.5 shrink-0" />
              <span>Master Kategori</span>
            </button>
          )}

          {activeWorkflowGroup === 'audit' && (
            <>
              <button
                type="button"
                onClick={() => setActiveSubTab('audit-optimizer')}
                className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'audit-optimizer'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                <span>Audit &amp; Optimasi Master</span>
                <span className="font-mono tabular-nums text-xs opacity-90">
                  ({masterAudit.totalOpenIssues})
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubTab('logs')}
                className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'logs'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <History className="h-3.5 w-3.5 shrink-0" />
                <span>Log Master ({changeLogs.length})</span>
              </button>
            </>
          )}

          {activeWorkflowGroup === 'reference' && (
            <>
              <button
                type="button"
                onClick={() => setActiveSubTab('reference-catalog')}
                className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'reference-catalog'
                    ? 'bg-emerald-700 text-white'
                    : 'text-slate-600 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <BookOpen className="h-3.5 w-3.5 shrink-0" />
                <span>Katalog Referensi</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveSubTab('kpr-master')}
                className={`inline-flex items-center gap-1.5 py-2 px-3.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                  activeSubTab === 'kpr-master'
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 bg-slate-50 hover:bg-slate-100'
                }`}
              >
                <Home className="h-3.5 w-3.5 shrink-0" />
                <span>Master Data KPR</span>
              </button>
            </>
          )}

          {/* Contextual Audit Quick-Shortcut when viewing another group and issues exist */}
          {activeWorkflowGroup !== 'audit' && masterAudit.totalOpenIssues > 0 && (
            <button
              type="button"
              onClick={() => setActiveSubTab('audit-optimizer')}
              className="ml-auto inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 hover:bg-amber-100 transition cursor-pointer whitespace-nowrap"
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
          onNavigateToSubTab={(target) => {
            if (target === 'reference-catalog') {
              setActiveSubTab('reference-catalog');
            } else {
              setActiveSubTab('hierarchy');
            }
          }}
        />
      )}

      {/* SUB TAB 1: MASTER KATEGORI BERTINGKAT (UNIFIED SINGLE VIEW) */}
      {activeSubTab === 'hierarchy' && (
        <ErrorBoundary fallbackTitle="Anomali pada Hirarki Kategori">
          <div className="space-y-4 animate-fadeIn">
            {/* COLLAPSIBLE TRANSACTION DISTRIBUTION PANEL */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <button
                type="button"
                onClick={() => setIsDistributionExpanded((prev) => !prev)}
                aria-expanded={isDistributionExpanded}
                className="w-full flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 px-5 py-3.5 text-left hover:bg-slate-50/80 transition cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 rounded-lg bg-blue-50 text-blue-700 shrink-0">
                    <BarChart3 className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                      <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                        Distribusi Transaksi per Kategori
                      </h3>
                      <span className="text-xs text-slate-500" aria-hidden="true">·</span>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {categoryStats.length} kategori terpakai · {totalTransactionsCount.toLocaleString('id-ID')} transaksi
                      </span>
                    </div>
                  </div>
                </div>

                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 shrink-0 whitespace-nowrap self-end sm:self-auto">
                  <span>{isDistributionExpanded ? 'Lipat Grafik' : 'Lihat Grafik'}</span>
                  <ChevronDown
                    className={`h-4 w-4 transition-transform duration-200 ${
                      isDistributionExpanded ? 'rotate-180' : ''
                    }`}
                  />
                </div>
              </button>

              {isDistributionExpanded && (
                <div className="border-t border-slate-100 p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="text-xs text-slate-500">
                      Frekuensi dan total nominal per kategori untuk memvalidasi kategori paling aktif sebelum pengeditan atau penghapusan.
                    </p>

                    {/* Chart Metric Toggle */}
                    <div className="inline-flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80 shrink-0 self-start sm:self-auto">
                      <button
                        type="button"
                        onClick={() => setChartMetric('count')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                          chartMetric === 'count'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Jumlah Transaksi (Tx)
                      </button>
                      <button
                        type="button"
                        onClick={() => setChartMetric('amount')}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                          chartMetric === 'amount'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Total Nominal (Rp)
                      </button>
                    </div>
                  </div>

                  {categoryStats.length === 0 ? (
                    <div className="p-8 text-center bg-slate-50 rounded-xl border border-slate-200/80 space-y-1.5">
                      <Info className="h-6 w-6 text-slate-500 mx-auto" />
                      <p className="text-sm font-semibold text-slate-700">Belum ada transaksi tercatat.</p>
                      <p className="text-xs text-slate-500">
                        Tambahkan transaksi di Jurnal untuk melihat grafik distribusi aktivitas kategori di sini.
                      </p>
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
                      {/* Recharts Bar Chart */}
                      <div className="lg:col-span-7 h-64 w-full bg-slate-50/70 p-3 rounded-xl border border-slate-200/80">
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
                        <div className="flex items-center justify-between text-xs font-semibold text-slate-500 pb-1">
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
                              className="w-full text-left p-2.5 bg-slate-50/80 hover:bg-slate-100 border border-slate-200/70 rounded-xl transition cursor-pointer group space-y-1.5"
                              title="Klik untuk mencari kategori ini di pohon hirarki"
                            >
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="truncate font-semibold text-slate-800">
                                  <span className="font-mono tabular-nums text-slate-500 mr-1.5">
                                    #{idx + 1}
                                  </span>
                                  {stat.name}
                                </span>
                                <span className="font-mono tabular-nums font-semibold text-blue-700 shrink-0">
                                  {stat.count} Tx ({pct}%)
                                </span>
                              </div>

                              <div className="w-full bg-slate-200/80 h-1.5 rounded-full overflow-hidden">
                                <div
                                  className="bg-blue-600 h-full rounded-full"
                                  style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                                />
                              </div>

                              <div className="flex items-center justify-between text-xs text-slate-500">
                                <span className="font-mono tabular-nums">
                                  Rp {stat.totalAmount.toLocaleString('id-ID')}
                                </span>
                                <span className="text-slate-500 group-hover:text-blue-700 transition inline-flex items-center gap-0.5">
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
                <div className="bg-white rounded-xl border border-slate-200 overflow-hidden space-y-4 p-3.5 sm:p-5">
                  {/* Header Bar */}
                  <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3.5 border-b border-slate-100 pb-4">
                    <div className="min-w-0">
                      <h3 className="text-base font-bold text-slate-900 tracking-tight">
                        Pengelola Hirarki Kategori Keuangan (Categorization Tree)
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Kelola struktur kategori pemasukan, pengeluaran, aset, kewajiban, dan tautan kode COA dalam satu daftar terpadu.
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 flex-wrap w-full xl:w-auto shrink-0">
                      <button
                        type="button"
                        onClick={handleBulkAutoMatchCategoryIcons}
                        className="px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        title="Cocokkan otomatis nama kategori & akun tanpa ikon manual ke logo brand populer Indonesia (BCA, GoPay, PLN, Shopee, dll.)"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-blue-700 shrink-0" />
                        <span>Auto-Cocokkan Ikon</span>
                        {autoMatchCount > 0 && (
                          <span className="font-mono tabular-nums text-xs font-bold text-blue-700">
                            ({autoMatchCount})
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={expandAll}
                        className="px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Buka Semua
                      </button>
                      <button
                        type="button"
                        onClick={collapseAll}
                        className="px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Tutup Semua
                      </button>
                      <button
                        type="button"
                        onClick={onResetToDefault}
                        className="px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 rounded-lg transition cursor-pointer inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                        title="Kembalikan ke susunan awal bawaan"
                      >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span>Reset Default</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openAddCategoryModal('type-expense', 'group')}
                        className="inline-flex items-center gap-1.5 px-3 sm:px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-lg transition cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
                        <span>Tambah Kategori Baru</span>
                      </button>
                    </div>
                  </div>

                  {/* STATUS FILTER SEGMENTED CONTROL & SEARCH BAR */}
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
                    <div className="md:col-span-7 flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80 overflow-x-auto">
                      <button
                        type="button"
                        onClick={() => setStatusFilter('all')}
                        className={`flex-1 text-center py-1.5 px-2 sm:px-3 rounded-lg text-xs font-semibold tabular-nums transition cursor-pointer whitespace-nowrap ${
                          statusFilter === 'all'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Semua ({allCategoryNames.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('active')}
                        className={`flex-1 text-center py-1.5 px-2 sm:px-3 rounded-lg text-xs font-semibold tabular-nums transition cursor-pointer whitespace-nowrap ${
                          statusFilter === 'active'
                            ? 'bg-white text-emerald-700 shadow-xs'
                            : 'text-slate-600 hover:text-emerald-700'
                        }`}
                      >
                        Aktif ({activeCategoriesCount})
                      </button>
                      <button
                        type="button"
                        onClick={() => setStatusFilter('inactive')}
                        className={`flex-1 text-center py-1.5 px-2 sm:px-3 rounded-lg text-xs font-semibold tabular-nums transition cursor-pointer whitespace-nowrap ${
                          statusFilter === 'inactive'
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        Pasif / Arsip ({inactiveCategoriesCount})
                      </button>
                    </div>

                    {/* Search input */}
                    <div className="md:col-span-5 relative">
                      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-500 pointer-events-none" />
                      <input
                        type="text"
                        placeholder="Cari nama kategori atau kode COA..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg pl-10 pr-8 py-2 text-xs font-medium text-slate-900 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          onClick={() => setSearchQuery('')}
                          aria-label="Hapus pencarian kategori"
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Single Tree View Container */}
                  <div className="border border-slate-200 rounded-xl p-2 sm:p-3 bg-slate-50/50 max-h-[38rem] overflow-y-auto overflow-x-hidden space-y-1">
                    {hasAnyVisibleNode ? (
                      renderedTree
                    ) : (
                      <div className="py-10 px-4 text-center space-y-2.5">
                        <p className="text-sm font-semibold text-slate-700">
                          Tidak ada kategori yang cocok dengan filter saat ini.
                        </p>
                        <p className="text-xs text-slate-500">
                          Coba ubah kata kunci pencarian atau tampilkan kembali seluruh status kategori.
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchQuery('');
                            setStatusFilter('all');
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-200/80 text-slate-700 hover:bg-slate-300/80 transition cursor-pointer"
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

      {/* LOG RIWAYAT PERUBAHAN MASTER DATA */}
      {activeSubTab === 'logs' && (
        <ErrorBoundary fallbackTitle="Anomali pada Log Master Data">
          <div className="space-y-6 animate-fadeIn">
            <MasterChangeLogTable logs={changeLogs} />
          </div>
        </ErrorBoundary>
      )}

      {/* COLLAPSIBLE ADVANCED RESET (ZONA PEMULIHAN DANGER ZONE) */}
      <div className="mt-8 pt-6 border-t border-slate-200">
        <button
          type="button"
          onClick={() => setShowAdvancedDangerZone(!showAdvancedDangerZone)}
          className="flex items-center gap-2 text-left text-xs font-bold text-slate-600 hover:text-slate-800 transition cursor-pointer select-none"
        >
          <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${showAdvancedDangerZone ? 'rotate-180' : ''}`} />
          <span>Pengaturan Lanjutan &amp; Reset Master Data (Zona Pemulihan)</span>
        </button>

        {showAdvancedDangerZone && (
          <div className="mt-3 p-4 bg-rose-50/50 border border-rose-200 rounded-xl flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 animate-fadeIn">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-rose-700 font-extrabold text-xs">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Reset Master Data Kategori & COA Ke Standar Pabrik</span>
              </div>
              <p className="text-xs text-slate-600 font-medium">
                Mengembalikan seluruh hirarki kategori dan COA ke pengaturan standar awal sistem. Dilakukan hanya jika terjadi duplikasi parah.
              </p>
            </div>

            <button
              type="button"
              onClick={handleFactoryResetAll}
              className="px-4 py-2 text-xs font-extrabold text-rose-700 bg-rose-100 hover:bg-rose-200 rounded-lg transition cursor-pointer flex items-center gap-1.5 border border-rose-200 shrink-0"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Reset Master Default</span>
            </button>
          </div>
        )}
      </div>

      <MasterCategoryCoaModals
        isPersonalMode={isPersonalMode}
        coaList={coaList}
        flatCategories={flatCategories}
        allCategoryNames={allCategoryNames}
        suggestCoaForParent={suggestCoaForParent}
        showAddModal={showAddModal}
        setShowAddModal={setShowAddModal}
        selectedParentId={selectedParentId}
        setSelectedParentId={setSelectedParentId}
        newCategoryType={newCategoryType}
        setNewCategoryType={setNewCategoryType}
        newCategoryName={newCategoryName}
        setNewCategoryName={setNewCategoryName}
        newCategoryCoaCode={newCategoryCoaCode}
        setNewCategoryCoaCode={setNewCategoryCoaCode}
        newCategoryIconKey={newCategoryIconKey}
        setNewCategoryIconKey={setNewCategoryIconKey}
        newCategoryExplanation={newCategoryExplanation}
        setNewCategoryExplanation={setNewCategoryExplanation}
        handleAddSubmit={handleAddSubmit}
        editingCategoryCoaNode={editingCategoryCoaNode}
        setEditingCategoryCoaNode={setEditingCategoryCoaNode}
        editCatCoaCode={editCatCoaCode}
        setEditCatCoaCode={setEditCatCoaCode}
        editCatIconKey={editCatIconKey}
        setEditCatIconKey={setEditCatIconKey}
        editCatExplanation={editCatExplanation}
        setEditCatExplanation={setEditCatExplanation}
        handleSaveCategoryCoaLink={handleSaveCategoryCoaLink}
        showAddCoaModal={showAddCoaModal}
        setShowAddCoaModal={setShowAddCoaModal}
        newCoaCode={newCoaCode}
        setNewCoaCode={setNewCoaCode}
        newCoaName={newCoaName}
        setNewCoaName={setNewCoaName}
        newCoaCategory={newCoaCategory}
        setNewCoaCategory={setNewCoaCategory}
        newCoaBalance={newCoaBalance}
        setNewCoaBalance={setNewCoaBalance}
        newCoaIconKey={newCoaIconKey}
        setNewCoaIconKey={setNewCoaIconKey}
        newCoaDesc={newCoaDesc}
        setNewCoaDesc={setNewCoaDesc}
        handleAddCoaSubmit={handleAddCoaSubmit}
        editingCoa={editingCoa}
        setEditingCoa={setEditingCoa}
        editCoaCode={editCoaCode}
        setEditCoaCode={setEditCoaCode}
        editCoaName={editCoaName}
        setEditCoaName={setEditCoaName}
        editCoaCategory={editCoaCategory}
        setEditCoaCategory={setEditCoaCategory}
        editCoaBalance={editCoaBalance}
        setEditCoaBalance={setEditCoaBalance}
        editCoaIconKey={editCoaIconKey}
        setEditCoaIconKey={setEditCoaIconKey}
        editCoaDesc={editCoaDesc}
        setEditCoaDesc={setEditCoaDesc}
        handleEditCoaSubmit={handleEditCoaSubmit}
        bulkMoveModalState={bulkMoveModalState}
        setBulkMoveModalState={setBulkMoveModalState}
        executeBulkMoveAndAction={executeBulkMoveAndAction}
        syncReportModal={syncReportModal}
        setSyncReportModal={setSyncReportModal}
      />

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

      {/* IN-APP CONFIRMATION MODAL */}
      {confirmModal?.isOpen && (
        <div className="fixed inset-0 z-[999] bg-slate-900/60 flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-xl max-w-sm w-full p-5 shadow-lg border border-slate-200 space-y-4">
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
    </Suspense>
  );
};
