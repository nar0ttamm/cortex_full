/**
 * Send one transactional email through a tenant's own Gmail or Outlook.
 * Gmail: users.messages.send with gmail.send.
 * Outlook: Microsoft Graph me/sendMail with Mail.Send.
 * Acceptance means the provider took the message, not that it was delivered.
 */

function headerSafe(value) {
  return String(value || '').replace(/[\r\n]/g, ' ').trim();
}

function encodeSubject(subject) {
  const clean = headerSafe(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`;
}

function address(email, name) {
  const safeEmail = headerSafe(email);
  const safeName = headerSafe(name).replace(/"/g, '');
  return safeName ? `"${safeName}" <${safeEmail}>` : safeEmail;
}

function rfc822({ from, to, toName, subject, html, replyTo }) {
  const lines = [
    `From: ${address(from)}`,
    `To: ${address(to, toName)}`,
    `Subject: ${encodeSubject(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=UTF-8',
  ];
  if (replyTo) lines.push(`Reply-To: ${address(replyTo)}`);
  lines.push('', html);
  return Buffer.from(lines.join('\r\n'), 'utf8').toString('base64url');
}

function graphMessage({ to, toName, subject, html, replyTo }) {
  const message = {
    subject: headerSafe(subject),
    body: { contentType: 'HTML', content: html },
    toRecipients: [{ emailAddress: { address: headerSafe(to), name: headerSafe(toName) || undefined } }],
  };
  if (replyTo) message.replyTo = [{ emailAddress: { address: headerSafe(replyTo) } }];
  return { message, saveToSentItems: true };
}

function stillValid(oauth) {
  if (!oauth?.access_token || !oauth.expires_at) return false;
  return new Date(oauth.expires_at).getTime() > Date.now() + 60 * 1000;
}

async function refreshAccessToken(mailbox, { fetchImpl, google, microsoft }) {
  const oauth = mailbox.oauth || {};
  if (stillValid(oauth)) return oauth;
  if (!oauth.refresh_token) {
    const error = new Error('Reconnect the mailbox');
    error.reason = 'mailbox_needs_reconnect';
    throw error;
  }

  if (mailbox.provider === 'gmail') {
    const response = await fetchImpl('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: google.clientId,
        client_secret: google.clientSecret,
        refresh_token: oauth.refresh_token,
        grant_type: 'refresh_token',
      }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.access_token) {
      const error = new Error('Reconnect Gmail');
      error.reason = 'mailbox_needs_reconnect';
      throw error;
    }
    return {
      refresh_token: oauth.refresh_token,
      access_token: body.access_token,
      expires_at: new Date(Date.now() + (body.expires_in || 3600) * 1000).toISOString(),
    };
  }

  const response = await fetchImpl('https://login.microsoftonline.com/common/oauth2/v2.0/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: microsoft.clientId,
      client_secret: microsoft.clientSecret,
      refresh_token: oauth.refresh_token,
      grant_type: 'refresh_token',
      scope: 'offline_access https://graph.microsoft.com/Mail.Send https://graph.microsoft.com/User.Read',
    }),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.access_token) {
    const error = new Error('Reconnect Outlook');
    error.reason = 'mailbox_needs_reconnect';
    throw error;
  }
  return {
    refresh_token: body.refresh_token || oauth.refresh_token,
    access_token: body.access_token,
    expires_at: new Date(Date.now() + (body.expires_in || 3600) * 1000).toISOString(),
  };
}

async function sendMailboxEmail({ mailbox, to, toName, subject, html, replyTo, fetchImpl = fetch, google, microsoft, persistTokens }) {
  const tokens = await refreshAccessToken(mailbox, { fetchImpl, google, microsoft });
  if (tokens.access_token !== mailbox.oauth?.access_token && persistTokens) {
    await persistTokens(tokens);
  }

  if (mailbox.provider === 'gmail') {
    const response = await fetchImpl('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokens.access_token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw: rfc822({ from: mailbox.email, to, toName, subject, html, replyTo }) }),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) return { accepted: false, delivered: false, error: body.error?.message || `HTTP ${response.status}` };
    return { accepted: true, delivered: false, providerRequestId: body.id || null };
  }

  const response = await fetchImpl('https://graph.microsoft.com/v1.0/me/sendMail', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokens.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(graphMessage({ to, toName, subject, html, replyTo })),
  });
  if (response.status !== 202 && !response.ok) {
    const body = await response.json().catch(() => ({}));
    return { accepted: false, delivered: false, error: body.error?.message || `HTTP ${response.status}` };
  }
  return { accepted: true, delivered: false, providerRequestId: null };
}

module.exports = { rfc822, graphMessage, refreshAccessToken, sendMailboxEmail };
