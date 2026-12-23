import crypto from 'node:crypto';
import type express from 'express';

export const REQUEST_ID_HEADER = 'X-Request-Id';

const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;

export interface CorrelatedExpressRequest extends express.Request {
  requestId?: string;
}

/**
 * Accepts an inbound caller-provided correlation ID only when it matches a safe
 * ASCII token format (8-64 chars) to prevent log/header injection; otherwise generates
 * a fresh UUIDv4.
 */
export function resolveSafeRequestId(rawHeader: string | string[] | undefined): string {
  const candidate = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (SAFE_REQUEST_ID_RE.test(trimmed)) {
      return trimmed;
    }
  }
  return crypto.randomUUID();
}

/**
 * Attaches a unique correlation `X-Request-Id` to every Express request and response
 * so client-side error logs can be matched 1-to-1 with server logs.
 */
export function createRequestIdMiddleware(): express.RequestHandler {
  return (req: CorrelatedExpressRequest, res: express.Response, next: express.NextFunction) => {
    const requestId = resolveSafeRequestId(req.headers['x-request-id']);
    req.requestId = requestId;
    res.setHeader(REQUEST_ID_HEADER, requestId);
    next();
  };
}
