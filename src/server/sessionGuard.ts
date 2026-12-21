import type express from 'express';
import { eq } from 'drizzle-orm';
import { db, isDatabaseConfigured } from '../db';
import { users } from '../db/schema';
import { formatSafeServerError } from '../utils/dbLogger';
import {
  buildClearSessionCookieHeader,
  extractSessionFromRequest,
  isCsrfRequestValid,
  isSecureRequest,
  isSessionTokenVersionValid,
  isValidUserId,
  type SessionPayload,
} from './security';

export interface AuthenticatedExpressRequest extends express.Request {
  userId?: string;
  sessionUser?: SessionPayload;
}

export interface TokenVersionLookupResult {
  found: boolean;
  tokenVersion: number;
}

export type TokenVersionLookupFn = (
  userId: string
) => Promise<TokenVersionLookupResult | null>;

/**
 * Queries the current `tokenVersion` for a user from PostgreSQL.
 * Returns `null` when database lookup is temporarily unavailable (e.g., initial bootstrap).
 */
export async function lookupUserTokenVersionFromDb(
  userId: string
): Promise<TokenVersionLookupResult | null> {
  if (!isDatabaseConfigured) return null;
  try {
    const rows = await db
      .select({ tokenVersion: users.tokenVersion })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    if (rows.length === 0) {
      return { found: false, tokenVersion: 0 };
    }
    return { found: true, tokenVersion: Number(rows[0].tokenVersion ?? 0) };
  } catch (err: unknown) {
    console.warn(
      '[Auth Middleware] tokenVersion check deferred:',
      formatSafeServerError(err).code
    );
    return null;
  }
}

export interface SessionAuthMiddlewareOptions {
  authRequiredMessage: string;
  skipPath?: (req: express.Request) => boolean;
  lookupTokenVersion?: TokenVersionLookupFn;
  rejectMissingUser?: boolean;
  afterAuthenticated?: (
    req: AuthenticatedExpressRequest,
    res: express.Response
  ) => boolean | Promise<boolean>;
}

/**
 * Shared authentication + CSRF + `tokenVersion` revocation middleware used across
 * `/api/db/*`, `/api/ai/*`, and `/api/fx/*` so password resets & revocations take
 * effect immediately on every protected route.
 */
export function createSessionAuthMiddleware(
  options: SessionAuthMiddlewareOptions
): express.RequestHandler {
  const lookupFn = options.lookupTokenVersion ?? lookupUserTokenVersionFromDb;

  return async (req: AuthenticatedExpressRequest, res: express.Response, next: express.NextFunction) => {
    if (options.skipPath && options.skipPath(req)) {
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
        error: options.authRequiredMessage,
        code: 'AUTH_SESSION_REQUIRED',
      });
    }

    const tvCheck = await lookupFn(session.userId);
    if (tvCheck) {
      if (options.rejectMissingUser && !tvCheck.found) {
        res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
        return res.status(401).json({
          error: 'Akun sesi tidak lagi aktif. Silakan login kembali.',
          code: 'AUTH_SESSION_REQUIRED',
        });
      }
      if (tvCheck.found && !isSessionTokenVersionValid(session.tv, tvCheck.tokenVersion)) {
        res.setHeader('Set-Cookie', buildClearSessionCookieHeader(isSecureRequest(req)));
        return res.status(401).json({
          error: 'Sesi login telah dicabut karena perubahan kata sandi. Silakan login kembali.',
          code: 'SESSION_REVOKED',
        });
      }
    }

    req.userId = session.userId;
    req.sessionUser = session;

    if (options.afterAuthenticated) {
      const proceed = await options.afterAuthenticated(req, res);
      if (!proceed) return;
    }

    return next();
  };
}
