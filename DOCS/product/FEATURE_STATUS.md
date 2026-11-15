# Feature status

The only current status document. Updated 2026-11-15 (sidebar brand, calendar sync, Meta WhatsApp, Messages UX).

- `[x]` implemented and verified end-to-end on production
- `[~]` implemented in code (and usually unit-tested) but not fully verified on production, partial, or blocked on credentials/approvals
- `[ ]` not implemented

"Verified" means exercised through the deployed CRM and API, not only compiled or unit-tested.

## Production verification (2026-11-15, commit 260be11)

Verified earlier with a QA account (qa-tenant-a@cortexflow.in) on https://crm.cortexflow.in: signup with email confirmation, /welcome provisioning, dashboard, setup checklist, Usage, Integrations (webhook dry-run), a real webhook lead, and appointment create/cancel. The later UI and WhatsApp/calendar work in this pass is **in the working tree and migrated in Supabase**, but not yet redeployed / browser-verified on production.

## Safety switches

- [x] Automatic calling off (`CALL_QUEUE_ENABLED` unset; `/health` reports `disabled`)
- [x] Demo calls off (`DEMO_CALLS_ENABLED` unset)
- [x] No failed dial rows created since the fail-closed queue shipped (last one 2026-11-10 00:41 UTC)

## Navigation and shell

- [x] Grouped sidebar: Overview, Sales, Engagement, Connections, Workspace
- [~] CortexFlow logo lives in the sidebar (full mark expanded, favicon when collapsed, 300 ms crossfade); tenant/workspace link sits above Log out. Header keeps page title only (mobile still shows BrandMark). **Needs CRM deploy + browser check.**
- [x] One workspace context per session (`/api/me` once)
- [x] Signed-in users without a workspace → `/welcome`; signed-out → `/login`
- [~] Setup checklist Minimize collapses to “Finish setup to unlock AI calling?” (persisted in `localStorage`)
- [~] `/pipeline` redirects to Leads
- [~] "New project" only for admins and managers

## Dashboard

- [~] Period presets, pipeline and AI calling KPIs, needs attention, funnel, sources, team table, CSV export
- [x] Setup checklist with required vs optional steps, derived from real records

## Leads

- [~] Board editor, claim, assignment filter, CSV import, timeline
- [~] Dashboard links filter Leads by `status` and `source`

## AI calls

- [~] Views, search, pagination, lead visibility, `/v1/calls/analytics`

## Appointments and Google Calendar

- [~] Appointments table is source of truth; create / reschedule / complete / cancel; duplicate and conflict detection
- [~] **Calendar view** (month grid) with CortexFlow appointments and live Google events; List toggle kept
- [~] Two-way sync: CortexFlow → Google on create/update/cancel; Google → CortexFlow via `events.watch` push + incremental `syncToken` (delete cancels, move reschedules). Manual Google events show in the calendar view. Channel renew job for expiring watches.
- [~] Availability check against CortexFlow + Google free/busy
- [~] Voice-booked appointments labelled "Booked by AI"
- [~] One calendar per tenant; OAuth for admins/managers; reconnect when refresh revoked
- [~] Google client id/secret/redirect set on the API. **Not verified:** no real Google account connected yet (needs your consent click after deploy).
- [x] Mocked tests: delete-in-Google cancels, move reschedules, channel token auth, all-day mapping

## Integrations

- [~] Hub: Calendar, Messaging (WhatsApp), Lead sources with brand logos (Meta, Google Ads, Zapier, Make, Typeform, Tally, IndiaMART, Justdial, generic webhook), Recent events
- [~] Meta Lead Ads connect/Pages/disconnect. **Blocked for live Pages:** `META_APP_ID` / `META_APP_SECRET` not set; App Review for `leads_retrieval`
- [~] Google Ads lead forms webhook + key
- [x] Webhook auth (`x-webhook-secret`, bearer, HMAC); duplicates by phone then email; dry-run “Send test”
- [ ] Provider sandbox events (Meta test lead, Google Ads “Send test data”) not run

## Messaging — WhatsApp (Meta Cloud API)

- [~] MSG91 WhatsApp adapter removed. Dispatcher sends only through Meta Cloud API with the tenant’s own connected number.
- [~] Multi-tenant Embedded Signup v4: CRM Connect UI, coexistence option, server-side code exchange, `subscribed_apps`, number register (skipped for coexistence), encrypted `whatsapp_accounts`, template list + map, disconnect.
- [~] Webhooks: GET verify, POST with `X-Hub-Signature-256`, tenant routing by `phone_number_id`, idempotent events, status never downgrades, STOP → suppression.
- [x] Automated tests: tenant isolation on phone numbers, signature, duplicate events, status ordering, embedded signup, coexistence skip-register, unmapped template skip, accepted≠delivered.
- [ ] Live connect / send. **Blocked:** `META_APP_ID`, `META_APP_SECRET`, `WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID` not on Vercel; Meta Tech Provider + App Review not done. Do not send without approval.
- Docs: [../integrations/WHATSAPP_META.md](../integrations/WHATSAPP_META.md)

## Messaging — Email (MSG91 only)

- [~] MSG91 email adapter, signed delivery webhook, suppressions, usage ledger. WhatsApp keys ignored.
- [ ] Live send. **Blocked:** no `MSG91_*` env vars on Vercel; domain/templates/SMTP not configured.
- Docs: [../integrations/MSG91.md](../integrations/MSG91.md)

## Messages UI

- [~] Conversation list + chat-style thread (WhatsApp / email / calls), channel filter, day grouping, delivery status. Replaces the old cluttered Communications feed. **Needs CRM deploy + browser check.**

## Signup, login, onboarding

- [x] Signup with email confirmation; `/welcome` provisioning; API transaction, idempotent
- [~] Password reset; safe `next` redirects; middleware on `/usage`, `/welcome`
- [~] Team invitations by email (MSG91 template `team_invite`) — code ready, blocked on MSG91

## Usage

- [x] Month picker; counts from records
- [~] Attempted / connected / minutes / failures; email and WhatsApp accepted/failed; plan and trial shown
- [ ] Entitlement enforcement
- [ ] Paid billing live (Razorpay code present; keys not set)

## Performance / security

- [~] API on `icn1`; pooled queries; indexes; token cache
- [~] Cross-tenant appointment / open redirect / call visibility fixes
- [ ] Least-privilege database role

## Acme cleanup (approved 2026-11-15)

- [x] Removed failed-call noise; backups in `archive.*`; usage counters recomputed

## Plans and billing

- [~] 3-day trial + Starter / Growth / Enterprise; Razorpay scaffolding. **Blocked:** no Razorpay account/keys.
- [ ] Trial/period expiry enforced on calling

## Brand

- [~] Light/dark logos and favicon; sidebar brand transition

## Voice service (pipecat-server)

- [~] Code fixes compiled, not run (VM / Telnyx). **Out of scope for this messaging/UI pass.**
- [ ] Live call test after the VM is back

## Documentation

- [x] `DOCS/` product, architecture, integrations, operations; MSG91 and WhatsApp Meta guides; env var list updated
- [x] This file and [COMMERCIAL_READINESS.md](COMMERCIAL_READINESS.md) synced to current code

## Implemented vs blocked vs production-verified (this pass)

| Item | State |
|---|---|
| Sidebar logo ↔ favicon, tenant above logout | Implemented; not production-verified |
| Setup Minimize | Implemented; not production-verified |
| Messages conversation UI | Implemented; not production-verified |
| Appointments calendar + Google two-way push sync | Implemented + unit-tested; needs Google connect after deploy |
| Lead-source logos | Implemented; not production-verified |
| Meta WhatsApp Embedded Signup + webhooks + CRM UI | Implemented + unit-tested; **blocked** on Meta app env + review |
| MSG91 email-only path | Implemented + unit-tested; **blocked** on MSG91 credentials |
| Migration `whatsapp_cloud_calendar_sync` | Applied in Supabase |
| Live WhatsApp / email send | Not run (by design until you approve) |
