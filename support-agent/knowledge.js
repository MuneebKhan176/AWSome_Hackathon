const { embedTexts, embedQuery } = require('./agent');

let globalKnowledgePromise;
const policyCache = new Map();

function words(value) {
  return String(value || '').toLowerCase().match(/[a-z0-9]+/g) || [];
}

function lexicalScore(query, document) {
  const q = [...new Set(words(query))];
  const tags = new Set(words((document.tags || []).join(' ')));
  const haystack = words(document.title + ' ' + document.category + ' ' + document.content + ' ' + (document.tags || []).join(' '));
  const counts = new Map();
  for (const token of haystack) counts.set(token, (counts.get(token) || 0) + 1);
  if (!q.length) return 0;
  let hits = 0;
  for (const token of q) if (tags.has(token) || counts.has(token)) hits += tags.has(token) ? 1.5 : 1;
  return hits / Math.sqrt(q.length * Math.max(1, haystack.length));
}

function cosine(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) {
    const x = Number(a[i]) || 0, y = Number(b[i]) || 0;
    dot += x * y; aa += x * x; bb += y * y;
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}

async function loadGlobalKnowledge(pool) {
  const result = await pool.query(
    'SELECT id, title, category, content, tags, embedding FROM support_knowledge_chunks WHERE is_active = true ORDER BY category, title'
  );
  const rows = result.rows;
  if (!rows.length || !process.env.GEMINI_API_KEY) return rows;
  const missing = rows.filter((row) => !Array.isArray(row.embedding) || !row.embedding.length);
  if (missing.length) {
    try {
      const vectors = await embedTexts(missing.map((row) => row.title + '\n' + row.content));
      const map = new Map(missing.map((row, index) => [row.id, vectors[index]]));
      for (const row of rows) if (map.has(row.id)) row.embedding = map.get(row.id);
    } catch {
      // Lexical retrieval remains available when the free-tier embedding quota is exhausted.
    }
  }
  return rows;
}

async function retrieveGlobalKnowledge(pool, query, limit = 4) {
  if (!globalKnowledgePromise) {
    globalKnowledgePromise = loadGlobalKnowledge(pool).catch((error) => {
      globalKnowledgePromise = null;
      throw error;
    });
  }
  const docs = await globalKnowledgePromise;
  if (!docs.length) return [];
  let queryVector = null;
  try { queryVector = await embedQuery(query); } catch { /* lexical retrieval fallback */ }
  return docs.map((doc) => {
    const semantic = queryVector && Array.isArray(doc.embedding) ? cosine(queryVector, doc.embedding) : 0;
    const lexical = lexicalScore(query, doc);
    return { ...doc, score: queryVector ? (semantic * 0.82 + lexical * 0.18) : lexical };
  }).sort((a, b) => b.score - a.score).slice(0, limit)
    .filter((doc) => doc.score >= (queryVector ? 0.20 : 0.025))
    .map(({ id, title, category, content, score }) => ({ id, title, category, content, score: Number(score.toFixed(4)) }));
}

async function loadPolicy(pool, businessId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query(
      "SELECT set_config('app.business_id', $1, true), set_config('app.user_id', '', true)",
      [businessId]
    );
    const setting = await client.query(
      'SELECT bot_enabled, updated_at FROM business_support_settings WHERE business_id = $1',
      [businessId]
    );
    const version = setting.rows[0] ? String(setting.rows[0].updated_at) : 'none';
    const cached = policyCache.get(businessId);
    if (cached && cached.version === version && setting.rows[0]?.bot_enabled) {
      await client.query('COMMIT');
      return cached;
    }
    if (!setting.rows[0] || !setting.rows[0].bot_enabled) {
      await client.query('COMMIT');
      return { version, docs: [] };
    }
    const result = await client.query(
      'SELECT chunk_index, content FROM business_support_policy_chunks WHERE business_id = $1 ORDER BY chunk_index',
      [businessId]
    );
    await client.query('COMMIT');
    return {
      version,
      docs: result.rows.map((row) => ({
        id: businessId + ':' + row.chunk_index,
        title: 'Organization policy section ' + (row.chunk_index + 1),
        category: 'ORGANIZATION_POLICY',
        content: row.content,
        tags: [],
      })),
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function retrieveOrganizationPolicy(pool, businessId, query, limit = 4) {
  // Cache is tenant-keyed and version-checked against the settings row on every
  // query. Policy edits and bot disablement invalidate stale cached passages.
  const loaded = await loadPolicy(pool, businessId);
  let cached = policyCache.get(businessId);
  if (!cached || cached.version !== loaded.version) {
    const docs = loaded.docs;
    if (docs.length && process.env.GEMINI_API_KEY) {
      try {
        const vectors = await embedTexts(docs.map((doc) => doc.content));
        docs.forEach((doc, index) => { doc.embedding = vectors[index] || null; });
      } catch {
        // Per-organization lexical matching remains available without embeddings.
      }
    }
    cached = { version: loaded.version, docs };
    policyCache.set(businessId, cached);
  }
  const docs = loaded.docs.length ? cached.docs : [];
  if (!docs.length) return [];
  let queryVector = null;
  try { queryVector = await embedQuery(query); } catch { /* lexical fallback */ }
  return docs.map((doc) => {
    const semantic = queryVector && Array.isArray(doc.embedding) ? cosine(queryVector, doc.embedding) : 0;
    const lexical = lexicalScore(query, doc);
    return { ...doc, score: queryVector ? (semantic * 0.82 + lexical * 0.18) : lexical };
  }).sort((a, b) => b.score - a.score).slice(0, limit)
    .filter((doc) => doc.score >= (queryVector ? 0.24 : 0.035))
    .map(({ id, title, content, score }) => ({ id, title, content, score: Number(score.toFixed(4)) }));
}

function matchFaq(query, faqs) {
  const queryWords = new Set(words(query));
  let best = null;
  for (const faq of faqs) {
    const terms = [...new Set([...words(faq.question), ...words((faq.keywords || []).join(' '))])];
    const matches = terms.filter((word) => queryWords.has(word)).length;
    const score = matches / Math.max(3, Math.sqrt(terms.length));
    if (!best || score > best.score) best = { ...faq, score };
  }
  return best && best.score >= 0.45 ? best : null;
}

module.exports = { retrieveGlobalKnowledge, retrieveOrganizationPolicy, matchFaq };
