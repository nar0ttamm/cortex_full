/**
 * Tenant knowledge documents: store the file, extract text, chunk, index.
 * Chunks are always tagged with tenant, project, document and version.
 *
 * Retrieval is Postgres full-text search plus trigram similarity and needs no
 * external provider. Vector embeddings are optional and only used when
 * KB_EMBEDDINGS_PROVIDER=openai, so documents never leave Supabase by default.
 */

const crypto = require('crypto');
const db = require('../db');
const config = require('../config');
const { cleanText, chunkText, searchTerms } = require('./kbText');
const { getEntitlements, requireActive, requireFeature, requireRoom, EntitlementError } = require('./entitlements');

const ALLOWED_MIME = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'text/plain',
  'text/markdown',
  'text/csv',
]);

// Vercel rejects request bodies above 4.5 MB before they reach the API.
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

class KbError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function storageHeaders() {
  if (!config.supabaseUrl || !config.supabaseServiceKey) {
    throw new KbError(503, 'File storage is not configured');
  }
  return {
    Authorization: `Bearer ${config.supabaseServiceKey}`,
    apikey: config.supabaseServiceKey,
  };
}

async function uploadObject(path, buffer, mime) {
  const url = `${config.supabaseUrl.replace(/\/$/, '')}/storage/v1/object/kb-documents/${path}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { ...storageHeaders(), 'Content-Type': mime, 'x-upsert': 'true' },
    body: buffer,
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new KbError(502, `Could not store the file (${res.status}) ${detail.slice(0, 160)}`);
  }
}

async function deleteObject(path) {
  if (!path || !config.supabaseUrl || !config.supabaseServiceKey) return;
  await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/storage/v1/object/kb-documents/${path}`, {
    method: 'DELETE',
    headers: storageHeaders(),
  }).catch(() => {});
}

async function extractText(buffer, mime) {
  if (mime === 'text/plain' || mime === 'text/markdown' || mime === 'text/csv') {
    return { text: buffer.toString('utf8'), ocr: false };
  }
  if (mime === 'application/pdf') {
    const pdfParse = require('pdf-parse/lib/pdf-parse.js');
    const parsed = await pdfParse(buffer);
    const text = cleanText(parsed.text || '');
    if (text.length < 40) {
      throw new KbError(422, 'This PDF has no text layer. Upload a text-based PDF, DOCX, or TXT. OCR for scanned files is not configured.');
    }
    return { text, ocr: false, pages: parsed.numpages || null };
  }
  if (mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') {
    const mammoth = require('mammoth');
    const parsed = await mammoth.extractRawText({ buffer });
    return { text: cleanText(parsed.value || ''), ocr: false };
  }
  throw new KbError(400, 'Unsupported file type');
}

function embeddingsEnabled() {
  return process.env.KB_EMBEDDINGS_PROVIDER === 'openai' && Boolean(config.openAiApiKey);
}

async function embedBatch(texts) {
  if (!embeddingsEnabled() || !texts.length) return null;
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.openAiApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'text-embedding-3-small', input: texts }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    console.warn('[kb] embeddings failed', res.status);
    return null;
  }
  const body = await res.json();
  return (body.data || []).sort((a, b) => a.index - b.index).map((row) => row.embedding);
}

async function createDocument(tenantId, userId, { buffer, fileName, mime, scope, projectId, campaignId, title, kind, replaceGroupId }) {
  if (!ALLOWED_MIME.has(mime)) throw new KbError(400, 'Upload a PDF, DOCX, TXT, CSV, or Markdown file');
  if (!buffer?.length || buffer.length > MAX_UPLOAD_BYTES) throw new KbError(400, 'File must be under 4 MB');
  if (!['tenant', 'project', 'campaign'].includes(scope)) throw new KbError(400, 'scope must be tenant, project, or campaign');
  if (scope === 'project' && !projectId) throw new KbError(400, 'A project is required for project knowledge');
  if (scope === 'campaign' && !campaignId) throw new KbError(400, 'A campaign is required');
  const ent = await getEntitlements(tenantId);
  requireActive(ent);
  requireFeature(ent, 'knowledge_base');
  requireRoom(ent, 'kb_documents', 1, 'knowledge documents');
  if (projectId) {
    const owned = await db.query('SELECT id FROM projects WHERE id = $1 AND tenant_id = $2', [projectId, tenantId]);
    if (!owned.rows[0]) throw new KbError(400, 'Project not found');
  }
  if (campaignId) {
    const owned = await db.query('SELECT id FROM campaigns WHERE id = $1 AND tenant_id = $2', [campaignId, tenantId]);
    if (!owned.rows[0]) throw new KbError(400, 'Campaign not found');
  }

  let groupId = crypto.randomUUID();
  let version = 1;
  if (replaceGroupId) {
    const prev = await db.query(
      `SELECT document_group_id, version FROM kb_documents
       WHERE document_group_id = $1 AND tenant_id = $2 AND is_current
       ORDER BY version DESC LIMIT 1`,
      [replaceGroupId, tenantId]
    );
    if (!prev.rows[0]) throw new KbError(404, 'Document to replace was not found');
    groupId = prev.rows[0].document_group_id;
    version = prev.rows[0].version + 1;
    await db.query(
      `UPDATE kb_documents SET is_current = false, updated_at = NOW() WHERE document_group_id = $1 AND tenant_id = $2`,
      [groupId, tenantId]
    );
    await db.query(
      `UPDATE kb_chunks SET is_active = false WHERE document_id IN (
         SELECT id FROM kb_documents WHERE document_group_id = $1 AND tenant_id = $2
       )`,
      [groupId, tenantId]
    );
  }

  const sha = crypto.createHash('sha256').update(buffer).digest('hex');
  const safeName = String(fileName || 'document').replace(/[^\w.\- ]/g, '').slice(0, 120) || 'document';
  const id = crypto.randomUUID();
  const path = `${tenantId}/${id}/${safeName}`;
  await uploadObject(path, buffer, mime);
  const row = await db.query(
    `INSERT INTO kb_documents (id, tenant_id, scope, project_id, campaign_id, document_group_id, version, title, kind,
        file_name, mime_type, size_bytes, storage_path, sha256, status, uploaded_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'uploaded',$15) RETURNING *`,
    [
      id, tenantId, scope, projectId || null, campaignId || null, groupId, version,
      String(title || safeName).slice(0, 200),
      ['facts', 'instructions', 'restrictions'].includes(kind) ? kind : 'facts',
      safeName, mime, buffer.length, path, sha, userId || null,
    ]
  );
  void processDocument(id, buffer).catch((err) => console.warn('[kb] process failed:', err.message));
  return row.rows[0];
}

async function processDocument(id, buffer) {
  const doc = await db.query(`UPDATE kb_documents SET status = 'processing', processing_started_at = NOW(), attempts = attempts + 1, updated_at = NOW() WHERE id = $1 AND status IN ('uploaded','failed','processing') RETURNING *`, [id]);
  const row = doc.rows[0];
  if (!row) return;
  try {
    const extracted = await extractText(buffer, row.mime_type);
    const chunks = chunkText(extracted.text);
    if (!chunks.length) throw new KbError(422, 'No usable text found in this file');
    const vectors = await embedBatch(chunks.map((c) => c.content.slice(0, 6000)));
    await db.query('DELETE FROM kb_chunks WHERE document_id = $1', [id]);
    for (let i = 0; i < chunks.length; i += 1) {
      const vector = vectors ? `[${vectors[i].join(',')}]` : null;
      await db.query(
        `INSERT INTO kb_chunks (tenant_id, project_id, campaign_id, document_id, document_version, scope, kind, chunk_index, heading, content, token_estimate, embedding, is_active)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::vector,true)`,
        [
          row.tenant_id, row.project_id, row.campaign_id, row.id, row.version, row.scope, row.kind,
          i, chunks[i].heading, chunks[i].content, chunks[i].token_estimate, vector,
        ]
      );
    }
    await db.query(
      `UPDATE kb_documents SET status = 'indexed', chunk_count = $2, preview = $3, page_count = $4, error = NULL, processed_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [id, chunks.length, extracted.text.slice(0, 600), extracted.pages || null]
    );
    await refreshTenantBriefs(row.tenant_id).catch((err) => console.warn('[kb] brief refresh failed:', err.message));
  } catch (err) {
    await db.query(
      `UPDATE kb_documents SET status = 'failed', error = $2, updated_at = NOW() WHERE id = $1`,
      [id, String(err.message || 'Processing failed').slice(0, 400)]
    );
  }
}

async function retryDocument(tenantId, id) {
  const doc = await db.query('SELECT * FROM kb_documents WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!doc.rows[0]) throw new KbError(404, 'Document not found');
  const res = await fetch(`${config.supabaseUrl.replace(/\/$/, '')}/storage/v1/object/kb-documents/${doc.rows[0].storage_path}`, { headers: storageHeaders() });
  if (!res.ok) throw new KbError(502, 'Could not read the stored file');
  const buffer = Buffer.from(await res.arrayBuffer());
  await db.query(`UPDATE kb_documents SET status = 'uploaded', error = NULL, updated_at = NOW() WHERE id = $1`, [id]);
  await processDocument(id, buffer);
  const again = await db.query('SELECT * FROM kb_documents WHERE id = $1', [id]);
  return again.rows[0];
}

async function deleteDocument(tenantId, id) {
  const doc = await db.query('SELECT * FROM kb_documents WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  if (!doc.rows[0]) throw new KbError(404, 'Document not found');
  await deleteObject(doc.rows[0].storage_path);
  await db.query('DELETE FROM kb_documents WHERE id = $1 AND tenant_id = $2', [id, tenantId]);
  await refreshTenantBriefs(tenantId);
}

async function listDocuments(tenantId, { scope, projectId, campaignId } = {}) {
  const params = [tenantId];
  let where = 'tenant_id = $1 AND is_current = true';
  if (scope) { params.push(scope); where += ` AND scope = $${params.length}`; }
  if (projectId) { params.push(projectId); where += ` AND project_id = $${params.length}`; }
  if (campaignId) { params.push(campaignId); where += ` AND campaign_id = $${params.length}`; }
  const r = await db.query(
    `SELECT id, scope, project_id, campaign_id, document_group_id, version, title, kind, file_name, mime_type,
            size_bytes, status, error, chunk_count, ocr_used, preview, created_at, processed_at
     FROM kb_documents WHERE ${where} ORDER BY created_at DESC LIMIT 200`,
    params
  );
  return r.rows;
}

const CHUNK_SCOPE = `
  c.tenant_id = $1 AND c.is_active
  AND (c.project_id IS NULL OR c.project_id = $2)
  AND (c.campaign_id IS NULL OR c.campaign_id = $3)`;

async function retrieveKnowledge({ tenantId, projectId = null, campaignId = null, query, limit = 4 }) {
  const q = String(query || '').trim().slice(0, 500);
  if (!tenantId || !q) return [];

  const vectors = await embedBatch([q]);
  if (vectors) {
    const r = await db.query(
      `SELECT c.id, c.document_id, c.heading, c.content, c.kind, c.scope, d.title
       FROM kb_chunks c
       JOIN kb_documents d ON d.id = c.document_id AND d.is_current AND d.tenant_id = c.tenant_id
       WHERE ${CHUNK_SCOPE} AND c.embedding IS NOT NULL
       ORDER BY c.embedding <=> $4::vector
       LIMIT $5`,
      [tenantId, projectId, campaignId, `[${vectors[0].join(',')}]`, limit]
    );
    if (r.rows.length) return r.rows;
  }

  const terms = searchTerms(q);
  if (!terms) return [];
  const r = await db.query(
    `SELECT c.id, c.document_id, c.heading, c.content, c.kind, c.scope, d.title,
            ts_rank_cd(c.search_vector, to_tsquery('simple', $4)) * 2
              + extensions.word_similarity($5, c.content) AS score
     FROM kb_chunks c
     JOIN kb_documents d ON d.id = c.document_id AND d.is_current AND d.tenant_id = c.tenant_id
     WHERE ${CHUNK_SCOPE}
       AND (c.search_vector @@ to_tsquery('simple', $4) OR extensions.word_similarity($5, c.content) > 0.35)
     ORDER BY score DESC, CASE c.kind WHEN 'facts' THEN 0 ELSE 1 END
     LIMIT $6`,
    [tenantId, projectId, campaignId, terms, q.slice(0, 200), limit]
  );
  return r.rows;
}

/** Compact pre-call brief: restrictions first, then the most relevant facts. */
async function refreshKnowledgeBrief(tenantId, campaignId) {
  const camp = await db.query('SELECT project_id, objective, offer FROM campaigns WHERE id = $1 AND tenant_id = $2', [campaignId, tenantId]);
  const c = camp.rows[0];
  if (!c) return null;
  const restrictions = await db.query(
    `SELECT d.title, ch.content FROM kb_chunks ch
     JOIN kb_documents d ON d.id = ch.document_id AND d.is_current
     WHERE ch.tenant_id = $1 AND ch.is_active AND ch.kind = 'restrictions'
       AND (ch.project_id IS NULL OR ch.project_id = $2) AND (ch.campaign_id IS NULL OR ch.campaign_id = $3)
     ORDER BY ch.chunk_index LIMIT 3`,
    [tenantId, c.project_id, campaignId]
  );
  const facts = await retrieveKnowledge({
    tenantId,
    projectId: c.project_id,
    campaignId,
    query: `price pricing location possession amenities size configuration offer ${c.offer || ''}`,
    limit: 5,
  });
  const lines = [
    ...restrictions.rows.map((r) => `[restriction] ${r.title}: ${r.content.slice(0, 300)}`),
    ...facts.filter((f) => f.kind === 'facts').map((f) => `[fact] ${f.title}${f.heading ? ` / ${f.heading}` : ''}: ${f.content.slice(0, 450)}`),
  ];
  const brief = lines.join('\n').slice(0, 3500) || null;
  await db.query('UPDATE campaigns SET knowledge_brief = $2, knowledge_brief_at = NOW() WHERE id = $1', [campaignId, brief]);
  return brief;
}

async function refreshTenantBriefs(tenantId) {
  const live = await db.query(
    `SELECT id FROM campaigns WHERE tenant_id = $1 AND status IN ('draft','scheduled','running','paused')`,
    [tenantId]
  );
  for (const row of live.rows) {
    await refreshKnowledgeBrief(tenantId, row.id).catch((err) => console.warn('[kb] brief refresh failed:', err.message));
  }
}

module.exports = {
  KbError,
  EntitlementError,
  createDocument,
  retryDocument,
  deleteDocument,
  listDocuments,
  retrieveKnowledge,
  refreshKnowledgeBrief,
  refreshTenantBriefs,
  embeddingsEnabled,
  processDocument,
};
