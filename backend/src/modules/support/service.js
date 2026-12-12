const { withUser, withTenant } = require('../../platform/database');
const { badRequest, conflict, notFound } = require('../../platform/http/errors');
const { publishSupportEvent } = require('../../platform/realtime/support-websocket');
const { chunkPolicy, assertPolicyReadyForBot } = require('./policy');

const FALLBACK = {
  source: 'FALLBACK', category: 'GENERAL', priority: 'NORMAL',
  human_option: false, resolution_score: 0, escalation_score: 0,
  escalation_reason: 'The support assistant is temporarily unavailable.', sources: [],
};

async function evaluateWithAgent(app, ctx, message, businessId, orderId, mode) {
  const config = app.locals.config.supportAgent || {};
  if (!config.url || !config.internalToken) {
    return { ...FALLBACK, answer: 'The support assistant is temporarily unavailable. Please try again shortly.' };
  }
  try {
    const response = await fetch(config.url.replace(/\/+$/, '') + '/internal/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + config.internalToken },
      body: JSON.stringify({
        message, customer_user_id: ctx.userId, business_id: businessId,
        order_id: orderId || null, mode: mode || 'POLICY',
      }),
      signal: AbortSignal.timeout(14000),
    });
    if (!response.ok) throw new Error('Support agent returned ' + response.status);
    const payload = await response.json();
    if (!payload.data || !payload.data.answer) throw new Error('Support agent response is incomplete');
    return payload.data;
  } catch {
    return { ...FALLBACK, answer: 'I’m having trouble checking this organization’s support information right now. Please try again shortly.' };
  }
}

async function resolveCustomerTarget(client, ctx, input) {
  if (input.order_id) {
    const sql = [
      'SELECT id, business_id, reference_no FROM business_transactions',
      'WHERE id = $1 AND customer_user_id = $2 AND type = $3 LIMIT 1',
    ].join(' ');
    const order = (await client.query(sql, [input.order_id, ctx.userId, 'SALE'])).rows[0];
    if (!order) throw notFound('Order not found in your customer account');
    return { businessId: order.business_id, orderId: order.id, referenceNo: order.reference_no };
  }
  if (!input.business_id) throw badRequest('Choose a store or select one of your orders before contacting support');
  const sql = [
    'SELECT b.id, b.display_name FROM businesses b',
    'JOIN business_settings s ON s.business_id = b.id',
    'WHERE b.id = $1 AND b.status = $2',
    "AND COALESCE(s.preferences->>'public_profile_enabled', 'false') = 'true'",
  ].join(' ');
  const store = (await client.query(sql, [input.business_id, 'ACTIVE'])).rows[0];
  if (!store) throw notFound('Store not found or not publicly listed');
  return { businessId: store.id, orderId: null, referenceNo: null };
}

async function assertBotEnabled(client, businessId) {
  const sql = [
    'SELECT bot_enabled, policy_source_type FROM business_support_settings',
    'WHERE business_id = $1 LIMIT 1',
  ].join(' ');
  const setting = (await client.query(sql, [businessId])).rows[0];
  if (!setting || !setting.bot_enabled || setting.policy_source_type === 'NONE') {
    throw notFound('This organization has not enabled its customer support bot');
  }
  return setting;
}

async function addMessage(client, input) {
  const sql = [
    'INSERT INTO support_messages (conversation_id, sender_type, sender_user_id, body, metadata)',
    'VALUES ($1, $2, $3, $4, $5::jsonb)',
    'RETURNING id, conversation_id, sender_type, sender_user_id, body, metadata, created_at',
  ].join(' ');
  const result = await client.query(sql, [
    input.conversationId, input.senderType, input.senderUserId || null,
    input.body, JSON.stringify(input.metadata || {}),
  ]);
  return result.rows[0];
}

async function createCustomerConversation(app, ctx, input) {
  const initial = input.message.trim();
  if (!initial) throw badRequest('Write a message before starting support');

  // Keep the selected mode in this function's scope because it is also used
  // after the database transaction when invoking the support agent.
  const mode = input.mode === 'GENERAL' ? 'GENERAL' : 'POLICY';

  const created = await withUser(ctx.userId, async (client) => {
    const target = await resolveCustomerTarget(client, ctx, input);
    await assertBotEnabled(client, target.businessId);
    const subject = String(input.subject || initial).slice(0, 200);
    const sql = [
      'INSERT INTO support_conversations',
      '(business_id, customer_user_id, order_id, subject, support_mode, status)',
      "VALUES ($1, $2, $3, $4, $5, 'AI_HANDLED')",
      'RETURNING id, business_id, customer_user_id, order_id, subject, support_mode, category, priority,',
      'status, escalation_recommended, resolution_score, escalation_score, human_requested_at,',
      'assigned_user_id, created_at, updated_at',
    ].join(' ');
    const conversation = (await client.query(sql, [
      target.businessId, ctx.userId, target.orderId, subject, mode,
    ])).rows[0];
    await addMessage(client, {
      conversationId: conversation.id, senderType: 'CUSTOMER',
      senderUserId: ctx.userId, body: initial,
    });
    return { conversation, target };
  });

  const assessment = await evaluateWithAgent(
    app, ctx, initial, created.target.businessId, created.target.orderId, mode
  );
  const saved = await withUser(ctx.userId, async (client) => {
    const aiMessage = await addMessage(client, {
      conversationId: created.conversation.id, senderType: 'AI', body: assessment.answer,
      metadata: {
        source: assessment.source || 'POLICY_RAG',
        sources: assessment.sources || [],
        resolution_score: assessment.resolution_score || 0,
        escalation_score: assessment.escalation_score || 0,
      },
    });
    const sql = [
      'UPDATE support_conversations SET category = $3, priority = $4,',
      'escalation_recommended = $5, resolution_score = $6, escalation_score = $7, updated_at = now()',
      'WHERE id = $1 AND customer_user_id = $2',
      'RETURNING id, business_id, customer_user_id, order_id, subject, support_mode, category, priority,',
      'status, escalation_recommended, resolution_score, escalation_score, human_requested_at,',
      'assigned_user_id, created_at, updated_at',
    ].join(' ');
    const conversation = (await client.query(sql, [
      created.conversation.id, ctx.userId, assessment.category || 'GENERAL',
      assessment.priority || 'NORMAL', Boolean(assessment.human_option),
      Number(assessment.resolution_score) || 0, Number(assessment.escalation_score) || 0,
    ])).rows[0];
    return { conversation, aiMessage };
  });
  return {
    conversation: saved.conversation,
    answer: saved.aiMessage,
    assessment: {
      source: assessment.source, resolution_score: Number(assessment.resolution_score) || 0,
      escalation_score: Number(assessment.escalation_score) || 0,
      human_option: Boolean(assessment.human_option),
      reason: assessment.escalation_reason, sources: assessment.sources || [],
    },
  };
}

async function listCustomerConversations(ctx) {
  const sql = [
    'SELECT c.id, c.business_id, c.order_id, c.subject, c.support_mode, c.category, c.priority,',
    'c.status, c.escalation_recommended, c.resolution_score, c.escalation_score,',
    'c.human_requested_at, c.created_at, c.updated_at, b.display_name AS business_name,',
    'lm.body AS last_message, lm.sender_type AS last_sender_type, lm.created_at AS last_message_at',
    'FROM support_conversations c JOIN businesses b ON b.id = c.business_id',
    'LEFT JOIN LATERAL (SELECT body, sender_type, created_at FROM support_messages',
    'WHERE conversation_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1) lm ON true',
    'WHERE c.customer_user_id = $1 ORDER BY c.updated_at DESC LIMIT 50',
  ].join(' ');
  return withUser(ctx.userId, async (client) => (await client.query(sql, [ctx.userId])).rows);
}

async function listCustomerMessages(ctx, conversationId) {
  return withUser(ctx.userId, async (client) => {
    const found = (await client.query(
      'SELECT id FROM support_conversations WHERE id = $1 AND customer_user_id = $2',
      [conversationId, ctx.userId]
    )).rows[0];
    if (!found) throw notFound('Support conversation not found');
    const sql = [
      'SELECT id, sender_type, sender_user_id, body, metadata, created_at',
      'FROM support_messages WHERE conversation_id = $1 ORDER BY created_at ASC, id ASC LIMIT 300',
    ].join(' ');
    return (await client.query(sql, [conversationId])).rows;
  });
}

async function sendCustomerMessage(app, ctx, conversationId, message) {
  const body = String(message || '').trim();
  if (!body) throw badRequest('Write a message first');
  const state = await withUser(ctx.userId, async (client) => {
    const sql = [
      'SELECT id, business_id, order_id, support_mode, status',
      'FROM support_conversations WHERE id = $1 AND customer_user_id = $2 FOR UPDATE',
    ].join(' ');
    const conversation = (await client.query(sql, [conversationId, ctx.userId])).rows[0];
    if (!conversation) throw notFound('Support conversation not found');
    await addMessage(client, {
      conversationId, senderType: 'CUSTOMER', senderUserId: ctx.userId, body,
    });
    if (['WAITING_HUMAN', 'IN_PROGRESS'].includes(conversation.status)) {
      await client.query('UPDATE support_conversations SET updated_at = now() WHERE id = $1', [conversationId]);
      return { ...conversation, handoff: true };
    }
    if (['RESOLVED', 'CLOSED'].includes(conversation.status)) {
      await client.query(
        "UPDATE support_conversations SET status = 'AI_HANDLED', escalation_recommended = false, human_requested_at = NULL, resolved_at = NULL WHERE id = $1",
        [conversationId]
      );
    }
    return { ...conversation, handoff: false };
  });

  if (state.handoff) {
    publishSupportEvent(state.business_id, {
      type: 'support.ticket.message',
      payload: { conversation_id: conversationId, preview: body.slice(0, 180), created_at: new Date().toISOString() },
    });
    return { accepted: true, human_handling: true };
  }

  await withUser(ctx.userId, async (client) => assertBotEnabled(client, state.business_id));
  const assessment = await evaluateWithAgent(
    app, ctx, body, state.business_id, state.order_id, state.support_mode
  );
  return withUser(ctx.userId, async (client) => {
    const aiMessage = await addMessage(client, {
      conversationId, senderType: 'AI', body: assessment.answer,
      metadata: {
        source: assessment.source || 'POLICY_RAG',
        sources: assessment.sources || [],
        resolution_score: assessment.resolution_score || 0,
        escalation_score: assessment.escalation_score || 0,
      },
    });
    const sql = [
      'UPDATE support_conversations SET category = $3, priority = $4,',
      'escalation_recommended = $5, resolution_score = $6, escalation_score = $7, updated_at = now()',
      'WHERE id = $1 AND customer_user_id = $2',
      'RETURNING id, business_id, customer_user_id, order_id, subject, support_mode, category, priority,',
      'status, escalation_recommended, resolution_score, escalation_score, human_requested_at,',
      'assigned_user_id, created_at, updated_at',
    ].join(' ');
    const conversation = (await client.query(sql, [
      conversationId, ctx.userId, assessment.category || 'GENERAL',
      assessment.priority || 'NORMAL', Boolean(assessment.human_option),
      Number(assessment.resolution_score) || 0, Number(assessment.escalation_score) || 0,
    ])).rows[0];
    return {
      accepted: true, conversation, answer: aiMessage,
      assessment: {
        source: assessment.source, resolution_score: Number(assessment.resolution_score) || 0,
        escalation_score: Number(assessment.escalation_score) || 0,
        human_option: Boolean(assessment.human_option),
        reason: assessment.escalation_reason, sources: assessment.sources || [],
      },
    };
  });
}

async function requestHuman(ctx, conversationId) {
  const result = await withUser(ctx.userId, async (client) => {
    const sql = [
      'SELECT c.id, c.business_id, c.subject, c.category, c.priority, c.status,',
      'c.human_requested_at, c.created_at, u.full_name AS customer_name',
      'FROM support_conversations c JOIN app_users u ON u.id = c.customer_user_id',
      'WHERE c.id = $1 AND c.customer_user_id = $2 FOR UPDATE',
    ].join(' ');
    const conversation = (await client.query(sql, [conversationId, ctx.userId])).rows[0];
    if (!conversation) throw notFound('Support conversation not found');

    // An accepted request is idempotent. Do not send duplicate business alerts
    // when the customer clicks again or has the conversation open in two tabs.
    if (['WAITING_HUMAN', 'IN_PROGRESS'].includes(conversation.status)) {
      return { ...conversation, created: false };
    }
    if (conversation.status !== 'AI_HANDLED') {
      throw conflict('Send a follow-up message to reopen this conversation before requesting a person');
    }

    // The customer explicitly requested a person. This is separate from the
    // AI's automatic high-severity recommendation and does not require its score.
    const update = [
      "UPDATE support_conversations SET status = 'WAITING_HUMAN', human_requested_at = now(), updated_at = now()",
      'WHERE id = $1 RETURNING id, business_id, subject, category, priority, status, human_requested_at, created_at',
    ].join(' ');
    const updated = (await client.query(update, [conversationId])).rows[0];
    return { ...updated, customer_name: conversation.customer_name, created: true };
  });

  if (result.created) {
    publishSupportEvent(result.business_id, {
      type: 'support.ticket.created',
      payload: {
        conversation_id: result.id, subject: result.subject, category: result.category,
        priority: result.priority, status: result.status, customer_name: result.customer_name,
        created_at: result.human_requested_at,
      },
    });
  }
  const { created, ...response } = result;
  return response;
}
async function listBusinessConversations(ctx, status) {
  const sql = [
    'SELECT c.id, c.subject, c.category, c.priority, c.status, c.order_id, c.support_mode,',
    'c.escalation_recommended, c.resolution_score, c.escalation_score, c.human_requested_at,',
    'c.assigned_user_id, c.created_at, c.updated_at, u.full_name AS customer_name, u.email AS customer_email,',
    'lm.body AS last_message, lm.sender_type AS last_sender_type, lm.created_at AS last_message_at',
    'FROM support_conversations c JOIN app_users u ON u.id = c.customer_user_id',
    'LEFT JOIN LATERAL (SELECT body, sender_type, created_at FROM support_messages',
    'WHERE conversation_id = c.id ORDER BY created_at DESC, id DESC LIMIT 1) lm ON true',
    'WHERE c.business_id = $1 AND ($2 = $3 OR c.status = $2)',
    "ORDER BY CASE WHEN c.status = 'WAITING_HUMAN' THEN 0 ELSE 1 END,",
    "CASE WHEN c.priority = 'URGENT' THEN 0 WHEN c.priority = 'HIGH' THEN 1 ELSE 2 END,",
    'c.updated_at DESC LIMIT 100',
  ].join(' ');
  return withTenant(ctx, async (client) => (await client.query(sql, [ctx.businessId, status || '', ''])).rows);
}

async function listBusinessMessages(ctx, conversationId) {
  return withTenant(ctx, async (client) => {
    const found = (await client.query(
      'SELECT id FROM support_conversations WHERE id = $1 AND business_id = $2',
      [conversationId, ctx.businessId]
    )).rows[0];
    if (!found) throw notFound('Support conversation not found');
    const sql = [
      'SELECT id, sender_type, sender_user_id, body, metadata, created_at',
      'FROM support_messages WHERE conversation_id = $1 ORDER BY created_at ASC, id ASC LIMIT 300',
    ].join(' ');
    return (await client.query(sql, [conversationId])).rows;
  });
}

async function sendBusinessMessage(ctx, conversationId, message) {
  const body = String(message || '').trim();
  if (!body) throw badRequest('Write a reply first');
  return withTenant(ctx, async (client) => {
    const sql = 'SELECT id FROM support_conversations WHERE id = $1 AND business_id = $2 FOR UPDATE';
    const conversation = (await client.query(sql, [conversationId, ctx.businessId])).rows[0];
    if (!conversation) throw notFound('Support conversation not found');
    const reply = await addMessage(client, {
      conversationId, senderType: 'BUSINESS', senderUserId: ctx.userId, body,
    });
    await client.query(
      "UPDATE support_conversations SET status = 'IN_PROGRESS', assigned_user_id = COALESCE(assigned_user_id, $3), updated_at = now(), resolved_at = NULL WHERE id = $1 AND business_id = $2",
      [conversationId, ctx.businessId, ctx.userId]
    );
    return reply;
  });
}

async function resolveBusinessConversation(ctx, conversationId) {
  return withTenant(ctx, async (client) => {
    const result = await client.query(
      "UPDATE support_conversations SET status = 'RESOLVED', resolved_at = now(), updated_at = now() WHERE id = $1 AND business_id = $2 RETURNING id, status, resolved_at",
      [conversationId, ctx.businessId]
    );
    if (!result.rowCount) throw notFound('Support conversation not found');
    return result.rows[0];
  });
}

async function getBusinessPolicy(ctx) {
  return withTenant(ctx, async (client) => {
    const sql = [
      'SELECT bot_enabled, policy_source_type, policy_text, policy_document_name,',
      'policy_document_key, updated_at FROM business_support_settings WHERE business_id = $1',
    ].join(' ');
    const row = (await client.query(sql, [ctx.businessId])).rows[0];
    return row || {
      bot_enabled: false, policy_source_type: 'NONE', policy_text: '',
      policy_document_name: null, policy_document_key: null, updated_at: null,
    };
  });
}


async function storeBusinessPolicy(ctx, input) {
  const { normalized, chunks } = chunkPolicy(input.policy_text);
  return withTenant(ctx, async (client) => {
    const sql = [
      'INSERT INTO business_support_settings',
      '(business_id, bot_enabled, policy_source_type, policy_text, policy_document_name, policy_document_key, updated_by)',
      'VALUES ($1, $2, $3, $4, $5, $6, $7)',
      'ON CONFLICT (business_id) DO UPDATE SET bot_enabled = EXCLUDED.bot_enabled,',
      'policy_source_type = EXCLUDED.policy_source_type, policy_text = EXCLUDED.policy_text,',
      'policy_document_name = EXCLUDED.policy_document_name, policy_document_key = EXCLUDED.policy_document_key,',
      'updated_by = EXCLUDED.updated_by, updated_at = now() RETURNING bot_enabled, policy_source_type,',
      'policy_document_name, policy_text, updated_at',
    ].join(' ');
    const saved = (await client.query(sql, [
      ctx.businessId, Boolean(input.bot_enabled), input.source_type || 'TEXT', normalized,
      input.document_name || null, input.document_key || null, ctx.userId,
    ])).rows[0];
    await client.query('DELETE FROM business_support_policy_chunks WHERE business_id = $1', [ctx.businessId]);
    for (let i = 0; i < chunks.length; i++) {
      await client.query(
        'INSERT INTO business_support_policy_chunks (business_id, chunk_index, content) VALUES ($1, $2, $3)',
        [ctx.businessId, i, chunks[i]]
      );
    }
    return { ...saved, policy_characters: normalized.length, chunks_indexed: chunks.length };
  });
}

async function setBotEnabled(ctx, enabled) {
  return withTenant(ctx, async (client) => {
    const existing = (await client.query(
      'SELECT policy_source_type, policy_text FROM business_support_settings WHERE business_id = $1 FOR UPDATE',
      [ctx.businessId]
    )).rows[0];

    if (enabled) {
      const indexed = await client.query(
        'SELECT EXISTS (SELECT 1 FROM business_support_policy_chunks WHERE business_id = $1) AS has_chunks',
        [ctx.businessId]
      );
      assertPolicyReadyForBot(existing, Boolean(indexed.rows[0]?.has_chunks));
    }

    // Do not INSERT ... ON CONFLICT here. PostgreSQL checks the proposed INSERT
    // row before resolving the conflict; that row omits policy_text and can
    // violate business_support_policy_content_check / bot_requires_policy even
    // when a valid policy row already exists. Update the tenant's existing row.
    const updated = await client.query(
      'UPDATE business_support_settings SET bot_enabled = $2, updated_by = $3, updated_at = now() WHERE business_id = $1 RETURNING bot_enabled, policy_source_type, updated_at',
      [ctx.businessId, Boolean(enabled), ctx.userId]
    );
    if (updated.rowCount) return updated.rows[0];

    // A disabled bot may not have a settings row yet; create its safe default.
    // Enabling without an existing, indexed policy was rejected above.
    if (enabled) {
      throw conflict('Save and index a valid organization policy before enabling the support bot');
    }
    const inserted = await client.query(
      "INSERT INTO business_support_settings (business_id, bot_enabled, policy_source_type, updated_by) VALUES ($1, false, 'NONE', $2) RETURNING bot_enabled, policy_source_type, updated_at",
      [ctx.businessId, ctx.userId]
    );
    return inserted.rows[0];
  });
}

async function listBusinessConversationsAndPolicy(ctx, status) {
  const [conversations, policy] = await Promise.all([
    listBusinessConversations(ctx, status), getBusinessPolicy(ctx),
  ]);
  return { conversations, policy };
}

module.exports = {
  createCustomerConversation, listCustomerConversations, listCustomerMessages,
  sendCustomerMessage, requestHuman, listBusinessConversations, listBusinessMessages,
  sendBusinessMessage, resolveBusinessConversation, getBusinessPolicy,
  storeBusinessPolicy, setBotEnabled, listBusinessConversationsAndPolicy,
};
