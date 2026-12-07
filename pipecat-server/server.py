"""
CortexFlow Pipecat Server — Telnyx + Deepgram + OpenAI + ElevenLabs
====================================================================
Replaces: voice-service (Node.js) + LiveKit agent (Python) + FreeSWITCH (Docker)

Routes:
  POST /voice/start-call   — CRM backend calls this (backward compat with old voice-service)
  POST /telnyx-webhook     — Telnyx Call Control events (call.answered → start streaming)
  WS   /ws                 — Telnyx streams audio here; Pipecat bot runs here
  GET  /health             — Health check

Flow:
  CRM → POST /voice/start-call
      → Telnyx v2 Calls API (Call Control App) → dials recipient
      → call.answered webhook hits POST /telnyx-webhook
      → we call streaming_start → Telnyx opens WSS /ws
      → Pipecat bot runs conversation
      → Call ends → bot summarises + notifies backend
"""

import asyncio
import base64
import hmac
import json
import os
import time
import urllib.parse
import uuid
from contextlib import asynccontextmanager

import aiohttp
import uvicorn
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Query, Request, WebSocket
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from loguru import logger
from nacl.exceptions import BadSignatureError
from nacl.signing import VerifyKey

load_dotenv(override=True)

# ── Config ────────────────────────────────────────────────────────────────────
TELNYX_API_KEY     = os.getenv("TELNYX_API_KEY", "")
TELNYX_PHONE_NUMBER = os.getenv("TELNYX_PHONE_NUMBER", "+14355009976")

# Call Control App ID (for outbound calls via v2 API)
TELNYX_CC_APP_ID   = os.getenv("TELNYX_CC_APP_ID", "2977430545744528899")

# Public domain — nginx terminates TLS and proxies to port 5000
SERVER_DOMAIN      = os.getenv("SERVER_DOMAIN", "34-180-6-84.nip.io")
SERVER_PORT        = int(os.getenv("PORT", "5000"))

# Shared secret — the CRM backend sends this as the `x-voice-secret` header on
# every /voice/start-call request. Without it, anyone who finds this endpoint
# could make us place Telnyx calls (toll fraud). Must match VOICE_SECRET on the
# Vercel backend.
VOICE_SECRET       = os.getenv("VOICE_SECRET", "")

# Telnyx signs every webhook with Ed25519. We verify the signature so nobody can
# spoof call events (e.g. fake call.answered to trigger streams). Public key is
# fetched from Telnyx (GET /v2/public_key) and stored in TELNYX_PUBLIC_KEY.
TELNYX_PUBLIC_KEY  = os.getenv("TELNYX_PUBLIC_KEY", "")
# Kill-switch: set to "false" to log signature results without rejecting (use
# only if a deploy unexpectedly starts 403-ing valid Telnyx webhooks).
TELNYX_WEBHOOK_ENFORCE = os.getenv("TELNYX_WEBHOOK_ENFORCE", "true").lower() != "false"
# Reject webhooks whose signed timestamp is older than this (replay protection).
WEBHOOK_TOLERANCE_S = 300

_telnyx_verify_key: VerifyKey | None = None
if TELNYX_PUBLIC_KEY:
    try:
        _telnyx_verify_key = VerifyKey(base64.b64decode(TELNYX_PUBLIC_KEY))
    except Exception as exc:  # noqa: BLE001
        logger.error(f"[server] invalid TELNYX_PUBLIC_KEY — webhook verification disabled: {exc}")

# In-memory store: call_control_id → call body dict
_pending_calls: dict[str, dict] = {}
# Recent webhook keys so Telnyx retries do not start a second stream.
_seen_webhooks: set[str] = set()
# Warm-transfer waits. The bot registers an Event; a bridged webhook sets it.
_transfers: dict[str, dict] = {}


def note_transfer(call_control_id: str, transfer_id: str, tenant_id: str) -> asyncio.Event:
    event = asyncio.Event()
    _transfers[call_control_id] = {"transfer_id": transfer_id, "tenant_id": tenant_id, "event": event, "status": "ringing"}
    return event

# call_control_ids whose media stream has already been started — guards
# _begin_stream against being run twice for the same call.
_streaming_started: set[str] = set()

# Short random token → call body. The stream URL carries only the token, so a
# large call brief (products, history) never hits URL length limits.
_stream_bodies: dict[str, dict] = {}

# Telnyx hangup causes for calls that ended before the media stream began.
_UNANSWERED_OUTCOME = {
    "timeout": "no_answer",
    "no_answer": "no_answer",
    "originator_cancel": "no_answer",
    "user_busy": "user_busy",
    "busy": "user_busy",
    "call_rejected": "no_answer",
    "unallocated_number": "dial_failed",
    "invalid_number_format": "dial_failed",
    "destination_out_of_order": "dial_failed",
}

# Hard cap on simultaneous in-progress calls. On this VM the CPU-bound VAD /
# turn-detection inference per call is the bottleneck — exceeding the cap
# degrades audio for ALL active calls (cascading failure), so we refuse new
# calls past the cap instead. Tune to VM size and your TTS/STT plan concurrency.
MAX_CONCURRENT_CALLS = int(os.getenv("MAX_CONCURRENT_CALLS", "4"))
# Number of live media-stream (WebSocket) sessions currently running.
_active_calls = 0

VOICE_CONTRACT_VERSION = int(os.getenv("VOICE_CONTRACT_VERSION", "1"))
GIT_SHA = os.getenv("GIT_SHA", "unknown")
_server_ready = True
_draining = False

# Pre-load the Pipecat bot + heavy deps at IMPORT time (server startup), not
# lazily on the first WebSocket. Importing pipecat (transformers/onnx) takes
# several seconds and, if done inside the call path, blocks the asyncio event
# loop long enough for Telnyx media streaming to time out (error 90046).
from bot import bot as run_pipecat_bot                       # noqa: E402
from bot import report_open_calls_failed                     # noqa: E402
from pipecat.runner.types import WebSocketRunnerArguments    # noqa: E402


# ── Helpers ───────────────────────────────────────────────────────────────────

def _encode_body(data: dict) -> str:
    raw = json.dumps(data, separators=(",", ":"))
    b64 = base64.b64encode(raw.encode()).decode()
    return urllib.parse.quote(b64, safe="")


def _decode_body(encoded: str) -> dict:
    try:
        url_decoded = urllib.parse.unquote(encoded)
        return json.loads(base64.b64decode(url_decoded).decode())
    except Exception as exc:
        logger.warning(f"[server] Failed to decode body param: {exc}")
        return {}


def _verify_telnyx_webhook(raw_body: bytes, signature_b64: str, timestamp: str) -> bool:
    """Verify a Telnyx webhook's Ed25519 signature over `timestamp|raw_body`."""
    if _telnyx_verify_key is None:
        # Fail closed: without the key anyone could forge call.answered events.
        logger.error("[server] TELNYX_PUBLIC_KEY not set — webhook cannot be verified")
        return False
    if not signature_b64 or not timestamp:
        logger.warning("[server] webhook missing signature/timestamp header")
        return False
    try:
        if abs(time.time() - int(timestamp)) > WEBHOOK_TOLERANCE_S:
            logger.warning("[server] webhook timestamp outside tolerance — possible replay")
            return False
        signed = timestamp.encode() + b"|" + raw_body
        _telnyx_verify_key.verify(signed, base64.b64decode(signature_b64))
        return True
    except (BadSignatureError, ValueError) as exc:
        logger.warning(f"[server] webhook signature INVALID: {exc}")
        return False


async def _make_telnyx_call(
    session: aiohttp.ClientSession,
    to_number: str,
    from_number: str,
    webhook_url: str,
) -> dict:
    """Initiate outbound call via Telnyx v2 Calls API using Call Control App."""
    if not TELNYX_API_KEY:
        raise ValueError("TELNYX_API_KEY is not set")

    headers = {
        "Authorization": f"Bearer {TELNYX_API_KEY}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    data = {
        "connection_id": TELNYX_CC_APP_ID,
        "to":            to_number,
        "from":          from_number,
        "webhook_url":   webhook_url,
        # AMD intentionally disabled: premium AMD holds/analyzes the media for the
        # first few seconds, which conflicts with starting the bidirectional media
        # stream immediately on answer and breaks the inbound (caller) audio track.
        # Instant greeting + working two-way audio matters more than voicemail
        # detection here.
        "answering_machine_detection": "disabled",
    }

    async with session.post(
        "https://api.telnyx.com/v2/calls",
        headers=headers,
        json=data,
    ) as resp:
        text = await resp.text()
        if resp.status not in (200, 201):
            raise Exception(f"Telnyx API error ({resp.status}): {text}")
        try:
            return await resp.json()
        except Exception:
            return {"raw": text}


async def _start_streaming(
    session: aiohttp.ClientSession,
    call_control_id: str,
    stream_url: str,
) -> None:
    """Tell Telnyx to start bidirectional media streaming to our WebSocket."""
    headers = {
        "Authorization": f"Bearer {TELNYX_API_KEY}",
        "Content-Type": "application/json",
    }
    data = {
        "stream_url":                       stream_url,
        "stream_track":                     "inbound_track",
        "stream_bidirectional_mode":        "rtp",
        "stream_bidirectional_codec":       "PCMU",
        # CRITICAL: default is "opposite", which on a single outbound call routes
        # our bot audio to a non-existent second leg → caller hears silence.
        # "self" plays the bot audio back to the customer's own leg.
        "stream_bidirectional_target_legs": "self",
    }
    url = f"https://api.telnyx.com/v2/calls/{call_control_id}/actions/streaming_start"
    logger.info(f"[server] calling streaming_start for {call_control_id}")
    async with session.post(url, headers=headers, json=data, timeout=aiohttp.ClientTimeout(total=8)) as resp:
        text = await resp.text()
        if resp.status not in (200, 201):
            logger.error(f"[server] streaming_start failed ({resp.status}): {text}")
            return False
        logger.info(f"[server] streaming_start OK for {call_control_id}")
        return True


async def _begin_stream(session: aiohttp.ClientSession, cc_id: str) -> None:
    """Start the media stream for a call exactly once (idempotent)."""
    if cc_id in _streaming_started:
        return
    _streaming_started.add(cc_id)
    body = _pending_calls.get(cc_id, {})
    ws_url = f"wss://{SERVER_DOMAIN}/ws"
    if body:
        token = uuid.uuid4().hex
        _stream_bodies[token] = {**body, "call_control_id": cc_id}
        ws_url = f"{ws_url}?token={token}"
    try:
        ok = await _start_streaming(session, cc_id, ws_url)
    except Exception as exc:  # noqa: BLE001
        logger.error(f"[server] streaming_start error: {exc}")
        ok = False
    if not ok:
        # An answered call with no media is silence for the caller: hang up and report it.
        await _hangup_call(session, cc_id, "media stream did not start")
        await _report_result(session, body, "technical_failure", "Media stream did not start after answer.")


async def _report_result(session: aiohttp.ClientSession, body: dict, outcome: str, summary: str) -> None:
    """Tell the API how a call ended when the bot never ran (idempotent endpoint)."""
    if not body or not body.get("call_id") or not BACKEND_URL:
        return
    payload = {
        "call_id": body["call_id"],
        "lead_id": body.get("lead_id", ""),
        "tenant_id": body.get("tenant_id", ""),
        "transcript": "",
        "summary": summary,
        "outcome": outcome,
        "duration_seconds": 0,
        "appointment_requested": False,
        "proposed_appointment_iso": None,
    }
    for attempt in range(1, 4):
        try:
            async with session.post(
                f"{BACKEND_URL}/v1/calls/result",
                headers={"x-voice-secret": VOICE_SECRET, "Content-Type": "application/json"},
                json=payload,
                timeout=aiohttp.ClientTimeout(total=10),
            ) as resp:
                if resp.status < 500:
                    logger.info(f"[server] reported {outcome} for call_id={body['call_id']} http={resp.status}")
                    return
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"[server] report attempt {attempt} failed: {exc}")
        await asyncio.sleep(2 * attempt)


async def _report_transfer(session: aiohttp.ClientSession, info: dict, status: str) -> None:
    if not BACKEND_URL or not info.get("transfer_id"):
        return
    try:
        await session.post(
            f"{BACKEND_URL}/v1/calls/tools/transfer-result",
            headers={"x-voice-secret": VOICE_SECRET, "Content-Type": "application/json"},
            json={"transfer_id": info["transfer_id"], "tenant_id": info.get("tenant_id"), "status": status},
            timeout=aiohttp.ClientTimeout(total=8),
        )
    except Exception as exc:  # noqa: BLE001
        logger.warning(f"[server] transfer result failed: {exc}")


async def _hangup_call(session: aiohttp.ClientSession, cc_id: str, reason: str) -> None:
    """Hang up a Telnyx call (e.g. when AMD detects voicemail)."""
    logger.info(f"[server] hanging up {cc_id} — {reason}")
    headers = {
        "Authorization": f"Bearer {TELNYX_API_KEY}",
        "Content-Type": "application/json",
    }
    url = f"https://api.telnyx.com/v2/calls/{cc_id}/actions/hangup"
    try:
        async with session.post(url, headers=headers, json={}) as resp:
            if resp.status not in (200, 201):
                logger.error(f"[server] hangup failed ({resp.status}): {await resp.text()}")
    except Exception as exc:  # noqa: BLE001
        logger.error(f"[server] hangup error: {exc}")


BACKEND_URL = os.getenv("BACKEND_URL", "https://cortex-backend-api.vercel.app").rstrip("/")


async def _queue_poller(session: aiohttp.ClientSession) -> None:
    """Poll the Vercel queue worker so auto-dial works without a 1-minute Vercel cron."""
    secret = os.getenv("CRON_SECRET") or VOICE_SECRET
    if not BACKEND_URL:
        logger.warning("[poller] BACKEND_URL missing — queue poller disabled")
        return
    logger.info("[poller] queue worker poller started (every 60s)")
    while True:
        try:
            headers = {"Authorization": f"Bearer {secret}", "x-voice-secret": VOICE_SECRET}
            async with session.get(
                f"{BACKEND_URL}/v1/internal/queue-worker",
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=40),
            ) as resp:
                body = await resp.text()
                if resp.status >= 400:
                    logger.warning(f"[poller] queue-worker HTTP {resp.status}: {body[:300]}")
                else:
                    logger.info(f"[poller] queue-worker {resp.status}: {body[:200]}")
            async with session.get(
                f"{BACKEND_URL}/v1/internal/process-reminders",
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=20),
            ) as resp:
                if resp.status >= 400:
                    logger.warning(f"[poller] reminders HTTP {resp.status}")
        except asyncio.CancelledError:
            raise
        except Exception as exc:  # noqa: BLE001
            logger.warning(f"[poller] queue-worker failed: {exc}")
        await asyncio.sleep(60)


# ── FastAPI app ───────────────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    global _server_ready
    app.state.http = aiohttp.ClientSession()
    app.state.ready = True
    app.state.draining = False
    _server_ready = True
    logger.info(f"[server] CortexFlow Pipecat server starting on port {SERVER_PORT}")
    logger.info(f"[server] Public domain: https://{SERVER_DOMAIN}")
    poller = asyncio.create_task(_queue_poller(app.state.http))
    yield
    poller.cancel()
    report_open_calls_failed()
    await app.state.http.close()
    _server_ready = False


app = FastAPI(title="CortexFlow Pipecat Server", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ── POST /voice/start-call  (backward-compat with old voice-service) ──────────
@app.post("/voice/start-call")
async def voice_start_call(request: Request) -> JSONResponse:
    """Called by the Vercel CRM backend — same contract as old voice-service."""
    # ── Auth: require matching x-voice-secret (prevents toll fraud) ────────────
    if VOICE_SECRET:
        provided = request.headers.get("x-voice-secret", "")
        if not hmac.compare_digest(provided, VOICE_SECRET):
            logger.warning("[server] /voice/start-call rejected — bad/missing x-voice-secret")
            raise HTTPException(401, "Unauthorized")
    else:
        logger.error("[server] VOICE_SECRET not set — refusing /voice/start-call")
        raise HTTPException(503, "VOICE_SECRET is not configured")

    data = await request.json()
    phone     = data.get("phone", "")
    name      = data.get("name", "")
    lead_id   = data.get("lead_id", "")
    tenant_id = data.get("tenant_id", "")
    call_brief = data.get("call_brief") or {}

    if not phone:
        raise HTTPException(400, "Missing 'phone'")

    # ── Admission control: refuse new calls when at capacity ──────────────────
    # Count both live sessions and dialed-but-not-yet-answered calls so a burst
    # of dials can't blow past the cap.
    in_flight = _active_calls + len(_pending_calls)
    if in_flight >= MAX_CONCURRENT_CALLS:
        logger.warning(
            f"[server] /voice/start-call refused — at capacity "
            f"({in_flight}/{MAX_CONCURRENT_CALLS})"
        )
        raise HTTPException(429, "At call capacity, retry shortly")

    # Normalise to E.164
    e164 = phone.strip()
    if not e164.startswith("+"):
        digits = "".join(c for c in e164 if c.isdigit())
        e164 = f"+91{digits}" if len(digits) == 10 else f"+{digits}"

    call_id = data.get("call_id") or str(uuid.uuid4())
    body = {
        "call_id":   call_id,
        "lead_id":   lead_id,
        "tenant_id": tenant_id,
        "lead_name": name,
        "call_brief": call_brief,
    }

    webhook_url = f"https://{SERVER_DOMAIN}/telnyx-webhook"

    logger.info(f"[server] Initiating call call_id={call_id} to={e164} lead={lead_id}")

    try:
        resp_data = await _make_telnyx_call(
            session=request.app.state.http,
            to_number=e164,
            from_number=TELNYX_PHONE_NUMBER,
            webhook_url=webhook_url,
        )
        # Store body keyed by call_control_id returned from Telnyx
        cc_id = resp_data.get("data", {}).get("call_control_id", "")
        if cc_id:
            _pending_calls[cc_id] = body
            logger.info(f"[server] Stored body for call_control_id={cc_id}")
        else:
            logger.warning(f"[server] No call_control_id in response: {resp_data}")
    except Exception as exc:
        logger.error(f"[server] Telnyx call failed: {exc}")
        raise HTTPException(502, f"Telnyx error: {exc}")

    return JSONResponse({"call_id": call_id, "status": "initiated"})


# ── POST /telnyx-webhook  (Call Control events from Telnyx) ──────────────────
@app.post("/telnyx-webhook")
async def telnyx_webhook(request: Request) -> JSONResponse:
    """Handle Telnyx Call Control webhooks (Ed25519 signature verified)."""
    raw = await request.body()
    sig = request.headers.get("telnyx-signature-ed25519", "")
    ts  = request.headers.get("telnyx-timestamp", "")

    if not _verify_telnyx_webhook(raw, sig, ts):
        if TELNYX_WEBHOOK_ENFORCE:
            raise HTTPException(403, "Invalid webhook signature")
        logger.warning("[server] webhook signature failed but ENFORCE=false — processing anyway")

    try:
        event = json.loads(raw)
    except Exception:
        return JSONResponse({"received": True})

    event_type = event.get("data", {}).get("event_type", "")
    payload    = event.get("data", {}).get("payload", {})
    cc_id      = payload.get("call_control_id", "")
    dedupe_key = f"{ts}:{event_type}:{cc_id}"
    if dedupe_key in _seen_webhooks:
        return JSONResponse({"received": True, "duplicate": True})
    _seen_webhooks.add(dedupe_key)
    if len(_seen_webhooks) > 4000:
        _seen_webhooks.clear()

    logger.info(f"[webhook] event_type={event_type} call_control_id={cc_id}")

    http = request.app.state.http

    if event_type == "call.answered" and cc_id:
        # Greet INSTANTLY — start the bidirectional media stream the moment the
        # call is answered. No AMD gating: AMD is disabled because it conflicts
        # with starting the stream this early and breaks inbound audio.
        logger.info(f"[webhook] call.answered — starting stream immediately for {cc_id}")
        asyncio.create_task(_begin_stream(http, cc_id))

    elif "streaming" in event_type:
        logger.warning(f"[webhook] STREAMING EVENT {event_type} payload={json.dumps(payload)}")

    elif event_type == "call.bridged" and cc_id in _transfers:
        _transfers[cc_id]["status"] = "bridged"
        _transfers[cc_id]["event"].set()
        info = _transfers[cc_id]
        asyncio.create_task(_report_transfer(http, info, "bridged"))

    elif event_type in ("call.hangup", "call.failed"):
        if cc_id in _transfers and _transfers[cc_id]["status"] == "ringing":
            _transfers[cc_id]["status"] = "no_answer"
            _transfers[cc_id]["event"].set()
        body = _pending_calls.pop(cc_id, None)
        streamed = cc_id in _streaming_started
        _streaming_started.discard(cc_id)
        if body and not streamed:
            # Never answered: the bot did not run, so nothing else reports this call.
            cause = str(payload.get("hangup_cause") or payload.get("failure_reason") or "").lower()
            outcome = _UNANSWERED_OUTCOME.get(cause, "no_answer" if event_type == "call.hangup" else "dial_failed")
            asyncio.create_task(_report_result(http, body, outcome, f"Call not answered ({cause or event_type})."))
        logger.info(f"[webhook] call ended ({event_type}) — cleaned up {cc_id}")

    return JSONResponse({"received": True})


# ── WS /ws  (Telnyx audio stream → Pipecat bot) ──────────────────────────────
@app.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    body: str = Query(None),
    token: str = Query(None),
):
    """Telnyx connects here; we hand off to the Pipecat bot."""
    global _active_calls
    await websocket.accept()

    # Hard safety cap (defense-in-depth behind /voice/start-call admission control).
    if _active_calls >= MAX_CONCURRENT_CALLS:
        logger.warning(
            f"[server] WS refused — at capacity ({_active_calls}/{MAX_CONCURRENT_CALLS})"
        )
        try:
            await websocket.close()
        except Exception:
            pass
        return

    _active_calls += 1
    logger.info(f"[server] WebSocket accepted (active={_active_calls}/{MAX_CONCURRENT_CALLS})")

    body_data = _stream_bodies.pop(token, {}) if token else (_decode_body(body) if body else {})
    logger.info(f"[server] call_id={body_data.get('call_id')} lead={body_data.get('lead_id')}")

    try:
        runner_args = WebSocketRunnerArguments(
            websocket=websocket,
            body=body_data,
        )
        await run_pipecat_bot(runner_args)
    except Exception as exc:
        logger.exception(f"[server] Bot error: {exc}")
    finally:
        _active_calls -= 1
        logger.info(f"[server] WebSocket closed (active={_active_calls}/{MAX_CONCURRENT_CALLS})")
        try:
            await websocket.close()
        except Exception:
            pass


# ── Voice control + health ────────────────────────────────────────────────────

def _require_voice_secret(request: Request) -> None:
    if not VOICE_SECRET:
        return
    provided = request.headers.get("x-voice-secret", "")
    if not hmac.compare_digest(provided, VOICE_SECRET):
        raise HTTPException(401, "Unauthorized")


@app.post("/voice/prepare")
async def voice_prepare(request: Request) -> JSONResponse:
    _require_voice_secret(request)
    return JSONResponse({
        "ready": bool(getattr(request.app.state, "ready", _server_ready)),
        "draining": bool(getattr(request.app.state, "draining", _draining)),
        "contract": VOICE_CONTRACT_VERSION,
    })


@app.post("/voice/drain")
async def voice_drain(request: Request) -> JSONResponse:
    global _draining
    _require_voice_secret(request)
    _draining = True
    request.app.state.draining = True
    logger.info("[server] drain mode enabled — new calls should be refused upstream")
    return JSONResponse({"draining": True})


@app.get("/health")
async def health(request: Request):
    return {
        "status": "ok",
        "contract": VOICE_CONTRACT_VERSION,
        "build_sha": GIT_SHA,
        "ready": bool(getattr(request.app.state, "ready", _server_ready)),
        "draining": bool(getattr(request.app.state, "draining", _draining)),
        "active_calls": _active_calls,
    }


# ── Entry point ───────────────────────────────────────────────────────────────
if __name__ == "__main__":
    uvicorn.run(
        "server:app",
        host="0.0.0.0",
        port=SERVER_PORT,
        reload=False,
        log_level="info",
    )
