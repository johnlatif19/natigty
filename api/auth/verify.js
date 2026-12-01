const { requireAdmin } = require('../_lib/auth');
const { getCsrfToken } = require('../_lib/csrf');
const response = require('../_lib/response');
const logger = require('../_lib/logger');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'POST') {
    return response.methodNotAllowed(res, ['GET', 'POST']);
  }

  try {
    const session = await requireAdmin(req, res);

    if (!session.authenticated) {
      return response.unauthorized(res, 'الجلسة غير صالحة');
    }

    return response.ok(res, {
      authenticated: true,
      username: session.admin.username,
      adminId: session.admin.id,
      csrfToken: session.csrfToken || getCsrfToken(req),
    }, 'الجلسة صالحة');
  } catch (err) {
    logger.error('verify.exception', { error: err });
    return response.serverError(res, 'تعذّر التحقق من الجلسة');
  }
};