import test from 'node:test';
import assert from 'node:assert/strict';
import {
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
