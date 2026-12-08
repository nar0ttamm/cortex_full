# Environment migration (not cut over)

Production still points at the current database. Do not change that until M2, M3 and a parity check.

| Variable | backend | crm | landing | Notes |
|---|---|---|---|---|
| `DATABASE_URL` | yes | no | no | Must be the transaction pooler, port **6543**, after cutover. Pool in `backend/db.js` is `PG_POOL_MAX` default 4 (clamped 3–5) and `PG_IDLE_TIMEOUT_MS` default 10000. |
| `PG_POOL_MAX` | optional | | | 3 to 5. |
| `NEXT_PUBLIC_SUPABASE_URL` | yes | yes | yes | Mumbai project URL (landing needs it for `/admin`). |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | yes | yes | Anon key for browser auth on CRM + landing admin. |
| `NEXT_PUBLIC_BACKEND_URL` | — | — | yes | Landing demo + platform admin API base. |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | | | New service role. Set in Vercel, never in git. |
| `CORS_ORIGINS` | optional | | | Comma-separated extra origins. Blanket `*.vercel.app` was removed. |
| `CORS_PREVIEW_SUFFIX` | optional | | | Example: `-team.vercel.app` so only this team's previews match. |
| `VOICE_CONTRACT_VERSION` | yes | | | Integer `1` on the API and the voice service. |
| `CALL_QUEUE_ENABLED` | yes | | | Leave unset. Never set to `true` from this branch. |
| `PLATFORM_ADMIN_EMAILS` | yes | | | M10. |

Rollback of a future cutover: put the previous values back on all three Vercel projects and redeploy. The old project is unchanged.
