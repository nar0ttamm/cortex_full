# Commercial launch readiness

Written 2026-11-15. Read with [FEATURE_STATUS.md](FEATURE_STATUS.md), which tracks each feature.

## Verdict

CortexFlow is ready for a **controlled paid pilot** (a handful of customers you onboard yourself), not for open self-serve launch. The CRM, signup, onboarding, integrations, appointments, and usage are connected end to end and were verified on production with a QA workspace. Four things stand between today and open launch:

1. **Calling has not run since the fail-closed release.** The voice VM is down and Telnyx balance is low. Nothing in the calling path changed in this pass has been exercised on a real call.
2. **Payments are not live.** Razorpay code is written and tested with signatures, but there is no Razorpay account, key, or price configured. Everyone starts on the 3-day trial.
3. **Messaging is not live.** MSG91 keys and approved WhatsApp templates are missing, so no email or WhatsApp can send.
4. **Entitlements are not enforced.** Plans and trials are recorded and shown, but an expired trial does not yet lock features or stop calls.

## What is ready

| Area | State |
|---|---|
| Landing → signup | Plan choice passes from the landing site; pricing copy now only claims shipped features |
| Signup | Works with Supabase email confirmation; details saved so setup resumes after confirming |
| Plans | 3-day trial (no payment) plus Starter, Growth, Enterprise; prices come from server env |
| Workspace creation | One transaction in the API, idempotent, default team |
| CRM | Grouped navigation, redesigned dashboard with correct call metrics, Calls, Usage, Appointments, Integrations, Plan & billing on brand tokens, light/dark logos |
| Data | Acme failed-call noise removed (118,255 calls, 118,241 queue rows, backed up in `archive`); usage counters corrected |
| Speed | API moved next to the database (Seoul); Usage loads in ~2.4 s on a full reload instead of 3–5 s |
| Security fixes | Cross-tenant appointment writes, open redirect, call visibility for executives, unsigned Telnyx webhooks |

## What to do before open launch

1. Bring the voice VM up, top up Telnyx, run 10 test calls across answer, no answer, busy, and booking. Confirm each lands in the CRM with the right outcome.
2. Register Razorpay, then set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and `RAZORPAY_PRICE_STARTER_PAISE` / `RAZORPAY_PRICE_GROWTH_PAISE` on `cortex-backend-api`. Add the webhook URL `https://cortex-backend-api.vercel.app/v1/billing/razorpay/webhook` with `payment.captured`, `payment.failed`, `order.paid`. Test in Razorpay test mode first.
3. Enforce entitlements: block `/v1/calls/start` and the queue when the trial or period has ended, and show a banner in the CRM.
4. Configure MSG91 and get WhatsApp templates approved.
5. Connect Google Calendar once on a real workspace and confirm an event appears.
6. Meta app review for `leads_retrieval` and `pages_manage_metadata`.
7. A least-privilege database role for the API (it still connects as the owner).
8. Terms, privacy policy, refund policy, and a DND/TRAI consent statement for outbound calls in India.

## Calling infrastructure: current path

```
Telnyx PSTN (µ-law 8 kHz) → WebSocket → Pipecat on GCP VM
  → Deepgram nova-3 / Flux (streaming STT) + Silero VAD
  → OpenAI gpt-4o-mini (streaming, function calls to the API for inventory)
  → ElevenLabs eleven_turbo_v2_5 (streaming TTS) → Telnyx
```

Fixes made in this pass: pooled HTTPS client for tool calls (no handshake per lookup), 3.5 s tool timeout with an honest fallback line instead of "nothing matched", memory writes off the speaking path, retrying result delivery, reporting no-answer/busy/failed calls that never reached the bot, hanging up calls whose media never starts, a short token instead of the whole brief in the stream URL, and rejecting Telnyx webhooks when the verification key is missing.

## Recommendations: latency

Rough per-turn budget today: STT final 150–300 ms, end-of-turn wait 600 ms, LLM first token 300–600 ms, TTS first audio 200–400 ms, network legs 100–200 ms. Target under 800 ms from the caller stopping to hearing a reply.

1. **Co-locate.** Put the voice VM, the API, and the database in one region. The database is in Seoul and the API now is too; the VM was in Mumbai. Either move the VM to `asia-northeast3` (Seoul) or move Supabase to Mumbai and the API to `bom1`. Mumbai is better for Indian callers: Telnyx media, VM, API, and database all in India saves ~100 ms per tool call and per DB read.
2. **Preload inventory into the prompt.** The call brief already carries `initial_products`. Include the top 10–20 units with prices so most questions need no tool call. Keep the tool only for filters the brief does not cover.
3. **Cut end-of-turn wait.** Use Deepgram Flux end-of-turn or a semantic turn detector (Pipecat smart-turn) and lower the speech timeout from 0.6 s to 0.3–0.4 s with a confidence gate.
4. **Speculative replies.** Start the LLM on interim transcripts and discard if the final differs (Pipecat supports interim handling); filler phrases ("ji, ek second") while a tool runs.
5. **TTS.** ElevenLabs Flash v2.5 is lower latency than Turbo; or Cartesia Sonic, which streams the first audio in under 100 ms. Keep µ-law 8 kHz output to avoid resampling.
6. **Warm connections.** Keep OpenAI, Deepgram, and ElevenLabs sockets warm before answer (open on `call.initiated`, not `call.answered`).

## Recommendations: cost

Per connected minute today is roughly: Telnyx India outbound ₹1.5–2.5, Deepgram ₹0.4–0.6, gpt-4o-mini ₹0.1–0.3, ElevenLabs ₹2–6 (the largest line). Options:

- Replace ElevenLabs with **Sarvam Bulbul** (Indian voices, Hindi/Hinglish, much cheaper) or Cartesia; keep ElevenLabs for premium tenants.
- **Sarvam Saarika** or Deepgram for STT; Sarvam handles code-mixed Hindi-English well.
- Cache the greeting and common lines as pre-rendered audio.
- Hang up early on voicemail with a cheap AMD that runs after the stream starts (Pipecat-side, not Telnyx premium AMD, which broke inbound audio).
- Use a self-hosted model (below) once volume justifies a GPU.

## Recommendations: conversation quality (Sarvam / Vapi level)

1. **One persona prompt per tenant**, short, with example turns in Hinglish, not a long rules list.
2. **Structured state**: track slots (budget, location, BHK, timeline, visit day) in code and inject a compact summary each turn, instead of relying on the model to remember.
3. **Barge-in tuning**: stop TTS within 150 ms of the caller speaking; resume naturally.
4. **Backchannels and fillers** ("haan ji", "achha") generated locally, not by the LLM.
5. **Evaluation loop**: score every call (booked, objection handled, talk ratio, interruptions) from `call_analytics`, review the worst 10 weekly, and update prompts.
6. **Pronunciation dictionary** for project and locality names in TTS.

## Replacing OpenAI with your own model

### Concepts to learn

- Transformer basics, tokenization, context windows, KV cache.
- Inference serving: **vLLM** or **SGLang** (continuous batching, paged attention), quantization (AWQ, GPTQ, FP8), speculative decoding.
- Function calling with open models (JSON schema-constrained decoding, e.g. `guided_json` in vLLM).
- Fine-tuning: supervised fine-tuning (SFT), **LoRA/QLoRA**, preference tuning (DPO), evaluation sets.
- Latency metrics: time to first token (TTFT), tokens per second, p95 under concurrency.
- GPU sizing and cost: an 8B model in FP8 serves dozens of concurrent calls on one L4/A10G; 70B needs H100-class.

### Steps

1. **Pick a base model** that handles Hindi/Hinglish and tool calls: Llama 3.1/3.3 8B Instruct, Qwen 2.5 7B/14B Instruct, or Sarvam-M / Sarvam-1 for Indic language strength.
2. **Serve it** with vLLM behind an OpenAI-compatible endpoint (`/v1/chat/completions`). Pipecat's `OpenAILLMService` accepts a `base_url`, so the bot changes only its base URL and model name.
3. **Benchmark** TTFT and quality against gpt-4o-mini on 200 recorded call transcripts.
4. **Build a dataset** from your own calls: anonymised transcripts of good calls, corrected bad turns, and tool-call examples (search inventory, book visit, end call). 2–5k high-quality turns is enough to start.
5. **Fine-tune with LoRA** (Unsloth or Axolotl on one A100 for a few hours). Train on persona, Hinglish style, and tool-call format.
6. **Preference tune (DPO)** on pairs of better/worse replies from review.
7. **Evaluate** offline (tool-call accuracy, booking rate on simulated callers) and then A/B on 10% of live calls.
8. **Operate**: autoscale GPU nodes in the same region as the voice VM, keep OpenAI as an automatic fallback when the GPU pool is saturated or unhealthy.

### When it pays off

Self-hosting beats gpt-4o-mini on cost only at sustained volume (roughly thousands of call-minutes per day); its real benefits are lower latency in-region, data control, and a voice that sounds like your brand. Start with prompt and state improvements, then TTS/STT swaps, then the model.
