# Performance

## Root cause (measured 2026-11-15)

The database is in Supabase `ap-northeast-2` (Seoul). The API ran in Vercel `iad1` (Washington). Every query crossed the Pacific.

| Measurement (from India) | Before |
|---|---|
| API request with no database work, warm | ~250 ms |
| API `/health` (one `SELECT 1`), warm | ~450–500 ms |
| Supabase edge `auth/v1/health`, warm | ~25 ms |
| Acme call history query (`EXPLAIN ANALYZE`) | 0.3 ms |
| Acme dashboard call aggregate | 56 ms (118k failed rows) |
| Acme active-call summary | 77 ms |

Database execution was small. Round trips dominated: the dashboard ran about ten queries one after another over one pooled connection, and each request also re-verified the token with Supabase Auth over the network. The CRM shell re-fetched `/api/me` and the tenant on every page.

## Changes

- API functions pinned to `icn1` (Seoul) in `backend/vercel.json`, next to the database. No new service.
- Pool raised from 1 to 2 connections (session pooler has a small client limit) so independent queries can overlap; dashboard and usage queries run with `Promise.all`.
- Token identity cached in memory per instance for up to 60 seconds (never past token expiry). Tenant and role are still read from the database on every request.
- CRM workspace context loads `/api/me` once per session instead of per page.
- Call list paginated (≤200, default 50), no full transcripts in lists; usage and call-quality aggregation moved into SQL.
- Indexes added: `calls (tenant_id, created_at desc)` and the same pattern for leads, appointments, integration logs, activity logs.
- Redis was not added: the bottleneck was distance, not repeated work.

## After

To be measured on production after the deploy of this change; see FEATURE_STATUS.md. Acme's 118k failed call rows also inflate aggregate cost until the approved cleanup runs.
