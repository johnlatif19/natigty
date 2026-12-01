const { query } = require('../../_lib/db');
const { requireAdmin } = require('../../_lib/auth');
const { readJsonBody, isValidId } = require('../../_lib/validate');
const response = require('../../_lib/response');
const logger = require('../../_lib/logger');

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return response.methodNotAllowed(res, ['POST']);
  }

  const session = await requireAdmin(req, res);
  if (!session.authenticated) {
    return response.unauthorized(res, 'الجلسة غير صالحة');
  }

  let body;
  try {
    body = await readJsonBody(req);
  } catch (err) {
    return response.badRequest(res, err.message);
  }

  const ids = Array.isArray(body.ids) ? body.ids : (body.id ? [body.id] : []);
  const cleanIds = ids.filter(isValidId).map(Number);

  if (cleanIds.length === 0) {
    return response.badRequest(res, 'لا توجد معرّفات صالحة');
  }
  if (cleanIds.length > 500) {
    return response.badRequest(res, 'عدد كبير جداً في عملية واحدة');
  }

  const publish = body.published === true || body.published === 'true';

  try {
    const result = await query(
      `UPDATE students SET is_published = $1 WHERE id = ANY($2::int[]) RETURNING id`,
      [publish, cleanIds]
    );

    logger.audit(publish ? 'student.publish' : 'student.unpublish', {
      adminId: session.admin.id,
      count: result.rowCount,
    });

    return response.ok(res, {
      updated: result.rowCount,
      published: publish,
    }, publish ? 'تم نشر النتائج' : 'تم إلغاء نشر النتائج');
  } catch (err) {
    logger.error('admin.students.publish.exception', { error: err, adminId: session.admin.id });
    return response.serverError(res, 'تعذّر تحديث حالة النشر');
  }
};