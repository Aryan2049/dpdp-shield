'use strict';

const { detectPII } = require('./detect');

/**
 * Replace every PII occurrence in `text` with a reversible token.
 *
 * Tokens look like [PHONE_1], [AADHAAR_2], [PAN_1], ...
 *
 * Returns { masked, mapping } where mapping[tokenLowerCase] = original raw text.
 */
function maskPII(text) {
  if (typeof text !== 'string') return { masked: '', mapping: {} };

  const items = detectPII(text);
  items.sort((a, b) => a.start - b.start);

  let out = '';
  let pos = 0;
  const mapping = {};
  const counters = {};

  for (const item of items) {
    const key = `${item.type.toUpperCase()}_${
      (counters[item.type] = (counters[item.type] || 0) + 1)
    }`;
    const token = `[${key}]`;
    mapping[key.toLowerCase()] = item.raw;
    out += text.slice(pos, item.start) + token;
    pos = item.end;
  }
  out += text.slice(pos);

  return { masked: out, mapping };
}

/** Put the original PII back into `reply` (typically the LLM's answer). */
function restorePII(reply, mapping) {
  if (typeof reply !== 'string') return '';
  const mappingLower = mapping || {};
  return reply.replace(
    /\[(aadhaar|pan|phone|ifsc|upi|bank|otp)_(\d+)\]/gi,
    (match, type, index) => {
      const key = `${type.toLowerCase()}_${index}`;
      return key in mappingLower ? mappingLower[key] : match;
    }
  );
}

module.exports = { maskPII, restorePII };
