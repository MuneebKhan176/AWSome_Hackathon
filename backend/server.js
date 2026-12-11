// API process entrypoint. Same codebase as worker.js; separate process/container.
const { loadConfig } = require('./src/config/env');
const log = require('./src/platform/observability/logger');

const config = loadConfig('api');
log.configure(config);

const { createApp } = require('./src/app');
const { pool } = require('./src/platform/database');

const server = createApp(config).listen(config.port, () => {
  log.info('api_started', { port: config.port, url: `http://localhost:${config.port}` });
});

function shutdown(signal) {
  log.info('api_stopping', { signal });
  server.close(() => pool.end().finally(() => process.exit(0)));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
