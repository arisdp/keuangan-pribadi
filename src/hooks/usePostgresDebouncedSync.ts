import { useEffect, useRef } from 'react';
import {
  createTransactionPostgres,
  deleteTransactionPostgres,
  syncToPostgres,
  updateTransactionPostgres,
} from '../apiClient';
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

export interface SyncConflictInfo {
  expectedRevision: number | null;
  currentRevision?: number;
  detectedAt: string;
}

export interface UsePostgresDebouncedSyncParams {
  currentUser: User | null;
  loadingPg: boolean;
  isPgHydrated: boolean;
  pgHydrationError: string | null;
  syncPaused?: boolean;
  isReadOnlyRole?: boolean;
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
  onSyncConflict: (info: SyncConflictInfo) => void;
  debounceMs?: number;
}

/**
 * Custom hook extracted from App.tsx to manage debounced PostgreSQL synchronization
 * with O(1) reference-cached domain fingerprinting, selective dirty-domain sync,
 * read-only RBAC guard, safe conflict pause (no silent overwrite), and receipt budget protection.
 */
function isPlainIncrementalTransaction(tx: Transaction): boolean {
  return Boolean(
    tx &&
      tx.id &&
      tx.accountId &&
      ['income', 'expense', 'saving', 'investment'].includes(tx.type) &&
      !tx.isAdjustment &&
      !tx.linkedDebtId &&
      !tx.linkedInvestmentId &&
      !tx.linkedFixedAssetId &&
      !tx.linkedEmergencyTxId &&
      !tx.linkedAccountId &&
      !tx.isReimbursable &&
      !tx.linkedReimbursementSourceTxId &&
      !tx.receiptImageDataUrl &&
      !tx.originalCurrency
  );
}

type IncrementalTxDelta =
  | { kind: 'create'; tx: Transaction }
  | { kind: 'update'; tx: Transaction }
  | { kind: 'delete'; id: string }
  | null;

const TRANSACTION_ONLY_DOMAINS = new Set([
  'transactions',
  'accounts',
  'journalEntries',
  'journalLines',
]);

function detectSinglePlainTransactionDelta(
  prevList: Transaction[] | null,
  nextList: Transaction[],
  dirtyDomains: string[]
): IncrementalTxDelta {
  if (!prevList || dirtyDomains.length === 0) return null;
  if (!dirtyDomains.every((d) => TRANSACTION_ONLY_DOMAINS.has(d))) return null;

  const prevMap = new Map(prevList.map((t) => [t.id, t]));
  const nextMap = new Map(nextList.map((t) => [t.id, t]));

  const added: Transaction[] = [];
  const removed: Transaction[] = [];
  const modified: Transaction[] = [];

  for (const [id, tx] of nextMap.entries()) {
    const old = prevMap.get(id);
    if (!old) {
      added.push(tx);
    } else if (
      old.date !== tx.date ||
      old.amount !== tx.amount ||
      old.category !== tx.category ||
      old.description !== tx.description ||
      old.type !== tx.type ||
      old.accountId !== tx.accountId
    ) {
      modified.push(tx);
    }
  }
  for (const [id, old] of prevMap.entries()) {
    if (!nextMap.has(id)) removed.push(old);
  }

  if (added.length === 1 && removed.length === 0 && modified.length === 0) {
    return isPlainIncrementalTransaction(added[0]) ? { kind: 'create', tx: added[0] } : null;
  }
  if (removed.length === 1 && added.length === 0 && modified.length === 0) {
    return isPlainIncrementalTransaction(removed[0]) ? { kind: 'delete', id: removed[0].id } : null;
  }
  if (modified.length === 1 && added.length === 0 && removed.length === 0) {
    return isPlainIncrementalTransaction(modified[0]) ? { kind: 'update', tx: modified[0] } : null;
  }
  return null;
}

export function usePostgresDebouncedSync({
  currentUser,
  loadingPg,
  isPgHydrated,
  pgHydrationError,
  syncPaused = false,
  isReadOnlyRole = false,
  payload,
  lastPgSyncSignatureRef,
  syncRevisionRef,
  pendingLegacyLocalMigrationRef,
  onSessionExpired,
  onSyncConflict,
  debounceMs = 900,
}: UsePostgresDebouncedSyncParams): void {
  const prevFingerprintsRef = useRef<SyncDomainFingerprints | null>(null);
  const prevTransactionsRef = useRef<Transaction[] | null>(null);
  const receiptOffloadWarnedRef = useRef<boolean>(false);

  // Seed baseline fingerprints once hydrated so the very first edit computes exact dirtyDomains
  useEffect(() => {
    if (isPgHydrated && !prevFingerprintsRef.current) {
      prevFingerprintsRef.current = computeSyncDomainFingerprints(payload).fingerprints;
      prevTransactionsRef.current = payload.transactions;
    }
    if (!isPgHydrated) {
      prevFingerprintsRef.current = null;
      prevTransactionsRef.current = null;
    }
  }, [isPgHydrated]);

  useEffect(() => {
    if (
      !currentUser ||
      loadingPg ||
      !isPgHydrated ||
      pgHydrationError ||
      syncPaused ||
      isReadOnlyRole
    ) {
      return;
    }
    const activeUserId =
      currentUser.uid || (currentUser as any).id || `user-${currentUser.username}`;

    const timer = window.setTimeout(() => {
      const { fingerprints, compactSignature } = computeSyncDomainFingerprints(payload);
      const scopedSignature = `${activeUserId}:${compactSignature}`;

      if (scopedSignature === lastPgSyncSignatureRef.current) {
        return;
      }

      const dirtyDomains = detectDirtySyncDomains(prevFingerprintsRef.current, fingerprints);
      const prevFingerprintsSnapshot = prevFingerprintsRef.current;
      const prevTransactionsSnapshot = prevTransactionsRef.current;
      const incrementalDelta =
        !pendingLegacyLocalMigrationRef.current && syncRevisionRef.current !== null
          ? detectSinglePlainTransactionDelta(
              prevTransactionsSnapshot,
              payload.transactions,
              dirtyDomains
            )
          : null;

      lastPgSyncSignatureRef.current = scopedSignature;
      prevFingerprintsRef.current = fingerprints;
      prevTransactionsRef.current = payload.transactions;

      if (incrementalDelta) {
        const runIncremental = async () => {
          if (incrementalDelta.kind === 'create') {
            const tx = incrementalDelta.tx;
            return createTransactionPostgres({
              id: tx.id,
              date: tx.date,
              accountId: tx.accountId,
              type: tx.type,
              category: tx.category,
              description: tx.description,
              amount: Number(tx.amount),
              receiptType: tx.receiptType,
            });
          }
          if (incrementalDelta.kind === 'update') {
            const tx = incrementalDelta.tx;
            return updateTransactionPostgres(tx.id, {
              date: tx.date,
              accountId: tx.accountId,
              type: tx.type,
              category: tx.category,
              description: tx.description,
              amount: Number(tx.amount),
            });
          }
          return deleteTransactionPostgres(incrementalDelta.id);
        };

        runIncremental()
          .then((res) => {
            if (typeof res?.syncRevision === 'number') {
              syncRevisionRef.current = res.syncRevision;
            }
            recordAuditEvent({
              domain: 'sync',
              action: `sync.incremental_${incrementalDelta.kind}`,
              summary: `Transaksi tunggal (${incrementalDelta.kind}) tersimpan inkremental ke PostgreSQL (rev #${syncRevisionRef.current ?? '-'}).`,
              metadata: {
                mode: 'incremental_crud',
                kind: incrementalDelta.kind,
                syncRevision: syncRevisionRef.current,
              },
            });
          })
          .catch(() => {
            // Fallback cleanly to selective sync if incremental endpoint rejects (e.g. account/link edge case)
            prevFingerprintsRef.current = prevFingerprintsSnapshot;
            prevTransactionsRef.current = prevTransactionsSnapshot;
            lastPgSyncSignatureRef.current = '';
          });
        return;
      }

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
        dirtyDomains,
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
              summary: `Sinkronisasi ${res.selective ? 'selektif' : 'penuh'} ke PostgreSQL berhasil (rev #${syncRevisionRef.current ?? '-'}, ${(res.appliedDomains?.length ?? dirtyDomains.length)} domain diperbarui).`,
              metadata: {
                syncRevision: syncRevisionRef.current,
                selective: res.selective,
                dirtyDomains,
                appliedDomains: res.appliedDomains,
                transactions: payload.transactions.length,
                accounts: payload.accounts.length,
                journalEntries: payload.journalEntries.length,
                offloadedReceiptCount: receiptBudget.offloadedReceiptCount,
              },
            });
            return;
          }

          // Restore previous fingerprint on failure so retry sends exact dirty domains
          prevFingerprintsRef.current = prevFingerprintsSnapshot;

          if (res?.isUnauthorized) {
            lastPgSyncSignatureRef.current = '';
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
            // Keep syncRevisionRef intact (NEVER reset to null) and pause auto-sync until user chooses action
            recordAuditEvent({
              domain: 'sync',
              action: 'sync.conflict_409',
              severity: 'warning',
              summary:
                'Konflik revisi sinkronisasi (409); sinkronisasi otomatis dijeda hingga pengguna memilih tindakan.',
              metadata: {
                expectedRevision: syncRevisionRef.current,
                currentRevision: res.currentRevision,
              },
            });
            onSyncConflict({
              expectedRevision: syncRevisionRef.current,
              currentRevision: res.currentRevision,
              detectedAt: new Date().toISOString(),
            });
          } else if (res?.isForbiddenRole) {
            recordAuditEvent({
              domain: 'auth',
              action: 'auth.forbidden_role_write',
              severity: 'warning',
              summary: 'Penulisan ditolak server karena peran akun berstatus hanya-baca.',
            });
          } else {
            lastPgSyncSignatureRef.current = '';
            recordAuditEvent({
              domain: 'sync',
              action: 'sync.save_failed',
              severity: 'critical',
              summary: 'Sinkronisasi ke PostgreSQL gagal diproses.',
            });
          }
        })
        .catch(() => {
          prevFingerprintsRef.current = prevFingerprintsSnapshot;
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
  }, [
    currentUser,
    loadingPg,
    isPgHydrated,
    pgHydrationError,
    syncPaused,
    isReadOnlyRole,
    payload,
  ]);
}
