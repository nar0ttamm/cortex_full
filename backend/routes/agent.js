/**
 * One shared AI sales agent per tenant. Campaigns supply context at call time;
 * they do not get their own agent.
 */
const { Router } = require('express');
const db = require('../db');
const asyncHandler = require('../utils/asyncHandler');
const { requireRole } = require('../middleware/access');
const { auditFromReq } = require('../services/audit');

const router = Router();

const DEFAULTS = {
  agent_name: 'Priya',
  agent_gender: 'female',
  introduction: '',
  voice_id: null,
  voice_style: 'warm',
  languages: ['hinglish', 'hindi', 'english'],
  default_language: 'hinglish',
  sales_methodology: '',
  qualification_questions: [],
  objection_handling: [],
  handoff_policy: { enabled: true, triggers: ['customer_asks_for_human', 'pricing_negotiation', 'high_intent'], fallback_profile_ids: [] },
  compliance_restrictions: '',
  instructions: '',
};

function cleanList(value, max = 20) {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    if (typeof item === 'string') return item.slice(0, 400);
    if (item && typeof item === 'object') {
      return { prompt: String(item.prompt || item.q || '').slice(0, 400), response: String(item.response || item.a || '').slice(0, 600) };
    }
    return null;
  }).filter((item) => item && (typeof item === 'string' ? item : item.prompt)).slice(0, max);
}

router.get('/agent', asyncHandler(async (req, res) => {
  const r = await db.query('SELECT * FROM agent_profiles WHERE tenant_id = $1', [req.tenantId]);
  res.json({ agent: r.rows[0] || { ...DEFAULTS, tenant_id: req.tenantId, persisted: false } });
}));

router.put('/agent', requireRole(), asyncHandler(async (req, res) => {
  const b = req.body || {};
  const languages = Array.isArray(b.languages) ? b.languages.filter((l) => ['english', 'hindi', 'hinglish'].includes(l)) : DEFAULTS.languages;
  const r = await db.query(
    `INSERT INTO agent_profiles (
       tenant_id, agent_name, introduction, voice_id, voice_style, languages, default_language,
       sales_methodology, qualification_questions, objection_handling, handoff_policy,
       compliance_restrictions, instructions, updated_by, agent_gender, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW())
     ON CONFLICT (tenant_id) DO UPDATE SET
       agent_name = EXCLUDED.agent_name, agent_gender = EXCLUDED.agent_gender, introduction = EXCLUDED.introduction, voice_id = EXCLUDED.voice_id,
       voice_style = EXCLUDED.voice_style, languages = EXCLUDED.languages, default_language = EXCLUDED.default_language,
       sales_methodology = EXCLUDED.sales_methodology, qualification_questions = EXCLUDED.qualification_questions,
       objection_handling = EXCLUDED.objection_handling, handoff_policy = EXCLUDED.handoff_policy,
       compliance_restrictions = EXCLUDED.compliance_restrictions, instructions = EXCLUDED.instructions,
       updated_by = EXCLUDED.updated_by, updated_at = NOW()
     RETURNING *`,
    [
      req.tenantId,
      String(b.agent_name || DEFAULTS.agent_name).slice(0, 80),
      b.introduction ? String(b.introduction).slice(0, 500) : null,
      b.voice_id ? String(b.voice_id).slice(0, 80) : null,
      ['warm', 'formal', 'concise'].includes(b.voice_style) ? b.voice_style : 'warm',
      languages.length ? languages : DEFAULTS.languages,
      ['english', 'hindi', 'hinglish'].includes(b.default_language) ? b.default_language : 'hinglish',
      b.sales_methodology ? String(b.sales_methodology).slice(0, 2000) : null,
      JSON.stringify(cleanList(b.qualification_questions)),
      JSON.stringify(cleanList(b.objection_handling)),
      JSON.stringify(b.handoff_policy && typeof b.handoff_policy === 'object' ? b.handoff_policy : DEFAULTS.handoff_policy),
      b.compliance_restrictions ? String(b.compliance_restrictions).slice(0, 2000) : null,
      b.instructions ? String(b.instructions).slice(0, 4000) : null,
      req.userId || null,
      ['female', 'male', 'neutral'].includes(b.agent_gender) ? b.agent_gender : 'female',
    ]
  );
  void auditFromReq(req, 'agent_updated', 'agent_profile', r.rows[0].id, {});
  res.json({ agent: r.rows[0] });
}));

module.exports = router;
