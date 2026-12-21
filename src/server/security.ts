import crypto from 'crypto';
import { promisify } from 'util';
import type { Request } from 'express';

const scryptAsync = promisify(crypto.scrypt);

export const SESSION_COOKIE_NAME = 'nw_session';
export const SCRYPT_PREFIX = 'scrypt$';
const DEFAULT_SESSION_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days

// Ephemeral fallback secret for local development only if SESSION_SECRET env var is unset
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');
let warnedMissingSecret = false;

function getSessionSecret(): string {
  const configured = (process.env.SESSION_SECRET || '').trim();
  if (configured.length >= 16) {
    return configured;
  }
  if (!warnedMissingSecret) {
    warnedMissingSecret = true;
    if (process.env.NODE_ENV === 'production') {
      console.warn(
        '[Security Warning] SESSION_SECRET is not configured in production; using ephemeral process secret.'
      );
    }
  }
  return EPHEMERAL_DEV_SECRET;
}

export interface SessionPayload {
  userId: string;
  username: string;
  fullName: string;
  email: string;
  tv?: number;
  iat: number;
  exp: number;
}

export function constantTimeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Non-blocking async scrypt password hash (`scrypt$<saltHex>$<derivedHex>`).
 */
export async function hashPasswordAsync(password: string): Promise<string> {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${SCRYPT_PREFIX}${salt}$${derived.toString('hex')}`;
}

/**
 * Non-blocking async password verification with constant-time comparison and
 * legacy plaintext auto-upgrade detection (`needsRehash: true`).
 */
export async function verifyPasswordAsync(
  candidate: string,
  storedHash?: string | null,
  legacyPlaintext?: string | null
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (storedHash && storedHash.startsWith(SCRYPT_PREFIX)) {
    const parts = storedHash.slice(SCRYPT_PREFIX.length).split('$');
    if (parts.length === 2) {
      const [salt, expectedHex] = parts;
      const derived = (await scryptAsync(candidate, salt, 64)) as Buffer;
      const expected = Buffer.from(expectedHex, 'hex');
      if (derived.length === expected.length && crypto.timingSafeEqual(derived, expected)) {
        return { valid: true, needsRehash: false };
      }
      return { valid: false, needsRehash: false };
    }
  }
  if (storedHash && constantTimeEquals(storedHash, candidate)) {
    return { valid: true, needsRehash: true };
  }
  if (legacyPlaintext && legacyPlaintext !== '***' && constantTimeEquals(legacyPlaintext, candidate)) {
    return { valid: true, needsRehash: true };
  }
  return { valid: false, needsRehash: false };
}

/**
 * Signs an authenticated session payload with HMAC-SHA256 (`base64url(payload).base64url(sig)`).
 */
export function signSessionToken(
  user: { userId: string; username: string; fullName: string; email?: string; tokenVersion?: number },
  ttlSeconds: number = DEFAULT_SESSION_TTL_SECONDS
): string {
  const now = Date.now();
  const payload: SessionPayload = {
    userId: user.userId,
    username: user.username,
    fullName: user.fullName,
    email: user.email || '',
    tv: Number.isInteger(user.tokenVersion) && (user.tokenVersion as number) >= 0 ? user.tokenVersion : 0,
    iat: now,
    exp: now + Math.max(60, ttlSeconds) * 1000,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

export function isSessionTokenVersionValid(
  tokenVersionFromToken: number | undefined | null,
  currentDbTokenVersion: number | undefined | null
): boolean {
  const tokenTv = Number.isInteger(tokenVersionFromToken) ? Number(tokenVersionFromToken) : 0;
  const dbTv = Number.isInteger(currentDbTokenVersion) ? Number(currentDbTokenVersion) : 0;
  return tokenTv === dbTv;
}

/**
 * Verifies a signed session token (constant-time HMAC verification + expiry check).
 */
export function verifySessionToken(token?: string | null): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(encodedPayload)
    .digest('base64url');

  if (!constantTimeEquals(providedSig, expectedSig)) {
    return null;
  }

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as SessionPayload;
    if (
      !decoded ||
      typeof decoded.userId !== 'string' ||
      !isValidUserId(decoded.userId) ||
      typeof decoded.exp !== 'number' ||
      decoded.exp <= Date.now()
    ) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader?: string | null): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader || typeof cookieHeader !== 'string') return cookies;
  cookieHeader.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx <= 0) return;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  });
  return cookies;
}

export function isSecureRequest(
  req?: Pick<Request, 'headers'> & { secure?: boolean }
): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  if (!req) return false;
  if (req.secure === true) return true;
  const fwdProto = req.headers?.['x-forwarded-proto'];
  if (typeof fwdProto === 'string' && fwdProto.toLowerCase().includes('https')) {
    return true;
  }
  const origin = req.headers?.origin;
  if (typeof origin === 'string' && origin.toLowerCase().startsWith('https://')) {
    return true;
  }
  const referer = req.headers?.referer;
  if (typeof referer === 'string' && referer.toLowerCase().startsWith('https://')) {
    return true;
  }
  return false;
}

export function buildSessionCookieHeader(
  token: string,
  opts?: { isProduction?: boolean; isSecureContext?: boolean; maxAgeSeconds?: number }
): string {
  const isSecure =
    opts?.isSecureContext ?? opts?.isProduction ?? process.env.NODE_ENV === 'production';
  const maxAge = opts?.maxAgeSeconds ?? DEFAULT_SESSION_TTL_SECONDS;
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
    'Path=/',
    `Max-Age=${maxAge}`,
  ];
  if (isSecure) {
    parts.push('Secure', 'Partitioned');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(isSecureOrProduction?: boolean): string {
  const isSecure = isSecureOrProduction ?? process.env.NODE_ENV === 'production';
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    isSecure ? 'SameSite=None' : 'SameSite=Lax',
    'Path=/',
    'Max-Age=0',
  ];
  if (isSecure) {
    parts.push('Secure', 'Partitioned');
  }
  return parts.join('; ');
}

export function extractBearerTokenFromHeader(authHeader?: string | string[] | null): string | null {
  if (!authHeader) return null;
  const raw = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (typeof raw !== 'string') return null;
  const match = raw.match(/^\s*Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\s*$/i);
  return match ? match[1] : null;
}

export function isCsrfRequestValid(
  req: Pick<Request, 'headers'> & { method?: string }
): boolean {
  const method = String(req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  // Bearer-authenticated requests are inherently CSRF-resistant (not sent automatically by browser)
  if (extractBearerTokenFromHeader(req.headers?.authorization)) {
    return true;
  }
  // Custom header check (cannot be sent cross-origin without CORS preflight approval)
  const xRequestedWith = req.headers?.['x-requested-with'];
  if (typeof xRequestedWith === 'string' && xRequestedWith.trim().length > 0) {
    return true;
  }
  // Verify Origin matches X-Forwarded-Host or Host
  const originHeader = req.headers?.origin;
  if (typeof originHeader !== 'string' || !originHeader.trim()) {
    return true;
  }
  const hostHeader =
    (typeof req.headers?.['x-forwarded-host'] === 'string' && req.headers['x-forwarded-host'].split(',')[0].trim()) ||
    (typeof req.headers?.host === 'string' && req.headers.host.trim()) ||
    '';
  if (!hostHeader) return false;
  try {
    const parsedOrigin = new URL(originHeader);
    return parsedOrigin.host.toLowerCase() === hostHeader.toLowerCase();
  } catch {
    return false;
  }
}

export function extractSessionFromRequest(req: Pick<Request, 'headers'>): SessionPayload | null {
  const bearerToken = extractBearerTokenFromHeader(req.headers?.authorization);
  if (bearerToken) {
    const fromBearer = verifySessionToken(bearerToken);
    if (fromBearer) return fromBearer;
  }
  const cookies = parseCookieHeader(req.headers?.cookie);
  const rawToken = cookies[SESSION_COOKIE_NAME];
  return verifySessionToken(rawToken);
}

/**
 * Validates tenant userId format so SQL/prefix aliasing cannot occur.
 */
const SAFE_USER_ID_REGEX = /^[A-Za-z0-9._:@-]{3,128}$/;

export function isValidUserId(userId: unknown): userId is string {
  if (typeof userId !== 'string') return false;
  const clean = userId.trim();
  return clean.length >= 3 && clean.length <= 128 && SAFE_USER_ID_REGEX.test(clean);
}

/**
 * Strict tenant-scoped ID generator (fixes S2 prefix aliasing bug where
 * `user-1` previously matched `user-10` under `startsWith(userId)`).
 */
export function ensureStrictUserScopedId(
  id: string | undefined | null,
  userId: string,
  prefix = 'item',
  idx = 0
): string {
  const exactPrefix = `${userId}_`;
  if (!id || typeof id !== 'string' || !id.trim()) {
    return `${exactPrefix}${prefix}_${idx}_${crypto.randomBytes(4).toString('hex')}`;
  }
  const cleanId = id.trim();
  return cleanId.startsWith(exactPrefix) ? cleanId : `${exactPrefix}${cleanId}`;
}

/**
 * Sliding-window in-memory rate limiter (zero external dependencies).
 */
export interface RateLimitDecision {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function createSlidingWindowRateLimiter(params: {
  windowMs: number;
  maxRequests: number;
}) {
  const { windowMs, maxRequests } = params;
  const buckets = new Map<string, number[]>();

  return {
    check(key: string, nowMs: number = Date.now()): RateLimitDecision {
      const cutoff = nowMs - windowMs;
      const existing = (buckets.get(key) || []).filter((ts) => ts > cutoff);

      if (existing.length >= maxRequests) {
        const oldest = existing[0] ?? nowMs;
        const retryAfterMs = Math.max(1000, oldest + windowMs - nowMs);
        buckets.set(key, existing);
        return {
          allowed: false,
          remaining: 0,
          retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
        };
      }

      existing.push(nowMs);
      buckets.set(key, existing);

      // Periodic lightweight pruning when map grows large
      if (buckets.size > 2000) {
        for (const [k, list] of buckets.entries()) {
          const fresh = list.filter((ts) => ts > cutoff);
          if (fresh.length === 0) buckets.delete(k);
          else buckets.set(k, fresh);
        }
      }

      return {
        allowed: true,
        remaining: Math.max(0, maxRequests - existing.length),
        retryAfterSeconds: 0,
      };
    },
    reset() {
      buckets.clear();
    },
  };
}

export function getClientIp(req: Pick<Request, 'headers' | 'socket'>): string {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

/**
 * Server-side Double-Entry Journal Validation (Audit Finding A2):
 * Rejects imbalanced entries, negative amounts, or orphaned journal lines
 * before PostgreSQL writes occur.
 */
export interface JournalValidationResult {
  valid: boolean;
  errors: string[];
  checkedEntries: number;
  checkedLines: number;
}

export interface JournalEntryLike {
  id?: unknown;
  date?: unknown;
  [key: string]: unknown;
}

export interface JournalLineLike {
  journalEntryId?: unknown;
  coaCode?: unknown;
  debit?: unknown;
  credit?: unknown;
}

export function validateBalancedJournalPayload(
  entries: readonly JournalEntryLike[],
  lines: readonly JournalLineLike[]
): JournalValidationResult {
  const errors: string[] = [];
  const safeEntries = Array.isArray(entries) ? entries : [];
  const safeLines = Array.isArray(lines) ? lines : [];

  if (safeEntries.length === 0 && safeLines.length === 0) {
    return { valid: true, errors: [], checkedEntries: 0, checkedLines: 0 };
  }

  const entryIds = new Set<string>();
  safeEntries.forEach((e, idx) => {
    const id = String(e?.id || '').trim();
    if (!id) {
      errors.push(`Entri jurnal #${idx + 1} tidak memiliki ID valid.`);
      return;
    }
    entryIds.add(id);
  });

  const totalsByEntry = new Map<string, { debit: number; credit: number; count: number }>();

  for (let i = 0; i < safeLines.length; i++) {
    const line = safeLines[i];
    const entryId = String(line?.journalEntryId || '').trim();
    const coaCode = String(line?.coaCode || '').trim();
    const debit = Number(line?.debit ?? 0);
    const credit = Number(line?.credit ?? 0);

    if (!entryId || !entryIds.has(entryId)) {
      errors.push(`Baris jurnal #${i + 1} merujuk ke journalEntryId tidak valid (${entryId || 'kosong'}).`);
      if (errors.length >= 10) break;
      continue;
    }
    if (!coaCode) {
      errors.push(`Baris jurnal #${i + 1} pada entri ${entryId} tidak memiliki kode COA.`);
      if (errors.length >= 10) break;
      continue;
    }
    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) {
      errors.push(`Baris jurnal #${i + 1} pada entri ${entryId} memiliki nilai debit/kredit negatif atau tidak valid.`);
      if (errors.length >= 10) break;
      continue;
    }
    if (debit > 0 && credit > 0) {
      errors.push(`Baris jurnal #${i + 1} pada entri ${entryId} mengisi debit dan kredit bersamaan.`);
      if (errors.length >= 10) break;
      continue;
    }

    const agg = totalsByEntry.get(entryId) || { debit: 0, credit: 0, count: 0 };
    agg.debit += debit;
    agg.credit += credit;
    agg.count += 1;
    totalsByEntry.set(entryId, agg);
  }

  if (errors.length < 10) {
    for (const entryId of entryIds) {
      const agg = totalsByEntry.get(entryId);
      if (!agg || agg.count < 2) {
        errors.push(`Entri jurnal ${entryId} memiliki kurang dari 2 baris debit/kredit.`);
      } else if (Math.abs(agg.debit - agg.credit) >= 0.005) {
        errors.push(
          `Entri jurnal ${entryId} tidak seimbang (Debet=${agg.debit.toFixed(2)}, Kredit=${agg.credit.toFixed(2)}).`
        );
      }
      if (errors.length >= 10) break;
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    checkedEntries: entryIds.size,
    checkedLines: safeLines.length,
  };
}

export interface LockedPeriodValidationResult {
  valid: boolean;
  violations: string[];
  lockedPeriodsChecked: number;
}

const stripUserPrefix = (rawId: unknown, userId: string): string => {
  const s = String(rawId || '').trim();
  const prefix = `${userId}_`;
  return s.startsWith(prefix) ? s.slice(prefix.length) : s;
};

export interface AuditTransactionLike {
  id?: unknown;
  date?: unknown;
  accountId?: unknown;
  type?: unknown;
  receiptType?: unknown;
  category?: unknown;
  amount?: unknown;
  isAdjustment?: unknown;
  coaDebitCode?: unknown;
  coaCreditCode?: unknown;
}

export interface AuditClosingLike {
  closingNumber?: unknown;
  periodKey?: unknown;
  periodStart?: unknown;
  periodEnd?: unknown;
  status?: unknown;
  isPeriodLocked?: unknown;
}

const buildTxAuditFingerprint = (tx: AuditTransactionLike | null | undefined, userId: string): string => {
  const date = String(tx?.date || '').trim().slice(0, 10);
  const acc = stripUserPrefix(tx?.accountId, userId);
  const type = String(tx?.type || '').trim();
  const receiptType = String(tx?.receiptType || '').trim();
  const cat = String(tx?.category || '').trim();
  const amt = (Math.round((Number(tx?.amount) || 0) * 100) / 100).toFixed(2);
  const isAdj = Boolean(tx?.isAdjustment) ? '1' : '0';
  const debit = String(tx?.coaDebitCode || '').trim();
  const credit = String(tx?.coaCreditCode || '').trim();
  return `${date}|${acc}|${type}|${receiptType}|${cat}|${amt}|${isAdj}|${debit}|${credit}`;
};

/**
 * Server-side Period Lock Immutability Guard (Audit Finding AC3):
 * If a monthly closing period is ALREADY locked in PostgreSQL (`status === 'Done'` and
 * `isPeriodLocked !== false`) AND remains locked in the incoming sync payload,
 * any added, removed, or materially altered transaction inside `[periodStart, periodEnd]`
 * is rejected with HTTP 422 unless the period is first explicitly reopened.
 */
export function validateLockedPeriodIntegrity(params: {
  userId: string;
  existingTransactions: readonly AuditTransactionLike[];
  incomingTransactions: readonly AuditTransactionLike[];
  existingClosings: readonly AuditClosingLike[];
  incomingClosings?: readonly AuditClosingLike[] | null;
  allowLockedPeriodReset?: boolean;
}): LockedPeriodValidationResult {
  if (params.allowLockedPeriodReset) {
    return { valid: true, violations: [], lockedPeriodsChecked: 0 };
  }

  const existingLocked = (params.existingClosings || []).filter(
    (c) => c && c.status === 'Done' && c.isPeriodLocked !== false
  );
  if (existingLocked.length === 0) {
    return { valid: true, violations: [], lockedPeriodsChecked: 0 };
  }

  // If client explicitly sent incomingClosings, only enforce periods that REMAIN locked
  // (so reopening a closing period via UI passes cleanly).
  const incomingClosingByKey = new Map<string, AuditClosingLike>();
  if (Array.isArray(params.incomingClosings)) {
    params.incomingClosings.forEach((c) => {
      if (c?.periodKey) incomingClosingByKey.set(String(c.periodKey), c);
    });
  }

  const enforcedLockedPeriods = existingLocked.filter((existing) => {
    if (!Array.isArray(params.incomingClosings)) return true;
    const incoming = incomingClosingByKey.get(String(existing.periodKey));
    if (!incoming) return false; // Removed/reset
    return incoming.status === 'Done' && incoming.isPeriodLocked !== false;
  });

  if (enforcedLockedPeriods.length === 0) {
    return { valid: true, violations: [], lockedPeriodsChecked: 0 };
  }

  const violations: string[] = [];

  for (const period of enforcedLockedPeriods) {
    const start = String(period.periodStart || '').slice(0, 10);
    const end = String(period.periodEnd || '').slice(0, 10);
    if (!start || !end) continue;

    const existingMap = new Map<string, string>();
    for (const tx of params.existingTransactions || []) {
      const d = String(tx?.date || '').slice(0, 10);
      if (d >= start && d <= end) {
        const key = stripUserPrefix(tx.id, params.userId);
        existingMap.set(key, buildTxAuditFingerprint(tx, params.userId));
      }
    }

    const incomingMap = new Map<string, string>();
    for (const tx of params.incomingTransactions || []) {
      const d = String(tx?.date || '').slice(0, 10);
      if (d >= start && d <= end) {
        const key = stripUserPrefix(tx.id, params.userId);
        incomingMap.set(key, buildTxAuditFingerprint(tx, params.userId));
      }
    }

    for (const [id, fp] of existingMap.entries()) {
      const nextFp = incomingMap.get(id);
      if (nextFp === undefined) {
        violations.push(
          `Transaksi ${id} pada periode terkunci ${period.closingNumber || period.periodKey} (${start} s.d. ${end}) tidak boleh dihapus.`
        );
      } else if (nextFp !== fp) {
        violations.push(
          `Transaksi ${id} pada periode terkunci ${period.closingNumber || period.periodKey} (${start} s.d. ${end}) tidak boleh diubah.`
        );
      }
      if (violations.length >= 5) break;
    }

    if (violations.length < 5) {
      for (const id of incomingMap.keys()) {
        if (!existingMap.has(id)) {
          violations.push(
            `Transaksi baru ${id} tidak boleh ditambahkan ke periode terkunci ${period.closingNumber || period.periodKey} (${start} s.d. ${end}).`
          );
          if (violations.length >= 5) break;
        }
      }
    }
    if (violations.length >= 5) break;
  }

  return {
    valid: violations.length === 0,
    violations,
    lockedPeriodsChecked: enforcedLockedPeriods.length,
  };
}

const RECOVERY_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function normalizeRecoveryCodeInput(raw: string): string {
  return String(raw || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

/**
 * Generates cryptographically random one-time recovery codes (format: NW-XXXX-XXXX)
 * without visually ambiguous characters (0, O, 1, I).
 */
export function generateRecoveryCodes(count = 8): string[] {
  const safeCount = Math.max(4, Math.min(12, Math.floor(count)));
  const codes = new Set<string>();
  while (codes.size < safeCount) {
    const bytes = crypto.randomBytes(8);
    let part1 = '';
    let part2 = '';
    for (let i = 0; i < 4; i++) {
      part1 += RECOVERY_CODE_ALPHABET[bytes[i] % RECOVERY_CODE_ALPHABET.length];
      part2 += RECOVERY_CODE_ALPHABET[bytes[i + 4] % RECOVERY_CODE_ALPHABET.length];
    }
    codes.add(`NW-${part1}-${part2}`);
  }
  return Array.from(codes);
}

export async function hashRecoveryCodesAsync(codes: string[]): Promise<string> {
  const hashed: string[] = [];
  for (const code of codes) {
    const normalized = normalizeRecoveryCodeInput(code);
    if (!normalized) continue;
    hashed.push(await hashPasswordAsync(normalized));
  }
  return JSON.stringify(hashed);
}

export function countRemainingRecoveryCodes(codesJson?: string | null): number {
  if (!codesJson) return 0;
  try {
    const parsed = JSON.parse(codesJson);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x.length > 0).length : 0;
  } catch {
    return 0;
  }
}

/**
 * Verifies a user-supplied recovery code against stored scrypt hashes and atomically
 * removes the matched code so every recovery code can only be used once.
 */
export async function consumeRecoveryCodeAsync(
  codesJson: string | null | undefined,
  inputCode: string
): Promise<{ matched: boolean; remainingCount: number; updatedJson: string }> {
  const normalized = normalizeRecoveryCodeInput(inputCode);
  let storedHashes: string[] = [];
  if (codesJson) {
    try {
      const parsed = JSON.parse(codesJson);
      if (Array.isArray(parsed)) {
        storedHashes = parsed.filter((x) => typeof x === 'string' && x.length > 0);
      }
    } catch {
      storedHashes = [];
    }
  }

  if (!normalized || storedHashes.length === 0) {
    return {
      matched: false,
      remainingCount: storedHashes.length,
      updatedJson: JSON.stringify(storedHashes),
    };
  }

  let matchedIndex = -1;
  for (let i = 0; i < storedHashes.length; i++) {
    const verification = await verifyPasswordAsync(normalized, storedHashes[i]);
    if (verification.valid) {
      matchedIndex = i;
      break;
    }
  }

  if (matchedIndex === -1) {
    return {
      matched: false,
      remainingCount: storedHashes.length,
      updatedJson: JSON.stringify(storedHashes),
    };
  }

  const nextHashes = storedHashes.filter((_, idx) => idx !== matchedIndex);
  return {
    matched: true,
    remainingCount: nextHashes.length,
    updatedJson: JSON.stringify(nextHashes),
  };
}

export const PASSWORD_RESET_TOKEN_TTL_MINUTES = 30;

/**
 * Generates a high-entropy 256-bit single-use password reset token along with its
 * SHA-256 hex digest (only the digest is stored in PostgreSQL; the raw token is only sent by email).
 */
export function generatePasswordResetToken(ttlMinutes = PASSWORD_RESET_TOKEN_TTL_MINUTES): {
  rawToken: string;
  tokenHash: string;
  expiresAt: Date;
} {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashPasswordResetToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);
  return { rawToken, tokenHash, expiresAt };
}

export function hashPasswordResetToken(rawToken: string): string {
  const clean = String(rawToken || '').trim();
  return crypto.createHash('sha256').update(clean).digest('hex');
}

/**
 * Constant-time verification of a single-use email password reset token against
 * the stored SHA-256 digest and expiration timestamp.
 */
export function verifyPasswordResetToken(params: {
  rawToken: string;
  storedHash: string | null | undefined;
  expiresAt: Date | string | null | undefined;
  now?: Date;
}): { valid: boolean; reason?: 'missing' | 'expired' | 'mismatch' } {
  const clean = String(params.rawToken || '').trim();
  if (!clean || !params.storedHash || !params.expiresAt) {
    return { valid: false, reason: 'missing' };
  }
  const expiryDate = params.expiresAt instanceof Date ? params.expiresAt : new Date(params.expiresAt);
  const nowDate = params.now ?? new Date();
  if (Number.isNaN(expiryDate.getTime()) || expiryDate.getTime() <= nowDate.getTime()) {
    return { valid: false, reason: 'expired' };
  }
  const candidateHash = hashPasswordResetToken(clean);
  if (!constantTimeEquals(candidateHash, params.storedHash)) {
    return { valid: false, reason: 'mismatch' };
  }
  return { valid: true };
}

