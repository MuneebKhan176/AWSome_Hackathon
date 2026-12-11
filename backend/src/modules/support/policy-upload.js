const { randomUUID } = require('crypto');
const { badRequest } = require('../../platform/http/errors');

const UUID_SEGMENT = '[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}';
const PENDING_POLICY_KEY = new RegExp(
  '^support-policies/pending/(' + UUID_SEGMENT + ')/(' + UUID_SEGMENT + ')\\.pdf$',
  'i'
);

function buildPendingPolicyKey(businessId) {
  return 'support-policies/pending/' + businessId + '/' + randomUUID() + '.pdf';
}

function assertPendingPolicyKey(businessId, rawKey) {
  if (typeof rawKey !== 'string' || rawKey.length > 512) {
    throw badRequest('A valid pending policy PDF object key is required');
  }
  const match = PENDING_POLICY_KEY.exec(rawKey);
  if (!match) {
    throw badRequest('A valid pending policy PDF object key is required');
  }
  if (match[1].toLowerCase() !== String(businessId).toLowerCase()) {
    throw badRequest('The policy PDF upload key does not belong to this organization');
  }
  return {
    key: rawKey,
    businessId: match[1],
    documentId: match[2],
    finalKey: 'support-policies/' + match[1] + '/' + match[2] + '.pdf',
  };
}

function sanitizePolicyFilename(value) {
  const clean = String(value || 'organization-policy.pdf')
    .replace(/[^\w .()-]/g, '')
    .replace(/\.{2,}/g, '.')
    .replace(/^[. ]+|[. ]+$/g, '')
    .trim()
    .slice(0, 180);
  return clean || 'organization-policy.pdf';
}

module.exports = { buildPendingPolicyKey, assertPendingPolicyKey, sanitizePolicyFilename };
