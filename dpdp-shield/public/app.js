// app.js — DPDP Shield frontend logic.
// All PII detection here is a client-side preview; the backend stays the source of truth.

(function () {
  'use strict';

  const TYPE_LABELS = {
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

  function detect(text) {
    if (typeof window.detectPII !== 'function') return [];
    return window.detectPII(text);
  }

  function typeLabel(type) {
    return TYPE_LABELS[type] || type;
  }

  // Build masked HTML + token list that matches backend numbering ([TYPE_1], [TYPE_2]).
  function buildMasked(text) {
    const hits = detect(text);
    const counts = {};
    let html = '';
    let plain = '';
    let last = 0;

    hits.forEach((hit) => {
      const before = text.slice(last, hit.start);
      const typeUpper = hit.type.toUpperCase();
      counts[typeUpper] = (counts[typeUpper] || 0) + 1;
      const label = `[${typeUpper}_${counts[typeUpper]}]`;

      html += escapeHTML(before);
      html += `<span class="redact-bar vermillion" title="Detected ${escapeHTML(typeLabel(hit.type))}: ${escapeHTML(hit.raw)}">${label}</span>`;
      plain += before + label;
      last = hit.end;
    });

    const tail = text.slice(last);
    html += escapeHTML(tail);
    plain += tail;

    return { hits, html, plain };
  }

  function renderPreview(text, previewEl) {
    if (!text) {
      previewEl.textContent = 'Waiting for input...';
      previewEl.classList.add('is-empty');
      return { hits: [], plain: '' };
    }
    const { hits, html, plain } = buildMasked(text);
    previewEl.innerHTML = html;
    previewEl.classList.toggle('is-empty', hits.length === 0);
    return { hits, plain };
  }

  function renderChips(hits, container) {
    if (!container) return;
    if (!hits.length) {
      container.innerHTML = '<span class="chip chip-none">No PII detected</span>';
      return;
    }
    const counts = {};
    hits.forEach((h) => {
      counts[h.type] = (counts[h.type] || 0) + 1;
    });
    container.innerHTML = Object.keys(counts)
      .map((type) => `<span class="chip">${escapeHTML(typeLabel(type))} &times; ${counts[type]}</span>`)
      .join('');
  }

  // Throttle input handlers with requestAnimationFrame so typing stays smooth.
  function onInput(el, handler) {
    let frame = null;
    el.addEventListener('input', () => {
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        handler(el.value);
      });
    });
  }

  // ---------------------------------------------------------------------------
  // Toast
  // ---------------------------------------------------------------------------
  function toast(message, kind) {
    const region = $('toastRegion');
    if (!region) return;
    const el = document.createElement('div');
    el.className = 'toast' + (kind === 'ok' ? ' toast-ok' : '');
    el.textContent = message;
    region.appendChild(el);
    setTimeout(() => {
      el.remove();
    }, 4200);
  }

  async function api(path, options) {
    const res = await fetch(path, options);
    let data = null;
    try {
      data = await res.json();
    } catch (err) {
      data = null;
    }
    return { res, data };
  }

  // ---------------------------------------------------------------------------
  // Header clock + active nav state
  // ---------------------------------------------------------------------------
  function initHeader() {
    const clockEl = $('systemClock');
    if (clockEl) {
      clockEl.textContent = 'SYSTEM DATE: ' + new Date().toISOString().split('T')[0] + ' // STATUS: ACTIVE';
    }

    const links = Array.from(document.querySelectorAll('.nav-links a[href^="#"]'));
    if (!('IntersectionObserver' in window) || !links.length) return;

    const sections = links
      .map((a) => document.querySelector(a.getAttribute('href')))
      .filter(Boolean);

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          links.forEach((a) => {
            a.classList.toggle('active', a.getAttribute('href') === '#' + entry.target.id);
          });
        });
      },
      { rootMargin: '-40% 0px -55% 0px' }
    );
    sections.forEach((s) => observer.observe(s));
  }

  // ---------------------------------------------------------------------------
  // Hero live demo
  // ---------------------------------------------------------------------------
  function initHeroDemo() {
    const input = $('heroInput');
    const preview = $('heroPreview');
    const countEl = $('heroCount');
    if (!input || !preview) return;

    const update = (text) => {
      const { hits } = renderPreview(text, preview);
      if (countEl) {
        countEl.textContent = hits.length === 0
          ? '0 items detected'
          : `${hits.length} ${hits.length === 1 ? 'item' : 'items'} detected`;
      }
    };

    onInput(input, update);
    update(input.value);
  }

  // ---------------------------------------------------------------------------
  // Proxy console
  // ---------------------------------------------------------------------------
  function initConsole() {
    const form = $('chatForm');
    if (!form) return;

    const userIdEl = $('chatUserId');
    const purposeEl = $('chatPurpose');
    const messageEl = $('chatMessage');
    const consentEl = $('chatConsent');
    const previewEl = $('chatPreview');
    const chipsEl = $('chatChips');
    const submitEl = $('chatSubmit');
    const resultEl = $('chatResult');
    const statusEl = $('responseStatus');

    const updatePreview = (text) => {
      if (!text) {
        previewEl.textContent = 'Waiting for input...';
        previewEl.classList.add('is-empty');
        renderChips([], chipsEl);
        return;
      }
      const { hits } = renderPreview(text, previewEl);
      renderChips(hits, chipsEl);
    };

    onInput(messageEl, updatePreview);
    updatePreview(messageEl.value);

    const sample = () =>
      'Aadhaar 2345 6789 0123 hai, phone 9876543210, PAN ABCDE1234F, ' +
      'IFSC SBIN0001234, UPI ramesh@okaxis, account no 4455667788.';

    $('chatSample').addEventListener('click', () => {
      messageEl.value = sample();
      updatePreview(messageEl.value);
      messageEl.focus();
    });

    $('chatReset').addEventListener('click', () => {
      form.reset();
      userIdEl.value = 'demo_user';
      consentEl.checked = true;
      updatePreview(messageEl.value);
      statusEl.textContent = 'Idle';
      resultEl.innerHTML =
        '<div class="result-empty"><strong>No response yet</strong>Send a request to see the consent gate, the masked prompt and the restored LLM reply.</div>';
      messageEl.focus();
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();

      const userId = userIdEl.value.trim();
      const purpose = purposeEl.value;
      const message = messageEl.value;
      const consent = consentEl.checked;

      if (!userId) {
        toast('User ID is required.', 'error');
        userIdEl.focus();
        return;
      }
      if (!message.trim()) {
        toast('Prompt text is required.', 'error');
        messageEl.focus();
        return;
      }

      submitEl.disabled = true;
      submitEl.textContent = 'Sending...';
      statusEl.textContent = 'Sending...';

      try {
        const { res, data } = await api('/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId, consent, purpose, message }),
        });

        const body = data || {};

        if (res.status === 403) {
          statusEl.textContent = '403 Forbidden';
          resultEl.innerHTML = renderBlocked(body);
          toast('Call blocked: consent is required.', 'error');
          return;
        }
        if (!res.ok) {
          statusEl.textContent = res.status + ' Error';
          resultEl.innerHTML =
            '<div class="result-block"><div class="result-label"><span>Error</span>' +
            `<span class="badge badge-block">${res.status}</span></div>` +
            `<div class="result-box result-blocked">${escapeHTML(body.error || 'Request failed.')}</div></div>`;
          toast(body.error || 'Request failed.', 'error');
          return;
        }

        statusEl.textContent = '200 OK';
        resultEl.innerHTML = renderAllowed(body);
        const ledgerFilter = $('ledgerUserId');
        if (ledgerFilter && !ledgerFilter.value.trim()) {
          // Keep the filter empty so "Load ledger" shows all users, but hint the user ID.
          ledgerFilter.placeholder = `Try ${userId}`;
        }
        toast('Request processed. PII was masked before the LLM call.', 'ok');
      } catch (err) {
        statusEl.textContent = 'Network error';
        resultEl.innerHTML =
          '<div class="result-block"><div class="result-label"><span>Error</span>' +
          '<span class="badge badge-block">Offline</span></div>' +
          '<div class="result-box result-blocked">Could not reach the server. Check that it is running.</div></div>';
        toast('Could not reach the server.', 'error');
      } finally {
        submitEl.disabled = false;
        submitEl.textContent = 'Send through proxy';
      }
    });
  }

  function typesMarkup(piiTypes) {
    if (!piiTypes || !piiTypes.length) {
      return '<span class="muted">None detected</span>';
    }
    return (
      '<div class="type-list">' +
      piiTypes.map((t) => `<span class="type-tag">${escapeHTML(typeLabel(t))}</span>`).join('') +
      '</div>'
    );
  }

  function renderAllowed(body) {
    return (
      '<div class="result-block">' +
      '<div class="result-label"><span>Outcome</span><span class="badge badge-ok">Allowed &amp; masked</span></div>' +
      '<div class="result-label" style="margin-top:10px;"><span>PII types</span></div>' +
      typesMarkup(body.piiTypes) +
      '</div>' +
      '<div class="result-block">' +
      '<div class="result-label"><span>Masked prompt sent to LLM</span></div>' +
      `<div class="result-box">${escapeHTML(body.maskedPrompt || '')}</div>` +
      '</div>' +
      '<div class="result-block">' +
      '<div class="result-label"><span>LLM reply (PII restored)</span></div>' +
      `<div class="result-box result-reply">${escapeHTML(body.reply || '')}</div>` +
      '</div>'
    );
  }

  function renderBlocked(body) {
    return (
      '<div class="result-block">' +
      '<div class="result-label"><span>Outcome</span><span class="badge badge-block">Blocked</span></div>' +
      `<div class="result-box result-blocked">${escapeHTML(body.error || 'Consent is required before processing personal data')}</div>` +
      '</div>' +
      '<div class="result-block">' +
      '<div class="result-label"><span>PII types found in the blocked prompt</span></div>' +
      typesMarkup(body.piiTypes) +
      '</div>' +
      '<div class="result-block"><div class="result-label"><span>What happened</span></div>' +
      '<div class="result-box">Nothing was sent to the LLM. The blocked attempt was written to the consent ledger with PII category names only.</div></div>'
    );
  }

  // ---------------------------------------------------------------------------
  // Consent ledger
  // ---------------------------------------------------------------------------
  function formatTime(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function initLedger() {
    const loadBtn = $('ledgerLoad');
    const clearBtn = $('ledgerClear');
    const filterEl = $('ledgerUserId');
    const bodyEl = $('ledgerBody');
    const metaEl = $('ledgerMeta');

    if (!loadBtn || !bodyEl) return;

    const setMetrics = (logs) => {
      const total = logs.length;
      const allowed = logs.filter((l) => !l.blocked).length;
      const blocked = logs.filter((l) => l.blocked).length;
      $('metricTotal').textContent = total;
      $('metricAllowed').textContent = allowed;
      $('metricBlocked').textContent = blocked;
      $('metricRate').textContent = total === 0 ? '—' : Math.round((allowed / total) * 100) + '%';
    };

    const renderRows = (logs) => {
      if (!logs.length) {
        bodyEl.innerHTML =
          '<tr><td colspan="6" class="table-empty"><strong>No consent logs found</strong>Send a request from the proxy console, or change the user filter.</td></tr>';
        return;
      }
      bodyEl.innerHTML = logs
        .map((log) => {
          const outcome = log.blocked
            ? '<span class="badge badge-block">Blocked</span>'
            : '<span class="badge badge-ok">Allowed</span>';
          const consent = log.consent
            ? '<span class="badge badge-ok">Granted</span>'
            : '<span class="badge badge-neutral">Not given</span>';
          return (
            '<tr>' +
            `<td class="muted">${escapeHTML(formatTime(log.createdAt))}</td>` +
            `<td class="mono-id">${escapeHTML(log.userId)}</td>` +
            `<td>${consent}</td>` +
            `<td>${escapeHTML(log.purpose || 'unspecified')}</td>` +
            `<td>${typesMarkup(log.piiTypes)}</td>` +
            `<td>${outcome}</td>` +
            '</tr>'
          );
        })
        .join('');
    };

    const loadLogs = async () => {
      const userId = filterEl.value.trim();
      const query = userId ? '?userId=' + encodeURIComponent(userId) : '';
      loadBtn.disabled = true;
      loadBtn.textContent = 'Loading...';
      try {
        const { res, data } = await api('/api/logs' + query);
        if (!res.ok) throw new Error('Request failed');
        const logs = (data && data.logs) || [];
        setMetrics(logs);
        renderRows(logs);
        metaEl.textContent = userId
          ? `User: ${userId} — latest 100 entries`
          : 'Latest 100 entries — all users';
      } catch (err) {
        bodyEl.innerHTML =
          '<tr><td colspan="6" class="table-empty"><strong>Could not load logs</strong>Check that the server is running and try again.</td></tr>';
        toast('Could not load consent logs.', 'error');
      } finally {
        loadBtn.disabled = false;
        loadBtn.textContent = 'Load ledger';
      }
    };

    loadBtn.addEventListener('click', loadLogs);
    filterEl.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        loadLogs();
      }
    });
    clearBtn.addEventListener('click', () => {
      filterEl.value = '';
      filterEl.focus();
      loadLogs();
    });
  }

  // ---------------------------------------------------------------------------
  // Erase
  // ---------------------------------------------------------------------------
  function initErase() {
    const form = $('eraseForm');
    if (!form) return;

    const inputEl = $('eraseUserId');
    const submitEl = $('eraseSubmit');
    const cancelEl = $('eraseCancel');
    const hintEl = $('eraseHint');
    const resultEl = $('eraseResult');
    const statusEl = $('eraseStatus');

    let confirming = false;
    let pendingId = '';

    const resetConfirm = () => {
      confirming = false;
      pendingId = '';
      submitEl.textContent = 'Erase user data';
      cancelEl.hidden = true;
      hintEl.hidden = true;
    };

    inputEl.addEventListener('input', resetConfirm);
    cancelEl.addEventListener('click', () => {
      resetConfirm();
      inputEl.focus();
    });

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const userId = inputEl.value.trim();
      if (!userId) {
        toast('Enter a user ID to erase.', 'error');
        inputEl.focus();
        return;
      }

      if (!confirming || pendingId !== userId) {
        confirming = true;
        pendingId = userId;
        submitEl.textContent = 'Confirm erase';
        cancelEl.hidden = false;
        hintEl.hidden = false;
        hintEl.textContent = `Press the button again to confirm erasing all data for "${userId}".`;
        return;
      }

      submitEl.disabled = true;
      submitEl.textContent = 'Erasing...';
      statusEl.textContent = 'Erasing...';

      try {
        const { res, data } = await api('/api/users/' + encodeURIComponent(userId), {
          method: 'DELETE',
        });
        if (!res.ok) {
          throw new Error((data && data.error) || 'Erase failed');
        }
        statusEl.textContent = '200 OK';
        resultEl.innerHTML =
          '<div class="erase-result">' +
          `<div><div class="result-label"><span>Logs deleted</span></div><div class="result-box">${Number(data.deletedLogs) || 0}</div></div>` +
          `<div><div class="result-label"><span>Token mappings cleared</span></div><div class="result-box">${Number(data.clearedMappings) || 0}</div></div>` +
          '</div>' +
          `<p class="field-hint" style="margin-top:12px;">User <strong>${escapeHTML(data.userId || userId)}</strong> has no consent logs left in the database.</p>`;
        toast('Erased data for ' + (data.userId || userId) + '.', 'ok');
        resetthenRefresh();
      } catch (err) {
        statusEl.textContent = 'Error';
        resultEl.innerHTML =
          '<div class="result-empty"><strong>Erase failed</strong>' +
          escapeHTML(err.message || 'Could not erase user data.') +
          '</div>';
        toast('Erase failed.', 'error');
        resetConfirm();
      } finally {
        submitEl.disabled = false;
      }

      function resetthenRefresh() {
        resetConfirm();
        const ledgerFilter = $('ledgerUserId');
        const loadBtn = $('ledgerLoad');
        if (ledgerFilter && loadBtn) {
          if (ledgerFilter.value.trim() === userId || ledgerFilter.value.trim() === '') {
            ledgerFilter.value = userId;
          }
          loadBtn.click();
        }
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------------
  function boot() {
    initHeader();
    initHeroDemo();
    initConsole();
    initLedger();
    initErase();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }
})();
