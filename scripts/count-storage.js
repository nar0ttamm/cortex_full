const fs = require('fs');
const { Client } = require('../backend/node_modules/pg');
const url = fs.readFileSync(process.argv[2], 'utf8').trim();
(async () => {
  const c = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await c.connect();
  const r = await c.query('SELECT count(*)::int AS n FROM storage.objects');
  console.log('storage_objects', r.rows[0].n);
  await c.end();
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
