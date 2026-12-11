const { randomUUID } = require('crypto');
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const { withTenant } = require('../backend/src/platform/database');
const { badRequest, forbidden, notFound, conflict } = require('../backend/src/platform/http/errors');

const MAX_MEDIA_BYTES = 25 * 1024 * 1024;
const MEDIA = {
  'image/jpeg': { ext: 'jpg', kind: 'IMAGE' },
  'image/png': { ext: 'png', kind: 'IMAGE' },
  'image/webp': { ext: 'webp', kind: 'IMAGE' },
  'video/mp4': { ext: 'mp4', kind: 'VIDEO' },
  'video/webm': { ext: 'webm', kind: 'VIDEO' },
  'video/quicktime': { ext: 'mov', kind: 'VIDEO' },
};

function s3(app) {
  const cfg = app.locals.config.s3;
  if (!cfg?.bucket) throw new Error('S3 is not configured. Set S3_BUCKET in backend/.env.');
  if (!app.locals._liveChatS3) {
    app.locals._liveChatS3 = new S3Client({
      region: cfg.region,
      ...(cfg.endpoint ? { endpoint: cfg.endpoint } : {}),
      forcePathStyle: cfg.forcePathStyle,
    });
  }
  return { client: app.locals._liveChatS3, bucket: cfg.bucket };
}

async function withUserContext(ctx, fn) {
  return withTenant({ businessId: ctx.businessId, userId: ctx.userId }, fn);
}

async function assertConversation(client, ctx, conversationId, lock = false) {
  const suffix = lock ? ' FOR UPDATE' : '';
  const row = (await client.query(
    `SELECT * FROM live_chat_conversations
      WHERE id = $1 AND (
        (owner_a_user_id = $2 AND business_a_id = $3) OR
        (owner_b_user_id = $2 AND business_b_id = $3)
      )
      AND EXISTS (SELECT 1 FROM business_memberships ma WHERE ma.business_id = business_a_id AND ma.user_id = owner_a_user_id AND ma.role_code = 'OWNER' AND ma.status = 'ACTIVE')
      AND EXISTS (SELECT 1 FROM business_memberships mb WHERE mb.business_id = business_b_id AND mb.user_id = owner_b_user_id AND mb.role_code = 'OWNER' AND mb.status = 'ACTIVE')
      AND EXISTS (SELECT 1 FROM businesses ba WHERE ba.id = business_a_id AND ba.status = 'ACTIVE')
      AND EXISTS (SELECT 1 FROM businesses bb WHERE bb.id = business_b_id AND bb.status = 'ACTIVE')${suffix}`,
    [conversationId, ctx.userId, ctx.businessId]
  )).rows[0];
  if (!row) throw notFound('Conversation not found');
  return row;
}

function otherSide(conversation, ctx) {
  return conversation.owner_a_user_id === ctx.userId
    ? { userId: conversation.owner_b_user_id, businessId: conversation.business_b_id }
    : { userId: conversation.owner_a_user_id, businessId: conversation.business_a_id };
}

async function listOwners(ctx, search = '') {
  const q = String(search).trim().slice(0, 100);
  return withUserContext(ctx, async (client) => (await client.query(
    `SELECT b.id AS business_id, b.display_name AS business_name, b.business_type,
            u.id AS owner_user_id, u.full_name AS owner_name, u.email
       FROM business_memberships m
       JOIN businesses b ON b.id = m.business_id
       JOIN app_users u ON u.id = m.user_id
      WHERE m.role_code = 'OWNER' AND m.status = 'ACTIVE'
        AND b.status = 'ACTIVE'
        AND b.id <> $1 AND u.id <> $2
        AND ($3 = '' OR b.display_name ILIKE '%' || $3 || '%' OR u.full_name ILIKE '%' || $3 || '%')
      ORDER BY b.display_name, u.full_name
      LIMIT 50`,
    [ctx.businessId, ctx.userId, q]
  )).rows);
}

async function listConversations(ctx) {
  return withUserContext(ctx, async (client) => (await client.query(
    `SELECT c.id, c.updated_at, c.created_at,
       CASE WHEN c.business_a_id = $1 THEN c.business_b_id ELSE c.business_a_id END AS other_business_id,
       CASE WHEN c.business_a_id = $1 THEN bb.display_name ELSE ba.display_name END AS other_business_name,
       CASE WHEN c.owner_a_user_id = $2 THEN ub.full_name ELSE ua.full_name END AS other_owner_name,
       lm.body AS last_message,
       lm.media_kind AS last_media_kind,
       lm.created_at AS last_message_at,
       (SELECT count(*)::int FROM live_chat_messages m
         WHERE m.conversation_id = c.id
           AND m.sender_user_id <> $2
           AND m.created_at > CASE WHEN c.business_a_id = $1 THEN c.a_last_read_at ELSE c.b_last_read_at END
       ) AS unread_count
      FROM live_chat_conversations c
      JOIN businesses ba ON ba.id = c.business_a_id
      JOIN businesses bb ON bb.id = c.business_b_id
      JOIN app_users ua ON ua.id = c.owner_a_user_id
      JOIN app_users ub ON ub.id = c.owner_b_user_id
      LEFT JOIN LATERAL (
        SELECT body, media_kind, created_at FROM live_chat_messages
         WHERE conversation_id = c.id ORDER BY created_at DESC LIMIT 1
      ) lm ON true
     WHERE ((c.business_a_id = $1 AND c.owner_a_user_id = $2)
         OR (c.business_b_id = $1 AND c.owner_b_user_id = $2))
       AND EXISTS (SELECT 1 FROM business_memberships ma WHERE ma.business_id = c.business_a_id AND ma.user_id = c.owner_a_user_id AND ma.role_code = 'OWNER' AND ma.status = 'ACTIVE')
       AND EXISTS (SELECT 1 FROM business_memberships mb WHERE mb.business_id = c.business_b_id AND mb.user_id = c.owner_b_user_id AND mb.role_code = 'OWNER' AND mb.status = 'ACTIVE')
       AND EXISTS (SELECT 1 FROM businesses ba2 WHERE ba2.id = c.business_a_id AND ba2.status = 'ACTIVE')
       AND EXISTS (SELECT 1 FROM businesses bb2 WHERE bb2.id = c.business_b_id AND bb2.status = 'ACTIVE')
     ORDER BY COALESCE(lm.created_at, c.updated_at) DESC`,
    [ctx.businessId, ctx.userId]
  )).rows);
}

async function startConversation(ctx, targetBusinessId, targetOwnerUserId) {
  if (!targetBusinessId || targetBusinessId === ctx.businessId) throw badRequest('Choose a different organization');
  return withUserContext(ctx, async (client) => {
    const current = (await client.query(
      `SELECT b.id, b.display_name FROM business_memberships m
        JOIN businesses b ON b.id = m.business_id
       WHERE m.business_id = $1 AND m.user_id = $2 AND m.role_code = 'OWNER'
         AND m.status = 'ACTIVE' AND b.status = 'ACTIVE'`,
      [ctx.businessId, ctx.userId]
    )).rows[0];
    if (!current) throw forbidden('Only an active business owner can start a conversation');

    const target = (await client.query(
      `SELECT b.id, b.display_name, m.user_id, u.full_name
         FROM business_memberships m
         JOIN businesses b ON b.id = m.business_id
         JOIN app_users u ON u.id = m.user_id
        WHERE b.id = $1 AND b.status = 'ACTIVE'
          AND m.role_code = 'OWNER' AND m.status = 'ACTIVE'
          AND m.user_id = $2 AND m.user_id <> $3
        LIMIT 1`,
      [targetBusinessId, targetOwnerUserId, ctx.userId]
    )).rows[0];
    if (!target) throw forbidden('That organization has no eligible owner to message');

    const aFirst = ctx.businessId.localeCompare(target.id) < 0;
    const values = aFirst
      ? [ctx.businessId, target.id, ctx.userId, target.user_id]
      : [target.id, ctx.businessId, target.user_id, ctx.userId];
    const existing = (await client.query(
      `SELECT id FROM live_chat_conversations
        WHERE business_a_id = $1 AND business_b_id = $2
          AND owner_a_user_id = $3 AND owner_b_user_id = $4`,
      values
    )).rows[0];
    if (existing) return { id: existing.id, created: false };

    const inserted = await client.query(
      `INSERT INTO live_chat_conversations
        (business_a_id, business_b_id, owner_a_user_id, owner_b_user_id)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (business_a_id, business_b_id, owner_a_user_id, owner_b_user_id)
       DO UPDATE SET updated_at = now()
       RETURNING id`,
      values
    );
    return { id: inserted.rows[0].id, created: true };
  });
}

async function assertCanAccessConversation(ctx, conversationId) {
  return withUserContext(ctx, async (client) => assertConversation(client, ctx, conversationId));
}

async function listMessages(ctx, conversationId) {
  return withUserContext(ctx, async (client) => {
    const conversation = await assertConversation(client, ctx, conversationId, true);
    const rows = (await client.query(
      `SELECT m.id, m.sender_user_id, u.full_name AS sender_name, m.body,
              m.media_key, m.media_name, m.media_type, m.media_kind, m.media_size,
              m.created_at
         FROM live_chat_messages m JOIN app_users u ON u.id = m.sender_user_id
        WHERE m.conversation_id = $1
        ORDER BY m.created_at ASC LIMIT 300`,
      [conversationId]
    )).rows;
    const readColumn = conversation.owner_a_user_id === ctx.userId ? 'a_last_read_at' : 'b_last_read_at';
    await client.query(`UPDATE live_chat_conversations SET ${readColumn} = now() WHERE id = $1`, [conversationId]);
    return rows;
  });
}

async function createMediaUpload(app, ctx, conversationId, { fileName, contentType, fileSize }) {
  const spec = MEDIA[contentType];
  if (!spec) throw badRequest('Only JPEG, PNG, WebP, MP4, WebM and MOV files are supported');
  if (!Number.isInteger(fileSize) || fileSize < 1 || fileSize > MAX_MEDIA_BYTES) throw badRequest('Media must be between 1 byte and 25 MB');
  const { client, bucket } = s3(app);
  const key = `live-chat/${conversationId}/${randomUUID()}.${spec.ext}`;
  const url = await getSignedUrl(client, new PutObjectCommand({
    Bucket: bucket, Key: key, ContentType: contentType,
  }), { expiresIn: 300 });
  return { object_key: key, upload_url: url, expires_in_seconds: 300, media_kind: spec.kind, media_type: contentType, media_name: String(fileName || 'attachment').slice(0, 180), media_size: fileSize };
}

async function sendMessage(app, ctx, conversationId, input) {
  const body = typeof input.body === 'string' ? input.body.trim().slice(0, 5000) : '';
  const key = input.media_key || null;
  if (!body && !key) throw badRequest('Write a message or attach a file');
  return withUserContext(ctx, async (client) => {
    await assertConversation(client, ctx, conversationId, true);
    let media = [null, null, null, null, null];
    if (key) {
      const prefix = `live-chat/${conversationId}/`;
      const match = /^live-chat\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|mp4|webm|mov)$/i.exec(key);
      if (!key.startsWith(prefix) || !match) throw badRequest('Invalid attachment key');
      const size = Number(input.media_size);
      if (!Number.isInteger(size) || size < 1 || size > MAX_MEDIA_BYTES) throw badRequest('Attachment size must be between 1 byte and 25 MB');
      const ext = match[1].toLowerCase();
      const mime = Object.entries(MEDIA).find(([, v]) => v.ext === ext);
      if (!mime) throw badRequest('Unsupported attachment');
      media = [key, String(input.media_name || 'attachment').slice(0, 180), mime[0], mime[1].kind, size];
    }
    const result = await client.query(
      `INSERT INTO live_chat_messages
        (conversation_id, sender_user_id, body, media_key, media_name, media_type, media_kind, media_size)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, sender_user_id, body, media_key, media_name, media_type, media_kind, media_size, created_at`,
      [conversationId, ctx.userId, body || null, ...media]
    );
    await client.query('UPDATE live_chat_conversations SET updated_at = now() WHERE id = $1', [conversationId]);
    return result.rows[0];
  });
}

async function mediaView(app, ctx, conversationId, key) {
  await withUserContext(ctx, async (client) => {
    await assertConversation(client, ctx, conversationId);
    const found = await client.query(
      'SELECT 1 FROM live_chat_messages WHERE conversation_id = $1 AND media_key = $2',
      [conversationId, key]
    );
    if (!found.rowCount) throw notFound('Attachment not found');
  });
  const prefix = `live-chat/${conversationId}/`;
  if (typeof key !== 'string' || !key.startsWith(prefix) || key.includes('..')) throw badRequest('Invalid media key');
  const { client, bucket } = s3(app);
  const url = await getSignedUrl(client, new GetObjectCommand({ Bucket: bucket, Key: key }), { expiresIn: 300 });
  return { view_url: url, expires_in_seconds: 300 };
}

module.exports = { listOwners, listConversations, startConversation, listMessages, assertCanAccessConversation, createMediaUpload, sendMessage, mediaView, MAX_MEDIA_BYTES };
