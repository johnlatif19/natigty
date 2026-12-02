const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { query } = require('./db');
const { parseCookies, enforceCsrf, issueToken, setCsrfCookie, clearCsrfCookie, getCsrfToken } = require('./csrf');
const logger = require('./logger');

const SESSION_COOKIE = process.env.SESSION_COOKIE_NAME || 'netigty_session';
const SESSION_TTL_SECONDS = Number(process.env.SESSION_TTL_SECONDS || 60 * 60 * 8);
const SESSION_TTL_MS = SESSION_TTL_SECONDS * 1000;

function b64(buf) {
  return Buffer.from(buf).toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function unb64(str) {
  const pad = 4 - (str.length % 4);
  const padded = pad === 4 ? str : str + '='.repeat(pad);
  return Buffer.from(padded.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET missing or too short');
  return s;
}

function sign(value) {
  return b64(crypto.createHmac('sha256', secret()).update(value).digest());
}

function safeEqual(a, b) {
  const A = Buffer.from(String(a));
  const B = Buffer.from(String(b));
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}

function createSessionToken(sessionId, expiresAt) {
  const payload = `${sessionId}.${expiresAt}`;
  const sig = sign(payload);
  return `${payload}.${sig}`;
}

function parseSessionToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [sessionId, expiresAtRaw, sig] = parts;
  const expiresAt = Number(expiresAtRaw);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return null;
  const expected = sign(`${sessionId}.${expiresAtRaw}`);
  if (!safeEqual(expected, sig)) return null;
  return { sessionId, expiresAt };
}

function appendSetCookie(res, cookie) {
  const current = res.getHeader('Set-Cookie');
  const cookies = current == null ? [] : Array.isArray(current) ? current : [current];
  res.setHeader('Set-Cookie', [...cookies, cookie]);
}

function setSessionCookie(res, token) {
  const secure = process.env.NODE_ENV !== 'development';
  const parts = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${SESSION_TTL_SECONDS}`,
  ];
  if (secure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

function clearSessionCookie(res) {
  const secure = process.env.NODE_ENV !== 'development';
  const parts = [
    `${SESSION_COOKIE}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

function getSessionToken(req) {
  const cookies = parseCookies(req);
  return cookies[SESSION_COOKIE] || '';
}

async function findAdminByUsername(username) {
  const result = await query(
    'SELECT id, username, password_hash FROM administrators WHERE username = $1 LIMIT 1',
    [username]
  );
  return result.rows[0] || null;
}

async function verifyPassword(plain, hash) {
  if (!plain || !hash) return false;
  try {
    return await bcrypt.compare(plain, hash);
  } catch {
    return false;
  }
}

async function recordSession(adminId, ip, userAgent) {
  const sessionId = b64(crypto.randomBytes(24));
  const expiresAt = Date.now() + SESSION_TTL_MS;
  await query(
    `INSERT INTO admin_sessions (session_id, administrator_id, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [sessionId, adminId, ip || null, (userAgent || '').slice(0, 500), new Date(expiresAt)]
  );
  return { sessionId, expiresAt };
}

async function destroySession(sessionId) {
  if (!sessionId) return;
  try {
    await query('DELETE FROM admin_sessions WHERE session_id = $1', [sessionId]);
  } catch (err) {
    logger.warn('auth.destroySession.failed', { error: err });
  }
}

async function getActiveSession(sessionId) {
  const result = await query(
    `SELECT s.session_id, s.expires_at, a.id AS administrator_id, a.username
     FROM admin_sessions s
     JOIN administrators a ON a.id = s.administrator_id
     WHERE s.session_id = $1 AND s.expires_at > NOW()
     LIMIT 1`,
    [sessionId]
  );
  return result.rows[0] || null;
}

function getClientIp(req) {
  const fwd = req.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || null;
}

async function login(username, password, req, res) {
  const user = await findAdminByUsername(username);
  const valid = user && (await verifyPassword(password, user.password_hash));

  if (!valid) {
    logger.audit('login.failed', { username: String(username).slice(0, 60), ip: getClientIp(req) });
    return { ok: false };
  }

  const { sessionId, expiresAt } = await recordSession(user.id, getClientIp(req), req.headers?.['user-agent']);
  const token = createSessionToken(sessionId, expiresAt);
  setSessionCookie(res, token);

  const csrfToken = issueToken(sessionId);
  setCsrfCookie(res, csrfToken);

  await query('UPDATE administrators SET updated_at = NOW() WHERE id = $1', [user.id]);

  logger.audit('login.success', { adminId: user.id, ip: getClientIp(req) });

  return {
    ok: true,
    admin: { id: user.id, username: user.username },
    csrfToken,
  };
}

async function logout(req, res) {
  const token = getSessionToken(req);
  const parsed = parseSessionToken(token);
  if (parsed) await destroySession(parsed.sessionId);
  clearSessionCookie(res);
  clearCsrfCookie(res);
}

async function requireAdmin(req, res) {
  const token = getSessionToken(req);
  const parsed = parseSessionToken(token);
  if (!parsed) {
    return { authenticated: false, reason: 'no_session' };
  }

  const session = await getActiveSession(parsed.sessionId);
  if (!session) {
    return { authenticated: false, reason: 'expired' };
  }

  const csrfOk = enforceCsrf(req, parsed.sessionId);
  if (!csrfOk) {
    return { authenticated: false, reason: 'csrf' };
  }

  return {
    authenticated: true,
    admin: { id: session.administrator_id, username: session.username },
    sessionId: parsed.sessionId,
    csrfToken: getCsrfToken(req),
  };
}

function newSessionSecret() {
  return crypto.randomBytes(48).toString('base64');
}

module.exports = {
  login,
  logout,
  requireAdmin,
  getSessionToken,
  parseSessionToken,
  createSessionToken,
  setSessionCookie,
  clearSessionCookie,
  getClientIp,
  findAdminByUsername,
  verifyPassword,
  newSessionSecret,
  SESSION_COOKIE,
};