import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  flattenCategoryHierarchy,
  inferSystemRoleForCategory,
  mergeMissingDefaultCategories,
  normalizeCanonicalCategoryName,
  resolveCategoryReference,
} from '../categoryHierarchy';
import {
  AccountCOA,
  mergeMissingDefaultCoas,
} from '../coaUtils';
import { Account, Transaction, TransactionType } from '../types';
import { MasterReferenceCatalog } from './masterReferenceCatalog';

export type MasterAuditDomain =
  | 'category'
  | 'coa'
  | 'account'
  | 'transaction'
  | 'catalog';

export type MasterAuditSeverity = 'critical' | 'warning' | 'optimization';

export type MasterAuditFixId =
  | 'missing-default-coas'
  | 'missing-default-categories'
  | 'invalid-category-coa-links'
  | 'duplicate-category-names'
  | 'accounts-missing-explicit-coa'
  | 'orphan-transaction-categories'
  | 'duplicate-reference-catalog';

export interface MasterAuditFinding {
  id: MasterAuditFixId;
  domain: MasterAuditDomain;
  severity: MasterAuditSeverity;
  title: string;
  description: string;
  impactNote: string;
  affectedCount: number;
  affectedLabels: string[];
  fixActionLabel: string;
  canAutoFix: boolean;
  targetSubTab:
    | 'hierarchy'
    | 'coa'
    | 'tree-view'
    | 'reference-catalog'
    | 'setup-reference';
}

export interface MasterDataAuditSummary {
  totalOpenIssues: number;
  criticalCount: number;
  warningCount: number;
  optimizationCount: number;
  categoryCoaCoveragePct: number;
  accountCoaCoveragePct: number;
  transactionCategoryCoveragePct: number;
  totalCategoryItems: number;
  totalCoaEntries: number;
  totalAccounts: number;
  totalTransactions: number;
  orphanTransactionCount: number;
  findings: MasterAuditFinding[];
}

function normalizeText(value: string | undefined | null): string {
  return String(value || '')
    .trim()
    .toLowerCase();
}

function cleanCategoryName(raw: string): string {
  return String(raw || '')
    .replace(/\s*\[\d{4}\]\s*$/, '')
    .trim();
}

function inferParentForOrphanCategory(
  categoryName: string,
  txType: TransactionType
): {
  parentId: string;
  transactionType: NonNullable<CategoryNode['transactionType']>;
} {
  if (txType === 'saving') {
    return { parentId: 'grp-dana-darurat', transactionType: 'saving' };
  }
  if (txType === 'investment') {
    return { parentId: 'grp-investasi-aset', transactionType: 'investment' };
  }
  if (txType === 'income') {
    return { parentId: 'subgrp-pendapatan-lainnya', transactionType: 'income' };
  }

  const lower = categoryName.toLowerCase();
  if (lower.includes('kpr')) {
    return { parentId: 'grp-kpr-properti', transactionType: 'expense' };
  }
  if (lower.includes('makan') || lower.includes('kopi') || lower.includes('minum')) {
    return { parentId: 'grp-kebutuhan-pribadi', transactionType: 'expense' };
  }
  if (lower.includes('transport') || lower.includes('bensin') || lower.includes('ojol') || lower.includes('tol')) {
    return { parentId: 'grp-transportasi', transactionType: 'expense' };
  }
  if (lower.includes('listrik') || lower.includes('air') || lower.includes('internet') || lower.includes('rumah')) {
    return { parentId: 'grp-kebutuhan-rumah-tangga', transactionType: 'expense' };
  }
  if (lower.includes('dokter') || lower.includes('obat') || lower.includes('kesehatan') || lower.includes('apotek')) {
    return { parentId: 'grp-kesehatan', transactionType: 'expense' };
  }
  return { parentId: 'grp-pengeluaran-lainnya', transactionType: 'expense' };
}

function findFallbackRootId(
  txType: NonNullable<CategoryNode['transactionType']>
): string {
  switch (txType) {
    case 'income':
      return 'type-income';
    case 'expense':
      return 'type-expense';
    case 'liability':
      return 'type-liability';
    case 'equity':
      return 'type-equity';
    default:
      return 'type-asset';
  }
}

function insertNodeUnderParent(
  nodes: CategoryNode[],
  parentId: string,
  newNode: CategoryNode
): { updated: CategoryNode[]; inserted: boolean } {
  let inserted = false;
  const updated = nodes.map((node) => {
    if (node.id === parentId) {
      inserted = true;
      return {
        ...node,
        children: [...(node.children || []), newNode],
      };
    }
    if (node.children && node.children.length > 0) {
      const childRes = insertNodeUnderParent(node.children, parentId, newNode);
      if (childRes.inserted) {
        inserted = true;
        return { ...node, children: childRes.updated };
      }
    }
    return node;
  });
  return { updated, inserted };
}

function countCatalogDuplicates(catalog: MasterReferenceCatalog): {
  duplicateCount: number;
  labels: string[];
} {
  const stringLists: Array<{ label: string; items: string[] }> = [
    { label: 'Kategori Utang', items: catalog.debtCategories || [] },
    { label: 'Kategori Investasi', items: catalog.investmentCategories || [] },
    { label: 'Jenis Dokumen', items: catalog.documentTypes || [] },
    { label: 'Seksi Audit', items: catalog.auditSections || [] },
    { label: 'Objek PPh/TDS', items: catalog.tdsPaymentNatures || [] },
    { label: 'Mode Day Book', items: catalog.dayBookModes || [] },
    { label: 'Tipe Pihak', items: catalog.partyTypes || [] },
    { label: 'Dokumen Kas Kecil', items: catalog.pettyCashSupportingDocs || [] },
  ];

  let duplicateCount = 0;
  const labels: string[] = [];

  for (const list of stringLists) {
    const seen = new Set<string>();
    for (const raw of list.items) {
      const clean = String(raw || '').trim();
      const norm = clean.toLowerCase();
      if (!clean) {
        duplicateCount += 1;
        labels.push(`${list.label} (kosong)`);
      } else if (seen.has(norm)) {
        duplicateCount += 1;
        labels.push(`${clean} (${list.label})`);
      } else {
        seen.add(norm);
      }
    }
  }

  const seenFixed = new Set<string>();
  for (const item of catalog.fixedAssetCategories || []) {
    const clean = String(item?.name || '').trim();
    const norm = clean.toLowerCase();
    if (!clean || seenFixed.has(norm)) {
      duplicateCount += 1;
      labels.push(`${clean || 'Kosong'} (Aset Tetap)`);
    } else {
      seenFixed.add(norm);
    }
  }

  const seenGoals = new Set<string>();
  for (const item of catalog.savingsGoalCategories || []) {
    const norm = normalizeText(item?.label || item?.value);
    if (!norm || seenGoals.has(norm)) {
      duplicateCount += 1;
      labels.push(`${item?.label || 'Kosong'} (Target Tabungan)`);
    } else {
      seenGoals.add(norm);
    }
  }

  return { duplicateCount, labels };
}

/**
 * Pure deterministic audit engine inspecting Master Categories, Transactions (orphan categories),
 * and Master Reference Catalog (100% Category Single Source of Truth — zero COA warnings/penalties).
 */
export function runMasterDataAudit(params: {
  categories: CategoryNode[];
  /** @deprecated Legacy optional parameter retained for backward compatibility; ignored in Category-only mode */
  coaList?: AccountCOA[];
  accounts: Account[];
  transactions: Transaction[];
  referenceCatalog: MasterReferenceCatalog;
}): MasterDataAuditSummary {
  const {
    categories = [],
    coaList = [],
    accounts = [],
    transactions = [],
    referenceCatalog,
  } = params;

  const findings: MasterAuditFinding[] = [];
  const flatCategories = flattenCategoryHierarchy(categories);
  const leafItems = flatCategories.filter((n) => n.type === 'item');

  // 1. Duplicate leaf category names (case-insensitive, excluding archived duplicates)
  const seenLeafNames = new Set<string>();
  const duplicateLeafLabels: string[] = [];
  for (const item of leafItems) {
    if (item.isArchived) continue;
    const norm = normalizeText(item.name);
    if (!norm) continue;
    if (seenLeafNames.has(norm)) {
      duplicateLeafLabels.push(item.name);
    } else {
      seenLeafNames.add(norm);
    }
  }
  if (duplicateLeafLabels.length > 0) {
    findings.push({
      id: 'duplicate-category-names',
      domain: 'category',
      severity: 'warning',
      title: `${duplicateLeafLabels.length} Duplikat Nama Kategori Terdeteksi`,
      description:
        'Ada nama kategori identik (beda huruf besar/kecil atau terulang) yang dapat membingungkan saat input transaksi.',
      impactNote:
        'Menghapus duplikat identik membuat dropdown transaksi lebih ringkas tanpa menghapus histori transaksi.',
      affectedCount: duplicateLeafLabels.length,
      affectedLabels: duplicateLeafLabels,
      fixActionLabel: `Bersihkan ${duplicateLeafLabels.length} Duplikat`,
      canAutoFix: true,
      targetSubTab: 'hierarchy',
    });
  }

  // 2. Missing core default categories
  const existingCatNameSet = new Set<string>();
  flatCategories.forEach((n) => {
    const norm = normalizeText(n.name);
    if (norm) {
      existingCatNameSet.add(norm);
      existingCatNameSet.add(normalizeText(normalizeCanonicalCategoryName(n.name)));
    }
    (n.aliases || []).forEach((alias) => {
      const aNorm = normalizeText(alias);
      if (aNorm) existingCatNameSet.add(aNorm);
    });
  });
  const defaultLeaves = flattenCategoryHierarchy(
    DEFAULT_CATEGORY_HIERARCHY
  ).filter((n) => n.type === 'item');
  const missingDefaultCats = defaultLeaves.filter(
    (def) => !existingCatNameSet.has(normalizeText(def.name))
  );
  if (missingDefaultCats.length > 0) {
    findings.push({
      id: 'missing-default-categories',
      domain: 'category',
      severity: 'optimization',
      title: `${missingDefaultCats.length} Kategori Bawaan Aplikasi Belum Aktif`,
      description:
        'Beberapa kategori bawaan standar (seperti pos KPR, investasi, atau operasional umum) belum ada di hierarki Anda.',
      impactNote:
        'Penambahan bersifat aditif—hanya menambah kategori yang belum ada tanpa mengubah struktur Anda.',
      affectedCount: missingDefaultCats.length,
      affectedLabels: missingDefaultCats.map((c) => c.name),
      fixActionLabel: `Tambahkan ${missingDefaultCats.length} Kategori Bawaan`,
      canAutoFix: true,
      targetSubTab: 'hierarchy',
    });
  }

  // 3. Orphan transaction categories (transactions whose categoryId & name cannot resolve in Master Categories)
  const orphanCategoryMap = new Map<
    string,
    { displayName: string; count: number; sampleType: TransactionType }
  >();
  let categorizedTxTotal = 0;
  let orphanTransactionCount = 0;

  for (const tx of transactions) {
    const rawCat = cleanCategoryName(tx.category);
    if (!rawCat && !tx.categoryId) continue;
    categorizedTxTotal += 1;
    const resolved = resolveCategoryReference(
      { categoryId: tx.categoryId, category: rawCat, type: tx.type },
      categories
    );
    const norm = normalizeText(rawCat);
    const canonicalNorm = normalizeText(normalizeCanonicalCategoryName(rawCat));
    if (
      !resolved.isMatched &&
      !existingCatNameSet.has(norm) &&
      !existingCatNameSet.has(canonicalNorm)
    ) {
      orphanTransactionCount += 1;
      const existing = orphanCategoryMap.get(norm);
      if (existing) {
        existing.count += 1;
      } else {
        orphanCategoryMap.set(norm, {
          displayName: rawCat,
          count: 1,
          sampleType: tx.type,
        });
      }
    }
  }

  if (orphanCategoryMap.size > 0) {
    const orphanEntries = Array.from(orphanCategoryMap.values()).sort(
      (a, b) => b.count - a.count
    );
    findings.push({
      id: 'orphan-transaction-categories',
      domain: 'transaction',
      severity: 'critical',
      title: `${orphanCategoryMap.size} Kategori Transaksi Orphan (${orphanTransactionCount} Transaksi)`,
      description:
        'Ada transaksi historis yang menggunakan nama kategori yang belum terdaftar di Master Kategori.',
      impactNote:
        'Mendaftarkan kategori orphan secara otomatis membuat seluruh histori transaksi terdeteksi rapi di dropdown, anggaran, dan laporan.',
      affectedCount: orphanCategoryMap.size,
      affectedLabels: orphanEntries.map(
        (e) => `${e.displayName} (${e.count} tx)`
      ),
      fixActionLabel: `Daftarkan ${orphanCategoryMap.size} Kategori Orphan`,
      canAutoFix: true,
      targetSubTab: 'hierarchy',
    });
  }

  // 4. Duplicate or blank entries in Master Reference Catalog
  const catalogDup = countCatalogDuplicates(referenceCatalog);
  if (catalogDup.duplicateCount > 0) {
    findings.push({
      id: 'duplicate-reference-catalog',
      domain: 'catalog',
      severity: 'optimization',
      title: `${catalogDup.duplicateCount} Duplikat / Baris Kosong di Katalog Referensi`,
      description:
        'Katalog pilihan dropdown (utang, investasi, aset tetap, atau dokumen audit) memiliki entri ganda atau kosong.',
      impactNote:
        'Membersihkan duplikat menjaga daftar pilihan dropdown di seluruh formulir aplikasi tetap bersih.',
      affectedCount: catalogDup.duplicateCount,
      affectedLabels: catalogDup.labels,
      fixActionLabel: `Rapikan ${catalogDup.duplicateCount} Entri Katalog`,
      canAutoFix: true,
      targetSubTab: 'reference-catalog',
    });
  }

  // Coverage percentages (Category-only model: COA links no longer required)
  const categoryCoaCoveragePct =
    leafItems.length > 0
      ? Math.max(0, Math.round(((leafItems.length - duplicateLeafLabels.length) / leafItems.length) * 100))
      : 100;
  const accountCoaCoveragePct = 100;

  const recognizedTxCount = categorizedTxTotal - orphanTransactionCount;
  const transactionCategoryCoveragePct =
    categorizedTxTotal > 0
      ? Math.round((recognizedTxCount / categorizedTxTotal) * 100)
      : 100;

  // Order findings by severity (critical -> warning -> optimization)
  const severityRank: Record<MasterAuditSeverity, number> = {
    critical: 0,
    warning: 1,
    optimization: 2,
  };
  findings.sort((a, b) => severityRank[a.severity] - severityRank[b.severity]);

  return {
    totalOpenIssues: findings.length,
    criticalCount: findings.filter((f) => f.severity === 'critical').length,
    warningCount: findings.filter((f) => f.severity === 'warning').length,
    optimizationCount: findings.filter((f) => f.severity === 'optimization')
      .length,
    categoryCoaCoveragePct,
    accountCoaCoveragePct,
    transactionCategoryCoveragePct,
    totalCategoryItems: leafItems.length,
    totalCoaEntries: coaList.length,
    totalAccounts: accounts.length,
    totalTransactions: transactions.length,
    orphanTransactionCount,
    findings,
  };
}

/**
 * @deprecated No-op retained for backward compatibility now that COA links are retired.
 */
export function fixInvalidCategoryCoaLinks(
  categories: CategoryNode[],
  _coaList?: AccountCOA[]
): { nextCategories: CategoryNode[]; fixedCount: number } {
  return { nextCategories: categories, fixedCount: 0 };
}

/**
 * Safe Fix 2: Removes ONLY duplicate leaf category items (case-insensitive), keeping the first occurrence intact.
 */
export function deduplicateCategoryTree(
  categories: CategoryNode[]
): { nextCategories: CategoryNode[]; removedCount: number } {
  const seenLeaves = new Set<string>();
  let removedCount = 0;

  const walk = (nodes: CategoryNode[]): CategoryNode[] => {
    const out: CategoryNode[] = [];
    for (const node of nodes) {
      if (node.type === 'item' && (!node.children || node.children.length === 0)) {
        const norm = normalizeText(node.name);
        if (norm && seenLeaves.has(norm)) {
          removedCount += 1;
          continue;
        }
        if (norm) seenLeaves.add(norm);
        out.push(node);
      } else {
        out.push({
          ...node,
          ...(node.children ? { children: walk(node.children) } : {}),
        });
      }
    }
    return out;
  };

  const nextCategories = walk(categories);
  return {
    nextCategories: removedCount > 0 ? nextCategories : categories,
    removedCount,
  };
}

/**
 * @deprecated No-op retained for backward compatibility now that account COA codes are retired.
 */
export function syncAccountsExplicitCoaCodes(
  accounts: Account[],
  _coaList?: AccountCOA[]
): { nextAccounts: Account[]; syncedCount: number } {
  return { nextAccounts: accounts, syncedCount: 0 };
}

/**
 * Safe Fix 4: Registers unregistered (orphan) transaction categories as additive leaf nodes in Master Categories.
 */
export function registerOrphanTransactionCategories(
  categories: CategoryNode[],
  transactions: Transaction[],
  _coaList?: AccountCOA[]
): { nextCategories: CategoryNode[]; addedNames: string[] } {
  const flat = flattenCategoryHierarchy(categories);
  const existingNames = new Set(flat.map((n) => normalizeText(n.name)));

  const orphanCandidates = new Map<
    string,
    { name: string; txType: TransactionType }
  >();
  for (const tx of transactions) {
    const clean = cleanCategoryName(tx.category);
    const norm = normalizeText(clean);
    if (!clean || existingNames.has(norm) || orphanCandidates.has(norm)) {
      continue;
    }
    if (
      resolveCategoryReference(
        { categoryId: tx.categoryId, category: clean, type: tx.type },
        categories
      ).isMatched
    ) {
      continue;
    }
    orphanCandidates.set(norm, { name: clean, txType: tx.type });
  }

  if (orphanCandidates.size === 0) {
    return { nextCategories: categories, addedNames: [] };
  }

  let workingTree: CategoryNode[] = JSON.parse(JSON.stringify(categories));
  const addedNames: string[] = [];

  for (const cand of orphanCandidates.values()) {
    const placement = inferParentForOrphanCategory(cand.name, cand.txType);
    const systemRole = inferSystemRoleForCategory(cand.name, placement.transactionType);
    const slug = cand.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 24);

    const newNode: CategoryNode = {
      id: `cat-opt-${slug || 'item'}-${Math.random().toString(36).substring(2, 6)}`,
      name: cand.name,
      type: 'item',
      transactionType: placement.transactionType,
      ...(systemRole ? { systemRole } : {}),
      parentId: placement.parentId,
    };

    let attempt = insertNodeUnderParent(workingTree, placement.parentId, newNode);
    if (!attempt.inserted) {
      const rootId = findFallbackRootId(placement.transactionType);
      newNode.parentId = rootId;
      attempt = insertNodeUnderParent(workingTree, rootId, newNode);
    }

    if (attempt.inserted) {
      workingTree = attempt.updated;
      addedNames.push(cand.name);
    }
  }

  return {
    nextCategories: addedNames.length > 0 ? workingTree : categories,
    addedNames,
  };
}

/**
 * Safe Fix 5: Deduplicates & trims string/object lists in MasterReferenceCatalog non-destructively.
 */
export function optimizeReferenceCatalog(
  catalog: MasterReferenceCatalog
): { nextCatalog: MasterReferenceCatalog; removedCount: number } {
  let removedCount = 0;

  const dedupeStrings = (arr: string[] = []): string[] => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const raw of arr) {
      const clean = String(raw || '').trim();
      const norm = clean.toLowerCase();
      if (!clean || seen.has(norm)) {
        removedCount += 1;
        continue;
      }
      seen.add(norm);
      out.push(clean);
    }
    return out;
  };

  const seenFixed = new Set<string>();
  const nextFixed = (catalog.fixedAssetCategories || []).filter((item) => {
    const clean = String(item?.name || '').trim();
    const norm = clean.toLowerCase();
    if (!clean || seenFixed.has(norm)) {
      removedCount += 1;
      return false;
    }
    seenFixed.add(norm);
    return true;
  });

  const seenGoals = new Set<string>();
  const nextGoals = (catalog.savingsGoalCategories || []).filter((item) => {
    const norm = normalizeText(item?.label || item?.value);
    if (!norm || seenGoals.has(norm)) {
      removedCount += 1;
      return false;
    }
    seenGoals.add(norm);
    return true;
  });

  const nextDebtCategories = dedupeStrings(catalog.debtCategories);
  const nextInvestmentCategories = dedupeStrings(catalog.investmentCategories);
  const nextDocumentTypes = catalog.documentTypes
    ? dedupeStrings(catalog.documentTypes)
    : undefined;
  const nextAuditSections = catalog.auditSections
    ? dedupeStrings(catalog.auditSections)
    : undefined;
  const nextTdsPaymentNatures = catalog.tdsPaymentNatures
    ? dedupeStrings(catalog.tdsPaymentNatures)
    : undefined;
  const nextDayBookModes = catalog.dayBookModes
    ? dedupeStrings(catalog.dayBookModes)
    : undefined;
  const nextPartyTypes = catalog.partyTypes
    ? dedupeStrings(catalog.partyTypes)
    : undefined;
  const nextPettyCashDocs = catalog.pettyCashSupportingDocs
    ? dedupeStrings(catalog.pettyCashSupportingDocs)
    : undefined;

  if (removedCount === 0) {
    return { nextCatalog: catalog, removedCount: 0 };
  }

  return {
    nextCatalog: {
      ...catalog,
      debtCategories: nextDebtCategories,
      investmentCategories: nextInvestmentCategories,
      ...(nextDocumentTypes ? { documentTypes: nextDocumentTypes } : {}),
      ...(nextAuditSections ? { auditSections: nextAuditSections } : {}),
      ...(nextTdsPaymentNatures ? { tdsPaymentNatures: nextTdsPaymentNatures } : {}),
      ...(nextDayBookModes ? { dayBookModes: nextDayBookModes } : {}),
      ...(nextPartyTypes ? { partyTypes: nextPartyTypes } : {}),
      ...(nextPettyCashDocs ? { pettyCashSupportingDocs: nextPettyCashDocs } : {}),
      fixedAssetCategories: nextFixed,
      savingsGoalCategories: nextGoals,
    },
    removedCount,
  };
}

/**
 * Convenience re-exports for unified audit fix dispatch.
 */
export { mergeMissingDefaultCategories, mergeMissingDefaultCoas };
