'use strict';

const fs = require('fs');
const path = require('path');
const { verhoeffCheckDigit, verhoeffValid } = require('../src/detect');

const OUT_DIR = path.join(__dirname, '..', 'dataset');
fs.mkdirSync(OUT_DIR, { recursive: true });

// Seeded, reproducible random numbers
function mulberry32(seed) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), seed | 1);
    t = Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r = mulberry32(20261222);

const pick = (arr) => arr[Math.floor(r() * arr.length)];
const int = (n) => Math.floor(r() * n);

const FIRST_NAMES = [
  'arjun', 'meera', 'vivek', 'sneha', 'rohan', 'kavya', 'ramesh', 'pooja',
  'suresh', 'ani', 'dev', 'ritika', 'sunita', 'alok', 'divya', 'rajesh',
  'neha', 'amit', 'komal', 'vikram',
];

const BANKS = ['sbi', 'hdfc', 'icici', 'axis', 'kotak', 'pnb', 'bob'];
const UPI_DOMAINS = ['okhdfcbank', 'okicici', 'okaxis', 'oksbi', 'ybl', 'apl', 'upi', 'paytm'];

// ---------------- value generators ----------------

function randomPhone() {
  return String(int(4) + 6) + Array.from({ length: 9 }, () => int(10)).join('');
}

function randomAadhaar() {
  let first11 = String(int(8) + 2);
  while (first11.length < 11) first11 = String(int(10)) + first11;
  return first11 + verhoeffCheckDigit(first11);
}

function randomPan() {
  let s = '';
  for (let i = 0; i < 5; i++) s += String.fromCharCode(65 + int(26));
  for (let i = 0; i < 4; i++) s += int(10);
  s += String.fromCharCode(65 + int(26));
  return s;
}

function randomIfsc() {
  const bank = pick(BANKS).toUpperCase().padEnd(4, 'X').slice(0, 4);
  const rest = Array.from({ length: 6 }, () => int(10)).join('');
  return `${bank}0${rest}`;
}

function randomUpi() {
  const local = pick(FIRST_NAMES) + (r() < 0.3 ? `.${int(99)}` : '');
  return `${local}@${pick(UPI_DOMAINS)}`;
}

function randomBank() {
  const len = [9, 11, 12, 14, 16, 18][int(6)];
  return Array.from({ length: len }, () => int(10)).join('');
}

// ---------------- formatters ----------------

function formatPhone(phone) {
  const roll = r();
  if (roll < 0.12) return `+91 ${phone}`;
  if (roll < 0.24) return `0${phone}`;
  if (roll < 0.36) return `${phone.slice(0, 5)} ${phone.slice(5)}`;
  if (roll < 0.48) return `${phone.slice(0, 4)}-${phone.slice(4)}`;
  if (roll < 0.56) return phoneAsWords(phone); // numbers written out as words
  return `${phone.slice(0, 3)} ${phone.slice(3, 6)} ${phone.slice(6)}`;
}

function formatAadhaar(aadhaar) {
  return r() < 0.5
    ? `${aadhaar.slice(0, 4)} ${aadhaar.slice(4, 8)} ${aadhaar.slice(8)}`
    : aadhaar;
}

function phoneAsWords(phone) {
  const d = 'zero one two three four five six seven eight nine'.split(' ');
  return phone.split('').map((c) => d[Number(c)]).join(' ');
}

// ---------------- templates ----------------

const HINGLISH_FRAMES = [
  'hello {name}, mera {field} ye hai: {value}',
  'namaste, please save this: {value} ({field})',
  'my {field} is {value}, pls proceed further',
  'mere {field} ki detail: {value}, dhyan se rakhna',
  'hi, ye lo mera {field}: {value}',
  '{name} ka {field} hai {value}',
  'please process with {field} = {value}',
  'mere paas {field} nahi tha, ab mil gaya: {value}',
  'sab thik hai, {field} ye hai: {value}',
];

const NO_PII_FRAMES = [
  'ye message chhod dijiye, koi detail nahi hai yahan',
  'hello {name}, kuch kaam nahi hai aaj',
  'bas aise hi message kar raha tha, {name}',
];

const FIELDS = {
  phone: 'phone number / mobile',
  aadhaar: 'aadhaar number',
  pan: 'pan card number',
  ifsc: 'ifsc code',
  upi: 'upi id',
  bank: 'bank account number',
};

const DISTRACTOR_TEMPLATES = [
  'order id ORD{ord} booked',
  'ref number {rand10} for tracking',
  'mail me at {name}@gmail.com',
  'aadhaar-like {badAadhaar} (fake test number)',
  'amount ₹{amt} transferred on {date}',
  'order ORD{ord} and phone {phone9} but that is an order id',
];

// ---------------- build records ----------------

const RECORDS = 300;
const DEV_COUNT = 200;
const records = [];

for (let i = 0; i < RECORDS; i++) {
  const name = pick(FIRST_NAMES);
  const textParts = [];
  const labels = [];

  const hasPii = r() < 0.85;
  const chosen = hasPii
    ? ['phone', 'aadhaar', 'pan', 'ifsc', 'upi', 'bank']
        .sort(() => r() - 0.5)
        .slice(0, 1 + int(2))
    : [];

  for (const type of chosen) {
    let value, formatted;
    switch (type) {
      case 'phone': {
        value = randomPhone();
        formatted = formatPhone(value);
        break;
      }
      case 'aadhaar': {
        value = randomAadhaar();
        formatted = formatAadhaar(value);
        break;
      }
      case 'pan': {
        value = randomPan();
        formatted = r() < 0.2 ? value.toLowerCase() : value;
        break;
      }
      case 'ifsc': {
        value = randomIfsc();
        formatted = value;
        break;
      }
      case 'upi': {
        value = randomUpi();
        formatted = value;
        break;
      }
      case 'bank': {
        value = randomBank();
        formatted = r() < 0.4 ? `${value.slice(0, 4)} ${value.slice(4, 8)} ${value.slice(8)}` : value;
        break;
      }
    }
    const field = FIELDS[type];
    let frame = pick(HINGLISH_FRAMES);
    frame = frame.replace('{name}', name).replace('{field}', field).replace('{value}', formatted);
    textParts.push(frame);
    labels.push({ type, value });
  }

  // 0-2 distractors (never labeled)
  for (let d = 0; d < int(2); d++) {
    const t = pick(DISTRACTOR_TEMPLATES)
      .replace('{name}', pick(FIRST_NAMES))
      .replace('{ord}', Array.from({ length: 10 }, () => int(10)).join(''))
      // start with 1-5 so plain digit runs are never mistaken for mobile numbers
      .replace('{rand10}', `${int(5) + 1}${Array.from({ length: 9 }, () => int(10)).join('')}`)
      .replace('{amt}', int(99999))
      .replace('{date}', `${int(28) + 1}-0${int(8) + 1}-2024`)
      .replace('{phone9}', `${int(5) + 1}${Array.from({ length: 9 }, () => int(10)).join('')}`);
    // a fake 12-digit string that must FAIL the Aadhaar checksum
    let bad = '';
    do {
      bad = Array.from({ length: 12 }, () => int(10)).join('');
    } while (verhoeffValid(bad));
    textParts.push(t.replace('{badAadhaar}', bad));
  }

  textParts.sort(() => r() - 0.5);
  let text = textParts.join(' ');
  if (chosen.length === 0 && textParts.length === 0) {
    text = pick(NO_PII_FRAMES).replace('{name}', name);
  }

  records.push({ id: `msg_${String(i + 1).padStart(3, '0')}`, text, labels });
}

// seeded shuffle, then split
for (let i = records.length - 1; i > 0; i--) {
  const j = int(i + 1);
  [records[i], records[j]] = [records[j], records[i]];
}

const dev = records.slice(0, DEV_COUNT);
const hidden = records.slice(DEV_COUNT);

fs.writeFileSync(path.join(OUT_DIR, 'dev.jsonl'), dev.map((r) => JSON.stringify(r)).join('\n') + '\n');
fs.writeFileSync(path.join(OUT_DIR, 'hidden.jsonl'), hidden.map((r) => JSON.stringify(r)).join('\n') + '\n');

console.log(`generated ${records.length} records → dev: ${dev.length}, hidden: ${hidden.length}`);
const typeCounts = {};
for (const r of records) for (const l of r.labels) typeCounts[l.type] = (typeCounts[l.type] || 0) + 1;
console.log('labels per type:', JSON.stringify(typeCounts, null, 2));
