require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const ROOT = path.resolve(__dirname, '..');
const FILES = [
  path.join(ROOT, 'database', 'schema.sql'),
  path.join(ROOT, 'database', 'indexes.sql'),
];

async function readFileSafe(filePath) {
  try {
    return await fs.promises.readFile(filePath, 'utf8');
  } catch (err) {
    throw new Error(`تعذّر قراءة الملف: ${filePath} — ${err.message}`);
  }
}

function maskUrl(url) {
  try {
    const u = new URL(url);
    if (u.password) u.password = '***';
    return u.toString();
  } catch {
    return '(invalid)';
  }
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error('خطأ: DATABASE_URL غير معرّف. انسخ .env.example إلى .env واملأ القيم.');
    process.exit(1);
  }

  console.log(`الاتصال بقاعدة البيانات: ${maskUrl(databaseUrl)}`);

  const pool = new Pool({
    connectionString: databaseUrl,
    ssl: databaseUrl.includes('neon.tech') ? { rejectUnauthorized: false } : false,
    max: 2,
  });

  try {
    await pool.query('SELECT 1');
    console.log('✓ الاتصال ناجح\n');

    console.log('تجهيز الامتدادات…');
    await pool.query('CREATE EXTENSION IF NOT EXISTS pg_trgm;');
    console.log('✓ pg_trgm\n');

    for (const file of FILES) {
      const name = path.basename(file);
      console.log(`تنفيذ ${name}…`);
      const sql = await readFileSafe(file);
      try {
        await pool.query(sql);
        console.log(`✓ ${name}\n`);
      } catch (err) {
        console.error(`✗ فشل تنفيذ ${name}`);
        console.error(`  ${err.message}`);
        if (err.position) console.error(`  position: ${err.position}`);
        if (err.detail) console.error(`  detail: ${err.detail}`);
        process.exitCode = 1;
        return;
      }
    }

    const tables = await pool.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' ORDER BY table_name`
    );
    console.log('الجداول الحالية:');
    tables.rows.forEach((row) => console.log(`  - ${row.table_name}`));

    const adminCount = await pool.query('SELECT COUNT(*)::int AS c FROM administrators');
    console.log(`\nعدد المشرفين: ${adminCount.rows[0].c}`);

    if (adminCount.rows[0].c === 0) {
      console.log('\n⚠ لا يوجد مشرفون بعد.');
      console.log('  شغّل: node database/seed-admin.js  أو  npm run create-admin');
    }

    console.log('\n✓ تم تجهيز قاعدة البيانات بنجاح');
  } catch (err) {
    console.error('فشل:', err.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
}

main();
