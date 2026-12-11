const router = require('express').Router();
const { withTenant } = require('../database');
const { parsePaging, isUuid } = require('../http/validate');
const { badRequest } = require('../http/errors');
const { requireRole } = require('../tenancy');

router.get('/', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const { limit, offset } = parsePaging(req.query);
  const params = [req.ctx.businessId];
  let where = 'a.business_id = $1';
  if (req.query.entity_type) {
    params.push(String(req.query.entity_type).slice(0, 80));
    where += ` AND a.entity_type = $${params.length}`;
  }
  if (req.query.entity_id) {
    if (!isUuid(req.query.entity_id)) throw badRequest('entity_id must be a valid id');
    params.push(req.query.entity_id);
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
