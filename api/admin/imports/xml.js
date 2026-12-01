const { withTransaction, query } = require('../../_lib/db');
const { requireAdmin } = require('../../_lib/auth');
const { readJsonBody, validateStudentRecord } = require('../../_lib/validate');
const response = require('../../_lib/response');
const logger = require('../../_lib/logger');
const { XMLParser } = require('fast-xml-parser');

const MAX_XML_BYTES = 5 * 1024 * 1024;

function parseXmlBuffer(buffer) {
  if (buffer.length > MAX_XML_BYTES) {
    throw Object.assign(new Error('حجم الملف أكبر من المسموح'), { status: 413 });
  }

  const text = buffer.toString('utf8');
  if (/<!DOCTYPE|<!ENTITY/i.test(text)) {
    throw Object.assign(new Error('الملف يحتوي على DTD/entities غير مسموح بها'), { status: 400 });
  }

  const parser = new XMLParser({
    ignoreAttributes: true,
    parseTagValue: true,
    parseAttributeValue: false,
    trimValues: true,
    processEntities: false,
    allowBooleanAttributes: false,
  });

  let parsed;
  try {
    parsed = parser.parse(text);
  } catch {
    throw Object.assign(new Error('ملف XML غير صالح'), { status: 400 });
  }

  const root = parsed.students || parsed.student || parsed.root;
  if (!root) {
    throw Object.assign(new Error('الجذر <students> غير موجود'), { status: 400 });
  }

  const list = Array.isArray(root.student) ? root.student : [root.student || root];
  return list.filter(Boolean).map((node) => ({
    student_name: node.student_name ?? node.name ?? '',
    seat_number: node.seat_number ?? node.seat ?? '',
    academic_year: node.academic_year ?? node.year ?? '',
    governorate: node.governorate ?? '',
    school_name: node.school_name ?? node.school ?? '',
    educational_department: node.educational_department ?? node.department ?? '',
    total_score: node.total_score ?? node.total ?? '',
    maximum_score: node.maximum_score ?? node.max ?? '',
    result_status: node.result_status ?? node.status ?? '',
    is_published: false,
  }));
}

function buildPreview(records) {
  const existingSeats = new Set();
  const seenInBatch = new Set();
  const preview = records.map((raw, index) => {
    const { valid, errors, data } = validateStudentRecord(raw, { requireAll: true });
    if (!valid) {
      return { ...raw, valid: false, error: errors[0]?.message || 'بيانات غير صالحة' };
    }
    const key = `${data.seat_number}::${data.academic_year}`;
    if (seenInBatch.has(key)) {
      return { ...data, valid: false, error: 'مكرر داخل الملف' };
    }
    seenInBatch.add(key);
    if (existingSeats.has(key)) {
      return { ...data, valid: false, error: 'موجود في قاعدة البيانات' };
    }
    return { ...data, valid: true };
  });
  return preview;
}

async function checkExisting(records) {
  const keys = records
    .filter((r) => r.valid)
    .map((r) => ({ seat: r.seat_number, year: r.academic_year }));
  if (keys.length === 0) return new Set();

  const seats = keys.map((k) => k.seat);
  const years = keys.map((k) => k.year);
  const result = await query(
    `SELECT seat_number, academic_year FROM students
     WHERE seat_number = ANY($1::text[]) AND academic_year = ANY($2::text[])`,
    [seats, years]
  );
  return new Set(result.rows.map((r) => `${r.seat_number}::${r.academic_year}`));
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
      if (validRecords.length === 0) {
        return response.badRequest(res, 'لا توجد سجلات صالحة');
      }

      let inserted = 0;
      let failed = 0;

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
                data.governorate, data.school_name, data.educational_department,
                data.total_score, data.maximum_score, data.percentage, data.result_status,
              ]
            );
            if (result.rows.length === 0) { failed += 1; continue; }
            inserted += 1;
            for (const subject of data.subjects) {
              await client.query(
                `INSERT INTO subjects (student_id, subject_name, score, maximum_score)
                 VALUES ($1, $2, $3, $4)`,
                [result.rows[0].id, subject.name, subject.score, subject.maximum_score]
              );
            }
          } catch {
            failed += 1;
          }
        }

        await client.query(
          `INSERT INTO import_history
             (administrator_id, file_type, total_rows, successful_rows, failed_rows)
           VALUES ($1, 'xml', $2, $3, $4)`,
          [session.admin.id, records.length, inserted, failed]
        );
      });

      logger.audit('import.xml.confirmed', { adminId: session.admin.id, inserted, failed });
      return response.ok(res, { inserted, failed }, `تم استيراد ${inserted} سجل`);
    }

    const file = body.file;
    if (!file || typeof file !== 'string') {
      return response.badRequest(res, 'الملف مطلوب (base64)');
    }

    const buffer = Buffer.from(file, 'base64');
    const raw = parseXmlBuffer(buffer);
    let preview = buildPreview(raw);
    const existing = await checkExisting(preview);
    preview = preview.map((r) => {
      if (r.valid && existing.has(`${r.seat_number}::${r.academic_year}`)) {
        return { ...r, valid: false, error: 'موجود في قاعدة البيانات' };
      }
      return r;
    });

    const summary = {
      total: preview.length,
      valid: preview.filter((r) => r.valid).length,
      invalid: preview.filter((r) => !r.valid).length,
      duplicate: preview.filter((r) => !r.valid && String(r.error || '').includes('مكرر')).length,
    };

    return response.ok(res, { records: preview, summary }, 'تم تحليل الملف');
  } catch (err) {
    logger.error('admin.imports.xml.exception', { error: err, adminId: session.admin.id });
    return response.fail(res, err.status || 500, err.message || 'تعذّر تحليل الملف');
  }
};