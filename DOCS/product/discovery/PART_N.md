# Part N — Gaps before going live

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`. Severity is about a first paying real-estate team in India, not about code style. Effort is a rough engineering size: S under a couple of days, M under two weeks, L a project.

| Area | Gap | Evidence | Severity | Effort | Suggested fix |
|---|---|---|---|---|---|
| Telephony | Live dials are Telnyx with a single CLI. The code default is a US `+1` number. No DLT, no promotional vs service series, no per-tenant number. | `pipecat-server/server.py` `_make_telnyx_call`, `TELNYX_PHONE_NUMBER` fallback | blocker | L | Put an Indian origination provider behind the same `start-call` contract, or register a compliant Telnyx India number and delete the `+1` fallback. Do not launch on the fallback. |
| Compliance | The model is instructed not to say it is an AI or CortexFlow, and to say it is the company’s sales representative. | `bot.py` `build_system_prompt` lines 201–203, 232–234 | blocker | S | Replace those lines with a short disclosure in the greeting. Add a test that the prompt contains the disclosure and does not contain “Kabhi mat kaho”. Counsel still has to approve the sentence. |
| Compliance | No TRAI DND lookup. Unknown consent is dialable. Opt-out happens only if the model calls a tool. | `consent.js`, `callTools.js` opt-out, no DND code | blocker | L | Default `REQUIRE_CALL_CONSENT` for new tenants. Always write suppression on outcome `not_interested` / `do_not_call`, not only on the tool. DND scrub is a vendor integration, not a prompt change. |
| Compliance | Call window is not enforced on manual Call now. | `startOutboundCall.js` has no `inWindow` | high | S | Call `canDialLead` / `inWindow` in `startOutboundCall` for non-demo dials. |
| Voice deploy | `main` does not update the GCP process. Customers can get a new CRM and an old bot. | `deploy.sh`, `DOCS/README.md` | blocker | M | Deploy voice from the same commit as the API. Record the running SHA in `/health`. Refuse dials if the SHA does not match `VERCEL_GIT_COMMIT_SHA`. |
| Queue | Production cron is once a day. The minute poller is a comment. | `backend/vercel.json` `0 0 * * *`, `jobs/index.js` | blocker | S | Cron every minute, or a real worker with a lease. Delete the comment or implement the poller in git. |
| Cost | No vendor spend cap. Manual dials ignore `CALL_QUEUE_ENABLED`. Transfer opens a second Telnyx leg that is not a `calls` row. | `entitlements.js`, `bot.py` transfer, `server.js` rate limit | high | M | Vendor budgets. Count transfer legs. Keep the queue flag off until the cron is per-minute and a cap exists. |
| Cost | `CALLING_MODE=simulated` does not stop live dials. | `config/index.js`, `startOutboundCall.js` | high | S | Remove the flag or make `startOutboundCall` refuse when it is not `live`. |
| Monitoring | Nothing pages a human when dials fail or the queue does not move. | `server.js` console only | high | M | Alert on `calls.status=failed` rate, queue age, and voice `/health`. |
| Dashboard | “Leads in” (created in range), “Unassigned over a day” (all time), and funnel “Leads” (all time, all roles) are presented as one period. | `dashboard.js`, `leads.js` `/analytics/conversion`, `page.tsx` | high | S | Pass `from`/`to` and visibility into conversion. Date-filter the attention counts or relabel them “all open leads”. |
| Appointments | The model is told the visit is saved before the insert. | `bot.py` `handle_book_appointment` | high | S | Call the appointments API inside the tool. Return the real id or a real error. |
| Voicemail | AMD is off. The bot talks until idle timeout. | `server.py` | high | M | Detect machine and hang up with outcome `voicemail_or_machine`, or keep AMD off and end on a voicemail-shaped transcript. Do not pitch for 300 seconds. |
| Multi-tenant | RLS has no policies. API uses a privileged DB role. Conversion ignores executive visibility. | migrations, `leads.js` | high | M | Add `tenant_id` policies if you ever use the anon key. Fix the conversion query now. Add one cross-tenant HTTP test. |
| Onboarding | Required checklist item `industry` is not writable from the page it links to. | `workspace.js`, `admin.js` PATCH | medium | S | PATCH `tenants.industry`, or check `settings.business_type`. |
| Onboarding | Phone users cannot see New project, and the empty state clicks a missing button. | `AppShell.tsx`, `projects/page.tsx` | medium | S | Show the wizard on small screens. |
| Billing | Trial is 3 days. Checkout does nothing until Razorpay env prices exist. `plan='trial'` may violate an old CHECK. | `onboarding.js`, `billing.js`, November schema doc | high | S | Confirm the CHECK on the live DB. Configure prices before inviting a payer. Show a date the trial ends on the dashboard, not only on billing. |
| Data protection | No delete-person or delete-workspace flow. Transcript blanking is daily and leaves the phone number. | `internal.js`, route list | high | M | A tenant export and a hard delete that removes leads, transcripts, and suppressions. |
| Language | Prompt body is Hindi even when default language is English. Hardcoded 2BHK questions always append. TTS voice does not follow language. | `bot.py` | high | M | One prompt per language. Do not append the property script for other industries. |
| Knowledge | `company_instructions` never reach the model. Document search cannot say “index down” vs “not found”. No OCR. | `callContextBuilder.js`, `bot.py`, `kbIngest.js` | medium | S | Insert the field. Distinct tool errors. |
| Testing | 84 unit tests pass. Nothing runs on push. No voice test. No browser test. Lint is already broken. | this pass; `DOCS/README.md` | high | M | Run `node --test` in CI. One Playwright path: signup stub, lead, campaign draft. A snapshot test of the system prompt. |
| Presence | “Off for transfers” lies after refresh. | `Sidebar.tsx` | medium | S | `GET /v1/presence` on mount. |
| Schema doc | `DATABASE_SCHEMA.md` says one migration and no vector. Eight migrations exist. | `DOCS/architecture/DATABASE_SCHEMA.md` | medium | S | Replace it or mark it historical so the next reader does not trust the November row counts. |
| Security | Voice `/health` returns the caller ID. `requireVoiceSecret` is not timing-safe. CORS allows every `*.vercel.app`. | `server.py`, `auth.js`, `server.js` | medium | S | Auth the health details. Use `timingSafeEqual`. Allowlist preview hosts. |
| Queue comment vs code | Comment says `FOR UPDATE SKIP LOCKED`. Code is a conditional update. | `internal.js` | low | S | Fix the comment so the next crash debug is honest. |
| Messages | No SMS. Messages page cannot reply. WhatsApp copy may say “AI assistant” while the call denies it. | `notificationService.js`, communications page | medium | M | One disclosure policy. Reply later if WhatsApp is a launch promise. |
| Import | Phones are not normalised. xlsx is accepted in the file picker. Errors are alerts. | `data/page.tsx`, `callingWindow.js` | medium | S | Normalise before unique check. Reject xlsx with a clear error or parse it. |
| Platform kill switch | Emergency stop pauses every tenant’s campaigns. That is correct for an operator, and dangerous if the email list is wrong. | `platform.js` | medium | S | Confirm `PLATFORM_ADMIN_EMAILS` is a short list. Require a typed confirm in the UI. |

## 10 things that would embarrass us with a first paying customer

1. The agent says it is their sales rep and is told never to admit it is an AI, then talks in a female Hindi script about 2BHK flats.
2. The dashboard shows Leads in 3, unassigned-over-a-day 16, and conversion Leads 18 for the same dates.
3. They launch a campaign, the page says it is running, and nothing dials because the queue flag is off or the worker runs once a night.
4. The call goes to voicemail and the agent keeps pitching.
5. The agent says the site visit is saved. It is not in the CRM, or it is not on Google Calendar.
6. They ask for a human. The rep’s switch says Off after a refresh, or the transfer gives up after 8 seconds.
7. A system-failure tile and “calls attempted 0” with no plain-language reason (`error_message` is easy to miss).
8. Workspace settings cannot complete the checklist step it links to, on any tenant whose `industry` column is null.
9. The product chrome is English, the call is Hindi, and there is no way to hear the agent before it phones a real lead.
10. Import accepts a spreadsheet, alerts a vague error, and stores a phone that later will not match the number they think they uploaded.

## 10 things that would cost money unexpectedly

1. `CALL_QUEUE_ENABLED=true` while `retry_scheduled` rows and a per-minute poller exist, with no Telnyx monthly cap in code.
2. Manual Call now, 20 times a minute per tenant, outside the window, not covered by the queue flag.
3. Voicemail and silence: up to 300 seconds of Deepgram, GPT-4o-mini, and ElevenLabs per attempt.
4. Campaign technical failures retry without consuming the 3 customer attempts, until 3 system failures per lead, across every lead in the audience.
5. Warm transfer bills a second call to the salesperson’s mobile. It is not in Usage.
6. A developer laptop loading `.vercel/.env.production.local` and starting `node server.js` (minute cron) against production.
7. `CALLING_MODE=simulated` giving a false sense that dials are fake.
8. KB embeddings turned on (`KB_EMBEDDINGS_PROVIDER=openai`) on large uploads.
9. Trial limits are 50 accepted calls, not 50 attempts. Failures after Telnyx accept that are not `status=failed` still cost the carrier and may not hit the cap the way an operator expects. Pre-accept failures are free of the cap and can still have cost if Telnyx billed before the HTTP error. **INFERRED** for the carrier bill. **VERIFIED** for the cap excluding `status=failed`.
10. The November snapshot of ~118k failed call rows. They are not auto-dialed. They become expensive if a migration or a worker bug sets them back to `queued`. They also inflate backups. Whether they are still there is **UNKNOWN**.

## Questions the repo cannot answer

### You (product / owner)

- Is a first customer allowed to be called by a bot that denies being a bot?
- Is unknown consent acceptable for the first list, or must every row be opted in?
- Is Sunday calling ever required?
- Is WhatsApp reply-from-the-CRM in scope for launch, or is read-only enough?
- Is a 3-day trial the commercial offer you will actually sell?
- What should the dashboard count: leads created in the range, or the whole open book?
- Do you want recordings? The code has none, on purpose.
- Which industry is the launch industry? The prompt assumes real estate even when signup does not.

### Cloud console (Vercel, Supabase, GCP)

- Is `CALL_QUEUE_ENABLED` set on the API project right now?
- Is `DEMO_CALLS_ENABLED` set?
- Is `VOICE_SERVICE_URL` the nip.io host, and does `/health` on that host match commit `651b9a7`?
- Does anything on the VM cron-hit `/v1/internal/queue-worker`?
- Are all eight files in `backend/migrations/` applied?
- Does `tenants.plan` still CHECK only starter/growth/enterprise, which would reject `trial`?
- Are the ~118k `failed` call rows still in `calls` and `call_queue`?
- Is the API’s `DATABASE_URL` the table owner (RLS bypass)?
- Supabase backup retention and PITR?
- Vercel log drains, and is preview using the production database?
- Is `PLATFORM_ADMIN_EMAILS` set, and to whom?
- Are Razorpay price env vars set, or will the first admin see billing not configured?
- Is `REQUIRE_CALL_CONSENT` set?
- Is `KB_EMBEDDINGS_PROVIDER` set?
- GCP machine type, disk, firewall, TLS expiry, and the git SHA under `/opt/cortex-pipecat`.

### Vendor dashboards

- Telnyx: which number is actually sending, which country, remaining balance, and whether AMD or recording is enabled on the connection despite the API body.
- Deepgram: plan, language routing for Hindi, spend alerts.
- ElevenLabs: the voice behind `Ukfq9vQ0QNLZ4MGK0Uxc` and any concurrency cap.
- OpenAI: which project the VM key bills, and any monthly cap.
- Meta: WhatsApp display name, template approval, lead-ads app review.
- Google: OAuth consent screen verification.
- MSG91: whether the auth key is present in production (docs say it was not, as of an older deploy note). Current value is **UNKNOWN**.
- Razorpay: live vs test keys.
- A DND scrubbing vendor: none is integrated, so there is nothing to check except the decision to buy one.
