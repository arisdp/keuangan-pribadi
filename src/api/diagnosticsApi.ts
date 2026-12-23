import {
  apiFetchJson,
  buildSecureDbHeaders,
  DEFAULT_POSTGRES_PROVIDER,
  DEFAULT_POSTGRES_SSL_MODE,
  getSecureDatabaseConfig,
  logClientInteraction,
  PostgresSslMode,
  SYSTEM_ERROR_MESSAGE,
  updateActivePostgresConfig,
} from './httpCore';

interface HealthApiResponse {
  status?: string;
  database?: string;
  details?: string;
  timestamp?: string;
  connection?: {
    provider?: string;
    configured?: boolean;
    sslMode?: PostgresSslMode;
    sslEnabled?: boolean;
    isPooled?: boolean;
  };
}

export interface HealthCheckResult {
  online: boolean;
  status: 'ok' | 'error' | 'unreachable';
  database: 'connected' | 'disconnected';
  latencyMs: number;
  details?: string;
  provider?: string;
  host?: string;
  port?: number;
  databaseName?: string;
  sslMode?: string;
  sslEnabled?: boolean;
  timestamp: string;
}

export interface ColumnInfo {
  column_name: string;
  data_type: string;
  is_nullable?: string;
  column_default?: string | null;
}

export interface TableSchemaResult {
  success: boolean;
  tableName: string;
  columns: ColumnInfo[];
  error?: string;
  details?: string;
}

export interface UsersInspectionResult {
  success: boolean;
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  fields: string[];
  error?: string;
  details?: string;
}

export const fetchServerDbLogs = async (
  limit = 5,
  _userId?: string
): Promise<Array<Record<string, unknown>>> => {
  const result = await apiFetchJson<{ logs?: Array<Record<string, unknown>> }>(
    `/api/db/logs?limit=${limit}`
  );
  if (!result.ok || !result.data) {
    return [];
  }
  return result.data.logs || [];
};

export const checkTableSchema = async (tableName = 'users'): Promise<TableSchemaResult> => {
  const result = await apiFetchJson<TableSchemaResult>(
    `/api/db/schema?table=${encodeURIComponent(tableName)}`,
    undefined,
    'Gagal memeriksa skema tabel.'
  );
  if (!result.ok || !result.data) {
    const msg = result.error?.userMessage || SYSTEM_ERROR_MESSAGE;
    return {
      success: false,
      tableName,
      columns: [],
      error: msg,
      details: msg,
    };
  }
  return result.data;
};

export const fetchUsersInspection = async (): Promise<UsersInspectionResult> => {
  const result = await apiFetchJson<UsersInspectionResult>(
    '/api/db/inspect-users',
    undefined,
    'Gagal memuat data diagnostik akun.'
  );
  if (!result.ok || !result.data) {
    const msg = result.error?.userMessage || SYSTEM_ERROR_MESSAGE;
    return {
      success: false,
      rows: [],
      rowCount: 0,
      fields: [],
      error: msg,
      details: msg,
    };
  }
  return result.data;
};

export const fixUsersSchema = async (): Promise<{
  success: boolean;
  message: string;
  details?: string;
}> => {
  const result = await apiFetchJson<{ success: boolean; message: string; details?: string }>(
    '/api/db/fix-users-schema',
    { method: 'POST' },
    'Gagal memperbarui skema database.'
  );
  if (!result.ok || !result.data?.success) {
    const msg = result.error?.userMessage || SYSTEM_ERROR_MESSAGE;
    return {
      success: false,
      message: msg,
      details: msg,
    };
  }
  return result.data;
};

export const rebuildDatabaseSchema = async (): Promise<{
  success: boolean;
  message: string;
  details?: string;
}> => {
  const result = await apiFetchJson<{ success: boolean; message: string; details?: string }>(
    '/api/db/rebuild-schema',
    { method: 'POST' },
    'Gagal membuat ulang skema database.'
  );
  if (!result.ok || !result.data?.success) {
    const msg = result.error?.userMessage || SYSTEM_ERROR_MESSAGE;
    return {
      success: false,
      message: msg,
      details: msg,
    };
  }
  return result.data;
};

export const checkPostgresHealth = async (): Promise<HealthCheckResult> => {
  const startTime = Date.now();
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const offlineResult: HealthCheckResult = {
      online: false,
      status: 'unreachable',
      database: 'disconnected',
      latencyMs: 0,
      details: 'Perangkat tidak terhubung ke jaringan internet (Offline).',
      timestamp: new Date().toISOString(),
    };
    logClientInteraction({
      action: 'PING /api/db/health',
      status: 'FAILURE',
      message: 'Network offline',
      details: offlineResult.details,
      errorCode: 'OFFLINE',
    });
    return offlineResult;
  }

  const result = await apiFetchJson<HealthApiResponse>('/api/db/health', {
    method: 'GET',
    cache: 'no-store',
    headers: buildSecureDbHeaders(),
  });
  const latencyMs = Date.now() - startTime;
  const data: HealthApiResponse = result.data || {};

  const connInfo = data.connection;
  if (connInfo) {
    const nextSsl = (connInfo.sslMode || DEFAULT_POSTGRES_SSL_MODE) as PostgresSslMode;
    updateActivePostgresConfig({
      provider: connInfo.provider || DEFAULT_POSTGRES_PROVIDER,
      configured: Boolean(connInfo.configured ?? true),
      sslMode: nextSsl,
      isPooled: Boolean(connInfo.isPooled),
      sanitizedUrl: `postgresql://***@protected-cloud-db?sslmode=${nextSsl}`,
    });
  }

  const activeConfig = getSecureDatabaseConfig();

  if (result.ok && data.status === 'ok') {
    const okResult: HealthCheckResult = {
      online: true,
      status: 'ok',
      database: 'connected',
      latencyMs,
      provider: connInfo?.provider || activeConfig.provider || DEFAULT_POSTGRES_PROVIDER,
      sslMode: connInfo?.sslMode || activeConfig.sslMode,
      sslEnabled: connInfo?.sslEnabled ?? true,
      details: `Koneksi ke server API dan layanan database (SSL: ${connInfo?.sslMode || DEFAULT_POSTGRES_SSL_MODE}) berjalan normal.`,
      timestamp: data.timestamp || new Date().toISOString(),
    };
    logClientInteraction({
      action: 'PING /api/db/health',
      status: 'SUCCESS',
      statusCode: result.status,
      message: 'Koneksi server normal',
      details: `SSL: ${okResult.sslMode} | Latency: ${latencyMs}ms`,
    });
    return okResult;
  }

  const isUnreachable = result.status === 0;
  const safeDetails = result.error?.userMessage || SYSTEM_ERROR_MESSAGE;
  const errResult: HealthCheckResult = {
    online: true,
    status: isUnreachable ? 'unreachable' : 'error',
    database: 'disconnected',
    latencyMs,
    provider: connInfo?.provider || activeConfig.provider || DEFAULT_POSTGRES_PROVIDER,
    sslMode: connInfo?.sslMode || activeConfig.sslMode,
    sslEnabled: connInfo?.sslEnabled ?? true,
    details: safeDetails,
    timestamp: new Date().toISOString(),
  };

  logClientInteraction({
    action: 'PING /api/db/health',
    status: 'FAILURE',
    statusCode: result.status || undefined,
    message: isUnreachable
      ? 'Server tidak dapat dijangkau'
      : 'Layanan database sedang mengalami gangguan',
    details: safeDetails,
    errorCode: result.error?.errorCode || 'SYSTEM_ERROR',
  });

  return errResult;
};
