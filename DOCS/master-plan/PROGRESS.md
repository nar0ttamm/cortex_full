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
| P2.9 | left out | The owner has no Google Cloud credit. The phone computer is not changed. |
| P2.11 | partial | The phone service now posts talk time and outcome into `call_analytics` at the end of a call. It is not on the phone computer yet, and model timing is not collected. |
| P3.1–P3.2 | partial | Composer, classifiers, offline bench. No live model runs. |
| P3.3 | left out | A live tune loop would spend model credit. |
| P4.2–P4.7 | partial | Slot tools, visit hours in Settings, show-up rate on Home, reminders queued and not sent. WhatsApp stays unsent until a template is approved. |
| P5 visibility | partial | Hierarchy SQL plus an org-chart tab and username lookup at login. Credential download and first-login enforcement exist as a flag, not a full invite mailer. |
| P7–P11 | partial | Home, Calls, and Site visits are renamed. Settings, leaderboard, search, report-a-problem, installable app shell, `/admin`, and legal pages are in. Practice chat and the landing voice demo stay off. The funnel still loads leads in the API process. |
| P12 | done as a status report | Checklist and runbook written. Product work above is incomplete. |
| CRM UX audit + schema mismatch follow-up | done in code | Fixed broken usage/dashboard SQL, stale queue recovery, project clear, notes author, role gates, agent gender, knowledge/comms wording, team edit/delete, workspace fields, trial copy (7 days), dead AppHeader/ClientProfilePanel removed. Calling and queue stay off. |
| P11 landing rebuild | done in code | Pricing restored with premium cards; Try the agent hero; flow/languages/security/FAQ/contact; SEO; resources; voice off by default. Static export removed so `/admin` can auth. |
| P10 try-agent shells | done in code | CRM sandbox chat + landing sample chat; voice/test-call disabled. |
| P9 platform admin | done in code (core) | Operator host `admin.cortexflow.in`. Tenants, stop, hours, breaker, announcement, numbers, flags, support inbox. Vendor balances and buying numbers stay off. |
| P7 leftovers | partial | Conversation tab + redirects; Add leads menu; glossary; walkthrough; install prompt. Settings still deep-links to existing pages. |
| P6.2 summary | done in code | `GET /v1/dashboard/summary` cached 45 seconds. Lead list accepts a cursor. |
| P3 offline harness | partial | Scenario JSON shape + prompt checks. Live runs still skipped. |
