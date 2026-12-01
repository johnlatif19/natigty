const logger = require('./logger');

const DEFAULT_WINDOW_MS = 60 * 1000;
const DEFAULT_MAX = 20;
const CLEANUP_THRESHOLD = 5000;

const buckets = new Map();
let lastCleanup = Date.now();

function cleanup(now) {
  if (now - lastCleanup < 60 * 1000) return;
  lastCleanup = now;
  for (const [key, bucket] of buckets.entries()) {
    if (bucket.resetAt <= now) buckets.delete(key);
  }
}

function getKey(req, scope) {
  const fwd = req.headers?.['x-forwarded-for'];
  const ip = typeof fwd === 'string' && fwd.length
    ? fwd.split(',')[0].trim()
    : req.socket?.remoteAddress || 'unknown';
  return `${scope}:${ip}`;
}

function check(req, scope, { max = DEFAULT_MAX, windowMs = DEFAULT_WINDOW_MS } = {}) {
  const now = Date.now();
  cleanup(now);

  if (buckets.size > CLEANUP_THRESHOLD) {
    buckets.clear();
  }

  const key = getKey(req, scope);
  const bucket = buckets.get(key);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, remaining: max - 1, resetAt: now + windowMs };
  }

  bucket.count += 1;

  if (bucket.count > max) {
    logger.warn('rate_limit.blocked', { scope, count: bucket.count, max });
    return { allowed: false, remaining: 0, resetAt: bucket.resetAt };
  }

  return { allowed: true, remaining: max - bucket.count, resetAt: bucket.resetAt };
}

function applyRateLimit(res, result) {
  res.setHeader('X-RateLimit-Remaining', String(result.remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(result.resetAt / 1000)));
}

async function limit(req, res, scope, options = {}) {
  const result = check(req, scope, options);
  applyRateLimit(res, result);
  return result.allowed;
}

function reset(scope) {
  if (!scope) {
    buckets.clear();
    return;
  }
  for (const key of buckets.keys()) {
    if (key.startsWith(`${scope}:`)) buckets.delete(key);
  }
}

module.exports = { check, limit, reset, applyRateLimit };