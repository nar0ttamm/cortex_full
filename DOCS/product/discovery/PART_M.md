# Part M — UI and UX audit

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`. Findings are from the page source, not from a browser session. This pass did not click through the running app.

## Visual and interaction problems

| Problem | Where |
|---|---|
| One screen, three definitions of “leads” and two definitions of “calls” | Dashboard. Part B. Labels do not say “all time” or “right now”. |
| Env var shown to customers | Campaigns notice: `CALL_QUEUE_ENABLED`. |
| Preview percent is always 100% | Campaign detail `fmtPct(preview.count, preview.count)`. |
| Launch, cancel, knowledge delete, note delete, team remove, platform emergency stop have no confirm | Those pages. Appointment cancel does confirm. |
| Presence switch does not load the server value | Sidebar. Refresh shows Off. |
| New project hidden on the smallest screens, and the projects empty state clicks a button that is not in the DOM | `AppShell.tsx`, `projects/page.tsx`. |
| Page title “Data Management” vs nav “Add & import” | `data/page.tsx`. |
| Page title “Tenant Settings” vs nav “Workspace settings” | `tenant/page.tsx`. |
| “Lost” vs “not interested” vs “Not interested” | Board label vs status key vs call outcome. |
| “Leads in” vs funnel “Leads” | Different queries, same word. |
| “Calls attempted” vs “System failures” vs Queued | Different filters. The hints exist (“Dials the voice service accepted”, “Never reached the carrier”, “Waiting to dial”) but they sit under numbers that look like one funnel. |
| Projects page eyebrow says “Campaigns” | `projects/page.tsx` audit. |
| Analytics bookmark does nothing | `/analytics` → `/?dashboard=insights`, ignored. |
| Pipeline bookmark redirects with no explanation | `/pipeline` → `/leads`. |
| Executive sees disabled agent fields and a full team admin UI | Agent page disables inputs. Team page does not. The API then 403s. |
| Errors on import are `alert()` | `data/page.tsx`. |
| Two timelines on the lead | `leads/[id]/page.tsx`. |
| Kanban failure is silent | Leads page. |
| Icons in the sidebar are `aria-hidden` with a text label, so that part is ok. Theme Day/Night text is hidden below `sm`, leaving an icon. The collapsed sidebar relies on hover tooltips, which do not work on touch. | `Sidebar.tsx`, `ThemeToggle.tsx`. |
| Raw tenant UUID on workspace settings | `tenant/page.tsx`. |
| WhatsApp / email actions use emoji on the lead (audit). | Lead detail. |
| No skip link, no focus management on the mobile drawer was verified. | **UNKNOWN** beyond the `aria-label`s that were seen (Log out, Expand sidebar, Main nav, date fields have `sr-only` labels). |

Empty states that do exist: dashboard sections, leads “No leads found”, campaigns “No campaigns yet”, calls variants, knowledge “No documents yet”, appointments, messages. Import has no inline empty/error state.

Destructive actions without confirm are the clearest interaction bug.

## Language and localisation

The CRM UI strings that were read are English. There is no `i18n` catalog, no `next-intl`, no Hindi UI file in the paths searched. **INFERRED** from the absence in the page files that were audited. A repo-wide search for a locale folder was not done. **UNKNOWN** a hidden `locales/` directory; none appeared in the initial file glob of the app pages.

The voice agent is Hindi/Hinglish by default, including female grammar, while the product chrome is English. A sales exec who thinks in Hindi configures the agent in English and cannot preview the Hindi prompt.

Hardcoded English that matters:

- Dashboard: “Dates use India Standard Time.”
- Setup steps, all English.
- Call outcomes rendered with `labelize` (underscores to words): `voicemail_or_machine` becomes “Voicemail Or Machine”.
- Status `not_interested` displays as “Lost” on the board and “Not Interested” after `labelize` on the dashboard chart. Same status, two labels.
- Error strings from the API are English sentences (“Assign a project before starting an AI call”).
- The prompt and greeting are Hindi even when `default_language` is `english`, because the template body is Hindi and only the LANGUAGE line changes. An “English” agent still receives “Kabhi mat kaho…”. **VERIFIED** the template is not selected by language.

Industry list includes non-real-estate, but qualification questions hardcoded in the prompt are 2BHK/3BHK. A healthcare trial still gets a property script unless they overwrite questions, and the hardcoded block is **appended after** their questions, not instead of them. **VERIFIED** both blocks are in the template.

## First-run experience

1. Signup at `/signup`: account, business (industry required by `parseBusinessDetails`), plan. 3-day trial. Supabase may stop on “Confirm your email” (`signup/page.tsx`).
2. `provisionWorkspace` creates the tenant id = user id, role admin, a default team, `subscription_status=trialing`, `trial_ends_at` now+3 days, `industry` from the form.
3. If they already have a session and no workspace, `AppShell` sends them to `/welcome`, which asks name, company, industry, phone again. Address, GSTIN, and position are in state and not on the form, so they are stored only if some other client sends them.
4. Dashboard shows the checklist. Required: business (already done if industry was saved) and first project. Inventory, team, calendar, lead source, and leads are optional.
5. They cannot hide the checklist until business and project are done. They can minimize it and use the app.
6. They add a project (header button, not on a phone). They add a lead on Add & import. The lead may have no project. If they have exactly one project, `resolveProject` assigns it at dial time. If they have several and no default, Call now returns 409.
7. Call now calls the voice VM immediately. It does not need `CALL_QUEUE_ENABLED`. It does need `VOICE_SERVICE_URL`, `VOICE_SECRET` in production, a live VM running a compatible `pipecat-server`, Telnyx credit, and a plan that is still inside 3 days.
8. A campaign does not dial until the flag is on **and** something runs the worker more than once a day **and** the clock is inside Mon–Sat 09:00–19:55 IST.

Time to a first successful AI call, if the VM is down or the flag is off: they can finish every checklist item and still not complete a campaign dial. A manual call can work sooner, and only if the voice host is actually up. That host is not updated by the signup. **UNKNOWN** how long that takes in production. From the product alone, the blocking steps after signup are: one project, one lead with a valid Indian mobile, voice service reachable, trial not expired. Calendar, team, inventory, and a lead source are not required.

They can get stuck on the checklist, not on the door: null `tenants.industry` cannot be fixed from Workspace settings (Part B). A brand-new signup that collected industry is not stuck.

Trial ends on day 3 even if they never placed a call. The copy tells them to choose a plan. Checkout works only when Razorpay keys and paise prices are set. If billing is not configured, the trial ends and they cannot pay inside the product. **VERIFIED** the warning state on the billing page and the entitlement rule.
