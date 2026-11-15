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
2. **Domain**: Email → Domains → Add Domain. Use a sending subdomain, e.g. `mail.cortexflow.in`.
3. **DNS**: MSG91 shows the records for that domain (SPF TXT, DKIM TXT, and a bounce/return-path CNAME, plus recommended DMARC). Add them exactly as shown at your DNS provider for `cortexflow.in`, wait for propagation, then click Verify in MSG91. Add a DMARC record if you have none: `_dmarc.cortexflow.in TXT "v=DMARC1; p=none; rua=mailto:dmarc@cortexflow.in"`.
4. **Sender**: decide the from address on the verified domain, e.g. `notifications@mail.cortexflow.in`, and a reply-to such as `hello@cortexflow.in`.
5. **Templates**: Email → Templates → create one per key above. Use MSG91 variables in the template body. Variables CortexFlow passes:
   - `lead_thanks`: `name`, `delay` (e.g. "2 minutes" until the AI calls)
   - `lead_admin`: `name`, `phone`, `email`, `inquiry`
   - `appt_booked_lead`: `name`, `when`
   - `appt_booked_admin`: `name`, `phone`, `email`, `when`
   - `team_invite`: `name`, `workspace`, `role`, `set_password_url`, `login_url`
   Copy each template's **template ID** (slug).
6. **Supabase Auth emails through MSG91**: in MSG91 Email → Domain Settings, enable **SMTP** for the domain and open **SMTP Integration** for the host, port, username, and password. In Supabase Dashboard → Authentication → Emails → **SMTP Settings**, enable custom SMTP with those values and sender `no-reply@mail.cortexflow.in`. Edit the Confirm signup and Reset password templates there. (Do not guess the SMTP host; use the one MSG91 shows.)
7. **API key**: MSG91 → Authkey → create a key; restrict it by IP if you can (Vercel IPs vary, so leave unrestricted or use MSG91's whitelisting guidance).
8. **Webhook**: Email → Webhook (New) → URL `https://cortex-backend-api.vercel.app/v1/msg91/webhook`, events delivered, opened, bounced, failed, unsubscribed. Add a custom header `x-msg91-webhook-secret: <the value of MSG91_WEBHOOK_SECRET>`.

## Vercel environment variables (`cortex-backend-api`, Production)

| Name | Example | Notes |
|---|---|---|
| `MSG91_AUTH_KEY` | (from step 7) | Secret |
| `MSG91_EMAIL_DOMAIN` | `mail.cortexflow.in` | Must be verified |
| `MSG91_EMAIL_FROM` | `notifications@mail.cortexflow.in` | On the verified domain |
| `MSG91_EMAIL_FROM_NAME` | `CortexFlow` | Optional |
| `MSG91_EMAIL_REPLY_TO` | `hello@cortexflow.in` | Optional |
| `MSG91_EMAIL_TEMPLATES` | `{"lead_thanks":"cf_lead_thanks","lead_admin":"cf_lead_admin","appt_booked_lead":"cf_appt_lead","appt_booked_admin":"cf_appt_admin","team_invite":"cf_team_invite"}` | JSON of key → MSG91 template ID |
| `MSG91_WEBHOOK_SECRET` | long random string | Same as the webhook header |

Remove any old `MSG91_WHATSAPP_*` variables; they are no longer read. Redeploy the API after changes.

## Production test (needs your approval before sending)

1. Invite a teammate with your own second email from Team. The API response includes `invite.sent`; confirm the email arrives and the link opens "Choose a new password".
2. Request a password reset from the login page; confirm the email arrives from your MSG91 sender (not Supabase's default).
3. Create a lead with your email; confirm `lead_thanks` arrives and Messages shows Sent then Delivered.
4. Check MSG91 → Logs for the same messages and that the webhook shows 200 responses.
5. Send to a non-existent address on your domain; confirm the message shows Failed with the bounce reason.
