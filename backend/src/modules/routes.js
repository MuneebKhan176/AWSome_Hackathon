// Mounts Phase 02-03 business modules under /api. Tenant routes require a verified
// membership in the business named by the X-Business-Id header.
const router = require('express').Router();
const { tenant, requireRole } = require('../platform/tenancy');

router.use('/marketplace', require('./marketplace/routes')); // customer-only buyer marketplace
router.use('/discover', tenant, requireRole('OWNER'), require('./discover/routes')); // owner-only B2B discovery and procurement
router.use('/customer-support', require('./support/customer-routes')); // customer-facing policy assistant
router.use('/support', tenant, require('./support/business-routes')); // all active organization members
router.use('/', require('./businesses/routes')); // /businesses, /business, /business/settings
router.use('/business/branches', tenant, require('./businesses/branches'));
router.use('/business/members', tenant, require('./businesses/memberships'));
// B2B owner-only messaging; all participant checks are repeated inside the module.
router.use('/live-chat', tenant, requireRole('OWNER'), require('../../../Live Chat/routes'));
router.use('/audit-logs', tenant, require('../platform/audit/routes'));
router.use('/catalog/categories', tenant, require('./catalog/categories'));
router.use('/catalog/units', tenant, require('./catalog/units'));
router.use('/catalog/products', tenant, require('./catalog/products'));
router.use('/catalog/stock-locations', tenant, require('./catalog/stock-locations'));
router.use('/parties/customers', tenant, require('./parties/customers'));
router.use('/parties/suppliers', tenant, require('./parties/suppliers'));
router.use('/orders', tenant, require('./transactions/orders'));
router.use('/expenses', tenant, require('./transactions/expenses'));
router.use('/transactions', tenant, require('./transactions/transactions'));
router.use('/dashboards', tenant, require('./dashboards/routes'));
router.use('/files', tenant, require('../platform/storage/routes'));

module.exports = router;
