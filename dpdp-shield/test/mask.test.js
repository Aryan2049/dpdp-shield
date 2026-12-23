'use strict';

const { maskPII, restorePII } = require('../src/mask');
const { verhoeffCheckDigit } = require('../src/detect');

function makeAadhaar(first11) {
  return first11 + String(verhoeffCheckDigit(first11));
}
const VALID_AADHAAR = makeAadhaar('23456789012');

describe('maskPII', () => {
  test('replaces PII with tokens and builds a mapping', () => {
    const { masked, mapping } = maskPII('call me at 9876543210 and PAN ABCDE1234F');
    expect(masked).toBe('call me at [PHONE_1] and PAN [PAN_1]');
    expect(mapping).toEqual({ phone_1: '9876543210', pan_1: 'ABCDE1234F' });
  });

  test('numbering is per-type and stable', () => {
    const { masked, mapping } = maskPII('9876543210 then 8765432109 then 9876543210');
    expect(masked).toBe('[PHONE_1] then [PHONE_2] then [PHONE_3]');
    expect(Object.keys(mapping)).toEqual(['phone_1', 'phone_2', 'phone_3']);
  });

  test('spaced aadhaar keeps raw form for restore', () => {
    const spaced = `${VALID_AADHAAR.slice(0, 4)} ${VALID_AADHAAR.slice(4, 8)} ${VALID_AADHAAR.slice(8)}`;
    const { masked, mapping } = maskPII(`mera aadhaar ${spaced} hai`);
    expect(masked).toBe('mera aadhaar [AADHAAR_1] hai');
    expect(mapping.aadhaar_1).toBe(spaced);
  });

  test('text without PII is unchanged', () => {
    const { masked, mapping } = maskPII('order ORD9876543210 shipped, no PII');
    expect(masked).toBe('order ORD9876543210 shipped, no PII');
    expect(mapping).toEqual({});
  });

  test('OTP keeps the clue word and surrounding words, masks only the digits', () => {
    const { masked, mapping } = maskPII('Aapka OTP 123456 hai, jaldi batao');
    expect(masked).toBe('Aapka OTP [OTP_1] hai, jaldi batao');
    expect(mapping).toEqual({ otp_1: '123456' });
  });

  test('several OTPs are numbered in order', () => {
    const { masked, mapping } = maskPII('OTP 1111 and code 2222');
    expect(masked).toBe('OTP [OTP_1] and code [OTP_2]');
    expect(mapping).toEqual({ otp_1: '1111', otp_2: '2222' });
  });

  test('Hinglish password clue masks the digits', () => {
    const { masked, mapping } = maskPII('mera password 482913 hai');
    expect(masked).toBe('mera password [OTP_1] hai');
    expect(mapping).toEqual({ otp_1: '482913' });
  });

  test('order ID with no clue word stays unchanged', () => {
    const { masked, mapping } = maskPII('order ID 123456 shipped');
    expect(masked).toBe('order ID 123456 shipped');
    expect(mapping).toEqual({});
  });
});

describe('restorePII', () => {
  test('puts original values back into a reply', () => {
    const { masked, mapping } = maskPII('phone 9876543210 hai');
    const restored = restorePII(`Sure, I noted ${masked.includes('[PHONE_1]') ? 'your [PHONE_1]' : ''}.`, mapping);
    expect(restored).toContain('9876543210');
  });

  test('unknown tokens are left alone', () => {
    const out = restorePII('hello [PHONE_9] world', {});
    expect(out).toBe('hello [PHONE_9] world');
  });

  test('round trip: mask then restore gives back the number', () => {
    const original = 'IFSC SBIN0001234 se transfer karo 98765 43210 pe';
    const { masked, mapping } = maskPII(original);
    const restored = restorePII(masked, mapping);
    expect(restored).toBe(original);
  });

  test('OTP token is restored in a reply', () => {
    const out = restorePII('I noted the code [OTP_1].', { otp_1: '123456' });
    expect(out).toBe('I noted the code 123456.');
  });
});
