import { useCallback, useState } from 'react';
import {
  fetchPaginatedTransactionsPostgres,
  PaginatedTransactionsQuery,
  PaginatedTransactionsResponse,
} from '../apiClient';
import { Transaction } from '../types';

export function useServerTransactionPagination(initialLimit = 50) {
  const [isServerMode, setIsServerMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<Transaction[]>([]);
  const [pagination, setPagination] = useState<PaginatedTransactionsResponse['pagination']>({
    page: 1,
    limit: initialLimit,
    total: 0,
    totalPages: 1,
    hasNext: false,
    hasPrev: false,
  });

  const loadPage = useCallback(
    async (query: PaginatedTransactionsQuery = {}) => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetchPaginatedTransactionsPostgres({
          page: query.page ?? pagination.page,
          limit: query.limit ?? pagination.limit,
          type: query.type,
          category: query.category,
          accountId: query.accountId,
          dateFrom: query.dateFrom,
          dateTo: query.dateTo,
          search: query.search,
        });
        setItems(res.items as Transaction[]);
        setPagination(res.pagination);
        setIsServerMode(true);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Gagal memuat transaksi dari server.');
      } finally {
        setLoading(false);
      }
    },
    [pagination.limit, pagination.page]
  );

  const exitServerMode = useCallback(() => {
    setIsServerMode(false);
    setError(null);
  }, []);

  return {
    isServerMode,
    loading,
    error,
    items,
    pagination,
    loadPage,
    exitServerMode,
  };
}
