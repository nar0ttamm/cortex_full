# Known gaps

Not built, on purpose or because the step is still open.

Out of scope by decision: DND checks, consent-field changes, new opt-out machinery, round-robin, call recordings, nightly backups, a staging environment, spend caps, Hindi UI, redefining the existing dashboard counts, changing the caller ID default, replacing Deepgram, ElevenLabs or OpenAI, fine-tuning, buying numbers, inbound calls, WhatsApp reply from the CRM, SMS.

Still open in this branch:

- Production is the Mumbai database. `master-build` is not the code production is running.
- Outcome WhatsApp rows are queued and never sent from this branch. Delivery waits on an approved template and a connected account.
- `pg_cron` jobs are comments in the migration, not installed.
- Full role hierarchy UI, command palette, PWA, `/admin` replacement, landing legal pages, and the live eval bench (no `OPENAI_API_KEY` in this environment).
- Site-visit capacity booking and WhatsApp outcome automation beyond the template file and the pre-call sentence.
- Virtual-number buying. The `phone_numbers` table is in the migration file only. The Telnyx fallback in `server.py` is unchanged (D13).
- Circuit breaker state is per API instance, not in `platform_settings`.
- Native-speaker review and lawyer review (M11, M12).
