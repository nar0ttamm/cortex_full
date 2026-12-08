# Manual steps

You do these. Do not paste secrets into chat. After each one, tell the agent the id is done and any non-secret result (project ref, region, “variable set”).

## M1. Reconnect Supabase and Vercel MCP

**Why.** The build can read the current database and, later, set non-secret project settings. It cannot create the Mumbai project by itself.

**Clicks.** Cursor → Settings → MCP. Confirm `supabase` and `vercel` are connected and green. If Supabase asks which project, leave it on the current project until M2 exists, then switch the MCP to the new project ref only.

**Tell the agent.** “M1 done. Supabase MCP project ref is `<ref>`. Vercel team is `<team slug>`.”

## M15. Reload the Supabase MCP onto Mumbai

**Why.** The connected MCP still returns the old project URL. The local config now asks for `adtatglfqutaqrbkxwcm`, but this session did not pick that up. No writes were made to the old project.

**Clicks.** Cursor → Settings → MCP → Supabase → disconnect and connect again. If it asks for a project, choose Mumbai CRM Prod, ref `adtatglfqutaqrbkxwcm`.

**Tell the agent.** “M15 done.”

## M16. Sign in to the dashboards in the browser this agent can use

**Why.** The agent’s browser opened `https://supabase.com/dashboard/project/adtatglfqutaqrbkxwcm` and got the sign-in page. It cannot pass GitHub or password login for you.

**Clicks.** In that browser, Continue with GitHub (or your usual method). Stop at any OTP or device prompt and finish it yourself. After that, say “M16 done” and the agent can set Auth URLs.

## M2. Create the Mumbai Supabase project

**Status.** You created Mumbai CRM Prod, ref `adtatglfqutaqrbkxwcm`. The MCP reload (M15) is what is still missing. Do not send the database password.

**Why.** D1. The current project stays the rollback and is never written by this branch.

**Clicks.**
1. https://supabase.com/dashboard → New project.
2. Name: `cortex-crm-prod-mumbai`.
3. Region: South Asia (Mumbai) `ap-south-1`.
4. Plan: Free.
5. Set a database password in a password manager. Do not send it in chat.
6. Wait until the project is healthy. Copy only the project ref (the subdomain before `.supabase.co`).
7. Point the Supabase MCP at that ref.

**Tell the agent.** “M2 done. New ref is `<ref>`.”

## M3. Connection strings for the copy, locally only

**Why.** Auth users, rows and storage must be copied without putting URLs in git or chat.

**Commands (PowerShell, your machine).**
```powershell
$env:OLD_DATABASE_URL = "<transaction or session URI of the CURRENT project, port 5432 for the copy>"
$env:NEW_DATABASE_URL = "<session URI of the Mumbai project, port 5432, not 6543>"
```
Install PostgreSQL client tools so `pg_dump` and `psql` exist, or say they cannot be installed.

If the Vercel MCP cannot store secrets, set `SUPABASE_SERVICE_ROLE_KEY` and `DATABASE_URL` (pooler port **6543**) on the Production environment of `cortex-backend-api`, `crm` and `landing` only after parity is confirmed. Not before.

**Tell the agent.** “M3 done. Variables are in the shell / Vercel. I did not paste them.”

## M4. Auth settings on the new project

**Why.** Login, email confirmation and password reset must match production.

**Clicks.** Open the old project and the new project side by side. Authentication → URL configuration:
- Site URL: `https://crm.cortexflow.in`
- Redirect URLs: `https://crm.cortexflow.in/**`, `https://*.vercel.app/**`, `http://localhost:3000/**`
Copy email confirmation on/off, custom SMTP, email templates and password rules from the old project. Enable MFA on your Supabase and Vercel user accounts. After cutover, rotate the service role key and update Vercel. Do not paste the key.

**Tell the agent.** “M4 done. Confirmation is on/off: `<on or off>`.”

## M5. Google Cloud for Cloud Run voice

**Why.** D4. The VM path stays. Cloud Run is the new host, deployed only when you press the GitHub button.

**Commands (Cloud Shell or a machine with gcloud).** Replace `PROJECT` and `REPO`.
```bash
gcloud config set project PROJECT
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com iamcredentials.googleapis.com
gcloud artifacts repositories create cortexflow --repository-format=docker --location=asia-south1
gcloud iam service-accounts create cortex-voice-deploy --display-name="CortexFlow voice deploy"
# Workload Identity Federation for GitHub Actions (owner's GitHub org/repo):
gcloud iam workload-identity-pools create github --location=global
gcloud iam workload-identity-pools providers create-oidc github \
  --location=global --workload-identity-pool=github \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository"
# Bind the GitHub repo (replace ORG/REPO) to the service account, then grant run.admin, artifactregistry.writer, secretmanager.secretAccessor.
gcloud secrets create TELNYX_API_KEY --replication-policy=automatic
gcloud secrets create TELNYX_PUBLIC_KEY --replication-policy=automatic
gcloud secrets create DEEPGRAM_API_KEY --replication-policy=automatic
gcloud secrets create ELEVENLABS_API_KEY --replication-policy=automatic
gcloud secrets create OPENAI_API_KEY --replication-policy=automatic
gcloud secrets create VOICE_SECRET --replication-policy=automatic
# Add versions with: gcloud secrets versions add NAME --data-file=-   (pipe from a local file, not chat)
```
Set `SERVER_DOMAIN` to the Cloud Run URL after the first deploy. In Telnyx, set the Call Control webhook URL to `https://<that-domain>/telnyx-webhook`.

**Tell the agent.** “M5 done. Cloud Run region asia-south1. WIF provider resource name is `<name>`.”

## M6. GitHub Actions secrets and variables

**Why.** `deploy-voice.yml` is `workflow_dispatch` only. It needs names, not values in git.

**Clicks.** Repo → Settings → Secrets and variables → Actions. Add secrets: `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`. Add variables: `GCP_PROJECT`, `GCP_REGION` (`asia-south1`), `ARTIFACT_REPO` (`cortexflow`), `CLOUD_RUN_SERVICE` (`cortex-voice`).

**Tell the agent.** “M6 done.”

## M7. WhatsApp templates

**Why.** Outcome messages need approved templates. The file is `backend/templates/whatsapp_templates.json`.

**Clicks.** If the connected token cannot create them via API, WhatsApp Manager → Message templates → create each name, category and body from that file (English and Hindi). Submit for approval.

**Tell the agent.** “M7 done” or “M7 waiting on Meta approval for `<names>`.”

## M8. Cloudflare Turnstile

**Why.** The landing demo must not be an open voice endpoint.

**Clicks.** Cloudflare dashboard → Turnstile → Add site → hostname `www.cortexflow.in` and `cortexflow.in`. Put the site key in `NEXT_PUBLIC_TURNSTILE_SITE_KEY` and the secret in `TURNSTILE_SECRET_KEY` on the landing and API projects. Not in chat.

**Tell the agent.** “M8 done. Keys are in Vercel.”

## M9. Web push VAPID keys

**Why.** PWA push.

**Commands.**
```powershell
cd crm
npx web-push generate-vapid-keys
```
Set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` (`mailto:support@cortexflow.in`) on the API project. Set `NEXT_PUBLIC_VAPID_PUBLIC_KEY` on the CRM. Do not paste the private key.

**Tell the agent.** “M9 done.”

## M10. Platform admin email

**Why.** `/admin` is an allow-list.

**Clicks.** Vercel → backend project → Production → `PLATFORM_ADMIN_EMAILS` = the owner email only.

**Tell the agent.** “M10 done.” Do not repeat the address if you would rather not.

## M11. Native-speaker review

**Why.** Tamil, Telugu and Marathi bench lines are reported, not blocking, until a person checks them.

**Tell the agent.** Notes on S04, S05, S06 and any other `ta` / `te` / `mr` scenario.

## M12. Lawyer review

**Why.** Terms, Privacy, Acceptable Use, Calling Policy, Refunds are drafts.

**Tell the agent.** “M12 scheduled” or “M12 done, edits are in `<doc>`.” You handle counsel. The agent will not present drafts as legal advice.

## M13. Vendor budgets

**Why.** The product does not cap Telnyx, OpenAI or ElevenLabs spend.

**Clicks.** In each vendor dashboard, set a monthly budget or auto-recharge limit you can afford, and an email alert. Telnyx, OpenAI, ElevenLabs, Deepgram.

**Tell the agent.** “M13 done.” Do not send balances into chat unless you want them recorded.

## M14. Point production at Mumbai

**Status.** Done on 2026-12-08 for `cortex-backend-api` and `crm`. Landing now has `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_BACKEND_URL` for platform admin at `https://cortexflow.in/admin`. Calling and demo calls stay disabled.

**Why.** Only after a parity check passes. That check passed, and production now uses Mumbai.

**Clicks.** If the agent cannot set secrets: Vercel → each of `cortex-backend-api`, `crm`, `landing` → Production → set `DATABASE_URL` to the Mumbai transaction pooler (port 6543), plus the new Supabase URL and keys. Redeploy the existing production deployment. Confirm `GET /health` and that `x-vercel-id` contains `bom1`. Rollback is putting the old values back and redeploying.

**Tell the agent.** “M14 done” only after parity. If you have not created M2, do not do M14.

## M17. Supabase Auth URLs for landing admin

**Why.** Platform admin lives on `cortexflow.in/admin` and uses the same Mumbai Supabase project as the CRM. Redirect allow-list must include the marketing host.

**Clicks.** Supabase → Authentication → URL configuration → Redirect URLs. Add:
- `https://cortexflow.in/**`
- `https://www.cortexflow.in/**`
- `http://localhost:3000/**` (landing local)

Site URL can stay `https://crm.cortexflow.in`. Confirm backend `PLATFORM_ADMIN_EMAILS` includes your operator email.

**Tell the agent.** “M17 done.”
