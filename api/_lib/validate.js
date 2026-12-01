const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES || 5 * 1024 * 1024);

const SEAT_MIN = 4;
const SEAT_MAX = 16;
const NAME_MAX = 200;
const YEAR_MAX = 20;
const GOV_MAX = 100;
const SCHOOL_MAX = 200;
const DEPT_MAX = 50;
const SUBJECT_MAX = 100;
const SUBJECTS_MAX = 30;
const STATUS_VALUES = ['ناجح', 'راسب', 'دور ثانٍ', 'دور ثاني', 'ناجح بدور', 'غياب'];

function sanitizeString(value, maxLength = 255) {
  if (typeof value !== 'string') return '';
  return value.replace(/[\u0000-\u001F\u007F]/g, ' ').trim().slice(0, maxLength);
}

function normalizeDigits(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value)
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[^\d]/g, '');
}

function isPositiveNumber(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;

  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    let aborted = false;

    req.on('data', (chunk) => {
      if (aborted) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        aborted = true;
        reject(Object.assign(new Error('حجم الطلب كبير جداً'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => {
      if (aborted) return;
      if (chunks.length === 0) return resolve({});
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        const parsed = JSON.parse(raw);
        if (!isPlainObject(parsed)) {
          return reject(Object.assign(new Error('صيغة الطلب غير صالحة'), { status: 400 }));
        }
        resolve(parsed);
      } catch {
        reject(Object.assign(new Error('تعذّر قراءة بيانات الطلب'), { status: 400 }));
      }
    });

    req.on('error', (err) => {
      if (aborted) return;
      aborted = true;
      reject(err);
    });
  });
}

function validateStudentRecord(input, { requireAll = true } = {}) {
  const errors = [];
  const clean = {};

  const name = sanitizeString(input.student_name, NAME_MAX);
  if (requireAll && !name) errors.push({ field: 'student_name', message: 'اسم الطالب مطلوب' });
  clean.student_name = name;

  const seat = normalizeDigits(input.seat_number);
  if (!seat) errors.push({ field: 'seat_number', message: 'رقم الجلوس مطلوب' });
  else if (seat.length < SEAT_MIN || seat.length > SEAT_MAX) {
    errors.push({ field: 'seat_number', message: `رقم الجلوس لازم يكون بين ${SEAT_MIN} و${SEAT_MAX} رقم` });
  }
  clean.seat_number = seat;

  const year = sanitizeString(input.academic_year, YEAR_MAX);
  if (requireAll && !year) errors.push({ field: 'academic_year', message: 'العام الدراسي مطلوب' });
  clean.academic_year = year;

  const gov = sanitizeString(input.governorate, GOV_MAX);
  if (requireAll && !gov) errors.push({ field: 'governorate', message: 'المحافظة مطلوبة' });
  clean.governorate = gov;

  const school = sanitizeString(input.school_name, SCHOOL_MAX);
  if (requireAll && !school) errors.push({ field: 'school_name', message: 'المدرسة مطلوبة' });
  clean.school_name = school;

  const dept = sanitizeString(input.educational_department, DEPT_MAX);
  if (requireAll && !dept) errors.push({ field: 'educational_department', message: 'القسم مطلوب' });
  clean.educational_department = dept;

  const total = Number(input.total_score);
  if (!isPositiveNumber(total)) errors.push({ field: 'total_score', message: 'الدرجة الكلية غير صالحة' });
  clean.total_score = isPositiveNumber(total) ? total : null;

  const max = Number(input.maximum_score);
  if (!isPositiveNumber(max) || max <= 0) {
    errors.push({ field: 'maximum_score', message: 'الدرجة العظمى غير صالحة' });
  }
  clean.maximum_score = isPositiveNumber(max) && max > 0 ? max : null;

  if (clean.total_score !== null && clean.maximum_score !== null) {
    if (clean.total_score > clean.maximum_score) {
      errors.push({ field: 'total_score', message: 'الدرجة الكلية أكبر من العظمى' });
    }
    clean.percentage = Number(((clean.total_score / clean.maximum_score) * 100).toFixed(2));
  } else {
    clean.percentage = null;
  }

  const status = sanitizeString(input.result_status, 30);
  if (requireAll && !status) errors.push({ field: 'result_status', message: 'حالة النتيجة مطلوبة' });
  else if (status && !STATUS_VALUES.includes(status)) {
    errors.push({ field: 'result_status', message: 'حالة النتيجة غير معروفة' });
  }
  clean.result_status = status;

  clean.is_published = input.is_published === true || input.is_published === 'true';

  const subjects = [];
  if (Array.isArray(input.subjects)) {
    if (input.subjects.length > SUBJECTS_MAX) {
      errors.push({ field: 'subjects', message: 'عدد المواد أكبر من المسموح' });
    } else {
      input.subjects.forEach((raw, index) => {
        if (!isPlainObject(raw)) return;
        const sName = sanitizeString(raw.name, SUBJECT_MAX);
        const sScore = Number(raw.score);
        const sMax = Number(raw.maximum_score);

        if (!sName) {
          errors.push({ field: `subjects[${index}].name`, message: 'اسم المادة مطلوب' });
          return;
        }
        if (!isPositiveNumber(sScore)) {
          errors.push({ field: `subjects[${index}].score`, message: 'درجة المادة غير صالحة' });
          return;
        }
        if (!isPositiveNumber(sMax) || sMax <= 0) {
          errors.push({ field: `subjects[${index}].maximum_score`, message: 'العظمى للمادة غير صالحة' });
          return;
        }
        if (sScore > sMax) {
          errors.push({ field: `subjects[${index}].score`, message: 'درجة المادة أكبر من العظمى' });
          return;
        }
        subjects.push({ name: sName, score: sScore, maximum_score: sMax });
      });
    }
  }
  clean.subjects = subjects;

  return { valid: errors.length === 0, errors, data: clean };
}

function isValidId(value) {
  if (value === null || value === undefined || value === '') return false;
  const n = Number(value);
  return Number.isInteger(n) && n > 0;
}

function csvSafe(value) {
  if (value === null || value === undefined) return '';
  const s = String(value);
  if (/^[=+\-@\t\r]/.test(s)) return `'${s}`;
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

module.exports = {
  sanitizeString,
  normalizeDigits,
  isPositiveNumber,
  isPlainObject,
  readJsonBody,
  validateStudentRecord,
  isValidId,
  csvSafe,
  STATUS_VALUES,
  SEAT_MIN,
  SEAT_MAX,
  MAX_BODY_BYTES,
};