'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { detectPII } = require('../src/detect');
const { runEval } = require('../src/eval');

const SET_PATH = path.join(__dirname, '..', 'eval', 'set.json');
const set = JSON.parse(fs.readFileSync(SET_PATH, 'utf8'));

describe('accuracy test set', () => {
  const result = runEval(set, detectPII);

  test('the set file is the one the page loads', () => {
    expect(set.cases.length).toBe(35);
    expect(set.cases.every((c) => typeof c.id === 'string' && typeof c.text === 'string')).toBe(true);
  });

  test('summary counts match the numbers shown on /eval.html', () => {
    expect(result.summary).toEqual({
      cases: 35,
      pass: 34,
      fail: 1,
      expected: 32,
      caught: 31,
      wrongType: 0,
      missed: 1,
      extra: 0,
      wrong: 1,
      accuracy: 96.9,
    });
  });

  test('every case passes except the marked known miss', () => {
    const fails = result.cases.filter((c) => !c.pass);
    expect(fails.map((c) => c.id)).toEqual(['otp-far-clue']);
    expect(fails.every((c) => c.knownMiss)).toBe(true);
  });

  test('each failing case is a miss, not a wrong guess', () => {
    const fail = result.cases.find((c) => c.id === 'otp-far-clue');
    expect(fail.rows).toEqual([
      { expected: { type: 'otp', value: '4545' }, found: null, status: 'missed' },
    ]);
    expect(fail.extra).toEqual([]);
  });

  test('the browser scorer gives the same counts as Node', () => {
    const context = { window: {} };
    vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'eval.js'), 'utf8'), context);
    expect(typeof context.window.runEval).toBe('function');

    const browserSet = JSON.parse(fs.readFileSync(SET_PATH, 'utf8'));
    const browserResult = context.window.runEval(browserSet, detectPII);
    expect(browserResult.summary).toEqual(result.summary);
    expect(JSON.stringify(browserResult.cases)).toBe(JSON.stringify(result.cases));
  });
});
