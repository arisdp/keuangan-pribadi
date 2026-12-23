import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import express from 'express';
import { pool } from '../db';
import {
  createTransactionBodySchema,
  deleteAccountBodySchema,
  loginBodySchema,
  MAX_CATEGORY_TREE_DEPTH,
  patchTransactionBodySchema,
  registerBodySchema,
  resetPasswordTokenBodySchema,
  syncPostBodySchema,
  transactionQuerySchema,
  validateCategoryTreeNodes,
} from './requestSchemas';
import { authRouter } from './authRoutes';
import { transactionRouter } from './transactionRoutes';
import { syncRouter } from './syncRoutes';
import type { WorkspaceRole } from '../types';

after(async () => {
  await pool.end().catch(() => {});
});

interface ValidationErrorResponse {
  error?: string;
  code?: string;
  issues?: Array<{ path: string; message: string }>;
}

interface TestAuthedRequest extends express.Request {
  userId?: string;
  workspaceRole?: WorkspaceRole;
}

async function withValidationServer<T>(
  run: (baseUrl: string) => Promise<T>
): Promise<T> {
  const app = express();
  app.use(express.json());
  app.use('/api/db', authRouter);
  app.use('/api/db', (req: TestAuthedRequest, _res, next) => {
    req.userId = 'user-schema-test';
    req.workspaceRole = 'owner';
    next();
  });
  app.use('/api/db', transactionRouter);
  app.use('/api/db', syncRouter);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object', 'Failed to bind validation test server');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    return await run(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function buildNestedCategoryTree(depth: number): Array<Record<string, unknown>> {
  let node: Record<string, unknown> = { id: `cat-depth-${depth}`, name: `Level ${depth}` };
  for (let d = depth - 1; d >= 1; d -= 1) {
    node = { id: `cat-depth-${d}`, name: `Level ${d}`, children: [node] };
  }
  return [node];
}

test('Auth Zod schemas validate valid payloads and reject malformed credentials', () => {
  const regOk = registerBodySchema.safeParse({
    username: 'budi_test',
    password: 'password123',
    fullName: 'Budi Santoso',
    email: 'budi@example.com',
  });
  assert.equal(regOk.success, true);

  const regBadEmail = registerBodySchema.safeParse({
    username: 'budi_test',
    password: 'password123',
    fullName: 'Budi Santoso',
    email: 'bukan-email',
  });
  assert.equal(regBadEmail.success, false);

  const loginMissingId = loginBodySchema.safeParse({ password: 'secret' });
  assert.equal(loginMissingId.success, false);

  const loginWithEmail = loginBodySchema.safeParse({
    email: 'budi@example.com',
    password: 'secret',
  });
  assert.equal(loginWithEmail.success, true);

  const resetBadToken = resetPasswordTokenBodySchema.safeParse({
    token: 'short-token',
    newPassword: 'password123',
  });
  assert.equal(resetBadToken.success, false);

  const delOk = deleteAccountBodySchema.safeParse({ confirmText: 'hapus akun' });
  assert.equal(delOk.success, true);

  const delBad = deleteAccountBodySchema.safeParse({ confirmText: 'DELETE' });
  assert.equal(delBad.success, false);
});

test('Transaction Zod schemas validate query, create, and patch payloads strictly', () => {
  const qOk = transactionQuerySchema.safeParse({
    page: '2',
    limit: '50',
    type: 'expense',
    dateFrom: '2026-01-01',
    dateTo: '2026-03-31',
    search: 'kopi',
  });
  assert.equal(qOk.success, true);
  if (qOk.success) {
    assert.equal(qOk.data.page, 2);
    assert.equal(qOk.data.limit, 50);
  }

  const qBadDate = transactionQuerySchema.safeParse({ dateFrom: '01-03-2026' });
  assert.equal(qBadDate.success, false);

  const qBadLimit = transactionQuerySchema.safeParse({ limit: '5000' });
  assert.equal(qBadLimit.success, false);

  const txOk = createTransactionBodySchema.safeParse({
    date: '2026-04-12',
    type: 'expense',
    accountId: 'acc-1',
    category: 'Makan & Minum',
    amount: 45000,
    description: 'Makan siang',
  });
  assert.equal(txOk.success, true);

  const txBadAmount = createTransactionBodySchema.safeParse({
    date: '2026-04-12',
    type: 'expense',
    accountId: 'acc-1',
    category: 'Makan',
    amount: -100,
  });
  assert.equal(txBadAmount.success, false);

  const patchBadType = patchTransactionBodySchema.safeParse({ type: 'transfer' });
  assert.equal(patchBadType.success, false);
});

test('Sync Zod schema validates JSONB masterCategories depth, snapshots, fxRates, and presets', () => {
  const validTree = buildNestedCategoryTree(MAX_CATEGORY_TREE_DEPTH);
  assert.equal(validateCategoryTreeNodes(validTree).valid, true);

  const tooDeepTree = buildNestedCategoryTree(MAX_CATEGORY_TREE_DEPTH + 1);
  assert.equal(validateCategoryTreeNodes(tooDeepTree).valid, false);

  const validSync = syncPostBodySchema.safeParse({
    expectedRevision: 4,
    dirtyDomains: ['masterCategories', 'netWorthSnapshots', 'fxRates'],
    masterCategories: validTree,
    netWorthSnapshots: [
      {
        id: 'nws-2026-04-01',
        date: '2026-04-01',
        monthKey: '2026-04',
        netWorth: 250_000_000,
        totalAssets: 300_000_000,
        totalDebts: 50_000_000,
        foreignCurrencyExposureIdr: 15_000_000,
        fxSnapshotRates: { USD: 16200, SGD: 12100 },
        source: 'manual',
      },
    ],
    quickAddPresets: [
      {
        id: 'preset-1',
        label: 'Kopi Pagi',
        mode: 'expense',
        accountId: 'acc-1',
        amount: 25000,
      },
    ],
    fxRates: { IDR: 1, USD: 16200 },
    uiMode: 'personal',
  });
  assert.equal(validSync.success, true);

  const deepFail = syncPostBodySchema.safeParse({ masterCategories: tooDeepTree });
  assert.equal(deepFail.success, false);

  const badFx = syncPostBodySchema.safeParse({ fxRates: { USD: 0 } });
  assert.equal(badFx.success, false);

  const badSnapshot = syncPostBodySchema.safeParse({
    netWorthSnapshots: [{ date: '2026/04/01', netWorth: 1000 }],
  });
  assert.equal(badSnapshot.success, false);

  const badUiMode = syncPostBodySchema.safeParse({ uiMode: 'developer' });
  assert.equal(badUiMode.success, false);
});

test('HTTP integration: auth, transaction, and sync routes return 400 VALIDATION_ERROR on malformed payloads', async () => {
  await withValidationServer(async (baseUrl) => {
    // 1. Auth register with short password
    const regRes = await fetch(`${baseUrl}/api/db/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'a', password: '123', fullName: 'Test' }),
    });
    assert.equal(regRes.status, 400);
    const regBody = (await regRes.json()) as ValidationErrorResponse;
    assert.equal(regBody.code, 'VALIDATION_ERROR');
    assert.ok(Array.isArray(regBody.issues) && regBody.issues.length > 0);

    // 2. GET /transactions with malformed dateFrom
    const txQueryRes = await fetch(`${baseUrl}/api/db/transactions?dateFrom=not-a-date`);
    assert.equal(txQueryRes.status, 400);
    const txQueryBody = (await txQueryRes.json()) as ValidationErrorResponse;
    assert.equal(txQueryBody.code, 'VALIDATION_ERROR');

    // 3. POST /transactions with negative amount
    const txPostRes = await fetch(`${baseUrl}/api/db/transactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: '2026-04-12',
        type: 'expense',
        accountId: 'acc-1',
        category: 'Makan',
        amount: -5000,
      }),
    });
    assert.equal(txPostRes.status, 400);
    const txPostBody = (await txPostRes.json()) as ValidationErrorResponse;
    assert.equal(txPostBody.code, 'VALIDATION_ERROR');

    // 4. POST /sync with deeply nested masterCategories (depth 9 > limit 8)
    const syncDeepRes = await fetch(`${baseUrl}/api/db/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        masterCategories: buildNestedCategoryTree(MAX_CATEGORY_TREE_DEPTH + 1),
      }),
    });
    assert.equal(syncDeepRes.status, 400);
    const syncDeepBody = (await syncDeepRes.json()) as ValidationErrorResponse;
    assert.equal(syncDeepBody.code, 'VALIDATION_ERROR');
    assert.ok(
      String(syncDeepBody.error || '').includes('Kedalaman hierarki kategori'),
      `Expected depth validation message, got: ${syncDeepBody.error}`
    );

    // 5. POST /sync with invalid fxRates
    const syncBadFxRes = await fetch(`${baseUrl}/api/db/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fxRates: { USD: -15000 },
      }),
    });
    assert.equal(syncBadFxRes.status, 400);
    const syncBadFxBody = (await syncBadFxRes.json()) as ValidationErrorResponse;
    assert.equal(syncBadFxBody.code, 'VALIDATION_ERROR');
  });
});
