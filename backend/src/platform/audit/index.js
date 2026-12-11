// Writes one append-only audit row inside the caller's transaction.
async function writeAudit(client, ctx, { action, entityType, entityId = null, before = null, after = null, reason = null }) {
  await client.query(
    `INSERT INTO audit_logs (business_id, actor_user_id, action_key, entity_type, entity_id,
                             before_snapshot, after_snapshot, reason, request_id, correlation_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [ctx.businessId, ctx.userId || null, action, entityType, entityId,
      before && JSON.stringify(before), after && JSON.stringify(after), reason,
      ctx.requestId || null, ctx.correlationId || null]
  );
}

module.exports = { writeAudit };
