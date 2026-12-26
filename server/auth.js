import crypto from 'node:crypto';
import { db, withTransaction } from './db.js';
import { logActivity } from './financials.js';

const SESSION_DAYS = 14;
const FIXED_USERNAME = 'adnexa.studio';
const FIXED_PASSWORD = process.env.ADNEXA_ADMIN_PASSWORD || 'startup@1';

// Sliding-window login rate limiter (15 failed attempts per 15 min per IP)
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILURES = parseInt(process.env.ADNEXA_LOGIN_MAX_ATTEMPTS || '15', 10);

function getClientIp(req) {
  // Uses the address the hosting proxy saw. The raw header can be faked to dodge the login limit.
  return req.ip || 'local';
}

// Kept in the database because each request may be served by a different server instance
async function checkLoginRateLimit(ip) {
  const now = Date.now();
  await db.prepare('DELETE FROM login_failures WHERE failed_at < ?').run(now - LOGIN_WINDOW_MS);
  const { count, oldest } = await db
    .prepare('SELECT COUNT(*) AS count, MIN(failed_at) AS oldest FROM login_failures WHERE ip = ?')
    .get(ip);
  if (count < LOGIN_MAX_FAILURES) return { blocked: false, retrySec: 0 };
  return { blocked: true, retrySec: Math.ceil((LOGIN_WINDOW_MS - (now - oldest)) / 1000) };
}

async function recordLoginFailure(ip) {
  await db.prepare('INSERT INTO login_failures (ip, failed_at) VALUES (?, ?)').run(ip, Date.now());
}

async function clearLoginFailures(ip) {
  await db.prepare('DELETE FROM login_failures WHERE ip = ?').run(ip);
}

export async function resetLoginRateLimiter() {
  await db.prepare('DELETE FROM login_failures').run();
}

export async function pruneExpiredSessions() {
  await db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(new Date().toISOString());
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

/**
 * Ensures the single fixed ADNEXA Studio login account exists in the database.
 */
export async function ensureFixedStudioAccount() {
  const existing = await db
    .prepare('SELECT * FROM profiles WHERE lower(email) = ?')
    .get(FIXED_USERNAME);

  if (existing) {
    // Keep password hash aligned with the configured fixed password
    if (!verifyPassword(FIXED_PASSWORD, existing.password_hash)) {
      await db.prepare("UPDATE profiles SET password_hash = ?, updated_at = adnexa_now() WHERE id = ?").run(
        hashPassword(FIXED_PASSWORD),
        existing.id
      );
      // A changed password signs out every device
      await db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
    }
    const settings = await db
      .prepare('SELECT id FROM business_settings WHERE agency_id = ?')
      .get(existing.agency_id);
    if (!settings) {
      await db.prepare(
        `INSERT INTO business_settings (
           id, agency_id, business_name, tagline, email, gst_registered, default_tax_rate,
           invoice_prefix, invoice_format, currency, currency_symbol, fy_start_month
         ) VALUES (?, ?, 'ADNEXA®', 'Creative & Advertising Studio', '', 0, 0, 'ADNEXA', '{PREFIX}/{FY}/{SEQ}', 'INR', '₹', 4)`
      ).run(crypto.randomUUID(), existing.agency_id);
    }
    return existing;
  }

  return await withTransaction(async () => {
    const userId = crypto.randomUUID();
    const agencyId = crypto.randomUUID();
    const passwordHash = hashPassword(FIXED_PASSWORD);

    await db.prepare(
      `INSERT INTO profiles (id, agency_id, email, password_hash, full_name, role)
       VALUES (?, ?, ?, ?, 'ADNEXA Studio', 'owner')`
    ).run(userId, agencyId, FIXED_USERNAME, passwordHash);

    await db.prepare(
      `INSERT INTO business_settings (
         id, agency_id, business_name, tagline, email, gst_registered, default_tax_rate,
         invoice_prefix, invoice_format, currency, currency_symbol, fy_start_month
       ) VALUES (?, ?, 'ADNEXA®', 'Creative & Advertising Studio', '', 0, 0, 'ADNEXA', '{PREFIX}/{FY}/{SEQ}', 'INR', '₹', 4)`
    ).run(crypto.randomUUID(), agencyId);

    await logActivity(agencyId, userId, 'workspace', agencyId, 'created', 'Initialized ADNEXA Studio OS workspace');
    return await db.prepare('SELECT * FROM profiles WHERE id = ?').get(userId);
  });
}

function parseCookies(cookieHeader = '') {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) {
      const k = part.slice(0, idx).trim();
      const v = decodeURIComponent(part.slice(idx + 1).trim());
      out[k] = v;
    }
  }
  return out;
}

export function extractToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  const cookies = parseCookies(req.headers.cookie || '');
  return cookies.adnexa_session || null;
}

export async function createSession(userId, agencyId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000).toISOString();
  await db.prepare(
    'INSERT INTO sessions (token, user_id, agency_id, expires_at) VALUES (?, ?, ?, ?)'
  ).run(token, userId, agencyId, expiresAt);
  return { token, expiresAt };
}

export function setSessionCookie(res, token) {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const secureFlag = process.env.NODE_ENV === 'production' && process.env.ADNEXA_INSECURE_COOKIE !== '1' ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `adnexa_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secureFlag}`
  );
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'adnexa_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

export async function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  const row = await db
    .prepare(
      `SELECT s.token, s.expires_at, p.id, p.agency_id, p.email, p.full_name, p.role, p.avatar_url
       FROM sessions s
       JOIN profiles p ON p.id = s.user_id
       WHERE s.token = ?`
    )
    .get(token);

  if (!row) {
    return res.status(401).json({ error: 'Invalid or expired session' });
  }
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return res.status(401).json({ error: 'Session expired. Please sign in again.' });
  }

  req.user = {
    id: row.id,
    agency_id: row.agency_id,
    email: row.email,
    full_name: row.full_name,
    role: row.role,
    avatar_url: row.avatar_url,
    token: row.token,
  };
  next();
}

export function registerAuthRoutes(app) {
  app.get('/api/auth/status', (_req, res) => {
    res.json({ hasUsers: true, signupEnabled: false });
  });

  app.post('/api/auth/register', (_req, res) => {
    res.status(403).json({ error: 'Account registration is disabled. Sign in with your studio credentials.' });
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const ip = getClientIp(req);
      const rl = await checkLoginRateLimit(ip);
      if (rl.blocked) {
        res.setHeader('Retry-After', String(rl.retrySec));
        return res.status(429).json({
          error: `Too many failed login attempts. Please try again in ${Math.ceil(rl.retrySec / 60)} minute(s).`,
        });
      }

      const { username, email, password } = req.body || {};
      const cleanId = String(username || email || '').trim().toLowerCase();
      if (!cleanId || !password) {
        return res.status(400).json({ error: 'Username and password are required.' });
      }

      const user = await db.prepare('SELECT * FROM profiles WHERE lower(email) = ?').get(cleanId);
      if (!user || !verifyPassword(String(password), user.password_hash)) {
        await recordLoginFailure(ip);
        return res.status(401).json({ error: 'Invalid username or password.' });
      }

      await clearLoginFailures(ip);
      await pruneExpiredSessions();
      const session = await createSession(user.id, user.agency_id);
      setSessionCookie(res, session.token);

      res.json({
        user: {
          id: user.id,
          agency_id: user.agency_id,
          email: user.email,
          full_name: user.full_name,
          role: user.role,
          avatar_url: user.avatar_url,
        },
        token: session.token,
      });
    } catch (err) {
      console.error('Login error:', err);
      res.status(500).json({ error: 'Login failed.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    const token = extractToken(req);
    if (token) {
      await db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    }
    clearSessionCookie(res);
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    const { token: _t, ...user } = req.user;
    res.json({ user });
  });

  app.patch('/api/auth/profile', requireAuth, async (req, res) => {
    const { full_name, avatar_url } = req.body || {};
    const name = String(full_name || req.user.full_name).trim();
    await db.prepare(
      `UPDATE profiles SET full_name = ?, avatar_url = ?, updated_at = adnexa_now() WHERE id = ?`
    ).run(name, avatar_url ?? req.user.avatar_url, req.user.id);

    const updated = await db
      .prepare('SELECT id, agency_id, email, full_name, role, avatar_url FROM profiles WHERE id = ?')
      .get(req.user.id);
    res.json({ user: updated });
  });
}
