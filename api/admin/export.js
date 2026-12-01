const { query } = require('../../_lib/db');
const { requireAdmin } = require('../../_lib/auth');
const { csvSafe } = require('../../_lib/validate');
const response = require('../../_lib/response');
const logger = require('../../_lib/logger');

const HEADERS = [
  'id', 'student_name', 'seat_number', 'academic_year', 'governorate',
  'school_name', 'educational_department', 'total_score', 'maximum_score',
  'percentage', 'result_status', 'is_published', 'created_at',
];

function buildCsv(rows) {
  const lines = [HEADERS.join(',')];
  for (const row of rows) {
    lines.push(HEADERS.map((h) => csvSafe(row[h])).join(','));
  }
  return lines.join('\r\n');
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return response.methodNotAllowed(res, ['GET']);
  }

  const session = await requireAdmin(req, res);
  if (!session.authenticated) {
    return response.unauthorized(res, 'الجلسة غير صالحة');
  }

  const scope = req.query?.scope === 'published' ? 'published' : 'all';

  try {
    const where = scope === 'published' ? 'WHERE is_published = TRUE' : '';
    const result = await query(
      `SELECT id, student_name, seat_number, academic_year, governorate,
              school_name, educational_department, total_score, maximum_score,
              percentage, result_status, is_published, created_at
       FROM students
       ${where}
       ORDER BY created_at DESC`
    );

    const csv = '\uFEFF' + buildCsv(result.rows);
    const filename = `netigty-${scope}-${new Date().toISOString().slice(0, 10)}.csv`;

    logger.audit('student.export', {
      adminId: session.admin.id,
      scope,
      count: result.rowCount,
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(csv);
  } catch (err) {
    logger.error('admin.export.exception', { error: err, adminId: session.admin.id });
    return response.serverError(res, 'تعذّر تصدير البيانات');
  }
};