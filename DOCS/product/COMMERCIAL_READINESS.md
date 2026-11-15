# Commercial launch readiness

Updated 2026-11-15. Read with [FEATURE_STATUS.md](FEATURE_STATUS.md).

## Verdict

CortexFlow is ready for a **controlled paid pilot** (a handful of customers you onboard yourself), not for open self-serve launch. CRM, signup, onboarding, integrations, appointments, and usage are connected end to end and were previously verified on production with a QA workspace. The latest pass adds sidebar branding, Messages UX, calendar two-way sync, and Meta WhatsApp (MSG91 email-only). That work is in code + DB migration; it still needs a CRM/API deploy and your OAuth / MSG91 / Meta credentials before it is live.

Four things still stand between today and open launch:

1. **Calling has not run since the fail-closed release.** The voice VM is down and Telnyx balance is low. Nothing in the calling path from recent passes has been exercised on a real call.
2. **Payments are not live.** Razorpay code is written and signature-tested, but there is no Razorpay account, key, or price configured. Everyone starts on the 3-day trial.
3. **Messaging is not live.** Meta WhatsApp Cloud API and MSG91 email are implemented in code; production env still lacks `META_APP_ID` / `META_APP_SECRET` / `WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID` and all `MSG91_*` keys. No real sends have been run.
4. **Entitlements are not enforced.** Plans and trials are recorded and shown, but an expired trial does not yet lock features or stop calls.

## What is ready

| Area | State |
|---|---|
| Landing → signup | Plan choice from landing; pricing copy only claims shipped features |
| Signup | Works with Supabase email confirmation; details resume after confirm |
| Plans | 3-day trial (no payment) plus Starter, Growth, Enterprise |
| Workspace creation | One API transaction, idempotent, default team |
| CRM shell | Sidebar brand (logo ↔ favicon), tenant settings above logout, Messages chat UI, setup Minimize, Integrations logos |
| Appointments | List + calendar view; Google free/busy; two-way push sync (delete/move) in code |
| WhatsApp | Meta Embedded Signup + tenant-isolated Cloud API (not MSG91) |
| Email | MSG91-only adapter; guide in [../integrations/MSG91.md](../integrations/MSG91.md) |
| Data | Acme failed-call noise removed; usage counters corrected |
| Speed | API next to DB (Seoul); Usage ~2.4 s full reload |
| Security fixes | Cross-tenant appointments, open redirect, call visibility, unsigned Telnyx webhooks |

## What to do before open launch

1. **Deploy** this working tree (CRM + `cortex-backend-api`) so UI and WhatsApp/calendar routes are live.
2. Bring the voice VM up, top up Telnyx, run 10 test calls across answer / no answer / busy / booking.
3. Register Razorpay; set `RAZORPAY_*` on `cortex-backend-api`; webhook URL `https://cortex-backend-api.vercel.app/v1/billing/razorpay/webhook`.
4. Enforce entitlements when trial/period ends.
5. Configure MSG91 email (see guide) and Meta WhatsApp (see [../integrations/WHATSAPP_META.md](../integrations/WHATSAPP_META.md)). Ask before any real send or App Review submit.
6. Connect Google Calendar once on a real workspace; confirm create appears in both places and a Google delete cancels in CRM.
7. Meta App Review for Lead Ads (`leads_retrieval`, `pages_manage_metadata`) and WhatsApp (`whatsapp_business_management`, `whatsapp_business_messaging`, `business_management`).
8. Least-privilege database role for the API.
9. Terms, privacy, refund, and a DND/TRAI consent statement for outbound calls in India.

## Calling infrastructure: current path

```
Telnyx PSTN (µ-law 8 kHz) → WebSocket → Pipecat on GCP VM
  → Deepgram nova-3 / Flux (streaming STT) + Silero VAD
  → OpenAI gpt-4o-mini (streaming, function calls to the API for inventory)
  → ElevenLabs eleven_turbo_v2_5 (streaming TTS) → Telnyx
```

Latency, cost, quality, and self-hosted model recommendations from the prior readiness pass still apply (co-locate VM with DB, preload inventory, shorten end-of-turn, consider Sarvam TTS/STT, then optional vLLM). They are intentionally not repeated here so this file stays a launch checklist.

## Credentials still needed from you

| Provider | Status on Vercel (`cortex-backend-api`) | Action |
|---|---|---|
| Google Calendar | `GOOGLE_CLIENT_ID` / `SECRET` / `REDIRECT_URI` set | After deploy: Connect in Integrations once |
| Meta (Lead Ads + WhatsApp) | Only `META_WEBHOOK_VERIFY_TOKEN` set | Add `META_APP_ID`, `META_APP_SECRET`, `WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID`; optional dedicated `WHATSAPP_WEBHOOK_VERIFY_TOKEN` |
| MSG91 email | None set | Follow [../integrations/MSG91.md](../integrations/MSG91.md) |
| Razorpay | None set | Account + keys when you want paid plans |
| Telnyx / voice VM | URL/secret set; VM/balance weak | Ops, not code |
