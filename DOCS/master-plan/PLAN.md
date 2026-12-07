# Build plan

Branch `master-build`. Pilot-ready cut line is the end of P6. Do not merge to `main`. Do not set `CALL_QUEUE_ENABLED`. Do not write to the current Supabase project.

Capability note (P1.1): Supabase MCP is connected to one project and can run read-only SQL. It cannot create a project. Vercel MCP exists. CLIs: Node 24, Python 3.14, Docker, Vercel CLI. Missing: `supabase`, `pg_dump`, `psql`.

## P1. Mumbai database

- [ ] **P1.1** Capability note. Files: `DECISIONS_LOG.md`. Accept: tools and gaps recorded.
- [ ] **P1.2** Read-only inventory and `SCHEMA_INVENTORY.md`. Baseline file is a catalog, not a destructive dump. Accept: table list, migration diff, junk-row note.
- [ ] **P1.3** `BLOCKED(manual:M2)` Create `cortex-crm-prod-mumbai`.
- [ ] **P1.4** `BLOCKED(manual:M2)` Apply schema on the new project only.
- [ ] **P1.5** `BLOCKED(manual:M3)` Copy data except `failed` calls and dependents. Parity script.
- [ ] **P1.6** Pool 3–5 and `ENV_MIGRATION.md`. Accept: `db.js` defaults documented; no production cutover.
- [ ] **P1.7** `BLOCKED(manual:M2,M14)` Cut over only if parity passes.
- [ ] **P1.8** `BLOCKED(manual:M2)` Enable `pg_cron` and `pg_net` on the new project. SQL file is written in P2.4.

## P2. Safety rails

- [ ] **P2.1** `.github/workflows/ci.yml` and nightly eval workflow. No deploy.
- [ ] **P2.2** Remove `CALLING_MODE`. Outside-window confirm + audit. Fix SKIP LOCKED comment. Wire or delete `callScheduler.js`.
- [ ] **P2.3** Fail closed on missing role. `timingSafeEqual` for voice, cron and admin secrets. CORS allowlist. Emergency stop typed confirm.
- [ ] **P2.4** Migration file for Vault reference and `pg_cron` jobs. Debounced kick on new consented lead. Not applied to the old project.
- [ ] **P2.5** Circuit breaker. Tests.
- [ ] **P2.6** Stuck-call endpoint and voice shutdown report. Tests.
- [ ] **P2.7** Retention delete. Only `queued` and `retry_scheduled` are dialable. One retry policy.
- [ ] **P2.8** Contract version, `/health` without phone number, prepare, drain, API wait-then-dial.
- [ ] **P2.9** Dockerfile, `deploy-voice.yml`, `VOICE_HOSTING.md`. `deploy.sh` stays.
- [ ] **P2.10** Trial 7 days, trial users 25, plan CHECK allows `trial`, billing “Contact us to start”.
- [ ] **P2.11** Post Pipecat TTFB and turn latency into `call_analytics` at call end.

## P3. Agent and bench

- [ ] **P3.1** `evals/` text bench loading the real prompt. `npm run eval`.
- [ ] **P3.2** Honesty rule. Prompt composer. `company_instructions`. `agent_gender`. `speechNormalizer`. `groundingGuard`. Knowledge error distinction. Machine/screening classifier. New tools. Post-call extraction.
- [ ] **P3.3** At most 3 tune iterations. Record the result.

## P4. Visits, WhatsApp, new enquiries

- [ ] **P4.1** Site-visit settings and slot grid.
- [ ] **P4.2** Atomic `check_slot` / `book_site_visit`.
- [ ] **P4.3** Confirmation prompt rule.
- [ ] **P4.4** Visit lifecycle and show-up rate.
- [ ] **P4.5** Reminders from `appointments`.
- [ ] **P4.6** `outbound_messages` and templates JSON.
- [ ] **P4.7** Evergreen “New enquiries” campaign, default off.
- [ ] **P4.8** Bench fixtures match real tool names.

## P5. Roles

- [ ] **P5.1** Additive profile columns and `project_managers`.
- [ ] **P5.2** Central visibility and role matrix tests.
- [ ] **P5.3** User create / reset / username login APIs.
- [ ] **P5.4** Assignment and claim. Transfer fallback.
- [ ] **P5.5** User management UI and project wizard manager step.
- [ ] **P5.6** Wording: workspace Admin vs Platform.

## P6. Performance (pilot cut line)

- [ ] **P6.1** SQL aggregates and index migration. `PERFORMANCE_NOTES.md`.
- [ ] **P6.2** `/dashboard/summary`.
- [ ] **P6.3** Short cache, no cache for live calls.
- [ ] **P6.4** Cursor pagination and trigram search.
- [ ] **P6.5** Pause polling when hidden. ETag.
- [ ] **P6.6** Pool notes. No session features.
- [ ] **P6.7** `scripts/seed-perf` and a test that skips without a throwaway database.

## P7. Navigation and UI

- [ ] **P7.1** Sidebar by role and redirects.
- [ ] **P7.2** Mobile tab bar. New project visible.
- [ ] **P7.3** Command palette.
- [ ] **P7.4** Agent tabs, call failure copy, one timeline, leaderboard.
- [ ] **P7.5** Home metrics. Checklist reads the same field settings writes.
- [ ] **P7.6** Glossary, confirms, import phone normalisation, no raw tenant id.
- [ ] **P7.7** Walkthrough.
- [ ] **P7.8** Report a problem.
- [ ] **P7.9** Skip link and icon labels.

## P8. Alerts and PWA

- [ ] **P8.1** `notify()` and preferences.
- [ ] **P8.2** Event rules.
- [ ] **P8.3** Manifest, service worker, install prompt.

## P9. `/admin`

- [ ] **P9.1** Email allow-list. No lead content.
- [ ] **P9.2** Overview.
- [ ] **P9.3** Tenant controls.
- [ ] **P9.4** `usage_events` / `usage_daily`. Manual balance snapshot.
- [ ] **P9.5** Emergency stop, breaker reset, banner.
- [ ] **P9.6** `phone_numbers` resolver. No hardcoded number in new code. Existing Telnyx fallback left as the owner’s current default (D13).
- [ ] **P9.7** Support inbox, audit, flagged-call counts.
- [ ] **P9.8** `/platform` redirects to `/admin`.

## P10. Try the agent

- [ ] **P10.1** CRM text sandbox. Voice flag default off if unfinished. Test-call button gated.
- [ ] **P10.2** Landing demo limits, default off.

## P11. Landing and legal

- [ ] **P11.1** Sections on the existing theme.
- [ ] **P11.2** SEO files.
- [ ] **P11.3** Draft legal pages with a review banner.
- [ ] **P11.4** Footer and signup links.

## P12. Close-out

- [ ] **P12.1** Eval report.
- [ ] **P12.2** Tests, typecheck, builds.
- [ ] **P12.3** `GO_LIVE_CHECKLIST.md`.
- [ ] **P12.4** `RUNBOOK.md` and `KNOWN_GAPS.md`.
- [ ] **P12.5** `FINAL_REPORT.md`.
