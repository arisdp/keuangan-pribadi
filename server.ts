import express from "express";
import http from "http";
import path from "path";
import { createServer as createViteServer } from "vite";
import dotenv from "dotenv";
import { apiRouter, ensureTablesExist } from "./src/server/api";
import { formatSafeServerError } from "./src/utils/dbLogger";
import {
  createSlidingWindowRateLimiter,
  extractSessionFromRequest,
  getClientIp,
  isCsrfRequestValid,
} from "./src/server/security";
import { fxRouter } from "./src/server/fxRoutes";
import { aiRouter } from "./src/server/aiRoutes";

dotenv.config();

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
    if (process.env.NODE_ENV === "production") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
      res.setHeader(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; connect-src 'self' https://fonts.googleapis.com https://fonts.gstatic.com; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'self'"
      );
    }
    next();
  });

  app.use(express.json({ limit: "5mb" }));

  // Mount API router
  app.use("/api/db", apiRouter);

  // S4 Hardening: Protect all AI /api/* endpoints (except public health & /api/db routes) with session auth & rate limit
  const aiRateLimiter = createSlidingWindowRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxRequests: 60,
  });
  app.use("/api", (req, res, next) => {
    if (
      req.path === "/health" ||
      req.path.startsWith("/db/") ||
      req.path === "/db"
    ) {
      return next();
    }
    if (!isCsrfRequestValid(req)) {
      return res.status(403).json({
        error: "Permintaan lintas-asal tidak diizinkan.",
        code: "CSRF_CHECK_FAILED",
      });
    }
    const session = extractSessionFromRequest(req);
    if (!session) {
      return res.status(401).json({
        error: "Sesi login diperlukan untuk menggunakan layanan analisis AI.",
        code: "AUTH_SESSION_REQUIRED",
      });
    }
    const decision = aiRateLimiter.check(`ai:${session.userId}:${getClientIp(req)}`);
    if (!decision.allowed) {
      res.setHeader("Retry-After", String(decision.retryAfterSeconds));
      return res.status(429).json({
        error: "Batas permintaan AI sementara tercapai. Silakan coba lagi beberapa menit lagi.",
        retryAfterSeconds: decision.retryAfterSeconds,
      });
    }
    (req as any).userId = session.userId;
    return next();
  });

  // Auto-synchronize PostgreSQL schema and missing columns on server startup
  ensureTablesExist().catch(err => {
    console.error('[Database Migration Startup Error]:', formatSafeServerError(err));
  });

  // API Route - Health Check
  app.get("/api/health", (req, res) => {
    res.json({ status: "ok" });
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
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
