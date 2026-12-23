import type { db } from '../db';

export type UnknownRecord = Record<string, unknown>;
export type SyncTxClient = Parameters<Parameters<typeof db.transaction>[0]>[0];
export type UserScopedIdResolver = (
  id: string | undefined | null,
  prefix?: string,
  idx?: number
) => string;

export const SYNC_BATCH_SIZE = 100;

export const NUMERIC_KEYS = new Set([
  'startingBalance',
  'currentBalance',
  'creditLimit',
  'usedLimit',
  'initialDebt',
  'investmentCostBasis',
  'investmentFeeOrTax',
  'interestRate',
  'minPayment',
  'amount',
  'unitPrice',
  'buyUnitPrice',
  'units',
  'adjustmentRatePct',
  'balance',
  'initialCapital',
  'quantity',
  'purchaseUnitPrice',
  'currentUnitPrice',
  'marketBuyPrice',
  'dividendsOrInterest',
  'previousUnitPrice',
  'changePercentage',
  'limitAmount',
  'propertyPrice',
  'downPayment',
  'fixedRate',
  'floatingRate',
  'purchasePrice',
  'annualRatePct',
  'kprPaidPrincipalLock',
  'amountPaid',
  'monthlyExpense',
  'targetAmount',
  'currentAmount',
  'debit',
  'credit',
  'depreciationRecorded',
  'revenue',
  'grossProfit',
  'netProfitLoss',
  'receivablesOutstanding',
  'payablesOutstanding',
  'workingCapital',
  'cashFlowPosition',
  'openAdjustments',
  'taxAmount',
  'tdsAmount',
  'daysPending',
  'cashIn',
  'cashOut',
  'openingCashBalance',
  'cashClosingBalance',
  'bankIn',
  'bankOut',
  'openingBankBalance',
  'bankClosingBalance',
  'digitalIn',
  'digitalOut',
  'openingDigitalBalance',
  'digitalClosingBalance',
  'countedCashBalance',
  'countedBankBalance',
  'countedDigitalBalance',
  'balanceDifference',
  'grossPaymentBase',
  'tdsRatePct',
  'tdsDeducted',
  'amountDeposited',
  'varianceAmount',
  'ledgerBalance',
  'statementBalance',
  'difference',
  'runningCashBalance',
  'cashLimit',
  'physicalCount',
  'countVariance',
]);

export function mapToNum<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  for (const key in obj) {
    const val = obj[key];
    if (val === null || val === undefined) continue;
    if (
      NUMERIC_KEYS.has(key) &&
      typeof val === 'string' &&
      val.trim() !== '' &&
      !Number.isNaN(Number(val))
    ) {
      result[key] = Number(val);
    } else {
      result[key] = val;
    }
  }
  return result;
}

export function deduplicateById<T extends { id: string }>(arr: T[]): T[] {
  return Array.from(new Map(arr.map((item) => [item.id, item])).values());
}

export function resolveSyncTransactionAccountId(params: {
  rawAccountId?: string | null;
  isAdjustment?: boolean;
  validAccountIds: ReadonlySet<string>;
  fallbackAccountId?: string;
  scopeAccountId: (rawId: string) => string;
}): string | null {
  const trimmed = typeof params.rawAccountId === 'string' ? params.rawAccountId.trim() : '';
  if (!trimmed) {
    return null;
  }
  const scoped = params.scopeAccountId(trimmed);
  if (params.validAccountIds.has(scoped)) {
    return scoped;
  }
  return null;
}

export function planRemovedIds(
  existingIds: readonly string[],
  incomingIds: readonly string[]
): string[] {
  const incomingSet = new Set(incomingIds);
  return existingIds.filter((id) => !incomingSet.has(id));
}

export const DEFAULT_INITIAL_SYNC_TX_LIMIT = 2500;
export const MAX_SYNC_TX_LIMIT = 10000;
export const MIN_SYNC_TX_LIMIT = 100;

export interface WindowedSyncQueryOptions {
  includeAll?: boolean;
  sinceDate?: string;
  limit?: number;
}

export interface WindowedSyncSliceResult<T extends { id: string; date: string }> {
  items: T[];
  totalTransactionCount: number;
  loadedTransactionCount: number;
  truncated: boolean;
  windowSinceDate: string | null;
  hasOlderHistory: boolean;
}

export function sliceTransactionsForWindowedSync<T extends { id: string; date: string }>(
  allRows: readonly T[],
  options: WindowedSyncQueryOptions = {}
): WindowedSyncSliceResult<T> {
  const totalTransactionCount = allRows.length;
  const sortedDesc = [...allRows].sort((a, b) => {
    const dateCmp = String(b.date || '').localeCompare(String(a.date || ''));
    if (dateCmp !== 0) return dateCmp;
    return String(b.id || '').localeCompare(String(a.id || ''));
  });

  if (options.includeAll) {
    return {
      items: sortedDesc,
      totalTransactionCount,
      loadedTransactionCount: sortedDesc.length,
      truncated: false,
      windowSinceDate: null,
      hasOlderHistory: false,
    };
  }

  const validSinceDate =
    typeof options.sinceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(options.sinceDate.trim())
      ? options.sinceDate.trim()
      : null;

  const parsedLimit =
    typeof options.limit === 'number' && Number.isFinite(options.limit)
      ? Math.max(MIN_SYNC_TX_LIMIT, Math.min(MAX_SYNC_TX_LIMIT, Math.floor(options.limit)))
      : DEFAULT_INITIAL_SYNC_TX_LIMIT;

  const filtered = validSinceDate
    ? sortedDesc.filter((row) => String(row.date || '') >= validSinceDate)
    : sortedDesc;

  const sliced = filtered.slice(0, parsedLimit);
  const truncated = sliced.length < totalTransactionCount;

  let windowSinceDate: string | null = null;
  if (truncated) {
    if (sliced.length > 0) {
      windowSinceDate = String(sliced[sliced.length - 1].date || '') || validSinceDate;
    } else {
      windowSinceDate = validSinceDate;
    }
  }

  return {
    items: sliced,
    totalTransactionCount,
    loadedTransactionCount: sliced.length,
    truncated,
    windowSinceDate,
    hasOlderHistory: truncated,
  };
}

export function planWindowSafeRemovals<T extends { id: string; date: string }>(
  existingRows: readonly T[],
  incomingIds: readonly string[],
  syncWindowSinceDate?: string | null
): string[] {
  const incomingSet = new Set(incomingIds);
  const validCutoff =
    typeof syncWindowSinceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(syncWindowSinceDate.trim())
      ? syncWindowSinceDate.trim()
      : null;

  return existingRows
    .filter((row) => {
      if (incomingSet.has(row.id)) return false;
      if (validCutoff && String(row.date || '') < validCutoff) {
        return false;
      }
      return true;
    })
    .map((row) => row.id);
}

export interface ParsedWindowedSyncParams {
  includeAll: boolean;
  sinceDate: string | null;
  limit: number;
}

export function parseWindowedSyncQuery(
  query: Record<string, unknown> | undefined
): ParsedWindowedSyncParams {
  const rawIncludeAll = query?.includeAll;
  const includeAll =
    rawIncludeAll === '1' ||
    rawIncludeAll === 'true' ||
    rawIncludeAll === 'yes' ||
    rawIncludeAll === true;

  const rawSinceDate = typeof query?.sinceDate === 'string' ? query.sinceDate.trim() : '';
  const sinceDate = /^\d{4}-\d{2}-\d{2}$/.test(rawSinceDate) ? rawSinceDate : null;

  const rawLimit =
    typeof query?.limit === 'number'
      ? query.limit
      : typeof query?.limit === 'string' && query.limit.trim() !== ''
      ? Number(query.limit)
      : NaN;

  const limit = Number.isFinite(rawLimit)
    ? Math.max(MIN_SYNC_TX_LIMIT, Math.min(MAX_SYNC_TX_LIMIT, Math.floor(rawLimit)))
    : DEFAULT_INITIAL_SYNC_TX_LIMIT;

  return { includeAll, sinceDate, limit };
}
