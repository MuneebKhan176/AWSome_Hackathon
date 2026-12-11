// Transaction helpers over the shared pool in Database/db.js (existing auth uses the same pool).
const pool = require('../../../../Database/db');

async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// Every tenant-owned query runs inside this. It sets transaction-local settings that the
// PostgreSQL row-level-security policies read (defence in depth behind explicit business_id filters).
function withTenant({ businessId, userId }, fn) {
  return withTransaction(async (client) => {
    await client.query(
      "SELECT set_config('app.business_id', $1, true), set_config('app.user_id', $2, true)",
      [businessId || '', userId || '']
    );
    return fn(client);
  });
}

// User-scoped (no business selected yet): e.g. "which businesses am I a member of?".
const withUser = (userId, fn) => withTenant({ businessId: null, userId }, fn);

async function ping(timeoutMs = 3000) {
  let timer;
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('DB ping timeout')), timeoutMs); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

module.exports = { pool, withTransaction, withTenant, withUser, ping };
