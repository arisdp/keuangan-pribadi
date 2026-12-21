import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELD_ENC_PREFIX,
  isEncryptedFieldValue,
  encryptFieldValue,
  decryptFieldValue,
  safeDecryptFieldValue,
  encryptTableRow,
  decryptTableRow,
  getFieldEncryptionStatus,
} from './fieldEncryption';

const TEST_MASTER_KEY = 'test-master-encryption-key-0123456789abcdef';
const TEST_ROTATED_KEY = 'new-rotated-encryption-key-fedcba9876543210';

describe('server fieldEncryption (AES-256-GCM + HKDF per-user)', () => {
  it('encrypts and decrypts round-trip with unique random IV per call', () => {
    const ctx = { userId: 'user-alpha', table: 'accounts', column: 'accountNumber' };
    const plain = '8820-1928-3746';

    const enc1 = encryptFieldValue(plain, ctx, { masterKeyOverride: TEST_MASTER_KEY });
    const enc2 = encryptFieldValue(plain, ctx, { masterKeyOverride: TEST_MASTER_KEY });

    assert.ok(enc1 && isEncryptedFieldValue(enc1));
    assert.ok(enc2 && isEncryptedFieldValue(enc2));
    assert.notEqual(enc1, enc2, 'Distinct IVs must produce distinct ciphertexts');
    assert.equal(enc1.includes(plain), false);

    assert.equal(decryptFieldValue(enc1, ctx, { masterKeyOverride: TEST_MASTER_KEY }), plain);
    assert.equal(decryptFieldValue(enc2, ctx, { masterKeyOverride: TEST_MASTER_KEY }), plain);
  });

  it('preserves null, undefined, and empty strings and avoids double-encryption', () => {
    const ctx = { userId: 'user-alpha', table: 'transactions', column: 'description' };
    assert.equal(encryptFieldValue(null, ctx, { masterKeyOverride: TEST_MASTER_KEY }), null);
    assert.equal(encryptFieldValue(undefined, ctx, { masterKeyOverride: TEST_MASTER_KEY }), null);
    assert.equal(encryptFieldValue('', ctx, { masterKeyOverride: TEST_MASTER_KEY }), '');

    const encrypted = encryptFieldValue('Gaji Bulanan', ctx, { masterKeyOverride: TEST_MASTER_KEY });
    assert.ok(encrypted);
    assert.equal(encryptFieldValue(encrypted, ctx, { masterKeyOverride: TEST_MASTER_KEY }), encrypted);
  });

  it('enforces strict per-user key isolation and table/column AAD binding', () => {
    const ctxUserA = { userId: 'user-a', table: 'accounts', column: 'accountNumber' };
    const ctxUserB = { userId: 'user-b', table: 'accounts', column: 'accountNumber' };
    const ctxOtherColumn = { userId: 'user-a', table: 'transactions', column: 'description' };

    const ciphertext = encryptFieldValue('4532-1111-2222-3333', ctxUserA, {
      masterKeyOverride: TEST_MASTER_KEY,
    });
    assert.ok(ciphertext);

    assert.throws(() => {
      decryptFieldValue(ciphertext, ctxUserB, { masterKeyOverride: TEST_MASTER_KEY });
    });

    assert.throws(() => {
      decryptFieldValue(ciphertext, ctxOtherColumn, { masterKeyOverride: TEST_MASTER_KEY });
    });
  });

  it('detects tampered ciphertext or authentication tags', () => {
    const ctx = { userId: 'user-a', table: 'tds_booking_payments', column: 'payeePan' };
    const ciphertext = encryptFieldValue('09.254.294.3-407.000', ctx, {
      masterKeyOverride: TEST_MASTER_KEY,
    });
    assert.ok(ciphertext);

    const parts = ciphertext.slice(FIELD_ENC_PREFIX.length).split('.');
    const tamperedPayload = `${FIELD_ENC_PREFIX}${parts[0]}.${parts[1]}.${parts[2].slice(0, -2)}AA`;

    assert.throws(() => {
      decryptFieldValue(tamperedPayload, ctx, { masterKeyOverride: TEST_MASTER_KEY });
    });

    // safeDecryptFieldValue degrades without throwing on corrupt envelopes
    const safeResult = safeDecryptFieldValue(tamperedPayload, ctx, {
      masterKeyOverride: TEST_MASTER_KEY,
    });
    assert.equal(safeResult, '');
  });

  it('reads legacy unencrypted plaintext rows seamlessly and supports key rotation', () => {
    const ctx = { userId: 'user-rotate', table: 'accounts', column: 'accountNumber' };

    // Legacy plaintext passes through transparently
    assert.equal(
      decryptFieldValue('1234567890', ctx, { masterKeyOverride: TEST_ROTATED_KEY }),
      '1234567890'
    );

    // Encrypted under old key, decrypted under new key + previousKeysOverride
    const encryptedWithOld = encryptFieldValue('SPAYLATER-9201', ctx, {
      masterKeyOverride: TEST_MASTER_KEY,
    });
    assert.ok(encryptedWithOld);

    const decryptedAfterRotation = decryptFieldValue(encryptedWithOld, ctx, {
      masterKeyOverride: TEST_ROTATED_KEY,
      previousKeysOverride: [TEST_MASTER_KEY],
    });
    assert.equal(decryptedAfterRotation, 'SPAYLATER-9201');
  });

  it('encrypts and decrypts registered sensitive columns per table while keeping SQL numeric/date fields untouched', () => {
    const userId = 'user-ledger-1';
    const rawAccount = {
      id: 'user-ledger-1_acc-1',
      userId,
      name: 'BCA Utama',
      type: 'bank',
      startingBalance: '15000000',
      currentBalance: '14250000',
      accountNumber: '8820192837',
      coaCode: '1120',
    };

    const encryptedAcc = encryptTableRow('accounts', rawAccount, userId, {
      masterKeyOverride: TEST_MASTER_KEY,
    });
    assert.equal(encryptedAcc.startingBalance, '15000000');
    assert.equal(encryptedAcc.coaCode, '1120');
    assert.ok(isEncryptedFieldValue(encryptedAcc.accountNumber));
    assert.notEqual(encryptedAcc.accountNumber, rawAccount.accountNumber);

    const decryptedAcc = decryptTableRow('accounts', encryptedAcc, userId, {
      masterKeyOverride: TEST_MASTER_KEY,
    });
    assert.deepEqual(decryptedAcc, rawAccount);

    const rawDoc = {
      id: 'user-ledger-1_doc-1',
      userId,
      documentReference: 'DOC-001',
      documentNumber: 'INV/2026/0012',
      partyName: 'PT Maju Bersama',
      partyTaxId: '01.234.567.8-901.000',
      amount: '5500000',
      notes: 'Faktur pajak masa Desember',
    };

    const encryptedDoc = encryptTableRow('source_document_filings', rawDoc, userId, {
      masterKeyOverride: TEST_MASTER_KEY,
    });
    assert.equal(encryptedDoc.amount, '5500000');
    assert.ok(isEncryptedFieldValue(encryptedDoc.documentNumber));
    assert.ok(isEncryptedFieldValue(encryptedDoc.partyName));
    assert.ok(isEncryptedFieldValue(encryptedDoc.partyTaxId));
    assert.ok(isEncryptedFieldValue(encryptedDoc.notes));

    const decryptedDoc = decryptTableRow('source_document_filings', encryptedDoc, userId, {
      masterKeyOverride: TEST_MASTER_KEY,
    });
    assert.deepEqual(decryptedDoc, rawDoc);
  });

  it('reports non-secret encryption key mode diagnostics cleanly across explicit, fallback, and ephemeral configs', () => {
    const explicit = getFieldEncryptionStatus({
      DATA_ENCRYPTION_KEY: 'super-secret-explicit-key-value',
      SESSION_SECRET: 'fallback-session-secret',
      DATABASE_URL: 'postgres://user:pass@localhost/db',
    });
    assert.equal(explicit.mode, 'explicit');
    assert.equal(explicit.isProductionSafe, true);
    assert.equal(explicit.warning, null);

    const fallbackSession = getFieldEncryptionStatus({
      SESSION_SECRET: 'secret-session-val',
    });
    assert.equal(fallbackSession.mode, 'fallback_session');
    assert.equal(fallbackSession.isProductionSafe, false);
    assert.ok(fallbackSession.warning && !fallbackSession.warning.includes('secret-session-val'));

    const fallbackDb = getFieldEncryptionStatus({
      DATABASE_URL: 'postgres://user:mySecretPass@localhost/db',
    });
    assert.equal(fallbackDb.mode, 'fallback_database_url');
    assert.equal(fallbackDb.isProductionSafe, false);
    assert.ok(fallbackDb.warning && !fallbackDb.warning.includes('mySecretPass'));

    const ephemeral = getFieldEncryptionStatus({});
    assert.equal(ephemeral.mode, 'ephemeral');
    assert.equal(ephemeral.isProductionSafe, false);
    assert.ok(ephemeral.warning && ephemeral.warning.includes('DATA_ENCRYPTION_KEY'));
  });
});

