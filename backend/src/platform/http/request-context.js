const { randomUUID } = require('crypto');
const log = require('../observability/logger');

const SAFE_ID = /^[A-Za-z0-9._:-]{1,100}$/;

// Assigns requestId/correlationId, echoes them back, and logs one line per request.
function requestContext(req, res, next) {
  const incoming = req.get('x-request-id');
  req.requestId = incoming && SAFE_ID.test(incoming) ? incoming : randomUUID();
  const corr = req.get('x-correlation-id');
  req.correlationId = corr && SAFE_ID.test(corr) ? corr : req.requestId;
  res.setHeader('X-Request-Id', req.requestId);

  const started = process.hrtime.bigint();
  res.on('finish', () => {
    log.info('http_request', {
      requestId: req.requestId,
      correlationId: req.correlationId,
      method: req.method,
      route: req.baseUrl + (req.route?.path || ''),
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Number(process.hrtime.bigint() - started) / 1e6,
      businessId: req.ctx?.businessId,
      userId: req.ctx?.userId,
    });
  });
  next();
}

// Only used when the frontend is served from a different origin than the API.
function cors(allowed) {
  return (req, res, next) => {
    const origin = req.get('origin');
    if (origin && allowed.includes(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type, X-Business-Id, X-Request-Id, Idempotency-Key, X-Upload-Purpose, X-Policy-Filename, X-Policy-Object-Key');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
      if (req.method === 'OPTIONS') return res.sendStatus(204);
    }
    next();
  };
}

module.exports = { requestContext, cors };
