import crypto from 'node:crypto';

const SILENT = process.env.ADNEXA_SILENT_LOGS === '1';

export function logEvent(level, message, meta = {}) {
  if (SILENT && level === 'info') return;
  const entry = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...meta,
  };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else if (level === 'warn') {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function requestLogger(req, res, next) {
  const reqId = req.headers['x-request-id'] || crypto.randomUUID().slice(0, 12);
  req.requestId = String(reqId);
  res.setHeader('X-Request-Id', req.requestId);

  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - start) / 1e6;
    const status = res.statusCode;
    const level = status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info';
    if (req.path.startsWith('/api')) {
      logEvent(level, 'http_request', {
        reqId: req.requestId,
        method: req.method,
        path: req.path,
        status,
        durationMs: Math.round(durationMs * 100) / 100,
        agencyId: req.user?.agency_id || null,
      });
    }
  });
  next();
}
