# Part J — Security, privacy, compliance

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`.

## Authentication and sessions

- CRM: Supabase cookie session, `crm/middleware.ts`. Protected prefixes include the app pages and `/platform`. `/api` and `/auth` skip the middleware redirect. API routes under `crm/app/api` must call `requireAuth` themselves. `crm/app/api/stats/route.ts` does.
- If `NEXT_PUBLIC_SUPABASE_URL` or the anon key is missing, middleware allows every page, including the dashboard shell. The API then 401s.
- API: `Authorization: Bearer` checked at Supabase `/auth/v1/user` (`backend/middleware/auth.js`). User JSON is cached in process memory (`rememberUser`). On Vercel each instance has its own cache. A revoked session can work until the cache entry expires. The TTL was not copied in this pass. **UNKNOWN** the exact TTL without the top of `auth.js`.
- Membership: `user_profiles` for that auth user. Inactive → 403.
- Tenant id in body, query, or path must match the session.
- Role checks are per route (`requireRole`, inline `req.role`), not a global policy. Many reads are any member.

## Routes that are public or weakly protected

`isPublicPath` skips `requireUser` (`auth.js`):

| Prefix | Extra gate |
|---|---|
| `/health` | None. Returns `automatic_calling` and `demo_calls` and the git SHA. No secrets. |
| `/v1/webhook/` | Handler HMAC (`webhookHandler.js`). |
| `/v1/demo/` | Rate limit 5/hour/IP. Dial only if `DEMO_CALLS_ENABLED=true` and `DEFAULT_TENANT_ID` is set. |
| `/v1/calls/result` | `requireVoiceSecret` on the route. |
| `/v1/calls/tools` | `requireVoiceSecret` on each tool route that was grepped. A tool route mounted without it would be open. The grep showed `requireVoiceSecret` on the tool POSTs. **VERIFIED** for those lines. |
| `/v1/internal/` | `requireCronSecret` (bearer `CRON_SECRET`, or `x-voice-secret` if that equals `VOICE_SECRET`). |
| `/v1/email/inbound` | **UNKNOWN** beyond the public prefix. Signature not confirmed in this pass. |
| `/v1/meta/webhook`, `/v1/meta/callback` | Meta verify token and signature (tests exist). Callback is an OAuth redirect. |
| `/v1/google-calendar/callback`, mailbox callbacks | OAuth state (`oauthState.js`). |
| `/v1/google-ads/lead/` | **UNKNOWN** how strong the auth is. Public prefix. |
| `/v1/msg91/webhook` | Header secret when configured (test). |
| `/v1/billing/plans` | Intentionally public. Prices and names only. |
| `/v1/whatsapp/webhook` | Meta signature. |
| `/v1/google-calendar/webhook` | Channel token (test). |
| `/v1/billing/razorpay/webhook` | HMAC of raw body. |

`requireVoiceSecret`: in production, missing `VOICE_SECRET` is 503. Comparison is `secret !== config.voiceSecret`, not `timingSafeEqual`. `requireAdminToken` is the same style. `isPlatformAdmin` uses `timingSafeEqual` for the admin token. **VERIFIED** `safeEqual` is used in `access.js` and `!==` is used in `requireVoiceSecret`.

Dev: if the secret is unset, voice and cron routes call `next()` and are open. `server.js` loads `.vercel/.env.production.local` when `NODE_ENV !== 'production'`. A laptop can accidentally use production keys. **VERIFIED** the dotenv path.

CORS: allows the CRM URL, `cortexflow.in`, `www.cortexflow.in`, and **any** `*.vercel.app`. No origin (curl, server-to-server) is allowed. **VERIFIED** `server.js`.

## Row-level security

No `CREATE POLICY` in `backend/migrations`. RLS is enabled, and grants are revoked from `anon` and `authenticated`, on:

`communication_suppressions`, `usage_ledger`, `billing_payments`, `billing_webhook_events`, `whatsapp_accounts`, `whatsapp_webhook_events`, `email_mailboxes`, `platform_settings`, `agent_profiles`, `campaigns`, `campaign_leads`, `contact_locks`, `kb_documents`, `kb_chunks`, `user_presence`, `call_transfers`, `lead_tasks`.

`20261110` also `REVOKE ALL ON ALL TABLES IN SCHEMA public` at the time that migration runs. Tables created later repeat their own revoke.

The November catalog said 24 older tables had RLS on and zero policies, and that `anon` still had grants then. The revoke migration is supposed to have removed those grants. Whether it was applied on the live project is **UNKNOWN**.

Tables with **no** `ENABLE ROW LEVEL SECURITY` statement in the repo (they may still have been enabled by the historical migration `enable_rls_all_public_tables`, which is not in git):

`tenants`, `user_profiles`, `teams`, `team_members`, `projects`, `leads`, `lead_context`, `calls`, `call_queue`, `call_transcripts`, `call_events`, `call_analytics`, `appointments`, `communications`, `credentials`, `integrations`, `integration_logs`, `knowledge_bases`, `kb_products`, `activity_logs`, `google_calendar_tokens`, `notifications` if it exists.

`call_events` had no `tenant_id` in the November catalog. A bug that selects it without joining `calls` cannot be scoped by RLS if there is no policy anyway.

The API role bypasses RLS. A missing `WHERE tenant_id` is a data leak regardless of these flags.

Known query gaps (Part A): conversion analytics has no role filter; `POST /v1/lead/metadata` as read; note delete `COALESCE` tenant.

## Secrets, webhooks, rate limits, uploads

| Control | State |
|---|---|
| Secrets in git | Not printed here. Config reads env names only. `server.py` contains a **default** caller-ID string and a **default** Call Control App id. Those are in source. |
| Voice health | Returns the configured phone number with no auth (`server.py` `/health`). |
| Webhooks | Razorpay raw-body HMAC. Meta signature tests. Telnyx Ed25519, 300 second replay window, enforce on unless `TELNYX_WEBHOOK_ENFORCE=false`. Generic lead webhook HMAC. MSG91 header. Google channel token. |
| Rate limit | In-memory (`server.js`): demo 5/hour/IP, `/v1/calls/start` 20/minute/tenant, `/v1/campaigns` 60/minute/tenant, KB upload 20/minute/tenant. Not shared across Vercel instances. Most routes have no limit. |
| JSON body | 1 MB (`server.js`). |
| Upload | KB raw 4 MB, MIME allow list, filename sanitised (audit). No antivirus. PDF parsed for text only. |
| Encryption | `ENCRYPTION_KEY` 64 hex for credentials. Algorithm AES-256-CBC (`encryption.js` header comment was cited; the mode was not re-opened). **INFERRED** CBC from the earlier audit line. |

## Logging, recordings, deletion

- API logs `err.message`, not a structured redaction policy. Lead names appear in Pipecat logs (`bot.py` `logger.info` includes `lead_name`).
- Call audio is not stored by this stack. Transcripts are. They include whatever the lead said (phone numbers, budget, address).
- Transcript text is blanked 90 days after `expires_at` unless `legal_hold` (`internal.js` `purgeExpiredTranscripts`). The `calls` row, phone, and lead remain.
- The purge runs on the daily reminders cron, not continuously.
- No data-subject delete route was found for a lead or a tenant. **UNKNOWN** a Supabase dashboard process outside the repo.
- Legal hold: `POST /v1/calls/:callId/legal-hold`.

## Regulatory items the code does and does not handle

This is a description of the code, not legal advice.

| Topic | In code? |
|---|---|
| Consent capture before dial | Optional. Default is dial on unknown consent (`consent.js`). |
| National DND / TRAI scrub | No. |
| Call-time window | Yes for the campaign worker: Mon–Sat 09:00–19:55 IST by default. Not applied inside `startOutboundCall` (manual Call now). |
| Sunday | Excluded from the default day list. |
| AI disclosure on the call | The prompt forbids it (Part E). A WhatsApp string in `notificationService.js` says “Our AI assistant will call you”. The two contradict. |
| Recording disclosure | Explicitly omitted. Audio is not recorded. Transcripts are kept 90 days. |
| Opt-out | Tool + suppression table + campaign seed. Depends on the model calling the tool. |
| Promotional vs service CLI | Not modeled. One `TELNYX_PHONE_NUMBER`. Default in source is a US `+1` number. |
| DLT / template registration for voice | Not in code. WhatsApp templates are mapped, not registered here. |
| Retention | Transcripts 90 days. Leads have no TTL. |
| Purpose limitation / export of one person’s data | No export-my-data route found. Dashboard CSV is aggregate. |
| Cross-border | API region in code is Vercel `icn1` (Seoul). Voice VM default domain is a GCP host the docs place in India. STT, TTS, and LLM are US vendors. **INFERRED** from region strings and provider hostnames. Where production actually runs is **UNKNOWN**. |
