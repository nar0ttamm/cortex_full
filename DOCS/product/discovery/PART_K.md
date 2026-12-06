# Part K — Reliability, observability, operations

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`.

## What exists

| Signal | Where | What it tells you |
|---|---|---|
| API health | `GET /health` | Database `SELECT 1`, git SHA `VERCEL_GIT_COMMIT_SHA`, `automatic_calling` enabled only if `CALL_QUEUE_ENABLED` is exactly `true`, `demo_calls` the same. 500 if the DB ping fails. |
| Voice health | `GET /health` on the VM | Booleans for Telnyx, ElevenLabs, Deepgram, OpenAI, voice secret. Includes the phone number. Does not place a test call. |
| Call failed before the carrier | `calls.status=failed` and `error_message`. Dashboard tile. | A human must open AI calls. No alert. |
| Call failed after accept | `calls.outcome` `technical_failure` / `dial_failed`. | Same. No alert. |
| Queue stalled | No metric. A stalled queue looks like Queued > 0 and Calls attempted = 0. | Nobody is paged. The daily cron can look “healthy” while not dialing for 23 hours. |
| Logs | `console.log` / `console.error` / Pipecat `loguru`. | Vercel log drain and GCP serial/PM2 logs are **UNKNOWN** (not configured in repo). |
| Error tracker | None in `server.js`. No Sentry import found in the files read. | **UNKNOWN** if one is injected in the Vercel project UI. |
| Product analytics | First-party SQL only, in the files read. | **UNKNOWN** a script tag in `crm/app/layout.tsx` (not opened). |
| Audit table | `backend/services/audit.js` writes some platform actions (emergency stop, comp, transcript expiry). | Not a full admin audit. |
| Usage | `usage_ledger`, `tenant_usage` counters via `trackUsage`. | Caps, not spend. |

Nothing in the repo sends an email or Slack message when the queue errors, the voice health fails, or system failures spike.

## Health, retries, timeouts, idempotency, crash, deploy

| Mechanism | Behavior |
|---|---|
| Dial HTTP timeout | 25 seconds (`startOutboundCall.js`). Abort → status `failed`, client 504. |
| Tool HTTP timeout | 3.5 seconds. The call continues with a fallback sentence. |
| Streaming start timeout | 8 seconds (`server.py`). |
| Transfer wait | 8 seconds. |
| Queue lease | 5 minutes, then retry in 15 minutes. |
| Campaign system-failure retries | Do not consume the 3 customer attempts until 3 system failures. |
| Non-campaign retries | 15 / 60 / 180 minutes, cap `MAX_ATTEMPTS_PER_DAY` default 2. 502 is retriable. 401 is not. |
| Idempotency | Campaign enqueue key. One open `call_queue` row per lead. Billing webhook event id. WhatsApp event key. Usage ledger key. Call result skips a duplicate `call_id` in the lead communications log. |
| After API deploy | Vercel replaces the function. In-memory rate limits and the platform-settings 15-second cache reset. The DB is unchanged. In-flight dials are on the VM, not in the function. |
| After voice deploy | `deploy.sh` PM2 restart. Active WebSockets drop. Those calls will not get a clean `end_call`. They can sit at `dialing` until something else writes a result. No sweeper for that was found. **INFERRED** from the absence of a `dialing` timeout in `internal.js` (the only stale sweep is `processing` on `call_queue`). |
| Crash mid-dial | See Part D. `initiating` rows are not recovered. |
| DB down | `/health` 500. Requests 500. Queue worker throws. |

## Backups, cost controls, runaway risk

Backups and point-in-time recovery: **UNKNOWN**. Not in the repo. Supabase project settings.

Spend controls in code:

| Control | Limits |
|---|---|
| `CALL_QUEUE_ENABLED` | Off unless exactly `true`. Strongest switch. Does not block manual Call now. |
| Plan monthly calls and minutes | Trial 50 calls / 60 minutes. Enforced in `assertCanCall`. |
| Concurrent | Plan, plus API default 3, plus VM default 4. The smallest of “plan” and “whatever the worker checks” applies to the worker. The VM can still accept a manual dial the worker did not count if the API check passed. |
| Campaign budgets | `budget_calls`, `budget_minutes`, `daily_call_limit` if the user set them. Defaults on create were attempts and concurrency, not a money budget. **INFERRED** from `createCampaign` defaults in the audit: max_attempts 3, retry 240, concurrent 1. Daily and money budgets are optional columns. |
| Contact lock | 20 minutes per number per tenant. |
| Max call length | 300 seconds default. Caps one conversation, not the number of dials. |
| Demo | Off unless `DEMO_CALLS_ENABLED` and a default tenant. 5 requests/hour/IP on the route. |
| Provider hard caps | **None** for Telnyx, Deepgram, OpenAI, ElevenLabs. A loop that passes `assertCanCall` will spend until the plan counter or the card limit at the vendor. Vendor dashboards are **UNKNOWN**. |

Runaway cases:

- Turning `CALL_QUEUE_ENABLED` on while a VM poller hits the worker every minute, with thousands of `retry_scheduled` or `queued` rows. The November catalog had **2** `retry_scheduled` and ~118k `failed`. Failed rows are not selected (`status IN ('queued','retry_scheduled')`). The 2 would dial. A bug that flips failed rows back to queued would redial the historical pile. No such bug was seen. **The pile is still in the table** if that snapshot is still true. **UNKNOWN** today.
- Campaign technical retries do not consume customer attempts for the first failures. A voice service that returns 502 will retry. The non-campaign cap is 2/day. The campaign path skips `canAttemptLead` and uses `system_failures >= 3` then stops that lead. It does not stop the campaign from trying other leads.
- Manual Call now is 20/minute/tenant and ignores the queue flag and the clock.
- `book_appointment` does not dial. Transfer places a second Telnyx leg (the assignee’s phone). That second leg is extra telephony cost and is not a `calls` row. **INFERRED** from the transfer API call.
- Embeddings: if `KB_EMBEDDINGS_PROVIDER=openai`, every upload calls OpenAI. Default off unless the env is set. **UNKNOWN** production value.
- Local `server.js` starts a every-minute worker. If a developer runs it with production `DATABASE_URL` and `CALL_QUEUE_ENABLED=true`, it dials production leads. The file loads `.vercel/.env.production.local` outside production. **VERIFIED** the dotenv path and the cron.

## CI/CD

| Event | What runs |
|---|---|
| Push to `main` | Vercel auto-deploy of API, CRM, and landing, according to `DOCS/README.md` and `DOCS/operations/DEPLOYMENT.md`. **INFERRED** as the project’s stated process. The Vercel project settings were not opened. **UNKNOWN** whether a ignored-build or a frozen branch overrides it. |
| Tests on push | No `.github` workflows. Nothing in `backend/vercel.json` runs `node --test`. A failing test does not block deploy. |
| Lint | `DOCS/README.md` says `next lint` fails on a pre-existing ESLint options error. Not run in this pass. |
| Typecheck | Not run. Docs say `npx tsc --noEmit` is the CRM check. |
| Migrations | Manual. Add a SQL file and apply it to Supabase. The repo does not apply SQL on deploy. Whether the eight files are applied on production is **UNKNOWN**. |
| Voice | Manual `bash deploy.sh` from a machine that has the SSH key. Not tied to `main`. |
| Feature flags | No flag service. Env vars only. Changing `CALL_QUEUE_ENABLED` is a Vercel env edit and a redeploy or restart, not a git commit. |
| Rollback | `DOCS/operations/ROLLBACK.md` describes redeploying an older API commit. Not executed here. |

This pass ran backend unit tests locally: **84 passed, 0 failed**. That does not prove production deploy health.
