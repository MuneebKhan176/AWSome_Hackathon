// Builds tenant-scoped list/get/create/update routes for a master-data table from a config.
// Every query carries an explicit business_id filter AND runs under RLS (withTenant).
// Column names come only from config (never from the client); values are always parameters.
const express = require('express');
const { withTenant } = require('../database');
const { writeAudit } = require('../audit');
const { t, parseBody, parseQuery, requireUuidParam } = require('./validate');
const { forbidden, notFound } = require('./errors');
const { requireRole, ROLES } = require('../tenancy');

const likeEscape = (s) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

function resourceRouter(cfg) {
  const {
    table, entityType, fields, searchColumns = [], orderBy = 'created_at DESC',
    active, branchColumn, readRoles = ROLES, createRoles, updateRoles = createRoles,
    filters = {}, defaults, hooks = {}, extraFields = {},
  } = cfg;
  const router = express.Router();

  const querySchema = {};
  if (active) querySchema.include_inactive = { kind: 'boolString' };
  if (searchColumns.length) querySchema.q = t.string(100, { nullable: true });
  for (const [param, f] of Object.entries(filters)) {
    querySchema[param] = f.spec || t.string(100);
  }

  // Branch-restricted members only see rows of their branch.
  const branchClause = (ctx, params, alias = '') => {
    if (!branchColumn || !ctx.branchId) return '';
    params.push(ctx.branchId);
    return ` AND ${alias}${branchColumn} = $${params.length}`;
  };
  const assertBranchAllowed = (ctx, values) => {
    if (branchColumn && ctx.branchId && values[branchColumn] !== undefined && values[branchColumn] !== ctx.branchId) {
      throw forbidden('You can only manage records for your own branch');
    }
  };

  router.get('/', requireRole(...readRoles), async (req, res) => {
    const { limit, offset, values: qv } = parseQuery(querySchema, req.query);
    const params = [req.ctx.businessId];
    let where = 'business_id = $1';
    where += branchClause(req.ctx, params);
    if (active && !qv.include_inactive) {
      params.push(active.value);
      where += ` AND ${active.column} = $${params.length}`;
    }
    for (const [param, f] of Object.entries(filters)) {
      if (qv[param] === undefined && req.query[param] === undefined) continue;
      if (f.sql) {
        const clause = f.sql(qv[param], params);
        if (clause) where += ` AND ${clause}`;
      } else {
        params.push(f.parse ? f.parse(req.query[param]) : qv[param]);
        where += ` AND ${f.column} = $${params.length}`;
      }
    }
    const q = typeof qv.q === 'string' ? qv.q : '';
    if (q && searchColumns.length) {
      params.push(`%${likeEscape(q)}%`);
      where += ` AND (${searchColumns.map((c) => `${c} ILIKE $${params.length}`).join(' OR ')})`;
    }
    params.push(limit + 1, offset);
    const rows = await withTenant(req.ctx, async (c) => (await c.query(
      `SELECT * FROM ${table} WHERE ${where} ORDER BY ${orderBy}, id LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    )).rows);
    res.json({ data: rows.slice(0, limit), page: { limit, offset, hasMore: rows.length > limit } });
  });

  router.get('/:id', requireRole(...readRoles), async (req, res) => {
    const id = requireUuidParam(req.params.id);
    const params = [req.ctx.businessId, id];
    const row = await withTenant(req.ctx, async (c) => (await c.query(
      `SELECT * FROM ${table} WHERE business_id = $1 AND id = $2${branchClause(req.ctx, params)}`, params
    )).rows[0]);
    if (!row) throw notFound();
    res.json({ data: row });
  });

  if (createRoles) {
    router.post('/', requireRole(...createRoles), async (req, res) => {
      const { values, extras } = parseBody(fields, req.body, { extra: extraFields });
      Object.assign(values, defaults ? { ...defaults(req.ctx), ...values } : {});
      assertBranchAllowed(req.ctx, values);
      const row = await withTenant(req.ctx, async (c) => {
        if (hooks.beforeCreate) await hooks.beforeCreate(c, req.ctx, values, extras);
        const cols = ['business_id', ...Object.keys(values)];
        const vals = [req.ctx.businessId, ...Object.values(values)];
        const created = (await c.query(
          `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING *`, vals
        )).rows[0];
        await writeAudit(c, req.ctx, { action: `${entityType}.created`, entityType, entityId: created.id, after: created });
        return created;
      });
      res.status(201).json({ data: row });
    });
  }

  if (updateRoles) {
    router.patch('/:id', requireRole(...updateRoles), async (req, res) => {
      const id = requireUuidParam(req.params.id);
      const { values, extras } = parseBody(fields, req.body, { partial: true, extra: extraFields });
      assertBranchAllowed(req.ctx, values);
      const row = await withTenant(req.ctx, async (c) => {
        const params = [req.ctx.businessId, id];
        const before = (await c.query(
          `SELECT * FROM ${table} WHERE business_id = $1 AND id = $2${branchClause(req.ctx, params)} FOR UPDATE`, params
        )).rows[0];
        if (!before) throw notFound();
        if (hooks.beforeUpdate) await hooks.beforeUpdate(c, req.ctx, values, before, extras);
        const cols = Object.keys(values);
        if (!cols.length) return before;
        const updated = (await c.query(
          `UPDATE ${table} SET ${cols.map((col, i) => `${col} = $${i + 3}`).join(', ')}
            WHERE business_id = $1 AND id = $2 RETURNING *`,
          [req.ctx.businessId, id, ...Object.values(values)]
        )).rows[0];
        await writeAudit(c, req.ctx, { action: `${entityType}.updated`, entityType, entityId: id, before, after: updated });
        if (hooks.afterUpdate) await hooks.afterUpdate(c, req.ctx, before, updated, extras);
        return updated;
      });
      res.json({ data: row });
    });
  }

  return router;
}

module.exports = { resourceRouter };
