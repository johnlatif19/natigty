const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; '),
};

function applySecurityHeaders(res) {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) {
    res.setHeader(key, value);
  }
}

function send(res, status, payload, extraHeaders = {}) {
  applySecurityHeaders(res);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.status(status).json(payload);
}

function ok(res, data = {}, message = 'تمت العملية بنجاح') {
  send(res, 200, { success: true, message, data });
}

function created(res, data = {}, message = 'تم الإنشاء بنجاح') {
  send(res, 201, { success: true, message, data });
}

function fail(res, status, message, code) {
  const payload = { success: false, message };
  if (code) payload.code = code;
  send(res, status, payload);
}

function badRequest(res, message = 'بيانات غير صالحة') {
  fail(res, 400, message, 'BAD_REQUEST');
}

function unauthorized(res, message = 'غير مصرّح بالوصول') {
  fail(res, 401, message, 'UNAUTHORIZED');
}

function forbidden(res, message = 'ممنوع الوصول') {
  fail(res, 403, message, 'FORBIDDEN');
}

function notFound(res, message = 'غير موجود') {
  fail(res, 404, message, 'NOT_FOUND');
}

function tooMany(res, message = 'محاولات كثيرة، حاول لاحقاً') {
  fail(res, 429, message, 'RATE_LIMITED');
}

function serverError(res, message = 'حدث خطأ غير متوقع') {
  fail(res, 500, message, 'SERVER_ERROR');
}

function methodNotAllowed(res, allowed = []) {
  if (allowed.length) {
    res.setHeader('Allow', allowed.join(', '));
  }
  fail(res, 405, 'طريقة الطلب غير مسموحة', 'METHOD_NOT_ALLOWED');
}

function noContent(res) {
  applySecurityHeaders(res);
  res.status(204).end();
}

module.exports = {
  ok,
  created,
  fail,
  badRequest,
  unauthorized,
  forbidden,
  notFound,
  tooMany,
  serverError,
  methodNotAllowed,
  noContent,
  applySecurityHeaders,
};