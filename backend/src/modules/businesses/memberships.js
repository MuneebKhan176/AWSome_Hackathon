// Team access: which signed-up users can use this business, with which role and branch.
const router = require('express').Router();
const { pool, withTenant } = require('../../platform/database');
const { writeAudit } = require('../../platform/audit');
const { t, parseBody, requireUuidParam } = require('../../platform/http/validate');
const { badRequest, notFound, registerConflictMessages } = require('../../platform/http/errors');
const { requireRole, resolveAppUser, ROLES } = require('../../platform/tenancy');

registerConflictMessages({
  business_memberships_user_unique: 'This person is already a member of the business',
  business_memberships_branch_fk: 'That branch does not exist in this business',
});

const addFields = {
  email: t.email({ required: true }),
  role_code: t.enumOf(ROLES, { required: true }),
  branch_id: t.uuid({ nullable: true }),
};
const updateFields = {
  role_code: t.enumOf(ROLES),
  branch_id: t.uuid({ nullable: true }),
  status: t.enumOf(['ACTIVE', 'SUSPENDED', 'REMOVED']),
};

const SELECT_MEMBER = `
  SELECT m.id, m.user_id, u.full_name, u.email, m.role_code, m.branch_id, m.status,
         m.invited_by, m.joined_at, m.created_at, m.updated_at
    FROM business_memberships m JOIN app_users u ON u.id = m.user_id`;

router.get('/', requireRole('OWNER', 'MANAGER'), async (req, res) => {
  const rows = await withTenant(req.ctx, async (c) => (await c.query(
    `${SELECT_MEMBER} WHERE m.business_id = $1 ORDER BY m.status, u.full_name`, [req.ctx.businessId]
  )).rows);
  res.json({ data: rows });
});

async function assertActiveBranch(client, businessId, branchId) {
  if (!branchId) return;
  const branch = (await client.query(
    'SELECT status FROM business_branches WHERE business_id = $1 AND id = $2',
    [businessId, branchId]
  )).rows[0];
  if (!branch) throw badRequest('That branch does not exist in this business');
  if (branch.status !== 'ACTIVE') throw badRequest('Cannot assign a member to an inactive branch');
}

// The person must already have signed up through the existing auth system.
router.post('/', requireRole('OWNER'), async (req, res) => {
  const { values: v } = parseBody(addFields, req.body);
  const account = (await pool.query('SELECT id::text AS sub, account_role FROM users WHERE lower(email) = $1', [v.email])).rows[0];
  if (!account) throw notFound('No account uses that email yet. Ask them to sign up first.');
  if (account.account_role !== 'BUSINESS') throw badRequest('Customer accounts cannot be added to a business team. Invite a business account instead.');
  const user = await resolveAppUser(account.sub);

  const member = await withTenant(req.ctx, async (c) => {
    await assertActiveBranch(c, req.ctx.businessId, v.branch_id ?? null);
    const { rows } = await c.query(
      `INSERT INTO business_memberships (business_id, user_id, branch_id, role_code, status, invited_by, joined_at)
       VALUES ($1, $2, $3, $4, 'ACTIVE', $5, now()) RETURNING *`,
      [req.ctx.businessId, user.id, v.branch_id ?? null, v.role_code, req.ctx.userId]
    );
    await writeAudit(c, req.ctx, { action: 'membership.created', entityType: 'membership', entityId: rows[0].id, after: rows[0] });
    return (await c.query(`${SELECT_MEMBER} WHERE m.business_id = $1 AND m.id = $2`, [req.ctx.businessId, rows[0].id])).rows[0];
  });
  res.status(201).json({ data: member });
});

router.patch('/:id', requireRole('OWNER'), async (req, res) => {
  const id = requireUuidParam(req.params.id);
  const { values: v } = parseBody(updateFields, req.body, { partial: true });
  if (id === req.ctx.membershipId) throw badRequest('You cannot change your own membership; ask another owner');

  const member = await withTenant(req.ctx, async (c) => {
    const before = (await c.query(
      'SELECT * FROM business_memberships WHERE business_id = $1 AND id = $2 FOR UPDATE', [req.ctx.businessId, id]
    )).rows[0];
    if (!before) throw notFound();
    if (v.branch_id !== undefined && v.branch_id !== null) {
      await assertActiveBranch(c, req.ctx.businessId, v.branch_id);
    }

    const stillActiveOwner = (v.role_code ?? before.role_code) === 'OWNER' && (v.status ?? before.status) === 'ACTIVE';
    if (before.role_code === 'OWNER' && before.status === 'ACTIVE' && !stillActiveOwner) {
      const others = (await c.query(
        "SELECT count(*)::int AS n FROM business_memberships WHERE business_id = $1 AND role_code = 'OWNER' AND status = 'ACTIVE' AND id <> $2",
        [req.ctx.businessId, id]
      )).rows[0].n;
      if (!others) throw badRequest('A business must keep at least one active owner');
    }

    const cols = Object.keys(v);
    if (!cols.length) {
      return (await c.query(
        `${SELECT_MEMBER} WHERE m.business_id = $1 AND m.id = $2`, [req.ctx.businessId, id]
      )).rows[0];
    }
    const after = (await c.query(
      `UPDATE business_memberships SET ${cols.map((col, i) => `${col} = $${i + 3}`).join(', ')}
        WHERE business_id = $1 AND id = $2 RETURNING *`,
      [req.ctx.businessId, id, ...Object.values(v)]
    )).rows[0];
    if (after.status !== 'ACTIVE') {
      const settings = (await c.query(
        'SELECT preferences FROM business_settings WHERE business_id = $1 FOR UPDATE',
        [req.ctx.businessId]
      )).rows[0];
      const focals = settings?.preferences?.payment_focal_user_ids;
      if (Array.isArray(focals) && focals.includes(after.user_id)) {
        const nextPrefs = {
          ...settings.preferences,
          payment_focal_user_ids: focals.filter((uid) => uid !== after.user_id),
        };
        await c.query(
          'UPDATE business_settings SET preferences = $2 WHERE business_id = $1',
          [req.ctx.businessId, JSON.stringify(nextPrefs)]
        );
      }
    }
    await writeAudit(c, req.ctx, { action: 'membership.updated', entityType: 'membership', entityId: id, before, after });
    return (await c.query(`${SELECT_MEMBER} WHERE m.business_id = $1 AND m.id = $2`, [req.ctx.businessId, id])).rows[0];
  });
  res.json({ data: member });
});

module.exports = router;
