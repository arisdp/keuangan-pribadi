import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  flattenCategoryHierarchy,
  mergeMissingDefaultCategories,
  normalizeCanonicalCategoryName,
  resolveCategoryCoaInfo,
} from '../categoryHierarchy';
import {
  AccountCOA,
  DEFAULT_COA_LIST,
  getAccountCoaMapping,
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
  txType: TransactionType,
  coaCode: string
): {
  parentId: string;
  transactionType: NonNullable<CategoryNode['transactionType']>;
} {
  const firstDigit = coaCode[0];
  if (firstDigit === '1') {
    if (coaCode === '1400') {
      return { parentId: 'grp-dana-darurat', transactionType: 'saving' };
    }
    if (coaCode.startsWith('15')) {
      return { parentId: 'grp-investasi-aset', transactionType: 'investment' };
    }
    if (coaCode.startsWith('16')) {
      return { parentId: 'grp-aset-tetap', transactionType: 'asset' };
    }
    return { parentId: 'grp-kas-bank', transactionType: 'asset' };
  }
  if (firstDigit === '2') {
    if (coaCode === '2100' || coaCode === '2200') {
      return { parentId: 'grp-kewajiban-lancar', transactionType: 'liability' };
    }
    return {
      parentId: 'grp-kewajiban-jangka-panjang',
      transactionType: 'liability',
    };
  }
  if (firstDigit === '3') {
    return { parentId: 'type-equity', transactionType: 'equity' };
  }
  if (firstDigit === '4' || txType === 'income') {
    if (coaCode === '4100') {
      return { parentId: 'grp-pendapatan-tetap', transactionType: 'income' };
    }
    if (coaCode.startsWith('43')) {
      return { parentId: 'subgrp-pendapatan-bank', transactionType: 'income' };
    }
    return { parentId: 'subgrp-pendapatan-lainnya', transactionType: 'income' };
  }

  // Expense grouping
  const lower = categoryName.toLowerCase();
  if (coaCode === '5100' || coaCode === '5250' || coaCode === '5500') {
    return { parentId: 'grp-kebutuhan-pribadi', transactionType: 'expense' };
  }
  if (coaCode === '5200') {
    return { parentId: 'grp-belanja-online', transactionType: 'expense' };
  }
  if (coaCode === '5300' || coaCode === '5350') {
    return {
      parentId: 'grp-kebutuhan-rumah-tangga',
      transactionType: 'expense',
    };
  }
  if (coaCode === '5400') {
    return { parentId: 'grp-transportasi', transactionType: 'expense' };
  }
  if (coaCode === '5600' || coaCode === '5650') {
    return { parentId: 'grp-kesehatan', transactionType: 'expense' };
  }
  if (coaCode === '5700' || coaCode === '5750') {
    return { parentId: 'grp-sosial', transactionType: 'expense' };
  }
  if (coaCode === '5910') {
    return { parentId: 'grp-bank-finansial', transactionType: 'expense' };
  }
  if (lower.includes('kpr')) {
    return { parentId: 'grp-kpr-properti', transactionType: 'expense' };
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
 * Pure deterministic audit engine inspecting Categories, COA, Accounts,
 * Transactions (orphan categories), and Master Reference Catalog.
 */
export function runMasterDataAudit(params: {
  categories: CategoryNode[];
  coaList: AccountCOA[];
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
  const coaCodeSet = new Set(coaList.map((c) => c.code.trim()));
  const flatCategories = flattenCategoryHierarchy(categories);
  const nonTypeCategories = flatCategories.filter((n) => n.type !== 'type');
  const leafItems = flatCategories.filter((n) => n.type === 'item');

  // 1. Missing core default COA codes
  const missingDefaultCoas = DEFAULT_COA_LIST.filter(
    (def) => !coaCodeSet.has(def.code)
  );
  if (missingDefaultCoas.length > 0) {
    findings.push({
      id: 'missing-default-coas',
      domain: 'coa',
      severity: 'warning',
      title: `${missingDefaultCoas.length} Kode COA Standar Belum Terdaftar`,
      description:
        'Beberapa kode COA standar inti aplikasi tidak ditemukan pada daftar COA aktif.',
      impactNote:
        'Melengkapi kode standar memastikan laporan Neraca dan Laba-Rugi tetap konsisten untuk seluruh modul.',
      affectedCount: missingDefaultCoas.length,
      affectedLabels: missingDefaultCoas.map((c) => `${c.code} · ${c.name}`),
      fixActionLabel: `Lengkapi ${missingDefaultCoas.length} COA Standar`,
      canAutoFix: true,
      targetSubTab: 'coa',
    });
  }

  // 2. Invalid or missing COA links on category nodes
  const invalidCoaNodes = nonTypeCategories.filter((node) => {
    const code = String(node.coaCode || '').trim();
    return !code || !coaCodeSet.has(code);
  });
  if (invalidCoaNodes.length > 0) {
    findings.push({
      id: 'invalid-category-coa-links',
      domain: 'category',
      severity: 'critical',
      title: `${invalidCoaNodes.length} Kategori Belum Memiliki Tautan COA Valid`,
      description:
        'Terdapat node kategori yang belum tertaut ke kode COA atau merujuk kode COA yang tidak tersedia.',
      impactNote:
        'Tautan COA yang valid menjaga posting otomatis ke Neraca dan Laporan Laba-Rugi tetap akurat.',
      affectedCount: invalidCoaNodes.length,
      affectedLabels: invalidCoaNodes.map(
        (n) => `${n.name}${n.coaCode ? ` (${n.coaCode})` : ' (kosong)'}`
      ),
      fixActionLabel: `Tautkan Otomatis ${invalidCoaNodes.length} Kategori`,
      canAutoFix: true,
      targetSubTab: 'hierarchy',
    });
  }

  // 3. Duplicate leaf category names (case-insensitive)
  const seenLeafNames = new Set<string>();
  const duplicateLeafLabels: string[] = [];
  for (const item of leafItems) {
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

  // 4. Missing core default categories
  const existingCatNameSet = new Set<string>();
  flatCategories.forEach((n) => {
    const norm = normalizeText(n.name);
    if (norm) {
      existingCatNameSet.add(norm);
      existingCatNameSet.add(normalizeText(normalizeCanonicalCategoryName(n.name)));
    }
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

  // 5. Accounts missing explicit valid COA code
  const unmappedAccounts = accounts.filter((acc) => {
    const explicit = String(acc.coaCode || '').trim();
    return !explicit || !coaCodeSet.has(explicit);
  });
  if (unmappedAccounts.length > 0) {
    findings.push({
      id: 'accounts-missing-explicit-coa',
      domain: 'account',
      severity: 'warning',
      title: `${unmappedAccounts.length} Akun Belum Memiliki Kode COA Eksplisit`,
      description:
        'Akun masih bergantung pada tebakan tipe default atau merujuk kode COA yang tidak aktif.',
      impactNote:
        'Menyinkronkan kode COA eksplisit mempercepat rekonsiliasi saldo akun di Pohon Relasi & Neraca.',
      affectedCount: unmappedAccounts.length,
      affectedLabels: unmappedAccounts.map((a) => `${a.name} (${a.type})`),
      fixActionLabel: `Sinkronkan COA ${unmappedAccounts.length} Akun`,
      canAutoFix: true,
      targetSubTab: 'coa',
    });
  }

  // 6. Orphan transaction categories (transactions referencing categories not registered in Master Categories)
  const orphanCategoryMap = new Map<
    string,
    { displayName: string; count: number; sampleType: TransactionType }
  >();
  let categorizedTxTotal = 0;
  let orphanTransactionCount = 0;

  for (const tx of transactions) {
    const rawCat = cleanCategoryName(tx.category);
    if (!rawCat) continue;
    categorizedTxTotal += 1;
    const norm = normalizeText(rawCat);
    const canonicalNorm = normalizeText(normalizeCanonicalCategoryName(rawCat));
    if (!existingCatNameSet.has(norm) && !existingCatNameSet.has(canonicalNorm)) {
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

  // 7. Duplicate or blank entries in Master Reference Catalog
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

  // Compute deterministic coverage percentages (no fabricated scores)
  const validCatCount = nonTypeCategories.length - invalidCoaNodes.length;
  const categoryCoaCoveragePct =
    nonTypeCategories.length > 0
      ? Math.round((validCatCount / nonTypeCategories.length) * 100)
      : 100;

  const validAccountCount = accounts.length - unmappedAccounts.length;
  const accountCoaCoveragePct =
    accounts.length > 0
      ? Math.round((validAccountCount / accounts.length) * 100)
      : 100;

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
 * Safe Fix 1: Repairs ONLY categories with missing or nonexistent COA links without altering valid ones.
 */
export function fixInvalidCategoryCoaLinks(
  categories: CategoryNode[],
  coaList: AccountCOA[]
): { nextCategories: CategoryNode[]; fixedCount: number } {
  const validCoaCodes = new Set(coaList.map((c) => c.code.trim()));
  let fixedCount = 0;

  const walk = (nodes: CategoryNode[]): CategoryNode[] =>
    nodes.map((node) => {
      const nextChildren = node.children ? walk(node.children) : undefined;
      if (node.type === 'type') {
        return nextChildren ? { ...node, children: nextChildren } : node;
      }
      const currentCode = String(node.coaCode || '').trim();
      if (!currentCode || !validCoaCodes.has(currentCode)) {
        const kindHint: 'income' | 'expense' =
          node.transactionType === 'income' ? 'income' : 'expense';
        const resolved = resolveCategoryCoaInfo(
          node.name,
          DEFAULT_CATEGORY_HIERARCHY,
          coaList,
          undefined,
          kindHint
        );
        const safeCode = validCoaCodes.has(resolved.coaCode)
          ? resolved.coaCode
          : coaList[0]?.code || '5900';
        fixedCount += 1;
        return {
          ...node,
          coaCode: safeCode,
          reportExplanation:
            node.reportExplanation || resolved.reportExplanation,
          ...(nextChildren ? { children: nextChildren } : {}),
        };
      }
      return nextChildren ? { ...node, children: nextChildren } : node;
    });

  const nextCategories = walk(categories);
  return {
    nextCategories: fixedCount > 0 ? nextCategories : categories,
    fixedCount,
  };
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
 * Safe Fix 3: Assigns explicit valid COA codes to accounts lacking one using getAccountCoaMapping.
 */
export function syncAccountsExplicitCoaCodes(
  accounts: Account[],
  coaList: AccountCOA[]
): { nextAccounts: Account[]; syncedCount: number } {
  const validCodes = new Set(coaList.map((c) => c.code.trim()));
  let syncedCount = 0;

  const nextAccounts = accounts.map((acc) => {
    const explicit = String(acc.coaCode || '').trim();
    if (explicit && validCodes.has(explicit)) {
      return acc;
    }
    const resolved = getAccountCoaMapping({ ...acc, coaCode: undefined }, coaList);
    syncedCount += 1;
    return {
      ...acc,
      coaCode: resolved.code,
    };
  });

  return {
    nextAccounts: syncedCount > 0 ? nextAccounts : accounts,
    syncedCount,
  };
}

/**
 * Safe Fix 4: Registers unregistered (orphan) transaction categories as additive leaf nodes in Master Categories.
 */
export function registerOrphanTransactionCategories(
  categories: CategoryNode[],
  transactions: Transaction[],
  coaList: AccountCOA[]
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
    orphanCandidates.set(norm, { name: clean, txType: tx.type });
  }

  if (orphanCandidates.size === 0) {
    return { nextCategories: categories, addedNames: [] };
  }

  let workingTree: CategoryNode[] = JSON.parse(JSON.stringify(categories));
  const addedNames: string[] = [];

  for (const cand of orphanCandidates.values()) {
    const kindHint: 'income' | 'expense' =
      cand.txType === 'income' ? 'income' : 'expense';
    const coaInfo = resolveCategoryCoaInfo(
      cand.name,
      DEFAULT_CATEGORY_HIERARCHY,
      coaList,
      undefined,
      kindHint
    );
    const placement = inferParentForOrphanCategory(
      cand.name,
      cand.txType,
      coaInfo.coaCode
    );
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
      coaCode: coaInfo.coaCode,
      reportExplanation: coaInfo.reportExplanation,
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
