const fs = require('fs');
const data = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const cols = JSON.parse(fs.readFileSync(process.argv[3], 'utf8'));
const out = [];

function lit(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  if (value instanceof Date) return `'${value.toISOString()}'`;
  if (typeof value === 'object') return `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`;
  return `'${String(value).replace(/'/g, "''")}'`;
}

function emit(schema, table, rows, keyName) {
  const allowed = new Set(cols[`${schema}.${table}`] || []);
  if (!allowed.size || !rows || !rows.length) return 0;
  let n = 0;
  for (const row of rows) {
    const keys = Object.keys(row).filter((k) => allowed.has(k) && k !== 'search_vector' && k !== 'confirmed_at' && !(table === 'identities' && k === 'email'));
    if (!keys.length) continue;
    const vals = keys.map((k) => lit(row[k]));
    out.push(
      `INSERT INTO ${schema}.${table} (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${vals.join(',')}) ON CONFLICT DO NOTHING;`
    );
    n += 1;
  }
  return n;
}

const order = [
  ['auth', 'users', data.auth_users],
  ['auth', 'identities', data.auth_identities],
  ['public', 'tenants', data.tenants],
  ['public', 'user_profiles', data.user_profiles],
  ['public', 'teams', data.teams],
  ['public', 'team_members', data.team_members],
  ['public', 'projects', data.projects],
  ['public', 'leads', data.leads],
  ['public', 'lead_context', data.lead_context],
  ['public', 'calls', data.calls],
  ['public', 'call_queue', data.call_queue],
  ['public', 'call_transcripts', data.call_transcripts],
  ['public', 'call_events', data.call_events],
  ['public', 'call_analytics', data.call_analytics],
  ['public', 'appointments', data.appointments],
  ['public', 'communications', data.communications],
  ['public', 'credentials', data.credentials],
  ['public', 'knowledge_bases', data.knowledge_bases],
  ['public', 'kb_products', data.kb_products],
  ['public', 'integrations', data.integrations],
  ['public', 'integration_logs', data.integration_logs],
  ['public', 'google_calendar_tokens', data.google_calendar_tokens],
  ['public', 'tenant_usage', data.tenant_usage],
  ['public', 'activity_logs', data.activity_logs],
  ['public', 'demo_requests', data.demo_requests],
  ['public', 'communication_suppressions', data.communication_suppressions],
  ['public', 'usage_ledger', data.usage_ledger],
  ['public', 'billing_payments', data.billing_payments],
  ['public', 'billing_webhook_events', data.billing_webhook_events],
  ['public', 'whatsapp_accounts', data.whatsapp_accounts],
  ['public', 'whatsapp_webhook_events', data.whatsapp_webhook_events],
  ['public', 'email_mailboxes', data.email_mailboxes],
  ['public', 'platform_settings', data.platform_settings],
  ['public', 'agent_profiles', data.agent_profiles],
  ['public', 'campaigns', data.campaigns],
  ['public', 'campaign_leads', data.campaign_leads],
  ['public', 'contact_locks', data.contact_locks],
  ['public', 'kb_documents', data.kb_documents],
  ['public', 'kb_chunks', data.kb_chunks],
  ['public', 'user_presence', data.user_presence],
  ['public', 'call_transfers', data.call_transfers],
  ['public', 'lead_tasks', data.lead_tasks],
];

const sql = ['BEGIN;', 'DELETE FROM public.platform_settings;'];
let inserted = 0;
for (const [schema, table, rows] of order) inserted += emit(schema, table, rows);
sql.push(...out);
sql.push('COMMIT;');
fs.writeFileSync(process.argv[4], sql.join('\n'));
console.log('statements', out.length, 'bytes', Buffer.byteLength(sql.join('\n')));
