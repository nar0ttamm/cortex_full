# Part C — Data model

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`.

The repo does **not** contain the original `CREATE TABLE` for the core CRM. `DOCS/architecture/DATABASE_SCHEMA.md` is a catalog taken from live Supabase on **10 November 2026**. It says the repo had one migration. That is stale. There are eight files in `backend/migrations/` now. Row counts in that doc (for example ~118,255 failed calls) are a November snapshot, not a current measurement. Current production counts are **UNKNOWN**.

RLS: migrations `ENABLE ROW LEVEL SECURITY` and `REVOKE` from `anon` / `authenticated`. **No `CREATE POLICY` in the repo.** The API uses `DATABASE_URL` and bypasses RLS. Isolation is `tenant_id` in queries.

## Tables created or altered in repo migrations

| Table | Purpose | Key columns | FKs / indexes / RLS | Migration |
|---|---|---|---|---|
| `lead_context` (alter) | Scores and next action | `score`, `temperature`, `next_action`, `next_action_at`, `human_handoff`, `ai_confidence`, `score_signals`, `preferred_product`, `decision_maker` | Existing unique `lead_id` (catalog) | `20260920_lead_context_conversion.sql` |
| `leads` (alter) | Consent blob | `channel_consent` | — | `20261110_phase0_security_consent_usage.sql` |
| `call_queue` (alter) | Lease for the worker | `claimed_at`, `lease_expires_at`; later `campaign_id`, `campaign_lead_id`, `idempotency_key` | Unique partial index `call_queue_one_open_job` on `lead_id` where status in queued, retry_scheduled, processing, calling | `20261110` and `20261203` |
| `calls` (alter) | Provider ids and campaign | `provider`, `provider_call_id`, `campaign_id` | Index on provider call id | `20261110`, `20261203` |
| `communication_suppressions` | Do-not-contact | channel, normalised address, reason | RLS on. No policy. | `20261110` |
| `usage_ledger` | Idempotent usage events | `tenant_id`, `idempotency_key` | RLS on. No policy. | `20261110` |
| `tenants` (alter) | Billing period | `subscription_status`, `current_period_end` | — | `20261115_billing.sql` |
| `billing_payments` | Razorpay payments | order, payment, plan, amount | RLS on. No policy. | `20261115_billing.sql` |
| `billing_webhook_events` | Webhook idempotency | `event_id` | RLS on. No policy. | `20261115_billing.sql` |
| `appointments` (alter) | Duration, location, sync | duration, location, source, sync error columns | Indexes in `20261115_appointments_calendar_performance.sql` | that file |
| `google_calendar_tokens` (alter) | Watch channel | sync and channel columns | — | `20261115_whatsapp_cloud_calendar_sync.sql` |
| `whatsapp_accounts` | Cloud API account | phone, encrypted token | RLS on. No policy. | `20261115_whatsapp_cloud_calendar_sync.sql` |
| `whatsapp_webhook_events` | Inbound idempotency | `event_key` | RLS on. No policy. | same |
| `email_mailboxes` | Gmail/Outlook send | provider, encrypted tokens | RLS on. No policy. | `20261116_email_mailboxes.sql` |
| `platform_settings` | Operator config | `key`, `value` jsonb | RLS on. No policy. | `20261203_campaigns_agent_kb_compliance.sql` |
| `agent_profiles` | One agent per tenant | name, voice, languages, scripts, handoff | RLS on. No policy. | `20261203` |
| `campaigns` | Outbound campaign | objective, project, audience filter, attempts, budgets, status | CHECK attempts 1–3 (cited by calling audit). RLS on. | `20261203` |
| `campaign_leads` | One row per lead in a campaign | status, attempt counts, next_attempt_at, system failure count | Unique `(campaign_id, lead_id)`. RLS on. | `20261203` |
| `contact_locks` | Stop two dials to one number | PK `(tenant_id, phone)`, expiry | RLS on. | `20261203` |
| `kb_documents` | Uploaded files | scope, kind, mime, storage path | RLS on. Storage bucket `kb-documents` 25 MB in SQL; API caps at 4 MB. | `20261203` |
| `kb_chunks` | Search units | content, heading, embedding | RLS on. `search_vector` generated + GIN in `20261206_kb_fulltext_search.sql`. `pg_trgm`. | `20261203`, `20261206` |
| `user_presence` | Transfer availability | `available`, `last_heartbeat_at` | RLS on. | `20261203` |
| `call_transfers` | Warm transfer attempts | status, target, failure reason | RLS on. | `20261203` |
| `lead_tasks` | Follow-ups such as failed transfer | type, status | RLS on. | `20261203` |
| `call_transcripts` (alter) | Retention | `tenant_id`, `segments`, `insights`, `expires_at`, `legal_hold*` | Index on expiry where not on hold. Backfill tenant from `calls`. | `20261203` |
| `call_analytics` (alter) | Unused latency blob unless something writes it | `latency`, `state_timeline` | — | `20261203` |

`20261203` also `CREATE EXTENSION vector` in the `extensions` schema. The Nov 10 doc said vector was absent.

## Core tables (catalog 10 Nov 2026, not re-created in git)

Treat columns as **INFERRED** from `DOCS/architecture/DATABASE_SCHEMA.md` unless a later migration alters them.

| Table | Purpose | Notes that matter |
|---|---|---|
| `tenants` | Workspace | `id` set to the owner’s auth user id at signup. `plan` CHECK was `starter|growth|enterprise` in November. Signup now writes `plan` `trial` (`onboarding.js`). That insert conflicts with the old CHECK if the CHECK is still there. **UNKNOWN** whether the live CHECK was altered. `trial_ends_at`, `industry`, `settings`. |
| `user_profiles` | Member | `role` admin, manager, executive. `user_id` unique. `assigned_to` on leads points here, not at `auth.users`. |
| `teams`, `team_members` | Groups | `team_members` has no `tenant_id`. |
| `projects` | What the AI is selling | `status` active, paused, archived. |
| `leads` | Person | `phone` NOT NULL. Unique `(tenant_id, phone)`. `status` has **no CHECK**. Notes live in `metadata.notes` as well as any log table. |
| `lead_context` | Structured memory from calls | budget, location, objections, score. |
| `call_queue` | Dial jobs | November: ~118,241 rows, almost all `failed`. Status has no CHECK. |
| `calls` | One dial attempt | `status` default `initiating`, no CHECK. `outcome`, `duration_seconds`, `error_message`, `phone`. November: 118,255 `failed`, 11 `completed`, 1 `initiating`. Failed message mostly `HTTP 502`. |
| `call_transcripts` | Text of the call | November: no `tenant_id`, ~11 rows. Migration adds tenant and expiry. |
| `call_events` | Debug events | No `tenant_id` in the November catalog. |
| `call_analytics` | Turn stats | Rarely written. `log-analytics` is not called from `bot.py`. |
| `appointments` | Meetings | Status CHECK scheduled, completed, cancelled, rescheduled. November: 0 rows. |
| `communications` | Message log | channel, direction, body. |
| `credentials` | Encrypted provider secrets | AES-256-CBC (`backend/encryption.js`), key `ENCRYPTION_KEY`. |
| `integrations`, `integration_logs` | Lead sources | status, secrets. |
| `knowledge_bases`, `kb_products` | Brand text and units | Products are structured columns (name, price_range, location, possession), not chunks. |
| `activity_logs` | Audit-ish feed | Shown on the dashboard. |
| `notifications` | In-app, if present in the catalog | Not re-verified column by column. |
| `google_calendar_tokens` | OAuth | Encrypted refresh material in later migrations. |
| `demo_requests` | Public demo | Used with `DEMO_CALLS_ENABLED`. |

Other November tables exist in the rest of `DATABASE_SCHEMA.md` (the doc claimed 24 public tables). Names not repeated here were not re-copied. **UNKNOWN** which of those 24 still match production after the eight migrations.

## Lead lifecycle

**Board statuses** (`leadStatuses.js` `DEFAULT_BOARD`): `new` (New), `interested` (Interested), `appointment_scheduled` (Scheduled), `confirmed` (Confirmed), `not_interested` (Lost).

**Always allowed** even if the board omits them: `new`, `contacted`, `interested`, `qualified`, `callback_scheduled`, `not_interested`, `closed`, `appointment_scheduled`, `confirmed`.

Tenants can save up to 12 columns in `tenants.settings.lead_statuses` (`validateBoard`). Custom keys are allowed. There is no single state machine. `leadService.js` has a narrower `STATUS_TRANSITIONS` used by the legacy path, not by every writer.

| Who sets `leads.status` | How |
|---|---|
| Import / ingest | Default `new` (column default). |
| Manager or the user, via PATCH | `backend/routes/leads.js` if `isAllowedLeadStatus`. |
| Kanban drag | PATCH from `crm/app/leads/page.tsx`. |
| Call result | `newCalls.js` maps interested / not interested; callback can set `callback_scheduled`. Exact lines were read via the route audit, not every branch. **INFERRED** detail, **VERIFIED** that the handler exists. |
| Voice appointment | `appointmentFromCall.js` can set `interested`. |
| Campaign | Does **not** use `leads.status` as the dial state. It uses `campaign_leads.status`. |

**Campaign lead statuses** (`campaignPolicy.js`): terminal set `completed`, `interested`, `callback_requested`, `not_interested`, `meeting_booked`, `suppressed`, `invalid_number`, `opted_out`, `cancelled`. Working set includes `pending`, `queued`, `calling`, `no_answer`, `retry_scheduled`, `technical_failure`.

## Call statuses and outcomes

**`calls.status`** (metrics, `callMetrics.js`):

| Status group | Meaning in code |
|---|---|
| `failed` | System failure. Voice HTTP never accepted, or `markCallFailed`. |
| `initiating` | Row inserted, dial not yet accepted. |
| `dialing` | Voice service returned HTTP ok. |
| `ringing`, `answered`, `active` | Counted as in progress if they appear. The Telnyx path’s writes of these strings were not all found in `bot.py`. **UNKNOWN** how often they are set vs left at `dialing` until the result POST. |
| `completed`, `ended` | Counted as completed. |

**`calls.outcome`** examples the policy understands (`campaignPolicy.js` `OUTCOME_STATUS`): `interested`, `not_interested`, `appointment_booked`, `callback`, `do_not_call`, `wrong_number`, `no_answer`, `user_busy`, `voicemail_or_machine`, `no_response`, `dial_failed`, `technical_failure`, `failed`.

The model’s `end_call` enum is only `appointment_booked`, `callback`, `interested`, `not_interested`, `unknown` (`bot.py` `TOOLS`). Other outcomes are set by the server (no answer, technical failure), not by the model’s enum.

`voicemail_or_machine` is in the retry policy. AMD is disabled, so the current Pipecat dial does not detect machines. That outcome is unlikely on the new path. **VERIFIED** AMD off. **INFERRED** that the outcome is then rare.

## What is stored per call

| Item | Stored? | Where |
|---|---|---|
| Transcript | Yes | `call_transcripts.full_transcript`. Built in `bot.py` `_build_transcript` as `Customer:` / `AI:` lines. Optional English normalisation. |
| Segments | Yes | JSON, capped in the result handler (audit: 400 segments, 2000 chars per customer turn in the bot). |
| Summary | Yes | `call_transcripts.summary`. |
| Recording | No on the Pipecat path | Greeting comment: “CortexFlow does not record call audio.” Telnyx record flag is not set in `_make_telnyx_call`. Legacy `recording_url` only on old `/v1/call/event`. |
| Cost in money | No | Usage is counts and billable minutes: `CEIL(duration/30)*0.5` when duration ≥ 10 seconds (`callMetrics.js`, `entitlements.js`). |
| Duration | Yes | `calls.duration_seconds`. |
| Language | Not a per-call column that was found | Agent `default_language` and `languages`. Transcript may be translated to English for the CRM (`bot.py` `_normalize_transcript`). |
| Outcome | Yes | `calls.outcome`. |
| Error | Yes | `calls.error_message` up to 500 chars on pre-dial failure. |

**Retention.** On write, `expires_at = now + 90 days` (`newCalls.js`, cited by the voice audit; column added in `20261203`). `purgeExpiredTranscripts` (`internal.js`) blanks transcript, summary, segments, and insights when `expires_at < now()` and `legal_hold` is false. It does not delete the `calls` row or the phone number on the lead. The purge runs inside `process-reminders`, which Vercel cron fires **once a day** (`vercel.json`). Legal hold: `POST /v1/calls/:callId/legal-hold`.

No route was found that deletes a person on request. **UNKNOWN** if one exists outside the files searched. Lead delete was not in the route list that was grepped (`router.delete` hits were notes, team members, products, integrations, not leads).

## Personal data and protection

Stored in clear text in Postgres (via the API connection): name, phone, email, inquiry, transcript, appointment notes, WhatsApp message bodies.

Protected differently:

| Data | Protection |
|---|---|
| Provider credentials, WhatsApp token, mailbox tokens | AES-256-CBC, `ENCRYPTION_KEY` (`backend/encryption.js`). |
| Passwords | Supabase Auth, not a CRM column. Admins submit a password once on `POST /v1/users/create`. |
| Session | Supabase JWT. API caches the user briefly (`auth.js` `rememberUser`). |
| Browser | Anon key is public by design (`NEXT_PUBLIC_SUPABASE_ANON_KEY`). |
| RLS | Enabled on newer tables, no policies. Does not bind the API role. |
| Logs | `console.error` of error messages. No redaction layer was found in `server.js`. Whether transcripts are logged is **UNKNOWN** beyond the bot `logger.info` lines, which include lead name and call id (`bot.py`). |
| Backups | **UNKNOWN** (Supabase project settings). |

Phones are unique per tenant, not globally. The same person can exist in two workspaces. WhatsApp claims reject a number already connected to another workspace (test in `whatsappCloud.test.js`).
