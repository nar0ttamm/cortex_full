# Voice hosting

Two hosts run the same `pipecat-server` tree.

| | VM (kept) | Cloud Run (new, not live until M5 and a manual workflow) |
|---|---|---|
| How it ships | `pipecat-server/deploy.sh` rsync and PM2 | `.github/workflows/deploy-voice.yml` `workflow_dispatch` |
| Image | venv on the VM | `pipecat-server/Dockerfile` |
| Scale | one process | `--max-instances=1`, concurrency 4 |
| Drain | not in the shell script | `POST /voice/drain` before the new revision |
| Cost | one small VM always on | request CPU plus min instances if you set them. One always-on instance is similar to a small VM. |

Transfer wait state is in memory on the process (`server.py` transfer map). That is why Cloud Run stays at one instance. A second instance would not see the bridge event. Old Cloud Run revisions keep their own in-flight requests until they finish. Confirm that in the Cloud Run revision screen before deleting a revision. This document does not assume it.

`GET /health` returns `contract`, `build_sha`, `ready`, `draining`, `active_calls`. It does not return the caller ID.

Manual setup is M5 and M6 in `DOCS/master-plan/MANUAL_STEPS.md`.
