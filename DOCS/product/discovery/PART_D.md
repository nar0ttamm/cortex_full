# Part D — Campaigns, queue, and calling rules

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`.

## How a campaign is created, targeted, and launched

`backend/services/campaignService.js`, rules in `backend/services/campaignPolicy.js`, routes in `backend/routes/campaigns.js`.

1. `POST /v1/campaigns` (`requireRole`: admin or manager). Checks feature `campaigns` and room `active_campaigns`. Inserts a draft. Defaults: `max_attempts` 3, `retry_interval_minutes` 240, `max_concurrent_calls` 1 (clamped 1–10 in the service; the SQL check allows a higher ceiling, cited as 1–50).
2. Objectives: `qualify`, `book_meeting`, `site_visit`, `reactivate`, `follow_up`, `announce_offer`, `custom`.
3. Audience filter (`cleanFilter` / `audienceSql`): project id and lead statuses are the fields the detail page edits. Other filter keys exist in `cleanFilter` (the service was not line-read in full). **INFERRED** that status and project are the ones the UI sets.
4. `POST .../audience-preview` counts matches. It does not dial.
5. `POST .../launch` locks the row, sets `running`, or `scheduled` if a future `starts_at` / schedule flag is set, freezes the audience, and `seedAudience`.
6. Seed inserts `campaign_leads`: `invalid_number` if the phone fails `isValidPhone`, `opted_out` if suppressed, otherwise `pending`. `ON CONFLICT (campaign_id, lead_id) DO NOTHING`.
7. Launch refuses a campaign with no `project_id` unless `context.offer_only` is set (`campaignService.js` around the project check). **VERIFIED** by the grep of that condition.
8. Edit is allowed in `draft`, `paused`, `scheduled`. Refresh audience is allowed while `running`, `paused`, or `scheduled`.

## What the queue worker does

Two different schedules exist.

| Runner | Schedule | Evidence |
|---|---|---|
| Local `node server.js` | Every minute `* * * * *` | `backend/jobs/index.js` |
| Vercel production cron | `0 0 * * *` once a day UTC | `backend/vercel.json` path `/v1/internal/queue-worker` |
| Comment in `jobs/index.js` | “GCP Pipecat VM polls every minute” | Comment only. No poller script in the repo. **UNKNOWN** if the VM does this. |

`runQueueWorker` (`backend/routes/internal.js`):

1. If `CALL_QUEUE_ENABLED !== 'true'`, return immediately. No dial, no campaign tick.
2. `tickCampaigns()` (`campaignService.js`): skip if platform `emergency_stop.active`. Promote due `scheduled` campaigns to `running`. For each running campaign, skip suspended tenants and `settings.calling_paused`. Require active entitlements. Enforce `budget_calls`, `budget_minutes`, `daily_call_limit`. Pick campaign leads in open statuses, ordered by `next_attempt_at` nulls first. `canDialLead` checks window, consent, lock, attempts, budget. Outside the window, set `next_attempt_at` to `nextWindowStart`. Enqueue `call_queue` priority 4 with idempotency key `camp:{lead}:{attempt}`. Insert `contact_locks` for 20 minutes.
3. If `VOICE_SERVICE_URL` is missing, stop after the tick.
4. `recoverStaleProcessing`: `processing` rows whose 5-minute lease expired go back to `retry_scheduled` in 15 minutes, or `max_attempts_reached` if `attempt_count >= MAX_ATTEMPTS_PER_DAY` (default 2). The comment above the function says `SELECT FOR UPDATE SKIP LOCKED`. The code is `UPDATE ... WHERE status IN ('queued','retry_scheduled')`. **VERIFIED.**
5. Stop if active calls `>= MAX_CONCURRENT_CALLS` (env, default **3** in `callQueueService.js`). The voice process has its own default **4** (`server.py` audit). They are not the same knob.
6. Load queued and retry_scheduled jobs due now. For non-campaign jobs, `canAttemptLead` enforces 2 attempts that day. **Campaign jobs skip that daily gate** (`eligible = job.campaign_id ? true : ...`).
7. Claim by setting `processing` and `attempt_count + 1`.
8. `startOutboundCall`. Success → queue status `calling`. Plan errors 402 / 423 / 429 on a campaign job: decrement the attempt, `retry_scheduled` in 30 minutes, release the phone lock. Other errors: `queuePolicy.classifyDialError`. Transient → retry at 15, then 60, then 180 minutes. Permanent or over the cap → `failed` or `max_attempts_reached`.

**Double-dial controls:** one open queue row per lead (partial unique index), idempotency key, contact lock, “In Progress” metadata guard that returns 409, result handler dedupe on `call_id` in the communications log (`newCalls.js`).

**Crash mid-run:** if the process dies after commit of `processing` and before `startOutboundCall` finishes, the lease expires and the row is retried. `attempt_count` was already incremented, so a crash consumes an attempt on the queue row. The `calls` row may sit at `initiating` if the insert happened and the process died before `markCallFailed`. Nothing in the worker sweeps `initiating` rows. **VERIFIED** insert-then-dial order in `startOutboundCall.js`. **INFERRED** that a crash between them leaves `initiating`.

`runCallScheduler` in `backend/jobs/callScheduler.js` is not started by `jobs/index.js`. It is dead for the local cron. **INFERRED** (only `startJobs` is called from `server.js`, and it does not require `callScheduler`).

## Calling window

Defaults in `backend/services/platformSettings.js` `DEFAULTS.calling_window`:

| Field | Default |
|---|---|
| `start` | `09:00` |
| `end` | `20:00` |
| `days` | `[1,2,3,4,5,6]` Monday–Saturday. Sunday is `0` and is excluded (`callingWindow.js` `DOW`). |
| `default_timezone` | `Asia/Kolkata` |
| `last_dial_buffer_minutes` | `5` (last dial at 19:55 if end is 20:00) |

`inWindow` requires every zone for that phone to be inside the window. India `+91` is only `Asia/Kolkata`. A 10-digit number becomes `+91`. `+91` must match `+91[6-9]` and 10 digits (`isValidPhone`). An explicit `metadata.timezone` overrides the country guess.

Operators change this at `PUT /v1/platform/settings/calling_window` (`/platform` page). Tenants do not get their own window in this code.

The window is enforced in `canDialLead` during `tickCampaigns`. A manual `POST /v1/calls/start` path was not shown to call `inWindow` inside `startOutboundCall`. **INFERRED** from reading `startOutboundCall.js` (no `inWindow` call). Manual “Call now” can dial outside 9–8 and on Sunday if the other gates pass.

## Attempt limits

| Rule | Value | Where |
|---|---|---|
| Campaign attempts per lead | Default 3, platform cap 3, DB check 1–3 | `clampAttempts`, `platformSettings.js` `max_attempts: 3` |
| Campaign retry gap | Default 240 minutes, clamp 60–2880 | `clampRetryMinutes` |
| Campaign callbacks | `max_callbacks` default 2 | `platformSettings.js` |
| No-answer / busy | Consume an attempt, then `retry_scheduled`, then terminal `no_answer` at the cap | `classifyCampaignOutcome` |
| System / technical failure on a campaign lead | `consumeAttempt: false`, status `retry_scheduled`, until `system_failures >= 3`, then terminal `technical_failure` | `classifyCampaignOutcome` and `campaignService.js` (the `>= 3` branch was reported from that file; the policy function itself does not count to 3) |
| Technical retry delay before window snap | 15 minutes when the attempt is not consumed | `campaignService.js` (calling audit) |
| Non-campaign queue attempts per day | `MAX_ATTEMPTS_PER_DAY` default **2** | `callQueueService.js` |
| Non-campaign retry delays | 15, 60, 180 minutes | `queuePolicy.js` `retryDelayMinutes` |
| Legacy result-handler delays | no_answer 120, user_busy 60, voicemail 180 minutes | `newCalls.js` (audit). Can disagree with `queuePolicy.js`. |
| Contact lock | 20 minutes | `campaignService.js` enqueue |
| Processing lease | 5 minutes | `internal.js` |
| Global concurrent (API worker) | `MAX_CONCURRENT_CALLS` default 3 | `callQueueService.js` |
| Concurrent (voice process) | `MAX_CONCURRENT_CALLS` default 4 | `server.py` |
| Plan concurrent | trial 1, starter 2, growth 5, enterprise 10 | `entitlements.js` `DEFAULT_PLAN_LIMITS` |
| Monthly AI calls | trial 50, starter 1000, growth 5000, enterprise unlimited | same. Counts `calls` this UTC month with status not `failed`. |
| Monthly minutes | trial 60, starter 1500, growth 7500 | 30-second half-minutes, duration ≥ 10s |

## Switches that stop real dialing

| Switch | Default if unset | Effect |
|---|---|---|
| `CALL_QUEUE_ENABLED` | not `true` (template `false`) | Worker returns before any dial. Manual `POST /v1/calls/start` is **not** blocked by this flag. |
| `DEMO_CALLS_ENABLED` | not `true` | Only `backend/routes/demo.js`. |
| `VOICE_SERVICE_URL` | null | Worker skips dials. `startOutboundCall` returns 503. |
| `VOICE_SECRET` | null | Production or `VERCEL=1`: `startOutboundCall` 503. Dev: voice routes open. |
| `CALLING_MODE` | `simulated` | **Does not stop dialing.** Stored as metadata on some ingests. |
| `CRON_SECRET` | null | Production cron routes 503. Dev: open. |
| Platform `emergency_stop.active` | `false` | `tickCampaigns` skips. Platform route also pauses campaigns and cancels queue (`backend/routes/platform.js`). |
| Tenant `settings.calling_paused` | absent | Tick skips. `assertCanCall` throws 423. |
| Tenant `status = suspended` | — | Entitlement inactive. |
| `subscription_status` trial ended or period ended | trial is 3 days (`TRIAL_DAYS` in `billing.js`, `onboarding.js`) | `assertCanCall` blocks. |
| `settings.comp_until` in the future | — | Treated as active even if the trial ended. |
| Consent / suppression | unknown consent **allowed** | Blocked only for `opted_out` / `denied` / suppression, or if `REQUIRE_CALL_CONSENT=true` or `settings.require_call_consent`. |
| No project resolvable | — | 409 from `startOutboundCall`. |
| `MAX_CONCURRENT_CALLS` reached | 3 | Worker returns “at capacity”. |

## System failures (“never reached the carrier”)

`callMetrics.js`: `system_failed` = `calls.status` normalised to `failed`.

`markCallFailed` sets that status when:

- the voice service HTTP response is not ok (including 401 Unauthorized and HTTP 502)
- the fetch throws or times out at 25 seconds (`AbortError` → 504 to the client, and the row is still marked failed)

The row is inserted as `initiating` **before** the HTTP call. A failure after insert becomes `failed` and sets lead metadata `ai_call_status` to `Failed`. `trackUsage('calls_attempted')` runs only after HTTP success.

These rows are excluded from “Calls attempted” and from the monthly `ai_calls` entitlement count.

**Retry.** Queue policy: HTTP 408, 425, 429, 500, 502, 503, 504 and network errors are retriable. 400, 401, 403, 404, 409, 422 are not (`queuePolicy.js`). A 401 from a bad `VOICE_SECRET` is permanent for that job. A 502 is retried until `MAX_ATTEMPTS_PER_DAY` on the non-campaign path. Campaign technical failures do not consume the 3 customer attempts until three system failures, then `technical_failure` (campaign service). The November schema doc said most historical failures were `HTTP 502`. That snapshot is not a current count.

The CRM copy “Never reached the carrier” matches the **intent** of status `failed` (voice service did not accept). It is not a Telnyx cause code. If the voice service accepts and Telnyx then fails, the status may already be `dialing` and the later outcome `technical_failure`. That would count as attempted, not as this tile. **INFERRED** from the status transitions in `startOutboundCall.js`.

## Consent, DND, opt-out

`backend/services/consent.js`:

- Channels: `call`, `email`, `whatsapp`. No SMS.
- Opt-out values: `denied`, `false`, `opted_out`.
- Missing consent is **allowed** unless `REQUIRE_CALL_CONSENT=true` or `tenants.settings.require_call_consent === true`. Same pattern for email and WhatsApp.
- `communication_suppressions` blocks even if consent says granted.
- Seed marks suppressed numbers `opted_out` on the campaign lead.
- In a call, tool `record_opt_out` posts `/v1/calls/tools/opt-out`, which writes the suppression and `channel_consent.call = opted_out` (`callTools.js`). The prompt also says to call it when the person says not to call again (`bot.py`).
- WhatsApp STOP handling and MSG91 bounces write suppressions (services under `backend/services/comms/`). Not re-read line by line. **INFERRED** from route and test names (`whatsappCloud.test.js`, `msg91.test.js`).

**DND / TRAI national registry:** no code queries one. Search for `DND` / `TRAI` hits documentation only, not `backend/**/*.js`. **VERIFIED** absence in JS.

**Gaps, plainly:**

- Outbound calls proceed with unknown consent.
- No scrub against the India DND registry.
- No check that the caller ID is a registered promotional or service number. The code default caller ID is a `+1` number (`server.py` `TELNYX_PHONE_NUMBER` fallback).
- The prompt forbids saying the caller is an AI (Part E). That is the opposite of an AI disclosure.
- Opt-out depends on the model calling `record_opt_out`. A hang-up without that tool does not by itself write a suppression.
- Manual Call now is not shown to apply the 9:00–20:00 window.
- Sunday is blocked for the campaign worker only, via the platform day list.
