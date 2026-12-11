// Small boundary validator (no extra dependency). Field specs describe allowed body keys;
// unknown keys are rejected so clients cannot write columns like business_id.
const { badRequest } = require('./errors');

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_TIMESTAMPTZ = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(\.\d{1,6})?(Z|[+-]([01]\d|2[0-3]):[0-5]\d)$/;
const SAFE_IDEMPOTENCY = /^[\x21-\x7E]{1,128}$/;

const isUuid = (v) => typeof v === 'string' && UUID.test(v);

function isValidCalendarDate(year, month, day) {
  const y = Number(year);
  const m = Number(month);
  const d = Number(day);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const t = {
  string: (max, opts = {}) => ({ kind: 'string', max, ...opts }),
  email: (opts = {}) => ({ kind: 'string', max: 254, email: true, transform: 'lower', ...opts }),
  url: (max = 500, opts = {}) => ({ kind: 'url', max, ...opts }),
  uuid: (opts = {}) => ({ kind: 'uuid', ...opts }),
  int: (min, max, opts = {}) => ({ kind: 'int', min, max, ...opts }),
  // NUMERIC values travel as strings end-to-end; never JS floats for money/quantities.
  decimal: (intDigits, scale, opts = {}) => ({ kind: 'decimal', intDigits, scale, min: 0, ...opts }),
  bool: (opts = {}) => ({ kind: 'bool', ...opts }),
  enumOf: (values, opts = {}) => ({ kind: 'enum', values, ...opts }),
  time: (opts = {}) => ({ kind: 'time', ...opts }),
  date: (opts = {}) => ({ kind: 'date', ...opts }),
  timestamptz: (opts = {}) => ({ kind: 'timestamptz', ...opts }),
  timezone: (opts = {}) => ({ kind: 'timezone', ...opts }),
  object: (maxBytes, opts = {}) => ({ kind: 'object', maxBytes, ...opts }),
  array: (itemSpec, opts = {}) => ({ kind: 'array', itemSpec, ...opts }),
};

function coerce(name, spec, raw) {
  if (raw === null || (raw === '' && spec.kind !== 'string')) {
    if (spec.nullable) return null;
    throw badRequest(`${name} is required`);
  }
  switch (spec.kind) {
    case 'string': {
      if (typeof raw !== 'string') throw badRequest(`${name} must be text`);
      if (raw.includes('\u0000')) throw badRequest(`${name} contains invalid characters`);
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
    case 'url': {
      if (typeof raw !== 'string') throw badRequest(`${name} must be text`);
      if (raw.includes('\u0000')) throw badRequest(`${name} contains invalid characters`);
      const v = raw.trim();
      if (v === '') {
        if (spec.nullable) return null;
        throw badRequest(`${name} is required`);
      }
      if (v.length > spec.max) throw badRequest(`${name} must be at most ${spec.max} characters`);
      try {
        const parsed = new URL(v);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol');
      } catch {
        throw badRequest(`${name} must be a valid http or https URL`);
      }
      return v;
    }
    case 'uuid':
      if (!isUuid(raw)) throw badRequest(`${name} must be a valid id`);
      return raw.toLowerCase();
    case 'int': {
      let n;
      if (typeof raw === 'number') {
        n = raw;
      } else if (typeof raw === 'string' && /^-?\d+$/.test(raw.trim())) {
        n = Number(raw.trim());
      } else {
        throw badRequest(`${name} must be a whole number from ${spec.min} to ${spec.max}`);
      }
      if (!Number.isInteger(n) || n < spec.min || n > spec.max) {
        throw badRequest(`${name} must be a whole number from ${spec.min} to ${spec.max}`);
      }
      return n;
    }
    case 'decimal': {
      let s;
      if (typeof raw === 'number') {
        if (!Number.isFinite(raw)) throw badRequest(`${name} must be a valid number`);
        s = raw.toString();
      } else if (typeof raw === 'string') {
        s = raw;
      } else {
        throw badRequest(`${name} must be a number with up to ${spec.scale} decimal places`);
      }
      const v = s.trim();
      const re = new RegExp(`^-?\\d{1,${spec.intDigits}}(\\.\\d{1,${spec.scale}})?$`);
      if (!re.test(v)) throw badRequest(`${name} must be a number with up to ${spec.scale} decimal places`);
      const isZero = /^-?0+(\.0+)?$/.test(v);
      if (spec.min !== undefined && v.startsWith('-') && !isZero) {
        throw badRequest(`${name} cannot be negative`);
      }
      if (spec.gtZero && (v.startsWith('-') || isZero)) {
        throw badRequest(`${name} must be greater than zero`);
      }
      if (v.startsWith('-') && isZero) return v.slice(1);
      return v;
    }
    case 'bool':
      if (typeof raw !== 'boolean') throw badRequest(`${name} must be true or false`);
      return raw;
    case 'enum': {
      if (typeof raw !== 'string') throw badRequest(`${name} must be one of: ${spec.values.join(', ')}`);
      const v = raw.trim().toUpperCase();
      if (!spec.values.includes(v)) throw badRequest(`${name} must be one of: ${spec.values.join(', ')}`);
      return v;
    }
    case 'time':
      if (typeof raw !== 'string' || !TIME.test(raw)) throw badRequest(`${name} must be a time like 22:00`);
      return raw;
    case 'date': {
      if (typeof raw !== 'string') throw badRequest(`${name} must be a YYYY-MM-DD date`);
      const m = DATE_ONLY.exec(raw.trim());
      if (!m || !isValidCalendarDate(m[1], m[2], m[3])) {
        throw badRequest(`${name} must be a valid YYYY-MM-DD date`);
      }
      return raw.trim();
    }
    case 'timestamptz': {
      if (typeof raw !== 'string') throw badRequest(`${name} must be an ISO date or timestamp`);
      const v = raw.trim();
      const dMatch = DATE_ONLY.exec(v);
      if (dMatch) {
        if (!isValidCalendarDate(dMatch[1], dMatch[2], dMatch[3])) {
          throw badRequest(`${name} must be a valid date`);
        }
        return spec.preserveDateOnly ? v : `${v}T00:00:00.000Z`;
      }
      const tsMatch = ISO_TIMESTAMPTZ.exec(v);
      if (!tsMatch || !isValidCalendarDate(tsMatch[1], tsMatch[2], tsMatch[3])) {
        throw badRequest(`${name} must be an ISO-8601 timestamp with timezone (e.g. 2026-12-11T10:00:00Z)`);
      }
      const ms = Date.parse(v);
      if (!Number.isFinite(ms)) throw badRequest(`${name} must be a valid timestamp`);
      return new Date(ms).toISOString();
    }
    case 'timezone':
      try {
        if (typeof raw !== 'string' || raw.length > 64) throw new Error();
        new Intl.DateTimeFormat('en', { timeZone: raw });
        return raw;
      } catch { throw badRequest(`${name} must be a valid IANA time zone, e.g. Asia/Karachi`); }
    case 'object':
      if (typeof raw !== 'object' || Array.isArray(raw)) throw badRequest(`${name} must be an object`);
      if (Object.prototype.hasOwnProperty.call(raw, '__proto__') || Object.prototype.hasOwnProperty.call(raw, 'constructor')) {
        throw badRequest(`${name} contains disallowed keys`);
      }
      if (Buffer.byteLength(JSON.stringify(raw)) > spec.maxBytes) throw badRequest(`${name} is too large`);
      if (spec.fields) {
        return parseBody(spec.fields, raw, { partial: spec.partial ?? false }).values;
      }
      return raw;
    case 'array': {
      if (!Array.isArray(raw)) throw badRequest(`${name} must be a list`);
      if (spec.minItems !== undefined && raw.length < spec.minItems) {
        throw badRequest(`${name} must have at least ${spec.minItems} item(s)`);
      }
      if (spec.maxItems !== undefined && raw.length > spec.maxItems) {
        throw badRequest(`${name} must have at most ${spec.maxItems} items`);
      }
      return raw.map((item, idx) => {
        if (spec.itemSpec && spec.itemSpec.kind === 'object' && spec.itemSpec.fields) {
          return parseBody(spec.itemSpec.fields, item, { prefix: `${name}[${idx}].` }).values;
        }
        return coerce(`${name}[${idx}]`, spec.itemSpec, item);
      });
    }
    default:
      throw new Error(`Unknown field kind ${spec.kind}`);
  }
}

// partial=true for PATCH: only provided keys are validated; required applies only on create.
function parseBody(fields, body, { partial = false, extra = {}, prefix = '' } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw badRequest('Request body must be a JSON object');
  const all = { ...fields, ...extra };
  const unknown = Object.keys(body).filter((k) => !(k in all) || all[k].readOnly || (partial && all[k].createOnly));
  if (unknown.length) throw badRequest(`Unknown or read-only field(s): ${unknown.join(', ')}`);

  const values = {};
  const extras = {};
  for (const [name, spec] of Object.entries(all)) {
    if (body[name] === undefined) {
      if (!partial && spec.required) throw badRequest(`${prefix}${name} is required`);
      continue;
    }
    (name in extra ? extras : values)[name] = coerce(`${prefix}${name}`, spec, body[name]);
  }
  if (partial && !Object.keys(values).length && !Object.keys(extras).length) throw badRequest('Nothing to update');
  return { values, extras };
}

function parsePaging(query) {
  const parseNonNegInt = (val, name, defaultVal, min, max) => {
    if (val === undefined) return defaultVal;
    if (typeof val !== 'string' && typeof val !== 'number') {
      throw badRequest(`${name} must be ${min} to ${max}`);
    }
    const s = String(val).trim();
    if (!/^\d+$/.test(s)) throw badRequest(`${name} must be ${min} to ${max}`);
    const n = Number(s);
    if (!Number.isInteger(n) || n < min || n > max) throw badRequest(`${name} must be ${min} to ${max}`);
    return n;
  };
  return {
    limit: parseNonNegInt(query.limit, 'limit', 50, 1, 100),
    offset: parseNonNegInt(query.offset, 'offset', 0, 0, 100000),
  };
}

function parseQuery(schema, query = {}) {
  if (!query || typeof query !== 'object' || Array.isArray(query)) throw badRequest('Invalid query parameters');
  const allowedKeys = new Set(['limit', 'offset', ...Object.keys(schema)]);
  const unknown = Object.keys(query).filter((k) => !allowedKeys.has(k));
  if (unknown.length) throw badRequest(`Unknown query parameter(s): ${unknown.join(', ')}`);

  const paging = parsePaging(query);
  const values = {};
  for (const [key, spec] of Object.entries(schema)) {
    const raw = query[key];
    if (raw === undefined) continue;
    if (typeof raw !== 'string') throw badRequest(`${key} must be a single query value`);
    if (raw.includes('\u0000')) throw badRequest(`${key} contains invalid characters`);
    if (spec.kind === 'boolString') {
      if (raw !== 'true' && raw !== 'false') throw badRequest(`${key} must be true or false`);
      values[key] = raw === 'true';
    } else {
      values[key] = coerce(key, spec, raw);
    }
  }
  return { ...paging, values };
}

function parseIdempotencyKey(req, { required = false } = {}) {
  const raw = req.get('idempotency-key');
  if (raw === undefined || raw === '') {
    if (required) throw badRequest('Idempotency-Key header is required');
    return null;
  }
  const key = raw.trim();
  if (!SAFE_IDEMPOTENCY.test(key)) {
    throw badRequest('Idempotency-Key must be 1 to 128 visible ASCII characters with no spaces');
  }
  return key;
}

function requireUuidParam(value, name = 'id') {
  if (!isUuid(value)) throw badRequest(`${name} must be a valid id`);
  return value.toLowerCase();
}

module.exports = { t, parseBody, parsePaging, parseQuery, parseIdempotencyKey, requireUuidParam, isUuid };
