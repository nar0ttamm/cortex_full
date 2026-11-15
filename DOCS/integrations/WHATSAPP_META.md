# WhatsApp (Meta Cloud API) — setup and approval checklist

CortexFlow sends WhatsApp through Meta's WhatsApp Cloud API. Each tenant connects **its own** WhatsApp Business Account (WABA) and number through **Embedded Signup v4**. CortexFlow never provides or shares a number. MSG91 is used for email only.

Sources: Meta developer docs, read 2026-11-15 — Embedded Signup implementation (v4; v2/v3 are deprecated on 15 Oct 2026), Onboarding customers as a Tech Provider, Onboarding WhatsApp Business app users (coexistence).

## How it works in the product

1. Admin opens **Integrations → Messaging → WhatsApp Business** and chooses a new number or their existing WhatsApp Business app number (coexistence).
2. **Connect WhatsApp with Facebook** loads Meta's JavaScript SDK and runs `FB.login` with the Embedded Signup configuration (`response_type: 'code'`, `override_default_response_type: true`, `featureType: 'whatsapp_business_app_onboarding'` for coexistence).
3. The popup returns the token code; a `WA_EMBEDDED_SIGNUP` message returns `waba_id`, `phone_number_id`, `business_id`.
4. The browser posts them to `POST /v1/whatsapp/embedded-signup`. The API, server-to-server:
   - exchanges the code at `GET /oauth/access_token` for the tenant's business token,
   - subscribes our app to the WABA (`POST /{waba_id}/subscribed_apps`),
   - registers the number (`POST /{phone_number_id}/register` with a random 6-digit PIN) — **skipped for coexistence numbers**, which are already registered,
   - for coexistence, requests contact and history sync (`POST /{phone_number_id}/smb_app_data`, `smb_app_state_sync` then `history`) — Meta requires this within 24 hours,
   - stores the token (and PIN) encrypted in `whatsapp_accounts`. The browser never receives it.
5. Admin loads approved templates and maps each CortexFlow message (welcome, appointment confirmed, reminder, callback, team alerts) to a template. Unmapped messages are skipped, not sent.
6. Meta sends delivery statuses, replies, and (coexistence) app echoes to `POST /v1/whatsapp/webhook`, signed with `X-Hub-Signature-256`. Events route to one tenant by `phone_number_id`, are applied once, never downgrade a status (read stays read), and "STOP" replies add a suppression.

## What you must set up at Meta (one time)

1. **Meta Business portfolio** for CortexFlow, then **Business verification** (legal name, address, website, documents). Required to go live.
2. **Meta app** (type Business) with products **WhatsApp** and **Facebook Login for Business**. Use the same app as Meta Lead Ads or a separate one; `META_APP_ID`/`META_APP_SECRET` must be the app that owns the Embedded Signup configuration.
3. Become a **Tech Provider**: in the App Dashboard → WhatsApp → follow the Tech Provider onboarding (accept terms, business verification, app review).
4. **Facebook Login for Business → Settings → Client OAuth settings**: turn on Client OAuth login, Web OAuth login, Enforce HTTPS, Embedded Browser OAuth Login, Strict mode, Login with the JavaScript SDK.
   - **Allowed domains for the JavaScript SDK**: `crm.cortexflow.in`
   - **Valid OAuth redirect URIs**: `https://crm.cortexflow.in/integrations`
5. **Facebook Login for Business → Configurations → Create configuration**: login variation *WhatsApp Embedded Signup*, choose assets WhatsApp accounts (+ phone numbers), permissions `whatsapp_business_management`, `whatsapp_business_messaging`, `business_management`. Copy the **Configuration ID**.
6. **WhatsApp → Configuration → Webhook**: callback `https://cortex-backend-api.vercel.app/v1/whatsapp/webhook`, verify token = the value you set in `WHATSAPP_WEBHOOK_VERIFY_TOKEN`. Subscribe fields: `messages`, `account_update`, `message_template_status_update`, and for coexistence `smb_message_echoes`, `smb_app_state_sync`, `history`.
7. **App Review** (Advanced access): `whatsapp_business_management`, `whatsapp_business_messaging`, `business_management`. Provide a screen recording of the CRM Embedded Signup flow and template sending. Submit only with your approval.
8. Switch the app to **Live** mode.

Until steps 1, 3, 7, and 8 are done, only people with a role on the Meta app can complete the flow (good for testing).

## Vercel environment variables (`cortex-backend-api`, Production)

| Name | Value |
|---|---|
| `META_APP_ID` | App ID (top of App Dashboard) |
| `META_APP_SECRET` | App secret (App settings → Basic). Also verifies webhook signatures. |
| `WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID` | Configuration ID from step 5 |
| `WHATSAPP_WEBHOOK_VERIFY_TOKEN` | Any long random string; same as step 6. If unset, the API falls back to `META_WEBHOOK_VERIFY_TOKEN` (already present on Vercel). |
| `META_GRAPH_VERSION` | Optional, default `v27.0` |

Redeploy the API after setting them. The CRM reads the app id and configuration id from `GET /v1/whatsapp/config`; no CRM variables are needed.

## Tenant requirements (shown in the UI)

- A Facebook account that is admin of the business, a WhatsApp Business Account (created in the flow if needed), and a phone number that can receive an SMS or voice code.
- **New number**: must not be active on WhatsApp or the WhatsApp Business app (or must be deleted from it first).
- **Coexistence**: existing WhatsApp Business app number, app updated, scan the QR code shown in the flow; chat history sharing is optional. The business keeps using the app; CortexFlow receives echoes of app-sent messages. Coexistence availability depends on Meta's supported countries and app version.
- A **payment method** in WhatsApp Manager for business-initiated (template) conversations.
- **Approved templates** in WhatsApp Manager for each message type they want sent.

## Production test (needs your approval before sending anything)

1. As an app admin, connect a test number from Integrations.
2. Confirm `whatsapp_accounts` has one row for the tenant and the CRM shows the business name and number.
3. Create and get approval for one template; map it to *Welcome a new lead*.
4. With approval, create a lead with your own WhatsApp number; confirm the message arrives and the Messages screen shows Sent → Delivered → Read.
5. Reply from your phone; confirm the reply appears in the conversation.
6. Reply "STOP"; confirm the next send is skipped as suppressed.
7. Disconnect; confirm status shows Not connected and sends are skipped.
