import { clearAiClientCacheForUser } from './aiClientCache';
import { clearOfflineQueueForUser } from './offlineQueueEngine';
import { clearPendingSyncRecovery } from './pendingSyncRecovery';

export interface UserIdentityLike {
  uid?: string | null;
  id?: string | null;
  username?: string | null;
}

const USER_PREFERENCE_PREFIXES = [
  'fin_auto_rules_',
  'fin_fx_rates_',
  'fin_ui_mode_',
  'fin_pg_card_note_',
  'nw_net_worth_snapshots_v1_',
  'nw_quick_add_templates_v1_',
  'nw_quick_add_memory_v1_',
] as const;

const RECEIPT_OFFLOAD_STORAGE_PREFIX = 'nw_receipt_vault_v1:';

/**
 * Resolves a stable per-account browser storage namespace key, preferring the immutable
 * PostgreSQL userId (`uid`/`id`) over mutable usernames.
 */
export function resolveUserStorageScope(user?: UserIdentityLike | null): string | null {
  if (!user) return null;
  const candidate =
    (typeof user.uid === 'string' && user.uid.trim()) ||
    (typeof user.id === 'string' && user.id.trim()) ||
    (typeof user.username === 'string' && user.username.trim()) ||
    '';
  return candidate.length > 0 ? candidate : null;
}

export function readScopedLocalStorage(
  prefix: string,
  userScope: string | null | undefined,
  legacyUsername?: string | null
): string | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const cleanScope = typeof userScope === 'string' ? userScope.trim() : '';
    const cleanLegacy = typeof legacyUsername === 'string' ? legacyUsername.trim() : '';

    if (cleanScope) {
      const scopedVal = window.localStorage.getItem(`${prefix}${cleanScope}`);
      if (scopedVal !== null) return scopedVal;
    }
    if (cleanLegacy && cleanLegacy !== cleanScope) {
      const legacyVal = window.localStorage.getItem(`${prefix}${cleanLegacy}`);
      if (legacyVal !== null) {
        if (cleanScope) {
          window.localStorage.setItem(`${prefix}${cleanScope}`, legacyVal);
          window.localStorage.removeItem(`${prefix}${cleanLegacy}`);
        }
        return legacyVal;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function writeScopedLocalStorage(
  prefix: string,
  userScope: string | null | undefined,
  value: string,
  legacyUsername?: string | null
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const cleanScope = typeof userScope === 'string' ? userScope.trim() : '';
    if (!cleanScope) return;
    window.localStorage.setItem(`${prefix}${cleanScope}`, value);
    const cleanLegacy = typeof legacyUsername === 'string' ? legacyUsername.trim() : '';
    if (cleanLegacy && cleanLegacy !== cleanScope) {
      window.localStorage.removeItem(`${prefix}${cleanLegacy}`);
    }
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function removeScopedLocalStorage(
  prefix: string,
  userScope: string | null | undefined,
  legacyUsername?: string | null
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const cleanScope = typeof userScope === 'string' ? userScope.trim() : '';
    const cleanLegacy = typeof legacyUsername === 'string' ? legacyUsername.trim() : '';
    if (cleanScope) {
      window.localStorage.removeItem(`${prefix}${cleanScope}`);
    }
    if (cleanLegacy && cleanLegacy !== cleanScope) {
      window.localStorage.removeItem(`${prefix}${cleanLegacy}`);
    }
  } catch {
    // Ignore storage access errors cleanly
  }
}

/**
 * Purges user-scoped browser preference caches, AI response caches, and offloaded receipts
 * upon logout without touching other users' keys in the same browser.
 */
export function clearUserBrowserCaches(
  userScope: string | null | undefined,
  legacyUsername?: string | null
): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const scopes = Array.from(
      new Set(
        [userScope, legacyUsername]
          .map((s) => (typeof s === 'string' ? s.trim() : ''))
          .filter((s) => s.length > 0)
      )
    );

    for (const scope of scopes) {
      for (const prefix of USER_PREFERENCE_PREFIXES) {
        window.localStorage.removeItem(`${prefix}${scope}`);
      }
      clearAiClientCacheForUser(scope);
      clearOfflineQueueForUser(scope);
      clearPendingSyncRecovery(scope);

      const receiptPrefix = `${RECEIPT_OFFLOAD_STORAGE_PREFIX}${scope}:`;
      const receiptKeys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith(receiptPrefix)) {
          receiptKeys.push(key);
        }
      }
      for (const key of receiptKeys) {
        window.localStorage.removeItem(key);
      }
    }
  } catch {
    // Ignore storage access errors cleanly
  }
}
