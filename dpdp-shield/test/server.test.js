'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../src/server');
const { createStore } = require('../src/store');

function startServer(app) {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

describe('DPDP Shield proxy, consent logs & erasure', () => {
  let store;
  let server;
  let baseUrl;
  let seenByLlm;

  beforeEach(async () => {
    seenByLlm = [];
    store = createStore(':memory:');
    const app = createApp({
      store,
      llmClient: async (maskedText) => {
        seenByLlm.push(maskedText);
        return `Processed: ${maskedText}`;
      },
    });
    ({ server, baseUrl } = await startServer(app));
  });

  afterEach(async () => {
    await new Promise((resolve) => server.close(resolve));
    store.close();
  });

  test('blocks calls without consent and logs the blocked attempt without raw PII', async () => {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'user_1',
        consent: false,
        purpose: 'support',
        message: 'Mera number 9876543210 hai',
      }),
    });

    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.blocked).toBe(true);
    expect(body.piiTypes).toEqual(['phone']);
    expect(seenByLlm).toEqual([]);

    const logsRes = await fetch(`${baseUrl}/api/logs?userId=user_1`);
    const { logs } = await logsRes.json();
    expect(logs.length).toBe(1);
    expect(logs[0].consent).toBe(false);
    expect(logs[0].blocked).toBe(true);
    expect(logs[0].piiTypes).toEqual(['phone']);
    expect(JSON.stringify(logs[0])).not.toContain('9876543210');
  });

  test('masks PII before sending to LLM, restores in reply, and logs consent', async () => {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'user_2',
        consent: true,
        purpose: 'kyc_help',
        message: 'Call 9876543210 and PAN ABCDE1234F',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(seenByLlm).toEqual(['Call [PHONE_1] and PAN [PAN_1]']);
    expect(body.maskedPrompt).toBe('Call [PHONE_1] and PAN [PAN_1]');
    expect(body.reply).toBe('Processed: Call 9876543210 and PAN ABCDE1234F');
    expect(body.piiTypes).toEqual(['phone', 'pan']);

    const logsRes = await fetch(`${baseUrl}/api/logs?userId=user_2`);
    const { logs } = await logsRes.json();
    expect(logs.length).toBe(1);
    expect(logs[0].consent).toBe(true);
    expect(logs[0].purpose).toBe('kyc_help');
    expect(JSON.stringify(logs[0])).not.toContain('9876543210');
    expect(JSON.stringify(logs[0])).not.toContain('ABCDE1234F');
  });

  test('masks an OTP before the LLM call and restores it in the reply', async () => {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'user_otp',
        consent: true,
        purpose: 'login',
        message: 'Mera OTP 123456 hai, jaldi verify karo',
      }),
    });

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(seenByLlm).toEqual(['Mera OTP [OTP_1] hai, jaldi verify karo']);
    expect(body.maskedPrompt).toBe('Mera OTP [OTP_1] hai, jaldi verify karo');
    expect(body.reply).toBe('Processed: Mera OTP 123456 hai, jaldi verify karo');
    expect(body.piiTypes).toEqual(['otp']);
  });

  test('serves the same shared detector file to the browser', async () => {
    const res = await fetch(`${baseUrl}/detect.js`);
    expect(res.status).toBe(200);
    const served = await res.text();
    const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'detect.js'), 'utf8');
    expect(served).toBe(source);
  });

  test('serves the same tester set and scorer to the browser', async () => {
    const setRes = await fetch(`${baseUrl}/eval-set.json`);
    expect(setRes.status).toBe(200);
    const servedSet = await setRes.text();
    const setSource = fs.readFileSync(path.join(__dirname, '..', 'eval', 'set.json'), 'utf8');
    expect(servedSet).toBe(setSource);

    const evalRes = await fetch(`${baseUrl}/eval.js`);
    expect(evalRes.status).toBe(200);
    const servedEval = await evalRes.text();
    const evalSource = fs.readFileSync(path.join(__dirname, '..', 'src', 'eval.js'), 'utf8');
    expect(servedEval).toBe(evalSource);
  });

  test('serves the in-browser scanner page', async () => {
    const res = await fetch(`${baseUrl}/scan.html`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('/detect.js');
    expect(html).toContain('/scan-page.js');
  });

  test('erases user data from both SQLite logs and in-memory mappings', async () => {
    await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: 'user_3',
        consent: true,
        purpose: 'billing',
        message: 'UPI ramesh@okaxis',
      }),
    });

    expect(store.getMappings('user_3').length).toBe(1);

    const delRes = await fetch(`${baseUrl}/api/users/user_3`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
    const delBody = await delRes.json();
    expect(delBody.deletedLogs).toBe(1);
    expect(delBody.clearedMappings).toBe(1);

    expect(store.getMappings('user_3')).toEqual([]);
    const logsRes = await fetch(`${baseUrl}/api/logs?userId=user_3`);
    const { logs } = await logsRes.json();
    expect(logs).toEqual([]);
  });
});
