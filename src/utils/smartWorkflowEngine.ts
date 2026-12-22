import {
  CategorizationRule,
  Transaction,
  TransactionType,
} from '../types';
import {
  CategoryNode,
  DEFAULT_CATEGORY_HIERARCHY,
  resolveCategoryIdByName,
} from '../categoryHierarchy';
import { normalizeAbsAmount, toLocalYYYYMMDD } from './accountingEngine';

export interface RuleMatchResult {
  rule: CategorizationRule;
  matchedKeyword: string;
}

export interface BulkEditTransactionPatch {
  category?: string;
  categoryId?: string;
  accountId?: string;
  coaDebitCode?: string;
  coaCreditCode?: string;
  isReimbursable?: boolean;
  reimbursementCounterparty?: string;
  reimbursementStatus?: 'pending' | 'reimbursed';
}

export interface BulkEditResult {
  transactions: Transaction[];
  updatedCount: number;
}

export interface CounterpartyReimbursementGroup {
  counterparty: string;
  pendingAmount: number;
  reimbursedAmount: number;
  pendingCount: number;
  reimbursedCount: number;
  items: Transaction[];
}

export interface ReimbursementSummary {
  totalPendingAmount: number;
  totalReimbursedAmount: number;
  pendingCount: number;
  reimbursedCount: number;
  pendingItems: Transaction[];
  reimbursedItems: Transaction[];
  byCounterparty: CounterpartyReimbursementGroup[];
}

export interface ReimbursementSettlementBuild {
  settlementTransaction: Omit<Transaction, 'id'>;
  updatedSourcePatch: Partial<Transaction>;
}

/**
 * Splits a rule pattern such as "PLN|TOKEN LISTRIK, LISTRIK" into normalized tokens.
 */
export function parseRuleKeywords(pattern: string): string[] {
  return (pattern || '')
    .split(/[|,;\n]+/)
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Matches a transaction description + type against active user-defined rules ordered by priority (lower number = higher priority).
 */
export function matchCategorizationRule(
  description: string,
  txType: TransactionType,
  rules: CategorizationRule[]
): RuleMatchResult | null {
  const normalizedDesc = (description || '').trim().toLowerCase();
  if (!normalizedDesc || !Array.isArray(rules) || rules.length === 0) return null;

  const sortedRules = [...rules]
    .filter((r) => r && r.isActive)
    .sort((a, b) => (a.priority ?? 100) - (b.priority ?? 100));

  for (const rule of sortedRules) {
    if (rule.applyToType !== 'all' && rule.applyToType !== txType) continue;
    const keywords = parseRuleKeywords(rule.pattern);
    for (const kw of keywords) {
      let matched = false;
      if (rule.matchMode === 'exact') {
        matched = normalizedDesc === kw;
      } else if (rule.matchMode === 'starts_with') {
        matched = normalizedDesc.startsWith(kw);
      } else {
        matched = normalizedDesc.includes(kw);
      }
      if (matched) {
        return { rule, matchedKeyword: kw };
      }
    }
  }
  return null;
}

/**
 * Retroactively applies active categorization rules to existing transactions.
 * Skips adjustments and already-settled/internal rows unless forceOverwrite is true.
 */
export function applyCategorizationRulesToTransactions(
  transactions: Transaction[],
  rules: CategorizationRule[],
  options?: {
    onlyIfCategoryDiffers?: boolean;
    nowIso?: string;
    masterCategories?: CategoryNode[];
  }
): { transactions: Transaction[]; updatedCount: number; ruleHitCounts: Record<string, number> } {
  const nowIso = options?.nowIso || new Date().toISOString();
  const onlyIfDiffers = options?.onlyIfCategoryDiffers ?? true;
  const hierarchy = options?.masterCategories || DEFAULT_CATEGORY_HIERARCHY;
  let updatedCount = 0;
  const ruleHitCounts: Record<string, number> = {};

  const nextTransactions = (transactions || []).map((tx) => {
    if (tx.isAdjustment) return tx;
    const match = matchCategorizationRule(tx.description || '', tx.type, rules);
    if (!match) return tx;

    const { rule } = match;
    ruleHitCounts[rule.id] = (ruleHitCounts[rule.id] || 0) + 1;

    const nextCategory = rule.targetCategory.trim() || tx.category;
    const nextCategoryId =
      rule.targetCategoryId ||
      resolveCategoryIdByName(nextCategory, hierarchy, tx.type) ||
      tx.categoryId;
    const nextAccountId = rule.targetAccountId || tx.accountId;
    const nextCoaDebit = rule.targetCoaDebitCode || tx.coaDebitCode;
    const nextCoaCredit = rule.targetCoaCreditCode || tx.coaCreditCode;
    const nextReimbursable =
      typeof rule.isReimbursableDefault === 'boolean' && tx.type === 'expense'
        ? rule.isReimbursableDefault
        : tx.isReimbursable;
    const nextCounterparty =
      nextReimbursable && rule.reimbursableCounterpartyDefault
        ? tx.reimbursementCounterparty || rule.reimbursableCounterpartyDefault
        : tx.reimbursementCounterparty;

    const changed =
      nextCategory !== tx.category ||
      nextCategoryId !== tx.categoryId ||
      nextAccountId !== tx.accountId ||
      nextCoaDebit !== tx.coaDebitCode ||
      nextCoaCredit !== tx.coaCreditCode ||
      nextReimbursable !== tx.isReimbursable ||
      nextCounterparty !== tx.reimbursementCounterparty;

    if (onlyIfDiffers && !changed) return tx;

    updatedCount += 1;
    const categoryHistory =
      nextCategory !== tx.category
        ? [
            ...(tx.categoryHistory || []),
            {
              fromCategory: tx.category,
              toCategory: nextCategory,
              changedAt: nowIso,
              source: `auto-rule:${rule.name}`,
            },
          ]
        : tx.categoryHistory;

    return {
      ...tx,
      category: nextCategory,
      ...(nextCategoryId ? { categoryId: nextCategoryId } : {}),
      accountId: nextAccountId,
      coaDebitCode: nextCoaDebit,
      coaCreditCode: nextCoaCredit,
      isReimbursable: nextReimbursable,
      reimbursementStatus: nextReimbursable
        ? tx.reimbursementStatus || 'pending'
        : undefined,
      reimbursementCounterparty: nextReimbursable ? nextCounterparty : undefined,
      matchedRuleId: rule.id,
      categoryHistory,
    };
  });

  return { transactions: nextTransactions, updatedCount, ruleHitCounts };
}

/**
 * Batch-updates selected transactions while preserving category audit history.
 */
export function applyBulkEditToTransactions(
  transactions: Transaction[],
  selectedIds: string[],
  patch: BulkEditTransactionPatch,
  nowIso: string = new Date().toISOString(),
  masterCategories: CategoryNode[] = DEFAULT_CATEGORY_HIERARCHY
): BulkEditResult {
  const idSet = new Set(selectedIds);
  if (idSet.size === 0) {
    return { transactions, updatedCount: 0 };
  }

  let updatedCount = 0;
  const nextTransactions = (transactions || []).map((tx) => {
    if (!idSet.has(tx.id)) return tx;

    const updated: Transaction = { ...tx };
    let mutated = false;

    if (patch.category && patch.category.trim() && patch.category.trim() !== tx.category) {
      const nextCat = patch.category.trim();
      const nextCatId =
        patch.categoryId || resolveCategoryIdByName(nextCat, masterCategories, tx.type);
      updated.category = nextCat;
      updated.categoryId = nextCatId;
      updated.categoryHistory = [
        ...(tx.categoryHistory || []),
        {
          fromCategory: tx.category,
          toCategory: nextCat,
          changedAt: nowIso,
          source: 'bulk-edit',
        },
      ];
      mutated = true;
    }

    if (patch.accountId && patch.accountId !== tx.accountId) {
      updated.accountId = patch.accountId;
      mutated = true;
    }

    if (patch.coaDebitCode !== undefined && patch.coaDebitCode !== tx.coaDebitCode) {
      updated.coaDebitCode = patch.coaDebitCode || undefined;
      mutated = true;
    }

    if (patch.coaCreditCode !== undefined && patch.coaCreditCode !== tx.coaCreditCode) {
      updated.coaCreditCode = patch.coaCreditCode || undefined;
      mutated = true;
    }

    if (typeof patch.isReimbursable === 'boolean' && tx.type === 'expense') {
      updated.isReimbursable = patch.isReimbursable;
      if (patch.isReimbursable) {
        updated.reimbursementStatus = patch.reimbursementStatus || tx.reimbursementStatus || 'pending';
        if (patch.reimbursementCounterparty !== undefined) {
          updated.reimbursementCounterparty = patch.reimbursementCounterparty.trim() || tx.reimbursementCounterparty || 'Umum / Rekan';
        } else if (!updated.reimbursementCounterparty) {
          updated.reimbursementCounterparty = 'Umum / Rekan';
        }
      } else {
        updated.reimbursementStatus = undefined;
        updated.reimbursementCounterparty = undefined;
      }
      mutated = true;
    } else if (
      tx.isReimbursable &&
      patch.reimbursementCounterparty !== undefined &&
      patch.reimbursementCounterparty.trim() !== (tx.reimbursementCounterparty || '')
    ) {
      updated.reimbursementCounterparty = patch.reimbursementCounterparty.trim();
      mutated = true;
    }

    if (mutated) updatedCount += 1;
    return mutated ? updated : tx;
  });

  return { transactions: nextTransactions, updatedCount };
}

/**
 * Aggregates all reimbursable (talangan/split-bill) outlays by status and counterparty.
 */
export function buildReimbursementSummary(transactions: Transaction[]): ReimbursementSummary {
  const reimbursableExpenses = (transactions || []).filter(
    (tx) => tx.type === 'expense' && tx.isReimbursable && !tx.isAdjustment
  );

  const pendingItems: Transaction[] = [];
  const reimbursedItems: Transaction[] = [];
  let totalPendingAmount = 0;
  let totalReimbursedAmount = 0;

  const groupMap = new Map<string, CounterpartyReimbursementGroup>();

  reimbursableExpenses.forEach((tx) => {
    const amt = normalizeAbsAmount(tx.amount);
    const status = tx.reimbursementStatus === 'reimbursed' ? 'reimbursed' : 'pending';
    const counterparty = (tx.reimbursementCounterparty || 'Umum / Rekan').trim() || 'Umum / Rekan';

    if (status === 'reimbursed') {
      reimbursedItems.push(tx);
      totalReimbursedAmount += amt;
    } else {
      pendingItems.push(tx);
      totalPendingAmount += amt;
    }

    const existing = groupMap.get(counterparty) || {
      counterparty,
      pendingAmount: 0,
      reimbursedAmount: 0,
      pendingCount: 0,
      reimbursedCount: 0,
      items: [],
    };
    if (status === 'reimbursed') {
      existing.reimbursedAmount += amt;
      existing.reimbursedCount += 1;
    } else {
      existing.pendingAmount += amt;
      existing.pendingCount += 1;
    }
    existing.items.push(tx);
    groupMap.set(counterparty, existing);
  });

  const byCounterparty = Array.from(groupMap.values()).sort(
    (a, b) => b.pendingAmount - a.pendingAmount || b.reimbursedAmount - a.reimbursedAmount
  );

  pendingItems.sort((a, b) => b.date.localeCompare(a.date));
  reimbursedItems.sort((a, b) => b.date.localeCompare(a.date));

  return {
    totalPendingAmount,
    totalReimbursedAmount,
    pendingCount: pendingItems.length,
    reimbursedCount: reimbursedItems.length,
    pendingItems,
    reimbursedItems,
    byCounterparty,
  };
}

/**
 * Creates a balanced settlement receipt transaction (Dr Wallet / Cr 1150 Piutang)
 * for a pending reimbursable expense.
 */
export function buildReimbursementSettlement(
  sourceTx: Transaction,
  receivingAccountId: string,
  settlementDate: string = toLocalYYYYMMDD(),
  masterCategories: CategoryNode[] = DEFAULT_CATEGORY_HIERARCHY
): ReimbursementSettlementBuild {
  const amt = normalizeAbsAmount(sourceTx.amount);
  const party = (sourceTx.reimbursementCounterparty || 'Rekan / Kantor').trim();
  const categoryName = 'Pengembalian Talangan / Reimburse';
  const categoryId = resolveCategoryIdByName(categoryName, masterCategories, 'income');
  return {
    settlementTransaction: {
      date: settlementDate,
      accountId: receivingAccountId,
      type: 'income',
      receiptType: 'receivable_collection',
      category: categoryName,
      ...(categoryId ? { categoryId } : {}),
      description: `Penggantian talangan (${party}): ${sourceTx.description}`,
      amount: amt,
      linkedReimbursementSourceTxId: sourceTx.id,
    },
    updatedSourcePatch: {
      reimbursementStatus: 'reimbursed',
      reimbursedAt: settlementDate,
    },
  };
}

export const DEFAULT_STARTER_CATEGORIZATION_RULES: CategorizationRule[] = [
  {
    id: 'rule-starter-pln',
    name: 'Tagihan Listrik PLN',
    pattern: 'PLN|TOKEN LISTRIK|PASCABAYAR LISTRIK',
    matchMode: 'contains',
    applyToType: 'expense',
    targetCategory: 'Tagihan & Utilitas',
    isActive: true,
    priority: 10,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rule-starter-ride',
    name: 'Transportasi Online (Gojek/Grab)',
    pattern: 'GOJEK|GORIDE|GOCAR|GRAB|BLUEBIRD|KAI|MRT|TRANSJAKARTA',
    matchMode: 'contains',
    applyToType: 'expense',
    targetCategory: 'Transportasi',
    isActive: true,
    priority: 20,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'rule-starter-food',
    name: 'Makanan & Pesan Antar',
    pattern: 'GOFOOD|GRABFOOD|SHOPEEFOOD|INDOMARET|ALFAMART|KOPI KENANGAN|STARBUCKS',
    matchMode: 'contains',
    applyToType: 'expense',
    targetCategory: 'Makanan & Minuman',
    isActive: true,
    priority: 30,
    createdAt: '2026-01-01T00:00:00.000Z',
  },
];

/**
 * Validates an uploaded receipt data URL (image or small PDF preview) to keep sync payloads safe.
 */
export function validateReceiptDataUrl(dataUrl: string, maxChars: number = 320_000): {
  valid: boolean;
  reason?: string;
} {
  if (!dataUrl || typeof dataUrl !== 'string') {
    return { valid: false, reason: 'Berkas bukti tidak valid.' };
  }
  const allowedPrefix = /^data:image\/(jpeg|jpg|png|webp);base64,/i;
  if (!allowedPrefix.test(dataUrl)) {
    return { valid: false, reason: 'Format bukti harus berupa gambar JPG, PNG, atau WebP.' };
  }
  if (dataUrl.length > maxChars) {
    return { valid: false, reason: 'Ukuran gambar terlalu besar setelah kompresi. Coba foto dengan resolusi lebih kecil.' };
  }
  return { valid: true };
}
