import { Transaction } from '../types';

export const MAX_RECOMMENDED_INLINE_RECEIPT_BYTES = 150 * 1024; // 150 KB

export interface ReceiptBloatAuditReport {
  totalAttachedReceipts: number;
  inlineBase64Count: number;
  objectStorageCount: number;
  estimatedInlineBytes: number;
  oversizedTransactionIds: string[];
  needsObjectStorageMigration: boolean;
}

function estimateBase64DataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const base64Body = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.floor((base64Body.length * 3) / 4);
}

/**
 * Generates a deterministic, tenant-scoped object storage key for Cloudflare R2 / AWS S3.
 */
export function buildReceiptObjectStorageKey(
  userId: string,
  transactionId: string,
  fileName: string
): string {
  const safeUser = userId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeTx = transactionId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeFile = (fileName || 'receipt.jpg').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80);
  return `receipts/${safeUser}/${safeTx}/${safeFile}`;
}

/**
 * Audits transactions for oversized Base64 receipt payloads stored directly in SQL
 * so teams can migrate heavy attachments cleanly to Object Storage (R2/S3).
 */
export function auditInlineBase64ReceiptBloat(
  transactions: Transaction[],
  maxInlineBytes: number = MAX_RECOMMENDED_INLINE_RECEIPT_BYTES
): ReceiptBloatAuditReport {
  let inlineBase64Count = 0;
  let objectStorageCount = 0;
  let estimatedInlineBytes = 0;
  const oversizedTransactionIds: string[] = [];

  for (const tx of transactions || []) {
    if (tx.receiptStorageKey && tx.receiptStorageProvider && tx.receiptStorageProvider !== 'inline_base64') {
      objectStorageCount += 1;
      continue;
    }
    if (tx.receiptImageDataUrl) {
      inlineBase64Count += 1;
      const bytes = estimateBase64DataUrlBytes(tx.receiptImageDataUrl);
      estimatedInlineBytes += bytes;
      if (bytes > maxInlineBytes) {
        oversizedTransactionIds.push(tx.id);
      }
    }
  }

  return {
    totalAttachedReceipts: inlineBase64Count + objectStorageCount,
    inlineBase64Count,
    objectStorageCount,
    estimatedInlineBytes,
    oversizedTransactionIds,
    needsObjectStorageMigration:
      oversizedTransactionIds.length > 0 || estimatedInlineBytes > 5 * 1024 * 1024,
  };
}
