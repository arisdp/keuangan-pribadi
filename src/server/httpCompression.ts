import type express from 'express';
import zlib from 'node:zlib';

const DEFAULT_THRESHOLD_BYTES = 1024;

export type SupportedCompressionEncoding = 'br' | 'gzip';

export function selectCompressionEncoding(
  acceptEncodingHeader: string | string[] | undefined
): SupportedCompressionEncoding | null {
  const raw = Array.isArray(acceptEncodingHeader)
    ? acceptEncodingHeader.join(',')
    : String(acceptEncodingHeader || '');
  if (!raw) return null;

  const lower = raw.toLowerCase();
  if (/\bbr\b/.test(lower) && !/\bbr\s*;\s*q\s*=\s*0(\.0+)?\b/.test(lower)) {
    return 'br';
  }
  if (/\bgzip\b/.test(lower) && !/\bgzip\s*;\s*q\s*=\s*0(\.0+)?\b/.test(lower)) {
    return 'gzip';
  }
  return null;
}

export function isCompressibleContentType(
  contentType: string | number | string[] | undefined
): boolean {
  if (!contentType) return false;
  const raw = Array.isArray(contentType) ? contentType.join(';') : String(contentType);
  const mime = raw.split(';')[0].trim().toLowerCase();
  if (!mime) return false;
  if (mime.startsWith('text/')) return true;
  if (mime === 'application/json' || mime.endsWith('+json')) return true;
  if (mime === 'application/javascript' || mime === 'application/x-javascript') return true;
  if (mime === 'image/svg+xml' || mime === 'application/xml' || mime.endsWith('+xml')) {
    return true;
  }
  return false;
}

export function getProductionCspHeader(): string {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com",
    "worker-src 'self' blob:",
    "frame-src 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');
}

export function getStaticAssetCacheControl(filePath: string): string {
  const normalized = String(filePath || '').replace(/\\/g, '/').toLowerCase();
  if (
    normalized.endsWith('/index.html') ||
    normalized === 'index.html' ||
    normalized.endsWith('/sw.js') ||
    normalized === 'sw.js' ||
    normalized.endsWith('/manifest.webmanifest') ||
    normalized.endsWith('/manifest.json')
  ) {
    return 'no-cache';
  }
  if (normalized.includes('/assets/') || normalized.startsWith('assets/')) {
    return 'public, max-age=31536000, immutable';
  }
  return 'public, max-age=3600';
}

function appendVaryAcceptEncoding(res: express.Response): void {
  const current = res.getHeader('Vary');
  if (!current) {
    res.setHeader('Vary', 'Accept-Encoding');
    return;
  }
  const existingStr = Array.isArray(current) ? current.join(', ') : String(current);
  if (!/\baccept-encoding\b/i.test(existingStr)) {
    res.setHeader('Vary', `${existingStr}, Accept-Encoding`);
  }
}

function weakenEtagIfStrong(res: express.Response): void {
  const etag = res.getHeader('ETag');
  if (typeof etag === 'string' && etag.startsWith('"')) {
    res.setHeader('ETag', `W/${etag}`);
  }
}

function toChunkBuffer(chunk: unknown, encoding?: BufferEncoding): Buffer {
  if (Buffer.isBuffer(chunk)) return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk);
  return Buffer.from(String(chunk), encoding || 'utf8');
}

/**
 * Zero-dependency Node zlib Brotli/Gzip response compression middleware for Express.
 * Compresses text, JSON, JS, CSS, and SVG payloads at or above `thresholdBytes`.
 */
export function createHttpCompressionMiddleware(options?: {
  thresholdBytes?: number;
}): express.RequestHandler {
  const thresholdBytes = Math.max(0, options?.thresholdBytes ?? DEFAULT_THRESHOLD_BYTES);

  return (req, res, next) => {
    if (req.method === 'HEAD') {
      return next();
    }

    const chosenEncoding = selectCompressionEncoding(req.headers['accept-encoding']);
    if (!chosenEncoding) {
      return next();
    }

    const originalWrite = res.write.bind(res);
    const originalEnd = res.end.bind(res);
    const bufferedChunks: Buffer[] = [];
    let bypassed = false;

    const shouldBypass = (): boolean => {
      if (res.headersSent) return true;
      if (res.statusCode === 204 || res.statusCode === 304) return true;
      if (res.getHeader('Content-Encoding')) return true;
      if (!isCompressibleContentType(res.getHeader('Content-Type'))) return true;
      return false;
    };

    const flushBypassedChunks = () => {
      for (const chunk of bufferedChunks) {
        originalWrite(chunk);
      }
      bufferedChunks.length = 0;
    };

    type RawWriteFn = (
      chunk: unknown,
      encodingOrCb?: BufferEncoding | ((error?: Error | null) => void),
      cb?: (error?: Error | null) => void
    ) => boolean;
    type RawEndFn = (
      chunk?: unknown,
      encodingOrCb?: BufferEncoding | (() => void),
      cb?: () => void
    ) => express.Response;

    const rawOriginalWrite = originalWrite as unknown as RawWriteFn;
    const rawOriginalEnd = originalEnd as unknown as RawEndFn;
    const writableRes = res as unknown as {
      write: RawWriteFn;
      end: RawEndFn;
    };

    writableRes.write = (
      chunk: unknown,
      encodingOrCb?: BufferEncoding | ((error?: Error | null) => void),
      cb?: (error?: Error | null) => void
    ): boolean => {
      if (bypassed) {
        return rawOriginalWrite(chunk, encodingOrCb, cb);
      }
      if (shouldBypass()) {
        bypassed = true;
        flushBypassedChunks();
        return rawOriginalWrite(chunk, encodingOrCb, cb);
      }
      const enc = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
      if (chunk !== undefined && chunk !== null) {
        bufferedChunks.push(toChunkBuffer(chunk, enc));
      }
      const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;
      if (callback) callback(null);
      return true;
    };

    writableRes.end = (
      chunk?: unknown,
      encodingOrCb?: BufferEncoding | (() => void),
      cb?: () => void
    ): express.Response => {
      if (bypassed) {
        return rawOriginalEnd(chunk, encodingOrCb, cb);
      }

      const enc = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
      const doneCb = typeof encodingOrCb === 'function' ? encodingOrCb : cb;

      if (chunk !== undefined && chunk !== null && typeof chunk !== 'function') {
        bufferedChunks.push(toChunkBuffer(chunk, enc));
      }

      const fullBody =
        bufferedChunks.length === 0
          ? Buffer.alloc(0)
          : bufferedChunks.length === 1
            ? bufferedChunks[0]
            : Buffer.concat(bufferedChunks);
      bufferedChunks.length = 0;

      if (shouldBypass() || fullBody.length < thresholdBytes) {
        bypassed = true;
        return rawOriginalEnd(fullBody, doneCb);
      }

      try {
        const compressed =
          chosenEncoding === 'br'
            ? zlib.brotliCompressSync(fullBody, {
                params: {
                  [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
                },
              })
            : zlib.gzipSync(fullBody, { level: 6 });

        appendVaryAcceptEncoding(res);
        weakenEtagIfStrong(res);
        res.setHeader('Content-Encoding', chosenEncoding);
        res.setHeader('Content-Length', String(compressed.length));
        bypassed = true;
        return rawOriginalEnd(compressed, doneCb);
      } catch {
        bypassed = true;
        return rawOriginalEnd(fullBody, doneCb);
      }
    };

    return next();
  };
}
