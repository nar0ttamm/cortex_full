/**
 * Cleaning and semantic chunking for knowledge documents.
 * Headings stay attached to the chunks that follow them.
 */

function cleanText(raw) {
  return String(raw || '')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function chunkText(raw, { size = 1400, overlap = 180, maxChunks = 400 } = {}) {
  const text = cleanText(raw);
  if (!text) return [];
  const blocks = text.split(/\n{2,}/);
  const chunks = [];
  let heading = null;
  let buf = '';
  const flush = () => {
    const content = buf.trim();
    if (content.length >= 40) chunks.push({ heading, content, token_estimate: Math.ceil(content.length / 4) });
    buf = content.slice(-overlap);
  };
  for (const block of blocks) {
    const firstLine = block.split('\n')[0].trim();
    if (/^(#{1,3} .+|[A-Z][A-Z0-9 ]{6,}:)$/.test(firstLine)) heading = firstLine.replace(/^#{1,3} /, '').slice(0, 200);
    if ((buf + '\n\n' + block).length > size && buf.trim().length >= 40) flush();
    buf = buf ? `${buf}\n\n${block}` : block;
    if (chunks.length >= maxChunks) break;
  }
  if (buf.trim().length >= 40 && chunks.length < maxChunks) {
    chunks.push({ heading, content: buf.trim(), token_estimate: Math.ceil(buf.trim().length / 4) });
  }
  return chunks;
}

const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'are', 'was', 'what', 'which', 'how', 'when', 'where', 'who', 'do', 'does', 'did',
  'of', 'in', 'on', 'for', 'to', 'and', 'or', 'it', 'this', 'that', 'there', 'can', 'you', 'me', 'my', 'i',
  'we', 'your', 'tell', 'about', 'please', 'any', 'have', 'has', 'be', 'with', 'at', 'from', 'by',
  'kya', 'hai', 'hain', 'ka', 'ki', 'ke', 'ko', 'mein', 'me', 'se', 'aur', 'ya', 'toh', 'bhi', 'kitna',
  'kitni', 'kitne', 'kaun', 'kaise', 'kab', 'kahan', 'batao', 'bataiye', 'mujhe', 'aap', 'ji', 'haan', 'nahi',
]);

/**
 * Turn a spoken question into an OR prefix query for to_tsquery('simple', ...).
 * Returns '' when nothing searchable remains. Only letters and digits survive,
 * so the result is always safe to pass to to_tsquery.
 */
function searchTerms(question, max = 8) {
  const words = String(question || '')
    .toLowerCase()
    .split(/[^\p{L}\p{M}\p{N}]+/u)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  const unique = [...new Set(words)].slice(0, max);
  return unique.map((w) => `${w}:*`).join(' | ');
}

module.exports = { cleanText, chunkText, searchTerms };
