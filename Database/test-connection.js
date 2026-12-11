const db = require('./db');

db.query('SELECT version()')
  .then((res) => console.log(res.rows[0].version))
  .catch((err) => { console.error('Database error:', err.message); process.exitCode = 1; })
  .finally(() => db.end());
