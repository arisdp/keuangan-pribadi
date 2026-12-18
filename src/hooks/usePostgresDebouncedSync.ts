import { useEffect, useRef } from 'react';
import { syncToPostgres } from '../apiClient';
import { recordAuditEvent } from '../utils/auditLogger';
import { clearLegacyLocalAccountNumberVault } from '../utils/localAccountNumberVault';
import { secureStorage } from '../utils/secureStorage';
import { showToast } from '../utils/toast';
import {
  computeSyncDomainFingerprints,
  detectDirtySyncDomains,
  enforceInlineReceiptSyncBudget,
  SyncDomainFingerprints,
} from '../utils/syncDirtyTracker';
import { Transaction, User } from '../types';

export interface UsePostgresDebouncedSyncParams {
  currentUser: User | null;
  loadingPg: boolean;
  isPgHydrated: boolean;
  pgHydrationError: string | null;
  payload: Record<string, unknown> & {
    transactions: Transaction[];
    accounts: unknown[];
    journalEntries: unknown[];
  };
  lastPgSyncSignatureRef: React.MutableRefObject<string>;
  syncRevisionRef: React.MutableRefObject<number | null>;
  pendingLegacyLocalMigrationRef: React.MutableRefObject<{
    userId: string;
    migratedCount: number;
  } | null>;
  onSessionExpired: () => void;
  onSyncConflict: () => void;
  debounceMs?: number;
}

/**
 * Custom hook extracted from App.tsx to manage debounced PostgreSQL synchronization
 * with O(1) reference-cached domain fingerprinting, dirty-domain audit tracking,
 * and automatic receipt payload budget protection against HTTP 413 errors.
 */
export function usePostgresDebouncedSync({
  currentUser,
  loadingPg,
  isPgHydrated,
  pgHydrationError,
  payload,
  lastPgSyncSignatureRef,
  syncRevisionRef,
  pendingLegacyLocalMigrationRef,
  onSessionExpired,
  onSyncConflict,
  debounceMs = 900,
}: UsePostgresDebouncedSyncParams): void {
  const prevFingerprintsRef = useRef<SyncDomainFingerprints | null>(null);
  const receiptOffloadWarnedRef = useRef<boolean>(false);

  useEffect(() => {
    if (!currentUser || loadingPg || !isPgHydrated || pgHydrationError) return;
    const activeUserId =
      currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`;

    const timer = window.setTimeout(() => {
      const { fingerprints, compactSignature } = computeSyncDomainFingerprints(payload);
      const scopedSignature = `${activeUserId}:${compactSignature}`;

      if (scopedSignature === lastPgSyncSignatureRef.current) {
        return;
      }

      const dirtyDomains = detectDirtySyncDomains(prevFingerprintsRef.current, fingerprints);
      lastPgSyncSignatureRef.current = scopedSignature;
      prevFingerprintsRef.current = fingerprints;

      const receiptBudget = enforceInlineReceiptSyncBudget(payload.transactions, activeUserId);
      if (receiptBudget.offloadedReceiptCount > 0 && !receiptOffloadWarnedRef.current) {
        receiptOffloadWarnedRef.current = true;
        showToast({
          type: 'info',
          title: 'Optimasi Lampiran Struk Aktif',
          message: `${receiptBudget.offloadedReceiptCount} foto struk lama disimpan di penyimpanan lokal agar sinkronisasi database tetap cepat dan di bawah batas ukuran payload.`,
          duration: 5000,
        });
      }

      const syncBody = {
        ...payload,
        transactions: receiptBudget.transactionsForSync,
        ...(syncRevisionRef.current !== null ? { expectedRevision: syncRevisionRef.current } : {}),
      };

      syncToPostgres(syncBody, activeUserId)
        .then((res) => {
          if (res?.success) {
            if (typeof res.syncRevision === 'number') {
              syncRevisionRef.current = res.syncRevision;
            }
            if (
              pendingLegacyLocalMigrationRef.current &&
              pendingLegacyLocalMigrationRef.current.userId === activeUserId
            ) {
              const migratedCount = pendingLegacyLocalMigrationRef.current.migratedCount;
              pendingLegacyLocalMigrationRef.current = null;
              clearLegacyLocalAccountNumberVault(activeUserId);
              recordAuditEvent({
                domain: 'account',
                action: 'account.sensitive_numbers_migrated_encrypted_db',
                summary: `${migratedCount} nomor rekening/kartu dari brankas lokal lama berhasil dienkripsi dan dipindahkan ke database server.`,
                metadata: { migratedCount },
              });
              showToast({
                type: 'success',
                title: 'Sinkronisasi Terenkripsi Aktif',
                message: `${migratedCount} nomor rekening/kartu lama berhasil dienkripsi ke database server sehingga kini sinkron di seluruh perangkat Anda.`,
                duration: 5500,
              });
            }
            recordAuditEvent({
              domain: 'sync',
              action: 'sync.saved',
              summary: `Sinkronisasi atomik ke PostgreSQL berhasil (rev #${syncRevisionRef.current ?? '-'}, ${dirtyDomains.length} domain diperbarui).`,
              metadata: {
                syncRevision: syncRevisionRef.current,
                dirtyDomains,
                transactions: payload.transactions.length,
                accounts: payload.accounts.length,
                journalEntries: payload.journalEntries.length,
                offloadedReceiptCount: receiptBudget.offloadedReceiptCount,
              },
            });
            return;
          }

          lastPgSyncSignatureRef.current = '';
          if (res?.isUnauthorized) {
            recordAuditEvent({
              domain: 'auth',
              action: 'auth.session_expired_on_sync',
              severity: 'warning',
              summary: 'Sesi kedaluwarsa (401) saat menyimpan ke PostgreSQL.',
            });
            syncRevisionRef.current = null;
            secureStorage.removeItem('fin_current_user');
            onSessionExpired();
            showToast({
              type: 'warning',
              title: 'Sesi Login Berakhir',
              message: 'Sesi Anda telah kedaluwarsa. Silakan login kembali untuk melanjutkan.',
              duration: 5000,
            });
          } else if (res?.isConflict) {
            recordAuditEvent({
              domain: 'sync',
              action: 'sync.conflict_409',
              severity: 'warning',
              summary:
                'Konflik revisi sinkronisasi (409); memuat ulang versi terbaru dari PostgreSQL.',
              metadata: { expectedRevision: syncRevisionRef.current },
            });
            onSyncConflict();
          } else {
            recordAuditEvent({
              domain: 'sync',
              action: 'sync.save_failed',
              severity: 'critical',
              summary: 'Sinkronisasi ke PostgreSQL gagal diproses.',
            });
          }
        })
        .catch(() => {
          lastPgSyncSignatureRef.current = '';
          recordAuditEvent({
            domain: 'sync',
            action: 'sync.network_error',
            severity: 'critical',
            summary: 'Kegagalan jaringan saat mengirim pembaruan ke PostgreSQL.',
          });
        });
    }, debounceMs);

    return () => window.clearTimeout(timer);
  }, [currentUser, loadingPg, isPgHydrated, pgHydrationError, payload]);
}
