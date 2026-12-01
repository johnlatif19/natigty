const { withTransaction } = require('../../_lib/db');
const { requireAdmin } = require('../../_lib/auth');
const { readJsonBody, validateStudentRecord, isValidId } = require('../../_lib/validate');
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

  const { valid, data } = validateStudentRecord(body, { requireAll: true });
  if (!valid) {
    return response.fail(res, 400, 'بيانات غير صالحة', 'VALIDATION_ERROR');
  }

  try {
    const updated = await withTransaction(async (client) => {
      const existing = await client.query(
        `SELECT id FROM students WHERE id = $1 FOR UPDATE`,
        [Number(body.id)]
      );
      if (existing.rows.length === 0) {
        const err = new Error('NOT_FOUND');
        err.code = 'NOT_FOUND';
        throw err;
      }

      const dup = await client.query(
        `SELECT id FROM students
         WHERE seat_number = $1 AND academic_year = $2 AND id <> $3
         LIMIT 1`,
        [data.seat_number, data.academic_year, Number(body.id)]
      );
      if (dup.rows.length > 0) {
        const err = new Error('DUPLICATE_SEAT');
        err.code = 'DUPLICATE_SEAT';
        throw err;
      }

      const result = await client.query(
        `UPDATE students SET
           student_name = $1, seat_number = $2, academic_year = $3,
           governorate = $4, school_name = $5, educational_department = $6,
           total_score = $7, maximum_score = $8, percentage = $9,
           result_status = $10, is_published = $11
         WHERE id = $12
         RETURNING id, student_name, seat_number, academic_year, total_score,
                   maximum_score, percentage, result_status, is_published, updated_at`,
        [
          data.student_name,
          data.seat_number,
          data.academic_year,
          data.governorate,
          data.school_name,
          data.educational_department,
          data.total_score,
          data.maximum_score,
          data.percentage,
          data.result_status,
          data.is_published,
          Number(body.id),
        ]
      );

      await client.query('DELETE FROM subjects WHERE student_id = $1', [Number(body.id)]);
      for (const subject of data.subjects) {
        await client.query(
          `INSERT INTO subjects (student_id, subject_name, score, maximum_score)
           VALUES ($1, $2, $3, $4)`,
          [Number(body.id), subject.name, subject.score, subject.maximum_score]
        );
      }

      return result.rows[0];
    });

    logger.audit('student.update.success', { adminId: session.admin.id, studentId: updated.id });
    return response.ok(res, updated, 'تم تحديث النتيجة');
  } catch (err) {
    if (err.code === 'NOT_FOUND') return response.notFound(res, 'النتيجة غير موجودة');
    if (err.code === 'DUPLICATE_SEAT') {
      return response.fail(res, 409, 'رقم الجلوس مسجل بالفعل', 'DUPLICATE_SEAT');
    }
    logger.error('admin.students.update.exception', { error: err, adminId: session.admin.id });
    return response.serverError(res, 'تعذّر تحديث النتيجة');
  }
};