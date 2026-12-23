export interface PendingSyncRecoveryRecord {
  userId: string;
  savedAt: string;
  expectedRevision: number | null;
  dirtyDomains: string[];
  byteLength: number;
  syncBody: Record<string, unknown>;
}

export interface RecoveryStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const KEEPALIVE_SAFE_BYTE_LIMIT = 60_000;
export const MAX_LOCAL_RECOVERY_BYTES = 1_500_000;
export const MAX_RECOVERY_AGE_MS = 7 * 24 * 60 * 60 * 1000;

const RECOVERY_STORAGE_PREFIX = 'nw_pending_sync_recovery_v1:';
const RECOVERY_IDB_NAME = 'nw_pending_sync_recovery_db_v1';
const RECOVERY_IDB_STORE = 'pending_sync_records';

function buildRecoveryKey(userId: string): string {
  return `${RECOVERY_STORAGE_PREFIX}${userId.trim()}`;
}

function resolveStorage(customStorage?: RecoveryStorageLike | null): RecoveryStorageLike | null {
  if (customStorage) return customStorage;
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return null;
}

function openRecoveryIdb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(RECOVERY_IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(RECOVERY_IDB_STORE)) {
          db.createObjectStore(RECOVERY_IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeRecoveryToIdb(
  userId: string,
  record: PendingSyncRecoveryRecord | null
): Promise<boolean> {
  const db = await openRecoveryIdb();
  if (!db) return false;
  const key = userId.trim();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(RECOVERY_IDB_STORE, 'readwrite');
      const store = tx.objectStore(RECOVERY_IDB_STORE);
      if (record === null) {
        store.delete(key);
      } else {
        store.put(record, key);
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

async function readRecoveryFromIdb(userId: string): Promise<PendingSyncRecoveryRecord | null> {
  const db = await openRecoveryIdb();
  if (!db) return null;
  const key = userId.trim();
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(RECOVERY_IDB_STORE, 'readonly');
      const req = tx.objectStore(RECOVERY_IDB_STORE).get(key);
      req.onsuccess = () => {
        db.close();
        const res = req.result;
        if (
          res &&
          typeof res === 'object' &&
          typeof res.userId === 'string' &&
          res.syncBody &&
          typeof res.syncBody === 'object'
        ) {
          resolve(res as PendingSyncRecoveryRecord);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export function measureUtf8ByteLength(serialized: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(serialized).length;
  }
  return serialized.length;
}

/**
 * Persists an unsent tab-close sync payload when its size exceeds the browser 60 KB
 * `fetch(..., { keepalive: true })` limit so changes survive browser teardown and can
 * be cleanly replayed or reconciled on the next session open.
 */
export function savePendingSyncRecovery(
  record: Omit<PendingSyncRecoveryRecord, 'savedAt'> & { savedAt?: string },
  storage?: RecoveryStorageLike | null
): boolean {
  const cleanUserId = record.userId.trim();
  if (!cleanUserId) return false;

  const fullRecord: PendingSyncRecoveryRecord = {
    ...record,
    userId: cleanUserId,
    savedAt: record.savedAt || new Date().toISOString(),
  };

  let persistedSync = false;
  const store = resolveStorage(storage);
  if (store && fullRecord.byteLength <= MAX_LOCAL_RECOVERY_BYTES) {
    try {
      store.setItem(buildRecoveryKey(cleanUserId), JSON.stringify(fullRecord));
      persistedSync = true;
    } catch {
      // Fall through to IndexedDB best-effort persistence
    }
  }

  if (!storage && typeof indexedDB !== 'undefined') {
    void writeRecoveryToIdb(cleanUserId, fullRecord);
  }
  return persistedSync;
}

export async function loadPendingSyncRecovery(
  userId: string,
  storage?: RecoveryStorageLike | null
): Promise<PendingSyncRecoveryRecord | null> {
  const cleanUserId = userId.trim();
  if (!cleanUserId) return null;

  const store = resolveStorage(storage);
  if (store) {
    try {
      const raw = store.getItem(buildRecoveryKey(cleanUserId));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PendingSyncRecoveryRecord>;
        if (
          parsed &&
          parsed.userId === cleanUserId &&
          parsed.syncBody &&
          typeof parsed.syncBody === 'object'
        ) {
          return parsed as PendingSyncRecoveryRecord;
        }
      }
    } catch {
      // Ignore malformed local entry and fall back to IDB
    }
  }

  if (!storage && typeof indexedDB !== 'undefined') {
    return readRecoveryFromIdb(cleanUserId);
  }
  return null;
}

export function clearPendingSyncRecovery(
  userId: string | null | undefined,
  storage?: RecoveryStorageLike | null
): void {
  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!cleanUserId) return;

  const store = resolveStorage(storage);
  if (store) {
    try {
      store.removeItem(buildRecoveryKey(cleanUserId));
    } catch {
      // Ignore storage errors cleanly
    }
  }

  if (!storage && typeof indexedDB !== 'undefined') {
    void writeRecoveryToIdb(cleanUserId, null);
  }
}

export type PendingRecoveryDecision = 'discard_expired' | 'replay' | 'conflict';

/**
 * Pure decision policy for replaying a deferred oversized tab-close sync payload after
 * the next session hydrates from PostgreSQL.
 */
export function evaluatePendingSyncRecovery(params: {
  recovery: PendingSyncRecoveryRecord;
  serverRevision: number | null;
  nowMs?: number;
}): PendingRecoveryDecision {
  const nowMs = params.nowMs ?? Date.now();
  const savedMs = Date.parse(params.recovery.savedAt);
  if (!Number.isFinite(savedMs) || nowMs - savedMs > MAX_RECOVERY_AGE_MS) {
    return 'discard_expired';
  }

  if (
    typeof params.serverRevision === 'number' &&
    typeof params.recovery.expectedRevision === 'number' &&
    params.serverRevision > params.recovery.expectedRevision
  ) {
    return 'conflict';
  }

  return 'replay';
}
