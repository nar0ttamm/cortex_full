# Progress

Branch: `master-build`.

| Task | Status | Notes |
|---|---|---|
| Plan docs and scenarios file | done | |
| P1.1–P1.2 | done | Read-only inventory. No dump tool. |
| P1.3 | done | Mumbai project `adtatglfqutaqrbkxwcm` verified via MCP URL. |
| P1.4 | done | Empty public schema. Baseline plus repo migrations applied there. Extensions including pg_cron and pg_net were already present. |
| P1.5 | done | Copied rows into Mumbai. Failed calls excluded (0 failed rows on Mumbai). Storage objects on the old project: 0. |
| P1.6 | done | Pool defaults. `ENV_MIGRATION.md`. |
| P1.7 | done | Production API and CRM rebuilt on commit `72cf12c` (existing `main`, not `master-build`). `/health` is healthy, database connected, `x-vercel-id` contains `bom1`. Calling and demo calls are disabled. CRM login returns 200 from `bom1` and the client bundle names the Mumbai project only. Landing has no Supabase env vars. |
| P2.1 | done | `ci.yml`. Nightly eval workflow not added. |
| P2.2–P2.8, P2.10 | done in code | Breaker state is in-process, not the database. |
| P2.9 | partial | Dockerfile and workflow exist. Cloud Run is not deployed. |
| P2.11 | not done | Metrics are not posted into `call_analytics`. |
| P3.1–P3.2 | partial | Composer, classifiers, offline bench. No live model runs. |
| P3.3 | not done | Needs an API key and the three tune loops. |
| P4.2–P4.7 | partial | Slot tools, visit confirm / no-show, show-up rate, reminders queued from the appointments table, outcome messages queued and not sent, new-enquiries campaign created off. Meta approval and a connected WhatsApp account are still required before anything is delivered. |
| P5 visibility | partial | Conversion uses hierarchy SQL. Workspaces with no project managers keep the previous executive rule. |
| P4–P11 | partial | Navigation rebuild, PWA, `/admin`, landing legal pages, and the live eval are still open. See `KNOWN_GAPS.md`. |
| P12 | done as a status report | Checklist and runbook written. Product work above is incomplete. |
