import test from 'node:test';
import assert from 'node:assert/strict';
import {
  enqueueOfflineTransaction,
  flushOfflineTransactionQueue,
  loadOfflineTransactionQueue,
  StorageLike,
} from './offlineQueueEngine';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('offlineQueueEngine queues transactions per user and flushes cleanly when back online', () => {
  const store = createMemoryStorage();
  enqueueOfflineTransaction(
    'ardian',
    {
      date: '2026-05-12',
      accountId: 'acc-1',
      type: 'expense',
      category: 'Makanan & Minuman',
      description: 'Kopi Parkir Basement',
      amount: 35_000,
    },
    store
  );
  enqueueOfflineTransaction(
    'otheruser',
    {
      date: '2026-05-12',
      accountId: 'acc-2',
      type: 'expense',
      category: 'Transportasi',
      description: 'Parkir',
      amount: 10_000,
    },
    store
  );

  assert.equal(loadOfflineTransactionQueue('ardian', store).length, 1);
  assert.equal(loadOfflineTransactionQueue('otheruser', store).length, 1);

  const committed: string[] = [];
  const res = flushOfflineTransactionQueue(
    'ardian',
    (payload) => {
      committed.push(payload.description);
      return true;
    },
    store
  );

  assert.equal(res.flushedCount, 1);
  assert.equal(res.remainingCount, 0);
  assert.deepEqual(committed, ['Kopi Parkir Basement']);
  assert.equal(loadOfflineTransactionQueue('ardian', store).length, 0);
  assert.equal(loadOfflineTransactionQueue('otheruser', store).length, 1);
});
