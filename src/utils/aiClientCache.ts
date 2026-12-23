/**
 * Lightweight persistent hash-based client cache for on-demand Gemini AI summaries.
 * Strictly isolated per authenticated userId so multiple accounts on the same browser
 * never share or leak cached AI financial insights.
 */

const LEGACY_UNSCOPED_PREFIX = 'nw_ai_cache_v1:';
const CACHE_PREFIX = 'nw_ai_cache_v2:';
const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

interface CachedAiEnvelope<T> {
  hash: string;
  savedAt: number;
  data: T;
}

let activeAiCacheUserScope: string | null = null;

function sanitizeUserScope(userId?: string | null): string | null {
  const cleaned = typeof userId === 'string' ? userId.trim() : '';
  return cleaned.length > 0 ? cleaned : null;
}

function resolveUserScope(explicitUserId?: string | null): string | null {
  return sanitizeUserScope(explicitUserId) ?? activeAiCacheUserScope;
}

function buildScopedKey(userScope: string, namespace: string): string {
  return `${CACHE_PREFIX}${userScope}:${namespace}`;
}

function purgeLegacyUnscopedAiCacheKeys(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(LEGACY_UNSCOPED_PREFIX)) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors cleanly
  }
}

/**
 * Sets the active authenticated userId scope for all AI client cache operations
 * and purges any legacy unscoped cache entries left by older app versions.
 */
export function setAiClientCacheUserScope(userId: string | null): void {
  activeAiCacheUserScope = sanitizeUserScope(userId);
  purgeLegacyUnscopedAiCacheKeys();
}

export function getAiClientCacheUserScope(): string | null {
  return activeAiCacheUserScope;
}

/**
 * Removes all AI client cache entries belonging to the specified user (or active user),
 * plus any legacy unscoped entries, without disturbing other accounts on the same browser.
 */
export function clearAiClientCacheForUser(userId?: string | null): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const scope = resolveUserScope(userId);
    const scopedPrefix = scope ? `${CACHE_PREFIX}${scope}:` : null;
    const keysToRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (!key) continue;
      if (
        key.startsWith(LEGACY_UNSCOPED_PREFIX) ||
        (scopedPrefix && key.startsWith(scopedPrefix))
      ) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors cleanly
  }
}

/**
 * Deterministic fast string hash (FNV-1a 32-bit) for payload signatures.
 */
export function hashAiPayload(payload: unknown): string {
  const str = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

export function readAiClientCache<T>(
  namespace: string,
  payloadOrKey: unknown,
  explicitUserId?: string | null
): T | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const userScope = resolveUserScope(explicitUserId);
    if (!userScope) return null;
    const hash = hashAiPayload(payloadOrKey);
    const raw = window.localStorage.getItem(buildScopedKey(userScope, namespace));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedAiEnvelope<T>;
    if (!parsed || parsed.hash !== hash) return null;
    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > MAX_CACHE_AGE_MS) {
      return null;
    }
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

export function writeAiClientCache<T>(
  namespace: string,
  payloadOrKey: unknown,
  data: T,
  explicitUserId?: string | null
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const userScope = resolveUserScope(explicitUserId);
    if (!userScope) return;
    const hash = hashAiPayload(payloadOrKey);
    const envelope: CachedAiEnvelope<T> = {
      hash,
      savedAt: Date.now(),
      data,
    };
    window.localStorage.setItem(buildScopedKey(userScope, namespace), JSON.stringify(envelope));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
