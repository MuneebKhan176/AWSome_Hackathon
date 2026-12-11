// Request tenancy: verified JWT subject -> app_users -> active membership -> req.ctx.
// The business is chosen with the X-Business-Id header, but access is always proven
// server-side from business_memberships; a client-supplied id alone grants nothing.
const { requireAuth } = require('../../../Authentication_System/middleware');
const { pool, withUser } = require('../database');
const { AppError, forbidden, badRequest } = require('../http/errors');
const { isUuid } = require('../http/validate');

const ROLES = ['OWNER', 'MANAGER', 'CASHIER', 'STAFF'];

// Maps the existing auth subject (users.id) to an app_users profile, creating it on first use.
// Safe because the subject was just verified by the existing auth middleware.
async function resolveAppUser(authSubject) {
  const found = await pool.query('SELECT id, full_name, email, status FROM app_users WHERE auth_subject = $1', [authSubject]);
  if (found.rows[0]) return found.rows[0];
  const { rows } = await pool.query(
    `INSERT INTO app_users (auth_subject, email, full_name, last_login_at)
     SELECT id::text, lower(email), name, now() FROM users WHERE id::text = $1
     ON CONFLICT (auth_subject) DO UPDATE SET last_login_at = EXCLUDED.last_login_at
     RETURNING id, full_name, email, status`,
    [authSubject]
  );
  return rows[0] || null;
}

const loadUser = async (req, res, next) => {
  const user = await resolveAppUser(String(req.userId));
  if (!user) throw new AppError(401, 'Account not found', 'UNAUTHENTICATED');
  if (user.status !== 'ACTIVE') throw forbidden('This account is disabled');
  req.appUser = user;
  req.ctx = { userId: user.id, authSubject: String(req.userId), accountRole: req.accountRole || 'BUSINESS', requestId: req.requestId, correlationId: req.correlationId };
  next();
};

// Authenticated user, no business selected.
function requireAccountRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.accountRole || 'BUSINESS')) throw forbidden('This account type cannot access this area');
    next();
  };
}

const authenticated = [requireAuth, requireAccountRole('BUSINESS'), loadUser];
const customerAuthenticated = [requireAuth, requireAccountRole('CUSTOMER'), loadUser];

const loadBusiness = async (req, res, next) => {
  const businessId = req.get('x-business-id');
  if (!businessId) throw badRequest('Select a business (X-Business-Id header)');
  if (!isUuid(businessId)) throw badRequest('X-Business-Id must be a valid id');

  const membership = await withUser(req.ctx.userId, async (client) => {
    const { rows } = await client.query(
      `SELECT m.id, m.role_code, m.branch_id, b.status AS business_status, b.timezone, b.default_currency
         FROM business_memberships m
         JOIN businesses b ON b.id = m.business_id
        WHERE m.business_id = $1 AND m.user_id = $2 AND m.status = 'ACTIVE'`,
      [businessId.toLowerCase(), req.ctx.userId]
    );
    return rows[0];
  });
  // Same response whether the business does not exist or the user is not a member.
  if (!membership) throw forbidden('You are not a member of this business');
  if (membership.business_status !== 'ACTIVE') throw forbidden('This business is not active');

  Object.assign(req.ctx, {
    businessId: businessId.toLowerCase(),
    membershipId: membership.id,
    role: membership.role_code,
    branchId: membership.branch_id, // null = all branches
    timezone: membership.timezone,
    currency: membership.default_currency,
  });
  next();
};

// Authenticated user with a verified active membership in the selected business.
const tenant = [...authenticated, loadBusiness];

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.ctx?.role)) throw forbidden();
    next();
  };
}

module.exports = { ROLES, authenticated, customerAuthenticated, tenant, requireRole, requireAccountRole, resolveAppUser };
