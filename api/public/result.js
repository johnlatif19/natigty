const { query } = require('../_lib/db');
const { normalizeDigits, isValidId, SEAT_MIN, SEAT_MAX } = require('../_lib/validate');
const rateLimit = require('../_lib/rate-limit');
const response = require('../_lib/response');
const logger = require('../_lib/logger');

function formatStudent(student, subjects) {
  return {
    id: student.id,
    student_name: student.student_name,
    seat_number: student.seat_number,
    academic_year: student.academic_year,
    educational_department: student.educational_department,
    school_name: student.school_name,
    governorate: student.governorate,
    total_score: Number(student.total_score),
    maximum_score: Number(student.maximum_score),
    percentage: Number(student.percentage),
    result_status: student.result_status,
    is_published: student.is_published,
    subjects: subjects.map((s) => ({
      name: s.subject_name,
      score: Number(s.score),
      maximum_score: Number(s.maximum_score),
    })),
  };
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return response.methodNotAllowed(res, ['GET']);
  }

  const allowed = await rateLimit.limit(req, res, 'public.result', {
    max: 60,
    windowMs: 60 * 1000,
  });
  if (!allowed) {
    return response.tooMany(res, 'محاولات كثيرة. حاول بعد دقيقة.');
  }

  const idParam = req.query?.id;
  const seatParam = req.query?.seatNumber ?? req.query?.seat;

  let student = null;

  try {
    if (idParam !== undefined && idParam !== null && idParam !== '') {
      if (!isValidId(idParam)) {
        return response.badRequest(res, 'معرّف النتيجة غير صالح');
      }

      const result = await query(
        `SELECT id, student_name, seat_number, academic_year,
                educational_department, school_name, governorate,
                total_score, maximum_score, percentage, result_status, is_published
         FROM students
         WHERE id = $1 AND is_published = TRUE
         LIMIT 1`,
        [Number(idParam)]
      );
      student = result.rows[0] || null;
    } else if (seatParam !== undefined && seatParam !== null && seatParam !== '') {
      const seatNumber = normalizeDigits(String(seatParam));
      if (!seatNumber || seatNumber.length < SEAT_MIN || seatNumber.length > SEAT_MAX) {
        return response.badRequest(res, 'رقم الجلوس غير صالح');
      }

      const result = await query(
        `SELECT id, student_name, seat_number, academic_year,
                educational_department, school_name, governorate,
                total_score, maximum_score, percentage, result_status, is_published
         FROM students
         WHERE seat_number = $1 AND is_published = TRUE
         ORDER BY academic_year DESC, created_at DESC
         LIMIT 1`,
        [seatNumber]
      );
      student = result.rows[0] || null;
    } else {
      return response.badRequest(res, 'مطلوب رقم الجلوس أو معرّف النتيجة');
    }

    if (!student) {
      return response.notFound(res, 'النتيجة غير متاحة أو غير منشورة');
    }

    const subjectsResult = await query(
      `SELECT subject_name, score, maximum_score
       FROM subjects
       WHERE student_id = $1
       ORDER BY id ASC`,
      [student.id]
    );

    const payload = formatStudent(student, subjectsResult.rows);
    logger.info('public.result.served', { resultId: student.id });

    return response.ok(res, payload, 'تم جلب النتيجة بنجاح');
  } catch (err) {
    logger.error('public.result.exception', { error: err });
    return response.serverError(res, 'تعذّر تحميل النتيجة حالياً');
  }
};