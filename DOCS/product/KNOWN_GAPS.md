# Known gaps

Not built, on purpose or because the step is still open.

Out of scope by decision: DND checks, consent-field changes, new opt-out machinery, round-robin, call recordings, nightly backups, a staging environment, spend caps, Hindi UI, redefining the existing dashboard counts, changing the caller ID default, replacing Deepgram, ElevenLabs or OpenAI, fine-tuning, buying numbers, inbound calls, WhatsApp reply from the CRM, SMS.

Still open, on purpose:

- Google Cloud and the phone computer are not being updated. There is no credit to run a new machine, and the current phone computer is not in this Google account.
- Live practice chat and the landing voice demo stay off so they do not spend AI or calling credit. Calling itself stays off.
- Outcome WhatsApp rows are queued and never sent. Delivery waits on an approved template and a connected account.
- The reminder timer is not turned on, because the older reminder path can still send a real WhatsApp message.
- The live eval bench is not run. It needs a paid model key.
- Web push is not configured. The app can be installed, and an offline note is shown, but phones are not subscribed for push.
- Virtual-number buying is not built. The phone number stays the one already on the phone computer.
- Circuit breaker state is per API instance, not saved in the database.
- A native speaker and a lawyer still need to review the language and the legal pages.
- Automatic call queue stays off (`CALL_QUEUE_ENABLED` is not true). Manual Call now is still allowed by design when env is configured; production calling spend stays gated by ops.
- `/me` optionally exposing a calling-enabled flag for the CRM chrome is still open; operators rely on env and copy today.
