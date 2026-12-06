# CortexFlow — live product and engineering context

**Snapshot date:** 6 December 2026  
**Git:** `nar0ttamm/cortex_full`, branch `main`, commit `651b9a7`  
**Audience:** engineering (to criticise and change the system) and research (to judge what the product actually is, and what it is not yet).

This document describes the system as it exists in that commit and in production on that date. Older files in `DOCS/archive/` describe a previous LiveKit / Twilio stack. Do not use them as the current design.

Nothing in this document is a claim that live customer calls, live WhatsApp sends, or paid-provider behaviour have been re-tested after this deploy. Those switches are still off. See [Current status](#12-current-status) and [What research must not claim](#15-what-research-must-not-claim).

---

## 1. What the product is

CortexFlow is a multi-tenant CRM for Indian sales teams, built first around real-estate outbound calling. A workspace (a tenant) stores leads and projects, runs outbound campaigns, and has one shared AI voice agent. The agent speaks English, Hindi, and Hinglish, uses the tenant’s sales method plus the campaign’s offer, and can look up the tenant’s own documents during a call. A human salesperson can be warm-transferred in when they are marked available.

The product is four deployable pieces:

| Piece | Code | Where it runs | What a push of `main` does |
|---|---|---|---|
| CRM | `crm/` | Vercel project `crm`, https://crm.cortexflow.in | Rebuilds and goes live |
| Marketing site | `landing/` | Vercel project `landing`, https://www.cortexflow.in | Rebuilds and goes live |
| API | `backend/` | Vercel project `cortex-backend-api`, region `icn1` (Seoul, next to the database), https://cortex-backend-api.vercel.app | Rebuilds and goes live |
| Voice service | `pipecat-server/` | A GCP virtual machine. Not deployed by git. | **Nothing.** The new voice code is in GitHub only until someone deploys that machine by hand. |

Shared data lives in one Supabase project: Postgres (with row-level security and the `vector` and `pg_trgm` extensions), Auth, and a private Storage bucket `kb-documents`.

Paid providers the design depends on, and that this release does **not** turn on by itself:

- **Telnyx** — outbound call control and audio stream.
- **Deepgram** — speech to text.
- **OpenAI** — the talking model inside the voice agent, and optional embeddings only if explicitly enabled.
- **ElevenLabs** — text to speech.
- **Meta WhatsApp Cloud API** — WhatsApp. MSG91 is kept for email, not as the WhatsApp path.
- **Razorpay** — subscriptions. Existing implementation. Prices come from environment variables. This release did not invent prices or change payment credentials.
- **Google Calendar, Meta lead ads, Google Ads** — lead capture and appointments.

---

## 2. How a call is supposed to happen

This is the designed path. It does not run end to end today, because the voice machine has not been updated and automatic dialing is off. The CRM, API, and database parts of the path are deployed.

```
CRM (campaign launch)
        │
        ▼
API writes campaign + frozen audience in Postgres
        │
        ▼
Voice VM polls  GET /v1/internal/queue-worker   every 60 seconds
        │
        ▼
API tickCampaigns()
   checks emergency stop, plan, calling window, consent, locks
   inserts one row into call_queue  (does not dial)
        │
        ▼
Same worker, only if CALL_QUEUE_ENABLED=true
   claims the queue row
   POST startOutboundCall → Telnyx via the voice service
        │
        ▼
Person answers
   Telnyx streams audio to the voice service WebSocket
   Greeting is spoken only after pickup
   Deepgram hears, OpenAI decides, ElevenLabs speaks
   Tools call back into the API (knowledge, transfer, opt-out, appointment)
        │
        ▼
Call ends
   Voice service POST /v1/calls/result
   API writes transcript (text only), outcome, campaign lead state, retry or callback
```

Two hard gates sit in front of any real dial:

1. `CALL_QUEUE_ENABLED` must be exactly `true` on the API. It is not. `/health` reports `automatic_calling: disabled`.
2. The GCP voice machine must be running the code from `651b9a7`. A git push does not do that. Until that deploy, the machine that is already running (if it is running) is the previous voice build.

`DEMO_CALLS_ENABLED` is also off. `/health` reports `demo_calls: disabled`.

---

## 3. CRM

The CRM is a Next.js app. Login is Supabase Auth. The browser sends the Supabase JWT to the API as `Authorization: Bearer …`. The API resolves the user to exactly one tenant from `user_profiles`. The client does not get to pick another tenant: if the request omits `tenantId`, the API fills in the session tenant; if it sends a different one, the request is rejected.

Middleware (`crm/middleware.ts`) redirects every protected page to `/login` when there is no session. `/pipeline` redirects to `/leads`. `/analytics` redirects to the dashboard. Those two URLs exist so old bookmarks do not 404. They are not separate products.

### 3.1 Roles

| Role | What they can do |
|---|---|
| `admin` | Everything a manager can do, plus cancel the plan, place or lift a transcript legal hold, emergency-stop calling for their own workspace, resume it. |
| `manager` | Create and edit projects, campaigns, the agent, knowledge uploads, team structure. |
| `executive` | Use the CRM: leads, calls, messages, their own availability. They cannot launch campaigns, edit the agent, or upload knowledge. The API returns 403. |

`canManage` in the UI is admin or manager. Hiding a button is not the security boundary. The API checks the role again.

Platform operators are not a tenant role. They are emails in `PLATFORM_ADMIN_EMAILS`, or a request with the `x-admin-token` header. They can change the global calling window, hit the global emergency stop, suspend one campaign, and grant a temporary comp (`comp_until`). They are not given a tenant’s lead list through those routes.

### 3.2 Sidebar, top to bottom

The sidebar is `crm/app/components/Sidebar.tsx`. It collapses to icons. Groups:

#### Overview

**Dashboard (`/`)**  
The home screen. It loads `/api/stats`, which calls the API analytics endpoints, and shows pipeline movement, lead sources, call outcomes, and an estimated pipeline value. Estimated pipeline uses the workspace’s optional average deal value. It is labelled as an estimate. It is not revenue and it is not a payment figure. Dates on this page are India Standard Time.

#### Sales

**Leads (`/leads`)**  
The working list and the pipeline board. Columns come from the workspace’s configured lead statuses (`/tenant` can edit those statuses). Opening a lead (`/leads/[id]`) shows the person, notes, timeline, and call history. Executives can claim a lead.

**Add & import (`/data`)**  
Manual add and CSV import. Import is an entitlement check: an inactive plan cannot add leads. Call consent is stored as granted only when an admin or manager ticks the attestation. A CSV of phone numbers is not treated as consent by itself. Import is written to the audit log.

**Projects (`/projects`)**  
A project is the thing being sold (a building, a product line). Leads and campaigns hang off a project. Creating or editing a project is admin/manager only. A project can be assigned to a sales team so the right executives see it.

**Campaigns (`/campaigns`)**  
Outbound calling programmes.

- List page: create a draft. A notice on the page says automatic dialing is off until `CALL_QUEUE_ENABLED` is on. Drafting and reviewing still work.
- Detail page (`/campaigns/[id]`): name, objective, offer, opening line, selling points, desired outcome, instructions, schedule, audience filter (which project, which lead statuses), audience preview count, then launch, schedule, pause, resume, refresh audience, or cancel.
- Launch freezes the audience into `campaign_leads`. Later lead-list changes do not silently add people. “Refresh audience” is an explicit action.
- Launch also builds the campaign’s knowledge brief (a short extract of restrictions and facts) so the agent has something to say before it ever calls the lookup tool.
- Statuses: `draft`, `scheduled`, `running`, `paused`, `completed`, `cancelled`, `failed`.

A campaign does not dial by itself. Launch only fills the queue rules. The voice machine’s poller is what asks the API to enqueue, and the API only dials when the queue switch is on.

#### Engagement

**AI calls (`/calls`)**  
History of calls for the workspace: status, outcome, duration. Clicking a row opens the transcript. Transcripts are text. There is no audio player because the product does not store recordings. Expired transcripts come back empty after the purge job runs.

**AI agent (`/agent`)**  
One agent per workspace, not one agent per campaign. Fields:

- Name (default “Priya”), voice style (warm / formal / concise), optional introduction. The introduction may contain `{name}` and `{company}`.
- Default language: Hinglish, Hindi, or English. The agent is allowed to switch if the person switches.
- Sales methodology, qualification questions (one per line), objection handling, compliance restrictions, extra instructions.
- Handoff policy. Warm transfer defaults to on.

Campaigns add the objective and the offer at call time. They do not create a second agent. Admins and managers can save. The next call after a save uses the new profile. There is no per-campaign voice clone in this screen. The voice id, if set on the profile, is what the voice service would pass to ElevenLabs. The running voice machine does not have this build until it is redeployed.

**Knowledge (`/knowledge`)**  
Document library for the agent.

- Scope: whole workspace, or one project.
- Kind: **facts** (prices, sizes, possession — the only kind the agent may quote as truth), **sales instructions** (how to sell — not facts), **restrictions** (what must not be said).
- Upload: PDF, DOCX, TXT, CSV, Markdown, maximum **4 MB**. The browser checks the size first. The API checks it again. Vercel rejects bodies over 4.5 MB before application code runs, which is why the cap is 4 MB and not 20 MB.
- Drag and drop or file picker. After upload the list reloads immediately and again after 2.5 seconds, because extraction and indexing happen after the HTTP response.
- Failed documents can be retried. Documents can be deleted. A new upload can replace a group, which versions the document and deactivates the old chunks.
- Scanned PDFs with no text layer fail with a clear error. There is no OCR.

This page used to warn that semantic search needed an OpenAI key. That warning was removed. Search works with no OpenAI key. See [section 8](#8-knowledge-and-rag).

**Messages (`/communications`)**  
Threads of WhatsApp and email against leads. Sending is a separate path (WhatsApp Cloud API, MSG91 or connected mailbox for email). This screen is the record of threads, not proof that a provider send succeeded. Real customer sends are not part of what this release turned on.

**Appointments (`/appointments`)**  
Meetings booked from the CRM or from a call (`book_appointment` tool). If Google Calendar is connected for the workspace, events sync there. A calendar failure is stored on the appointment; the appointment itself is kept. The voice tool that books during a call only works once the new voice build is on the GCP machine.

#### Connections

**Integrations (`/integrations`)**  
One page for everything that brings leads in or connects a calendar or inbox:

- Generic / Zapier / Make / Typeform / Tally / IndiaMART / Justdial webhooks. Each workspace integration has its own URL and secret.
- Meta (Facebook / Instagram lead ads): connect, pick pages and forms.
- Google Ads lead form webhook.
- Google Calendar: connect, pick a calendar, disconnect.
- WhatsApp embedded signup (Meta Cloud API), template map, disconnect.
- Email mailboxes: connect a mailbox and choose the default send-from.

Webhook ingest still passes through the lead entitlement check. An expired workspace cannot accept new leads through a form either.

#### Workspace

**Team (`/team`)**  
Two different ideas, both on this page:

- **Workspace role** (admin / manager / executive) controls permissions.
- **Sales team** is who works which projects and campaigns. Creating a user checks the plan’s user limit.

**Usage (`/usage`)**  
Call counts, minutes, and the analytics the voice agent logs (latency and a state timeline) when a call actually ran and reported them. With automatic calling off, this page will not grow new production call rows from campaigns.

**Plan & billing (`/billing`)**  
Current plan, trial or period end, Razorpay checkout, and cancel. Cancel keeps access until the period ends, then the workspace becomes inactive. Prices are the existing env-configured Razorpay catalog. Admins check out and cancel. Entitlements (`GET /v1/entitlements`) are what the API enforces; the billing page is the human view of that.

#### Footer of the sidebar (not a nav group)

**Availability switch**  
The signed-in person marks themselves available for warm transfer. While it is on, the browser sends `POST /v1/presence/heartbeat` every 20 seconds. The transfer logic treats a heartbeat older than 45 seconds as “not here”. Turning it off, being on another call, or having no phone number means a transfer request becomes a callback task instead of a bridge.

**Workspace chip (`/tenant`)**  
Workspace name, role, and settings: lead statuses, brand voice, calling rules, average deal value (for the dashboard estimate only). This is tenant self-service. It is not the operator console.

**Email, Log out, collapse.**

#### Pages that are real but not in the sidebar

| URL | Why it exists |
|---|---|
| `/platform` | CortexFlow operator console: calling window, global emergency stop. Requires a platform admin. Tenants do not see a link. |
| `/login`, `/signup`, `/reset-password` | Auth. |
| `/welcome` | Post-signup orientation. |
| `/pipeline`, `/analytics` | Redirects only. |

---

## 4. Backend

Express on Vercel, one Node process per invocation, Postgres through the `pg` pool (`backend/db`). There is no second database, no MongoDB, and no separate vector database. pgvector lives inside the same Postgres, in the `extensions` schema.

### 4.1 Request path

1. CORS allows the CRM origin plus the headers the knowledge upload needs (`x-file-name`, `x-mime-type`, `x-scope`, `x-kind`, `x-title`, `x-project-id`, `x-campaign-id`, `x-replace-group`, plus `Authorization`, `x-voice-secret`, `x-admin-token`). This was fixed in `651b9a7`. Before that, a browser upload would have been blocked even though the route existed.
2. JSON body parser. The knowledge upload route uses a raw body instead, capped at 4 MB.
3. Rate limits: demo request, call start, campaigns (60/minute), knowledge upload (20/minute).
4. Almost every `/v1` route runs `requireUser`: verify the Supabase JWT, load `user_profiles`, set `req.tenantId`, `req.userId`, `req.role`.
5. Routes that change campaigns, the agent, projects, or knowledge also run `requireRole()` (admin or manager).
6. Voice-service routes use `x-voice-secret`, not a user JWT. Internal poller routes use the cron secret.
7. Handlers call services. Services use SQL. New tables revoke access from the Supabase `anon` and `authenticated` roles, so the browser cannot read them with the anon key. The API uses the service role / direct Postgres connection.

### 4.2 Plans and what “expired” means

Limits are enforced on the server. The UI cannot bypass them.

| | Trial | Starter | Growth | Enterprise |
|---|---|---|---|---|
| Leads (total) | 100 | 2,000 | 10,000 | unlimited |
| AI calls / month | 50 | 1,000 | 5,000 | unlimited |
| Call minutes / month | 60 | 1,500 | 7,500 | unlimited |
| Active campaigns | 1 | 3 | 10 | unlimited |
| Concurrent calls | 1 | 2 | 5 | 10 |
| Users | 2 | 5 | 20 | unlimited |
| Knowledge documents | 10 | 25 | 200 | unlimited |

Minutes are billed in 30-second increments on calls of at least 10 seconds. Calls marked failed do not count toward the call cap. These numbers are defaults. `PLAN_LIMITS_JSON` can override them per deployment. `tenants.settings.usage_limits` can override them per workspace. Features on every plan: campaigns, knowledge base, warm transfer, calendar, WhatsApp.

A workspace is **active** only if one of these is true:

- `settings.comp_until` is in the future (operator grant), or
- `subscription_status` is `active` or `cancelled` and `current_period_end` is in the future, or
- `subscription_status` is `trialing` and `trial_ends_at` is in the future.

A null `trial_ends_at` does **not** mean “trial forever”. It means the trial has no valid end and is treated as ended. An inactive workspace can still read its data. It cannot add leads, start calls, or create campaigns (HTTP 402, 423, or 429).

**As of this snapshot, all 8 workspaces in production are inactive for that reason.** Their trials ended, or (Acme) never had an end date. This deploy turned enforcement on. Nobody’s data was deleted. To restore a workspace, an operator sets `comp_until` or the customer pays. That has not been done yet, on purpose: changing tenant billing state was not part of the approved deploy.

### 4.3 Calling window

Operators own this, not tenants. Default, stored in `platform_settings` and overridable from `/platform`:

- 09:00–20:00
- Monday–Saturday (days 1–6, Sunday = 0)
- Default zone `Asia/Kolkata`
- Last dial 5 minutes before the window ends, so a call is not started at 19:59

The zone is the lead’s `metadata.timezone` when it is a real IANA zone. Otherwise every zone of the phone’s country code is used, and the window must be open in **all** of them. That is conservative for the US, Australia, and similar countries: a campaign will not call a `+1` number while New York is inside hours but Los Angeles is not. India (`+91`) is a single zone. Ten-digit numbers are assumed to be Indian mobiles. Indian mobiles must match `+91` and then 6–9.

Sunday is closed by default. There is no per-campaign override of the window. Changing it is a platform setting and affects every tenant.

### 4.4 Campaign rules

These are pure functions in `backend/services/campaignPolicy.js`. The scheduler, the queue worker, and the call-result handler all use them, so the UI cannot invent a fourth attempt.

- At most **3** attempts per lead per campaign. The platform cap cannot be set above 3. A campaign can choose fewer.
- Retry gaps are clamped between 60 minutes and 2,880 minutes (48 hours). Default gap is 240 minutes. The next attempt is pushed forward until it falls inside the calling window.
- Attempts that count: no answer, busy, voicemail, no response.
- Attempts that do **not** count: the API refused the dial because the plan was over limit or calling was paused (402 / 423 / 429). The lead is rescheduled, not burned.
- Terminal, no further dial: interested, not interested, meeting booked, callback requested, opted out, invalid number, suppressed, cancelled, completed.
- Callbacks: at most 2. A callback creates a `lead_tasks` row rather than an immediate redial.
- One open queue job per lead (unique index). One idempotency key per campaign attempt (`camp:<campaignId>:<attempt>`), so a double poll cannot enqueue the same attempt twice.
- A contact lock (`contact_locks`, key tenant + phone) stops two campaigns dialing the same number at once. The lock is released when the attempt finishes or the dial fails.
- Suppression and `channel_consent.call = opted_out` are checked before enqueue. Opt-out from the voice tool writes both.
- Emergency stop is global (`platform_settings.emergency_stop`) or per tenant (`settings.calling_paused`). `tickCampaigns` queues nothing while the global stop is on. Admins can stop their own workspace. Platform admins can suspend one campaign.
- Audience filters are cleaned before they become SQL. The campaign does not accept arbitrary SQL from the browser.

Lead outcomes the campaign understands: `interested`, `not_interested`, `meeting_booked`, `callback_requested`, `no_answer`, `retry_scheduled`, `technical_failure`, `opted_out`, `invalid_number`, `suppressed`, `queued`, `calling`, `cancelled`, `completed`.

Objectives: qualify, book a meeting, site visit, reactivate, follow up, announce an offer, or custom.

### 4.5 What the queue worker actually does

`GET` or `POST /v1/internal/queue-worker` (cron secret):

1. Always calls `tickCampaigns` after the queue gate is evaluated. Tick only inserts `call_queue` rows. It does not place a phone call.
2. If `CALL_QUEUE_ENABLED` is not exactly `true`, it returns without dialing. That is the production state.
3. If it is on, it claims due rows, skips the legacy per-lead attempt counter for campaign jobs (the campaign has its own counter), calls `startOutboundCall`, and on entitlement failure reschedules without counting an attempt. On a hard dial failure it releases the contact lock.

`startOutboundCall` checks `assertCanCall` (skipped only for demo calls, which are themselves switched off), writes `calls.campaign_id`, builds the call brief, and marks the campaign lead as `calling` only after the dial is accepted.

A second internal route, `process-reminders`, sends due reminders and purges expired transcripts. The voice machine’s poller hits both every 60 seconds when that machine is up. Vercel cron can hit them too. Neither path dials while the queue switch is off.

### 4.6 Transcripts

- Text only. No recording file is stored. The greeting does not say “this call is recorded”, because it is not.
- New transcripts get `expires_at = now + 90 days`.
- The reminder job empties expired transcripts that are not on legal hold, and writes an audit row.
- An admin can place a legal hold with a reason (`POST /v1/calls/:callId/legal-hold`). Held transcripts are not purged.
- The lead’s metadata no longer stores the full transcript. It stores a short summary. The transcript lives in `call_transcripts`, with speaker segments and insights when the voice service sends them.
- Rows that already existed when the migration ran were given a 90-day expiry from their original `created_at`. Older ones will disappear the next time the purge job runs.

### 4.7 Tables added for this release

Applied to production Supabase. Additive. Nothing was dropped.

| Table | Role |
|---|---|
| `platform_settings` | Calling window, campaign limits, emergency stop. Seeded. |
| `agent_profiles` | One row per tenant. |
| `campaigns` | The programme, including `knowledge_brief`. |
| `campaign_leads` | Frozen audience and per-lead state. Unique `(campaign_id, lead_id)`. |
| `contact_locks` | One live dial per tenant phone. |
| `kb_documents` | File metadata, scope, kind, version, status. |
| `kb_chunks` | Text chunks, optional embedding, generated `search_vector`. |
| `user_presence` | Availability and heartbeat. |
| `call_transfers` | Warm-transfer attempts and result. |
| `lead_tasks` | Callbacks and “transfer failed, a human should follow up”. |

Also altered: `call_queue` (campaign ids, unique idempotency key, one open job per lead), `calls.campaign_id`, `call_analytics.latency` and `state_timeline`, `call_transcripts` (tenant, segments, insights, expiry, legal hold).

Storage bucket `kb-documents` is private, 25 MB object limit at the bucket. The API refuses anything over 4 MB before upload, so the bucket limit is not the one customers hit.

---

## 5. API routes

Base URL: `https://cortex-backend-api.vercel.app`. All paths below are under `/v1` unless noted. “User” means a Supabase JWT. “Role” means admin/manager where `requireRole()` is applied. “Voice” means `x-voice-secret`. “Cron” means the cron bearer secret. “Platform” means platform admin.

Production check on 6 Dec 2026, after the deploy: `/health` returned 200 with commit `651b9a7`, database connected, automatic calling disabled, demo calls disabled. The new user routes returned 401 with no token. The upload preflight returned 204 and listed the knowledge headers. CRM `/campaigns`, `/knowledge`, and `/agent` returned 307 to login. No runtime errors were reported on the API project in the window after deploy.

### 5.1 Health

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| GET | `/health` | none | Status, database, git commit, `automatic_calling`, `demo_calls`. |

### 5.2 Identity and workspace

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| GET | `/workspace/me` | user | Tenant, role, profile. |
| GET | `/workspace/setup` | user | What onboarding still needs. |
| POST | `/workspace/onboard` | user | Finish setup. |
| GET | `/users/me` | user | The caller’s profile. |
| GET | `/users` | user | People in the tenant. |
| POST | `/users/create` | user | Create a user. Checks the user limit. |
| PATCH | `/users/:userId` | user | Update role or active flag. |
| GET | `/tenant/:tenantId` | user | Tenant settings. |
| PATCH | `/tenant/:tenantId` | user | Update settings. |
| GET/PUT | `/tenant/:tenantId/lead-statuses` | user | Pipeline columns. |
| GET | `/activity` | user | Audit / activity feed. |
| POST | `/activity` | user | Write an activity row. |

### 5.3 Leads

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| POST | `/lead/ingest` | user or webhook secret, depending on caller | Create one lead. Entitlement check. |
| POST | `/leads/import` | user | CSV import. Consent only if attested by admin/manager. Audited. |
| GET | `/leads/:tenantId` | user | List. |
| GET | `/leads/:tenantId/duplicates` | user | Possible duplicates. |
| GET | `/leads/:tenantId/:leadId` | user | One lead. |
| GET | `/leads/:tenantId/:leadId/timeline` | user | History. |
| GET | `/leads/by-phone/:tenantId/:phone` | user | Lookup. |
| PATCH | `/leads/:leadId` | user | Update fields and status. |
| POST | `/leads/:leadId/claim` | user | Executive takes the lead. |
| POST | `/leads/:leadId/notes` | user | Add a note. |
| DELETE | `/leads/:leadId/notes/:noteId` | user | Delete a note. |
| POST | `/lead/status` | user | Status change. |
| POST | `/lead/metadata` | user | Metadata patch. |
| GET | `/analytics/conversion` | user | Conversion numbers for the dashboard. |
| GET | `/analytics/dashboard` | user | Dashboard aggregates. |

### 5.4 Projects and teams

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| GET/POST | `/projects` | user; POST is role | List, create. |
| GET/PATCH | `/projects/:id` | user; PATCH is role | Read, update. |
| GET/POST | `/teams` | user | Sales teams. |
| GET/PATCH | `/teams/:id` | user | One team. |
| GET/POST | `/teams/:id/members` | user | Membership. |
| DELETE | `/teams/:id/members/:userProfileId` | user | Remove a member. |

### 5.5 Campaigns, tasks, agent, platform

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| GET/POST | `/campaigns` | user; POST is role | List, create draft. |
| POST | `/campaigns/audience-preview` | role | Count who would be frozen. Does not write the audience. |
| GET/PATCH | `/campaigns/:id` | user; PATCH is role | Detail, edit while the rules allow. |
| GET | `/campaigns/:id/leads` | user | Frozen audience and states. |
| POST | `/campaigns/:id/launch` | role | Freeze audience, build knowledge brief, set running or scheduled. |
| POST | `/campaigns/:id/pause` | role | Stop enqueueing. |
| POST | `/campaigns/:id/resume` | role | Continue. Does not add a new campaign against the plan limit. |
| POST | `/campaigns/:id/cancel` | role | Terminal. |
| POST | `/campaigns/:id/refresh-audience` | role | Re-run the filter on purpose. |
| POST | `/campaigns/emergency-stop` | admin | Pause calling for this tenant. |
| POST | `/campaigns/resume-calling` | admin | Lift that pause. |
| GET | `/tasks` | user | Callback and follow-up tasks. |
| PATCH | `/tasks/:id` | user | Complete or edit a task. |
| GET/PUT | `/agent` | user; PUT is role | The one workspace agent. |
| GET | `/platform/settings` | platform | Window, limits, emergency stop. |
| PUT | `/platform/settings/:key` | platform | Update one key. Window is validated. |
| POST | `/platform/emergency-stop` | platform | Global stop. |
| POST | `/platform/tenants/:tenantId/comp` | platform | Set `comp_until`. This is how an expired trial is restored without a payment. |
| POST | `/platform/campaigns/:id/suspend` | platform | Suspend one campaign. |

### 5.6 Knowledge — two different systems

There are two knowledge APIs. They are not duplicates by accident. They answer different questions.

**A. Structured catalog (older).** Table `knowledge_bases` and products. The voice tool `search_project_products` uses this. It is for inventory rows: location, type, possession, price fields the CRM already stored as products.

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| GET/POST | `/kb` | user | Tenant or project writing guidelines: brand voice, calling rules. |
| PATCH | `/kb/:id` | user | Edit those guidelines. |
| GET/POST | `/kb/products` | user | Product rows. |
| PATCH/DELETE | `/kb/products/:id` | user | Edit or remove a product. |

**B. Document RAG (this release).** Tables `kb_documents` and `kb_chunks`. The voice tool `lookup_knowledge` uses this. It is for brochures and policy PDFs.

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| GET | `/kb/documents` | user | List. Includes `search: "full_text"` or `"hybrid"`. |
| POST | `/kb/documents/upload` | role | Raw body plus the `x-*` headers. 4 MB. |
| POST | `/kb/documents/:id/retry` | role | Re-extract and re-index a failure. |
| DELETE | `/kb/documents/:id` | role | Delete the file, the row, and refresh campaign briefs. |

### 5.7 Calls, voice tools, presence

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| POST | `/calls/start` | user | Manual dial of one lead. Rate limited. Entitlement check. Still needs the voice service to place the call. |
| POST | `/calls/result` | voice | End-of-call payload: outcome, summary, segments, callback time. Applies the campaign outcome. |
| GET | `/calls/:tenantId` | user | List. |
| GET | `/calls/:tenantId/summary` | user | Aggregates. |
| GET | `/calls/:tenantId/:callId` | user | One call, including transcript if it has not been purged. |
| POST | `/calls/:callId/legal-hold` | admin | Hold or release. Reason required. |
| POST | `/call/event` | legacy | Older call-event ingress. |
| POST | `/call/simulate` | user | Simulated outcome. Does not place a carrier call. |
| POST | `/calls/tools/search-products` | voice | Product catalog search. |
| GET | `/calls/tools/product/:productId` | voice | One product. |
| POST | `/calls/tools/update-lead-memory` | voice | Persist what the person said, for the next call. |
| POST | `/calls/tools/lookup-knowledge` | voice | RAG lookup. Returns excerpts, not the whole file. |
| POST | `/calls/tools/request-transfer` | voice | Assigned salesperson only, and only if they are available, fresh, not busy, and have a phone. Otherwise creates a task and returns not available. |
| POST | `/calls/tools/transfer-result` | voice | Bridged, no answer, or failed. |
| POST | `/calls/tools/opt-out` | voice | Suppression plus consent opted out. |
| POST | `/calls/tools/log-analytics` | voice | Latency and state timeline. |
| GET | `/calls/analytics` | user | Usage page. |
| GET | `/calls/usage/:tenantId` | user | Usage figures. |
| GET/POST | `/presence` | user | Read or set availability. |
| POST | `/presence/heartbeat` | user | Refresh the 45-second freshness window. |

### 5.8 Internal (the voice machine and cron)

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| GET/POST | `/internal/queue-worker` | cron | Tick campaigns, then dial only if the queue switch is on. |
| GET/POST | `/internal/process-reminders` | cron | Reminders and transcript purge. |
| GET/POST | `/internal/process-pending-calls` | cron | Legacy pending-call sweep. |
| GET/POST | `/internal/calendar-renew` | cron | Renew Google Calendar push channels. |

### 5.9 Messaging, calendar, billing, integrations

| Method | Path | Auth | Behaviour |
|---|---|---|---|
| GET | `/whatsapp/config` | public-ish | Whether WhatsApp env is present. Does not expose secrets. |
| GET | `/whatsapp/status` | user | Connected or not. |
| POST | `/whatsapp/embedded-signup` | user | Finish Meta embedded signup. |
| GET | `/whatsapp/templates` | user | Templates the workspace can send. |
| PUT | `/whatsapp/template-map` | user | Which template is used for which CRM event. |
| DELETE | `/whatsapp/disconnect` | user | Remove the connection. |
| GET/POST | `/whatsapp/webhook` | Meta | Verification and inbound events. |
| GET | `/communications/threads` | user | Thread list. |
| GET | `/communications/threads/:leadId` | user | One lead’s thread. |
| GET/POST | `/email/inbound` | provider | Inbound email webhook. |
| GET | `/email/mailboxes` | user | Connected mailboxes. |
| GET | `/email/mailboxes/:provider/auth` | user | Start OAuth. |
| GET | `/email/mailboxes/:provider/callback` | OAuth | Finish OAuth. |
| POST | `/email/mailboxes` | user | Save a mailbox. |
| POST | `/email/mailboxes/:provider/default` | user | Default sender. |
| DELETE | `/email/mailboxes/:provider` | user | Disconnect. |
| POST | `/msg91/webhook` | MSG91 | Delivery events for email. |
| GET | `/google-calendar/auth` | user | Start OAuth. |
| GET | `/google-calendar/callback` | OAuth | Finish. |
| GET | `/google-calendar/status` | user | Connected, last error, sync counts. |
| GET | `/google-calendar/calendars` | user | Calendars on the account. |
| POST | `/google-calendar/calendar` | user | Choose which calendar. |
| GET | `/google-calendar/events` | user | Events. |
| POST | `/google-calendar/create-event` | user | Create. |
| DELETE | `/google-calendar/disconnect` | user | Disconnect. |
| POST | `/google-calendar/webhook` | Google | Push notifications. |
| GET/POST | `/appointments` | user | List, create. |
| GET | `/appointments/availability` | user | Free slots. |
| PATCH | `/appointments/:id` | user | Update. |
| POST | `/appointments/:id/cancel` | user | Cancel. |
| POST | `/appointments/:id/sync` | user | Push again to Google. |
| POST | `/appointment/schedule` | user or voice path | Book from a call. |
| POST | `/appointment/update` | user | Update. |
| GET | `/billing/plans` | none | Catalog from env. `billing_configured` tells the UI whether Razorpay keys exist. |
| GET | `/billing/status` | user | This workspace. |
| GET | `/entitlements` | user | Active flag, limits, usage. |
| POST | `/billing/checkout` | admin | Razorpay order. |
| POST | `/billing/verify` | user | Verify Checkout signature. Amount must match or the payment is rejected. |
| POST | `/billing/cancel` | admin | Cancel at period end. |
| POST | `/billing/razorpay/webhook` | Razorpay signature | Source of truth for payment. |
| GET | `/integrations/platform` | none | Which platform integrations have credentials configured. |
| GET | `/integrations/supported` | none | Webhook types the CRM can create. |
| GET/POST | `/integrations/:tenantId` | user | List, create. |
| GET | `/integrations/:tenantId/logs` | user | Delivery log. |
| GET/DELETE | `/integrations/:tenantId/:integrationKey` | user | One integration, remove. |
| POST | `/integrations/:tenantId/:integrationKey/regenerate-secret` | user | Rotate the webhook secret. |
| POST | `/integrations/:tenantId/:integrationKey/test` | user | Send a test payload. |
| POST | `/integrations/:tenantId/google-ads/key` | user | Google Ads key. |
| POST/GET | `/webhook/:tenantId/:integrationKey` | webhook secret | Lead ingest from the customer’s form tool. |
| POST | `/google-ads/lead/:tenantId` | Google | Lead form. |
| GET/POST | `/meta/auth`, `/meta/callback`, `/meta/webhook` | Meta | Lead ads connect and inbound leads. |
| GET | `/meta/status`, `/meta/pages`, `/meta/forms` | user | What is connected. |
| POST | `/meta/pages`, `/meta/forms` | user | Subscribe. |
| DELETE | `/meta/disconnect` | user | Disconnect. |
| POST | `/notifications/send` | user | Notification send path. |
| POST | `/demo/request` | public, rate limited | Marketing-site demo request. Does not dial while demo calls are off. |
| POST | `/demo/whatsapp-interaction` | public | Demo WhatsApp flow. |
| POST | `/admin/tenant` | admin token | Operator: create a tenant. |
| POST | `/admin/credentials` | admin token | Operator: store a tenant provider credential. |
| DELETE | `/admin/credentials/:tenantId/:service` | admin token | Remove it. |
| GET | `/credentials/:tenantId/:service` | user | Whether a credential exists. Values are not returned to the browser. |

---

## 6. Calling stack

Code: `pipecat-server/` (Python, FastAPI, Pipecat 0.0.108). This process is the only component that holds a phone call open. Vercel cannot do that: a serverless invocation ends, and a call lasts minutes.

### 6.1 What the process does

| Endpoint | Role |
|---|---|
| `POST /voice/start-call` | The API asks the voice machine to dial. The machine calls Telnyx Call Control, then starts a media stream. |
| `POST /telnyx-webhook` | Telnyx events. Signature is checked. Events are deduped on timestamp + event type + call-control id, because Telnyx retries. `call.answered` begins the bot. `call.bridged` reports a successful warm transfer. Hangup while a transfer is still ringing is stored as no-answer. |
| WebSocket | Telnyx audio in and out. The Pipecat pipeline sits on this socket. |
| `GET /health` | Process up, and whether the provider env vars are filled. This health URL is on the GCP machine, not on Vercel. |

On startup the process starts a loop that calls the API queue worker and the reminder job every 60 seconds. That loop is why campaigns can move without a one-minute Vercel cron. It is also why “the VM is up” is not the same as “calls are happening”: the loop runs, the API sees the queue switch is off, and it returns without dialing.

### 6.2 Inside one answered call

Pipeline, in order: Telnyx audio → Deepgram (speech to text, with a turn detector so the agent stops when the person talks) → OpenAI (the conversation model, with tools) → ElevenLabs (speech) → Telnyx audio back.

Design targets, not measurements from this deploy:

- The latency budget the product aims at is about 1,000–1,200 ms from the person finishing a phrase to the agent starting to speak. That number is a pipeline goal. It has not been re-measured on `651b9a7`, because that build is not on the machine.
- Barge-in is on: if the person talks, the agent stops.
- The greeting is generated in code and spoken only after answer. It is not played while the phone is still ringing.
- The agent speaks one short sentence at a time. The prompt tells it not to repeat what the person just said, not to invent prices, and to use feminine Hindi verb forms because the default agent is Priya.
- The agent is instructed to present itself as the customer’s company, not as CortexFlow and not as an AI tool. Research and legal should treat that as a product decision that needs their own review, not as a compliance sign-off.

Tools the model can call:

| Tool | What it does | If it fails |
|---|---|---|
| `search_project_products` | Looks up structured inventory. | Says it will confirm. Does not invent a listing. |
| `lookup_knowledge` | Document RAG. Returns at most a few short excerpts. | The tool result tells the model to say it will confirm. It is not allowed to guess. |
| `update_lead_memory` | Saves budget, location, and similar for the next call. | Call continues. |
| `book_appointment` | Books, then ends. | |
| `request_transfer` | Asks the API if the assigned salesperson is available. If yes, Telnyx transfer with an 8 second timeout. The model may say the transfer worked only if the tool comes back bridged. | A `lead_tasks` row is created. The agent offers a callback. |
| `record_opt_out` | Do-not-call. | |
| `end_call` | Required ending. Sends outcome and summary to the API. | |

The call brief the API sends is small on purpose. It includes the lead, the tenant’s brand voice and calling rules, the project, previous-call memory, a few matching products, the agent profile, and the campaign block (objective, offer, instructions, and the knowledge brief, truncated). It does not include the whole brochure. Mid-call questions go through `lookup_knowledge`.

### 6.3 Why “the calling stack is not hosted” matters

“Not hosted from this repo” means:

- Git push deploys CRM, landing, and API.
- It does not SSH to the GCP VM, pull, or restart the Python process.
- So production voice behaviour is whatever was last deployed on that machine by hand. The knowledge tool, the transfer wait, the new prompt, the segment transcripts, and the webhook dedupe are in Git and are **not** guaranteed to be what a live call would run.
- Even after a manual voice deploy, zero calls leave the building until someone sets `CALL_QUEUE_ENABLED=true` on the API. That was deliberately not done.
- The API and the database can still be reviewed, and campaigns can be drafted. A drafted campaign will not phone anyone.
- Provider spend (Telnyx minutes, Deepgram, OpenAI tokens, ElevenLabs characters) does not start from this release by itself. A manual “call this lead” from the CRM would still try to reach the voice machine. That path was not enabled as a campaign, and demo calls are off. Do not treat a button in the UI as a promise that a carrier call succeeds.
- India DND / TRAI scrubbing is **not** implemented. The product blocks opted-out and suppressed numbers. It does not query a national do-not-disturb registry. That is a launch gap, not a hidden feature.
- There is no recording, by design. If a customer expects a playback URL, the product does not have one.

---

## 7. Voice, in one picture

```
Person's phone
    │  PSTN
    ▼
Telnyx
    │  WebSocket audio
    ▼
pipecat-server  (GCP — code updated in git, process not redeployed by this release)
    │  HTTPS + x-voice-secret
    ▼
backend  (Vercel, live at 651b9a7)
    │
    ▼
Supabase Postgres + Storage
```

The talking model is OpenAI. That does not mean the knowledge lookup is OpenAI. Lookup is Postgres. See the next section.

---

## 8. Knowledge and RAG

### 8.1 What “RAG” is in this product

RAG means: at question time, find a few relevant passages from the tenant’s own documents and hand those passages to the model, instead of hoping the model remembers the brochure.

Two moments do this:

1. **Before the call.** On launch, and again whenever a document finishes indexing or is deleted, the API builds `campaigns.knowledge_brief`. Restrictions first (up to three chunks), then up to five fact chunks that match a fixed query about price, location, possession, amenities, size, configuration, and the campaign offer. The brief is capped at 3,500 characters. The voice prompt includes about 1,200 characters of it. This is so the agent can answer the obvious questions without a tool round-trip.
2. **During the call.** The model calls `lookup_knowledge` with the person’s question. The API returns up to four chunks, and the tool passes three short excerpts back. The prompt says those excerpts are the only citable facts. Sales instructions are not facts. If nothing matches, the agent must say it will confirm.

Chunks are about 1,400 characters with a 180-character overlap, at most 400 chunks per document. Headings are kept with the chunk so “3BHK pricing” does not get separated from the paragraph under it.

Upload path:

1. Role check, plan check (feature flag and document count).
2. Type and size checks. PDF, DOCX, text, CSV, Markdown. 4 MB.
3. SHA-256. A replace-group upload deactivates the previous version’s chunks and increments the version.
4. File goes to the private Storage bucket through the Storage HTTP API, using the service key. The browser never receives that key.
5. The HTTP response returns as soon as the row is stored. Extraction runs after that.
6. PDF text comes from `pdf-parse`. A PDF with no text layer fails. There is no OCR and no image understanding.
7. DOCX comes from `mammoth`.
8. Chunks are inserted. The database fills `search_vector` by itself.
9. Campaign briefs for that tenant are rebuilt.

Document status: `uploaded` → `processing` → `indexed` or `failed`.

Scope of a chunk is the document’s scope. Retrieval for a call keeps chunks whose project is null (workspace-wide) or equal to this project, and whose campaign is null or equal to this campaign. Another tenant’s rows cannot match, because every query filters `tenant_id`.

### 8.2 Why embeddings are not on, and why that is not “we skipped RAG”

An embedding is a list of numbers that a **neural network** produces from a piece of text. Similar meanings land near each other, so “kitna padega” can match a paragraph that never uses those words and only says “starting price”.

Postgres can **store and search** those lists. The `vector` extension and an HNSW index are already installed. The `kb_chunks.embedding` column is `extensions.vector(1536)`, which is the size of OpenAI `text-embedding-3-small`.

Postgres cannot **create** the list. Nothing in SQL reads a sentence and emits 1,536 meaningful numbers. Something outside the database has to run a model:

| Way to get the numbers | What it costs | Why it was not the default |
|---|---|---|
| OpenAI embeddings API | A key, a per-token fee, and the document text leaves Supabase for OpenAI. | The product requirement for this release was that the knowledge pipeline must work with no OpenAI key. The same key is also used by the voice model. Turning embeddings on just because that key exists would have sent every brochure to OpenAI as a side effect of call analysis. |
| Another hosted embedding API (Cohere, Voyage, Google, and others) | Same shape: a key, a fee, text leaves the database. | Not integrated. It would be a new vendor, which this release was not allowed to add. |
| A model we run ourselves (for example a small multilingual sentence-transformer) | No OpenAI key. Needs a process that stays up, CPU or a GPU, RAM, and a deploy path. | That is a second hosted service. The voice machine is already a hosted service this repo cannot deploy. Adding another one and calling the pipeline “keyless” would have been false. |

So: **you cannot do vector RAG with zero models.** You can do it without OpenAI, but only by running or renting some other embedding model. “Without any LLM” is a slightly different sentence. An embedding model is not the chat model. It does not write the reply. It only places text in a number space. The chat model is still required for the phone call, because something has to turn the person’s words into the next sentence. That chat model is OpenAI inside `pipecat-server`, and it is unchanged by the knowledge decision.

The column and the index were left in place. Setting `KB_EMBEDDINGS_PROVIDER=openai` **and** having `OPENAI_API_KEY` makes `embedBatch` run. Retrieval then tries cosine distance first (`<=>`) and, if that returns nothing, falls through to the keyword search below. With the flag unset, `embedBatch` returns null immediately and no document is sent anywhere.

`GET /kb/documents` reports `search: "hybrid"` only when that flag is on. Otherwise it reports `search: "full_text"`.

### 8.3 What runs instead, and why it is not the slow choice

The default retriever is Postgres full-text search plus trigram similarity. It is lexical RAG, not “paste the PDF into the prompt”.

On every chunk the database maintains a generated column:

- `to_tsvector('simple', heading)` with weight A
- `to_tsvector('simple', content)` with weight B
- a GIN index on that vector, only for active chunks

`simple` is deliberate. The English dictionary would stem and drop words, and it would throw away Hindi and Hinglish. `simple` keeps tokens as written, including Devanagari.

A second GIN index uses `pg_trgm` on the content, so near-spellings score above zero.

At question time `searchTerms()` does this:

- Lowercase.
- Split on anything that is not a letter, a combining mark, or a digit. Combining marks matter because Hindi vowel signs are marks, not letters. Without them, “कीमत” would be shredded.
- Drop a fixed list of English and Hinglish fillers (`what`, `the`, `kya`, `hai`, `ka`, `ke`, `mujhe`, …).
- Keep at most eight unique words.
- Emit `word:*` joined by ` | `, which is an OR prefix query for `to_tsquery('simple', …)`.
- The function only emits letters and digits, so the string is safe to pass into `to_tsquery`. A question that tries to smuggle SQL punctuation becomes ordinary words or nothing.

The SQL ranks:

```
ts_rank_cd(search_vector, query) * 2  +  word_similarity(question, content)
```

A row qualifies if the full-text query matches **or** trigram similarity is above 0.35. Facts sort ahead of other kinds when scores tie. Tenant, project, and campaign filters always apply.

This was executed against production inside a transaction that rolled back, using a fake brochure sentence (“The 3BHK apartments start at 1.2 crore. Possession is December 2027…” plus a Hindi price line):

- An English question whose terms were `price` and `3bhk` found the chunk (score about 1.16).
- The Hindi word कीमत matched through full-text search.
- The misspelling `possesion` did **not** match full-text (prefix match cannot fix a missing letter in the middle) and **did** match trigram similarity at 0.75, which is above the 0.35 cutoff.

So the “plain text” label is the wrong picture. The text is chunked, indexed, and ranked. The caller never sees the file.

### 8.4 Speed, stated carefully

Full-text search was not chosen because we accepted a slower system. For a tenant knowledge base of this size it is the faster lookup.

- The query runs inside Postgres, in the same region as the API. A GIN lookup of a handful of terms is typically a few milliseconds. No extra network hop, no extra vendor, no cold start.
- Embedding search adds a network call to build a vector of the question before the database is even asked. That hop is often a few hundred milliseconds, and it fails closed when the vendor is down. Ingest is also slower: every chunk is uploaded to the embedding API before the document can be searched.
- The voice latency budget (about one second) is dominated by speech recognition, the chat model, and speech synthesis. Knowledge lookup is a small slice of that either way. Choosing embeddings would not have made the phone call feel faster. It would have added a dependency on the tool path.

What full-text is worse at is **paraphrase**, not speed.

- It finds shared words, prefixes, and near spellings.
- It misses a question whose words never appear in the document. “How much is a three bedroom near the highway?” can miss a chunk that only says “3BHK, Sohna Road, 1.2 Cr” if the overlap is too thin. The pre-call brief reduces that for the common facts, because those chunks are already in the prompt. It does not fix an unusual question.
- Trigram similarity is a backstop for typos and for a question that is almost a substring. It is not a meaning model. Very short questions and very common words score poorly. Questions that are only filler (“kya hai”) return nothing on purpose, and the agent is told to confirm later rather than guess.

That trade is the one to criticise. If paraphrase quality matters more than “no document leaves Supabase”, the next step is a self-hosted multilingual embedding model on a machine we actually operate, writing into the column that already exists. It is not a prompt change, and it is not an OpenAI key by default.

### 8.5 What this knowledge system does not do

- No OCR, no tables reconstructed from photos, no floor-plan understanding.
- No answer synthesis inside the retriever. It returns excerpts. The voice model writes the sentence, and it is instructed not to go beyond the excerpt. That instruction is a prompt. It is not a hard filter on the audio. A model can still mis-speak. The mitigation is short excerpts, a “say you will confirm” tool result, and the restrictions kind being injected first.
- No cross-tenant search. No public corpus. The agent cannot look up the web.
- No citation UI in the CRM. The salesperson sees the transcript afterwards, not a highlighted PDF during the call.
- Upload is not a live human test yet. The SQL was tested. A logged-in user dropping a real brochure in production has not been signed off.
- Replacing a document deactivates old chunks. Calls already in progress keep the brief they were given at dial time until the next call.

---

## 9. Messaging, calendar, billing

**WhatsApp** is the Meta Cloud API: embedded signup, templates, a template map, inbound webhook. MSG91 is not the WhatsApp provider. MSG91 remains the email path, alongside optional connected mailboxes (OAuth) so a workspace can send from its own address.

**Google Calendar** is a full connect / pick calendar / create event / webhook / channel-renewal path. Appointments survive a sync failure; the error is stored on the row.

**Razorpay** checkout, signature verify, and webhook are the existing code. This release added an amount check (`amount_mismatch` if the paid amount is not the order amount) and cancel-at-period-end. It did not change plan prices or live keys.

**Lead sources** already in the product: website and generic webhooks, Zapier, Make, Typeform, Tally, IndiaMART, Justdial, Meta lead ads, Google Ads lead forms. All of them land in the same `leads` table and then become eligible for a campaign only if the audience filter selects them and consent allows a call.

---

## 10. Security boundaries worth reviewing

These are the boundaries a reviewer should attack, not a claim that the system has been penetration-tested this week.

- Tenant id comes from the JWT’s profile, not from a query parameter the browser can swap.
- New tables are not readable with the Supabase anon key. The API is the path.
- Role checks are on the server. Executive cannot upload or launch.
- Platform admin is a separate gate from tenant admin. The operator routes do not return lead rows.
- Voice tools trust `x-voice-secret`. Anyone with that secret can call them. It is an environment variable on the API and on the voice machine. It was not rotated in this release.
- Webhook secrets are per integration. Razorpay and Telnyx signatures are checked on their webhooks.
- Knowledge SQL does not concatenate the user’s question into the query string. Terms are parameterised, and `searchTerms` strips punctuation.
- Upload type is taken from the file extension and a header. A hostile file can still be stored if it is small and named `.txt`. Extraction only indexes text it can decode. This is not a malware scanner.
- The service role key never goes to the browser. Storage upload is done by the API.
- Rate limits exist on dial, demo, campaigns, and upload. They are per IP, which on Vercel is a weak control behind shared NAT. They are not a billing control. Entitlements are the billing control.
- CORS is a browser control. It is not authentication.
- Prompt instructions (“do not invent prices”, “do not say you are an AI”) are not a security boundary. They are product behaviour and they fail open if the model ignores them.

---

## 11. Tests that were run for this release

- Backend: 84 tests, 0 failures, including calling-window, phone normalisation, campaign outcomes, retry clamps, chunking, entitlement math, and the knowledge term builder (English, Hinglish fillers, Devanagari, and a string that tries to break `to_tsquery`).
- CRM: `tsc --noEmit` passed.
- Python: the voice files compile. They were not run as a live call.
- Production SQL: the retrieval query, inside a transaction that was rolled back, so no test row remains.
- Production HTTP: health, auth gates, CORS preflight, CRM redirects. No logged-in click-through of campaign create or file upload.

Not done, and should not be described as done:

- A real Telnyx call on the new voice code.
- A real WhatsApp send or email send.
- A real Razorpay payment.
- Load tests of the queue.
- TRAI / DND.
- OCR.
- Redeploy of the GCP voice machine.
- Restoring the eight expired workspaces.

---

## 12. Current status

**Live in production**

- API and CRM at commit `651b9a7`. Landing deploys from `main` as well; this release’s product changes are not a marketing-site change.
- Database migrations applied, including full-text search.
- Health: database connected, automatic calling disabled, demo calls disabled.
- Campaigns, agent, knowledge, presence, entitlements, billing cancel, transcript expiry, and platform settings are callable on the API.
- All existing workspaces are over their trial and will receive 402 if they try to add leads, import, or launch.

**Deployed as code, not as a running phone process**

- `pipecat-server/` greeting, prompt, knowledge tool, transfer-with-8-second-wait, opt-out, segment transcripts, webhook dedupe.

**Switches that stay off until someone explicitly turns them on**

- `CALL_QUEUE_ENABLED`
- `DEMO_CALLS_ENABLED`
- `KB_EMBEDDINGS_PROVIDER` (leave unset to keep documents inside Supabase)

**Operator action sitting open**

- Decide which workspaces get `comp_until` or a paid plan, or accept that the CRM is read-only for lead creation until then.

---

## 13. Limitations, as a list a reviewer can argue with

1. **No live calling from this release.** The voice machine is outside the deploy pipeline. Until it is updated by hand and the queue switch is turned on, the campaign engine only stores intent.
2. **Expired trials block new work** for every current workspace.
3. **Lexical RAG misses paraphrases.** It is fast and it stays inside Postgres. It is not a meaning search. Embeddings are a flag, not the default, because a vector does not exist without a model.
4. **The talking agent still needs an LLM.** Keyless knowledge does not make the phone call keyless. Speech-to-text, the chat model, and text-to-speech are still Deepgram, OpenAI, and ElevenLabs, on a machine we have not redeployed.
5. **No recordings.** Transcripts only, 90 days, unless a legal hold is set. There is no playback.
6. **No DND registry check.** Opt-out and suppression are local to our database.
7. **No OCR.** A scanned brochure will not index.
8. **4 MB upload cap,** because of Vercel’s body limit.
9. **One agent per tenant.** Campaigns change the script context, not the voice identity. There is no per-rep agent and no per-campaign cloned voice in the UI.
10. **Warm transfer is assigned-salesperson only**, and only if that person has a fresh heartbeat, is not busy, and has a phone. There is no queue of “anyone available”. The wait is about 8 seconds, then a task.
11. **Calling hours are global.** A tenant cannot set their own window. Sunday is off. Multi-zone countries are treated conservatively.
12. **Three attempts, two callbacks,** platform-capped.
13. **Prompt-level safety for facts.** The model is told not to invent. It is not mechanically prevented from saying a number that was not in the excerpt.
14. **The agent is instructed not to disclose that it is an AI.** That is a product fact the research and compliance side should look at directly.
15. **Concurrency is small on the lower plans** (1 on trial, 2 on starter). The queue is one table and one poller. This is not an architecture for thousands of simultaneous calls without a later capacity pass.
16. **Analytics of call quality are only as good as calls that reported them.** With dialing off, the usage page does not demonstrate the new latency fields.
17. **Two knowledge systems coexist.** Products (`/kb/products`) and documents (`/kb/documents`). A reviewer who “adds RAG” to the wrong one will not change what `lookup_knowledge` returns.
18. **India-first phone defaults.** A 10-digit number becomes `+91`. That is correct for the current market and wrong for a tenant that pastes US numbers without a country code.

---

## 14. How to change it without breaking the design

For the engineering team, the extension points that already exist:

- **Turn on vector RAG later** by running an embedding model and setting `KB_EMBEDDINGS_PROVIDER`. Do not add a second vector database. The column and the HNSW index are already there. Keep the full-text query as the fallback, because a failed embedding vendor should not make the agent mute.
- **Self-host embeddings** if the requirement is “no OpenAI and also paraphrase”. That is a new process with its own deploy, next to the voice VM problem, not a CRM change.
- **Deploy voice** by updating the GCP machine from `pipecat-server/` at `651b9a7` or later. Do that before flipping `CALL_QUEUE_ENABLED`. Flipping the switch against the old process means campaigns dial with the old prompt and without the new tools.
- **Restore a workspace** with `POST /v1/platform/tenants/:tenantId/comp`. Do not hand-edit `subscription_status` unless you also understand the Razorpay webhook, which overwrites payment state.
- **Change hours or the attempt cap** in `platform_settings`, not in a tenant row. The attempt cap cannot go above 3 without a code change, on purpose.
- **Add a CRM page** only with a matching API check. Middleware redirects are not authorization.

---

## 15. What research must not claim

Safe to say, because it matches the software:

- The product is a multi-tenant CRM with projects, lead pipeline, campaign audience control, one workspace AI agent, a document knowledge base, WhatsApp through Meta, email, Google Calendar, and Razorpay billing.
- Calling is designed as outbound, inside a platform calling window, with a maximum of three attempts, consent and opt-out, no stored recordings, and a warm transfer to the assigned salesperson.
- The knowledge base answers from the customer’s own documents. Documents are not sent to an embedding vendor unless that vendor is explicitly switched on.
- The CRM and the API of this design are deployed. The phone process of this design is not deployed yet. Automatic dialing is off.

Not safe to say:

- “Customers are being called by the new agent.” They are not. The switch is off and the voice machine was not updated by this release.
- “Semantic AI search understands every question.” Default search is keyword, prefix, and fuzzy spelling. It does not understand paraphrases the way an embedding model does.
- “We removed the need for an LLM.” We removed the need for an LLM **to index and retrieve documents**. The phone conversation still uses a chat model, a speech recogniser, and a speech synthesiser.
- “Full-text was chosen even though it is slow.” It was chosen because it is the fast path that does not require a model or a key. The thing it gives up is meaning match, not latency.
- “The product is TRAI-ready” or “calls are recorded for quality.” Neither is true.
- Any price. Prices are environment configuration and were not part of this change.
- That expired trial workspaces can currently run campaigns. They cannot, until a comp or a payment is applied.

---

## 16. File map for someone about to edit

| Concern | Where |
|---|---|
| Sidebar | `crm/app/components/Sidebar.tsx` |
| Campaign UI | `crm/app/campaigns/page.tsx`, `crm/app/campaigns/[id]/page.tsx` |
| Agent UI | `crm/app/agent/page.tsx` |
| Knowledge UI | `crm/app/knowledge/page.tsx` |
| Operator UI | `crm/app/platform/page.tsx` |
| Auth gate | `crm/middleware.ts` |
| API mount and CORS | `backend/server.js` |
| Roles | `backend/middleware/access.js` |
| Plans | `backend/services/entitlements.js` |
| Window | `backend/services/callingWindow.js`, `backend/services/platformSettings.js` |
| Campaign rules | `backend/services/campaignPolicy.js` |
| Campaign writes and tick | `backend/services/campaignService.js` |
| Dial | `backend/services/startOutboundCall.js` |
| Call brief | `backend/services/callContextBuilder.js` |
| Chunking and query terms | `backend/services/kbText.js` |
| Ingest and retrieval | `backend/services/kbIngest.js` |
| Queue and purge | `backend/routes/internal.js` |
| Voice tools | `backend/routes/callTools.js` |
| Voice process | `pipecat-server/server.py`, `pipecat-server/bot.py` |
| Migrations | `backend/migrations/20261203_campaigns_agent_kb_compliance.sql`, `backend/migrations/20261206_kb_fulltext_search.sql` |
| Tests | `backend/tests/campaignRules.test.js` |
