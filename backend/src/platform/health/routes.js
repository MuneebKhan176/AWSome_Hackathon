const router = require('express').Router();
const { ping } = require('../database');

const startedAt = Date.now();

// Liveness: process is up. Used by the container healthcheck.
router.get('/', (req, res) => {
  res.json({ status: 'ok', service: req.app.locals.config.serviceName, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000) });
});

// Readiness: dependencies reachable. Used by deploy health gates.
router.get('/ready', async (req, res) => {
  try {
    await ping();
    res.json({ status: 'ready', checks: { database: 'ok' } });
  } catch {
    res.status(503).json({ status: 'not_ready', checks: { database: 'unreachable' } });
  }
});

module.exports = router;
