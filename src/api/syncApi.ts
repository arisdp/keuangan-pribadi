import { showToast } from '../utils/toast';
import {
  clearPendingSyncRecovery,
  KEEPALIVE_SAFE_BYTE_LIMIT,
  measureUtf8ByteLength,
  savePendingSyncRecovery,
} from '../utils/pendingSyncRecovery';
import {
  apiFetch,
  apiFetchJson,
  buildSecureDbHeaders,
  clearInMemorySessionToken,
  logClientInteraction,
  sanitizeApiErrorResponse,
  SYSTEM_ERROR_MESSAGE,
} from './httpCore';
import { checkPostgresHealth } from './diagnosticsApi';

interface SyncApiResponse {
  success?: boolean;
  syncRevision?: number;
  selective?: boolean;
  appliedDomains?: string[];
  currentRevision?: number;
  code?: string;
  error?: string;
}

export interface SyncToPostgresResult {
  success: boolean;
  fallback: boolean;
  syncRevision?: number;
  selective?: boolean;
  appliedDomains?: string[];
  error?: string;
  isSchemaError?: boolean;
  isConflict?: boolean;
  currentRevision?: number;
  isUnauthorized?: boolean;
  isForbiddenRole?: boolean;
  isValidationError?: boolean;
}

export interface SyncFromPostgresOptions {
  /** ISO date YYYY-MM-DD lower bound for windowed hydration (e.g., last 24 months). */
  sinceDate?: string;
  /** Maximum number of recent transactions to hydrate in initial payload. */
  limit?: number;
  /** Explicitly request full historical hydration bypassing default window. */
  includeAll?: boolean;
}

export interface SyncRevisionProbeResult {
  ok: boolean;
  syncRevision?: number;
  updatedAt?: string | null;
  isUnauthorized?: boolean;
}

function attachUserIdToSyncCollections(
  data: Record<string, unknown>,
  cleanUserId: string
): Record<string, unknown> {
  const sanitizedData: Record<string, unknown> = { ...data };
  if (Array.isArray(sanitizedData.accounts)) {
    sanitizedData.accounts = sanitizedData.accounts.map((acc) => {
      const rec = acc && typeof acc === 'object' ? (acc as Record<string, unknown>) : {};
      return {
        ...rec,
        userId: rec.userId && String(rec.userId).trim() ? String(rec.userId).trim() : cleanUserId,
      };
    });
  }
  if (Array.isArray(sanitizedData.transactions)) {
    sanitizedData.transactions = sanitizedData.transactions.map((t) => {
      const rec = t && typeof t === 'object' ? (t as Record<string, unknown>) : {};
      return {
        ...rec,
        userId: rec.userId && String(rec.userId).trim() ? String(rec.userId).trim() : cleanUserId,
      };
    });
  }
  return sanitizedData;
}

export const syncToPostgres = async (
  data: Record<string, unknown>,
  userId: string
): Promise<SyncToPostgresResult> => {
  if (!userId || typeof userId !== 'string' || !userId.trim()) {
    return { success: false, fallback: false, error: 'Sesi pengguna tidak valid.' };
  }

  const sanitizedData = attachUserIdToSyncCollections(data, userId.trim());

  const maxRetries = 3;
  let attempt = 0;
  let lastErrorMsg = SYSTEM_ERROR_MESSAGE;

  while (attempt <= maxRetries) {
    if (attempt > 0) {
      const backoffDelay = Math.pow(2, attempt - 1) * 1000;
      await new Promise((resolve) => setTimeout(resolve, backoffDelay));
    }

    const result = await apiFetchJson<SyncApiResponse>('/api/db/sync', {
      method: 'POST',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify(sanitizedData),
    });

    if (!result.ok) {
      const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
      lastErrorMsg = intercepted.userMessage;

      if (result.status === 401) {
        clearInMemorySessionToken();
        logClientInteraction({
          action: 'POST /api/db/sync',
          status: 'FAILURE',
          statusCode: 401,
          message: 'Sesi login telah berakhir atau tidak valid.',
          errorCode: 'UNAUTHORIZED',
        });
        return {
          success: false,
          fallback: false,
          isUnauthorized: true,
          error: 'Sesi login telah berakhir. Silakan login kembali.',
        };
      }

      if (result.status === 403 && result.data?.code === 'FORBIDDEN_ROLE') {
        logClientInteraction({
          action: 'POST /api/db/sync',
          status: 'FAILURE',
          statusCode: 403,
          message: intercepted.userMessage,
          errorCode: 'FORBIDDEN_ROLE',
        });
        showToast({
          type: 'warning',
          title: 'Mode Hanya-Baca (Auditor)',
          message: intercepted.userMessage,
          duration: 5000,
        });
        return {
          success: false,
          fallback: false,
          isForbiddenRole: true,
          error: intercepted.userMessage,
        };
      }

      if (result.status === 409) {
        const currentRevision =
          typeof result.data?.currentRevision === 'number'
            ? result.data.currentRevision
            : undefined;
        logClientInteraction({
          action: 'POST /api/db/sync',
          status: 'WARNING',
          statusCode: 409,
          message: 'Konflik versi sinkronisasi terdeteksi; sinkronisasi otomatis dijeda.',
          errorCode: 'SYNC_REVISION_CONFLICT',
        });
        showToast({
          type: 'warning',
          title: 'Konflik Versi Sinkronisasi',
          message:
            'Data lebih baru ditemukan di server. Sinkronisasi dijeda agar perubahan tidak saling menimpa; pilih tindakan di banner atas.',
          duration: 6000,
        });
        return {
          success: false,
          fallback: false,
          isConflict: true,
          currentRevision,
          error: intercepted.userMessage,
        };
      }

      if (result.status === 400 && result.data?.code === 'VALIDATION_ERROR') {
        logClientInteraction({
          action: 'POST /api/db/sync',
          status: 'FAILURE',
          statusCode: 400,
          message: intercepted.userMessage,
          errorCode: 'VALIDATION_ERROR',
        });
        showToast({
          type: 'error',
          title: 'Validasi Data Sinkronisasi Ditolak',
          message: intercepted.userMessage,
          duration: 6000,
        });
        return {
          success: false,
          fallback: false,
          isValidationError: true,
          error: intercepted.userMessage,
        };
      }

      if (result.status === 422) {
        logClientInteraction({
          action: 'POST /api/db/sync',
          status: 'FAILURE',
          statusCode: 422,
          message: intercepted.userMessage,
          errorCode: result.data?.code || 'VALIDATION_FAILED',
        });
        showToast({
          type: 'error',
          title: 'Perubahan Ditolak Server',
          message: intercepted.userMessage,
          duration: 6000,
        });
        return {
          success: false,
          fallback: false,
          isValidationError: true,
          error: intercepted.userMessage,
        };
      }

      if (intercepted.isSchemaError) {
        logClientInteraction({
          action: 'POST /api/db/sync',
          status: 'FAILURE',
          statusCode: result.status || undefined,
          message: SYSTEM_ERROR_MESSAGE,
          errorCode: intercepted.errorCode,
        });

        showToast({
          type: 'error',
          title: 'Gagal Menyimpan Data',
          message: SYSTEM_ERROR_MESSAGE,
          duration: 5000,
        });

        return { success: false, fallback: false, error: SYSTEM_ERROR_MESSAGE, isSchemaError: true };
      }

      if (intercepted.isRetryable && attempt < maxRetries) {
        logClientInteraction({
          action: 'POST /api/db/sync',
          status: 'WARNING',
          statusCode: result.status || undefined,
          message: 'Mencoba ulang sinkronisasi ke server',
          errorCode: intercepted.errorCode,
        });

        attempt++;
        try {
          await checkPostgresHealth();
        } catch {}
        continue;
      }

      logClientInteraction({
        action: 'POST /api/db/sync',
        status: 'FAILURE',
        statusCode: result.status || undefined,
        message: intercepted.userMessage,
        errorCode: intercepted.errorCode,
      });

      showToast({
        type: 'error',
        title: 'Gagal Menyimpan Data',
        message: intercepted.userMessage,
        duration: 5000,
      });

      return { success: false, fallback: false, error: intercepted.userMessage };
    }

    logClientInteraction({
      action: 'POST /api/db/sync',
      status: 'SUCCESS',
      statusCode: result.status,
      message: 'Data berhasil disinkronisasi ke server',
    });

    if (attempt > 0) {
      showToast({
        type: 'success',
        title: 'Koneksi Server Pulih',
        message: 'Data berhasil disinkronkan setelah mencoba ulang.',
        duration: 3500,
      });
    }

    clearPendingSyncRecovery(userId.trim());

    return {
      success: true,
      fallback: false,
      syncRevision:
        typeof result.data?.syncRevision === 'number' ? result.data.syncRevision : undefined,
      selective: Boolean(result.data?.selective),
      appliedDomains: Array.isArray(result.data?.appliedDomains)
        ? result.data.appliedDomains
        : undefined,
    };
  }

  return { success: false, fallback: false, error: lastErrorMsg };
};

export const syncToPostgresKeepalive = (
  data: Record<string, unknown>,
  userId: string
): boolean => {
  if (!userId || typeof userId !== 'string' || !userId.trim()) {
    return false;
  }
  const cleanUserId = userId.trim();
  const sanitizedData = attachUserIdToSyncCollections(data, cleanUserId);

  try {
    const serialized = JSON.stringify(sanitizedData);
    const byteLength = measureUtf8ByteLength(serialized);
    const useKeepalive = byteLength <= KEEPALIVE_SAFE_BYTE_LIMIT;

    if (!useKeepalive) {
      // Browser silently cancels non-keepalive fetch() on tab close when payload > 60 KB.
      // Stage a user-scoped recovery snapshot synchronously so next launch replays or reconciles it safely.
      savePendingSyncRecovery({
        userId: cleanUserId,
        expectedRevision:
          typeof sanitizedData.expectedRevision === 'number'
            ? sanitizedData.expectedRevision
            : null,
        dirtyDomains: Array.isArray(sanitizedData.dirtyDomains)
          ? sanitizedData.dirtyDomains.map(String)
          : [],
        byteLength,
        syncBody: sanitizedData,
      });
    }

    void apiFetch('/api/db/sync', {
      method: 'POST',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: serialized,
      ...(useKeepalive ? { keepalive: true } : {}),
    })
      .then((res) => {
        if (res.ok) {
          clearPendingSyncRecovery(cleanUserId);
        }
      })
      .catch(() => {
        // Best-effort flush on tab teardown; oversized payloads remain staged in recovery storage
      });
    return true;
  } catch {
    return false;
  }
};

export const fetchSyncRevisionPostgres = async (): Promise<SyncRevisionProbeResult> => {
  const result = await apiFetchJson<{ syncRevision?: number; updatedAt?: string | null }>(
    '/api/db/sync-revision',
    {
      method: 'GET',
      cache: 'no-store',
      headers: buildSecureDbHeaders(),
    }
  );

  if (!result.ok || !result.data) {
    if (result.status === 401) {
      clearInMemorySessionToken();
      return { ok: false, isUnauthorized: true };
    }
    return { ok: false };
  }

  return {
    ok: true,
    syncRevision:
      typeof result.data.syncRevision === 'number' ? result.data.syncRevision : undefined,
    updatedAt: typeof result.data.updatedAt === 'string' ? result.data.updatedAt : null,
  };
};

export const syncFromPostgres = async (
  _userId?: string,
  options?: SyncFromPostgresOptions
) => {
  const qs = new URLSearchParams();
  if (options?.includeAll) {
    qs.set('includeAll', '1');
  } else {
    if (options?.sinceDate) qs.set('sinceDate', options.sinceDate);
    if (typeof options?.limit === 'number' && options.limit > 0) {
      qs.set('limit', String(Math.floor(options.limit)));
    }
  }
  const url = qs.toString() ? `/api/db/sync?${qs.toString()}` : '/api/db/sync';

  const result = await apiFetchJson<Record<string, unknown>>(url, {
    headers: buildSecureDbHeaders(),
  });

  if (!result.ok || !result.data) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });

    logClientInteraction({
      action: 'GET /api/db/sync',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.userMessage,
      errorCode: intercepted.errorCode,
    });

    if (result.status === 401) {
      clearInMemorySessionToken();
    }
    return {
      _syncError: true,
      _unauthorized: result.status === 401,
      _syncErrorMessage: intercepted.userMessage,
    };
  }

  logClientInteraction({
    action: 'GET /api/db/sync',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Berhasil mengunduh data dari server',
  });

  return result.data;
};
