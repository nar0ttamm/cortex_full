/**
 * Local copies of the transactional emails.
 * MSG91 still sends these from the CortexFlow domain via its own templates.
 * A tenant Gmail or Outlook mailbox sends this HTML through that mailbox.
 */

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function text(value, fallback = '') {
  const raw = String(value ?? '').trim();
  return escapeHtml(raw || fallback);
}

function httpsUrl(value) {
  const raw = String(value || '').trim();
  if (!/^https:\/\/[^\s<>"]+$/i.test(raw)) return '';
  return escapeHtml(raw);
}

function page(body) {
  return `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1f2933">${body}</div>`;
}

const TEMPLATES = {
  lead_thanks: (v) => ({
    subject: 'Thank you for your inquiry',
    html: page(`<p>Hi ${text(v.name, 'there')},</p><p>We have received your inquiry and our team will contact you shortly.</p><p>You will receive a call within the next ${text(v.delay, 'a few minutes')}.</p><p>Best regards</p>`),
  }),
  lead_admin: (v) => ({
    subject: `New lead: ${String(v.name || 'New lead').replace(/[\r\n]/g, ' ').slice(0, 80)}`,
    html: page(`<h2>New lead</h2><p><strong>Name:</strong> ${text(v.name, 'New lead')}</p><p><strong>Phone:</strong> ${text(v.phone)}</p><p><strong>Email:</strong> ${text(v.email, 'Not provided')}</p><p><strong>Inquiry:</strong> ${text(v.inquiry)}</p><p><strong>Source:</strong> ${text(v.source, 'Unknown')}</p>`),
  }),
  appt_booked_lead: (v) => ({
    subject: 'Your appointment is confirmed',
    html: page(`<p>Hi ${text(v.name, 'there')},</p><p>Your appointment is confirmed for <strong>${text(v.when)}</strong>.</p><p>Please keep that time free. We look forward to speaking with you.</p>`),
  }),
  appt_booked_admin: (v) => ({
    subject: `Appointment booked: ${String(v.name || 'Lead').replace(/[\r\n]/g, ' ').slice(0, 80)}`,
    html: page(`<h2>Appointment booked</h2><p><strong>Name:</strong> ${text(v.name, 'Lead')}</p><p><strong>Phone:</strong> ${text(v.phone)}</p><p><strong>Email:</strong> ${text(v.email, 'Not provided')}</p><p><strong>When:</strong> ${text(v.when)}</p>`),
  }),
  team_invite: (v) => {
    const link = httpsUrl(v.set_password_url);
    const login = httpsUrl(v.login_url);
    return {
      subject: `You are invited to ${String(v.workspace || 'CortexFlow').replace(/[\r\n]/g, ' ').slice(0, 80)}`,
      html: page(`<p>Hi ${text(v.name, 'there')},</p><p>You have been invited to <strong>${text(v.workspace, 'your workspace')}</strong> as ${text(v.role, 'a teammate')}.</p>${link ? `<p><a href="${link}">Set your password</a></p>` : ''}${login ? `<p>After that, sign in at <a href="${login}">${login}</a>.</p>` : ''}`),
    };
  },
};

function renderMailboxMessage(templateKey, variables = {}) {
  const build = TEMPLATES[templateKey];
  if (!build) return null;
  const message = build(variables);
  const subject = String(message.subject || '').replace(/[\r\n]/g, ' ').trim();
  if (!subject || !message.html) return null;
  return { subject, html: message.html };
}

module.exports = { renderMailboxMessage, escapeHtml };
