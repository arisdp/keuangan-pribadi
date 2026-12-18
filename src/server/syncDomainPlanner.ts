/**
 * Selective Domain Sync Planner for POST /api/db/sync.
 * Maps dirty domain keys from the frontend's O(1) dirty tracker into FK-safe PostgreSQL
 * write groups so a single budget or transaction edit no longer triggers DELETE+INSERT
 * across all 18+ tables.
 */

export type SyncTableGroup =
  | 'accounts'
  | 'transactions'
  | 'journal'
  | 'budgets'
  | 'debts'
  | 'investments'
  | 'fixedAssets'
  | 'recurringTransactions'
  | 'savingsGoals'
  | 'emergencyConfig'
  | 'emergencyTransactions'
  | 'monthlyClosings'
  | 'sourceDocuments'
  | 'auditPreparationItems'
  | 'dayBookEntries'
  | 'tdsBookingPayments'
  | 'partyReconciliations'
  | 'pettyCashEntries'
  | 'masterConfig';

export const ALL_SYNC_TABLE_GROUPS: readonly SyncTableGroup[] = [
  'accounts',
  'transactions',
  'journal',
  'budgets',
  'debts',
  'investments',
  'fixedAssets',
  'recurringTransactions',
  'savingsGoals',
  'emergencyConfig',
  'emergencyTransactions',
  'monthlyClosings',
  'sourceDocuments',
  'auditPreparationItems',
  'dayBookEntries',
  'tdsBookingPayments',
  'partyReconciliations',
  'pettyCashEntries',
  'masterConfig',
] as const;

const MASTER_CONFIG_DOMAIN_KEYS = new Set([
  'coaList',
  'masterCategories',
  'kprPresets',
  'kprCoaMapping',
  'masterChangeLogs',
  'investmentGoals',
  'referenceCatalog',
  'categorizationRules',
  'fxRates',
]);

const DIRECT_DOMAIN_TO_GROUP: Record<string, SyncTableGroup> = {
  accounts: 'accounts',
  transactions: 'transactions',
  journalEntries: 'journal',
  journalLines: 'journal',
  budgets: 'budgets',
  debts: 'debts',
  investments: 'investments',
  fixedAssets: 'fixedAssets',
  recurringTransactions: 'recurringTransactions',
  savingsGoals: 'savingsGoals',
  emergencyConfig: 'emergencyConfig',
  emergencyTransactions: 'emergencyTransactions',
  monthlyClosings: 'monthlyClosings',
  sourceDocuments: 'sourceDocuments',
  auditPreparationItems: 'auditPreparationItems',
  dayBookEntries: 'dayBookEntries',
  tdsBookingPayments: 'tdsBookingPayments',
  partyReconciliations: 'partyReconciliations',
  pettyCashEntries: 'pettyCashEntries',
};

export interface SelectiveSyncPlan {
  isSelective: boolean;
  groups: ReadonlySet<SyncTableGroup>;
  appliedDomains: SyncTableGroup[];
}

export function planSelectiveSyncDomains(params: {
  dirtyDomains?: unknown;
  forceFullSync?: boolean;
  isFirstRevision?: boolean;
}): SelectiveSyncPlan {
  if (params.forceFullSync || params.isFirstRevision) {
    return {
      isSelective: false,
      groups: new Set(ALL_SYNC_TABLE_GROUPS),
      appliedDomains: [...ALL_SYNC_TABLE_GROUPS],
    };
  }

  if (!Array.isArray(params.dirtyDomains) || params.dirtyDomains.length === 0) {
    return {
      isSelective: false,
      groups: new Set(ALL_SYNC_TABLE_GROUPS),
      appliedDomains: [...ALL_SYNC_TABLE_GROUPS],
    };
  }

  const groups = new Set<SyncTableGroup>();
  let recognizedAny = false;

  for (const rawKey of params.dirtyDomains) {
    if (typeof rawKey !== 'string') continue;
    const key = rawKey.trim();
    if (!key) continue;

    if (MASTER_CONFIG_DOMAIN_KEYS.has(key)) {
      groups.add('masterConfig');
      recognizedAny = true;
      continue;
    }

    const mapped = DIRECT_DOMAIN_TO_GROUP[key];
    if (mapped) {
      groups.add(mapped);
      recognizedAny = true;
    }
  }

  if (!recognizedAny) {
    return {
      isSelective: false,
      groups: new Set(ALL_SYNC_TABLE_GROUPS),
      appliedDomains: [...ALL_SYNC_TABLE_GROUPS],
    };
  }

  // Whenever transactions change, journal entries/lines must stay synchronized
  if (groups.has('transactions')) {
    groups.add('journal');
  }

  // Note: Because accounts uses UPSERT + removed-only delete (never blanket DELETE FROM accounts),
  // updating account balances does NOT cascade-delete transactions or recurring_transactions.
  // However, if a new transaction references a brand-new account, ensure accounts exist first
  // whenever transactions or recurringTransactions are written.
  if (groups.has('transactions') || groups.has('recurringTransactions')) {
    groups.add('accounts');
  }

  return {
    isSelective: groups.size < ALL_SYNC_TABLE_GROUPS.length,
    groups,
    appliedDomains: ALL_SYNC_TABLE_GROUPS.filter((g) => groups.has(g)),
  };
}
