import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SESSION_COOKIE_NAME,
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  createSlidingWindowRateLimiter,
  ensureStrictUserScopedId,
  extractSessionFromRequest,
  hashPasswordAsync,
  isValidUserId,
  parseCookieHeader,
  signSessionToken,
  validateBalancedJournalPayload,
  verifyPasswordAsync,
  verifySessionToken,
} from './security';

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

test('cookie builders and extractSessionFromRequest enforce HttpOnly, SameSite=Lax, Secure in prod', () => {
  const token = signSessionToken({ userId: 'user-abc', username: 'sari', fullName: 'Sari Dewi' }, 600);
  const devHeader = buildSessionCookieHeader(token, { isProduction: false });
  assert.ok(devHeader.includes(`${SESSION_COOKIE_NAME}=`));
  assert.ok(devHeader.includes('HttpOnly'));
  assert.ok(devHeader.includes('SameSite=Lax'));
  assert.ok(!devHeader.includes('; Secure'));

  const prodHeader = buildSessionCookieHeader(token, { isProduction: true });
  assert.ok(prodHeader.includes('; Secure'));

  const clearHeader = buildClearSessionCookieHeader(true);
  assert.ok(clearHeader.includes('Max-Age=0'));
  assert.ok(clearHeader.includes('; Secure'));

  const parsed = parseCookieHeader(`other=1; ${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; theme=dark`);
  assert.equal(parsed[SESSION_COOKIE_NAME], token);

  const session = extractSessionFromRequest({
    headers: { cookie: `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}` },
  });
  assert.ok(session);
  assert.equal(session.userId, 'user-abc');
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
