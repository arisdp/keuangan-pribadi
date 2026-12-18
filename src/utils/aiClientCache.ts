/**
 * Lightweight persistent hash-based client cache for on-demand Gemini AI summaries.
 * Prevents redundant API calls when transaction/report snapshots have not changed.
 */

const CACHE_PREFIX = 'nw_ai_cache_v1:';
const MAX_CACHE_AGE_MS = 24 * 60 * 60 * 1000; // 24 hours

interface CachedAiEnvelope<T> {
  hash: string;
  savedAt: number;
  data: T;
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

export function readAiClientCache<T>(namespace: string, payloadOrKey: unknown): T | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const hash = hashAiPayload(payloadOrKey);
    const raw = window.localStorage.getItem(`${CACHE_PREFIX}${namespace}`);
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

export function writeAiClientCache<T>(namespace: string, payloadOrKey: unknown, data: T): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const hash = hashAiPayload(payloadOrKey);
    const envelope: CachedAiEnvelope<T> = {
      hash,
      savedAt: Date.now(),
      data,
    };
    window.localStorage.setItem(`${CACHE_PREFIX}${namespace}`, JSON.stringify(envelope));
  } catch {
    // Ignore storage quota errors cleanly
  }
}
