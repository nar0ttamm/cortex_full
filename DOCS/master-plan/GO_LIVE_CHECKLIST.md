# Go-live checklist

Do not merge `master-build` until the items you own below are done. Calling stays off until you set `CALL_QUEUE_ENABLED` yourself, after a real-phone test day.

- [x] M2 Mumbai project exists and the MCP points at it.
- [x] M3 copy finished. Parity: row counts match except excluded `failed` calls (there are almost none left on the old project).
- [x] M4 auth URLs are set. Confirm email is on. Signup mail stays on Supabase’s default sender. Account MFA is out of scope.
- [x] M14 production env vars point at the pooler (port 6543). `/health` is healthy. `x-vercel-id` contains `bom1`. Production code is still `72cf12c` on `main`.
- [x] `CALL_QUEUE_ENABLED` is still unset. `DEMO_CALLS_ENABLED` is unset. Health reports both disabled.
- [ ] `pg_cron` and `pg_net` enabled. Vault secret `cron_secret` created. The four schedules in `20261208_master_build.sql` uncommented and checked with `SELECT * FROM cron.job`.
- [ ] M5 and M6. Voice `/health` shows contract `1`, `ready: true`, no phone number. `deploy.sh` still reaches the VM.
- [ ] M7 templates approved or explicitly deferred.
- [ ] M8 Turnstile and M9 VAPID if the demo and push are in the launch.
- [ ] M10 `PLATFORM_ADMIN_EMAILS` set.
- [ ] M13 vendor budgets set.
- [ ] Real-phone test day, about 10 calls to team phones only: iPhone screening on, Android screening, switched off, voicemail, busy, no answer, Hindi, English, one regional language.
- [ ] M11 native-speaker notes. M12 lawyer review of the drafts (drafts are not all written yet; see `KNOWN_GAPS.md`).
- [ ] Merge `master-build` to `main` when you accept the gaps.
- [ ] First pilot at low volume.
- [ ] You can stop calling: `/platform` → type `STOP CALLING`. See `DOCS/operations/RUNBOOK.md`.
