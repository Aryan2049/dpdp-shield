// scan-page.js — in-browser PII file scanner for DPDP Shield.
// It runs the shared detector (src/detect.js, served at /detect.js) in this
// tab. Files are read with FileReader; nothing is sent to the server.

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

  const MAX_BYTES = 2 * 1024 * 1024;
  const MAX_ROWS = 500;
  const MAX_PREVIEW_CHARS = 20000;

  const SAMPLE = [
    '2026-12-26 09:14:02 INFO kyc user=rahul phone 9876543210 pan ABCDE1234F',
    '2026-12-26 09:14:05 INFO aadhaar 2345 6789 0124 verified',
    '2026-12-26 09:14:11 INFO payout upi priya@okaxis ifsc SBIN0001234',
    '2026-12-26 09:14:18 INFO login OTP 482913 sent to user',
    '2026-12-26 09:14:22 INFO order 482913 shipped, email help@example.com',
    'user,rahul,bank account,123456789012',
  ].join('\n');

  const $ = (id) => document.getElementById(id);

  // The text and name of the current source (file or pasted text).
  let currentSource = '';
  let currentSize = null;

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

  function formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
  }

  function textBytes(text) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
    return text.length;
  }

  function showError(message) {
    const el = $('scanError');
    el.textContent = message;
    el.hidden = false;
  }

  function clearError() {
    $('scanError').hidden = true;
    $('scanError').textContent = '';
  }

  // Show the empty state without touching the textarea or the selected file.
  function showIdle() {
    $('mValues').textContent = '0';
    $('mTypes').textContent = '0';
    $('mLines').textContent = '0';
    $('mSize').textContent = '0 B';
    $('scanSub').textContent = 'Waiting for a file or pasted text. Nothing has been scanned yet.';
    $('scanMeta').textContent = 'No text scanned';
    $('scanChips').innerHTML = '<span class="chip chip-none">No PII detected</span>';
    $('scanBody').innerHTML =
      '<tr><td colspan="5" class="table-empty">Choose a file or paste text to scan.</td></tr>';
    $('scanMasked').textContent = 'Masked text will appear here...';
    $('scanMasked').classList.add('is-empty');
    $('scanLimit').hidden = true;
  }

  function resetAll() {
    currentSource = '';
    currentSize = null;
    $('scanInput').value = '';
    $('scanFile').value = '';
    $('scanFileInfo').hidden = true;
    $('scanFileInfo').innerHTML = '';
    clearError();
    showIdle();
  }

  function runScan(text) {
    clearError();
    if (!text || !text.trim()) {
      showIdle();
      return;
    }
    if (typeof window.detectPII !== 'function') {
      showError('The detector did not load. Check the connection and reload the page.');
      return;
    }

    const hits = window.detectPII(text) || [];
    const lines = text.split('\n').length;
    const bytes = currentSize != null ? currentSize : textBytes(text);

    // Number each hit by type ([PHONE_1], [PAN_1], ...) in text order.
    const counts = {};
    const rows = [];
    let lineNo = 1;
    let pos = 0;

    const tokened = hits.map((hit) => {
      for (let p = pos; p < hit.start; p++) {
        if (text.charCodeAt(p) === 10) lineNo++;
      }
      pos = hit.start;

      const typeUpper = hit.type.toUpperCase();
      counts[typeUpper] = (counts[typeUpper] || 0) + 1;
      const token = '[' + typeUpper + '_' + counts[typeUpper] + ']';
      rows.push({ line: lineNo, type: hit.type, value: hit.raw, token });
      return { start: hit.start, end: hit.end, type: hit.type, token };
    });

    const typeNames = Object.keys(counts);

    $('mValues').textContent = String(rows.length);
    $('mTypes').textContent = String(typeNames.length);
    $('mLines').textContent = String(lines);
    $('mSize').textContent = formatSize(bytes);
    $('scanSub').textContent =
      currentSource + ' — ' + formatSize(bytes) + ' — ' + lines + (lines === 1 ? ' line' : ' lines') +
      '. Scanned in this tab. Nothing was uploaded.';
    $('scanMeta').textContent = rows.length
      ? rows.length + (rows.length === 1 ? ' value' : ' values') + ' found'
      : 'No PII found';

    // Type chips.
    $('scanChips').innerHTML = typeNames.length
      ? typeNames
          .map((t) => '<span class="chip">' + escapeHTML(label(t.toLowerCase())) + ' &times; ' + counts[t] + '</span>')
          .join('')
      : '<span class="chip chip-none">No PII detected</span>';

    // Hit table, capped so a huge file does not freeze the page.
    const shown = rows.slice(0, MAX_ROWS);
    $('scanBody').innerHTML = rows.length
      ? shown
          .map((r, i) => {
            return (
              '<tr>' +
              '<td class="muted">' + (i + 1) + '</td>' +
              '<td class="muted">' + r.line + '</td>' +
              '<td><span class="eval-chip">' + escapeHTML(label(r.type)) + '</span></td>' +
              '<td class="scan-val">' + escapeHTML(r.value) + '</td>' +
              '<td><code>' + escapeHTML(r.token) + '</code></td>' +
              '</tr>'
            );
          })
          .join('')
      : '<tr><td colspan="5" class="table-empty"><strong>No PII found</strong>' +
        'No Aadhaar, PAN, phone, UPI, IFSC, bank account or OTP value matched this text.</td></tr>';

    // Masked preview, capped to the first MAX_PREVIEW_CHARS characters.
    const cut = Math.min(text.length, MAX_PREVIEW_CHARS);
    let html = '';
    let last = 0;
    tokened.forEach((h) => {
      if (h.end > cut) return;
      html += escapeHTML(text.slice(last, h.start));
      html +=
        '<span class="redact-bar vermillion" title="Detected ' + escapeHTML(label(h.type)) + '">' +
        escapeHTML(h.token) + '</span>';
      last = h.end;
    });
    html += escapeHTML(text.slice(last, cut));

    const truncated = text.length > cut;
    $('scanMasked').innerHTML = html + (truncated ? '\n\n... (preview stops at 20,000 characters. All hits are counted above.)' : '');
    $('scanMasked').classList.toggle('is-empty', rows.length === 0);

    // Limits note.
    const notes = [];
    if (rows.length > MAX_ROWS) notes.push('Table shows the first ' + MAX_ROWS + ' of ' + rows.length + ' hits.');
    if (truncated) notes.push('Masked output shows the first 20,000 characters.');
    const limitEl = $('scanLimit');
    limitEl.textContent = notes.join(' ');
    limitEl.hidden = notes.length === 0;
  }

  function handleFile(file) {
    clearError();
    if (!file) return;
    if (file.size > MAX_BYTES) {
      showError(
        '"' + file.name + '" is ' + formatSize(file.size) + '. The limit is 2 MB. Cut the file or paste one part of it.'
      );
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      currentSource = file.name;
      currentSize = file.size;
      $('scanFileInfo').hidden = false;
      $('scanFileInfo').innerHTML =
        '<span>Selected: <code>' + escapeHTML(file.name) + '</code> (' + formatSize(file.size) + ')</span>';
      runScan(String(reader.result || ''));
    };
    reader.onerror = () => showError('Could not read this file. Try a .txt, .log or .csv file.');
    reader.readAsText(file);
  }

  // Pasted text: scan as the user types.
  $('scanInput').addEventListener('input', () => {
    const text = $('scanInput').value;
    if (!text.trim()) {
      currentSource = '';
      currentSize = null;
      showIdle();
      return;
    }
    currentSource = 'Pasted text';
    currentSize = null;
    runScan(text);
  });

  $('scanFile').addEventListener('change', (e) => {
    handleFile(e.target.files && e.target.files[0]);
  });

  $('scanSample').addEventListener('click', () => {
    clearError();
    $('scanInput').value = SAMPLE;
    $('scanFile').value = '';
    $('scanFileInfo').hidden = true;
    currentSource = 'Sample log';
    currentSize = null;
    runScan(SAMPLE);
  });

  $('scanClear').addEventListener('click', resetAll);

  // Drag and drop on the drop zone.
  const drop = $('scanDrop');
  ['dragenter', 'dragover'].forEach((name) => {
    drop.addEventListener(name, (e) => {
      e.preventDefault();
      drop.classList.add('is-over');
    });
  });
  ['dragleave', 'dragend'].forEach((name) => {
    drop.addEventListener(name, () => drop.classList.remove('is-over'));
  });
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('is-over');
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file) {
      $('scanInput').value = '';
      handleFile(file);
    }
  });

  showIdle();
})();
