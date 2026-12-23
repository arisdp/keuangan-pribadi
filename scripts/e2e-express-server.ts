import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import {
  createHttpCompressionMiddleware,
  getProductionCspHeader,
} from '../src/server/httpCompression';
import { createRequestIdMiddleware } from '../src/server/requestContext';
import {
  createSessionAuthMiddleware,
  type AuthenticatedExpressRequest,
} from '../src/server/sessionGuard';
import { createRequireWorkspacePermission } from '../src/server/rbacMiddleware';
import {
  createBodyValidationMiddleware,
  createTransactionBodySchema,
  loginBodySchema,
  patchTransactionBodySchema,
  syncPostBodySchema,
} from '../src/server/requestSchemas';
import {
  buildClearSessionCookieHeader,
  buildSessionCookieHeader,
  signSessionToken,
} from '../src/server/security';
import type { Account, Transaction, WorkspaceRole } from '../src/types';

interface E2eUserRecord {
  id: string;
  username: string;
  password: string;
  fullName: string;
  role: WorkspaceRole;
  tokenVersion: number;
}

interface E2eWorkspaceState {
  syncRevision: number;
  updatedAt: string;
  accounts: Account[];
  transactions: Transaction[];
  extraPayload: Record<string, unknown>;
}

const PORT = Number(process.env.E2E_PORT || 4173);
const HOST = process.env.E2E_HOST || '127.0.0.1';
const DIST_DIR = path.resolve(process.cwd(), 'dist');

function createInitialWorkspaceState(): E2eWorkspaceState {
  return {
    syncRevision: 1,
    updatedAt: new Date().toISOString(),
    accounts: [
      {
        id: 'acc-e2e-bca',
        name: 'BCA Tabungan',
        type: 'bank',
        startingBalance: 10_000_000,
        currentBalance: 10_000_000,
        currency: 'IDR',
      },
    ],
    transactions: [],
    extraPayload: {
      budgets: [],
      debts: [],
      investments: [],
      fixedAssets: [],
      recurringTransactions: [],
      savingsGoals: [],
      investmentGoals: [],
      emergencyConfig: {
        jobStability: 'medium',
        dependents: 0,
        monthlyExpense: 4_000_000,
      },
      emergencyTransactions: [],
      monthlyClosings: [],
      sourceDocuments: [],
      auditPreparationItems: [],
      uiMode: 'advanced',
    },
  };
}

export function createE2eExpressApp() {
  const usersById = new Map<string, E2eUserRecord>([
    [
      'user-e2e-owner',
      {
        id: 'user-e2e-owner',
        username: 'e2e_owner',
        password: 'password123',
        fullName: 'Pemilik Uji E2E',
        role: 'owner',
        tokenVersion: 1,
      },
    ],
    [
      'user-e2e-owner-mobile',
      {
        id: 'user-e2e-owner-mobile',
        username: 'e2e_owner_mobile',
        password: 'password123',
        fullName: 'Pemilik Uji Mobile E2E',
        role: 'owner',
        tokenVersion: 1,
      },
    ],
    [
      'user-e2e-auditor',
      {
        id: 'user-e2e-auditor',
        username: 'e2e_auditor',
        password: 'password123',
        fullName: 'Auditor Uji E2E',
        role: 'auditor',
        tokenVersion: 1,
      },
    ],
  ]);

  const workspaceByUser = new Map<string, E2eWorkspaceState>([
    ['user-e2e-owner', createInitialWorkspaceState()],
    ['user-e2e-owner-mobile', createInitialWorkspaceState()],
    ['user-e2e-auditor', createInitialWorkspaceState()],
  ]);

  const app = express();
  app.disable('x-powered-by');
  app.use(createRequestIdMiddleware());
  app.use(createHttpCompressionMiddleware());
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Content-Security-Policy', getProductionCspHeader());
    next();
  });
  app.use(express.json({ limit: '5mb' }));

  const roleResolver = async (userId: string): Promise<WorkspaceRole> => {
    return usersById.get(userId)?.role ?? 'owner';
  };

  const sessionAuth = createSessionAuthMiddleware({
    authRequiredMessage: 'Sesi login Anda diperlukan untuk mengakses data.',
    lookupTokenVersion: async (userId: string) => {
      const user = usersById.get(userId);
      if (!user) return { found: false, tokenVersion: 0 };
      return { found: true, tokenVersion: user.tokenVersion };
    },
    rejectMissingUser: true,
  });

  app.get('/api/db/health', (_req, res) => {
    res.json({ status: 'ok', connected: true, mode: 'e2e-express' });
  });

  app.get('/api/fx-rates', (_req, res) => {
    res.json({ rates: { IDR: 1, USD: 16250 }, source: 'e2e-express', cached: true });
  });

  app.post('/api/db/client-logs', (_req, res) => {
    res.json({ ok: true });
  });

  app.post(
    '/api/db/auth/login',
    createBodyValidationMiddleware(loginBodySchema, 'Username dan password wajib diisi.'),
    (req, res) => {
      const { identifier, username, password } = req.body as {
        identifier?: string;
        username?: string;
        password?: string;
      };
      const lookup = String(identifier || username || '').trim().toLowerCase();
      const matched = Array.from(usersById.values()).find(
        (u) => u.username.toLowerCase() === lookup && u.password === password
      );
      if (!matched) {
        return res.status(401).json({ error: 'Username atau password salah.' });
      }
      const token = signSessionToken({
        userId: matched.id,
        username: matched.username,
        fullName: matched.fullName,
        tokenVersion: matched.tokenVersion,
      });
      res.setHeader(
        'Set-Cookie',
        buildSessionCookieHeader(token, { isProduction: false, isSecureContext: false })
      );
      return res.json({
        success: true,
        user: {
          id: matched.id,
          uid: matched.id,
          username: matched.username,
          fullName: matched.fullName,
          role: matched.role,
          isPremium: true,
        },
        sessionToken: token,
      });
    }
  );

  app.get('/api/db/auth/me', sessionAuth, (req: AuthenticatedExpressRequest, res) => {
    const user = usersById.get(String(req.userId || ''));
    if (!user) {
      return res.status(401).json({ error: 'Sesi tidak valid.' });
    }
    return res.json({
      authenticated: true,
      user: {
        id: user.id,
        uid: user.id,
        username: user.username,
        fullName: user.fullName,
        role: user.role,
        isPremium: true,
      },
    });
  });

  app.post('/api/db/auth/logout', (_req, res) => {
    res.setHeader('Set-Cookie', buildClearSessionCookieHeader(false));
    res.json({ success: true });
  });

  app.post(
    '/api/db/auth/revoke-all-sessions',
    sessionAuth,
    (req: AuthenticatedExpressRequest, res) => {
      const user = usersById.get(String(req.userId || ''));
      if (!user) {
        return res.status(401).json({ error: 'Akun tidak ditemukan.' });
      }
      user.tokenVersion += 1;
      const freshToken = signSessionToken({
        userId: user.id,
        username: user.username,
        fullName: user.fullName,
        tokenVersion: user.tokenVersion,
      });
      res.setHeader(
        'Set-Cookie',
        buildSessionCookieHeader(freshToken, { isProduction: false, isSecureContext: false })
      );
      return res.json({
        success: true,
        tokenVersion: user.tokenVersion,
        sessionToken: freshToken,
        message: 'Semua sesi pada perangkat lain telah dikeluarkan.',
      });
    }
  );

  app.get('/api/db/sync-revision', sessionAuth, (req: AuthenticatedExpressRequest, res) => {
    const userId = String(req.userId || '');
    const ws = workspaceByUser.get(userId) || createInitialWorkspaceState();
    res.setHeader('Cache-Control', 'no-store');
    res.json({ syncRevision: ws.syncRevision, updatedAt: ws.updatedAt });
  });

  app.get('/api/db/sync', sessionAuth, (req: AuthenticatedExpressRequest, res) => {
    const userId = String(req.userId || '');
    const user = usersById.get(userId);
    const ws = workspaceByUser.get(userId) || createInitialWorkspaceState();
    workspaceByUser.set(userId, ws);
    res.json({
      hasSavedState: true,
      role: user?.role || 'owner',
      syncRevision: ws.syncRevision,
      syncMeta: {
        truncated: false,
        totalTransactionCount: ws.transactions.length,
        loadedTransactionCount: ws.transactions.length,
        windowSinceDate: null,
        hasOlderHistory: false,
      },
      accounts: ws.accounts,
      transactions: ws.transactions,
      ...ws.extraPayload,
    });
  });

  app.post(
    '/api/db/sync',
    sessionAuth,
    createBodyValidationMiddleware(syncPostBodySchema, 'Payload sinkronisasi tidak valid.'),
    createRequireWorkspacePermission('write_transaction', roleResolver),
    (req: AuthenticatedExpressRequest, res) => {
      const userId = String(req.userId || '');
      const ws = workspaceByUser.get(userId) || createInitialWorkspaceState();
      const body = req.body as Record<string, unknown>;
      const expectedRev =
        typeof body.expectedRevision === 'number' ? body.expectedRevision : null;
      if (expectedRev !== null && expectedRev < ws.syncRevision && !body.forceOverwrite) {
        return res.status(409).json({
          error: 'Data telah diperbarui dari sesi lain.',
          code: 'SYNC_REVISION_CONFLICT',
          currentRevision: ws.syncRevision,
        });
      }
      if (Array.isArray(body.accounts)) {
        ws.accounts = body.accounts as Account[];
      }
      if (Array.isArray(body.transactions)) {
        ws.transactions = body.transactions as Transaction[];
      }
      for (const key of [
        'budgets',
        'debts',
        'investments',
        'fixedAssets',
        'recurringTransactions',
        'savingsGoals',
        'investmentGoals',
        'emergencyConfig',
        'emergencyTransactions',
        'monthlyClosings',
        'sourceDocuments',
        'auditPreparationItems',
        'masterCategories',
        'uiMode',
        'quickAddPresets',
      ]) {
        if (body[key] !== undefined) {
          ws.extraPayload[key] = body[key];
        }
      }
      ws.syncRevision += 1;
      ws.updatedAt = new Date().toISOString();
      workspaceByUser.set(userId, ws);
      return res.json({ success: true, syncRevision: ws.syncRevision });
    }
  );

  app.post(
    '/api/db/transactions',
    sessionAuth,
    createBodyValidationMiddleware(createTransactionBodySchema, 'Payload transaksi tidak valid.'),
    createRequireWorkspacePermission('write_transaction', roleResolver),
    (req: AuthenticatedExpressRequest, res) => {
      const userId = String(req.userId || '');
      const ws = workspaceByUser.get(userId) || createInitialWorkspaceState();
      const body = req.body as Record<string, unknown>;
      const incomingTx = (body.transaction || body) as Transaction;
      ws.transactions = [
        incomingTx,
        ...ws.transactions.filter((t) => t.id !== incomingTx.id),
      ];
      if (Array.isArray(body.accounts)) {
        ws.accounts = body.accounts as Account[];
      } else if (incomingTx.accountId && !incomingTx.isAdjustment) {
        const delta =
          incomingTx.type === 'income'
            ? Math.abs(Number(incomingTx.amount) || 0)
            : -Math.abs(Number(incomingTx.amount) || 0);
        ws.accounts = ws.accounts.map((acc) =>
          acc.id === incomingTx.accountId
            ? { ...acc, currentBalance: acc.currentBalance + delta }
            : acc
        );
      }
      ws.syncRevision += 1;
      ws.updatedAt = new Date().toISOString();
      workspaceByUser.set(userId, ws);
      return res.status(201).json({
        success: true,
        syncRevision: ws.syncRevision,
        transaction: incomingTx,
      });
    }
  );

  app.patch(
    '/api/db/transactions/:id',
    sessionAuth,
    createBodyValidationMiddleware(patchTransactionBodySchema, 'Payload ubah transaksi tidak valid.'),
    createRequireWorkspacePermission('write_transaction', roleResolver),
    (req: AuthenticatedExpressRequest, res) => {
      const userId = String(req.userId || '');
      const ws = workspaceByUser.get(userId) || createInitialWorkspaceState();
      const txId = String(req.params.id || '');
      const patch = ((req.body as Record<string, unknown>).transaction || req.body) as Partial<Transaction>;
      ws.transactions = ws.transactions.map((t) => (t.id === txId ? { ...t, ...patch } : t));
      ws.syncRevision += 1;
      ws.updatedAt = new Date().toISOString();
      workspaceByUser.set(userId, ws);
      return res.json({ success: true, syncRevision: ws.syncRevision });
    }
  );

  app.delete(
    '/api/db/transactions/:id',
    sessionAuth,
    createRequireWorkspacePermission('write_transaction', roleResolver),
    (req: AuthenticatedExpressRequest, res) => {
      const userId = String(req.userId || '');
      const ws = workspaceByUser.get(userId) || createInitialWorkspaceState();
      const txId = String(req.params.id || '');
      ws.transactions = ws.transactions.filter((t) => t.id !== txId);
      ws.syncRevision += 1;
      ws.updatedAt = new Date().toISOString();
      workspaceByUser.set(userId, ws);
      return res.json({ success: true, syncRevision: ws.syncRevision });
    }
  );

  if (fs.existsSync(DIST_DIR)) {
    app.use(express.static(DIST_DIR, { maxAge: '1h' }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      return res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  }

  return app;
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]).endsWith(path.join('scripts', 'e2e-express-server.ts'));

if (isDirectRun) {
  const app = createE2eExpressApp();
  app.listen(PORT, HOST, () => {
    console.log(`[E2E Express] Listening on http://${HOST}:${PORT}`);
  });
}
