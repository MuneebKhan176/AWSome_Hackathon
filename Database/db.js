const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const { Signer } = require('@aws-sdk/rds-signer');

const env = process.env;
const host = env.DB_HOST;
const port = Number(env.DB_PORT || 5432);
const user = env.DB_USER || 'postgres';

// IAM tokens last 15 minutes, so pg asks for a fresh one on every new connection
const signer = env.DB_PASSWORD
  ? null
  : new Signer({ region: env.AWS_REGION, hostname: host, port, username: user });

const ssl = env.DB_SSL === 'false' ? false : {
  rejectUnauthorized: true,
  ...(env.DB_SSL_CA && { ca: fs.readFileSync(path.resolve(__dirname, '..', env.DB_SSL_CA), 'utf8') }),
};

const pool = new Pool({
  host, port, user, ssl,
  database: env.DB_NAME || 'postgres',
  password: env.DB_PASSWORD || (() => signer.getAuthToken()),
  max: Number(env.DB_POOL_MAX || 10),
  min: Number(env.DB_POOL_MIN || 0),
  connectionTimeoutMillis: Number(env.DB_CONNECTION_TIMEOUT_MS || 8000),
});
pool.on('error', (err) => console.error('Database pool error:', err.message));

module.exports = pool;
