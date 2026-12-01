const { login, getClientIp } = require('../_lib/auth');
const { readJsonBody } = require('../_lib/validate');
const { sanitizeString } = require('../_lib/validate');
const rateLimit = require('../_lib/rate-limit');
const response = require('../_lib/response');
const logger = require('../_lib/logger');

const USERNAME_MAX = 80;
const PASSWORD_MAX = 200;

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return response.methodNotAllowed(res, ['POST']);
  }

  const allowed = await rateLimit.limit(req, res, 'auth.login', {
    max: 8,
    windowMs: 15 * 60 * 1000,
  });
  if (!allowed) {
    logger.audit('login.rate_limited', { ip: getClientIp(req) });
    return response.tooMany(res, 'محاولات دخول كثيرة. حاول بعد 15 دقيقة.');
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return response.badRequest(res, err.message || 'تعذّر قراءة بيانات الدخول');
  }

  const username = sanitizeString(body.username, USERNAME_MAX);
  const password = typeof body.password === 'string' ? body.password.slice(0, PASSWORD_MAX) : '';

  if (!username || !password) {
    return response.badRequest(res, 'بيانات الدخول غير صحيحة');
  }

  if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD_HASH) {
    logger.error('login.misconfigured', {});
    return response.serverError(res, 'خدمة الدخول غير متاحة حالياً');
  }

  try {
    const result = await login(username, password, req, res);

    if (!result.ok) {
      logger.audit('login.rejected', { username, ip: getClientIp(req) });
      return response.unauthorized(res, 'بيانات الدخول غير صحيحة');
    }

    return response.ok(res, {
      authenticated: true,
      username: result.admin.username,
      csrfToken: result.csrfToken,
    }, 'تم تسجيل الدخول بنجاح');
  } catch (err) {
    logger.error('login.exception', { error: err });
    return response.serverError(res, 'تعذّر إتمام تسجيل الدخول');
  }
};