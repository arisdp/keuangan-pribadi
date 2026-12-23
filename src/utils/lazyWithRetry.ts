import { ComponentType, lazy, LazyExoticComponent } from 'react';

const CHUNK_RELOAD_GUARD_KEY = 'nw_lazy_chunk_reloaded_at';

export function isDynamicImportError(error: unknown): boolean {
  const errMessage =
    error && typeof error === 'object' && 'message' in error
      ? (error as { message?: unknown }).message
      : undefined;
  const msg = String(errMessage || error || '');
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /Loading chunk .* failed/i.test(msg) ||
    /ChunkLoadError/i.test(msg)
  );
}

/**
 * Wraps React.lazy with automatic transient retries and a single guarded page reload
 * when Vite dev server restarts or a new deployment invalidates cached chunk URLs.
 */
export function lazyWithRetry<P extends object = Record<string, never>>(
  importer: () => Promise<{ default: ComponentType<P> }>,
  retries = 2,
  retryDelayMs = 400
): LazyExoticComponent<ComponentType<P>> {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const mod = await importer();
        try {
          window.sessionStorage.removeItem(CHUNK_RELOAD_GUARD_KEY);
        } catch {
          // Ignore sessionStorage restrictions
        }
        return mod;
      } catch (err) {
        lastError = err;
        if (!isDynamicImportError(err) || attempt === retries) {
          break;
        }
        await new Promise((resolve) => window.setTimeout(resolve, retryDelayMs * (attempt + 1)));
      }
    }

    if (isDynamicImportError(lastError) && typeof window !== 'undefined') {
      try {
        const lastReloadRaw = window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
        const lastReloadAt = lastReloadRaw ? Number(lastReloadRaw) : 0;
        if (!lastReloadAt || Date.now() - lastReloadAt > 15_000) {
          window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(Date.now()));
          window.location.reload();
          // Keep Suspense pending while browser reloads so ErrorBoundary doesn't flash
          return new Promise<{ default: ComponentType<P> }>(() => {});
        }
      } catch {
        // Fall through to ErrorBoundary if sessionStorage is unavailable
      }
    }

    throw lastError;
  });
}
