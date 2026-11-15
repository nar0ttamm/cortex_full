# API reference

Base URL in production is the Vercel project `cortex-backend-api` at `https://cortex-backend-api.vercel.app`. Routes are mounted in `backend/server.js`.

Auth words:

- **JWT** — `requireUser` in `backend/middleware/auth.js`. Supabase `GET /auth/v1/user`, then `user_profiles`. A claimed `tenant_id` must match.
- **Voice** — header `x-voice-secret` equals `VOICE_SECRET`.
- **Cron** — bearer `CRON_SECRET`, or the voice secret.
- **Admin** — header `x-admin-token` or bearer equals `ADMIN_TOKEN`.
- **Public** — `isPublicPath` skips JWT. Some public routes then check a secret. Some do not.

Request and response bodies are JSON unless noted. Errors use `{ error: string }` from the global handler, which returns `err.message`.

## Session and health

| Method | Path | Auth | Behavior | File |
|---|---|---|---|---|
| GET | `/health` | Public | `SELECT 1`. 200 `{status, database}` or 500 with `error` | `server.js` |
| GET | `/v1/me` | JWT | `{userId, email, tenantId, role}` | `server.js` |

## Leads — `backend/routes/leads.js`

| Method | Path | Auth | Behavior |
|---|---|---|---|
| POST | `/v1/lead/ingest` | JWT | Requires tenant_id, name, phone. Dedupe on `(tenant_id, phone)`. Resolves project. Inserts lead. Enqueues unless project is unresolved. Fires notifications. |
| GET | `/v1/leads/:tenantId` | JWT | List for the session tenant. Joins `lead_context` score fields. |
| GET | `/v1/leads/:tenantId/:leadId` | JWT | One lead. |
| GET | `/v1/leads/by-phone/:tenantId/:phone` | JWT | Lookup. Declared after `/:leadId`, so Express can treat `by-phone` as a tenant id. Do not add clients on this path until the order is fixed. |
| PATCH | `/v1/leads/:leadId` | JWT | status, metadata, project_id, assigned_to. Tenant from the session. |
| POST | `/v1/lead/status` | JWT | Status change plus history inside metadata. |
| POST | `/v1/leads/:leadId/notes` | JWT | Appends `{id, text, ...}` onto `metadata.notes`. |
| DELETE | `/v1/leads/:leadId/notes/:noteId` | JWT | Removes one note from that array. |
| POST | `/v1/lead/metadata` | JWT | Metadata merge. |
| GET | `/v1/analytics/conversion` | JWT | Aggregates from `conversionAnalytics.js`. |

## Calls — `backend/routes/newCalls.js` and `calls.js`

| Method | Path | Auth | Behavior |
|---|---|---|---|
| POST | `/v1/calls/start` | JWT, in-memory 20/min | `startOutboundCall`. |
| POST | `/v1/calls/result` | Public + voice | Idempotent result. Updates lead, transcript, score, queue, optional appointment. |
| GET | `/v1/calls/:tenantId/summary` | JWT | `COUNT(*)` of the tenant's calls, plus active count. |
| GET | `/v1/calls/:tenantId` | JWT, lead visibility | `view=calls\|live\|failed\|all`, `q`, `limit` (≤200), `offset`. Returns `calls`, `has_more`, and `totals` (shared metric definitions). No full transcript in the list. |
| GET | `/v1/calls/:tenantId/:callId` | JWT, lead visibility | One call with its transcript. |

`:tenantId` and `:callId` only match UUIDs, so `/v1/calls/analytics` and `/v1/calls/usage/...` are not captured by these routes.

Call metric definitions live in `backend/services/callMetrics.js`: a **system failure** is a dial the voice service never accepted (`status = failed`); **attempted** is every other call; **connected** needs talk time and an outcome other than no answer, busy, dial failed, or voicemail; **completed** is `completed` or `ended`; **queued** is `call_queue` in `queued` or `retry_scheduled`.
| POST | `/v1/call/event` | JWT | Legacy event insert into `call_events`. |
| POST | `/v1/call/simulate` | JWT | Legacy simulator. Still mounted. |

## Voice tools — `backend/routes/callTools.js`

| Method | Path | Auth | Behavior |
|---|---|---|---|
| POST | `/v1/calls/tools/search-products` | Public prefix + voice | `productSelector` / `kb_products`. |
| GET | `/v1/calls/tools/product/:productId` | Voice | One active product, tenant and project checked. |
| POST | `/v1/calls/tools/update-lead-memory` | Voice | Writes `lead_context`. |
| POST | `/v1/calls/tools/log-analytics` | Voice | Inserts `call_analytics`. |
| GET | `/v1/calls/analytics` | JWT, session tenant | Call-quality aggregates computed in SQL (`from`, `to`, `project_id`). |
| GET | `/v1/calls/usage/:tenantId` | JWT, session tenant | `month=YYYY-MM`. Usage derived from `calls`, `communications`, `appointments`, `usage_ledger`; plan, limits (`tenants.settings.usage_limits`), six-month history. |

## Voice process — `pipecat-server/server.py`

| Method | Path | Auth | Behavior |
|---|---|---|---|
| POST | `/voice/start-call` | `x-voice-secret`, else 503 | Capacity check, Telnyx dial. 502 if Telnyx throws. |
| POST | `/telnyx-webhook` | Ed25519 if `TELNYX_PUBLIC_KEY` is set. If the key is missing, verification returns true. `TELNYX_WEBHOOK_ENFORCE=false` accepts bad signatures. | `call.answered` starts media. |
| WS | `/ws` | No shared secret | Telnyx media. Bot handshake can return without starting a model. |
| GET | `/health` | Public | Booleans for which env vars are non-empty, plus the configured caller ID and domain. |

## Internal — `backend/routes/internal.js`

| Method | Path | Auth | Behavior |
|---|---|---|---|
| GET, POST | `/v1/internal/queue-worker` | Cron | `runQueueWorker` |
| GET, POST | `/v1/internal/process-pending-calls` | Cron | Same function |
| GET, POST | `/v1/internal/process-reminders` | Cron | `runReminderJob` |

## Appointments — `backend/routes/appointments.js`

| Method | Path | Auth | Behavior |
|---|---|---|---|
| GET | `/v1/appointments` | JWT, lead visibility | `from`, `to`, `status`. Returns `appointments` and read-only `legacy` bookings that exist only in lead metadata. |
| GET | `/v1/appointments/availability` | JWT | `start`, `duration_minutes`, `exclude`. Internal conflicts plus Google free/busy. |
| POST | `/v1/appointments` | JWT, lead visibility | Create. 404 if the lead is not in the tenant, 409 with `conflicts` on overlap (`allow_conflict: true` overrides), returns the existing row for a same-lead booking within 30 minutes. Syncs to Google when connected. |
| PATCH | `/v1/appointments/:id` | JWT | Reschedule, edit, or `status: completed`. |
| POST | `/v1/appointments/:id/cancel` | JWT | Cancel and delete the Google event. |
| POST | `/v1/appointments/:id/sync` | JWT, admin/manager | Retry Google sync. |
| POST | `/v1/appointment/schedule`, `/v1/appointment/update` | JWT, tenant-scoped | Legacy wrappers over the same service. |
| GET | `/v1/appointments/:tenantId` | JWT, session tenant | Legacy list. |

Service: `backend/services/appointmentService.js`. Google access: `backend/services/googleCalendarClient.js` (sealed tokens, refresh, revoked access marks `sync_enabled = false`, events written with `sendUpdates=none`).

## WhatsApp, messages, and calendar sync

| Method | Path | Auth | Behavior |
|---|---|---|---|
| GET | `/v1/whatsapp/config` | JWT | App id, Embedded Signup configuration id, readiness |
| GET | `/v1/whatsapp/status` | JWT | Tenant connection (no token) |
| POST | `/v1/whatsapp/embedded-signup` | JWT, admin | Exchange code, subscribe WABA, register number (skipped for coexistence), store encrypted token |
| GET / PUT | `/v1/whatsapp/templates`, `/v1/whatsapp/template-map` | JWT / admin-manager | Live template list; message → template mapping |
| DELETE | `/v1/whatsapp/disconnect` | JWT, admin | Unsubscribe and forget the token |
| GET / POST | `/v1/whatsapp/webhook` | Public; verify token / `X-Hub-Signature-256` | Statuses, replies, echoes, account updates; routed by `phone_number_id` |
| GET | `/v1/communications/threads`, `/threads/:leadId` | JWT, lead visibility | Conversations and messages + AI calls |
| GET | `/v1/google-calendar/events` | JWT | Live Google events for a range (pulls changes if the push channel was quiet for a minute) |
| POST | `/v1/google-calendar/webhook` | Public; per-channel token | Google push → incremental sync; deleted or moved events cancel or reschedule the linked appointment |
| GET / POST | `/v1/internal/calendar-renew` | Cron | Renew push channels expiring within two days |

## Workspace and dashboard

| Method | Path | Auth | Behavior |
|---|---|---|---|
| GET | `/v1/workspace/me` | JWT | Identity, membership, role, workspace name, `needsOnboarding`. |
| GET | `/v1/workspace/setup` | JWT | Setup checklist from real records. |
| POST | `/v1/workspace/onboard` | JWT | Idempotent owner provisioning in one transaction. Body or signup metadata. |
| GET | `/v1/analytics/dashboard` | JWT, lead visibility | `from`, `to` (IST dates). Lead totals, call metrics, queue, appointments, needs-attention counts, sources with conversion, team. |

## Credentials and tenant — `backend/routes/credentials.js`, `admin.js`

| Method | Path | Auth | Behavior |
|---|---|---|---|
| GET | `/v1/credentials/:tenantId/:service` | JWT, any role | Returns **decrypted** credential JSON. |
| POST | `/v1/admin/credentials` | Admin | Encrypt and upsert. |
| DELETE | `/v1/admin/credentials/:tenantId/:service` | Admin | Delete row. |
| POST | `/v1/admin/tenant` | Admin | Create tenant by name and slug. |
| GET | `/v1/tenant/:tenantId` | JWT, any role | Read tenant. |
| PATCH | `/v1/tenant/:tenantId` | JWT, any role | Update name and settings JSON. |

## Projects, teams, users

`backend/routes/projects.js`: GET/POST `/v1/projects`, GET/PATCH `/v1/projects/:id`, GET/POST/PATCH `/v1/teams`, members GET/POST/DELETE. Team writes check `req.role` in `admin` or `manager`.

`backend/routes/users.js`: GET `/v1/users`, GET `/v1/users/me`, POST `/v1/users/create` (admin or manager, Supabase admin API), PATCH `/v1/users/:userId`.

`backend/routes/knowledgeBase.js`: GET/POST `/v1/kb`, PATCH `/v1/kb/:id`, GET/POST `/v1/kb/products`, PATCH/DELETE `/v1/kb/products/:id`.

`backend/routes/activityLogs.js`: GET/POST `/v1/activity`.

`backend/routes/notifications.js`: POST `/v1/notifications/send`.

## Webhooks and OAuth

| Method | Path | Auth | Behavior | File |
|---|---|---|---|---|
| POST | `/v1/webhook/:tenantId/:integrationKey` | Public. `Authorization: Bearer`, `x-webhook-secret`, or `x-hub-signature-256`; a missing secret rejects | Normalize, dedupe by phone then email, ingest | `integrations.js` |
| GET | `/v1/webhook/:tenantId/:integrationKey` | Public. Verify token must equal the webhook secret | Challenge | same |
| GET | `/v1/integrations/platform`, `/supported` | JWT | Readiness booleans and catalog | same |
| GET, POST, DELETE | `/v1/integrations/:tenantId...` | JWT, session tenant | CRUD, regenerate secret, logs. `/test` is a dry run: maps the payload, reports duplicates, logs `test`, never creates a lead | same |
| POST | `/v1/integrations/:tenantId/google-ads/key` | JWT | Encrypted Google Ads lead-form key | same |
| POST | `/v1/google-ads/lead/:tenantId` | Public, timing-safe `google_key` | Google Ads lead-form webhook; `is_test` is logged, not stored | `googleAdsWebhook.js` |
| GET | `/v1/meta/auth`, `/v1/meta/callback` | JWT / public with signed state | OAuth | `metaIntegration.js` |
| GET, POST | `/v1/meta/webhook` | Public. Verify token / `X-Hub-Signature-256` | Leadgen | same |
| GET, POST, DELETE | `/v1/meta/status`, `/pages`, `/forms`, `/disconnect` | JWT | Page and form selection | same |
| GET | `/v1/google-calendar/auth` | JWT, admin/manager | OAuth start with signed state | `googleCalendar.js` |
| GET | `/v1/google-calendar/callback` | Public, signed state | Stores sealed tokens and the account email, redirects to the CRM | same |
| GET | `/v1/google-calendar/status`, `/calendars` | JWT | Health: account, calendar, `needs_reconnect`, synced and failing counts | same |
| POST | `/v1/google-calendar/calendar` | JWT, admin/manager | Choose the business calendar | same |
| DELETE | `/v1/google-calendar/disconnect` | JWT, admin/manager | Revoke at Google, delete tokens | same |
| GET, POST | `/v1/email/inbound` | Public. No Resend signature | Attaches reply to the latest lead with that email, any tenant. Response includes lead name | `email.js` |
| POST | `/v1/demo/request` | Public. In-memory 5/hour/IP | Creates a demo lead and dials | `demo.js` |
| POST | `/v1/demo/whatsapp-interaction` | Public | Demo flag update | `demo.js` |

## CRM route handlers

These live in `crm/app/api/` and are a second surface. Middleware does not protect `/api`.

| Path | Behavior | File |
|---|---|---|
| POST `/api/onboarding/complete` | Proxy to `POST /v1/workspace/onboard` | `onboarding/complete/route.ts` |
| GET `/api/setup-status` | Proxy to `GET /v1/workspace/setup` | `setup-status/route.ts` |
| POST `/api/import` | CSV parse, then `POST /v1/lead/ingest` per row | `import/route.ts` |
| GET `/api/me` | Proxy to `GET /v1/workspace/me` | `me/route.ts` |
| GET `/api/stats` | Stats helper | `stats/route.ts` |
| GET `/api/activity` | Activity proxy | `activity/route.ts` |
| GET `/api/crm-data` | CRM bundle | `crm-data/route.ts` |
| `/api/leads/[leadId]` and notes | Proxies to Express with the user token | lead route files |
| POST `/api/auth/logout` | Supabase sign-out | `auth/logout/route.ts` |
| GET `/api/auth/callback` | `exchangeCodeForSession` | `auth/callback/route.ts` |

