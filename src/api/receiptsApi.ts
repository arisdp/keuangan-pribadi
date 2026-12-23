import { apiFetchJson, buildSecureDbHeaders } from './httpCore';

export interface UploadedReceiptResult {
  storageKey: string;
  provider: 'server_blob';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export const uploadReceiptPostgres = async (payload: {
  dataUrl: string;
  fileName?: string;
  transactionId?: string;
}): Promise<UploadedReceiptResult> => {
  const result = await apiFetchJson<UploadedReceiptResult & { error?: string }>(
    '/api/db/receipts',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    },
    'Gagal mengunggah foto bukti struk.'
  );
  if (!result.ok || !result.data) {
    throw new Error(
      result.data?.error || result.error?.userMessage || 'Gagal mengunggah bukti struk.'
    );
  }
  return result.data;
};

export const fetchReceiptPostgres = async (
  storageKey: string
): Promise<{
  storageKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  dataUrl: string;
}> => {
  const result = await apiFetchJson<{
    storageKey: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    dataUrl: string;
    error?: string;
  }>(
    `/api/db/receipts/${encodeURIComponent(storageKey)}`,
    {
      method: 'GET',
      headers: buildSecureDbHeaders(),
    },
    'Gagal memuat foto bukti struk dari server.'
  );
  if (!result.ok || !result.data) {
    throw new Error(
      result.data?.error || result.error?.userMessage || 'Bukti struk tidak ditemukan.'
    );
  }
  return result.data;
};

export const deleteReceiptPostgres = async (storageKey: string): Promise<{ deleted: boolean }> => {
  const result = await apiFetchJson<{ deleted: boolean; error?: string }>(
    `/api/db/receipts/${encodeURIComponent(storageKey)}`,
    {
      method: 'DELETE',
      headers: buildSecureDbHeaders(),
    },
    'Gagal menghapus bukti struk.'
  );
  return { deleted: Boolean(result.ok && result.data?.deleted) };
};
