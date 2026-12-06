# Part A — Product, users, and the whole system

Read-only. Commit `651b9a7b263482f024e7ef1603e5b6035e66f221` on `main` (2026-12-06 10:37 IST, message: “Campaigns, tenant agent, keyless knowledge base, entitlements, warm transfer, transcript retention”). Untracked file `DOCS/product/LIVE_CONTEXT.md` was not used as evidence.

Tags: **VERIFIED** = this pass read the code. **INFERRED** = reasoned from related code, source named. **UNKNOWN** = not in the repo.

## What the product does today

CortexFlow is a multi-tenant CRM for a sales team, built around real-estate language (projects, units, site visits, budgets, 2BHK/3BHK) but the signup industry list also includes education, healthcare, finance, and others (`crm/lib/onboarding.ts` `INDUSTRIES`). **VERIFIED.**

A workspace can:

- store leads, assign them, and move them on a kanban (`crm/app/leads/page.tsx`, `backend/services/leadStatuses.js`)
- keep projects and a unit catalog (`kb_products`)
- draft outbound calling campaigns
- place an AI phone call that talks, looks up inventory and documents, books a site visit, opts the person out, or tries a warm transfer
- show WhatsApp and email threads, appointments, usage, and a Razorpay plan page

Automatic dialing does not run unless `CALL_QUEUE_ENABLED` is exactly the string `true` (`backend/routes/internal.js` `runQueueWorker`). The code default when the variable is unset is off. Whether production Vercel currently has it set is **UNKNOWN** (cloud env, not the repo). `DOCS/operations/ENVIRONMENT_VARIABLES.md` says leave it unset.

The voice process is not deployed by a push to `main`. `pipecat-server/deploy.sh` rsyncs to a GCP host by SSH. Whether that host is running this commit is **UNKNOWN**.

## Roles

There is no separate “owner” role. The person who creates the workspace is inserted as `admin`. Tenant id is that user’s auth id (`backend/services/onboarding.js` `provisionWorkspace`). **VERIFIED.**

| Role | Where defined | What the code allows |
|---|---|---|
| `admin` | `user_profiles.role` CHECK in `DOCS/architecture/DATABASE_SCHEMA.md` (10 Nov catalog; role values also enforced in `backend/routes/users.js`) | Sees all leads (`backend/services/leadAccess.js` `seesAllLeads`). Can manage campaigns, agent, knowledge, tenant settings, billing checkout (`crm` `canManage` is admin or manager; billing checkout is admin only in `crm/app/billing/page.tsx`). Platform operator is a different check. |
| `manager` | same | Same lead visibility and most manage actions as admin. Cannot be created as a second admin: `POST /v1/users/create` only accepts `manager` or `executive` (`users.js`). Billing “Choose plan” is admin-only in the CRM page. |
| `executive` | default in the Nov 10 catalog for `user_profiles.role` | Sees unassigned leads and leads assigned to their own `user_profiles.id`. Does not see another person’s assigned leads (`leadAccess.js`, test in `backend/tests/accessConsent.test.js`). CRM hides New project, campaign create, agent save, knowledge upload when `canManage` is false (`crm/app/contexts/WorkspaceContext.tsx`). |
| Platform operator | `PLATFORM_ADMIN_EMAILS` or header `x-admin-token` matching `ADMIN_TOKEN` (`backend/middleware/access.js` `isPlatformAdmin`) | `/platform` and `POST /v1/platform/*`: calling window, emergency stop, comp a tenant, suspend a campaign. Comment says they should not get tenant lead data. **Not in the sidebar.** |
| Signed-out visitor | `crm/middleware.ts` | Login, signup, reset-password. Marketing site is a separate app. |

`GET /v1/users/me` returns `role: 'admin'` when the user has no profile row (`users.js` around the “Default to admin” comment). That is a display default, not the workspace role from `GET /v1/workspace/me`. **VERIFIED.**

`POST /v1/users/create` skips the manager check when `req.role` is missing (`if (req.role && !['admin','manager'].includes(req.role))`). A session with a null role would pass that gate. **VERIFIED.**

Team-page buttons are not hidden by role in the CRM. The API rejects non-managers on create. **INFERRED** from `users.js` plus the page audit of `crm/app/team/page.tsx`.

## Architecture

| Piece | What it does | Credentials / config | If it is down |
|---|---|---|---|
| CRM `crm/` | Next.js app. Sidebar product. Deployed as Vercel project `crm`. Docs say https://crm.cortexflow.in (`DOCS/README.md`). | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_URL`. Middleware allows all routes through if those Supabase vars are missing (`crm/middleware.ts`). | Users cannot sign in or use the UI. API and voice can still run. |
| Landing `landing/` | Marketing site. Docs say https://www.cortexflow.in. | Own Vercel project. | Signup links and public pages fail. CRM is separate. |
| API `backend/` | Express on Vercel, region `icn1` (`backend/vercel.json`). Docs say https://cortex-backend-api.vercel.app. | `DATABASE_URL`, `ENCRYPTION_KEY`, `VOICE_SERVICE_URL`, `VOICE_SECRET`, `CRON_SECRET`, `OPENAI_API_KEY`, Supabase service role, OAuth and billing vars in `backend/config/index.js`. | CRM reads and writes fail. Voice tools fail. Queue worker cannot dial. |
| Database | Supabase Postgres. API uses `DATABASE_URL` via `backend/db.js` (not the anon key). | `DATABASE_URL`. TLS CA noted in `DOCS/operations/DEPLOYMENT.md`. Live project state is **UNKNOWN**. | Everything that reads or writes data stops. `/health` returns unhealthy (`backend/server.js`). |
| Auth | Supabase Auth. CRM cookies via `@supabase/ssr`. API checks the bearer token at `{SUPABASE_URL}/auth/v1/user` (`backend/middleware/auth.js` `requireUser`). | Anon key on the CRM. API also accepts the service role as the apikey fallback if anon is unset (`auth.js`). | Login and API auth fail. |
| Voice `pipecat-server/` | FastAPI + Pipecat 0.0.108. Telnyx media in, Deepgram STT, OpenAI LLM, ElevenLabs TTS. | On the VM: `TELNYX_API_KEY`, `TELNYX_PHONE_NUMBER`, `TELNYX_CC_APP_ID`, `TELNYX_PUBLIC_KEY`, `DEEPGRAM_API_KEY`, `OPENAI_API_KEY`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`, `VOICE_SECRET`, `BACKEND_URL`. Defaults in `server.py`: US `+1` caller ID, a numeric Call Control App id, domain `34-180-6-84.nip.io`, port 5000. | New dials fail. `startOutboundCall` marks the `calls` row `failed` (`backend/services/startOutboundCall.js` `markCallFailed`). In-progress audio drops. |
| Telephony | Telnyx Call Control. Outbound `POST https://api.telnyx.com/v2/calls`. AMD disabled (`pipecat-server/server.py` `_make_telnyx_call`). | `TELNYX_*` on the VM only. | No calls leave. |
| STT | Deepgram nova-3-general, language `multi`, 8 kHz, or Flux if `STT_MODE=flux` (`pipecat-server/bot.py` `_build_stt_and_turn`). | `DEEPGRAM_API_KEY` on the VM. | The call cannot hear the lead. No explicit mid-call recovery in `bot.py`. |
| TTS | ElevenLabs `eleven_turbo_v2_5`, voice from `agent_profiles.voice_id` or `ELEVENLABS_VOICE_ID` (`bot.py`). | `ELEVENLABS_API_KEY` on the VM. | The lead hears silence or the call errors. |
| LLM (live call) | OpenAI, default model `gpt-4o-mini` (`bot.py`). | `OPENAI_API_KEY` on the VM. `OPENAI_MODEL` overrides. | No spoken reply. |
| LLM (API) | Post-call analysis fallback `gpt-4o-mini` (`backend/config/index.js`). Also optional KB embeddings `text-embedding-3-small` if `KB_EMBEDDINGS_PROVIDER=openai` (`backend/services/kbIngest.js`). | `OPENAI_API_KEY` on the API. | Summaries or embeddings fail. The call itself uses the VM key, not this one. |
| Calendar | Google Calendar OAuth, event create, push sync (`backend/routes/googleCalendar.js`, `backend/services/googleCalendarSync.js`). | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, redirect URIs. Tokens in `google_calendar_tokens`. | Site visits can still be stored in `appointments`. They do not appear on Google. |
| WhatsApp | Meta Cloud API, embedded signup (`backend/routes/whatsapp.js`, `backend/services/comms/metaWhatsapp.js`). | `META_APP_ID`, `META_APP_SECRET`, `WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID`, verify token. | Sends and inbound WhatsApp stop. Calls still work. |
| Email | MSG91 for product email, plus optional Gmail/Outlook mailbox (`backend/services/comms/msg91Email.js`, `backend/routes/emailMailboxes.js`). | `MSG91_AUTH_KEY`, `MSG91_EMAIL_FROM`, domain. Microsoft/Google mailbox OAuth vars. | Invite and notification email fail. |
| SMS | No `sms` / `SMS` references under `backend/**/*.js`. **VERIFIED** by search. | — | Not a channel. |
| Payments | Razorpay orders, verify, webhook (`backend/routes/billing.js`, `backend/services/billing.js`). Stays off until key id and secret are set (`config/index.js`). | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PRICE_<PLAN>_PAISE`. | Checkout fails. Trial workspaces keep working until `trial_ends_at`. |
| Lead ads | Meta Lead Ads OAuth + webhook. Google Ads lead webhook (`backend/routes/metaIntegration.js`, `backend/routes/googleAdsWebhook.js`). Generic signed webhook (`backend/integrations/webhookHandler.js`). | Meta app secrets. `INBOUND_WEBHOOK_SECRET` for generic webhooks. | Those sources stop creating leads. CSV and manual add still work. |
| Analytics product | No Sentry, PostHog, or similar client in `backend/server.js`. Dashboard numbers are SQL. **VERIFIED** for the API entrypoint. A full-repo vendor search was not exhaustive: **UNKNOWN** if the CRM bundle includes a tracker. | — | — |

`CALLING_MODE` defaults to `simulated` (`backend/config/index.js`) but `startOutboundCall` does not read it. A live dial happens whenever the voice URL is set and the caller invokes the dial path. **VERIFIED.**

## End-to-end flow

```
Lead arrives
  CSV / manual  → POST /v1/leads/import or CRM append
  Meta / Google Ads / generic webhook → integrations routes
  Dedup on (tenant_id, phone) where that path implements it
  Row in leads (status default new). Optional project_id.
        |
Assignment
  Manual PATCH assigned_to (managers) OR POST /v1/leads/:id/claim if unassigned
  No round-robin in the repo (search found none)
        |
Campaign
  Manager creates draft POST /v1/campaigns
  Audience filter (project, statuses)
  Launch → campaign_leads rows (pending / opted_out / invalid_number)
  Status scheduled or running
        |
Queue tick  (only if CALL_QUEUE_ENABLED=true)
  tickCampaigns picks due leads inside the calling window
  Inserts call_queue + contact_locks (20 min)
        |
Worker runQueueWorker
  Claims queue row (status processing, 5 min lease)
  startOutboundCall:
    plan check, consent, project required, calls row status initiating
    POST {VOICE_SERVICE_URL}/voice/start-call with call_brief
    success → calls.status dialing
    HTTP failure → calls.status failed  ("system failure")
        |
Telnyx
  POST /v2/calls from TELNYX_PHONE_NUMBER
  webhook call.answered → streaming_start PCMU → WebSocket /ws
        |
Conversation
  Greeting via TTS (not the LLM)
  Deepgram → gpt-4o-mini → ElevenLabs → PCMU back to the caller
  Tools: inventory, knowledge, memory, appointment flag, transfer, opt-out, end_call
        |
Call ends
  bot POST /v1/calls/result (x-voice-secret)
  calls.outcome, duration, call_transcripts (90-day expiry)
  lead status / metadata updated
  campaign_leads status + retry or terminal
  optional appointments row from proposed_appointment_iso
        |
CRM
  Dashboard and AI calls read calls / leads
  Messages page reads communications + call transcripts
```

Manual “Call now” on a lead skips the campaign and calls `startOutboundCall` directly (`POST /v1/calls/start`). It still needs the voice service. It does not need `CALL_QUEUE_ENABLED`. **VERIFIED** (`server.js` mounts `newCalls`; `startOutboundCall` has no queue-flag check).

## Multi-tenancy

Isolation is application-level, not database policy.

- Session user → `user_profiles` → `req.tenantId` and `req.role` (`auth.js` `requireUser`).
- A body, query, or path `tenantId` that does not match the session returns 403.
- If the client omits `tenantId`, the API writes the session tenant onto the request so a query cannot “forget” the filter. **VERIFIED.**
- Lead list and lead detail use `seesAllLeads` (`backend/routes/leads.js`).
- Dashboard lead and call totals add the same visibility predicate (`backend/routes/dashboard.js` `visibility`).
- `GET /v1/analytics/conversion` loads `WHERE l.tenant_id = $1` with **no role filter and no date filter** (`leads.js`). An executive’s conversion funnel counts the whole workspace. **VERIFIED.**
- New tables enable RLS and `REVOKE` from `anon` and `authenticated`. **No `CREATE POLICY` exists in `backend/migrations/`.** **VERIFIED** by search.
- The API connects with `DATABASE_URL`. Table owners and `service_role` bypass RLS (`DOCS/architecture/DATABASE_SCHEMA.md`, Nov 10 note). RLS does not stop a missing `tenant_id` in an API query.
- `20261110_phase0_security_consent_usage.sql` revokes table grants from `anon` and `authenticated` on all public tables at migrate time.
- `team_members` has no `tenant_id` in the Nov 10 catalog. Isolation depends on joining `teams.tenant_id`. **INFERRED** from that catalog.
- Voice tool routes trust `x-voice-secret` and then the `tenant_id` in the JSON body (`backend/routes/callTools.js`). A leaked voice secret can act as any tenant. **INFERRED** from the route mount and `requireVoiceSecret`.

Places isolation is weak or untested:

- Conversion analytics (role).
- `POST /v1/lead/metadata` merges JSON with no role visibility check in the handler that was read (`leads.js`).
- Note delete uses `tenant_id = COALESCE($3, tenant_id)`, which matches every tenant if tenant id is null (`leads.js`).
- Public prefixes skip `requireUser` (`auth.js` `isPublicPath`): webhooks, `/v1/calls/result`, `/v1/calls/tools`, `/v1/internal/`. Those handlers add voice or cron secrets. If `VOICE_SECRET` is unset outside production, voice routes are open (`requireVoiceSecret`).
- No automated test that tenant A cannot read tenant B’s rows through the HTTP API. Unit tests cover pure functions and a few consent cases.

## Environments and how a change reaches production

| Environment | What the repo shows |
|---|---|
| Local API | `node server.js`, port `PORT` or 4000. Loads `.env`, and if present `.vercel/.env.production.local` (`backend/server.js`). Local cron: queue every minute, reminders hourly (`backend/jobs/index.js`). |
| Local CRM / landing | Standard Next.js. Not separately documented in code. |
| Preview | CORS allows any `*.vercel.app` origin (`server.js`). No separate preview database is defined in the repo. **UNKNOWN** whether preview shares production Supabase. |
| Production CRM, landing, API | `DOCS/README.md`: push to `main` deploys the three Vercel projects. API region `icn1`. |
| Production voice | **Not** on that push. `pipecat-server/deploy.sh` rsyncs the working tree to `cortexflowagent@34.180.6.84:/opt/cortex-pipecat`, pip installs, PM2 process `cortex-pipecat`. nginx config proxies TLS to `127.0.0.1:5000` (file `nginx-cortex-pipecat.conf`, not re-read line by line). No Dockerfile, no Cloud Build, no GitHub Action. |

`jobs/index.js` says production “the GCP Pipecat VM polls `/v1/internal/queue-worker` every minute.” That poller is **not in this repo**. `backend/vercel.json` schedules `/v1/internal/queue-worker` as `0 0 * * *` (once a day, midnight UTC), not every minute. The comment in `jobs/index.js` that local cron matches Vercel is false for the queue. **VERIFIED.**

Whether the VM is actually polling, and which git commit it runs, is **UNKNOWN**.

CI: no `.github` workflows in the repo. **VERIFIED** by search.

Tests that did run: `cd backend` and `node --test` on `tests/*.test.js` → **84 passed, 0 failed** (2026-12-06). They do not boot the server, the database, or the voice process.
