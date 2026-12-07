# Implementation decisions

Append-only. Locked product decisions stay in `DECISIONS.md`.

- **DL-15.** After M15, `get_project_url` returned `https://adtatglfqutaqrbkxwcm.supabase.co`. Public schema was empty. Applied `0000_baseline.sql` and the repo migrations through `20261208_master_build.sql` on that project only. `tenants.plan` allows `trial`. No production env change. No data copy.

- **DL-16.** Copied eligible rows from the old database into Mumbai with a read-only select. Failed calls and rows that pointed at them were left out. Storage had no objects. Production Vercel variables were not changed.

- **DL-18.** Owner asked to keep signup mail on Supabase’s default sender and to leave account MFA out of this build. Voice `check_slot` and `book_site_visit` call the existing slot rules. `book_appointment` uses that same booking path. A duplicate lead-and-slot returns the existing appointment instead of a second row.

- **DL-17.** Production cutover on 2026-12-08. `DATABASE_URL` (transaction pooler, port 6543), `SUPABASE_URL`, the CRM public URL and anon key, and the service role on `cortex-backend-api` and `crm` now point at Mumbai (`adtatglfqutaqrbkxwcm`). Redeployed the existing production commit `72cf12c` for both projects (region `bom1`). Did not deploy `master-build` and did not set `CALL_QUEUE_ENABLED`. Landing has no environment variables. Auth site URL is `https://crm.cortexflow.in`. Redirect allow list: `https://crm.cortexflow.in/**`, `http://localhost:3000/**`, `https://*.vercel.app/**`. Confirm email is on and the email provider is enabled. Custom SMTP and account MFA were not changed. The service-role file and the database password file were deleted from the machine after the check. Auth admin listed 9 users, 7 confirmed.

## 2026-12-08 continuation

- **DL-12.** Live Supabase MCP returned `https://aqvuvalazacenuavdebd.supabase.co`. That is the old project. No SQL was sent to it in this session. `.cursor/mcp.json` now requests `adtatglfqutaqrbkxwcm`. The running MCP process does not reload from that file by itself.
- **DL-13.** Cursor's browser reached the Supabase sign-in page for the Mumbai project. It is not authenticated. The desktop Chrome window was not the foreground app. No dashboard setting was changed.
- **DL-14.** Git: `master-build` is `d148d98`, which contains `fd16347`. Local `main` is `72cf12c` and tracks `origin/main`. Working tree was clean before this continuation. Site-visit slot rules were added in code only. The migration file was not applied.

## 2026-12-08

- **DL-1.** Supabase MCP is connected and scoped to the existing project (`aqvuvalazacenuavdebd`). It cannot create a second project. P1 create/copy/cutover is `BLOCKED(manual:M2)` and `BLOCKED(manual:M3)`. The old project is read-only from this work. No migration will be applied to it.
- **DL-2.** `pg_dump` and `psql` are not installed. `supabase` CLI is not installed. Docker and Vercel CLI are installed. Schema inventory uses read-only catalog queries, not a dump.
- **DL-3.** Live `calls` is 16 rows and `call_queue` is 1 row (MCP `list_tables`, 2026-12-08). The ~118k failed rows are already gone (migration `acme_failed_call_backup_20261115` is in `supabase_migrations.schema_migrations`). Copy rules still exclude `status = failed`.
- **DL-4.** Live migrations include every file in `backend/migrations/` plus two that are not in git: `acme_failed_call_backup_20261115`, `index_fk_call_id_columns`. Repo migrations were not missing in production.
- **DL-5.** Extensions on the live DB: `plpgsql`, `pgcrypto`, `uuid-ossp`, `pg_stat_statements`, `pg_trgm`, `vector` (schema `extensions`), `supabase_vault`. `pg_cron` and `pg_net` are not installed. They are for the new Mumbai project only.
- **DL-6.** Pool size moves from hardcoded `max: 2` to env `PG_POOL_MAX` default 4 (inside 3–5) and `PG_IDLE_TIMEOUT_MS` default 10000. Transaction-mode pooler remains a connection-string concern (`DATABASE_URL` port 6543), documented in `ENV_MIGRATION.md`. Not cut over.
- **DL-7.** Circuit breaker state lives in `platform_settings` key `circuit_breaker` so no new table is required for the hot path. New tables are still added where the plan names them (`phone_numbers`, `usage_events`, `usage_daily`, `outbound_messages`, `support_reports`, `project_managers`).
- **DL-8.** `VOICE_CONTRACT_VERSION` integer is `1` on both sides.
- **DL-9.** Eval bench runs text-mode. If `OPENAI_API_KEY` is absent, the suite is written and a dry structural check runs; live model runs are logged in `KNOWN_ISSUES.md` rather than calling a vendor with no key.
- **DL-10.** Browser voice demo and in-CRM voice stay behind a default-off flag if a safe browser transport cannot be finished in this pass. Text sandbox is the shipped path.
- **DL-11.** Landing visual theme (colors, existing CSS variables) is not replaced. New sections use the same tokens.
