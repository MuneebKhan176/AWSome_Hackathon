const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');

const env = process.env;
const host = env.DB_HOST;
const port = Number(env.DB_PORT || 5432);
const user = env.DB_USER;
const password = env.DB_PASSWORD;

if (!host || !user || !password) {
  throw new Error('DB_HOST, DB_USER and DB_PASSWORD are required; configure the RDS master credentials in backend/.env');
}

const ssl = env.DB_SSL === 'false' ? false : {
  rejectUnauthorized: true,
  ...(env.DB_SSL_CA && { ca: fs.readFileSync(path.resolve(__dirname, '..', env.DB_SSL_CA), 'utf8') }),
};

const pool = new Pool({
  host, port, user, ssl,
  database: env.DB_NAME || 'postgres',
  password,
  max: Number(env.DB_POOL_MAX || 10),
  min: Number(env.DB_POOL_MIN || 0),
  connectionTimeoutMillis: Number(env.DB_CONNECTION_TIMEOUT_MS || 8000),
});
pool.on('error', (err) => console.error('Database pool error:', err.message));

module.exports = pool;
