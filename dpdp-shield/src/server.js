'use strict';

const express = require('express');
const path = require('path');
const { detectPII } = require('./detect');
const { maskPII, restorePII } = require('./mask');
const { createStore } = require('./store');

async function defaultLlmClient(maskedText) {
  const apiUrl = process.env.LLM_API_URL;
  const apiKey = process.env.LLM_API_KEY;

  if (apiUrl && apiKey) {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: process.env.LLM_MODEL || 'gpt-4o-mini',
        messages: [{ role: 'user', content: maskedText }],
      }),
    });
    if (!res.ok) {
      throw new Error(`Upstream LLM error: ${res.status}`);
    }
    const data = await res.json();
    return data.choices?.[0]?.message?.content || '';
  }

  // Local fallback mock LLM when no API key is set (safe for offline demos)
  return `Received your masked message: "${maskedText}". How can I help further?`;
}

function createApp({ store = createStore(), llmClient = defaultLlmClient } = {}) {
  const app = express();
  app.use(express.json());
  // Serve the shared detector to the browser, so the live preview and the
  // proxy run the exact same detection code.
  app.get('/detect.js', (req, res) => {
    res.sendFile(path.join(__dirname, 'detect.js'));
  });
  // Serve the shared test-set scorer and the fixed test set, so the accuracy
  // page runs the exact same cases as the Jest tests.
  app.get('/eval.js', (req, res) => {
    res.sendFile(path.join(__dirname, 'eval.js'));
  });
  app.get('/eval-set.json', (req, res) => {
    res.sendFile(path.join(__dirname, '..', 'eval', 'set.json'));
  });
  app.use(express.static(path.join(__dirname, '..', 'public')));

  app.post('/api/chat', async (req, res) => {
    const { userId, consent, purpose, message } = req.body || {};

    if (!userId || typeof message !== 'string') {
      return res.status(400).json({ error: 'userId and message are required' });
    }

    const hits = detectPII(message);
    const piiTypes = [...new Set(hits.map((h) => h.type))];

    if (consent !== true) {
      store.logConsent({
        userId,
        consent: false,
        purpose: purpose || 'unspecified',
        piiTypes,
        blocked: true,
      });
      return res.status(403).json({
        error: 'Consent is required before processing personal data',
        blocked: true,
        piiTypes,
      });
    }

    const { masked, mapping } = maskPII(message);
    store.saveMapping(userId, mapping);
    store.logConsent({
      userId,
      consent: true,
      purpose: purpose || 'unspecified',
      piiTypes,
      blocked: false,
    });

    try {
      const llmReply = await llmClient(masked);
      const reply = restorePII(llmReply, mapping);
      return res.json({
        reply,
        maskedPrompt: masked,
        piiTypes,
      });
    } catch (err) {
      return res.status(502).json({ error: err.message });
    }
  });

  app.get('/api/logs', (req, res) => {
    const { userId } = req.query;
    const logs = store.listLogs({ userId });
    res.json({ logs });
  });

  app.delete('/api/users/:userId', (req, res) => {
    const result = store.eraseUser(req.params.userId);
    res.json(result);
  });

  return app;
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  const app = createApp();
  app.listen(port, () => {
    console.log(`DPDP Shield listening on http://localhost:${port}`);
  });
}

module.exports = { createApp, defaultLlmClient };
