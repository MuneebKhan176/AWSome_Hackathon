const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

function apiKey() {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not configured');
  return key;
}

async function geminiRequest(model, method, body) {
  const url = GEMINI_BASE + '/' + encodeURIComponent(model) + ':' + method + '?key=' + encodeURIComponent(apiKey());
  const response = await fetch(url, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(12000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error?.message || 'Gemini API request failed (' + response.status + ')');
  return payload;
}

async function embedTexts(texts) {
  if (!texts.length) return [];
  const model = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';
  const payload = await geminiRequest(model, 'batchEmbedContents', {
    requests: texts.map((text) => ({
      model: 'models/' + model,
      content: { parts: [{ text: String(text).slice(0, 7000) }] },
      taskType: 'RETRIEVAL_DOCUMENT',
      outputDimensionality: 768,
    })),
  });
  return (payload.embeddings || []).map((item) => item.values || []);
}

async function embedQuery(text) {
  const model = process.env.GEMINI_EMBEDDING_MODEL || 'gemini-embedding-001';
  const payload = await geminiRequest(model, 'embedContent', {
    model: 'models/' + model,
    content: { parts: [{ text: String(text).slice(0, 7000) }] },
    taskType: 'RETRIEVAL_QUERY',
    outputDimensionality: 768,
  });
  return payload.embedding?.values || [];
}

async function generateAnswer({ question, order, knowledge, policyOnly = false }) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const sourceText = knowledge.map((doc) => '[' + doc.title + '] ' + doc.content).join('\n\n');
  const orderText = order ? JSON.stringify(order) : 'No verified order was supplied.';
  const policyRules = policyOnly
    ? [
        'This is a store-specific policy assistant.',
        'Use ONLY the retrieved policy passages below to answer questions about returns, refunds, shipping, warranty, exchanges, cancellations, pricing terms, and store rules.',
        'Do not use generic platform assumptions as store policy. Never fill a gap with a typical retail practice.',
        'If the passages do not explicitly support an answer, say that the uploaded policy does not contain that information.',
        'You may state the verified order facts separately, but never infer policy from an order status.',
      ]
    : [
        'Use ONLY the verified platform context, retrieved knowledge and verified order record below.',
        'Never invent order states, delivery dates, refund eligibility, tracking updates, policies or actions.',
      ];
  const prompt = [
    'You are Karobar customer support. Answer the customer in clear, polite language.',
    ...policyRules,
    'Do not claim you issued a refund, changed an order, contacted a store or created a human ticket.',
    'If the verified context is insufficient, say what is unknown and explain the safest next step.',
    'The backend, not you, controls whether a human handoff can be offered.',
    '',
    'CUSTOMER QUESTION:\n' + question,
    '',
    'VERIFIED ORDER RECORD:\n' + orderText,
    '',
    policyOnly ? 'ONLY THIS ORGANIZATION’S RETRIEVED POLICY PASSAGES:\n' : 'RETRIEVED PLATFORM KNOWLEDGE:\n',
    sourceText || 'No matching knowledge passages were retrieved.',
    '',
    'Return only the customer-facing answer. Be concise and practical.',
  ].join('\n');
  const payload = await geminiRequest(model, 'generateContent', {
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { temperature: 0.1, maxOutputTokens: 450 },
  });
  const answer = (payload.candidates?.[0]?.content?.parts || []).map((part) => part.text || '').join('').trim();
  if (!answer) throw new Error('Gemini returned an empty answer');
  return answer.slice(0, 4500);
}

function classifyEscalation(question, order) {
  const q = String(question || '').toLowerCase();
  const has = (patterns) => patterns.some((pattern) => pattern.test(q));
  const security = has([/account.{0,20}(hack|compromis|stolen)/, /(hack|compromis|unauthori[sz]ed).{0,30}account/, /fraud/, /identity theft/, /someone.{0,20}(access|logged in)/]);
  const paymentDispute = has([/duplicate charge/, /charged twice/, /money (was )?deducted/, /payment.{0,20}(missing|not reflect|not showing)/, /paid.{0,20}(not updated|still pending)/, /bank.{0,20}(deduct|debit)/]);
  const refundIntent = has([/refund/, /money back/, /return my money/, /reverse (the )?payment/]);
  const deliveryDispute = has([/not (received|arrived|delivered|reaching|reached)/, /never (arrived|received|delivered|reached)/, /order.{0,25}(not|never).{0,20}(reach|arriv|deliver)/, /missing (my )?(parcel|package|order)/, /delivery.{0,20}(late|missing|problem)/, /parcel.{0,20}(lost|missing)/]);
  const urgentSafety = has([/unsafe/, /threaten/, /harass/, /injur(y|ed)/, /danger/]);

  let category = 'GENERAL';
  if (security) category = 'ACCOUNT_SECURITY';
  else if (paymentDispute) category = 'PAYMENT_DISPUTE';
  else if (refundIntent) category = 'REFUND_REQUEST';
  else if (deliveryDispute) category = 'DELIVERY_DISPUTE';
  else if (urgentSafety) category = 'SAFETY';
  else if (/\b(order|delivery|shipping|tracking)\b/.test(q)) category = 'ORDER_STATUS';
  else if (/\b(payment|paid|charge|bank|wallet)\b/.test(q)) category = 'PAYMENT';
  else if (/\b(account|login|password|sign in)\b/.test(q)) category = 'ACCOUNT';
  else if (/\b(product|stock|inventory|catalog)\b/.test(q)) category = 'CATALOG';

  const verifiedPaidOrder = order && order.payment_status === 'PAID';
  const shippedOrder = order && ['SHIPPED', 'DELIVERED'].includes(order.fulfillment_status);
  const refundEvidence = refundIntent && Boolean(order) && Boolean(verifiedPaidOrder);
  const deliveryEvidence = deliveryDispute && Boolean(order) && Boolean(shippedOrder);
  const paymentEvidence = paymentDispute && Boolean(order);
  const seriousWithoutOrder = security || urgentSafety;
  const needsHuman = Boolean(seriousWithoutOrder || refundEvidence || deliveryEvidence || paymentEvidence);
  const escalationScore = security || urgentSafety ? 0.98 :
    refundEvidence || paymentEvidence || deliveryEvidence ? 0.92 : 0.0;
  let reason = 'This question can be answered from the selected knowledge source or verified order status.';
  if (security) reason = 'Account security or fraud allegations need a human review.';
  else if (urgentSafety) reason = 'A safety-related report needs human review.';
  else if (refundEvidence) reason = 'A refund was requested for a verified paid order; the organization must review it.';
  else if (deliveryEvidence) reason = 'A delivery dispute relates to an order marked shipped or delivered.';
  else if (paymentEvidence) reason = 'A payment discrepancy relates to a verified customer order.';
  else if ((refundIntent || deliveryDispute || paymentDispute) && !order) reason = 'A serious order issue was mentioned, but no matching customer order was verified. Select the relevant order so the assistant can assess it.';
  else if (deliveryDispute && order && !shippedOrder) reason = 'The order is not marked shipped or delivered; the recorded fulfillment status should be explained first.';
  return {
    category,
    priority: needsHuman ? (security || urgentSafety ? 'URGENT' : 'HIGH') : 'NORMAL',
    needsHuman,
    escalationScore,
    reason,
    verifiedOrder: Boolean(order),
  };
}

function scoreResolution(sourceScore, hasEvidence) {
  if (!hasEvidence) return 0.05;
  return Math.max(0.05, Math.min(0.98, Number(sourceScore) || 0));
}

function buildFaqAnswer(faq, order) {
  const parts = [faq.answer];
  if (order) parts.push('For verified order ' + order.reference_no + ', order status is ' + order.transaction_status +
    ', payment is ' + order.payment_status + ', and fulfillment is ' + (order.fulfillment_status || 'NOT_STARTED') +
    (order.fulfillment_tracking_no ? '. Tracking reference: ' + order.fulfillment_tracking_no : '') + '.');
  return parts.join('\n\n').slice(0, 5000);
}

module.exports = {
  embedTexts, embedQuery, generateAnswer, classifyEscalation,
  scoreResolution, buildFaqAnswer,
};
