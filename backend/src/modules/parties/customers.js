const express = require('express');
const { resourceRouter } = require('../../platform/http/resource');
const { t } = require('../../platform/http/validate');
const { registerConflictMessages, forbidden } = require('../../platform/http/errors');

registerConflictMessages({ customers_code_unique: 'A customer with this code already exists' });

const PHONE = { pattern: /^(?=(?:.*\d){5,})[+0-9 ()-]{5,32}$/, patternMessage: 'phone has an invalid format' };

const router = express.Router();

router.post('/', () => {
  throw forbidden('Customers sign up through their own buyer accounts and cannot be created by a business');
});

router.patch('/:id', () => {
  throw forbidden('Customer profiles are managed by the customer account');
});

router.use('/', resourceRouter({
  table: 'customers',
  entityType: 'customer',
  fields: {
    customer_code: t.string(40, { nullable: true, transform: 'upper' }),
    display_name: t.string(160, { required: true }),
    phone: t.string(32, { nullable: true, ...PHONE }),
    email: t.email({ nullable: true }),
    address: t.string(1000, { nullable: true }),
    // Explicit opt-in only; never inferred from having a phone number.
    marketing_consent: t.bool(),
    preferred_language: t.string(12, { nullable: true, pattern: /^[a-z]{2,3}(-[A-Z]{2})?$/, patternMessage: 'preferred_language must look like en, ur, or en-PK' }),
    notes: t.string(2000, { nullable: true }),
    status: t.enumOf(['ACTIVE', 'INACTIVE']),
  },
  searchColumns: ['display_name', 'phone', 'customer_code', 'email'],
  orderBy: 'display_name',
  active: { column: 'status', value: 'ACTIVE' },
}));

module.exports = router;
