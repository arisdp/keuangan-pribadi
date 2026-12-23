import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearPendingSyncRecovery,
  evaluatePendingSyncRecovery,
  KEEPALIVE_SAFE_BYTE_LIMIT,
  loadPendingSyncRecovery,
  MAX_RECOVERY_AGE_MS,
  measureUtf8ByteLength,
  savePendingSyncRecovery,
  type RecoveryStorageLike,
} from './pendingSyncRecovery';

function createMemoryStorage(): RecoveryStorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('pendingSyncRecovery saves, isolates per userId, loads, and clears oversized tab-close payloads', async () => {
  const store = createMemoryStorage();
  const payload = {
    transactions: [{ id: 'tx-1', amount: 50_000 }],
    dirtyDomains: ['transactions'],
    expectedRevision: 7,
  };
  const byteLength = KEEPALIVE_SAFE_BYTE_LIMIT + 4096;

  assert.equal(measureUtf8ByteLength('halo dunia'), 10);
  const saved = savePendingSyncRecovery(
    {
      userId: 'user-a',
      expectedRevision: 7,
      dirtyDomains: ['transactions'],
      byteLength,
      syncBody: payload,
    },
    store
  );
  assert.equal(saved, true);

  const loadedA = await loadPendingSyncRecovery('user-a', store);
  assert.ok(loadedA);
  assert.equal(loadedA.expectedRevision, 7);
  assert.deepEqual(loadedA.dirtyDomains, ['transactions']);

  // Another user must never see user-a's staged recovery record
  const loadedB = await loadPendingSyncRecovery('user-b', store);
  assert.equal(loadedB, null);

  clearPendingSyncRecovery('user-a', store);
  assert.equal(await loadPendingSyncRecovery('user-a', store), null);
});

test('evaluatePendingSyncRecovery distinguishes replay, conflict, and expired records accurately', () => {
  const now = Date.parse('2026-12-23T09:00:00.000Z');
  const baseRecord = {
    userId: 'user-a',
    savedAt: '2026-12-23T08:55:00.000Z',
    expectedRevision: 10,
    dirtyDomains: ['transactions'],
    byteLength: 75_000,
    syncBody: { transactions: [] },
  };

  assert.equal(
    evaluatePendingSyncRecovery({ recovery: baseRecord, serverRevision: 10, nowMs: now }),
    'replay'
  );
  assert.equal(
    evaluatePendingSyncRecovery({ recovery: baseRecord, serverRevision: 12, nowMs: now }),
    'conflict'
  );
  assert.equal(
    evaluatePendingSyncRecovery({
      recovery: {
        ...baseRecord,
        savedAt: new Date(now - MAX_RECOVERY_AGE_MS - 1000).toISOString(),
      },
      serverRevision: 10,
      nowMs: now,
    }),
    'discard_expired'
  );
});
