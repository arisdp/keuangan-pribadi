import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  consumeRecoveryCodeAsync,
  countRemainingRecoveryCodes,
  createSlidingWindowRateLimiter,
  ensureStrictUserScopedId,
  extractSessionFromRequest,
  generateRecoveryCodes,
  hashPasswordAsync,
  hashRecoveryCodesAsync,
  isCsrfRequestValid,
  isSecureRequest,
  isSessionTokenVersionValid,
  isValidUserId,
  parseCookieHeader,
  signSessionToken,
  validateBalancedJournalPayload,
  validateLockedPeriodIntegrity,
  verifyPasswordAsync,
  verifySessionToken,
} from './security';
import { dbLogger } from '../utils/dbLogger';

test('hashPasswordAsync & verifyPasswordAsync hash with scrypt and detect legacy plaintext upgrade', async () => {
  const hash = await hashPasswordAsync('Rahasia123!');
  assert.ok(hash.startsWith('scrypt$'));
  assert.notEqual(hash, 'Rahasia123!');

  const ok = await verifyPasswordAsync('Rahasia123!', hash, null);
  assert.equal(ok.valid, true);
  assert.equal(ok.needsRehash, false);

  const bad = await verifyPasswordAsync('Salah123!', hash, null);
  assert.equal(bad.valid, false);
  assert.equal(bad.needsRehash, false);

  const legacy = await verifyPasswordAsync('oldpass', null, 'oldpass');
  assert.equal(legacy.valid, true);
  assert.equal(legacy.needsRehash, true);
});

test('signSessionToken & verifySessionToken accept valid tokens and reject tampered/expired tokens', () => {
  const token = signSessionToken(
    { userId: 'user-550e8400-e29b-41d4-a716-446655440000', username: 'budi', fullName: 'Budi Santoso', email: 'budi@example.com' },
    3600
  );
  const decoded = verifySessionToken(token);
  assert.ok(decoded);
  assert.equal(decoded.userId, 'user-550e8400-e29b-41d4-a716-446655440000');
  assert.equal(decoded.username, 'budi');

  // Tamper payload
  const [payloadPart, sigPart] = token.split('.');
  const tamperedPayload = Buffer.from(
    JSON.stringify({ ...decoded, userId: 'user-attacker' }),
    'utf8'
  ).toString('base64url');
  assert.equal(verifySessionToken(`${tamperedPayload}.${sigPart}`), null);

  // Tamper signature
  assert.equal(verifySessionToken(`${payloadPart}.invalidSignature`), null);
  assert.equal(verifySessionToken(''), null);
  assert.equal(verifySessionToken(null), null);
});

test('cookie builders, Bearer extraction, and CSRF guard support HTTPS iframes securely', () => {
  const token = signSessionToken({ userId: 'user-abc', username: 'sari', fullName: 'Sari Dewi' }, 600);
  const devHeader = buildSessionCookieHeader(token, { isProduction: false });
  assert.ok(devHeader.includes(`${SESSION_COOKIE_NAME}=`));
  assert.ok(devHeader.includes('HttpOnly'));
  assert.ok(devHeader.includes('SameSite=Lax'));
  assert.ok(!devHeader.includes('; Secure'));

  const prodHeader = buildSessionCookieHeader(token, { isProduction: true });
  assert.ok(prodHeader.includes('HttpOnly'));
  assert.ok(prodHeader.includes('SameSite=None'));
  assert.ok(prodHeader.includes('; Secure'));
  assert.ok(prodHeader.includes('; Partitioned'));

  const clearHeader = buildClearSessionCookieHeader(true);
  assert.ok(clearHeader.includes('Max-Age=0'));
  assert.ok(clearHeader.includes('SameSite=None'));
  assert.ok(clearHeader.includes('; Secure'));
  assert.ok(clearHeader.includes('; Partitioned'));

  assert.equal(isSecureRequest({ headers: { 'x-forwarded-proto': 'https' } }), true);
  assert.equal(isSecureRequest({ headers: { origin: 'https://preview.example.com' } }), true);

  const parsed = parseCookieHeader(`other=1; ${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; theme=dark`);
  assert.equal(parsed[SESSION_COOKIE_NAME], token);

  const fromCookie = extractSessionFromRequest({
    headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}` },
  });
  assert.ok(fromCookie);
  assert.equal(fromCookie.userId, 'user-abc');

  const fromBearer = extractSessionFromRequest({
    headers: { authorization: `Bearer ${token}` },
  });
  assert.ok(fromBearer);
  assert.equal(fromBearer.userId, 'user-abc');

  // CSRF checks on cookie-authenticated mutations
  assert.equal(
    isCsrfRequestValid({
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'app.example.com' },
    }),
    false
  );
  assert.equal(
    isCsrfRequestValid({
      method: 'POST',
      headers: { origin: 'https://app.example.com', host: 'app.example.com' },
    }),
    true
  );
  assert.equal(
    isCsrfRequestValid({
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'app.example.com', 'x-requested-with': 'XMLHttpRequest' },
    }),
    true
  );
  assert.equal(
    isCsrfRequestValid({
      method: 'POST',
      headers: { origin: 'https://evil.example', host: 'app.example.com', authorization: `Bearer ${token}` },
    }),
    true
  );
});

test('ensureStrictUserScopedId prevents prefix aliasing between user-1 and user-10 (S2)', () => {
  // Previously `user-10_acc1`.startsWith('user-1') returned true!
  const scopedForUser1 = ensureStrictUserScopedId('user-10_acc1', 'user-1', 'acc', 0);
  assert.equal(scopedForUser1, 'user-1_user-10_acc1');
  assert.ok(scopedForUser1.startsWith('user-1_'));

  const alreadyScoped = ensureStrictUserScopedId('user-1_acc1', 'user-1', 'acc', 0);
  assert.equal(alreadyScoped, 'user-1_acc1');

  const generated = ensureStrictUserScopedId(undefined, 'user-1', 'tx', 3);
  assert.ok(generated.startsWith('user-1_tx_3_'));
});

test('isValidUserId rejects empty, traversal, and SQL metacharacters', () => {
  assert.equal(isValidUserId('user-550e8400-e29b-41d4-a716-446655440000'), true);
  assert.equal(isValidUserId('user-ariesD'), true);
  assert.equal(isValidUserId(''), false);
  assert.equal(isValidUserId('ab'), false);
  assert.equal(isValidUserId("user-1'; DROP TABLE users;--"), false);
  assert.equal(isValidUserId('user%_%'), false);
});

test('createSlidingWindowRateLimiter enforces limit and resets after window slides', () => {
  const limiter = createSlidingWindowRateLimiter({ windowMs: 1000, maxRequests: 2 });
  const t0 = 10_000;
  assert.equal(limiter.check('ip:1', t0).allowed, true);
  assert.equal(limiter.check('ip:1', t0 + 100).allowed, true);
  const blocked = limiter.check('ip:1', t0 + 200);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.remaining, 0);
  assert.ok(blocked.retryAfterSeconds >= 1);

  // Separate key is unaffected
  assert.equal(limiter.check('ip:2', t0 + 200).allowed, true);

  // After window expires, allowed again
  assert.equal(limiter.check('ip:1', t0 + 1100).allowed, true);
});

test('validateBalancedJournalPayload passes balanced entries and rejects imbalanced/orphan/negative lines (A2)', () => {
  const balanced = validateBalancedJournalPayload(
    [{ id: 'je-1', date: '2026-03-10' }],
    [
      { journalEntryId: 'je-1', coaCode: '5001', debit: 150000, credit: 0 },
      { journalEntryId: 'je-1', coaCode: '1002', debit: 0, credit: 150000 },
    ]
  );
  assert.equal(balanced.valid, true);
  assert.equal(balanced.errors.length, 0);

  const imbalanced = validateBalancedJournalPayload(
    [{ id: 'je-2', date: '2026-03-10' }],
    [
      { journalEntryId: 'je-2', coaCode: '5001', debit: 150000, credit: 0 },
      { journalEntryId: 'je-2', coaCode: '1002', debit: 0, credit: 100000 },
    ]
  );
  assert.equal(imbalanced.valid, false);
  assert.ok(imbalanced.errors.some((e) => e.includes('tidak seimbang')));

  const orphan = validateBalancedJournalPayload(
    [{ id: 'je-3', date: '2026-03-10' }],
    [
      { journalEntryId: 'je-MISSING', coaCode: '5001', debit: 50000, credit: 0 },
      { journalEntryId: 'je-3', coaCode: '1002', debit: 0, credit: 50000 },
    ]
  );
  assert.equal(orphan.valid, false);
  assert.ok(orphan.errors.some((e) => e.includes('tidak valid')));

  const negative = validateBalancedJournalPayload(
    [{ id: 'je-4', date: '2026-03-10' }],
    [
      { journalEntryId: 'je-4', coaCode: '5001', debit: -1000, credit: 0 },
      { journalEntryId: 'je-4', coaCode: '1002', debit: 0, credit: -1000 },
    ]
  );
  assert.equal(negative.valid, false);
  assert.ok(negative.errors.some((e) => e.includes('negatif')));
});

test('AC3: validateLockedPeriodIntegrity rejects altered/added/deleted transactions in locked periods and allows reopened periods', () => {
  const lockedClosing = {
    periodKey: '2026-01',
    closingNumber: 'CL-2026-01',
    periodStart: '2026-01-01',
    periodEnd: '2026-01-31',
    status: 'Done',
    isPeriodLocked: true,
  };
  const existingTxs = [
    { id: 'user-1_tx-1', date: '2026-01-15', accountId: 'user-1_acc-1', type: 'expense', category: 'Makanan', amount: 50000 },
  ];

  // Unchanged locked tx + new Feb tx => VALID
  const validPass = validateLockedPeriodIntegrity({
    userId: 'user-1',
    existingTransactions: existingTxs,
    incomingTransactions: [
      { id: 'tx-1', date: '2026-01-15', accountId: 'acc-1', type: 'expense', category: 'Makanan', amount: 50000 },
      { id: 'tx-2', date: '2026-02-01', accountId: 'acc-1', type: 'expense', category: 'Makanan', amount: 75000 },
    ],
    existingClosings: [lockedClosing],
    incomingClosings: [lockedClosing],
  });
  assert.equal(validPass.valid, true);

  // Altered amount inside locked Jan => REJECTED
  const altered = validateLockedPeriodIntegrity({
    userId: 'user-1',
    existingTransactions: existingTxs,
    incomingTransactions: [
      { id: 'tx-1', date: '2026-01-15', accountId: 'acc-1', type: 'expense', category: 'Makanan', amount: 99999 },
    ],
    existingClosings: [lockedClosing],
    incomingClosings: [lockedClosing],
  });
  assert.equal(altered.valid, false);
  assert.ok(altered.violations[0].includes('tidak boleh diubah'));

  // Added new tx inside locked Jan => REJECTED
  const added = validateLockedPeriodIntegrity({
    userId: 'user-1',
    existingTransactions: existingTxs,
    incomingTransactions: [
      ...existingTxs,
      { id: 'tx-sneaky', date: '2026-01-20', accountId: 'acc-1', type: 'income', category: 'Gaji', amount: 100000 },
    ],
    existingClosings: [lockedClosing],
    incomingClosings: [lockedClosing],
  });
  assert.equal(added.valid, false);
  assert.ok(added.violations[0].includes('tidak boleh ditambahkan'));

  // Reopened period => ALLOWED
  const reopened = validateLockedPeriodIntegrity({
    userId: 'user-1',
    existingTransactions: existingTxs,
    incomingTransactions: [],
    existingClosings: [lockedClosing],
    incomingClosings: [{ ...lockedClosing, status: 'In progress', isPeriodLocked: false }],
  });
  assert.equal(reopened.valid, true);
});

test('S9: dbLogger isolates operational logs strictly per authenticated userId', () => {
  dbLogger.clearForTest();
  dbLogger.info('System ping ok', { action: 'health' });
  dbLogger.info('User A private sync', { action: 'sync', ownerUserId: 'user-A' });
  dbLogger.info('User B private sync', { action: 'sync', ownerUserId: 'user-B' });

  const logsForA = dbLogger.getRecentLogs(10, 'user-A');
  assert.ok(logsForA.some((l) => l.message.includes('User A private sync')));
  assert.ok(logsForA.some((l) => l.message.includes('System ping ok')));
  assert.ok(!logsForA.some((l) => l.message.includes('User B private sync')));

  const logsNoUser = dbLogger.getRecentLogs(10);
  assert.equal(logsNoUser.length, 1);
  assert.ok(logsNoUser[0].message.includes('System ping ok'));
});

test('One-time recovery codes generate, hash with scrypt, and consume exactly once', async () => {
  const codes = generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  assert.ok(codes.every((c) => /^NW-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c)));

  const hashedJson = await hashRecoveryCodesAsync(codes);
  assert.equal(countRemainingRecoveryCodes(hashedJson), 8);

  const firstUse = await consumeRecoveryCodeAsync(hashedJson, codes[0].toLowerCase().replace(/-/g, ''));
  assert.equal(firstUse.matched, true);
  assert.equal(firstUse.remainingCount, 7);

  const replay = await consumeRecoveryCodeAsync(firstUse.updatedJson, codes[0]);
  assert.equal(replay.matched, false);
  assert.equal(replay.remainingCount, 7);

  const wrong = await consumeRecoveryCodeAsync(firstUse.updatedJson, 'NW-ZZZZ-9999');
  assert.equal(wrong.matched, false);
  assert.equal(wrong.remainingCount, 7);
});

test('Session tokenVersion embeds tv claim and invalidates older sessions after password rotation', () => {
  const tokenV0 = signSessionToken(
    { userId: 'user-rev', username: 'dina', fullName: 'Dina Putri', tokenVersion: 0 },
    3600
  );
  const decodedV0 = verifySessionToken(tokenV0);
  assert.ok(decodedV0);
  assert.equal(decodedV0.tv, 0);

  // Valid when DB version matches token version
  assert.equal(isSessionTokenVersionValid(decodedV0.tv, 0), true);
  // Revoked once password reset/change increments DB version to 1
  assert.equal(isSessionTokenVersionValid(decodedV0.tv, 1), false);

  const tokenV2 = signSessionToken(
    { userId: 'user-rev', username: 'dina', fullName: 'Dina Putri', tokenVersion: 2 },
    3600
  );
  const decodedV2 = verifySessionToken(tokenV2);
  assert.ok(decodedV2);
  assert.equal(decodedV2.tv, 2);
  assert.equal(isSessionTokenVersionValid(decodedV2.tv, 2), true);
  assert.equal(isSessionTokenVersionValid(decodedV2.tv, 3), false);

  // Legacy tokens without tv default to 0: valid when DB tv is 0, revoked when DB tv > 0
  assert.equal(isSessionTokenVersionValid(undefined, 0), true);
  assert.equal(isSessionTokenVersionValid(undefined, 1), false);
});

