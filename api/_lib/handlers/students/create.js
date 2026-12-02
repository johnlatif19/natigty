const { query, withTransaction } = require('../../db');
const { requireAdmin } = require('../../auth');
const { readJsonBody, validateStudentRecord } = require('../../validate');
const response = require('../../response');
const logger = require('../../logger');

async function insertSubjects(client, studentId, subjects) {
  for (const subject of subjects) {
    await client.query(
      `INSERT INTO subjects (student_id, subject_name, score, maximum_score)
       VALUES ($1, $2, $3, $4)`,
      [studentId, subject.name, subject.score, subject.maximum_score]
    );
  }
}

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

  const { valid, errors, data } = validateStudentRecord(body, { requireAll: true });
  if (!valid) {
    const details = errors.map((item) => item.message).filter(Boolean);
    const message = details.length
      ? `بيانات غير صالحة: ${details.join('، ')}`
      : 'بيانات غير صالحة';
    return response.fail(res, 400, message, 'VALIDATION_ERROR');
  }

  try {
    const exists = await query(
      `SELECT id FROM students WHERE seat_number = $1 AND academic_year = $2 LIMIT 1`,
      [data.seat_number, data.academic_year]
    );
    if (exists.rows.length > 0) {
      return response.fail(res, 409, 'رقم الجلوس مسجل بالفعل في نفس العام الدراسي', 'DUPLICATE_SEAT');
    }

    const inserted = await withTransaction(async (client) => {
      const result = await client.query(
        `INSERT INTO students
           (student_name, seat_number, academic_year, governorate, school_name,
            educational_department, total_score, maximum_score, percentage,
            result_status, is_published)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         RETURNING id, student_name, seat_number, academic_year, total_score,
                   maximum_score, percentage, result_status, is_published, created_at`,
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
        ]
      );
      const student = result.rows[0];
      await insertSubjects(client, student.id, data.subjects);
      return student;
    });

    await query(
      `INSERT INTO audit_log (administrator_id, action, target_type, target_id, metadata, ip_address)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [session.admin.id, 'student.create', 'student', inserted.id, JSON.stringify({ seat: inserted.seat_number }), req.headers?.['x-forwarded-for'] || null]
    ).catch(() => {});

    logger.audit('student.create.success', { adminId: session.admin.id, studentId: inserted.id });

    return response.created(res, inserted, 'تمت إضافة النتيجة بنجاح');
  } catch (err) {
    if (err.code === '23505') {
      return response.fail(res, 409, 'رقم الجلوس مسجل بالفعل', 'DUPLICATE_SEAT');
    }
    logger.error('admin.students.create.exception', { error: err, adminId: session.admin.id });
    return response.serverError(res, 'تعذّر حفظ النتيجة');
  }
};