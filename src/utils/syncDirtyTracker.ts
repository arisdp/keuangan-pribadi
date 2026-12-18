import { Transaction } from '../types';

const RECEIPT_OFFLOAD_STORAGE_PREFIX = 'nw_receipt_vault_v1:';
const DEFAULT_MAX_INLINE_RECEIPT_BYTES = 2_500_000; // 2.5 MB safe ceiling under 5 MB JSON limit

const objectHashCache = new WeakMap<object, string>();

function fnv1aHash(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Computes a fast fingerprint for a domain value.
 * For object/array references that have not changed since the last render,
 * returns the cached hash in O(1) without calling JSON.stringify.
 */
export function hashSyncDomainValue(value: unknown): string {
  if (value === null) return 'null';
  if (value === undefined) return 'undef';
  const t = typeof value;
  if (t === 'string') return `s:${(value as string).length}:${fnv1aHash(value as string)}`;
  if (t === 'number' || t === 'boolean') return `${t[0]}:${String(value)}`;
  if (t === 'object') {
    const obj = value as object;
    const cached = objectHashCache.get(obj);
    if (cached !== undefined) return cached;
    let serialized = '';
    try {
      serialized = JSON.stringify(obj) || '';
    } catch {
      serialized = String(Date.now());
    }
    const digest = `o:${serialized.length}:${fnv1aHash(serialized)}`;
    objectHashCache.set(obj, digest);
    return digest;
  }
  return String(value);
}

export type SyncDomainFingerprints = Record<string, string>;

export function computeSyncDomainFingerprints(
  payload: Record<string, unknown>
): {
  fingerprints: SyncDomainFingerprints;
  compactSignature: string;
} {
  const keys = Object.keys(payload).sort();
  const fingerprints: SyncDomainFingerprints = {};
  const parts: string[] = [];

  for (const key of keys) {
    const fp = hashSyncDomainValue(payload[key]);
    fingerprints[key] = fp;
    parts.push(`${key}=${fp}`);
  }

  return {
    fingerprints,
    compactSignature: parts.join('|'),
  };
}

export function detectDirtySyncDomains(
  prev: SyncDomainFingerprints | null,
  next: SyncDomainFingerprints
): string[] {
  if (!prev) return Object.keys(next);
  const dirty: string[] = [];
  for (const key of Object.keys(next)) {
    if (prev[key] !== next[key]) {
      dirty.push(key);
    }
  }
  return dirty;
}

function safeWriteLocalReceipt(userId: string, txId: string, dataUrl: string): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(`${RECEIPT_OFFLOAD_STORAGE_PREFIX}${userId}:${txId}`, dataUrl);
    return true;
  } catch {
    return false;
  }
}

function safeReadLocalReceipt(userId: string, txId: string): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(`${RECEIPT_OFFLOAD_STORAGE_PREFIX}${userId}:${txId}`);
  } catch {
    return null;
  }
}

export interface ReceiptBudgetResult {
  transactionsForSync: Transaction[];
  inlineReceiptBytes: number;
  offloadedReceiptCount: number;
}

/**
 * Ensures inline base64 receipt images in transactions never exceed the safe JSON payload ceiling.
 * Recent receipts stay inline up to `maxInlineReceiptBytes`; older oversized receipts are offloaded
 * to local receipt vault storage and stripped from the sync payload while keeping receiptFileName metadata.
 */
export function enforceInlineReceiptSyncBudget(
  transactions: readonly Transaction[],
  userId: string,
  maxInlineReceiptBytes = DEFAULT_MAX_INLINE_RECEIPT_BYTES
): ReceiptBudgetResult {
  let accumulatedBytes = 0;
  let offloadedReceiptCount = 0;

  // Prioritize keeping newest transactions' receipts inline
  const indexed = transactions.map((tx, idx) => ({ tx, idx }));
  const byNewest = [...indexed].sort((a, b) =>
    (b.tx.date || '').localeCompare(a.tx.date || '')
  );

  const offloadIndices = new Set<number>();
  for (const entry of byNewest) {
    const url = entry.tx.receiptImageDataUrl;
    if (!url) continue;
    const byteLen = url.length;
    if (accumulatedBytes + byteLen <= maxInlineReceiptBytes) {
      accumulatedBytes += byteLen;
    } else {
      safeWriteLocalReceipt(userId, entry.tx.id, url);
      offloadIndices.add(entry.idx);
      offloadedReceiptCount += 1;
    }
  }

  if (offloadedReceiptCount === 0) {
    return {
      transactionsForSync: transactions as Transaction[],
      inlineReceiptBytes: accumulatedBytes,
      offloadedReceiptCount: 0,
    };
  }

  const transactionsForSync = transactions.map((tx, idx) => {
    if (!offloadIndices.has(idx)) return tx;
    const { receiptImageDataUrl: _omitted, ...rest } = tx;
    return rest;
  });

  return {
    transactionsForSync,
    inlineReceiptBytes: accumulatedBytes,
    offloadedReceiptCount,
  };
}

/**
 * Rehydrates any receipts previously offloaded to the local receipt vault back into loaded transactions.
 */
export function rehydrateOffloadedReceipts(
  transactions: readonly Transaction[],
  userId: string
): Transaction[] {
  let changed = false;
  const hydrated = transactions.map((tx) => {
    if (tx.receiptImageDataUrl || !tx.receiptFileName) return tx;
    const cached = safeReadLocalReceipt(userId, tx.id);
    if (!cached) return tx;
    changed = true;
    return { ...tx, receiptImageDataUrl: cached };
  });
  return changed ? hydrated : (transactions as Transaction[]);
}
