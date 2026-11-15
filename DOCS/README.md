# CortexFlow documentation

Start with **[product/FEATURE_STATUS.md](product/FEATURE_STATUS.md)**. It is the only current status document.

| Folder | What it holds |
|---|---|
| [product/](product/) | [FEATURE_STATUS.md](product/FEATURE_STATUS.md) (authoritative checklist), [COMMERCIAL_READINESS.md](product/COMMERCIAL_READINESS.md) (launch readiness and infra recommendations), [CLIENT_OVERVIEW.md](product/CLIENT_OVERVIEW.md) |
| [architecture/](architecture/) | [SYSTEM_ARCHITECTURE.md](architecture/SYSTEM_ARCHITECTURE.md), [API_REFERENCE.md](architecture/API_REFERENCE.md), [DATABASE_SCHEMA.md](architecture/DATABASE_SCHEMA.md), [ARCHITECTURE_RECOMMENDATIONS.md](architecture/ARCHITECTURE_RECOMMENDATIONS.md) |
| [integrations/](integrations/) | [INTEGRATIONS.md](integrations/INTEGRATIONS.md) (lead sources, Meta, Google Ads, Google Calendar), [WHATSAPP_META.md](integrations/WHATSAPP_META.md) (WhatsApp Cloud API setup and approvals), [MSG91.md](integrations/MSG91.md) (email setup) |
| [operations/](operations/) | [DEPLOYMENT.md](operations/DEPLOYMENT.md), [ENVIRONMENT_VARIABLES.md](operations/ENVIRONMENT_VARIABLES.md), [MIGRATIONS.md](operations/MIGRATIONS.md), [PERFORMANCE.md](operations/PERFORMANCE.md), [ROLLBACK.md](operations/ROLLBACK.md), [COST_FORECAST.md](operations/COST_FORECAST.md) |
| [security/](security/) | [SECURITY.md](security/SECURITY.md) (current controls), [SECURITY_REVIEW.md](security/SECURITY_REVIEW.md) (10 Nov inspection record) |
| [archive/](archive/) | Earlier audits, status reports, research, and docs that describe the old LiveKit/Twilio/Resend stack. Kept for history; do not treat as current. |

## Repository at a glance

- `crm/` — Next.js CRM, Vercel project `crm`, https://crm.cortexflow.in
- `landing/` — Next.js marketing site, Vercel project `landing`, https://www.cortexflow.in
- `backend/` — Express API, Vercel project `cortex-backend-api` (region `icn1`, next to the Supabase database in Seoul), https://cortex-backend-api.vercel.app
- `pipecat-server/` — voice service on a GCP VM (Telnyx → Pipecat → Deepgram → OpenAI → ElevenLabs). Not deployed from this repo.

Pushing `main` deploys all three Vercel projects. Automatic calling and demo calls are off unless `CALL_QUEUE_ENABLED` / `DEMO_CALLS_ENABLED` are exactly `true` on the API; `/health` reports both.

## Development

- Backend tests: `cd backend; node --test (Get-ChildItem tests -Filter *.test.js | % FullName)` on PowerShell, or `node --test tests/*.test.js` elsewhere.
- CRM: `cd crm; npx tsc --noEmit; npx next build`. `next lint` fails on a pre-existing ESLint options error (`useEslintrc`, `extensions`); not yet fixed.
- Migrations: add a file to `backend/migrations/` and record it in [operations/MIGRATIONS.md](operations/MIGRATIONS.md).
