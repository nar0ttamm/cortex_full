# Part L — Quality, tests, and technical debt

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`.

## Tests that exist

Command run: `node --test` on every `backend/tests/*.test.js`. **84 passed, 0 failed, 0 skipped.** Duration about 277 ms. They do not connect to Supabase, Telnyx, OpenAI, or the CRM.

| File | What it actually covers |
|---|---|
| `campaignRules.test.js` | Phone E.164, Mon–Sat 9–8 window, campaign outcome after 3 attempts, consent, platform caps, expired trial cannot call (pure function). |
| `queuePolicy.test.js` | Re-enqueue rules, 502 is transient, 409 is not, backoff 15/60/180. |
| `callMetrics.test.js` | `failed` is system_failed and not attempted. Connected needs duration and excludes no-answer outcomes. |
| `accessConsent.test.js` | Opt-out, suppression, executive cannot see another assignee, status board duplicates. |
| `conversion.test.js` | Score, project resolver, callbacks, funnel math on a supplied array. |
| `billing.test.js` | Razorpay HMAC, which plans can check out. |
| `appointmentsCalendar.test.js` | Conflict, past time, duplicate within 30 minutes, revoked Google token. |
| `calendarSync.test.js` | Google push cancel/reschedule, channel token, all-day IST. |
| `whatsappCloud.test.js` | Meta signature, idempotency, template skip, number claimed by another tenant. |
| `msg91.test.js` | Email payload and webhook header. |
| `mailboxSend.test.js` | Invite link must be https, escaping. |
| `googleAdsLead.test.js` | Official column ids. |
| `productFoundation.test.js` | CSV parser, dashboard date range, timeline order. |

## What they miss

- No HTTP test of `runQueueWorker` against a database.
- No test that `CALL_QUEUE_ENABLED` blocks the worker (the branch is trivial but the production schedule is untested).
- No test that manual Call now ignores the calling window.
- No test of `build_system_prompt` (Python). No Pipecat test. No `pytest` in the repo.
- No CRM component test. No Playwright. `DOCS/README.md` says `next lint` is already broken.
- No test that tenant A cannot read tenant B through the API.
- No test that `book_appointment` does not write `appointments` until the result POST.
- No test that conversion ignores the dashboard date range (the behavior is untested because the route is untested).
- `callScheduler.js` is unused and untested.
- Migration SQL is not applied in CI.

## Top 15 debts by launch risk

| # | Debt | Why it can hurt a launch | Evidence |
|---|---|---|---|
| 1 | Voice is deployed by hand and is not the same pipeline as `main`. | Customers get the old prompt, old tools, or a dead VM while the CRM shows new screens. | `deploy.sh`. No CI. |
| 2 | Queue cron is daily on Vercel. The “every minute” poller is a comment. | Campaigns look launched and do not dial, or they dial in a burst at 00:00 UTC if someone turns the flag on. | `vercel.json`, `jobs/index.js`. |
| 3 | The prompt tells the agent to deny it is an AI, and to claim it is a human sales rep. | First call with a customer who asks “are you a robot?” is a scripted lie. Regulatory exposure is outside this repo but the behavior is not. | `bot.py` lines 201–203 and 232–234. |
| 4 | No DND check, unknown consent is dialable, US number is the code default CLI. | India outbound to a real list can be unlawful or simply not connect. | `consent.js`, `server.py` fallback. |
| 5 | Dashboard numbers are three populations on one page. | A pilot will not trust the product in the first meeting. 3 vs 16 vs 18 is explained in Part B. | `dashboard.js`, `leads.js` conversion. |
| 6 | `book_appointment` tells the model the visit is saved before any insert. | The lead is told a time is booked. The row can fail later. Google may be disconnected. | `bot.py` `handle_book_appointment`. |
| 7 | AMD is off and there is no voicemail branch. | The agent pitches a voicemail for up to 5 minutes, which spends TTS and LLM and sounds broken. | `server.py` `_make_telnyx_call`. |
| 8 | RLS has no policies. Isolation is query discipline. Conversion skips role filters. | An executive sees company-wide funnel numbers. A missed `tenant_id` is a cross-tenant leak. | migrations, `leads.js`. |
| 9 | No spend cap at Telnyx/Deepgram/OpenAI/ElevenLabs. Historical failed-call pile may still be in `call_queue`’s table. | Turning the queue on without a vendor cap can bill overnight. Failed rows are not auto-dialed, but `retry_scheduled` rows are. | `entitlements.js`, November schema doc, `internal.js`. |
| 10 | `CALLING_MODE=simulated` does not simulate. | An operator who sets simulated and a voice URL still places real calls via Call now or the worker. | `config/index.js`, `startOutboundCall.js`. |
| 11 | Setup “Business details” reads `tenants.industry`. The settings page writes `settings.business_type`. | Legacy tenants cannot clear a required checklist item. New tenants are fine if signup wrote `industry`. | `workspace.js`, `admin.js` PATCH, `tenant/page.tsx`. |
| 12 | Transcripts and lead PII have no delete-my-data path. Purge only blanks transcript text, and only if the daily job runs. | A deletion request cannot be completed from the product. | `internal.js`, route list. |
| 13 | Two retry systems (campaign policy vs `queuePolicy.js` vs delays in `newCalls.js`). | A lead is called again sooner or later than the screen says. | Those three files. |
| 14 | `company_instructions` loaded then omitted. Female grammar hardcoded. Two LANGUAGE blocks. | The agent ignores the knowledge the tenant thought they saved, and a male voice still says “rahi hoon”. | `bot.py`, `callContextBuilder.js`. |
| 15 | No CI, lint already broken, CRM untested. | The next `main` push ships UI regressions. `next lint` failure is documented in `DOCS/README.md`. | `DOCS/README.md`, no `.github`. |

## Performance

From `DOCS/operations/PERFORMANCE.md` and the November catalog, not from a new EXPLAIN:

- `call_queue` and `calls` were described as ~118k failed rows. Aggregates on the dashboard join `calls` to `leads` with a date filter. A tenant with a small date window is fine. A platform-wide scan is not what the dashboard does. The historical rows still make backups and vacuum heavier. **UNKNOWN** if they were deleted.
- Indexes added in `20261115_appointments_calendar_performance.sql` and the queue partial unique index. Missing-index proof would need `EXPLAIN` on production. **UNKNOWN**.
- Dashboard `GET /api/stats` fans out to the API dashboard, conversion (full lead list for the tenant), activity, and an active-call summary, each with an 8 second abort (`crm/app/api/stats/route.ts`). Conversion loads every lead into Node (`LEAD_SELECT` with no `LIMIT`). A tenant with tens of thousands of leads will make the dashboard slow or time out. Trial cap is 100 leads, so a trial is fine. Growth is 10,000. **VERIFIED** the unbounded query. **INFERRED** the timeout risk.
- Knowledge search is Postgres FTS, not a vector scan, unless embeddings were generated. The `simple` dictionary on large Hindi docs is a quality issue more than a CPU issue at current caps (400 chunks per file, 10–200 documents).
- Voice is one process, default 4 concurrent calls. That is a capacity ceiling, not a slow query.
- CRM lists poll leads every 8 seconds and calls every 5 seconds while live. Fine at one tenant. Noisy at many open tabs. **INFERRED** from the page audit intervals.

Oversized files: `pipecat-server/bot.py` is over 1000 lines and holds the prompt, tools, STT, and the call loop. `backend/routes/leads.js` and `newCalls.js` are long route files. `crm/app/integrations/page.tsx` is a large UI file. Not measured with `wc` in this pass. **INFERRED** from the line numbers read (bot.py past line 1000).

Dead or misleading:

- `jobs/callScheduler.js` not started by `startJobs`.
- `CALLING_MODE`.
- Exotel comment in `server.js`.
- `/?dashboard=insights` query ignored.
- `ClientProfilePanel` not mounted.
- `log-analytics` tool not called.
- `company_instructions` not spoken.
- `GET /v1/calls/tools/product/:id` not in the model schema.
- Schema doc says one migration file.
