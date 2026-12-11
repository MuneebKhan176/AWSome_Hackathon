const fs = require('fs');
const path = require('path');
const db = require('./db');

(async () => {
  for (const file of fs.readdirSync(__dirname).filter((f) => f.endsWith('.sql')).sort()) {
    await db.query(fs.readFileSync(path.join(__dirname, file), 'utf8'));
    console.log('Applied', file);
  }
})()
  .catch((err) => { console.error('Migration failed:', err.message); process.exitCode = 1; })
  .finally(() => db.end());
