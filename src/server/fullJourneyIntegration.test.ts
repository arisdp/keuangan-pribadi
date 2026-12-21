import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  buildSessionCookieHeader,
  consumeRecoveryCodeAsync,
  ensureStrictUserScopedId,
  extractSessionFromRequest,
  generatePasswordResetToken,
  generateRecoveryCodes,
  hashPasswordAsync,
  hashPasswordResetToken,
  hashRecoveryCodesAsync,
  isCsrfRequestValid,
  isSessionTokenVersionValid,
  signSessionToken,
  validateBalancedJournalPayload,
  validateLockedPeriodIntegrity,
  verifyPasswordAsync,
  verifyPasswordResetToken,
} from './security';
import { createRequireWorkspacePermission } from './rbacMiddleware';
import { planSelectiveSyncDomains } from './syncDomainPlanner';
import {
  DEFAULT_INITIAL_SYNC_TX_LIMIT,
  MAX_SYNC_TX_LIMIT,
  MIN_SYNC_TX_LIMIT,
  parseWindowedSyncQuery,
  planWindowSafeRemovals,
  sliceTransactionsForWindowedSync,
} from './syncRoutes';
import { createSessionAuthMiddleware } from './sessionGuard';
import { createSharedRateLimiter } from './sharedRateLimiter';
import {
  asFiniteNumber,
  asRecordArray,
  requireJsonObjectBody,
} from './payloadValidators';
import {
  applyAccountBalanceChange,
  getTransactionAccountDelta,
} from '../utils/accountingEngine';
import type { Account, MonthlyClosingStatement, Transaction, WorkspaceRole } from '../types';

interface InMemoryTenantState {
  syncRevision: number;
  accounts: Account[];
  transactions: Transaction[];
  monthlyClosings: MonthlyClosingStatement[];
}

async function startJourneyTestServer(rolesByUserId: Record<string, WorkspaceRole>) {
  const app = express();
  app.use(express.json());

  const store = new Map<string, InMemoryTenantState>();
  const getTenantState = (userId: string): InMemoryTenantState => {
    let existing = store.get(userId);
    if (!existing) {
      existing = {
        syncRevision: 1,
        accounts: [
          {
            id: `${userId}_acc-bca`,
            name: 'Bank BCA',
            type: 'bank',
            startingBalance: 5_000_000,
            currentBalance: 5_000_000,
            coaCode: '1200',
          },
        ],
        transactions: [],
        monthlyClosings: [],
      };
      store.set(userId, existing);
    }
    return existing;
  };

  // Real session + CSRF middleware mirroring server.ts / api.ts
  app.use('/api/test', (req, res, next) => {
    const session = extractSessionFromRequest(req);
    if (!session) {
      return res.status(401).json({ error: 'Unauthorized', code: 'AUTH_SESSION_REQUIRED' });
    }
    if (!isCsrfRequestValid(req)) {
      return res.status(403).json({ error: 'CSRF validation failed', code: 'CSRF_REJECTED' });
    }
    (req as express.Request & { userId?: string }).userId = session.userId;
    return next();
  });

  const roleResolver = async (userId: string): Promise<WorkspaceRole> =>
    rolesByUserId[userId] ?? 'owner';

  const requireWriteTx = createRequireWorkspacePermission('write_transaction', roleResolver);
  const requireDeleteAccount = createRequireWorkspacePermission('delete_account', roleResolver);

  app.post('/api/test/sync', requireWriteTx, (req, res) => {
    const userId = (req as express.Request & { userId?: string }).userId!;
    const state = getTenantState(userId);
    const body = req.body as {
      expectedRevision?: number;
      dirtyDomains?: string[];
      transactions?: Transaction[];
      journalEntries?: Array<{ id: string }>;
      journalLines?: Array<{ journalEntryId: string; coaCode: string; debit: number; credit: number }>;
      monthlyClosings?: MonthlyClosingStatement[];
    };

    // 1. Optimistic concurrency check (409)
    if (
      typeof body.expectedRevision === 'number' &&
      body.expectedRevision !== state.syncRevision
    ) {
      return res.status(409).json({
        error: 'Revision conflict',
        code: 'SYNC_REVISION_CONFLICT',
        currentRevision: state.syncRevision,
      });
    }

    // 2. Balanced double-entry GL check (422)
    if (Array.isArray(body.journalEntries) && Array.isArray(body.journalLines)) {
      const glCheck = validateBalancedJournalPayload(body.journalEntries, body.journalLines);
      if (!glCheck.valid) {
        return res.status(422).json({
          error: glCheck.errors[0] || 'Unbalanced journal',
          code: 'JOURNAL_VALIDATION_FAILED',
          details: glCheck.errors,
        });
      }
    }

    // 3. Locked period immutability guard (422)
    if (Array.isArray(body.transactions)) {
      const lockCheck = validateLockedPeriodIntegrity({
        userId,
        existingTransactions: state.transactions,
        incomingTransactions: body.transactions,
        existingClosings: state.monthlyClosings,
        incomingClosings: body.monthlyClosings,
      });
      if (!lockCheck.valid) {
        return res.status(422).json({
          error: lockCheck.violations[0] || 'Period locked',
          code: 'PERIOD_LOCK_VIOLATION',
          violations: lockCheck.violations,
        });
      }
    }

    // 4. Selective domain planning + account delta update
    const plan = planSelectiveSyncDomains({
      dirtyDomains: body.dirtyDomains,
      isFirstRevision: false,
    });

    if (plan.groups.has('transactions') && Array.isArray(body.transactions)) {
      const prevIds = new Set(state.transactions.map((t) => t.id));
      for (const tx of body.transactions) {
        if (!prevIds.has(tx.id)) {
          const scopedAccId = ensureStrictUserScopedId(tx.accountId, userId);
          state.accounts = state.accounts.map((acc) => {
            if (acc.id !== scopedAccId) return acc;
            const delta = getTransactionAccountDelta(tx);
            return applyAccountBalanceChange(acc, delta);
          });
        }
      }
      state.transactions = body.transactions.map((tx) => ({
        ...tx,
        id: ensureStrictUserScopedId(tx.id, userId),
        accountId: ensureStrictUserScopedId(tx.accountId, userId),
      }));
    }

    if (plan.groups.has('monthlyClosings') && Array.isArray(body.monthlyClosings)) {
      state.monthlyClosings = body.monthlyClosings;
    }

    state.syncRevision += 1;

    return res.status(200).json({
      success: true,
      syncRevision: state.syncRevision,
      appliedDomains: plan.appliedDomains,
      isSelective: plan.isSelective,
      accounts: state.accounts,
      syncMeta: {
        totalTransactionCount: state.transactions.length,
        loadedTransactionCount: state.transactions.length,
        truncated: false,
      },
    });
  });

  app.delete('/api/test/me', requireDeleteAccount, (_req, res) => {
    return res.status(200).json({ deleted: true });
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  return {
    baseUrl,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

test('Full-stack HTTP journey: Auth, CSRF, RBAC, Balance Delta, 409 Conflict, 422 GL & Period Lock', async () => {
  // 1. Password hashing & recovery code lifecycle
  const hash = await hashPasswordAsync('RahasiaAman#2026');
  const verified = await verifyPasswordAsync('RahasiaAman#2026', hash);
  assert.equal(verified.valid, true);
  assert.equal(verified.needsRehash, false);

  const wrong = await verifyPasswordAsync('SalahPassword', hash);
  assert.equal(wrong.valid, false);

  const recoveryCodes = generateRecoveryCodes(6);
  assert.equal(recoveryCodes.length, 6);
  const hashedCodesJson = await hashRecoveryCodesAsync(recoveryCodes);
  const firstUse = await consumeRecoveryCodeAsync(hashedCodesJson, recoveryCodes[0]);
  assert.equal(firstUse.matched, true);
  assert.equal(firstUse.remainingCount, 5);
  const replayUse = await consumeRecoveryCodeAsync(firstUse.updatedJson, recoveryCodes[0]);
  assert.equal(replayUse.matched, false);

  // Token version revocation check
  assert.equal(isSessionTokenVersionValid(2, 2), true);
  assert.equal(isSessionTokenVersionValid(1, 2), false);

  // Strict multi-tenant ID scoping (no prefix aliasing user-1 vs user-10)
  assert.equal(ensureStrictUserScopedId('acc-1', 'user-1'), 'user-1_acc-1');
  assert.equal(ensureStrictUserScopedId('user-10_acc-1', 'user-1'), 'user-1_user-10_acc-1');

  const srv = await startJourneyTestServer({
    'user-owner': 'owner',
    'user-finance': 'finance',
    'user-auditor': 'auditor',
  });

  try {
    const ownerToken = signSessionToken({
      userId: 'user-owner',
      username: 'owner',
      fullName: 'Pemilik Akun',
      email: 'owner@example.com',
    });
    const financeToken = signSessionToken({
      userId: 'user-finance',
      username: 'finance',
      fullName: 'Staf Keuangan',
      email: 'finance@example.com',
    });
    const auditorToken = signSessionToken({
      userId: 'user-auditor',
      username: 'auditor',
      fullName: 'Auditor Eksternal',
      email: 'auditor@example.com',
    });

    const toCookiePair = (token: string) => buildSessionCookieHeader(token).split(';')[0];

    // 2. Unauthenticated / tampered cookie rejected with 401
    const unauthRes = await fetch(`${srv.baseUrl}/api/test/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: 'nw_session=tampered.payload',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({}),
    });
    assert.equal(unauthRes.status, 401);

    // 3. Cross-origin CSRF attempt rejected with 403
    const csrfRes = await fetch(`${srv.baseUrl}/api/test/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: toCookiePair(ownerToken),
        Origin: 'https://evil-attacker.example',
      },
      body: JSON.stringify({ expectedRevision: 1 }),
    });
    assert.equal(csrfRes.status, 403);
    const csrfJson = (await csrfRes.json()) as { code: string };
    assert.equal(csrfJson.code, 'CSRF_REJECTED');

    // 4. RBAC: auditor cannot write transactions (403), finance cannot delete account (403)
    const auditorWriteRes = await fetch(`${srv.baseUrl}/api/test/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: toCookiePair(auditorToken),
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ expectedRevision: 1 }),
    });
    assert.equal(auditorWriteRes.status, 403);
    const auditorJson = (await auditorWriteRes.json()) as { code: string };
    assert.equal(auditorJson.code, 'FORBIDDEN_ROLE');

    const financeDeleteRes = await fetch(`${srv.baseUrl}/api/test/me`, {
      method: 'DELETE',
      headers: {
        Cookie: toCookiePair(financeToken),
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    assert.equal(financeDeleteRes.status, 403);

    // 5. Valid quick-add expense journey + balanced GL + balance delta + selective domains
    const tx1: Transaction = {
      id: 'tx-kopi-01',
      date: '2026-12-10',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Makanan',
      description: 'Kopi Susu Pagi',
      amount: 45_000,
    };

    const addTxRes = await fetch(`${srv.baseUrl}/api/test/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: toCookiePair(ownerToken),
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        expectedRevision: 1,
        dirtyDomains: ['transactions'],
        transactions: [tx1],
        journalEntries: [{ id: 'je-1' }],
        journalLines: [
          { journalEntryId: 'je-1', coaCode: '5100', debit: 45_000, credit: 0 },
          { journalEntryId: 'je-1', coaCode: '1200', debit: 0, credit: 45_000 },
        ],
      }),
    });
    assert.equal(addTxRes.status, 200);
    const addTxJson = (await addTxRes.json()) as {
      syncRevision: number;
      isSelective: boolean;
      appliedDomains: string[];
      accounts: Account[];
      syncMeta: { totalTransactionCount: number; truncated: boolean };
    };
    assert.equal(addTxJson.syncRevision, 2);
    assert.equal(addTxJson.isSelective, true);
    assert.deepEqual(addTxJson.appliedDomains, ['accounts', 'transactions', 'journal']);
    assert.equal(addTxJson.accounts[0].currentBalance, 4_955_000);
    assert.equal(addTxJson.syncMeta.totalTransactionCount, 1);
    assert.equal(addTxJson.syncMeta.truncated, false);

    // 6. Optimistic concurrency conflict (409) when stale client sends expectedRevision: 1
    const staleRes = await fetch(`${srv.baseUrl}/api/test/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: toCookiePair(ownerToken),
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        expectedRevision: 1,
        dirtyDomains: ['transactions'],
        transactions: [tx1],
      }),
    });
    assert.equal(staleRes.status, 409);
    const staleJson = (await staleRes.json()) as { code: string; currentRevision: number };
    assert.equal(staleJson.code, 'SYNC_REVISION_CONFLICT');
    assert.equal(staleJson.currentRevision, 2);

    // 7. Unbalanced GL journal rejected with 422
    const unbalancedRes = await fetch(`${srv.baseUrl}/api/test/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: toCookiePair(ownerToken),
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        expectedRevision: 2,
        dirtyDomains: ['journalEntries'],
        journalEntries: [{ id: 'je-bad' }],
        journalLines: [
          { journalEntryId: 'je-bad', coaCode: '5100', debit: 100_000, credit: 0 },
          { journalEntryId: 'je-bad', coaCode: '1200', debit: 0, credit: 90_000 },
        ],
      }),
    });
    assert.equal(unbalancedRes.status, 422);
    const unbalancedJson = (await unbalancedRes.json()) as { code: string };
    assert.equal(unbalancedJson.code, 'JOURNAL_VALIDATION_FAILED');

    // 8. Lock period 2026-12, then verify tampering with a transaction in 2026-12 returns 422
    const lockedClosing: MonthlyClosingStatement = {
      id: 'cl-2026-12',
      closingNumber: 'CL-2026-12',
      periodKey: '2026-12',
      periodStart: '2026-12-01',
      periodEnd: '2026-12-31',
      cashReconciled: 'Yes',
      bankReconciled: 'Yes',
      partyLedgersReconciled: 'Yes',
      inventoryReconciled: 'Yes',
      tdsReconciled: 'Yes',
      otherStatutoryLiabilitiesReconciled: 'Yes',
      receivablesReviewed: 'Yes',
      payablesReviewed: 'Yes',
      accrualsPrepaymentsReviewed: 'Yes',
      vatTaxAccountReviewed: 'Yes',
      trialBalancePrepared: 'Yes',
      financialStatementsPrepared: 'Yes',
      entriesCompleted: 'Complete',
      revenue: 0,
      grossProfit: 0,
      netProfitLoss: -45_000,
      depreciationRecorded: 0,
      receivablesOutstanding: 0,
      payablesOutstanding: 0,
      workingCapital: 4_955_000,
      cashFlowPosition: -45_000,
      financialPosition: 'Stable',
      openAdjustments: 0,
      preparedBy: 'Pemilik Akun',
      reviewedBy: 'Pemilik Akun',
      status: 'Done',
      isPeriodLocked: true,
      notes: 'Tutup buku Desember 2026',
    };

    const lockRes = await fetch(`${srv.baseUrl}/api/test/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: toCookiePair(ownerToken),
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        expectedRevision: 2,
        dirtyDomains: ['monthlyClosings'],
        monthlyClosings: [lockedClosing],
      }),
    });
    assert.equal(lockRes.status, 200);

    // Attempt to tamper amount of tx1 inside locked period 2026-12
    const tamperRes = await fetch(`${srv.baseUrl}/api/test/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: toCookiePair(ownerToken),
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        expectedRevision: 3,
        dirtyDomains: ['transactions'],
        transactions: [{ ...tx1, amount: 999_999 }],
        monthlyClosings: [lockedClosing],
      }),
    });
    assert.equal(tamperRes.status, 422);
    const tamperJson = (await tamperRes.json()) as { code: string; violations: string[] };
    assert.equal(tamperJson.code, 'PERIOD_LOCK_VIOLATION');
    assert.ok(tamperJson.violations.length >= 1);

    // 9. Owner CAN delete account (RBAC passes)
    const ownerDeleteRes = await fetch(`${srv.baseUrl}/api/test/me`, {
      method: 'DELETE',
      headers: {
        Cookie: toCookiePair(ownerToken),
        'X-Requested-With': 'XMLHttpRequest',
      },
    });
    assert.equal(ownerDeleteRes.status, 200);
  } finally {
    await srv.close();
  }
});

test('Transactional email password reset tokens enforce SHA-256 hash match, TTL expiry, and reject tampering', () => {
  const issued = generatePasswordResetToken(30);
  assert.ok(issued.rawToken.length >= 40);
  assert.equal(issued.tokenHash, hashPasswordResetToken(issued.rawToken));
  assert.notEqual(issued.tokenHash, issued.rawToken);

  // Valid token within TTL passes
  const validCheck = verifyPasswordResetToken({
    rawToken: issued.rawToken,
    storedHash: issued.tokenHash,
    expiresAt: issued.expiresAt,
    now: new Date(issued.expiresAt.getTime() - 60_000),
  });
  assert.equal(validCheck.valid, true);

  // Tampered token fails with mismatch
  const tamperedCheck = verifyPasswordResetToken({
    rawToken: `${issued.rawToken.slice(0, -2)}ZZ`,
    storedHash: issued.tokenHash,
    expiresAt: issued.expiresAt,
    now: new Date(issued.expiresAt.getTime() - 60_000),
  });
  assert.equal(tamperedCheck.valid, false);
  assert.equal(tamperedCheck.reason, 'mismatch');

  // Expired token fails with expired
  const expiredCheck = verifyPasswordResetToken({
    rawToken: issued.rawToken,
    storedHash: issued.tokenHash,
    expiresAt: issued.expiresAt,
    now: new Date(issued.expiresAt.getTime() + 1_000),
  });
  assert.equal(expiredCheck.valid, false);
  assert.equal(expiredCheck.reason, 'expired');

  // Empty/missing stored hash or input fails cleanly
  const missingCheck = verifyPasswordResetToken({
    rawToken: '',
    storedHash: issued.tokenHash,
    expiresAt: issued.expiresAt,
  });
  assert.equal(missingCheck.valid, false);
  assert.equal(missingCheck.reason, 'missing');
});

test('Windowed hydration slices large transaction histories and preserves archived rows on partial writes', () => {
  // Build 150 transactions spanning 2024-01-01 .. 2026-12-31
  const rows = Array.from({ length: 150 }, (_, idx) => {
    const year = idx < 50 ? 2024 : idx < 100 ? 2025 : 2026;
    const month = String((idx % 12) + 1).padStart(2, '0');
    const day = String((idx % 28) + 1).padStart(2, '0');
    return {
      id: `tx-${String(idx + 1).padStart(3, '0')}`,
      date: `${year}-${month}-${day}`,
    };
  });

  // 1. Default limit (2500) returns all 150 without truncation
  assert.equal(DEFAULT_INITIAL_SYNC_TX_LIMIT, 2500);
  const fullDefault = sliceTransactionsForWindowedSync(rows);
  assert.equal(fullDefault.truncated, false);
  assert.equal(fullDefault.loadedTransactionCount, 150);
  assert.equal(fullDefault.windowSinceDate, null);

  // 2. Bounded window limit=100 truncates and exposes exact oldest loaded windowSinceDate
  const bounded = sliceTransactionsForWindowedSync(rows, { limit: 100 });
  assert.equal(bounded.truncated, true);
  assert.equal(bounded.hasOlderHistory, true);
  assert.equal(bounded.totalTransactionCount, 150);
  assert.equal(bounded.loadedTransactionCount, 100);
  assert.ok(bounded.windowSinceDate && bounded.windowSinceDate.startsWith('2025-'));
  // Sorted descending by date
  assert.ok(bounded.items[0].date >= bounded.items[bounded.items.length - 1].date);

  // 3. Explicit includeAll=true returns every row un-truncated
  const expanded = sliceTransactionsForWindowedSync(rows, { limit: 100, includeAll: true });
  assert.equal(expanded.truncated, false);
  assert.equal(expanded.loadedTransactionCount, 150);
  assert.equal(expanded.windowSinceDate, null);

  // 4. Delete-safe partial writes: client deletes 1 recent row inside window, does NOT have 50 older 2024 rows loaded
  const removedTxId = bounded.items[0].id;
  const incomingIdsFromTruncatedClient = bounded.items
    .filter((row) => row.id !== removedTxId)
    .map((row) => row.id);

  const safeToDeleteIds = planWindowSafeRemovals(
    rows,
    incomingIdsFromTruncatedClient,
    bounded.windowSinceDate
  );

  // The intentionally deleted recent row IS removed
  assert.ok(safeToDeleteIds.includes(removedTxId));
  // Every archived 2024 row (strictly older than windowSinceDate) is strictly preserved!
  const archived2024Ids = rows.filter((r) => r.date < bounded.windowSinceDate!).map((r) => r.id);
  assert.equal(archived2024Ids.length, 50);
  for (const oldId of archived2024Ids) {
    assert.equal(
      safeToDeleteIds.includes(oldId),
      false,
      `Archived transaction ${oldId} outside loaded window must never be deleted`
    );
  }
});

test('AI Session Guard: enforces DB tokenVersion revocation and clears cookie on /api/ai/*', async () => {
  const app = express();
  app.use(express.json());

  const userTokenVersions: Record<string, number> = {
    'user-ai-1': 2,
  };

  app.use(
    '/api',
    createSessionAuthMiddleware({
      authRequiredMessage: 'Sesi login diperlukan untuk menggunakan layanan analisis AI.',
      skipPath: (req) => req.path === '/health',
      rejectMissingUser: true,
      lookupTokenVersion: async (userId) => {
        if (Object.prototype.hasOwnProperty.call(userTokenVersions, userId)) {
          return { found: true, tokenVersion: userTokenVersions[userId] };
        }
        return { found: false, tokenVersion: 0 };
      },
    })
  );

  app.post('/api/ai/insight', (req, res) => {
    const body = requireJsonObjectBody(req, res, 'Payload AI harus berupa objek JSON.');
    if (!body) return;
    res.json({ ok: true, promptLen: String(body.prompt || '').length });
  });

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const revokedToken = signSessionToken({
      userId: 'user-ai-1',
      username: 'aiuser',
      fullName: 'AI User',
      email: 'ai@example.com',
      tokenVersion: 1, // stale version after password change
    });
    const validToken = signSessionToken({
      userId: 'user-ai-1',
      username: 'aiuser',
      fullName: 'AI User',
      email: 'ai@example.com',
      tokenVersion: 2,
    });
    const ghostToken = signSessionToken({
      userId: 'user-deleted-99',
      username: 'ghost',
      fullName: 'Deleted User',
      email: 'ghost@example.com',
      tokenVersion: 0,
    });

    // 1. Revoked token must be rejected with 401 SESSION_REVOKED and Set-Cookie clear header
    const revokedRes = await fetch(`${baseUrl}/api/ai/insight`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${revokedToken}`,
      },
      body: JSON.stringify({ prompt: 'Analisis arus kas' }),
    });
    assert.equal(revokedRes.status, 401);
    const revokedBody = (await revokedRes.json()) as { code?: string };
    assert.equal(revokedBody.code, 'SESSION_REVOKED');
    assert.ok(
      (revokedRes.headers.get('set-cookie') || '').includes('Max-Age=0'),
      'Revoked session response must clear auth cookie'
    );

    // 2. Deleted/missing user must be rejected with 401
    const ghostRes = await fetch(`${baseUrl}/api/ai/insight`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${ghostToken}`,
      },
      body: JSON.stringify({ prompt: 'Analisis' }),
    });
    assert.equal(ghostRes.status, 401);

    // 3. Valid token + malformed JSON array body must be rejected with 400 by requireJsonObjectBody
    const badBodyRes = await fetch(`${baseUrl}/api/ai/insight`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${validToken}`,
      },
      body: JSON.stringify(['not', 'an', 'object']),
    });
    assert.equal(badBodyRes.status, 400);

    // 4. Valid token + valid JSON object succeeds with 200
    const okRes = await fetch(`${baseUrl}/api/ai/insight`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        Authorization: `Bearer ${validToken}`,
      },
      body: JSON.stringify({ prompt: 'Analisis arus kas' }),
    });
    assert.equal(okRes.status, 200);
    const okBody = (await okRes.json()) as { ok?: boolean; promptLen?: number };
    assert.equal(okBody.ok, true);
    assert.equal(okBody.promptLen, 17);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
});

test('SQL Windowed Sync Query Parser: clamps limits, validates ISO dates, and respects includeAll', () => {
  const defaults = parseWindowedSyncQuery(undefined);
  assert.equal(defaults.includeAll, false);
  assert.equal(defaults.sinceDate, null);
  assert.equal(defaults.limit, DEFAULT_INITIAL_SYNC_TX_LIMIT);

  const clampedLow = parseWindowedSyncQuery({ limit: '5', sinceDate: 'not-a-date' });
  assert.equal(clampedLow.limit, MIN_SYNC_TX_LIMIT);
  assert.equal(clampedLow.sinceDate, null);

  const clampedHigh = parseWindowedSyncQuery({ limit: '999999', sinceDate: '2025-01-15' });
  assert.equal(clampedHigh.limit, MAX_SYNC_TX_LIMIT);
  assert.equal(clampedHigh.sinceDate, '2025-01-15');

  const fullHistory = parseWindowedSyncQuery({ includeAll: '1', limit: '250' });
  assert.equal(fullHistory.includeAll, true);
  assert.equal(fullHistory.limit, 250);
});

test('Shared PostgreSQL Rate Limiter: enforces shared SQL buckets and falls back safely to memory on DB error', async () => {
  const buckets = new Map<string, { windowStartMs: number; requestCount: number }>();
  let nowMs = 1_700_000_000_000;

  const sharedLimiter = createSharedRateLimiter({
    windowMs: 60_000,
    maxRequests: 2,
    isDbReady: () => true,
    nowFn: () => nowMs,
    queryFn: async (sqlText, params) => {
      if (sqlText.includes('DELETE FROM rate_limit_buckets')) {
        return { rows: [] };
      }
      const key = String(params[0]);
      const ts = Number(params[1]);
      const windowMs = Number(params[2]);
      const existing = buckets.get(key);
      if (!existing || ts - existing.windowStartMs >= windowMs) {
        const next = { windowStartMs: ts, requestCount: 1 };
        buckets.set(key, next);
        return { rows: [{ request_count: next.requestCount, window_start_ms: next.windowStartMs }] };
      }
      existing.requestCount += 1;
      return {
        rows: [{ request_count: existing.requestCount, window_start_ms: existing.windowStartMs }],
      };
    },
  });

  const r1 = await sharedLimiter.check('login:10.0.0.1');
  assert.equal(r1.allowed, true);
  assert.equal(r1.backend, 'postgres');
  assert.equal(r1.remaining, 1);

  const r2 = await sharedLimiter.check('login:10.0.0.1');
  assert.equal(r2.allowed, true);
  assert.equal(r2.remaining, 0);

  const r3 = await sharedLimiter.check('login:10.0.0.1');
  assert.equal(r3.allowed, false);
  assert.equal(r3.backend, 'postgres');
  assert.ok(r3.retryAfterSeconds > 0);

  // Advance past windowMs -> bucket resets cleanly
  nowMs += 61_000;
  const r4 = await sharedLimiter.check('login:10.0.0.1');
  assert.equal(r4.allowed, true);
  assert.equal(r4.backend, 'postgres');

  // Verify seamless in-memory fallback when PostgreSQL query throws
  const fallbackLimiter = createSharedRateLimiter({
    windowMs: 60_000,
    maxRequests: 1,
    isDbReady: () => true,
    nowFn: () => nowMs,
    queryFn: async () => {
      throw new Error('ECONNREFUSED simulated');
    },
  });
  const f1 = await fallbackLimiter.check('ai:user-1:127.0.0.1');
  assert.equal(f1.allowed, true);
  assert.equal(f1.backend, 'memory');

  const f2 = await fallbackLimiter.check('ai:user-1:127.0.0.1');
  assert.equal(f2.allowed, false);
  assert.equal(f2.backend, 'memory');
  assert.ok(f2.retryAfterSeconds > 0);
});

test('Payload Validators: safely normalize record arrays and finite numeric values', () => {
  const records = asRecordArray([{ a: 1 }, null, 'bad', [1, 2], { b: 'ok' }]);
  assert.equal(records.length, 2);
  assert.equal(records[0].a, 1);
  assert.equal(records[1].b, 'ok');

  assert.equal(asFiniteNumber('125000.5', 0), 125000.5);
  assert.equal(asFiniteNumber(Infinity, 42), 42);
  assert.equal(asFiniteNumber('not-a-number', -1), -1);
});


