# Part B (2) — AI calls through billing, plus pages outside the sidebar

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`.

## AI calls

**Purpose.** Log of AI calls, including ones that never reached the carrier. `crm/app/calls/page.tsx`.

**Who can access.** Any member whose session has a tenant id (`useTenantId`). The list API is `GET /v1/calls/:tenantId` (`backend/routes/newCalls.js`). Executive scoping of this list was not re-read line by line. **UNKNOWN** whether an executive sees calls for leads they cannot open. Dashboard call totals are visibility-scoped; this page may not be.

**What the user can do.** Segments: Calls / In progress / System failures / Everything. Search. Open a row for Transcript, then Close. Load more. Polls about every 5 seconds when a call is live.

**Data.** `GET /v1/calls/{tenantId}` and `GET /v1/calls/{tenantId}/{callId}` for the transcript. Query `?view=failed` is read once on load and not written back when the segment changes.

**States.** Skeleton, empty variants, error state.

**Bugs and gaps.** No audio player because the Pipecat path does not store a recording (`bot.py` `build_greeting` comment). No cost column. No “retry this failure” button. Segment and URL drift.

**Missing.** Listen, download, flag a bad transcript, filter by project or campaign, show the system-failure reason (`calls.error_message`) prominently. The column exists (`startOutboundCall.js` `markCallFailed` writes `error_message`).

**Mobile.** Duration and outcome columns `hidden md:table-cell`. Table scrolls horizontally.

## AI agent

**Purpose.** Workspace persona used on the next call. `crm/app/agent/page.tsx`. Storage and call path are in Part E.

**Who can access.** Any member can open and see values. Inputs `disabled` when not `canManage`. Save only for managers. API `PUT /v1/agent` uses `requireRole()` (`backend/routes/agent.js`).

**What the user can do.** Fields: Name, Style (Warm / Formal / Concise), Introduction, Default language (Hinglish / Hindi / English), Sales methodology, Qualification questions, Compliance restrictions, Instructions. Button: Save agent. Success copy: “Saved. The next call uses this configuration.”

**Data.** `GET/PUT /v1/agent` → table `agent_profiles`.

**States.** Error state. Success notice. Default name in the empty form is `Priya`.

**Bugs and gaps.** An executive sees a form that looks editable until they notice it is disabled, and there is no “ask an admin” explanation beyond the disabled controls. There is no voice picker in this field list (voice id is a column; the page audit did not list a voice dropdown). **UNKNOWN** if voice id is editable anywhere else in the CRM. Working hours are not on this page. They are platform calling-window settings.

**Missing.** Hear the voice, preview the greeting, disclosure toggle, per-project agent, test call.

**Mobile.** Two-column grid from `sm`.

## Knowledge

**Purpose.** Upload documents the agent can search on a call. `crm/app/knowledge/page.tsx`. This is not the unit catalog. Units are `kb_products` (Part F).

**Who can access.** List: any member. Upload, retry, delete: `canManage`. API delete and retry use `requireRole()` (`backend/routes/knowledgeDocuments.js`).

**What the user can do.** Scope: Whole workspace / One project. Kind: Facts / Sales instructions / Restrictions. Drop zone. Per document: Retry, Delete (no confirm).

**Data.** `GET /v1/kb/documents`, `POST /v1/kb/documents/upload` (raw body, 4 MB), `DELETE /v1/kb/documents/:id`, `POST .../retry`, projects list.

**States.** Error, empty “No documents yet”.

**Bugs and gaps.** Delete is immediate. 4 MB is easy to miss until the API rejects the file. PDF without a text layer fails (no OCR) in `kbIngest.js`.

**Missing.** Preview chunks, “what will the agent say”, Hindi OCR, replace-in-place confirmation, link from a project page.

**Mobile.** Upload row wraps. No special phone layout.

## Messages

**Purpose.** Read-only threads for WhatsApp, email, and AI calls. `crm/app/communications/page.tsx`. Nav label “Messages”. Route `/communications`.

**Who can access.** Any member. Checkbox “Show alerts sent to your team” sets `include_admin=true` and is not limited to admins in the page.

**What the user can do.** Search. Channel All / WhatsApp / Email / Calls. Open a thread. Open lead. On a phone, Back to conversations. No compose box. Footer copy says sends happen from workflows.

**Data.** `GET /v1/communications/threads`, `GET /v1/communications/threads/:leadId` (`backend/routes/communications.js`).

**States.** Skeleton, empty thread list, error, “Nothing on this channel yet”.

**Bugs and gaps.** A sales exec who expects to reply on WhatsApp from this screen cannot. SMS is not a channel.

**Missing.** Templates, send, assignment of a thread, unread that is more than the leads nav badge (the badge is notification context on Leads, `Sidebar.tsx` `markSeen` when path starts with `/leads`).

**Mobile.** Split pane: the list hides at `lg` when a thread is open. Height `calc(100vh - 4rem)`.

## Appointments

**Purpose.** Site visits and meetings. `crm/app/appointments/page.tsx`.

**Who can access.** Any member. No page-level role gate. API writes were not each re-checked for `requireRole`. **UNKNOWN** per-route role on `POST /v1/appointments` beyond tenant auth.

**What the user can do.** Calendar / List. New appointment. Views: Upcoming / Past and completed / Cancelled. Form: Lead, Date and time, Duration, Location, Notes. Save, Save anyway (conflict override), Close. Per item: Reschedule, Mark done, Retry Google, Cancel (confirm).

**Data.** `GET/POST/PATCH /v1/appointments`, `GET /v1/appointments/availability`, `POST .../cancel` and `.../sync`, `GET /v1/google-calendar/status`, leads from `/api/crm-data`.

**States.** Google connected / needs reconnect notices. Success notice. Empty state. Conflict copy.

**Bugs and gaps.** Cancel confirms. Mark done does not. Time zone handling is in Part H. The reminder job still reads lead metadata, not only this table (`backend/jobs/reminderJob.js`).

**Missing.** Travel time, assigned exec’s calendar as the only free/busy source, WhatsApp confirmation preview, no-show status.

**Mobile.** Rows stack at `sm`. Form is two columns from `sm`.

## Integrations

**Purpose.** Connect calendars, ad accounts, mailboxes, WhatsApp, and inbound webhooks. `crm/app/integrations/page.tsx` plus `MailboxConnect.tsx` and `WhatsAppConnect.tsx`.

**Who can access.** Read: any member. Connect, disconnect, test, add: `canManage`. Non-managers see a notice. WhatsApp connect is passed `isAdmin={role === 'admin'}` only.

**What the user can do.** Refresh. Google Calendar: Connect / Reconnect, Load calendars, pick a calendar, Disconnect (confirm). Meta: Connect / Reconnect, Choose Pages, forms, Disconnect (confirm). Google Ads: Save key. Webhooks: Copy URL, Test, Disconnect (confirm), add integration. Mailbox connect. WhatsApp embedded signup, template map, disconnect.

**Data.** Many `/v1/google-calendar/*`, `/v1/meta/*`, `/v1/whatsapp/*`, `/v1/integrations/:tenantId`, `/v1/email/mailboxes`, logs. OAuth starts by navigating to the API auth URL.

**States.** OAuth `success` and `error` query notices. Skeleton. Error state.

**Bugs and gaps.** A large page. Test webhook is a dry run and does not create a lead (test name in `backend/tests`: “integration test events are a dry run”). Failures surface as notices and integration logs, not as a lead-shaped error inbox. Which cards are end-to-end vs placeholders is Part H.

**Missing.** A single “last lead received” timestamp per source on the card, field mapping, consent capture at ingest.

**Mobile.** Cards stack. OAuth popups depend on the browser.

## Team

**Purpose.** Teams and people. `crm/app/team/page.tsx`.

**Who can access.** The page shows Add person, New team, and Remove to every member. `POST /v1/users/create` returns 403 unless `req.role` is admin or manager (`backend/routes/users.js`). If `req.role` is missing, that check does not run.

**What the user can do.** Tabs Teams and People. New team (header button `hidden` below `sm`). Add person. Create team. Add member from a select. Remove member (no confirm). Create-user fields include email, password, name, phone, role. Role options in the modal are executive and manager only (no admin).

**Data.** `GET /v1/users`, `GET/POST /v1/teams`, `GET /v1/teams/:id`, `POST /v1/users/create`, `POST/DELETE /v1/teams/:id/members`.

**States.** Spinners, empty states, error banner.

**Bugs and gaps.** Remove has no confirmation. Password is collected in the browser and sent to the API (the admin sets the password; this is not an invite-only magic link as the only path). A recovery link email is also sent (`users.js`). Deactivating a user does not reassign their leads (Part I).

**Missing.** Round-robin, territories, “off today” that pauses new assignments (presence is only for transfers), audit of who changed a role.

**Mobile.** Master-detail `lg:grid-cols-5`. New team in the header is hidden on the smallest width.

## Usage

**Purpose.** This month’s usage against plan limits, plus call quality. `crm/app/usage/page.tsx`.

**Who can access.** Any member.

**What the user can do.** Previous / next month. No export. No per-call cost.

**Data.** `GET /v1/calls/usage/:tenantId?month=`, `GET /v1/calls/analytics?tenant_id&from&to`. Limits come from `getEntitlements` (`backend/services/entitlements.js`). Month boundaries in the page use a +5.5h clock (`thisMonth`). The entitlement query uses UTC month start (`monthStartIso`). Those two months can disagree near the 1st in India. **VERIFIED** for both clocks existing. Whether the usage route uses the query month or UTC was not re-read. **UNKNOWN** if the chart month matches the cap month.

**States.** Error, skeleton, empty sections, a notice for plan or trial.

**Bugs and gaps.** “System failed” calls are excluded from the `ai_calls` count (`status <> 'failed'`). They still may have cost money at Telnyx if the failure was after accept; pre-accept failures are the dashboard definition. The page does not show provider rupees.

**Missing.** Cost per call, campaign burn, a warning before the cap, who placed manual calls.

**Mobile.** Metric grids wrap.

## Plan & billing

**Purpose.** Trial or plan status and Razorpay checkout. `crm/app/billing/page.tsx`.

**Who can access.** Any member can view. Choose plan is disabled unless `role === 'admin'`. Copy: “Only the workspace admin can change the plan.”

**What the user can do.** If `from=signup`, Continue to dashboard. Per plan: Choose, or Contact us for enterprise. Razorpay modal. `GET /v1/billing/plans` is public (`auth.js` `isPublicPath`). `GET /v1/billing/status`, `POST /v1/billing/checkout`, `POST /v1/billing/verify`.

**States.** Signup notices. Warning when `billing_configured` is false (Razorpay keys or prices missing). Disabled buttons for non-admins.

**Bugs and gaps.** Prices are env `RAZORPAY_PRICE_*_PAISE`, not hardcoded rupees in `billing.js` beyond the plan keys. If prices are unset, checkout cannot start (test: “plans are purchasable only with keys and a configured price”). Theme color in the checkout options is hardcoded `#e24b1b`.

**Missing.** Invoices list, GST invoice, seat changes, usage overage, cancel in the main button set (API has `POST /v1/billing/cancel`; the page audit did not list a Cancel control).

**Mobile.** Three plan cards from `md`.

## Top bar, theme, transfers, account

Covered in Part B (1). Short recap:

| Control | Behavior | Gap |
|---|---|---|
| New project | Managers, header, hidden on extra-small | Phone managers use a broken empty-state hook |
| Night | `localStorage` `dark-mode` | Not per user on the server. Icon-only on small screens |
| Off for transfers | Local default Off; POST presence; heartbeat 20s while On | Does not read current presence on load |
| Workspace settings | Link to `/tenant` | Any member sees Edit; API rejects non-managers on PATCH |
| Log out | Supabase plus `/api/auth/logout` | — |
| Date range and Export CSV | Dashboard only | CSV omits the all-time funnel |

## Pages that are not in the sidebar

| Route | What it is |
|---|---|
| `/tenant` | Workspace settings. Footer only. `titleForPath` says “Workspace settings”. The page shell title is “Tenant Settings”. Shows the raw tenant id. Edit name and settings (call delay, average deal value, default project, industry as `business_type` inside settings). Does not update `tenants.industry`. |
| `/platform` | Operator calling window and emergency stop. Not linked. API 403 if the user is not a platform admin. Stop all calling / Clear stop have no confirm. |
| `/welcome` | Creates the workspace via `POST /api/onboarding/complete`. Fields shown: name, company, industry, phone. State also has position, address, GSTIN, which are not on the form. |
| `/login` | Email, password, forgot password, sign in, link to signup, theme toggle. |
| `/signup` | Three steps: account, business, plan including a 3-day trial. |
| `/reset-password`, `/reset-password/update` | Password reset. Protected prefix includes the update page so a session is required there. |
| `/pipeline` | Redirects to `/leads`. |
| `/analytics` | Redirects to `/?dashboard=insights`, which the dashboard ignores. |

## Redirect-only

`/pipeline` → `/leads` (`crm/app/pipeline/page.tsx`). `/analytics` → `/?dashboard=insights` (`crm/app/analytics/page.tsx`). Signed-in users who open `/login` or `/signup` are sent to `/` by middleware.
