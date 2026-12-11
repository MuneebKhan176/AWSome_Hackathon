// Minimal structured JSON logger (stdout). CloudWatch-friendly; no secrets or tokens.
const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
let base = { service: process.env.SERVICE_NAME || 'karobar', env: process.env.NODE_ENV || 'development' };
let threshold = LEVELS[process.env.LOG_LEVEL] || LEVELS.info;

function configure({ serviceName, nodeEnv, logLevel }) {
  base = { service: serviceName, env: nodeEnv };
  threshold = LEVELS[logLevel] || LEVELS.info;
}

function write(level, msg, fields) {
  if (LEVELS[level] < threshold) return;
  const line = { time: new Date().toISOString(), level, msg, ...base, ...fields };
  if (fields && fields.err instanceof Error) {
    line.err = { message: fields.err.message, code: fields.err.code, stack: fields.err.stack };
  }
  (level === 'error' ? process.stderr : process.stdout).write(`${JSON.stringify(line)}\n`);
}

module.exports = {
  configure,
  debug: (msg, f) => write('debug', msg, f),
  info: (msg, f) => write('info', msg, f),
  warn: (msg, f) => write('warn', msg, f),
  error: (msg, f) => write('error', msg, f),
};
