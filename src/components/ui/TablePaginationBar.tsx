import React, { useMemo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

export interface TablePaginationBarProps {
  totalItems: number;
  currentPage: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: number[];
  itemLabel?: string;
}

export function computePaginationSlice<T>(
  items: readonly T[],
  currentPage: number,
  pageSize: number
): {
  totalItems: number;
  totalPages: number;
  safePage: number;
  startIndex: number;
  endIndex: number;
  pageItems: T[];
} {
  const safeSize = Math.max(1, Math.floor(Number(pageSize) || 10));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.min(Math.max(1, Math.floor(Number(currentPage) || 1)), totalPages);
  const startIndex = (safePage - 1) * safeSize;
  const endIndex = Math.min(startIndex + safeSize, totalItems);
  return {
    totalItems,
    totalPages,
    safePage,
    startIndex,
    endIndex,
    pageItems: items.slice(startIndex, endIndex),
  };
}

export const TablePaginationBar: React.FC<TablePaginationBarProps> = ({
  totalItems,
  currentPage,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 20, 50, 100],
  itemLabel = 'data',
}) => {
  const safeSize = Math.max(1, pageSize);
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);

  const pageNumbers = useMemo(() => {
    const pages: Array<number | 'ellipsis'> = [];
    if (totalPages <= 5) {
      for (let p = 1; p <= totalPages; p++) pages.push(p);
      return pages;
    }
    pages.push(1);
    if (safePage > 3) pages.push('ellipsis');
    const start = Math.max(2, safePage - 1);
    const end = Math.min(totalPages - 1, safePage + 1);
    for (let p = start; p <= end; p++) pages.push(p);
    if (safePage < totalPages - 2) pages.push('ellipsis');
    pages.push(totalPages);
    return pages;
  }, [totalPages, safePage]);

  if (totalItems === 0) return null;

  const from = (safePage - 1) * safeSize + 1;
  const to = Math.min(safePage * safeSize, totalItems);

  return (
    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2.5">
        <p className="text-slate-600 font-semibold">
          Menampilkan{' '}
          <span className="font-mono font-extrabold text-slate-800">
            {from}–{to}
          </span>{' '}
          dari{' '}
          <span className="font-mono font-extrabold text-slate-800">
            {totalItems}
          </span>{' '}
          {itemLabel}
        </p>

        {onPageSizeChange && (
          <select
            aria-label={`Jumlah ${itemLabel} per halaman`}
            value={safeSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="bg-slate-50 border border-slate-200 rounded-lg px-2 py-1 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>
                {opt} / hal
              </option>
            ))}
          </select>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={safePage <= 1}
            onClick={() => onPageChange(Math.max(1, safePage - 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Sebelumnya</span>
          </button>

          <div className="hidden sm:flex items-center gap-1">
            {pageNumbers.map((pageItem, idx) =>
              pageItem === 'ellipsis' ? (
                <span
                  key={`ellipsis-${idx}`}
                  className="px-2 py-1 text-slate-400 font-bold select-none"
                >
                  ...
                </span>
              ) : (
                <button
                  key={`page-${pageItem}`}
                  type="button"
                  onClick={() => onPageChange(pageItem)}
                  aria-current={pageItem === safePage ? 'page' : undefined}
                  className={`min-w-[30px] px-2 py-1.5 rounded-lg font-mono font-extrabold transition cursor-pointer ${
                    pageItem === safePage
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {pageItem}
                </button>
              )
            )}
          </div>

          <span className="sm:hidden px-2.5 py-1.5 font-mono font-extrabold text-slate-700 bg-slate-100 rounded-lg">
            {safePage} / {totalPages}
          </span>

          <button
            type="button"
            disabled={safePage >= totalPages}
            onClick={() => onPageChange(Math.min(totalPages, safePage + 1))}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-bold hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition cursor-pointer"
          >
            <span className="hidden sm:inline">Berikutnya</span>
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
