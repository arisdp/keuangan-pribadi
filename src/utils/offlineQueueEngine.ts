import { Transaction } from '../types';

export interface OfflineQueuedTransaction {
  queueId: string;
  queuedAt: string;
  username: string;
  payload: Omit<Transaction, 'id'>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const OFFLINE_QUEUE_STORAGE_KEY = 'fin_offline_tx_queue_v1';

function resolveStorage(customStorage?: StorageLike | null): StorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

export function loadOfflineTransactionQueue(
  username?: string,
  storage?: StorageLike | null
): OfflineQueuedTransaction[] {
  const store = resolveStorage(storage);
  if (!store) return [];
  try {
    const raw = store.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid = parsed.filter(
      (item): item is OfflineQueuedTransaction =>
        Boolean(item && typeof item.queueId === 'string' && item.payload && typeof item.payload.amount === 'number')
    );
    return username ? valid.filter((item) => item.username === username) : valid;
  } catch {
    return [];
  }
}

export function saveOfflineTransactionQueue(
  items: OfflineQueuedTransaction[],
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  if (!store) return;
  try {
    if (!items || items.length === 0) {
      store.removeItem(OFFLINE_QUEUE_STORAGE_KEY);
    } else {
      store.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota issues safely
  }
}

export function enqueueOfflineTransaction(
  username: string,
  payload: Omit<Transaction, 'id'>,
  storage?: StorageLike | null
): OfflineQueuedTransaction {
  const all = loadOfflineTransactionQueue(undefined, storage);
  const entry: OfflineQueuedTransaction = {
    queueId: `offq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    queuedAt: new Date().toISOString(),
    username,
    payload,
  };
  saveOfflineTransactionQueue([...all, entry], storage);
  return entry;
}

export function removeOfflineQueuedTransaction(
  queueId: string,
  storage?: StorageLike | null
): OfflineQueuedTransaction[] {
  const all = loadOfflineTransactionQueue(undefined, storage);
  const next = all.filter((item) => item.queueId !== queueId);
  saveOfflineTransactionQueue(next, storage);
  return next;
}

export function flushOfflineTransactionQueue(
  username: string,
  commitFn: (payload: Omit<Transaction, 'id'>) => boolean,
  storage?: StorageLike | null
): { flushedCount: number; remainingCount: number } {
  const all = loadOfflineTransactionQueue(undefined, storage);
  const remaining: OfflineQueuedTransaction[] = [];
  let flushedCount = 0;

  for (const item of all) {
    if (item.username !== username) {
      remaining.push(item);
      continue;
    }
    try {
      const ok = commitFn(item.payload);
      if (ok) {
        flushedCount += 1;
      } else {
        remaining.push(item);
      }
    } catch {
      remaining.push(item);
    }
  }

  saveOfflineTransactionQueue(remaining, storage);
  const remainingForUser = remaining.filter((i) => i.username === username).length;
  return { flushedCount, remainingCount: remainingForUser };
}
