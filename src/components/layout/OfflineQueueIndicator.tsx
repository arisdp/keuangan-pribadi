import React from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

interface OfflineQueueIndicatorProps {
  pendingCount: number;
  onSyncNow: () => void;
}

export const OfflineQueueIndicator: React.FC<OfflineQueueIndicatorProps> = ({
  pendingCount,
  onSyncNow,
}) => {
  const isOnline = useOnlineStatus();

  if (isOnline && pendingCount === 0) return null;

  return (
    <div
      role="status"
      className="fixed bottom-20 md:bottom-4 left-4 right-4 md:right-auto md:max-w-md z-40 flex items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-950 shadow-sm"
    >
      <div className="flex items-center gap-2 min-w-0">
        <CloudOff className="w-4 h-4 text-amber-700 shrink-0" />
        <span className="truncate font-medium">
          {!isOnline
            ? pendingCount > 0
              ? `Mode Offline · ${pendingCount} transaksi tersimpan di antrean lokal`
              : 'Mode Offline · Transaksi baru akan disimpan di antrean lokal'
            : `${pendingCount} transaksi offline siap disinkronkan ke buku besar`}
        </span>
      </div>
      {isOnline && pendingCount > 0 && (
        <button
          type="button"
          onClick={onSyncNow}
          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 px-2.5 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Sinkronkan
        </button>
      )}
    </div>
  );
};
