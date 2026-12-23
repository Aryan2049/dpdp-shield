// eval-page.js — runs the fixed test set in eval/set.json with the shared
// scorer (src/eval.js) and renders the counts. No server logic lives here.

(function () {
  'use strict';

  const LABELS = {
    aadhaar: 'Aadhaar',
    pan: 'PAN',
    phone: 'Mobile',
    ifsc: 'IFSC',
    upi: 'UPI',
    bank: 'Bank account',
    otp: 'OTP',
  };

  const $ = (id) => document.getElementById(id);

  function escapeHTML(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function label(type) {
    return LABELS[type] || type;
  }

  function chip(type, value, bad) {
    return (
      `<span class="eval-chip${bad ? ' eval-chip-bad' : ''}">` +
      `${escapeHTML(label(type))}: ${escapeHTML(value)}</span>`
    );
  }

  function render(result) {
    const s = result.summary;

    $('mExpected').textContent = s.expected;
    $('mCaught').textContent = s.caught;
    $('mWrong').textContent = s.wrong;
    $('mAccuracy').textContent = s.accuracy + '%';

    $('evalSub').textContent =
      `${s.cases} sentences: ${s.pass} pass, ${s.fail} fail. ` +
      `Missed values: ${s.missed}. Wrong type: ${s.wrongType}. ` +
      `Masked by mistake: ${s.extra}.`;

    $('evalMeta').textContent = `${result.name} — version ${result.version}`;

    const body = $('evalBody');
    if (!result.cases.length) {
      body.innerHTML =
        '<tr><td colspan="5" class="table-empty"><strong>No cases</strong>The test set file is empty.</td></tr>';
      return;
    }

    body.innerHTML = result.cases
      .map((c, i) => {
        const expected = c.rows.length
          ? c.rows.map((r) => chip(r.expected.type, r.expected.value, false)).join(' ')
          : '<span class="muted">None</span>';

        const foundList = c.rows.filter((r) => r.found).map((r) => r.found).concat(c.extra);
        const detected = foundList.length
          ? foundList
              .map((h) => {
                const ok = c.rows.some(
                  (r) => r.found && r.status === 'caught' && r.expected.type === h.type && r.expected.value === h.value
                );
                return chip(h.type, h.value, !ok);
              })
              .join(' ')
          : '<span class="muted">None</span>';

        let resultCell;
        if (c.pass) {
          resultCell = '<span class="badge badge-ok">Pass</span>';
        } else {
          const parts = [];
          c.rows.forEach((r) => {
            if (r.status === 'missed') parts.push(`missed ${label(r.expected.type)} ${r.expected.value}`);
            if (r.status === 'wrong-type') {
              parts.push(`masked as ${label(r.found.type)} instead of ${label(r.expected.type)}`);
            }
          });
          c.extra.forEach((h) => parts.push(`masked ${label(h.type)} ${h.value} by mistake`));
          resultCell =
            '<span class="badge badge-block">Fail</span>' +
            `<span class="eval-detail">${escapeHTML(parts.join('; '))}</span>` +
            (c.knownMiss ? '<span class="eval-detail">Known limit: the clue word is more than 15 characters away.</span>' : '');
        }

        return (
          '<tr>' +
          `<td class="muted">${i + 1}</td>` +
          `<td class="eval-text">${escapeHTML(c.text)}</td>` +
          `<td>${expected}</td>` +
          `<td>${detected}</td>` +
          `<td>${resultCell}</td>` +
          '</tr>'
        );
      })
      .join('');
  }

  async function run() {
    if (typeof window.runEval !== 'function' || typeof window.detectPII !== 'function') {
      $('evalSub').textContent = 'Could not load the detector or the scorer.';
      return;
    }
    try {
      const res = await fetch('/eval-set.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const set = await res.json();
      render(window.runEval(set, window.detectPII));
    } catch (err) {
      $('evalSub').textContent = 'Could not load the test set. Check that the server is running.';
      $('evalMeta').textContent = 'Error';
      $('evalBody').innerHTML =
        '<tr><td colspan="5" class="table-empty"><strong>Could not load the test set</strong>Check that the server is running and reload this page.</td></tr>';
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', run);
  } else {
    run();
  }
})();
