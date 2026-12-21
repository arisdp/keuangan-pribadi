import React from 'react';
import { TransactionType } from '../../types';
import { PaginatedTransactionsQuery } from '../../apiClient';

interface TransactionServerPaginationBarProps {
  localCount: number;
  isServerMode: boolean;
  loading: boolean;
  error: string | null;
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
  currentFilters: Omit<PaginatedTransactionsQuery, 'page' | 'limit'>;
  onLoadPage: (query: PaginatedTransactionsQuery) => Promise<void>;
  onExitServerMode: () => void;
}

export const TransactionServerPaginationBar: React.FC<TransactionServerPaginationBarProps> = ({
  localCount,
  isServerMode,
  loading,
  error,
  pagination,
  currentFilters,
  onLoadPage,
  onExitServerMode,
}) => {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-slate-50 border border-slate-200 text-xs">
      <div className="flex items-center gap-2 text-slate-600">
        <span className="font-semibold text-slate-800">
          {isServerMode
            ? `Mode Server: Halaman ${pagination.page}/${pagination.totalPages} (${pagination.total} transaksi)`
            : `Mode Lokal (${localCount} transaksi termuat)`}
        </span>
        {error && <span className="text-rose-700 font-medium">{error}</span>}
      </div>
      <div className="flex items-center gap-1.5">
        {isServerMode && (
          <>
            <button
              type="button"
              disabled={loading || !pagination.hasPrev}
              onClick={() => void onLoadPage({ ...currentFilters, page: pagination.page - 1 })}
              className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 font-semibold text-slate-700 cursor-pointer"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={loading || !pagination.hasNext}
              onClick={() => void onLoadPage({ ...currentFilters, page: pagination.page + 1 })}
              className="px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 disabled:opacity-50 font-semibold text-slate-700 cursor-pointer"
            >
              Berikutnya
            </button>
            <button
              type="button"
              onClick={onExitServerMode}
              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 font-semibold text-slate-600 cursor-pointer"
            >
              Kembali Lokal
            </button>
          </>
        )}
        <button
          type="button"
          disabled={loading}
          onClick={() => void onLoadPage({ ...currentFilters, page: 1 })}
          className="px-3 py-1 rounded-md bg-blue-700 hover:bg-blue-600 disabled:opacity-60 text-white font-semibold transition-colors cursor-pointer"
        >
          {loading
            ? 'Memuat...'
            : isServerMode
              ? 'Segarkan Halaman Server'
              : 'Muat Paginasi Server'}
        </button>
      </div>
    </div>
  );
};

export type { TransactionType };
