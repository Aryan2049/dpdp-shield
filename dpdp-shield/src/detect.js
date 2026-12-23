'use strict';

// DPDP Shield — PII detection engine.
// Finds Aadhaar, PAN, Indian mobile numbers, UPI IDs, bank account numbers,
// IFSC codes and OTPs in English / Hinglish text using regexes + checksums.
//
// This is the one shared detector. Node loads it with require(); the browser
// loads the same file from /detect.js and gets window.detectPII().

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DPDPDetect = api;
    root.detectPII = api.detectPII;
  }
})(typeof window !== 'undefined' ? window : null, function () {
  const PII_TYPES = ['aadhaar', 'pan', 'phone', 'ifsc', 'upi', 'bank', 'otp'];

  // ---------------------------------------------------------------------------
  // Verhoeff checksum — a real Aadhaar number's 12th digit satisfies this.
  // ---------------------------------------------------------------------------

  const V_D = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 2, 3, 4, 0, 6, 7, 8, 9, 5],
    [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
    [3, 4, 0, 1, 2, 8, 9, 5, 6, 7],
    [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
    [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
    [6, 5, 9, 8, 7, 1, 0, 4, 3, 2],
    [7, 6, 5, 9, 8, 2, 1, 0, 4, 3],
    [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
    [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
  ];
  const V_P = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    [1, 5, 7, 6, 2, 8, 3, 0, 9, 4],
    [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
    [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
    [9, 4, 5, 3, 1, 2, 6, 8, 7, 0],
    [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
    [2, 7, 9, 3, 8, 0, 6, 4, 1, 5],
    [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
  ];

  function verhoeffValid(digits) {
    let c = 0;
    for (let i = 0; i < digits.length; i++) {
      const digit = Number(digits[digits.length - 1 - i]);
      c = V_D[c][V_P[i % 8][digit]];
    }
    return c === 0;
  }

  /** Brute-force the check digit that makes `first11` a valid Aadhaar. */
  function verhoeffCheckDigit(firstDigits) {
    for (let x = 0; x <= 9; x++) {
      if (verhoeffValid(firstDigits + String(x))) return x;
    }
    return -1;
  }

  function digitsOnly(s) {
    return (s.match(/\d/g) || []).join('');
  }

  // ---------------------------------------------------------------------------
  // Digit-run classification (handles spaces/dashes inside numbers)
  // ---------------------------------------------------------------------------

  /**
   * Given a raw span that is (mostly) digits, decide what PII it is.
   * Returns null when the digits are not a known identifier.
   */
  function classifyDigits(raw) {
    const digits = digitsOnly(raw);
    if (!digits) return null;

    // Phone first: strip +91 / trunk 0, then expect 10 digits starting 6-9.
    let d = digits;
    if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
    else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
    if (d.length === 10 && /^[6-9]/.test(d)) {
      return { type: 'phone', value: d };
    }

    // Aadhaar: exactly 12 digits passing the Verhoeff checksum
    if (digits.length === 12 && verhoeffValid(digits)) {
      return { type: 'aadhaar', value: digits };
    }

    return null;
  }

  // A run of digits, possibly separated by single spaces/dashes/dots.
  // An optional "+91 " / "91 " prefix is included in the span.
  const DIGIT_RUN_RE = /(?:\+?91[\s-]?)?\d(?:[\s.\-]?\d)*/g;

  // ---------------------------------------------------------------------------
  // Numbers written out as words (English + Hinglish)
  // ---------------------------------------------------------------------------

  const WORD_DIGITS = {
    zero: '0', one: '1', two: '2', three: '3', four: '4', five: '5',
    six: '6', seven: '7', eight: '8', nine: '9',
    shunya: '0', ek: '1', do: '2', teen: '3', char: '4', paanch: '5',
    chhe: '6', saat: '7', aath: '8', nau: '9',
  };
  const WORD_ALT = Object.keys(WORD_DIGITS).join('|');
  // 10+ consecutive number-words in a row
  const WORD_RUN_RE = new RegExp(`\\b(?:${WORD_ALT})(?:[\\s,]+(?:${WORD_ALT})){9,}\\b`, 'gi');

  // ---------------------------------------------------------------------------
  // Pattern-based detectors
  // ---------------------------------------------------------------------------

  const PAN_RE = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/gi;
  const IFSC_RE = /\b[A-Z]{4}0[A-Z0-9]{6}\b/gi;

  // UPI id-ish things: word@word with no dot in the domain
  const UPI_RE = /\b[A-Za-z0-9._\-+]{2,64}@[A-Za-z][A-Za-z0-9]{1,20}\b/g;
  const UPI_KNOWN_DOMAINS = new Set([
    'ybl', 'apl', 'upi', 'paytm', 'py', 'ibl', 'axl', 'yapl', 'up',
    'okhdfcbank', 'okicici', 'okaxis', 'okbizaxis', 'oksbil', 'oksbi',
    'okfbl', 'okaxl', 'okicicibank', 'oksbi', 'okpnb', 'okbob', 'okab',
  ]);
  function isUpiDomain(domain) {
    const d = domain.toLowerCase().replace(/[^a-z]/g, '');
    if (d !== domain.toLowerCase()) return false; // domain had digits/punct — not UPI
    if (UPI_KNOWN_DOMAINS.has(d)) return true;
    if (/^ok[a-z]{2,}$/.test(d)) return true;
    return /^[a-z]{2,6}$/.test(d); // short letter-only domain, no dot → likely UPI handle
  }

  // Bank account: a 6-18 digit run with a clue word (account, a/c, khata, ...)
  // nearby. We check a window around the run so "account no: X" and
  // "X (bank account)" both work.
  const BANK_CLUE_PRESENT_RE = /\b(?:bank\s+)?(?:account|acc(?:oun)?t|a\/c|khata|khaata)\b/;

  function nearBankClue(text, start, end) {
    const lo = Math.max(0, start - 40);
    const hi = Math.min(text.length, end + 40);
    return BANK_CLUE_PRESENT_RE.test(text.slice(lo, hi));
  }

  // ---------------------------------------------------------------------------
  // OTP detector
  // ---------------------------------------------------------------------------

  // Clue words that signal a one-time password. These English words are also
  // used as-is in Hinglish sentences ("mera OTP bhejo", "code batao").
  const OTP_CLUE_RE = /\b(?:otp|code|verification|pin|cvv|password|passcode)\b/gi;
  const OTP_CLUE_DISTANCE = 15; // max characters between clue word and number

  function findOtpClues(text) {
    const clues = [];
    for (const m of text.matchAll(OTP_CLUE_RE)) {
      clues.push({ start: m.index, end: m.index + m[0].length });
    }
    return clues;
  }

  // True when a clue word sits within 15 characters before or after the number.
  function hasOtpClueNear(clues, start, end) {
    for (const clue of clues) {
      if (clue.end <= start && start - clue.end <= OTP_CLUE_DISTANCE) return true;
      if (clue.start >= end && clue.start - end <= OTP_CLUE_DISTANCE) return true;
    }
    return false;
  }

  // ---------------------------------------------------------------------------
  // Main entry point
  // ---------------------------------------------------------------------------

  /**
   * Detect PII in `text`.
   * @returns Array of { type, value, raw, start, end } sorted by position,
   *          non-overlapping. `value` is normalised, `raw` is the exact
   *          substring from the input.
   */
  function detectPII(text) {
    if (typeof text !== 'string') return [];
    const found = [];

    const push = (type, value, raw, start, end) => {
      if (start < 0 || end > text.length || start >= end) return;
      found.push({ type, value, raw: text.slice(start, end), start, end, _v: value });
    };

    // ---- PAN ----
    for (const m of text.matchAll(PAN_RE)) {
      push('pan', m[0].toUpperCase(), m[0], m.index, m.index + m[0].length);
    }

    // ---- IFSC ----
    for (const m of text.matchAll(IFSC_RE)) {
      push('ifsc', m[0].toUpperCase(), m[0], m.index, m.index + m[0].length);
    }

    // ---- UPI ----
    for (const m of text.matchAll(UPI_RE)) {
      const at = m[0].indexOf('@');
      if (at < 1) continue;
      const domain = m[0].slice(at + 1);
      if (domain.includes('.')) continue; // email
      // an email is "x@y.com" — the '.' right after the domain means skip
      if (text[m.index + m[0].length] === '.') continue;
      if (!isUpiDomain(domain)) continue;
      push('upi', m[0].toLowerCase(), m[0], m.index, m.index + m[0].length);
    }

    // ---- digit runs (phone / aadhaar, spaced or contiguous) ----
    for (const m of text.matchAll(DIGIT_RUN_RE)) {
      const start = m.index;
      const end = start + m[0].length;
      // Must not be glued to letters/digits on either side (e.g. ORD9876543210)
      const before = start > 0 ? text[start - 1] : '';
      const after = end < text.length ? text[end] : '';
      if (/[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(after)) continue;
      const digits = digitsOnly(m[0]);
      if (digits.length >= 6 && digits.length <= 18 && nearBankClue(text, start, end)) {
        push('bank', digits, m[0], start, end);
        continue;
      }
      const hit = classifyDigits(m[0]);
      if (hit) push(hit.type, hit.value, m[0], start, end);
    }

    // ---- OTP: 4-8 digit number with a clue word within 15 characters ----
    const otpClues = findOtpClues(text);
    if (otpClues.length) {
      for (const m of text.matchAll(/\d+/g)) {
        const raw = m[0];
        if (raw.length < 4 || raw.length > 8) continue;
        const start = m.index;
        const end = start + raw.length;
        // Must not be glued to letters/digits on either side.
        const before = start > 0 ? text[start - 1] : '';
        const after = end < text.length ? text[end] : '';
        if (/[A-Za-z0-9]/.test(before) || /[A-Za-z0-9]/.test(after)) continue;
        if (!hasOtpClueNear(otpClues, start, end)) continue;
        push('otp', raw, raw, start, end);
      }
    }

    // ---- numbers written as words (Hinglish/English) ----
    for (const m of text.matchAll(WORD_RUN_RE)) {
      const words = m[0].split(/[\s,]+/);
      const digits = words.map((w) => WORD_DIGITS[w.toLowerCase()]).join('');
      const hit = classifyDigits(digits);
      if (hit) push(hit.type, hit.value, m[0], m.index, m.index + m[0].length);
    }

    // ---- resolve overlaps, prefer bank (most specific context) ----
    found.sort((a, b) => a.start - b.start || b.end - a.end);
    const kept = [];
    for (const item of found) {
      if (kept.length && item.start < kept[kept.length - 1].end) continue;
      kept.push(item);
    }
    for (const item of kept) delete item._v;
    return kept;
  }

  return {
    detectPII,
    verhoeffValid,
    verhoeffCheckDigit,
    digitsOnly,
    PII_TYPES,
  };
});
