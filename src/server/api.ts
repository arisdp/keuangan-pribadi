import express from 'express';
import { publicDbConnectionMetadata, isDatabaseConfigured } from '../db';
import { formatSafeServerError } from '../utils/dbLogger';
import { createSessionAuthMiddleware } from './sessionGuard';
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
apiRouter.use(
  createSessionAuthMiddleware({
    authRequiredMessage:
      'Sesi login Anda telah berakhir atau tidak valid. Silakan login kembali.',
    skipPath: (req) => req.path.startsWith('/auth/') || req.path === '/health',
  })
);

// Selective-domain state sync, transaction CRUD, and out-of-band receipt storage routes
apiRouter.use(syncRouter);
apiRouter.use(transactionRouter);
apiRouter.use(receiptRouter);
