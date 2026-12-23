import type { Transaction } from '../types';
import { apiFetchJson, buildSecureDbHeaders } from './httpCore';

export interface PaginatedTransactionsQuery {
  page?: number;
  limit?: number;
  type?: 'income' | 'expense' | 'saving' | 'investment';
  category?: string;
  categoryId?: string;
  accountId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}

export interface PaginatedTransactionsResponse {
  items: Transaction[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export interface IncrementalTransactionCrudResult {
  ok: boolean;
  item?: Transaction;
  deleted?: boolean;
  id?: string;
  syncRevision?: number;
  isConflict?: boolean;
  currentRevision?: number;
  isUnauthorized?: boolean;
  isForbiddenRole?: boolean;
  isValidationError?: boolean;
  error?: string;
}

export const fetchPaginatedTransactionsPostgres = async (
  params: PaginatedTransactionsQuery = {}
): Promise<PaginatedTransactionsResponse> => {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.type) qs.set('type', params.type);
  if (params.categoryId) qs.set('categoryId', params.categoryId);
  if (params.category) qs.set('category', params.category);
  if (params.accountId) qs.set('accountId', params.accountId);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.search) qs.set('search', params.search);

  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  const result = await apiFetchJson<PaginatedTransactionsResponse & { error?: string }>(
    `/api/db/transactions${queryStr}`,
    { method: 'GET', headers: buildSecureDbHeaders() },
    'Gagal memuat daftar transaksi dari server.'
  );
  if (!result.ok || !result.data) {
    throw new Error(
      result.data?.error || result.error?.userMessage || 'Gagal memuat transaksi terpaginasi.'
    );
  }
  return result.data;
};

export const createTransactionPostgres = async (payload: {
  id?: string;
  date: string;
  accountId: string;
  type: 'income' | 'expense' | 'saving' | 'investment';
  category: string;
  categoryId?: string;
  financialImpact?: string;
  description: string;
  amount: number;
  receiptType?: string;
  receiptStorageKey?: string;
  receiptStorageProvider?: string;
  expectedRevision?: number | null;
}): Promise<IncrementalTransactionCrudResult> => {
  const result = await apiFetchJson<{
    item?: Transaction;
    syncRevision?: number;
    currentRevision?: number;
    code?: string;
    error?: string;
  }>(
    '/api/db/transactions',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    },
    'Gagal menyimpan transaksi baru.'
  );
  if (result.ok && result.data) {
    return { ok: true, item: result.data.item, syncRevision: result.data.syncRevision };
  }
  return {
    ok: false,
    isUnauthorized: result.status === 401,
    isConflict: result.status === 409 || result.data?.code === 'SYNC_REVISION_CONFLICT',
    currentRevision: result.data?.currentRevision,
    isForbiddenRole: result.status === 403 || result.data?.code === 'FORBIDDEN_ROLE',
    isValidationError: result.status === 400 || result.data?.code === 'VALIDATION_ERROR',
    error: result.data?.error || result.error?.userMessage || 'Gagal menyimpan transaksi.',
  };
};

export const updateTransactionPostgres = async (
  id: string,
  patch: Partial<{
    date: string;
    category: string;
    categoryId?: string;
    financialImpact?: string;
    description: string;
    amount: number;
    type: 'income' | 'expense' | 'saving' | 'investment';
    accountId: string;
    receiptType?: string;
    receiptStorageKey?: string;
    receiptStorageProvider?: string;
    expectedRevision: number | null;
  }>
): Promise<IncrementalTransactionCrudResult> => {
  const result = await apiFetchJson<{
    item?: Transaction;
    syncRevision?: number;
    currentRevision?: number;
    code?: string;
    error?: string;
  }>(
    `/api/db/transactions/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(patch),
    },
    'Gagal memperbarui transaksi.'
  );
  if (result.ok && result.data) {
    return { ok: true, item: result.data.item, syncRevision: result.data.syncRevision };
  }
  return {
    ok: false,
    isUnauthorized: result.status === 401,
    isConflict: result.status === 409 || result.data?.code === 'SYNC_REVISION_CONFLICT',
    currentRevision: result.data?.currentRevision,
    isForbiddenRole: result.status === 403 || result.data?.code === 'FORBIDDEN_ROLE',
    isValidationError: result.status === 400 || result.data?.code === 'VALIDATION_ERROR',
    error: result.data?.error || result.error?.userMessage || 'Gagal memperbarui transaksi.',
  };
};

export const deleteTransactionPostgres = async (
  id: string,
  expectedRevision?: number | null
): Promise<IncrementalTransactionCrudResult> => {
  const extraHeaders: Record<string, string> = {};
  if (expectedRevision !== undefined && expectedRevision !== null) {
    extraHeaders['X-Expected-Revision'] = String(expectedRevision);
  }
  const result = await apiFetchJson<{
    deleted?: boolean;
    id?: string;
    syncRevision?: number;
    currentRevision?: number;
    code?: string;
    error?: string;
  }>(
    `/api/db/transactions/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers: buildSecureDbHeaders(extraHeaders),
    },
    'Gagal menghapus transaksi.'
  );
  if (result.ok && result.data) {
    return {
      ok: true,
      deleted: result.data.deleted,
      id: result.data.id,
      syncRevision: result.data.syncRevision,
    };
  }
  return {
    ok: false,
    isUnauthorized: result.status === 401,
    isConflict: result.status === 409 || result.data?.code === 'SYNC_REVISION_CONFLICT',
    currentRevision: result.data?.currentRevision,
    isForbiddenRole: result.status === 403 || result.data?.code === 'FORBIDDEN_ROLE',
    isValidationError: result.status === 400 || result.data?.code === 'VALIDATION_ERROR',
    error: result.data?.error || result.error?.userMessage || 'Gagal menghapus transaksi.',
  };
};
