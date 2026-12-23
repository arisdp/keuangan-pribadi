import type { Transaction } from '../types';
import {
  fetchReceiptPostgres,
  uploadReceiptPostgres,
  type UploadedReceiptResult,
} from '../api/receiptsApi';

export interface BundledReceiptAttachment {
  storageKey: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
}

export type FetchReceiptFn = (storageKey: string) => Promise<{
  storageKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
}>;

export type UploadReceiptFn = (payload: {
  dataUrl: string;
  fileName?: string;
  transactionId?: string;
}) => Promise<UploadedReceiptResult>;

export function collectServerReceiptKeys(transactions: Transaction[]): string[] {
  const keys = new Set<string>();
  for (const tx of transactions) {
    if (
      typeof tx.receiptStorageKey === 'string' &&
      tx.receiptStorageKey.trim().length > 0 &&
      (tx.receiptStorageProvider === 'server_blob' || !tx.receiptImageDataUrl)
    ) {
      keys.add(tx.receiptStorageKey.trim());
    }
  }
  return Array.from(keys);
}

/**
 * Fetches server-stored receipt attachments referenced by `transactions` so encrypted
 * backup files are fully self-contained across accounts and server migrations.
 */
export async function bundleServerReceiptsForBackup(
  transactions: Transaction[],
  fetchFn: FetchReceiptFn = fetchReceiptPostgres,
  concurrency = 4
): Promise<{
  bundledReceipts: Record<string, BundledReceiptAttachment>;
  fetchedCount: number;
  failedKeys: string[];
}> {
  const keys = collectServerReceiptKeys(transactions);
  const bundledReceipts: Record<string, BundledReceiptAttachment> = {};
  const failedKeys: string[] = [];

  if (keys.length === 0) {
    return { bundledReceipts, fetchedCount: 0, failedKeys };
  }

  let cursor = 0;
  const workerCount = Math.max(1, Math.min(concurrency, keys.length));
  const workers = Array.from({ length: workerCount }, async () => {
    while (cursor < keys.length) {
      const idx = cursor;
      cursor += 1;
      const key = keys[idx];
      try {
        const fetched = await fetchFn(key);
        if (fetched && typeof fetched.dataUrl === 'string' && fetched.dataUrl.startsWith('data:')) {
          bundledReceipts[key] = {
            storageKey: key,
            fileName: fetched.fileName || 'struk.jpg',
            mimeType: fetched.mimeType || 'image/jpeg',
            dataUrl: fetched.dataUrl,
          };
        } else {
          failedKeys.push(key);
        }
      } catch {
        failedKeys.push(key);
      }
    }
  });

  await Promise.all(workers);

  return {
    bundledReceipts,
    fetchedCount: Object.keys(bundledReceipts).length,
    failedKeys,
  };
}

/**
 * Re-uploads bundled receipt attachments to the active account's `/api/db/receipts`
 * store on backup restore and rewrites each transaction's `receiptStorageKey`.
 * Falls back cleanly to inline `receiptImageDataUrl` if server upload is unavailable.
 */
export async function restoreBundledReceiptsFromBackup(
  transactions: Transaction[],
  bundledReceipts: Record<string, BundledReceiptAttachment> | undefined | null,
  uploadFn: UploadReceiptFn = uploadReceiptPostgres
): Promise<{
  transactions: Transaction[];
  reuploadedCount: number;
  inlineFallbackCount: number;
}> {
  if (
    !Array.isArray(transactions) ||
    !bundledReceipts ||
    typeof bundledReceipts !== 'object' ||
    Object.keys(bundledReceipts).length === 0
  ) {
    return { transactions, reuploadedCount: 0, inlineFallbackCount: 0 };
  }

  const uploadedKeyMap = new Map<string, { storageKey: string; fileName: string }>();
  const failedUploadKeys = new Set<string>();
  let reuploadedCount = 0;
  let inlineFallbackCount = 0;

  const nextTransactions: Transaction[] = [];

  for (const tx of transactions) {
    const oldKey = typeof tx.receiptStorageKey === 'string' ? tx.receiptStorageKey.trim() : '';
    const bundled = oldKey ? bundledReceipts[oldKey] : undefined;
    if (!oldKey || !bundled || typeof bundled.dataUrl !== 'string' || !bundled.dataUrl.startsWith('data:')) {
      nextTransactions.push(tx);
      continue;
    }

    const cachedUpload = uploadedKeyMap.get(oldKey);
    if (cachedUpload) {
      nextTransactions.push({
        ...tx,
        receiptStorageKey: cachedUpload.storageKey,
        receiptStorageProvider: 'server_blob',
        receiptFileName: tx.receiptFileName || cachedUpload.fileName,
        receiptImageDataUrl: undefined,
      });
      continue;
    }

    if (!failedUploadKeys.has(oldKey)) {
      try {
        const uploaded = await uploadFn({
          dataUrl: bundled.dataUrl,
          fileName: tx.receiptFileName || bundled.fileName,
          transactionId: tx.id,
        });
        if (uploaded && uploaded.storageKey) {
          uploadedKeyMap.set(oldKey, {
            storageKey: uploaded.storageKey,
            fileName: uploaded.fileName || bundled.fileName,
          });
          reuploadedCount += 1;
          nextTransactions.push({
            ...tx,
            receiptStorageKey: uploaded.storageKey,
            receiptStorageProvider: 'server_blob',
            receiptFileName: tx.receiptFileName || uploaded.fileName || bundled.fileName,
            receiptImageDataUrl: undefined,
          });
          continue;
        }
      } catch {
        failedUploadKeys.add(oldKey);
      }
    }

    inlineFallbackCount += 1;
    nextTransactions.push({
      ...tx,
      receiptImageDataUrl: bundled.dataUrl,
      receiptStorageKey: undefined,
      receiptStorageProvider: 'inline_base64',
      receiptFileName: tx.receiptFileName || bundled.fileName,
    });
  }

  return {
    transactions: nextTransactions,
    reuploadedCount,
    inlineFallbackCount,
  };
}
