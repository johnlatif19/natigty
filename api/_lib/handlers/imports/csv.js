const { withTransaction, query } = require('../../db');
const { requireAdmin } = require('../../auth');
const { readJsonBody, validateStudentRecord } = require('../../validate');
const response = require('../../response');
const logger = require('../../logger');

const MAX_CSV_BYTES = 5 * 1024 * 1024;
const REQUIRED_COLUMNS = ['student_name', 'seat_number', 'total_score', 'maximum_score'];

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i += 1; }
      else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((v) => v.trim());
}

function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '');
  const lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) throw new Error('الملف لا يحتوي على صفوف');

  const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().trim());
  const missing = REQUIRED_COLUMNS.filter((c) => !headers.includes(c));
  if (missing.length > 0) {
    throw new Error(`أعمدة مفقودة: ${missing.join(', ')}`);
  }

  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const cols = parseCsvLine(lines[i]);
    const record = {};
    headers.forEach((h, idx) => { record[h] = cols[idx] ?? ''; });
    rows.push(record);
  }
  return rows;
}

function normalizeSubjects(record) {
  if (record.subjects === undefined || record.subjects === null || record.subjects === '') {
    return { ...record, subjects: [] };
  }
  if (Array.isArray(record.subjects)) return record;
  if (typeof record.subjects !== 'string') {
    return { ...record, _subjectsParseError: true };
  }
  try {
    const parsed = JSON.parse(record.subjects);
    if (!Array.isArray(parsed)) throw new Error('subjects must be an array');
    return { ...record, subjects: parsed };
  } catch {
    return { ...record, _subjectsParseError: true };
  }
}

async function existingKeys(records) {
  const seats = records.map((r) => String(r.seat_number || ''));
  const years = records.map((r) => String(r.academic_year || ''));
  const result = await query(
    `SELECT seat_number, academic_year FROM students
     WHERE seat_number = ANY($1::text[]) AND academic_year = ANY($2::text[])`,
    [seats, years]
  );
  return new Set(result.rows.map((r) => `${r.seat_number}::${r.academic_year}`));
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return response.methodNotAllowed(res, ['POST']);

  const session = await requireAdmin(req, res);
  if (!session.authenticated) return response.unauthorized(res, 'الجلسة غير صالحة');

  let body;
  try { body = await readJsonBody(req); } catch (err) { return response.badRequest(res, err.message); }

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
            await client.query('SAVEPOINT import_student');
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
            if (result.rows.length === 0) {
              await client.query('RELEASE SAVEPOINT import_student');
              failed += 1;
              continue;
            }
            for (const subject of data.subjects) {
              await client.query(
                `INSERT INTO subjects (student_id, subject_name, score, maximum_score)
                 VALUES ($1, $2, $3, $4)`,
                [result.rows[0].id, subject.name, subject.score, subject.maximum_score]
              );
            }
            await client.query('RELEASE SAVEPOINT import_student');
            inserted += 1;
          } catch {
            await client.query('ROLLBACK TO SAVEPOINT import_student');
            await client.query('RELEASE SAVEPOINT import_student');
            failed += 1;
          }
        }
        await client.query(
          `INSERT INTO import_history (administrator_id, file_type, total_rows, successful_rows, failed_rows)
           VALUES ($1, 'csv', $2, $3, $4)`,
          [session.admin.id, records.length, inserted, failed]
        );
      });

      logger.audit('import.csv.confirmed', { adminId: session.admin.id, inserted, failed });
      return response.ok(res, { inserted, failed }, `تم استيراد ${inserted} سجل`);
    }

    const file = body.file;
    if (!file || typeof file !== 'string') return response.badRequest(res, 'الملف مطلوب (base64)');

    const buffer = Buffer.from(file, 'base64');
    if (buffer.length > MAX_CSV_BYTES) return response.fail(res, 413, 'حجم الملف كبير جداً');

    let raw;
    try { raw = parseCsv(buffer.toString('utf8')); }
    catch (err) { return response.fail(res, 400, err.message); }

    const existing = await existingKeys(raw).catch(() => new Set());
    const seen = new Set();

    const preview = raw.map((rawRecord) => {
      const r = normalizeSubjects(rawRecord);
      const padded = {
        ...r,
        is_published: false,
        academic_year: r.academic_year || '',
        governorate: r.governorate || '',
        school_name: r.school_name || '',
        educational_department: r.educational_department || '',
        result_status: r.result_status || '',
      };
      if (padded._subjectsParseError) {
        return { ...padded, valid: false, error: 'عمود subjects يجب أن يحتوي على JSON صحيح لمصفوفة المواد' };
      }
      const { valid, errors, data } = validateStudentRecord(padded, { requireAll: true });
      if (!valid) return { ...padded, valid: false, error: errors[0]?.message };
      const key = `${data.seat_number}::${data.academic_year}`;
      if (seen.has(key)) return { ...data, valid: false, error: 'مكرر داخل الملف' };
      seen.add(key);
      if (existing.has(key)) return { ...data, valid: false, error: 'موجود في قاعدة البيانات' };
      return { ...data, valid: true };
    });

    const summary = {
      total: preview.length,
      valid: preview.filter((r) => r.valid).length,
      invalid: preview.filter((r) => !r.valid).length,
      duplicate: preview.filter((r) => !r.valid && String(r.error || '').includes('مكرر')).length,
    };

    return response.ok(res, { records: preview, summary }, 'تم تحليل الملف');
  } catch (err) {
    logger.error('admin.imports.csv.exception', { error: err, adminId: session.admin.id });
    return response.fail(res, err.status || 500, err.message || 'تعذّر تحليل الملف');
  }
};