const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const pdfParse = require('pdf-parse');
const { downloadAndParsePdf } = require('./pdf');
const { Pool } = require('pg');
const { retrieveGlobalKnowledge, retrieveOrganizationPolicy, matchFaq } = require('./knowledge');
const {
  generateAnswer, classifyEscalation, scoreResolution, buildFaqAnswer,
} = require('./agent');

const port = Number(process.env.PORT || 7100);
const internalToken = String(process.env.SUPPORT_AGENT_INTERNAL_TOKEN || '');
const ssl = String(process.env.SUPPORT_DB_SSL || 'true').toLowerCase() === 'false'
  ? false
  : {
      rejectUnauthorized: true,
      ...(process.env.SUPPORT_DB_SSL_CA && fs.existsSync(process.env.SUPPORT_DB_SSL_CA)
        ? { ca: fs.readFileSync(process.env.SUPPORT_DB_SSL_CA, 'utf8') }
        : {}),
    };

const pool = new Pool({
  host: process.env.SUPPORT_DB_HOST,
  port: Number(process.env.SUPPORT_DB_PORT || 5432),
  database: process.env.SUPPORT_DB_NAME || 'postgres',
  user: process.env.SUPPORT_DB_USER || 'karobar_support_reader',
  password: process.env.SUPPORT_DB_PASSWORD,
  ssl, max: 4, connectionTimeoutMillis: 5000,
  statement_timeout: 5000, application_name: 'karobar-support-agent',
});
pool.on('error', (error) => console.error('Support reader pool error:', error.message));

function safeEqual(a, b) {
  const left = Buffer.from(String(a || '')), right = Buffer.from(String(b || ''));
  return left.length === right.length && left.length > 0 && crypto.timingSafeEqual(left, right);
}

async function lookupCustomerOrder(customerUserId, orderId) {
  if (!orderId || !/^[0-9a-f-]{36}$/i.test(String(orderId))) return null;
  const client = await pool.connect();
  try {
    await client.query('BEGIN READ ONLY');
    await client.query(
      "SELECT set_config('app.user_id', $1, true), set_config('app.business_id', '', true)",
      [customerUserId]
    );
    const sql = [
      'SELECT id, reference_no, transaction_status, payment_status, payment_approval_status,',
      'fulfillment_status, fulfillment_tracking_no, fulfillment_note, created_at',
      'FROM business_transactions WHERE id = $1 AND customer_user_id = $2 AND type = $3 LIMIT 1',
    ].join(' ');
    const result = await client.query(sql, [orderId, customerUserId, 'SALE']);
    await client.query('COMMIT');
    const row = result.rows[0];
    return row ? {
      id: row.id, reference_no: row.reference_no, transaction_status: row.transaction_status,
      payment_status: row.payment_status, payment_approval_status: row.payment_approval_status,
      fulfillment_status: row.fulfillment_status || 'NOT_STARTED',
      fulfillment_tracking_no: row.fulfillment_tracking_no || null,
      fulfillment_note: row.fulfillment_note || null, created_at: row.created_at,
    } : null;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function loadFaqs() {
  const result = await pool.query('SELECT slug, question, answer, keywords FROM support_faqs WHERE is_active = true ORDER BY slug');
  return result.rows;
}

async function evaluate(input) {
  const question = String(input.message || '').trim();
  const customerUserId = String(input.customer_user_id || '');
  const businessId = String(input.business_id || '');
  const mode = input.mode === 'GENERAL' ? 'GENERAL' : 'POLICY';
  if (!question || question.length > 4000) throw new Error('Message must be between 1 and 4000 characters');
  if (!/^[0-9a-f-]{36}$/i.test(customerUserId) || !/^[0-9a-f-]{36}$/i.test(businessId)) {
    throw new Error('Invalid support identity');
  }

  const order = await lookupCustomerOrder(customerUserId, input.order_id || null);
  const policy = classifyEscalation(question, order);
  let answer;
  let source;
  let sources = [];
  let resolutionScore = 0.05;

  if (mode === 'POLICY') {
    const docs = await retrieveOrganizationPolicy(pool, businessId, question, 4);
    sources = docs.map((doc) => ({ title: doc.title, type: 'ORGANIZATION_POLICY', score: doc.score }));
    if (!docs.length) {
      // Do not generate a guess when this organization's supplied material has no
      // relevant match. This sentence deliberately contains no default store rule.
      answer = 'I could not find information about that in this organization’s uploaded policy. I do not want to guess or make up a rule. Please contact the store team for clarification.';
      source = 'POLICY_NOT_FOUND';
    } else {
      resolutionScore = scoreResolution(Math.max(...docs.map((doc) => doc.score)), true);
      try {
        answer = await generateAnswer({ question, order, knowledge: docs, policyOnly: true });
        source = 'ORGANIZATION_POLICY_RAG';
      } catch (error) {
        console.error('Gemini answer generation failed:', error.message);
        answer = 'I found a relevant section in this organization’s uploaded policy, but the AI response service is temporarily unavailable. Please try again shortly.';
        source = 'POLICY_MATCH_AI_UNAVAILABLE';
        resolutionScore = Math.min(resolutionScore, 0.45);
      }
    }
  } else {
    const faqs = await loadFaqs();
    const faq = matchFaq(question, faqs);
    if (faq) {
      answer = buildFaqAnswer(faq, order);
      source = 'PLATFORM_FAQ';
      resolutionScore = scoreResolution(Math.min(0.98, faq.score), true);
      sources = [{ title: faq.question, type: 'FAQ', score: Number(faq.score.toFixed(3)) }];
    } else {
      const docs = await retrieveGlobalKnowledge(pool, question, 4);
      sources = docs.map((doc) => ({ title: doc.title, type: 'PLATFORM_KNOWLEDGE', score: doc.score }));
      if (docs.length && process.env.GEMINI_API_KEY) {
        resolutionScore = scoreResolution(Math.max(...docs.map((doc) => doc.score)), true);
        try {
          answer = await generateAnswer({ question, order, knowledge: docs });
          source = 'PLATFORM_RAG';
        } catch {
          answer = 'I found relevant Karobar help information, but the AI response service is temporarily unavailable. Please try again shortly.';
          source = 'PLATFORM_RAG_UNAVAILABLE';
          resolutionScore = Math.min(resolutionScore, 0.45);
        }
      } else if (order) {
        answer = 'I could not find a matching help article, but the verified order record shows order ' +
          order.reference_no + ' is ' + order.transaction_status + ', payment is ' + order.payment_status +
          ', and fulfillment is ' + (order.fulfillment_status || 'NOT_STARTED') + '.';
        source = 'VERIFIED_ORDER';
        resolutionScore = 0.72;
      } else {
        answer = 'I could not find a verified Karobar help article for that question. Please rephrase it with the feature name, or select the relevant order so I can check its recorded status.';
        source = 'NO_MATCH';
      }
    }
  }

  const escalationScore = policy.escalationScore;
  return {
    answer, source, sources, category: policy.category, priority: policy.priority,
    resolution_score: resolutionScore,
    escalation_score: escalationScore,
    human_option: policy.needsHuman && escalationScore >= 0.70,
    escalation_reason: policy.reason,
    verified_order: policy.verifiedOrder,
  };
}

async function readRequestBody(req, maxBytes = 15 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBytes) throw new Error('Request too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method === 'GET' && req.url === '/health') {
    try {
      await pool.query('SELECT 1');
      res.writeHead(200); res.end(JSON.stringify({ status: 'ok', database: 'read-only-connected' }));
    } catch {
      res.writeHead(503); res.end(JSON.stringify({ status: 'degraded', database: 'unavailable' }));
    }
    return;
  }
  if (req.method !== 'POST' || !['/internal/evaluate', '/internal/parse-pdf', '/internal/parse-pdf-url'].includes(req.url)) {
    res.writeHead(404); res.end(JSON.stringify({ error: 'Not found' })); return;
  }
  const supplied = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  if (!internalToken || !safeEqual(supplied, internalToken)) {
    res.writeHead(401); res.end(JSON.stringify({ error: 'Unauthorized' })); return;
  }
  try {
    const raw = await readRequestBody(req);
    const input = JSON.parse(raw.toString('utf8') || '{}');
    if (req.url === '/internal/parse-pdf') {
      const encoded = String(input.file_base64 || '');
      if (!encoded || encoded.length > 14 * 1024 * 1024) throw new Error('Invalid PDF payload');
      const buffer = Buffer.from(encoded, 'base64');
      if (buffer.length < 8 || buffer.length > 10 * 1024 * 1024 || buffer.subarray(0, 5).toString() !== '%PDF-') {
        throw new Error('Invalid PDF file');
      }
      const parsed = await pdfParse(buffer, { max: 50 });
      const text = String(parsed.text || '').replace(/\u0000/g, '').trim();
      res.writeHead(200); res.end(JSON.stringify({ text: text.slice(0, 100001), pages: parsed.numpages || 0 }));
      return;
    }
    if (req.url === '/internal/parse-pdf-url') {
      const parsed = await downloadAndParsePdf(input.file_url);
      res.writeHead(200);
      res.end(JSON.stringify(parsed));
      return;
    }
    const result = await evaluate(input);
    res.writeHead(200); res.end(JSON.stringify({ data: result }));
  } catch (error) {
    console.error('Support agent request failed:', error.message);
    if (req.url === '/internal/parse-pdf' || req.url === '/internal/parse-pdf-url') {
      const tooLarge = error.statusCode === 413 || /Request too large/.test(error.message);
      const status = tooLarge ? 413 : (error.statusCode || 422);
      res.writeHead(status);
      res.end(JSON.stringify({
        error: tooLarge
          ? 'PDF upload is larger than 10 MB'
          : (status === 503
            ? 'The private PDF is temporarily unavailable. Retry processing.'
            : 'The PDF is invalid or does not contain extractable text'),
      }));
      return;
    }
    res.writeHead(503); res.end(JSON.stringify({ error: 'Support assistant is temporarily unavailable' }));
  }
});

server.listen(port, '0.0.0.0', () => console.log('Support agent listening on ' + port));
async function shutdown() { server.close(); await pool.end().catch(() => {}); }
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
