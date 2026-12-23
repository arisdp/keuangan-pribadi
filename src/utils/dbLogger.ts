export interface DbLogContext {
  action?: string;
  table?: string;
  latencyMs?: number;
  tableReady?: boolean;
  statusCode?: number;
  ownerUserId?: string;
  [key: string]: unknown;
}

export interface DbLogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  pgErrorCode?: string;
  context?: Record<string, string | number | boolean>;
}

interface InternalDbLogRecord {
  entry: DbLogEntry;
  ownerUserId?: string;
}

const recentServerLogs: InternalDbLogRecord[] = [];
const MAX_LOGS = 50;

const SENSITIVE_KEY_PATTERN =
  /pass(word|phrase)?|hash|secret|token|apikey|api_key|auth|cookie|session|credential|email|user(name|id|_id)?|fullname|full_name|identifier|host|database|port|dsn|conn|url|uri|stack|detail|query|sql|param|body|payload|headers?/i;

const SAFE_CONTEXT_KEYS = new Set([
  'action',
  'table',
  'latencyMs',
  'tableReady',
  'statusCode',
  'sslEnabled',
  'isPooled',
  'attempt',
  'maxRetries',
  'category',
  'requestId',
]);

/**
 * Menghapus kredensial, connection string DB, token, email, dan nilai kolom SQL
 * agar tidak pernah muncul di log server maupun respons diagnostik.
 */
export function sanitizeSensitiveText(input: unknown, maxLength = 240): string {
  if (input === null || input === undefined) return '';
  let text = String(input);

  // Redact database connection URLs (postgres://, postgresql://, mysql://, mongodb://, redis://)
  text = text.replace(/\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis):\/\/[^\s'"`]+/gi, '[REDACTED_DB_URI]');

  // Redact Bearer tokens, JWTs, Google/OpenAI/GitHub-style API keys
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, 'Bearer [REDACTED_TOKEN]');
  text = text.replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');
  text = text.replace(/\b(AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,})\b/g, '[REDACTED_KEY]');

  // Redact email addresses
  text = text.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, '[REDACTED_EMAIL]');

  // Redact PostgreSQL constraint key values: Key (col)=(value)
  text = text.replace(/Key\s*\([^)]+\)=\([^)]+\)/gi, 'Key ([REDACTED])=([REDACTED])');

  // Redact inline key=value or "key":"value" secret patterns
  text = text.replace(
    /((?:password|password_hash|passwordHash|token|secret|apiKey|api_key|authorization|cookie)\s*[:=]\s*)(["']?)[^"',;\s}]+(\2)/gi,
    '$1[REDACTED]'
  );

  // Redact hostname:port patterns that look like cloud DB hosts (e.g., ep-xxx.neon.tech:5432)
  text = text.replace(/\b[a-z0-9.-]+\.(?:neon\.tech|rds\.amazonaws\.com|supabase\.co|googleapis\.com)(?::\d+)?\b/gi, '[REDACTED_DB_HOST]');

  // Strip newlines to prevent log injection
  text = text.replace(/[\r\n]+/g, ' ').trim();

  if (text.length > maxLength) {
    return `${text.slice(0, maxLength)}...`;
  }
  return text;
}

export function sanitizeLogContext(
  context?: DbLogContext
): Record<string, string | number | boolean> | undefined {
  if (!context || typeof context !== 'object' || Array.isArray(context)) {
    return undefined;
  }

  const sanitized: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(context)) {
    if (SENSITIVE_KEY_PATTERN.test(key) || !SAFE_CONTEXT_KEYS.has(key)) {
      continue;
    }
    if (typeof value === 'number' || typeof value === 'boolean') {
      sanitized[key] = value;
    } else if (typeof value === 'string') {
      sanitized[key] = sanitizeSensitiveText(value, 120);
    }
  }

  return Object.keys(sanitized).length > 0 ? sanitized : undefined;
}

export function formatSafeServerError(error: unknown): { code: string; summary: string } {
  const errObj = (error && typeof error === 'object' ? error : null) as Record<string, unknown> | null;
  const causeObj = (errObj?.cause && typeof errObj.cause === 'object' ? errObj.cause : null) as Record<string, unknown> | null;

  const rawCode =
    errObj?.code ||
    causeObj?.code ||
    errObj?.status ||
    errObj?.name ||
    'INTERNAL_ERROR';
  const code = sanitizeSensitiveText(rawCode, 40) || 'INTERNAL_ERROR';

  if (code === '23505') return { code, summary: 'Unique constraint conflict' };
  if (code === '23503') return { code, summary: 'Foreign key constraint conflict' };
  if (code === '23502') return { code, summary: 'Required column missing value' };
  if (code === '42P01' || code === '42703') return { code, summary: 'Database schema mismatch' };
  if (['08000', '08001', '08003', '08006', '57P01', '57P02', '57P03'].includes(code)) {
    return { code, summary: 'Database connection error' };
  }

  const rawName = typeof errObj?.name === 'string' ? errObj.name : 'Error';
  const statusHint = typeof errObj?.status === 'number' ? ` (HTTP ${errObj.status})` : '';
  return {
    code,
    summary: sanitizeSensitiveText(`${rawName}${statusHint}`, 120) || 'Operational error',
  };
}

function pushLog(entry: DbLogEntry, ownerUserId?: string) {
  recentServerLogs.unshift({ entry, ownerUserId: ownerUserId ? String(ownerUserId).trim() : undefined });
  if (recentServerLogs.length > MAX_LOGS) {
    recentServerLogs.pop();
  }
}

export const dbLogger = {
  info: (message: string, context?: DbLogContext) => {
    const timestamp = new Date().toISOString();
    const safeMessage = sanitizeSensitiveText(message, 200);
    const safeContext = sanitizeLogContext(context);
    const entry: DbLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp,
      level: 'INFO',
      message: safeMessage,
      ...(safeContext ? { context: safeContext } : {}),
    };
    pushLog(entry, typeof context?.ownerUserId === 'string' ? context.ownerUserId : undefined);
    console.log(
      `[DB INFO ${timestamp}] ${safeMessage}`,
      safeContext ? JSON.stringify(safeContext) : ''
    );
  },

  warn: (message: string, context?: DbLogContext) => {
    const timestamp = new Date().toISOString();
    const safeMessage = sanitizeSensitiveText(message, 200);
    const safeContext = sanitizeLogContext(context);
    const entry: DbLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp,
      level: 'WARN',
      message: safeMessage,
      ...(safeContext ? { context: safeContext } : {}),
    };
    pushLog(entry, typeof context?.ownerUserId === 'string' ? context.ownerUserId : undefined);
    console.warn(
      `[DB WARN ${timestamp}] ${safeMessage}`,
      safeContext ? JSON.stringify(safeContext) : ''
    );
  },

  error: (message: string, error?: unknown, context?: DbLogContext) => {
    const timestamp = new Date().toISOString();
    const safeMessage = sanitizeSensitiveText(message, 200);
    const safeErr = formatSafeServerError(error);
    const safeContext = sanitizeLogContext(context);

    let categorizedCause = 'Database Operation Error';
    if (safeErr.code === '23505') {
      categorizedCause = 'SQL Unique Constraint Violation';
    } else if (safeErr.code === '23503') {
      categorizedCause = 'Foreign Key Constraint Violation';
    } else if (['08000', '08001', '08003', '08006', '57P01', '57P02', '57P03'].includes(safeErr.code)) {
      categorizedCause = 'Database Connection Failure';
    }

    const entry: DbLogEntry = {
      id: `log-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      timestamp,
      level: 'ERROR',
      message: `${safeMessage} (${categorizedCause})`,
      pgErrorCode: safeErr.code,
      ...(safeContext ? { context: safeContext } : {}),
    };
    pushLog(entry, typeof context?.ownerUserId === 'string' ? context.ownerUserId : undefined);

    console.error(
      `[DB ERROR ${timestamp}] [${categorizedCause}] Code: ${safeErr.code} - ${safeMessage}`,
      safeContext ? JSON.stringify(safeContext) : ''
    );
  },

  /**
   * S9 Hardening: Tenant-scoped operational logs.
   * When `userId` is provided, returns ONLY entries owned by that userId
   * (or non-tenant system health entries with no ownerUserId).
   */
  getRecentLogs: (limit = 5, userId?: string): DbLogEntry[] => {
    const safeLimit = Math.max(1, Math.min(Number(limit) || 5, 20));
    const cleanUser = userId ? String(userId).trim() : '';
    const filtered = cleanUser
      ? recentServerLogs.filter((rec) => !rec.ownerUserId || rec.ownerUserId === cleanUser)
      : recentServerLogs.filter((rec) => !rec.ownerUserId);
    return filtered.slice(0, safeLimit).map((rec) => rec.entry);
  },

  clearForTest: () => {
    recentServerLogs.length = 0;
  },
};
