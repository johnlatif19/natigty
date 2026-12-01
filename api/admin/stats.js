const { query } = require('../../_lib/db');
const { requireAdmin } = require('../../_lib/auth');
const response = require('../../_lib/response');
const logger = require('../../_lib/logger');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return response.methodNotAllowed(res, ['GET']);
  }

  const session = await requireAdmin(req, res);
  if (!session.authenticated) {
    return response.unauthorized(res, 'الجلسة غير صالحة');
  }

  try {
    const totals = await query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE is_published = TRUE)::int AS published,
         COUNT(*) FILTER (WHERE is_published = FALSE)::int AS unpublished
       FROM students`
    );

    const imports = await query(
      `SELECT COUNT(*)::int AS c FROM import_history`
    );

    const recent = await query(
      `SELECT id, student_name, seat_number, total_score, percentage, is_published, created_at
       FROM students
       ORDER BY created_at DESC
       LIMIT 5`
    );

    return response.ok(res, {
      totalStudents: totals.rows[0].total,
      published: totals.rows[0].published,
      unpublished: totals.rows[0].unpublished,
      imports: imports.rows[0].c,
      recent: recent.rows,
    }, 'تم جلب الإحصائيات');
  } catch (err) {
    logger.error('admin.stats.exception', { error: err, adminId: session.admin.id });
    return response.serverError(res, 'تعذّر تحميل الإحصائيات');
  }
};