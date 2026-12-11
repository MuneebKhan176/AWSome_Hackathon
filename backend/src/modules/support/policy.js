const { badRequest, conflict } = require('../../platform/http/errors');

const MAX_POLICY_CHARS = 5000;

function chunkPolicy(text) {
  const normalized = String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .trim();

  if (!normalized || normalized.length > MAX_POLICY_CHARS) {
    throw badRequest('Policy text must contain between 1 and 5,000 characters');
  }

  const chunks = [];
  const target = 1200;
  const overlap = 120;
  let start = 0;

  while (start < normalized.length) {
    let end = Math.min(start + target, normalized.length);

    if (end < normalized.length) {
      const boundary = normalized.lastIndexOf('\n', end);
      if (boundary > start + 500) {
        end = boundary;
      } else {
        const space = normalized.lastIndexOf(' ', end);
        if (space > start + 500) end = space;
      }
    }

    const chunk = normalized.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= normalized.length) break;

    // Keep a small overlap so a rule split across two chunks remains retrievable.
    start = Math.max(end - overlap, start + 1);
  }

  return { normalized, chunks };
}

function isValidPdfBuffer(value) {
  return Buffer.isBuffer(value)
    && value.length >= 8
    && value.subarray(0, 5).toString('ascii') === '%PDF-';
}

function assertPolicyReadyForBot(setting, hasIndexedChunks) {
  const hasSavedSource = setting
    && ['TEXT', 'PDF'].includes(setting.policy_source_type)
    && typeof setting.policy_text === 'string'
    && setting.policy_text.trim().length > 0;

  if (!hasSavedSource || !hasIndexedChunks) {
    throw conflict('Save and index a valid organization policy before enabling the support bot');
  }
}

module.exports = {
  MAX_POLICY_CHARS,
  chunkPolicy,
  isValidPdfBuffer,
  assertPolicyReadyForBot,
};
