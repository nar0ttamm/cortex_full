# Runbook

## Stop all calling in about 10 seconds

1. Open `/platform` (until `/admin` replaces it) as a platform operator.
2. Type `STOP CALLING` when asked. That pauses every running campaign and cancels queued jobs (`backend/routes/platform.js`).
3. Leave `CALL_QUEUE_ENABLED` unset. The worker returns before it dials.
4. Manual “Call now” still needs the voice service. If you must stop that too, drain the voice service with `POST /voice/drain` (voice secret header) or stop the VM process. Draining makes the API refuse new dials.

## Roll back the API

Redeploy the previous Vercel deployment of `cortex-backend-api`. Do not flip `CALL_QUEUE_ENABLED`.

## Roll back voice

The VM path is `pipecat-server/deploy.sh` from a known commit. Cloud Run: route traffic back to the previous revision, then delete the bad one only after its requests finish. Transfer state is in memory, so a revision switch drops transfers that have not bridged.

## Roll back the database cutover

Only relevant after M14. Put the previous `DATABASE_URL` and Supabase keys back on the three Vercel projects and redeploy. The old project is not modified by this branch.

## Circuit breaker

Five system failures in 10 minutes pause dials for 15 minutes, then one probe (`backend/services/circuitBreaker.js`). State is in the API process, so a new instance starts closed. There is no admin reset button yet. Restarting the API clears it.

## Stuck calls

`POST /v1/internal/stuck-calls` with the cron secret. `initiating` older than 2 minutes becomes `failed`. Active statuses older than max call length plus 2 minutes become `lost_connection`. Not scheduled until `pg_cron` exists on the Mumbai project.
