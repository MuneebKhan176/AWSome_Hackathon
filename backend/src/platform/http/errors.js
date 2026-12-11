const log = require('../observability/logger');

class AppError extends Error {
  constructor(status, message, code, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const badRequest = (msg, details) => new AppError(400, msg, 'BAD_REQUEST', details);
const forbidden = (msg = 'You do not have permission to do that') => new AppError(403, msg, 'FORBIDDEN');
const notFound = (msg = 'Not found') => new AppError(404, msg, 'NOT_FOUND');
const conflict = (msg) => new AppError(409, msg, 'CONFLICT');
const unsupportedMediaType = (msg) => new AppError(415, msg, 'UNSUPPORTED_MEDIA_TYPE');
const unprocessable = (msg, details) => new AppError(422, msg, 'UNPROCESSABLE_ENTITY', details);
const serviceUnavailable = (msg, details) => new AppError(503, msg, 'SERVICE_UNAVAILABLE', details);

// Translates PostgreSQL errors into safe client messages. Constraint names map to
// friendly text through the `conflicts` registry that modules populate.
const conflictMessages = {};
function registerConflictMessages(map) { Object.assign(conflictMessages, map); }

function fromPg(err) {
  switch (err.code) {
    case '23505': return conflict(conflictMessages[err.constraint] || 'A record with these details already exists');
    case '23503': return badRequest(conflictMessages[err.constraint] || 'A referenced record does not exist in this business');
    case '23514': return badRequest(conflictMessages[err.constraint] || 'A value is outside the allowed range');
    case '23502': return badRequest(`${err.column || 'A required field'} is required`);
    case '22021': case '22001': return badRequest('A text value contains invalid characters or is too long');
    case '22P02': case '22007': case '22008': case '22003': return badRequest('A value has the wrong format');
    case '42501': return forbidden(); // includes row-level security violations
    default: return null;
  }
}

// Express error handler. Keeps the existing `{ error }` response shape used by the frontend.
function errorHandler(err, req, res, next) { // eslint-disable-line no-unused-vars
  let e = err instanceof AppError ? err : (err.code && fromPg(err));
  if (!e && err.type === 'entity.parse.failed') e = badRequest('Invalid request body');
  if (!e && err.type === 'entity.too.large') e = new AppError(413, 'Request payload is too large', 'PAYLOAD_TOO_LARGE');
  if (!e && err.status && err.status < 500) e = new AppError(err.status, 'Invalid request body', 'BAD_REQUEST');
  if (!e) {
    log.error('unhandled_error', { requestId: req.requestId, method: req.method, path: req.originalUrl?.split('?')[0], err });
    return res.status(500).json({ error: 'Something went wrong on the server', requestId: req.requestId });
  }

  const context = {
    requestId: req.requestId,
    method: req.method,
    path: req.originalUrl?.split('?')[0],
    status: e.status,
    code: e.code,
  };
  if (e.status >= 500) {
    log.error('request_failed', { ...context, message: e.message, err });
  } else {
    // Log the reason for a 4xx rejection without logging request bodies or credentials.
    log.warn('request_rejected', { ...context, message: e.message, ...(e.details && { details: e.details }) });
  }

  res.status(e.status).json({ error: e.message, code: e.code, ...(e.details && { details: e.details }), requestId: req.requestId });
}

module.exports = { AppError, badRequest, forbidden, notFound, conflict, unsupportedMediaType, unprocessable, serviceUnavailable, registerConflictMessages, errorHandler };
