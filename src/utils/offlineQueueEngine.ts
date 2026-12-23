import { Transaction } from '../types';

export interface OfflineQueuedTransaction {
  queueId: string;
  queuedAt: string;
  username: string;
  userScope?: string;
  payload: Omit<Transaction, 'id'>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const LEGACY_OFFLINE_QUEUE_STORAGE_KEY = 'fin_offline_tx_queue_v1';
const SCOPED_OFFLINE_QUEUE_PREFIX = 'fin_offline_tx_queue_v2:';
const IDB_NAME = 'nw_offline_queue_db_v1';
const IDB_STORE = 'pending_transactions';
const LEGACY_IDB_RECORD_KEY = 'queue_snapshot';

function buildScopedStorageKey(userScope: string): string {
  return `${SCOPED_OFFLINE_QUEUE_PREFIX}${userScope.trim()}`;
}

function buildScopedIdbKey(userScope: string): string {
  return `${LEGACY_IDB_RECORD_KEY}:${userScope.trim()}`;
}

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

function parseValidQueueArray(raw: unknown): OfflineQueuedTransaction[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is OfflineQueuedTransaction =>
      Boolean(
        item &&
          typeof item.queueId === 'string' &&
          item.payload &&
          typeof item.payload.amount === 'number'
      )
  );
}

function resolveStorage(customStorage?: StorageLike | null): StorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

function readLegacyQueueItems(store: StorageLike): OfflineQueuedTransaction[] {
  try {
    const raw = store.getItem(LEGACY_OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    return parseValidQueueArray(JSON.parse(raw));
  } catch {
    return [];
  }
}

function writeLegacyQueueItems(store: StorageLike, items: OfflineQueuedTransaction[]): void {
  try {
    if (items.length === 0) {
      store.removeItem(LEGACY_OFFLINE_QUEUE_STORAGE_KEY);
    } else {
      store.setItem(LEGACY_OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota errors safely
  }
}

/**
 * Migrates any legacy `fin_offline_tx_queue_v1` rows owned by `userScope` (or `legacyUsername`)
 * into the user-isolated `fin_offline_tx_queue_v2:<userScope>` key without disturbing other users.
 */
function migrateLegacyEntriesForScope(
  userScope: string,
  store: StorageLike,
  legacyUsername?: string | null
): OfflineQueuedTransaction[] {
  const cleanScope = userScope.trim();
  const cleanLegacy = typeof legacyUsername === 'string' ? legacyUsername.trim() : '';
  const matchKeys = new Set([cleanScope, cleanLegacy].filter(Boolean));
  if (matchKeys.size === 0) return [];

  const legacyAll = readLegacyQueueItems(store);
  if (legacyAll.length === 0) return [];

  const matched: OfflineQueuedTransaction[] = [];
  const untouched: OfflineQueuedTransaction[] = [];
  for (const item of legacyAll) {
    if (matchKeys.has(item.userScope || '') || matchKeys.has(item.username || '')) {
      matched.push({ ...item, userScope: cleanScope });
    } else {
      untouched.push(item);
    }
  }
  if (matched.length > 0) {
    writeLegacyQueueItems(store, untouched);
  }
  return matched;
}

export async function persistOfflineQueueToIndexedDb(
  items: OfflineQueuedTransaction[],
  userScope?: string
): Promise<boolean> {
  const db = await openOfflineQueueIdb();
  if (!db) return false;
  const recordKey =
    typeof userScope === 'string' && userScope.trim()
      ? buildScopedIdbKey(userScope)
      : LEGACY_IDB_RECORD_KEY;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      const store = tx.objectStore(IDB_STORE);
      if (items.length === 0) {
        store.delete(recordKey);
      } else {
        store.put(items, recordKey);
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
  userScope?: string,
  storage?: StorageLike | null,
  legacyUsername?: string | null
): Promise<OfflineQueuedTransaction[]> {
  const cleanScope = typeof userScope === 'string' ? userScope.trim() : '';
  const localItems = loadOfflineTransactionQueue(cleanScope || undefined, storage, legacyUsername);
  const db = await openOfflineQueueIdb();
  if (!db) {
    return localItems;
  }

  const readKey = cleanScope ? buildScopedIdbKey(cleanScope) : LEGACY_IDB_RECORD_KEY;
  const idbItems = await new Promise<OfflineQueuedTransaction[]>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(readKey);
      req.onsuccess = () => {
        db.close();
        resolve(parseValidQueueArray(req.result));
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
    mergedMap.set(item.queueId, cleanScope ? { ...item, userScope: cleanScope } : item);
  }
  const merged = Array.from(mergedMap.values());
  if (merged.length > localItems.length && cleanScope) {
    saveScopedOfflineQueue(cleanScope, merged, storage);
  }
  return merged;
}

function saveScopedOfflineQueue(
  userScope: string,
  items: OfflineQueuedTransaction[],
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  const cleanScope = userScope.trim();
  if (!store || !cleanScope) return;
  const key = buildScopedStorageKey(cleanScope);
  try {
    if (items.length === 0) {
      store.removeItem(key);
    } else {
      store.setItem(key, JSON.stringify(items));
    }
  } catch {
    // Ignore storage quota issues safely
  }
  if (!storage && typeof indexedDB !== 'undefined') {
    void persistOfflineQueueToIndexedDb(items, cleanScope);
  }
}

export function loadOfflineTransactionQueue(
  userScope?: string,
  storage?: StorageLike | null,
  legacyUsername?: string | null
): OfflineQueuedTransaction[] {
  const store = resolveStorage(storage);
  if (!store) return [];

  const cleanScope = typeof userScope === 'string' ? userScope.trim() : '';
  if (!cleanScope) {
    return readLegacyQueueItems(store);
  }

  try {
    const scopedRaw = store.getItem(buildScopedStorageKey(cleanScope));
    const scopedItems = scopedRaw ? parseValidQueueArray(JSON.parse(scopedRaw)) : [];
    const migrated = migrateLegacyEntriesForScope(cleanScope, store, legacyUsername);
    if (migrated.length === 0) {
      return scopedItems;
    }
    const mergedMap = new Map<string, OfflineQueuedTransaction>();
    for (const item of [...migrated, ...scopedItems]) {
      mergedMap.set(item.queueId, { ...item, userScope: cleanScope });
    }
    const merged = Array.from(mergedMap.values());
    saveScopedOfflineQueue(cleanScope, merged, storage);
    return merged;
  } catch {
    return [];
  }
}

export function saveOfflineTransactionQueue(
  items: OfflineQueuedTransaction[],
  storage?: StorageLike | null,
  userScope?: string
): void {
  if (typeof userScope === 'string' && userScope.trim()) {
    saveScopedOfflineQueue(userScope, items, storage);
    return;
  }
  const store = resolveStorage(storage);
  if (!store) return;
  writeLegacyQueueItems(store, items || []);
  if (!storage && typeof indexedDB !== 'undefined') {
    void persistOfflineQueueToIndexedDb(items || []);
  }
}

export function enqueueOfflineTransaction(
  userScope: string,
  payload: Omit<Transaction, 'id'>,
  storage?: StorageLike | null,
  legacyUsername?: string | null
): OfflineQueuedTransaction {
  const cleanScope = userScope.trim();
  const existing = loadOfflineTransactionQueue(cleanScope, storage, legacyUsername);
  const entry: OfflineQueuedTransaction = {
    queueId: `offq-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    queuedAt: new Date().toISOString(),
    username: (legacyUsername && legacyUsername.trim()) || cleanScope,
    userScope: cleanScope,
    payload,
  };
  saveScopedOfflineQueue(cleanScope, [...existing, entry], storage);
  return entry;
}

export function removeOfflineQueuedTransaction(
  queueId: string,
  storage?: StorageLike | null,
  userScope?: string
): OfflineQueuedTransaction[] {
  if (typeof userScope === 'string' && userScope.trim()) {
    const existing = loadOfflineTransactionQueue(userScope, storage);
    const next = existing.filter((item) => item.queueId !== queueId);
    saveScopedOfflineQueue(userScope, next, storage);
    return next;
  }
  const all = loadOfflineTransactionQueue(undefined, storage);
  const next = all.filter((item) => item.queueId !== queueId);
  saveOfflineTransactionQueue(next, storage);
  return next;
}

export function flushOfflineTransactionQueue(
  userScope: string,
  commitFn: (payload: Omit<Transaction, 'id'>) => boolean,
  storage?: StorageLike | null,
  legacyUsername?: string | null
): { flushedCount: number; remainingCount: number } {
  const cleanScope = userScope.trim();
  const queued = loadOfflineTransactionQueue(cleanScope, storage, legacyUsername);
  const remaining: OfflineQueuedTransaction[] = [];
  let flushedCount = 0;

  for (const item of queued) {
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

  saveScopedOfflineQueue(cleanScope, remaining, storage);
  return { flushedCount, remainingCount: remaining.length };
}

/**
 * Purges a user's isolated offline queue from both localStorage and IndexedDB on logout
 * without touching any other user's offline queue in the same browser.
 */
export function clearOfflineQueueForUser(
  userScope: string | null | undefined,
  legacyUsername?: string | null,
  storage?: StorageLike | null
): void {
  const store = resolveStorage(storage);
  const scopes = Array.from(
    new Set(
      [userScope, legacyUsername]
        .map((s) => (typeof s === 'string' ? s.trim() : ''))
        .filter((s) => s.length > 0)
    )
  );
  if (scopes.length === 0) return;

  if (store) {
    for (const scope of scopes) {
      try {
        store.removeItem(buildScopedStorageKey(scope));
      } catch {
        // Ignore storage errors cleanly
      }
    }
    const legacyAll = readLegacyQueueItems(store);
    if (legacyAll.length > 0) {
      const scopeSet = new Set(scopes);
      const filtered = legacyAll.filter(
        (item) => !scopeSet.has(item.userScope || '') && !scopeSet.has(item.username || '')
      );
      if (filtered.length !== legacyAll.length) {
        writeLegacyQueueItems(store, filtered);
      }
    }
  }

  if (!storage && typeof indexedDB !== 'undefined') {
    for (const scope of scopes) {
      void persistOfflineQueueToIndexedDb([], scope);
    }
  }
}
