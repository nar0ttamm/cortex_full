# Known issues

Failures that survived three fix attempts, and gaps that are blocked rather than guessed.

| Id | Item | Status |
|---|---|---|
| KI-1 | Mumbai schema is applied. Data copy is not. | Open, M3 |
| KI-3 | Production env still points at the old database. Do not cut over until parity. | Open, M3 then M14 |
| KI-4 | `pg_cron` and `pg_net` are installed on Mumbai. The four jobs are still comments until a Vault secret named `cron_secret` exists. Do not put the secret in git. | Open, M3 |
