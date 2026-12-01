const { query } = require('../../_lib/db');
const { requireAdmin } = require('../../_lib/auth');
const { isValidId, normalizeDigits } = require('../../_lib/validate');
const response = require('../../_lib/response');
const logger = require('../../_lib/logger');

const PAGE_SIZE_DEFAULT = 10;
const PAGE_SIZE_MAX = 100;

function buildFilters(search, filter) {
  const clauses = [];
  const params = [];
  let idx = 1;

  if (search) {
    const term = `%${search}%`;
    clauses.push(`(student_name ILIKE $${idx} OR seat_number ILIKE $${idx})`);
    params.push(term);
    idx += 1;
  }

  if (filter === 'published') {
    clauses.push('is_published = TRUE');
  } else if (filter === 'unpublished') {
    clauses.push('is_published = FALSE');
  }

  return { clauses, params, nextIdx: idx };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return response.methodNotAllowed(res, ['GET']);
  }

  const session = await requireAdmin(req, res);
  if (!session.authenticated) {
    return response.unauthorized(res, 'الجلسة غير صالحة');
  }

  const idParam = req.query?.id;

  try {
    if (idParam !== undefined && idParam !== null && idParam !== '') {
      if (!isValidId(idParam)) {
        return response.badRequest(res, 'معرّف غير صالح');
      }

      const result = await query(
        `SELECT id, student_name, seat_number, academic_year, governorate,
                school_name, educational_department, total_score, maximum_score,
                percentage, result_status, is_published, created_at, updated_at
         FROM students WHERE id = $1 LIMIT 1`,
        [Number(idParam)]
      );

      if (result.rows.length === 0) {
        return response.notFound(res, 'النتيجة غير موجودة');
      }

      const subjectsResult = await query(
        `SELECT id, subject_name, score, maximum_score
         FROM subjects WHERE student_id = $1 ORDER BY id ASC`,
        [Number(idParam)]
      );

      return response.ok(res, {
        row: result.rows[0],
        subjects: subjectsResult.rows,
      }, 'تم جلب السجل');
    }

    const page = Math.max(1, Number(req.query?.page) || 1);
    const rawSize = Number(req.query?.pageSize) || PAGE_SIZE_DEFAULT;
    const pageSize = Math.min(Math.max(rawSize, 1), PAGE_SIZE_MAX);
    const search = String(req.query?.search || '').trim().slice(0, 100);
    const filter = String(req.query?.filter || '').trim();

    const { clauses, params, nextIdx } = buildFilters(search, filter);
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    const countResult = await query(
      `SELECT COUNT(*)::int AS total FROM students ${where}`,
      params
    );
    const total = countResult.rows[0].total;

    const offset = (page - 1) * pageSize;
    const listResult = await query(
      `SELECT id, student_name, seat_number, academic_year, governorate,
              school_name, educational_department, total_score, maximum_score,
              percentage, result_status, is_published, created_at, updated_at
       FROM students
       ${where}
       ORDER BY created_at DESC
       LIMIT $${nextIdx} OFFSET $${nextIdx + 1}`,
      [...params, pageSize, offset]
    );

    return response.ok(res, {
      rows: listResult.rows,
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    }, 'تم جلب السجلات');
  } catch (err) {
    logger.error('admin.students.list.exception', { error: err, adminId: session.admin.id });
    return response.serverError(res, 'تعذّر تحميل السجلات');
  }
};