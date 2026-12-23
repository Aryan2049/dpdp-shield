# DPDP Shield

A privacy-preserving LLM proxy inspired by India's Digital Personal Data Protection (DPDP) Act. It detects and masks Indian PII in English and Hinglish text before sending prompts to an LLM, restores the original values in the LLM's reply, logs consent metadata without raw PII, and supports one-call user data erasure.

## Features (Version 1)

- **PII Detection & Masking** (`src/detect.js`, `src/mask.js`):
  - Detects **Aadhaar** (with Verhoeff checksum), **PAN**, **Indian mobile numbers** (including `+91`, `0` prefix, spaced digits, and English/Hinglish number words), **UPI IDs**, **IFSC codes**, and **Bank Account numbers** (using English/Hinglish clue words like `account`, `a/c`, `khata`).
  - Avoids false positives on order IDs (e.g. `ORD9876543210`) and email addresses.
  - Replaces PII with reversible tokens (`[PHONE_1]`, `[PAN_1]`, etc.) and restores them in the LLM reply.
- **Consent-Enforced Proxy** (`src/server.js`):
  - `POST /api/chat` blocks requests without `consent: true` (`403 Forbidden`) and never forwards unmasked text to the LLM.
  - Uses `LLM_API_URL` and `LLM_API_KEY` from environment variables if set, or falls back to a safe local mock LLM for offline testing.
- **Consent Audit Logs & Erasure** (`src/store.js`):
  - Logs `userId`, `consent`, `purpose`, `piiTypes`, `blocked`, and `createdAt` in SQLite (`node:sqlite`). Raw PII is never logged.
  - `DELETE /api/users/:userId` erases a user's consent logs from SQLite and clears their token mappings from memory.
- **Simple HTML Dashboard** (`public/index.html`):
  - Test the proxy, inspect consent logs, and trigger user data erasure.
- **300-Message Hinglish Evaluation Set** (`scripts/generateDataset.js`, `scripts/evaluate.js`):
  - 200 dev messages (`dataset/dev.jsonl`) + 100 hidden test messages (`dataset/hidden.jsonl`) with per-type precision and recall reporting.

## Setup & Run

```powershell
cd dpdp-shield
npm install
npm test
npm start
```

Open `http://localhost:3000` in your browser.

To connect a real OpenAI-compatible LLM:

```powershell
$env:LLM_API_URL="https://api.openai.com/v1/chat/completions"
$env:LLM_API_KEY="your-api-key"
npm start
```

## Evaluation

```powershell
node scripts/evaluate.js dataset/dev.jsonl
node scripts/evaluate.js dataset/hidden.jsonl
```

Dev set (`dataset/dev.jsonl`, 200 messages) real run results:
- `aadhaar`: precision 1.00, recall 0.98 (TP=46, FP=0, FN=1)
- `pan`: precision 1.00, recall 1.00 (TP=33, FP=0, FN=0)
- `phone`: precision 1.00, recall 1.00 (TP=70, FP=0, FN=0)
- `ifsc`: precision 1.00, recall 1.00 (TP=35, FP=0, FN=0)
- `upi`: precision 1.00, recall 1.00 (TP=38, FP=0, FN=0)
- `bank`: precision 0.95, recall 1.00 (TP=35, FP=2, FN=0)

## Docker

```powershell
docker build -t dpdp-shield .
docker run -p 3000:3000 dpdp-shield
```

## Limitations

- **Not Legal Compliance**: This project is an educational/resume prototype and does **not** make any system legally compliant with India's DPDP Act.
- **Regex & Heuristic Detection**: Version 1 does not detect unstructured PII such as person names or street addresses (planned for Version 2 with Transformers.js).
- **In-Memory Token Mappings**: Token mappings are stored in a plain in-memory object (planned for Redis later) and are lost on server restart.
- **SQLite Storage**: Consent logs use local SQLite (planned for PostgreSQL later).
