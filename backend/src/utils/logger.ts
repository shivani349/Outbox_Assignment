const REDACTED_KEYS = new Set([
  'password',
  'smtpPass',
  'smtpPassEncrypted',
  'accessToken',
  'accessTokenEncrypted',
  'clientSecret',
  'sessionSecret',
  'authorization',
  'cookie',
]);

function redactObject(obj: unknown): unknown {
  if (obj === null || obj === undefined || typeof obj !== 'object') {
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(redactObject);
  }
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
    if (REDACTED_KEYS.has(key)) {
      result[key] = '[REDACTED]';
    } else if (typeof value === 'object' && value !== null) {
      result[key] = redactObject(value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function log(level: 'INFO' | 'WARN' | 'ERROR' | 'DEBUG', message: string, meta?: Record<string, unknown>) {
  const timestamp = new Date().toISOString();
  const safeMeta = meta ? redactObject(meta) : undefined;
  const entry = safeMeta ? `${timestamp} [${level}] ${message} ${JSON.stringify(safeMeta)}` : `${timestamp} [${level}] ${message}`;
  if (level === 'ERROR') {
    console.error(entry);
  } else if (level === 'WARN') {
    console.warn(entry);
  } else {
    console.log(entry);
  }
}

export const logger = {
  info: (msg: string, meta?: Record<string, unknown>) => log('INFO', msg, meta),
  warn: (msg: string, meta?: Record<string, unknown>) => log('WARN', msg, meta),
  error: (msg: string, meta?: Record<string, unknown>) => log('ERROR', msg, meta),
  debug: (msg: string, meta?: Record<string, unknown>) => {
    if (process.env.NODE_ENV !== 'production') {
      log('DEBUG', msg, meta);
    }
  },
};
