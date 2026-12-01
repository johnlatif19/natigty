const { logout, requireAdmin } = require('../_lib/auth');
const response = require('../_lib/response');
const logger = require('../_lib/logger');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return response.methodNotAllowed(res, ['POST']);
  }

  try {
    const session = await requireAdmin(req, res);

    if (!session.authenticated) {
      await logout(req, res);
      return response.ok(res, {}, 'تم تسجيل الخروج');
    }

    await logout(req, res);
    logger.audit('logout.success', { adminId: session.admin.id });
    return response.ok(res, {}, 'تم تسجيل الخروج');
  } catch (err) {
    logger.error('logout.exception', { error: err });
    try { await logout(req, res); } catch (_) { /* noop */ }
    return response.ok(res, {}, 'تم تسجيل الخروج');
  }
};