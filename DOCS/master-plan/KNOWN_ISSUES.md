# Known issues

Failures that survived three fix attempts, and gaps that are blocked rather than guessed.

| Id | Item | Status |
|---|---|---|
| KI-1 | Row copy into Mumbai is done. Counts: 8 tenants, 9 auth users, 7 profiles, 22 leads, 11 calls, 0 failed calls, 140 communications, 1 appointment. | Closed |
| KI-3 | Production env still points at the old database. Do not cut over until you approve M14. | Open, M14 |
| KI-4 | `pg_cron` and `pg_net` are installed on Mumbai. The four jobs are still comments until a Vault secret named `cron_secret` exists. Do not put the secret in git. | Open, M3 |
