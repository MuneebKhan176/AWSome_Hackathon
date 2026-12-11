// Validates process environment once at startup. Fails fast with every problem listed.
const LOG_LEVELS = ['debug', 'info', 'warn', 'error'];

function loadConfig(processRole, env = process.env) {
  const errors = [];
  const str = (name, fallback) => {
    const v = env[name];
    return v === undefined || v === '' ? fallback : String(v).trim();
  };
  const int = (name, fallback, min, max) => {
    const raw = str(name);
    if (raw === undefined) return fallback;
    if (!/^-?\d+$/.test(raw)) {
      errors.push(`${name} must be an integer between ${min} and ${max}`);
      return fallback;
    }
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) errors.push(`${name} must be an integer between ${min} and ${max}`);
    return n;
  };
  const bool = (name, fallback) => {
    const raw = str(name);
    if (raw === undefined) return fallback;
    const low = raw.toLowerCase();
    if (low === 'true') return true;
    if (low === 'false') return false;
    errors.push(`${name} must be true or false`);
    return fallback;
  };
  const oneOf = (name, fallback, allowed) => {
    const v = str(name, fallback);
    if (!allowed.includes(v)) errors.push(`${name} must be one of: ${allowed.join(', ')}`);
    return v;
  };
  const url = (name) => {
    const v = str(name);
    if (v === undefined) return undefined;
    try {
      const parsed = new URL(v);
      if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol');
    } catch {
      errors.push(`${name} must be a valid http/https URL`);
    }
    return v;
  };

  const nodeEnv = oneOf('NODE_ENV', 'development', ['development', 'test', 'production']);
  const dbPort = int('DB_PORT', 5432, 1, 65535);
  const dbPoolMin = int('DB_POOL_MIN', 0, 0, 100);
  const dbPoolMax = int('DB_POOL_MAX', 10, 1, 200);
  if (dbPoolMin > dbPoolMax) errors.push('DB_POOL_MIN cannot exceed DB_POOL_MAX');
  const dbConnectionTimeoutMs = int('DB_CONNECTION_TIMEOUT_MS', 8000, 500, 60000);

  const defaultCurrency = str('DEFAULT_CURRENCY', 'PKR').toUpperCase();
  if (!/^[A-Z]{3}$/.test(defaultCurrency)) {
    errors.push('DEFAULT_CURRENCY must be a 3-letter ISO currency code (e.g. PKR)');
  }

  const defaultTimezone = str('DEFAULT_BUSINESS_TIMEZONE', 'Asia/Karachi');
  try {
    if (defaultTimezone.length > 64) throw new Error();
    new Intl.DateTimeFormat('en', { timeZone: defaultTimezone });
  } catch {
    errors.push('DEFAULT_BUSINESS_TIMEZONE must be a valid IANA time zone (e.g. Asia/Karachi)');
  }

  const corsAllowedOrigins = (str('CORS_ALLOWED_ORIGINS', '') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  for (const origin of corsAllowedOrigins) {
    try {
      const parsed = new URL(origin);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) {
        errors.push(`CORS_ALLOWED_ORIGINS contains invalid origin: ${origin}`);
      }
    } catch {
      errors.push(`CORS_ALLOWED_ORIGINS contains invalid origin: ${origin}`);
    }
  }

  const dbSslRaw = str('DB_SSL', 'true').toLowerCase();
  if (!['true', 'false'].includes(dbSslRaw)) errors.push('DB_SSL must be true or false');

  const s3Bucket = str('S3_BUCKET');
  if (s3Bucket !== undefined && !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(s3Bucket)) {
    errors.push('S3_BUCKET must be 3-63 lowercase letters, digits, dots, or hyphens');
  }
  const s3Endpoint = url('S3_ENDPOINT');
  const s3Region = str('S3_REGION', 'ap-southeast-2');
  const awsAccessKeyId = str('AWS_ACCESS_KEY_ID');
  const awsSecretAccessKey = str('AWS_SECRET_ACCESS_KEY');
  if (Boolean(awsAccessKeyId) !== Boolean(awsSecretAccessKey)) {
    errors.push('AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY must either both be set or both be omitted (for EC2 IAM role)');
  }

  const config = {
    processRole,
    nodeEnv,
    isProduction: nodeEnv === 'production',
    serviceName: str('SERVICE_NAME', processRole === 'worker' ? 'karobar-worker' : 'karobar-api'),
    port: int('PORT', 5000, 1, 65535),
    workerConcurrency: int('WORKER_CONCURRENCY', 1, 1, 32),
    workerHeartbeatSeconds: int('WORKER_HEARTBEAT_SECONDS', 60, 5, 3600),
    logLevel: oneOf('LOG_LEVEL', 'info', LOG_LEVELS),
    appBaseUrl: url('APP_BASE_URL'),
    apiBaseUrl: url('API_BASE_URL'),
    corsAllowedOrigins,
    db: {
      host: str('DB_HOST'),
      port: dbPort,
      name: str('DB_NAME', 'postgres'),
      user: str('DB_USER'),
      ssl: dbSslRaw !== 'false',
      poolMin: dbPoolMin,
      poolMax: dbPoolMax,
      connectionTimeoutMs: dbConnectionTimeoutMs,
    },
    defaults: {
      currency: defaultCurrency,
      timezone: defaultTimezone,
    },
    operations: {
      idempotencyRequired: bool('ORDERS_IDEMPOTENCY_REQUIRED', false),
      idempotencyTtlHours: int('IDEMPOTENCY_TTL_HOURS', 24, 1, 8760),
      defaultBranchRequired: bool('OPERATIONS_DEFAULT_BRANCH_REQUIRED', false),
      allowNegativeStockDefault: bool('INVENTORY_ALLOW_NEGATIVE_DEFAULT', false),
    },
    s3: {
      bucket: s3Bucket || null,
      region: s3Region,
      endpoint: s3Endpoint || null,
      forcePathStyle: bool('S3_FORCE_PATH_STYLE', false),
      presignPutTtlSeconds: int('S3_PRESIGN_PUT_TTL_SECONDS', 300, 60, 900),
      presignGetTtlSeconds: int('S3_PRESIGN_GET_TTL_SECONDS', 300, 60, 3600),
      maxUploadBytes: int('S3_MAX_UPLOAD_MB', 5, 1, 10) * 1024 * 1024,
      hasStaticCredentials: Boolean(awsAccessKeyId && awsSecretAccessKey),
    },
    supportAgent: {
      url: url('SUPPORT_AGENT_URL') || 'http://support-agent:7100',
      internalToken: str('SUPPORT_AGENT_INTERNAL_TOKEN', ''),
    },
  };

  if (processRole === 'api') {
    const secret = str('JWT_SECRET', '');
    if (secret.length < 32) errors.push('JWT_SECRET must be set (32+ characters)');
  }
  if (!config.db.host) errors.push('DB_HOST is required');
  if (!config.db.user) errors.push('DB_USER is required');
  if (!str('DB_PASSWORD')) errors.push('DB_PASSWORD is required (use the RDS master password)');
  if (config.isProduction && !config.db.ssl) errors.push('DB_SSL must be true in production');

  if (errors.length) {
    const err = new Error(`Invalid environment configuration:\n - ${errors.join('\n - ')}`);
    err.configErrors = errors;
    throw err;
  }
  return Object.freeze(config);
}

module.exports = { loadConfig };
