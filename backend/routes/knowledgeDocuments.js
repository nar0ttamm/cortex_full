const express = require('express');
const { Router } = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { requireRole } = require('../middleware/access');
const kb = require('../services/kbIngest');
const { auditFromReq } = require('../services/audit');

const router = Router();

router.get('/kb/documents', asyncHandler(async (req, res) => {
  const documents = await kb.listDocuments(req.tenantId, {
    scope: req.query.scope || null,
    projectId: req.query.projectId || null,
    campaignId: req.query.campaignId || null,
  });
  res.json({ documents, search: kb.embeddingsEnabled() ? 'hybrid' : 'full_text' });
}));

router.post(
  '/kb/documents/upload',
  requireRole(),
  express.raw({ type: () => true, limit: '4mb' }),
  asyncHandler(async (req, res) => {
    try {
      const doc = await kb.createDocument(req.tenantId, req.userId, {
        buffer: req.body,
        fileName: req.headers['x-file-name'],
        mime: String(req.headers['x-mime-type'] || 'application/octet-stream'),
        scope: req.headers['x-scope'] || 'tenant',
        projectId: req.headers['x-project-id'] || null,
        campaignId: req.headers['x-campaign-id'] || null,
        title: req.headers['x-title'] ? decodeURIComponent(String(req.headers['x-title'])) : null,
        kind: req.headers['x-kind'] || 'facts',
        replaceGroupId: req.headers['x-replace-group'] || null,
      });
      void auditFromReq(req, 'kb_document_uploaded', 'kb_document', doc.id, { scope: doc.scope, mime: doc.mime_type });
      res.status(201).json({ document: doc });
    } catch (err) {
      if (err instanceof kb.KbError || err.status) return res.status(err.status || 400).json({ error: err.message });
      if (err.code === 'limit_kb_documents' || err.code === 'plan_inactive' || err.code === 'feature') {
        return res.status(err.status || 402).json({ error: err.message, code: err.code });
      }
      throw err;
    }
  })
);

router.post('/kb/documents/:id/retry', requireRole(), asyncHandler(async (req, res) => {
  try {
    res.json({ document: await kb.retryDocument(req.tenantId, req.params.id) });
  } catch (err) {
    if (err instanceof kb.KbError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}));

router.delete('/kb/documents/:id', requireRole(), asyncHandler(async (req, res) => {
  try {
    await kb.deleteDocument(req.tenantId, req.params.id);
    void auditFromReq(req, 'kb_document_deleted', 'kb_document', req.params.id, {});
    res.json({ deleted: true });
  } catch (err) {
    if (err instanceof kb.KbError) return res.status(err.status).json({ error: err.message });
    throw err;
  }
}));

module.exports = router;
