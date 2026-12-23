import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearAiClientCacheForUser,
  readAiClientCache,
  setAiClientCacheUserScope,
  writeAiClientCache,
} from './aiClientCache';
import {
  clearUserBrowserCaches,
  readScopedLocalStorage,
  resolveUserStorageScope,
  writeScopedLocalStorage,
} from './userStorageScope';

function installMockLocalStorage() {
  const store = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };

  const globalRecord = globalThis as unknown as { window?: { localStorage: Storage } };
  const prevWindow = globalRecord.window;
  globalRecord.window = { localStorage: storage };

  return {
    store,
    restore() {
      setAiClientCacheUserScope(null);
      globalRecord.window = prevWindow;
    },
  };
}

test('aiClientCache strictly isolates cached AI summaries per userId and purges legacy unscoped keys', () => {
  const mock = installMockLocalStorage();
  try {
    // Seed a legacy unscoped key from older versions
    mock.store.set(
      'nw_ai_cache_v1:ai-financial-insights',
      JSON.stringify({ hash: 'abc', savedAt: Date.now(), data: { secret: 'legacy' } })
    );

    // Without an active user scope, cache reads return null and writes are ignored
    setAiClientCacheUserScope(null);
    writeAiClientCache('ai-financial-insights', { total: 100 }, { summary: 'unscoped' });
    assert.equal(readAiClientCache('ai-financial-insights', { total: 100 }), null);
    assert.equal(mock.store.has('nw_ai_cache_v1:ai-financial-insights'), false);

    // User A writes AI cache
    setAiClientCacheUserScope('user-alpha');
    writeAiClientCache('ai-financial-insights', { total: 100 }, { summary: 'Milik Alpha' });
    assert.deepEqual(readAiClientCache('ai-financial-insights', { total: 100 }), {
      summary: 'Milik Alpha',
    });

    // Switch to User B with the exact same payload hash -> MUST NOT read User A's summary
    setAiClientCacheUserScope('user-beta');
    assert.equal(readAiClientCache('ai-financial-insights', { total: 100 }), null);
    writeAiClientCache('ai-financial-insights', { total: 100 }, { summary: 'Milik Beta' });
    assert.deepEqual(readAiClientCache('ai-financial-insights', { total: 100 }), {
      summary: 'Milik Beta',
    });

    // Clearing User A removes only User A keys while leaving User B intact
    clearAiClientCacheForUser('user-alpha');
    setAiClientCacheUserScope('user-alpha');
    assert.equal(readAiClientCache('ai-financial-insights', { total: 100 }), null);
    setAiClientCacheUserScope('user-beta');
    assert.deepEqual(readAiClientCache('ai-financial-insights', { total: 100 }), {
      summary: 'Milik Beta',
    });
  } finally {
    mock.restore();
  }
});

test('userStorageScope migrates legacy username keys to userId and isolates logout cleanup per user', () => {
  const mock = installMockLocalStorage();
  try {
    assert.equal(
      resolveUserStorageScope({ uid: 'user-123', username: 'budi' }),
      'user-123'
    );
    assert.equal(resolveUserStorageScope({ username: 'budi' }), 'budi');

    // Legacy key written under username migrates cleanly to uid
    mock.store.set('fin_ui_mode_budi', 'advanced');
    const migrated = readScopedLocalStorage('fin_ui_mode_', 'user-123', 'budi');
    assert.equal(migrated, 'advanced');
    assert.equal(mock.store.get('fin_ui_mode_user-123'), 'advanced');
    assert.equal(mock.store.has('fin_ui_mode_budi'), false);

    // Another user's preferences & offloaded receipts exist in the same browser
    writeScopedLocalStorage('fin_ui_mode_', 'user-999', 'personal');
    mock.store.set('nw_receipt_vault_v1:user-123:tx-1', 'data:image/png;base64,AAA');
    mock.store.set('nw_receipt_vault_v1:user-999:tx-2', 'data:image/png;base64,BBB');

    // Logout cleanup for user-123 clears only user-123 data
    clearUserBrowserCaches('user-123', 'budi');
    assert.equal(mock.store.has('fin_ui_mode_user-123'), false);
    assert.equal(mock.store.has('nw_receipt_vault_v1:user-123:tx-1'), false);
    assert.equal(mock.store.get('fin_ui_mode_user-999'), 'personal');
    assert.equal(mock.store.get('nw_receipt_vault_v1:user-999:tx-2'), 'data:image/png;base64,BBB');
  } finally {
    mock.restore();
  }
});
