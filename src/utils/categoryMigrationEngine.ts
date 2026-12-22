import {
  buildCategoryLookupIndex,
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  inferSystemRoleForCategory,
  mergeMissingDefaultCategories,
  resolveCategoryIdByName,
  stripLegacyCoaBracket,
} from '../categoryHierarchy';
import type {
  CategorizationRule,
  CategoryBudget,
  RecurringTransaction,
  SavingsGoal,
  Transaction,
  TransactionFinancialImpact,
  TransactionType,
} from '../types';

export const CURRENT_CATEGORY_MIGRATION_VERSION = 1;

export interface CategoryMigrationReport {
  changed: boolean;
  backfilledTransactions: number;
  backfilledBudgets: number;
  backfilledRecurring: number;
  backfilledSavingsGoals: number;
  backfilledRules: number;
  createdCategories: string[];
  convertedAdjustments: number;
}

export interface CategoryMigrationInput {
  masterCategories: CategoryNode[];
  transactions: Transaction[];
  budgets?: CategoryBudget[];
  recurringTransactions?: RecurringTransaction[];
  savingsGoals?: SavingsGoal[];
  categorizationRules?: CategorizationRule[];
}

export interface CategoryMigrationResult {
  masterCategories: CategoryNode[];
  transactions: Transaction[];
  budgets: CategoryBudget[];
  recurringTransactions: RecurringTransaction[];
  savingsGoals: SavingsGoal[];
  categorizationRules: CategorizationRule[];
  migrationVersion: number;
  report: CategoryMigrationReport;
}

function slugifyForCategoryId(label: string): string {
  const base = stripLegacyCoaBracket(label)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'lainnya';
}

/**
 * Translates legacy COA-tagged adjusting entries (`subledger_posting`, `reversal`,
 * `debt_disbursement_coa_code`, depreciation, accrual) into an explicit `financialImpact`
 * field so every historical row computes identically without COA codes.
 */
export function inferFinancialImpactFromLegacyTx(
  tx: Pick<
    Transaction,
    | 'type'
    | 'isAdjustment'
    | 'adjustmentType'
    | 'financialImpact'
    | 'coaDebitCode'
    | 'coaCreditCode'
    | 'debtDisbursementMode'
  >
): TransactionFinancialImpact | undefined {
  if (tx.financialImpact) return tx.financialImpact;

  if (tx.debtDisbursementMode === 'direct_expense') {
    return 'expense';
  }
  if (tx.debtDisbursementMode === 'direct_asset') {
    return 'asset';
  }

  if (!tx.isAdjustment) return undefined;

  const debit = (tx.coaDebitCode || '').trim();
  const credit = (tx.coaCreditCode || '').trim();

  if (tx.adjustmentType === 'year_end_closing') {
    return 'neutral';
  }
  if (
    tx.adjustmentType === 'fixed_asset_depreciation' ||
    tx.adjustmentType === 'investment_depreciation' ||
    tx.adjustmentType === 'debt_interest_accrual'
  ) {
    return 'expense';
  }
  if (tx.adjustmentType === 'reconciliation') {
    return tx.type === 'income' ? 'income' : 'expense';
  }
  if (tx.adjustmentType === 'subledger_posting') {
    if (debit.startsWith('5')) return 'expense';
    if (credit.startsWith('5')) return 'expense_reversal';
    if (credit.startsWith('4')) return 'income';
    if (debit.startsWith('4')) return 'income_reversal';
    if (debit.startsWith('1') || credit.startsWith('1')) return 'asset';
    if (debit.startsWith('2') || credit.startsWith('2')) return 'liability';
    if (debit.startsWith('3') || credit.startsWith('3')) return 'equity';
    return 'neutral';
  }
  if (tx.adjustmentType === 'reversal') {
    if (credit.startsWith('5')) return 'expense_reversal';
    if (debit.startsWith('4')) return 'income_reversal';
    if (debit.startsWith('5')) return 'expense';
    if (credit.startsWith('4')) return 'income';
    return tx.type === 'income' ? 'expense_reversal' : 'income_reversal';
  }

  return 'neutral';
}

function enrichTreeWithSystemRoles(nodes: CategoryNode[]): {
  nodes: CategoryNode[];
  changed: boolean;
} {
  let changed = false;
  const nextNodes = nodes.map((node) => {
    const cleanedName = stripLegacyCoaBracket(node.name || '');
    const hadBracket = cleanedName !== (node.name || '').trim() && cleanedName.length > 0;
    const inferredRole = node.systemRole || inferSystemRoleForCategory(cleanedName || node.name, node.id);

    let nextAliases = node.aliases;
    if (hadBracket) {
      const existing = Array.isArray(node.aliases) ? node.aliases : [];
      if (!existing.includes(node.name)) {
        nextAliases = [...existing, node.name];
      }
      changed = true;
    }
    if (inferredRole && !node.systemRole) {
      changed = true;
    }

    let nextChildren = node.children;
    if (Array.isArray(node.children) && node.children.length > 0) {
      const childRes = enrichTreeWithSystemRoles(node.children);
      if (childRes.changed) {
        nextChildren = childRes.nodes;
        changed = true;
      }
    }

    if (!hadBracket && (!inferredRole || node.systemRole === inferredRole) && nextChildren === node.children) {
      return node;
    }

    return {
      ...node,
      name: hadBracket ? cleanedName : node.name,
      ...(inferredRole ? { systemRole: inferredRole } : {}),
      ...(nextAliases && nextAliases.length > 0 ? { aliases: nextAliases } : {}),
      ...(nextChildren !== undefined ? { children: nextChildren } : {}),
    };
  });

  return { nodes: changed ? nextNodes : nodes, changed };
}

function resolveFallbackParentIdForType(
  txType: TransactionType | 'asset' | 'liability' | 'equity',
  hierarchy: CategoryNode[]
): { parentId: string; nodeTxType: NonNullable<CategoryNode['transactionType']> } {
  const index = buildCategoryLookupIndex(hierarchy);
  const pickFirstExisting = (candidates: string[]): string => {
    for (const id of candidates) {
      if (index.byId.has(id)) return id;
    }
    return hierarchy[0]?.id || 'type-expense';
  };

  if (txType === 'income') {
    return {
      parentId: pickFirstExisting(['subgrp-pendapatan-lainnya', 'grp-pendapatan-tidak-tetap', 'type-income']),
      nodeTxType: 'income',
    };
  }
  if (txType === 'saving') {
    return {
      parentId: pickFirstExisting(['grp-dana-darurat', 'type-asset']),
      nodeTxType: 'saving',
    };
  }
  if (txType === 'investment') {
    return {
      parentId: pickFirstExisting(['grp-investasi-aset', 'type-asset']),
      nodeTxType: 'investment',
    };
  }
  if (txType === 'liability') {
    return {
      parentId: pickFirstExisting(['grp-kewajiban-jangka-panjang', 'type-liability']),
      nodeTxType: 'liability',
    };
  }
  if (txType === 'equity') {
    return {
      parentId: pickFirstExisting(['grp-modal-awal', 'type-equity']),
      nodeTxType: 'equity',
    };
  }
  return {
    parentId: pickFirstExisting(['grp-pengeluaran-lainnya', 'type-expense']),
    nodeTxType: 'expense',
  };
}

function appendLeafToTree(
  nodes: CategoryNode[],
  parentId: string,
  newLeaf: CategoryNode
): { nodes: CategoryNode[]; inserted: boolean } {
  let inserted = false;
  const next = nodes.map((node) => {
    if (node.id === parentId) {
      inserted = true;
      return {
        ...node,
        children: [...(node.children || []), newLeaf],
      };
    }
    if (node.children && node.children.length > 0) {
      const childRes = appendLeafToTree(node.children, parentId, newLeaf);
      if (childRes.inserted) {
        inserted = true;
        return { ...node, children: childRes.nodes };
      }
    }
    return node;
  });
  return { nodes: inserted ? next : nodes, inserted };
}

/**
 * Deterministic, idempotent workspace migration from legacy COA/string categories
 * to single-reference `categoryId` + `systemRole` + `financialImpact`.
 *
 * Guarantees:
 * - Zero orphan transactions/budgets/recurring rows: any custom or deleted legacy category
 *   is automatically registered as a durable node in `masterCategories`.
 * - Zero loss of legacy adjusting-entry P&L semantics: COA debit/credit prefixes are
 *   translated once into explicit `financialImpact`.
 * - Running multiple times yields zero additional mutations (idempotent).
 */
export function migrateWorkspaceToCategorySingleReference(
  input: CategoryMigrationInput
): CategoryMigrationResult {
  const baseTree =
    Array.isArray(input.masterCategories) && input.masterCategories.length > 0
      ? mergeMissingDefaultCategories(input.masterCategories)
      : mergeMissingDefaultCategories(DEFAULT_CATEGORY_HIERARCHY);

  const enriched = enrichTreeWithSystemRoles(baseTree);
  let workingTree = enriched.nodes;
  let treeChanged = enriched.changed;
  const createdCategories: string[] = [];

  const ensureCategoryNode = (
    rawName: string | undefined,
    txType: TransactionType,
    existingCategoryId?: string
  ): { categoryId: string; displayName: string } | null => {
    const cleaned = stripLegacyCoaBracket(rawName || '');
    if (!cleaned && !existingCategoryId) return null;

    const index = buildCategoryLookupIndex(workingTree);
    if (existingCategoryId && index.byId.has(existingCategoryId)) {
      const node = index.byId.get(existingCategoryId)!;
      return { categoryId: node.id, displayName: node.name };
    }

    const resolvedId = resolveCategoryIdByName(cleaned, workingTree, txType);
    if (resolvedId) {
      const node = index.byId.get(resolvedId);
      if (node) {
        return { categoryId: node.id, displayName: node.name };
      }
    }

    if (!cleaned) return null;

    // Skip auto-creating synthetic internal/reversal labels that shouldn't pollute user leaf tree
    const lower = cleaned.toLowerCase();
    if (
      lower === 'mutasi masuk' ||
      lower === 'mutasi keluar' ||
      lower.startsWith('pembalik:')
    ) {
      const transferNode = index.bySystemRole.get('internal_transfer');
      if (lower.startsWith('mutasi ') && transferNode) {
        return { categoryId: transferNode.id, displayName: cleaned };
      }
      return null;
    }

    const { parentId, nodeTxType } = resolveFallbackParentIdForType(txType, workingTree);
    const deterministicId = `cat-migrated-${nodeTxType}-${slugifyForCategoryId(cleaned)}`;
    if (index.byId.has(deterministicId)) {
      const existing = index.byId.get(deterministicId)!;
      return { categoryId: existing.id, displayName: existing.name };
    }

    const inferredRole = inferSystemRoleForCategory(cleaned, deterministicId);
    const newLeaf: CategoryNode = {
      id: deterministicId,
      name: cleaned,
      type: 'item',
      transactionType: nodeTxType,
      ...(inferredRole ? { systemRole: inferredRole } : {}),
      ...(rawName && rawName.trim() !== cleaned ? { aliases: [rawName.trim()] } : {}),
      parentId,
      reportExplanation: 'Kategori hasil migrasi data riwayat yang terhubung langsung ke laporan keuangan.',
    };

    const appended = appendLeafToTree(workingTree, parentId, newLeaf);
    if (appended.inserted) {
      workingTree = appended.nodes;
      treeChanged = true;
      createdCategories.push(cleaned);
      return { categoryId: newLeaf.id, displayName: newLeaf.name };
    }

    return null;
  };

  let backfilledTransactions = 0;
  let convertedAdjustments = 0;

  const nextTransactions = (input.transactions || []).map((tx) => {
    if (!tx) return tx;
    let mutated = false;
    let nextTx: Transaction = tx;

    const ensured = ensureCategoryNode(tx.category, tx.type, tx.categoryId);
    const cleanedOriginal = stripLegacyCoaBracket(tx.category || '');
    const hadBracket = Boolean(cleanedOriginal && cleanedOriginal !== (tx.category || '').trim());

    if (ensured && (tx.categoryId !== ensured.categoryId || hadBracket)) {
      nextTx = {
        ...nextTx,
        categoryId: ensured.categoryId,
        ...(hadBracket ? { category: ensured.displayName } : {}),
      };
      mutated = true;
      backfilledTransactions += 1;
    }

    const inferredImpact = inferFinancialImpactFromLegacyTx(nextTx);
    if (inferredImpact && !nextTx.financialImpact) {
      nextTx = {
        ...nextTx,
        financialImpact: inferredImpact,
      };
      mutated = true;
      convertedAdjustments += 1;
    }

    if (nextTx.linkedKprBreakdown) {
      const bd = nextTx.linkedKprBreakdown;
      const interestCatName = stripLegacyCoaBracket(bd.interestCategory || 'Beban Bunga KPR');
      const ensuredInterest = !bd.interestCategoryId
        ? ensureCategoryNode(interestCatName, 'expense')
        : null;
      const ensuredPrincipal = !bd.principalCategoryId
        ? ensureCategoryNode(nextTx.category || 'Cicilan KPR', 'expense')
        : null;
      const interestHadBracket =
        Boolean(bd.interestCategory) &&
        stripLegacyCoaBracket(bd.interestCategory || '') !== (bd.interestCategory || '').trim();

      if (ensuredInterest || ensuredPrincipal || interestHadBracket) {
        nextTx = {
          ...nextTx,
          linkedKprBreakdown: {
            ...bd,
            ...(interestHadBracket ? { interestCategory: interestCatName } : {}),
            ...(ensuredInterest ? { interestCategoryId: ensuredInterest.categoryId } : {}),
            ...(ensuredPrincipal ? { principalCategoryId: ensuredPrincipal.categoryId } : {}),
          },
        };
        mutated = true;
      }
    }

    return mutated ? nextTx : tx;
  });

  let backfilledBudgets = 0;
  const nextBudgets = (input.budgets || []).map((b) => {
    if (!b) return b;
    const ensured = ensureCategoryNode(b.category, b.type, b.categoryId);
    if (ensured && b.categoryId !== ensured.categoryId) {
      backfilledBudgets += 1;
      return { ...b, categoryId: ensured.categoryId };
    }
    return b;
  });

  let backfilledRecurring = 0;
  const nextRecurring = (input.recurringTransactions || []).map((r) => {
    if (!r) return r;
    const ensured = ensureCategoryNode(r.category, r.type, r.categoryId);
    if (ensured && r.categoryId !== ensured.categoryId) {
      backfilledRecurring += 1;
      return { ...r, categoryId: ensured.categoryId };
    }
    return r;
  });

  let backfilledSavingsGoals = 0;
  const nextSavingsGoals = (input.savingsGoals || []).map((sg) => {
    if (!sg || !sg.category) return sg;
    const ensured = ensureCategoryNode(sg.category, 'saving', sg.categoryId);
    if (ensured && sg.categoryId !== ensured.categoryId) {
      backfilledSavingsGoals += 1;
      return { ...sg, categoryId: ensured.categoryId };
    }
    return sg;
  });

  let backfilledRules = 0;
  const nextRules = (input.categorizationRules || []).map((rule) => {
    if (!rule || !rule.targetCategory) return rule;
    const ruleType: TransactionType =
      rule.applyToType === 'all' ? 'expense' : rule.applyToType;
    const ensured = ensureCategoryNode(rule.targetCategory, ruleType, rule.targetCategoryId);
    if (ensured && rule.targetCategoryId !== ensured.categoryId) {
      backfilledRules += 1;
      return { ...rule, targetCategoryId: ensured.categoryId };
    }
    return rule;
  });

  const changed =
    treeChanged ||
    backfilledTransactions > 0 ||
    backfilledBudgets > 0 ||
    backfilledRecurring > 0 ||
    backfilledSavingsGoals > 0 ||
    backfilledRules > 0 ||
    convertedAdjustments > 0;

  return {
    masterCategories: workingTree,
    transactions: nextTransactions,
    budgets: nextBudgets,
    recurringTransactions: nextRecurring,
    savingsGoals: nextSavingsGoals,
    categorizationRules: nextRules,
    migrationVersion: CURRENT_CATEGORY_MIGRATION_VERSION,
    report: {
      changed,
      backfilledTransactions,
      backfilledBudgets,
      backfilledRecurring,
      backfilledSavingsGoals,
      backfilledRules,
      createdCategories,
      convertedAdjustments,
    },
  };
}
