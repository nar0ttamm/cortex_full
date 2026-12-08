// Load environment variables (local dev only — Vercel injects them automatically).
if (process.env.NODE_ENV !== 'production') {
  require('dotenv').config();
  const path = require('path');
  const fs = require('fs');
  const vercelEnv = path.join(__dirname, '.vercel', '.env.production.local');
  if (fs.existsSync(vercelEnv)) require('dotenv').config({ path: vercelEnv });
}

const express = require('express');
const cors = require('cors');

const app = express();
const config = require('./config');
const { requireUser, isPublicPath } = require('./middleware/auth');
const { rateLimit, clientIp } = require('./middleware/rateLimit');

// ─── Middleware ───────────────────────────────────────────────────────────────
const allowedOrigins = [config.crmUrl, 'https://www.cortexflow.in', 'https://cortexflow.in', 'https://admin.cortexflow.in']
  .concat(String(process.env.CORS_ORIGINS || '').split(','))
  .map((s) => s.trim())
  .filter(Boolean);
function originAllowed(origin) {
  if (!origin) return true;
  if (allowedOrigins.includes(origin)) return true;
  const suffix = String(process.env.CORS_PREVIEW_SUFFIX || '').trim();
  if (suffix && origin.startsWith('https://') && origin.endsWith(suffix)) return true;
  if (process.env.VERCEL_URL && origin === `https://${process.env.VERCEL_URL}`) return true;
  if (process.env.NODE_ENV !== 'production') return true;
  return false;
}
app.use(cors({
  origin: (origin, cb) => {
    if (originAllowed(origin)) return cb(null, true);
    return cb(null, false);
  },
  allowedHeaders: [
    'Content-Type', 'Authorization', 'x-voice-secret', 'x-admin-token',
    'x-file-name', 'x-mime-type', 'x-scope', 'x-kind', 'x-title', 'x-project-id', 'x-campaign-id', 'x-replace-group',
  ],
}));
app.use(express.json({
  limit: '1mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  },
}));
app.use(express.urlencoded({ extended: true })); // Required for Exotel form-encoded callbacks

app.use((req, res, next) => {
  if (req.path === '/health' || isPublicPath(req.path)) return next();
  if (req.path.startsWith('/v1')) return requireUser(req, res, next);
  return next();
});

app.get('/v1/me', (req, res) => {
  res.json({
    userId: req.userId,
    email: req.userEmail,
    tenantId: req.tenantId,
    role: req.role,
  });
});

app.use('/v1/auth/lookup', rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  keyFn: (req) => `lookup:${clientIp(req)}`,
}));
app.use('/v1/demo/request', rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyFn: (req) => `demo:${clientIp(req)}`,
}));
app.use('/v1/demo/chat', rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyFn: (req) => `demo-chat:${clientIp(req)}`,
}));
app.use('/v1/calls/start', rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyFn: (req) => `call:${req.tenantId || clientIp(req)}`,
}));
app.use('/v1/campaigns', rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  keyFn: (req) => `campaign:${req.tenantId || clientIp(req)}`,
}));
app.use('/v1/kb/documents/upload', rateLimit({
  windowMs: 60 * 1000,
  max: 20,
  keyFn: (req) => `kb:${req.tenantId || clientIp(req)}`,
}));

// ─── Health Check ─────────────────────────────────────────────────────────────
const db = require('./db');
app.get('/health', async (req, res) => {
  try {
    await db.query('SELECT 1');
    res.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      database: 'connected',
      commit: process.env.VERCEL_GIT_COMMIT_SHA || null,
      automatic_calling: process.env.CALL_QUEUE_ENABLED === 'true' ? 'enabled' : 'disabled',
      demo_calls: process.env.DEMO_CALLS_ENABLED === 'true' ? 'enabled' : 'disabled',
    });
  } catch (err) {
    console.error('[health] database check failed:', err.message);
    res.status(500).json({ status: 'unhealthy', timestamp: new Date().toISOString(), database: 'disconnected' });
  }
});

// ─── Routes ───────────────────────────────────────────────────────────────────
app.use('/v1', require('./routes/leads'));
app.use('/v1', require('./routes/dashboard'));
app.use('/v1', require('./routes/workspace'));
app.use('/v1', require('./routes/billing'));
app.use('/v1', require('./routes/whatsapp'));
app.use('/v1', require('./routes/communications'));
app.use('/v1', require('./routes/calls'));
app.use('/v1', require('./routes/appointments'));
app.use('/v1', require('./routes/credentials'));
app.use('/v1', require('./routes/admin'));
app.use('/v1', require('./routes/internal'));
app.use('/v1', require('./routes/email'));
app.use('/v1', require('./routes/emailMailboxes'));
// New: AI voice calling engine endpoints
app.use('/v1', require('./routes/newCalls'));
// New: Universal lead integration engine endpoints
app.use('/v1', require('./routes/integrations'));
// Manual + automatic notification triggers (WhatsApp / email)
app.use('/v1', require('./routes/notifications'));
// Demo request flow (landing page)
app.use('/v1', require('./routes/demo'));
// V2: Projects, teams, knowledge bases
app.use('/v1', require('./routes/projects'));
// V2: User management (admin creates users)
app.use('/v1', require('./routes/users'));
// V2: Knowledge base
app.use('/v1', require('./routes/knowledgeBase'));
// V2: Activity logs
app.use('/v1', require('./routes/activityLogs'));
// V2: Google Calendar OAuth
app.use('/v1', require('./routes/googleCalendar'));
// V2: Meta Lead Ads OAuth + webhook
app.use('/v1', require('./routes/metaIntegration'));
app.use('/v1', require('./routes/googleAdsWebhook'));
app.use('/v1', require('./routes/msg91Webhook'));
// V3: Agent runtime tools (product search, lead memory, analytics)
app.use('/v1', require('./routes/callTools'));
app.use('/v1', require('./routes/campaigns'));
app.use('/v1', require('./routes/agent'));
app.use('/v1', require('./routes/platform'));
app.use('/v1', require('./routes/knowledgeDocuments'));
app.use('/v1', require('./routes/presence'));

// ─── Global Error Handler ─────────────────────────────────────────────────────
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500;
  if (status < 500) {
    return res.status(status).json({ error: err.message || 'Request failed' });
  }
  const ref = Math.random().toString(36).slice(2, 8).toUpperCase();
  console.error(`[error ${ref}] ${req.method} ${req.path}:`, err.message);
  return res.status(status).json({ error: `Something went wrong on our side. Try again in a minute. (Ref ${ref})` });
});

// ─── Local Dev Server ─────────────────────────────────────────────────────────
if (require.main === module) {
  app.listen(config.port, () => {
    console.log(`✓ Backend API running on port ${config.port}`);
    console.log(`✓ Health check: http://localhost:${config.port}/health`);
    console.log('✓ Queue dials only when CALL_QUEUE_ENABLED is exactly true');
  });

  // Start local cron jobs (replaced by Vercel Cron in production)
  try {
    const { startJobs } = require('./jobs/index');
    startJobs();
  } catch (err) {
    console.warn('⚠  node-cron not available — run npm install to enable local cron jobs');
  }
}

// Export for Vercel serverless
module.exports = app;
