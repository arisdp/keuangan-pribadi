import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearOfflineQueueForUser,
  enqueueOfflineTransaction,
  flushOfflineTransactionQueue,
  hydrateOfflineQueueFromIndexedDb,
  loadOfflineTransactionQueue,
  type StorageLike,
} from './offlineQueueEngine';

function createMemoryStorage(): StorageLike {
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

test('offlineQueueEngine enqueues, hydrates safely without IndexedDB, and flushes per user', async () => {
  const store = createMemoryStorage();
  enqueueOfflineTransaction(
    'ariesD',
    {
      date: '2026-12-21',
      type: 'expense',
      category: 'Makan & Minum',
      amount: 25_000,
      description: 'Kopi harian',
      accountId: 'acc-1',
    },
    store
  );
  enqueueOfflineTransaction(
    'otherUser',
    {
      date: '2026-12-21',
      type: 'expense',
      category: 'Transportasi',
      amount: 50_000,
      description: 'Bensin',
      accountId: 'acc-2',
    },
    store
  );

  const hydrated = await hydrateOfflineQueueFromIndexedDb('ariesD', store);
  assert.equal(hydrated.length, 1);
  assert.equal(hydrated[0].payload.amount, 25_000);

  const flushed = flushOfflineTransactionQueue('ariesD', () => true, store);
  assert.equal(flushed.flushedCount, 1);
  assert.equal(flushed.remainingCount, 0);
  assert.equal(loadOfflineTransactionQueue('otherUser', store).length, 1);
});

test('offlineQueueEngine isolates storage keys per userId, migrates legacy v1 entries, and wipes only logged-out user', () => {
  const store = createMemoryStorage();

  // Seed legacy v1 global array with two different users
  store.setItem(
    'fin_offline_tx_queue_v1',
    JSON.stringify([
      {
        queueId: 'legacy-1',
        queuedAt: '2026-12-20T00:00:00.000Z',
        username: 'ariesD',
        payload: {
          date: '2026-12-20',
          type: 'expense',
          category: 'Makanan',
          amount: 15_000,
          description: 'Sarapan lama',
          accountId: 'acc-1',
        },
      },
      {
        queueId: 'legacy-2',
        queuedAt: '2026-12-20T00:00:00.000Z',
        username: 'budi',
        payload: {
          date: '2026-12-20',
          type: 'expense',
          category: 'Makanan',
          amount: 30_000,
          description: 'Makan siang budi',
          accountId: 'acc-2',
        },
      },
    ])
  );

  // Loading with immutable userId + legacyUsername migrates ONLY ariesD's entry into scoped v2 key
  const migratedA = loadOfflineTransactionQueue('user-uid-aries', store, 'ariesD');
  assert.equal(migratedA.length, 1);
  assert.equal(migratedA[0].payload.amount, 15_000);
  assert.ok(store.getItem('fin_offline_tx_queue_v2:user-uid-aries'));

  // Logout wipe for user-uid-aries clears user A without touching budi's legacy entry
  clearOfflineQueueForUser('user-uid-aries', 'ariesD', store);
  assert.equal(loadOfflineTransactionQueue('user-uid-aries', store, 'ariesD').length, 0);
  assert.equal(loadOfflineTransactionQueue('user-uid-budi', store, 'budi').length, 1);
});
