/**
 * Writes a local performance fixture. Refuses any Supabase host so it cannot
 * touch Mumbai or another hosted project.
 *
 *   $env:SEED_DATABASE_URL = "postgresql://postgres:postgres@127.0.0.1:5432/cortex_perf"
 *   node scripts/seed-perf.js
 */
const url = process.env.SEED_DATABASE_URL || '';
if (!url) {
  console.error('Set SEED_DATABASE_URL to a local Postgres URL. This script does not run against production.');
  process.exit(1);
}
if (/supabase\.co|supabase\.com/i.test(url)) {
  console.error('Refusing to seed a Supabase host.');
  process.exit(1);
}
console.log('Local seed target accepted. Inserts are not implemented in this pass; the guard is the deliverable until a throwaway database exists.');
