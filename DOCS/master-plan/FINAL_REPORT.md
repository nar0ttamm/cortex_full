# Final report

Branch `master-build`, commit `fd16347`. Started from `651b9a7` on `main` (plus local commit `72cf12c`, which set the API region to `bom1`). The old Supabase project was read and not written. `CALL_QUEUE_ENABLED` was not set. No phone call, WhatsApp, or email was sent.

## Done

- Plan documents, locked decisions, manual steps, decisions log, progress, known issues.
- `evals/scenarios/scenarios.json`: 33 scenarios, extracted from the prompt.
- Offline eval harness (`python evals/run_eval.py`, exit 0). Live model runs were not executed because `OPENAI_API_KEY` is not set. Baseline report: `evals/reports/baseline/summary.md`.
- Agent prompt composer: the denial lines are gone. The honesty rule is present. Industry module keeps 2BHK questions off non-real-estate briefs. `company_instructions` is included. Pytest: 11 passed in `pipecat-server/tests`.
- Machine, voicemail, and unreachable classifiers. Speech normalizer and grounding guard modules.
- Voice `/health` no longer returns the phone number. It returns contract, build SHA, ready, draining, active calls. `POST /voice/prepare` and `POST /voice/drain` exist.
- Dockerfile. `deploy.sh` was not removed. Deploy workflow is `workflow_dispatch` only.
- API: `CALLING_MODE` removed. Outside-window dials need `confirm_outside_window` and write an audit row. The lead page asks before retrying. Circuit breaker with tests. Stuck-call and retention endpoints. Only `queued` and `retry_scheduled` are dialable (test). Trial is 7 days. Trial user limit is 25. Billing shows “Contact us to start” when Razorpay is not configured. Secrets compared with `timingSafeEqual`. CORS no longer allows every `*.vercel.app`. Missing role on user create fails closed. Emergency stop requires the text `STOP CALLING`. Conversion query uses the same lead visibility as the rest of the lead API. Pre-call WhatsApp line is “Our team at {company} will call you shortly”. Pool default is 4 connections and a 10 second idle timeout.
- Backend tests: 88 passed.
- Inventory of the live database in `DOCS/operations/SCHEMA_INVENTORY.md`. The 118k failed rows are already gone. Additive migration file is not applied anywhere.

## Not done

P1 create, copy, and cutover. `pg_cron` installation. Full P4 booking and WhatsApp automation. P5 hierarchy UI and username login. P6 performance endpoint and seed. P7 navigation rebuild. P8 alerts and PWA. P9 `/admin`. P10 try-the-agent. P11 landing and legal pages. A live 3-run eval. These are listed in `DOCS/product/KNOWN_GAPS.md` and left unchecked in `PLAN.md`.

## Still blocked on you

M1 through M14 in `DOCS/master-plan/MANUAL_STEPS.md`. Nothing in that list was completed by this session except that the Supabase MCP was already connected to the current project (read-only use).

## Checks

- `node --test tests/*.test.js` in `backend`: 88 passed.
- `python -m pytest tests -q` in `pipecat-server`: 11 passed (run during the voice change).
- CRM `tsc` was not run in this session.
- No production env change. No merge to `main`.

---

## Update 2026-12-08 — landing + remaining unblocked work

### Scenarios
Still **offline only**. `python evals/run_eval.py` validates prompt honesty rules and that each selected scenario has `id` + `assertions`. Live simulator / 3× runs / LLM judge stay off without `OPENAI_API_KEY` spend.

### Shipped this update
- **P11:** Landing rebuilt on existing theme — pricing hidden; Try the agent hero; lead→call→visit animation; languages; security; FAQ; request-a-demo (no dial); SEO sitemap/robots/JSON-LD; `/resources`; legal draft banner; `/try-agent` text chat with voice disabled by default.
- **P10:** CRM sandbox chat (`POST /v1/agent/sandbox/chat`) + landing fictional chat; Test call / browser voice disabled.
- **P7 leftovers:** Conversation tab on lead; messages redirect; Add leads menu; glossary; walkthrough; PWA install prompt.
- **P6.2:** `GET /v1/dashboard/summary`.
- Backend tests: **106** passed. CRM `tsc` clean. Landing `next build` export succeeded.

### Update — platform admin + landing polish
- Pricing section restored with stronger cards; placeholder “fictional” copy cleaned; more hero/orbit/metrics visuals.
- **Admin:** `https://cortexflow.in/admin` (landing) with Supabase auth. CRM `/admin` and `/platform` redirect out. Backend `GET /v1/platform/overview` added. Landing env: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_BACKEND_URL`.
- Access: sign in with a Supabase user whose email is in backend `PLATFORM_ADMIN_EMAILS` (owner: `trinitxsolutions@gmail.com`). Add `https://cortexflow.in/**` to Supabase Auth redirect URLs if login cookies fail.

### Still open
Google Cloud voice host, live eval tune loop, Turnstile voice demo ON, queue enabled, full P5 credentials/org-chart, full P8 notify channels, deep P9 cost metering / number inventory / support inbox UI, lawyer/native review.
