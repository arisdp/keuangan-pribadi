import crypto from 'crypto';

export const FIELD_ENC_PREFIX = 'enc:v1:';
const IV_LENGTH_BYTES = 12;
const AUTH_TAG_LENGTH_BYTES = 16;
const DERIVED_KEY_LENGTH_BYTES = 32;
const HKDF_INFO = Buffer.from('networth-db-field-enc-v1', 'utf8');

// Ephemeral last-resort key if no server env secret is configured at all
const EPHEMERAL_FALLBACK_KEY = crypto.randomBytes(32).toString('hex');
let warnedMissingEncryptionKey = false;

export interface FieldEncryptionContext {
  userId: string;
  table: string;
  column: string;
}

export interface FieldCryptoOptions {
  masterKeyOverride?: string;
  previousKeysOverride?: string[];
}

/**
 * Declarative registry of sensitive text columns encrypted at rest in PostgreSQL.
 * Numeric accounting fields, dates, categories, COA codes, and foreign keys remain
 * native typed SQL columns so server double-entry & period-lock checks work natively.
 */
export const SENSITIVE_DB_COLUMNS = {
  accounts: ['accountNumber'],
  transactions: ['description', 'reconciliationEvidenceReference', 'investmentCostBasisReference'],
  journal_entries: ['description', 'evidenceReference'],
  recurring_transactions: ['description'],
  investment_price_history: ['note'],
  fixed_assets: ['notes'],
  emergency_fund_transactions: ['description', 'location'],
  savings_goals: ['notes'],
  monthly_closing_statements: ['notes', 'reopenedReason', 'preparedBy', 'reviewedBy'],
  source_document_filings: ['documentNumber', 'partyName', 'partyTaxId', 'storageLocation', 'notes'],
  audit_preparation_items: ['queryDetail', 'auditorNote', 'notes'],
  day_book_entries: ['party', 'narration', 'sourceDocuments', 'notes'],
  tds_booking_payments: ['payeeName', 'payeePan', 'challanBankReference', 'returnReference', 'notes'],
  party_ledger_reconciliations: ['partyName', 'partyPanVat', 'differenceReason', 'notes'],
  petty_cash_entries: [
    'payee',
    'purpose',
    'supportingDocument',
    'documentReference',
    'investigationNotes',
    'notes',
  ],
} as const;

export type EncryptedTableName = keyof typeof SENSITIVE_DB_COLUMNS;

function getConfiguredPrimaryMasterKey(): string {
  const dedicated = (process.env.DATA_ENCRYPTION_KEY || '').trim();
  if (dedicated.length >= 16) {
    return dedicated;
  }

  if (!warnedMissingEncryptionKey) {
    warnedMissingEncryptionKey = true;
    console.warn(
      '[Security Notice] DATA_ENCRYPTION_KEY belum dikonfigurasi secara eksplisit; menggunakan kunci turunan lingkungan server sementara. Atur DATA_ENCRYPTION_KEY (>= 32 karakter acak) untuk lingkungan produksi.'
    );
  }

  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (sessionSecret.length >= 16) {
    return `fallback-session:${sessionSecret}`;
  }

  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (dbUrl.length >= 16) {
    return `fallback-db:${dbUrl}`;
  }

  return EPHEMERAL_FALLBACK_KEY;
}

export interface FieldEncryptionKeyStatus {
  mode: 'explicit' | 'fallback_session' | 'fallback_database_url' | 'ephemeral';
  isProductionSafe: boolean;
  warning: string | null;
}

/**
 * Mengembalikan status sumber kunci enkripsi tanpa membocorkan nilai kunci apa pun.
 * Penting untuk memperingatkan operator bila DATA_ENCRYPTION_KEY belum diatur secara eksplisit.
 */
export function getFieldEncryptionStatus(env: NodeJS.ProcessEnv = process.env): FieldEncryptionKeyStatus {
  const dedicated = (env.DATA_ENCRYPTION_KEY || '').trim();
  if (dedicated.length >= 16) {
    return { mode: 'explicit', isProductionSafe: true, warning: null };
  }
  const sessionSecret = (env.SESSION_SECRET || '').trim();
  if (sessionSecret.length >= 16) {
    return {
      mode: 'fallback_session',
      isProductionSafe: false,
      warning:
        'DATA_ENCRYPTION_KEY belum diatur; enkripsi kolom bergantung pada SESSION_SECRET. Atur DATA_ENCRYPTION_KEY permanen (>=32 karakter) agar rotasi SESSION_SECRET tidak memutus dekripsi data.',
    };
  }
  const dbUrl = (env.DATABASE_URL || '').trim();
  if (dbUrl.length >= 16) {
    return {
      mode: 'fallback_database_url',
      isProductionSafe: false,
      warning:
        'DATA_ENCRYPTION_KEY belum diatur; enkripsi kolom bergantung pada DATABASE_URL. Segera atur DATA_ENCRYPTION_KEY permanen agar rotasi password database tidak membuat data terenkripsi gagal didekripsi.',
    };
  }
  return {
    mode: 'ephemeral',
    isProductionSafe: false,
    warning:
      'DATA_ENCRYPTION_KEY belum diatur dan menggunakan kunci acak sementara per-restart. Data terenkripsi tidak akan bisa didekripsi setelah server restart.',
  };
}

function getDecryptionKeyRing(options?: FieldCryptoOptions): string[] {
  const keys: string[] = [];
  const pushUnique = (candidate?: string | null) => {
    const trimmed = typeof candidate === 'string' ? candidate.trim() : '';
    if (trimmed.length >= 16 && !keys.includes(trimmed)) {
      keys.push(trimmed);
    }
  };

  if (options?.masterKeyOverride) {
    pushUnique(options.masterKeyOverride);
    if (Array.isArray(options.previousKeysOverride)) {
      options.previousKeysOverride.forEach((k) => pushUnique(k));
    }
    return keys;
  }

  // Primary active key first
  pushUnique(getConfiguredPrimaryMasterKey());

  // Explicit rotation keys (comma-separated)
  const previousRaw = (process.env.DATA_ENCRYPTION_KEY_PREVIOUS || '').trim();
  if (previousRaw) {
    previousRaw.split(',').forEach((part) => pushUnique(part));
  }

  // Seamless upgrade ring: if DATA_ENCRYPTION_KEY was newly added after data was
  // written under SESSION_SECRET or DATABASE_URL fallback, allow decrypting old rows
  // so they automatically re-encrypt under DATA_ENCRYPTION_KEY on the next sync.
  const sessionSecret = (process.env.SESSION_SECRET || '').trim();
  if (sessionSecret.length >= 16) {
    pushUnique(`fallback-session:${sessionSecret}`);
  }
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (dbUrl.length >= 16) {
    pushUnique(`fallback-db:${dbUrl}`);
  }

  return keys;
}

function derivePerUserKey(masterMaterial: string, userId: string): Buffer {
  const normalizedUser = String(userId || '').trim();
  if (!normalizedUser) {
    throw new Error('userId is required for per-user key derivation');
  }
  const derived = crypto.hkdfSync(
    'sha256',
    Buffer.from(masterMaterial, 'utf8'),
    Buffer.from(`user:${normalizedUser}`, 'utf8'),
    HKDF_INFO,
    DERIVED_KEY_LENGTH_BYTES
  );
  return Buffer.from(derived);
}

function buildAad(ctx: FieldEncryptionContext): Buffer {
  return Buffer.from(`${ctx.userId}|${ctx.table}|${ctx.column}`, 'utf8');
}

export function isEncryptedFieldValue(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(FIELD_ENC_PREFIX);
}

/**
 * Encrypts a sensitive nullable text field using AES-256-GCM with a per-user HKDF subkey
 * and table/column-bound AAD. Empty strings and nullish values are preserved cleanly.
 */
export function encryptFieldValue(
  value: string | null | undefined,
  ctx: FieldEncryptionContext,
  options?: FieldCryptoOptions
): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value);
  if (text.length === 0) return '';
  if (isEncryptedFieldValue(text)) return text;

  const masterMaterial = options?.masterKeyOverride?.trim() || getConfiguredPrimaryMasterKey();
  const key = derivePerUserKey(masterMaterial, ctx.userId);
  const iv = crypto.randomBytes(IV_LENGTH_BYTES);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv, {
    authTagLength: AUTH_TAG_LENGTH_BYTES,
  });
  cipher.setAAD(buildAad(ctx));

  const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${FIELD_ENC_PREFIX}${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

/**
 * Encrypts a non-nullable text field, preserving empty string as `''`.
 */
export function encryptRequiredFieldValue(
  value: string | null | undefined,
  ctx: FieldEncryptionContext,
  options?: FieldCryptoOptions
): string {
  const result = encryptFieldValue(value ?? '', ctx, options);
  return result ?? '';
}

/**
 * Decrypts an `enc:v1:` ciphertext string using the primary key or configured rotation keys.
 * Legacy plaintext values (without the `enc:v1:` prefix) are returned unchanged for
 * zero-downtime backward compatibility.
 * Throws if an `enc:v1:` envelope fails authentication or has invalid structure.
 */
export function decryptFieldValue(
  value: string | null | undefined,
  ctx: FieldEncryptionContext,
  options?: FieldCryptoOptions
): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value);
  if (text.length === 0) return '';
  if (!isEncryptedFieldValue(text)) {
    return text;
  }

  const body = text.slice(FIELD_ENC_PREFIX.length);
  const parts = body.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted field envelope');
  }

  const [ivB64, tagB64, cipherB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const authTag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(cipherB64, 'base64url');

  if (iv.length !== IV_LENGTH_BYTES || authTag.length !== AUTH_TAG_LENGTH_BYTES) {
    throw new Error('Invalid IV or authentication tag length');
  }

  const aad = buildAad(ctx);
  const keyRing = getDecryptionKeyRing(options);
  let lastError: unknown = null;

  for (const masterMaterial of keyRing) {
    try {
      const key = derivePerUserKey(masterMaterial, ctx.userId);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, {
        authTagLength: AUTH_TAG_LENGTH_BYTES,
      });
      decipher.setAAD(aad);
      decipher.setAuthTag(authTag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return decrypted.toString('utf8');
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error('Failed to authenticate encrypted field value');
}

/**
 * Safe decryption wrapper for read paths: if an individual value cannot be decrypted
 * (e.g., an orphaned dev key), logs a non-secret diagnostic warning and returns empty
 * string/null instead of crashing the user's entire hydration response.
 */
export function safeDecryptFieldValue(
  value: string | null | undefined,
  ctx: FieldEncryptionContext,
  options?: FieldCryptoOptions
): string | null {
  try {
    return decryptFieldValue(value, ctx, options);
  } catch {
    console.warn(
      `[FieldEncryption] Gagal mendekripsi kolom ${ctx.table}.${ctx.column}; pastikan DATA_ENCRYPTION_KEY konsisten.`
    );
    return value === null || value === undefined ? null : '';
  }
}

/**
 * Encrypts all registered sensitive columns on a table row object before DB insert.
 */
export function encryptTableRow<T extends object>(
  table: EncryptedTableName,
  row: T,
  userId: string,
  options?: FieldCryptoOptions
): T {
  const columns: readonly string[] = SENSITIVE_DB_COLUMNS[table];
  if (!columns || columns.length === 0) return row;

  const next: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  for (const column of columns) {
    if (column in next && typeof next[column] === 'string') {
      next[column] = encryptFieldValue(next[column], { userId, table, column }, options);
    }
  }
  return next as T;
}

/**
 * Decrypts all registered sensitive columns on a table row object after DB read.
 */
export function decryptTableRow<T extends object>(
  table: EncryptedTableName,
  row: T,
  userId: string,
  options?: FieldCryptoOptions
): T {
  const columns: readonly string[] = SENSITIVE_DB_COLUMNS[table];
  if (!columns || columns.length === 0) return row;

  const next: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  for (const column of columns) {
    if (column in next && typeof next[column] === 'string') {
      next[column] = safeDecryptFieldValue(next[column], { userId, table, column }, options);
    }
  }
  return next as T;
}

export function isDedicatedEncryptionKeyConfigured(): boolean {
  return (process.env.DATA_ENCRYPTION_KEY || '').trim().length >= 16;
}
