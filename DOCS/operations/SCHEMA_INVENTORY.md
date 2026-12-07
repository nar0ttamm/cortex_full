# Schema inventory (read-only, 2026-12-08)

Source: Supabase MCP against the current project (`aqvuvalazacenuavdebd`). No writes. `pg_dump` is not installed, so this is a catalog, not a DDL dump. `backend/migrations/0000_baseline.sql` was not generated as a full dump for that reason. The additive migration for this branch is `backend/migrations/20261208_master_build.sql` and must be applied only on the new Mumbai project.

## Extensions

`plpgsql`, `pgcrypto` 1.3, `uuid-ossp` 1.1, `pg_stat_statements` 1.11, `pg_trgm` 1.6, `vector` 0.8.0 (schema `extensions`), `supabase_vault` 0.3.1. Not installed: `pg_cron`, `pg_net`.

## Public tables (RLS on, force RLS off)

Counts from `list_tables` at inventory time:

| Table | Rows |
|---|---|
| tenants | 7 |
| user_profiles | 7 |
| teams | 5 |
| team_members | 3 |
| projects | 4 |
| leads | 22 |
| lead_context | 7 |
| calls | 16 |
| call_queue | 1 |
| call_transcripts | 11 |
| call_events | 11 |
| call_analytics | 4 |
| appointments | 1 |
| communications | 140 |
| communication_suppressions | 0 |
| credentials | 0 |
| integrations | 2 |
| integration_logs | 7 |
| integration_sources | 8 |
| knowledge_bases | 0 |
| kb_products | 3 |
| kb_documents | 0 |
| kb_chunks | 0 |
| google_calendar_tokens | 1 |
| email_mailboxes | 1 |
| whatsapp_accounts | 0 |
| whatsapp_webhook_events | 0 |
| demo_requests | 3 |
| activity_logs | 18 |
| tenant_usage | 9 |
| usage_ledger | 6 |
| billing_payments | 0 |
| billing_webhook_events | 0 |
| platform_settings | 3 |
| agent_profiles | 0 |
| campaigns | 0 |
| campaign_leads | 0 |
| contact_locks | 0 |
| user_presence | 1 |
| call_transfers | 0 |
| lead_tasks | 0 |

The ~118k failed call rows are not present. Migration `acme_failed_call_backup_20261115` is recorded in `supabase_migrations.schema_migrations`.

## Migrations on the live database vs git

Every file in `backend/migrations/` before this branch is recorded as applied. Two live migrations are not in git: `acme_failed_call_backup_20261115`, `index_fk_call_id_columns`. Nothing in the repo migration folder was missing from production.

Policies: not dumped. November documentation said RLS was on with zero policies. This inventory confirms RLS is on and force is off. Grants were not re-listed.

Storage buckets and cron jobs: not listed by the queries that ran. Cron extensions are absent, so there is no `pg_cron` schedule on this project.
