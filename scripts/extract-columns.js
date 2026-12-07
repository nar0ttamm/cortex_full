const fs = require('fs');
const raw = fs.readFileSync(process.argv[2], 'utf8');
let text = raw;
try {
  const outer = JSON.parse(raw);
  if (outer && typeof outer.result === 'string') text = outer.result;
} catch { /* plain text */ }
const a = text.indexOf('[');
const b = text.lastIndexOf(']');
const rows = JSON.parse(text.slice(a, b + 1));
const map = {};
for (const r of rows) {
  const k = `${r.table_schema}.${r.table_name}`;
  if (!map[k]) map[k] = [];
  map[k].push(r.column_name);
}
fs.writeFileSync(process.argv[3], JSON.stringify(map));
console.log(Object.keys(map).join(','));
