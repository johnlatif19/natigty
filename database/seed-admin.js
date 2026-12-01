require('dotenv').config();
const readline = require('readline');
const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const MIN_USERNAME = 4;
const MIN_PASSWORD = 12;
const BCRYPT_ROUNDS = Number(process.env.BCRYPT_ROUNDS || 12);

function ask(query, { hidden = false } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout,
      terminal: true,
    });

    if (hidden) {
      const stdin = process.stdin;
      process.stdout.write(query);
      const chars = [];

      const onData = (chunk) => {
        const str = chunk.toString('utf8');
        for (const ch of str) {
          if (ch === '\n' || ch === '\r' || ch === '\u0004') {
            stdin.removeListener('data', onData);
            stdin.setRawMode?.(false);
            stdin.pause();
            process.stdout.write('\n');
            rl.close();
            resolve(chars.join(''));
            return;
          }
          if (ch === '\u0003') {
            process.stdout.write('\n');
            process.exit(1);
          }
          if (ch === '\u007F' || ch === '\b') {
            chars.pop();
            continue;
          }
          chars.push(ch);
        }
      };

      stdin.setRawMode?.(true);
      stdin.resume();
      stdin.setEncoding('utf8');
      stdin.on('data', onData);
      return;
    }

    rl.question(query, (answer) => {
      rl.close();
      resolve(answer);
    });
  });
}

function validateUsername(value) {
  const clean = String(value || '').trim();
  if (clean.length < MIN_USERNAME) return `اسم المستخدم لازم ${MIN_USERNAME} أحرف على الأقل`;
  if (!/^[a-zA-Z0-9_.-]+$/.test(clean)) return 'اسم المستخدم يقبل حروف إنجليزية وأرقام و . _ - فقط';
  if (clean.length > 80) return 'اسم المستخدم طويل جداً';
  return '';
}

function validatePassword(value) {
  const pass = String(value || '');
  if (pass.length < MIN_PASSWORD) return `كلمة المرور لازم ${MIN_PASSWORD} حرف على الأقل`;
  if (!/[A-Z]/.test(pass)) return 'لازم تحتوي على حرف كبير واحد على الأقل';
  if (!/[a-z]/.test(pass)) return 'لازم تحتوي على حرف صغير واحد على الأقل';
  if (!/[0-9]/.test(pass)) return 'لازم تحتوي على رقم واحد على الأقل';
  if (!/[^A-Za-z0-9]/.test(pass)) return 'لازم تحتوي على رمز خاص واحد على الأقل';
  return '';
}

async function upsertAdmin(pool, username, passwordHash, { update }) {
  if (update) {
    const result = await pool.query(
      `UPDATE administrators
       SET password_hash = $1, updated_at = NOW()
       WHERE username = $2
       RETURNING id, username`,
      [passwordHash, username]
    );
    return result.rows[0] || null;
  }

  const result = await pool.query(
    `INSERT INTO administrators (username, password_hash)
     VALUES ($1, $2)
     RETURNING id, username`,
    [username, passwordHash]
  );
  return result.rows[0];
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('خطأ: DATABASE_URL غير معرّف في .env');
    process.exit(1);
  }

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes('neon.tech') ? { rejectUnauthorized: false } : false,
  });

  try {
    await pool.query('SELECT 1');
    console.log('تم الاتصال بقاعدة البيانات بنجاح.\n');

    const mode = await ask('اختر: (1) إنشاء مشرف جديد  (2) تحديث كلمة مرور مشرف موجود [1]: ');
    const update = mode.trim() === '2';

    const username = (await ask('اسم المستخدم: ')).trim();
    const userError = validateUsername(username);
    if (userError) {
      console.error(`خطأ: ${userError}`);
      process.exit(1);
    }

    if (update) {
      const exists = await pool.query('SELECT id FROM administrators WHERE username = $1', [username]);
      if (exists.rows.length === 0) {
        console.error(`خطأ: لا يوجد مشرف بالاسم "${username}"`);
        process.exit(1);
      }
    } else {
      const exists = await pool.query('SELECT id FROM administrators WHERE username = $1', [username]);
      if (exists.rows.length > 0) {
        console.error('خطأ: اسم المستخدم مستخدم بالفعل. استخدم الوضع (2) لتحديث كلمة المرور.');
        process.exit(1);
      }
    }

    const password = await ask('كلمة المرور: ', { hidden: true });
    const passwordError = validatePassword(password);
    if (passwordError) {
      console.error(`خطأ: ${passwordError}`);
      process.exit(1);
    }

    const confirm = await ask('تأكيد كلمة المرور: ', { hidden: true });
    if (confirm !== password) {
      console.error('خطأ: كلمتا المرور غير متطابقتين');
      process.exit(1);
    }

    console.log('\nجارِ توليد hash…');
    const hash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const admin = await upsertAdmin(pool, username, hash, { update });

    console.log('\n✓ تم بنجاح');
    console.log(`  ID: ${admin.id}`);
    console.log(`  Username: ${admin.username}`);
    console.log(`  ${update ? 'تم تحديث كلمة المرور' : 'تم إنشاء المشرف'}`);
    console.log('\nأضف القيم التالية إلى متغيرات البيئة على Vercel:');
    console.log(`  ADMIN_USERNAME=${admin.username}`);
    console.log(`  ADMIN_PASSWORD_HASH=${hash}`);
    console.log('\nملاحظة: ADMIN_USERNAME يُستخدم كتحقق إضافي، لكن كلمة المرور الفعلية تُتحقق من الجدول.');
  } catch (err) {
    console.error('فشل:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
