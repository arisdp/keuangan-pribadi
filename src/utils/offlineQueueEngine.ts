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
const IDB_NAME = 'nw_offline_queue_db_v1';
const IDB_STORE = 'pending_transactions';
const IDB_RECORD_KEY = 'queue_snapshot';

function openOfflineQueueIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function persistOfflineQueueToIndexedDb(
  items: OfflineQueuedTransaction[]
): Promise<boolean> {
  const db = await openOfflineQueueIdb();
  if (!db) return false;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (items.length === 0) {
        store.delete(IDB_RECORD_KEY);
      } else {
        store.put(items, IDB_RECORD_KEY);
      }
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
    } catch {
      db.close();
      resolve(false);
    }
  });
}

export async function hydrateOfflineQueueFromIndexedDb(
  username?: string,
  storage?: StorageLike | null
): Promise<OfflineQueuedTransaction[]> {
  const localItems = loadOfflineTransactionQueue(undefined, storage);
  const db = await openOfflineQueueIdb();
  if (!db) {
    return username ? localItems.filter((item) => item.username === username) : localItems;
  }
  const idbItems = await new Promise<OfflineQueuedTransaction[]>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(IDB_RECORD_KEY);
      req.onsuccess = () => {
        db.close();
        resolve(Array.isArray(req.result) ? req.result : []);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });

  const mergedMap = new Map<string, OfflineQueuedTransaction>();
  for (const item of [...idbItems, ...localItems]) {
    if (item && typeof item.queueId === 'string' && item.payload && typeof item.payload.amount === 'number') {
      mergedMap.set(item.queueId, item);
    }
  }
  const merged = Array.from(mergedMap.values());
  if (merged.length > localItems.length) {
    saveOfflineTransactionQueue(merged, storage);
  }
  return username ? merged.filter((item) => item.username === username) : merged;
}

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
  if (!storage && typeof indexedDB !== 'undefined') {
    void persistOfflineQueueToIndexedDb(items || []);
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
