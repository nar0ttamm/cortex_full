# Known issues

Failures that survived three fix attempts, and gaps that are blocked rather than guessed.

| Id | Item | Status |
|---|---|---|
| KI-1 | Mumbai project `adtatglfqutaqrbkxwcm` exists according to the owner. The running MCP still answers for `aqvuvalazacenuavdebd`. Config file was retargeted. Cursor must reload MCP before any schema apply. | Open, M15 |
| KI-2 | `pg_dump` / `psql` / `supabase` CLI are not on this machine, so a byte-for-byte schema dump was not produced. | Open, blocked on M3 tooling |
| KI-3 | Production env cutover was not performed. | Open, blocked on M2, M3, M14 |
| KI-4 | `pg_cron` / `pg_net` are not enabled on the current database and must not be enabled there. Jobs are SQL files for the new project. | Open until M2 |
