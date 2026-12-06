# Part B (1) — Chrome, Dashboard, Leads, Add & import, Projects, Campaigns

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`. Sidebar, dashboard, setup API, tenant save, and middleware were read in full. Other page control lists were read from the cited page files during this audit.

## Sidebar and chrome

**Source:** `crm/app/components/Sidebar.tsx` `NAV_GROUPS`, `crm/app/components/AppShell.tsx`, `crm/app/components/ThemeToggle.tsx`, `crm/middleware.ts`.

| Nav label | Route |
|---|---|
| Dashboard | `/` |
| Leads | `/leads` |
| Add & import | `/data` |
| Projects | `/projects` |
| Campaigns | `/campaigns` |
| AI calls | `/calls` |
| AI agent | `/agent` |
| Knowledge | `/knowledge` |
| Messages | `/communications` |
| Appointments | `/appointments` |
| Integrations | `/integrations` |
| Team | `/team` |
| Usage | `/usage` |
| Plan & billing | `/billing` |

Not in the nav: `/tenant` (footer “Workspace settings”), `/platform`, `/pipeline` (redirect), `/analytics` (redirect), `/welcome`, `/login`, `/signup`.

**New project** (`AppShell`): shown only when `canManage` (admin or manager). Hidden below the `sm` breakpoint (`hidden … sm:flex`). Opens `ProjectWizard`. **VERIFIED** via the page audit of `AppShell.tsx`.

**Night theme:** `ThemeToggle` stores `dark-mode` in `localStorage`. Labels Day / Night. The words Day/Night are `hidden sm:inline`, so a phone shows the icon only.

**Off for transfers:** `AvailabilitySwitch` in the sidebar footer. Default React state is `on = false`, so the label starts as “Off for transfers” before any fetch of current presence. Toggle `POST {NEXT_PUBLIC_API_URL}/v1/presence` with `{ available }`. While on, `POST /v1/presence/heartbeat` every 20 seconds. If `NEXT_PUBLIC_API_URL` is empty the control does nothing. It does not load the saved value on mount, so a refresh shows Off until the user toggles, even if the server still has them available until the 45-second heartbeat window expires (`backend/routes/presence.js` `FRESH_MS = 45000` was reported by the presence module; freshness constant is in `presence.js`). **VERIFIED** for the switch component. Heartbeat freshness **INFERRED** from `presence.js` line cited in the calling audit (`FRESH_MS`).

**Account menu:** there is no header account dropdown. Footer shows workspace initials, name, role, “Workspace settings” → `/tenant`, email, and Log out (Supabase sign-out plus `POST /api/auth/logout`). `ClientProfilePanel.tsx` exists and is not mounted from `AppShell`.

**Mobile:** sidebar `hidden lg:flex`; a drawer opens from “Open menu”. Collapsed tooltips are hover-only.

Auth: `crm/middleware.ts` redirects unauthenticated users on protected prefixes to `/login?next=`. It does not check role. If Supabase env vars are missing, middleware lets every path through.

---

## Dashboard

**Purpose.** Show pipeline and AI-calling numbers for a selected IST date range, a setup checklist, and a conversion funnel. `crm/app/page.tsx` `DashboardPage`.

**Who can access.** Any signed-in workspace member. “Team performance” renders only when `canManage`.

**What the user can do.**

- Presets 7 / 30 / 90 days. Default range is today minus 29 days through today in a +5.5h approximation (`istToday`, `shiftDays`).
- From / To date inputs and Apply. End date cannot be after that computed “today”.
- Export CSV of the overview payload (not the funnel’s lead count).
- Setup checklist: open a step, Minimize, Hide (Hide only when no required step is left), Show steps.
- Metric tiles link to `/leads`, `/calls`, `/appointments`.

**Data.**

| UI | Request | Backend |
|---|---|---|
| Tiles, sources, outcomes, attention counts, team | `GET /api/stats?from&to` → `GET /v1/analytics/dashboard` | `backend/routes/dashboard.js` |
| Funnel “Conversion” | same stats route then `GET /v1/analytics/conversion` with **no from/to** | `backend/routes/leads.js` |
| Recent activity | `GET /api/activity` | `backend/routes/activityLogs.js` |
| Checklist | `GET /api/setup-status` → `GET /v1/workspace/setup` | `backend/routes/workspace.js` |

Date window: `parseDashboardRange` (`backend/services/dateRange.js`) treats `from` and `to` as inclusive IST calendar dates and queries `[start, endExclusive)`.

**States.** Skeleton while the first load has no overview. `ErrorState` with retry. Section empty copy (“No leads in this period”, “Nothing is waiting on you”). Setup hidden via `localStorage` keys `cf-hide-setup` and `cf-setup-minimized`. A failed stats response does not blank a previous overview; opacity drops while reloading.

**Bugs and gaps.**

- The numbers the user sees are not one population. See the computation section below.
- Export CSV uses overview totals, not the funnel’s “Leads” figure, so the file disagrees with the chart on the same screen.
- `/analytics` redirects to `/?dashboard=insights`. `page.tsx` never reads `dashboard`. The redirect does nothing visible.
- Preset state becomes `custom` on Apply, but `PRESETS` has no `custom` id, so no preset looks selected.
- Team table is “leads created in this period”, which is easy to read as current book of business.
- Appointments tile is “scheduled in the selected period”. The hint “in the next 7 days” is a different query and is not limited to the selected period (`dashboard.js` appointments SQL).

**Missing for a sales team.** No target vs actual, no revenue collected, no site-visit show rate, no per-project filter, no “my leads only” toggle (executives are filtered server-side; admins always see everyone). No explanation on the tile of which clock and which population.

**Mobile.** Metric grids wrap (`grid-cols-2` then `sm` / `lg`). Source and team tables use `overflow-x-auto`. Setup progress bar is `hidden` below `sm` when minimized. Date controls can wrap; they are not a single compact mobile layout.

### Why the 7 Nov–6 Dec 2026 numbers disagree

The screen is one period. The queries are not. This is a definition bug in the UI, not a single SQL error. Each query does what it says; the labels do not say that.

Assume the CRM sent `from=2026-11-07` and `to=2026-12-06` (the default 30-day preset: `shiftDays(today, -29)` with `today` = 6 Dec 2026). **INFERRED** that those query params were sent; the widget code does that. The live row counts below are the user’s observation, not re-queried here.

| Label on screen | Example | Exact computation | Same 30-day population? |
|---|---|---|---|
| Leads in | 3 | `COUNT(*)` from `leads` where `tenant_id` matches, `created_at` in the IST window, plus executive visibility. `dashboard.js` `leadWhere`. Hint “still new” is `status = 'new'` inside that same set. | Yes, created-in-window |
| Unassigned | 3 | Same `leadWhere`, `assigned_to IS NULL`. | Yes |
| Needs attention: Unassigned for over a day | 16 | `COUNT` where `assigned_to IS NULL` AND `created_at < NOW() - 24 hours` AND status not in `not_interested`, `closed`, `confirmed`. Predicate is `visibleOnly`: **tenant + visibility only. `$2` and `$3` are checked `IS NOT NULL` and then ignored.** | No. All history. |
| Conversion: Leads | 18 | `GET /v1/analytics/conversion` runs `` `${LEAD_SELECT} WHERE l.tenant_id = $1` `` and `buildConversionMetrics` sets `funnel.leads` to `leads.length` (`backend/services/conversionAnalytics.js`). No date. No executive filter. The chart subtitle says “Every lead counted once, by the furthest stage reached.” It does not say “all time”. | No. All leads ever in the tenant. |
| Queued | 1 | `call_queue.status IN ('queued','retry_scheduled')` joined to visible leads. Again `$2` and `$3` are only `IS NOT NULL`. Hint text is “Waiting to dial”. | No. Current queue, any age. |
| System failures | 4 | `calls` created in the window, joined to visible leads, `LOWER(TRIM(status)) = 'failed'`. `backend/services/callMetrics.js` `callAggregateSql`. Comment: voice service never accepted the dial. | Yes, calls created in the window |
| Calls attempted | 0 | Same call set, `status <> 'failed'`. | Yes |

So 3 and 3 can both be true (every lead created in the window is unassigned). 16 can be true at the same time (13 older unassigned leads sit outside the window, plus the 3 if they are also older than 24 hours). 18 is a third population (all leads). 4 failed call rows and 0 non-failed call rows in the window explain attempted = 0 and system failures = 4. Queued = 1 is a live queue row, not “calls we tried this month”.

`calls.made` in the JSON is an alias of `attempted` and is not what the tile uses.

Connected, completed, and outcomes exclude `status = 'failed'` (outcomes SQL adds `LOWER(status) <> 'failed'`).

**Not a bug:** the SQL for each label, taken alone. **Is a bug:** putting them in one “selected period” header without saying which ones ignore the period. An executive can also see a funnel (18) larger than the lead tile (3) because conversion ignores assignment.

### Setup checklist

`GET /v1/workspace/setup` (`workspace.js`). Copy on the dashboard: “Required steps unlock AI calling.”

| Step | Done when | Required flag | Actually blocks a dial? |
|---|---|---|---|
| Business details | `tenants.name IS NOT NULL AND tenants.industry IS NOT NULL` | yes | No. `startOutboundCall` does not read this. |
| First project | `COUNT(projects) > 0` | yes | Indirectly. A lead with no `project_id` is auto-assigned only if `resolveProject` finds one project or a default. Otherwise HTTP 409 “Assign a project before starting an AI call.” (`startOutboundCall.js`). Zero projects fails that path. |
| Project inventory | `COUNT(kb_products) > 0` | no | No. The agent is told not to invent products. A call can still start. |
| Invite your team | active `user_profiles` for the tenant `> 1` | no | No. |
| Connect Google Calendar | `COUNT(google_calendar_tokens) > 0` | no | No. Appointments still insert locally. |
| Connect a lead source | `integrations.status = 'active'` count `> 0` | no | No. |
| Add your first leads | `COUNT(leads) > 0` | no | No. |

Hide is disabled while any required step is open (`page.tsx`). Minimize still works. The rest of the CRM is usable. The user is not locked out of the product. They can look stuck because the checklist cannot be dismissed.

**Stuck cases that are real:**

- `tenants.industry` is null. Workspace settings PATCH updates `name` and `settings` only (`backend/routes/admin.js` `PATCH /tenant/:tenantId`). It does not write `industry`. The form field “Industry / Business Type” is `settings.business_type` (`crm/app/tenant/page.tsx`). Changing it does not complete “Business details”. New signup does write `industry` (`onboarding.js`). Legacy workspaces with a null industry cannot finish the required step from the screen the checklist links to.
- More than one project and the lead has no project and no default: Call now returns 409 (`projectResolver` tests: “multiple without default requires assignment”).
- Trial ended: `assertCanCall` returns plan inactive (`entitlements.js`). The checklist can be 100% done and calling still fails.
- Campaigns still do not dial until `CALL_QUEUE_ENABLED=true`, which the checklist never mentions. The campaigns page does (`crm/app/campaigns/page.tsx`).

---

## Leads

**Purpose.** List and kanban of the pipeline. `crm/app/leads/page.tsx`. Detail: `crm/app/leads/[id]/page.tsx`.

**Who can access.** Any member. Server filters rows for executives (`leads.js` list and detail). “Configure board” is `canManage` only. Claim, drag, and status PATCH are not role-gated in the page.

**What the user can do (list).** List / Kanban. Configure board (managers). Refresh. Add Lead → `/data`. Search. Status filter. Assignment filter (all / unassigned / assigned). Sort Newest / Name / Status. Claim on an unassigned card. Previous / Next. Kanban drag. `?source=` filters in code, but the list has no source dropdown. `?status=` is used by dashboard links.

**What the user can do (detail).** Back. Call now. WhatsApp / Email notify. Project and salesperson selects. Add note. Delete note (no confirm). Start AI Call. Appointment confirmation / callback reminder actions. Link to communications. Calls table with “View all calls”.

**Data.** `GET /api/crm-data` actions `leads`, `lead-statuses`, `lead`. `POST /api/leads/:id/claim`. `PATCH /api/leads/:id`. Notes `POST`/`DELETE`. Notify `POST /api/leads/:id/notify`. Timeline `GET /api/leads/:id/timeline`. Those CRM routes proxy to `/v1/leads/...`.

**States.** Loading spinner and detail skeleton. Error banner. Empty “No leads found”. 401 sends the user to login. List polls about every 8 seconds. Detail has call success/error banners and “No calls made yet”.

**Bugs and gaps.** Kanban PATCH failure reverts without a message. Two timelines on the detail page (activity component and a second timeline). Note delete has no confirmation. Source filter is URL-only. “Lost” is the label for status `not_interested` (`leadStatuses.js` `DEFAULT_BOARD`) while other screens say “not interested”.

**Missing.** Bulk assign, bulk status, saved views, duplicate merge UI (API has `GET /v1/leads/:tenantId/duplicates`), SLA timers, WhatsApp from the list, recording playback (there is no recording).

**Mobile.** Cards `md:hidden`, table `hidden md:block`. Kanban is a horizontal scroll of ~240px columns.

---

## Add & import

**Purpose.** CSV/XLSX import, CSV export, one-by-one add. `crm/app/data/page.tsx`. The nav label is “Add & import”. The page title is “Data Management”.

**Who can access.** Any signed-in member. No `canManage` gate on the page. Lead insert still goes through the API entitlement check `assertCanAddLeads` where that route calls it.

**What the user can do.** Choose `.csv` / `.xlsx` / `.xls`. Download CSV template. Export CSV of current leads. Add Lead form: Name, Phone, Email, Inquiry, Source (default “Manual Entry”), Project. Confirm via `window.confirm`. Success and errors via `alert`.

**Data.** `GET /api/crm-data?action=leads`. `POST /api/import`. `POST /api/crm-data` `{ action: 'append' }`. `GET /v1/projects`.

**States.** No inline error panel. Browser dialogs only.

**Bugs and gaps.** Title does not match the nav. Alerts are easy to miss and block the tab. Phone is stored as entered on this path; E.164 normalisation happens later on dial (`callingWindow.js` `toE164`), not at import (`leads.js` import comments in the calling audit). Duplicate phones in the file and in the tenant are skipped on `POST /v1/leads/import` (dedupe by phone in-file and in DB). The page’s alert text for row-level errors was not fully quoted here; the API returns import results. See Part H.

**Missing.** Column mapping UI, preview before commit, project required on the row, consent column, assignment on import, a downloadable error CSV.

**Mobile.** Form grids stack (`sm:grid-cols-2`, `lg:grid-cols-4`). File picker is usable. Alerts are not a mobile pattern.

---

## Projects

**Purpose.** List projects and lead counts. `crm/app/projects/page.tsx`. Creating a project is the header wizard, not a button that managers see on a phone (New project is `sm+` only). The empty state tries to click the header wizard via a DOM query, which fails when that button is hidden.

**Who can access.** Any member can read `GET /v1/projects`. Create is `requireRole()` on `POST /v1/projects` (admin, manager) in `backend/routes/projects.js`.

**What the user can do.** Read the list. Empty state: “Set up a team”, “New project”. No edit, archive, or inventory editor on this page. Inventory is elsewhere (knowledge products API `backend/routes/knowledgeBase.js`, and the wizard).

**Data.** `GET /api/me`, `GET /v1/projects?tenantId=`.

**States.** Spinner, error banner, empty “No projects yet”.

**Bugs and gaps.** Eyebrow text on the page says “Campaigns” on the Projects screen. Phone users who are managers cannot see New project in the header and the empty-state click targets a missing node.

**Missing.** Unit table, price, availability, brochure, possession, tower, on this page. A sales team expects the inventory to live with the project. It is split across the wizard, `kb_products`, and Knowledge documents.

**Mobile.** Narrow column, padding `sm:p-6`. The create action is the broken part.

---

## Campaigns

**Purpose.** Draft and run outbound AI call campaigns. `crm/app/campaigns/page.tsx`, `crm/app/campaigns/[id]/page.tsx`.

**Who can access.** Any member can list and open. Create, launch, pause, resume, cancel, audience edit: `canManage`, and the API uses `requireRole()` (admin/manager). Emergency stop on a campaign from this UI was not found; platform emergency stop is `/platform`. `POST /v1/campaigns/emergency-stop` is admin-only (`backend/routes/campaigns.js`).

**What the user can do.**

- List: New campaign. Form fields Name, Objective (`qualify`, `book_meeting`, and the rest of `OBJECTIVES` in `campaignPolicy.js`: `site_visit`, `reactivate`, `follow_up`, `announce_offer`, `custom`), Instructions. Save draft / Cancel.
- Detail: Project, “Lead statuses (comma separated)”, Save and preview, Launch, Schedule, Pause, Resume, Add eligible leads, Cancel. Lead table.

**Data.** `GET/POST /v1/campaigns`, `GET/PATCH /v1/campaigns/:id`, `GET .../leads`, `POST .../launch|pause|resume|cancel|refresh-audience`, `POST /v1/campaigns/audience-preview`, `GET /v1/projects`.

**States.** Notice that automatic dialing is off until `CALL_QUEUE_ENABLED` is on. Error state. Loading / empty “No campaigns yet”. Detail success notice. Empty lead copy.

**Bugs and gaps.**

- The env var name is shown to customers.
- Launch, pause, and cancel have no confirmation.
- Preview hint uses `fmtPct(preview.count, preview.count)`, which is always 100% or empty. **VERIFIED** by the page audit citation.
- Saving a draft does not dial. Launch only seeds `campaign_leads` and sets status. Dials happen on the worker, which no-ops unless the flag is true. A user can “launch” and see nothing happen. That is the current safety switch, and the page does say so.
- Status filter is a comma-separated text field, not the kanban statuses as chips.

**Missing.** Per-campaign script preview of the actual prompt, test call to the manager’s phone, spend cap the user can see, “do not call these hours” at campaign level (hours are platform-wide), suppression preview before launch, caller ID display.

**Mobile.** Buttons wrap. The comma-separated status field is awkward on a phone.
