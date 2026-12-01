const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const CURRENT = LEVELS[process.env.LOG_LEVEL] || LEVELS.info;

function emit(level, event, meta = {}) {
  if (LEVELS[level] < CURRENT) return;

  const record = {
    ts: new Date().toISOString(),
    level,
    event,
    ...sanitize(meta),
  };

  const line = JSON.stringify(record);
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

function sanitize(meta) {
  const SENSITIVE = ['password', 'password_hash', 'token', 'secret', 'authorization', 'cookie', 'session'];
  const out = {};
  for (const [key, value] of Object.entries(meta)) {
    const lower = key.toLowerCase();
    if (SENSITIVE.some((s) => lower.includes(s))) {
      out[key] = '[redacted]';
    } else if (value instanceof Error) {
      out[key] = { message: value.message, name: value.name };
    } else {
      out[key] = value;
    }
  }
  return out;
}

const logger = {
  debug: (event, meta) => emit('debug', event, meta),
  info: (event, meta) => emit('info', event, meta),
  warn: (event, meta) => emit('warn', event, meta),
  error: (event, meta) => emit('error', event, meta),
  audit: (action, meta) => emit('info', `audit.${action}`, meta),
};

module.exports = logger;