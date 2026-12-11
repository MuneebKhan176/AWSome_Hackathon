const router = require('express').Router();
const { withTenant } = require('../database');
const { t, parseQuery } = require('../http/validate');
const { requireRole } = require('../tenancy');

const querySchema = {
  entity_type: t.string(80, { nullable: true, pattern: /^[a-z0-9_]+$/, patternMessage: 'entity_type may use lowercase letters, digits and _' }),
  entity_id: t.uuid({ nullable: true }),
};

router.get('/', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const { limit, offset, values } = parseQuery(querySchema, req.query);
  const params = [req.ctx.businessId];
  let where = 'a.business_id = $1';
  if (values.entity_type) {
    params.push(values.entity_type);
    where += ` AND a.entity_type = $${params.length}`;
  }
  if (values.entity_id) {
    params.push(values.entity_id);
    where += ` AND a.entity_id = $${params.length}`;
  }
  params.push(limit + 1, offset);
  const rows = await withTenant(req.ctx, async (c) => (await c.query(
    `SELECT a.*, u.full_name AS actor_name FROM audit_logs a
       LEFT JOIN app_users u ON u.id = a.actor_user_id
      WHERE ${where} ORDER BY a.occurred_at DESC, a.id
      LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  )).rows);
  res.json({ data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } });
});

module.exports = router;
