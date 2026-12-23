import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import express from 'express';
import {
  createHttpCompressionMiddleware,
  getProductionCspHeader,
} from './httpCompression';
import { createRequestIdMiddleware } from './requestContext';
import {
  createSessionAuthMiddleware,
  type AuthenticatedExpressRequest,
} from './sessionGuard';
import {
  createRequireWorkspacePermission,
  type WorkspaceAuthenticatedRequest,
} from './rbacMiddleware';
import {
  createBodyValidationMiddleware,
  createQueryValidationMiddleware,
  createTransactionBodySchema,
  loginBodySchema,
  patchTransactionBodySchema,
  syncPostBodySchema,
  transactionQuerySchema,
} from './requestSchemas';
import { signSessionToken } from './security';
import {
  clearInMemorySessionToken,
  getInMemorySessionToken,
  getLastApiRequestId,
  setApiOriginOverride,
  setInMemorySessionToken,
} from '../api/httpCore';
import {
  fetchCurrentSessionUser,
  loginUserPostgres,
  logoutUserPostgres,
  revokeAllSessionsPostgres,
} from '../api/authApi';
import {
  fetchSyncRevisionPostgres,
  syncFromPostgres,
  syncToPostgres,
} from '../api/syncApi';
import {
  createTransactionPostgres,
  deleteTransactionPostgres,
  fetchPaginatedTransactionsPostgres,
  updateTransactionPostgres,
} from '../api/transactionsApi';
import type { Transaction, WorkspaceRole } from '../types';

interface SimulatedUser {
  id: string;
  username: string;
  password: string;
  fullName: string;
  email: string;
  role: WorkspaceRole;
  tokenVersion: number;
}

interface ContractTestServer {
  baseUrl: string;
  usersById: Map<string, SimulatedUser>;
  getRevision: (userId: string) => number;
  close: () => Promise<void>;
}

async function startContractTestServer(): Promise<ContractTestServer> {
  const usersById = new Map<string, SimulatedUser>([
    [
      'user-owner-1',
      {
        id: 'user-owner-1',
        username: 'owner_test',
        password: 'password123',
        fullName: 'Owner Test',
        email: 'owner@example.com',
        role: 'owner',
        tokenVersion: 1,
      },
    ],
    [
      'user-auditor-1',
      {
        id: 'user-auditor-1',
        username: 'auditor_test',
        password: 'password123',
        fullName: 'Auditor Test',
        email: 'auditor@example.com',
        role: 'auditor',
        tokenVersion: 1,
      },
    ],
  ]);

  const revisionByUser = new Map<string, number>([
    ['user-owner-1', 1],
    ['user-auditor-1', 1],
  ]);
  const updatedAtByUser = new Map<string, string>([
    ['user-owner-1', '2026-04-01T00:00:00.000Z'],
    ['user-auditor-1', '2026-04-01T00:00:00.000Z'],
  ]);
  const transactionsByUser = new Map<string, Transaction[]>([
    ['user-owner-1', []],
    ['user-auditor-1', []],
  ]);

  const app = express();
  app.disable('x-powered-by');
  app.use(createRequestIdMiddleware());

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', getProductionCspHeader());
    next();
  });

  app.use(createHttpCompressionMiddleware({ thresholdBytes: 128 }));
  app.use(express.json({ limit: '5mb' }));

  const lookupTokenVersion = async (userId: string) => {
    const user = usersById.get(userId);
    if (!user) return { found: false, tokenVersion: 0 };
    return { found: true, tokenVersion: user.tokenVersion };
  };

  const roleResolver = async (userId: string): Promise<WorkspaceRole> => {
    return usersById.get(userId)?.role ?? 'owner';
  };

  const sessionAuth = createSessionAuthMiddleware({
    authRequiredMessage: 'Sesi login Anda diperlukan untuk mengakses data.',
    lookupTokenVersion,
    rejectMissingUser: true,
    skipPath: (req) =>
      req.path === '/auth/login' || req.path === '/auth/logout' || req.path === '/health',
  });

  const router = express.Router();
  router.use(sessionAuth);

  router.get('/health', (_req, res) => {
    res.json({
      ok: true,
      summary: 'Nusantara Wealth Contract Test Payload '.repeat(12),
    });
  });

  router.post(
    '/auth/login',
    createBodyValidationMiddleware(loginBodySchema),
    (req, res) => {
      const { identifier, username, password } = req.body as {
        identifier?: string;
        username?: string;
        password?: string;
      };
      const lookup = (identifier || username || '').toLowerCase();
      const user = Array.from(usersById.values()).find(
        (u) => u.username.toLowerCase() === lookup || u.email.toLowerCase() === lookup
      );
      if (!user || user.password !== password) {
        return res.status(401).json({ error: 'Username atau password salah.', code: 'INVALID_CREDENTIALS' });
      }
      const sessionToken = signSessionToken({
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        tokenVersion: user.tokenVersion,
      });
      return res.json({
        success: true,
        sessionToken,
        user: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
        },
      });
    }
  );

  router.post('/auth/logout', (_req, res) => {
    res.json({ success: true });
  });

  router.post('/auth/revoke-all-sessions', (req: AuthenticatedExpressRequest, res) => {
    const user = req.userId ? usersById.get(req.userId) : null;
    if (!user) {
      return res.status(401).json({ error: 'Sesi tidak ditemukan.', code: 'AUTH_SESSION_REQUIRED' });
    }
    const keepCurrentSession =
      (req.body as { keepCurrentSession?: unknown } | undefined)?.keepCurrentSession !== false;
    user.tokenVersion += 1;
    const freshToken = keepCurrentSession
      ? signSessionToken({
          userId: user.id,
          username: user.username,
          fullName: user.fullName,
          email: user.email,
          tokenVersion: user.tokenVersion,
        })
      : undefined;
    return res.json({
      success: true,
      tokenVersion: user.tokenVersion,
      keptCurrentSession: keepCurrentSession,
      ...(freshToken ? { sessionToken: freshToken } : {}),
    });
  });

  router.get('/auth/me', (req: AuthenticatedExpressRequest, res) => {
    const user = req.userId ? usersById.get(req.userId) : null;
    if (!user) {
      return res.status(401).json({ error: 'Sesi tidak ditemukan.', code: 'AUTH_SESSION_REQUIRED' });
    }
    return res.json({
      authenticated: true,
      user: {
        id: user.id,
        username: user.username,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
      },
    });
  });

  router.get('/sync-revision', (req: AuthenticatedExpressRequest, res) => {
    const userId = req.userId!;
    return res.json({
      syncRevision: revisionByUser.get(userId) ?? 1,
      updatedAt: updatedAtByUser.get(userId) ?? null,
    });
  });

  router.get('/sync', (req: AuthenticatedExpressRequest, res) => {
    const userId = req.userId!;
    const txs = transactionsByUser.get(userId) ?? [];
    return res.json({
      transactions: txs,
      accounts: [],
      budgets: [],
      syncRevision: revisionByUser.get(userId) ?? 1,
      syncMeta: {
        totalTransactionCount: txs.length,
        loadedTransactionCount: txs.length,
        truncated: false,
      },
    });
  });

  router.post(
    '/sync',
    createRequireWorkspacePermission('write_transaction', roleResolver),
    createBodyValidationMiddleware(syncPostBodySchema),
    (req: WorkspaceAuthenticatedRequest, res) => {
      const userId = req.userId!;
      const body = req.body as {
        expectedRevision?: number;
        forceOverwrite?: boolean;
        transactions?: Transaction[];
      };
      const currentRev = revisionByUser.get(userId) ?? 1;
      if (
        !body.forceOverwrite &&
        typeof body.expectedRevision === 'number' &&
        body.expectedRevision !== currentRev
      ) {
        return res.status(409).json({
          error: 'Konflik revisi sinkronisasi terdeteksi.',
          code: 'SYNC_REVISION_CONFLICT',
          currentRevision: currentRev,
        });
      }
      if (Array.isArray(body.transactions)) {
        transactionsByUser.set(userId, body.transactions);
      }
      const nextRev = currentRev + 1;
      revisionByUser.set(userId, nextRev);
      updatedAtByUser.set(userId, new Date().toISOString());
      return res.json({
        success: true,
        syncRevision: nextRev,
        selective: false,
      });
    }
  );

  router.get(
    '/transactions',
    createQueryValidationMiddleware(transactionQuerySchema),
    (req: AuthenticatedExpressRequest, res) => {
      const userId = req.userId!;
      const q = req.query as unknown as {
        page?: number;
        limit?: number;
        type?: string;
        category?: string;
      };
      const page = q.page ?? 1;
      const limit = q.limit ?? 50;
      const all = transactionsByUser.get(userId) ?? [];
      const filtered = all.filter((tx) => {
        if (q.type && tx.type !== q.type) return false;
        if (q.category && tx.category !== q.category) return false;
        return true;
      });
      const start = (page - 1) * limit;
      return res.json({
        items: filtered.slice(start, start + limit),
        pagination: {
          page,
          limit,
          total: filtered.length,
          totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
          hasNext: start + limit < filtered.length,
          hasPrev: page > 1,
        },
      });
    }
  );

  router.post(
    '/transactions',
    createRequireWorkspacePermission('write_transaction', roleResolver),
    createBodyValidationMiddleware(createTransactionBodySchema),
    (req: WorkspaceAuthenticatedRequest, res) => {
      const userId = req.userId!;
      const body = req.body as Transaction & { expectedRevision?: number | null };
      const currentRev = revisionByUser.get(userId) ?? 1;
      if (typeof body.expectedRevision === 'number' && body.expectedRevision !== currentRev) {
        return res.status(409).json({
          error: 'Revisi transaksi sudah berubah di server.',
          code: 'SYNC_REVISION_CONFLICT',
          currentRevision: currentRev,
        });
      }
      const created: Transaction = {
        id: body.id || `tx-contract-${Date.now()}`,
        date: body.date,
        accountId: body.accountId,
        type: body.type,
        category: body.category,
        description: body.description,
        amount: body.amount,
      };
      const existing = transactionsByUser.get(userId) ?? [];
      transactionsByUser.set(userId, [created, ...existing]);
      const nextRev = currentRev + 1;
      revisionByUser.set(userId, nextRev);
      return res.status(201).json({ item: created, syncRevision: nextRev });
    }
  );

  router.patch(
    '/transactions/:id',
    createRequireWorkspacePermission('write_transaction', roleResolver),
    createBodyValidationMiddleware(patchTransactionBodySchema),
    (req: WorkspaceAuthenticatedRequest, res) => {
      const userId = req.userId!;
      const txId = String(req.params.id);
      const body = req.body as Partial<Transaction> & { expectedRevision?: number | null };
      const currentRev = revisionByUser.get(userId) ?? 1;
      if (typeof body.expectedRevision === 'number' && body.expectedRevision !== currentRev) {
        return res.status(409).json({
          error: 'Revisi transaksi sudah berubah di server.',
          code: 'SYNC_REVISION_CONFLICT',
          currentRevision: currentRev,
        });
      }
      const existing = transactionsByUser.get(userId) ?? [];
      const idx = existing.findIndex((t) => t.id === txId);
      if (idx === -1) {
        return res.status(404).json({ error: 'Transaksi tidak ditemukan.', code: 'NOT_FOUND' });
      }
      const updated: Transaction = {
        ...existing[idx],
        ...(body.date ? { date: body.date } : {}),
        ...(body.category ? { category: body.category } : {}),
        ...(body.description ? { description: body.description } : {}),
        ...(typeof body.amount === 'number' ? { amount: body.amount } : {}),
      };
      existing[idx] = updated;
      const nextRev = currentRev + 1;
      revisionByUser.set(userId, nextRev);
      return res.json({ item: updated, syncRevision: nextRev });
    }
  );

  router.delete(
    '/transactions/:id',
    createRequireWorkspacePermission('write_transaction', roleResolver),
    (req: WorkspaceAuthenticatedRequest, res) => {
      const userId = req.userId!;
      const txId = String(req.params.id);
      const currentRev = revisionByUser.get(userId) ?? 1;
      const expectedHeader = req.headers['x-expected-sync-revision'];
      if (typeof expectedHeader === 'string' && expectedHeader.trim()) {
        const expected = Number(expectedHeader);
        if (Number.isInteger(expected) && expected !== currentRev) {
          return res.status(409).json({
            error: 'Revisi transaksi sudah berubah di server.',
            code: 'SYNC_REVISION_CONFLICT',
            currentRevision: currentRev,
          });
        }
      }
      const existing = transactionsByUser.get(userId) ?? [];
      const next = existing.filter((t) => t.id !== txId);
      if (next.length === existing.length) {
        return res.status(404).json({ error: 'Transaksi tidak ditemukan.', code: 'NOT_FOUND' });
      }
      transactionsByUser.set(userId, next);
      const nextRev = currentRev + 1;
      revisionByUser.set(userId, nextRev);
      return res.json({ deleted: true, id: txId, syncRevision: nextRev });
    }
  );

  app.use('/api/db', router);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object', 'Server must bind to an ephemeral TCP port');

  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    usersById,
    getRevision: (userId: string) => revisionByUser.get(userId) ?? 1,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

function rawHttpGet(
  urlStr: string,
  headers: Record<string, string>
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.get(urlStr, { headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        })
      );
    });
    req.on('error', reject);
  });
}

test('Full-Stack HTTP Contract: security headers and Brotli/Gzip compression over real Express TCP server', async () => {
  const srv = await startContractTestServer();
  try {
    const brResp = await rawHttpGet(`${srv.baseUrl}/api/db/health`, {
      'Accept-Encoding': 'br, gzip',
      'X-Request-Id': 'req-contract-12345',
    });
    assert.equal(brResp.status, 200);
    assert.equal(brResp.headers['x-request-id'], 'req-contract-12345');
    assert.equal(brResp.headers['x-frame-options'], 'DENY');
    assert.equal(brResp.headers['x-content-type-options'], 'nosniff');
    const csp = String(brResp.headers['content-security-policy'] || '');
    assert.ok(csp.includes("script-src 'self'"), 'CSP must lock script-src to self');
    assert.equal(csp.includes("script-src 'self' 'unsafe-inline'"), false);
    assert.equal(brResp.headers['content-encoding'], 'br');
    const brJson = JSON.parse(zlib.brotliDecompressSync(brResp.body).toString('utf8'));
    assert.equal(brJson.ok, true);

    const gzResp = await rawHttpGet(`${srv.baseUrl}/api/db/health`, {
      'Accept-Encoding': 'gzip',
    });
    assert.equal(gzResp.headers['content-encoding'], 'gzip');
    const gzJson = JSON.parse(zlib.gunzipSync(gzResp.body).toString('utf8'));
    assert.equal(gzJson.ok, true);
  } finally {
    await srv.close();
  }
});

test('Full-Stack HTTP Contract: real apiClient auth, sync-revision, CRUD, Zod 400, conflict 409, RBAC 403, and token revocation 401', async () => {
  const srv = await startContractTestServer();
  setApiOriginOverride(srv.baseUrl);
  clearInMemorySessionToken();

  try {
    // 1. Login as owner via real authApi client
    const loginRes = await loginUserPostgres({
      username: 'owner_test',
      password: 'password123',
    });
    assert.ok(loginRes?.success);
    assert.equal(loginRes?.user?.role, 'owner');
    assert.ok(getInMemorySessionToken(), 'loginUserPostgres must hydrate in-memory bearer token');

    // 2. Verify /auth/me, X-Request-Id capture, & /sync-revision via real client
    const me = await fetchCurrentSessionUser();
    assert.equal(me.authenticated, true);
    assert.equal(me.user?.username, 'owner_test');
    assert.ok(getLastApiRequestId(), 'httpCore must capture X-Request-Id correlation header');

    const oldDeviceToken = getInMemorySessionToken();
    assert.ok(oldDeviceToken);

    // 2b. Revoke all other devices while keeping current device logged in with bumped tokenVersion
    const revokeRes = await revokeAllSessionsPostgres(true);
    assert.equal(revokeRes.success, true);
    assert.equal(revokeRes.tokenVersion, 2);
    const currentDeviceToken = getInMemorySessionToken();
    assert.ok(currentDeviceToken && currentDeviceToken !== oldDeviceToken);

    // Confirm old device token is now immediately rejected (401 SESSION_REVOKED), then restore current device token
    setInMemorySessionToken(oldDeviceToken);
    const oldDeviceProbe = await fetchSyncRevisionPostgres();
    assert.equal(oldDeviceProbe.ok, false);
    assert.equal(oldDeviceProbe.isUnauthorized, true);
    setInMemorySessionToken(currentDeviceToken);

    const rev1 = await fetchSyncRevisionPostgres();
    assert.equal(rev1.ok, true);
    assert.equal(rev1.syncRevision, 1);

    // 3. Create, paginate, update, and delete transaction over real HTTP
    const created = await createTransactionPostgres({
      id: 'tx-live-1',
      date: '2026-04-10',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Makanan',
      description: 'Makan Siang Kontrak HTTP',
      amount: 75000,
      expectedRevision: 1,
    });
    assert.equal(created.ok, true);
    assert.equal(created.syncRevision, 2);

    const rev2 = await fetchSyncRevisionPostgres();
    assert.equal(rev2.syncRevision, 2);

    const page = await fetchPaginatedTransactionsPostgres({ page: 1, limit: 10, type: 'expense' });
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].id, 'tx-live-1');

    const updated = await updateTransactionPostgres('tx-live-1', {
      amount: 85000,
      expectedRevision: 2,
    });
    assert.equal(updated.ok, true);
    assert.equal(updated.item?.amount, 85000);
    assert.equal(updated.syncRevision, 3);

    // 4. Zod 400 validation enforcement end-to-end (deep tree depth > 8 & negative amount)
    const badTx = await createTransactionPostgres({
      date: '2026-04-10',
      accountId: 'acc-bca',
      type: 'expense',
      category: 'Makanan',
      description: 'Nominal Negatif',
      amount: -5000,
    });
    assert.equal(badTx.ok, false);
    assert.equal(badTx.isValidationError, true);

    let deepNode: Record<string, unknown> = { id: 'leaf', name: 'Leaf', type: 'item' };
    for (let depth = 0; depth < 9; depth++) {
      deepNode = { id: `lvl-${depth}`, name: `Lvl ${depth}`, type: 'group', children: [deepNode] };
    }
    const badSync = await syncToPostgres(
      { masterCategories: [deepNode], expectedRevision: 3 },
      'user-owner-1'
    );
    assert.equal(badSync.success, false);
    assert.equal(badSync.isValidationError, true);

    // 5. Optimistic concurrency conflict 409 end-to-end
    const staleSync = await syncToPostgres(
      { transactions: [], expectedRevision: 1 },
      'user-owner-1'
    );
    assert.equal(staleSync.success, false);
    assert.equal(staleSync.isConflict, true);
    assert.equal(staleSync.currentRevision, 3);

    // 6. Delete transaction with valid revision
    const deleted = await deleteTransactionPostgres('tx-live-1', 3);
    assert.equal(deleted.ok, true);
    assert.equal(deleted.deleted, true);
    assert.equal(deleted.syncRevision, 4);

    // 7. Token revocation (tokenVersion bumped on server -> 401 clears client session token)
    srv.usersById.get('user-owner-1')!.tokenVersion += 1;
    const revokedProbe = await fetchSyncRevisionPostgres();
    assert.equal(revokedProbe.ok, false);
    assert.equal(revokedProbe.isUnauthorized, true);
    assert.equal(getInMemorySessionToken(), null);

    // 8. RBAC 403 enforcement for Auditor role end-to-end
    const auditorLogin = await loginUserPostgres({
      username: 'auditor_test',
      password: 'password123',
    });
    assert.equal(auditorLogin?.user?.role, 'auditor');

    const auditorRead = await syncFromPostgres('user-auditor-1');
    assert.ok(auditorRead, 'Auditor must be allowed to read /sync');

    const auditorWriteSync = await syncToPostgres({ transactions: [] }, 'user-auditor-1');
    assert.equal(auditorWriteSync.success, false);
    assert.equal(auditorWriteSync.isForbiddenRole, true);

    const auditorWriteTx = await createTransactionPostgres({
      date: '2026-04-11',
      accountId: 'acc-1',
      type: 'expense',
      category: 'Makanan',
      description: 'Blocked Auditor Write',
      amount: 10000,
    });
    assert.equal(auditorWriteTx.ok, false);
    assert.equal(auditorWriteTx.isForbiddenRole, true);

    // 9. Logout clears in-memory session token
    const logoutRes = await logoutUserPostgres();
    assert.equal(logoutRes.success, true);
    assert.equal(getInMemorySessionToken(), null);
  } finally {
    setApiOriginOverride(null);
    clearInMemorySessionToken();
    await srv.close();
  }
});
