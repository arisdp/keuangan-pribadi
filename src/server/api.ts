import express from 'express';
import { db, publicDbConnectionMetadata, isDatabaseConfigured } from '../db';
import { eq } from 'drizzle-orm';
import { users } from '../db/schema';
import { formatSafeServerError } from '../utils/dbLogger';
import {
  buildClearSessionCookieHeader,
  extractSessionFromRequest,
  isCsrfRequestValid,
  isSecureRequest,
  isSessionTokenVersionValid,
  isValidUserId,
} from './security';
import { ensureTablesExist, ensureUserExists, fixFkConstraints } from './schemaMigration';
import { authRouter } from './authRoutes';
import { syncRouter } from './syncRoutes';
import { transactionRouter } from './transactionRoutes';
import { receiptRouter } from './receiptRoutes';

export { ensureTablesExist, ensureUserExists, fixFkConstraints };

export const apiRouter = express.Router();

// Trigger non-blocking schema check on startup
ensureTablesExist().catch((err) => {
  console.error('[DB Startup] Error running ensureTablesExist:', formatSafeServerError(err));
});

// Fast-fail if PostgreSQL connection URL is not configured
apiRouter.use((req, res, next) => {
  if (req.path === '/health') {
    return next();
  }
  if (!isDatabaseConfigured) {
    return res.status(503).json({
      success: false,
      error: 'Database PostgreSQL belum dikonfigurasi',
      details: 'Silakan tambahkan konfigurasi database pada environment/Secrets server.',
      connection: publicDbConnectionMetadata,
    });
  }
  return next();
});

// Public + self-guarded auth & diagnostic endpoints
apiRouter.use(authRouter);

// Strict authentication + tokenVersion revocation + CSRF middleware for all data routes
apiRouter.use(async (req, res, next) => {
  if (req.path.startsWith('/auth/') || req.path === '/health') {
    return next();
  }

  if (!isCsrfRequestValid(req)) {
    return res.status(403).json({
      error: 'Permintaan lintas-asal tidak diizinkan.',
      code: 'CSRF_CHECK_FAILED',
    });
  }

  const session = extractSessionFromRequest(req);
  if (!session || !isValidUserId(session.userId)) {
    return res.status(401).json({
      error: 'Sesi login Anda telah berakhir atau tidak valid. Silakan login kembali.',
      code: 'AUTH_SESSION_REQUIRED',
    });
  }

  try {
    const userRows = await db
      .select({ tokenVersion: users.tokenVersion })
      .from(users)
      .where(eq(users.id, session.userId))
      .limit(1);

    if (userRows.length > 0 && !isSessionTokenVersionValid(session.tv, userRows[0].tokenVersion)) {
      res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
      return res.status(401).json({
        error: 'Sesi login telah dicabut karena perubahan kata sandi. Silakan login kembali.',
        code: 'SESSION_REVOKED',
      });
    }
  } catch (err) {
    // Allow schema migration bootstrap to run cleanly if token_version column is still migrating
    console.warn('[Auth Middleware] tokenVersion check deferred:', formatSafeServerError(err).code);
  }

  (req as any).userId = session.userId;
  (req as any).sessionUser = session;
  return next();
});

// Selective-domain state sync, transaction CRUD, and out-of-band receipt storage routes
apiRouter.use(syncRouter);
apiRouter.use(transactionRouter);
apiRouter.use(receiptRouter);
