# Part G — The voice stack

Commit `651b9a7b263482f024e7ef1603e5b6035e66f221`. Source: `pipecat-server/bot.py`, `pipecat-server/server.py`, `pipecat-server/requirements.txt`, `pipecat-server/deploy.sh`.

## Versions and settings

| Piece | Value | Where set |
|---|---|---|
| Framework | `pipecat-ai[deepgram,elevenlabs,openai,silero]==0.0.108` | `requirements.txt` |
| Web | FastAPI `>=0.115`, uvicorn `>=0.30` | `requirements.txt` |
| STT default | Deepgram `nova-3-general`, `language=multi`, `encoding=linear16`, sample rate 8000, 1 channel, interim results, smart_format, punctuate, `endpointing=100` ms | `bot.py` `_build_stt_and_turn` |
| STT alternate | `STT_MODE=flux` (default is `nova`). Model `flux-general-multi`, `eot_threshold=0.7`, 16000 Hz, `ExternalUserTurnStrategies` | same, env `STT_MODE` |
| Turn end (nova) | `SpeechTimeoutUserTurnStopStrategy(user_speech_timeout=0.6)` | `bot.py` |
| VAD | Silero. confidence 0.7, start_secs 0.2, stop_secs 0.2, min_volume 0.5. Used for barge-in. Comment says turn-taking itself is the speech-timeout or Flux, not Silero stop alone. | `bot.py` `VADParams` |
| Idle | `IDLE_TIMEOUT_S` default 8. `IDLE_MAX_PROMPTS` default 2. | `bot.py` |
| LLM | `OpenAILLMService`, `OPENAI_MODEL` default `gpt-4o-mini` | `bot.py` |
| TTS | ElevenLabs. Model `ELEVENLABS_MODEL` default `eleven_turbo_v2_5`. Voice: agent `voice_id`, else `ELEVENLABS_VOICE_ID`, else `Ukfq9vQ0QNLZ4MGK0Uxc` | `bot.py` |
| Tool timeout | `TOOL_TIMEOUT_S` default 3.5 | `bot.py` |
| Max call | `MAX_CALL_DURATION_S` default 300 | `bot.py` `MAX_CALL_S` |
| Farewell | `FAREWELL_TEXT` default “Theek hai, aapka samay dene ke liye shukriya. Aapka din shubh ho!” | `bot.py` |
| Concurrent on the VM | `MAX_CONCURRENT_CALLS` default 4 | `server.py` (audit). API worker default is 3. |
| Backend URL the bot calls | `BACKEND_URL` default `https://cortex-backend-api.vercel.app` | `bot.py` |

`.env.example` was reported to mention `DEEPGRAM_MODEL`, `DEEPGRAM_LANGUAGE`, and `SILENCE_HANGUP_S`. `bot.py` does not read those names. It uses `IDLE_TIMEOUT_S` and the hardcoded Deepgram options. **INFERRED** from the voice audit of `.env.example`; the example file was not opened in this pass.

## Audio path

```
Phone
  → Telnyx
  → WebSocket JSON, base64 µ-law (PCMU)
  → TelnyxFrameSerializer inbound_encoding PCMU, outbound from the Telnyx handshake (default PCMU)
  → Pipecat transport, add_wav_header False
  → STT at 8000 Hz (nova) or 16000 Hz (flux)
  → LLM (text)
  → ElevenLabs TTS
  → audio_out_sample_rate 8000
  → Telnyx bidirectional RTP, codec PCMU, target legs "self"
  → caller
```

Stream start (`server.py` `_start_streaming`): `stream_track=inbound_track`, `stream_bidirectional_mode=rtp`, `stream_bidirectional_codec=PCMU`, `stream_bidirectional_target_legs=self`. The comment says the Telnyx default `opposite` would play bot audio into a missing second leg and the caller would hear silence.

Who resamples ElevenLabs output to 8 kHz is inside Pipecat. **UNKNOWN** beyond `audio_out_sample_rate=8000`.

## Latency

`PipelineTask` sets `enable_metrics=True`. Nothing in `bot.py` posts those metrics to `/v1/calls/tools/log-analytics`. The columns `call_analytics.latency` and `state_timeline` therefore stay empty on this path. **VERIFIED** the tool is not registered in the bot handler list.

What is stored: transcript text, a monotonic timestamp on segments, duration on the result POST. No time-to-first-token, time-to-first-audio, or per-turn latency in the CRM.

The greeting is a `TTSSpeakFrame`, skipping an LLM round trip for the first sentence (comment in `bot.py` near the end of the bot function; the speak call sits after the handlers). **INFERRED** the exact line number from the voice audit; the greeting-before-LLM intent is in the `build_greeting` docstring and the pipeline order.

## Language

| Layer | Behavior |
|---|---|
| Choice of call language | `agent_profiles.default_language` and `languages`, else hinglish. Not detected from the lead’s city. |
| STT | One model for the whole call. `multi` / `flux-general-multi`. Not a single fixed language. Not a language switch of the recogniser mid-call. |
| TTS | One `voice_id` for the whole call. No code swaps model or voice when the lead changes language. |
| LLM | Prompt says follow the caller’s mix, and a second block forces “Default Hindi/Hinglish”. |
| After the call | `_normalize_transcript` may translate Devanagari-looking text to English for the CRM. The caller is not told. |

## Voicemail, hang-up, duration

- Answering-machine detection is set to `disabled` on the Telnyx create-call body, on purpose, because AMD delayed the media stream and broke inbound audio (`server.py` `_make_telnyx_call` comment).
- Hang-up: `TelnyxFrameSerializer` with default `auto_hang_up` on End/Cancel frames (`bot.py`). If streaming fails to start after answer, the server hangs up and reports `technical_failure`.
- Max duration default 300 seconds, then farewell, then a forced cancel if the pipeline does not stop.
- Silence: two re-prompts then end. Not a carrier AMD event.
- Wrong-number and “hello you have reached” are not classified in code.

## Warm transfer

1. Model calls `request_transfer`.
2. API: lead must have `assigned_to`. That profile must be `available`, `last_heartbeat_at` within 45 seconds, have a phone, and not be marked busy on another transfer (`callTools.js`, `presence.js`).
3. Row in `call_transfers`. Presence marked busy for about 2 minutes (audit).
4. Bot `POST https://api.telnyx.com/v2/calls/{call_control_id}/actions/transfer` with `to` = that phone and `timeout_secs: 8`.
5. `server.py` `note_transfer` waits for webhook `call.bridged`.
6. Bot waits 8 seconds. Timeout → `transfer-result` status `no_answer` and the model is told to apologise and offer a callback.
7. HTTP error or exception → status `failed`.
8. If the assignee is off (sidebar default, or heartbeat older than 45s), the tool returns not available and a `lead_tasks` row `transfer_failed` is written. The caller stays on the line with the bot.

The sidebar control does not load server state, so a rep can appear Off in the UI while the server still has them available, or the reverse after a refresh. Part B.

## Errors inside a call

| Failure | Behavior |
|---|---|
| WebSocket handshake cannot be parsed | `notify_backend` outcome `technical_failure`, “Media stream did not start…” if call, lead, and tenant ids exist (`bot.py` lines 628–641). |
| Tool HTTP not ok | Spoken fallback strings in each handler. Lookup collapses to “not found”. |
| `book_appointment` | Cannot fail against the CRM. It only sets memory. The later result POST can still fail to insert the appointment. The model was already told it was saved. |
| Pipeline exception | `logger.warning` (audit of the `task.run` catch). No second provider. |
| STT, TTS, or LLM timeout mid-utterance | No handler in `bot.py` beyond Pipecat’s own. User-visible result is **UNKNOWN**. |
| Voice HTTP down before accept | API marks `calls.status = failed`. Dashboard “system failure”. |

## GCP machine: what the repo knows

| Item | In repo | Unknown |
|---|---|---|
| Deploy | `deploy.sh` rsync to `cortexflowagent@34.180.6.84:/opt/cortex-pipecat`, venv, pip, PM2 name `cortex-pipecat`. SSH key `$HOME/.ssh/id_ed25519`. | Whether anyone has run it for this commit. |
| Process | `python server.py` via PM2. Port `PORT` or 5000. Host `0.0.0.0`. | PID, uptime, which commit is on disk. |
| TLS | Domain default `34-180-6-84.nip.io`. nginx file in the folder. | Certificate expiry, firewall. |
| Health | `GET /health` returns flags for Telnyx, ElevenLabs, Deepgram, OpenAI, voice secret, and the configured phone number and domain. No auth on that route in `server.py`. | Whether port 443 or 5000 is public. |
| Autoscaling | None. One VM, one process, in-process `MAX_CONCURRENT_CALLS`. | Machine type. Docs mention e2-medium and `asia-south1-a` in `DOCS/architecture/SYSTEM_ARCHITECTURE.md`. That was not checked against GCP. **UNKNOWN**. |
| Sync with `main` | None. A Vercel deploy does not touch this host. | — |
| Container | No Dockerfile in `pipecat-server/`. | — |

`GET /health` includes `phone_number: TELNYX_PHONE_NUMBER`. If that URL is reachable, it publishes the caller ID. **VERIFIED** the response shape. **UNKNOWN** exposure.

Hardcoded fallbacks in `server.py`: `TELNYX_PHONE_NUMBER` defaults to a `+1` number; `TELNYX_CC_APP_ID` defaults to a numeric id. Real env values on the VM override them. Those live values are **UNKNOWN**.

## Telephony

Provider is Telnyx, not Exotel. `backend/server.js` still comments that URL-encoded bodies are “required for Exotel”. The live dial path does not post to Exotel. `CALLING_MODE` is unused by `startOutboundCall`.

Place a call:

1. API `POST {VOICE_SERVICE_URL}/voice/start-call` with `x-voice-secret`, phone, name, `call_brief`.
2. `server.py` normalises 10-digit numbers to `+91`.
3. `POST https://api.telnyx.com/v2/calls` with `connection_id`, `to`, `from`, `webhook_url`, AMD disabled.
4. Webhook Ed25519 using `TELNYX_PUBLIC_KEY`. `TELNYX_WEBHOOK_ENFORCE` defaults on. Replay window `WEBHOOK_TOLERANCE_S` 300.
5. On `call.answered`, `streaming_start` to `wss://{SERVER_DOMAIN}/ws?token=...`.

Caller ID is `TELNYX_PHONE_NUMBER` only. No per-tenant number in this code. No purchase-number API.

**What would have to change for an Indian origination provider:**

- Replace Telnyx create-call, streaming_start, transfer, and hang-up with that provider’s API.
- Replace `TelnyxFrameSerializer` and the PCMU JSON media protocol if the provider’s stream is different (Exotel/Knowlarity-style raw audio, or SIP).
- Replace Ed25519 webhook verification.
- Stop assuming one global `+1` or `+91` CLI. India promotional vs service series, DLT registration, and CLI ownership are not represented.
- `+91` normalisation of 10-digit CRM phones can stay.
- AMD is off; a new provider’s machine detection would be a new product decision, not a flag flip.
- The bot’s transfer uses Telnyx `actions/transfer` with an 8-second timeout. An Indian SIP REFER or a second outbound leg would be new code.
