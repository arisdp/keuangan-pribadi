import { showToast } from './utils/toast';
import { secureStorage } from './utils/secureStorage';
import { filterSensitiveLogText } from './utils/logger';
import type { Transaction, WorkspaceRole } from './types';

export class ApiClientError extends Error {
  details: string;
  isSystemError: boolean;

  constructor(message: string, options: { details?: string; isSystemError?: boolean } = {}) {
    super(message);
    this.name = 'ApiClientError';
    this.details = options.details ?? '';
    this.isSystemError = Boolean(options.isSystemError);
  }
}

export interface AuthUserPayload {
  id: string;
  username: string;
  email?: string;
  fullName: string;
  role?: WorkspaceRole;
}

export interface AuthSessionResponse {
  success?: boolean;
  authenticated?: boolean;
  user?: AuthUserPayload;
  sessionToken?: string;
  message?: string;
  error?: string;
}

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

interface SyncApiResponse {
  success?: boolean;
  syncRevision?: number;
  selective?: boolean;
  appliedDomains?: string[];
  currentRevision?: number;
  code?: string;
  error?: string;
}

export const DEFAULT_POSTGRES_PROVIDER = 'Neon PostgreSQL';
export const DEFAULT_POSTGRES_SSL_MODE: PostgresSslMode = 'require';

export const SYSTEM_ERROR_MESSAGE = 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.';
export const NETWORK_ERROR_MESSAGE = 'Koneksi ke server terganggu. Periksa jaringan Anda lalu coba lagi.';

export type PostgresSslMode = 'disable' | 'allow' | 'prefer' | 'require' | 'verify-ca' | 'verify-full';

export interface PostgresConnectionConfig {
  provider: string;
  configured: boolean;
  host: string;
  port: number;
  database: string;
  username?: string;
  sslMode: PostgresSslMode;
  ssl: false | {
    mode: PostgresSslMode;
    rejectUnauthorized: boolean;
  };
  isPooled?: boolean;
  sanitizedUrl: string;
}

export interface InterceptedApiError {
  userMessage: string;
  statusCode?: number;
  isSystemError: boolean;
  isSchemaError: boolean;
  isConnectionError: boolean;
  isRetryable: boolean;
  errorCode: string;
}

const PG_SCHEMA_SQLSTATES = new Set(['42703', '42P01', '23502', '22P02', '42000', '42601']);
const PG_CONN_SQLSTATES = new Set(['08000', '08001', '08003', '08006', '57P01', '57P02', '57P03', '53300']);
const PG_SQLSTATE_REGEX = /^(?:08|22|23|40|42|53|54|55|57|58|F0|HV|P0|XX)[0-9A-Z]{3}$/;

const DATABASE_OR_INTERNAL_ERROR_PATTERNS: RegExp[] = [
  /\b(?:postgres(?:ql)?|neondb|neon\.tech|drizzle|pg_catalog|information_schema|sqlstate|sql\s+state)\b/i,
  /\b(?:syntax\s+error(?:\s+at\s+or\s+near)?|relation\s+["'`]?[\w.]+["'`]?\s+does\s+not\s+exist|column\s+["'`]?[\w.]+["'`]?\s+does\s+not\s+exist)\b/i,
  /\b(?:failed\s+query|query\s+failed|violates\s+(?:foreign\s+key|not-null|check|unique)\s+constraint|duplicate\s+key\s+value)\b/i,
  /\b(?:select\s+.+\s+from|insert\s+into|update\s+[\w."]+\s+set|delete\s+from|alter\s+table|drop\s+table|create\s+table)\b/i,
  /\b(?:econnrefused|econnreset|etimedout|enotfound|epipe|sslmode|connection\s+terminated|client\s+has\s+encountered\s+a\s+connection\s+error|too\s+many\s+clients|pool\s+is\s+closed)\b/i,
  /\b(?:database_url|neon_database_url|firebase_|pgpassword|stack\s+trace)\b/i,
  /\b(?:postgres(?:ql)?:\/\/|mysql:\/\/|mongodb(?:\+srv)?:\/\/)\b/i,
  /<!doctype\s+html|<html[\s>]/i,
];

/**
 * Mendeteksi apakah pesan/status error mengandung detail internal database,
 * sintaks SQL, kode SQLSTATE PostgreSQL, atau kegagalan server 5xx.
 */
export function isDatabaseOrSystemError(
  rawText: string,
  statusCode?: number,
  errorCode?: string
): boolean {
  if (typeof statusCode === 'number' && statusCode >= 500) {
    return true;
  }

  const cleanCode = String(errorCode || '').trim().toUpperCase();
  if (
    cleanCode &&
    (PG_SCHEMA_SQLSTATES.has(cleanCode) ||
      PG_CONN_SQLSTATES.has(cleanCode) ||
      PG_SQLSTATE_REGEX.test(cleanCode))
  ) {
    return true;
  }

  if (!rawText) return false;
  return DATABASE_OR_INTERNAL_ERROR_PATTERNS.some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(rawText);
  });
}

/**
 * Global Error Response Interceptor:
 * - Menyensor seluruh pesan error level database (detail koneksi PostgreSQL, sintaks query,
 *   SQLSTATE, stack trace, error 5xx) menjadi pesan ramah pengguna berbahasa Indonesia.
 * - Mempertahankan pesan validasi form HTTP 4xx yang aman dan membantu pengguna
 *   setelah tetap melewati penyaringan pola sensitif.
 */
export function sanitizeApiErrorResponse(input: {
  status?: number;
  body?: unknown;
  rawText?: string;
  networkError?: unknown;
  fallbackValidationMessage?: string;
}): InterceptedApiError {
  if (input.networkError !== undefined) {
    return {
      userMessage: NETWORK_ERROR_MESSAGE,
      isSystemError: true,
      isSchemaError: false,
      isConnectionError: true,
      isRetryable: true,
      errorCode: 'NETWORK_ERROR',
    };
  }

  const statusCode = input.status;
  const body =
    input.body && typeof input.body === 'object'
      ? (input.body as Record<string, unknown>)
      : null;
  const candidateCode = String(body?.sqlState || body?.code || '').trim().toUpperCase();

  const rawCombined = [
    typeof body?.error === 'string' ? body.error : '',
    typeof body?.details === 'string' ? body.details : '',
    typeof body?.message === 'string' ? body.message : '',
    typeof input.rawText === 'string' ? input.rawText : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const isSchemaError =
    PG_SCHEMA_SQLSTATES.has(candidateCode) ||
    /\b(?:column\s+["'`]?[\w.]+["'`]?\s+does\s+not\s+exist|relation\s+["'`]?[\w.]+["'`]?\s+does\s+not\s+exist|violates\s+not-null|invalid\s+input\s+syntax|syntax\s+error)\b/i.test(
      rawCombined
    );

  const isConnectionError =
    PG_CONN_SQLSTATES.has(candidateCode) ||
    /\b(?:econnrefused|econnreset|etimedout|enotfound|terminated|connection|timeout|unreachable|compute|endpoint)\b/i.test(
      rawCombined
    ) ||
    (typeof statusCode === 'number' && statusCode >= 500);

  const isDbOrServer =
    isSchemaError ||
    isDatabaseOrSystemError(rawCombined, statusCode, candidateCode);

  if (isDbOrServer) {
    return {
      userMessage: SYSTEM_ERROR_MESSAGE,
      statusCode,
      isSystemError: true,
      isSchemaError,
      isConnectionError,
      isRetryable: isConnectionError && !isSchemaError,
      errorCode: isSchemaError
        ? 'SYSTEM_SCHEMA_ERROR'
        : isConnectionError
          ? 'SYSTEM_CONNECTION_ERROR'
          : 'SYSTEM_ERROR',
    };
  }

  // HTTP 4xx safe validation error path (e.g., invalid login, missing fields, duplicate username)
  const rawValidationMsg =
    (typeof body?.error === 'string' && body.error.trim()) ||
    (typeof body?.message === 'string' && body.message.trim()) ||
    input.fallbackValidationMessage ||
    SYSTEM_ERROR_MESSAGE;

  const cleanedValidation = filterSensitiveLogText(rawValidationMsg).trim();

  return {
    userMessage: cleanedValidation || SYSTEM_ERROR_MESSAGE,
    statusCode,
    isSystemError: false,
    isSchemaError: false,
    isConnectionError: false,
    isRetryable: false,
    errorCode: typeof statusCode === 'number' ? `HTTP_${statusCode}` : 'VALIDATION_ERROR',
  };
}

interface InterceptedFetchResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: InterceptedApiError;
}

// Strictly in-memory session token (NEVER persisted to localStorage or sessionStorage).
// Guarantees reliable authentication inside cross-site iframes even if third-party cookies are blocked.
let inMemorySessionToken: string | null = null;

export function setInMemorySessionToken(token?: string | null): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  inMemorySessionToken = clean.length > 0 ? clean : null;
}

export function clearInMemorySessionToken(): void {
  inMemorySessionToken = null;
}

export function getAuthHeaders(extraHeaders?: HeadersInit): Headers {
  const headers = new Headers(extraHeaders);
  if (!headers.has('X-Requested-With')) {
    headers.set('X-Requested-With', 'XMLHttpRequest');
  }
  if (inMemorySessionToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }
  return headers;
}

/**
 * Authenticated fetch helper for same-origin `/api/*` calls.
 * Never mutates `window.fetch` (which may be getter-only in sandboxed iframes).
 */
export function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input instanceof Request
          ? input.url
          : '';

  const isSameOriginApi =
    typeof rawUrl === 'string' &&
    (rawUrl.startsWith('/api/') ||
      rawUrl === '/api' ||
      (typeof window !== 'undefined' &&
        typeof window.location?.origin === 'string' &&
        (rawUrl.startsWith(`${window.location.origin}/api/`) ||
          rawUrl === `${window.location.origin}/api`)));

  if (!isSameOriginApi) {
    return fetch(input, init);
  }

  return fetch(input, {
    credentials: 'same-origin',
    ...init,
    headers: getAuthHeaders(init?.headers ?? (input instanceof Request ? input.headers : undefined)),
  });
}

/**
 * Pembungkus fetch terpusat untuk seluruh panggilan di apiClient.ts
 * agar setiap respons error melewati interceptor penyensor database secara konsisten.
 */
async function apiFetchJson<T = unknown>(
  url: string,
  init?: RequestInit,
  fallbackValidationMessage?: string
): Promise<InterceptedFetchResult<T>> {
  let res: Response;
  try {
    res = await apiFetch(url, init);
  } catch (networkError) {
    return {
      ok: false,
      status: 0,
      data: null,
      error: sanitizeApiErrorResponse({ networkError }),
    };
  }

  let rawText = '';
  let parsedBody: unknown = null;
  try {
    rawText = await res.text();
    parsedBody = rawText ? JSON.parse(rawText) : null;
  } catch {
    parsedBody = null;
  }

  if (!res.ok) {
    return {
      ok: false,
      status: res.status,
      data: parsedBody as T | null,
      error: sanitizeApiErrorResponse({
        status: res.status,
        body: parsedBody,
        rawText,
        fallbackValidationMessage,
      }),
    };
  }

  return {
    ok: true,
    status: res.status,
    data: parsedBody as T,
  };
}

export function parseSecurePostgresConfig(connectionUrl?: string): PostgresConnectionConfig {
  const cleanUrl = (connectionUrl || '').trim();
  if (!cleanUrl) {
    return {
      provider: DEFAULT_POSTGRES_PROVIDER,
      configured: false,
      host: 'protected-cloud-db',
      port: 5432,
      database: 'protected',
      sslMode: DEFAULT_POSTGRES_SSL_MODE,
      ssl: {
        mode: DEFAULT_POSTGRES_SSL_MODE,
        rejectUnauthorized: false,
      },
      isPooled: true,
      sanitizedUrl: 'postgresql://***@protected-cloud-db?sslmode=require',
    };
  }

  const parsed = new URL(cleanUrl);
  const rawSslMode = (parsed.searchParams.get('sslmode') || DEFAULT_POSTGRES_SSL_MODE).toLowerCase() as PostgresSslMode;
  const sslEnabled = rawSslMode !== 'disable';
  const isStrictVerify = rawSslMode === 'verify-full' || rawSslMode === 'verify-ca';

  const host = parsed.hostname;
  const port = parsed.port ? parseInt(parsed.port, 10) : 5432;
  const database = parsed.pathname.replace(/^\//, '') || 'neondb';
  const username = decodeURIComponent(parsed.username);

  return {
    provider: DEFAULT_POSTGRES_PROVIDER,
    configured: true,
    host,
    port,
    database,
    username,
    sslMode: rawSslMode,
    ssl: sslEnabled
      ? {
        mode: rawSslMode,
        rejectUnauthorized: isStrictVerify,
      }
      : false,
    isPooled: host.includes('-pooler'),
    sanitizedUrl: `postgresql://***@protected-cloud-db?sslmode=${rawSslMode}`,
  };
}

let activePostgresConfig: PostgresConnectionConfig = parseSecurePostgresConfig();

export const getSecureDatabaseConfig = (): PostgresConnectionConfig => activePostgresConfig;

const buildSecureDbHeaders = (extraHeaders: Record<string, string> = {}): Record<string, string> => ({
  'X-Database-Provider': 'neon-postgresql',
  'X-Database-SSL-Mode': activePostgresConfig.sslMode,
  ...extraHeaders,
});

export interface PostgresUserCredentials {
  username?: string;
  email?: string;
  password?: string;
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

export interface ClientLogEntry {
  id: string;
  timestamp: string;
  action: string;
  status: 'SUCCESS' | 'FAILURE' | 'WARNING';
  statusCode?: number;
  message: string;
  details?: string;
  errorCode?: string;
}

const CLIENT_LOGS_KEY = 'nusantara_client_db_logs';
const MAX_CLIENT_LOGS = 20;

const sanitizeClientLogField = (text?: string): string | undefined => {
  if (!text) return undefined;
  if (isDatabaseOrSystemError(text)) {
    return SYSTEM_ERROR_MESSAGE;
  }
  return filterSensitiveLogText(text);
};

export const logClientInteraction = (entry: Omit<ClientLogEntry, 'id' | 'timestamp'>) => {
  try {
    const existingStr = secureStorage.getItem(CLIENT_LOGS_KEY);
    const logs: ClientLogEntry[] = existingStr ? JSON.parse(existingStr) : [];
    const safeMessage = sanitizeClientLogField(entry.message) || SYSTEM_ERROR_MESSAGE;
    const safeDetails = sanitizeClientLogField(entry.details);
    const safeAction = filterSensitiveLogText(entry.action);
    const safeErrorCode = entry.errorCode ? filterSensitiveLogText(entry.errorCode) : undefined;

    const newEntry: ClientLogEntry = {
      id: `clog-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      action: safeAction,
      status: entry.status,
      ...(entry.statusCode !== undefined ? { statusCode: entry.statusCode } : {}),
      message: safeMessage,
      ...(safeDetails ? { details: safeDetails } : {}),
      ...(safeErrorCode ? { errorCode: safeErrorCode } : {}),
    };
    logs.unshift(newEntry);
    if (logs.length > MAX_CLIENT_LOGS) {
      logs.length = MAX_CLIENT_LOGS;
    }
    secureStorage.setItem(CLIENT_LOGS_KEY, JSON.stringify(logs));
  } catch {
    // Ignore storage quota errors silently
  }
};

export const getClientInteractionLogs = (): ClientLogEntry[] => {
  try {
    const existingStr = secureStorage.getItem(CLIENT_LOGS_KEY);
    return existingStr ? JSON.parse(existingStr) : [];
  } catch {
    return [];
  }
};

export const clearClientInteractionLogs = () => {
  try {
    secureStorage.removeItem(CLIENT_LOGS_KEY);
  } catch { }
};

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

export interface UsersInspectionResult {
  success: boolean;
  rows: Array<Record<string, unknown>>;
  rowCount: number;
  fields: string[];
  error?: string;
  details?: string;
}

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

export const fixUsersSchema = async (): Promise<{ success: boolean; message: string; details?: string }> => {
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

export const rebuildDatabaseSchema = async (): Promise<{ success: boolean; message: string; details?: string }> => {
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
      timestamp: new Date().toISOString()
    };
    logClientInteraction({
      action: 'PING /api/db/health',
      status: 'FAILURE',
      message: 'Network offline',
      details: offlineResult.details,
      errorCode: 'OFFLINE'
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
    activePostgresConfig = {
      ...activePostgresConfig,
      provider: connInfo.provider || DEFAULT_POSTGRES_PROVIDER,
      configured: Boolean(connInfo.configured ?? true),
      sslMode: (connInfo.sslMode || DEFAULT_POSTGRES_SSL_MODE) as PostgresSslMode,
      isPooled: Boolean(connInfo.isPooled),
      sanitizedUrl: `postgresql://***@protected-cloud-db?sslmode=${connInfo.sslMode || DEFAULT_POSTGRES_SSL_MODE}`,
    };
  }

  if (result.ok && data.status === 'ok') {
    const okResult: HealthCheckResult = {
      online: true,
      status: 'ok',
      database: 'connected',
      latencyMs,
      provider: connInfo?.provider || activePostgresConfig.provider || DEFAULT_POSTGRES_PROVIDER,
      sslMode: connInfo?.sslMode || activePostgresConfig.sslMode,
      sslEnabled: connInfo?.sslEnabled ?? true,
      details: `Koneksi ke server API dan layanan database (SSL: ${connInfo?.sslMode || DEFAULT_POSTGRES_SSL_MODE}) berjalan normal.`,
      timestamp: data.timestamp || new Date().toISOString()
    };
    logClientInteraction({
      action: 'PING /api/db/health',
      status: 'SUCCESS',
      statusCode: result.status,
      message: 'Koneksi server normal',
      details: `SSL: ${okResult.sslMode} | Latency: ${latencyMs}ms`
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
    provider: connInfo?.provider || activePostgresConfig.provider || DEFAULT_POSTGRES_PROVIDER,
    sslMode: connInfo?.sslMode || activePostgresConfig.sslMode,
    sslEnabled: connInfo?.sslEnabled ?? true,
    details: safeDetails,
    timestamp: new Date().toISOString()
  };

  logClientInteraction({
    action: 'PING /api/db/health',
    status: 'FAILURE',
    statusCode: result.status || undefined,
    message: isUnreachable ? 'Server tidak dapat dijangkau' : 'Layanan database sedang mengalami gangguan',
    details: safeDetails,
    errorCode: result.error?.errorCode || 'SYSTEM_ERROR'
  });

  return errResult;
};

export const loginUserPostgres = async (
  credentials: PostgresUserCredentials
): Promise<AuthSessionResponse | null> => {
  const result = await apiFetchJson<AuthSessionResponse>(
    '/api/db/auth/login',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify(credentials),
    },
    'Username/Email atau Password tidak cocok.'
  );

  if (!result.ok) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/login',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.isSystemError ? SYSTEM_ERROR_MESSAGE : 'Autentikasi login tidak berhasil',
      errorCode: intercepted.errorCode,
    });

    throw new ApiClientError(intercepted.userMessage, {
      details: intercepted.isSystemError ? SYSTEM_ERROR_MESSAGE : '',
      isSystemError: intercepted.isSystemError,
    });
  }

  if (typeof result.data?.sessionToken === 'string') {
    setInMemorySessionToken(result.data.sessionToken);
  }

  logClientInteraction({
    action: 'POST /api/db/auth/login',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Autentikasi login berhasil'
  });

  return result.data;
};

export const registerUserPostgres = async (userData: {
  username: string;
  password?: string;
  email?: string;
  fullName: string;
}): Promise<AuthSessionResponse | null> => {
  const result = await apiFetchJson<AuthSessionResponse>(
    '/api/db/auth/register',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify(userData),
    },
    'Gagal mendaftar akun baru. Periksa kembali data yang diisi.'
  );

  if (!result.ok) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/register',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.isSystemError ? SYSTEM_ERROR_MESSAGE : 'Pendaftaran akun tidak berhasil',
      errorCode: intercepted.errorCode,
    });

    throw new ApiClientError(intercepted.userMessage, {
      details: intercepted.isSystemError ? SYSTEM_ERROR_MESSAGE : '',
      isSystemError: intercepted.isSystemError,
    });
  }

  if (typeof result.data?.sessionToken === 'string') {
    setInMemorySessionToken(result.data.sessionToken);
  }

  logClientInteraction({
    action: 'POST /api/db/auth/register',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Pendaftaran akun berhasil'
  });

  return result.data;
};

export interface ForgotPasswordResponse {
  success: boolean;
  message: string;
  emailDeliveryConfigured?: boolean;
}

export const requestForgotPasswordPostgres = async (
  identifier: string
): Promise<ForgotPasswordResponse> => {
  const result = await apiFetchJson<ForgotPasswordResponse>(
    '/api/db/auth/forgot-password',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ identifier }),
    },
    'Gagal memproses permintaan pemulihan password.'
  );

  if (!result.ok || !result.data) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/forgot-password',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.isSystemError ? SYSTEM_ERROR_MESSAGE : 'Permintaan reset password tidak berhasil',
      errorCode: intercepted.errorCode,
    });
    throw new Error(intercepted.userMessage);
  }

  logClientInteraction({
    action: 'POST /api/db/auth/forgot-password',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Permintaan pemulihan password telah diproses',
  });

  return result.data;
};

export const resetPasswordWithEmailTokenPostgres = async (params: {
  token: string;
  newPassword: string;
}): Promise<{ success: boolean; message: string }> => {
  const result = await apiFetchJson<{ success: boolean; message: string }>(
    '/api/db/auth/reset-password-token',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        token: params.token,
        newPassword: params.newPassword,
      }),
    },
    'Gagal mengatur ulang kata sandi dengan token email.'
  );

  if (!result.ok || !result.data) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/reset-password-token',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.isSystemError
        ? SYSTEM_ERROR_MESSAGE
        : 'Reset kata sandi dengan token email gagal',
      errorCode: intercepted.errorCode,
    });
    throw new Error(intercepted.userMessage);
  }

  logClientInteraction({
    action: 'POST /api/db/auth/reset-password-token',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Kata sandi berhasil diatur ulang via token email',
  });

  return result.data;
};

export const fetchCurrentSessionUser = async (): Promise<{
  authenticated: boolean;
  user?: AuthUserPayload;
}> => {
  const result = await apiFetchJson<AuthSessionResponse>('/api/db/auth/me', {
    method: 'GET',
    cache: 'no-store',
  });
  if (!result.ok || !result.data?.authenticated || !result.data?.user) {
    if (result.status === 401) {
      clearInMemorySessionToken();
    }
    return { authenticated: false };
  }
  if (typeof result.data?.sessionToken === 'string') {
    setInMemorySessionToken(result.data.sessionToken);
  }
  return {
    authenticated: true,
    user: result.data.user,
  };
};

export const logoutUserPostgres = async (): Promise<{ success: boolean }> => {
  const result = await apiFetchJson<{ success?: boolean }>('/api/db/auth/logout', {
    method: 'POST',
    headers: buildSecureDbHeaders(),
  });
  clearInMemorySessionToken();
  logClientInteraction({
    action: 'POST /api/db/auth/logout',
    status: result.ok ? 'SUCCESS' : 'WARNING',
    statusCode: result.status || undefined,
    message: result.ok ? 'Sesi server berhasil ditutup' : 'Gagal menutup sesi server',
  });
  return { success: result.ok };
};

export const changePasswordPostgres = async (
  currentPassword: string,
  newPassword: string
): Promise<AuthSessionResponse | null> => {
  const result = await apiFetchJson<AuthSessionResponse>(
    '/api/db/auth/change-password',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ currentPassword, newPassword }),
    },
    'Gagal mengubah password akun.'
  );

  if (!result.ok) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'POST /api/db/auth/change-password',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.userMessage,
      errorCode: intercepted.errorCode,
    });
    throw new Error(intercepted.userMessage);
  }

  if (typeof result.data?.sessionToken === 'string') {
    setInMemorySessionToken(result.data.sessionToken);
  }
  logClientInteraction({
    action: 'POST /api/db/auth/change-password',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Password berhasil diperbarui',
  });

  return result.data;
};

export const deleteAccountPostgres = async (
  confirmText: string,
  password?: string
): Promise<{ success?: boolean; message?: string } | null> => {
  const result = await apiFetchJson<{ success?: boolean; message?: string }>(
    '/api/db/me',
    {
      method: 'DELETE',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: JSON.stringify({ confirmText, password }),
    },
    'Gagal menghapus akun.'
  );

  if (!result.ok) {
    const intercepted = result.error || sanitizeApiErrorResponse({ status: result.status });
    logClientInteraction({
      action: 'DELETE /api/db/me',
      status: 'FAILURE',
      statusCode: result.status || undefined,
      message: intercepted.userMessage,
      errorCode: intercepted.errorCode,
    });
    throw new Error(intercepted.userMessage);
  }

  clearInMemorySessionToken();
  logClientInteraction({
    action: 'DELETE /api/db/me',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Akun dihapus secara permanen',
  });

  return result.data;
};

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

export const syncToPostgres = async (
  data: Record<string, unknown>,
  userId: string
): Promise<SyncToPostgresResult> => {
  if (!userId || typeof userId !== 'string' || !userId.trim()) {
    return { success: false, fallback: false, error: 'Sesi pengguna tidak valid.' };
  }

  const cleanUserId = userId.trim();

  // Enforce valid userId association (sensitive text fields including accountNumber are encrypted server-side with AES-256-GCM)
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

  // Exponential backoff retry mechanism with global error response redaction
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
      body: JSON.stringify(sanitizedData)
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
        const currentRevision = typeof result.data?.currentRevision === 'number'
          ? result.data.currentRevision
          : undefined;
        logClientInteraction({
          action: 'POST /api/db/sync',
          status: 'WARNING',
          statusCode: 409,
          message: 'Konflik versi sinkronisasi terdeteksi — sinkronisasi otomatis dijeda.',
          errorCode: 'SYNC_REVISION_CONFLICT',
        });
        showToast({
          type: 'warning',
          title: 'Konflik Versi Sinkronisasi',
          message: 'Data lebih baru ditemukan di server. Sinkronisasi dijeda agar perubahan tidak saling menimpa — pilih tindakan di banner atas.',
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

      if (result.status === 422) {
        logClientInteraction({
          action: 'POST /api/db/sync',
          status: 'FAILURE',
          statusCode: 422,
          message: intercepted.userMessage,
          errorCode: 'JOURNAL_VALIDATION_FAILED',
        });
        showToast({
          type: 'error',
          title: 'Validasi Jurnal Ditolak Server',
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
        } catch { }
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
      message: 'Data berhasil disinkronisasi ke server'
    });

    if (attempt > 0) {
      showToast({
        type: 'success',
        title: 'Koneksi Server Pulih',
        message: 'Data berhasil disinkronkan setelah mencoba ulang.',
        duration: 3500
      });
    }

    return {
      success: true,
      fallback: false,
      syncRevision: typeof result.data?.syncRevision === 'number' ? result.data.syncRevision : undefined,
      selective: Boolean(result.data?.selective),
      appliedDomains: Array.isArray(result.data?.appliedDomains) ? result.data.appliedDomains : undefined,
    };
  }

  return { success: false, fallback: false, error: lastErrorMsg };
};

/**
 * Emergency best-effort flush invoked on `pagehide` / `visibilitychange` (`hidden`) / `beforeunload`
 * so recent changes waiting inside the debounce timer are dispatched before a tab closes.
 * Uses `keepalive: true` when payload size is safely under the browser 64 KB keepalive ceiling.
 */
export const syncToPostgresKeepalive = (
  data: Record<string, unknown>,
  userId: string
): boolean => {
  if (!userId || typeof userId !== 'string' || !userId.trim()) {
    return false;
  }
  const cleanUserId = userId.trim();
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

  try {
    const serialized = JSON.stringify(sanitizedData);
    const byteLength =
      typeof TextEncoder !== 'undefined'
        ? new TextEncoder().encode(serialized).length
        : serialized.length;
    const useKeepalive = byteLength <= 60_000;

    void apiFetch('/api/db/sync', {
      method: 'POST',
      headers: buildSecureDbHeaders({
        'Content-Type': 'application/json',
      }),
      body: serialized,
      ...(useKeepalive ? { keepalive: true } : {}),
    }).catch(() => {
      // Best-effort flush on tab teardown; silent catch avoids unhandled rejections during unload
    });
    return true;
  } catch {
    return false;
  }
};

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
    headers: buildSecureDbHeaders()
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
      _syncErrorMessage: intercepted.userMessage
    };
  }

  logClientInteraction({
    action: 'GET /api/db/sync',
    status: 'SUCCESS',
    statusCode: result.status,
    message: 'Berhasil mengunduh data dari server'
  });

  return result.data;
};

export interface DebtInterestSavingsTipDebtInput {
  id: string;
  name: string;
  category: string;
  balance: number;
  effectiveApr: number;
  minPayment: number;
  monthlyInterestCost: number;
}

export interface DebtInterestSavingsTipRequest {
  debts: DebtInterestSavingsTipDebtInput[];
  currentStrategy: 'avalanche' | 'snowball';
  extraMonthly: number;
  simulationSummary: {
    baselineTotalInterest: number;
    baselineMonthsToPayoff: number;
    avalancheTotalInterest: number;
    avalancheInterestSaved: number;
    avalancheMonthsToPayoff: number;
    avalancheMonthsSaved: number;
    snowballTotalInterest: number;
    snowballInterestSaved: number;
    snowballMonthsToPayoff: number;
    snowballMonthsSaved: number;
  };
}

export interface DebtInterestSavingsTipResponse {
  targetDebtId: string;
  targetDebtName: string;
  targetDebtCategory: string;
  targetDebtBalance: number;
  targetDebtApr: number;
  targetDebtMonthlyInterest: number;
  headline: string;
  recommendedStrategy: 'avalanche' | 'snowball';
  rationale: string;
  impactSummary: string;
  estimatedInterestImpactText: string;
  actionSteps: string[];
  generatedAt: string;
}

export const fetchDebtInterestSavingsTip = async (
  payload: DebtInterestSavingsTipRequest
): Promise<DebtInterestSavingsTipResponse> => {
  const result = await apiFetchJson<DebtInterestSavingsTipResponse & { error?: string }>(
    '/api/debt-interest-savings-tip',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
    'Gagal memuat rekomendasi target utang dari Gemini.'
  );

  if (!result.ok || !result.data || !result.data.targetDebtId) {
    const serverMsg =
      typeof result.data?.error === 'string' &&
        result.data.error.trim() &&
        !isDatabaseOrSystemError(result.data.error)
        ? filterSensitiveLogText(result.data.error.trim())
        : null;
    const errorMessage =
      serverMsg ||
      result.error?.userMessage ||
      'Gagal memuat rekomendasi penghematan bunga dari layanan Gemini.';
    throw new Error(errorMessage);
  }

  return result.data;
};

export interface DebtRefinancingRateDebtInput {
  id: string;
  name: string;
  category: string;
  balance: number;
  effectiveApr: number;
  minPayment: number;
}

export interface DebtRefinancingRatesRequest {
  debts: DebtRefinancingRateDebtInput[];
  region?: string;
}

export interface DebtRefinancingBenchmark {
  bucket:
  | 'kpr'
  | 'credit-card'
  | 'paylater'
  | 'personal-loan'
  | 'vehicle-loan'
  | 'business-loan'
  | 'other';
  label: string;
  typicalRateLow: number;
  typicalRateHigh: number;
  suggestedRefiApr: number;
  typicalFeePct: number;
  productExample: string;
  notes: string;
}

export interface DebtRefinancingGroundingSource {
  title: string;
  uri: string;
}

export interface DebtRefinancingDebtRecommendation {
  debtId: string;
  suggestedMarketApr?: number;
  refinancingOption?: string;
  rationale?: string;
}

export interface DebtRefinancingRatesResponse {
  marketOverview: string;
  asOfDate: string;
  region: string;
  benchmarks: DebtRefinancingBenchmark[];
  debtRecommendations: DebtRefinancingDebtRecommendation[];
  groundingSources: DebtRefinancingGroundingSource[];
  searchQueries: string[];
  fetchedAt: string;
}

export const fetchDebtRefinancingRates = async (
  payload: DebtRefinancingRatesRequest
): Promise<DebtRefinancingRatesResponse> => {
  const result = await apiFetchJson<DebtRefinancingRatesResponse & { error?: string }>(
    '/api/debt-refinancing-rates',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    },
    'Gagal mengambil suku bunga pasar melalui Search Grounding.'
  );

  if (!result.ok || !result.data || !Array.isArray(result.data.benchmarks)) {
    const serverMsg =
      typeof result.data?.error === 'string' &&
        result.data.error.trim() &&
        !isDatabaseOrSystemError(result.data.error)
        ? filterSensitiveLogText(result.data.error.trim())
        : null;
    const errorMessage =
      serverMsg ||
      result.error?.userMessage ||
      'Gagal mengambil suku bunga pasar untuk kalkulator refinancing.';
    throw new Error(errorMessage);
  }

  return result.data;
};

export interface PaginatedTransactionsQuery {
  page?: number;
  limit?: number;
  type?: 'income' | 'expense' | 'saving' | 'investment';
  category?: string;
  categoryId?: string;
  accountId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}

export interface PaginatedTransactionsResponse {
  items: Transaction[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export const fetchPaginatedTransactionsPostgres = async (
  params: PaginatedTransactionsQuery = {}
): Promise<PaginatedTransactionsResponse> => {
  const qs = new URLSearchParams();
  if (params.page) qs.set('page', String(params.page));
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.type) qs.set('type', params.type);
  if (params.categoryId) qs.set('categoryId', params.categoryId);
  if (params.category) qs.set('category', params.category);
  if (params.accountId) qs.set('accountId', params.accountId);
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom);
  if (params.dateTo) qs.set('dateTo', params.dateTo);
  if (params.search) qs.set('search', params.search);

  const queryStr = qs.toString() ? `?${qs.toString()}` : '';
  const result = await apiFetchJson<PaginatedTransactionsResponse & { error?: string }>(
    `/api/db/transactions${queryStr}`,
    { method: 'GET', headers: buildSecureDbHeaders() },
    'Gagal memuat daftar transaksi dari server.'
  );
  if (!result.ok || !result.data) {
    throw new Error(result.data?.error || result.error?.userMessage || 'Gagal memuat transaksi terpaginasi.');
  }
  return result.data;
};

export interface IncrementalTransactionCrudResult {
  ok: boolean;
  item?: Transaction;
  deleted?: boolean;
  id?: string;
  syncRevision?: number;
  isConflict?: boolean;
  currentRevision?: number;
  isUnauthorized?: boolean;
  isForbiddenRole?: boolean;
  error?: string;
}

export const createTransactionPostgres = async (payload: {
  id?: string;
  date: string;
  accountId: string;
  type: 'income' | 'expense' | 'saving' | 'investment';
  category: string;
  categoryId?: string;
  financialImpact?: string;
  description: string;
  amount: number;
  receiptType?: string;
  receiptStorageKey?: string;
  receiptStorageProvider?: string;
  expectedRevision?: number | null;
}): Promise<IncrementalTransactionCrudResult> => {
  const result = await apiFetchJson<{
    item?: Transaction;
    syncRevision?: number;
    currentRevision?: number;
    code?: string;
    error?: string;
  }>(
    '/api/db/transactions',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    },
    'Gagal menyimpan transaksi baru.'
  );
  if (result.ok && result.data) {
    return { ok: true, item: result.data.item, syncRevision: result.data.syncRevision };
  }
  return {
    ok: false,
    isUnauthorized: result.status === 401,
    isConflict: result.status === 409 || result.data?.code === 'SYNC_REVISION_CONFLICT',
    currentRevision: result.data?.currentRevision,
    isForbiddenRole: result.status === 403 || result.data?.code === 'FORBIDDEN_ROLE',
    error: result.data?.error || result.error?.userMessage || 'Gagal menyimpan transaksi.',
  };
};

export const updateTransactionPostgres = async (
  id: string,
  patch: Partial<{
    date: string;
    category: string;
    categoryId?: string;
    financialImpact?: string;
    description: string;
    amount: number;
    type: 'income' | 'expense' | 'saving' | 'investment';
    accountId: string;
    receiptType?: string;
    receiptStorageKey?: string;
    receiptStorageProvider?: string;
    expectedRevision: number | null;
  }>
): Promise<IncrementalTransactionCrudResult> => {
  const result = await apiFetchJson<{
    item?: Transaction;
    syncRevision?: number;
    currentRevision?: number;
    code?: string;
    error?: string;
  }>(
    `/api/db/transactions/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(patch),
    },
    'Gagal memperbarui transaksi.'
  );
  if (result.ok && result.data) {
    return { ok: true, item: result.data.item, syncRevision: result.data.syncRevision };
  }
  return {
    ok: false,
    isUnauthorized: result.status === 401,
    isConflict: result.status === 409 || result.data?.code === 'SYNC_REVISION_CONFLICT',
    currentRevision: result.data?.currentRevision,
    isForbiddenRole: result.status === 403 || result.data?.code === 'FORBIDDEN_ROLE',
    error: result.data?.error || result.error?.userMessage || 'Gagal memperbarui transaksi.',
  };
};

export const deleteTransactionPostgres = async (
  id: string,
  expectedRevision?: number | null
): Promise<IncrementalTransactionCrudResult> => {
  const extraHeaders: Record<string, string> = {};
  if (expectedRevision !== undefined && expectedRevision !== null) {
    extraHeaders['X-Expected-Revision'] = String(expectedRevision);
  }
  const result = await apiFetchJson<{
    deleted?: boolean;
    id?: string;
    syncRevision?: number;
    currentRevision?: number;
    code?: string;
    error?: string;
  }>(
    `/api/db/transactions/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      headers: buildSecureDbHeaders(extraHeaders),
    },
    'Gagal menghapus transaksi.'
  );
  if (result.ok && result.data) {
    return {
      ok: true,
      deleted: result.data.deleted,
      id: result.data.id,
      syncRevision: result.data.syncRevision,
    };
  }
  return {
    ok: false,
    isUnauthorized: result.status === 401,
    isConflict: result.status === 409 || result.data?.code === 'SYNC_REVISION_CONFLICT',
    currentRevision: result.data?.currentRevision,
    isForbiddenRole: result.status === 403 || result.data?.code === 'FORBIDDEN_ROLE',
    error: result.data?.error || result.error?.userMessage || 'Gagal menghapus transaksi.',
  };
};

export const getRecoveryCodesStatusPostgres = async (): Promise<{
  hasRecoveryCodes: boolean;
  remainingCount: number;
}> => {
  const result = await apiFetchJson<{
    hasRecoveryCodes: boolean;
    remainingCount: number;
    error?: string;
  }>(
    '/api/db/auth/recovery-codes/status',
    { method: 'GET', headers: buildSecureDbHeaders() },
    'Gagal memeriksa status kode pemulihan.'
  );
  if (!result.ok || !result.data) {
    throw new Error(result.data?.error || result.error?.userMessage || 'Gagal memeriksa status kode pemulihan.');
  }
  return result.data;
};

export const regenerateRecoveryCodesPostgres = async (
  currentPassword: string
): Promise<{
  success: boolean;
  codes: string[];
  remainingCount: number;
}> => {
  const result = await apiFetchJson<{
    success: boolean;
    codes: string[];
    remainingCount: number;
    error?: string;
  }>(
    '/api/db/auth/recovery-codes/regenerate',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ currentPassword }),
    },
    'Gagal membuat kode pemulihan baru.'
  );
  if (!result.ok || !result.data) {
    throw new Error(result.data?.error || result.error?.userMessage || 'Gagal membuat kode pemulihan baru.');
  }
  return result.data;
};

export const resetPasswordWithRecoveryCodePostgres = async (params: {
  identifier: string;
  recoveryCode: string;
  newPassword: string;
}): Promise<{ success: boolean; message: string; remainingRecoveryCodes: number }> => {
  const result = await apiFetchJson<{
    success: boolean;
    message: string;
    remainingRecoveryCodes: number;
    error?: string;
  }>(
    '/api/db/auth/reset-password-with-recovery-code',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(params),
    },
    'Gagal mengatur ulang kata sandi.'
  );
  if (!result.ok || !result.data) {
    throw new Error(result.data?.error || result.error?.userMessage || 'Gagal mengatur ulang kata sandi.');
  }
  return result.data;
};

export interface UploadedReceiptResult {
  storageKey: string;
  provider: 'server_blob';
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export const uploadReceiptPostgres = async (payload: {
  dataUrl: string;
  fileName?: string;
  transactionId?: string;
}): Promise<UploadedReceiptResult> => {
  const result = await apiFetchJson<UploadedReceiptResult & { error?: string }>(
    '/api/db/receipts',
    {
      method: 'POST',
      headers: buildSecureDbHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    },
    'Gagal mengunggah foto bukti struk.'
  );
  if (!result.ok || !result.data) {
    throw new Error(result.data?.error || result.error?.userMessage || 'Gagal mengunggah bukti struk.');
  }
  return result.data;
};

export const fetchReceiptPostgres = async (
  storageKey: string
): Promise<{ storageKey: string; fileName: string; mimeType: string; sizeBytes: number; dataUrl: string }> => {
  const result = await apiFetchJson<{
    storageKey: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    dataUrl: string;
    error?: string;
  }>(
    `/api/db/receipts/${encodeURIComponent(storageKey)}`,
    {
      method: 'GET',
      headers: buildSecureDbHeaders(),
    },
    'Gagal memuat foto bukti struk dari server.'
  );
  if (!result.ok || !result.data) {
    throw new Error(result.data?.error || result.error?.userMessage || 'Bukti struk tidak ditemukan.');
  }
  return result.data;
};

export const deleteReceiptPostgres = async (storageKey: string): Promise<{ deleted: boolean }> => {
  const result = await apiFetchJson<{ deleted: boolean; error?: string }>(
    `/api/db/receipts/${encodeURIComponent(storageKey)}`,
    {
      method: 'DELETE',
      headers: buildSecureDbHeaders(),
    },
    'Gagal menghapus bukti struk.'
  );
  return { deleted: Boolean(result.ok && result.data?.deleted) };
};