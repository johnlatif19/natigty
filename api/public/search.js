const { query } = require('../_lib/db');
const { normalizeDigits, SEAT_MIN, SEAT_MAX } = require('../_lib/validate');
const rateLimit = require('../_lib/rate-limit');
const response = require('../_lib/response');
const logger = require('../_lib/logger');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return response.methodNotAllowed(res, ['GET']);
  }

  const allowed = await rateLimit.limit(req, res, 'public.search', {
    max: 40,
    windowMs: 60 * 1000,
  });
  if (!allowed) {
    return response.tooMany(res, 'محاولات بحث كثيرة. حاول بعد دقيقة.');
  }

  const rawSeat = req.query?.seatNumber ?? req.query?.seat ?? '';
  const seatNumber = normalizeDigits(String(rawSeat));

  if (!seatNumber) {
    return response.badRequest(res, 'من فضلك اكتب رقم الجلوس');
  }
  if (seatNumber.length < SEAT_MIN || seatNumber.length > SEAT_MAX) {
    return response.badRequest(res, `رقم الجلوس لازم يكون بين ${SEAT_MIN} و${SEAT_MAX} رقم`);
  }

  try {
    const result = await query(
      `SELECT id, seat_number, academic_year
       FROM students
       WHERE seat_number = $1 AND is_published = TRUE
       ORDER BY academic_year DESC, created_at DESC
       LIMIT 1`,
      [seatNumber]
    );

    if (result.rows.length === 0) {
      logger.info('public.search.not_found', { seatLength: seatNumber.length });
      return response.ok(res, { found: false }, 'لا توجد نتيجة منشورة لهذا الرقم');
    }

    const row = result.rows[0];
    logger.info('public.search.found', { resultId: row.id });

    return response.ok(res, {
      found: true,
      resultId: row.id,
      seatNumber: row.seat_number,
      academicYear: row.academic_year,
    }, 'تم العثور على النتيجة');
  } catch (err) {
    logger.error('public.search.exception', { error: err });
    return response.serverError(res, 'تعذّر البحث حالياً. حاول لاحقاً.');
  }
};