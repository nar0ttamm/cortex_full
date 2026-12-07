/**
 * Read-only export from the old database. Prints counts only.
 * Usage: node scripts/export-old-data.js <url-file> <out-json>
 */
const fs = require('fs');
const { Client } = require('../backend/node_modules/pg');

const url = fs.readFileSync(process.argv[2], 'utf8').trim();
const out = process.argv[3];

const TABLES = [
  'tenants',
  'user_profiles',
  'teams',
  'team_members',
  'projects',
  'leads',
  'lead_context',
  'calls',
  'call_queue',
  'call_transcripts',
  'call_events',
  'call_analytics',
  'appointments',
  'communications',
  'credentials',
  'knowledge_bases',
  'kb_products',
  'integration_sources',
  'integrations',
  'integration_logs',
  'google_calendar_tokens',
  'tenant_usage',
  'activity_logs',
  'demo_requests',
  'communication_suppressions',
  'usage_ledger',
  'billing_payments',
  'billing_webhook_events',
  'whatsapp_accounts',
  'whatsapp_webhook_events',
  'email_mailboxes',
  'platform_settings',
  'agent_profiles',
  'campaigns',
  'campaign_leads',
  'contact_locks',
  'kb_documents',
  'kb_chunks',
  'user_presence',
  'call_transfers',
  'lead_tasks',
];

function whereFor(table) {
  if (table === 'calls') return `WHERE COALESCE(status, '') <> 'failed'`;
  if (table === 'call_queue') {
    return `WHERE COALESCE(status, '') <> 'failed'
      AND (call_id IS NULL OR call_id NOT IN (SELECT id FROM calls WHERE COALESCE(status, '') = 'failed'))`;
  }
  if (['call_transcripts', 'call_events', 'call_analytics', 'call_transfers'].includes(table)) {
    return `WHERE call_id IS NULL OR call_id NOT IN (SELECT id FROM calls WHERE COALESCE(status, '') = 'failed')`;
  }
  return '';
}

(async () => {
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: false } });
  await client.connect();
  const data = {};
  const counts = {};
  for (const table of TABLES) {
    const exists = await client.query(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1`,
      [table]
    );
    if (!exists.rows.length) {
      counts[table] = 'missing';
      continue;
    }
    const rows = await client.query(`SELECT * FROM public.${table} ${whereFor(table)}`);
    data[table] = rows.rows;
    counts[table] = rows.rows.length;
  }
  const users = await client.query(
    `SELECT id, instance_id, aud, role, email, encrypted_password, email_confirmed_at,
            invited_at, confirmation_token, confirmation_sent_at, recovery_token,
            recovery_sent_at, email_change_token_new, email_change, email_change_sent_at,
            last_sign_in_at, raw_app_meta_data, raw_user_meta_data, is_super_admin,
            created_at, updated_at, phone, phone_confirmed_at, email_change_token_current,
            email_change_confirm_status, banned_until, reauthentication_token,
            reauthentication_sent_at, is_sso_user, deleted_at, is_anonymous
     FROM auth.users`
  );
  const identities = await client.query(`SELECT * FROM auth.identities`);
  data.auth_users = users.rows;
  data.auth_identities = identities.rows;
  counts.auth_users = users.rows.length;
  counts.auth_identities = identities.rows.length;
  await client.end();
  fs.writeFileSync(out, JSON.stringify(data));
  console.log(JSON.stringify(counts));
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
