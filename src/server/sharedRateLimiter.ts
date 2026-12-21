import { isDatabaseConfigured, pool } from '../db';
import { createSlidingWindowRateLimiter } from './security';

export interface SharedRateLimitDecision {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
  backend: 'postgres' | 'memory';
}

export interface RateLimitQueryResult {
  rows: Array<{
    request_count?: number | string;
    window_start_ms?: number | string;
  }>;
}

export type RateLimitQueryExecutor = (
  sqlText: string,
  params: ReadonlyArray<unknown>
) => Promise<RateLimitQueryResult>;

export interface SharedRateLimiterOptions {
  windowMs: number;
  maxRequests: number;
  /** Optional custom SQL executor (defaults to PostgreSQL `pool.query`). */
  queryFn?: RateLimitQueryExecutor;
  /** Override whether PostgreSQL backend should be attempted. */
  isDbReady?: () => boolean;
  /** Optional clock provider for deterministic tests. */
  nowFn?: () => number;
}

const ATOMIC_UPSERT_BUCKET_SQL = `
  INSERT INTO rate_limit_buckets (bucket_key, window_start_ms, request_count, updated_at)
  VALUES ($1, $2, 1, NOW())
  ON CONFLICT (bucket_key) DO UPDATE SET
    window_start_ms = CASE
      WHEN ($2 - rate_limit_buckets.window_start_ms) >= $3 THEN $2
      ELSE rate_limit_buckets.window_start_ms
    END,
    request_count = CASE
      WHEN ($2 - rate_limit_buckets.window_start_ms) >= $3 THEN 1
      ELSE rate_limit_buckets.request_count + 1
    END,
    updated_at = NOW()
  RETURNING request_count, window_start_ms
`;

const PRUNE_EXPIRED_BUCKETS_SQL = `
  DELETE FROM rate_limit_buckets
  WHERE ($1 - window_start_ms) >= $2
`;

/**
 * Shared PostgreSQL-backed rate limiter designed to survive process restarts
 * and coordinate limits across multiple serverless / container instances.
 * Falls back transparently to an in-memory sliding-window limiter if PostgreSQL
 * is not configured or temporarily unavailable.
 */
export function createSharedRateLimiter(options: SharedRateLimiterOptions) {
  const windowMs = Math.max(1_000, Math.floor(options.windowMs));
  const maxRequests = Math.max(1, Math.floor(options.maxRequests));
  const fallbackLimiter = createSlidingWindowRateLimiter({ windowMs, maxRequests });
  const nowFn = options.nowFn ?? (() => Date.now());
  const isDbReady = options.isDbReady ?? (() => isDatabaseConfigured);
  const queryFn: RateLimitQueryExecutor =
    options.queryFn ?? ((text, params) => pool.query(text, [...params]));

  let lastPruneMs = 0;

  return {
    async check(rawKey: string): Promise<SharedRateLimitDecision> {
      const key = String(rawKey || 'anonymous').slice(0, 200);
      const now = nowFn();

      if (isDbReady()) {
        try {
          const result = await queryFn(ATOMIC_UPSERT_BUCKET_SQL, [key, now, windowMs]);
          const row = result.rows?.[0];
          const count = Number(row?.request_count ?? 1);
          const windowStart = Number(row?.window_start_ms ?? now);

          // Opportunistic periodic cleanup of stale buckets (at most once every 5 minutes)
          if (now - lastPruneMs >= 5 * 60 * 1000) {
            lastPruneMs = now;
            void queryFn(PRUNE_EXPIRED_BUCKETS_SQL, [now, Math.max(windowMs * 2, 60 * 60 * 1000)]).catch(
              () => {
                // Best-effort housekeeping only
              }
            );
          }

          if (count > maxRequests) {
            const elapsed = Math.max(0, now - windowStart);
            const retryAfterMs = Math.max(1_000, windowMs - elapsed);
            return {
              allowed: false,
              retryAfterSeconds: Math.ceil(retryAfterMs / 1000),
              remaining: 0,
              backend: 'postgres',
            };
          }

          return {
            allowed: true,
            retryAfterSeconds: 0,
            remaining: Math.max(0, maxRequests - count),
            backend: 'postgres',
          };
        } catch {
          // Seamless fallback to in-memory limiter if DB is temporarily unreachable or table is initializing
        }
      }

      const memDecision = fallbackLimiter.check(key, now);
      return {
        allowed: memDecision.allowed,
        retryAfterSeconds: memDecision.retryAfterSeconds,
        remaining: memDecision.remaining,
        backend: 'memory',
      };
    },
  };
}
