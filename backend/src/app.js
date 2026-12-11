const express = require('express');
const authRoutes = require('../Authentication_System/routes');
const healthRoutes = require('./platform/health/routes');
const { requestContext, cors } = require('./platform/http/request-context');
const { errorHandler } = require('./platform/http/errors');
const businessModuleRoutes = require('./modules/routes');

function createApp(config) {
  const app = express();
  app.locals.config = config;
  app.disable('x-powered-by');
  app.set('trust proxy', 1); // one reverse proxy (Nginx/Caddy) in front of the API

  app.use(requestContext);
  if (config.corsAllowedOrigins.length) app.use(cors(config.corsAllowedOrigins));
  // This endpoint accepts a raw PDF stream, not JSON or multipart form data.
  // Register it before express.json so the original bytes are preserved.
  app.use('/api/support/policy-pdf', express.raw({
    type: ['application/pdf', 'application/octet-stream'],
    limit: '10mb',
  }));
  app.use(express.json({ limit: '128kb' }));

  app.use('/api/health', healthRoutes);
  app.use('/api/auth', authRoutes); // existing auth system, unchanged
  app.use('/api', businessModuleRoutes);

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
