'use strict';

// DPDP Shield — scorer for the fixed test set in eval/set.json.
//
// This is the one shared scorer. Node loads it with require(); the browser
// loads the same file from /eval.js. The page and the Jest tests therefore
// count the same values in the same way.

(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.DPDPEval = api;
    root.runEval = api.runEval;
  }
})(typeof window !== 'undefined' ? window : null, function () {
  const norm = (v) => String(v).trim().toLowerCase();

  /**
   * Compare one test case against the detector.
   * rows: one entry per expected value, with a status:
   *   "caught"     — correct type and value
   *   "wrong-type" — same value, different type
   *   "missed"     — the detector did not find it
   * extra: values the detector found but the case does not expect
   */
  function scoreCase(text, expected, detectFn) {
    const hits = (detectFn(text) || []).map((h) => ({
      type: h.type,
      value: String(h.value),
      raw: h.raw,
    }));
    const used = new Set();

    const rows = expected.map((exp) => {
      const want = { type: exp.type, value: String(exp.value) };
      let idx = hits.findIndex(
        (h, i) => !used.has(i) && h.type === want.type && norm(h.value) === norm(want.value)
      );
      if (idx >= 0) {
        used.add(idx);
        return { expected: want, found: hits[idx], status: 'caught' };
      }
      idx = hits.findIndex((h, i) => !used.has(i) && norm(h.value) === norm(want.value));
      if (idx >= 0) {
        used.add(idx);
        return { expected: want, found: hits[idx], status: 'wrong-type' };
      }
      return { expected: want, found: null, status: 'missed' };
    });

    const extra = hits.filter((h, i) => !used.has(i));

    const caught = rows.filter((r) => r.status === 'caught').length;
    const wrongType = rows.filter((r) => r.status === 'wrong-type').length;
    const missed = rows.filter((r) => r.status === 'missed').length;

    return {
      rows,
      expectedCount: expected.length,
      caught,
      wrongType,
      missed,
      extra,
      pass: wrongType === 0 && missed === 0 && extra.length === 0,
    };
  }

  /** Score a whole set. Returns per-case detail plus a summary. */
  function runEval(set, detectFn) {
    const cases = (set.cases || []).map((c) => {
      const result = scoreCase(c.text, c.expected || [], detectFn);
      return {
        id: c.id,
        text: c.text,
        knownMiss: c.knownMiss === true,
        ...result,
      };
    });

    const summary = {
      cases: cases.length,
      pass: cases.filter((c) => c.pass).length,
      fail: cases.filter((c) => !c.pass).length,
      expected: cases.reduce((n, c) => n + c.expectedCount, 0),
      caught: cases.reduce((n, c) => n + c.caught, 0),
      wrongType: cases.reduce((n, c) => n + c.wrongType, 0),
      missed: cases.reduce((n, c) => n + c.missed, 0),
      extra: cases.reduce((n, c) => n + c.extra.length, 0),
    };
    summary.wrong = summary.wrongType + summary.missed + summary.extra;
    summary.accuracy = summary.expected
      ? Math.round((summary.caught / summary.expected) * 1000) / 10
      : 0;

    return { name: set.name || '', version: set.version || 1, cases, summary };
  }

  return { runEval, scoreCase };
});
