# Part H — Messaging, appointments, integrations, import

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`.

## Messages

**Channels that exist in code:** WhatsApp (Meta Cloud API) and email (MSG91, or a connected Gmail/Outlook mailbox). AI call transcripts are shown in the same thread UI. **SMS: no matches in `backend/**/*.js`.**

**Who can send.**

| Path | Who |
|---|---|
| Messages page | Nobody. Read-only (`crm/app/communications/page.tsx`). |
| Lead detail “WhatsApp / Email” | `POST` notify route from the lead page. Goes through `backend/routes/notifications.js` and `backend/services/comms/dispatcher.js`. |
| WhatsApp send | Needs a connected `whatsapp_accounts` row, a mapped template, and the lead not suppressed. Test: “sending is skipped when the template is not mapped, and 4xx is not retried” (`backend/tests/whatsappCloud.test.js`). |
| Email | MSG91 if configured, else tenant mailbox (`mailboxSend.js`). A queued provider response is not treated as delivered (same test file family). |
| AI pre-call WhatsApp | `notificationService.js` has a body that tells the lead an “AI assistant will call you”. That sentence discloses AI in WhatsApp and the voice prompt forbids disclosing AI. **VERIFIED** the string in `notificationService.js` (grep). Whether that template is the one actually sent depends on the dispatcher path. **INFERRED** it is a real template in that file, not necessarily the live Meta template. |

**Templates.** WhatsApp: `GET /v1/whatsapp/templates`, `PUT /v1/whatsapp/template-map`. The CRM does not author Meta templates. It maps names. Email: MSG91 payload contract tested in `msg91.test.js` (template id / CRQID). Exact template text is **UNKNOWN** (lives in the MSG91 dashboard).

**Inbound.** `POST /v1/whatsapp/webhook` (public path, Meta signature). `POST /v1/email/inbound` and `POST /v1/msg91/webhook`. Status events route to the tenant that owns the number (test). Repeated deliveries are applied once (`whatsapp_webhook_events.event_key`). A late “delivered” does not overwrite “read” (test).

**Logs.** Table `communications` (channel, direction, body, status, provider). Also `leads.metadata.communications_log` (schema doc). Two stores. The Messages page reads the communications route, which unions communications and calls (audit of `communications.js`).

**Triggers.** Manual notify from the lead. Reminder job for appointments (`reminderJob.js`) on a schedule that is hourly locally and daily on Vercel. Campaign launch does not itself send WhatsApp in the code that was read. **UNKNOWN** if a campaign objective “announce_offer” sends a message or only dials. The campaign worker dials; it does not call the dispatcher in `tickCampaigns` as described. **INFERRED** announce_offer is still a phone campaign.

## Appointments and Google Calendar

**Create from a call.**

1. Model calls `book_appointment` with an ISO time. The bot only stores it in memory and tells the model it is saved (Part E).
2. On `POST /v1/calls/result`, `applyVoiceScheduledAppointment` (`backend/services/appointmentFromCall.js`) inserts `appointments` with `source = 'voice'` and can set the lead to `interested`.
3. Google sync is a separate step (`googleCalendarSync.js`). Failure keeps the appointment and stores the error (test: “calendar sync failure keeps the appointment and records the error”).

**Time zone.** Dashboard and calling window use `Asia/Kolkata`. Appointment availability tests say all-day Google events map to IST day bounds (`calendarSync.test.js`). The form field is “Date and time” without a zone label on the page audit. **INFERRED** the API stores `timestamptz`. Whether the CRM input is interpreted as IST or as the browser local zone was not re-read in `appointmentService.js`. **UNKNOWN** for a user outside India.

**Conflicts.** A second booking for the same lead within 30 minutes returns the existing row (test). An overlapping slot is a conflict unless the client overrides (“Save anyway” on the page). Past times are rejected (test).

**Cancel and reschedule.** `POST /v1/appointments/:id/cancel`. PATCH for reschedule. Google push: deleting the event cancels the linked appointment; moving it reschedules; unrelated events are ignored (tests). Push notifications require the channel token the app issued.

**What the lead receives.** Not an automatic email or WhatsApp from the book tool itself. The lead hears whatever the model says, including the false “saved” line, then the farewell. A reminder job can send later, and it still reads **lead metadata** (`appointment_status`, reminder flags) rather than only the `appointments` table (`reminderJob.js`). If the voice path writes the table and not those metadata keys, the reminder may not fire. **INFERRED** risk from the job’s documented source. The exact columns the job selects were not re-read this pass.

Calendar connect is optional in the setup checklist.

## Integrations

Page: `crm/app/integrations/page.tsx`. Routes mounted in `backend/server.js`.

| Card | End to end? | How a lead gets in | Dedup and phone | Failures |
|---|---|---|---|---|
| Google Calendar | OAuth, pick calendar, create event, push sync. Not a lead source. | — | — | Reconnect when the refresh token is revoked (test). Disconnect confirms. |
| Meta Lead Ads | OAuth, pages, forms, webhook `POST /v1/meta/webhook`. | Leadgen webhook creates a lead if the page is connected. | Phone handling is in the meta route. Not fully re-read. **UNKNOWN** the exact normaliser. Tenant scoped by the connected page. | Signature via app secret. Logs on the integration. |
| Google Ads | `POST /v1/google-ads/lead/:tenantId` public prefix. | Column map tested in `googleAdsLead.test.js` (“maps official column ids”). | **UNKNOWN** beyond that test’s mapping. | Webhook auth was not re-read. **UNKNOWN** if a missing secret still accepts leads. |
| Generic webhook | `POST /v1/webhook/:tenantId/:integrationKey`. | `webhookHandler.js`. HMAC or bearer. | Dedupe by phone, else email (test: “webhook duplicates are detected by email when there is no phone”). | Test events are a dry run and do not create a lead. |
| Website form | No first-party form host. A site posts to the generic webhook or to `POST /v1/lead/ingest`. | Same as webhook or ingest. | Ingest dedupes `(tenant_id, phone)` (calling audit of `leads.js`). | 4xx JSON. |
| WhatsApp | Embedded signup, template map, inbound. | Inbound messages log to communications. They do not obviously create a new CRM lead unless a handler says so. **UNKNOWN** without reading `whatsappWebhook.js` line by line. A number cannot be claimed by a second workspace (test). | — | Unmapped template: send skipped. |
| Email mailbox | Gmail and Outlook OAuth. | Inbound route exists. | — | Send uses the mailbox and does not set a From override (test). |
| MSG91 | Platform email, not a lead source. | — | — | Webhook requires `x-msg91-webhook-secret` when configured (test). If the secret env is unset, behavior is **UNKNOWN**. |

`GET /v1/integrations/supported` and `/v1/integrations/platform` list what the API claims. The page can show a card whose provider keys are empty. Empty keys fail at send time (503 or skip), not at page render.

## Add and import

`POST /v1/leads/import` (`backend/routes/leads.js`) and `backend/services/csvParse.js`. Page `crm/app/data/page.tsx` also accepts `.xlsx` / `.xls` in the file input. The parser that was tested is CSV (“keeps commas and quotes inside quoted fields”, rejects an unclosed quote). **UNKNOWN** whether xlsx is parsed server-side or only advertised in the input `accept` attribute. If the server only runs `parseCsv`, an Excel file will fail or be misread.

| Behavior | Evidence |
|---|---|
| Template download | Client button on the data page. Column headers were not copied here. **UNKNOWN** the exact header row without the page constant. |
| Required fields | Import route requires enough to insert `name` and `phone` (leads.phone is NOT NULL in the catalog). |
| Duplicates in the file | Skipped by phone (`leads.js` around the in-file dedupe the audit cited). |
| Duplicates in the tenant | Unique `(tenant_id, phone)` plus an explicit check. |
| Normalisation | Import stores the raw phone string. Dial-time `toE164` fixes 10-digit Indian mobiles. A number stored as `98765 43210` may fail the unique check against `9876543210` and also fail `isValidPhone` until normalised. **INFERRED** from `toE164` not being called in the import description. |
| Errors | API returns a result object. The page shows `alert`, not a row report. |
| Entitlement | `assertCanAddLeads` counts all leads, not monthly. Trial cap 100. |
| Consent column | Not part of `consent.js`. Import does not set `channel_consent` to granted. Unknown consent is dialable. |

Manual add default source string is `Manual Entry`.
