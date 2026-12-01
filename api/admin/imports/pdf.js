const pdfParse = require('pdf-parse');
const { withTransaction, query } = require('../../_lib/db');
const { requireAdmin } = require('../../_lib/auth');
const { readJsonBody, validateStudentRecord, normalizeDigits } = require('../../_lib/validate');
const response = require('../../_lib/response');
const logger = require('../../_lib/logger');

const MAX_PDF_BYTES = 5 * 1024 * 1024;

function parseTableLine(line) {
  const cleaned = line.trim().replace(/\s+/g, ' ');
  if (!cleaned) return null;

  const seatMatch = cleaned.match(/\b\d{6,12}\b/);
  if (!seatMatch) return null;
  const seat = seatMatch[0];

  const numbers = cleaned.match(/\b\d{1,3}(?:\.\d{1,2})?\b/g) || [];
  const scores = numbers.filter((n) => !seat.includes(n)).slice(0, 2);
  if (scores.length < 2) return null;

  const namePart = cleaned.slice(0, seatMatch.index).trim();
  if (!namePart || namePart.length < 3) return null;

  return {
    student_name: namePart,
    seat_number: seat,
    total_score: Number(scores[0]),
    maximum_score: Number(scores[1]),
  };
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

  try {
    if (body.confirm === true) {
      const records = Array.isArray(body.records) ? body.records : [];
      const validRecords = records.filter((r) => r && r.valid);
      if (validRecords.length === 0) return response.badRequest(res, 'لا توجد سجلات صالحة');

      let inserted = 0, failed = 0;

      await withTransaction(async (client) => {
        for (const record of validRecords) {
          const { valid, data } = validateStudentRecord(record, { requireAll: true });
          if (!valid) { failed += 1; continue; }
          try {
            const result = await client.query(
              `INSERT INTO students
                 (student_name, seat_number, academic_year, governorate, school_name,
                  educational_department, total_score, maximum_score, percentage,
                  result_status, is_published)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, FALSE)
               ON CONFLICT (seat_number, academic_year) DO NOTHING
               RETURNING id`,
              [
                data.student_name, data.seat_number, data.academic_year,
                data.governorate || 'غير محدد', data.school_name || 'غير محدد',
                data.educational_department || 'غير محدد',
                data.total_score, data.maximum_score, data.percentage, data.result_status || 'ناجح',
              ]
            );
            if (result.rows.length === 0) { failed += 1; continue; }
            inserted += 1;
          } catch { failed += 1; }
        }

        await client.query(
          `INSERT INTO import_history
             (administrator_id, file_type, total_rows, successful_rows, failed_rows)
           VALUES ($1, 'pdf', $2, $3, $4)`,
          [session.admin.id, records.length, inserted, failed]
        );
      });

      return response.ok(res, { inserted, failed }, `تم استيراد ${inserted} سجل`);
    }

    const file = body.file;
    if (!file || typeof file !== 'string') return response.badRequest(res, 'الملف مطلوب (base64)');

    const buffer = Buffer.from(file, 'base64');
    if (buffer.length > MAX_PDF_BYTES) return response.fail(res, 413, 'حجم الملف كبير جداً');

    let data;
    try {
      data = await pdfParse(buffer);
    } catch {
      return response.fail(res, 400, 'تعذّر قراءة PDF. تأكد أنه نصي وليس صورة ممسوحة.', 'PDF_UNREADABLE');
    }

    if (!data.text || data.text.trim().length < 20) {
      return response.fail(res, 422, 'الملف يبدو ممسوحاً ضوئياً (scanned). OCR غير مدعوم حالياً.', 'OCR_REQUIRED');
    }

    const lines = data.text.split(/\r?\n/);
    const raw = lines.map(parseTableLine).filter(Boolean);

    if (raw.length === 0) {
      return response.fail(res, 422, 'لم يتم التعرف على صفوف صالحة في PDF. التنسيق غير مدعوم.', 'PARSE_UNSUPPORTED');
    }

    const existing = await query(
      `SELECT seat_number, academic_year FROM students
       WHERE seat_number = ANY($1::text[])`,
      [raw.map((r) => normalizeDigits(r.seat_number))]
    ).catch(() => ({ rows: [] }));
    const existingSet = new Set(existing.rows.map((r) => r.seat_number));

    const preview = raw.map((r) => {
      const padded = {
        ...r,
        academic_year: r.academic_year || '',
        governorate: r.governorate || 'غير محدد',
        school_name: r.school_name || 'غير محدد',
        educational_department: r.educational_department || 'غير محدد',
        result_status: r.result_status || 'ناجح',
        is_published: false,
      };
      const { valid, errors, data: clean } = validateStudentRecord(padded, { requireAll: false });
      if (!valid) return { ...padded, valid: false, error: errors[0]?.message };
      if (existingSet.has(clean.seat_number)) {
        return { ...clean, valid: false, error: 'موجود في قاعدة البيانات' };
      }
      return { ...clean, valid: true };
    });

    const summary = {
      total: preview.length,
      valid: preview.filter((r) => r.valid).length,
      invalid: preview.filter((r) => !r.valid).length,
      duplicate: preview.filter((r) => !r.valid && String(r.error || '').includes('موجود')).length,
    };

    return response.ok(res, { records: preview, summary }, 'تم استخراج البيانات من PDF');
  } catch (err) {
    logger.error('admin.imports.pdf.exception', { error: err, adminId: session.admin.id });
    return response.fail(res, err.status || 500, err.message || 'تعذّر تحليل الملف');
  }
};