import { secureStorage } from '../utils/secureStorage';
import { filterSensitiveLogText } from '../utils/logger';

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

export type PostgresSslMode = 'disable' | 'allow' | 'prefer' | 'require' | 'verify-ca' | 'verify-full';

export const DEFAULT_POSTGRES_PROVIDER = 'Neon PostgreSQL';
export const DEFAULT_POSTGRES_SSL_MODE: PostgresSslMode = 'require';

export const SYSTEM_ERROR_MESSAGE = 'Terjadi kesalahan sistem. Silakan coba beberapa saat lagi.';
export const NETWORK_ERROR_MESSAGE =
  'Koneksi ke server terganggu. Periksa jaringan Anda lalu coba lagi.';

export interface PostgresConnectionConfig {
  provider: string;
  configured: boolean;
  host: string;
  port: number;
  database: string;
  username?: string;
  sslMode: PostgresSslMode;
  ssl:
    | false
    | {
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

export interface InterceptedFetchResult<T = unknown> {
  ok: boolean;
  status: number;
  data: T | null;
  error?: InterceptedApiError;
  requestId?: string;
}

export interface ClientLogEntry {
  id: string;
  timestamp: string;
  action: string;
  status: 'SUCCESS' | 'FAILURE' | 'WARNING';
  statusCode?: number;
  requestId?: string;
  message: string;
  details?: string;
  errorCode?: string;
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
    isSchemaError || isDatabaseOrSystemError(rawCombined, statusCode, candidateCode);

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

// Strictly in-memory session token (NEVER persisted to localStorage or sessionStorage).
let inMemorySessionToken: string | null = null;
let apiOriginOverride: string | null = null;
let lastApiRequestId: string | null = null;

export function getLastApiRequestId(): string | null {
  return lastApiRequestId;
}

export function setInMemorySessionToken(token?: string | null): void {
  const clean = typeof token === 'string' ? token.trim() : '';
  inMemorySessionToken = clean.length > 0 ? clean : null;
}

export function clearInMemorySessionToken(): void {
  inMemorySessionToken = null;
}

export function getInMemorySessionToken(): string | null {
  return inMemorySessionToken;
}

/**
 * Optional origin override used exclusively in Node HTTP contract integration tests
 * so real `apiClient` functions can target an ephemeral `http://127.0.0.1:<port>` Express server.
 */
export function setApiOriginOverride(origin: string | null): void {
  const clean = typeof origin === 'string' ? origin.trim().replace(/\/+$/, '') : '';
  apiOriginOverride = clean.length > 0 ? clean : null;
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

export function apiFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input instanceof Request
          ? input.url
          : '';

  const isRelativeApi = rawUrl.startsWith('/api/') || rawUrl === '/api';
  const isSameOriginApi =
    typeof rawUrl === 'string' &&
    (isRelativeApi ||
      (typeof window !== 'undefined' &&
        typeof window.location?.origin === 'string' &&
        (rawUrl.startsWith(`${window.location.origin}/api/`) ||
          rawUrl === `${window.location.origin}/api`)));

  if (!isSameOriginApi) {
    return fetch(input, init);
  }

  const resolvedInput =
    isRelativeApi && apiOriginOverride ? `${apiOriginOverride}${rawUrl}` : input;

  return fetch(resolvedInput, {
    credentials: 'same-origin',
    ...init,
    headers: getAuthHeaders(init?.headers ?? (input instanceof Request ? input.headers : undefined)),
  });
}

export async function apiFetchJson<T = unknown>(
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

  const headerRequestId = res.headers?.get?.('x-request-id')?.trim() || undefined;
  if (headerRequestId) {
    lastApiRequestId = headerRequestId;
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
      ...(headerRequestId ? { requestId: headerRequestId } : {}),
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
    ...(headerRequestId ? { requestId: headerRequestId } : {}),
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
  const rawSslMode = (
    parsed.searchParams.get('sslmode') || DEFAULT_POSTGRES_SSL_MODE
  ).toLowerCase() as PostgresSslMode;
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

export const updateActivePostgresConfig = (
  patch: Partial<PostgresConnectionConfig>
): PostgresConnectionConfig => {
  activePostgresConfig = { ...activePostgresConfig, ...patch };
  return activePostgresConfig;
};

export const buildSecureDbHeaders = (
  extraHeaders: Record<string, string> = {}
): Record<string, string> => ({
  'X-Database-Provider': 'neon-postgresql',
  'X-Database-SSL-Mode': activePostgresConfig.sslMode,
  ...extraHeaders,
});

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

    const safeRequestId = entry.requestId || lastApiRequestId || undefined;

    const newEntry: ClientLogEntry = {
      id: `clog-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp: new Date().toISOString(),
      action: safeAction,
      status: entry.status,
      ...(entry.statusCode !== undefined ? { statusCode: entry.statusCode } : {}),
      ...(safeRequestId ? { requestId: safeRequestId } : {}),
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
  } catch {}
};
