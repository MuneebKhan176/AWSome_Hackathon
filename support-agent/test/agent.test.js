const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyEscalation, scoreResolution } = require('../agent');

test('ordinary platform and policy questions never create human alerts', () => {
  const assessment = classifyEscalation('How do I create a business workspace?', null);
  assert.equal(assessment.needsHuman, false);
  assert.equal(assessment.escalationScore, 0);
});

test('refund is escalated only when a verified paid order is present', () => {
  const noOrder = classifyEscalation('Please refund my order', null);
  const unpaid = classifyEscalation('Please refund my order', {
    payment_status: 'PENDING',
    transaction_status: 'PENDING',
    fulfillment_status: 'PROCESSING',
  });
  const paid = classifyEscalation('Please refund my order', {
    payment_status: 'PAID',
    transaction_status: 'COMPLETED',
    fulfillment_status: 'DELIVERED',
  });

  assert.equal(noOrder.needsHuman, false);
  assert.equal(unpaid.needsHuman, false);
  assert.equal(paid.needsHuman, true);
  assert.ok(paid.escalationScore >= 0.7);
});

test('delivery dispute requires a verified shipped or delivered order', () => {
  const processing = classifyEscalation('My order is not received', {
    payment_status: 'PAID',
    transaction_status: 'COMPLETED',
    fulfillment_status: 'PROCESSING',
  });
  const shipped = classifyEscalation('My order is not received', {
    payment_status: 'PAID',
    transaction_status: 'COMPLETED',
    fulfillment_status: 'SHIPPED',
  });

  assert.equal(processing.needsHuman, false);
  assert.equal(shipped.needsHuman, true);
});

test('payment dispute requires a matching order and account security can escalate without one', () => {
  const noOrder = classifyEscalation('My bank deducted money but the order is still pending', null);
  const withOrder = classifyEscalation('My bank deducted money but the order is still pending', {
    payment_status: 'PENDING',
    transaction_status: 'PENDING',
    fulfillment_status: 'NOT_STARTED',
  });
  const security = classifyEscalation('Someone hacked my account', null);

  assert.equal(noOrder.needsHuman, false);
  assert.equal(withOrder.needsHuman, true);
  assert.equal(security.needsHuman, true);
});

test('retrieval score is clamped to the documented range', () => {
  assert.equal(scoreResolution(2, true), 0.98);
  assert.equal(scoreResolution(-1, true), 0.05);
  assert.equal(scoreResolution(0.75, true), 0.75);
  assert.equal(scoreResolution(0.75, false), 0.05);
});
