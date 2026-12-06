import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  VaultStorageAdapter,
  normalizeVaultAccountId,
  loadLocalAccountNumberMap,
  setLocalAccountNumber,
  removeLocalAccountNumber,
  syncAccountsToLocalNumberVault,
  hydrateAccountsWithLocalNumbers,
  stripSensitiveAccountNumbersForServer,
  maskSensitiveAccountNumber,
  mergeLegacyLocalNumbersForDbMigration,
  clearLegacyLocalAccountNumberVault,
} from './localAccountNumberVault';

const createMemoryStorage = (): VaultStorageAdapter & { store: Map<string, string> } => {
  const store = new Map<string, string>();
  return {
    store,
    getJSON<T>(key: string, fallback: T): T {
      const raw = store.get(key);
      if (!raw) return fallback;
      return JSON.parse(raw) as T;
    },
    setJSON<T>(key: string, data: T): void {
      store.set(key, JSON.stringify(data));
    },
    removeItem(key: string): void {
      store.delete(key);
    },
  };
};

describe('localAccountNumberVault', () => {
  it('normalizes account IDs with and without user scope prefixes', () => {
    assert.equal(normalizeVaultAccountId('u123_acc-bca', 'u123'), 'acc-bca');
    assert.equal(normalizeVaultAccountId('acc-bca', 'u123'), 'acc-bca');
    assert.equal(normalizeVaultAccountId('other_acc-bca', 'u123'), 'other_acc-bca');
    assert.equal(normalizeVaultAccountId('  u123_cc-1  ', 'u123'), 'cc-1');
  });

  it('isolates sensitive account numbers per user and supports set/remove', () => {
    const storage = createMemoryStorage();

    setLocalAccountNumber('user-a', 'acc-1', '1234567890', storage);
    setLocalAccountNumber('user-b', 'acc-1', '9999888877', storage);

    assert.deepEqual(loadLocalAccountNumberMap('user-a', storage), {
      'acc-1': '1234567890',
    });
    assert.deepEqual(loadLocalAccountNumberMap('user-b', storage), {
      'acc-1': '9999888877',
    });

    // Setting via user-scoped ID updates the same normalized slot
    setLocalAccountNumber('user-a', 'user-a_acc-1', '4111222233334444', storage);
    assert.deepEqual(loadLocalAccountNumberMap('user-a', storage), {
      'acc-1': '4111222233334444',
    });

    // Removing deletes the vault key entirely when empty
    removeLocalAccountNumber('user-a', 'acc-1', storage);
    assert.deepEqual(loadLocalAccountNumberMap('user-a', storage), {});
    assert.equal(storage.store.has('fin_local_account_numbers_v1_user-a'), false);
    assert.deepEqual(loadLocalAccountNumberMap('user-b', storage), {
      'acc-1': '9999888877',
    });
  });

  it('migrates legacy server account numbers into local vault without overwriting newer local numbers', () => {
    const storage = createMemoryStorage();

    // User already updated cc-1 locally
    setLocalAccountNumber('u1', 'cc-1', '5500-9999-8888-7777', storage);

    const serverAccounts = [
      {
        id: 'u1_bank-1',
        name: 'BCA Utama',
        type: 'bank',
        startingBalance: 15_000_000,
        accountNumber: '8820192837',
      },
      {
        id: 'u1_cc-1',
        name: 'Mandiri CC',
        type: 'credit-card',
        startingBalance: 0,
        creditLimit: 25_000_000,
        accountNumber: '5500-1111-2222-3333',
      },
      {
        id: 'u1_pl-1',
        name: 'SPayLater',
        type: 'paylater',
        startingBalance: 0,
        creditLimit: 5_000_000,
        accountNumber: 'VA-88019201',
      },
      {
        id: 'u1_cash-1',
        name: 'Dompet Tunai',
        type: 'cash',
        startingBalance: 500_000,
        accountNumber: null,
      },
    ];

    const result = hydrateAccountsWithLocalNumbers('u1', serverAccounts, storage);

    assert.equal(result.hadLegacyServerNumbers, true);
    assert.deepEqual(result.migratedLegacyAccountIds, ['u1_bank-1', 'u1_cc-1', 'u1_pl-1']);

    // Local newer value for cc-1 is preserved; bank-1 and pl-1 are migrated from server
    assert.equal(result.accounts[0].accountNumber, '8820192837');
    assert.equal(result.accounts[1].accountNumber, '5500-9999-8888-7777');
    assert.equal(result.accounts[2].accountNumber, 'VA-88019201');
    assert.equal(result.accounts[3].accountNumber, undefined);

    // Subsequent reload after server clears accountNumber still hydrates from local vault
    const cleanedServerAccounts = serverAccounts.map((acc) => ({
      ...acc,
      accountNumber: null,
    }));
    const secondLoad = hydrateAccountsWithLocalNumbers('u1', cleanedServerAccounts, storage);
    assert.equal(secondLoad.hadLegacyServerNumbers, false);
    assert.deepEqual(secondLoad.migratedLegacyAccountIds, []);
    assert.equal(secondLoad.accounts[0].accountNumber, '8820192837');
    assert.equal(secondLoad.accounts[1].accountNumber, '5500-9999-8888-7777');
    assert.equal(secondLoad.accounts[2].accountNumber, 'VA-88019201');
    assert.equal(secondLoad.accounts[0].startingBalance, 15_000_000);
  });

  it('syncs and prunes accounts into local vault cleanly', () => {
    const storage = createMemoryStorage();
    setLocalAccountNumber('u2', 'old-deleted-acc', '0000111122', storage);

    syncAccountsToLocalNumberVault(
      'u2',
      [
        { id: 'u2_acc-1', accountNumber: '7711223344' },
        { id: 'u2_acc-2', accountNumber: '' },
      ],
      { pruneMissing: true },
      storage
    );

    assert.deepEqual(loadLocalAccountNumberMap('u2', storage), {
      'acc-1': '7711223344',
    });
  });

  it('strips accountNumber for server sync while keeping opening balances and credit limits', () => {
    const accounts = [
      {
        id: 'acc-1',
        name: 'Bank BCA',
        type: 'bank',
        accountNumber: '8820192837',
        startingBalance: 20_000_000,
        currentBalance: 18_500_000,
        openingDate: '2026-01-01',
        openingBalanceEntryId: 'je-open-1',
      },
      {
        id: 'acc-2',
        name: 'Kartu Kredit',
        type: 'credit-card',
        accountNumber: '4532 1111 2222 3333',
        startingBalance: 0,
        creditLimit: 30_000_000,
        usedLimit: 2_000_000,
        initialDebt: 500_000,
      },
    ];

    const stripped = stripSensitiveAccountNumbersForServer(accounts);
    assert.equal(stripped.length, 2);
    assert.equal('accountNumber' in stripped[0], false);
    assert.equal('accountNumber' in stripped[1], false);
    assert.equal(stripped[0].startingBalance, 20_000_000);
    assert.equal(stripped[0].openingDate, '2026-01-01');
    assert.equal(stripped[0].openingBalanceEntryId, 'je-open-1');
    assert.equal(stripped[1].creditLimit, 30_000_000);
    assert.equal(stripped[1].initialDebt, 500_000);
  });

  it('masks bank, credit-card, paylater, short, and empty numbers safely', () => {
    assert.equal(maskSensitiveAccountNumber('8820192837', 'bank'), '•••• •••• 2837');
    assert.equal(
      maskSensitiveAccountNumber('4532 1111 2222 3333', 'credit-card'),
      '•••• •••• •••• 3333'
    );
    assert.equal(maskSensitiveAccountNumber('VA-88019201', 'paylater'), '••••-9201');
    assert.equal(maskSensitiveAccountNumber('1234', 'bank'), '••••4');
    assert.equal(maskSensitiveAccountNumber('   ', 'bank'), '');
    assert.equal(maskSensitiveAccountNumber(undefined, 'bank'), '');
  });

  it('migrates legacy local numbers when server DB is empty while letting server DB win if already populated', () => {
    const storage = createMemoryStorage();
    setLocalAccountNumber('u-mig', 'bank-1', '1111222233', storage);
    setLocalAccountNumber('u-mig', 'cc-1', '4111-OLD-LOCAL', storage);

    const serverAccounts = [
      { id: 'u-mig_bank-1', accountNumber: null },
      { id: 'u-mig_cc-1', accountNumber: '4111-NEW-FROM-OTHER-DEVICE' },
      { id: 'u-mig_cash-1', accountNumber: null },
    ];

    const migration = mergeLegacyLocalNumbersForDbMigration('u-mig', serverAccounts, storage);
    assert.equal(migration.hadLegacyLocalVault, true);
    assert.equal(migration.needsServerSync, true);
    assert.deepEqual(migration.migratedFromLocalIds, ['u-mig_bank-1']);
    assert.equal(migration.accounts[0].accountNumber, '1111222233');
    assert.equal(migration.accounts[1].accountNumber, '4111-NEW-FROM-OTHER-DEVICE');
    assert.equal(migration.accounts[2].accountNumber, null);

    // After server sync succeeds, clearing the legacy local vault leaves DB as single source of truth
    clearLegacyLocalAccountNumberVault('u-mig', storage);
    const afterClear = mergeLegacyLocalNumbersForDbMigration('u-mig', migration.accounts, storage);
    assert.equal(afterClear.hadLegacyLocalVault, false);
    assert.equal(afterClear.needsServerSync, false);
  });
});
