import express from "express";
import http from "http";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import { apiRouter, ensureTablesExist } from "./src/server/api";
import { pool, isDatabaseConfigured } from "./src/db";
import { formatSafeServerError } from "./src/utils/dbLogger";
import { getClientIp } from "./src/server/security";
import { createSharedRateLimiter } from "./src/server/sharedRateLimiter";
import { createSessionAuthMiddleware } from "./src/server/sessionGuard";
import { fxRouter } from "./src/server/fxRoutes";
import { aiRouter } from "./src/server/aiRoutes";
import {
  createHttpCompressionMiddleware,
  getProductionCspHeader,
  getStaticAssetCacheControl,
} from "./src/server/httpCompression";
import { createRequestIdMiddleware } from "./src/server/requestContext";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(createRequestIdMiddleware());
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (process.env.NODE_ENV === "production") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
      res.setHeader("Content-Security-Policy", getProductionCspHeader());
    }
    next();
  });

  app.use(createHttpCompressionMiddleware());
  app.use(express.json({ limit: "5mb" }));

  // Mount API router
  app.use("/api/db", apiRouter);

  // S4 Hardening: Protect all AI & FX /api/* endpoints (except public health & /api/db routes)
  // with CSRF validation, session auth, DB tokenVersion revocation check, and per-user rate limit.
  const aiRateLimiter = createSharedRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 60,
  });
  app.use(
    "/api",
    createSessionAuthMiddleware({
      authRequiredMessage:
        "Sesi login diperlukan untuk menggunakan layanan analisis AI.",
      skipPath: (req) =>
        req.path === "/health" ||
        req.path === "/ready" ||
        req.path === "/client-error" ||
        req.path.startsWith("/db/") ||
        req.path === "/db",
      rejectMissingUser: true,
      afterAuthenticated: async (req, res) => {
        const decision = await aiRateLimiter.check(
          `ai:${req.userId || "anon"}:${getClientIp(req)}`
        );
        if (!decision.allowed) {
          res.setHeader("Retry-After", String(decision.retryAfterSeconds));
          res.status(429).json({
            error:
              "Batas permintaan AI sementara tercapai. Silakan coba lagi beberapa menit lagi.",
            retryAfterSeconds: decision.retryAfterSeconds,
          });
          return false;
        }
        return true;
      },
    })
  );

  // Auto-synchronize PostgreSQL schema and missing columns on server startup
  ensureTablesExist().catch(err => {
    console.error('[Database Migration Startup Error]:', formatSafeServerError(err));
  });

  // API Route - Liveness & Deep Readiness Health Check
  app.get("/api/health", async (req, res) => {
    const deep = req.query.deep === "1" || req.query.deep === "true";
    if (!deep) {
      return res.json({ status: "ok", timestamp: new Date().toISOString() });
    }
    if (!isDatabaseConfigured) {
      return res.status(503).json({ status: "degraded", db: "unconfigured" });
    }
    try {
      await Promise.race([
        pool.query("SELECT 1"),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("DB readiness timeout")), 2500)
        ),
      ]);
      return res.json({ status: "ok", db: "connected", timestamp: new Date().toISOString() });
    } catch {
      return res.status(503).json({ status: "degraded", db: "unreachable" });
    }
  });

  app.get("/api/ready", async (_req, res) => {
    if (!isDatabaseConfigured) {
      return res.status(503).json({ status: "degraded", db: "unconfigured" });
    }
    try {
      await Promise.race([
        pool.query("SELECT 1"),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("DB readiness timeout")), 2500)
        ),
      ]);
      return res.json({ status: "ready", db: "connected" });
    } catch {
      return res.status(503).json({ status: "degraded", db: "unreachable" });
    }
  });

  // API Route - Sanitized Client Runtime Error Telemetry (no PII / no financial payloads)
  const clientErrorRateLimiter = createSharedRateLimiter({
    windowMs: 5 * 60 * 1000,
    maxRequests: 20,
  });

  app.post("/api/client-error", async (req, res) => {
    const decision = await clientErrorRateLimiter.check(`client-err:${getClientIp(req)}`);
    if (!decision.allowed) {
      return res.status(429).end();
    }
    const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
    const errorName = String(body.name || "ClientError").slice(0, 80);
    const section = String(body.section || "unknown").slice(0, 80);
    const message = String(body.message || "").slice(0, 240);
    console.error(`[ClientTelemetry] section=${section} name=${errorName} msg=${message}`);
    return res.status(204).end();
  });

  // API Route - Live Valas FX Rates (modular router)
  app.use("/api", fxRouter);

  // API Routes - Gemini AI Financial Analysis & Insights (modular router)
  app.use("/api", aiRouter);

  const httpServer = http.createServer(app);

  // Vite integration
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: false,
        ws: false,
      },
      appType: "spa",
    });

    // Serve a zero-WebSocket @vite/client shim so CSS injection and module hot context work
    // without triggering failing HMR WebSocket connections behind the preview reverse proxy.
    app.get("/@vite/client", (_req, res) => {
      res.setHeader("Content-Type", "application/javascript; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.send(`
const sheetsMap = new Map();

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptDeps() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url, queryToInject) {
  if (typeof url !== 'string' || (url[0] !== '.' && url[0] !== '/')) {
    return url;
  }
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}

export class ErrorOverlay extends (typeof HTMLElement !== 'undefined' ? HTMLElement : Object) {}
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          res.setHeader("Cache-Control", getStaticAssetCacheControl(filePath));
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });

  let isShuttingDown = false;
  const gracefulShutdown = (signal: string) => {
    if (isShuttingDown) return;
    isShuttingDown = true;
    console.log(`[Server] Received ${signal}. Closing HTTP server and PostgreSQL pool...`);

    const forceTimer = setTimeout(() => {
      console.error("[Server] Forced exit after 10s shutdown timeout.");
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    httpServer.close(async () => {
      try {
        if (isDatabaseConfigured) {
          await pool.end();
        }
        console.log("[Server] Graceful shutdown completed.");
        process.exit(0);
      } catch (err) {
        console.error("[Server] Error closing DB pool during shutdown:", formatSafeServerError(err));
        process.exit(1);
      }
    });
  };

  process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
  process.on("SIGINT", () => gracefulShutdown("SIGINT"));
}

startServer();
