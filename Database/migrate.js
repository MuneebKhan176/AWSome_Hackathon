// Applies numbered SQL files in order, once each, inside a transaction per file.
// Applied files are recorded in schema_migrations with a checksum; editing an applied
// file is rejected (write a new numbered file instead). 001-003 were written to be
// re-runnable, so databases migrated before tracking existed are adopted safely.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const db = require('./db');

const LOCK_KEY = 7356001; // pg_advisory_lock key: one migrator at a time

(async () => {
  const client = await db.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename   text PRIMARY KEY,
      checksum   char(64) NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )`);
    const { rows } = await client.query('SELECT filename, checksum FROM schema_migrations');
    const applied = new Map(rows.map((r) => [r.filename, r.checksum]));

    const files = fs.readdirSync(__dirname).filter((f) => /^\d{3}_.+\.sql$/.test(f)).sort();
    let count = 0;
    for (const file of files) {
      const sql = fs.readFileSync(path.join(__dirname, file), 'utf8').replace(/\r\n/g, '\n');
      const checksum = crypto.createHash('sha256').update(sql).digest('hex');
      // 006 was the old app-role grants migration. It is intentionally retired:
      // skip it on fresh databases; databases that already recorded it proceed to 007,
      // which removes the legacy role and its grants.
      if (file === '006_phase02_rls_grants.sql' && !applied.has(file)) {
        console.log('Skipping retired migration', file);
        continue;
      }
      if (applied.has(file)) {
        if (applied.get(file) !== checksum) throw new Error(`${file} changed after it was applied. Add a new numbered migration instead.`);
        continue;
      }
      try {
        await client.query('BEGIN');
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [file, checksum]);
        await client.query('COMMIT');
      } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`${file}: ${err.message}`);
      }
      console.log('Applied', file);
      count += 1;
    }
    console.log(count ? `Done: ${count} migration(s) applied` : 'Database is up to date');
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
    client.release();
  }
})()
  .catch((err) => { console.error('Migration failed:', err.message); process.exitCode = 1; })
  .finally(() => db.end());
