# Environment variables

Names only. Values live in Vercel project settings (encrypted). Never commit values.

## `cortex-backend-api` (Express API)

| Name | Purpose |
|---|---|
| `DATABASE_URL` | Postgres via Supabase session pooler (port 5432). TLS uses `backend/certs/prod-ca-2021.crt`. |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Token verification and admin user creation. |
| `ENCRYPTION_KEY` | Seals integration credentials and OAuth tokens; signs OAuth state. |
| `CRM_URL`, `BACKEND_URL` | OAuth redirects and webhook URLs shown in the CRM. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | Google Calendar OAuth. Redirect is `https://cortex-backend-api.vercel.app/v1/google-calendar/callback`. Set 2026-11-11. The same client also starts tenant Gmail connect once the consent screen includes `gmail.send` and the email redirect below is allowed. |
| `GOOGLE_EMAIL_REDIRECT_URI` | Optional. Defaults to `{BACKEND_URL}/v1/email/mailboxes/gmail/callback`. |
| `MICROSOFT_CLIENT_ID`, `MICROSOFT_CLIENT_SECRET`, `MICROSOFT_EMAIL_REDIRECT_URI` | Tenant Outlook connect. Redirect defaults to `{BACKEND_URL}/v1/email/mailboxes/outlook/callback`. **Not set yet.** |
| `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` | Meta Lead Ads and WhatsApp Embedded Signup; the secret also verifies Meta webhooks. **Not set yet.** |
| `WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID`, `WHATSAPP_WEBHOOK_VERIFY_TOKEN`, `META_GRAPH_VERSION` | WhatsApp Cloud API. See [../integrations/WHATSAPP_META.md](../integrations/WHATSAPP_META.md). Config id **not set yet**. Verify token falls back to `META_WEBHOOK_VERIFY_TOKEN` if unset. |
| `VOICE_SERVICE_URL`, `VOICE_SECRET` | Voice VM. |
| `CRON_SECRET`, `ADMIN_TOKEN` | Internal routes. |
| `OPENAI_API_KEY` | Lead intent extraction. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Billing. **Not set**; paid plans stay unavailable. |
| `RAZORPAY_PRICE_STARTER_PAISE`, `RAZORPAY_PRICE_GROWTH_PAISE` | Price per 30 days in paise. A plan is purchasable only when its price is set. |
| `MSG91_AUTH_KEY`, `MSG91_EMAIL_DOMAIN`, `MSG91_EMAIL_FROM`, `MSG91_EMAIL_FROM_NAME`, `MSG91_EMAIL_REPLY_TO`, `MSG91_EMAIL_TEMPLATES`, `MSG91_WEBHOOK_SECRET` | Email only. See [../integrations/MSG91.md](../integrations/MSG91.md). Domain, from, reply-to, template slugs, webhook secret, and `MSG91_AUTH_KEY` (authkey CortexFlowAPI, no IP restriction) are set on `cortex-backend-api` Production. The key is sensitive and is not stored in this repo. Email stays queued until a real delivery test; do not treat a 200 from MSG91 as delivered. `MSG91_WHATSAPP_*` is no longer read. |
| `CALL_QUEUE_ENABLED`, `DEMO_CALLS_ENABLED` | **Leave unset.** Calling runs only when exactly `true`. |
| `DATABASE_SSL_REJECT_UNAUTHORIZED` | **Leave unset.** |

## `crm` (Next.js)

| Name | Purpose |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser auth. |
| `NEXT_PUBLIC_API_URL` | Express API base URL. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only, used by `lib/auth.ts` tenant lookup. Workspace, setup, and onboarding now go through the API instead. |

Legacy CRM variables that nothing reads any more: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `GOOGLE_SHEET_ID`, `CRM_PASSWORD`, `NEXT_PUBLIC_ENABLE_DUAL_WRITE`, `NEXT_PUBLIC_USE_SUPABASE_PRIMARY`, `RESEND_API_KEY`. Removing them is a production settings change and awaits approval.
