/**
 * Tenant campaigns. Audience freezes at launch. Execution is the queue worker,
 * never a browser tab. Calling hours and the 3-attempt cap are platform rules.
 */

const db = require('../db');
const { getPlatformSettings } = require('./platformSettings');
const { toE164, isValidPhone, zonesForLead, inWindow, nextWindowStart } = require('./callingWindow');
const { channelDecision, normalizeAddress, readConsent, requireGrantFromSettings } = require('./consent');
const {
  OBJECTIVES, clampAttempts, clampRetryMinutes, classifyCampaignOutcome,
  canDialLead, campaignIsFinished, TERMINAL_LEAD_STATUSES,
} = require('./campaignPolicy');
const { getEntitlements, requireActive, requireFeature, requireRoom, EntitlementError } = require('./entitlements');
const { audit } = require('./audit');

const OPEN_LEAD = `('pending','queued','calling','no_answer','retry_scheduled','technical_failure','callback_requested')`;

class CampaignError extends Error {
  constructor(status, message, code = 'campaign') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function cleanFilter(raw) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const list = (v, max = 50) => (Array.isArray(v) ? v.map((x) => String(x).slice(0, 80)).filter(Boolean).slice(0, max) : []);
  return {
    project_id: typeof f.project_id === 'string' ? f.project_id : null,
    statuses: list(f.statuses),
    sources: list(f.sources),
    tags: list(f.tags),
    assigned_to: typeof f.assigned_to === 'string' ? f.assigned_to : null,
    lead_ids: list(f.lead_ids, 2000).filter((id) => /^[0-9a-f-]{36}$/i.test(id)),
    q: typeof f.q === 'string' ? f.q.trim().slice(0, 80) : '',
  };
}

function audienceSql(tenantId, filter) {
  const params = [tenantId];
  let where = 'l.tenant_id = $1';
  if (filter.project_id) {
    params.push(filter.project_id);
    where += ` AND l.project_id = $${params.length}`;
  }
  if (filter.statuses.length) {
    params.push(filter.statuses);
    where += ` AND l.status = ANY($${params.length}::text[])`;
  }
  if (filter.sources.length) {
    params.push(filter.sources);
    where += ` AND l.source = ANY($${params.length}::text[])`;
  }
  if (filter.tags.length) {
    params.push(filter.tags);
    where += ` AND COALESCE(l.metadata->'tags', '[]'::jsonb) ?| $${params.length}::text[]`;
  }
  if (filter.assigned_to) {
    params.push(filter.assigned_to);
    where += ` AND l.assigned_to = $${params.length}`;
  }
  if (filter.lead_ids.length) {
    params.push(filter.lead_ids);
    where += ` AND l.id = ANY($${params.length}::uuid[])`;
  }
  if (filter.q) {
    params.push(`%${filter.q}%`);
    where += ` AND (l.name ILIKE $${params.length} OR l.phone ILIKE $${params.length})`;
  }
  return { where, params };
}

async function previewAudience(tenantId, filter, { sample = 25 } = {}) {
  const { where, params } = audienceSql(tenantId, cleanFilter(filter));
  const [count, rows] = await Promise.all([
    db.query(`SELECT COUNT(*)::int AS n FROM leads l WHERE ${where}`, params),
    db.query(
      `SELECT l.id, l.name, l.phone, l.status, l.source, l.project_id FROM leads l WHERE ${where} ORDER BY l.created_at DESC LIMIT $${params.length + 1}`,
      [...params, sample]
    ),
  ]);
  return { count: count.rows[0].n, sample: rows.rows };
}

const WRITABLE = ['name', 'objective', 'project_id', 'offer', 'instructions', 'context', 'audience_filter', 'starts_at', 'ends_at', 'max_attempts', 'retry_interval_minutes', 'daily_call_limit', 'max_concurrent_calls', 'budget_calls', 'budget_minutes'];

function fieldsFromBody(body, limits) {
  const out = {};
  if (body.name != null) out.name = String(body.name).trim().slice(0, 160);
  if (body.objective != null) {
    if (!OBJECTIVES.includes(body.objective)) throw new CampaignError(400, 'Unknown campaign objective');
    out.objective = body.objective;
  }
  if (body.project_id !== undefined) out.project_id = body.project_id || null;
  if (body.offer !== undefined) out.offer = body.offer ? String(body.offer).slice(0, 500) : null;
  if (body.instructions !== undefined) out.instructions = body.instructions ? String(body.instructions).slice(0, 4000) : null;
  if (body.context && typeof body.context === 'object') out.context = body.context;
  if (body.audience_filter) out.audience_filter = cleanFilter(body.audience_filter);
  if (body.starts_at !== undefined) out.starts_at = body.starts_at || null;
  if (body.ends_at !== undefined) out.ends_at = body.ends_at || null;
  if (body.max_attempts != null) out.max_attempts = clampAttempts(body.max_attempts, limits.max_attempts);
  if (body.retry_interval_minutes != null) out.retry_interval_minutes = clampRetryMinutes(body.retry_interval_minutes, limits);
  if (body.daily_call_limit !== undefined) out.daily_call_limit = body.daily_call_limit ? Math.max(1, Number(body.daily_call_limit)) : null;
  if (body.max_concurrent_calls != null) out.max_concurrent_calls = Math.min(10, Math.max(1, Number(body.max_concurrent_calls) || 1));
  if (body.budget_calls !== undefined) out.budget_calls = body.budget_calls ? Math.max(1, Number(body.budget_calls)) : null;
  if (body.budget_minutes !== undefined) out.budget_minutes = body.budget_minutes ? Math.max(1, Number(body.budget_minutes)) : null;
  return out;
}

async function assertCampaignRoom(tenantId, adding = 1) {
  const ent = await getEntitlements(tenantId);
  requireActive(ent);
  requireFeature(ent, 'campaigns');
  requireRoom(ent, 'active_campaigns', adding, 'active campaigns');
  return ent;
}

async function createCampaign(tenantId, userId, body) {
  const settings = await getPlatformSettings();
  const fields = fieldsFromBody(body, settings.campaign_limits);
  if (!fields.name) throw new CampaignError(400, 'Campaign name is required');
  if (fields.project_id) {
    const owned = await db.query('SELECT id FROM projects WHERE id = $1 AND tenant_id = $2', [fields.project_id, tenantId]);
    if (!owned.rows[0]) throw new CampaignError(400, 'That project is not in this workspace');
  }
  const r = await db.query(
    `INSERT INTO campaigns (tenant_id, name, objective, project_id, offer, instructions, context, audience_filter,
        starts_at, ends_at, max_attempts, retry_interval_minutes, daily_call_limit, max_concurrent_calls,
        budget_calls, budget_minutes, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
    [
      tenantId, fields.name, fields.objective || 'qualify', fields.project_id || null, fields.offer || null,
      fields.instructions || null, JSON.stringify(fields.context || {}), JSON.stringify(fields.audience_filter || {}),
      fields.starts_at || null, fields.ends_at || null, fields.max_attempts || 3, fields.retry_interval_minutes || 240,
      fields.daily_call_limit || null, fields.max_concurrent_calls || 1, fields.budget_calls || null, fields.budget_minutes || null,
      userId || null,
    ]
  );
  await audit({ tenantId, userId, action: 'campaign_created', entityType: 'campaign', entityId: r.rows[0].id, metadata: { name: fields.name } });
  return r.rows[0];
}

async function updateCampaign(tenantId, userId, id, body) {
  const existing = await loadCampaign(tenantId, id);
  if (!['draft', 'paused', 'scheduled'].includes(existing.status)) {
    throw new CampaignError(409, 'Only a draft, scheduled, or paused campaign can be edited');
  }
  const settings = await getPlatformSettings();
  const fields = fieldsFromBody(body, settings.campaign_limits);
  if (fields.project_id) {
    const owned = await db.query('SELECT id FROM projects WHERE id = $1 AND tenant_id = $2', [fields.project_id, tenantId]);
    if (!owned.rows[0]) throw new CampaignError(400, 'That project is not in this workspace');
  }
  const sets = [];
  const params = [];
  for (const key of WRITABLE) {
    if (fields[key] === undefined) continue;
    params.push(key === 'context' || key === 'audience_filter' ? JSON.stringify(fields[key]) : fields[key]);
    sets.push(`${key} = $${params.length}`);
  }
  if (!sets.length) return existing;
  params.push(userId || null, id, tenantId);
  const r = await db.query(
    `UPDATE campaigns SET ${sets.join(', ')}, updated_by = $${params.length - 2}, updated_at = NOW()
     WHERE id = $${params.length - 1} AND tenant_id = $${params.length} RETURNING *`,
    params
  );
  return r.rows[0];
}

async function loadCampaign(tenantId, id) {
  const r = await db.query('SELECT * FROM campaigns WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!r.rows[0]) throw new CampaignError(404, 'Campaign not found');
  return r.rows[0];
}

async function listCampaigns(tenantId) {
  const r = await db.query(
    `SELECT c.*, p.name AS project_name,
        (SELECT COUNT(*)::int FROM campaign_leads cl WHERE cl.campaign_id = c.id) AS audience_size
     FROM campaigns c
     LEFT JOIN projects p ON p.id = c.project_id
     WHERE c.tenant_id = $1
     ORDER BY c.created_at DESC
     LIMIT 200`,
    [tenantId]
  );
  return r.rows;
}

async function campaignStats(tenantId, id) {
  const r = await db.query(
    `SELECT
       COUNT(*)::int AS audience,
       COUNT(*) FILTER (WHERE status NOT IN ('suppressed','opted_out','invalid_number'))::int AS eligible,
       COUNT(*) FILTER (WHERE attempt_count > 0)::int AS attempted_leads,
       COUNT(*) FILTER (WHERE status IN ('interested','not_interested','meeting_booked','callback_requested','completed','no_answer'))::int AS reached,
       COUNT(*) FILTER (WHERE status = 'interested')::int AS interested,
       COUNT(*) FILTER (WHERE status = 'not_interested')::int AS not_interested,
       COUNT(*) FILTER (WHERE status = 'callback_requested')::int AS callbacks,
       COUNT(*) FILTER (WHERE status = 'meeting_booked')::int AS meetings,
       COUNT(*) FILTER (WHERE transferred)::int AS transfers,
       COUNT(*) FILTER (WHERE status IN ('suppressed','opted_out'))::int AS suppressed,
       COUNT(*) FILTER (WHERE status = 'technical_failure')::int AS technical_failures,
       COUNT(*) FILTER (WHERE status IN ${OPEN_LEAD})::int AS open_leads,
       COALESCE(SUM(attempt_count), 0)::int AS attempts
     FROM campaign_leads WHERE campaign_id = $1 AND tenant_id = $2`,
    [id, tenantId]
  );
  const calls = await db.query(
    `SELECT COUNT(*) FILTER (WHERE LOWER(status) <> 'failed')::int AS calls_attempted,
            COUNT(*) FILTER (WHERE COALESCE(duration_seconds,0) >= 10)::int AS connected,
            COALESCE(SUM(duration_seconds) FILTER (WHERE COALESCE(duration_seconds,0) >= 10), 0)::int AS talk_seconds
     FROM calls WHERE campaign_id = $1 AND tenant_id = $2`,
    [id, tenantId]
  );
  const s = r.rows[0];
  const c = calls.rows[0];
  return {
    ...s,
    calls_attempted: c.calls_attempted,
    connected: c.connected,
    talk_minutes: Math.round((c.talk_seconds / 60) * 10) / 10,
    conversion_rate: s.reached ? Math.round((s.interested + s.meetings) / s.reached * 1000) / 10 : null,
  };
}

async function listCampaignLeads(tenantId, id, { status, limit = 50, offset = 0 } = {}) {
  const params = [id, tenantId];
  let where = 'cl.campaign_id = $1 AND cl.tenant_id = $2';
  if (status) {
    params.push(status);
    where += ` AND cl.status = $${params.length}`;
  }
  params.push(Math.min(limit, 200), offset);
  const r = await db.query(
    `SELECT cl.id, cl.lead_id, cl.status, cl.attempt_count, cl.next_attempt_at, cl.last_outcome, cl.callback_at,
            cl.outcome_reason, cl.transferred, l.name, l.phone
     FROM campaign_leads cl
     JOIN leads l ON l.id = cl.lead_id
     WHERE ${where}
     ORDER BY cl.updated_at DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return r.rows;
}

async function seedAudience(client, campaign, addedVia) {
  const filter = cleanFilter(campaign.audience_filter);
  if (campaign.project_id && !filter.project_id) filter.project_id = campaign.project_id;
  const { where, params } = audienceSql(campaign.tenant_id, filter);
  const idParam = params.length + 1;
  const viaParam = params.length + 2;
  const inserted = await client.query(
    `INSERT INTO campaign_leads (campaign_id, tenant_id, lead_id, phone, timezone, status, added_via)
     SELECT $${idParam}, l.tenant_id, l.id, l.phone, NULLIF(l.metadata->>'timezone', ''),
       CASE
         WHEN l.phone IS NULL OR l.phone = '' THEN 'invalid_number'
         WHEN l.channel_consent->>'call' IN ('denied','opted_out') THEN 'opted_out'
         ELSE 'pending'
       END,
       $${viaParam}
     FROM leads l
     WHERE ${where}
       AND NOT EXISTS (SELECT 1 FROM campaign_leads x WHERE x.campaign_id = $${idParam} AND x.lead_id = l.id)
     ON CONFLICT (campaign_id, lead_id) DO NOTHING
     RETURNING id`,
    [...params, campaign.id, addedVia]
  );
  if (inserted.rows.length) {
    await client.query(
      `UPDATE campaign_leads cl SET status = 'suppressed'
       WHERE cl.campaign_id = $1 AND cl.status = 'pending'
         AND EXISTS (
           SELECT 1 FROM communication_suppressions s
           WHERE s.tenant_id = cl.tenant_id AND s.channel = 'call' AND s.address = regexp_replace(lower(cl.phone), '[^0-9+]', '', 'g')
         )`,
      [campaign.id]
    );
  }
  return inserted.rowCount;
}

async function launchCampaign(tenantId, userId, id, { schedule = false } = {}) {
  const current = await loadCampaign(tenantId, id);
  await assertCampaignRoom(tenantId, ['scheduled', 'paused', 'running'].includes(current.status) ? 0 : 1);
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query('SELECT * FROM campaigns WHERE id = $1 AND tenant_id = $2 FOR UPDATE', [id, tenantId]);
    const campaign = locked.rows[0];
    if (!campaign) throw new CampaignError(404, 'Campaign not found');
    if (!['draft', 'scheduled', 'paused'].includes(campaign.status)) throw new CampaignError(409, 'This campaign cannot be launched');
    const ctx = campaign.context || {};
    if (ctx.kind === 'evergreen' && ctx.enabled !== true) {
      throw new CampaignError(409, 'New enquiries calling is off. Turn it on for this project before launching.', 'evergreen_off');
    }
    if (!campaign.project_id && !(campaign.context && campaign.context.offer_only)) {
      // A project is required so the agent has something real to talk about.
    }
    if (campaign.ends_at && campaign.starts_at && new Date(campaign.ends_at) <= new Date(campaign.starts_at)) {
      throw new CampaignError(400, 'End must be after the start');
    }
    const added = await seedAudience(client, campaign, 'launch');
    const startLater = schedule || (campaign.starts_at && new Date(campaign.starts_at).getTime() > Date.now());
    const status = startLater ? 'scheduled' : 'running';
    const updated = await client.query(
      `UPDATE campaigns SET status = $2, audience_frozen_at = COALESCE(audience_frozen_at, NOW()),
          launched_at = COALESCE(launched_at, NOW()), updated_by = $3, updated_at = NOW(), pause_reason = NULL
       WHERE id = $1 RETURNING *`,
      [id, status, userId || null]
    );
    await client.query('COMMIT');
    await require('./kbIngest').refreshKnowledgeBrief(tenantId, id).catch((err) => console.warn('[campaign] brief failed:', err.message));
    await audit({ tenantId, userId, action: 'campaign_launched', entityType: 'campaign', entityId: id, metadata: { status, added } });
    return { campaign: updated.rows[0], added };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function refreshAudience(tenantId, userId, id) {
  const campaign = await loadCampaign(tenantId, id);
  if (!['running', 'paused', 'scheduled'].includes(campaign.status)) {
    throw new CampaignError(409, 'Audience can be refreshed only while the campaign is scheduled, running, or paused');
  }
  const client = await db.getPool().connect();
  try {
    await client.query('BEGIN');
    const added = await seedAudience(client, campaign, 'refresh');
    await client.query('COMMIT');
    await audit({ tenantId, userId, action: 'campaign_audience_refreshed', entityType: 'campaign', entityId: id, metadata: { added } });
    return { added };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function setStatus(tenantId, userId, id, status, extra = {}) {
  const campaign = await loadCampaign(tenantId, id);
  const allowed = {
    paused: ['running', 'scheduled'],
    running: ['paused'],
    cancelled: ['draft', 'scheduled', 'running', 'paused', 'failed'],
  };
  if (!allowed[status] || !allowed[status].includes(campaign.status)) {
    throw new CampaignError(409, `Cannot move a ${campaign.status} campaign to ${status}`);
  }
  if (status === 'running') await assertCampaignRoom(tenantId, 0);
  const r = await db.query(
    `UPDATE campaigns SET status = $2, pause_reason = $3, updated_by = $4, updated_at = NOW(),
        cancelled_at = CASE WHEN $2 = 'cancelled' THEN NOW() ELSE cancelled_at END
     WHERE id = $1 RETURNING *`,
    [id, status, extra.reason || null, userId || null]
  );
  if (status === 'paused' || status === 'cancelled') {
    await db.query(
      `UPDATE call_queue SET status = 'cancelled', updated_at = NOW()
       WHERE campaign_id = $1 AND status IN ('queued','retry_scheduled')`,
      [id]
    );
    if (status === 'cancelled') {
      await db.query(
        `UPDATE campaign_leads SET status = 'cancelled', updated_at = NOW()
         WHERE campaign_id = $1 AND status IN ${OPEN_LEAD}`,
        [id]
      );
    }
  }
  await audit({ tenantId, userId, action: `campaign_${status}`, entityType: 'campaign', entityId: id, metadata: { reason: extra.reason || null } });
  return r.rows[0];
}

async function suspendCampaign(id, actor, reason) {
  const r = await db.query(
    `UPDATE campaigns SET status = 'paused', suspended_at = NOW(), suspended_reason = $2, suspended_by = $3,
        pause_reason = $2, updated_at = NOW()
     WHERE id = $1 AND status IN ('running','scheduled') RETURNING id, tenant_id, status`,
    [id, String(reason || 'Suspended by platform').slice(0, 300), actor || null]
  );
  if (!r.rows[0]) throw new CampaignError(404, 'No running campaign with that id');
  await db.query(
    `UPDATE call_queue SET status = 'cancelled', updated_at = NOW()
     WHERE campaign_id = $1 AND status IN ('queued','retry_scheduled')`,
    [id]
  );
  await audit({ tenantId: r.rows[0].tenant_id, action: 'campaign_suspended', entityType: 'campaign', entityId: id, metadata: { actor, reason } });
  return { id, status: 'paused' };
}

async function emergencyStop(tenantId, userId, reason) {
  await db.query(
    `UPDATE tenants SET settings = COALESCE(settings, '{}'::jsonb) || $2::jsonb WHERE id = $1`,
    [tenantId, JSON.stringify({ calling_paused: true, calling_paused_reason: reason || 'Emergency stop' })]
  );
  await db.query(
    `UPDATE campaigns SET status = 'paused', pause_reason = $2, updated_at = NOW()
     WHERE tenant_id = $1 AND status IN ('running','scheduled')`,
    [tenantId, reason || 'Emergency stop']
  );
  await db.query(
    `UPDATE call_queue SET status = 'cancelled', updated_at = NOW()
     WHERE tenant_id = $1 AND status IN ('queued','retry_scheduled')`,
    [tenantId]
  );
  await audit({ tenantId, userId, action: 'calling_emergency_stop', entityType: 'tenant', entityId: tenantId, metadata: { reason: reason || null } });
}

async function resumeCalling(tenantId, userId) {
  await db.query(
    `UPDATE tenants SET settings = COALESCE(settings, '{}'::jsonb) - 'calling_paused' - 'calling_paused_reason' WHERE id = $1`,
    [tenantId]
  );
  await audit({ tenantId, userId, action: 'calling_resumed', entityType: 'tenant', entityId: tenantId });
}

function initialLeadStatus(lead, suppressed) {
  if (!isValidPhone(lead.phone)) return 'invalid_number';
  const consent = channelDecision({
    channel: 'call',
    consent: readConsent(lead),
    suppressed,
    requireGrant: requireGrantFromSettings(lead.settings, 'call'),
  });
  if (!consent.allowed && consent.reason === 'opted_out') return 'opted_out';
  if (!consent.allowed && consent.reason === 'suppressed') return 'suppressed';
  if (!consent.allowed) return 'suppressed';
  return null;
}

/** Queue due leads for running campaigns. Does not dial; the queue worker does. */
async function tickCampaigns({ limit = 40 } = {}) {
  const settings = await getPlatformSettings();
  if (settings.emergency_stop?.active) return { skipped: true, reason: 'platform_emergency_stop', queued: 0 };

  await db.query(
    `UPDATE campaigns SET status = 'running', updated_at = NOW()
     WHERE status = 'scheduled' AND (starts_at IS NULL OR starts_at <= NOW())
       AND (ends_at IS NULL OR ends_at > NOW())`
  );

  const campaigns = await db.query(
    `SELECT c.*, t.settings AS tenant_settings
     FROM campaigns c
     JOIN tenants t ON t.id = c.tenant_id
     WHERE c.status = 'running' AND (c.ends_at IS NULL OR c.ends_at > NOW())
       AND COALESCE(t.settings->>'calling_paused', 'false') <> 'true'
       AND t.status IS DISTINCT FROM 'suspended'
     ORDER BY c.launched_at NULLS LAST
     LIMIT 20`
  );

  let queued = 0;
  for (const campaign of campaigns.rows) {
    if (queued >= limit) break;
    try {
      const ent = await getEntitlements(campaign.tenant_id);
      if (!ent.active || ent.calling_paused) continue;
    } catch {
      continue;
    }
    const room = Math.min(limit - queued, campaign.max_concurrent_calls || 1);
    const active = await db.query(
      `SELECT COUNT(*)::int AS n FROM campaign_leads WHERE campaign_id = $1 AND status IN ('queued','calling')`,
      [campaign.id]
    );
    const slots = room - active.rows[0].n;
    if (slots <= 0) continue;

    const usage = await db.query(
      `SELECT COUNT(*) FILTER (WHERE created_at >= date_trunc('day', NOW()))::int AS today,
              COUNT(*) FILTER (WHERE LOWER(status) <> 'failed')::int AS total,
              COALESCE(SUM(duration_seconds) FILTER (WHERE duration_seconds >= 10), 0)::int / 60 AS minutes
       FROM calls WHERE campaign_id = $1`,
      [campaign.id]
    );
    const used = usage.rows[0];
    if (campaign.budget_calls && used.total >= campaign.budget_calls) continue;
    if (campaign.budget_minutes && used.minutes >= campaign.budget_minutes) continue;
    if (campaign.daily_call_limit && used.today >= campaign.daily_call_limit) continue;

    const due = await db.query(
      `SELECT cl.*, l.channel_consent, l.metadata, l.phone AS lead_phone, t.settings
       FROM campaign_leads cl
       JOIN leads l ON l.id = cl.lead_id
       JOIN tenants t ON t.id = cl.tenant_id
       WHERE cl.campaign_id = $1
         AND (
           cl.status IN ('pending','retry_scheduled','no_answer','technical_failure')
           OR (cl.status = 'callback_requested' AND cl.callback_at IS NOT NULL AND cl.callback_at <= NOW())
         )
         AND (cl.next_attempt_at IS NULL OR cl.next_attempt_at <= NOW())
       ORDER BY cl.next_attempt_at NULLS FIRST, cl.added_at
       LIMIT $2`,
      [campaign.id, slots * 3]
    );

    const window = settings.calling_window;
    for (const lead of due.rows) {
      if (queued >= limit) break;
      const phone = toE164(lead.lead_phone || lead.phone);
      const zones = zonesForLead({ phone, metadata: lead.metadata }, window.default_timezone);
      const now = new Date();
      const windowOk = inWindow(now, zones, window);
      const suppressed = lead.status === 'suppressed';
      const consent = channelDecision({
        channel: 'call',
        consent: readConsent(lead),
        suppressed,
        requireGrant: requireGrantFromSettings(lead.settings, 'call'),
      });
      const callbackDue = lead.status === 'callback_requested';
      const decision = canDialLead({
        campaignStatus: 'running',
        leadStatus: lead.status,
        attemptCount: lead.attempt_count,
        maxAttempts: campaign.max_attempts,
        nextAttemptAt: lead.next_attempt_at,
        now,
        inWindow: windowOk,
        locked: false,
        consentAllowed: consent.allowed,
        suppressed,
        budgetRemaining: true,
        dailyRemaining: true,
        callbackDue,
      });
      if (!decision.ok && decision.reason === 'outside_window') {
        const next = nextWindowStart(now, zones, window);
        if (next) {
          await db.query(
            `UPDATE campaign_leads SET status = CASE WHEN status = 'pending' THEN 'pending' ELSE 'retry_scheduled' END,
               next_attempt_at = $2, updated_at = NOW() WHERE id = $1`,
            [lead.id, next.toISOString()]
          );
        }
        continue;
      }
      if (!decision.ok && (decision.reason === 'no_consent' || decision.reason === 'suppressed')) {
        await db.query(
          `UPDATE campaign_leads SET status = $2, updated_at = NOW() WHERE id = $1 AND status NOT IN ('opted_out','suppressed')`,
          [lead.id, decision.reason === 'suppressed' ? 'suppressed' : 'suppressed']
        );
        continue;
      }
      if (!isValidPhone(phone)) {
        await db.query(`UPDATE campaign_leads SET status = 'invalid_number', updated_at = NOW() WHERE id = $1`, [lead.id]);
        continue;
      }
      if (!decision.ok) continue;

      const lock = await db.query(
        `INSERT INTO contact_locks (tenant_id, phone, campaign_id, campaign_lead_id, locked_until)
         VALUES ($1, $2, $3, $4, NOW() + INTERVAL '20 minutes')
         ON CONFLICT (tenant_id, phone) DO UPDATE
           SET campaign_id = EXCLUDED.campaign_id, campaign_lead_id = EXCLUDED.campaign_lead_id,
               locked_until = EXCLUDED.locked_until, created_at = NOW()
           WHERE contact_locks.locked_until < NOW()
         RETURNING phone`,
        [campaign.tenant_id, normalizeAddress('call', phone), campaign.id, lead.id]
      );
      if (!lock.rows[0]) continue;

      const attempt = (lead.attempt_count || 0) + (callbackDue ? 0 : 1);
      const key = `camp:${lead.id}:${callbackDue ? 'cb' + lead.callback_count : attempt}`;
      try {
        await db.query(
          `INSERT INTO call_queue (tenant_id, project_id, lead_id, priority, scheduled_at, status, attempt_count, campaign_id, campaign_lead_id, idempotency_key)
           VALUES ($1, $2, $3, 4, NOW(), 'queued', 0, $4, $5, $6)`,
          [campaign.tenant_id, campaign.project_id, lead.lead_id, campaign.id, lead.id, key]
        );
      } catch (err) {
        if (err.code === '23505') continue;
        await releaseLock(campaign.tenant_id, phone);
        throw err;
      }
      await db.query(
        `UPDATE campaign_leads SET status = 'queued', updated_at = NOW() WHERE id = $1`,
        [lead.id]
      );
      queued += 1;
    }

    const open = await db.query(
      `SELECT COUNT(*)::int AS n FROM campaign_leads WHERE campaign_id = $1 AND status IN ${OPEN_LEAD}`,
      [campaign.id]
    );
    if (campaignIsFinished({ endsAt: campaign.ends_at, openLeads: open.rows[0].n })) {
      await db.query(
        `UPDATE campaigns SET status = 'completed', completed_at = NOW(), updated_at = NOW() WHERE id = $1 AND status = 'running'`,
        [campaign.id]
      );
    }
  }

  await db.query(
    `UPDATE campaigns SET status = 'completed', completed_at = NOW(), updated_at = NOW()
     WHERE status = 'running' AND ends_at IS NOT NULL AND ends_at <= NOW()`
  );
  return { queued };
}

async function releaseLock(tenantId, phone) {
  await db.query(
    'DELETE FROM contact_locks WHERE tenant_id = $1 AND phone = $2',
    [tenantId, normalizeAddress('call', phone)]
  ).catch(() => {});
}

async function applyCallOutcome({ tenantId, callId, leadId, outcome, systemFailure = false, callbackIso = null }) {
  const row = await db.query(
    `SELECT cl.*, c.max_attempts, c.retry_interval_minutes, c.id AS cid
     FROM campaign_leads cl
     JOIN campaigns c ON c.id = cl.campaign_id
     WHERE cl.tenant_id = $1 AND (cl.last_call_id = $2 OR (cl.lead_id = $3 AND cl.status = 'calling'))
     ORDER BY cl.updated_at DESC LIMIT 1`,
    [tenantId, callId, leadId]
  );
  const lead = row.rows[0];
  if (!lead) return null;
  const settings = await getPlatformSettings();
  const decision = classifyCampaignOutcome({
    outcome,
    attemptCount: lead.attempt_count,
    maxAttempts: lead.max_attempts,
    systemFailure,
    callbackCount: lead.callback_count,
    maxCallbacks: settings.campaign_limits.max_callbacks || 2,
  });
  let status = decision.status;
  let nextAt = null;
  if (decision.retry) {
    const delayMin = decision.consumeAttempt ? lead.retry_interval_minutes : 15;
    const proposed = new Date(Date.now() + delayMin * 60 * 1000);
    const phoneRow = await db.query('SELECT phone, metadata FROM leads WHERE id = $1 AND tenant_id = $2', [lead.lead_id, tenantId]);
    const window = settings.calling_window;
    const zones = zonesForLead({ phone: phoneRow.rows[0]?.phone, metadata: phoneRow.rows[0]?.metadata }, window.default_timezone);
    nextAt = (nextWindowStart(proposed, zones, window) || proposed).toISOString();
    if ((lead.system_failures || 0) >= 3 && !decision.consumeAttempt) {
      status = 'technical_failure';
      nextAt = null;
    }
  }
  if (decision.scheduleCallback && callbackIso) {
    nextAt = null;
  }
  await db.query(
    `UPDATE campaign_leads SET
       status = $2,
       attempt_count = attempt_count + $3,
       system_failures = system_failures + $4,
       callback_count = callback_count + $5,
       next_attempt_at = $6,
       callback_at = COALESCE($7, callback_at),
       last_outcome = $8,
       outcome_reason = $9,
       updated_at = NOW()
     WHERE id = $1`,
    [
      lead.id, status, decision.consumeAttempt ? 1 : 0, decision.consumeAttempt ? 0 : 1,
      decision.scheduleCallback ? 1 : 0, nextAt, decision.scheduleCallback ? callbackIso : null,
      outcome, decision.reason || null,
    ]
  );
  await db.query(
    `UPDATE call_queue SET status = $2, updated_at = NOW()
     WHERE campaign_lead_id = $1 AND status IN ('calling','processing','queued')`,
    [lead.id, TERMINAL_LEAD_STATUSES.has(status) || status === 'no_answer' || status === 'technical_failure' ? 'completed' : 'completed']
  );
  const phone = await db.query('SELECT phone FROM leads WHERE id = $1', [lead.lead_id]);
  if (phone.rows[0]) await releaseLock(tenantId, phone.rows[0].phone);
  if (decision.scheduleCallback) {
    await db.query(
      `INSERT INTO lead_tasks (tenant_id, lead_id, type, title, due_at, source, call_id, campaign_id)
       VALUES ($1, $2, 'callback', 'AI requested a callback', $3, 'ai', $4, $5)`,
      [tenantId, lead.lead_id, callbackIso, callId, lead.cid]
    ).catch(() => {});
  }
  return { status };
}

async function ensureNewEnquiries(tenantId, userId, projectId) {
  const owned = await db.query('SELECT id, name FROM projects WHERE id = $1 AND tenant_id = $2', [projectId, tenantId]);
  if (!owned.rows[0]) throw new CampaignError(400, 'That project is not in this workspace');
  const existing = await db.query(
    `SELECT * FROM campaigns
     WHERE tenant_id = $1 AND project_id = $2 AND context->>'kind' = 'evergreen'
     ORDER BY created_at DESC LIMIT 1`,
    [tenantId, projectId]
  );
  if (existing.rows[0]) return existing.rows[0];
  return createCampaign(tenantId, userId, {
    name: `New enquiries · ${owned.rows[0].name || 'project'}`.slice(0, 120),
    objective: 'qualify',
    project_id: projectId,
    context: { kind: 'evergreen', enabled: false },
  });
}

async function markCampaignLeadCalling(campaignLeadId, callId) {
  if (!campaignLeadId) return;
  await db.query(
    `UPDATE campaign_leads SET status = 'calling', last_call_id = $2, last_attempt_at = NOW(), updated_at = NOW() WHERE id = $1`,
    [campaignLeadId, callId]
  );
}

module.exports = {
  CampaignError,
  cleanFilter,
  previewAudience,
  createCampaign,
  updateCampaign,
  loadCampaign,
  listCampaigns,
  campaignStats,
  listCampaignLeads,
  launchCampaign,
  ensureNewEnquiries,
  refreshAudience,
  setStatus,
  suspendCampaign,
  emergencyStop,
  resumeCalling,
  tickCampaigns,
  applyCallOutcome,
  markCampaignLeadCalling,
  releaseLock,
  initialLeadStatus,
};
