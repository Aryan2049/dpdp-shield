# DPDP Shield

DPDP Shield is a privacy-preserving proxy for large language models. It is inspired by India's Digital Personal Data Protection (DPDP) Act. It finds Indian personal data in English and Hinglish text, hides it before the text reaches an LLM, and puts it back in the LLM reply. It also logs consent metadata without raw personal data and can erase one user's data in one call.

## Why this exists

When a user sends a prompt to an LLM, the prompt can contain Aadhaar numbers, phone numbers, bank details, and more. If the LLM is run by a third party, that personal data leaves your system. DPDP Shield stops that. It replaces each value with a token like `[PHONE_1]`, sends the masked text to the LLM, then restores the real value in the reply. The LLM never sees the raw value.

## What it detects

The detector is one shared function. Node uses it on the server. The browser uses the same file for the live preview, the accuracy page and the file scanner. It finds these types:

- **Aadhaar** — 12 digits, checked with the Verhoeff checksum. Invalid numbers are ignored.
- **PAN** — pattern `AAAAA9999A`.
- **Phone** — Indian mobile numbers. Handles `+91`, a leading `0`, spaces, dashes, and numbers written as words in English or Hinglish.
- **IFSC** — 11 characters, bank code + `0` + branch code.
- **UPI ID** — `name@bankhandle`. Plain emails are not treated as UPI.
- **Bank account** — 6 to 18 digits, only when a clue word like `account`, `a/c`, or `khata` is near it.
- **OTP** — a 4 to 8 digit number, only when a clue word like `otp`, `code`, `pin`, or `cvv` is within 15 characters.

It avoids false positives on order IDs such as `ORD9876543210`, on 6-digit PIN codes without a clue word, and on email addresses.

## How a request flows

1. The client sends `POST /api/chat` with `userId`, `consent`, `purpose`, and `message`.
2. The server detects PII types in the message.
3. If `consent` is not `true`, the server logs the blocked attempt and returns `403`. The message is never forwarded.
4. If consent is true, the server masks the PII, saves the token mapping for that user, and logs consent metadata. Raw PII is never logged.
5. The masked text goes to the LLM. The LLM reply comes back with tokens in it.
6. The server swaps the tokens back to real values and returns the reply.
7. `DELETE /api/users/:userId` erases that user's consent logs and token mappings.

## Project layout

```
dpdp-shield/
  src/
    detect.js      Shared PII detector (UMD: Node + browser)
    mask.js        Mask and restore PII
    eval.js        Scorer for the fixed test set (UMD: Node + browser)
    server.js      Express proxy, routes, consent logs
    store.js       SQLite consent logs and in-memory token mappings
  public/
    index.html     Dashboard
    eval.html      Accuracy report page
    eval-page.js   Renders the accuracy report
    scan.html      In-browser file scanner page
    scan-page.js   Renders the file scanner
    app.js         Dashboard logic
    styles.css     Styles
  eval/
    set.json       Fixed test set (35 cases)
  test/
    detect.test.js
    mask.test.js
    server.test.js
    eval.test.js
  scripts/
    generateDataset.js
    evaluate.js
  dataset/
    dev.jsonl
    hidden.jsonl
```

## Setup and run

You need Node.js 18 or newer. No database server is needed. SQLite is built into Node.

```bash
cd dpdp-shield
npm install
npm test
npm start
```

Open `http://localhost:3000` in your browser.

To connect a real OpenAI-compatible LLM, set these environment variables before starting:

```bash
# macOS / Linux
export LLM_API_URL="https://api.openai.com/v1/chat/completions"
export LLM_API_KEY="your-api-key"
npm start

# Windows PowerShell
$env:LLM_API_URL="https://api.openai.com/v1/chat/completions"
$env:LLM_API_KEY="your-api-key"
npm start
```

If the variables are not set, the server uses a safe local mock LLM. That is enough to try the masking flow offline.

## Dashboard

The dashboard at `/` has three parts:

- **Live detector** — type any text and see which PII values it finds. It uses the same detector as the server.
- **Proxy demo** — send a message through `POST /api/chat` and see the masked prompt, the LLM reply, and the restored reply.
- **Consent logs and erasure** — list logs for a user and erase that user's data.

## Accuracy report

The page at `/eval.html` runs a fixed set of 35 sentences through the detector. It shows how many PII values were expected, how many were caught, how many were wrong, and the accuracy. The same file (`eval/set.json`) and the same scorer (`src/eval.js`) run in Jest, so the page and the tests show the same numbers.

Current result: 32 values expected, 31 caught, 1 missed, 0 wrong type, 0 masked by mistake. Accuracy 96.9%.

The one miss is a known limit. The sentence is `the otp of my phone is 4545`. The clue word `otp` is 18 characters away from the number, but the rule only looks 15 characters. The test set marks this case with `knownMiss: true`, and the page shows it as a known limit. The 15-character rule stays, so random numbers are not masked as OTPs.

## File scanner

The page at `/scan.html` scans a text file for PII in the browser. You can drop a `.txt`, `.log` or `.csv` file (up to 2 MB), or paste text. It shows the counts per PII type, a table of hits with line numbers and tokens, and the masked output.

The file is read with the browser's file reader. It is never sent to the server. The page loads `/detect.js`, the same detector the proxy uses, so the results match the live preview and the accuracy report.

## Evaluation on the 300-message set

```bash
node scripts/evaluate.js dataset/dev.jsonl
node scripts/evaluate.js dataset/hidden.jsonl
```

Dev set (`dataset/dev.jsonl`, 200 messages) results:

- `aadhaar`: precision 1.00, recall 0.98 (TP=46, FP=0, FN=1)
- `pan`: precision 1.00, recall 1.00 (TP=33, FP=0, FN=0)
- `phone`: precision 1.00, recall 1.00 (TP=70, FP=0, FN=0)
- `ifsc`: precision 1.00, recall 1.00 (TP=35, FP=0, FN=0)
- `upi`: precision 1.00, recall 1.00 (TP=38, FP=0, FN=0)
- `bank`: precision 0.95, recall 1.00 (TP=35, FP=2, FN=0)

## Tests

```bash
npm test
```

Four suites, 57 tests. They cover the detector, the mask and restore flow, the proxy and consent logs, erasure, the accuracy scorer and the scanner page route. The accuracy tests read the same `eval/set.json` that the page reads, so the numbers cannot drift apart.

## API

### `POST /api/chat`

Request body:

```json
{
  "userId": "user-1",
  "consent": true,
  "purpose": "customer support",
  "message": "Mera phone 9876543210 hai"
}
```

Response when consent is true:

```json
{
  "reply": "Received your masked message: \"Mera phone [PHONE_1] hai\". How can I help further?",
  "maskedPrompt": "Mera phone [PHONE_1] hai",
  "piiTypes": ["phone"]
}
```

Response when consent is false: `403` with `{ "error": "...", "blocked": true, "piiTypes": [...] }`.

### `GET /api/logs?userId=...`

Returns the consent log entries for that user. Raw PII is never in the logs.

### `DELETE /api/users/:userId`

Erases that user's consent logs and clears their token mappings. Returns counts.

### Static and shared files

- `GET /` — dashboard.
- `GET /eval.html` — accuracy report.
- `GET /detect.js` — shared detector.
- `GET /eval.js` — shared scorer.
- `GET /eval-set.json` — fixed test set.

## Docker

```bash
docker build -t dpdp-shield .
docker run -p 3000:3000 dpdp-shield
```

## Limitations

- This is an educational and resume prototype. It does not make any system legally compliant with India's DPDP Act.
- Detection is regex and heuristic based. It does not detect unstructured PII such as person names or street addresses. That is planned for Version 2 with Transformers.js.
- Token mappings are stored in a plain in-memory object. They are lost when the server restarts. Redis is planned.
- Consent logs use local SQLite. PostgreSQL is planned for a later version.
- The OTP rule needs a clue word within 15 characters. A clue word farther away will not trigger masking.
- Aadhaar detection depends on the Verhoeff checksum. A 12-digit number with a wrong last digit is not treated as Aadhaar.

## License

ISC.
