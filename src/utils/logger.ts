export const REDACTED_PLACEHOLDER = '[REDACTED]';

const isProductionEnvironment = (): boolean => {
  try {
    const metaEnv =
      typeof import.meta !== 'undefined'
        ? (import.meta as unknown as { env?: { PROD?: boolean; MODE?: string } }).env
        : undefined;
    if (metaEnv) {
      if (metaEnv.PROD === true || metaEnv.MODE === 'production') {
        return true;
      }
    }
    if (typeof process !== 'undefined' && process.env?.NODE_ENV === 'production') {
      return true;
    }
  } catch {
    // Fallback safely
  }
  return false;
};

const noop = () => {};

type ConsoleMethodName = 'log' | 'info' | 'warn' | 'error' | 'debug' | 'trace' | 'table' | 'dir';

const rawConsole = {
  log: typeof console !== 'undefined' && console.log ? console.log.bind(console) : noop,
  info: typeof console !== 'undefined' && console.info ? console.info.bind(console) : noop,
  warn: typeof console !== 'undefined' && console.warn ? console.warn.bind(console) : noop,
  error: typeof console !== 'undefined' && console.error ? console.error.bind(console) : noop,
  debug: typeof console !== 'undefined' && console.debug ? console.debug.bind(console) : noop,
  trace: typeof console !== 'undefined' && console.trace ? console.trace.bind(console) : noop,
  table: typeof console !== 'undefined' && console.table ? console.table.bind(console) : noop,
  dir: typeof console !== 'undefined' && console.dir ? console.dir.bind(console) : noop,
};

/**
 * Daftar pola regex sensitif yang selalu disensor menjadi [REDACTED]
 * sebelum output log diperbolehkan tampil di konsol.
 */
export const SENSITIVE_LOG_PATTERNS: RegExp[] = [
  // Database connection URIs (PostgreSQL, MySQL, MongoDB, Redis)
  /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis):\/\/[^\s'"`]+/gi,
  // Environment variable assignments for Firebase, Database, Postgres, Gemini, API/Secret keys
  /\b(?:VITE_)?(?:FIREBASE_[A-Z0-9_]*|(?:NEON_)?DATABASE_URL|POSTGRES_[A-Z0-9_]*|PG(?:PASSWORD|HOST|USER|DATABASE)|GEMINI_API_KEY|API_KEY|SECRET_KEY|PRIVATE_KEY|ACCESS_KEY)\s*[:=]\s*["']?[^"',;\s}\]]+["']?/gi,
  // Bare mentions of sensitive environment prefixes / keys (e.g. FIREBASE_, DATABASE_URL)
  /\b(?:VITE_)?(?:FIREBASE_[A-Z0-9_]*|(?:NEON_)?DATABASE_URL|POSTGRES_[A-Z0-9_]*|PGPASSWORD|GEMINI_API_KEY)\b/gi,
  // Bearer auth headers and JWTs
  /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi,
  /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  // Common provider API key formats
  /\b(?:AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,})\b/g,
  // Key-value assignments for tokens, passwords, secrets, cookies, authorization headers
  /\b(?:access_?token|refresh_?token|id_?token|auth_?token|session_?token|csrf_?token|ws_?token|token|password_?hash|password|passphrase|secret|api_?key|authorization|cookie)\s*[:=]\s*["']?[^"',;\s}\]]+["']?/gi,
  // Bare mentions of token identifiers (e.g. "token", "accessToken", "wsToken")
  /\b[A-Za-z0-9_]*token[A-Za-z0-9_]*\b/gi,
  // Cloud database hostnames
  /\b[a-z0-9.-]+\.(?:neon\.tech|rds\.amazonaws\.com|supabase\.co)(?::\d+)?\b/gi,
  // PostgreSQL constraint detail values: Key (col)=(value)
  /Key\s*\([^)]+\)=\([^)]+\)/gi,
  // Email addresses
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
];

const SENSITIVE_OBJECT_KEY_RE =
  /firebase_|database_url|postgres_|pgpassword|pass(word|phrase)?|hash|secret|token|apikey|api_key|auth(orization)?|cookie|session|credential|email|dsn|connectionstring|connection_string/i;

/**
 * Memindai teks menggunakan seluruh pola regex sensitif dan mengganti setiap kecocokan dengan [REDACTED].
 */
export function filterSensitiveLogText(value: string): string {
  if (!value) return value;
  let masked = value;
  for (const pattern of SENSITIVE_LOG_PATTERNS) {
    pattern.lastIndex = 0;
    masked = masked.replace(pattern, REDACTED_PLACEHOLDER);
  }
  return masked;
}

/**
 * Menyaring nilai log secara rekursif (string, Error, array, object) dengan proteksi referensi sirkular.
 */
export function filterSensitiveLogValue(
  value: unknown,
  seen: WeakSet<object> = new WeakSet(),
  depth = 0
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return filterSensitiveLogText(value);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'symbol' || typeof value === 'function') return '[Function]';

  if (value instanceof Error) {
    const codeVal = (value as Error & { code?: unknown }).code;
    const rawCode = typeof codeVal === 'string' ? ` (${filterSensitiveLogText(codeVal)})` : '';
    const safeName = filterSensitiveLogText(value.name || 'Error');
    const safeMessage = filterSensitiveLogText(value.message || 'Operation failed');
    return `${safeName}${rawCode}: ${safeMessage}`;
  }

  if (typeof value === 'object') {
    if (seen.has(value)) return '[Circular]';
    if (depth >= 4) return REDACTED_PLACEHOLDER;
    seen.add(value);

    if (Array.isArray(value)) {
      return value.slice(0, 20).map((item) => filterSensitiveLogValue(item, seen, depth + 1));
    }

    const safeObj: Record<string, unknown> = {};
    for (const [key, entryVal] of Object.entries(value as Record<string, unknown>)) {
      const safeKey = filterSensitiveLogText(key);
      if (SENSITIVE_OBJECT_KEY_RE.test(key)) {
        safeObj[safeKey] = REDACTED_PLACEHOLDER;
      } else {
        safeObj[safeKey] = filterSensitiveLogValue(entryVal, seen, depth + 1);
      }
    }
    return safeObj;
  }

  return REDACTED_PLACEHOLDER;
}

/**
 * Menyaring seluruh argumen sebelum dikirim ke konsol.
 */
export function filterConsoleArgs(args: unknown[]): unknown[] {
  return args.map((arg) => filterSensitiveLogValue(arg));
}

function createFilteredConsoleMethod(method: ConsoleMethodName) {
  return (...args: unknown[]) => {
    rawConsole[method](...filterConsoleArgs(args));
  };
}

let isLoggerInitialized = false;

/**
 * Menginisialisasi proteksi logger global:
 * - Di produksi: seluruh metode console browser dinonaktifkan total.
 * - Di development: seluruh metode console browser dibungkus filter regex untuk menyensor pola sensitif.
 */
export const initGlobalLogger = (): void => {
  if (isLoggerInitialized) return;
  isLoggerInitialized = true;

  if (typeof window === 'undefined' || typeof window.console === 'undefined') {
    return;
  }

  if (isProductionEnvironment()) {
    window.console.log = noop;
    window.console.info = noop;
    window.console.debug = noop;
    window.console.trace = noop;
    window.console.table = noop;
    window.console.dir = noop;
    window.console.group = noop;
    window.console.groupCollapsed = noop;
    window.console.warn = noop;
    window.console.error = noop;
    return;
  }

  window.console.log = createFilteredConsoleMethod('log');
  window.console.info = createFilteredConsoleMethod('info');
  window.console.warn = createFilteredConsoleMethod('warn');
  window.console.error = createFilteredConsoleMethod('error');
  window.console.debug = createFilteredConsoleMethod('debug');
  window.console.trace = createFilteredConsoleMethod('trace');
  window.console.table = createFilteredConsoleMethod('table');
  window.console.dir = createFilteredConsoleMethod('dir');
};

export const logger = {
  log: (...args: unknown[]) => {
    if (!isProductionEnvironment()) rawConsole.log(...filterConsoleArgs(args));
  },
  info: (...args: unknown[]) => {
    if (!isProductionEnvironment()) rawConsole.info(...filterConsoleArgs(args));
  },
  warn: (...args: unknown[]) => {
    if (!isProductionEnvironment()) rawConsole.warn(...filterConsoleArgs(args));
  },
  error: (...args: unknown[]) => {
    if (!isProductionEnvironment()) rawConsole.error(...filterConsoleArgs(args));
  },
  debug: (...args: unknown[]) => {
    if (!isProductionEnvironment()) rawConsole.debug(...filterConsoleArgs(args));
  },
};
