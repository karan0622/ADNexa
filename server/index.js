import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { db, initDatabase } from './db.js';
import { registerAuthRoutes, requireAuth } from './auth.js';
import { registerClientRoutes } from './routes/clients.js';
import { registerProjectRoutes } from './routes/projects.js';
import { registerInvoiceRoutes } from './routes/invoices.js';
import { registerPaymentRoutes } from './routes/payments.js';
import { registerExpenseRoutes } from './routes/expenses.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerAnalyticsRoutes } from './routes/analytics.js';
import { registerSettingsRoutes } from './routes/settings.js';
import { logEvent, requestLogger } from './logger.js';
import { startScheduledBackups } from './backup.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initDatabase();

export function createApp() {
  const app = express();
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

  const allowedOrigin = process.env.ALLOWED_ORIGIN ? process.env.ALLOWED_ORIGIN.split(',').map((s) => s.trim()) : true;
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

  const uploadsDir = path.resolve(__dirname, '../uploads');
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  // Require authentication before serving uploaded receipts, logos, or attachments
  app.use('/uploads', requireAuth, express.static(uploadsDir, { dotfiles: 'deny' }));

  app.get('/api/health', (_req, res) => {
    const check = db.prepare('SELECT 1 AS ok').get();
    res.json({
      ok: check?.ok === 1,
      service: 'ADNEXA Studio OS API',
      timestamp: new Date().toISOString(),
    });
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

  // Centralized error handler (never leaks raw SQLite internal errors or stack traces)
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
      status < 500 && err.message && !String(err.code || '').startsWith('ERR_SQLITE')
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
  const backupTimer = startScheduledBackups();

  const server = app.listen(port, host, () => {
    logEvent('info', 'server_started', { url: `http://${host}:${port}` });
  });

  const shutdown = (signal) => {
    logEvent('info', 'server_shutdown', { signal });
    if (backupTimer) clearInterval(backupTimer);
    server.close(() => {
      try {
        db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
        db.close();
      } catch {}
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}
