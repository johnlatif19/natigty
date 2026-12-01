const { withTransaction } = require('../../_lib/db');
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

  if (!isValidId(body.id)) {
    return response.badRequest(res, 'معرّف غير صالح');
  }

  try {
    const deleted = await withTransaction(async (client) => {
      const result = await client.query(
        `DELETE FROM students WHERE id = $1 RETURNING id, seat_number, student_name`,
        [Number(body.id)]
      );
      return result.rows[0] || null;
    });

    if (!deleted) {
      return response.notFound(res, 'النتيجة غير موجودة');
    }

    logger.audit('student.delete.success', {
      adminId: session.admin.id,
      studentId: deleted.id,
      seat: deleted.seat_number,
    });

    return response.ok(res, { id: deleted.id }, 'تم حذف النتيجة');
  } catch (err) {
    logger.error('admin.students.delete.exception', { error: err, adminId: session.admin.id });
    return response.serverError(res, 'تعذّر حذف النتيجة');
  }
};