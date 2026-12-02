const crypto = require('crypto');

const CSRF_COOKIE = process.env.CSRF_COOKIE_NAME || 'netigty_csrf';
const CSRF_HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const TOKEN_BYTES = 32;
const TOKEN_TTL_MS = 2 * 60 * 60 * 1000;

function base64url(buf) {
  return Buffer.from(buf).toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function sign(value, secret) {
  return base64url(crypto.createHmac('sha256', secret).update(value).digest());
}

function timingSafeEqual(a, b) {
  const aBuf = Buffer.from(String(a));
  const bBuf = Buffer.from(String(b));
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

function getSecret() {
  const secret = process.env.SESSION_SECRET || process.env.CSRF_SECRET;
  if (!secret || secret.length < 32) throw new Error('SESSION_SECRET missing or too short');
  return secret;
}

function issueToken(sessionId) {
  const secret = getSecret();
  const nonce = base64url(crypto.randomBytes(TOKEN_BYTES));
  const payload = `${sessionId}.${nonce}.${Date.now()}`;
  return `${payload}.${sign(payload, secret)}`;
}

function verifyToken(token, sessionId) {
  if (typeof token !== 'string' || token.length < 20) return false;
  const parts = token.split('.');
  if (parts.length !== 4) return false;
  const [tokenSession, nonce, issuedAt, signature] = parts;
  if (tokenSession !== sessionId) return false;
  const ts = Number(issuedAt);
  if (!Number.isFinite(ts)) return false;
  if (Date.now() - ts > TOKEN_TTL_MS) return false;
  const payload = `${tokenSession}.${nonce}.${issuedAt}`;
  const expected = sign(payload, getSecret());
  return timingSafeEqual(expected, signature);
}

function parseCookies(req) {
  const header = req.headers?.cookie;
  const out = {};
  if (!header) return out;
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx === -1) return;
    const key = pair.slice(0, idx).trim();
    const value = pair.slice(idx + 1).trim();
    if (key) {
      try { out[key] = decodeURIComponent(value); } catch { out[key] = value; }
    }
  });
  return out;
}

function appendSetCookie(res, cookie) {
  const current = res.getHeader('Set-Cookie');
  const cookies = current == null ? [] : Array.isArray(current) ? current : [current];
  res.setHeader('Set-Cookie', [...cookies, cookie]);
}

function setCsrfCookie(res, token) {
  const secure = process.env.NODE_ENV !== 'development';
  const parts = [
    `${CSRF_COOKIE}=${encodeURIComponent(token)}`,
    'Path=/',
    'SameSite=Strict',
    `Max-Age=${Math.floor(TOKEN_TTL_MS / 1000)}`,
  ];
  if (secure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

function clearCsrfCookie(res) {
  const secure = process.env.NODE_ENV !== 'development';
  const parts = [
    `${CSRF_COOKIE}=`,
    'Path=/',
    'SameSite=Strict',
    'Max-Age=0',
  ];
  if (secure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

function getCsrfToken(req) {
  const cookies = parseCookies(req);
  return cookies[CSRF_COOKIE] || '';
}

function enforceCsrf(req, sessionId) {
  if (SAFE_METHODS.has(req.method)) return true;
  const headerToken = req.headers?.[CSRF_HEADER] || req.headers?.[CSRF_HEADER.toLowerCase()];
  const cookieToken = getCsrfToken(req);
  if (!headerToken || !cookieToken) return false;
  if (!timingSafeEqual(headerToken, cookieToken)) return false;
  return verifyToken(headerToken, sessionId);
}

module.exports = {
  issueToken,
  verifyToken,
  enforceCsrf,
  getCsrfToken,
  setCsrfCookie,
  clearCsrfCookie,
  parseCookies,
  CSRF_COOKIE,
  CSRF_HEADER,
};