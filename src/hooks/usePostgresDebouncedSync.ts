import { useEffect, useRef } from 'react';
import {
  fetchSyncRevisionPostgres,
  syncToPostgres,
  syncToPostgresKeepalive,
} from '../api/syncApi';
import {
  createTransactionPostgres,
  deleteTransactionPostgres,
  updateTransactionPostgres,
} from '../api/transactionsApi';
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
import { detectSinglePlainTransactionDelta } from '../utils/incrementalSyncPlanner';
import {
  evaluateRemoteRevisionCheck,
  shouldPollSyncRevision,
} from '../utils/syncRevisionGuard';
import {
  clearPendingSyncRecovery,
  evaluatePendingSyncRecovery,
  loadPendingSyncRecovery,
} from '../utils/pendingSyncRecovery';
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
    journalEntries?: unknown[];
    journalLines?: unknown[];
  };
  /** Optional lazy GL builder invoked ONLY when selective sync actually persists ledger-affecting changes. */
  getJournalLedger?: () => { entries: unknown[]; lines: unknown[] };
  lastPgSyncSignatureRef: React.MutableRefObject<string>;
  syncRevisionRef: React.MutableRefObject<number | null>;
  pendingLegacyLocalMigrationRef: React.MutableRefObject<{
    userId: string;
    migratedCount: number;
  } | null>;
  onSessionExpired: () => void;
  onSyncConflict: (info: SyncConflictInfo) => void;
  onRemoteRevisionAhead?: (info: { localRevision: number | null; remoteRevision: number }) => void;
  syncWindowSinceDate?: string | null;
  debounceMs?: number;
}

const LEDGER_AFFECTING_DOMAINS = new Set([
  'transactions',
  'accounts',
  'debts',
  'investments',
  'coaList',
  'masterCategories',
  'journalEntries',
  'journalLines',
]);

export function usePostgresDebouncedSync({
  currentUser,
  loadingPg,
  isPgHydrated,
  pgHydrationError,
  syncPaused = false,
  isReadOnlyRole = false,
  payload,
  getJournalLedger,
  lastPgSyncSignatureRef,
  syncRevisionRef,
  pendingLegacyLocalMigrationRef,
  onSessionExpired,
  onSyncConflict,
  onRemoteRevisionAhead,
  syncWindowSinceDate = null,
  debounceMs = 900,
}: UsePostgresDebouncedSyncParams): void {
  const prevFingerprintsRef = useRef<SyncDomainFingerprints | null>(null);
  const prevTransactionsRef = useRef<Transaction[] | null>(null);
  const receiptOffloadWarnedRef = useRef<boolean>(false);
  const getJournalLedgerRef = useRef(getJournalLedger);
  getJournalLedgerRef.current = getJournalLedger;

  // Anti-data-loss lifecycle refs: track un-flushed debounce work and active HTTP writes
  const pendingTimerRef = useRef<number | null>(null);
  const inFlightSyncCountRef = useRef<number>(0);
  const pendingEmergencyFlushRef = useRef<(() => boolean) | null>(null);
  const lastRevisionCheckAtRef = useRef<number>(0);
  const revisionCheckInFlightRef = useRef<boolean>(false);
  const recoveryCheckedUserRef = useRef<string | null>(null);
  const lifecycleStateRef = useRef({
    isAuthenticated: Boolean(currentUser),
    isHydrated: isPgHydrated,
    isLoading: loadingPg,
    isSyncPaused: syncPaused,
    onSessionExpired,
    onSyncConflict,
    onRemoteRevisionAhead,
  });
  lifecycleStateRef.current = {
    isAuthenticated: Boolean(currentUser),
    isHydrated: isPgHydrated,
    isLoading: loadingPg,
    isSyncPaused: syncPaused,
    onSessionExpired,
    onSyncConflict,
    onRemoteRevisionAhead,
  };

  const latestPayloadRef = useRef(payload);
  latestPayloadRef.current = payload;

  // Seed baseline fingerprints once hydrated so the very first edit computes exact dirtyDomains
  useEffect(() => {
    if (isPgHydrated && !prevFingerprintsRef.current) {
      prevFingerprintsRef.current = computeSyncDomainFingerprints(
        latestPayloadRef.current
      ).fingerprints;
      prevTransactionsRef.current = latestPayloadRef.current.transactions;
    }
    if (!isPgHydrated) {
      prevFingerprintsRef.current = null;
      prevTransactionsRef.current = null;
      pendingEmergencyFlushRef.current = null;
      recoveryCheckedUserRef.current = null;
    }
  }, [isPgHydrated]);

  // Replay or reconcile any oversized (> 60 KB) tab-close sync staged before browser teardown
  useEffect(() => {
    if (!currentUser || !isPgHydrated || loadingPg || isReadOnlyRole || syncPaused) return;
    const activeUserId =
      currentUser.uid ||
      (currentUser as User & { id?: string }).id ||
      `user-${currentUser.username}`;
    if (recoveryCheckedUserRef.current === activeUserId) return;
    recoveryCheckedUserRef.current = activeUserId;

    void loadPendingSyncRecovery(activeUserId).then(async (recovery) => {
      if (!recovery) return;
      const decision = evaluatePendingSyncRecovery({
        recovery,
        serverRevision: syncRevisionRef.current,
      });
      if (decision === 'discard_expired') {
        clearPendingSyncRecovery(activeUserId);
        return;
      }
      if (decision === 'conflict') {
        clearPendingSyncRecovery(activeUserId);
        lifecycleStateRef.current.onSyncConflict({
          expectedRevision: recovery.expectedRevision,
          currentRevision: syncRevisionRef.current ?? undefined,
          detectedAt: new Date().toISOString(),
        });
        showToast({
          type: 'warning',
          title: 'Perubahan Tertunda Terdeteksi',
          message:
            'Ada perubahan sebelum tab ditutup yang berbeda versi dengan server. Periksa panel konflik untuk memilih tindakan.',
          duration: 6000,
        });
        return;
      }

      const replayBody: Record<string, unknown> = {
        ...recovery.syncBody,
        ...(syncRevisionRef.current !== null ? { expectedRevision: syncRevisionRef.current } : {}),
      };
      const replayRes = await syncToPostgres(replayBody, activeUserId);
      clearPendingSyncRecovery(activeUserId);
      if (replayRes.success) {
        const prevRev = syncRevisionRef.current;
        if (typeof replayRes.syncRevision === 'number') {
          syncRevisionRef.current = replayRes.syncRevision;
        }
        recordAuditEvent({
          domain: 'sync',
          action: 'sync.tab_close_recovery_replayed',
          summary: `Memulihkan perubahan tertunda dari penutupan tab sebelumnya (rev #${replayRes.syncRevision ?? '-'}).`,
          metadata: {
            byteLength: recovery.byteLength,
            dirtyDomains: recovery.dirtyDomains,
          },
        });
        showToast({
          type: 'success',
          title: 'Perubahan Tertunda Dipulihkan',
          message:
            'Perubahan yang tertunda saat tab ditutup sebelumnya telah disimpan ke server dan disegarkan.',
          duration: 5000,
        });
        if (typeof replayRes.syncRevision === 'number') {
          lifecycleStateRef.current.onRemoteRevisionAhead?.({
            localRevision: prevRev,
            remoteRevision: replayRes.syncRevision,
          });
        }
      } else if (replayRes.isConflict) {
        lifecycleStateRef.current.onSyncConflict({
          expectedRevision: recovery.expectedRevision,
          currentRevision: replayRes.currentRevision,
          detectedAt: new Date().toISOString(),
        });
      }
    });
  }, [currentUser, isPgHydrated, loadingPg, isReadOnlyRole, syncPaused, syncRevisionRef]);

  // Tab-close / app-background protection: flush pending dirty state via keepalive & warn on beforeunload
  useEffect(() => {
    const flushEmergencyIfPending = () => {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
      const flushFn = pendingEmergencyFlushRef.current;
      if (flushFn) {
        pendingEmergencyFlushRef.current = null;
        flushFn();
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      const hasUnsavedWork =
        pendingEmergencyFlushRef.current !== null || inFlightSyncCountRef.current > 0;
      if (!hasUnsavedWork) return;
      flushEmergencyIfPending();
      e.preventDefault();
      e.returnValue = '';
    };

    const handlePageHide = () => {
      if (pendingEmergencyFlushRef.current !== null) {
        flushEmergencyIfPending();
      }
    };

    const checkRemoteRevisionIfStale = () => {
      if (revisionCheckInFlightRef.current) return;
      const nowMs = Date.now();
      const state = lifecycleStateRef.current;
      const online = typeof navigator === 'undefined' ? true : navigator.onLine;
      if (
        !shouldPollSyncRevision({
          nowMs,
          lastCheckedAtMs: lastRevisionCheckAtRef.current,
          isAuthenticated: state.isAuthenticated,
          isHydrated: state.isHydrated,
          isLoading: state.isLoading,
          isSyncPaused: state.isSyncPaused,
          isSyncInFlight: inFlightSyncCountRef.current > 0,
          isOnline: online,
        })
      ) {
        return;
      }

      lastRevisionCheckAtRef.current = nowMs;
      revisionCheckInFlightRef.current = true;
      void fetchSyncRevisionPostgres()
        .then((probe) => {
          if (probe.isUnauthorized) {
            lifecycleStateRef.current.onSessionExpired();
            return;
          }
          if (!probe.ok || typeof probe.syncRevision !== 'number') return;

          const hasUnsavedLocalChanges =
            pendingEmergencyFlushRef.current !== null || pendingTimerRef.current !== null;
          const decision = evaluateRemoteRevisionCheck({
            localRevision: syncRevisionRef.current,
            remoteRevision: probe.syncRevision,
            hasUnsavedLocalChanges,
            isSyncInFlight: inFlightSyncCountRef.current > 0,
          });

          if (decision === 'silent_refresh') {
            lifecycleStateRef.current.onRemoteRevisionAhead?.({
              localRevision: syncRevisionRef.current,
              remoteRevision: probe.syncRevision,
            });
          } else if (decision === 'conflict_warning') {
            lifecycleStateRef.current.onSyncConflict({
              expectedRevision: syncRevisionRef.current,
              currentRevision: probe.syncRevision,
              detectedAt: new Date().toISOString(),
            });
          }
        })
        .catch(() => {
          // Non-fatal background freshness probe
        })
        .finally(() => {
          revisionCheckInFlightRef.current = false;
        });
    };

    const handleWindowFocus = () => {
      checkRemoteRevisionIfStale();
    };

    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'hidden' &&
        pendingEmergencyFlushRef.current !== null
      ) {
        flushEmergencyIfPending();
      } else if (document.visibilityState === 'visible') {
        checkRemoteRevisionIfStale();
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [syncRevisionRef]);

  useEffect(() => {
    if (
      !currentUser ||
      loadingPg ||
      !isPgHydrated ||
      pgHydrationError ||
      syncPaused ||
      isReadOnlyRole
    ) {
      pendingEmergencyFlushRef.current = null;
      return;
    }
    const activeUserId =
      currentUser.uid ||
      (currentUser as User & { id?: string }).id ||
      `user-${currentUser.username}`;

    const prepareSyncSnapshot = () => {
      const { fingerprints, compactSignature } = computeSyncDomainFingerprints(payload);
      const scopedSignature = `${activeUserId}:${compactSignature}`;
      if (scopedSignature === lastPgSyncSignatureRef.current) {
        return null;
      }
      const dirtyDomains = detectDirtySyncDomains(prevFingerprintsRef.current, fingerprints);
      return {
        fingerprints,
        scopedSignature,
        dirtyDomains,
        prevFingerprintsSnapshot: prevFingerprintsRef.current,
        prevTransactionsSnapshot: prevTransactionsRef.current,
      };
    };

    const buildSelectiveSyncBody = (dirtyDomains: string[]) => {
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

      const needsLazyJournal =
        Boolean(getJournalLedgerRef.current) &&
        (dirtyDomains.length === 0 ||
          dirtyDomains.some((d) => LEDGER_AFFECTING_DOMAINS.has(d)));
      const lazyLedger = needsLazyJournal ? getJournalLedgerRef.current?.() : null;
      const effectiveDirtyDomains =
        lazyLedger && dirtyDomains.length > 0 && !dirtyDomains.includes('journalEntries')
          ? [...dirtyDomains, 'journalEntries']
          : dirtyDomains;

      const syncBody: Record<string, unknown> = {
        ...payload,
        ...(lazyLedger
          ? {
              journalEntries: lazyLedger.entries,
              journalLines: lazyLedger.lines,
            }
          : {}),
        transactions: receiptBudget.transactionsForSync,
        dirtyDomains: effectiveDirtyDomains,
        ...(syncWindowSinceDate ? { syncWindowSinceDate } : {}),
        ...(syncRevisionRef.current !== null ? { expectedRevision: syncRevisionRef.current } : {}),
      };

      return { syncBody, lazyLedger, effectiveDirtyDomains, receiptBudget };
    };

    // Check synchronously if state actually differs from last synced signature so beforeunload knows immediately
    const preview = prepareSyncSnapshot();
    if (!preview) {
      pendingEmergencyFlushRef.current = null;
      return;
    }

    // Register synchronous keepalive emergency flush for tab close / backgrounding before debounce fires
    pendingEmergencyFlushRef.current = () => {
      const snapshot = prepareSyncSnapshot();
      if (!snapshot) return false;
      const { syncBody } = buildSelectiveSyncBody(snapshot.dirtyDomains);
      lastPgSyncSignatureRef.current = snapshot.scopedSignature;
      prevFingerprintsRef.current = snapshot.fingerprints;
      prevTransactionsRef.current = payload.transactions;
      return syncToPostgresKeepalive(syncBody, activeUserId);
    };

    const timer = window.setTimeout(() => {
      pendingTimerRef.current = null;
      pendingEmergencyFlushRef.current = null;

      const snapshot = prepareSyncSnapshot();
      if (!snapshot) {
        return;
      }

      const {
        fingerprints,
        scopedSignature,
        dirtyDomains,
        prevFingerprintsSnapshot,
        prevTransactionsSnapshot,
      } = snapshot;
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

      const runSelectiveSync = () => {
        const { syncBody, lazyLedger, effectiveDirtyDomains, receiptBudget } =
          buildSelectiveSyncBody(dirtyDomains);

        inFlightSyncCountRef.current += 1;
        return syncToPostgres(syncBody, activeUserId)
          .finally(() => {
            inFlightSyncCountRef.current = Math.max(0, inFlightSyncCountRef.current - 1);
          })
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
              const syncedJournalCount = lazyLedger
                ? lazyLedger.entries.length
                : Array.isArray(payload.journalEntries)
                  ? payload.journalEntries.length
                  : 0;
              recordAuditEvent({
                domain: 'sync',
                action: 'sync.saved',
                summary: `Sinkronisasi ${res.selective ? 'selektif' : 'penuh'} ke PostgreSQL berhasil (rev #${syncRevisionRef.current ?? '-'}, ${(res.appliedDomains?.length ?? effectiveDirtyDomains.length)} domain diperbarui).`,
                metadata: {
                  syncRevision: syncRevisionRef.current,
                  selective: res.selective,
                  dirtyDomains: effectiveDirtyDomains,
                  appliedDomains: res.appliedDomains,
                  transactions: payload.transactions.length,
                  accounts: payload.accounts.length,
                  journalEntries: syncedJournalCount,
                  offloadedReceiptCount: receiptBudget.offloadedReceiptCount,
                },
              });
              return;
            }

            // Restore previous snapshot on failure so subsequent retries send exact dirty domains
            prevFingerprintsRef.current = prevFingerprintsSnapshot;
            prevTransactionsRef.current = prevTransactionsSnapshot;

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
              lifecycleStateRef.current.onSessionExpired();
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
                  'Konflik revisi sinkronisasi (409); sinkronisasi otomatis dijeda hingga pengguna memilih tindakan.',
                metadata: {
                  expectedRevision: syncRevisionRef.current,
                  currentRevision: res.currentRevision,
                },
              });
              lifecycleStateRef.current.onSyncConflict({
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
              showToast({
                type: 'warning',
                title: 'Gagal Menyimpan ke Database',
                message: 'Perubahan belum tersimpan ke server. Periksa koneksi Anda sebelum menutup halaman.',
                duration: 5500,
              });
            }
          })
          .catch(() => {
            prevFingerprintsRef.current = prevFingerprintsSnapshot;
            prevTransactionsRef.current = prevTransactionsSnapshot;
            lastPgSyncSignatureRef.current = '';
            recordAuditEvent({
              domain: 'sync',
              action: 'sync.network_error',
              severity: 'critical',
              summary: 'Kegagalan jaringan saat mengirim pembaruan ke PostgreSQL.',
            });
            showToast({
              type: 'warning',
              title: 'Koneksi Database Terputus',
              message: 'Gagal mengirim perubahan ke server. Periksa internet Anda sebelum menutup tab.',
              duration: 5500,
            });
          });
      };

      if (incrementalDelta) {
        const expectedRev = syncRevisionRef.current;
        const runIncremental = async () => {
          if (incrementalDelta.kind === 'create') {
            const tx = incrementalDelta.tx;
            return createTransactionPostgres({
              id: tx.id,
              date: tx.date,
              accountId: tx.accountId,
              type: tx.type,
              category: tx.category,
              ...(tx.categoryId ? { categoryId: tx.categoryId } : {}),
              ...(tx.financialImpact ? { financialImpact: tx.financialImpact } : {}),
              description: tx.description,
              amount: Number(tx.amount),
              receiptType: tx.receiptType,
              ...(tx.receiptStorageKey ? { receiptStorageKey: tx.receiptStorageKey } : {}),
              ...(tx.receiptStorageProvider ? { receiptStorageProvider: tx.receiptStorageProvider } : {}),
              expectedRevision: expectedRev,
            });
          }
          if (incrementalDelta.kind === 'update') {
            const tx = incrementalDelta.tx;
            return updateTransactionPostgres(tx.id, {
              date: tx.date,
              accountId: tx.accountId,
              type: tx.type,
              category: tx.category,
              ...(tx.categoryId !== undefined ? { categoryId: tx.categoryId } : {}),
              ...(tx.financialImpact !== undefined ? { financialImpact: tx.financialImpact } : {}),
              description: tx.description,
              amount: Number(tx.amount),
              ...(tx.receiptType !== undefined ? { receiptType: tx.receiptType } : {}),
              ...(tx.receiptStorageKey !== undefined ? { receiptStorageKey: tx.receiptStorageKey } : {}),
              ...(tx.receiptStorageProvider !== undefined ? { receiptStorageProvider: tx.receiptStorageProvider } : {}),
              expectedRevision: expectedRev,
            });
          }
          return deleteTransactionPostgres(incrementalDelta.id, expectedRev);
        };

        inFlightSyncCountRef.current += 1;
        runIncremental()
          .finally(() => {
            inFlightSyncCountRef.current = Math.max(0, inFlightSyncCountRef.current - 1);
          })
          .then((res) => {
            if (res.ok) {
              clearPendingSyncRecovery(activeUserId);
              if (typeof res.syncRevision === 'number') {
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
              return;
            }

            if (res.isUnauthorized) {
              prevFingerprintsRef.current = prevFingerprintsSnapshot;
              prevTransactionsRef.current = prevTransactionsSnapshot;
              lastPgSyncSignatureRef.current = '';
              syncRevisionRef.current = null;
              secureStorage.removeItem('fin_current_user');
              lifecycleStateRef.current.onSessionExpired();
              showToast({
                type: 'warning',
                title: 'Sesi Login Berakhir',
                message: 'Sesi Anda telah kedaluwarsa. Silakan login kembali untuk melanjutkan.',
                duration: 5000,
              });
              return;
            }

            if (res.isConflict) {
              prevFingerprintsRef.current = prevFingerprintsSnapshot;
              prevTransactionsRef.current = prevTransactionsSnapshot;
              lifecycleStateRef.current.onSyncConflict({
                expectedRevision: syncRevisionRef.current,
                currentRevision: res.currentRevision,
                detectedAt: new Date().toISOString(),
              });
              return;
            }

            if (res.isForbiddenRole) {
              prevFingerprintsRef.current = prevFingerprintsSnapshot;
              prevTransactionsRef.current = prevTransactionsSnapshot;
              return;
            }

            // Immediate active fallback to selective sync so a single-row rejection NEVER causes silent data loss
            return runSelectiveSync();
          })
          .catch(() => {
            return runSelectiveSync();
          });
        return;
      }

      void runSelectiveSync();
    }, debounceMs);

    pendingTimerRef.current = timer;

    return () => {
      if (pendingTimerRef.current !== null) {
        window.clearTimeout(pendingTimerRef.current);
        pendingTimerRef.current = null;
      }
    };
  }, [
    currentUser,
    loadingPg,
    isPgHydrated,
    pgHydrationError,
    syncPaused,
    isReadOnlyRole,
    payload,
    debounceMs,
    lastPgSyncSignatureRef,
    pendingLegacyLocalMigrationRef,
    syncRevisionRef,
    syncWindowSinceDate,
  ]);
}
