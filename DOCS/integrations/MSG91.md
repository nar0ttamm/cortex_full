# MSG91 email — setup guide

MSG91 sends CortexFlow's transactional email. WhatsApp no longer goes through MSG91 (see [WHATSAPP_META.md](WHATSAPP_META.md)).

Email is **not live** until a real delivery test succeeds after the steps below.

## What sends email

| Email | Sent by | Template key |
|---|---|---|
| Signup confirmation, password reset | **Supabase Auth** (needs MSG91 SMTP, step 6) | Supabase templates |
| Thanks to a new lead | API → MSG91 API | `lead_thanks` |
| New lead alert to admin | API → MSG91 API | `lead_admin` |
| Appointment confirmed to lead | API → MSG91 API | `appt_booked_lead` |
| Appointment booked alert to admin | API → MSG91 API | `appt_booked_admin` |
| Team invitation with a set-password link | API → MSG91 API | `team_invite` |

API emails use `POST https://control.msg91.com/api/v5/email/send` with header `authkey`, a pre-approved `template_id`, a verified `domain`, and a `CRQID` per message for delivery tracking. A send is recorded as **accepted**, never delivered, until MSG91's webhook reports delivery. Bounces, failures, and unsubscribes update the message; unsubscribes add a suppression so the address is skipped next time.

## Step by step

1. **Account**: sign up at https://control.msg91.com, complete KYC, add balance for email.
2. **Domain**: Email → Domains. The sending domain is the apex `cortexflow.in` (MSG91 domain id 52528). Do not use `mail.cortexflow.in`; that domain was added by mistake and is not verified.
3. **DNS**: On `cortexflow.in`, SPF, DKIM, and MX are verified in MSG91. The return-path CNAME is `mailer91` → `email.mailer91.com`. Public DNS already resolves it; MSG91's domain-settings page can still show that one record as unverified while the domains list shows a green check. That is enough to send. DMARC is already `_dmarc` TXT `v=DMARC1; p=none`.
4. **Sender**: from address `notifications@cortexflow.in`, display name `CortexFlow`, reply-to `hello@cortexflow.in`. This is the sender until a tenant connects their own mailbox. Signup and password reset stay on the domain SMTP.

   A tenant connects Gmail or Outlook from CRM → Integrations with one click. That does not use MSG91 Email Connections and does not ask the tenant for DNS. CortexFlow’s Google app (`gmail.send`) or Microsoft app (`Mail.Send`) receives the token, and the API sends that message through the tenant’s mailbox. Until Google verifies the Gmail scope, only Google test users can connect Gmail. Work and school Outlook accounts may need their own admin to approve CortexFlow the first time. Provider send limits apply to that mailbox. The redirect URLs to add once are `https://cortex-backend-api.vercel.app/v1/email/mailboxes/gmail/callback` and `https://cortex-backend-api.vercel.app/v1/email/mailboxes/outlook/callback`.
5. **Templates**: Email → Templates. HTML placeholders are `{{name}}` style. The API template id is the slug. Current slugs:
   - `lead_thanks` → `lead_thanks` (Approved). Variables: `name`, `delay`
   - `lead_admin` → `lead_admin` (Approved). Variables: `name`, `phone`, `email`, `inquiry`, `source`
   - `appt_booked_lead` → `appt_booked_lead` (Approved). Variables: `name`, `when`
   - `appt_booked_admin` → `appt_booked_admin` (Approved). Variables: `name`, `phone`, `email`, `when`
   - `team_invite` → `team_invite_3` (MSG91 appended `_3`). Variables: `name`, `workspace`, `role`, `set_password_url`, `login_url`. Still Pending as of 16 Nov 2026. Do not send invites until it shows Approved. Do not resubmit it.
6. **Supabase Auth emails through MSG91**: Custom SMTP is saved on the `cortex-crm-prod` project (Authentication → Emails → SMTP Settings). Host `smtp.mailer91.com`, port `587`, username `emailer@cortexflow.in`, sender `notifications@cortexflow.in`, display name `CortexFlow`. The password stays in MSG91 → Domain Settings → SMTP Integration (do not commit it). IP Security stays off so Supabase can connect. Confirm signup and Reset password still use Supabase's own templates.
7. **API key**: Authkey `CortexFlowAPI` exists (Owner, IP Security off, no whitelisted IPs). It is stored on Vercel as `MSG91_AUTH_KEY`. Do not add an IP allowlist; Vercel egress addresses change.
8. **Webhook**: Email → Webhook. One webhook per event, all posting to `https://cortex-backend-api.vercel.app/v1/msg91/webhook` with header `x-msg91-webhook-secret` set to `MSG91_WEBHOOK_SECRET`. Leave MSG91's default JSON payload as-is. Events created: On Delivered Events, On Failed Events, On Opened Events, On Unsubscribed Events, On Rejected Events (MSG91 has no separate bounce event; rejected is the closest). Do not run Test Run; it sends a real request.

## Vercel environment variables (`cortex-backend-api`, Production)

| Name | Example | Notes |
|---|---|---|
| `MSG91_AUTH_KEY` | (from step 7) | Secret |
| `MSG91_EMAIL_DOMAIN` | `cortexflow.in` | Verified apex domain |
| `MSG91_EMAIL_FROM` | `notifications@cortexflow.in` | On the verified domain |
| `MSG91_EMAIL_FROM_NAME` | `CortexFlow` | Optional |
| `MSG91_EMAIL_REPLY_TO` | `hello@cortexflow.in` | Optional |
| `MSG91_EMAIL_TEMPLATES` | `{"lead_thanks":"lead_thanks","lead_admin":"lead_admin","appt_booked_lead":"appt_booked_lead","appt_booked_admin":"appt_booked_admin","team_invite":"team_invite_3"}` | JSON of key → MSG91 template slug |
| `MSG91_WEBHOOK_SECRET` | long random string | Same as the webhook header |

Remove any old `MSG91_WHATSAPP_*` variables; they are no longer read. Redeploy the API after changes.

## Production test (needs your approval before sending)

1. Invite a teammate with your own second email from Team. The API response includes `invite.sent`; confirm the email arrives and the link opens "Choose a new password".
2. Request a password reset from the login page; confirm the email arrives from your MSG91 sender (not Supabase's default).
3. Create a lead with your email; confirm `lead_thanks` arrives and Messages shows Sent then Delivered.
4. Check MSG91 → Logs for the same messages and that the webhook shows 200 responses.
5. Send to a non-existent address on your domain; confirm the message shows Failed with the bounce reason.
