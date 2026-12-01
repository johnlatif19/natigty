const { Pool } = require('pg');

let pool = null;

function getPool() {
  if (pool) return pool;

  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('DATABASE_URL is not configured');
  }

  pool = new Pool({
    connectionString,
    ssl: connectionString.includes('neon.tech') || process.env.PGSSL === 'true'
      ? { rejectUnauthorized: false }
      : false,
    max: Number(process.env.PG_POOL_MAX || 5),
    idleTimeoutMillis: 10000,
    connectionTimeoutMillis: 8000,
    application_name: 'netigty',
  });

  pool.on('error', (err) => {
    if (process.env.NODE_ENV !== 'production') {
      console.error('[db] pool error', err.message);
    }
  });

  return pool;
}

async function query(text, params) {
  const client = getPool();
  return client.query(text, params);
}

async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch (_) { /* noop */ }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { query, withTransaction, getPool };