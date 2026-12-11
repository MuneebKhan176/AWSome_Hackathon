// Small boundary validator (no extra dependency). Field specs describe allowed body keys;
// unknown keys are rejected so clients cannot write columns like business_id.
const { badRequest } = require('./errors');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

const isUuid = (v) => typeof v === 'string' && UUID.test(v);

const t = {
  string: (max, opts = {}) => ({ kind: 'string', max, ...opts }),
  email: (opts = {}) => ({ kind: 'string', max: 254, email: true, transform: 'lower', ...opts }),
  uuid: (opts = {}) => ({ kind: 'uuid', ...opts }),
  int: (min, max, opts = {}) => ({ kind: 'int', min, max, ...opts }),
  // NUMERIC values travel as strings end-to-end; never JS floats for money/quantities.
  decimal: (intDigits, scale, opts = {}) => ({ kind: 'decimal', intDigits, scale, min: 0, ...opts }),
  bool: (opts = {}) => ({ kind: 'bool', ...opts }),
  enumOf: (values, opts = {}) => ({ kind: 'enum', values, ...opts }),
  time: (opts = {}) => ({ kind: 'time', ...opts }),
  timezone: (opts = {}) => ({ kind: 'timezone', ...opts }),
  object: (maxBytes, opts = {}) => ({ kind: 'object', maxBytes, ...opts }),
};

function coerce(name, spec, raw) {
  if (raw === null || (raw === '' && spec.kind !== 'string')) {
    if (spec.nullable) return null;
    throw badRequest(`${name} is required`);
  }
  switch (spec.kind) {
    case 'string': {
      if (typeof raw !== 'string') throw badRequest(`${name} must be text`);
      let v = raw.trim();
      if (spec.transform === 'upper') v = v.toUpperCase();
      if (spec.transform === 'lower') v = v.toLowerCase();
      if (v === '') {
        if (spec.nullable) return null;
        throw badRequest(`${name} is required`);
      }
      if (v.length > spec.max) throw badRequest(`${name} must be at most ${spec.max} characters`);
      if (spec.min && v.length < spec.min) throw badRequest(`${name} must be at least ${spec.min} characters`);
      if (spec.pattern && !spec.pattern.test(v)) throw badRequest(spec.patternMessage || `${name} has an invalid format`);
      if (spec.email && !EMAIL.test(v)) throw badRequest(`${name} must be a valid email address`);
      return v;
    }
    case 'uuid':
      if (!isUuid(raw)) throw badRequest(`${name} must be a valid id`);
      return raw.toLowerCase();
    case 'int': {
      const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) throw badRequest(`${name} must be a whole number from ${spec.min} to ${spec.max}`);
      return n;
    }
    case 'decimal': {
      const s = typeof raw === 'number' && Number.isFinite(raw) ? String(raw) : raw;
      const re = new RegExp(`^-?\\d{1,${spec.intDigits}}(\\.\\d{1,${spec.scale}})?$`);
      if (typeof s !== 'string' || !re.test(s.trim())) throw badRequest(`${name} must be a number with up to ${spec.scale} decimal places`);
      const v = s.trim();
      if (spec.min !== undefined && v.startsWith('-') && !/^-0+(\.0+)?$/.test(v)) throw badRequest(`${name} cannot be negative`);
      return v;
    }
    case 'bool':
      if (typeof raw !== 'boolean') throw badRequest(`${name} must be true or false`);
      return raw;
    case 'enum': {
      const v = typeof raw === 'string' ? raw.trim().toUpperCase() : raw;
      if (!spec.values.includes(v)) throw badRequest(`${name} must be one of: ${spec.values.join(', ')}`);
      return v;
    }
    case 'time':
      if (typeof raw !== 'string' || !TIME.test(raw)) throw badRequest(`${name} must be a time like 22:00`);
      return raw;
    case 'timezone':
      try {
        if (typeof raw !== 'string' || raw.length > 64) throw new Error();
        new Intl.DateTimeFormat('en', { timeZone: raw });
        return raw;
      } catch { throw badRequest(`${name} must be a valid IANA time zone, e.g. Asia/Karachi`); }
    case 'object':
      if (typeof raw !== 'object' || Array.isArray(raw)) throw badRequest(`${name} must be an object`);
      if (Buffer.byteLength(JSON.stringify(raw)) > spec.maxBytes) throw badRequest(`${name} is too large`);
      return raw;
    default:
      throw new Error(`Unknown field kind ${spec.kind}`);
  }
}

// partial=true for PATCH: only provided keys are validated; required applies only on create.
function parseBody(fields, body, { partial = false, extra = {} } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('Request body must be a JSON object');
  const all = { ...fields, ...extra };
  const unknown = Object.keys(body).filter((k) => !(k in all) || all[k].readOnly || (partial && all[k].createOnly));
  if (unknown.length) throw badRequest(`Unknown or read-only field(s): ${unknown.join(', ')}`);

  const values = {};
  const extras = {};
  for (const [name, spec] of Object.entries(all)) {
    if (body[name] === undefined) {
      if (!partial && spec.required) throw badRequest(`${name} is required`);
      continue;
    }
    (name in extra ? extras : values)[name] = coerce(name, spec, body[name]);
  }
  if (partial && !Object.keys(values).length && !Object.keys(extras).length) throw badRequest('Nothing to update');
  return { values, extras };
}

function parsePaging(query) {
  const limit = query.limit === undefined ? 50 : Number(query.limit);
  const offset = query.offset === undefined ? 0 : Number(query.offset);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw badRequest('limit must be 1 to 100');
  if (!Number.isInteger(offset) || offset < 0 || offset > 100000) throw badRequest('offset must be 0 or more');
  return { limit, offset };
}

function requireUuidParam(value, name = 'id') {
  if (!isUuid(value)) throw badRequest(`${name} must be a valid id`);
  return value.toLowerCase();
}

module.exports = { t, parseBody, parsePaging, requireUuidParam, isUuid };
