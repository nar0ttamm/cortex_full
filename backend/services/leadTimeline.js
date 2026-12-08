function asArray(value) {
  return Array.isArray(value) ? value : [];
}

const MESSAGE_STATUS = {
  skipped: 'Not sent (channel not connected)',
  needs_manual: 'Waiting for someone to send it',
  pending: 'Queued',
  sent: 'Sent',
  delivered: 'Delivered',
  opened: 'Opened',
  read: 'Read',
  failed: 'Failed',
};

function humanize(value) {
  if (!value) return '';
  const text = String(value).replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function messageTitle(channel, direction) {
  const name = { whatsapp: 'WhatsApp', email: 'Email', sms: 'SMS' }[String(channel || '').toLowerCase()] || humanize(channel) || 'Message';
  const to = {
    to_lead: 'to the lead',
    to_admin: 'to the workspace admin',
    outbound: 'sent',
    inbound: 'received',
  }[String(direction || '').toLowerCase()];
  return to ? `${name} ${to}` : name;
}

function buildTimeline({ lead, calls = [], communications = [], appointments = [] }) {
  const events = [];
  if (lead?.created_at) {
    events.push({
      type: 'created',
      at: lead.created_at,
      title: 'Lead created',
      detail: lead.source ? `Source: ${lead.source}` : null,
      actor: null,
    });
  }
  asArray(lead?.metadata?.status_history).forEach((entry) => {
    const at = entry.at || entry.timestamp;
    if (!at) return;
    events.push({
      type: 'status',
      at,
      title: `Status set to ${humanize(entry.to || entry.status) || 'unknown'}`,
      detail: entry.from ? `From ${humanize(entry.from)}` : null,
      actor: entry.by || null,
    });
  });
  asArray(lead?.metadata?.assignment_history).forEach((entry) => {
    if (!entry.at) return;
    events.push({
      type: 'assignment',
      at: entry.at,
      title: entry.action === 'claim' ? 'Lead claimed' : 'Lead assignment changed',
      detail: entry.to ? `Assigned to ${entry.to}` : 'Unassigned',
      actor: entry.by || null,
    });
  });
  asArray(lead?.metadata?.notes).forEach((note) => {
    if (!note.timestamp) return;
    events.push({
      type: 'note',
      at: note.timestamp,
      title: 'Note added',
      detail: note.text || null,
      actor: note.author || null,
    });
  });
  calls.forEach((call) => {
    const at = call.started_at || call.created_at;
    if (!at) return;
    events.push({
      type: 'call',
      at,
      title: `AI call ${humanize(call.status) || 'recorded'}`,
      detail: humanize(call.outcome) || null,
      actor: null,
    });
  });
  communications.forEach((message) => {
    if (!message.created_at) return;
    events.push({
      type: 'message',
      at: message.created_at,
      title: messageTitle(message.channel, message.direction),
      detail: MESSAGE_STATUS[message.status] || humanize(message.status) || null,
      actor: null,
    });
  });
  appointments.forEach((appointment) => {
    if (!appointment.scheduled_at) return;
    events.push({
      type: 'appointment',
      at: appointment.scheduled_at,
      title: appointment.title || 'Site visit',
      detail: humanize(appointment.status) || null,
      actor: null,
    });
  });
  return events
    .filter((event) => event.at)
    .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
}

module.exports = { buildTimeline };
