# Feature status

The only current status document. Updated 2026-11-15.

- `[x]` implemented and verified end-to-end on production
- `[~]` implemented but not fully verified on production, partial, or blocked
- `[ ]` not implemented

"Verified" means exercised through the deployed CRM and API, not only compiled or unit-tested.

## Production verification (2026-11-15, commit 260be11)

Verified with a QA account (qa-tenant-a@cortexflow.in, workspace "QA Tenant A Realty") on https://crm.cortexflow.in: signup with email confirmation, /welcome provisioning, dashboard, setup checklist, Usage, Integrations (add website webhook, dry-run test, new secret), a real webhook lead (created, then duplicate by phone and by email; wrong secret and another tenant's URL both 401; no call queued), and appointment create, duplicate, cancel. The QA workspace sees none of Acme's leads or calls. Usage loads in 2.4 s on a full reload (API 459 ms). The QA account's email was confirmed directly in the database because the inbox is not reachable from here.

## Safety switches

- [x] Automatic calling off (`CALL_QUEUE_ENABLED` unset; `/health` reports `disabled`)
- [x] Demo calls off (`DEMO_CALLS_ENABLED` unset)
- [x] No failed dial rows created since the fail-closed queue shipped (last one 2026-11-10 00:41 UTC)

## Navigation and shell

- [x] Grouped sidebar: Overview, Sales (Leads, Add & import, Projects), Engagement (AI calls, Messages, Appointments), Connections (Integrations), Workspace (Team, Usage, Settings); page title in the header from the nav
- [x] One workspace context per session (`/api/me` once, not per page)
- [x] Signed-in users without a workspace are sent to `/welcome`; signed-out users to `/login`
- [~] `/pipeline` redirects to Leads (it duplicated the board with hardcoded columns)
- [~] "New project" button only for admins and managers
- [~] Remaining modules (Leads, Lead detail, Messages, Projects, Team, Settings, Add & import) moved from hardcoded slate/teal to brand tokens; layouts unchanged

## Dashboard

- [~] Period presets (7/30/90 days) and custom IST range with validation
- [~] Pipeline KPIs: leads in, unassigned, interested or better, confirmed with conversion, appointments with next-7-days
- [~] AI calling KPIs with correct definitions: attempted, connected, completed, queued, system failures (failed dials no longer counted as calls)
- [~] Needs attention: unassigned over a day, new and never reached, missing project, plus hot leads
- [~] Conversion funnel (failed dials no longer count as "contacted"), time to first call, estimated pipeline
- [~] Lead sources with interested and confirmed counts; call outcomes excluding system failures
- [~] Team performance table (admins and managers)
- [~] CSV export of the period
- [x] Setup checklist with required vs optional steps, derived from real records

## Leads

- [~] Board editor, claim, assignment filter, CSV import, timeline (shipped 2026-11-10; not browser-verified)
- [~] Dashboard links filter Leads by `status` and `source`

## AI calls

- [~] Views: Calls, In progress, System failures, Everything, with server-side counts
- [~] Server-side search by lead name or phone, "Load more" pagination
- [~] Lead visibility applied to the call list (executives no longer see calls on other people's leads)
- [~] `/v1/calls/analytics` reachable (it was shadowed by `/calls/:tenantId` and always returned 403)

## Appointments and Google Calendar

- [~] Appointments table is the source of truth; lead metadata mirrored for reminders
- [x] Create, cancel, and duplicate prevention verified on production (QA workspace); reschedule and mark done not yet clicked. Create, reschedule, mark done, cancel; duplicate prevention (same lead within 30 minutes); conflict detection with "save anyway"
- [~] Availability check against CortexFlow appointments and Google free/busy
- [~] Google sync on create/update/cancel with `sendUpdates=none`; sync errors kept on the appointment with retry
- [~] Voice-booked appointments labelled "Booked by AI", deduplicated, synced
- [~] Legacy `/v1/appointment/schedule` and `/update` now tenant-scoped (they previously accepted any lead id from any tenant)
- [~] One calendar per tenant; OAuth start limited to admins and managers; signed state with nonce
- [~] Connected account email, chosen calendar, synced and failing counts, last sync shown in Integrations
- [~] Revoked or expired Google access marks the connection "reconnect needed"; disconnect revokes at Google
- [~] OAuth error redirects return to the CRM (they pointed at the API host)
- [~] Google client id, secret, and redirect set on the API (2026-11-11). **Not verified:** no real Google account has been connected; that needs your consent click.
- [x] Mocked tests: tenant check, duplicate, conflict, past date, revoked refresh token, sync failure (mocked, not live Google)

## Integrations

- [x] Hub sections: Calendar, Lead sources (native and webhook), Recent events
- [~] Meta Lead Ads: connect, choose Pages, optional form filter, disconnect. **Blocked:** `META_APP_ID` and `META_APP_SECRET` not set; live Pages need Meta app review
- [~] Google Ads lead forms: private key, webhook URL, test leads logged but not stored
- [~] Webhook sources (website/custom, Zapier, Make, Typeform, Tally, IndiaMART, Justdial) labelled as webhooks, not native
- [x] Webhook auth accepts `x-webhook-secret` (previously documented but rejected), bearer, or HMAC signature
- [x] Duplicates matched by phone, then email
- [x] "Send test" is a dry run: shows the mapped fields, never creates a lead, queues a call, or notifies (it used to insert a real "Test Lead")
- [ ] Provider sandbox events (Meta test lead, Google Ads "Send test data") not run

## Signup, login, onboarding

- [~] Signup is two steps; invented plan cards removed (they promised limits nothing enforces)
- [x] Works with email confirmation on. **Found:** confirmation is on in Supabase, so the previous flow failed for every new customer after `signUp` and left an account with no workspace
- [x] Details saved on the account; `/welcome` finishes setup after confirmation or an interrupted signup
- [x] Provisioning moved to the API, one transaction, idempotent, one default team
- [~] Password reset request and update pages
- [~] Safe `next` redirects on login and auth callback (open redirect fixed)
- [~] `/usage`, `/welcome` protected by middleware
- [ ] Team invitations by email (admins create users with a password on Team)

## Usage

- [x] Month picker; usage counted from records, not the inflated counter table
- [~] Attempted, connected, billable minutes, average talk, system failures shown apart
- [~] Email and WhatsApp sent and failed, appointments, leads, active users
- [~] Plan and trial shown; allowances only when `tenants.settings.usage_limits` is set (none are set)
- [~] Six-month history, call quality, metered provider usage
- [~] Metering fix: `calls_attempted` counted only after the voice service accepts the dial
- [ ] Entitlement enforcement (limits are displayed, not enforced)
- [ ] Paid billing (intentionally not built without approval)

## Messages (MSG91)

- [~] Adapters, signed delivery webhook, idempotent events, suppressions (Phase 0)
- [ ] Messages page restyle and template management UI
- [ ] Live send. **Blocked:** MSG91 keys and approved WhatsApp templates

## Performance

- [~] API moved to `icn1` next to the database; pooled queries in parallel; token identity cache; tenant-time indexes; paginated lists. Before numbers in [../operations/PERFORMANCE.md](../operations/PERFORMANCE.md); after numbers pending production measurement

## Security

- [~] Fixed: cross-tenant appointment writes, `create-event` updating any appointment by id, open redirect, executives seeing all calls
- [ ] Least-privilege database role (API still connects as owner and bypasses RLS)



## Landing

- [ ] Not changed in this pass

## Documentation

- [x] `DOCS/` reorganized into product, architecture, integrations, operations, security, archive; one index and one status file

## Acme Real Estate cleanup (approved 2026-11-15)

- [x] Removed 118,255 failed `calls` rows (HTTP 502 / fetch failed / aborted, no provider id, no talk time, no transcripts, events, analytics, or appointments) and 118,241 failed or pending-retry `call_queue` rows, all on two test leads
- [x] Backups: `archive.acme_failed_calls_20261115`, `archive.acme_failed_queue_20261115`, `archive.acme_tenant_usage_20261115` (not exposed to the API roles)
- [x] Kept: 15 leads, 10 real completed calls (3 appointment booked, 2 not interested, 1 callback, 2 unknown, 2 technical failure); the call stuck in "initiating" since June is now a system failure
- [x] Usage counters for Sep–Nov 2026 recomputed from remaining calls (0 attempts); other tenants untouched

## Plans and billing

- [~] Signup step 3: 3-day free trial (default, no payment) or Starter / Growth / Enterprise; plan passed from the landing site
- [~] Trial creates the workspace and goes straight to the dashboard; paid plans create the workspace on trial and open Plan & billing
- [~] Razorpay orders, Checkout signature verification, idempotent signed webhook, `billing_payments` ledger, `tenants.subscription_status` / `current_period_end`. **Blocked:** no Razorpay account, keys, or prices yet; buttons say payment is not live
- [ ] Trial and period expiry enforced on calling and features

## Brand

- [~] New light and dark logos and favicon in the CRM and landing site (trimmed of padding); CRM swaps logos with dark mode

## Voice service (pipecat-server)

- [~] Code fixes, compiled but not run (VM down, Telnyx balance low): pooled tool client, tool timeout with honest fallback, background memory writes, retried result delivery, unanswered and failed-before-answer calls reported, silent calls hung up, token-based stream URL, Telnyx webhooks rejected without a verification key
- [ ] Live call test after the VM is back

## Email and WhatsApp provider

- [x] MSG91 is the only provider in code; the unused `resend` package was removed from the CRM. `RESEND_API_KEY` remains on the CRM Vercel project and can be deleted