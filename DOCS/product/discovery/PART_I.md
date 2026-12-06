# Part I — Team, billing, usage, platform

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`.

## Team

**Invites.** `POST /v1/users/create` (`backend/routes/users.js`). An admin or manager sends email, password, name, phone, role `manager` or `executive`, optional team. The API creates the Supabase auth user with the service role key, inserts `user_profiles`, and sends a recovery link email (`team_invite`) when mail is configured. There is no “owner” role. The first user is `admin` from `provisionWorkspace` and cannot be created again through this route (role must be manager or executive).

If `req.role` is falsy, the 403 check is skipped. See Part A.

**Roles.** `admin`, `manager`, `executive`. `seesAllLeads` is admin and manager only. Executives see unassigned leads and their own.

**Assignment.**

| Mode | Exists? |
|---|---|
| Manual | Yes. PATCH `assigned_to`. Managers. `assigned_to` is `user_profiles.id`. |
| Claim | Yes. `POST /v1/leads/:leadId/claim` only when `assigned_to IS NULL` and the profile is active (`leads.js`). |
| Round-robin | No matches in the repo. |
| By territory or project | Default project on the tenant can auto-assign a **project**, not a person (`projectResolver.js` tests). |

**Off for transfers.** Sidebar presence. It does not stop new leads being assigned. It only affects `request_transfer`. Freshness 45 seconds. Heartbeat every 20 seconds while the switch is on. The switch does not hydrate from `GET /v1/presence` on load (Part B).

**When someone leaves.** PATCH can set `is_active` false. `requireUser` then returns 403 “Account is disabled”. Their leads stay on `assigned_to`. Claim will not take an already assigned lead. Transfer skips inactive profiles (`callTools.js`). There is no reassignment job. **VERIFIED** the inactive block and the claim-requires-unassigned rule. **INFERRED** no reassignment because no such route appeared in the route grep.

Team membership remove deletes `team_members`. It does not clear `leads.assigned_to`.

## Plans, trials, payments

`backend/services/billing.js`, `backend/services/entitlements.js`, `backend/routes/billing.js`, `backend/routes/platform.js`.

| Plan key | Leads (total) | AI calls / month | Minutes / month | Active campaigns | Concurrent | Users | KB docs | Features |
|---|---|---|---|---|---|---|---|---|
| trial | 100 | 50 | 60 | 1 | 1 | 2 | 10 | campaigns, knowledge_base, warm_transfer, calendar, whatsapp |
| starter | 2000 | 1000 | 1500 | 3 | 2 | 5 | 25 | same |
| growth | 10000 | 5000 | 7500 | 10 | 5 | 20 | 200 | same |
| enterprise | unlimited | unlimited | unlimited | unlimited | 10 | unlimited | unlimited | same |

`null` means unlimited. Overrides: env `PLAN_LIMITS_JSON`, or `tenants.settings.usage_limits` and `settings.features`.

Trial length: **3 days** from workspace creation (`onboarding.js` `NOW() + INTERVAL '3 days'`, `TRIAL_DAYS = 3`). `subscription_status` starts as `trialing`.

When the trial ends, `subscriptionState` returns `trial_ended`, `active: false`, reason “Your free trial has ended. Choose a plan to keep calling.” `assertCanCall` and `assertCanAddLeads` throw. The comment in `entitlements.js` says data is not deleted: read access remains, new billable work does not. **VERIFIED** the state function. **INFERRED** that GET routes do not all call `requireActive`. A user can likely still open leads after the trial. Creating leads and dialing cannot.

Paid period: Razorpay. `PERIOD_DAYS = 30`. Checkout needs `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_PRICE_<PLAN>_PAISE`. Enterprise cannot be purchased online (test). Webhook signature is HMAC of the raw body. Verify endpoint is HMAC of `order_id|payment_id`.

Comp: `POST /v1/platform/tenants/:tenantId/comp` sets `settings.comp_until`. While that timestamp is in the future, the tenant is active even if the trial has ended.

Cancel: `POST /v1/billing/cancel`. A `cancelled` subscription stays active until `current_period_end` (`subscriptionState`).

`tenants.plan` CHECK in the November catalog did not include `trial`. Signup writes `plan = 'trial'` unless the body asked for starter, growth, or enterprise. If that CHECK is still live, signup insert hits it and provisioning fails. **UNKNOWN** on the live database. The insert uses `ON CONFLICT (id) DO NOTHING`, so a failed statement would roll back the transaction (`provisionWorkspace`).

## Usage

`loadUsage` in `entitlements.js`:

- Leads: all rows, not monthly.
- AI calls: `calls` this **UTC** month, status not `failed`.
- Minutes: sum of `CEIL(duration_seconds/30)*0.5` for calls with duration ≥ 10 seconds, same month. Failed short calls add nothing. A connected call under 10 seconds adds nothing.
- Campaigns: status scheduled, running, or paused.
- Concurrent: calls in initiating/dialing/ringing/answered/active created in the last 30 minutes.
- Users: active profiles.
- KB docs: `kb_documents` where `is_current`.

`usage_ledger` stores idempotent events (`trackUsage`). It is not a rupee ledger.

**Cost per call in money: not recorded.** No Telnyx, Deepgram, OpenAI, or ElevenLabs price columns. The CRM cannot show margin.

The Usage page month stepper uses a +5.5 hour “this month” (`crm/app/usage/page.tsx`). The cap uses UTC. Near midnight IST on the 1st they can differ. **VERIFIED** both exist. **UNKNOWN** which clock the usage HTTP handler applies to the chart.

`calls_attempted` is incremented only after the voice service accepts (`startOutboundCall.js`). System failures do not increment it. They also do not increment `ai_calls`.

## Platform `/platform`

`crm/app/platform/page.tsx`. Not in the sidebar. Middleware only checks that a Supabase user exists.

API (`backend/routes/platform.js`), read in full for the first 55 lines:

`router.use('/platform', requirePlatformAdmin)` runs before every `/platform` route. **VERIFIED.** A normal workspace user gets 403. The operator is `PLATFORM_ADMIN_EMAILS` or `x-admin-token` equal to `ADMIN_TOKEN` (`access.js`).

| Route | What |
|---|---|
| `GET /v1/platform/settings` | Calling window, campaign limits, emergency stop. |
| `PUT /v1/platform/settings/:key` | Writes one of those keys. |
| `POST /v1/platform/emergency-stop` | Sets the flag. If active, **pauses every running or scheduled campaign in the database and cancels every queued or retry_scheduled job**. The SQL has no `tenant_id` filter. The page does not confirm. |
| `POST /v1/platform/tenants/:tenantId/comp` | Sets `settings.comp_until`. |
| `POST /v1/platform/campaigns/:id/suspend` | `requirePlatformAdmin` is also on the router in `campaigns.js` for this path. Stops one campaign. |

`backend/routes/admin.js` credential and `POST /v1/admin/tenant` routes use `requireAdminToken`, not `requirePlatformAdmin`. If `ADMIN_TOKEN` is unset in production they return 503. In development they are open.
