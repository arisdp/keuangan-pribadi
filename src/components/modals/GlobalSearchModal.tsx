import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  Zap,
  Compass,
  Wallet,
  BookOpen,
  Receipt,
  CornerDownLeft,
} from 'lucide-react';
import { Account, Transaction } from '../../types';
import { AccountCOA } from '../../coaUtils';
import {
  GlobalSearchActionPayload,
  GlobalSearchResultGroup,
  GlobalSearchResultItem,
  runGlobalSearch,
} from '../../utils/globalSearchEngine';

interface GlobalSearchModalProps {
  isOpen: boolean;
  onClose: () => void;
  transactions: Transaction[];
  accounts: Account[];
  coaList: AccountCOA[];
  onSelectResult: (payload: GlobalSearchActionPayload) => void;
}

const GROUP_LABELS: Record<GlobalSearchResultGroup, string> = {
  'quick-action': 'Aksi Cepat',
  menu: 'Menu & Laporan',
  account: 'Rekening & Dompet',
  coa: 'Kode Perkiraan (COA)',
  transaction: 'Transaksi Terbaru',
};

const GroupIcon: React.FC<{ group: GlobalSearchResultGroup }> = ({ group }) => {
  switch (group) {
    case 'quick-action':
      return <Zap className="h-4 w-4 text-amber-500 shrink-0" />;
    case 'menu':
      return <Compass className="h-4 w-4 text-blue-600 shrink-0" />;
    case 'account':
      return <Wallet className="h-4 w-4 text-emerald-600 shrink-0" />;
    case 'coa':
      return <BookOpen className="h-4 w-4 text-blue-700 shrink-0" />;
    case 'transaction':
      return <Receipt className="h-4 w-4 text-slate-600 shrink-0" />;
  }
};

export const GlobalSearchModal: React.FC<GlobalSearchModalProps> = ({
  isOpen,
  onClose,
  transactions,
  accounts,
  coaList,
  onSelectResult,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const results = useMemo(
    () => runGlobalSearch(query, { transactions, accounts, coaList }),
    [query, transactions, accounts, coaList]
  );

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setActiveIndex(0);
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!isOpen) return null;

  const grouped = results.reduce<
    Array<{ group: GlobalSearchResultGroup; items: Array<{ item: GlobalSearchResultItem; flatIndex: number }> }>
  >((acc, item, flatIndex) => {
    const existing = acc.find((g) => g.group === item.group);
    if (existing) {
      existing.items.push({ item, flatIndex });
    } else {
      acc.push({ group: item.group, items: [{ item, flatIndex }] });
    }
    return acc;
  }, []);

  const handleSelect = (item: GlobalSearchResultItem) => {
    onSelectResult(item.payload);
    onClose();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((prev) => (results.length === 0 ? 0 : (prev + 1) % results.length));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((prev) =>
        results.length === 0 ? 0 : (prev - 1 + results.length) % results.length
      );
      return;
    }
    if (event.key === 'Enter' && results[activeIndex]) {
      event.preventDefault();
      handleSelect(results[activeIndex]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 backdrop-blur-xs px-3 pt-12 sm:pt-20 pb-6"
      role="dialog"
      aria-modal="true"
      aria-label="Pencarian Global Nusantara Wealth"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white rounded-2xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-slate-200">
          <Search className="h-5 w-5 text-blue-600 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="Cari transaksi, rekening, kode COA (mis. 5100), atau buka laporan..."
            className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 font-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-md px-1"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer"
              aria-label="Bersihkan kata kunci"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="hidden sm:inline-flex items-center px-2 py-1 rounded-md border border-slate-200 bg-slate-50 text-xs font-mono font-bold text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            ESC
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-2 space-y-3">
          {results.length === 0 ? (
            <div className="py-12 text-center space-y-1.5">
              <p className="text-sm font-bold text-slate-700">
                Tidak ada hasil untuk &ldquo;{query}&rdquo;
              </p>
              <p className="text-xs text-slate-500">
                Coba ketik nama toko/deskripsi transaksi, nama bank, kode COA, atau nama laporan.
              </p>
            </div>
          ) : (
            grouped.map(({ group, items }) => (
              <div key={group} className="space-y-1">
                <div className="px-3 pt-1 pb-0.5 text-xs font-extrabold uppercase tracking-wider text-slate-400">
                  {GROUP_LABELS[group]}
                </div>
                {items.map(({ item, flatIndex }) => {
                  const isActive = flatIndex === activeIndex;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIndex(flatIndex)}
                      onClick={() => handleSelect(item)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left transition cursor-pointer ${
                        isActive
                          ? 'bg-blue-50 text-blue-950 ring-1 ring-blue-200'
                          : 'hover:bg-slate-50 text-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <GroupIcon group={item.group} />
                        <div className="min-w-0">
                          <p className="text-xs sm:text-sm font-bold truncate">{item.title}</p>
                          <p className="text-xs text-slate-500 truncate">{item.subtitle}</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {item.meta && (
                          <span className="text-xs font-mono font-bold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                            {item.meta}
                          </span>
                        )}
                        {isActive && <CornerDownLeft className="h-3.5 w-3.5 text-blue-600" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-3">
            <span>
              <kbd className="px-1.5 py-0.5 rounded border border-slate-300 bg-white font-mono text-slate-700">
                ↑↓
              </kbd>{' '}
              navigasi
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded border border-slate-300 bg-white font-mono text-slate-700">
                Enter
              </kbd>{' '}
              buka
            </span>
            <span>
              <kbd className="px-1.5 py-0.5 rounded border border-slate-300 bg-white font-mono text-slate-700">
                Alt+N
              </kbd>{' '}
              catat cepat
            </span>
          </div>
          <span className="font-mono font-semibold text-slate-400">
            {results.length} hasil
          </span>
        </div>
      </div>
    </div>
  );
};
