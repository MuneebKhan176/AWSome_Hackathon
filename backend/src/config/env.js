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
    const n = Number(raw);
    if (!Number.isInteger(n) || n < min || n > max) errors.push(`${name} must be an integer between ${min} and ${max}`);
    return n;
  };
  const oneOf = (name, fallback, allowed) => {
    const v = str(name, fallback);
    if (!allowed.includes(v)) errors.push(`${name} must be one of: ${allowed.join(', ')}`);
    return v;
  };
  const url = (name) => {
    const v = str(name);
    if (v === undefined) return undefined;
    try { new URL(v); } catch { errors.push(`${name} must be a valid URL`); }
    return v;
  };

  const nodeEnv = oneOf('NODE_ENV', 'development', ['development', 'test', 'production']);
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
    corsAllowedOrigins: (str('CORS_ALLOWED_ORIGINS', '') || '').split(',').map((s) => s.trim()).filter(Boolean),
    awsRegion: str('AWS_REGION'),
    db: {
      host: str('DB_HOST'),
      user: str('DB_USER'),
      usesIamAuth: !str('DB_PASSWORD'),
      ssl: str('DB_SSL', 'true') !== 'false',
    },
    defaults: {
      currency: str('DEFAULT_CURRENCY', 'PKR'),
      timezone: str('DEFAULT_BUSINESS_TIMEZONE', 'Asia/Karachi'),
    },
  };

  if (processRole === 'api') {
    const secret = str('JWT_SECRET', '');
    if (secret.length < 32) errors.push('JWT_SECRET must be set (32+ characters)');
  }
  if (!config.db.host) errors.push('DB_HOST is required');
  if (!config.db.user) errors.push('DB_USER is required');
  if (config.db.usesIamAuth && !config.awsRegion) errors.push('AWS_REGION is required when DB_PASSWORD is empty (IAM DB auth)');
  // The API/worker intentionally reject the RDS master identity. The master
  // credentials belong only in backend/.env.bootstrap for the one-shot migrator.
  if (config.isProduction && config.db.user && /^(postgres|admin|master)$/i.test(config.db.user)) {
    errors.push('DB_USER is the RDS master identity; use karobar_app for the API/worker and keep master credentials in .env.bootstrap');
  }
  if (config.isProduction && !config.db.ssl) errors.push('DB_SSL must be true in production');

  if (errors.length) {
    const err = new Error(`Invalid environment configuration:\n - ${errors.join('\n - ')}`);
    err.configErrors = errors;
    throw err;
  }
  return Object.freeze(config);
}

module.exports = { loadConfig };
