// Background worker entrypoint. Same codebase as server.js, separate process/container.
// Phase 01 ships only the process boundary: startup checks, heartbeat and graceful shutdown.
// Job handlers (outbox dispatch, daily close, reminders) are registered in Phase 07.
const { loadConfig } = require('./src/config/env');
const log = require('./src/platform/observability/logger');

const config = loadConfig('worker');
log.configure(config);

const { pool, ping } = require('./src/platform/database');
const jobs = []; // { name, intervalMs, run: async () => {} } — populated from Phase 07

let stopping = false;
const timers = [];

async function start() {
  try {
    await ping(5000);
    log.info('worker_started', { concurrency: config.workerConcurrency, jobs: jobs.map((j) => j.name) });
  } catch (err) {
    log.warn('worker_db_unreachable_at_start', { err });
  }

  timers.push(setInterval(() => {
    ping().then(() => log.debug('worker_heartbeat', { db: 'ok' }))
      .catch((err) => log.warn('worker_heartbeat', { db: 'unreachable', err }));
  }, config.workerHeartbeatSeconds * 1000));

  for (const job of jobs) {
    let running = false;
    timers.push(setInterval(async () => {
      if (running || stopping) return;
      running = true;
      try { await job.run(); } catch (err) { log.error('job_failed', { job: job.name, err }); } finally { running = false; }
    }, job.intervalMs));
  }
}

function shutdown(signal) {
  if (stopping) return;
  stopping = true;
  log.info('worker_stopping', { signal });
  timers.forEach(clearInterval);
  pool.end().finally(() => process.exit(0));
  setTimeout(() => process.exit(1), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

start();
