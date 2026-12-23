import test from 'node:test';
import assert from 'node:assert/strict';
import type { Transaction } from '../types';
import {
  bundleServerReceiptsForBackup,
  collectServerReceiptKeys,
  restoreBundledReceiptsFromBackup,
} from './backupReceiptBundler';

const SAMPLE_TXS: Transaction[] = [
  {
    id: 'tx-1',
    date: '2026-04-01',
    accountId: 'acc-1',
    type: 'expense',
    category: 'Makanan',
    description: 'Kopi Pagi',
    amount: 35_000,
    receiptStorageKey: 'rcpt_old_1',
    receiptStorageProvider: 'server_blob',
    receiptFileName: 'kopi.jpg',
  },
  {
    id: 'tx-2',
    date: '2026-04-02',
    accountId: 'acc-1',
    type: 'expense',
    category: 'Transportasi',
    description: 'Parkir',
    amount: 10_000,
    receiptStorageKey: 'rcpt_old_1',
    receiptStorageProvider: 'server_blob',
  },
  {
    id: 'tx-3',
    date: '2026-04-03',
    accountId: 'acc-1',
    type: 'expense',
    category: 'Belanja Bulanan',
    description: 'Minimarket',
    amount: 120_000,
    receiptStorageKey: 'rcpt_missing',
    receiptStorageProvider: 'server_blob',
  },
  {
    id: 'tx-4',
    date: '2026-04-04',
    accountId: 'acc-1',
    type: 'expense',
    category: 'Makanan',
    description: 'Inline receipt already embedded',
    amount: 20_000,
    receiptImageDataUrl: 'data:image/jpeg;base64,AAAA',
    receiptStorageProvider: 'inline_base64',
  },
];

test('bundleServerReceiptsForBackup deduplicates keys, embeds data URLs, and handles missing blobs gracefully', async () => {
  assert.deepEqual(collectServerReceiptKeys(SAMPLE_TXS), ['rcpt_old_1', 'rcpt_missing']);

  let fetchCalls = 0;
  const res = await bundleServerReceiptsForBackup(SAMPLE_TXS, async (key) => {
    fetchCalls += 1;
    if (key === 'rcpt_old_1') {
      return {
        storageKey: key,
        fileName: 'kopi.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 128,
        dataUrl: 'data:image/jpeg;base64,RkFLRV9KUEVH',
      };
    }
    throw new Error('Not found');
  });

  assert.equal(fetchCalls, 2);
  assert.equal(res.fetchedCount, 1);
  assert.deepEqual(res.failedKeys, ['rcpt_missing']);
  assert.equal(res.bundledReceipts['rcpt_old_1'].dataUrl, 'data:image/jpeg;base64,RkFLRV9KUEVH');
});

test('restoreBundledReceiptsFromBackup re-uploads deduplicated receipts to server and falls back to inline on upload failure', async () => {
  const bundled = {
    rcpt_old_1: {
      storageKey: 'rcpt_old_1',
      fileName: 'kopi.jpg',
      mimeType: 'image/jpeg',
      dataUrl: 'data:image/jpeg;base64,RkFLRV9KUEVH',
    },
  };

  let uploadCalls = 0;
  const reuploaded = await restoreBundledReceiptsFromBackup(SAMPLE_TXS, bundled, async (payload) => {
    uploadCalls += 1;
    return {
      storageKey: 'rcpt_new_server_99',
      provider: 'server_blob',
      fileName: payload.fileName || 'kopi.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 128,
    };
  });

  assert.equal(uploadCalls, 1, 'Duplicate old storage key must only upload once');
  assert.equal(reuploaded.reuploadedCount, 1);
  assert.equal(reuploaded.inlineFallbackCount, 0);
  assert.equal(reuploaded.transactions[0].receiptStorageKey, 'rcpt_new_server_99');
  assert.equal(reuploaded.transactions[1].receiptStorageKey, 'rcpt_new_server_99');
  assert.equal(reuploaded.transactions[0].receiptImageDataUrl, undefined);

  // Offline / upload error fallback preserves image inline instead of losing receipt
  const fallbackRes = await restoreBundledReceiptsFromBackup(SAMPLE_TXS, bundled, async () => {
    throw new Error('Offline');
  });
  assert.equal(fallbackRes.reuploadedCount, 0);
  assert.equal(fallbackRes.inlineFallbackCount, 2);
  assert.equal(
    fallbackRes.transactions[0].receiptImageDataUrl,
    'data:image/jpeg;base64,RkFLRV9KUEVH'
  );
  assert.equal(fallbackRes.transactions[0].receiptStorageProvider, 'inline_base64');
  assert.equal(fallbackRes.transactions[0].receiptStorageKey, undefined);
});
