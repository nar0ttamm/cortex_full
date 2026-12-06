const { test } = require('node:test');
const assert = require('node:assert/strict');
const { renderMailboxMessage } = require('../services/comms/mailboxMessages');
const { rfc822, graphMessage } = require('../services/comms/mailboxSend');

test('a tenant mailbox message escapes lead input and keeps the subject', () => {
  const message = renderMailboxMessage('lead_thanks', { name: '<Asha>', delay: '2 minutes' });
  assert.equal(message.subject, 'Thank you for your inquiry');
  assert.match(message.html, /Hi &lt;Asha&gt;/);
  assert.equal(renderMailboxMessage('missing', {}), null);
});

test('an invite link is included only when it is https', () => {
  const safe = renderMailboxMessage('team_invite', {
    name: 'Asha',
    workspace: 'Trinitx',
    role: 'agent',
    set_password_url: 'https://crm.cortexflow.in/auth/callback',
    login_url: 'javascript:alert(1)',
  });
  assert.match(safe.html, /href="https:\/\/crm\.cortexflow\.in\/auth\/callback"/);
  assert.doesNotMatch(safe.html, /javascript/);
});

test('gmail raw mail and outlook payload use the connected mailbox content', () => {
  const raw = Buffer.from(rfc822({
    from: 'owner@gmail.com',
    to: 'lead@example.com',
    toName: 'Asha',
    subject: 'Hello',
    html: '<p>Hi</p>',
    replyTo: 'owner@gmail.com',
  }), 'base64url').toString('utf8');
  assert.match(raw, /From: owner@gmail.com/);
  assert.match(raw, /Subject: Hello/);
  assert.match(raw, /Reply-To: owner@gmail.com/);

  const graph = graphMessage({ to: 'lead@example.com', toName: 'Asha', subject: 'Hello', html: '<p>Hi</p>' });
  assert.equal(graph.message.subject, 'Hello');
  assert.equal(graph.message.toRecipients[0].emailAddress.address, 'lead@example.com');
  assert.equal(graph.saveToSentItems, true);
});
