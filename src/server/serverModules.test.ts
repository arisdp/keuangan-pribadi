import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import express from 'express';
import {
  ALL_SYNC_TABLE_GROUPS,
  planSelectiveSyncDomains,
} from './syncDomainPlanner';
import {
  createRequireWorkspacePermission,
  isSchemaMigrationEndpointAllowed,
  normalizeWorkspaceRole,
} from './rbacMiddleware';
import {
  extractSessionFromRequest,
  isCsrfRequestValid,
  signSessionToken,
  validateLockedPeriodIntegrity,
} from './security';
import { authRouter } from './authRoutes';
import {
  MAX_SERVER_RECEIPT_BYTES,
  receiptRouter,
  validateAndParseReceiptUpload,
} from './receiptRoutes';
import { aiRouter } from './aiRoutes';
import {
  computeAccountSignedDelta,
  computeNextAccountBalances,
} from './transactionRoutes';
import {
  planRemovedIds,
  resolveSyncTransactionAccountId,
  syncRouter,
} from './syncRoutes';
import {
  createHttpCompressionMiddleware,
  getProductionCspHeader,
  getStaticAssetCacheControl,
} from './httpCompression';
import type { WorkspaceRole } from '../types';

interface TestAuthenticatedRequest extends express.Request {
  userId?: string;
}

interface RouterLayerLike {
  route?: {
    path?: string;
    methods?: Record<string, boolean>;
  };
}

function testAuthAndCsrfMiddleware(
  req: TestAuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
) {
  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({ error: 'CSRF check failed', code: 'CSRF_INVALID' });
  }
  const session = extractSessionFromRequest(req);
  if (!session?.userId) {
    return res.status(401).json({ error: 'Session required', code: 'AUTH_SESSION_REQUIRED' });
  }
  req.userId = session.userId;
  return next();
}

async function withTestServer<T>(
  configure: (app: express.Express) => void,
  run: (baseUrl: string) => Promise<T>
): Promise<T> {
  const app = express();
  app.use(express.json());
  configure(app);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address();
  assert.ok(address && typeof address === 'object', 'Test server failed to bind');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    return await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('planSelectiveSyncDomains restricts writes to budgets only when only budgets changed', () => {
  const plan = planSelectiveSyncDomains({
    dirtyDomains: ['budgets'],
    forceFullSync: false,
    isFirstRevision: false,
  });

  assert.equal(plan.isSelective, true);
  assert.deepEqual(plan.appliedDomains, ['budgets']);
  assert.equal(plan.groups.has('transactions'), false);
  assert.equal(plan.groups.has('accounts'), false);
  assert.equal(plan.groups.has('masterConfig'), false);
});

test('planSelectiveSyncDomains automatically includes accounts and journal when transactions are dirty', () => {
  const plan = planSelectiveSyncDomains({
    dirtyDomains: ['transactions'],
    forceFullSync: false,
    isFirstRevision: false,
  });

  assert.equal(plan.isSelective, true);
  assert.deepEqual(plan.appliedDomains, ['accounts', 'transactions', 'journal']);
  assert.equal(plan.groups.has('budgets'), false);
  assert.equal(plan.groups.has('debts'), false);
});

test('planSelectiveSyncDomains maps master config domain keys into masterConfig group', () => {
  const plan = planSelectiveSyncDomains({
    dirtyDomains: ['coaList', 'fxRates'],
    forceFullSync: false,
    isFirstRevision: false,
  });

  assert.equal(plan.isSelective, true);
  assert.deepEqual(plan.appliedDomains, ['masterConfig']);
});

test('planSelectiveSyncDomains falls back to full sync on first revision, forceFullSync, or empty dirtyDomains', () => {
  const firstRev = planSelectiveSyncDomains({ dirtyDomains: ['budgets'], isFirstRevision: true });
  assert.equal(firstRev.isSelective, false);
  assert.equal(firstRev.appliedDomains.length, ALL_SYNC_TABLE_GROUPS.length);

  const forced = planSelectiveSyncDomains({ dirtyDomains: ['budgets'], forceFullSync: true });
  assert.equal(forced.isSelective, false);
  assert.equal(forced.appliedDomains.length, ALL_SYNC_TABLE_GROUPS.length);

  const empty = planSelectiveSyncDomains({ dirtyDomains: [] });
  assert.equal(empty.isSelective, false);
  assert.equal(empty.appliedDomains.length, ALL_SYNC_TABLE_GROUPS.length);
});

test('normalizeWorkspaceRole defaults unknown roles safely to owner', () => {
  assert.equal(normalizeWorkspaceRole('auditor'), 'auditor');
  assert.equal(normalizeWorkspaceRole('finance'), 'finance');
  assert.equal(normalizeWorkspaceRole('owner'), 'owner');
  assert.equal(normalizeWorkspaceRole('superadmin'), 'owner');
  assert.equal(normalizeWorkspaceRole(null), 'owner');
});

test('HTTP integration: RBAC middleware enforces 401/403/200 across auditor, finance, and owner roles', async () => {
  const roleMap: Record<string, WorkspaceRole> = {
    'user-auditor': 'auditor',
    'user-finance': 'finance',
    'user-owner': 'owner',
  };
  const roleResolver = async (userId: string): Promise<WorkspaceRole> => roleMap[userId] || 'owner';

  await withTestServer(
    (app) => {
      app.post(
        '/tx',
        testAuthAndCsrfMiddleware,
        createRequireWorkspacePermission('write_transaction', roleResolver),
        (_req, res) => res.json({ ok: true, action: 'write_transaction' })
      );
      app.post(
        '/reopen',
        testAuthAndCsrfMiddleware,
        createRequireWorkspacePermission('reopen_period', roleResolver),
        (_req, res) => res.json({ ok: true, action: 'reopen_period' })
      );
      app.delete(
        '/account',
        testAuthAndCsrfMiddleware,
        createRequireWorkspacePermission('delete_account', roleResolver),
        (_req, res) => res.json({ ok: true, action: 'delete_account' })
      );
    },
    async (baseUrl) => {
      // 1. Missing session -> 401
      const unauthRes = await fetch(`${baseUrl}/tx`, {
        method: 'POST',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
      assert.equal(unauthRes.status, 401);

      // 2. Cross-origin cookie request without X-Requested-With -> 403 CSRF_INVALID
      const ownerToken = signSessionToken({
        userId: 'user-owner',
        username: 'owner',
        fullName: 'Owner',
      });
      const crossOriginCsrfRes = await fetch(`${baseUrl}/tx`, {
        method: 'POST',
        headers: {
          Cookie: `nw_session=${encodeURIComponent(ownerToken)}`,
          Origin: 'https://evil.example',
        },
      });
      assert.equal(crossOriginCsrfRes.status, 403);

      // 3. Auditor cannot write transactions -> 403 FORBIDDEN_ROLE
      const auditorToken = signSessionToken({
        userId: 'user-auditor',
        username: 'auditor',
        fullName: 'Auditor',
      });
      const auditorWrite = await fetch(`${baseUrl}/tx`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${auditorToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      assert.equal(auditorWrite.status, 403);
      const auditorBody = (await auditorWrite.json()) as { code?: string; role?: string };
      assert.equal(auditorBody.code, 'FORBIDDEN_ROLE');
      assert.equal(auditorBody.role, 'auditor');

      // 4. Finance can write transactions (200) but cannot reopen periods or delete account (403)
      const financeToken = signSessionToken({
        userId: 'user-finance',
        username: 'finance',
        fullName: 'Finance Staff',
      });
      const financeWrite = await fetch(`${baseUrl}/tx`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${financeToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      assert.equal(financeWrite.status, 200);

      const financeReopen = await fetch(`${baseUrl}/reopen`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${financeToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      assert.equal(financeReopen.status, 403);
      const financeReopenBody = (await financeReopen.json()) as { code?: string };
      assert.equal(financeReopenBody.code, 'FORBIDDEN_ROLE');

      const financeDeleteAcc = await fetch(`${baseUrl}/account`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${financeToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        },
      });
      assert.equal(financeDeleteAcc.status, 403);

      // 5. Owner can write, reopen periods, and delete account (200)
      for (const [path, method] of [
        ['/tx', 'POST'],
        ['/reopen', 'POST'],
        ['/account', 'DELETE'],
      ] as const) {
        const res = await fetch(`${baseUrl}${path}`, {
          method,
          headers: {
            Authorization: `Bearer ${ownerToken}`,
            'X-Requested-With': 'XMLHttpRequest',
          },
        });
        assert.equal(res.status, 200, `Owner should succeed on ${method} ${path}`);
      }
    }
  );
});

test('HTTP integration: DDL schema migration endpoints are disabled by default (403 SCHEMA_MIGRATION_DISABLED)', async () => {
  const prevFlag = process.env.ALLOW_SCHEMA_MIGRATION_ENDPOINT;
  delete process.env.ALLOW_SCHEMA_MIGRATION_ENDPOINT;

  try {
    assert.equal(isSchemaMigrationEndpointAllowed(), false);

    await withTestServer(
      (app) => {
        app.use('/api/db', authRouter);
      },
      async (baseUrl) => {
        const ownerToken = signSessionToken({
          userId: 'user-owner',
          username: 'owner',
          fullName: 'Owner',
        });

        for (const endpoint of ['/api/db/fix-users-schema', '/api/db/rebuild-schema']) {
          const res = await fetch(`${baseUrl}${endpoint}`, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${ownerToken}`,
              'X-Requested-With': 'XMLHttpRequest',
            },
          });
          assert.equal(res.status, 403, `${endpoint} must return 403 when flag is disabled`);
          const body = (await res.json()) as { code?: string };
          assert.equal(body.code, 'SCHEMA_MIGRATION_DISABLED');
        }
      }
    );
  } finally {
    if (prevFlag !== undefined) {
      process.env.ALLOW_SCHEMA_MIGRATION_ENDPOINT = prevFlag;
    }
  }
});

test('Server period-lock guard blocks editing or deleting transactions inside locked monthly closings', () => {
  const lockedClosings = [
    {
      periodKey: '2026-03',
      periodStart: '2026-03-01',
      periodEnd: '2026-03-31',
      status: 'Done',
      isPeriodLocked: true,
    },
  ];
  const existing = [
    {
      id: 'tx-locked-1',
      date: '2026-03-15',
      accountId: 'acc-1',
      type: 'expense',
      category: 'Operasional',
      description: 'Sewa Kantor Maret',
      amount: 5000000,
    },
    {
      id: 'tx-open-1',
      date: '2026-04-02',
      accountId: 'acc-1',
      type: 'expense',
      category: 'Operasional',
      description: 'Listrik April',
      amount: 450000,
    },
  ];

  // Attempt to tamper with locked March transaction -> rejected
  const tampered = validateLockedPeriodIntegrity({
    userId: 'user-owner',
    existingTransactions: existing,
    incomingTransactions: [
      { ...existing[0], amount: 1000000 },
      existing[1],
    ],
    existingClosings: lockedClosings,
    incomingClosings: lockedClosings,
  });
  assert.equal(tampered.valid, false);
  assert.ok(tampered.violations.length > 0);

  // Editing unlocked April transaction while keeping locked March intact -> allowed
  const validEdit = validateLockedPeriodIntegrity({
    userId: 'user-owner',
    existingTransactions: existing,
    incomingTransactions: [
      existing[0],
      { ...existing[1], amount: 500000 },
    ],
    existingClosings: lockedClosings,
    incomingClosings: lockedClosings,
  });
  assert.equal(validEdit.valid, true);
  assert.equal(validEdit.violations.length, 0);
});

test('validateAndParseReceiptUpload accepts valid JPEG/PNG/WebP magic bytes and sanitizes filename', () => {
  // Valid PNG magic header + padding (>= 12 bytes)
  const pngBytes = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
  ]);
  const pngResult = validateAndParseReceiptUpload(
    `data:image/png;base64,${pngBytes.toString('base64')}`,
    '../struk belanja (1).png'
  );
  assert.equal(pngResult.valid, true);
  assert.equal(pngResult.mimeType, 'image/png');
  assert.equal(pngResult.sizeBytes, pngBytes.length);
  assert.equal(pngResult.sanitizedFileName, '.._struk_belanja__1_.png');

  // Valid JPEG magic header (>= 12 bytes)
  const jpegBytes = Buffer.from([
    0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01,
  ]);
  const jpegResult = validateAndParseReceiptUpload(
    `data:image/jpg;base64,${jpegBytes.toString('base64')}`,
    'nota.jpg'
  );
  assert.equal(jpegResult.valid, true);
  assert.equal(jpegResult.mimeType, 'image/jpeg');

  // Valid WebP RIFF....WEBP header
  const webpBytes = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
  const webpResult = validateAndParseReceiptUpload(
    `data:image/webp;base64,${webpBytes.toString('base64')}`,
    'struk.webp'
  );
  assert.equal(webpResult.valid, true);
  assert.equal(webpResult.mimeType, 'image/webp');
});

test('validateAndParseReceiptUpload blocks spoofed HTML/SVG payloads, unsupported MIME types, and >2MB files', () => {
  // Spoofed PNG data URL containing HTML/script bytes
  const spoofedHtml = Buffer.from('<html><script>alert(1)</script></html>', 'utf8');
  const spoofedRes = validateAndParseReceiptUpload(
    `data:image/png;base64,${spoofedHtml.toString('base64')}`,
    'fake.png'
  );
  assert.equal(spoofedRes.valid, false);

  // SVG MIME rejected outright
  const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8');
  const svgRes = validateAndParseReceiptUpload(
    `data:image/svg+xml;base64,${svgBytes.toString('base64')}`,
    'evil.svg'
  );
  assert.equal(svgRes.valid, false);

  // Oversized payload > 2 MB rejected even with valid PNG header
  const oversized = Buffer.alloc(MAX_SERVER_RECEIPT_BYTES + 64, 0);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(oversized, 0);
  const oversizedRes = validateAndParseReceiptUpload(
    `data:image/png;base64,${oversized.toString('base64')}`,
    'huge.png'
  );
  assert.equal(oversizedRes.valid, false);
});

test('HTTP integration: receiptRouter rejects malformed storage keys with 400 and unauthenticated requests with 401', async () => {
  await withTestServer(
    (app) => {
      app.use('/api/db', testAuthAndCsrfMiddleware, receiptRouter);
    },
    async (baseUrl) => {
      const unauth = await fetch(`${baseUrl}/api/db/receipts/rcpt_12345678`);
      assert.equal(unauth.status, 401);

      const ownerToken = signSessionToken({
        userId: 'user-owner',
        username: 'owner',
        fullName: 'Owner',
      });

      const badKey = await fetch(`${baseUrl}/api/db/receipts/invalid..key`, {
        headers: { Authorization: `Bearer ${ownerToken}` },
      });
      assert.equal(badKey.status, 400);
    }
  );
});

test('Modular aiRouter mounts all 3 domain sub-routers cleanly', () => {
  assert.ok(aiRouter, 'aiRouter should be defined');
  const stack = (aiRouter as unknown as { stack?: RouterLayerLike[] }).stack || [];
  assert.equal(stack.length, 3, 'aiRouter should mount exactly 3 domain sub-routers');
});

test('syncRouter exposes GET /sync-revision and rejects unauthenticated probes with 401', async () => {
  const stack = (syncRouter as unknown as { stack?: RouterLayerLike[] }).stack || [];
  const hasRevisionRoute = stack.some(
    (layer) => layer.route?.path === '/sync-revision' && Boolean(layer.route?.methods?.get)
  );
  assert.equal(hasRevisionRoute, true, 'syncRouter must register GET /sync-revision');

  await withTestServer(
    (app) => {
      app.use('/api/db', testAuthAndCsrfMiddleware, syncRouter);
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/db/sync-revision`);
      assert.equal(res.status, 401);
    }
  );
});

test('Incremental CRUD account delta updates both currentBalance and usedLimit atomically for credit accounts', () => {
  // Expense on credit card decreases available limit (currentBalance) and increases usedLimit
  const expenseDelta = computeAccountSignedDelta('expense', 1_500_000);
  assert.equal(expenseDelta, -1_500_000);

  const afterExpense = computeNextAccountBalances({
    type: 'credit',
    startingBalance: 10_000_000,
    creditLimit: 10_000_000,
    currentBalance: 8_000_000,
    signedDelta: expenseDelta,
  });
  assert.equal(afterExpense.nextBalance, 6_500_000);
  assert.equal(afterExpense.nextUsedLimit, 3_500_000);

  // Payment/income to credit card restores available limit and lowers usedLimit
  const repaymentDelta = computeAccountSignedDelta('income', 2_000_000);
  assert.equal(repaymentDelta, 2_000_000);

  const afterRepayment = computeNextAccountBalances({
    type: 'credit',
    startingBalance: 10_000_000,
    creditLimit: 10_000_000,
    currentBalance: 6_500_000,
    signedDelta: repaymentDelta,
  });
  assert.equal(afterRepayment.nextBalance, 8_500_000);
  assert.equal(afterRepayment.nextUsedLimit, 1_500_000);

  // Regular bank account keeps nextUsedLimit undefined
  const afterBankSpend = computeNextAccountBalances({
    type: 'bank',
    startingBalance: 20_000_000,
    creditLimit: null,
    currentBalance: 15_000_000,
    signedDelta: -250_000,
  });
  assert.equal(afterBankSpend.nextBalance, 14_750_000);
  assert.equal(afterBankSpend.nextUsedLimit, undefined);
});

test('Sync domain planner excludes removed corporate ERP tables and maps uiMode, categorizationRules, and fxRates to masterConfig', () => {
  const groups = new Set<string>(ALL_SYNC_TABLE_GROUPS);
  assert.equal(groups.has('dayBookEntries'), false);
  assert.equal(groups.has('tdsBookingPayments'), false);
  assert.equal(groups.has('partyReconciliations'), false);
  assert.equal(groups.has('pettyCashEntries'), false);

  const plan = planSelectiveSyncDomains({
    dirtyDomains: ['uiMode', 'categorizationRules', 'fxRates'],
    forceFullSync: false,
    isFirstRevision: false,
  });
  assert.equal(plan.isSelective, true);
  assert.deepEqual(plan.appliedDomains, ['masterConfig']);
  assert.equal(plan.groups.has('transactions'), false);
});

test('resolveSyncTransactionAccountId preserves NULL for non-cash adjusting entries and never pollutes fallback accounts', () => {
  const validAccounts = new Set(['u1:acc-bca', 'u1:acc-gopay']);
  const scope = (rawId: string) => (rawId.startsWith('u1:') ? rawId : `u1:${rawId}`);

  // Valid cash transaction resolves to scoped account ID
  assert.equal(
    resolveSyncTransactionAccountId({
      rawAccountId: 'acc-bca',
      isAdjustment: false,
      validAccountIds: validAccounts,
      fallbackAccountId: 'u1:acc-bca',
      scopeAccountId: scope,
    }),
    'u1:acc-bca'
  );

  // Non-cash adjusting entry with empty accountId MUST stay null (never polluted with fallbackAccountId)
  assert.equal(
    resolveSyncTransactionAccountId({
      rawAccountId: '',
      isAdjustment: true,
      validAccountIds: validAccounts,
      fallbackAccountId: 'u1:acc-bca',
      scopeAccountId: scope,
    }),
    null
  );

  // Transaction with empty or orphaned accountId when accounts list is empty stays null instead of being wiped
  assert.equal(
    resolveSyncTransactionAccountId({
      rawAccountId: 'acc-deleted',
      isAdjustment: false,
      validAccountIds: new Set(),
      fallbackAccountId: undefined,
      scopeAccountId: scope,
    }),
    null
  );
});

test('planRemovedIds identifies only truly deleted records for diff-based UPSERT sync', () => {
  const existing = ['u1:tx-1', 'u1:tx-2', 'u1:tx-3'];
  const incoming = ['u1:tx-1', 'u1:tx-3', 'u1:tx-4'];
  assert.deepEqual(planRemovedIds(existing, incoming), ['u1:tx-2']);

  // When nothing was removed, returns empty array (zero deletes needed)
  assert.deepEqual(planRemovedIds(['u1:tx-1'], ['u1:tx-1', 'u1:tx-2']), []);
});

test('HTTP compression middleware compresses JSON responses with br and gzip and skips small/binary payloads', async () => {
  const bigPayload = {
    status: 'ok',
    rows: Array.from({ length: 80 }, (_, idx) => ({
      id: `tx-${idx}`,
      description: `Transaksi contoh nomor ${idx} untuk pengujian kompresi respons`,
      amount: 125_000 + idx * 1000,
    })),
  };

  await withTestServer(
    (app) => {
      app.use(createHttpCompressionMiddleware({ thresholdBytes: 512 }));
      app.get('/big-json', (_req, res) => res.json(bigPayload));
      app.get('/tiny-json', (_req, res) => res.json({ ok: true }));
      app.get('/png-binary', (_req, res) => {
        res.setHeader('Content-Type', 'image/png');
        res.send(Buffer.alloc(2048, 0x89));
      });
    },
    async (baseUrl) => {
      // 1. Brotli preferred when client sends br, gzip
      const brRes = await new Promise<{
        statusCode: number;
        headers: http.IncomingHttpHeaders;
        body: Buffer;
      }>((resolve, reject) => {
        http
          .get(
            `${baseUrl}/big-json`,
            { headers: { 'Accept-Encoding': 'gzip, deflate, br' } },
            (res) => {
              const chunks: Buffer[] = [];
              res.on('data', (c) => chunks.push(c));
              res.on('end', () =>
                resolve({
                  statusCode: res.statusCode || 0,
                  headers: res.headers,
                  body: Buffer.concat(chunks),
                })
              );
            }
          )
          .on('error', reject);
      });
      assert.equal(brRes.statusCode, 200);
      assert.equal(brRes.headers['content-encoding'], 'br');
      assert.match(String(brRes.headers.vary || ''), /accept-encoding/i);
      const decompressedBr = JSON.parse(zlib.brotliDecompressSync(brRes.body).toString('utf8'));
      assert.equal(decompressedBr.rows.length, 80);

      // 2. Gzip fallback when client sends gzip only
      const gzRes = await new Promise<{
        statusCode: number;
        headers: http.IncomingHttpHeaders;
        body: Buffer;
      }>((resolve, reject) => {
        http
          .get(
            `${baseUrl}/big-json`,
            { headers: { 'Accept-Encoding': 'gzip' } },
            (res) => {
              const chunks: Buffer[] = [];
              res.on('data', (c) => chunks.push(c));
              res.on('end', () =>
                resolve({
                  statusCode: res.statusCode || 0,
                  headers: res.headers,
                  body: Buffer.concat(chunks),
                })
              );
            }
          )
          .on('error', reject);
      });
      assert.equal(gzRes.statusCode, 200);
      assert.equal(gzRes.headers['content-encoding'], 'gzip');
      const decompressedGz = JSON.parse(zlib.gunzipSync(gzRes.body).toString('utf8'));
      assert.equal(decompressedGz.rows.length, 80);

      // 3. Tiny response (< 512 bytes) stays uncompressed
      const tinyRes = await new Promise<{ headers: http.IncomingHttpHeaders }>((resolve, reject) => {
        http
          .get(`${baseUrl}/tiny-json`, { headers: { 'Accept-Encoding': 'br, gzip' } }, (res) => {
            res.resume();
            res.on('end', () => resolve({ headers: res.headers }));
          })
          .on('error', reject);
      });
      assert.equal(tinyRes.headers['content-encoding'], undefined);

      // 4. Binary image/png stays uncompressed
      const pngRes = await new Promise<{ headers: http.IncomingHttpHeaders }>((resolve, reject) => {
        http
          .get(`${baseUrl}/png-binary`, { headers: { 'Accept-Encoding': 'br, gzip' } }, (res) => {
            res.resume();
            res.on('end', () => resolve({ headers: res.headers }));
          })
          .on('error', reject);
      });
      assert.equal(pngRes.headers['content-encoding'], undefined);
    }
  );
});

test('Production CSP and static Cache-Control policies harden script-src, frame-ancestors, and hashed asset caching', () => {
  const csp = getProductionCspHeader();
  assert.ok(csp.includes("script-src 'self';"), 'script-src must disallow unsafe-inline');
  assert.equal(csp.includes("script-src 'self' 'unsafe-inline'"), false);
  assert.ok(csp.includes("frame-ancestors 'none'"), 'CSP must disallow framing via frame-ancestors');

  assert.equal(
    getStaticAssetCacheControl('/app/dist/assets/index-Abc12345.js'),
    'public, max-age=31536000, immutable'
  );
  assert.equal(getStaticAssetCacheControl('C:\\app\\dist\\index.html'), 'no-cache');
  assert.equal(getStaticAssetCacheControl('/app/dist/sw.js'), 'no-cache');
});


