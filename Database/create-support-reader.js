// Creates/rotates the dedicated read-only database login after schema migrations.
const pool = require('./db');
const ROLE = 'karobar_support_reader';

async function main() {
  const password = String(process.env.SUPPORT_DB_PASSWORD || '');
  if (password.length < 24) throw new Error('Set SUPPORT_DB_PASSWORD to a random value of at least 24 characters in backend/.env');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'karobar_support_reader') THEN CREATE ROLE karobar_support_reader NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS; END IF; END $$");
    const quoted = (await client.query('SELECT quote_literal($1) AS value', [password])).rows[0].value;
    await client.query('ALTER ROLE ' + ROLE + ' LOGIN PASSWORD ' + quoted);
    await client.query('ALTER ROLE ' + ROLE + ' SET default_transaction_read_only = on');
    await client.query("ALTER ROLE " + ROLE + " SET statement_timeout = '5s'");
    await client.query("ALTER ROLE " + ROLE + " SET idle_in_transaction_session_timeout = '10s'");
    await client.query('GRANT CONNECT ON DATABASE postgres TO ' + ROLE);
    await client.query('GRANT USAGE ON SCHEMA public TO ' + ROLE);
    await client.query('GRANT SELECT ON TABLE business_transactions, support_faqs, support_knowledge_chunks TO ' + ROLE);
    await client.query('COMMIT');
    console.log('Configured database login karobar_support_reader (read-only).');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}
main().catch((error) => { console.error('Support reader setup failed:', error.message); process.exitCode = 1; });
