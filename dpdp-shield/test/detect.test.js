'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const {
  detectPII,
  verhoeffValid,
  verhoeffCheckDigit,
} = require('../src/detect');

// Build a checksum-valid Aadhaar so tests don't hardcode a magic number
// that could silently stop matching the implementation.
function makeAadhaar(first11) {
  const cd = verhoeffCheckDigit(first11);
  if (cd < 0) throw new Error('could not build Aadhaar');
  return first11 + String(cd);
}

const VALID_AADHAAR = makeAadhaar('234567890123'.slice(0, 11)); // 12 digits

describe('checksum', () => {
  test('built Aadhaar passes Verhoeff, tampered one fails', () => {
    expect(verhoeffValid(VALID_AADHAAR)).toBe(true);
    const tampered = VALID_AADHAAR.slice(0, 11) + (VALID_AADHAAR[11] === '9' ? '0' : '9');
    expect(verhoeffValid(tampered)).toBe(false);
  });
});

describe('phone', () => {
  test('contiguous 10-digit number', () => {
    const hits = detectPII('call me at 9876543210 ok?');
    expect(hits.map((h) => h.type)).toEqual(['phone']);
    expect(hits[0].value).toBe('9876543210');
  });

  test('spaced number', () => {
    const hits = detectPII('mera number hai 98765 43210');
    expect(hits.map((h) => h.type)).toEqual(['phone']);
    expect(hits[0].value).toBe('9876543210');
  });

  test('+91 prefix', () => {
    const hits = detectPII('+91 9876543210 se contact karo');
    expect(hits.map((h) => h.type)).toEqual(['phone']);
    expect(hits[0].value).toBe('9876543210');
  });

  test('trunk-zero prefix', () => {
    const hits = detectPII('dial 09876543210 now');
    expect(hits.map((h) => h.type)).toEqual(['phone']);
    expect(hits[0].value).toBe('9876543210');
  });

  test('number written in words (Hinglish)', () => {
    const hits = detectPII('number hai nau saat paanch char do ek ek ek ek ek');
    expect(hits.map((h) => h.type)).toEqual(['phone']);
    expect(hits[0].value).toBe('9754211111');
  });

  test('order id that looks like a phone is NOT matched', () => {
    const hits = detectPII('order ORD9876543210 shipped');
    expect(hits).toEqual([]);
  });

  test('number glued to letters is NOT matched', () => {
    expect(detectPII('id 9876543210XY here')).toEqual([]);
  });

  test('10 digits starting with 1 are not a mobile number', () => {
    expect(detectPII('ref 1234567890 hai')).toEqual([]);
  });
});

describe('aadhaar', () => {
  test('contiguous valid Aadhaar', () => {
    const hits = detectPII(`aapka aadhaar ${VALID_AADHAAR} hai`);
    expect(hits.map((h) => h.type)).toEqual(['aadhaar']);
    expect(hits[0].value).toBe(VALID_AADHAAR);
  });

  test('spaced 4-4-4 valid Aadhaar', () => {
    const spaced = `${VALID_AADHAAR.slice(0, 4)} ${VALID_AADHAAR.slice(4, 8)} ${VALID_AADHAAR.slice(8)}`;
    const hits = detectPII(`aadhaar number ${spaced} likha hai`);
    expect(hits.map((h) => h.type)).toEqual(['aadhaar']);
    expect(hits[0].value).toBe(VALID_AADHAAR);
  });

  test('checksum-invalid 12 digits are NOT aadhaar', () => {
    const bad = (Number(VALID_AADHAAR) + 1).toString().padStart(12, '0');
    expect(detectPII(`aadhaar ${bad}`)).toEqual([]);
  });
});

describe('pan', () => {
  test('standard PAN format', () => {
    const hits = detectPII('PAN card ABCDE1234F diya hai');
    expect(hits.map((h) => h.type)).toEqual(['pan']);
    expect(hits[0].value).toBe('ABCDE1234F');
  });
});

describe('ifsc', () => {
  test('standard IFSC format', () => {
    const hits = detectPII('IFSC code SBIN0001234 hai branch ka');
    expect(hits.map((h) => h.type)).toEqual(['ifsc']);
    expect(hits[0].value).toBe('SBIN0001234');
  });
});

describe('upi', () => {
  test('UPI id with ok-bank domain', () => {
    const hits = detectPII('bhejo ramesh.99@okhdfcbank pe');
    expect(hits.map((h) => h.type)).toEqual(['upi']);
    expect(hits[0].value).toBe('ramesh.99@okhdfcbank');
  });

  test('email with dotted domain is NOT UPI', () => {
    expect(detectPII('mail me at ramesh@gmail.com please')).toEqual([]);
  });
});

describe('bank', () => {
  test('account number after clue word (English)', () => {
    const hits = detectPII('account no 001234568912 update karo');
    expect(hits.map((h) => h.type)).toEqual(['bank']);
    expect(hits[0].value).toBe('001234568912');
  });

  test('a/c with Hinglish clue word', () => {
    const hits = detectPII('khata 4455667788 mein paisa daala');
    expect(hits.map((h) => h.type)).toEqual(['bank']);
    expect(hits[0].value).toBe('4455667788');
  });

  test('spaced bank account number', () => {
    const hits = detectPII('a/c 4455 6677 88 hai mera');
    expect(hits.map((h) => h.type)).toEqual(['bank']);
    expect(hits[0].value).toBe('4455667788');
  });
});

describe('otp', () => {
  test.each(['otp', 'code', 'verification', 'pin', 'cvv', 'password', 'passcode'])(
    'masks a 4-8 digit number near the clue word "%s"',
    (clue) => {
      const hits = detectPII(`Mera ${clue} 123456 hai, jaldi batao`);
      expect(hits.map((h) => h.type)).toEqual(['otp']);
      expect(hits[0].value).toBe('123456');
      expect(hits[0].raw).toBe('123456');
    }
  );

  test('works in Hinglish sentences with the number before the clue', () => {
    const hits = detectPII('4821 mera OTP hai, jaldi bhejo');
    expect(hits.map((h) => h.type)).toEqual(['otp']);
    expect(hits[0].value).toBe('4821');
  });

  test('accepts 4 to 8 digits and rejects 3 or 9 digits', () => {
    expect(detectPII('OTP 1234').map((h) => h.value)).toEqual(['1234']);
    expect(detectPII('OTP 12345678').map((h) => h.value)).toEqual(['12345678']);
    expect(detectPII('OTP 123')).toEqual([]);
    expect(detectPII('OTP 123456789')).toEqual([]);
  });

  test('clue word must be within about 15 characters', () => {
    expect(detectPII('OTP' + ' '.repeat(15) + '123456')).toHaveLength(1);
    expect(detectPII('OTP' + ' '.repeat(16) + '123456')).toEqual([]);
  });

  test('6-digit PIN code or order ID without a clue word is NOT masked', () => {
    expect(detectPII('mera pincode 110001 hai')).toEqual([]);
    expect(detectPII('order 123456 shipped')).toEqual([]);
    expect(detectPII('order ID 123456')).toEqual([]);
  });

  test('a 10-digit phone near a clue word stays a phone, not an OTP', () => {
    const hits = detectPII('verification code sent to 9876543210');
    expect(hits.map((h) => h.type)).toEqual(['phone']);
    expect(hits[0].value).toBe('9876543210');
  });

  test('same shared file works in the browser (window.detectPII)', () => {
    const code = fs.readFileSync(path.join(__dirname, '..', 'src', 'detect.js'), 'utf8');
    const browser = { window: {} };
    vm.runInNewContext(code, browser);
    expect(typeof browser.window.detectPII).toBe('function');
    const sample = 'Aapka OTP 123456 hai, order 654321 shipped';
    expect(JSON.stringify(browser.window.detectPII(sample))).toBe(
      JSON.stringify(detectPII(sample))
    );
  });
});

describe('multiple types at once', () => {
  test('mixed message', () => {
    const text =
      `aadhaar ${VALID_AADHAAR} aur phone 9876543210, ` +
      'PAN ABCDE1234F, ifsc SBIN0001234, upi ramesh@okaxis, account no 4455667788';
    const types = detectPII(text).map((h) => h.type).sort();
    expect(types).toEqual(['aadhaar', 'bank', 'ifsc', 'pan', 'phone', 'upi']);
  });
});
