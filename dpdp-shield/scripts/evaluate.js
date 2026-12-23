'use strict';

const fs = require('fs');
const path = require('path');
const { detectPII } = require('../src/detect');

const file = process.argv[2] || path.join(__dirname, '..', 'dataset', 'dev.jsonl');

function loadRecords(file) {
  return fs.readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
}

const stats = {}; // type -> {tp, fp, fn}
function bucket(type) {
  if (!stats[type]) stats[type] = { tp: 0, fp: 0, fn: 0 };
  return stats[type];
}

const records = loadRecords(file);
let totalTP = 0;
let totalFP = 0;
let totalFN = 0;

for (const rec of records) {
  const predicted = new Set(detectPII(rec.text).map((h) => `${h.type}:${h.value}`));
  const expected = new Set(rec.labels.map((l) => `${l.type}:${l.value}`));
  for (const p of predicted) {
    if (expected.has(p)) {
      totalTP++;
      bucket(p.split(':')[0]).tp++;
    } else {
      totalFP++;
      bucket(p.split(':')[0]).fp++;
    }
  }
  for (const e of expected) {
    if (!predicted.has(e)) {
      totalFN++;
      bucket(e.split(':')[0]).fn++;
    }
  }
}

const TYPES = ['aadhaar', 'pan', 'phone', 'ifsc', 'upi', 'bank'];
console.log(`dataset: ${file} (${records.length} messages)`);
console.log('type       precision  recall  TP  FP  FN');
for (const t of TYPES) {
  const s = stats[t] || { tp: 0, fp: 0, fn: 0 };
  const p = s.tp + s.fp > 0 ? s.tp / (s.tp + s.fp) : NaN;
  const r = s.tp + s.fn > 0 ? s.tp / (s.tp + s.fn) : NaN;
  console.log(
    `${t.padEnd(10)} ${(isNaN(p) ? '-' : p.toFixed(2)).padStart(10)} ${(isNaN(r) ? '-' : r.toFixed(2)).padStart(8)}  ${s.tp}  ${s.fp}  ${s.fn}`
  );
}
console.log(`overall: TP=${totalTP} FP=${totalFP} FN=${totalFN}`);
console.log('');
// Also report per-message misses for manual inspection
const miss = [];
for (const rec of records) {
  const predicted = new Set(detectPII(rec.text).map((h) => `${h.type}:${h.value}`));
  const expected = new Set(rec.labels.map((l) => `${l.type}:${l.value}`));
  for (const e of expected) if (!predicted.has(e)) miss.push(`${rec.id}: missed ${e}`);
  for (const p of predicted) if (!expected.has(p)) miss.push(`${rec.id}: false positive ${p}`);
}
if (miss.length) {
  console.log('misses/false positives:');
  for (const m of miss.slice(0, 60)) console.log('  ' + m);
  if (miss.length > 60) console.log(`  ... and ${miss.length - 60} more`);
}
