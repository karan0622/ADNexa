import { setupProblems } from './config.js';
import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { db, initDatabase } from './db.js';
import { ensureFixedStudioAccount, registerAuthRoutes, requireAuth } from './auth.js';
import { registerClientRoutes } from './routes/clients.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerInvoiceRoutes } from './routes/invoices.js';
import { registerPaymentRoutes } from './routes/payments.js';
import { registerExpenseRoutes } from './routes/expenses.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerAnalyticsRoutes } from './routes/analytics.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { logEvent, requestLogger } from './logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let starting;
/** Tables and the studio account must exist before the first request. A failed start is retried. */
export function ready() {
  starting ??= initDatabase()
    .then(ensureFixedStudioAccount)
    .catch((err) => {
      starting = undefined;
      throw err;
    });
  return starting;
}

/** Express 4 doesn't catch errors from async handlers, so hand them to the error handler. */
function forwardAsyncErrors(app) {
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    const original = app[method].bind(app);
    app[method] = (route, ...handlers) =>
      original(
        route,
        ...handlers.map((h) =>
          typeof h === 'function'
            ? (req, res, next) => Promise.resolve().then(() => h(req, res, next)).catch(next)
            : h
        )
      );
  }
}

export function createApp() {
  const app = express();
  forwardAsyncErrors(app);
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security response headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  const allowedOrigin = process.env.ALLOWED_ORIGIN ? process.env.ALLOWED_ORIGIN.split(',').map((s) => s.trim()) : process.env.NODE_ENV !== 'production';
  app.use(cors({ origin: allowedOrigin, credentials: true }));
  app.use(requestLogger);
  app.use(express.json({ limit: '2mb' }));

  // Malformed JSON body handler -> 400 Bad Request
  app.use((err, _req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Malformed JSON request body.' });
    }
    return next(err);
  });

  app.use(['/api', '/uploads'], async (_req, res, next) => {
    const problems = setupProblems();
    if (problems.length) return res.status(503).json({ error: `Setup isn't finished. ${problems.join(' ')}` });
    try {
      await ready();
      next();
    } catch (err) {
      logEvent('error', 'database_unavailable', { error: err.message, code: err.code || null });
      res.status(503).json({
        error: "Can't reach the database. If Supabase has paused the project, open Supabase and resume it.",
      });
    }
  });

  // Also called once a day by Vercel, which keeps a free Supabase project from pausing
  app.get('/api/health', async (_req, res) => {
    const check = await db.prepare('SELECT 1 AS ok').get();
    res.json({ ok: check?.ok === 1, service: 'ADNEXA Studio OS API', timestamp: new Date().toISOString() });
  });

  registerAuthRoutes(app);
  registerClientRoutes(app, requireAuth);
  registerProjectRoutes(app, requireAuth);
  registerInvoiceRoutes(app, requireAuth);
  registerPaymentRoutes(app, requireAuth);
  registerExpenseRoutes(app, requireAuth);
  registerDashboardRoutes(app, requireAuth);
  registerAnalyticsRoutes(app, requireAuth);
  registerSettingsRoutes(app, requireAuth);

  // Explicit 404 JSON for unknown API routes (never return index.html for /api/*)
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Serve built frontend in production
  const distDir = path.resolve(__dirname, '../dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Centralized error handler (never leaks raw database internal errors or stack traces)
  app.use((err, req, res, _next) => {
    const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
    logEvent('error', 'unhandled_api_error', {
      reqId: req.requestId,
      method: req.method,
      path: req.path,
      status,
      code: err.code || null,
      error: err.message,
    });
    const safeMessage =
      status < 500 && err.message && !String(err.code || '').match(/^[0-9A-Z]{5}$/)
        ? err.message
        : 'An internal server error occurred.';
    res.status(status).json({ error: safeMessage, request_id: req.requestId });
  });

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isMain) {
  const port = parseInt(process.env.PORT || '4000', 10);
  const host = process.env.HOST || '0.0.0.0';
  const app = createApp();

  const server = app.listen(port, host, () => {
    logEvent('info', 'server_started', { url: `http://${host}:${port}` });
  });

  const shutdown = (signal) => {
    logEvent('info', 'server_shutdown', { signal });
    server.close(async () => {
      await db.close().catch(() => {});
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
