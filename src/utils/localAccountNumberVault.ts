import { secureStorage } from './secureStorage';

export interface VaultStorageAdapter {
  getJSON<T>(key: string, fallback: T): T;
  setJSON<T>(key: string, data: T): void;
  removeItem(key: string): void;
}

const VAULT_KEY_PREFIX = 'fin_local_account_numbers_v1_';

const getVaultStorageKey = (userId: string): string =>
  `${VAULT_KEY_PREFIX}${String(userId || '').trim()}`;

/**
 * Normalizes an account ID so local vault lookups remain consistent whether
 * the ID carries the server's `${userId}_` scope prefix or not.
 */
export const normalizeVaultAccountId = (accountId: string, userId: string): string => {
  const cleanId = String(accountId || '').trim();
  const cleanUser = String(userId || '').trim();
  if (!cleanId) return '';
  if (cleanUser && cleanId.startsWith(`${cleanUser}_`)) {
    return cleanId.slice(cleanUser.length + 1);
  }
  return cleanId;
};

const sanitizeAccountNumberValue = (value?: string | null): string => {
  if (typeof value !== 'string') return '';
  return value.trim();
};

export const loadLocalAccountNumberMap = (
  userId: string,
  storage: VaultStorageAdapter = secureStorage
): Record<string, string> => {
  const cleanUser = String(userId || '').trim();
  if (!cleanUser) return {};
  const raw = storage.getJSON<Record<string, unknown>>(getVaultStorageKey(cleanUser), {});
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const normalizedKey = normalizeVaultAccountId(k, cleanUser);
    const cleanedVal = typeof v === 'string' ? v.trim() : '';
    if (normalizedKey && cleanedVal) {
      result[normalizedKey] = cleanedVal;
    }
  }
  return result;
};

export const saveLocalAccountNumberMap = (
  userId: string,
  map: Record<string, string>,
  storage: VaultStorageAdapter = secureStorage
): void => {
  const cleanUser = String(userId || '').trim();
  if (!cleanUser) return;
  const cleaned: Record<string, string> = {};
  for (const [k, v] of Object.entries(map)) {
    const normalizedKey = normalizeVaultAccountId(k, cleanUser);
    const cleanedVal = sanitizeAccountNumberValue(v);
    if (normalizedKey && cleanedVal) {
      cleaned[normalizedKey] = cleanedVal;
    }
  }
  if (Object.keys(cleaned).length === 0) {
    storage.removeItem(getVaultStorageKey(cleanUser));
    return;
  }
  storage.setJSON(getVaultStorageKey(cleanUser), cleaned);
};

export const setLocalAccountNumber = (
  userId: string,
  accountId: string,
  accountNumber?: string | null,
  storage: VaultStorageAdapter = secureStorage
): Record<string, string> => {
  const cleanUser = String(userId || '').trim();
  const normalizedId = normalizeVaultAccountId(accountId, cleanUser);
  if (!cleanUser || !normalizedId) return loadLocalAccountNumberMap(cleanUser, storage);

  const current = loadLocalAccountNumberMap(cleanUser, storage);
  const cleanedVal = sanitizeAccountNumberValue(accountNumber);
  if (cleanedVal) {
    current[normalizedId] = cleanedVal;
  } else {
    delete current[normalizedId];
  }
  saveLocalAccountNumberMap(cleanUser, current, storage);
  return current;
};

export const removeLocalAccountNumber = (
  userId: string,
  accountId: string,
  storage: VaultStorageAdapter = secureStorage
): Record<string, string> => setLocalAccountNumber(userId, accountId, undefined, storage);

/**
 * Syncs an array of in-memory accounts' `accountNumber` fields into the local browser vault.
 * When `pruneMissing` is true, entries for deleted accounts are also removed.
 */
export const syncAccountsToLocalNumberVault = (
  userId: string,
  accounts: Array<{ id: string; accountNumber?: string | null }>,
  options?: { pruneMissing?: boolean },
  storage: VaultStorageAdapter = secureStorage
): Record<string, string> => {
  const cleanUser = String(userId || '').trim();
  if (!cleanUser) return {};

  const existing = loadLocalAccountNumberMap(cleanUser, storage);
  const next: Record<string, string> = options?.pruneMissing ? {} : { ...existing };

  for (const acc of accounts) {
    const normalizedId = normalizeVaultAccountId(acc.id, cleanUser);
    if (!normalizedId) continue;
    const cleanedVal = sanitizeAccountNumberValue(acc.accountNumber);
    if (cleanedVal) {
      next[normalizedId] = cleanedVal;
    } else if (options?.pruneMissing) {
      delete next[normalizedId];
    } else {
      delete next[normalizedId];
    }
  }

  saveLocalAccountNumberMap(cleanUser, next, storage);
  return next;
};

export interface HydrateLocalNumbersResult<T> {
  accounts: T[];
  migratedLegacyAccountIds: string[];
  hadLegacyServerNumbers: boolean;
}

/**
 * Merges server-loaded accounts (which hold authoritative opening balances and financial data)
 * with locally vaulted sensitive account/card/PayLater numbers.
 *
 * If legacy `accountNumber` values are still present on server records, they are migrated into
 * the local browser vault and flagged so the caller can clear them from the server database.
 */
export const hydrateAccountsWithLocalNumbers = <
  T extends { id: string; accountNumber?: string | null },
>(
  userId: string,
  serverAccounts: T[],
  storage: VaultStorageAdapter = secureStorage
): HydrateLocalNumbersResult<T> => {
  const cleanUser = String(userId || '').trim();
  const vault = loadLocalAccountNumberMap(cleanUser, storage);
  let vaultChanged = false;
  const migratedLegacyAccountIds: string[] = [];

  const hydratedAccounts = serverAccounts.map((acc) => {
    const normalizedId = normalizeVaultAccountId(acc.id, cleanUser);
    const serverNumber = sanitizeAccountNumberValue(acc.accountNumber);
    const existingLocal = normalizedId ? vault[normalizedId] : '';

    if (serverNumber) {
      migratedLegacyAccountIds.push(acc.id);
      if (!existingLocal && normalizedId) {
        vault[normalizedId] = serverNumber;
        vaultChanged = true;
      }
    }

    const effectiveLocalNumber = (normalizedId && vault[normalizedId]) || serverNumber || undefined;
    return {
      ...acc,
      accountNumber: effectiveLocalNumber,
    };
  });

  if (vaultChanged && cleanUser) {
    saveLocalAccountNumberMap(cleanUser, vault, storage);
  }

  return {
    accounts: hydratedAccounts,
    migratedLegacyAccountIds,
    hadLegacyServerNumbers: migratedLegacyAccountIds.length > 0,
  };
};

export interface LegacyLocalMigrationResult<T> {
  accounts: T[];
  migratedFromLocalIds: string[];
  hadLegacyLocalVault: boolean;
  needsServerSync: boolean;
}

/**
 * Clears the legacy browser-local account number vault for a user once numbers
 * are confirmed persisted in the encrypted PostgreSQL database.
 */
export const clearLegacyLocalAccountNumberVault = (
  userId: string,
  storage: VaultStorageAdapter = secureStorage
): void => {
  const cleanUser = String(userId || '').trim();
  if (!cleanUser) return;
  storage.removeItem(getVaultStorageKey(cleanUser));
};

/**
 * One-time migration helper for switching to PostgreSQL encrypted Single Source of Truth:
 * - If the server DB already holds an encrypted/decrypted `accountNumber`, DB always wins.
 * - If the server DB has an empty `accountNumber` while the browser still holds a legacy
 *   local-vault number for that account, merges it so the client can sync it encrypted to DB
 *   and then delete the legacy local vault.
 */
export const mergeLegacyLocalNumbersForDbMigration = <
  T extends { id: string; accountNumber?: string | null },
>(
  userId: string,
  serverAccounts: T[],
  storage: VaultStorageAdapter = secureStorage
): LegacyLocalMigrationResult<T> => {
  const cleanUser = String(userId || '').trim();
  const localVault = loadLocalAccountNumberMap(cleanUser, storage);
  const hadLegacyLocalVault = Object.keys(localVault).length > 0;

  if (!hadLegacyLocalVault) {
    return {
      accounts: serverAccounts,
      migratedFromLocalIds: [],
      hadLegacyLocalVault: false,
      needsServerSync: false,
    };
  }

  const migratedFromLocalIds: string[] = [];
  const mergedAccounts = serverAccounts.map((acc) => {
    const serverNumber = sanitizeAccountNumberValue(acc.accountNumber);
    if (serverNumber) {
      return {
        ...acc,
        accountNumber: serverNumber,
      };
    }

    const normalizedId = normalizeVaultAccountId(acc.id, cleanUser);
    const localNumber = normalizedId ? sanitizeAccountNumberValue(localVault[normalizedId]) : '';
    if (localNumber) {
      migratedFromLocalIds.push(acc.id);
      return {
        ...acc,
        accountNumber: localNumber,
      };
    }

    return acc;
  });

  return {
    accounts: mergedAccounts,
    migratedFromLocalIds,
    hadLegacyLocalVault,
    needsServerSync: migratedFromLocalIds.length > 0,
  };
};

/**
 * Strips `accountNumber` from every account record (used for opt-in Backup export filtering).
 */
export const stripSensitiveAccountNumbersForServer = <
  T extends { accountNumber?: string | null },
>(
  accounts: T[]
): Array<Omit<T, 'accountNumber'>> =>
  accounts.map((acc) => {
    const { accountNumber: _removed, ...safeAccount } = acc;
    return safeAccount;
  });

/**
 * Masks bank account numbers, credit card numbers, and PayLater IDs/Virtual Accounts
 * so only the last 4 characters are shown by default.
 */
export const maskSensitiveAccountNumber = (
  raw?: string | null,
  accountType?: string
): string => {
  const cleaned = sanitizeAccountNumberValue(raw);
  if (!cleaned) return '';

  const compact = cleaned.replace(/\s+/g, '');
  if (compact.length <= 4) {
    const visibleTail = compact.slice(-1);
    return `••••${visibleTail}`;
  }

  const last4 = compact.slice(-4);
  if (accountType === 'credit-card') {
    return `•••• •••• •••• ${last4}`;
  }
  if (accountType === 'paylater') {
    return `••••-${last4}`;
  }
  return `•••• •••• ${last4}`;
};
